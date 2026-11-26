import React, { useEffect, useState } from 'react'

const WEEK_HEADER = ['日', '一', '二', '三', '四', '五', '六']

function fmtKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function firstOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

/** 取某天所在周的周日（与 WEEK_HEADER 的「日」开头对齐） */
function startOfWeek(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  s.setDate(s.getDate() - s.getDay())
  return s
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}

/** 活跃度 → 0~4 级（与时光毯 5 级色阶一致） */
function levelOf(count: number): number {
  if (count <= 0) return 0
  if (count <= 2) return 1
  if (count <= 5) return 2
  if (count <= 10) return 3
  return 4
}

const LEVEL_PCT = [0, 22, 42, 64, 86]
/** 色阶说明（与 levelOf 的阈值一一对应），用于图例悬浮提示——原先图例只有色块、没有刻度 */
const LEVEL_HINT = ['无记录', '1–2 次', '3–5 次', '6–10 次', '11 次以上']

type Cell = { dayNum: number; date: Date; dateKey: string; count: number }

export interface ArchiveCalendarProps {
  /** 日期 key → 当天活跃度（采集 + 互动合并），用于方块着色 */
  dayMap: Map<string, { count: number; firstBlockId?: string }>
  /** 展开态展示的月份（导航状态由父组件持有） */
  displayDate: Date
  onDisplayChange: (d: Date) => void
  /** 选中的日期（驱动下部下钻） */
  selectedDate: Date
  onSelectDate: (d: Date) => void
  isMobile?: boolean
  /** 收起态：只展示「选中日所在的一周」，而非完全隐藏 */
  collapsed?: boolean
  onToggleCollapse?: () => void
}

/**
 * 时光档案的「主角」日历：GitHub 风热力方块 + 清晰日期数字。
 * - 展开：桌面展示相邻两月，移动端单月 —— 均自适应铺满可用宽度。
 * - 收起：只保留一行 7 天（选中日所在周），`‹ ›` 按周翻页，把纵向空间让给下方内容。
 * - 方块按当天活跃度深浅着色（0~4 级），日期数字始终可读；悬停看次数。
 * - 今日内描边高亮；选中日期外描边高亮；点任意日期 → 选中并驱动下部下钻。
 */
