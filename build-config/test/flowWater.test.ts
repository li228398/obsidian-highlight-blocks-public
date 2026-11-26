/**
 * 水情三态（T6.1）：三态可复现、冷却不抖、样本不足时不许装懂。
 */
import { deriveWaterState, quantile } from '../../src/components/field-manor/flow'

const DAY = 86400000
const NOW = 1_700_000_000_000
const fill = (n: number, v: number) => Array.from({ length: n }, () => v)

describe('样本不足 4 周：走兜底阈值并说明', () => {
  it('7 天全 0 → 枯水，且理由里写明是兜底', () => {
    const r = deriveWaterState({ daily: fill(7, 0), now: NOW })
    expect(r.state).toBe('dry')
    expect(r.weeks).toBe(1)
    expect(r.reason).toContain('兜底')
  })

  it('日均 ≥5 → 汛期', () => {
    const r = deriveWaterState({ daily: [...fill(7, 5)], now: NOW })
    expect(r.state).toBe('flood')
    expect(r.avg7).toBe(5)
  })

  it('日均 2 → 平水（不硬判）', () => {
    const r = deriveWaterState({ daily: [...fill(3, 2), ...fill(4, 2)], now: NOW })
    expect(r.state).toBe('normal')
    expect(r.p75).toBeUndefined()
  })
})

describe('满 4 周：用 P75 基线', () => {
  it('连续 3 天都超过 P75 → 汛期', () => {
    const daily = [...[9, 9, 9], ...fill(25, 0)]
    const r = deriveWaterState({ daily, now: NOW })
    expect(r.state).toBe('flood')
    expect(r.reason).toContain('连续 3 天')
  })

  it('连续 7 天没有新料 → 枯水', () => {
    const r = deriveWaterState({ daily: fill(28, 0), now: NOW })
    expect(r.state).toBe('dry')
  })

  it('进料平稳 → 平水', () => {
    const daily = [...fill(7, 1), ...fill(21, 2)]
    const r = deriveWaterState({ daily, now: NOW })
    expect(r.state).toBe('normal')
  })
})

describe('3 天冷却', () => {
  it('刚切过 1 天：沿用旧态，不跟着 raw 翻', () => {
    const r = deriveWaterState({
      daily: fill(28, 0), // raw = 枯水
      current: 'flood',
      changedAt: NOW - 1 * DAY,
      now: NOW,
    })
    expect(r.raw).toBe('dry')
    expect(r.state).toBe('flood')
    expect(r.cooled).toBe(true)
  })

  it('超过 3 天：冷却失效，采用新算出来的态', () => {
    const r = deriveWaterState({
      daily: fill(28, 0),
      current: 'flood',
      changedAt: NOW - 4 * DAY,
      now: NOW,
    })
    expect(r.state).toBe('dry')
    expect(r.cooled).toBe(false)
  })

  it('没有历史记录时不进冷却（第一次总是直接用算出来的）', () => {
    const r = deriveWaterState({ daily: fill(28, 0), now: NOW })
    expect(r.cooled).toBe(false)
    expect(r.state).toBe('dry')
  })
})

describe('quantile', () => {
  it('空数组返回 0，不返回 NaN', () => {
    expect(quantile([], 0.75)).toBe(0)
  })

  it('中位数取中间值', () => {
    expect(quantile([1, 2, 3], 0.5)).toBe(2)
  })
})
