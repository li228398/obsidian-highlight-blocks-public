/**
 * 永冻 / 封存 × 清理候选（2026-11-16）
 *
 * 背景：记忆森林里被冻住（尤其永冻 / 封存）的块，是用户**明确声明要长期保留**的。
 * 回收站以前看不到这层信息，于是把它们当「长期未读 / 零引用」列出来劝删 —— 这类
 * 误劝一次就可能删掉档案，所以这里逐条钉死：自动规则必须让路，但人工点名优先。
 */
import { describe, it, expect } from '@jest/globals'
import { buildCandidates } from '../../src/views/RecycleBinView/RecycleBinView'
import { frozenIndex, isPermanentlyFrozen } from '../../src/utils/frozenState'

const LONG = '一段中等长度的正文内容用于避开过短规则命中'
const NOW = 1_800_000_000_000
const OLD = NOW - 400 * 86400000

/** 只填判定用到的字段：单测不该为了凑类型造一整个 HighlightBlock */
const glacier = (g: Record<string, any>) => g as any

describe('frozenIndex（冻结唯一的判定出口）', () => {
  it('永冻层 / 封存 → permanent；浅中深与手动冻结 → 非永久', () => {
    const idx = frozenIndex(
      glacier({
        bottom: [{ blockId: 'b', daysFrozen: 200 }],
        monuments: [{ blockId: 'm', title: '碑' }],
        shallow: [{ blockId: 's', daysFrozen: 40 }],
        frozenBlocks: [{ blockId: 'f', daysFrozen: 3 }],
      })
    )
    expect(idx.get('b')).toMatchObject({ layer: 'bottom', permanent: true })
    expect(idx.get('m')).toMatchObject({ layer: 'monument', permanent: true, daysFrozen: 0 })
    expect(idx.get('s')?.permanent).toBe(false)
    expect(idx.get('f')?.permanent).toBe(false)
  })

  it('同一块重复出现在多层时取更深的那层（更深 = 更不该被清理）', () => {
    const idx = frozenIndex(
      glacier({ shallow: [{ blockId: 'x', daysFrozen: 1 }], deep: [{ blockId: 'x', daysFrozen: 130 }] })
    )
    expect(idx.get('x')?.layer).toBe('deep')
  })

  it('脏数据（缺 blockId / 空数据 / null）不炸', () => {
    expect(frozenIndex(null).size).toBe(0)
    expect(frozenIndex(glacier({ bottom: [{}, null] })).size).toBe(0)
    expect(isPermanentlyFrozen(undefined, 'nope')).toBe(false)
  })
})

describe('清理候选排除永冻 / 封存', () => {
  const frozenOf = (g: Record<string, any>) => frozenIndex(glacier(g))

  it('长期未读：永冻块不再被劝删', () => {
    const rows = buildCandidates(
      [
        { id: 'g1', content: LONG },
        { id: 'g2', content: LONG },
      ],
      [],
      {
        meta: { g1: { createdAt: OLD, reviewCount: 0 }, g2: { createdAt: OLD, reviewCount: 0 } },
        now: NOW,
        frozen: frozenOf({ bottom: [{ blockId: 'g1' }] }),
      }
    )
    expect(rows.find((r) => r.kind === 'stale')?.blockIds).toEqual(['g2'])
  })

  it('零引用：封存（纪念碑）不再被劝删', () => {
    const rows = buildCandidates([{ id: 'm1', content: LONG }, { id: 'm2', content: LONG }], [], {
      refCounts: { m1: 0, m2: 0 },
      meta: { m1: {}, m2: {} },
      frozen: frozenOf({ monuments: [{ blockId: 'm1' }] }),
    })
    expect(rows.find((r) => r.kind === 'unused')?.blockIds).toEqual(['m2'])
  })

  it('过短 / 空壳：永冻块也不再出候选', () => {
    const rows = buildCandidates([{ id: 't', content: '短' }, { id: 'e', content: '  ' }], [], {
      frozen: frozenOf({ bottom: [{ blockId: 't' }, { blockId: 'e' }] }),
    })
    expect(rows).toHaveLength(0)
  })

  it('近重复组里混进永冻块 → 只把非永冻的放进待删列表', () => {
    const rows = buildCandidates(
      [{ id: 'k1', content: LONG }, { id: 'k2', content: LONG }, { id: 'k3', content: LONG }],
      [
        {
          key: 'dup:1',
          kind: 'identical' as const,
          memberIds: ['k1', 'k2', 'k3'],
          similarity: 1,
          containment: 1,
          preview: 'x',
        },
      ],
      { frozen: frozenOf({ bottom: [{ blockId: 'k2' }] }) }
    )
    expect(rows.find((r) => r.kind === 'dup')?.blockIds).toEqual(['k3'])
  })

  it('浅冻 / 深冻（非永久）不挡自动规则：它们仍可能真该清理', () => {
    const rows = buildCandidates([{ id: 's1', content: LONG }], [], {
      refCounts: { s1: 0 },
      meta: { s1: {} },
      frozen: frozenOf({ shallow: [{ blockId: 's1', daysFrozen: 40 }] }),
    })
    expect(rows.find((r) => r.kind === 'unused')?.blockIds).toEqual(['s1'])
  })

  it('人工点名优先：你自己点了待回收，哪怕它在永冻层也照样列出来', () => {
    const rows = buildCandidates([{ id: 'p1', content: LONG }], [], {
      refCounts: { p1: 0 },
      meta: { p1: { pendingRecycle: true } },
      frozen: frozenOf({ bottom: [{ blockId: 'p1' }] }),
    })
    // 只该有一行：pending，而不是被冻结算掉、也不是 pending + unused 两行
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe('pending')
    expect(rows[0].blockIds).toEqual(['p1'])
  })

  it('不传 frozen（旧调用 / 旧单测）→ 行为不变，照样出候选', () => {
    const rows = buildCandidates([{ id: 'u1', content: LONG }], [], {
      refCounts: { u1: 0 },
      meta: { u1: {} },
    })
    expect(rows.find((r) => r.kind === 'unused')?.blockIds).toEqual(['u1'])
  })
})
