// 留存率与困难卡(leech)派生 —— 纯函数，便于单测（#5）
import { TIME } from '../../../constants'
import { MemoryMeta, ReviewEvent, computeRetentionProbability } from '../types'
import { getFsrsConfig } from '../../../core/memory/fsrsConfig'

// 滚动窗口内的真实留存率（%）。
// 口径：窗口内复习事件中，recall 成功（rating>=2：Hard/Good/Easy 均算 recall 成功）
//       占 (成功 + 遗忘) 的比例；Again(rating=1) 视为遗忘(lapse)。
// 窗口内无遗忘事件时记为 100（即"未观测到遗忘"）。
export function computeRetention(reviewLog: ReviewEvent[], windowDays = 30): number {
  const now = Date.now()
  const windowMs = windowDays * TIME.MS_PER_DAY
  let recall = 0
  let lapse = 0
  for (const e of reviewLog) {
    if (e.ts < now - windowMs) continue
    if (e.rating === 1) lapse++
    else if (e.rating >= 2) recall++
  }
  const total = recall + lapse
  if (total === 0) return 100
  return Math.round((recall / total) * 100)
}

// 困难卡(leech)派生：fsrsLapses 达到阈值即为 leech（依赖 #3 修好的"仅 Review→Again 真遗忘 +1"）。
export function isLeech(meta: MemoryMeta | undefined, threshold: number): boolean {
  if (!meta) return false
  return (meta.fsrsLapses ?? 0) >= threshold
}

// ═══ 真实留存概率（FSRS 可提取性 R(t)）═══
// R(t) = exp( ln(requestRetention) * Δt / stability )，Δt 为距上次复习天数。
// 该值即「当下仍能记住这张卡的概率」，是 Phase 3 质量评价的真实依据。
// 未复习 / 无有效稳定性 的卡返回 -1（表示"质量待定"，不应计入质量档位）。
/**
 * 兼容别名：真实留存概率 R(t) 的**唯一实现**在 `types.ts` 的 `computeRetentionProbability`。
 * 旧名保留只为不改 4 处调用点（BatchReviewModal / InlineReviewModal / TreeDetailDrawer / 瞭望台），
 * 公式不再写第二遍 —— 此前两份实现的容错判定并不一致（一份接受 undefined、一份不接受），
 * 同一张卡在「质量评价」与「复习屏」可能算出两个 R。
 */
export const computeCardRetentionProbability = computeRetentionProbability

// 真实留存概率降至 threshold（默认 0.5，即"记忆过半将失"）的预期日期。
// 由 p(t)=exp(ln(Rr)*t/S)=threshold 反解：t = S * ln(threshold) / ln(Rr)。
// 用于详情/弹窗给出直观的"预计遗忘日"预警。未复习卡返回 null。
export function computeExpectedForgetDate(
  meta: MemoryMeta | { fsrsStability?: number; lastReview?: number } | undefined,
  now: number = Date.now(),
  threshold = 0.5
): number | null {
  if (!meta || meta.fsrsStability === undefined || !(meta.fsrsStability > 0) || !meta.lastReview) {
    return null
  }
  if (threshold <= 0 || threshold >= 1) return null
  const Rr = getFsrsConfig().requestRetention
  const t = (meta.fsrsStability * Math.log(threshold)) / Math.log(Rr)
  if (!Number.isFinite(t) || t <= 0) return null
  void now
  return meta.lastReview + t * TIME.MS_PER_DAY
}
