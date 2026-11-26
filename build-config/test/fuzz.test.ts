import { fuzzInterval, fuzzIntervalInt } from '../../src/components/MemoryEcoView/utils/fuzz'

describe('fuzzInterval（复习间隔抖动）', () => {
  it('短间隔（< 2.5 天）不抖动', () => {
    expect(fuzzInterval(1, 'a')).toBe(1)
    expect(fuzzInterval(2, 'a')).toBe(2)
    expect(fuzzInterval(2.4, 'a')).toBe(2.4)
  })

  it('长间隔抖动幅度不超过 ±5%', () => {
    for (const days of [3, 7, 30, 120, 365]) {
      for (let i = 0; i < 50; i++) {
        const out = fuzzInterval(days, `block-${i}`)
        expect(out).toBeGreaterThanOrEqual(days * 0.95 - 1e-9)
        expect(out).toBeLessThanOrEqual(days * 1.05 + 1e-9)
      }
    }
  })

  it('同一张卡、同一间隔 → 结果稳定（重算不会漂移）', () => {
    const a1 = fuzzInterval(30, 'block-x')
    const a2 = fuzzInterval(30, 'block-x')
    expect(a1).toBe(a2)
    expect(fuzzIntervalInt(30, 'block-x')).toBe(fuzzIntervalInt(30, 'block-x'))
  })

  it('不同卡会抖到不同位置（能打散同期堆叠）', () => {
    // 30 天 ±5% = ±1.5 天，取整后只能落在 29~32 四天里 —— 这是 Anki 同理的物理上限，
    // 不是缺陷。所以这里断言「至少 3 个桶」（没打散的话只会是 1 个桶）。
    const small = new Set<number>()
    for (let i = 0; i < 40; i++) small.add(fuzzIntervalInt(30, `block-${i}`))
    expect(small.size).toBeGreaterThanOrEqual(3)

    // 长间隔的抖动空间更大，应能铺开更多桶（120 天 ±6 天）
    const big = new Set<number>()
    for (let i = 0; i < 60; i++) big.add(fuzzIntervalInt(120, `block-${i}`))
    expect(big.size).toBeGreaterThanOrEqual(8)
  })

  it('结果至少 1 天，且整数化后仍是正数', () => {
    expect(fuzzInterval(2.5, 'edge')).toBeGreaterThanOrEqual(1)
    expect(fuzzIntervalInt(2.5, 'edge')).toBeGreaterThanOrEqual(1)
    expect(fuzzIntervalInt(0.5, 'edge')).toBeGreaterThanOrEqual(1)
  })

  it('非法输入原样返回，不炸', () => {
    expect(fuzzInterval(NaN, 'x')).toBeNaN()
    expect(fuzzInterval(0, 'x')).toBe(0)
    expect(fuzzInterval(-5, 'x')).toBe(-5)
  })
})
