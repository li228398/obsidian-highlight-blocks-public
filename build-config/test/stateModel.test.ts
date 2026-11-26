/**
 * 七态派生 + 水位自检（T2.1）
 * 重点不是"能跑"，而是**不平的时候必须喊出来**——静默画条等于让用户以为卡丢了。
 */
import {
  LifecycleSignalSets,
  deriveWaterLevel,
  flagsOf,
  formatWaterLevelIssue,
} from '../../src/components/field-manor/stateModel'

const S = (ids: string[] = []): Set<string> => new Set(ids)

function sets(over: Partial<LifecycleSignalSets> = {}): LifecycleSignalSets {
  return {
    ripeSet: S(),
    pastureSet: S(),
    workshopSet: S(),
    usedSet: S(),
    landedSet: S(),
    reviewedSet: S(),
    curatedSet: S(),
    skippedSet: S(),
    releasedSet: S(),
    newSet: S(),
    ...over,
  }
}

describe('flagsOf', () => {
  it('已放走压过一切：曾产出、曾沉淀都算放走', () => {
    const s = sets({ releasedSet: S(['a']), usedSet: S(['a']), curatedSet: S(['a']) })
    expect(flagsOf('a', s)).toMatchObject({ released: true, used: true, curated: true })
    const w = deriveWaterLevel(['a'], s)
    expect(w.counts.released).toBe(1)
    expect(w.counts.used).toBe(0)
  })

  it('手动进良田的算"待复筛"，已沉淀的算"已留下"（沉淀先于待复筛）', () => {
    const s = sets({ pastureSet: S(['a']), curatedSet: S(['b']) })
    const w = deriveWaterLevel(['a', 'b'], s)
    expect(w.counts.gate2).toBe(1)
    expect(w.counts.kept).toBe(1)
  })

  it('收件箱新块进"新进来"，暂放压过新进来', () => {
    const s = sets({ newSet: S(['a', 'b']), skippedSet: S(['b']) })
    const w = deriveWaterLevel(['a', 'b'], s)
    expect(w.counts.new).toBe(1)
    expect(w.counts.parked).toBe(1)
  })
})

describe('水位求和', () => {
  it('河 + 田 + 出口 = 活跃块，且分区数字自洽', () => {
    const s = sets({
      newSet: S(['a']),
      skippedSet: S(['b']),
      ripeSet: S(['c']),
      curatedSet: S(['d']),
      usedSet: S(['e']),
      releasedSet: S(['f']),
    })
    const w = deriveWaterLevel(['a', 'b', 'c', 'd', 'e', 'f'], s)
    expect(w.ok).toBe(true)
    expect(w.zones.river + w.zones.field + w.zones.exit).toBe(w.uniqueTotal)
    expect(w.counted).toBe(6)
    expect(w.zones).toEqual({ river: 2, field: 3, exit: 1 })
  })

  it('空库是平的（0 = 0），不报不平', () => {
    const w = deriveWaterLevel([], sets())
    expect(w.ok).toBe(true)
    expect(w.counted).toBe(0)
    expect(w.issues).toEqual([])
    expect(w.zones).toEqual({ river: 0, field: 0, exit: 0 })
  })

  it('同一块被多路信号命中只计一次，但会记进 overlaps', () => {
    const s = sets({ newSet: S(['a']), ripeSet: S(['a']), usedSet: S(['a']) })
    const w = deriveWaterLevel(['a'], s)
    expect(w.counted).toBe(1)
    expect(w.overlaps).toBe(1)
    expect(w.ok).toBe(true)
  })
})

describe('不平必须喊出来', () => {
  it('重复 id → 求和会虚高，判不平', () => {
    const w = deriveWaterLevel(['a', 'a'], sets({ newSet: S(['a']) }))
    expect(w.ok).toBe(false)
    expect(w.issues.join()).toContain('重复')
    expect(w.activeTotal).toBe(2)
    expect(w.uniqueTotal).toBe(1)
  })

  it('已放走却不在活跃块里 → 出口少算，判不平', () => {
    const w = deriveWaterLevel(['a'], sets({ releasedSet: S(['a', 'ghost']) }))
    expect(w.ok).toBe(false)
    expect(w.issues.join()).toContain('放走')
    expect(w.zones.exit).toBe(1)
  })

  it('formatWaterLevelIssue 给出一行可读说明，且带上分区数字', () => {
    const w = deriveWaterLevel(['a', 'a'], sets({ newSet: S(['a']) }))
    const line = formatWaterLevelIssue(w)
    expect(line.startsWith('[水位不平]')).toBe(true)
    expect(line).toContain('河 1')
    expect(line).not.toContain('NaN')
    expect(line).not.toContain('undefined')
  })
})
