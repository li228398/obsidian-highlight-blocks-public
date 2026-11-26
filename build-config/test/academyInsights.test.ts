/**
 * 学院洞察（2026-11-10）回归：标签层级树 / 分布 / 按月时间变化。
 *
 * 锁死三件事：
 *  1) 层级保留任意深度的原始路径，count 按「块」去重（一个块多个同根标签只算 1 人）
 *  2) 分布里「每块标签数」体现多标签，「层级深度」体现 '/' 分层，占比允许 > 100%（可多选）
 *  3) 时间走势只认 createdAt 且只落近 N 月桶；无效 / 过早时间戳既不入桶也不伪造「新兴」
 */
import { describe, it, expect } from '@jest/globals'
import {
  buildAcademyTagTree,
  computeTagDistribution,
  computeDomainTimeline,
} from '../../src/views/HealthCenterView/HealthReportView/utils/academyInsights'
import { HighlightBlock } from '../../src/types'

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: '正文',
    theme: '',
    tags: [],
    filePath: 'note.md',
    fileName: 'note.md',
    lineNumber: 1,
    createdAt: partial.createdAt ?? Date.now(),
    updatedAt: partial.updatedAt ?? Date.now(),
    ...partial,
  } as HighlightBlock
}

describe('buildAcademyTagTree - 原始标签层级', () => {
  it('保留任意深度路径，count 按块去重（同块两个同根标签只算 1 人）', () => {
    const tree = buildAcademyTagTree([
      mkBlock({ id: 'a', tags: ['编程/前端/框架'] }),
      mkBlock({ id: 'b', tags: ['编程/前端', '编程/后端'] }),
      mkBlock({ id: 'c', tags: ['设计'] }),
    ])
    expect(tree.map(r => r.name)).toEqual(['编程', '设计'])
    const bc = tree[0]
    expect(bc.count).toBe(2) // a + b，不是 3 条路径
    expect(bc.children.map(c => c.name)).toEqual(['前端', '后端'])
    expect(bc.children[0].count).toBe(2) // a + b 都到「编程/前端」
    expect(bc.children[0].children[0].name).toBe('框架')
    expect(bc.children[0].children[0].path).toBe('编程/前端/框架')
    expect(bc.children[0].children[0].count).toBe(1)
    expect(bc.children[1].count).toBe(1)
  })

  it('脏标签（空串 / 全空格 / 分隔符两侧空格）不产生野节点', () => {
    const tree = buildAcademyTagTree([
      mkBlock({ id: 'x', tags: [' / ', '', '编程 / 前端'] }),
    ])
    expect(tree).toHaveLength(1)
    expect(tree[0].path).toBe('编程')
    expect(tree[0].children).toHaveLength(1)
    expect(tree[0].children[0].path).toBe('编程/前端')
  })

  it('父节点 count ≥ 子节点，但不必等于子节点之和（多标签可重叠）', () => {
    const tree = buildAcademyTagTree([
      mkBlock({ id: 'a', tags: ['编程/前端', '编程/后端'] }),
    ])
    expect(tree[0].count).toBe(1)
    expect(tree[0].children.reduce((s, c) => s + c.count, 0)).toBe(2)
  })

  it('空库返回空树', () => {
    expect(buildAcademyTagTree([])).toEqual([])
  })
})

