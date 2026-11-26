// 记忆森林视图 · 🧭 探索模式选卡逻辑（补强双驱动力中的"好奇心"维度）
// ────────────────────────────────────────────────────────────
// 与"🎲 随机复习"的区别：随机复习是效率驱动（全卡 shuffle、计入每日配额）；
// 探索模式是惊喜驱动（种子定向抽卡、谜面→揭晓、不计入每日配额、排除逾期卡）。
// 全部为纯函数，便于单测与复用。

import { HighlightBlock } from '../../../types'
import { FALLBACK_FIRST_INTERVAL_DAYS } from '../constants'
import { MemoryMeta, Fruit, computeOverdueDays, getGrowthStage, isWildBlock } from '../types'
import { TIME } from '../../../constants'
import { formatDateString } from '../../../utils/date'

export type ExploreMode = 'rediscover' | 'serendipity' | 'wild' | 'daily'

export interface ExploreSeedMeta {
  mode: ExploreMode
  icon: string
  title: string
  prompt: string   // 谜面提示语（揭晓前展示）
  desc: string     // 种子选择卡描述
  empty: string    // 无可探索卡片时的友好提示
}

// 四种探索种子的文案与元信息（daily 为智能推荐，置顶突出）
export const EXPLORE_SEEDS: ExploreSeedMeta[] = [
  {
    mode: 'daily',
    icon: '🌅',
    title: '今日推荐',
    prompt: '这张记忆正在悄悄褪色，趁还记得，和它打个招呼吧',
    desc: 'AI 按遗忘曲线挑出今天最值得重温的 1 张',
    empty: '暂时没有可推荐的卡片，去复习一些卡片，明天的推荐就会出现',
  },
  {
    mode: 'rediscover',
    icon: '🍎',
    title: '重温惊喜',
    prompt: '你曾收获的果实，还记得它的味道吗？',
    desc: '从已成熟的果实中随机重温 1–3 张',
    empty: '还没有成熟的果实可供重温，先把卡片培育成果实吧',
  },
  {
    mode: 'serendipity',
    icon: '🔗',
    title: '奇妙联结',
    prompt: '它们共享同一个标签，却分属不同主题——想看看彼此的联系吗？',
    desc: '发现跨主题却共享标签的两张卡片',
    empty: '暂未找到跨主题的联结卡片，多给卡片打些标签会更容易发现哦',
  },
  {
    mode: 'wild',
    icon: '🪴',
    title: '荒野拾遗',
    prompt: '森林深处还藏着这张，想认识它吗？',
    desc: '从野生灌木丛中拾取一张冷门卡片',
    empty: '野生灌木丛暂时没有可探索的卡片',
  },
]

/** 是否逾期（学习中卡片不算逾期，探索保持轻松基调，排除逾期/落叶卡）
 *  统一委托 types.ts 的 computeStatus（本地日期 0 点边界），
 *  与森林/批量复习口径一致：今天到期不算逾期（仍可探索），不再被裸时间戳误判为逾期。 */
function isOverdue(meta?: MemoryMeta, createdAt = 0): boolean {
  if (!meta) return false
  if (meta.learningDueAt) return false
  return computeOverdueDays(meta, createdAt) > 0
}

/** 本地日期字符串 YYYY-MM-DD（本地时区，与 getTodayString 同口径，避免 UTC 切片跨午夜误判） */
function dateStr(ts: number): string {
  return formatDateString(new Date(ts))
}

/**
 * 由复习事件日志计算真实连续复习天数（streak）。
 * - 若今天已有复习记录，连续计到今天；
 * - 若今天尚无复习，则从昨天起算（今天还没复习不视为中断，给用户当日宽限）。
 */
