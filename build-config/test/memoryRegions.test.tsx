/**
 * 记忆森林 · 「区域与分配」护栏（方案 §13.1 规矩 B）
 *
 * 锁两件事，都是**扫一眼就该成立**、坏了却很难看出来的性质：
 *   ① 落叶堆分组：一个块只出现在一个分组里（不重不漏）；
 *   ② 树头计数守恒：一个块只归一类，八个桶加起来 = 这个主题的块数；
 *      且「树上」只含树上状态（嫩芽/普通/优质/精品）。
 *
 * 为什么值得单独写：这两条各自踩过坑 ——
 *   「学习中」的卡 daysOverdue 恒为 0，只按天数分三档会**一个分组都匹配不到**
 *   （树头计数把它算进去、列表里却看不见）；`useForestData` 早期对"未复习的学生"
 *   走快捷分支 early-return，会把手动冻结的块算成嫩芽。
 */
import { renderHook } from '@testing-library/react'
import { groupLitterOverdue } from '../../src/components/MemoryEcoView/utils/litterGroups'
import { isOnTreeStatus } from '../../src/components/MemoryEcoView/TreeDetailDrawer'
import { useForestData } from '../../src/components/MemoryEcoView/hooks/useForestData'
import { migrateLitterToGlacier } from '../../src/components/MemoryEcoView/hooks/useLeafUpdateScheduler'
import { resolveGlacierSinkDays } from '../../src/components/MemoryEcoView/constants'
import { QUALITY_CONFIG, computeLeafQuality } from '../../src/components/MemoryEcoView/types'
import { adviseOverall } from '../../src/components/MemoryEcoView/utils/ecoAdvisor'
import type { BlockStatus, LitterItem, MemoryMeta } from '../../src/components/MemoryEcoView/types'
import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()

function makeBlock(id: string, theme: string, ageDays = 5): HighlightBlock {
  const t = NOW - ageDays * DAY
  return {
    id,
    title: id,
    content: `内容 ${id}`,
    theme,
    tags: [],
    filePath: '笔记/示例.md',
    fileName: '示例.md',
    lineNumber: 1,
    createdAt: t,
    updatedAt: t,
    fileModifiedAt: t,
    lastModifiedAt: t,
    lastAccessedAt: null,
    copiedCount: 0,
    lastCopiedAt: null,
    referenceCount: 0,
    isFavorite: false,
    updateCount: 0,
  } as HighlightBlock
}

function makeMeta(over: Partial<MemoryMeta> = {}): MemoryMeta {
  return {
    lastReview: NOW - 5 * DAY,
    reviewCount: 3,
    interval: 5,
    easeFactor: 2.5,
    nextReview: NOW + 30 * DAY,
    difficulty: 0.3,
    wateringHistory: [],
    currentState: 'normal',
    attachedTreeId: 'wild',
    fallenAt: null,
    frozenLevel: 'none',
    fsrsStability: 30,
    fsrsReps: 3,
    fsrsLapses: 0,
    ...over,
  } as MemoryMeta
}

function makeLitter(id: string, over: Partial<LitterItem> = {}): LitterItem {
  return {
    blockId: id,
    block: makeBlock(id, '央地'),
    strength: 1,
    status: 'overdue',
    ...over,
  } as LitterItem
}

