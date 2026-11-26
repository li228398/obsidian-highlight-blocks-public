/**
 * S0 口径锁定测试（2026-11-09）
 *
 * 目的：把「老龄化 / 字数偏多 / 字数偏少 / 更新少 / 未评分 / 无标签」这些阈值钉死。
 * 重构前同一批筛选散在 3 个文件、口径互相打架（>200 字 / >500 字 / metrics 档位），
 * 谁改了一处都不会被发现。这里每个边界都精确到 1 天 / 1 字，改动必须同步改测试。
 */
import { calculateHealthMetrics } from '../../src/core/healthCalculations'
import {
  RESIDENT_FILTER_BY_KEY,
  applyResidentFilters,
  filterKeyOf,
} from '../../src/views/HealthCenterView/HealthReportView/utils/residentFilters'
import {
  isDistressedResident,
  isExcellentResident,
  isThinResident,
  residentReason,
} from '../../src/views/HealthCenterView/HealthReportView/utils/residentClassify'
import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()

function mk(over: Partial<HighlightBlock> = {}): HighlightBlock {
  return {
    id: 'hl-1',
    content: '中'.repeat(120),
    tags: ['测试'],
    theme: '历史',
    title: '一个标题',
    createdAt: NOW - 10 * DAY,
    updatedAt: NOW - DAY,
    updateCount: 3,
    filePath: 'a.md',
    fileName: 'a.md',
    lineNumber: 1,
    ...over,
  } as unknown as HighlightBlock
}

const hit = (key: keyof typeof RESIDENT_FILTER_BY_KEY, over: Partial<HighlightBlock> = {}) => {
  const b = mk(over)
  return RESIDENT_FILTER_BY_KEY[key].test(b, calculateHealthMetrics(b, 0))
}

describe('老龄化：≥90 天（第 90 天起算）', () => {
  it('89 天仍是青年，不命中', () => {
    expect(hit('aging', { createdAt: NOW - 89 * DAY })).toBe(false)
  })
  it('90 天命中（旧实现用 >90，正好漏掉这一天，S0 已修正）', () => {
    expect(hit('aging', { createdAt: NOW - 90 * DAY })).toBe(true)
  })
})

describe('字数偏多：≥300 字（metrics 肥胖档起点）', () => {
  it('299 字不命中', () => {
    expect(hit('fat', { content: '中'.repeat(299) })).toBe(false)
  })
  it('300 字命中', () => {
    expect(hit('fat', { content: '中'.repeat(300) })).toBe(true)
  })
})

describe('字数偏少：1–49 字；0 字归属「正文空白」', () => {
  it('0 字不算偏少', () => {
    expect(isThinResident(mk({ content: '' }))).toBe(false)
    expect(RESIDENT_FILTER_BY_KEY.empty.test(mk({ content: '' }), calculateHealthMetrics(mk({ content: '' }), 0))).toBe(true)
  })
  it('1 字命中', () => expect(isThinResident(mk({ content: '中' }))).toBe(true))
  it('49 字命中', () => expect(isThinResident(mk({ content: '中'.repeat(49) }))).toBe(true))
  it('50 字不命中', () => expect(isThinResident(mk({ content: '中'.repeat(50) }))).toBe(false))
})

describe('更新少：从未更新，或超过 30 天没动', () => {
  it('updateCount=0 命中', () => {
    expect(hit('rarelyUpdated', { updateCount: 0, updatedAt: NOW - DAY })).toBe(true)
  })
  it('更新过但最后更新在 40 天前 → 命中', () => {
    expect(hit('rarelyUpdated', { updateCount: 2, updatedAt: NOW - 40 * DAY })).toBe(true)
  })
  it('更新过且昨天刚动 → 不命中', () => {
    expect(hit('rarelyUpdated', { updateCount: 2, updatedAt: NOW - DAY })).toBe(false)
  })
})

describe('未评分 / 无标签 / 无家可归', () => {
  it('没打星命中，3 星不命中', () => {
    expect(hit('unrated')).toBe(true)
    expect(hit('unrated', { userRating: 3 } as Partial<HighlightBlock>)).toBe(false)
  })
  it('tags 不是数组（脏数据）时按「无标签」处理', () => {
    // safeTags 只认数组，非数组一律降级为空 —— 宁可提示"缺标签"，也不让脏数据混过筛选
    expect(hit('noTag', { tags: '政治' } as unknown as Partial<HighlightBlock>)).toBe(true)
    expect(hit('noTag', { tags: [] })).toBe(true)
    expect(hit('noTag', { tags: ['政治'] })).toBe(false)
  })
  it('theme 为空算无家可归', () => {
    expect(hit('homeless', { theme: '' })).toBe(true)
    expect(hit('homeless', { theme: '历史' })).toBe(false)
  })
})

describe('分类判定', () => {
  it('空白正文 → reason=empty 且属于待助', () => {
    const b = mk({ content: '' })
    const m = calculateHealthMetrics(b, 0)
    expect(residentReason(b, m)).toBe('empty')
    expect(isDistressedResident(b, m)).toBe(true)
  })
  it('缺标签 → reason=defect', () => {
    const b = mk({ tags: [] })
    const m = calculateHealthMetrics(b, 0)
    expect(residentReason(b, m)).toBe('defect')
    expect(isDistressedResident(b, m)).toBe(true)
  })
  it('3 星 → 优秀', () => {
    const b = mk({ userRating: 3 } as Partial<HighlightBlock>)
    expect(isExcellentResident(b, calculateHealthMetrics(b, 0))).toBe(true)
  })
})

describe('标签兼容与统一入口', () => {
  it('中文标签映射到 key，未知值回落「全部」', () => {
    expect(filterKeyOf('字数偏多')).toBe('fat')
    expect(filterKeyOf('正文字数为0')).toBe('empty')
    expect(filterKeyOf('已经不存在的筛选项')).toBe('all')
    expect(filterKeyOf('')).toBe('all')
  })

  it('applyResidentFilters 能命中标签与正文', () => {
    const items = [mk({ id: 'a', content: '郡县制的起源' }), mk({ id: 'b', content: '完全无关的内容' })]
    const byContent = applyResidentFilters({
      items,
      getBlock: b => b,
      getMetrics: b => calculateHealthMetrics(b, 0),
      search: '郡县制',
    })
    expect(byContent.map(b => b.id)).toEqual(['a'])

    const byTag = applyResidentFilters({
      items,
      getBlock: b => b,
      getMetrics: b => calculateHealthMetrics(b, 0),
      search: '测试',
    })
    expect(byTag).toHaveLength(2)
  })

  it('applyResidentFilters 支持列表项自带 metrics，不再重算', () => {
    const b = mk({ id: 'c' })
    let called = 0
    const out = applyResidentFilters({
      items: [{ block: b, metrics: calculateHealthMetrics(b, 0) }],
      getBlock: it => it.block,
      getMetricsOfItem: it => { called++; return it.metrics },
      filter: '老龄化',
    })
    expect(out).toHaveLength(0)
    expect(called).toBe(1)
  })
})
