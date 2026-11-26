/**
 * 回收站半自动清理（2026-11-16）
 *
 * 这条链最容易出事的地方只有两个：
 *  1. **边界算错** → 刚删的东西被当成老垃圾（彻底删除不可恢复，错一次就是档案丢失）；
 *  2. **门槛 0 没关住** → 用户没开这个功能，却被勾了一堆。
 * 所以测试全压在边界与"关闭态"上。
 */
import { describe, it, expect } from '@jest/globals'
import {
  ageInDays,
  selectCleanupCandidates,
  cleanupButtonText,
  cleanupNoticeText,
} from '../../src/views/RecycleBinView/utils/cleanupPolicy'

const DAY = 86400000
const NOW = 1_800_000_000_000
const item = (id: string, ageDays: number | null) => ({ id, deletedAt: ageDays === null ? undefined : NOW - ageDays * DAY }) as any

describe('ageInDays', () => {
  it('按整天向下取整', () => {
    expect(ageInDays(NOW - 90 * DAY, NOW)).toBe(90)
    expect(ageInDays(NOW - 90 * DAY + 1, NOW)).toBe(89) // 差 1 毫秒不到 90 天，就不能算 90 天
    expect(ageInDays(NOW, NOW)).toBe(0)
  })

  it('未来时间 / 脏值 → -1（不参与清理）', () => {
    expect(ageInDays(NOW + DAY, NOW)).toBe(-1) // 时钟回拨也不能把刚删的当老垃圾
    expect(ageInDays(0, NOW)).toBe(-1)
    expect(ageInDays(NaN, NOW)).toBe(-1)
  })
})

describe('selectCleanupCandidates', () => {
  const items = [item('old', 200), item('edge', 90), item('near', 89), item('fresh', 1), item('noDate', null)]

  it('门槛 90 天：正好 90 天要算，89 天不算；缺时间的跳过', () => {
    expect(selectCleanupCandidates(items, NOW, 90).map((i) => i.id)).toEqual(['old', 'edge'])
  })

  it('从老到新排序（先给你看最该清的）', () => {
    const ids = selectCleanupCandidates([item('a', 100), item('b', 300), item('c', 95)], NOW, 90).map((i) => i.id)
    expect(ids).toEqual(['b', 'a', 'c'])
  })

  it('门槛 0 / 负数 / NaN → 一律不选（关闭态不能"默认全选"）', () => {
    expect(selectCleanupCandidates(items, NOW, 0)).toEqual([])
    expect(selectCleanupCandidates(items, NOW, -5)).toEqual([])
    expect(selectCleanupCandidates(items, NOW, NaN)).toEqual([])
  })

  it('空列表 / 未来时间都不炸', () => {
    expect(selectCleanupCandidates([], NOW, 90)).toEqual([])
    expect(selectCleanupCandidates([item('future', -10)], NOW, 90)).toEqual([])
  })
})

describe('文案', () => {
  it('按钮同时说清天数与条数', () => {
    expect(cleanupButtonText(7, 90)).toContain('90')
    expect(cleanupButtonText(7, 90)).toContain('7')
  })

  it('提示必须写明"还没删"，避免被当成自动清理', () => {
    const text = cleanupNoticeText(7, 90)
    expect(text).toContain('7')
    expect(text).toContain('彻底删除')
    expect(text).toContain('什么都没删')
  })
})
