import React, { useMemo, useState } from 'react'
import { BaseModal } from './BaseModal'
import type { ColorPalette } from '../utils/macaron.ts'
import type { ThankYouMessage } from '../types'
import type { LogEvent } from '../generators'
import {
  buildInbox,
  countInboxUnread,
  countUnreadBySource,
  type InboxItem,
  type InboxMailItem,
  type InboxSource,
} from '../utils/inbox.ts'

/**
 * 小镇信箱（2026-11-09 S1b）：合并「小镇邮局」「居民感谢信」「镇长日志」三个弹窗。
 * 三份数据在 utils/inbox.ts 归一成同一条消息流，这里只负责展示与筛选。
 * 原三处的独有能力都保留：全部已读、单条标已读、点条目跳居民/社区。
 */

type SourceFilter = InboxSource | 'all'

interface Props {
  mails: InboxMailItem[]
  thanks: ThankYouMessage[]
  logs: LogEvent[]
  colors: ColorPalette
  initialSource?: SourceFilter
  onRead: (item: InboxItem) => void
  onOpenTarget: (item: InboxItem) => void
  onMarkAllRead: () => void
  onClose: () => void
}

const chipStyle = (active: boolean, colors: ColorPalette): React.CSSProperties => ({
  height: 'auto',
  minHeight: 34,
  padding: '5px 12px',
  fontSize: 12,
  borderRadius: 999,
  cursor: 'pointer',
  background: active ? colors.honeyYellow.bg : 'var(--background-secondary)',
  border: `1px solid ${active ? colors.honeyYellow.text : 'var(--background-modifier-border)'}`,
  color: active ? colors.honeyYellow.text : 'var(--text-normal)',
  fontWeight: active ? 700 : 400,
})

const EMPTY_TEXT: Record<SourceFilter, { icon: string; title: string; hint: string }> = {
  all: { icon: '📭', title: '信箱空空的', hint: '小镇有消息时，会自动放进这里。' },
  mail: { icon: '📭', title: '暂无来信', hint: '居民有值得说的事，会写信到邮局。' },
  thanks: { icon: '💝', title: '还没有收到感谢信', hint: '继续关心居民们，他们会感谢你的。' },
  log: { icon: '📔', title: '今天的小镇很安静', hint: '居民入住、评分、搬离都会记在这里。' },
}

export const TownInboxModal: React.FC<Props> = ({
  mails, thanks, logs, colors, initialSource = 'all', onRead, onOpenTarget, onMarkAllRead, onClose,
}) => {
  const [filter, setFilter] = useState<SourceFilter>(initialSource)

  const items = useMemo(() => buildInbox({ mails, thanks, logs }), [mails, thanks, logs])
  const unreadTotal = countInboxUnread(items)
  const shown = filter === 'all' ? items : items.filter(i => i.source === filter)

  const tabs: Array<{ id: SourceFilter; label: string; total: number; unread: number }> = [
    { id: 'all', label: '全部', total: items.length, unread: unreadTotal },
    { id: 'mail', label: '📨 来信', total: items.filter(i => i.source === 'mail').length, unread: countUnreadBySource(items, 'mail') },
    { id: 'thanks', label: '💌 感谢', total: items.filter(i => i.source === 'thanks').length, unread: countUnreadBySource(items, 'thanks') },
    { id: 'log', label: '📝 日志', total: items.filter(i => i.source === 'log').length, unread: 0 },
  ]

  const empty = EMPTY_TEXT[filter]

  return (
    <BaseModal onClose={onClose} title="小镇信箱" icon="📮" maxWidth={560}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {tabs.map(t => (
          <button key={t.id} style={chipStyle(filter === t.id, colors)} onClick={() => setFilter(t.id)}>
            {t.label}
            <span style={{ marginLeft: 6, opacity: 0.7 }}>{t.total}</span>
            {t.unread > 0 && (
              <span style={{
                marginLeft: 5, display: 'inline-block', minWidth: 16, padding: '0 4px', borderRadius: 999,
                fontSize: 10, lineHeight: '15px', textAlign: 'center',
                background: colors.warning.text, color: 'var(--background-primary)',
              }}>{t.unread}</span>
            )}
          </button>
        ))}
        {unreadTotal > 0 && (
          <button
            onClick={onMarkAllRead}
            style={{
              marginLeft: 'auto', height: 'auto', minHeight: 34, padding: '5px 12px', fontSize: 12,
              background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)',
              borderRadius: 10, color: 'var(--text-normal)', cursor: 'pointer',
            }}
          >✓ 全部已读</button>
        )}
      </div>

      {shown.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '36px 20px', color: colors.textMuted }}>
          <div style={{ fontSize: 44, marginBottom: 10 }}>{empty.icon}</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-normal)' }}>{empty.title}</div>
          <div style={{ fontSize: 12, marginTop: 6 }}>{empty.hint}</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.map(item => {
            const canJump = !!(item.relatedBlockId || item.relatedCommunity)
            return (
              <div
                key={item.key}
                onClick={() => {
                  if (item.unread) onRead(item)
                  if (canJump) onOpenTarget(item)
                }}
                style={{
                  background: item.unread ? colors.warning.bg : 'var(--hb-paper-bg, #f5efe8)',
                  borderLeft: item.unread ? `3px solid ${colors.warning.text}` : '3px solid transparent',
                  borderRadius: 10,
                  padding: '11px 13px',
                  cursor: canJump ? 'pointer' : 'default',
                  transition: 'background 0.15s',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginBottom: 5, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14 }}>{item.icon}</span>
                  {item.from && (
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-normal)' }}>{item.from}</span>
                  )}
                  {item.title && (
                    <span style={{ fontSize: 12, color: colors.info.text }}>{item.title}</span>
                  )}
                  {item.unread && (
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: colors.warning.text, alignSelf: 'center' }} />
                  )}
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: colors.textMuted, whiteSpace: 'nowrap' }}>
                    {item.timeLabel ? `${item.dateLabel} ${item.timeLabel}` : item.dateLabel}
                  </span>
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--text-normal)', display: 'flex', gap: 8 }}>
                  <span style={{ flex: 1 }}>{item.content}</span>
                  {canJump && <span style={{ fontSize: 12, color: colors.textMuted, flexShrink: 0 }}>→</span>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </BaseModal>
  )
}
