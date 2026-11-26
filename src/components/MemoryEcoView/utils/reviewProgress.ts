/**
 * 复习屏「本轮进度」文案（2026-11-16）。
 *
 * 为什么单独抽一个文件：批量复习屏原来只写 `3/20`，看不出「已经评了几张、还剩几张」；
 * 单卡复习屏干脆一个字都没有，评完就关窗，用户不知道今天还有多少。两处口径要一致，
 * 所以统一在这里算（纯函数，便于单测）。
 */

export interface RoundProgress {
  /** 已评分张数 —— **当前这张还没评，因此不计入** */
  rated: number
  /** 队列里还剩几张（含当前这张） */
  remaining: number
  /** 本次队列总张数 */
  total: number
  text: string
}

/**
 * 批量复习屏的进度：以「已评 / 还剩」为主，`共 N` 兜住算术可核对（已评 + 还剩 = 共）。
 * 入参脏值（NaN / 负数 / index 越界）一律夹到合法区间，避免把 `Infinity%` 这类脏值写到界面。
 */
export function formatRoundProgress(index: number, total: number): RoundProgress {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0
  const rawIndex = Number.isFinite(index) ? Math.floor(index) : 0
  const safeIndex = Math.min(Math.max(0, rawIndex), Math.max(0, safeTotal - 1))
  const rated = safeTotal === 0 ? 0 : safeIndex
  const remaining = Math.max(0, safeTotal - rated)
  return {
    rated,
    remaining,
    total: safeTotal,
    text: safeTotal === 0 ? '本轮没有卡片' : `已评 ${rated} · 还剩 ${remaining} · 共 ${safeTotal}`,
  }
}

/**
 * 单卡复习屏的一行备注：今天评了几张 + 队列还剩多少。
 * 单卡复习这条路没有「本轮队列」，所以给的是今日口径 —— 至少让用户知道「还有一堆在后面」。
 */
export function formatRoundNote(done: number, queueCount: number): string {
  const d = Number.isFinite(done) ? Math.max(0, Math.floor(done)) : 0
  const q = Number.isFinite(queueCount) ? Math.max(0, Math.floor(queueCount)) : 0
  return q > 0 ? `今日已评 ${d} 张 · 队列还剩 ${q} 张` : `今日已评 ${d} 张 · 队列已清空`
}
