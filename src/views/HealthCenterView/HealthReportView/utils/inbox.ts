import type { ThankYouMessage } from '../types.ts'
import type { LogEvent } from '../generators.ts'

/**
 * 小镇信箱（2026-11-09 S1b）：把「镇邮局 / 居民感谢信 / 镇长日志」三份同构消息
 * 归并成一条统一消息流。
 *
 * 三者原来各写一套列表渲染（未读底色、左边框、日期、正文），只是数据源不同：
 * - mail   ← generateInitialTownMail()，date 是「今天 / 昨天 / N天前」相对文案
 * - thanks ← generateThankYouMessages()，timestamp 是毫秒
 * - log    ← generateMayorEvents()，date 是 YYYY-MM-DD（或 'week'）+ 时刻 HH:mm
 * 这里只做数据归一，不动三条生成逻辑；排序统一按估算时间戳倒序（最新在上）。
 */

export type InboxSource = 'mail' | 'thanks' | 'log'

export interface InboxMailItem {
  from: string
  subject: string
  content: string
  unread: boolean
  date: string
}

export interface InboxItem {
  /** 列表 key，跨来源唯一 */
  key: string
  source: InboxSource
  icon: string
  /** 发件人 / 居民名；日志为空 */
  from: string
  /** 主题；来信有，其余为空 */
  title: string
  content: string
  /** 仅用于排序的估算毫秒时间戳，不对外展示 */
  sortTs: number
  /** 展示用日期：「今天」/「11月9日」/「2026-11-09」 */
  dateLabel: string
  /** 展示用时刻：HH:mm，没有则为空 */
  timeLabel: string
  unread: boolean
  relatedBlockId?: string
  relatedCommunity?: string
  /** 邮局原始下标：标记已读要靠它精确定位 */
  mailIndex?: number
  /** 感谢信原始 id */
  thanksId?: string
}

const DAY_MS = 24 * 60 * 60 * 1000

const startOfToday = (): number => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 「今天 / 昨天 / N天前」→ 天数；解析不了返回 null */
export const parseRelativeDay = (label: string): number | null => {
  const t = (label || '').trim()
  if (!t) return null
  if (t === '今天' || t === '今日') return 0
  if (t === '昨天' || t === '昨日') return 1
  const m = t.match(/^(\d+)\s*天前$/)
  return m ? Number(m[1]) : null
}

const parseLogMs = (date: string, time: string): number => {
  const rel = parseRelativeDay(date)
  if (rel !== null) return startOfToday() - rel * DAY_MS
  if (!date || date === 'week') return 0
  const ms = Date.parse(`${date}T${time || '00:00'}:00`)
  return Number.isNaN(ms) ? 0 : ms
}

export function buildInbox(opts: {
  mails?: InboxMailItem[]
  thanks?: ThankYouMessage[]
  logs?: LogEvent[]
}): InboxItem[] {
  const items: InboxItem[] = []
  const base = startOfToday()

  ;(opts.mails || []).forEach((m, i) => {
    const rel = parseRelativeDay(m.date)
    items.push({
      key: `mail_${i}`,
      source: 'mail',
      icon: '📨',
      from: m.from,
      title: m.subject,
      content: m.content,
      // 同一天的多封信保持生成顺序（越靠前越新）
      sortTs: (rel !== null ? base - rel * DAY_MS : base) - i * 1000,
      dateLabel: m.date || '今天',
      timeLabel: '',
      unread: !!m.unread,
      mailIndex: i,
    })
  })

  ;(opts.thanks || []).forEach(m => {
    const d = new Date(m.timestamp || 0)
    items.push({
      key: `thanks_${m.id}`,
      source: 'thanks',
      icon: '💌',
      from: m.fromTitle,
      title: '',
      content: m.content,
      sortTs: m.timestamp || 0,
      dateLabel: `${d.getMonth() + 1}月${d.getDate()}日`,
      timeLabel: '',
      unread: !m.read,
      relatedBlockId: m.fromBlockId || undefined,
      thanksId: m.id,
    })
  })

  ;(opts.logs || []).forEach(e => {
    items.push({
      key: `log_${e.id}`,
      source: 'log',
      icon: e.icon || '📝',
      from: '',
      title: '',
      content: e.content,
      sortTs: parseLogMs(e.date, e.timestamp),
      dateLabel: e.date === 'week' ? '本周' : (e.date || ''),
      timeLabel: e.timestamp || '',
      unread: false,
      relatedBlockId: e.relatedBlockId,
      relatedCommunity: e.relatedCommunity,
    })
  })

  return items.sort((a, b) => b.sortTs - a.sortTs)
}

export const countInboxUnread = (items: InboxItem[]): number => items.filter(i => i.unread).length

export const countUnreadBySource = (items: InboxItem[], source: InboxSource): number =>
  items.filter(i => i.source === source && i.unread).length
