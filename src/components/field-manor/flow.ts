/**
 * 水情三态（T6.1）
 * ------------------------------------------------------------------
 * 汛期 = 雨来得猛（连续 3 天日进料 > P75）；枯水 = 断流（连续 7 天 0 进料）。
 * 这两态要**真的改界面**（汛期收起暂放、枯水把去处折起来），否则它只是个装饰性 pill。
 *
 * 三条防抖 / 防骗规矩：
 *   1. **3 天冷却**：状态切换后 3 天内不再翻，避免在阈值附近来回跳（用户会以为坏了）。
 *   2. **不足 4 周用兜底阈值**（日均 ≥5 = 汛 / 7 天 0 = 枯），并**明说"兜底"**，
 *      不拿 3 天样本算 P75 冒充"你的基线"。
 *   3. 纯函数、不碰 React / obsidian，jest 直接测。
 */

export type WaterState = 'flood' | 'normal' | 'dry'

export interface WaterInput {
  /** 日进料数，index 0 = 今天、1 = 昨天…… 建议长度 90（近 3 个月） */
  daily: number[]
  /** 上次水情写入时刻（ms）；用于 3 天冷却 */
  changedAt?: number
  /** 当前已记录的水情（冷却期内沿用它） */
  current?: WaterState
  now: number
}

export interface WaterInfo {
  /** 最终采用的状态（已过冷却） */
  state: WaterState
  /** 本次算出来的原始状态（未过冷却），调试用 */
  raw: WaterState
  /** 可用周数（daily 长度 / 7，封顶 4） */
  weeks: number
  /** 是否仍在 3 天冷却里（此时 state 沿用 current） */
  cooled: boolean
  /** 判定依据的一句话（直接可显示给用户） */
  reason: string
  /** 近 7 天日均 */
  avg7: number
  /** P75 基线（不足 4 周时为 undefined） */
  p75?: number
}

const DAY = 86400000
const COOLDOWN = 3 * DAY

/** 分位数（线性插值，够用且可预测） */
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0
  const s = [...values].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return s[lo]
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

export function deriveWaterState(input: WaterInput): WaterInfo {
  const daily = input.daily.filter((n) => typeof n === 'number' && isFinite(n) && n >= 0)
  const last7 = daily.slice(0, 7)
  const avg7 = last7.length ? last7.reduce((a, b) => a + b, 0) / last7.length : 0
  const weeks = Math.min(4, Math.floor(daily.length / 7))

  let raw: WaterState = 'normal'
  let reason = ''
  let p75: number | undefined

  if (weeks < 4) {
    // 兜底：样本不够就别装懂
    if (last7.length === 7 && last7.every((n) => n === 0)) {
      raw = 'dry'
      reason = '连续 7 天没有新料（不足 4 周，用兜底阈值判枯水）'
    } else if (avg7 >= 5) {
      raw = 'flood'
      reason = `日均进料 ${avg7.toFixed(1)} 块（不足 4 周，用兜底阈值判汛期）`
    } else {
      reason = `日均进料 ${avg7.toFixed(1)} 块，平水（样本不足 4 周，暂不判汛/枯）`
    }
  } else {
    const base = quantile(daily, 0.75)
    p75 = base
    const flood3 = daily.slice(0, 3).length === 3 && daily.slice(0, 3).every((n) => n > base)
    if (flood3) {
      raw = 'flood'
      reason = `连续 3 天进料都超过平常（基线 ${base.toFixed(1)} 块/天）`
    } else if (last7.length === 7 && last7.every((n) => n === 0)) {
      raw = 'dry'
      reason = '连续 7 天没有新料'
    } else {
      reason = `日均进料 ${avg7.toFixed(1)} 块，在平常范围内`
    }
  }

  // 冷却：切换后 3 天内沿用上一次的状态，避免阈值附近来回跳
  const cooled = !!input.changedAt && input.now - input.changedAt < COOLDOWN && !!input.current
  const state: WaterState = cooled ? (input.current as WaterState) : raw

  return { state, raw, weeks, cooled, reason, avg7, p75 }
}

/** 界面上的一句话标题 */
export function waterLabel(s: WaterState): string {
  return s === 'flood' ? '汛期' : s === 'dry' ? '枯水' : '平水'
}

/** 界面上的一句话建议（三态各自的"现在该干什么"） */
export function waterAdvice(s: WaterState): string {
  if (s === 'flood') return '来得猛：先连判几块，暂放区先收起'
  if (s === 'dry') return '断流了：先去旧料翻一翻，别硬写'
  return '节奏正常：按水位办事就行'
}
