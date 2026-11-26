import { HighlightBlock } from '../types'
import { safeTags } from '../core/schemaGuards'

export interface InterestRecord {
  tag: string
  weight: number
}

export const calculateInterestScore = (
  block: HighlightBlock,
  interestHistory: InterestRecord[],
  currentTheme?: string
): number => {
  let score = 0

  // —— 行为信号（让动态流真正"动"起来）——
  // 近期访问：30天内线性衰减，越近访问分越高
  if (block.lastAccessedAt) {
    const daysAgo = (Date.now() - block.lastAccessedAt) / (1000 * 60 * 60 * 24)
    const decay = Math.max(0, 1 - daysAgo / 30)
    score += decay * 18
  }
  // 复制次数：每复制一次 +6，鼓励被反复取用的知识
  score += (block.copiedCount || 0) * 6
  // 收藏 / 评分：强兴趣信号
  if (block.isFavorite) score += 12
  if (typeof block.userRating === 'number' && block.userRating > 0) score += block.userRating * 4
  // 未复习的"新/冷"块略加权，避免动态流总是同一批老面孔
  if (block.reviewCount === undefined || block.reviewCount === 0) score += 4

  // —— 主题匹配 ——
  if (block.theme && currentTheme && block.theme === currentTheme) {
    score += 14
  }

  // —— 行为画像（基于访问/复制聚合的标签兴趣），弱加权 ——
  safeTags(block).forEach(tag => {
    const record = interestHistory.find(r => r.tag === tag)
    if (record) {
      score += record.weight * 4
    }
  })

  return score
}

// 行为画像：基于块的 lastAccessedAt(近30天) + copiedCount + isFavorite 聚合 tag 权重。
// 与 getDefaultInterestHistory(纯标签频率) 不同，它反映"你近期真实关注什么"，
// 使动态流每次打开都随你的行为而变。
export const getBehaviorInterestHistory = (blocks: HighlightBlock[]): InterestRecord[] => {
  const tagSignal: Record<string, number> = {}
  const now = Date.now()
  blocks.forEach(block => {
    const accessDays = block.lastAccessedAt
      ? Math.max(0, 1 - (now - block.lastAccessedAt) / (1000 * 60 * 60 * 24 * 30))
      : 0
    const signal =
      accessDays * 3 +
      (block.copiedCount || 0) * 1.5 +
      (block.isFavorite ? 2 : 0) +
      (typeof block.userRating === 'number' ? block.userRating * 0.8 : 0)
    ;(block.tags ?? []).forEach(tag => { tagSignal[tag] = (tagSignal[tag] || 0) + signal })
  })
  const maxSignal = Math.max(1, ...Object.values(tagSignal))
  return Object.entries(tagSignal).map(([tag, signal]) => ({
    tag,
    weight: Math.min(1, signal / maxSignal)
  }))
}

export const getDefaultInterestHistory = (blocks: HighlightBlock[]): InterestRecord[] => {
  const tagCounts: Record<string, number> = {}
  
  blocks.forEach(block => {
    ;(block.tags ?? []).forEach(tag => {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1
    })
  })
  
  const maxCount = Math.max(...Object.values(tagCounts), 1)
  
  return Object.entries(tagCounts).map(([tag, count]) => ({
    tag,
    weight: count / maxCount
  }))
}

export const sortByInterest = (
  blocks: HighlightBlock[],
  interestHistory: InterestRecord[],
  currentTheme?: string
): HighlightBlock[] => {
  return [...blocks].sort((a, b) => {
    const scoreA = calculateInterestScore(a, interestHistory, currentTheme)
    const scoreB = calculateInterestScore(b, interestHistory, currentTheme)
    return scoreB - scoreA
  })
}

/**
 * 多样性重排（防信息茧房）。
 * 相关性排序只解决"你爱看什么"，不解决"看得太单一"。
 * 在相关性结果之后做两步后处理：
 *  1) 配额拼装：60% 常看主题 / 30% 近期关注 / 10% 探索性陌生内容（小红书式结构）。
 *  2) 滑动窗口打散：同一主题连续出现超过 maxRun 时与后方非同主题块交换（MMR 简化版）。
 * 探索块用确定性选取（按 id 稳定排序），避免每次打开抖动。
 *
 * @returns ordered 重排后的块；exploreIds 被判定为"探索性内容"的块 id 集合，供 UI 加 🧭 角标。
 */
