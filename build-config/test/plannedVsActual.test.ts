import { diffPlannedVsActual, landedByPlannedRef, summarizeLanded } from '../../src/core/refDiff'

describe('diffPlannedVsActual (牧场→写作台 引用差异)', () => {
  it('计划全部落地 → pending 空、extra 空', () => {
    const r = diffPlannedVsActual([{ blockId: 'a' }, { blockId: 'b' }], new Set(['a', 'b']))
    expect(r.pending).toEqual([])
    expect(r.landed.sort()).toEqual(['a', 'b'])
    expect(r.extra).toEqual([])
  })

  it('计划中有未落地 → 进入 pending', () => {
    const r = diffPlannedVsActual([{ blockId: 'a' }, { blockId: 'b' }], new Set(['a']))
    expect(r.landed).toEqual(['a'])
    expect(r.pending).toEqual(['b'])
  })

  it('正文多出的计划外引用 → 进入 extra', () => {
    const r = diffPlannedVsActual([{ blockId: 'a' }], new Set(['a', 'c']))
    expect(r.landed).toEqual(['a'])
    expect(r.extra).toEqual(['c'])
  })

  it('plannedRefs 为空 → 正文中引用全部算 extra', () => {
    const r = diffPlannedVsActual([], new Set(['x', 'y']))
    expect(r.pending).toEqual([])
    expect(r.landed).toEqual([])
    expect(r.extra.sort()).toEqual(['x', 'y'])
  })

  it('防御：null/undefined 入参不抛异常', () => {
    expect(() => diffPlannedVsActual(null, null)).not.toThrow()
    expect(() => diffPlannedVsActual(undefined, undefined)).not.toThrow()
    const r = diffPlannedVsActual(null, undefined)
    expect(r).toEqual({ pending: [], landed: [], extra: [] })
  })

  it('过滤空 blockId', () => {
    const r = diffPlannedVsActual([{ blockId: '' }, { blockId: 'a' }], new Set(['a']))
    expect(r.landed).toEqual(['a'])
    expect(r.pending).toEqual([])
  })
})

describe('landedByPlannedRef / summarizeLanded (牧场侧落地判定·双向闭环)', () => {
  const refs = [
    { blockId: 'a', directions: ['产品'], docPath: '产出/文章A.md' },
    { blockId: 'b', directions: ['产品'], docPath: '产出/文章A.md' },
    { blockId: 'c', directions: ['随笔'], docPath: undefined },
  ]
  const citeMap: Record<string, { back: string[]; out: string[] }> = {
    a: { back: ['产出/文章A.md'], out: [] },
    b: { back: [], out: [] },          // 未落地
    c: { back: ['其它/文.md'], out: [] }, // 无 docPath 绑定，视悬空
  }

  it('已绑定目标文档且回链命中 → 已落地', () => {
    const m = landedByPlannedRef(refs, citeMap)
    expect(m.get('a')).toBe(true)
  })

  it('已绑定目标文档但回链未命中 → 悬空(待嵌入)', () => {
    const m = landedByPlannedRef(refs, citeMap)
    expect(m.get('b')).toBe(false)
  })

  it('无 docPath 绑定 → 一律悬空（即使别处引用也不算落地）', () => {
    const m = landedByPlannedRef(refs, citeMap)
    expect(m.get('c')).toBe(false)
  })

  it('summarizeLanded 汇总：landed=1, pending=2, total=3', () => {
    const m = landedByPlannedRef(refs, citeMap)
    expect(summarizeLanded(refs, m)).toEqual({ landed: 1, pending: 2, total: 3 })
  })

  it('防御：null/undefined 入参不抛异常', () => {
    expect(() => landedByPlannedRef(null, null)).not.toThrow()
    const m = landedByPlannedRef(undefined, undefined)
    expect(m).toBeInstanceOf(Map)
    expect(m.size).toBe(0)
    expect(summarizeLanded(null, m)).toEqual({ landed: 0, pending: 0, total: 0 })
  })
})
