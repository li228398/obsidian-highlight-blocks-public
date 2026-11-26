/**
 * 把现有数据装配成「它做判断所需的上下文」。
 *
 * 零新增采集（方案 §14.7）：全部读自 analytics-data.json 与块缓存。
 * 这里是纯函数，不读文件、不 await —— 块列表由调用方 `getBlocksFromCache()` 取好传进来，
 * 富矿长文按需传入（全库扫描代价高，别放在每次开场里）。
 */

import { getAnalyticsData, getDailyReviewCounts, getReviewLog } from '../../core/memory/analyticsStorage'
import type { HighlightBlock } from '../../types'
import { stageOf } from './session'
import type { FriendContext, FriendMemory } from './types'

const DAY = 86400000
/** 没有复习记录时的"很久没见"哨兵值（session.ts 靠它判断） */
export const NEVER_REVIEWED = 999
/** 反直觉卡门槛：忘过这么多次才值得单独拎出来 */
const LAPSE_THRESHOLD = 3

export interface LongFileInput {
  path: string
  name?: string
  words: number
}

export interface AssembleInput {
  memory: FriendMemory
  blocks: HighlightBlock[]
  /** 富矿长文；不传就是没有（对应方案里的"不硬编数据话题"） */
  longUntouched?: LongFileInput[]
  now?: number
}

function titleOf(block: HighlightBlock | undefined): string {
  if (!block) return '这张卡'
  const t = (block.title ?? '').trim()
  if (t) return t
  const first = (block.content ?? '').replace(/\s+/g, ' ').trim()
  return first.length > 12 ? `${first.slice(0, 12)}…` : first || '这张卡'
}

function baseName(path: string): string {
  const file = path.split('/').pop() ?? path
  return file.replace(/\.md$/i, '')
}

export function assembleContext({
  memory,
  blocks,
  longUntouched = [],
  now = Date.now(),
}: AssembleInput): FriendContext {
  const analytics = getAnalyticsData()
  const meta = analytics.memoryMeta ?? {}
  const blockMap = new Map(blocks.map(b => [b.id, b]))

  // 逾期：优先用记忆森林算好的队列（和用户看到的数字一致），没有就按 nextReview 兜底
  const litterOverdue = analytics.litterData?.overdue ?? []
  const overdueIds = litterOverdue.length
    ? litterOverdue.map(it => it.blockId)
    : Object.entries(meta)
        .filter(([, m]) => typeof m.nextReview === 'number' && m.nextReview > 0 && m.nextReview < now)
        .map(([id]) => id)

  const maxDaysOverdue = litterOverdue.length
    ? litterOverdue.reduce((max, it) => Math.max(max, it.daysOverdue ?? 0), 0)
    : 0

  // 反复遗忘的卡：lapses 降序取前 3
  const hardCards = Object.entries(meta)
    .map(([blockId, m]) => ({ blockId, lapses: m.fsrsLapses ?? 0 }))
    .filter(c => c.lapses >= LAPSE_THRESHOLD && blockMap.has(c.blockId))
    .sort((a, b) => b.lapses - a.lapses)
    .slice(0, 3)
    .map(c => {
      const block = blockMap.get(c.blockId)
      return {
        blockId: c.blockId,
        title: titleOf(block),
        theme: block?.theme,
        lapses: c.lapses,
        filePath: block?.filePath,
      }
    })

  const today = getDailyReviewCounts()
  const reviewedToday = today.newCount + today.reviewCount

  const log = getReviewLog()
  const lastReviewAt = log.length ? log[log.length - 1].ts : 0
  const daysSinceLastReview = lastReviewAt
    ? Math.max(0, Math.floor((now - lastReviewAt) / DAY))
    : NEVER_REVIEWED

  return {
    totalBlocks: blocks.length,
    overdueCount: overdueIds.length,
    maxDaysOverdue,
    reviewedToday,
    daysSinceLastReview,
    hardCards,
    longUntouched: longUntouched.slice(0, 3).map(f => ({
      path: f.path,
      name: f.name?.trim() || baseName(f.path),
      words: f.words,
    })),
    stage: stageOf(memory.sessions),
    hour: new Date(now).getHours(),
  }
}
