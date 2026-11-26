/**
 * HB-21 流转链路：锁死「四站 + 放走 = 活跃总数」这条对账口径。
 * 链路不重算任何过滤，只把既有七态求和，所以单测只需要保证求和与透传不出错。
 */
import { describe, it, expect } from '@jest/globals'
import { buildFlowChain, FlowRate } from '../../src/views/FieldManorView/FlowChain'

const FULL = {
  new: 3,
  backlog: 2,
  parked: 1,
  gate2: 4,
  kept: 5,
  used: 6,
  released: 7,
}

const RATES: FlowRate[] = [
  { key: 'gate1', label: '初筛', fraction: '3/5', percent: '60%', scope: 'week', hint: '周口径' },
  { key: 'gate2', label: '复筛', fraction: '4/6', percent: '67%', scope: 'week', hint: '周口径', hold: '攒 2/4 周' },
  { key: 'produced', label: '成文', fraction: '6/11', percent: '55%', scope: 'stock', hint: '存量比' },
]

describe('buildFlowChain - 四站对账', () => {
  it('四站数字按七态求和，四站 + 放走 = 活跃总数', () => {
    const d = buildFlowChain({ counts: FULL, uniqueTotal: 28, waterOk: true, issues: [], intake7: 9, rates: RATES })
    expect(d.stages.map((s) => s.count)).toEqual([6, 4, 5, 6])
    expect(d.released).toBe(7)
    expect(d.counted).toBe(28)
    expect(d.counted).toBe(d.uniqueTotal)
  })

  it('采集站把 new / backlog / parked 三态合并，其余站一态一格', () => {
    const d = buildFlowChain({ counts: FULL, uniqueTotal: 28, waterOk: true, issues: [], intake7: 0, rates: [] })
    expect(d.stages.map((s) => s.jump)).toEqual(['new', 'gate2', 'kept', 'used'])
    expect(d.stages[0].note).toContain('还没过闸')
  })

  it('counts 为空或字段缺失时按 0 处理，不产生 NaN', () => {
    const d = buildFlowChain({ counts: {} as any, uniqueTotal: 0, waterOk: true, issues: [], intake7: 0, rates: [] })
    expect(d.stages.every((s) => s.count === 0)).toBe(true)
    expect(d.counted).toBe(0)
    const dirty = buildFlowChain({ counts: { new: undefined, backlog: NaN, kept: '3' } as any, uniqueTotal: 3, waterOk: true, issues: [], intake7: 0, rates: [] })
    expect(dirty.stages.map((s) => s.count)).toEqual([0, 0, 3, 0])
  })

  it('通过率原样透传（顺序 / 周口径 / 存量比 / 攒周提示都不改写）', () => {
    const d = buildFlowChain({ counts: FULL, uniqueTotal: 28, waterOk: true, issues: [], intake7: 9, rates: RATES })
    expect(d.rates).toEqual(RATES)
    expect(d.rates.map((r) => r.scope)).toEqual(['week', 'week', 'stock'])
    expect(d.rates[1].hold).toBe('攒 2/4 周')
  })

  it('水位校验与诊断原文透传，不在这里自行判定', () => {
    const d = buildFlowChain({ counts: FULL, uniqueTotal: 99, waterOk: false, issues: ['七态求和不等'], intake7: 9, rates: [] })
    expect(d.waterOk).toBe(false)
    expect(d.uniqueTotal).toBe(99)
    expect(d.counted).toBe(28)
    expect(d.issues).toEqual(['七态求和不等'])
  })
})
