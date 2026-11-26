import { getUserPersona } from '../../src/services/memoriaStatsService'
import { HighlightBlock } from '../../src/types'

const mk = (over: Partial<HighlightBlock>): HighlightBlock => ({
  id: 'b',
  content: 'x',
  filePath: 'f',
  fileName: 'f',
  tags: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  lastAccessedAt: null,
  fileModifiedAt: Date.now(),
  lastModifiedAt: Date.now(),
  copiedCount: 0,
  lastCopiedAt: null,
  referenceCount: 0,
  isFavorite: false,
  ...over,
})

describe('getUserPersona (统计视图·用户画像)', () => {
  it('空块 → 新手画像 + 无维度', () => {
    const p = getUserPersona([])
    expect(p.archetype).toBe('新手上路')
    expect(p.dimensions).toEqual([])
    expect(p.hasMoodData).toBe(false)
  })

  it('夜间采集者：多数块在深夜 + 长连击', () => {
    const blocks: HighlightBlock[] = []
    // 连续 15 天，每天 22-23 点
    for (let i = 0; i < 15; i++) {
      const d = new Date(2026, 6, 1 + i, 22, 30)
      blocks.push(mk({ id: 'b' + i, createdAt: d.getTime(), tags: ['读书'], theme: '读书' }))
    }
    const p = getUserPersona(blocks)
    expect(p.archetype).toBe('夜间采集者')
    expect(p.highlights.some(h => h.label === '最长连击' && h.value === '15 天')).toBe(true)
    expect(p.dimensions.some(d => d.key === 'habit')).toBe(true)
  })

  it('金句收藏家：短内容为主', () => {
    const blocks: HighlightBlock[] = []
    for (let i = 0; i < 10; i++) {
      blocks.push(mk({ id: 's' + i, createdAt: new Date(2026, 6, 1 + i, 10).getTime(), content: '短句', tags: ['a'], theme: 'a' }))
    }
    const p = getUserPersona(blocks)
    expect(p.archetype).toBe('金句收藏家')
  })

  it('复盘维度：复制/评分/日记统计正确', () => {
    const blocks = [
      mk({ id: 'c1', createdAt: new Date(2026, 6, 1, 10).getTime(), copiedCount: 7, userRating: 3, diary: [{ id: 'd1', text: 'hi', createdAt: 1 }] }),
      mk({ id: 'c2', createdAt: new Date(2026, 6, 2, 10).getTime(), copiedCount: 2, userRating: 2 }),
    ]
    const p = getUserPersona(blocks)
    const review = p.dimensions.find(d => d.key === 'review')!
    expect(review.metrics.find(m => m.label === '总复制次数')!.value).toBe('9 次')
    expect(review.metrics.find(m => m.label === '已评分块')!.value).toBe('2 个')
    expect(review.metrics.find(m => m.label === '日记产出')!.value).toBe('1 篇')
  })

  it('有情绪数据时追加 mood 维度', () => {
    const blocks = [mk({ id: 'm1', createdAt: new Date(2026, 6, 1, 10).getTime() })]
    const mood = { '2026-07-01': { mood: '平静', intensity: 3 }, '2026-07-02': { mood: '愉悦', intensity: 4 } }
    const p = getUserPersona(blocks, mood)
    expect(p.hasMoodData).toBe(true)
    expect(p.dimensions.some(d => d.key === 'mood')).toBe(true)
  })

  it('无情绪数据时无 mood 维度', () => {
    const p = getUserPersona([mk({ id: 'm1', createdAt: Date.now() })])
    expect(p.hasMoodData).toBe(false)
    expect(p.dimensions.some(d => d.key === 'mood')).toBe(false)
  })

  it('知识联结者：高被引块触发 badges + 被引统计', () => {
    const blocks = [
      mk({ id: 'r1', createdAt: new Date(2026, 6, 1, 10).getTime(), referenceCount: 5, theme: '读书' }),
      mk({ id: 'r2', createdAt: new Date(2026, 6, 2, 10).getTime(), referenceCount: 4, theme: '读书' }),
      mk({ id: 'r3', createdAt: new Date(2026, 6, 3, 10).getTime(), referenceCount: 1, theme: '读书' }),
    ]
    const p = getUserPersona(blocks)
    expect(p.badges).toContain('知识联结者')
    const review = p.dimensions.find(d => d.key === 'review')!
    expect(review.metrics.find(m => m.label === '被引次数')!.value).toBe('10 次')
    expect(review.metrics.find(m => m.label === '高影响力块')!.value).toBe('2 个')
  })

  it('highlights 含主题数与被引次数', () => {
    const blocks = [
      mk({ id: 'h1', createdAt: new Date(2026, 6, 1, 10).getTime(), theme: 'a', referenceCount: 2 }),
      mk({ id: 'h2', createdAt: new Date(2026, 6, 2, 10).getTime(), theme: 'b' }),
    ]
    const p = getUserPersona(blocks)
    expect(p.highlights.some(h => h.label === '主题数' && h.value === '2 个')).toBe(true)
    expect(p.highlights.some(h => h.label === '被引次数' && h.value === '2 次')).toBe(true)
  })

  it('成长维度：本月/上月对比 + 环比文案', () => {
    const now = new Date()
    const y = now.getFullYear(), m = now.getMonth()
    const blocks: HighlightBlock[] = []
    // 本月 3 个、上月 1 个
    for (let i = 0; i < 3; i++) blocks.push(mk({ id: 't' + i, createdAt: new Date(y, m, 3 + i, 10).getTime(), theme: 'a' }))
    blocks.push(mk({ id: 'lm', createdAt: new Date(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, 15, 10).getTime(), theme: 'a' }))
    const p = getUserPersona(blocks)
    const growth = p.dimensions.find(d => d.key === 'growth')!
    expect(growth.metrics.find(mt => mt.label === '本月新增')!.value).toBe('3 个')
    expect(growth.metrics.find(mt => mt.label === '上月新增')!.value).toBe('1 个')
    expect(growth.metrics.find(mt => mt.label === '环比变化')!.value).toContain('多')
    expect(p.highlights.some(h => h.label === '本月新增' && h.value === '3 个')).toBe(true)
  })

  it('专注维度：单主题高占比判定主题深耕者', () => {
    const blocks: HighlightBlock[] = []
    for (let i = 0; i < 12; i++) blocks.push(mk({ id: 'f' + i, createdAt: new Date(2026, 6, 1 + i, 9).getTime(), theme: '写作', tags: ['写作'] }))
    const p = getUserPersona(blocks)
    const pref = p.dimensions.find(d => d.key === 'preference')!
    expect(pref.metrics.find(mt => mt.label === '专注类型')!.value).toBe('主题深耕者')
    expect(p.badges).toContain('主题深耕者')
  })

  it('小数据量仍给温和标签初露锋芒', () => {
    const blocks = [mk({ id: 'one', createdAt: new Date(2026, 6, 1, 10).getTime(), theme: 'a' })]
    const p = getUserPersona(blocks)
    expect(p.badges).toContain('初露锋芒')
  })
})