export interface DiversityOptions {
  /** 探索内容占比下限，默认 0.1（至少 1 条，除非无探索块） */
  exploreRatio?: number
  /** 常看主题累计权重阈值：画像权重降序累计达到该比例的 tag 视为"常看"，默认 0.6 */
  commonCoverage?: number
  /** 同主题连续出现上限，超过则打散，默认 3 */
  maxRun?: number
  /** 探索判定阈值：块所有 tag 在画像中权重均低于此值视为陌生，默认 0.02 */
  exploreWeight?: number
}

export interface DiversityResult {
  ordered: HighlightBlock[]
  exploreIds: Set<string>
}

function blockTags(b: HighlightBlock): string[] {
  const t = (b as any).tags
  return Array.isArray(t) ? t.map((x) => String(x)) : []
}
function blockTheme(b: HighlightBlock): string {
  const th = (b as any).theme
  return th == null ? '' : String(th)
}
function blockId(b: HighlightBlock): string {
  return String((b as any).id ?? '')
}

/** 由兴趣画像推导"常看 tag 集合"：权重降序，累计达到 commonCoverage 比例的 tag 入集。 */
function deriveCommonTags(
  interestHistory: InterestRecord[],
  commonCoverage: number,
): { commonSet: Set<string>; weightMap: Record<string, number> } {
  const sorted = [...interestHistory]
    .filter((r) => typeof r?.weight === 'number' && isFinite(r.weight))
    .sort((a, b) => (b.weight as number) - (a.weight as number))
  const total = sorted.reduce((s, r) => s + (r.weight as number), 0)
  const commonSet = new Set<string>()
  const weightMap: Record<string, number> = {}
  sorted.forEach((r) => { weightMap[r.tag] = r.weight as number })
  let acc = 0
  for (const r of sorted) {
    if (total <= 0) break
    commonSet.add(r.tag)
    acc += r.weight as number
    if (acc / total >= commonCoverage) break
  }
  return { commonSet, weightMap }
}

/** 判断块的类别：'common' | 'recent' | 'explore' */
function classifyBlock(
  b: HighlightBlock,
  commonSet: Set<string>,
  weightMap: Record<string, number>,
  exploreWeight: number,
): 'common' | 'recent' | 'explore' {
  const tags = blockTags(b)
  if (tags.length === 0) return 'explore'
  let matchedCommon = false
  let matchedAny = false
  let allBelowExplore = true
  for (const tag of tags) {
    const w = weightMap[tag] ?? 0
    if (w > 0) matchedAny = true
    if (w >= exploreWeight) allBelowExplore = false
    if (commonSet.has(tag)) matchedCommon = true
  }
  if (matchedCommon) return 'common'
  if (allBelowExplore) return 'explore'
  if (matchedAny) return 'recent'
  return 'explore'
}

/**
 * 滑动窗口打散（间隙插入法，保证同主题连续段长 ≤ maxRun）。
 * 核心：把"最大主题桶"的块均匀插入到"其余主题骨架"的 S+1 个间隙中，
 * 数学上每段长度 = ceil(M/(S+1)) ≤ maxRun（当 M ≤ S*maxRun + maxRun 时成立，
 * 即单主题占比不过分极端）。递归处理其余桶，逐层保证不连发。
 */
function mmrDedup(ordered: HighlightBlock[], maxRun: number): HighlightBlock[] {
  // 按主题分桶，桶内保留原（相关性）顺序
  const buckets = new Map<string, HighlightBlock[]>()
  for (const b of ordered) {
    const th = blockTheme(b) || '__none__'
    const arr = buckets.get(th)
    if (arr) arr.push(b)
    else buckets.set(th, [b])
  }
  const spread = (bk: Map<string, HighlightBlock[]>): HighlightBlock[] => {
    const entries = [...bk.entries()]
    if (entries.length === 0) return []
    if (entries.length === 1) return entries[0][1]
    let maxKey = entries[0][0]
    let maxArr = entries[0][1]
    for (const [k, arr] of entries) {
      if (arr.length > maxArr.length) { maxKey = k; maxArr = arr }
    }
    const others = entries.filter(([k]) => k !== maxKey)
    const skeleton = spread(new Map(others))
    const S = skeleton.length
    if (S === 0) return maxArr
    const gaps = S + 1
    const per = Math.ceil(maxArr.length / gaps)
    const out: HighlightBlock[] = []
    let mi = 0
    for (let s = 0; s < S; s++) {
      for (let p = 0; p < per && mi < maxArr.length; p++) out.push(maxArr[mi++])
      out.push(skeleton[s])
    }
    for (; mi < maxArr.length; mi++) out.push(maxArr[mi])
    return out
  }
  return spread(buckets)
}

