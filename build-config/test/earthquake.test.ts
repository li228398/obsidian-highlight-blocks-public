/**
 * 知识地震（主题突发 / 标签突发）口径回归。
 * 锁死这些不变量：
 *   - 突发判定用「主题计数 vs 主题平均」的相对量，均匀分布不得报地震
 *   - 时间窗之外的块不参与（宽限期不能被忽略）
 *   - 余震按「主震后同主题按天聚合」，幅度随条数增长
 *   - 震级文案/配色五档边界（0.5/0.7/1.0/1.5/2.0）
 */
import { describe, it, expect } from '@jest/globals'
import {
  detectEarthquakes,
  calculateAftershocks,
  getEarthquakeStats,
  detectTagEarthquakes,
  getTagEarthquakeStats,
  getMagnitudeLabel,
  getMagnitudeColor,
  EarthquakeEvent,
} from '../../src/core/earthquake'
import { HighlightBlock } from '../../src/types'

const HOUR = 3600_000

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: partial.content ?? '正文',
    theme: partial.theme ?? '',
    tags: partial.tags ?? [],
    filePath: 'note.md',
    lineNumber: 1,
    createdAt: partial.createdAt ?? Date.now(),
    updatedAt: partial.updatedAt ?? Date.now(),
    ...partial,
  } as HighlightBlock
}

/** n 个同主题、刚刚创建的块 */
function sameTheme(theme: string, n: number, prefix = theme): HighlightBlock[] {
  return Array.from({ length: n }, (_, i) => mkBlock({ id: `${prefix}-${i}`, theme }))
}

describe('detectEarthquakes - 主题突发', () => {
  it('单主题压倒性活跃时判为一次主震，受影响的块数 = 该主题块数', () => {
    const blocks = [...sameTheme('联邦', 10), ...sameTheme('欧盟', 2)]
    const events = detectEarthquakes(blocks, 24)

    expect(events).toHaveLength(1)
    expect(events[0].theme).toBe('联邦')
    expect(events[0].type).toBe('main')
    // 平均 = 12/2 = 6；(10-6)/6 = 0.666… → 0.67
    expect(events[0].magnitude).toBe(0.67)
    expect(events[0].affectedBlocks).toHaveLength(10)
    // depth 钳在 10
    expect(events[0].depth).toBe(10)
  })

  it('主题分布均匀时不得报地震（相对量判定，不是绝对条数）', () => {
    const blocks = [...sameTheme('A', 6), ...sameTheme('B', 6), ...sameTheme('C', 6)]
    expect(detectEarthquakes(blocks, 24)).toEqual([])
  })

  it('窗口外的块不参与统计', () => {
    const old = [...sameTheme('联邦', 20), ...sameTheme('欧盟', 1)].map((b) => ({
      ...b,
      createdAt: Date.now() - 30 * HOUR,
    }))
    expect(detectEarthquakes(old, 24)).toEqual([])
    // 放宽到 48 小时之后才可见（平均 10.5 → (20-10.5)/10.5 ≈ 0.9）
    expect(detectEarthquakes(old, 48).map((e) => e.theme)).toEqual(['联邦'])
  })

  it('createdAt 为 ISO 字符串时同样参与窗口过滤', () => {
    const isoNow = new Date(Date.now() - HOUR).toISOString()
    const blocks = sameTheme('联邦', 10).map((b) => ({ ...b, createdAt: isoNow as any }))
    const events = detectEarthquakes([...blocks, ...sameTheme('欧盟', 1)], 24)
    expect(events.map((e) => e.theme)).toEqual(['联邦'])
  })

  it('多个主题同时突发时按震级倒序，最多 5 条', () => {
    // 4 个主题 → 平均 25；40 条主题震级 (40-25)/25 = 0.6，达到阈值
    const blocks = [
      ...sameTheme('A', 40),
      ...sameTheme('B', 40),
      ...sameTheme('C', 10),
      ...sameTheme('D', 10),
    ]
    const events = detectEarthquakes(blocks, 24)
    expect(events).toHaveLength(2)
    expect(events.map((e) => e.theme).sort()).toEqual(['A', 'B'])
    expect(events[0].magnitude).toBeGreaterThanOrEqual(events[1].magnitude)
    expect(events.length).toBeLessThanOrEqual(5)
  })

  it('空输入返回空数组', () => {
    expect(detectEarthquakes([], 24)).toEqual([])
  })
})

