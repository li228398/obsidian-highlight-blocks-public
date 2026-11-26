import React from 'react'
import { HighlightBlock } from '../../../types'
import { countCharacters } from '../../../utils/helpers.ts'

const MONTH_LABELS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']

/** 热力图冷暖色五级：蓝→绿→黄→橙红→深红（统一 0.8 透明度，对应 flomo-heatmap 五级阈值 1/2/5/10/20） */
function getHeatColor(level: number): string {
  switch (level) {
    case 0: return 'var(--background-modifier-border)'  // 空-中性
    case 1: return 'rgba(79,195,247,0.8)'   // 蓝-低活跃
    case 2: return 'rgba(129,199,132,0.8)'  // 绿-中低
    case 3: return 'rgba(255,183,77,0.8)'   // 黄橙-中
    case 4: return 'rgba(239,83,80,0.8)'    // 橙红-中高
    case 5: return 'rgba(183,28,28,0.8)'    // 深红-高活跃
    default: return 'var(--background-modifier-border)'
  }
}

export interface HeatmapCardProps {
  isMobile?: boolean
  heatmapView: 'year' | 'month'
  setHeatmapView: (v: 'year' | 'month') => void
  selectedYear: number
  setSelectedYear: (y: number) => void
  selectedMonth: number
  setSelectedMonth: (m: number) => void
  yearData: { count: number; dateStr: string }[][]
  activityData: Record<string, number>
  getHeatLevel: (count: number) => number
  heatLevels: { label: string; bound: number }[]
  todayDateStr: string
  isThisYear: boolean
  currentYear: number
  currentMonth: number
  drillDate: string | null
  setDrillDate: (d: string | null) => void
  drillBlocks: HighlightBlock[]
  onNavigate?: (filePath: string, lineNumber: number, blockId?: string) => void
  blocks: HighlightBlock[]
}