describe('规矩 B · 落叶堆分组（一个块只出现在一个分组里）', () => {
  it('每片落叶恰好落进一个分组：不重、不漏', () => {
    // 覆盖三档边界 + 学习中（daysOverdue 恒为 0）
    const items = [
      makeLitter('learn', { isLearning: true, daysOverdue: 0 }),
      makeLitter('d1', { daysOverdue: 1 }),
      makeLitter('d7', { daysOverdue: 7 }),
      makeLitter('d8', { daysOverdue: 8 }),
      makeLitter('d30', { daysOverdue: 30 }),
      makeLitter('d31', { daysOverdue: 31 }),
      makeLitter('d999', { daysOverdue: 999 }),
    ]
    const groups = groupLitterOverdue(items)
    const flat = groups.flatMap(g => g.items.map(i => i.blockId))

    expect(flat.slice().sort()).toEqual(items.map(i => i.blockId).slice().sort())
    expect(new Set(flat).size).toBe(items.length)
  })

  it('「刚开始学的」的卡单独成组：三档区间不会把它漏掉', () => {
    const items = [
      makeLitter('learn', { isLearning: true, daysOverdue: 0 }),
      makeLitter('d5', { daysOverdue: 5 }),
    ]
    const groups = groupLitterOverdue(items)

    const learning = groups.find(g => g.label.includes('刚开始学的'))
    expect(learning).toBeTruthy()
    expect(learning!.items.map(i => i.blockId)).toEqual(['learn'])
    // 逾期三档里都不该有它
    const overdueIds = groups.filter(g => !g.label.includes('刚开始学的')).flatMap(g => g.items.map(i => i.blockId))
    expect(overdueIds).toEqual(['d5'])
  })

  it('分组顺序固定：学习中 → 1-7 天 → 8-30 天 → 30 天以上；空组不出现', () => {
    const groups = groupLitterOverdue([
      makeLitter('a', { daysOverdue: 40 }),
      makeLitter('b', { isLearning: true, daysOverdue: 0 }),
      makeLitter('c', { daysOverdue: 3 }),
      makeLitter('d', { daysOverdue: 15 }),
    ])
    expect(groups.map(g => g.items.map(i => i.blockId))).toEqual([['b'], ['c'], ['d'], ['a']])
    expect(groups.map(g => g.tone)).toHaveLength(4)
  })

  it('空输入 → 空数组；三档全空时只剩学习中那组', () => {
    expect(groupLitterOverdue([])).toEqual([])
    expect(groupLitterOverdue([makeLitter('x', { isLearning: true, daysOverdue: 0 })])).toHaveLength(1)
  })

  it('档位边界跟着"多久冻结"走：shallow 改成 60 时 8-60 天归到"快冻上了"', () => {
    const items = [makeLitter('d5', { daysOverdue: 5 }), makeLitter('d45', { daysOverdue: 45 }), makeLitter('d90', { daysOverdue: 90 })]
    const groups = groupLitterOverdue(items, 60)
    const labelOf = (id: string) => groups.find(g => g.items.some(i => i.blockId === id))!.label

    expect(labelOf('d5')).toContain('逾期 1-7 天')
    expect(labelOf('d45')).toContain('逾期 8-60 天')
    expect(labelOf('d90')).toContain('逾期 61 天以上')
    // 仍然不重不漏
    expect(groups.flatMap(g => g.items).length).toBe(3)
  })

  it('shallow 小到 7 天时不会产出"8-7 天"这种空档，超过 7 天直接进抢救档', () => {
    const groups = groupLitterOverdue([makeLitter('d3', { daysOverdue: 3 }), makeLitter('d9', { daysOverdue: 9 })], 7)
    expect(groups.map(g => g.label)).toEqual(['逾期 1-7 天', '逾期 8 天以上 · 该抢救了'])
  })
})

describe('规矩 B · 树上只挂树上状态', () => {
  it('八个身份里，只有 嫩芽/普通/优质/精品 算「树上」', () => {
    const onTree: BlockStatus[] = ['bud', 'normal', 'excellent', 'prime']
    const offTree: BlockStatus[] = ['loose', 'fallen', 'frozen', 'thaw']
    expect(onTree.filter(s => !isOnTreeStatus(s))).toEqual([])
    expect(offTree.filter(s => isOnTreeStatus(s))).toEqual([])
  })
})

