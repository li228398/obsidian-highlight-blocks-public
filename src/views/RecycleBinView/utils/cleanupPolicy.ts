/**
 * 回收站「半自动清理」策略（2026-11-16）。
 *
 * ## 为什么是半自动，不是自动
 *
 * 彻底删除**不可恢复**（连 Obsidian 回收站都不进）。策略再保守，阈值口径也总有边界：
 * 一条被删掉但用户还想找回的块，只要"看起来够老"就会被当成垃圾。所以这里只做一件事 ——
 * **按门槛挑出候选并替你打勾**，删不删必须你亲手点「彻底删除」再确认一次。
 *
 * 门槛只有一条且可解释：**在回收站里待了 ≥ N 天**（`deletedAt` 距今）。
 * 刻意不掺"零引用 / 长期未读 / 相似度" —— 那些是「候选页」的语义（劝你删掉**还在库里**的块），
 * 和「已经在回收站里躺了多久」是两件事，混在一个门槛里没人能预测会删掉什么。
 */

import type { RecycleItem } from '../../../services/recycleBinService'

const MS_PER_DAY = 86400000

/** 设置里可选的门槛（天）。0 = 关闭，不提供入口。 */
export const CLEANUP_DAY_OPTIONS = [0, 30, 60, 90, 180, 365] as const

/** 某条记录在回收站里已经待了多少天（向下取整）；脏时间返回 -1 */
export function ageInDays(deletedAt: number, now: number): number {
  if (!Number.isFinite(deletedAt) || !Number.isFinite(now) || deletedAt <= 0) return -1
  const days = Math.floor((now - deletedAt) / MS_PER_DAY)
  // 未来时间（时钟回拨 / 脏数据）当作"未知"，不参与清理：宁可不删，也不能把刚删的当老垃圾
  return days < 0 ? -1 : days
}

/**
 * 挑出可清理的条目：按 `deletedAt` 从老到新排序。
 * `olderThanDays <= 0` → 一律空（关闭）；`deletedAt` 缺失/未来 → 跳过。
 */
export function selectCleanupCandidates(
  items: readonly RecycleItem[],
  now: number,
  olderThanDays: number
): RecycleItem[] {
  const threshold = Number.isFinite(olderThanDays) ? Math.floor(olderThanDays) : 0
  if (threshold <= 0) return []
  const picked: Array<{ item: RecycleItem; age: number }> = []
  for (const it of items || []) {
    const age = ageInDays(it?.deletedAt, now)
    if (age >= 0 && age >= threshold) picked.push({ item: it, age })
  }
  picked.sort((a, b) => b.age - a.age)
  return picked.map((p) => p.item)
}

/** 按钮文案：把门槛与条数都摆出来，别让用户点之前不知道会勾多少 */
export function cleanupButtonText(count: number, olderThanDays: number): string {
  return `🧹 选中 ≥${olderThanDays} 天的 ${count} 条`
}

/** 勾选后的提示：说清"还没删"，下一步要他亲手确认 */
export function cleanupNoticeText(count: number, olderThanDays: number): string {
  return `已勾选 ${count} 条（在回收站里待了 ≥${olderThanDays} 天）。核对后点「彻底删除」再确认 —— 在此之前什么都没删。`
}
