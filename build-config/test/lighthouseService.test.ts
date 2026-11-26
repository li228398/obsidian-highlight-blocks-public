/**
 * 灯塔（高级搜索）核心口径回归。
 * 锁死：
 *   - 8 档时间轴边界含等号；未来时间与非法时间戳要有确定落档（不能落空）
 *   - 空查询返回全部块（召回门限由 Modal 层负责），排序只由 recency 决定
 *   - 单字查询（<2 字被倒排忽略）必须靠子串兜底召回，不能漏
 *   - 未命中任何维度的块不进结果
 *   - 条件行 OR→AND→NOT 三段式合并；未填完的条件行不生效
 *   - 留存 / 历史存 localStorage，**必须**统一重置，且损坏数据要能自愈
 */
import { describe, it, expect, beforeEach } from '@jest/globals'
import {
  TIME_BUCKETS,
  bucketOf,
  rankLighthouse,
  DEFAULT_WEIGHTS,
  getLighthouseKeeps,
  isKept,
  saveLighthouseKeep,
  updateLighthouseKeepNote,
  removeLighthouseKeep,
  getLighthouseHistory,
  saveLighthouseHistory,
  clearLighthouseHistory,
  parseQueryTokens,
  splitQuery,
  countTokenHits,
  isFilterRowActive,
  applyStructuredFilters,
  matchFilterRow,
  searchLighthouse,
  searchLighthouseRanked,
  FilterRow,
} from '../../src/services/lighthouseService'
import { SearchIndex } from '../../src/services/searchService'
import { HighlightBlock } from '../../src/types'

const HOUR = 3600_000
const DAY = 24 * HOUR

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: partial.content ?? '正文',
    title: partial.title ?? '',
    theme: partial.theme ?? '',
    tags: partial.tags ?? [],
    filePath: 'note.md',
    fileName: 'note.md',
    lineNumber: 1,
    createdAt: partial.createdAt ?? Date.now(),
    updatedAt: partial.updatedAt ?? Date.now(),
    ...partial,
  } as HighlightBlock
}

beforeEach(() => {
  localStorage.clear()
})

describe('bucketOf - 8 档时间轴', () => {
  const NOW = new Date('2026-10-25T12:00:00').getTime()

  it('注册表是 8 档、由新到老、order 递减排他', () => {
    expect(TIME_BUCKETS).toHaveLength(8)
    expect(TIME_BUCKETS.map((b) => b.key)).toEqual([
      'justnow',
      'today',
      'recent',
      'week',
      'month',
      'halfyear',
      'lastyear',
      'old',
    ])
    expect(TIME_BUCKETS.map((b) => b.order)).toEqual([7, 6, 5, 4, 3, 2, 1, 0])
    expect(TIME_BUCKETS[TIME_BUCKETS.length - 1].maxMs).toBeNull()
  })

  it('每一档的上界都含等号（边界留给更近的一档）', () => {
    expect(bucketOf(NOW, NOW).key).toBe('justnow')
    expect(bucketOf(NOW - HOUR, NOW).key).toBe('justnow')
    expect(bucketOf(NOW - HOUR - 1, NOW).key).toBe('today')
    expect(bucketOf(NOW - DAY, NOW).key).toBe('today')
    expect(bucketOf(NOW - DAY - 1, NOW).key).toBe('recent')
    expect(bucketOf(NOW - 3 * DAY, NOW).key).toBe('recent')
    expect(bucketOf(NOW - 3 * DAY - 1, NOW).key).toBe('week')
    expect(bucketOf(NOW - 7 * DAY, NOW).key).toBe('week')
    expect(bucketOf(NOW - 7 * DAY - 1, NOW).key).toBe('month')
    expect(bucketOf(NOW - 30 * DAY, NOW).key).toBe('month')
    expect(bucketOf(NOW - 30 * DAY - 1, NOW).key).toBe('halfyear')
    expect(bucketOf(NOW - 180 * DAY, NOW).key).toBe('halfyear')
    expect(bucketOf(NOW - 180 * DAY - 1, NOW).key).toBe('lastyear')
    expect(bucketOf(NOW - 365 * DAY, NOW).key).toBe('lastyear')
    expect(bucketOf(NOW - 365 * DAY - 1, NOW).key).toBe('old')
  })

  it('未来时间落「刚刚」，非法时间戳兜底「往年」（不返回 undefined）', () => {
    expect(bucketOf(NOW + 10 * DAY, NOW).key).toBe('justnow')
    expect(bucketOf(NaN, NOW).key).toBe('old')
    expect(bucketOf(undefined as any, NOW).key).toBe('old')
  })
})