export function ArchiveCalendar({
  dayMap,
  displayDate,
  onDisplayChange,
  selectedDate,
  onSelectDate,
  isMobile = false,
  collapsed = false,
  onToggleCollapse,
}: ArchiveCalendarProps) {
  const now = new Date()
  const todayKey = fmtKey(now)
  const selKey = fmtKey(selectedDate)
  const monthsToShow = isMobile ? 1 : 2

  const base = firstOfMonth(displayDate)
  const months: Date[] = []
  for (let i = 0; i < monthsToShow; i++) months.push(addMonths(base, i))

  const curY = now.getFullYear()
  const curM = now.getMonth()
  const onCurrentMonth = base.getFullYear() === curY && base.getMonth() === curM

  // 收起态展示的那一周：默认跟随选中日期，翻周时仅移动锚点、不改选中
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => startOfWeek(selectedDate))
  useEffect(() => {
    setWeekAnchor(startOfWeek(selectedDate))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey])

  const goPrev = () => onDisplayChange(addMonths(base, -1))
  const goNext = () => onDisplayChange(addMonths(base, 1))
  // 收起态翻周时同步月份，保证再展开时日历停在正确月份
  const goPrevWeek = () => {
    const n = addDays(weekAnchor, -7)
    setWeekAnchor(n)
    onDisplayChange(firstOfMonth(n))
  }
  const goNextWeek = () => {
    const n = addDays(weekAnchor, 7)
    setWeekAnchor(n)
    onDisplayChange(firstOfMonth(n))
  }
  const goToday = () => {
    const t = new Date()
    onDisplayChange(isMobile ? firstOfMonth(t) : addMonths(firstOfMonth(t), -1))
    onSelectDate(t)
    setWeekAnchor(startOfWeek(t))
  }

  const hasAny = dayMap.size > 0

  const buildMonthCells = (md: Date): Cell[] => {
    const y = md.getFullYear()
    const m = md.getMonth()
    const leadingBlanks = new Date(y, m, 1).getDay()
    const daysInMonth = new Date(y, m + 1, 0).getDate()
    const cells: Cell[] = []
    for (let i = 0; i < leadingBlanks; i++) cells.push({ dayNum: 0, date: new Date(0), dateKey: '', count: 0 })
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(y, m, d)
      const key = fmtKey(date)
      const data = dayMap.get(key)
      cells.push({ dayNum: d, date, dateKey: key, count: data ? data.count : 0 })
    }
    return cells
  }

  const weekCells: Cell[] = []
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekAnchor, i)
    const key = fmtKey(date)
    const data = dayMap.get(key)
    weekCells.push({ dayNum: date.getDate(), date, dateKey: key, count: data ? data.count : 0 })
  }
  const weekHasToday = weekCells.some((c) => c.dateKey === todayKey)

  const renderGrid = (cells: Cell[], keyPrefix: string) => (
    <div className="hb-arc-grid">
      {cells.map((c, idx) => {
        if (c.dayNum === 0) return <span key={`${keyPrefix}b${idx}`} className="hb-arc-cell hb-arc-cell--blank" />
        const level = levelOf(c.count)
        const isSelected = c.dateKey === selKey
        const isToday = c.dateKey === todayKey
        const bg =
          level === 0
            ? 'var(--background-secondary)'
            : `color-mix(in srgb, var(--interactive-accent) ${LEVEL_PCT[level]}%, var(--background-primary))`
        return (
          <button
            key={`${keyPrefix}${c.dateKey}`}
            type="button"
            className={
              'hb-arc-cell' +
              (isSelected ? ' hb-arc-cell--selected' : '') +
              (isToday ? ' hb-arc-cell--today' : '')
            }
            style={{ background: bg, color: level >= 3 ? 'var(--text-on-accent)' : undefined }}
            onClick={() => onSelectDate(c.date)}
            title={c.count > 0 ? `${c.date.getMonth() + 1}月${c.dayNum}日 · ${c.count} 次活跃` : `${c.date.getMonth() + 1}月${c.dayNum}日 · 无记录`}
            aria-label={`${c.dateKey}${c.count > 0 ? `，${c.count} 次活跃` : '，无记录'}`}
          >
            <span className="hb-arc-cell-num">{c.dayNum}</span>
          </button>
        )
      })}
    </div>
  )

  const weekEnd = addDays(weekAnchor, 6)
  const weekLabel =
    weekAnchor.getMonth() === weekEnd.getMonth()
      ? `${weekAnchor.getMonth() + 1}月${weekAnchor.getDate()}日 – ${weekEnd.getDate()}日`
      : `${weekAnchor.getMonth() + 1}月${weekAnchor.getDate()}日 – ${weekEnd.getMonth() + 1}月${weekEnd.getDate()}日`

  const showTodayBtn = collapsed ? !weekHasToday : !onCurrentMonth
  // 桌面双月态原写死「近两月足迹」，翻月后文案与实际不符；改为真实的月份范围
  const monthRangeLabel = months.map((m) => (m.getMonth() + 1) + '月').join(' – ')

  return (
    <div className={'hb-arc' + (collapsed ? ' is-collapsed' : '')}>
      <div className="hb-arc-header">
        <button
          className="hb-ta-nav-btn"
          onClick={collapsed ? goPrevWeek : goPrev}
          aria-label={collapsed ? '上一周' : '上个月'}
        >
          ‹
        </button>
        <span className="hb-arc-title">
          {collapsed ? weekLabel : isMobile ? `${base.getFullYear()} 年 ${base.getMonth() + 1} 月` : monthRangeLabel}
        </span>
        {/* 移动端单月：月份已在标题里，把「本月」角标提到标题旁，省掉重复的月份小标题行 */}
        {!collapsed && isMobile && onCurrentMonth && <span className="hb-arc-month-tag">本月</span>}
        <button
          className="hb-ta-nav-btn"
          onClick={collapsed ? goNextWeek : goNext}
          aria-label={collapsed ? '下一周' : '下个月'}
        >
          ›
        </button>
        <div className="hb-arc-header-right">
          {showTodayBtn && (
            <button className="hb-arc-today" onClick={goToday} aria-label="回到今天">
              回到今天
            </button>
          )}
          <button
            className="hb-arc-collapse"
            onClick={onToggleCollapse}
            title={collapsed ? '展开月历' : '收起为本周'}
            aria-label={collapsed ? '展开月历' : '收起为本周'}
          >
            {collapsed ? '⌄ 展开' : '⌃ 收起'}
          </button>
        </div>
      </div>

      {collapsed ? (
        <div className="hb-arc-week">
          <div className="hb-arc-weekrow">
            {WEEK_HEADER.map((w) => (
              <span key={w} className="hb-arc-weekcell">
                {w}
              </span>
            ))}
          </div>
          {renderGrid(weekCells, 'w')}
        </div>
      ) : (
        <div className={'hb-arc-months' + (isMobile ? ' is-mobile' : '')}>
          {months.map((md, mi) => {
            const isCur = md.getFullYear() === curY && md.getMonth() === curM
            return (
              <div className="hb-arc-month" key={mi}>
                {!isMobile && (
                  <div className="hb-arc-month-head">
                    <span>
                      {md.getFullYear()} 年 {md.getMonth() + 1} 月
                    </span>
                    {isCur && <span className="hb-arc-month-tag">本月</span>}
                  </div>
                )}
                <div className="hb-arc-weekrow">
                  {WEEK_HEADER.map((w) => (
                    <span key={w} className="hb-arc-weekcell">
                      {w}
                    </span>
                  ))}
                </div>
                {renderGrid(buildMonthCells(md), `m${mi}`)}
              </div>
            )
          })}
        </div>
      )}

      {!collapsed && hasAny && (
        <div className="hb-arc-legend">
          <span className="hb-arc-legend-label" title="当天采集 + 互动的次数">
            少
          </span>
          {LEVEL_PCT.map((pct, i) => (
            <span
              key={i}
              className="hb-arc-legend-cell"
              title={LEVEL_HINT[i]}
              style={{
                background:
                  i === 0
                    ? 'var(--background-secondary)'
                    : `color-mix(in srgb, var(--interactive-accent) ${pct}%, var(--background-primary))`,
              }}
            />
          ))}
          <span className="hb-arc-legend-label" title="次数越多，方块颜色越深">
            多
          </span>
        </div>
      )}

      {!hasAny && !collapsed && (
        <div className="hb-ta-empty-inline" style={{ marginTop: 8 }}>
          还没有可展示的活跃记录。当你采集高亮块、或在其它视图里收藏、修订、引用、漫游重逢它们时，
          这里会自动点亮每一天。
        </div>
      )}
    </div>
  )
}