export const HeatmapCard = React.memo(function HeatmapCard({
  isMobile = false,
  heatmapView,
  setHeatmapView,
  selectedYear,
  setSelectedYear,
  selectedMonth,
  setSelectedMonth,
  yearData,
  activityData,
  getHeatLevel,
  heatLevels,
  todayDateStr,
  isThisYear,
  currentYear,
  currentMonth,
  drillDate,
  setDrillDate,
  drillBlocks,
  onNavigate,
  blocks
}: HeatmapCardProps) {
  return (
    <div style={{ marginBottom: '28px' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '8px'
      }}>
        <h3 style={{
          fontSize: '13px',
          fontWeight: 600,
          color: 'var(--text-muted)',
          letterSpacing: '0.3px',
          margin: 0
        }}>
          🔥 {heatmapView === 'year' ? '全年活跃度' : '月度活跃度'}
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <div style={{ display: 'flex', border: '1px solid var(--background-modifier-border)', borderRadius: '999px', overflow: 'hidden' }}>
            <button
              onClick={() => setHeatmapView('year')}
              style={{
                padding: '3px 10px',
                border: 'none',
                background: heatmapView === 'year' ? 'var(--interactive-accent)' : 'var(--background-primary)',
                color: heatmapView === 'year' ? 'white' : 'var(--text-muted)',
                fontSize: '11px',
                cursor: 'pointer',
                transition: 'all 0.12s'
              }}
            >
              年度
            </button>
            <button
              onClick={() => setHeatmapView('month')}
              style={{
                padding: '3px 10px',
                border: 'none',
                background: heatmapView === 'month' ? 'var(--interactive-accent)' : 'var(--background-primary)',
                color: heatmapView === 'month' ? 'white' : 'var(--text-muted)',
                fontSize: '11px',
                cursor: 'pointer',
                transition: 'all 0.12s'
              }}
            >
              月度
            </button>
          </div>
          {heatmapView === 'year' ? (
            <>
              <button
                onClick={() => setSelectedYear(Math.max(2000, selectedYear - 1))}
                style={{
                  width: '24px',
                  height: '24px',
                  padding: '0',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background 0.12s, color 0.12s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--background-modifier-hover)'
                  e.currentTarget.style.color = 'var(--interactive-accent)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--background-primary)'
                  e.currentTarget.style.color = 'var(--text-muted)'
                }}
              >
                ◀
              </button>
              <button
                style={{
                  padding: '3px 12px',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                {selectedYear}年
              </button>
              <button
                onClick={() => setSelectedYear(Math.min(2100, selectedYear + 1))}
                style={{
                  width: '24px',
                  height: '24px',
                  padding: '0',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background 0.12s, color 0.12s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--background-modifier-hover)'
                  e.currentTarget.style.color = 'var(--interactive-accent)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--background-primary)'
                  e.currentTarget.style.color = 'var(--text-muted)'
                }}
              >
                ▶
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  if (selectedMonth === 0) {
                    setSelectedYear(selectedYear - 1)
                    setSelectedMonth(11)
                  } else {
                    setSelectedMonth(selectedMonth - 1)
                  }
                }}
                style={{
                  width: '24px',
                  height: '24px',
                  padding: '0',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background 0.12s, color 0.12s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--background-modifier-hover)'
                  e.currentTarget.style.color = 'var(--interactive-accent)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--background-primary)'
                  e.currentTarget.style.color = 'var(--text-muted)'
                }}
              >
                ◀
              </button>
              <button
                style={{
                  padding: '3px 10px',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                {selectedYear}年{MONTH_LABELS[selectedMonth]}
              </button>
              <button
                onClick={() => {
                  if (selectedMonth === 11) {
                    setSelectedYear(selectedYear + 1)
                    setSelectedMonth(0)
                  } else {
                    setSelectedMonth(selectedMonth + 1)
                  }
                }}
                style={{
                  width: '24px',
                  height: '24px',
                  padding: '0',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background 0.12s, color 0.12s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--background-modifier-hover)'
                  e.currentTarget.style.color = 'var(--interactive-accent)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--background-primary)'
                  e.currentTarget.style.color = 'var(--text-muted)'
                }}
              >
                ▶
              </button>
            </>
          )}
        </div>
      </div>

      {heatmapView === 'year' ? (
        <>
          {/* 年度：12 个迷你月历，纵排 7 列=周一~周日，每月首日按星期留白（不强行撑满） */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(4, 1fr)',
            gap: '10px 12px',
            padding: '0 2px'
          }}>
            {MONTH_LABELS.map((monthLabel, m) => {
              const firstDay = new Date(selectedYear, m, 1).getDay()
              const leadBlanks = firstDay === 0 ? 6 : firstDay - 1  // 周一起始列
              const daysInMonth = new Date(selectedYear, m + 1, 0).getDate()
              const cells: React.ReactNode[] = []
              for (let i = 0; i < leadBlanks; i++) {
                cells.push(<div key={`b${i}`} />)
              }
              for (let d = 1; d <= daysInMonth; d++) {
                const dateStr = `${selectedYear}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                const count = activityData[dateStr] || 0
                const level = getHeatLevel(count)
                const isToday = isThisYear && dateStr === todayDateStr
                cells.push(
                  <div
                    key={d}
                    title={`${isToday ? '今天 · ' : ''}${dateStr}${count > 0 ? ` · ${count} 个高亮块` : ''}（点击查看当日）`}
                    onClick={() => { if (count > 0) setDrillDate(dateStr) }}
                    style={{
                      aspectRatio: '1/1',
                      borderRadius: '3px',
                      background: getHeatColor(level),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: isMobile ? '9px' : '10px',
                      color: level > 1 ? 'white' : 'var(--text-faint)',
                      cursor: count > 0 ? 'pointer' : 'default',
                      boxShadow: isToday ? '0 0 0 1px var(--background-primary), 0 0 0 2px var(--interactive-accent)' : undefined
                    }}
                  >
                    {d}
                  </div>
                )
              }
              return (
                <div key={monthLabel} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <div style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: 'var(--text-muted)',
                    textAlign: 'center',
                    marginBottom: '2px'
                  }}>
                    {monthLabel}
                  </div>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, 1fr)',
                    gap: '3px'
                  }}>
                    {cells}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'repeat(7, 1fr)' : 'repeat(7, 46px)',
            gap: '6px',
            padding: '0 4px',
            maxWidth: isMobile ? '100%' : '430px',
            margin: '0 auto',
            justifyContent: 'center'
          }}>
            {['日', '一', '二', '三', '四', '五', '六'].map(day => (
              <div
                key={day}
                style={{
                  textAlign: 'center',
                  fontSize: '11px',
                  color: 'var(--text-faint)',
                  padding: '4px 0'
                }}
              >
                {day}
              </div>
            ))}
            {(() => {
              const firstDay = new Date(selectedYear, selectedMonth, 1).getDay()
              const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate()

              const result: React.ReactNode[] = []
              for (let i = 0; i < firstDay; i++) {
                result.push(<div key={`empty-${i}`} />)
              }

              const monthBlocks = blocks.filter(b => {
                const date = new Date(b.createdAt)
                return date.getFullYear() === selectedYear && date.getMonth() === selectedMonth
              })
              const monthWordCount = monthBlocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0)
              const activeDays = new Set(monthBlocks.map(b => new Date(b.createdAt).getDate())).size

              result.push(
                <div
                  key="month-header"
                  style={{
                    gridColumn: '1/-1',
                    padding: '12px 0 8px',
                    borderBottom: '1px solid var(--background-modifier-border)',
                    marginBottom: '4px'
                  }}
                >
                  <div style={{
                    fontSize: '16px',
                    fontWeight: 600,
                    color: 'var(--text-normal)',
                    marginBottom: '2px'
                  }}>
                    {selectedYear}-{String(selectedMonth + 1).padStart(2, '0')}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {monthBlocks.length} 条笔记 · {monthWordCount} 字 · 坚持记录 {activeDays} 天
                  </div>
                </div>
              )

              for (let day = 1; day <= daysInMonth; day++) {
                const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                const count = activityData[dateStr] || 0
                const level = getHeatLevel(count)
                const isToday = selectedYear === currentYear && selectedMonth === currentMonth && dateStr === todayDateStr

                result.push(
                  <div
                    key={day}
                    style={{
                      aspectRatio: '1/1',
                      borderRadius: '6px',
                      background: getHeatColor(level),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '14px',
                      color: level > 1 ? 'white' : 'var(--text-faint)',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'transform 0.15s',
                      boxShadow: isToday ? '0 0 0 1px var(--background-primary), 0 0 0 3px var(--interactive-accent)' : undefined,
                    }}
                    title={`${isToday ? '今天 · ' : ''}${dateStr}${count > 0 ? ` · ${count} 个高亮块` : ''}（点击查看当日）`}
                    onClick={() => { if (count > 0) setDrillDate(dateStr) }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.setProperty('transform', 'scale(1.1)') }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.setProperty('transform', 'scale(1)') }}
                  >
                    {day}
                  </div>
                )
              }

              return result
            })()}
          </div>
        </>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginTop: '8px', fontSize: '11px', color: 'var(--text-faint)' }}>
        {(() => {
          const levelColors = [
            { label: '0', color: getHeatColor(0) },
            ...(heatLevels || []).map((hl, i) => ({
              label: `≤${hl.bound}`,
              color: getHeatColor(i + 1)
            })),
            { label: `>${(heatLevels || []).length > 0 ? heatLevels[heatLevels.length - 1].bound : 0}`, color: getHeatColor((heatLevels || []).length) }
          ]
          return levelColors.map((l, i) => (
            <React.Fragment key={i}>
              <div style={{
                width: '10px', height: '10px', borderRadius: '2px',
                background: l.color, flexShrink: 0
              }} title={l.label} />
              <span>{l.label}</span>
            </React.Fragment>
          ))
        })()}
      </div>

      {drillDate && (
        <div style={{
          marginTop: '12px',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '8px',
          background: 'var(--background-secondary)',
          overflow: 'hidden'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderBottom: '1px solid var(--background-modifier-border)'
          }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)' }}>
              📅 {drillDate} · {drillBlocks.length} 个高亮块
            </div>
            <button
              onClick={() => setDrillDate(null)}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: '12px',
                padding: '2px 6px'
              }}
            >
              ✕ 关闭
            </button>
          </div>
          <div style={{ maxHeight: '320px', overflowY: 'auto', padding: '6px 12px 10px' }}>
            {drillBlocks.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--text-faint)', padding: '10px 0' }}>当日无高亮块</div>
            ) : drillBlocks.map(b => {
              const title = (b.title || '').trim()
              const content = (b.content || '').trim()
              const raw = title ? (content ? `${title}：${content}` : title) : content
              const text = raw.length > 90 ? raw.slice(0, 90) + '…' : raw
              const time = new Date(b.createdAt)
              const hh = String(time.getHours()).padStart(2, '0')
              const mm = String(time.getMinutes()).padStart(2, '0')
              return (
                <div
                  key={b.id}
                  onClick={() => onNavigate && onNavigate(b.filePath, b.lineNumber ?? 0, b.id)}
                  style={{
                    padding: '8px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    borderBottom: '1px solid var(--background-modifier-border)'
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--background-modifier-hover)' }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
                >
                  <div style={{ fontSize: '13px', color: 'var(--text-normal)', lineHeight: 1.5, marginBottom: '4px' }}>
                    {text || '（无内容）'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>
                      {hh}:{mm} · {b.fileName}
                    </span>
                    {(b.tags || []).slice(0, 3).map(t => (
                      <span
                        key={t}
                        style={{
                          fontSize: '10px',
                          color: 'var(--text-muted)',
                          background: 'var(--background-modifier-border)',
                          borderRadius: '4px',
                          padding: '1px 5px'
                        }}
                      >
                        {t}
                      </span>
                    ))}
                    {b.isFavorite && <span style={{ fontSize: '11px' }} title="已收藏">⭐</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
})