describe('规矩 B · 树头计数守恒（一块只归一类，八个桶加起来 = 块数）', () => {
  const theme = '央地'

  function run(blocks: HighlightBlock[], meta: Record<string, MemoryMeta>) {
    const { result } = renderHook(() => useForestData(blocks, meta, 'k'))
    const tree = result.current.forestData.trees.find(t => t.id === theme)
    expect(tree).toBeTruthy()
    return tree!
  }

  it('各种身份混在一起也不重不漏', () => {
    const blocks = [
      makeBlock('b-new-1', theme, 2), // 从未复习 + 3 天内 → 嫩芽
      makeBlock('b-new-2', theme, 10), // 从未复习 + 3 天外 → 新叶
      makeBlock('b-loose', theme),
      makeBlock('b-fallen', theme, 100),
      makeBlock('b-frozen', theme, 100),
      makeBlock('b-thaw', theme),
      makeBlock('b-normal', theme),
      makeBlock('b-good', theme),
      makeBlock('b-prime', theme),
    ]
    const meta: Record<string, MemoryMeta> = {
      'b-loose': makeMeta({ nextReview: NOW + 1 * DAY, fsrsStability: 30 }),
      'b-fallen': makeMeta({ nextReview: NOW - 5 * DAY, fsrsStability: 30 }),
      'b-frozen': makeMeta({ nextReview: NOW - 60 * DAY, frozenLevel: 'shallow' }),
      'b-thaw': makeMeta({ tundraPending: true }),
      'b-normal': makeMeta({ nextReview: NOW + 30 * DAY, fsrsStability: 1 }),
      'b-good': makeMeta({ nextReview: NOW + 30 * DAY, fsrsStability: 30 }),
      'b-prime': makeMeta({ nextReview: NOW + 30 * DAY, fsrsStability: 365 }),
    }
    const tree = run(blocks, meta)

    const sum =
      tree.budCount + tree.leafCount + tree.flowerCount + tree.fruitCount +
      tree.yellowCount + tree.litterCount + tree.frozenCount + tree.thawCount
    expect(sum).toBe(tree.blockIds.length)

    // 具体归类：冻土/苔原不被"未复习新卡"分支吞掉，松动/掉落各自归位
    expect(tree.frozenCount).toBe(1)
    expect(tree.thawCount).toBe(1)
    expect(tree.yellowCount).toBe(1)
    expect(tree.litterCount).toBe(1)
  })

  it('手动冻结一个"从未复习"的块：算冻结，不算嫩芽', () => {
    const blocks = [makeBlock('b-frozen-rookie', theme, 1)]
    const meta: Record<string, MemoryMeta> = {
      // reviewCount === 0 + frozenLevel → 必须走 frozen，不能被"新卡按创建时间归嫩芽"吞掉
      'b-frozen-rookie': makeMeta({ reviewCount: 0, frozenLevel: 'shallow' }),
    }
    const tree = run(blocks, meta)
    expect(tree.frozenCount).toBe(1)
    expect(tree.budCount).toBe(0)
    expect(tree.leafCount).toBe(0)
  })

  it('树上数 = 嫩芽 + 新叶 + 开花 + 果实（松动/掉落/冻结/苔原一律不在树上）', () => {
    const blocks = [
      makeBlock('b-1', theme, 2),
      makeBlock('b-2', theme),
      makeBlock('b-3', theme, 100),
    ]
    const meta: Record<string, MemoryMeta> = {
      'b-2': makeMeta({ nextReview: NOW + 1 * DAY }),
      'b-3': makeMeta({ nextReview: NOW - 3 * DAY }),
    }
    const tree = run(blocks, meta)
    const onTree = tree.budCount + tree.leafCount + tree.flowerCount + tree.fruitCount
    expect(onTree).toBe(1) // 只有 b-1（从未复习）在树上
    expect(tree.yellowCount + tree.litterCount).toBe(2)
  })
})

describe('冻土节奏可配 · 自动沉层必须跟着设置走', () => {
  const emptyGlacier = () => ({
    frozenBlocks: [],
    shallow: [],
    mid: [],
    deep: [],
    bottom: [],
    monuments: [],
    alarmLevel: 'normal',
  })

  function litterWith(id: string, daysFallen: number) {
    const block = makeBlock(id, '央地', daysFallen)
    return {
      overdue: [makeLitter(id, { block, fallenAt: NOW - daysFallen * DAY })],
      today: [],
      upcoming: [],
      totalCount: 1,
    }
  }

  it('默认 30/60/120/180：躺了 45 天的落叶沉入浅层', () => {
    const r = migrateLitterToGlacier(litterWith('a', 45) as never, emptyGlacier() as never)
    expect(r.newGlacierData.shallow).toHaveLength(1)
    expect(r.newLitterData.overdue).toHaveLength(0)
  })

  it('默认边界是"含"：正好 60 天进中层、正好 180 天进底层', () => {
    const mid = migrateLitterToGlacier(litterWith('a', 60) as never, emptyGlacier() as never)
    expect(mid.newGlacierData.mid).toHaveLength(1)

    const bottom = migrateLitterToGlacier(litterWith('b', 180) as never, emptyGlacier() as never)
    expect(bottom.newGlacierData.bottom).toHaveLength(1)
  })

  it('把浅层线放宽到 90 天：同样躺 60 天的落叶留在落叶堆，不再被冻住', () => {
    const r = migrateLitterToGlacier(
      litterWith('a', 60) as never,
      emptyGlacier() as never,
      resolveGlacierSinkDays({ shallow: 90 }),
    )
    expect(r.newGlacierData.shallow).toHaveLength(0)
    expect(r.newGlacierData.mid).toHaveLength(0)
    expect(r.newLitterData.overdue).toHaveLength(1)
  })

  it('把中层线推到 90 天：同样 65 天的落叶只到浅层，不再进中层', () => {
    const tight = migrateLitterToGlacier(litterWith('a', 65) as never, emptyGlacier() as never)
    expect(tight.newGlacierData.mid).toHaveLength(1)

    const loose = migrateLitterToGlacier(litterWith('a', 65) as never, emptyGlacier() as never, resolveGlacierSinkDays({ mid: 90 }))
    expect(loose.newGlacierData.shallow).toHaveLength(1)
    expect(loose.newGlacierData.mid).toHaveLength(0)
  })
})

