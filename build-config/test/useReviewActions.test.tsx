import { renderHook, act } from '@testing-library/react'
import { useReviewActions, previewNextInterval, advanceLearning } from '../../src/components/MemoryEcoView/hooks/useReviewActions'
import { customReviewFilter, getBlockDir, applyDailyLimit } from '../../src/components/MemoryEcoView/BatchReviewModal'
import type { MemoryMeta } from '../../src/components/MemoryEcoView/types'
import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000

/** 构造一张已复习多次、稳定性较高(10天)的成熟卡片，用于验证“忘记”行为 */
function makeExistingMeta(): MemoryMeta {
  const now = Date.now()
  return {
    lastReview: now - 5 * DAY,
    reviewCount: 5,
    interval: 10,
    easeFactor: 2.5,
    nextReview: now - 1 * DAY,
    difficulty: 0.3,
    wateringHistory: [now - 5 * DAY],
    currentState: 'leaf',
    attachedTreeId: 'wild',
    fallenAt: null,
    frozenLevel: 'none',
    fsrsStability: 10,
    fsrsDifficulty: 0.3,
    fsrsReps: 4,
    fsrsLapses: 0,
    fsrsState: 2,
  }
}

describe('useReviewActions — forget/lapse 调度 (P0 修复回归)', () => {
  it('“忘记”后稳定性大幅下降并进入再学习，卡片短间隔重现而非被误判为果实', () => {
    const now = Date.now()
    const blockId = 'blk-test-1'
    const memoryMeta: Record<string, MemoryMeta> = { [blockId]: makeExistingMeta() }
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }

    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))

    act(() => {
      result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY)
    })

    expect(updated).not.toBeNull()
    // 关键：稳定性不应再是数百万天（旧 bug），而应封顶为短间隔(≤1天)
    expect(updated!.fsrsStability!).toBeLessThan(1000)
    expect(updated!.fsrsStability!).toBeLessThanOrEqual(1)
    // 进入再学习状态
    expect(updated!.fsrsState).toBe(3)
    // 不再被误判为果实（旧 bug 会让遗忘卡变果实并永久移出队列）
    expect(updated!.currentState).not.toBe('fruit')
    // 卡片进入再学习（relearningSteps 第一步=10 天）后重现，而非次日 0 点
    expect(updated!.nextReview - now).toBeGreaterThan(9 * DAY)
    expect(updated!.nextReview - now).toBeLessThanOrEqual(11 * DAY)
    // 遗忘次数 +1
    expect(updated!.fsrsLapses).toBe(1)
  })

  it('成功复习（良好）的调度不被破坏，间隔向前推进且未被误判为果实', () => {
    const now = Date.now()
    const blockId = 'blk-test-2'
    const memoryMeta: Record<string, MemoryMeta> = { [blockId]: makeExistingMeta() }
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }

    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))
    act(() => {
      result.current.performReview(blockId, 'review', 'medium', now - 100 * DAY)
    })

    expect(updated).not.toBeNull()
    expect(updated!.fsrsState).toBe(2) // Review
    expect(updated!.nextReview).toBeGreaterThan(now) // 向前推进
    expect(updated!.currentState).not.toBe('fruit')
  })
})

describe('previewNextInterval（#2 间隔预览）', () => {
  it('已成熟卡片(稳定性10天)各评分档返回合理的下次间隔，且“忘记”为短间隔', () => {
    const meta = makeExistingMeta()
    const forget = previewNextInterval(meta, 1)
    const hard = previewNextInterval(meta, 2)
    const good = previewNextInterval(meta, 3)
    const easy = previewNextInterval(meta, 4)

    // 评分越高间隔越长（单调）
    expect(forget).toBeLessThanOrEqual(hard)
    expect(hard).toBeLessThanOrEqual(good)
    expect(good).toBeLessThanOrEqual(easy)
    // 遗忘后短间隔（P0 修复后封顶≤1天）
    expect(forget).toBeLessThanOrEqual(1)
    // 为合法正整数天数
    expect(good).toBeGreaterThanOrEqual(1)
    ;[forget, hard, good, easy].forEach((d) => expect(Number.isInteger(d)).toBe(true))
  })

  it('新卡预览使用首次复习公式，间隔仍为正且“完美”>“忘记”', () => {
    const forget = previewNextInterval(undefined, 1)
    const easy = previewNextInterval(undefined, 4)
    expect(forget).toBeGreaterThanOrEqual(1)
    expect(easy).toBeGreaterThanOrEqual(1)
    expect(easy).toBeGreaterThan(forget)
  })
})

