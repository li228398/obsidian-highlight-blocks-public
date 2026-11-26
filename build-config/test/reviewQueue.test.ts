/**
 * 记忆森林 · 「今天的复习」主队列护栏（方案 §14.3）
 *
 * 锁四件事，都是**坏了很难看出来**的性质：
 *   ① 分层顺序（学习 → 苔原 → 逾期由远及近 → 今天到期 → 新卡 → 松动）——
 *      顺序一旦漂移，用户看到的 #N 就变成骗人的；
 *   ② 档位边界跟着设置里的冻结线（`sinkShallow`）走：不能出现"队列说 30 天该抢救、
 *      落叶堆分组说 60 天"这种各说各话；
 *   ③ 不进队列的三类（冻结 / 未到期的树上卡 / 精品）—— 精品"默认不进复习队列"
 *      是 STATUS_CONFIG 里写明的承诺，不能只写在注释里；
 *   ④ `overdueFirst` 是**换排序**而不是"只留逾期"：今天恰好没有逾期时，
 *      「抢救逾期」按钮点了不能什么都不发生。
 */
import { buildTodayQueue, formatQuotaText } from '../../src/components/MemoryEcoView/utils/reviewQueue'
import { overdueTierText } from '../../src/components/MemoryEcoView/utils/litterGroups'
import type { MemoryMeta } from '../../src/components/MemoryEcoView/types'
import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()
/** 固定"现在"，避免跑测试跨零点时 `localMidnight` 边界漂移 */
const T = NOW

