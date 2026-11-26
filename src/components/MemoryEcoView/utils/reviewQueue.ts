/**
 * 「今天的复习」主队列（方案 §14.3）。
 *
 * 为什么要这个文件：原先有 **9 种复习模式**（批量/随机/新叶/落叶/松动/极限抢修/
 * 均衡负载/标签桥/质量），入口散在 6 处，用户面对的第一件事是"我该点哪个" ——
 * **模式过多本身就是安排困难的来源**。现在把"该复习谁"收成一条**可解释的队列**：
 * 排在前面的每一张都能说出理由（档位标签），用户只需决定"今天做几张"。
 *
 * 三条设计约束：
 *   ① 档位边界**复用落叶堆分组那套**（`sinkShallow` = 掉落满多少天沉入冻土，可在设置里改），
 *      否则会出现"队列说 30 天该抢救、落叶堆分组说 60 天"，两处各说各话；
 *   ② 逾期判定的唯一实现是 `computeOverdueDays`、身份的唯一定义是 `computeStatus` —— 本文件
 *      只做"分档与排序"，不自己判天数、不自己定身份；
 *   ③ **纯函数**（不 import obsidian），可整层单测。谁该被排除（冻结 / 今天已复习 / 每日上限）
 *      由调用方先过滤，本函数只回答"进来的这些，谁在前、为什么"。
 */

import { HighlightBlock } from '../../../types'
import {
  MemoryMeta,
  BlockStatus,
  computeStatus,
  computeOverdueDays,
  effectiveNextReview,
} from '../types'
import { GLACIER_SINK_DEFAULT, LOOSE_WINDOW_DAYS, localMidnight } from '../constants'
import { overdueTierText } from './litterGroups'

/** 档位：越靠前越该先动手。"为什么排这里"的答案就在档位名里。 */
export type TodayQueueTier =
  | 'learning'          // 学习中的卡（有未完成的学习步骤）—— 不复习就断在半截
  | 'tundra'            // 苔原中转：复习一次就回树上
  | 'overdueCritical'   // 逾期超过冻结线：再拖就沉冻土
  | 'overdueNearFreeze' // 逾期 8 天~冻结线：即将沉冻土
  | 'overdueRecent'     // 逾期 1~7 天：常规积压
  | 'dueToday'          // 今天到期（还没逾期）
  | 'newCard'           // 从未复习的新卡
  | 'loose'             // 未到期但已进松动窗口（树上垫底）

/** 队列顺序策略：默认走"紧急度梯子"，`overdueFirst` 把逾期档整体提前（=「抢救逾期」入口）。 */
export type TodayQueueOrder = 'default' | 'overdueFirst'

export interface TodayQueueEntry {
  blockId: string
  tier: TodayQueueTier
  /** 档位文案（与落叶堆分组同一套措辞），直接展示给用户 */
  tierLabel: string
  /** 一句话解释"为什么排在这里"（悬停提示用） */
  reason: string
  daysOverdue: number
}

export interface TodayQueueOptions {
  now?: number
  /** 逾期分档边界 = 掉落满多少天沉入冻土（来自设置「记忆森林 · 冻土节奏」，与落叶堆分组同源） */
  sinkShallow?: number
  /** 是否把「精品」纳入队列。默认 false —— STATUS_CONFIG.prime.hint 明写"默认不进复习队列" */
  includePrime?: boolean
  order?: TodayQueueOrder
}

/**
 * 档位权重（越小越靠前）。两张表是**同一个梯子的两种排法**，改一处即改全局。
 *
 * 为什么默认梯子是「逾期在前、今天到期在后」：逾期的卡会继续掉分、还会沉进冻土，
 * 而"今天到期"的卡今天做和明天做差别很小 —— 先做会恶化的那批。
 */
const TIER_RANK: Record<TodayQueueOrder, Record<TodayQueueTier, number>> = {
  default: {
    learning: 0, tundra: 1, overdueCritical: 2, overdueNearFreeze: 3, overdueRecent: 4,
    dueToday: 5, newCard: 6, loose: 7,
  },
  // 「抢救逾期」= 同一个队列把逾期档整体提到最前，其余顺序不变；
  // 刻意**不**改成"只留逾期" —— 否则今天恰好没有逾期时，这个按钮点了什么都不发生。
  overdueFirst: {
    learning: 0, overdueCritical: 1, overdueNearFreeze: 2, overdueRecent: 3, tundra: 4,
    dueToday: 5, newCard: 6, loose: 7,
  },
}

/** 常规积压档的上界：`min(7, sinkShallow)`（冻结线被调到 7 天以下时不能越界） */
function recentHi(sinkShallow: number): number {
  return Math.min(7, sinkShallow)
}

/**
 * 档位文案（方案 §四 · 名词 24 → 6）：
 * **只说用户能直接懂的事**，把调度器术语留在代码里 ——
 * 「学习中」→「刚开始学的」，「苔原中转」→「刚解冻的」（苔原是冻土序列里的中转态，
 * 但用户不需要知道"苔原"这个词，只要知道"它刚从冻土里出来、复习一次就归位"），
 * 「松动」→「快到期了」（"松动"是我们自造的状态名，用户没有任何先验）。
 * 逾期三档的文案与落叶堆分组**共用** `overdueTierText`，不会两处各说各话。
 */
function tierLabelOf(tier: TodayQueueTier, sinkShallow: number, daysOverdue: number): string {
  switch (tier) {
    case 'learning': return overdueTierText('learning', sinkShallow)
    case 'tundra': return '刚解冻的 · 复习一次就归位'
    case 'overdueRecent': return overdueTierText('recent', sinkShallow)
    case 'overdueNearFreeze': return overdueTierText('nearFreeze', sinkShallow)
    case 'overdueCritical': return overdueTierText('critical', sinkShallow)
    case 'dueToday': return '今天到期'
    case 'newCard': return '还没复习过'
    case 'loose': return `快到期了 · ${LOOSE_WINDOW_DAYS} 天内`
  }
  return `逾期 ${daysOverdue} 天`
}

