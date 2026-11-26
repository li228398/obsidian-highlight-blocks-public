/**
 * 矿脉候选打分（D1 · 纯函数，无 IO）
 *
 * 输入是「一段正文 + 它所在文件的上下文」，输出这段命中哪些信号、各多少分。
 * 只推荐、不自动摘：分数只用于排序，任何候选都要用户点一下才成为高亮块。
 *
 * 六类信号（权重合计上限 92）：
 *  1. 编辑热但高亮少   —— 最近还在改的文件，却没留下几块
 *  2. 反链密集但高亮稀 —— 文件里的高亮块常被引用，你自己却没怎么摘
 *  3. 高产聚集区       —— 这文件已经摘了不少，邻居段也大概率值得摘
 *  4. 变体而非重复     —— 和已有高亮块有较深重合，提示你去核对（低权重，不是推荐理由）
 *  5. 信息密度合适     —— 50–300 字，正好能独立成段
 *  6. 长停留未摘       —— **预留**：当前停留统计只到"视图类型"粒度（`core/dwell.ts`），
 *                         没有 per-file 停留数据；等补齐采集后再打开，权重先留 0。
 */

export interface ParagraphRecord {
  filePath: string
  startLine: number
  endLine: number
  text: string
  /**
   * 正文字符数（trim 后）。
   * 2026-10-22 起缓存不再存正文，未变文件的 record 只有 textLength 而没有 text；
   * 打分只需要长度，所以这个字段让「不读盘也能打分」成立。
   * 注意优先级：**有 text 时以 text 现算为准**（正文更可信），text 为空才用这个数。
   */
  textLength?: number
  fingerprint: string
  /** 所属文件的高亮块数 */
  fileBlockCount: number
  /** 距该文件最后一次编辑多少分钟 */
  minutesSinceEdit: number
  /** 与已有高亮块的最高相似度 0..1（≥0.9 视为重复，直接排除） */
  maxBlockSimilarity: number
  /** 该文件内高亮块被引用的次数之和 */
  fileBacklinks: number
}

export type SignalKey =
  | 'edit-hot-sparse'
  | 'backlink-dense-sparse'
  | 'cluster'
  | 'variant'
  | 'density'
  | 'long-dwell'

export interface SignalHit {
  key: SignalKey
  /** 一句话理由（直接展示给用户） */
  reason: string
  score: number
}

export const SIGNAL_WEIGHTS: Record<SignalKey, number> = {
  'edit-hot-sparse': 30,
  'backlink-dense-sparse': 25,
  cluster: 15,
  // 2026-10-20 降权、2026-11-10 归 0：和已有块"像"是**存疑**提醒，不是"值得摘"的理由。
  // hit 仍保留供卡片挂核对角标，但不参与推荐分（原来 12 分会把疑似重复推过推荐线）。
  variant: 0,
  density: 10,
  'long-dwell': 0, // 预留，见文件头注释 6
}

export const SIGNAL_LABELS: Record<SignalKey, string> = {
  'edit-hot-sparse': '最近还在改，却没留下几块',
  'backlink-dense-sparse': '常被引用，你自己没怎么摘',
  cluster: '周围高产，这段可能也值得摘',
  variant: '和已有高亮块很像但不是同一段',
  density: '长度适中，能独立成段',
  'long-dwell': '停留很久却没摘（待启用）',
}