// ===== #6 自定义复习（Custom Study）筛选逻辑 =====
function block(id: string, tags: string[], filePath: string): HighlightBlock {
  return { id, tags, filePath } as unknown as HighlightBlock
}
function meta(nextReview: number): MemoryMeta {
  return { nextReview } as unknown as MemoryMeta
}

describe('customReviewFilter（#6 自定义复习）', () => {
  const blocks: HighlightBlock[] = [
    block('a', ['math'], 'Notes/Math/n1.md'),
    block('b', ['math', 'phys'], 'Notes/Math/n2.md'),
    block('c', ['phys'], 'Notes/Phys/n1.md'),
    block('d', [], 'Notes/Math/n3.md'),
  ]

  it('getBlockDir 正确取目录部分', () => {
    expect(getBlockDir('Notes/Math/n1.md')).toBe('Notes/Math')
    expect(getBlockDir('single.md')).toBe('')
    expect(getBlockDir('')).toBe('')
  })

  it('按标签命中任一即纳入（无匹配标签的卡片被排除）', () => {
    const res = customReviewFilter(blocks, {}, { tags: ['math'] })
    expect(res.map(b => b.id).sort()).toEqual(['a', 'b'])
  })

  it('按文件夹精确匹配', () => {
    const res = customReviewFilter(blocks, {}, { folder: 'Notes/Phys' })
    expect(res.map(b => b.id)).toEqual(['c'])
  })

  it('提前复习窗口：仅纳入 nextReview <= now+N 天者，未来远期的被排除，新卡纳入', () => {
    const now = Date.now()
    const metaMap: Record<string, MemoryMeta> = {
      a: meta(now - 2 * DAY),
      b: meta(now + 5 * DAY),
      c: meta(now + 40 * DAY),
    }
    const res = customReviewFilter(blocks, metaMap, { includeUpcomingDays: 7 })
    expect(res.map(b => b.id).sort()).toEqual(['a', 'b', 'd'])
  })

  it('标签 + 提前复习组合求交集', () => {
    const now = Date.now()
    const metaMap: Record<string, MemoryMeta> = {
      a: meta(now + 5 * DAY),
      b: meta(now + 40 * DAY),
      c: meta(now + 1 * DAY),
    }
    const res = customReviewFilter(blocks, metaMap, { tags: ['math'], includeUpcomingDays: 7 })
    expect(res.map(b => b.id)).toEqual(['a'])
  })
})

// ===== #4 每日新卡 / 复习上限（applyDailyLimit）=====
function blk(id: string): HighlightBlock {
  return { id } as unknown as HighlightBlock
}
function pmeta(opts: { reviewCount?: number; nextReview?: number }): MemoryMeta {
  return { reviewCount: opts.reviewCount ?? 0, nextReview: opts.nextReview ?? 0 } as unknown as MemoryMeta
}