describe('calculateAftershocks - 主震后的同主题涟漪', () => {
  const mainQuake: EarthquakeEvent = {
    id: 'q-1',
    timestamp: 0,
    magnitude: 1,
    theme: '联邦',
    affectedBlocks: [],
    type: 'main',
    depth: 2,
    epicenter: { x: 0, y: 0 },
  }

  it('按「主震后按天」聚合，震级 = 条数 / 主震 depth × 0.5', () => {
    const t1 = new Date('2026-10-18T10:00:00').getTime()
    const t2 = new Date('2026-10-19T10:00:00').getTime()
    const t3 = new Date('2026-10-20T10:00:00').getTime()
    const blocks = [
      mkBlock({ id: 'a1', theme: '联邦', createdAt: t1 }),
      mkBlock({ id: 'a2', theme: '联邦', createdAt: t2 }),
      mkBlock({ id: 'a3', theme: '联邦', createdAt: t3 }),
    ]
    const result = calculateAftershocks(mainQuake, blocks)

    expect(result).toHaveLength(1)
    expect(result[0].type).toBe('aftershock')
    expect(result[0].affectedBlocks).toEqual(['a3'])
    expect(result[0].magnitude).toBe(0.25) // 1 / max(2,1) * 0.5
    expect(result[0].depth).toBe(1)
    expect(result[0].theme.startsWith('联邦 · ')).toBe(true)
  })

  it('主震后同一天多条 → 合成一条余震且震级更高', () => {
    // 5 个块 → 中位数取 times[2]，主震之后剩 2 个且同一天
    const at = (d: string) => new Date(d).getTime()
    const blocks = [
      mkBlock({ id: 'a1', theme: '联邦', createdAt: at('2026-10-18T10:00:00') }),
      mkBlock({ id: 'a2', theme: '联邦', createdAt: at('2026-10-19T08:00:00') }),
      mkBlock({ id: 'a3', theme: '联邦', createdAt: at('2026-10-19T09:00:00') }),
      mkBlock({ id: 'a4', theme: '联邦', createdAt: at('2026-10-19T10:00:00') }),
      mkBlock({ id: 'a5', theme: '联邦', createdAt: at('2026-10-19T11:00:00') }),
    ]
    const result = calculateAftershocks(mainQuake, blocks)
    expect(result).toHaveLength(1)
    expect(result[0].affectedBlocks).toHaveLength(2)
    expect(result[0].magnitude).toBe(0.5) // 2 / 2 * 0.5
  })

  it('同主题只有 1 个块、或主震之后再无新块时返回空', () => {
    expect(calculateAftershocks(mainQuake, [mkBlock({ id: 'only', theme: '联邦' })])).toEqual([])
    const onlyBefore = [
      mkBlock({ id: 'b1', theme: '联邦', createdAt: 1 }),
      mkBlock({ id: 'b2', theme: '联邦', createdAt: 1 }),
    ]
    expect(calculateAftershocks(mainQuake, onlyBefore)).toEqual([])
  })

  it('其它主题的块不参与余震', () => {
    const blocks = [
      mkBlock({ id: 'a1', theme: '联邦', createdAt: 1 }),
      mkBlock({ id: 'a2', theme: '联邦', createdAt: 2 }),
      mkBlock({ id: 'a3', theme: '联邦', createdAt: 3 }),
      mkBlock({ id: 'x1', theme: '欧盟', createdAt: 4 }),
      mkBlock({ id: 'x2', theme: '欧盟', createdAt: 5 }),
    ]
    const result = calculateAftershocks(mainQuake, blocks)
    expect(result.flatMap((e) => e.affectedBlocks)).toEqual(['a3'])
  })
})

