/**
 * 矿脉候选分级 + 统计口径（HB-01，2026-11-11）
 * ------------------------------------------------------------------
 * 旧实现的三重问题（用户截图：608 文件 / 11616 段 → 候选 0 条）：
 *  1. 推荐线是刚性的 30 分，而 2026-11-10 把 variant 权重归零后，
 *     绝大多数段落只剩 density 10 分 —— 一整库全部落榜，只能手点「放宽推荐线」；
 *  2. 扫描上限硬编码 300，608 篇的库有一半从未进入扫描；
 *  3. 状态行「重读 2（跳过 298）」被读成「没扫」，实际那 298 篇是命中缓存、
 *     照样参与打分的（miningService 已修过 v1 的整份跳过 bug），是文案口径骗了人。
 *
 * 本模块只做两件纯函数的事：
 *  - `rankCandidatesGraded`：刚性线优先，不足目标数时自动按分数补 Top N 低置信；
 *  - `buildMineStatusText` / `buildMineEmptyText`：状态行、三个统计块、空态共用一份口径。
 *
 * 刻意不改动 `signals.ts` 的权重与 `rankCandidatesBoth`（其它批次依赖它的语义），
 * 只在其之上加一层「展示策略」。
 */

import {
  DUPLICATE_SIMILARITY,
  MAX_PER_FILE,
  MIN_CANDIDATE_SCORE,
  MIN_SCORE_WITH_STRONG,
  scoreParagraph,
  STRONG_SIGNALS,
  type Candidate,
  type ParagraphRecord,
} from './signals'

/** 默认至少给用户看到多少条候选（Q7 建议：默认 Top N + 低置信折叠区） */
export const DEFAULT_TARGET_COUNT = 12
/** 低置信最多补多少条，避免把整库噪声倒给用户 */
export const DEFAULT_MAX_LOW_CONFIDENCE = 20

export interface GradedCandidates {
  /** 过刚性推荐线的 */
  recommended: Candidate[]
  /** 自动补足的低置信候选（按分数 Top N） */
  lowConfidence: Candidate[]
  /** 本次实际生效的最低展示分，供文案说明「推荐线自动降到了多少」 */
  effectiveLine: number
  /** 参与打分的段落总数 */
  scoredCount: number
  /** 过刚性线的段落数（受 perFileLimit 限制前） */
  aboveLineCount: number
}

export interface GradingOptions {
  perFileLimit?: number
  targetCount?: number
  maxLowConfidence?: number
}

type Scored = { record: ParagraphRecord; total: number; hits: ReturnType<typeof scoreParagraph> }

/**
 * 一遍算分，产出「推荐 + 低置信」两组。
 * - 刚性线与 `rankCandidatesBoth` 完全一致（30 分 / 强信号 20 分），不改变何谓「推荐」；
 * - 只有当过线数少于 targetCount 时才补低置信，且只补**至少命中一个信号**的段落
 *   （0 分段落没有推荐理由，补进来纯噪声）；
 * - 低置信与推荐各自受 perFileLimit 约束，避免一个文件刷屏。
 */