describe('rankLighthouse - 召回与排序', () => {
  it('空查询返回全部块，只按时间档排序，关键词/语义分恒为 0', () => {
    const blocks = [
      mkBlock({ id: 'now', content: '甲', createdAt: Date.now() }),
      mkBlock({ id: 'd40', content: '乙', createdAt: Date.now() - 40 * DAY }),
      mkBlock({ id: 'd200', content: '丙', createdAt: Date.now() - 200 * DAY }),
    ]
    const index = new SearchIndex()
    index.buildIndex(blocks)

    const ranked = rankLighthouse(blocks, index, '')
    expect(ranked.map((r) => r.block.id)).toEqual(['now', 'd40', 'd200'])
    for (const r of ranked) {
      expect(r.recallReason).toEqual(['fuzzy'])
      expect(r.keywordScore).toBe(0)
      expect(r.semanticScore).toBe(0)
      expect(r.score).toBeCloseTo(DEFAULT_WEIGHTS.recency * r.recencyScore, 6)
    }
    expect(ranked[0].recencyScore).toBe(1) // justnow order=7
  })

  it('单字查询（倒排忽略 <2 字）靠子串兜底召回，且给到 0.15 的关键词下限', () => {
    const blocks = [
      mkBlock({ id: 'hit', content: '床前明月光，疑是地上霜' }),
      mkBlock({ id: 'miss', content: '完全无关的另一段内容' }),
    ]
    const index = new SearchIndex()
    index.buildIndex(blocks)

    const ranked = rankLighthouse(blocks, index, '床')
    expect(ranked.map((r) => r.block.id)).toEqual(['hit'])
    expect(ranked[0].recallReason).toContain('keyword')
    expect(ranked[0].score).toBeGreaterThanOrEqual(0.15 * DEFAULT_WEIGHTS.keyword)
  })

  it('未命中任何维度的块不进结果（不刷屏）', () => {
    const blocks = [
      mkBlock({ id: 'a', content: '明朝内阁制度' }),
      mkBlock({ id: 'b', content: '今天天气不错' }),
    ]
    const index = new SearchIndex()
    index.buildIndex(blocks)
    const ranked = rankLighthouse(blocks, index, '内阁')
    expect(ranked.some((r) => r.block.id === 'b')).toBe(false)
  })

  it('topN 截断；topN<=0 时返回全部', () => {
    const blocks = Array.from({ length: 5 }, (_, i) => mkBlock({ id: `k${i}`, content: '关键词命中的正文' }))
    const index = new SearchIndex()
    index.buildIndex(blocks)

    expect(rankLighthouse(blocks, index, '关键词', { topN: 2 })).toHaveLength(2)
    expect(rankLighthouse(blocks, index, '关键词', { topN: 0 })).toHaveLength(5)
  })

  it('脏数据（tags 为对象 / content 为数字 / theme 为对象）不抛错', () => {
    const blocks = [
      mkBlock({ id: 'd1', tags: { bad: 1 } as any, content: 123 as any }),
      mkBlock({ id: 'd2', theme: { bad: 1 } as any, title: 456 as any }),
    ]
    const index = new SearchIndex()
    const run = () => rankLighthouse(blocks, index, '测试')
    expect(run).not.toThrow()
    expect(Array.isArray(run())).toBe(true)
  })
})

describe('灯塔留存库 / 搜索历史（localStorage）', () => {
  it('留存：新增置顶、同块重复保存去重、可改备注、可移除', () => {
    expect(getLighthouseKeeps()).toEqual([])

    saveLighthouseKeep('b1', '第一次')
    saveLighthouseKeep('b2')
    expect(getLighthouseKeeps().map((k) => k.blockId)).toEqual(['b2', 'b1'])
    expect(isKept('b1')).toBe(true)
    expect(isKept('b9')).toBe(false)

    saveLighthouseKeep('b1', '再来一次')
    const keeps = getLighthouseKeeps()
    expect(keeps).toHaveLength(2)
    expect(keeps[0].blockId).toBe('b1')
    expect(keeps[0].note).toBe('再来一次')

    updateLighthouseKeepNote('b1', '')
    expect(getLighthouseKeeps()[0].note).toBeUndefined()

    expect(removeLighthouseKeep('b1').map((k) => k.blockId)).toEqual(['b2'])
  })

  it('损坏的 localStorage 数据自愈为空数组，不抛错', () => {
    localStorage.setItem('highlight-blocks-lighthouse-keeps', '{不是 JSON')
    expect(getLighthouseKeeps()).toEqual([])
    localStorage.setItem('highlight-blocks-lighthouse-keeps', JSON.stringify([{ nope: 1 }, { blockId: 'ok' }]))
    expect(getLighthouseKeeps()).toEqual([{ blockId: 'ok' }])
  })

  it('历史：去重置顶、最多 5 条、空白词不写入、可清空', () => {
    saveLighthouseHistory('甲')
    saveLighthouseHistory('甲')
    saveLighthouseHistory('乙')
    expect(getLighthouseHistory()).toEqual(['乙', '甲'])

    saveLighthouseHistory('   ')
    expect(getLighthouseHistory()).toEqual(['乙', '甲'])

    for (const t of ['1', '2', '3', '4', '5']) saveLighthouseHistory(t)
    expect(getLighthouseHistory()).toHaveLength(5)
    expect(getLighthouseHistory()[0]).toBe('5')

    expect(clearLighthouseHistory()).toEqual([])
    expect(getLighthouseHistory()).toEqual([])
  })
})

