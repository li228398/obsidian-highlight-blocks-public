/**
 * Easy days（轻量日）—— 2026-10-20 第 6 步新增。
 *
 * ## 解决什么
 * fuzz 只能把"同一批卡的到期日"抖开 ±5%，解决不了「你周一最忙，但周一永远堆 40 张」。
 * Easy days 允许把某些星期几标成轻量日：到期日**落在这些天就顺延到下一个非轻量日**。
 *
 * ## 三条约束
 *   ① **只往后顺延，从不提前** —— 提前复习会破坏 FSRS 算出的最优间隔；
 *   ② 最多顺延 7 天，且如果七天全是轻量日则原样返回（不能让卡永远不到期）；
 *   ③ 纯函数、按**本地日期**判断（跨时区的用户看到的"周三"必须是他自己的周三）。
 */

/** 星期几（0=周日 … 6=周六）—— 用本地时间，不用 UTC。 */
export function dayOfWeek(ts: number): number {
  return new Date(ts).getDay()
}

/**
 * 把到期时间顺延到下一个「非轻量日」。
 * @param ts 原始到期时间戳（ms）
 * @param easyDays 轻量日集合（0-6）
 */
export function avoidEasyDays(ts: number, easyDays: number[]): number {
  if (!Array.isArray(easyDays) || easyDays.length === 0) return ts
  if (easyDays.length >= 7) return ts // 七天全轻量 = 没有可用日，保持原样
  const set = new Set(easyDays)
  const d = new Date(ts)
  for (let i = 0; i < 7; i++) {
    if (!set.has(d.getDay())) break
    d.setDate(d.getDate() + 1)
  }
  return d.getTime()
}

/** 给间隔（天）算顺延后实际多出的天数，用于日志/提示。 */
export function easyDaysShift(ts: number, easyDays: number[]): number {
  const after = avoidEasyDays(ts, easyDays)
  if (after === ts) return 0
  return Math.round((after - ts) / 86400000)
}