export function rankCandidatesGraded(
  records: ParagraphRecord[],
  opts: GradingOptions = {},
): GradedCandidates {
  const perFileLimit = opts.perFileLimit ?? MAX_PER_FILE
  const targetCount = opts.targetCount ?? DEFAULT_TARGET_COUNT
  const maxLow = opts.maxLowConfidence ?? DEFAULT_MAX_LOW_CONFIDENCE

  const scored: Scored[] = records
    .filter(r => r.maxBlockSimilarity < DUPLICATE_SIMILARITY)
    .map(record => {
      const hits = scoreParagraph(record)
      const total = Math.min(100, hits.reduce((s, h) => s + h.score, 0))
      return { record, total, hits }
    })

  const byScore = (a: Scored, b: Scored) =>
    b.total - a.total || a.record.filePath.localeCompare(b.record.filePath)

  const limitPerFile = <T extends { record: ParagraphRecord }>(list: T[]): T[] => {
    if (perFileLimit <= 0) return list
    const used = new Map<string, number>()
    const out: T[] = []
    for (const c of list) {
      const n = used.get(c.record.filePath) ?? 0
      if (n >= perFileLimit) continue
      used.set(c.record.filePath, n + 1)
      out.push(c)
    }
    return out
  }

  const passMain = (c: Scored) =>
    c.total >= MIN_CANDIDATE_SCORE
    || (c.total >= MIN_SCORE_WITH_STRONG && c.hits.some(h => STRONG_SIGNALS.has(h.key)))

  const aboveLine = scored.filter(passMain)
  const recommended = limitPerFile(aboveLine.slice().sort(byScore))

  const recommendedRecords = new Set(recommended.map(c => c.record))
  const need = Math.max(0, targetCount - recommended.length)
  const lowConfidence = need === 0
    ? []
    : limitPerFile(
      scored
        .filter(c => !recommendedRecords.has(c.record) && c.hits.length > 0)
        .sort(byScore),
    ).slice(0, Math.min(maxLow, need))

  const effectiveLine = lowConfidence.length > 0
    ? lowConfidence[lowConfidence.length - 1].total
    : MIN_CANDIDATE_SCORE

  return {
    recommended: recommended as Candidate[],
    lowConfidence: lowConfidence as Candidate[],
    effectiveLine,
    scoredCount: scored.length,
    aboveLineCount: aboveLine.length,
  }
}

/** 状态行 / 三个统计块 / 空态共用的扫描摘要 */
export interface MineScanSummary {
  /** 库内参与筛选的文件总数（排除机器目录后） */
  total: number
  /** 本次实际覆盖的文件数 */
  covered: number
  /** 本次真正读盘的文件数 */
  scanned: number
  /** 命中缓存、未读盘但照样参与打分的文件数 */
  skipped: number
  /** 识别出的段落总数 */
  paragraphs: number
  /** 默认展示的候选数（推荐 + 低置信） */
  shown: number
  /** 其中过刚性推荐线的条数 */
  recommended: number
  /** 过刚性线但被 perFileLimit 截断前的段落数（空态解释用） */
  aboveLineCount: number
  /** 本次生效的最低展示分 */
  effectiveLine: number
}

/** 桌面 / 移动端共用同一份口径，只在详略上不同 */
export function buildMineStatusText(s: MineScanSummary, mobile: boolean): { text: string; detail: string } {
  const low = s.shown - s.recommended
  const coverage = s.covered < s.total
    ? `覆盖 ${s.covered}/${s.total} 个文件`
    : `全库 ${s.total} 个文件`
  const detail = [
    coverage,
    `本次读盘 ${s.scanned} / 复用缓存 ${s.skipped}（缓存段落同样参与打分）`,
    `识别 ${s.paragraphs} 段`,
    `展示 ${s.shown} 条（过推荐线 ${s.recommended} + 低置信 ${low}）`,
    low > 0 ? `本次最低展示分 ${s.effectiveLine}` : `推荐线 ${MIN_CANDIDATE_SCORE} 分`,
  ].join(' · ')

  if (mobile) {
    return {
      text: `${s.covered}/${s.total} 篇 · 候选 ${s.shown} 条（低置信 ${low}）`,
      detail,
    }
  }
  return {
    text: `${coverage} · 读盘 ${s.scanned} / 复用缓存 ${s.skipped}`
      + ` · 识别 ${s.paragraphs} 段 → 候选 ${s.shown} 条（推荐 ${s.recommended} + 低置信 ${low}）`,
    detail,
  }
}

/** 空态：告诉用户「为什么空」以及「下一步做什么」，不再甩一句「没找到」 */
export function buildMineEmptyText(s: MineScanSummary | null): { title: string; sub: string } {
  if (!s) return { title: '正在准备扫描…', sub: '稍等片刻，或点右上角「↻ 重扫」。' }
  const parts = [
    `本次覆盖 ${s.covered}/${s.total} 个文件、识别 ${s.paragraphs} 段`,
    `其中 ${s.aboveLineCount ?? 0} 段过了推荐线`,
  ]
  return {
    title: '这一段库里暂时没有可推荐的段落。',
    sub: `${parts.join('，')}。段落要命中「最近在改 / 常被引用 / 周围高产 / 长度 50–300 字」`
      + '中至少一条才会被推荐。可以切到「富矿体检」按整篇排行找，或点「↻ 重扫」。',
  }
}