export function calcReviewStreak(reviewLog: { ts: number }[]): number {
  if (!reviewLog || reviewLog.length === 0) return 0
  const days = new Set(reviewLog.map(e => dateStr(e.ts)))
  const cursor = new Date()
  if (!days.has(dateStr(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1)
  }
  let streak = 0
  while (days.has(dateStr(cursor.getTime()))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

/** Fisher–Yates 洗牌（不修改入参） */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = a[i]
    a[i] = a[j]
    a[j] = tmp
  }
  return a
}

/** 归一化卡片所属主题：优先挂靠的主题树，其次 block.theme；野生/空归为空串 */
function themeOf(block: HighlightBlock, memoryMeta: Record<string, MemoryMeta>): string {
  const attached = memoryMeta[block.id]?.attachedTreeId
  if (attached && attached !== 'wild') return attached
  return (block.theme || '').trim()
}

/**
 * 奇妙联结：找一对"共享至少一个标签、但分属不同主题"的卡片。
 * 返回 [idA, idB]；找不到返回 []。
 */
export function findLinkedPair(
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>
): string[] {
  const tagMap = new Map<string, HighlightBlock[]>()
  for (const b of blocks) {
    if (isOverdue(memoryMeta[b.id], b.createdAt)) continue
    for (const t of b.tags || []) {
      const key = (t || '').trim()
      if (!key) continue
      if (!tagMap.has(key)) tagMap.set(key, [])
      tagMap.get(key)!.push(b)
    }
  }
  for (const tag of shuffle(Array.from(tagMap.keys()))) {
    const group = shuffle(tagMap.get(tag)!)
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (themeOf(group[i], memoryMeta) !== themeOf(group[j], memoryMeta)) {
          return [group[i].id, group[j].id]
        }
      }
    }
  }
  return []
}

/**
 * 今日探索推荐（v2）：按遗忘曲线从"非逾期、已学会/已果实"的卡片里挑出
 * 最该重温的 1 张——即 nextReview 最临近（记忆最摇摇欲坠但还没逾期）的卡片，
 * 果实优先。返回 [blockId]，找不到返回 []。
 */
export function pickDailyExplore(
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>
): string[] {
  const now = Date.now()
  const candidates: { id: string; score: number }[] = []
  for (const b of blocks) {
    const meta = memoryMeta[b.id]
    if (!meta) continue
    if (isOverdue(meta, b.createdAt)) continue
    if (computeOverdueDays(meta, b.createdAt) > 0) continue
    // "是否果实"是成长阶段（净历练派生），与身份无关
    const isFruit = getGrowthStage(meta) === 'fruit'
    const reviewedBefore = (meta.reviewCount ?? 0) > 0
    // 仅纳入已学过 / 已果实的卡片（新卡由正式复习流程承接，不抢戏）
    if (!isFruit && !reviewedBefore) continue
    const nextReview = typeof meta.nextReview === 'number' && meta.nextReview > 0
      ? meta.nextReview
      : now + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
    const timeToReview = nextReview - now // 越小越该重温
    // 果实加权 + 越临近复习点权重越高
    const score = (isFruit ? 1_000_000 : 0) - timeToReview
    candidates.push({ id: b.id, score })
  }
  if (candidates.length === 0) return []
  candidates.sort((a, b) => b.score - a.score)
  return [candidates[0].id]
}

/**
 * 按种子模式抽取探索卡片，返回 blockId 队列（1–3 张）。
 * - daily：AI 按遗忘曲线挑出最该重温的 1 张（今日推荐）
 * - rediscover：果仓果实优先，回退到森林中已成熟（state==='fruit'）的卡片；随机 1–3 张
 * - serendipity：跨主题共享标签的一对卡片
 * - wild：野生灌木丛随机 1 张
 * 均排除逾期卡，保持"轻松探索"基调。
 */
export function pickExploreSeed(
  mode: ExploreMode,
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  fruits: Fruit[]
): string[] {
  const byId = new Map(blocks.map(b => [b.id, b]))

  if (mode === 'daily') {
    return pickDailyExplore(blocks, memoryMeta)
  }

  if (mode === 'rediscover') {
    let ids = fruits
      .map(f => f.blockId)
      .filter(id => byId.has(id) && !isOverdue(memoryMeta[id], byId.get(id)?.createdAt ?? 0))
    if (ids.length === 0) {
      ids = blocks
        .filter(b => {
          const meta = memoryMeta[b.id]
          if (!meta || isOverdue(meta, b.createdAt)) return false
          return getGrowthStage(meta) === 'fruit'
        })
        .map(b => b.id)
    }
    // 去重后随机取 1–3 张
    return shuffle(Array.from(new Set(ids))).slice(0, 3)
  }

  if (mode === 'serendipity') {
    return findLinkedPair(blocks, memoryMeta)
  }

  // wild：野生灌木丛（无主题卡片）
  const ids = blocks
    .filter(b => isWildBlock(b) && !isOverdue(memoryMeta[b.id], b.createdAt))
    .map(b => b.id)
  return shuffle(ids).slice(0, 1)
}
