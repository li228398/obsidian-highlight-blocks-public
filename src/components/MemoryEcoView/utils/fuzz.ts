/**
 * 复习间隔抖动（fuzz）—— 2026-10-20 第 4 步新增。
 *
 * ## 为什么需要它
 * FSRS 的输出是**确定性**的：同一天学的 20 张卡、点同样评分，会得到完全相同的间隔。
 * 结果是今天学 20 张 → 7 天后 20 张一起到期 → 14 天后又是 20 张，形成周期性「雪崩日」。
 * Anki 默认就给间隔加随机抖动（fuzz）来削这个峰，这不是玄学，是排程的基本卫生。
 *
 * ## 为什么用确定性种子而不是 Math.random
 * `nextReview` 会被反复重算（迁移、修复、批量刷新都会走同一段代码）。若用随机数，
 * 同一张卡每次重算都会得到不同的到期日，卡会慢慢漂移，用户会觉得"日期自己乱动"。
 * 这里用 `blockId + 间隔天数` 做种子：**同一张卡、同一间隔，永远抖到同一个地方**。
 *
 * ## 规则（对齐 Anki）
 * - 间隔 < 2.5 天不抖（学习期/短期卡本来就该准时）；
 * - 抖动幅度 ±5%；
 * - 结果不小于 1 天。
 */

/**
 * FNV-1a 32 位散列 + murmur3 finalizer → [0, 1) 的确定性伪随机数。
 *
 * 只用 FNV 不够：block-0 / block-1 这类只差末字符的种子，散列低位相关性很强，
 * 取模后几乎落在同一个桶里（实测 40 张卡只抖出 2 个天数，等于没抖）。
 * 末尾这一步 avalanche 混合就是为了把这个偏差打散。
 */
function seededUnit(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  h ^= h >>> 15
  h = Math.imul(h, 2246822507) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 3266489909) >>> 0
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/**
 * 给间隔（天）加抖动。
 * @param days 原始间隔（天，可为小数）
 * @param seed 稳定种子（通常传 blockId）
 * @param pct 抖动比例，默认 0.05 = ±5%
 */
export function fuzzInterval(days: number, seed: string, pct = 0.05): number {
  if (!Number.isFinite(days) || days <= 0) return days
  if (days < 2.5) return days
  const delta = days * pct
  // 把天数并进种子：同一张卡在 10 天和 20 天时抖到不同位置，但各自稳定
  const r = seededUnit(`${seed}|${Math.round(days)}`)
  const jitter = (r * 2 - 1) * delta
  return Math.max(1, days + jitter)
}

/** 抖完再取整（间隔对外一律是整数天） */
export function fuzzIntervalInt(days: number, seed: string, pct = 0.05): number {
  return Math.max(1, Math.round(fuzzInterval(days, seed, pct)))
}