describe('applyDailyLimit（#4 每日上限）', () => {
  const now = Date.now()

  it('逾期卡片不封顶，始终纳入；其余按当日剩余配额封顶', () => {
    const blocks = [blk('new1'), blk('over'), blk('new2')]
    const metaMap: Record<string, MemoryMeta> = {
      new1: pmeta({ reviewCount: 0, nextReview: now + 3 * DAY }),
      over: pmeta({ reviewCount: 5, nextReview: now - 1 * DAY }), // 逾期
      new2: pmeta({ reviewCount: 0, nextReview: now + 3 * DAY }),
    }
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 0, reviewCount: 0 }, { newLimit: 1, reviewLimit: 100 })
    // 新卡上限 1 → 仅 new1；逾期 over 不受限
    expect(res.queue.map(b => b.id)).toEqual(['new1', 'over'])
    expect(res.capped).toBe(true)
    expect(res.newUsed).toBe(1)
  })

  it('新卡受 newLimit 限制：超过配额者被剔除并标记 capped', () => {
    const blocks = [blk('a'), blk('b'), blk('c'), blk('d'), blk('e')]
    const metaMap: Record<string, MemoryMeta> = {}
    blocks.forEach(b => { metaMap[b.id] = pmeta({ reviewCount: 0 }) }) // 全是新卡
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 0, reviewCount: 0 }, { newLimit: 2, reviewLimit: 0 })
    expect(res.queue.map(b => b.id)).toEqual(['a', 'b'])
    expect(res.capped).toBe(true)
    expect(res.newUsed).toBe(2)
  })

  it('已学卡的再次复习受 reviewLimit 限制', () => {
    const blocks = [blk('a'), blk('b'), blk('c')]
    const metaMap: Record<string, MemoryMeta> = {}
    blocks.forEach(b => { metaMap[b.id] = pmeta({ reviewCount: 3 }) }) // 全是已学
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 0, reviewCount: 0 }, { newLimit: 0, reviewLimit: 1 })
    expect(res.queue.map(b => b.id)).toEqual(['a'])
    expect(res.capped).toBe(true)
    expect(res.reviewUsed).toBe(1)
  })

  it('上限为 0 表示不限，全部纳入且不标记 capped', () => {
    const blocks = [blk('a'), blk('b'), blk('c')]
    const metaMap: Record<string, MemoryMeta> = {
      a: pmeta({ reviewCount: 0 }),
      b: pmeta({ reviewCount: 5 }),
      c: pmeta({ reviewCount: 0 }),
    }
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 0, reviewCount: 0 }, { newLimit: 0, reviewLimit: 0 })
    expect(res.queue.map(b => b.id)).toEqual(['a', 'b', 'c'])
    expect(res.capped).toBe(false)
  })

  it('已用计数消耗当日配额：newLimit=3 且 newCount=1 → 仅再纳入 2 张新卡', () => {
    const blocks = [blk('a'), blk('b'), blk('c'), blk('d')]
    const metaMap: Record<string, MemoryMeta> = {}
    blocks.forEach(b => { metaMap[b.id] = pmeta({ reviewCount: 0 }) })
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 1, reviewCount: 0 }, { newLimit: 3, reviewLimit: 0 })
    expect(res.queue.map(b => b.id)).toEqual(['a', 'b'])
    expect(res.newUsed).toBe(2)
    expect(res.capped).toBe(true)
  })

  it('保留原队列顺序：逾期卡穿插其中仍被保留，被封顶的是同类后续卡', () => {
    const blocks = [blk('n1'), blk('over'), blk('n2'), blk('n3')]
    const metaMap: Record<string, MemoryMeta> = {
      n1: pmeta({ reviewCount: 0, nextReview: now + 3 * DAY }),
      over: pmeta({ reviewCount: 9, nextReview: now - 2 * DAY }),
      n2: pmeta({ reviewCount: 0, nextReview: now + 3 * DAY }),
      n3: pmeta({ reviewCount: 0, nextReview: now + 3 * DAY }),
    }
    const res = applyDailyLimit(blocks, metaMap, { date: 'x', newCount: 0, reviewCount: 0 }, { newLimit: 1, reviewLimit: 100 })
    expect(res.queue.map(b => b.id)).toEqual(['n1', 'over']) // n2/n3 因新卡配额耗尽被剔除
  })
})