describe('§14.2 ③ 总建议：五条合成一条，按"先干哪件"排序', () => {
  const base = { dueToday: 0, upcoming: 0, overdue: 0, freezeRiskSoon: 0, waitingFruit: 0 }

  it('优先级：快冻结 > 已掉落 > 今日/即将到期 > 待采摘 > 无事', () => {
    // 全都有 → 只报最紧急的（快冻结）
    const urgent = adviseOverall({ ...base, dueToday: 3, upcoming: 4, overdue: 5, freezeRiskSoon: 2, waitingFruit: 1 })
    expect(urgent.tone).toBe('danger')
    expect(urgent.message).toContain('2 片将在 7 天内')

    expect(adviseOverall({ ...base, dueToday: 3, overdue: 5 }).tone).toBe('warn')
    expect(adviseOverall({ ...base, dueToday: 3, upcoming: 4 }).tone).toBe('info')
    expect(adviseOverall({ ...base, waitingFruit: 2 }).tone).toBe('good')
    expect(adviseOverall(base).message).toContain('今天没有该复习的卡片')
  })

  it('"今天有 N 块"里的 N 是 today + upcoming 之和（不是只看今天）', () => {
    const a = adviseOverall({ ...base, dueToday: 2, upcoming: 3 })
    expect(a.message).toContain('今天有 5 块该复习')
    // 掉落存在时同一句里要带上掉落数
    const b = adviseOverall({ ...base, dueToday: 2, upcoming: 3, overdue: 4 })
    expect(b.message).toContain('今天有 5 块该复习')
    expect(b.message).toContain('4 片落叶已掉落')
  })
})

describe('§14.1 质量档位的三行式展示：档位边界与"图标不许撞车"', () => {
  /** 造一个"距上次复习 dt 天、稳定性 S 天"的 meta，用来把 R(t) 卡在档位边界上 */
  const withRetention = (dt: number, stability: number) =>
    ({ fsrsStability: stability, lastReview: NOW - dt * DAY, reviewCount: 5 }) as never

  it('R(t) 档位边界：≥90% 优质、≥75% 良好、其余普通', () => {
    // S=10、目标留存 0.9：R(t)=exp(ln0.9·Δt/10)
    expect(computeLeafQuality(withRetention(27, 10))).toBe('good')    // ≈75.3%
    expect(computeLeafQuality(withRetention(28, 10))).toBe('normal')  // ≈74.5%
    expect(computeLeafQuality(withRetention(0, 10))).toBe('excellent') // =100%
  })

  it('档位三要素齐全（图标/名称/颜色），且图标与状态、成长阶段的表情不撞车', () => {
    const bands = ['excellent', 'good', 'normal'] as const
    for (const b of bands) {
      expect(QUALITY_CONFIG[b].label.length).toBeGreaterThan(0)
      expect(QUALITY_CONFIG[b].color).toMatch(/^#[0-9a-f]{6}$/i)
      expect(QUALITY_CONFIG[b].icon.length).toBeGreaterThan(0)
    }
    // 质量图标不得复用状态/成长词汇的表情，否则同一个表情有两种含义
    const usedElsewhere = ['🍂', '🍋', '🌸', '🍎', '🌱', '🌿', '❄️', '🧊', '🌨️', '💎', '🪨', '🗿']
    const qualityIcons = bands.map(b => QUALITY_CONFIG[b].icon)
    expect(qualityIcons.filter(i => usedElsewhere.includes(i))).toEqual([])
    expect(new Set(qualityIcons).size).toBe(3)
  })
})
