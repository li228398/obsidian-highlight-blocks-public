import { avoidEasyDays, dayOfWeek, easyDaysShift } from '../../src/components/MemoryEcoView/utils/easyDays'

/** 本地时间构造（避免 UTC 时区把星期算歪） */
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0).getTime()

describe('avoidEasyDays（轻量日顺延）', () => {
  // 2026-10-20 是周二
  const tue = local(2026, 10, 20)
  const wed = local(2026, 10, 21)

  it('2026-10-20 确实是周二（用例前提）', () => {
    expect(dayOfWeek(tue)).toBe(2)
  })

  it('未设置轻量日 → 原样返回', () => {
    expect(avoidEasyDays(tue, [])).toBe(tue)
  })

  it('落在轻量日 → 顺延到下一个非轻量日', () => {
    // 周二设为轻量 → 顺延到周三
    expect(avoidEasyDays(tue, [2])).toBe(wed)
  })

  it('不在轻量日 → 不动（绝不提前）', () => {
    const thu = local(2026, 10, 22)
    expect(avoidEasyDays(thu, [2])).toBe(thu)
    // 顺延后的时间戳只会变大
    expect(avoidEasyDays(tue, [2])).toBeGreaterThan(tue)
  })

  it('连续轻量日会连跳（周二 + 周三 → 跳到周四）', () => {
    const thu = local(2026, 10, 22)
    expect(avoidEasyDays(tue, [2, 3])).toBe(thu)
  })

  it('七天全选 → 原样返回（否则卡永远不到期）', () => {
    expect(avoidEasyDays(tue, [0, 1, 2, 3, 4, 5, 6])).toBe(tue)
  })

  it('easyDaysShift 报出顺延天数', () => {
    expect(easyDaysShift(tue, [2])).toBe(1)
    expect(easyDaysShift(tue, [2, 3])).toBe(2)
    expect(easyDaysShift(tue, [])).toBe(0)
  })

  it('跨周也能正确顺延（周日轻量）', () => {
    const sat = local(2026, 10, 24)
    const sun = local(2026, 10, 25)
    const mon = local(2026, 10, 26)
    expect(dayOfWeek(sun)).toBe(0)
    expect(avoidEasyDays(sun, [0])).toBe(mon)
    expect(avoidEasyDays(sat, [0])).toBe(sat)
  })
})