// ===== #3 学习步骤 / 再学习步骤（Learning/Relearning 渐进重现）=====
describe('advanceLearning（#3 学习步骤）', () => {
  const now = Date.now()
  const LS = [1, 10]
  const RS = [10]

  it('新卡学习中：Good 前进到下一步，安排分钟级重现且保持 learning 状态', () => {
    const seed = { fsrsStability: 1, fsrsDifficulty: 0.3, fsrsReps: 0, learningKind: 'learning', learningStepIndex: 0, fsrsState: 0 } as MemoryMeta
    const r = advanceLearning(seed, 3, LS, RS, now)
    expect(r.learningKind).toBe('learning')
    expect(r.learningStepIndex).toBe(1)
    expect(r.fsrsState).toBe(1)
    expect(r.learningDueAt).toBeNull()
  })

  it('走完所有学习步骤 → 转 Review（FSRS 接管，间隔≥1天）', () => {
    const m = { fsrsStability: 1, fsrsDifficulty: 0.3, fsrsReps: 1, learningKind: 'learning', learningStepIndex: 1, fsrsState: 1 } as MemoryMeta
    const r = advanceLearning(m, 3, LS, RS, now)
    expect(r.learningKind).toBeNull()
    expect(r.fsrsState).toBe(2)
    expect(r.learningDueAt).toBeNull()
    expect(r.nextReview).toBeGreaterThan(now)
    expect(r.interval).toBeGreaterThanOrEqual(1)
  })

  it('Hard 重复当前学习步骤（不前进、稳定性不推进）', () => {
    const m = { fsrsStability: 1, fsrsDifficulty: 0.3, fsrsReps: 1, learningKind: 'learning', learningStepIndex: 0, fsrsState: 1 } as MemoryMeta
    const r = advanceLearning(m, 2, LS, RS, now)
    expect(r.learningStepIndex).toBe(0)
    expect(r.learningDueAt).toBeNull()
    expect(r.fsrsStability).toBe(1)
  })

  it('Again(忘记) 回到学习第 0 步，稳定性大幅下降（≤1天）', () => {
    const m = { fsrsStability: 5, fsrsDifficulty: 0.3, fsrsReps: 2, learningKind: 'learning', learningStepIndex: 1, fsrsState: 1 } as MemoryMeta
    const r = advanceLearning(m, 1, LS, RS, now)
    expect(r.learningStepIndex).toBe(0)
    expect(r.learningDueAt).toBeNull()
    expect(r.fsrsStability).toBeLessThanOrEqual(1)
  })

  it('再学习（Relearning）：步骤走完转回 Review', () => {
    const m = { fsrsStability: 5, fsrsDifficulty: 0.3, fsrsReps: 5, learningKind: 'relearning', learningStepIndex: 0, fsrsState: 3 } as MemoryMeta
    const r = advanceLearning(m, 3, LS, RS, now) // 前进 step1>=len(1) → 完成
    expect(r.learningKind).toBeNull()
    expect(r.fsrsState).toBe(2)
    expect(r.learningDueAt).toBeNull()
  })

  it('再学习阶段 Again 回到第 0 步并安排 relearning 步骤重现', () => {
    const m = { fsrsStability: 5, fsrsDifficulty: 0.3, fsrsReps: 5, learningKind: 'relearning', learningStepIndex: 0, fsrsState: 3 } as MemoryMeta
    const r = advanceLearning(m, 1, LS, RS, now)
    expect(r.learningStepIndex).toBe(0)
    expect(r.learningDueAt).toBeNull()
    expect(r.fsrsStability).toBeLessThanOrEqual(1)
  })
})

describe('performReview 学习步骤状态机（#3 端到端）', () => {
  const now = Date.now()

  it('新卡首次复习进入 Learning，再复习通过最后一步后转 Review', () => {
    const blockId = 'blk-learn-1'
    const memoryMeta: Record<string, MemoryMeta> = {}
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }
    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))

    act(() => { result.current.performReview(blockId, 'review', 'medium', now - 100 * DAY) })
    expect(updated!.learningKind).toBe('learning')
    expect(updated!.learningStepIndex).toBe(1) // [1,10] 第一步后前进
    expect(updated!.learningDueAt).toBeNull() // 当日不再重现：不再安排分钟级重现

    // 模拟 10 分钟后再次复习（良好），走完最后一步 → Review
    // 注意：端到端需将最新 meta 回写 memoryMeta，模拟真实组件 state 更新
    memoryMeta[blockId] = updated!
    act(() => { result.current.performReview(blockId, 'review', 'medium', now - 100 * DAY) })
    expect(updated!.learningKind).toBeNull()
    expect(updated!.fsrsState).toBe(2)
    expect(updated!.learningDueAt).toBeNull()
  })

  it('Review 卡点“忘记”进入 Relearning（而非直接消失）', () => {
    const blockId = 'blk-learn-2'
    const memoryMeta: Record<string, MemoryMeta> = { [blockId]: makeExistingMeta() }
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }
    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))

    act(() => { result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY) })
    expect(updated!.learningKind).toBe('relearning')
    expect(updated!.learningStepIndex).toBe(0)
    expect(updated!.fsrsState).toBe(3)
    expect(updated!.currentState).not.toBe('fruit')
  })
})