/** 单段命中哪些信号（纯函数，便于单测） */
export function scoreParagraph(rec: ParagraphRecord): SignalHit[] {
  const hits: SignalHit[] = []

  if (rec.minutesSinceEdit >= 0 && rec.minutesSinceEdit <= 120 && rec.fileBlockCount <= 2) {
    hits.push({
      key: 'edit-hot-sparse',
      reason: `这文件 ${formatAge(rec.minutesSinceEdit)}还在改，却只有 ${rec.fileBlockCount} 块`,
      score: SIGNAL_WEIGHTS['edit-hot-sparse'],
    })
  }

  if (rec.fileBacklinks >= 3 && rec.fileBlockCount <= 2) {
    hits.push({
      key: 'backlink-dense-sparse',
      reason: `文件内高亮块被引用 ${rec.fileBacklinks} 次，正文却没摘多少`,
      score: SIGNAL_WEIGHTS['backlink-dense-sparse'],
    })
  }

  if (rec.fileBlockCount >= 3) {
    hits.push({
      key: 'cluster',
      reason: `这文件已有 ${rec.fileBlockCount} 块，是块高产文件`,
      score: SIGNAL_WEIGHTS.cluster,
    })
  }

  // 0.35 起算太松：中文同主题文本天然就有三四成词面重合，会大批误报成"变体"
  if (rec.maxBlockSimilarity >= 0.5 && rec.maxBlockSimilarity < 0.9) {
    hits.push({
      key: 'variant',
      reason: `与已有高亮块重合 ${Math.round(rec.maxBlockSimilarity * 100)}%，核对是否已摘过`,
      score: SIGNAL_WEIGHTS.variant,
    })
  }

  // 长度信号：有正文就现算（正文是权威）；只有缓存record（text 为空）时才用 textLength
  const len = rec.text ? rec.text.trim().length : (rec.textLength ?? 0)
  // 上限 600 太宽：405 字那种整段搬运，用户不会摘；300 字以内才真能"独立成段"
  if (len >= 50 && len <= 300) {
    hits.push({ key: 'density', reason: `${len} 字，长度适合独立成段`, score: SIGNAL_WEIGHTS.density })
  }

  // long-dwell（待启用）：暂无 per-file 停留数据，占位不产分；补齐采集前别给它计分

  return hits
}

export interface Candidate {
  record: ParagraphRecord
  total: number
  hits: SignalHit[]
}

/** 与已有高亮块过于相似的不作为候选（避免推荐重复内容） */
export const DUPLICATE_SIMILARITY = 0.9

/** 最低推荐线：低于这个分数不推（宁可少推，不要噪声）。
 *  2026-10-20 由 20 提到 30：20 分时"长度 10 + 变体 10"这种弱信号也能过线。 */
export const MIN_CANDIDATE_SCORE = 30

/**
 * 「强信号」—— 说明这个文件/这段**确实有摘的理由**，而不是"只是长度合适"。
 *
 * ## 为什么要有第二条线（2026-10-20 修复「591 个文件、0 候选」）
 * 把绝对线提到 30 之后，出现了一个只有特定库才暴露的问题：
 * 一个**从没摘过块、最近两小时没编辑、也没反链**的文件，能命中的信号只有 density（10 分），
 * 或者 density + variant（22 分）—— 全部低于 30，于是一整个库返回 0 条候选。
 * 但同一批文件里明明有「已有 3 块」的文件（cluster 15 + density 10 = 25 分），
 * 它却被 30 分线一起切掉了 —— 这就是召回归零的真正原因。
 *
 * 所以改成两条线：
 *   - 无强信号：必须 ≥ 30（弱信号组合如「长度+变体」照旧拦掉）；
 *   - 有强信号：≥ 20 即可（cluster + density = 25 → 入选）。
 */
export const STRONG_SIGNALS = new Set<SignalKey>(['edit-hot-sparse', 'backlink-dense-sparse', 'cluster'])

/** 带强信号时的较低线 */
export const MIN_SCORE_WITH_STRONG = 20

/** 单个文件最多推几条：一个文件刷 20 条会把别的矿脉全挤下去 */
export const MAX_PER_FILE = 6

/** 汇总打分并排序（纯函数）
 *  @param opts.minScore 指定则用这条单一分数线（用于「放宽一次」拉低置信候选，不传则走默认双线）
 */
