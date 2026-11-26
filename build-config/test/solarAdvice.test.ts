import {
  buildStrategyActions,
  rhythmAdvice,
  weeklyOneLiner,
} from '../../src/core/solarAdvice'
import { computePendingDispatchIds } from '../../src/services/fieldManorService'

describe('buildStrategyActions (知识节气·主动建议)', () => {
  const baseCtx = {
    threeStarIds: ['b1'],
    fishTankCount: 0,
    pendPastureIds: [],
    fieldCandidateIds: [],
  }
  it('无待办 → 空列表', () => {
    const acts = buildStrategyActions(
      { threeStar: 0, fishTank: 0, unbound: 0, dormant: 0, compost: 0, fieldCandidates: 0, pendPasture: 0 },
      baseCtx
    )
    expect(acts).toEqual([])
  })
  it('⭐3 优质卡 → 送工坊建议带 ids', () => {
    const acts = buildStrategyActions(
      { threeStar: 2, fishTank: 0, unbound: 0, dormant: 0, compost: 0, fieldCandidates: 0, pendPasture: 0 },
      { ...baseCtx, threeStarIds: ['x', 'y'] }
    )
    expect(acts[0].text).toContain('2 张')
    expect(acts[0].kind).toBe('toWorkshop')
    expect(acts[0].ids).toEqual(['x', 'y'])
  })
  it('休眠/堆积/待入料 各自生成对应建议', () => {
    const acts = buildStrategyActions(
      { threeStar: 0, fishTank: 3, unbound: 1, dormant: 4, compost: 9, fieldCandidates: 2, pendPasture: 5 },
      { ...baseCtx, fishTankCount: 3, pendPastureIds: ['p1'], fieldCandidateIds: ['f1', 'f2'] }
    )
    const tabs = acts.map((a) => a.tab)
    expect(tabs).toContain('fishery')
    expect(tabs).toContain('market')
    expect(tabs).toContain('barn')
    expect(tabs).toContain('field')
    expect(tabs).toContain('pasture')
  })
})

describe('rhythmAdvice (节奏舒缓·冬眠期不逼耕作)', () => {
  it('低落 + 产出下降 → 休耕期轻量建议', () => {
    const tip = rhythmAdvice({ tone: '整体偏低落', toneEmoji: '🌧', trendWord: '走低', positive: 1, negative: 5 }, true)
    expect(tip).toContain('休耕期')
  })
  it('仅低落 → 松口气建议', () => {
    const tip = rhythmAdvice({ tone: '整体偏低落', toneEmoji: '🌫', trendWord: '平稳', positive: 2, negative: 4 }, false)
    expect(tip).toContain('松口气')
  })
  it('仅产出下降且心情平稳 → 小目标建议', () => {
    const tip = rhythmAdvice({ tone: '情绪平稳', toneEmoji: '⛅', trendWord: '平稳', positive: 3, negative: 3 }, true)
    expect(tip).toContain('小目标')
  })
  it('无 mood → 空串', () => {
    expect(rhythmAdvice(null, false)).toBe('')
  })
})

describe('weeklyOneLiner (每周一句话行动摘要)', () => {
  it('有建议 → 浓缩成「本周优先」', () => {
    const acts = buildStrategyActions(
      { threeStar: 1, fishTank: 0, unbound: 0, dormant: 0, compost: 0, fieldCandidates: 0, pendPasture: 0 },
      { threeStarIds: ['b1'], fishTankCount: 0, pendPastureIds: [], fieldCandidateIds: [] }
    )
    const line = weeklyOneLiner(acts, null)
    expect(line).toContain('本周优先')
    expect(line).toContain('🛠 送 1 张')
  })
  it('多项建议 → 提示「另有 N 项」', () => {
    const acts = buildStrategyActions(
      { threeStar: 1, fishTank: 2, unbound: 1, dormant: 0, compost: 0, fieldCandidates: 0, pendPasture: 0 },
      { threeStarIds: ['b1'], fishTankCount: 2, pendPastureIds: [], fieldCandidateIds: [] }
    )
    const line = weeklyOneLiner(acts, null)
    expect(line).toContain('本周优先')
    expect(line).toContain('另有 2 项')
  })
  it('无建议且心情低落 → 安心休耕', () => {
    const line = weeklyOneLiner([], { tone: '整体偏低落', toneEmoji: '🌧', trendWord: '走低', positive: 1, negative: 5 })
    expect(line).toContain('休耕')
  })
  it('无建议且心情平稳 → 保持节奏', () => {
    const line = weeklyOneLiner([], { tone: '情绪平稳', toneEmoji: '⛅', trendWord: '平稳', positive: 3, negative: 3 })
    expect(line).toContain('保持节奏')
  })
})

describe('computePendingDispatchIds (牧场待分流口径)', () => {
  const block = (id: string): any => ({ id })
  const reserve = [block('a'), block('b'), block('c')]
  it('既没进工坊队列、也没挂集市牌才算待分流', () => {
    const ids = computePendingDispatchIds(reserve, new Set(['b']), new Set(['c']))
    expect(ids).toEqual(['a'])
  })
  it('工坊队列与集市牌都排除（一卡两投要避免）', () => {
    const ids = computePendingDispatchIds(reserve, new Set(), new Set(['a', 'b', 'c']))
    expect(ids).toEqual([])
  })
  it('空池子给空数组', () => {
    expect(computePendingDispatchIds([], new Set(), new Set())).toEqual([])
  })
})
