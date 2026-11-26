/**
 * 复习评分撤销（2026-11-16，闪卡第三缺口）。
 *
 * ## 只回滚一件事：卡片自己的记忆曲线
 *
 * 撤销的语义是「**评分点错了**」，不是「没复习过」。所以：
 *
 * | 东西 | 回滚? | 为什么 |
 * |---|---|---|
 * | `memoryMeta[blockId]`（FSRS 稳定度/难度/下次到期/学习步） | ✅ | 这才是误点的真伤害：点错「完美」一次，下次复习直接跳到几个月后 |
 * | 今日已评配额（`dailyReviewCount`） | ❌ | 它是**防刷**计数。能靠撤销退配额，就等于能无限重评同一张新卡来"刷"成长 |
 * | 养分 / 连续天数 / 成就 | ❌ | 单调激励，退回去会让"已解锁"变成薛定谔状态；一次复习确实发生过 |
 * | 复习日志 `reviewLog` | ❌ | 它是留存率与 leech 统计的事实源，删事件会让"今天留存率"失真 |
 *
 * 这条边界会**原样写进撤销后的提示**，不让用户以为连计数也一起退了。
 *
 * ## 只能撤最近一次
 *
 * 快照只保留最后一张（重复复习就覆盖），且有时效窗口 —— 隔一小时再撤，
 * 中间可能已经有别的设备/会话改过这张卡，回滚就是拿旧快照盖新状态。
 */

import type { MemoryMeta } from '../types'

/** 撤销窗口：10 分钟内。超过就当作"这条评分已经定型"，不再允许回滚。 */
export const UNDO_WINDOW_MS = 10 * 60 * 1000

export interface ReviewUndoSnapshot {
  blockId: string
  /** 复习前的 meta；`null` = 复习前压根没有 meta（新卡首次复习），撤销时整条删掉 */
  prevMeta: MemoryMeta | null
  /** 快照时间（ms） */
  at: number
  /** 卡片标题，仅用于提示文案 */
  title?: string
  /** 本次点的评分（1–4，FSRS rating），仅用于提示文案 */
  rating?: number
  /**
   * 这次复习是否把卡催熟并**自动入了果仓**（复习前不是果实、复习后是）。
   * 撤销时要把那颗果摘掉，否则果仓里会多一张"其实还没熟"的卡 —— 比多算养分更显眼。
   * 由调用方在 performReview **之后**补齐（复习前无从知道）。
   */
  autoHarvested?: boolean
}

/** 评分在提示里的说法（与复习卡按钮文案一致，避免两套叫法） */
const RATING_LABEL: Record<number, string> = {
  1: '忘记',
  2: '困难',
  3: '良好',
  4: '完美',
}

export function ratingLabel(rating?: number): string {
  return rating ? RATING_LABEL[rating] ?? `评分 ${rating}` : '这次评分'
}

/**
 * 生成快照。`prevMeta` 必须是**复习前**的引用（performReview 内部是新建对象，
 * 不会原地改它）；这里仍做一层浅拷贝，防止调用方后续复用同一个对象被就地改写。
 */
export function buildReviewSnapshot(
  blockId: string,
  prevMeta: MemoryMeta | undefined | null,
  rating: number | undefined,
  title: string | undefined,
  now: number
): ReviewUndoSnapshot {
  return {
    blockId,
    prevMeta: prevMeta ? { ...prevMeta } : null,
    at: now,
    title,
    rating,
  }
}

/** 还能不能撤：有快照、卡片一致、且没超时 */
export function canUndo(
  snap: ReviewUndoSnapshot | null | undefined,
  now: number,
  windowMs: number = UNDO_WINDOW_MS
): boolean {
  if (!snap || !snap.blockId) return false
  if (!Number.isFinite(snap.at) || !Number.isFinite(now)) return false
  const age = now - snap.at
  // 时间倒退（改系统时间 / 快照被污染）也算不可撤，避免出现负数窗口
  return age >= 0 && age <= windowMs
}

/** 撤销要怎么落地（纯决策，不含副作用，便于单测） */
export type UndoPlan =
  | { kind: 'restore'; blockId: string; meta: MemoryMeta; autoHarvested: boolean }
  | { kind: 'delete'; blockId: string; autoHarvested: boolean }

/**
 * 算出撤销动作：
 * · 复习前有 meta → `restore` 回旧曲线；
 * · 复习前没有 meta（新卡首次复习）→ `delete` 整条删掉，**不能写 `{}`**（空对象会被当成"已有 meta"，
 *   卡片从此跳过新卡初始化路径，既没有 fsrsStability 也不走 Learning 步进）。
 * 不可撤（无快照 / 超窗口 / 时间倒退）→ `null`。
 */
export function planUndo(
  snap: ReviewUndoSnapshot | null | undefined,
  now: number,
  windowMs: number = UNDO_WINDOW_MS
): UndoPlan | null {
  if (!canUndo(snap, now, windowMs)) return null
  const s = snap as ReviewUndoSnapshot
  const autoHarvested = s.autoHarvested === true
  return s.prevMeta
    ? { kind: 'restore', blockId: s.blockId, meta: s.prevMeta, autoHarvested }
    : { kind: 'delete', blockId: s.blockId, autoHarvested }
}

/**
 * 撤销后的提示文案：**先说撤了什么，再说没撤什么**。
 * 不写清"养分/计数没退"，用户第二天看到「今日已评 3」会以为撤销失效。
 */
export function undoResultText(snap: ReviewUndoSnapshot | null | undefined): string {
  const what = snap?.title ? `「${snap.title}」` : '上一张卡'
  return `已撤销 ${what} 的${ratingLabel(snap?.rating)}：记忆曲线回到复习前（今日已评 / 养分 / 连续天数不回滚）`
}

/** 撤销按钮的文案（批量复习屏用）：带上卡名，避免在多卡场景下撤错对象 */
export function undoButtonText(snap: ReviewUndoSnapshot | null | undefined): string {
  if (!snap) return '撤销上一次评分'
  const name = snap.title ? `「${snap.title}」` : '上一张'
  return `↩ 撤销 ${name}`
}
