/**
 * 小镇档案（2026-11-10）回归：增长时间轴 / 体检快照 / 编年史 / 回看范围。
 *
 * 锁死：
 *  - 复用已有 healthSnapshots 与 buildChronicle，不新增任何持久化
 *  - 快照不足两条时 delta 为 null，绝不编造趋势
 *  - 按月分桶只认 createdAt，无效 / 过早时间戳不进桶
 *  - sliceArchiveMonths 只裁视图，不改原数组
 */
import { describe, it, expect } from '@jest/globals'
import {
  buildTownArchive, sliceArchiveMonths, formatArchiveDate,
} from '../../src/views/HealthCenterView/HealthReportView/utils/townArchive'
import type { CacheData } from '../../src/views/HealthCenterView/HealthReportView/types'
import { HighlightBlock } from '../../src/types'

const DAY = 86400_000
const NOW = new Date(2026, 10, 15).getTime()
const monthTs = (back: number) => new Date(2026, 10 - back, 5).getTime()

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: '正文',
    theme: '',
    tags: [],
    filePath: 'note.md',
    fileName: 'note.md',
    lineNumber: 1,
    createdAt: 0,
    updatedAt: 0,
    lastModifiedAt: 0,
    ...partial,
  } as HighlightBlock
}

function mkCache(overrides: Partial<CacheData> = {}): CacheData {
  return {
    lastUpdated: NOW,
    overallHealth: 72,
    population: 3,
    communityCount: 2,
    townAge: 0,
    weather: 'sunny',
    avgAge: 30,
    avgWordCount: 120,
    completeness: 80,
    updateScore: 0,
    tagCoverage: 70,
    ratingAvg: 2.5,
    ratedCount: 2,
    unratedCount: 1,
    excellentCount: 1,
    homelessCount: 0,
    agingCount: 0,
    fatCount: 0,
    communities: [],
    distressedResidents: [],
    honorWall: [],
    healthSnapshots: [],
    similarityGroups: [],
    ...overrides,
  } as CacheData
}

const build = (blocks: HighlightBlock[], cache = mkCache(), deletedBlocks: any[] = []) =>
  buildTownArchive({ blocks, cache, deletedBlocks, months: 12, now: NOW })

describe('buildTownArchive - 增长与建镇', () => {
  it('近 12 月分桶正确，createdAt 为 0 的块跳过', () => {
    const a = build([
      mkBlock({ id: 'a', createdAt: monthTs(0), lastModifiedAt: monthTs(0) }),
      mkBlock({ id: 'b', createdAt: monthTs(1), lastModifiedAt: monthTs(1) }),
      mkBlock({ id: 'c' }),
    ])
    expect(a.labels).toHaveLength(12)
    expect(a.labels[11]).toBe('11月')
    expect(a.monthlyNew[11]).toBe(1)
    expect(a.monthlyNew[10]).toBe(1)
    expect(a.datedBlocks).toBe(2)
    expect(a.hasTimeline).toBe(true)
    expect(a.foundedAt).toBe(monthTs(1))
    expect(a.townDays).toBeGreaterThan(0)
  })

  it('活跃按 lastModifiedAt 单独统计，不改新增桶', () => {
    const a = build([
      mkBlock({ id: 'a', createdAt: monthTs(6), lastModifiedAt: monthTs(0) }),
    ])
    expect(a.monthlyNew[5]).toBe(1)
    expect(a.monthlyNew[11]).toBe(0)
    expect(a.monthlyActive[11]).toBe(1)
  })

  it('cache.townAge 优先于从建镇日推算', () => {
    const a = build([mkBlock({ id: 'a', createdAt: monthTs(0) })], mkCache({ townAge: 999 }))
    expect(a.townDays).toBe(999)
  })
})

describe('buildTownArchive - 体检快照与变化', () => {
  it('最近两次快照的心情 / 人口差', () => {
    const a = build([], mkCache({
      healthSnapshots: [
        { date: '2026-10-01', overallHealth: 60, population: 10 },
        { date: '2026-11-01', overallHealth: 72, population: 14 },
      ],
    }))
    expect(a.snapshots).toHaveLength(2)
    expect(a.healthDelta).toBe(12)
    expect(a.populationDelta).toBe(4)
  })

  it('快照不足两条时 delta 为 null，不编造趋势', () => {
    expect(build([], mkCache({ healthSnapshots: [{ date: '2026-11-01', overallHealth: 70, population: 10 }] })).healthDelta).toBeNull()
    expect(build([], mkCache()).populationDelta).toBeNull()
  })

  it('快照带出编年史，含建镇与当下里程碑', () => {
    const a = build(
      [mkBlock({ id: 'a', createdAt: monthTs(1) })],
      mkCache({ healthSnapshots: [{ date: '2026-11-01', overallHealth: 70, population: 1 }] }),
    )
    const kinds = a.chronicle.map(e => e.kind)
    expect(kinds).toContain('founded')
    expect(kinds).toContain('snapshot')
    expect(kinds).toContain('milestone')
    expect(a.chronicle[0].kind).toBe('founded') // 时间正序
  })
})

describe('sliceArchiveMonths / formatArchiveDate', () => {
  it('只裁视图，不改原数组', () => {
    const a = build([mkBlock({ id: 'a', createdAt: monthTs(0) })])
    const w = sliceArchiveMonths(a, 3)
    expect(w.labels).toEqual(['9月', '10月', '11月'])
    expect(w.monthlyNew[2]).toBe(1)
    expect(a.labels).toHaveLength(12)
  })

  it('日期格式 YYYY-MM-DD', () => {
    expect(formatArchiveDate(new Date(2026, 10, 5).getTime())).toBe('2026-11-05')
  })
})

describe('空库', () => {
  it('不抛错、时间轴为空、编年史为空', () => {
    // 桩必须同时把人口清零：buildChronicle 见到 population>0 会写「当下小镇」里程碑
    const a = build([], mkCache({ population: 0, excellentCount: 0, homelessCount: 0 }))
    expect(a.hasTimeline).toBe(false)
    expect(a.monthlyNew).toEqual(Array(12).fill(0))
    expect(a.chronicle).toEqual([])
    expect(a.foundedAt).toBeNull()
  })
})
