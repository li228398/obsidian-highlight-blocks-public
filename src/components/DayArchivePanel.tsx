import React, { useMemo, useState } from 'react'
import { MemoryLogDecade, MemoryLogDay, MemoryLogEntry } from '../core/memoryLog'
import { DayEventList } from './TimeArchiveCalendar'
import { KIND_LABEL } from './kindMeta'

function fmtKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 把旬聚合结果展平成 { 日期key → 当天事件 } 的 Map，供按天命中 */
function flattenDays(decades: MemoryLogDecade[]): Map<string, MemoryLogDay> {
  const map = new Map<string, MemoryLogDay>()
  for (const dec of decades) {
    for (const d of dec.days) map.set(d.dateKey, d)
  }
  return map
}

/** HZ-31：记录范围 —— 原来只有「点中的那一天」，加本周 / 本月 */
type ArchiveScope = 'day' | 'week' | 'month'
const SCOPE_ITEMS: { key: ArchiveScope; label: string }[] = [
  { key: 'day', label: '单日' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
]

/**
 * 成长轨迹下部「记录」默认区：选中日期的下钻。
 * 展示该天你与高亮块做过的事（来自 memoryLog），点事件可跳回对应块。
 * 若无记录则给出该日期的空状态。
 */
export function DayArchivePanel({
  decades,
  selectedDate,
  onNavigate,
  kindFilter,
}: {
  decades: MemoryLogDecade[]
  selectedDate: Date
  onNavigate: (id?: string) => void
  /** 阶段 4-b：事件类型筛选（与热力日历联动）；'collect' 表示仅采集 */
  kindFilter?: string | null
}) {
  const dayMap = useMemo(() => flattenDays(decades), [decades])
  const [scope, setScope] = useState<ArchiveScope>('day')

  // 按范围取「合并后的一天」：单日 = 原样；本周 = 周一~周日；本月 = 1 号~月末
  const { merged, label } = useMemo(() => {
    const y = selectedDate.getFullYear()
    const m = selectedDate.getMonth()
    if (scope === 'day') {
      return {
        merged: dayMap.get(fmtKey(selectedDate)),
        label: `${m + 1}月${selectedDate.getDate()}日`,
      }
    }

    let start: Date
    let end: Date
    if (scope === 'week') {
      const dow = selectedDate.getDay()
      const back = dow === 0 ? 6 : dow - 1
      start = new Date(y, m, selectedDate.getDate() - back)
      end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
    } else {
      start = new Date(y, m, 1)
      end = new Date(y, m + 1, 0)
    }

    const from = start.getTime()
    const to = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999).getTime()
    const entries: MemoryLogEntry[] = []
    for (const [k, d] of dayMap) {
      const ts = Date.parse(k + 'T00:00:00')
      if (Number.isNaN(ts) || ts < from || ts > to) continue
      entries.push(...d.entries)
    }
    entries.sort((a, b) => a.ts - b.ts)

    const text =
      scope === 'week'
        ? `${start.getMonth() + 1}月${start.getDate()}日–${end.getMonth() + 1}月${end.getDate()}日`
        : `${m + 1}月`

    return {
      merged: entries.length > 0 ? ({ dateKey: fmtKey(start), entries } as MemoryLogDay) : undefined,
      label: text,
    }
  }, [dayMap, selectedDate, scope])

  // 阶段 4-b：清单与热力同步过滤——仅保留所选 kind 的事件
  const filtered = useMemo<MemoryLogDay | undefined>(() => {
    if (!merged) return undefined
    if (!kindFilter) return merged
    if (kindFilter === 'collect') return { ...merged, entries: [] }
    return { ...merged, entries: merged.entries.filter((e) => e.kind === kindFilter) }
  }, [merged, kindFilter])

  const scopeWord = scope === 'day' ? '这一天' : '这个范围'

  return (
    <div>
      <div
        className="hb-ta-day-detail-head"
        style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
      >
        <span className="hb-ta-day-label">
          {label} 的记录
          {filtered && filtered.entries.length > 0 ? ` · ${filtered.entries.length} 件事` : ''}
        </span>
        <div
          className="hb-ta-scope"
          role="group"
          aria-label="记录范围"
          style={{ marginLeft: 'auto', display: 'flex', gap: 4, flexShrink: 0 }}
        >
          {SCOPE_ITEMS.map((s) => (
            <button
              key={s.key}
              type="button"
              className={'hb-gt-range-btn' + (scope === s.key ? ' is-active' : '')}
              aria-pressed={scope === s.key}
              onClick={() => setScope(s.key)}
              title={
                s.key === 'day'
                  ? '只看日历上点中的那一天'
                  : s.key === 'week'
                    ? '从点中那天所在的周一起看满一周'
                    : '看点中那天所在月份的全部记录'
              }
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {filtered && filtered.entries.length > 0 ? (
        <DayEventList day={filtered} onNavigate={onNavigate} />
      ) : (
        <div className="hb-ta-empty-inline">
          {kindFilter ? (
            <>
              {scopeWord}没有「{KIND_LABEL[kindFilter] || kindFilter}」类的事件。<br />
              当前已按事件类型筛选，点上方图例切回「全部」可查看{scopeWord}所有互动。
            </>
          ) : (
            <>
              {scopeWord}还没有留下互动记录。<br />
              当你收藏、修订、引用、漫游重逢高亮块，或在大河田野创新主题、给居民写日记时，<br />
              这里会自动留下「你与它们的日记」——且不占用你的文档区。
            </>
          )}
        </div>
      )}
    </div>
  )
}
