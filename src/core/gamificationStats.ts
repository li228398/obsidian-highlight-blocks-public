/**
 * 游戏化子系统（知识田野 / 小镇居民 / 记忆森林）共享的纯统计工具。
 * 只放「行为等价、可安全复用」的纯函数，不引入任何 UI 或副作用，便于单测与三套复用。
 *
 * 抽取边界说明（避免改行为，刻意不合并的部分）：
 *  - 标签树：森林用嵌套 Record（buildTagTree），小镇用数组 + representatives + 公共根前缀下沉
 *    （buildTagHierarchy），返回结构与语义不同，强行合并会改行为，故不在此处合并。
 *  - 趋势预测：森林用「本月 vs 上月环比」（classifyTrend），田野用 linreg 线性预测（ratio 分三态），
 *    算法不同，故 classifyTrend 仅覆盖环比这一同构实现，田野保留原逻辑。
 */

export type TrendDir = 'rising' | 'falling' | 'stable'

/**
 * 最长连续记录天数（max streak）。
 * 入参为去重后的日期字符串数组（如 YYYY-MM-DD，可字典序排序）。
 * 与原 memoriaStatsService 中两处内联实现行为等价：日期串在 UTC 午夜解析，
 * 相邻差恒为整数天，Math.round 仅兜底浮点/DST，不影响结果。空数组返回 0。
 */
export function computeMaxStreak(dateStrs: string[]): number {
  const dates = [...dateStrs].sort()
  if (dates.length === 0) return 0
  let maxStreak = 1
  let cur = 1
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1]).getTime()
    const curr = new Date(dates[i]).getTime()
    const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24))
    if (diffDays === 1) {
      cur++
      if (cur > maxStreak) maxStreak = cur
    } else {
      cur = 1
    }
  }
  return maxStreak
}

/**
 * 环比趋势三态：curr vs prev。
 * - prev > 0：change = round((curr-prev)/prev*100)，按阈值分 rising/falling/stable；
 * - prev == 0 且 curr > 0：视为 rising，change = 100；
 * - 都为 0：stable，change = 0。
 * 与 memoriaStatsService.getClimateData 的 tempTrend 逻辑行为等价。
 */
export function classifyTrend(
  curr: number,
  prev: number,
  upThreshold = 10,
  downThreshold = -10,
): { change: number; trend: TrendDir } {
  if (prev > 0) {
    const change = Math.round(((curr - prev) / prev) * 100)
    const trend: TrendDir = change > upThreshold ? 'rising' : change < downThreshold ? 'falling' : 'stable'
    return { change, trend }
  }
  if (curr > 0) return { change: 100, trend: 'rising' }
  return { change: 0, trend: 'stable' }
}