function reasonOf(tier: TodayQueueTier, sinkShallow: number, daysOverdue: number): string {
  switch (tier) {
    case 'learning':
      return '这张卡有未完成的学习步骤，不复习就会断在半截'
    case 'tundra':
      return '刚从冻土解冻，复习一次就回到树上'
    case 'overdueCritical':
      return `已逾期 ${daysOverdue} 天，超过 ${sinkShallow} 天的冻结线 —— 再拖就沉入冻土`
    case 'overdueNearFreeze':
      return `已逾期 ${daysOverdue} 天，满 ${sinkShallow} 天会沉入冻土`
    case 'overdueRecent':
      return `已逾期 ${daysOverdue} 天，还没到冻结线，趁早收掉`
    case 'dueToday':
      return '今天到期，现在复习最省力'
    case 'newCard':
      return '还没复习过的新卡，按每日新卡上限推进'
    case 'loose':
      return `还没逾期，但在 ${LOOSE_WINDOW_DAYS} 天松动窗口内 —— 可以提前一点复习`
  }
  return ''
}

/**
 * 构建「今天的复习」主队列。返回顺序即复习顺序。
 *
 * **不进队列**的：冻结卡（要先在冻土区解冻）、未到期且不在松动窗口的树上卡、精品（除非 `includePrime`）。
 */
export function buildTodayQueue(
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  options: TodayQueueOptions = {}
): TodayQueueEntry[] {
  const now = options.now ?? Date.now()
  const rawShallow = options.sinkShallow
  const shallow = typeof rawShallow === 'number' && Number.isFinite(rawShallow)
    ? Math.max(1, Math.round(rawShallow))
    : GLACIER_SINK_DEFAULT.shallow
  const includePrime = !!options.includePrime
  const rank = TIER_RANK[options.order ?? 'default']
  const todayMs = localMidnight(now)

  const entries: TodayQueueEntry[] = []
  const primeIds = new Set<string>()

  for (const block of blocks) {
    const meta = memoryMeta[block.id] ?? ({} as MemoryMeta)
    const status: BlockStatus = computeStatus(meta, block.createdAt, now)

    // 冻土里的卡必须先在冻土区解冻，本队列不碰（与 BatchReviewModal 的 baseFiltered 口径一致）
    if (status === 'frozen') continue

    const daysOverdue = computeOverdueDays(meta, block.createdAt, now)
    let tier: TodayQueueTier | null = null

    if (meta.learningKind) {
      // 学习中的卡排最前：它的 daysOverdue 恒为 0，只按天数分档会一个档都匹配不到
      tier = 'learning'
    } else if (status === 'thaw') {
      tier = 'tundra'
    } else if (status === 'bud') {
      // 从未复习 = 嫩芽：算"新卡"而不是"逾期"（与 computeStatus 的优先级保持一致）
      tier = 'newCard'
    } else if (daysOverdue > 0) {
      tier = daysOverdue <= recentHi(shallow)
        ? 'overdueRecent'
        : (shallow > 7 && daysOverdue <= shallow ? 'overdueNearFreeze' : 'overdueCritical')
    } else if (localMidnight(effectiveNextReview(meta, block.createdAt)) <= todayMs) {
      tier = 'dueToday'
    } else if (status === 'prime') {
      if (includePrime) {
        tier = 'loose'
        primeIds.add(block.id)
      }
    } else if (status === 'loose') {
      tier = 'loose'
    }
    if (!tier) continue

    entries.push({
      blockId: block.id,
      tier,
      tierLabel: tierLabelOf(tier, shallow, daysOverdue),
      reason: reasonOf(tier, shallow, daysOverdue),
      daysOverdue,
    })
  }

  const byId = new Map(blocks.map(b => [b.id, b]))
  const nextReviewOf = (id: string): number => {
    const block = byId.get(id)
    return effectiveNextReview(memoryMeta[id] ?? ({} as MemoryMeta), block?.createdAt ?? 0)
  }

  return entries.sort((a, b) => {
    const ra = rank[a.tier]
    const rb = rank[b.tier]
    if (ra !== rb) return ra - rb
    // 同档内：逾期越久越前（"按逾期天数倒序"的落点）
    if (a.daysOverdue !== b.daysOverdue) return b.daysOverdue - a.daysOverdue
    // 「松动」档里优质在前、精品垫底（精品 = 记得很牢且从未遗忘）
    const pa = primeIds.has(a.blockId) ? 1 : 0
    const pb = primeIds.has(b.blockId) ? 1 : 0
    if (pa !== pb) return pa - pb
    const na = nextReviewOf(a.blockId)
    const nb = nextReviewOf(b.blockId)
    if (na !== nb) return na - nb
    return a.blockId < b.blockId ? -1 : a.blockId > b.blockId ? 1 : 0
  })
}

/** 配额一行摘要（入口处「今日已复习 8/20 · 新卡 3/10」与弹窗头部用的是同一口径）。 */
export function formatQuotaText(
  counts: { newCount: number; reviewCount: number } | undefined,
  limits: { newLimit: number; reviewLimit: number } | undefined
): string {
  if (!limits) return ''
  const k = counts?.newCount ?? 0
  const r = counts?.reviewCount ?? 0
  const kl = limits.newLimit > 0 ? String(limits.newLimit) : '∞'
  const rl = limits.reviewLimit > 0 ? String(limits.reviewLimit) : '∞'
  return `今日已复习 ${r}/${rl} · 新卡 ${k}/${kl}`
}