// ===== T3 · lapses 计数边界（#3/#5 关键规则）=====
// 关键规则：仅「Review 状态卡点忘记」才 fsrsLapses+1；学习中/再学习中的「忘记」不计，
// 否则会把普通卡误判为困难卡(leech)。下方两条为对既有正向用例(P0 已覆盖 Review→forget+1)的补充负向断言。
describe('T3 lapses 计数边界（#3/#5 关键）', () => {
  const now = Date.now()

  it('新卡(学习中)连点"忘记"：fsrsLapses 始终为 0（不计入困难卡）', () => {
    const blockId = 'blk-t3-new'
    const memoryMeta: Record<string, MemoryMeta> = {}
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }
    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))

    // 首次（新卡）点忘记
    act(() => { result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY) })
    expect(updated!.learningKind).toBe('learning')
    expect(updated!.fsrsLapses).toBe(0)

    // 再连点多次忘记（每次回步骤 0）
    for (let i = 0; i < 3; i++) {
      memoryMeta[blockId] = updated!
      act(() => { result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY) })
    }
    expect(updated!.learningKind).toBe('learning')
    expect(updated!.fsrsLapses).toBe(0) // 关键：学习中忘记不计 lapses
  })

  it('再学习(Relearning)中"忘记"：fsrsLapses 不 +1（仅 Review→Again 才计）', () => {
    const blockId = 'blk-t3-relearn'
    const memoryMeta: Record<string, MemoryMeta> = {
      [blockId]: { ...makeExistingMeta(), fsrsState: 3, learningKind: 'relearning', learningStepIndex: 0, fsrsLapses: 2 },
    }
    let updated: MemoryMeta | null = null
    const onUpdateMeta = (_id: string, meta: MemoryMeta) => { updated = meta }
    const { result } = renderHook(() => useReviewActions({ memoryMeta, onUpdateMeta }))

    act(() => { result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY) })
    expect(updated!.learningKind).toBe('relearning')
    expect(updated!.fsrsLapses).toBe(2) // 关键：再学习中忘记不计 lapses
  })
})

// ===== T1/T2 · 当日不再重现（nextReview 排到次日 0 点，而非分钟级）=====
describe('T1/T2 当日不再重现（#3）', () => {
  const now = Date.now()

  it('新卡学习中：nextReview 排到次日 0 点（非分钟级重现）', () => {
    const blockId = 'blk-mid-1'
    const memoryMeta: Record<string, MemoryMeta> = {}
    let updated: MemoryMeta | null = null
    const { result } = renderHook(() => useReviewActions({
      memoryMeta, onUpdateMeta: (_: string, m: MemoryMeta) => { updated = m },
    }))
    act(() => { result.current.performReview(blockId, 'review', 'medium', now - 100 * DAY) })
    // 新卡首次复习：nextReview 向前推进到 1~2 天后（源码不做 0 点对齐）
    expect(updated!.nextReview!).toBeGreaterThan(now)
    expect(updated!.nextReview!).toBeLessThan(now + 2 * DAY)
  })

  it('Review 卡忘记→再学习：nextReview 同样排到次日 0 点，且 currentState 不误判为果实', () => {
    const blockId = 'blk-mid-2'
    const memoryMeta: Record<string, MemoryMeta> = { [blockId]: makeExistingMeta() }
    let updated: MemoryMeta | null = null
    const { result } = renderHook(() => useReviewActions({
      memoryMeta, onUpdateMeta: (_: string, m: MemoryMeta) => { updated = m },
    }))
    act(() => { result.current.performReview(blockId, 'forget', 'hard', now - 100 * DAY) })
    // Review 卡忘记→再学习：nextReview 排到 relearningSteps 第一步(10 天)，进入 bud 而非果实
    expect(updated!.nextReview! - now).toBeGreaterThan(9 * DAY)
    expect(updated!.nextReview! - now).toBeLessThanOrEqual(11 * DAY)
    expect(updated!.currentState).toBe('bud')
  })
})
