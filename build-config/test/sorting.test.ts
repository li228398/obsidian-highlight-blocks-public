import { describe, it, expect } from '@jest/globals'
import {
  calculateInterestScore,
  getBehaviorInterestHistory,
  rerankWithDiversity,
  InterestRecord,
} from '../../src/utils/sorting'
import { HighlightBlock } from '../../src/types'

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: partial.content ?? 'c',
    theme: partial.theme ?? '',
    tags: partial.tags ?? [],
    filePath: 'f',
    lineNumber: 1,
    createdAt: partial.createdAt ?? Date.now(),
    updatedAt: partial.updatedAt ?? Date.now(),
    ...partial,
  } as HighlightBlock
}

describe('rerankWithDiversity - 防信息茧房', () => {
  it('同主题块不会连续超过 maxRun（滑动打散）', () => {
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    // 10 个编程主题块 + 几个其他主题，全部高权重同主题应被打散
    const blocks = [
      ...Array.from({ length: 10 }, (_, i) => mkBlock({ id: `code${i}`, theme: '编程', tags: ['编程'] })),
      mkBlock({ id: 'health1', theme: '健康', tags: ['健康'] }),
      mkBlock({ id: 'travel1', theme: '旅行', tags: ['旅行'] }),
      mkBlock({ id: 'food1', theme: '美食', tags: ['美食'] }),
    ]
    const { ordered } = rerankWithDiversity(blocks, history, { maxRun: 3 })
    expect(ordered.length).toBe(blocks.length)
    let run = 1
    let maxRun = 1
    for (let i = 1; i < ordered.length; i++) {
      if (String((ordered[i] as any).theme) === String((ordered[i - 1] as any).theme) && (ordered[i] as any).theme) {
        run++
        maxRun = Math.max(maxRun, run)
      } else {
        run = 1
      }
    }
    expect(maxRun).toBeLessThanOrEqual(3)
  })

  it('包含陌生（探索）块时，exploreIds 非空且探索块出现在结果中', () => {
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    const blocks = [
      mkBlock({ id: 'code1', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'code2', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'code3', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'code4', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'code5', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'code6', theme: '编程', tags: ['编程'] }),
      // 陌生探索块：标签不在画像中
      mkBlock({ id: 'ghost1', theme: '哲学', tags: ['哲学'] }),
      mkBlock({ id: 'ghost2', theme: '艺术', tags: ['艺术'] }),
    ]
    const { ordered, exploreIds } = rerankWithDiversity(blocks, history)
    expect(exploreIds.size).toBeGreaterThanOrEqual(1)
    const idsInResult = ordered.map((b) => String((b as any).id))
    for (const eid of exploreIds) expect(idsInResult).toContain(eid)
  })

  it('探索块占比不低于 exploreRatio（10%）', () => {
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    const blocks = [
      ...Array.from({ length: 20 }, (_, i) => mkBlock({ id: `code${i}`, theme: '编程', tags: ['编程'] })),
      mkBlock({ id: 'g1', theme: '哲学', tags: ['哲学'] }),
      mkBlock({ id: 'g2', theme: '艺术', tags: ['艺术'] }),
      mkBlock({ id: 'g3', theme: '音乐', tags: ['音乐'] }),
    ]
    const { exploreIds } = rerankWithDiversity(blocks, history, { exploreRatio: 0.1 })
    // 至少 round(23*0.1)=2 条探索
    expect(exploreIds.size).toBeGreaterThanOrEqual(2)
  })

  it('确定性：相同输入两次重排结果顺序一致', () => {
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    const blocks = [
      mkBlock({ id: 'b3', theme: '哲学', tags: ['哲学'] }),
      mkBlock({ id: 'a1', theme: '编程', tags: ['编程'] }),
      mkBlock({ id: 'c2', theme: '旅行', tags: ['旅行'] }),
      mkBlock({ id: 'd0', theme: '美食', tags: ['美食'] }),
    ]
    const r1 = rerankWithDiversity(blocks, history).ordered.map((b) => String((b as any).id))
    const r2 = rerankWithDiversity(blocks, history).ordered.map((b) => String((b as any).id))
    expect(r1).toEqual(r2)
  })

  it('脏数据防御：tags 为对象/字符串、theme 为数字时不抛错', () => {
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    const blocks = [
      mkBlock({ id: 'x1', theme: '编程' as any, tags: { bad: 1 } as any }),
      mkBlock({ id: 'x2', theme: 123 as any, tags: '编程' as any }),
      mkBlock({ id: 'x3', theme: '健康', tags: ['健康'] }),
    ]
    expect(() => rerankWithDiversity(blocks, history)).not.toThrow()
    const { ordered } = rerankWithDiversity(blocks, history)
    expect(ordered.length).toBe(3)
  })

  it('空输入返回空结果', () => {
    const { ordered, exploreIds } = rerankWithDiversity([], [])
    expect(ordered.length).toBe(0)
    expect(exploreIds.size).toBe(0)
  })
})

describe('calculateInterestScore - 行为信号', () => {
  it('未复习冷块获得额外分，避免老面孔垄断', () => {
    const base = mkBlock({ id: 'a', theme: '编程', tags: ['编程'], reviewCount: 5 })
    const cold = mkBlock({ id: 'b', theme: '编程', tags: ['编程'] })
    const history: InterestRecord[] = [{ tag: '编程', weight: 1 }]
    expect(calculateInterestScore(cold, history)).toBeGreaterThan(calculateInterestScore(base, history))
  })

  it('getBehaviorInterestHistory 聚合标签权重且归一化 0~1', () => {
    const blocks = [
      mkBlock({ id: 'a', tags: ['编程'], copiedCount: 5, isFavorite: true, lastAccessedAt: Date.now() }),
      mkBlock({ id: 'b', tags: ['编程'], copiedCount: 3 }),
      mkBlock({ id: 'c', tags: ['旅行'], copiedCount: 1 }),
    ]
    const hist = getBehaviorInterestHistory(blocks)
    expect(hist.length).toBeGreaterThan(0)
    for (const r of hist) expect(r.weight).toBeLessThanOrEqual(1)
    // 编程出现更频繁、信号更强，权重应高于旅行
    const code = hist.find((r) => r.tag === '编程')
    const travel = hist.find((r) => r.tag === '旅行')
    expect(code!.weight).toBeGreaterThan(travel!.weight)
  })
})