describe('computeTagDistribution - 多标签与层级分布', () => {
  const blocks = [
    mkBlock({ id: 'a', tags: ['编程/前端/框架', '设计'] }),
    mkBlock({ id: 'b', tags: ['编程'] }),
    mkBlock({ id: 'c', tags: [] }),
  ]

  it('每块标签数分 0 / 1 / 2 / 3+ 四档，覆盖率按有标签的块算', () => {
    const d = computeTagDistribution(blocks, buildAcademyTagTree(blocks))
    expect(d.total).toBe(3)
    expect(d.tagged).toBe(2)
    expect(d.coverage).toBe(67)
    expect(d.perBlock.map(p => p.count)).toEqual([1, 1, 1, 0])
  })

  it('层级深度是漏斗：写到 2 层的块数 ≤ 写到 1 层的块数', () => {
    const d = computeTagDistribution(blocks, buildAcademyTagTree(blocks))
    expect(d.maxDepth).toBe(3)
    expect(d.depths.map(x => x.depth)).toEqual([1, 2, 3])
    expect(d.depths[0].blocks).toBe(2) // a + b
    expect(d.depths[1].blocks).toBe(1) // 只有 a
    expect(d.depths[2].blocks).toBe(1)
    expect(d.depths[0].paths).toBe(2) // 编程 / 设计
  })

  it('一级领域占比按块去重，共现来自多标签', () => {
    const d = computeTagDistribution(blocks, buildAcademyTagTree(blocks))
    expect(d.shares).toEqual([
      { name: '编程', count: 2, pct: 67 },
      { name: '设计', count: 1, pct: 33 },
    ])
    expect(d.pairs).toEqual([{ a: '编程', b: '设计', count: 1 }])
  })

  it('空库不抛错，分布全 0', () => {
    const d = computeTagDistribution([], [])
    expect(d.total).toBe(0)
    expect(d.coverage).toBe(0)
    expect(d.shares).toEqual([])
    expect(d.pairs).toEqual([])
  })
})

describe('computeDomainTimeline - 按月时间变化', () => {
  // 固定「现在」为 2026-11-15，避免测试跨月漂移
  const now = new Date(2026, 10, 15).getTime()
  const monthTs = (back: number) => new Date(2026, 10 - back, 5).getTime()

  it('近 6 月分桶正确，只按创建月份计', () => {
    const timeline = computeDomainTimeline([
      mkBlock({ id: 'a', tags: ['编程'], createdAt: monthTs(0) }),
      mkBlock({ id: 'b', tags: ['编程'], createdAt: monthTs(1) }),
      mkBlock({ id: 'c', tags: ['设计'], createdAt: monthTs(1) }),
    ], 6, now)
    expect(timeline.labels).toEqual(['6月', '7月', '8月', '9月', '10月', '11月'])
    expect(timeline.keys).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    const bc = timeline.series.find(s => s.name === '编程')!
    expect(bc.counts).toEqual([0, 0, 0, 0, 1, 1])
    expect(bc.total).toBe(2)
    expect(bc.trend).toBe('steady')
  })

  it('本月无新增判「沉寂」，只有本月有数据判「新开」', () => {
    const timeline = computeDomainTimeline([
      mkBlock({ id: 'c', tags: ['设计'], createdAt: monthTs(1) }),
      mkBlock({ id: 'n', tags: ['新域'], createdAt: monthTs(0) }),
    ], 6, now)
    expect(timeline.series.find(s => s.name === '设计')!.trend).toBe('dormant')
    expect(timeline.series.find(s => s.name === '新域')!.trend).toBe('new')
    expect(timeline.rising).toContain('新域')
    expect(timeline.dormant).toContain('设计')
  })

  it('无效 / 过早的 createdAt 直接跳过，不挤进最早一桶、不伪造新兴', () => {
    const timeline = computeDomainTimeline([
      mkBlock({ id: 'd', tags: ['设计'], createdAt: 0 }),
      mkBlock({ id: 'e', tags: ['设计'], createdAt: new Date(2020, 0, 1).getTime() }),
      mkBlock({ id: 'f', tags: ['编程'], createdAt: monthTs(0) }),
    ], 6, now)
    expect(timeline.datedBlocks).toBe(1)
    expect(timeline.series.map(s => s.name)).toEqual(['编程'])
  })

  it('同块多个同根标签只在一个月桶里计一次', () => {
    const timeline = computeDomainTimeline([
      mkBlock({ id: 'g', tags: ['编程/前端', '编程/后端'], createdAt: monthTs(0) }),
    ], 6, now)
    expect(timeline.series[0].counts[5]).toBe(1)
    expect(timeline.series[0].total).toBe(1)
  })

  it('无标签 / 空库不产生系列，也不抛错', () => {
    expect(computeDomainTimeline([mkBlock({ id: 'h', tags: [], createdAt: monthTs(0) })], 6, now).series).toEqual([])
    expect(computeDomainTimeline([], 6, now).series).toEqual([])
  })
})