function makeBlock(id: string, ageDays = 120): HighlightBlock {
  const created = T - ageDays * DAY
  return {
    id,
    title: id,
    content: `内容 ${id}`,
    theme: '测试主题',
    tags: [],
    filePath: '笔记/示例.md',
    fileName: '示例.md',
    lineNumber: 1,
    createdAt: created,
    updatedAt: created,
    fileModifiedAt: created,
    lastModifiedAt: created,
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
    lastReview: T - 5 * DAY,
    reviewCount: 3,
    interval: 5,
    easeFactor: 2.5,
    nextReview: T + 30 * DAY,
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

/** 逾期 N 天：下次复习时间落在 N 天前（createdAt 更早，`effectiveNextReview` 才认它） */
const overdueMeta = (days: number) => makeMeta({ nextReview: T - days * DAY })

/** 今天到期：nextReview 就在此刻，逾期天数为 0 */
const dueTodayMeta = () => makeMeta({ nextReview: T })

/** 新卡：从未复习（身份 = 嫩芽，不该被算成"逾期"） */
const newCardMeta = () => makeMeta({ reviewCount: 0, lastReview: 0, nextReview: T + 2 * DAY, fsrsStability: 0, fsrsReps: 0 })

/** 松动：未逾期但在 3 天松动窗口内（稳定性压低，避免被判成"精品"） */
const looseMeta = () => makeMeta({ lastReview: T - 3 * DAY, nextReview: T + 2 * DAY, fsrsStability: 5 })

/**
 * 精品：R ≥ 0.97 且从未遗忘。
 * ⚠️ `computeStatus` 里「松动窗口」判定**排在精品之前** —— 所以精品必然是"还没进松动窗口"的卡，
 * 到期日要在 3 天以外，否则身份先落成 `loose`。
 */
const primeMeta = () => makeMeta({ lastReview: T - 1.5 * DAY, nextReview: T + 10 * DAY, fsrsStability: 30, fsrsLapses: 0 })

/** 一整套八种卡（id 首字母即档位名） */
function mixedSet(): { blocks: HighlightBlock[]; meta: Record<string, MemoryMeta> } {
  const blocks = ['learning', 'tundra', 'never40', 'overdue20', 'overdue3', 'due', 'newcard', 'loose'].map(id => makeBlock(id))
  const meta: Record<string, MemoryMeta> = {
    learning: makeMeta({ learningKind: 'learning', nextReview: T + 30 * DAY }),
    tundra: makeMeta({ tundraPending: true, nextReview: T + 30 * DAY }),
    never40: overdueMeta(40),   // 超过默认 30 天冻结线 → 该抢救了
    overdue20: overdueMeta(20), // 8~30 天 → 即将沉冻土
    overdue3: overdueMeta(3),   // 1~7 天 → 常规积压
    due: dueTodayMeta(),
    newcard: newCardMeta(),
    loose: looseMeta(),
  }
  return { blocks, meta }
}

describe('§14.3 今天的复习：一列主队列', () => {
  it('分层顺序：学习 → 苔原 → 逾期由远及近 → 今天到期 → 新卡 → 松动', () => {
    const { blocks, meta } = mixedSet()
    const q = buildTodayQueue(blocks, meta, { now: T })
    expect(q.map(e => e.blockId)).toEqual([
      'learning', 'tundra', 'never40', 'overdue20', 'overdue3', 'due', 'newcard', 'loose',
    ])
  })

  it('今天到期（逾期 0 天）不会被误判成逾期', () => {
    const { blocks, meta } = mixedSet()
    const q = buildTodayQueue(blocks, meta, { now: T })
    const due = q.find(e => e.blockId === 'due')!
    expect(due.tier).toBe('dueToday')
    expect(due.daysOverdue).toBe(0)
  })

  it('学习中的卡排最前（它的逾期天数恒为 0，只按天数分档会一个档都匹配不到）', () => {
    const blocks = [makeBlock('normal'), makeBlock('studying')]
    const meta: Record<string, MemoryMeta> = {
      normal: dueTodayMeta(),
      studying: makeMeta({ learningKind: 'relearning', nextReview: T + 30 * DAY }),
    }
    expect(buildTodayQueue(blocks, meta, { now: T })[0].blockId).toBe('studying')
  })

  it('同档内：逾期越久越靠前', () => {
    const blocks = [makeBlock('a'), makeBlock('b'), makeBlock('c')]
    const meta: Record<string, MemoryMeta> = {
      a: overdueMeta(3), b: overdueMeta(6), c: overdueMeta(1),
    }
    expect(buildTodayQueue(blocks, meta, { now: T }).map(e => e.blockId)).toEqual(['b', 'a', 'c'])
  })

  it('冻结卡恒不进队（必须先到冻土区解冻）', () => {
    const blocks = [makeBlock('frozen'), makeBlock('ok')]
    const meta: Record<string, MemoryMeta> = {
      frozen: makeMeta({ frozenLevel: 'mid', nextReview: T - 5 * DAY }),
      ok: overdueMeta(5),
    }
    expect(buildTodayQueue(blocks, meta, { now: T }).map(e => e.blockId)).toEqual(['ok'])
  })

  it('未到期且不在松动窗口的树上卡不进队（否则"今天该复习"会把几百张明天的卡排进来）', () => {
    const blocks = [makeBlock('farAway'), makeBlock('ok')]
    const meta: Record<string, MemoryMeta> = {
      // 有遗漏 → R 再高也不是精品，纯粹是"还早，不用今天复习"
      farAway: makeMeta({ nextReview: T + 20 * DAY, fsrsLapses: 2 }),
      ok: overdueMeta(2),
    }
    expect(buildTodayQueue(blocks, meta, { now: T }).map(e => e.blockId)).toEqual(['ok'])
  })

  it('精品默认不进队；includePrime 时并入「松动」档且垫底', () => {
    const blocks = [makeBlock('prime'), makeBlock('loose')]
    const meta: Record<string, MemoryMeta> = { prime: primeMeta(), loose: looseMeta() }

    expect(buildTodayQueue(blocks, meta, { now: T }).map(e => e.blockId)).toEqual(['loose'])

    const withPrime = buildTodayQueue(blocks, meta, { now: T, includePrime: true })
    expect(withPrime.map(e => e.blockId)).toEqual(['loose', 'prime'])
    expect(withPrime.every(e => e.tier === 'loose')).toBe(true)
  })

  it('档位边界跟着冻结线走（默认 30 天 → 45 天算"该抢救了"；放宽到 60 天 → 只到"即将沉冻土"）', () => {
    const blocks = [makeBlock('d45')]
    const meta: Record<string, MemoryMeta> = { d45: overdueMeta(45) }

    const d30 = buildTodayQueue(blocks, meta, { now: T })[0]
    expect(d30.tier).toBe('overdueCritical')
    expect(d30.tierLabel).toContain('31 天以上')

    const d60 = buildTodayQueue(blocks, meta, { now: T, sinkShallow: 60 })[0]
    expect(d60.tier).toBe('overdueNearFreeze')
    expect(d60.tierLabel).toContain('8-60 天')
  })

  it('冻结线被调到 7 天以下时不会产出"8-7 天"这种越界档位', () => {
    const blocks = [makeBlock('d10')]
    const meta: Record<string, MemoryMeta> = { d10: overdueMeta(10) }
    const e = buildTodayQueue(blocks, meta, { now: T, sinkShallow: 7 })[0]
    expect(e.tier).toBe('overdueCritical')
    expect(e.tierLabel).toContain('8 天以上')
  })

  it('逾期档文案与落叶堆分组**同源**：队列里显示的就是 overdueTierText 的产出（方案 §四 · 名词 24 → 6）', () => {
    // 为什么钉这条：这两处原先各写一份同样的四档文案，改一处忘另一处就会出现
    // 「队列说 30 天该抢救、落叶堆说 60 天」的各说各话。现在共用 `overdueTierText`。
    expect(overdueTierText('learning', 30)).toBe('刚开始学的')
    expect(overdueTierText('recent', 30)).toBe('逾期 1-7 天')
    expect(overdueTierText('nearFreeze', 30)).toBe('逾期 8-30 天 · 快冻上了')
    expect(overdueTierText('critical', 30)).toBe('逾期 31 天以上 · 该抢救了')

    const meta: Record<string, MemoryMeta> = { d45: overdueMeta(45) }
    const q = buildTodayQueue([makeBlock('d45')], meta, { now: T })
    expect(q[0].tierLabel).toBe(overdueTierText('critical', 30))
  })

  it('overdueFirst：逾期档整体提前，其余顺序不变（不是"只留逾期"）', () => {
    const { blocks, meta } = mixedSet()
    const q = buildTodayQueue(blocks, meta, { now: T, order: 'overdueFirst' })
    expect(q.map(e => e.blockId)).toEqual([
      'learning', 'never40', 'overdue20', 'overdue3', 'tundra', 'due', 'newcard', 'loose',
    ])
    // 今天没有逾期时按钮也得有活干：队列非空
    const dueOnly = buildTodayQueue([makeBlock('d')], { d: dueTodayMeta() }, { now: T, order: 'overdueFirst' })
    expect(dueOnly.length).toBe(1)
  })

  it('顺序可解释：每一条都带非空的档位标签与理由', () => {
    const { blocks, meta } = mixedSet()
    for (const e of buildTodayQueue(blocks, meta, { now: T })) {
      expect(typeof e.tierLabel === 'string' && e.tierLabel.length > 0).toBe(true)
      expect(typeof e.reason === 'string' && e.reason.length > 0).toBe(true)
    }
  })

  it('缺 meta 的块按「新卡」处理，不会因为没数据被丢掉', () => {
    const q = buildTodayQueue([makeBlock('noMeta')], {}, { now: T })
    expect(q.length).toBe(1)
    expect(q[0].tier).toBe('newCard')
  })

  it('formatQuotaText：0 = 不限写成 ∞', () => {
    expect(formatQuotaText({ newCount: 2, reviewCount: 3 }, { newLimit: 10, reviewLimit: 20 }))
      .toBe('今日已复习 3/20 · 新卡 2/10')
    expect(formatQuotaText(undefined, { newLimit: 0, reviewLimit: 0 }))
      .toBe('今日已复习 0/∞ · 新卡 0/∞')
    expect(formatQuotaText(undefined, undefined)).toBe('')
  })
})
