/**
 * 口径一致性测试（2026-11-09，S3 收尾）
 *
 * 背景：重构前同一批居民在不同页面判成不同结果 ——
 *   「字数偏多」在三处分别按 metrics 肥胖档 / >200 字 / >500 字判，UI 文案又写「>500字」。
 *   S0 已把这些收敛到 utils/residentFilters 的唯一实现，但当时没有测试锁住；
 *   这里补上边界与「筛选口径 == 统计口径」的断言，防止以后再漂。
 */
import {
  applyResidentFilters,
  countByFilter,
  matchResidentFilter,
  filterKeyOf,
} from '../../src/views/HealthCenterView/HealthReportView/utils/residentFilters'
import { calculateHealthMetrics } from '../../src/core/healthCalculations'
import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000
const body = (n: number) => '字'.repeat(n)

function mk(over: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    content: body(120),
    tags: ['标签'],
    theme: '主题',
    title: '标题',
    createdAt: Date.now() - 10 * DAY,
    updateCount: 1,
    userRating: null,
    ...over,
  } as unknown as HighlightBlock
}

describe('「字数偏多」口径：≥300 字（微胖 + 肥胖两档）', () => {
  const blocks = [
    mk({ id: 'n299', content: body(299) }),
    mk({ id: 'n300', content: body(300) }),
    mk({ id: 'n499', content: body(499) }),
    mk({ id: 'n500', content: body(500) }),
    mk({ id: 'n1200', content: body(1200) }),
  ]

  it('299 不算，300 / 499 / 500 / 1200 都算', () => {
    const hit = applyResidentFilters({
      items: blocks,
      getBlock: b => b,
      getMetrics: calculateHealthMetrics,
      filter: '字数偏多',
    }).map(b => b.id)
    expect(hit).toEqual(['n300', 'n499', 'n500', 'n1200'])
  })

  it('筛选口径与统计口径必须给出同一个数字（社区卡上的数 == 点进去看到的条数）', () => {
    const listed = applyResidentFilters({
      items: blocks,
      getBlock: b => b,
      getMetrics: calculateHealthMetrics,
      filter: '字数偏多',
    }).length
    expect(countByFilter(blocks, calculateHealthMetrics, ['fat']).fat).toBe(listed)
  })

  it('单条判定与列表筛选同源', () => {
    blocks.forEach(b => {
      const byList = applyResidentFilters({
        items: [b], getBlock: x => x, getMetrics: calculateHealthMetrics, filter: '字数偏多',
      }).length === 1
      expect(matchResidentFilter('字数偏多', b, calculateHealthMetrics(b))).toBe(byList)
    })
  })
})

describe('「老龄化」口径：创建 ≥90 天', () => {
  const at = (days: number) => mk({ id: `d${days}`, createdAt: Date.now() - Math.round((days + 0.5) * DAY) })
  const blocks = [at(89), at(90), at(200)]

  it('89 天不算，90 天与更久都算', () => {
    const hit = applyResidentFilters({
      items: blocks,
      getBlock: b => b,
      getMetrics: calculateHealthMetrics,
      filter: '老龄化',
    }).map(b => b.id)
    expect(hit).toEqual(['d90', 'd200'])
    expect(countByFilter(blocks, calculateHealthMetrics, ['aging']).aging).toBe(2)
  })
})

describe('「完整度低」与「缺元数据」是两个不同口径，不要混用', () => {
  it('完整度低 = metrics 分 <50；缺元数据 = 主题/标签/标题缺一', () => {
    // 主题与标签齐、但标题是首行兜底 → 完整度不缺，元数据缺
    const noUserTitle = mk({ id: 'titleonly', theme: '甲', tags: ['t'], title: '' })
    // 主题与标签都缺 → 两者都命中
    const bare = mk({ id: 'bare', theme: '', tags: [], title: '有标题' })

    const low = applyResidentFilters({
      items: [noUserTitle, bare], getBlock: b => b, getMetrics: calculateHealthMetrics, filter: '完整度低',
    }).map(b => b.id)
    const defect = applyResidentFilters({
      items: [noUserTitle, bare], getBlock: b => b, getMetrics: calculateHealthMetrics, filter: '缺元数据',
    }).map(b => b.id)

    expect(low).toContain('bare')
    expect(defect.length).toBeGreaterThanOrEqual(1)
    // 至少有一个居民只命中其中一个口径 —— 这正是重构前被判成「同一件事」的地方
    expect(JSON.stringify(low.sort())).not.toBe(JSON.stringify(defect.sort()))
  })
})

describe('筛选值兼容', () => {
  it('未知 / 空 / 已删除的筛选值退回「全部」', () => {
    expect(filterKeyOf('')).toBe('all')
    expect(filterKeyOf(undefined)).toBe('all')
    expect(filterKeyOf('这个筛选项已经不存在了')).toBe('all')
    expect(filterKeyOf('字数偏多')).toBe('fat')
  })

  it('「全部」不筛掉任何人', () => {
    const blocks = [mk({ id: 'a' }), mk({ id: 'b', content: body(2000) })]
    expect(applyResidentFilters({
      items: blocks, getBlock: b => b, getMetrics: calculateHealthMetrics, filter: '全部',
    })).toHaveLength(2)
  })
})