describe('查询解析 / 条件行', () => {
  it('parseQueryTokens：引号短语整体保留，逗号分号空格都是分隔符，全部小写', () => {
    expect(parseQueryTokens('明朝 内阁，制;度')).toEqual(['明朝', '内阁', '制', '度'])
    expect(parseQueryTokens('"内阁制 明朝" 联邦')).toEqual(['内阁制 明朝', '联邦'])
    expect(parseQueryTokens('ABC')).toEqual(['abc'])
    expect(parseQueryTokens('')).toEqual([])
    expect(parseQueryTokens(undefined as any)).toEqual([])
  })

  it('countTokenHits：不重叠计数，空参数为 0', () => {
    expect(countTokenHits('abab ab', ['ab'])).toBe(3)
    expect(countTokenHits('ABAB', ['ab'])).toBe(2)
    expect(countTokenHits('', ['ab'])).toBe(0)
    expect(countTokenHits('abc', [])).toBe(0)
  })

  it('isFilterRowActive：布尔行添加即生效，其余行必须有值', () => {
    const row = (p: Partial<FilterRow>) => ({ id: 'r', op: 'AND', type: 'theme', value: '', ...p }) as FilterRow
    expect(isFilterRowActive(null)).toBe(false)
    expect(isFilterRowActive(row({ type: 'star' }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'favorite' }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'planToCite' }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'lighthouse' }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'createdWithin' }))).toBe(false)
    expect(isFilterRowActive(row({ type: 'createdWithin', withinDays: 7 }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'editedWithin', value: '2026-10-01' }))).toBe(true)
    expect(isFilterRowActive(row({ type: 'wordCount' }))).toBe(false)
    expect(isFilterRowActive(row({ type: 'theme', value: '  ' }))).toBe(false)
    expect(isFilterRowActive(row({ type: 'theme', value: '联邦' }))).toBe(true)
  })

  it('applyStructuredFilters：OR 求并集、AND 收窄、NOT 排除，顺序固定', () => {
    const blocks = [
      mkBlock({ id: 'a', theme: '文科' }),
      mkBlock({ id: 'b', theme: '理科' }),
      mkBlock({ id: 'c', theme: '文科', isFavorite: true }),
    ]
    const row = (p: Partial<FilterRow>) => ({ id: 'r' + Math.random(), op: 'AND', type: 'theme', value: '', ...p }) as FilterRow

    expect(applyStructuredFilters(blocks, []).map((b) => b.id)).toEqual(['a', 'b', 'c'])
    expect(applyStructuredFilters(blocks, [row({ type: 'theme', value: '文科' })]).map((b) => b.id)).toEqual(['a', 'c'])

    // OR：命中任一即保留
    const orRows = [row({ op: 'OR', type: 'theme', value: '理科' }), row({ op: 'OR', type: 'favorite' })]
    expect(applyStructuredFilters(blocks, orRows).map((b) => b.id)).toEqual(['b', 'c'])

    // NOT：命中即排除
    expect(applyStructuredFilters(blocks, [row({ op: 'NOT', type: 'theme', value: '文科' })]).map((b) => b.id)).toEqual(['b'])

    // OR + AND 组合：先并集再收窄
    const mixed = [row({ op: 'OR', type: 'theme', value: '文科' }), row({ op: 'AND', type: 'favorite' })]
    expect(applyStructuredFilters(blocks, mixed).map((b) => b.id)).toEqual(['c'])
  })

  it('applyStructuredFilters：空条件值视为放行，不误杀全部结果', () => {
    const blocks = [mkBlock({ id: 'a', theme: '文科' }), mkBlock({ id: 'b', theme: '理科' })]
    const rows = [{ id: 'r', op: 'AND', type: 'theme', value: '' } as FilterRow]
    expect(applyStructuredFilters(blocks, rows)).toHaveLength(2)
  })
})