export function rankCandidates(
  records: ParagraphRecord[],
  opts?: { perFileLimit?: number; minScore?: number },
): Candidate[] {
  const perFileLimit = opts?.perFileLimit ?? MAX_PER_FILE
  const overrideLine = opts?.minScore
  const ranked = records
    .filter(r => r.maxBlockSimilarity < DUPLICATE_SIMILARITY)
    .map(record => {
      const hits = scoreParagraph(record)
      const total = Math.min(100, hits.reduce((s, h) => s + h.score, 0))
      return { record, total, hits }
    })
    .filter(c => overrideLine !== undefined
      ? c.total >= overrideLine
      : (c.total >= MIN_CANDIDATE_SCORE
        || (c.total >= MIN_SCORE_WITH_STRONG && c.hits.some(h => STRONG_SIGNALS.has(h.key)))))
    .sort((a, b) => b.total - a.total || a.record.filePath.localeCompare(b.record.filePath))

  if (perFileLimit <= 0) return ranked

  const perFile = new Map<string, number>()
  const out: Candidate[] = []
  for (const c of ranked) {
    const used = perFile.get(c.record.filePath) ?? 0
    if (used >= perFileLimit) continue
    perFile.set(c.record.filePath, used + 1)
    out.push(c)
  }
  return out
}

export interface RankBothResult {
  candidates: Candidate[]
  nearMiss: Candidate[]
}

/**
 * 一遍算分，同时产出「入选」与「低置信（nearMiss）」两组。
 *
 * 为什么要有这个函数：旧写法是调两次 `rankCandidates`（第二遍传 minScore:10），
 * 于是同一批 records 的 filter / 打分 / 排序**整份算了两遍** —— 而 records 是把
 * 几百个文件的缓存段落全部展开来的，量级几千条，纯属重复计算。
 *
 * 语义与旧两次调用保持一致的三个要点：
 *  1. 先用 `maxBlockSimilarity < DUPLICATE_SIMILARITY` 去重（两遍共用）；
 *  2. nearMiss = 总分 ≥ relaxedMinScore 且**不在** candidates 里（旧代码靠 picked 集合事后过滤）；
 *  3. 两组都受 perFileLimit 约束（旧代码第二遍也传了默认 limit），nearMiss 再截 relaxedLimit 条。
 */
export function rankCandidatesBoth(
  records: ParagraphRecord[],
  opts?: { perFileLimit?: number; relaxedMinScore?: number; relaxedLimit?: number },
): RankBothResult {
  const perFileLimit = opts?.perFileLimit ?? MAX_PER_FILE
  const relaxedMinScore = opts?.relaxedMinScore ?? 10
  const relaxedLimit = opts?.relaxedLimit ?? 20

  const scored = records
    .filter(r => r.maxBlockSimilarity < DUPLICATE_SIMILARITY)
    .map(record => {
      const hits = scoreParagraph(record)
      const total = Math.min(100, hits.reduce((s, h) => s + h.score, 0))
      return { record, total, hits }
    })

  const passMain = (c: (typeof scored)[number]) =>
    c.total >= MIN_CANDIDATE_SCORE
    || (c.total >= MIN_SCORE_WITH_STRONG && c.hits.some(h => STRONG_SIGNALS.has(h.key)))
  const passRelaxed = (c: (typeof scored)[number]) => c.total >= relaxedMinScore

  const byScore = (a: (typeof scored)[number], b: (typeof scored)[number]) =>
    b.total - a.total || a.record.filePath.localeCompare(b.record.filePath)

  const limitPerFile = <T extends { record: ParagraphRecord }>(list: T[]): T[] => {
    if (perFileLimit <= 0) return list
    const perFile = new Map<string, number>()
    const out: T[] = []
    for (const c of list) {
      const used = perFile.get(c.record.filePath) ?? 0
      if (used >= perFileLimit) continue
      perFile.set(c.record.filePath, used + 1)
      out.push(c)
    }
    return out
  }

  const mainSet = new Set(scored.filter(passMain))
  const candidates = limitPerFile(scored.filter(passMain).sort(byScore))
  const nearMiss = limitPerFile(
    scored.filter(c => passRelaxed(c) && !mainSet.has(c)).sort(byScore),
  ).slice(0, relaxedLimit)

  return { candidates, nearMiss }
}

function formatAge(minutes: number): string {
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${Math.round(minutes)} 分钟前`
  const h = minutes / 60
  if (h < 24) return `${Math.round(h)} 小时前`
  return `${Math.round(h / 24)} 天前`
}
