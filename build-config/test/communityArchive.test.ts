/**
 * 社区档案（2026-11-10）回归：12 月时间轴 / 里程碑 / 最近动静。
 *
 * 锁死：
 *  - 只按 createdAt 分月桶，无效（0）与过早时间戳既不进桶也不伪造开镇日
 *  - 近 7 / 30 天活跃按最后修改时间算，与创建时间无关
 *  - 最近动静按时间倒序，「只创建」判新建，「改过」判修改
 *  - 全程零持久化：不写 settings、不写 data.json、不存每日快照
 */
import { describe, it, expect } from '@jest/globals'
import {
  buildCommunityArchive, timeAgo, formatArchiveDate,
} from '../../src/views/HealthCenterView/HealthReportView/utils/communityArchive'
import type { CommunityData } from '../../src/views/HealthCenterView/HealthReportView/types'
import { HighlightBlock } from '../../src/types'

const DAY = 86400_000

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

function mkCommunity(blocks: HighlightBlock[]): CommunityData {
  return {
    name: '历史',
    population: blocks.length,
    avgHealth: 70,
    avgAge: 30,
    avgWordCount: 100,
    completeness: 80,
    agingCount: 0,
    fatCount: 0,
    noTagCount: 0,
    excellentCount: 0,
    newbornCount: 0,
    oneStarCount: 0,
    neverUpdatedCount: 0,
    homelessCount: 0,
    departedCount: 0,
    message: '这个社区很安静',
    blocks,
  }
}

describe('buildCommunityArchive - 12 月时间轴', () => {
  // 固定「现在」为 2026-11-15，避免测试跨月漂移
  const now = new Date(2026, 10, 15).getTime()
  const monthTs = (back: number) => new Date(2026, 10 - back, 5).getTime()

  it('近 12 月分桶正确，createdAt 为 0 的块完全跳过', () => {
    const a = buildCommunityArchive(mkCommunity([
      mkBlock({ id: 'a', title: '甲', createdAt: monthTs(0), lastModifiedAt: monthTs(0) }),
      mkBlock({ id: 'b', title: '乙', createdAt: monthTs(1), lastModifiedAt: monthTs(1) }),
      mkBlock({ id: 'c', title: '丙' }),
    ]), 12, now)
    expect(a.labels).toHaveLength(12)
    expect(a.labels[11]).toBe('11月')
    expect(a.labels[0]).toBe('12月')
    expect(a.monthlyNew[11]).toBe(1)
    expect(a.monthlyNew[10]).toBe(1)
    expect(a.monthlyNew.slice(0, 10).every(n => n === 0)).toBe(true)
    expect(a.datedBlocks).toBe(2)
    expect(a.hasTimeline).toBe(true)
  })

  it('过早的创建时间计入人口但不挤进最早一桶', () => {
    const old = new Date(2020, 0, 1).getTime()
    const a = buildCommunityArchive(mkCommunity([
      mkBlock({ id: 'a', createdAt: old, lastModifiedAt: old }),
      mkBlock({ id: 'b', createdAt: monthTs(0), lastModifiedAt: monthTs(0) }),
    ]), 12, now)
    expect(a.datedBlocks).toBe(2)
    expect(a.monthlyNew.reduce((s, n) => s + n, 0)).toBe(1)
    expect(a.milestones[0].value).toBe('2020-01-01')
  })

  it('里程碑：开镇取最早、最新入住取最新并带居民名', () => {
    const a = buildCommunityArchive(mkCommunity([
      mkBlock({ id: 'a', title: '甲', createdAt: monthTs(0), lastModifiedAt: monthTs(0) }),
      mkBlock({ id: 'b', title: '乙', createdAt: monthTs(1), lastModifiedAt: monthTs(1) }),
    ]), 12, now)
    expect(a.milestones.map(m => m.label)).toEqual(['开镇', '最新入住', '近 7 天动过', '近 30 天动过'])
    expect(a.milestones[0].value).toBe('2026-10-05')
    expect(a.milestones[1].value).toBe('2026-11-05')
    expect(a.milestones[1].detail).toBe('甲')
  })

  it('近 7 / 30 天活跃按最后修改时间算', () => {
    const a = buildCommunityArchive(mkCommunity([
      mkBlock({ id: 'a', createdAt: now - 2 * DAY, lastModifiedAt: now - 2 * DAY }),
      mkBlock({ id: 'b', createdAt: now - 20 * DAY, lastModifiedAt: now - 20 * DAY }),
      mkBlock({ id: 'c', createdAt: now - 90 * DAY, lastModifiedAt: now - 90 * DAY }),
    ]), 12, now)
    expect(a.activeLast7).toBe(1)
    expect(a.activeLast30).toBe(2)
  })

  it('最近动静按时间倒序，只创建算新建、改过算修改', () => {
    const a = buildCommunityArchive(mkCommunity([
      mkBlock({ id: 'old', title: '旧', createdAt: now - 10 * DAY, lastModifiedAt: now - 10 * DAY }),
      mkBlock({ id: 'edited', title: '改', createdAt: now - 20 * DAY, lastModifiedAt: now - DAY }),
      mkBlock({ id: 'new', title: '新', createdAt: now - 2 * DAY, lastModifiedAt: now - 2 * DAY }),
    ]), 12, now)
    expect(a.recent.map(r => r.block.id)).toEqual(['edited', 'new', 'old'])
    expect(a.recent[0].kind).toBe('修改')
    expect(a.recent[1].kind).toBe('新建')
  })

  it('空社区不抛错、不伪造时间轴与里程碑', () => {
    const a = buildCommunityArchive(mkCommunity([]), 12, now)
    expect(a.hasTimeline).toBe(false)
    expect(a.monthlyNew).toEqual(Array(12).fill(0))
    expect(a.recent).toEqual([])
    expect(a.milestones.map(m => m.label)).toEqual(['近 7 天动过', '近 30 天动过'])
  })
})

describe('timeAgo / formatArchiveDate', () => {
  const now = new Date(2026, 10, 15).getTime()

  it('刚刚 / 分钟 / 小时 / 天 / 超过 30 天回退到日期', () => {
    expect(timeAgo(now, now)).toBe('刚刚')
    expect(timeAgo(now - 3 * 60_000, now)).toBe('3 分钟前')
    expect(timeAgo(now - 5 * 60 * 60_000, now)).toBe('5 小时前')
    expect(timeAgo(now - 5 * DAY, now)).toBe('5 天前')
    expect(timeAgo(now - 60 * DAY, now)).toBe(formatArchiveDate(now - 60 * DAY))
  })

  it('未来时间不产生负数', () => {
    expect(timeAgo(now + DAY, now)).toBe('刚刚')
  })
})