describe('HB-24 排除语法 / 新暴露的筛选维度', () => {
  const idx = () => new SearchIndex()
  const blocks = [
    mkBlock({ id: 'a', content: '联邦与草案' }),
    mkBlock({ id: 'b', content: '联邦与定稿' }),
    mkBlock({ id: 'c', content: '地方与草案' }),
  ]

  it('splitQuery：负词单独取出，引号短语与词内连字符不误判', () => {
    expect(splitQuery('联邦 -草案')).toEqual({ positive: ['联邦'], negative: ['草案'], cleanQuery: '联邦' })
    expect(splitQuery('"-联邦" 草案').negative).toEqual([])
    expect(splitQuery('high-light -旧稿').positive).toEqual(['high-light'])
    expect(splitQuery('-a -b').positive).toEqual([])
  })

  it('searchLighthouse：-词 剔除命中的块，正向词仍要求全部命中', () => {
    expect(searchLighthouse(blocks, idx(), '联邦 -草案').map(b => b.id)).toEqual(['b'])
  })

  it('searchLighthouse：只有排除词时返回其余全部块', () => {
    expect(searchLighthouse(blocks, idx(), '-草案').map(b => b.id)).toEqual(['b'])
  })

  it('searchLighthouse：智能模式下排除词同样生效', () => {
    const got = searchLighthouse(blocks, idx(), '联邦 -草案', { smart: true })
    expect(got.some(b => b.id === 'a')).toBe(false)
    expect(got.some(b => b.id === 'c')).toBe(false)
  })

  it('条件下拉新补的文件 / 文件夹 / 计划引用维度确实生效', () => {
    const one = mkBlock({ id: 'x', fileName: '明朝.md', filePath: '历史/明朝.md', planToCite: true })
    expect(matchFilterRow(one, { id: '1', op: 'AND', type: 'file', value: '明朝' })).toBe(true)
    expect(matchFilterRow(one, { id: '2', op: 'AND', type: 'folder', value: '历史' })).toBe(true)
    expect(matchFilterRow(one, { id: '3', op: 'AND', type: 'planToCite', value: '' })).toBe(true)
    expect(matchFilterRow(one, { id: '4', op: 'AND', type: 'file', value: '清朝' })).toBe(false)
  })
})

describe('searchLighthouseRanked - 保留相关度与召回原因（2026-11-18）', () => {
  const idx = () => {
    const i = new SearchIndex()
    i.buildIndex([
      mkBlock({ id: 'a', content: '联邦制 的 历史' }),
      mkBlock({ id: 'b', content: '联邦制 联邦制 联邦制 反复强调' }),
      mkBlock({ id: 'c', content: '无关内容' }),
    ])
    return i
  }

  it('返回 block / score / match / recallReason 四件套', () => {
    const blocks = [
      mkBlock({ id: 'a', content: '联邦制 历史' }),
      mkBlock({ id: 'b', content: '联邦制 联邦制 联邦制 反复' }),
    ]
    const hits = searchLighthouseRanked(blocks, idx(), '联邦制')
    expect(hits.length).toBe(2)
    for (const h of hits) {
      expect(typeof h.score).toBe('number')
      expect(h.match).toBeGreaterThanOrEqual(0)
      expect(h.match).toBeLessThanOrEqual(1)
      expect(Array.isArray(h.recallReason)).toBe(true)
    }
    expect(hits[0].recallReason).toContain('keyword')
  })

  it('普通模式按关键词相关度排序：词频高的排前面（不再恒定 1 分）', () => {
    const blocks = [
      mkBlock({ id: 'low', content: '联邦制' }),
      mkBlock({ id: 'high', content: '联邦制 联邦制 联邦制 联邦制' }),
    ]
    const hits = searchLighthouseRanked(blocks, idx(), '联邦制')
    expect(hits[0].block.id).toBe('high')
  })

  it('match 相对最高分归一：最高分那条 match=1', () => {
    const blocks = [
      mkBlock({ id: 'low', content: '联邦制' }),
      mkBlock({ id: 'high', content: '联邦制 联邦制 联邦制' }),
    ]
    const hits = searchLighthouseRanked(blocks, idx(), '联邦制')
    expect(hits[0].match).toBeCloseTo(1, 6)
  })

  it('searchLighthouse 仍返回 block 数组（兼容旧签名）', () => {
    const blocks = [mkBlock({ id: 'a', content: '联邦制 历史' })]
    const got = searchLighthouse(blocks, idx(), '联邦制')
    expect(Array.isArray(got)).toBe(true)
    expect(got[0].id).toBe('a')
  })
})
