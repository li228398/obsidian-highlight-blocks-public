import React from 'react'
import { MemoryLogDay, MemoryLogEntry } from '../core/memoryLog'
import { KIND_LABEL, KIND_COLOR } from './kindMeta'

function fmtTime(ts: number): string {
  const d = new Date(ts)
  if (!Number.isFinite(d.getTime())) return '--:--'
  const y = d.getFullYear()
  if (y < 2000 || y > 2100) return '--:--'
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function fmtDayLabel(dateKey: string): string {
  if (dateKey === 'unknown') return '未知日期'
  const p = dateKey.split('-')
  return `${Number(p[1])}月${Number(p[2])}日`
}

/**
 * 某天的事件清单（记录下钻 / 当天日志共用）。
 * - 阶段 5：原文件内还有一个 0 引用的 `TimeArchiveCalendar` 月历组件（及配套 `.hb-ta-cal*` /
 *   `.hb-ta-grid` / `.hb-ta-log*` 死 CSS），已删除；此处只保留仍在使用的 `DayEventList`。
 * - P1-4 键盘可达：`<li>` 用 role=button + tabIndex + Enter/Space 激活可跳转项。
 */
export function DayEventList({ day, onNavigate }: { day: MemoryLogDay; onNavigate: (id?: string) => void }) {
  return (
    <div className="hb-ta-day-detail">
      <ul className="hb-ta-events">
        {day.entries
          .slice()
          .sort((a, b) => a.ts - b.ts)
          .map((e: MemoryLogEntry, i: number) => (
            <li
              key={i}
              className={'hb-ta-event' + (e.blockId ? ' hb-ta-event-clickable' : '')}
              role="button"
              tabIndex={e.blockId ? 0 : -1}
              aria-label={e.blockId ? '跳转到对应高亮块' : undefined}
              onClick={() => e.blockId && onNavigate(e.blockId)}
              onKeyDown={(ev) => {
                if (e.blockId && (ev.key === 'Enter' || ev.key === ' ')) {
                  ev.preventDefault()
                  onNavigate(e.blockId)
                }
              }}
              title={e.blockId ? '点击跳转到该块' : undefined}
            >
              <span className="hb-ta-dot" style={{ background: KIND_COLOR[e.kind] || 'var(--text-faint)' }} />
              <span className="hb-ta-kind">{KIND_LABEL[e.kind] || e.kind}</span>
              <span className="hb-ta-time">{fmtTime(e.ts)}</span>
              <span className="hb-ta-brief">{e.brief}</span>
            </li>
          ))}
      </ul>
    </div>
  )
}
