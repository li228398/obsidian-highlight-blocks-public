import { TIME } from '../../../constants'

/**
 * 「距冻结还剩几天」—— 徽标 / 顶部预警计数 / 行内倒计时三处共用的**唯一实现**。
 *
 * 为什么抽出来：三处原先各写一遍同样的算式。取整方式（`Math.ceil`）一旦有人改了一处，
 * 就会出现"徽标说还剩 3 天、顶部预警说还剩 4 天"这种自相矛盾 —— 而"距冻结 X 天"
 * 正是用户判断"要不要现在抢救"的唯一依据。
 *
 * 语义：**已冻结（≤0）返回 ≤0**，调用方自己决定"不显示"还是"已冻上"。
 * 掉落时间未知（`fallenAt` 为空）返回 0 —— 视为"没有倒计时"，避免算出 `Infinity`。
 */
export function daysUntilFreeze(
  fallenAt: number | undefined | null,
  sinkShallowDays: number,
  now: number = Date.now(),
): number {
  if (!fallenAt) return 0
  return Math.ceil((sinkShallowDays * TIME.MS_PER_DAY - (now - fallenAt)) / TIME.MS_PER_DAY)
}