describe('detectTagEarthquakes - 标签突发', () => {
  it('高频标签被判定为标签地震，低频标签被过滤', () => {
    const blocks = [
      ...Array.from({ length: 6 }, (_, i) => mkBlock({ id: `x${i}`, tags: ['x'] })),
      mkBlock({ id: 'y1', tags: ['y'] }),
    ]
    const events = detectTagEarthquakes(blocks, 3)

    expect(events).toHaveLength(1)
    expect(events[0].tag).toBe('x')
    expect(events[0].affectedBlocks).toHaveLength(6)
    expect(events[0].depth).toBe(6)
    // 平均 7/2 = 3.5；(6-3.5)/3.5 = 0.714… → 0.71
    expect(events[0].magnitude).toBe(0.71)
  })

  it('没有标签、或块都在窗口外时返回空', () => {
    expect(detectTagEarthquakes([mkBlock({ id: 'n1' })], 3)).toEqual([])
    const old = Array.from({ length: 6 }, (_, i) =>
      mkBlock({ id: `o${i}`, tags: ['x'], createdAt: Date.now() - 10 * 24 * HOUR }),
    )
    expect(detectTagEarthquakes(old, 3)).toEqual([])
  })

  it('一个块带多个标签时，每个标签各计一次', () => {
    const blocks = Array.from({ length: 4 }, (_, i) => mkBlock({ id: `m${i}`, tags: ['a', 'b'] }))
    const stats = getTagEarthquakeStats(blocks)
    // 4 个标签计数 a=4、b=4 → 平均 4 → 震级 0，均不达阈值
    expect(stats.events).toEqual([])
    expect(stats.windowDays).toBe(3)
    expect(stats.strongest).toBe(0)
  })
})

describe('getEarthquakeStats / 震级展示', () => {
  it('汇总只统计主震，strongest 取最大震级', () => {
    const blocks = [
      ...sameTheme('A', 40),
      ...sameTheme('B', 40),
      ...sameTheme('C', 10),
      ...sameTheme('D', 10),
    ]
    const stats = getEarthquakeStats(blocks)
    expect(stats.totalEvents).toBe(2)
    expect(stats.mainQuakes).toBe(2)
    expect(stats.aftershocks).toBe(0)
    expect(stats.strongestMagnitude).toBe(0.6)
    expect(stats.recentEvents.length).toBeLessThanOrEqual(5)
  })

  it('空库统计全为 0，不产生 NaN / -Infinity', () => {
    const stats = getEarthquakeStats([])
    expect(stats).toEqual({
      totalEvents: 0,
      mainQuakes: 0,
      aftershocks: 0,
      strongestMagnitude: 0,
      recentEvents: [],
    })
  })

  it('震级文案五档边界（含等号）', () => {
    expect(getMagnitudeLabel(2.0)).toBe('特大地震')
    expect(getMagnitudeLabel(1.99)).toBe('大地震')
    expect(getMagnitudeLabel(1.5)).toBe('大地震')
    expect(getMagnitudeLabel(1.49)).toBe('中强地震')
    expect(getMagnitudeLabel(1.0)).toBe('中强地震')
    expect(getMagnitudeLabel(0.99)).toBe('中等地震')
    expect(getMagnitudeLabel(0.7)).toBe('中等地震')
    expect(getMagnitudeLabel(0.69)).toBe('小地震')
    expect(getMagnitudeLabel(0.5)).toBe('小地震')
    expect(getMagnitudeLabel(0.49)).toBe('微震')
  })

  it('震级配色与文案档位对齐（同一套阈值）', () => {
    expect(getMagnitudeColor(2.0)).toBe('#dc2626')
    expect(getMagnitudeColor(1.5)).toBe('#ef4444')
    expect(getMagnitudeColor(1.0)).toBe('#f97316')
    expect(getMagnitudeColor(0.7)).toBe('#f59e0b')
    expect(getMagnitudeColor(0.5)).toBe('#eab308')
    expect(getMagnitudeColor(0.4)).toBe('#84cc16')
  })
})
