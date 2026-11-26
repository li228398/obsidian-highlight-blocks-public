/** 05-S2 按需：年度回顾改点按钮才算，且不受 range / 筛选影响 */
import {
  buildMilestones,
  computeStreak,
  computeYearReview,
  type YearReviewInput,
} from '../../src/views/GrowthTrajectoryView/yearReview'
import type { MemoryLogEntry } from '../../src/core/memoryLog'

const NOW = new Date(2026, 5, 15, 12, 0, 0) // 2026-06-15

const entry = (day: string, kind: string): MemoryLogEntry => ({
  ts: Date.parse(`${day}T10:00:00`),
  kind,
} as MemoryLogEntry)

const input = (): YearReviewInput => ({
  collCount: {
    '2026-01-02': 1,
    '2026-01-03': 2,
    '2026-06-14': 3,
    '2025-12-30': 99, // 去年，必须被排除
  },
  interCount: {
    '2026-01-02': 2,
    '2026-06-15': 1,
    '2025-11-01': 50, // 去年，必须被排除
  },
  entries: [
    entry('2026-01-02', 'review'),
    entry('2026-06-14', 'roam'),
    entry('2026-06-14', 'review'),
    entry('2025-12-30', 'mood'), // 去年，必须被排除
  ],
})

describe('05-S2 年度回顾按需计算', () => {
  it('只算今年：去年数据不进采集数 / 互动数 / 复习数', () => {
    const r = computeYearReview(input(), [
      { ts: Date.parse('2026-03-01T09:00:00') },
      { ts: Date.parse('2025-03-01T09:00:00') },
    ], NOW)
    expect(r.year).toBe(2026)
    expect(r.blocks).toBe(6) // 1 + 2 + 3
    expect(r.interactions).toBe(3)
    expect(r.reviewCount).toBe(1)
  });

  it('高频动作按次数降序且最多 3 项', () => {
    const r = computeYearReview(input(), [], NOW)
    expect(r.topKinds[0].kind).toBe('review')
    expect(r.topKinds[0].count).toBe(2)
    expect(r.topKinds.length).toBeLessThanOrEqual(3)
  });

  it('最长连续记录天数与里程碑都基于今年的 key', () => {
    const r = computeYearReview(input(), [], NOW)
    expect(r.longestStreak).toBe(2) // 2026-01-02 / 01-03 连续
    expect(r.milestones.every((m) => m.dateKey.startsWith('2026-'))).toBe(true)
  });

  it('空数据返回全零，不抛错', () => {
    const r = computeYearReview({ collCount: {}, interCount: {}, entries: [] }, [], NOW)
    expect(r.blocks).toBe(0)
    expect(r.interactions).toBe(0)
    expect(r.longestStreak).toBe(0)
    expect(r.milestones).toHaveLength(0)
  });

  it('computeStreak 连续三天得 3，中断后重新计数', () => {
    expect(computeStreak(['2026-01-01', '2026-01-02', '2026-01-03']).longestStreak).toBe(3)
    expect(computeStreak(['2026-01-01', '2026-01-03']).longestStreak).toBe(1)
    expect(computeStreak([]).longestStreak).toBe(0)
  });

  it('buildMilestones 跨过阈值才补里程碑，且按日期排序', () => {
    const ms = buildMilestones({ '2026-01-02': 1, '2026-01-03': 10 }, [])
    expect(ms.length).toBeGreaterThanOrEqual(2)
    expect(ms[0].dateKey <= ms[ms.length - 1].dateKey).toBe(true)
  });
})