export const rerankWithDiversity = (
  blocks: HighlightBlock[],
  interestHistory: InterestRecord[] = [],
  opts: DiversityOptions = {},
): DiversityResult => {
  const exploreRatio = opts.exploreRatio ?? 0.1
  const commonCoverage = opts.commonCoverage ?? 0.6
  const maxRun = opts.maxRun ?? 3
  const exploreWeight = opts.exploreWeight ?? 0.02

  const safe = Array.isArray(blocks) ? blocks : []
  if (safe.length === 0) return { ordered: [], exploreIds: new Set() }

  const { commonSet, weightMap } = deriveCommonTags(interestHistory, commonCoverage)

  const common: HighlightBlock[] = []
  const recent: HighlightBlock[] = []
  const explore: HighlightBlock[] = []
  const exploreIds = new Set<string>()
  for (const b of safe) {
    const kind = classifyBlock(b, commonSet, weightMap, exploreWeight)
    if (kind === 'common') common.push(b)
    else if (kind === 'recent') recent.push(b)
    else { explore.push(b); exploreIds.add(blockId(b)) }
  }

  const total = safe.length
  // 探索块确定性排序（按 id 稳定），避免每次打开抖动
  explore.sort((a, b) => blockId(a).localeCompare(blockId(b)))
  const exploreNeeded = explore.length > 0 ? Math.max(1, Math.round(total * exploreRatio)) : 0
  const exploreUsed = explore.slice(0, exploreNeeded)
  // 多余探索块降级进近期池，保证不丢块
  const recentPool = recent.concat(explore.slice(exploreNeeded))

  const quotaTotal = common.length + recentPool.length + exploreUsed.length
  const ci = { c: 0, r: 0, e: 0 }
  const ordered: HighlightBlock[] = []
  const isExplore = (b: HighlightBlock) => exploreIds.has(blockId(b)) && exploreUsed.includes(b)

  while (ordered.length < total) {
    const remaining = total - ordered.length
    const cTarget = quotaTotal > 0 ? Math.round((common.length / quotaTotal) * remaining) : 0
    const rTarget = quotaTotal > 0 ? Math.round((recentPool.length / quotaTotal) * remaining) : remaining
    const placedExplore = ordered.filter(isExplore).length

    // 先补探索（保证 10% 尽早落位、分散）
    while (ci.e < exploreUsed.length && placedExplore < Math.min(exploreUsed.length, exploreRatio > 0 ? Math.max(1, Math.round(total * exploreRatio)) : 0) && ci.e < exploreUsed.length) {
      ordered.push(exploreUsed[ci.e++])
    }
    // 再补常看
    let cAdded = 0
    while (ci.c < common.length && cAdded < Math.max(1, cTarget)) { ordered.push(common[ci.c++]); cAdded++ }
    // 再补近期
    let rAdded = 0
    while (ci.r < recentPool.length && rAdded < Math.max(0, rTarget)) { ordered.push(recentPool[ci.r++]); rAdded++ }

    // 兜底：比例计算可能导致 0 增量，强制各推一个直到取空，避免死循环
    let progressed = false
    if (ci.c < common.length) { ordered.push(common[ci.c++]); progressed = true }
    if (ci.r < recentPool.length) { ordered.push(recentPool[ci.r++]); progressed = true }
    if (ci.e < exploreUsed.length) { ordered.push(exploreUsed[ci.e++]); progressed = true }
    if (!progressed) break
  }

  return { ordered: mmrDedup(ordered, maxRun), exploreIds }
}