/**
 * T5.1 事件表：迁移必须**幂等**，且**不许编时间**。
 * 事故预演：如果 normalize 每次都回补，事件表会随加载次数膨胀，
 * 周口径通过率的分母就会翻倍——用户看到的"本周通过率 12%"其实是假的。
 */
import { FLOW_EVENT_CAP, normalizeFlowEvents, normalizePastureData, seedFlowEvents } from '../../src/core/schemaGuards'

describe('seedFlowEvents（老数据补历史）', () => {
  it('只补两个自带时间戳的口径：留下 → gate1、放走 → release', () => {
    const evs = seedFlowEvents({
      ripeMarks: [{ id: 'a', at: 1000 }, { id: 'b', at: 3000 }],
      discarded: [{ id: 'c', at: 2000 }],
      // 这些没有时间戳，宁可不补
      pastureCurated: ['d'],
      skippedIds: ['e'],
    } as any)
    expect(evs.map((e) => `${e.k}:${e.id}:${e.at}`)).toEqual([
      'gate1:a:1000', 'release:c:2000', 'gate1:b:3000',
    ])
  })

  it('缺 at / at=0 / 空 id 一律丢弃，不产生 at=0 的假事件', () => {
    const evs = seedFlowEvents({
      ripeMarks: [{ id: 'a' }, { id: '', at: 5 }, { id: 'b', at: 0 }],
      discarded: [{ id: 'c', at: Number.NaN }],
    } as any)
    expect(evs).toEqual([])
  })

  it('超过上限只留最近的', () => {
    const ripeMarks = Array.from({ length: FLOW_EVENT_CAP + 10 }, (_, i) => ({ id: 'x' + i, at: i + 1 }))
    const evs = seedFlowEvents({ ripeMarks } as any)
    expect(evs.length).toBe(FLOW_EVENT_CAP)
    expect(evs[evs.length - 1].at).toBe(FLOW_EVENT_CAP + 10)
  })
})

describe('normalizeFlowEvents（规整）', () => {
  it('丢未知 kind、丢空 id，按 at 升序', () => {
    const evs = normalizeFlowEvents([
      { k: 'gate2', id: 'b', at: 20 },
      { k: 'nope', id: 'c', at: 30 },
      { k: 'gate1', id: '', at: 5 },
      { k: 'gate1', id: 'a', at: 10 },
    ] as any)
    expect(evs).toEqual([{ k: 'gate1', id: 'a', at: 10 }, { k: 'gate2', id: 'b', at: 20 }])
  })

  it('不是数组返回 undefined（交给上层决定是否回补）', () => {
    expect(normalizeFlowEvents(undefined)).toBeUndefined()
    expect(normalizeFlowEvents('x' as any)).toBeUndefined()
  })

  it('空数组是"有"，不是"没有"', () => {
    expect(normalizeFlowEvents([])).toEqual([])
  })
})

describe('normalizePastureData 的迁移幂等', () => {
  const raw = {
    ripeMarks: [{ id: 'a', at: 1000 }],
    discarded: [{ id: 'b', at: 2000 }],
  } as any

  it('第一次加载：没有 events → 从旧字段补出来', () => {
    const once = normalizePastureData(raw)
    expect(once.events?.length).toBe(2)
  })

  it('第二次加载：events 已存在 → 不再追加（数据不变长）', () => {
    const once = normalizePastureData(raw)
    const twice = normalizePastureData(once)
    expect(twice.events?.length).toBe(once.events?.length)
    expect(twice.events).toEqual(once.events)
  })

  it('events 是空数组时不许回补：用户清空过就是清空过', () => {
    const res = normalizePastureData({ ...raw, events: [] } as any)
    expect(res.events).toEqual([])
  })
})
