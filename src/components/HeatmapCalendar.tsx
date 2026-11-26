import React, { useMemo, useState } from 'react'
import { Platform } from 'obsidian'
import { HighlightBlock } from '../types'
import { formatDateString } from '../utils/date'
import { countCharacters } from '../utils/helpers'
import { classifyHeatmap, getMetricLevels } from '../core/metricThresholds.ts'

interface DayStat { count: number; words: number }

interface Props {
  blocks: HighlightBlock[]
  onDateSelect?: (date: string) => void
  selectedDate?: string
  isMobile?: boolean
}

export const HeatmapCalendar = ({ blocks, onDateSelect, selectedDate, isMobile }: Props) => {
  const [hoveredDate, setHoveredDate] = useState<string | null>(null)
  
  const isMobileView = isMobile ?? Platform.isMobile
  const cellSize = isMobileView ? 28 : 16
  const gapSize = isMobileView ? 6 : 4

  const heatmapData = useMemo(() => {
    const data: Record<string, DayStat> = {}
    
    blocks.forEach(block => {
      const dateStr = formatDateString(new Date(block.createdAt))
      if (!data[dateStr]) data[dateStr] = { count: 0, words: 0 }
      data[dateStr].count += 1
      data[dateStr].words += countCharacters(block.content || '')
    })
    
    return data
  }, [blocks])

  const weeks = useMemo(() => {
    const result: Array<Array<{ date: string; count: number; words: number; isEmpty: boolean }>> = []
    
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    
    const currentYear = today.getFullYear()
    const currentMonth = today.getMonth()
    
    const startDate = new Date(currentYear, currentMonth, 1)
    startDate.setHours(0, 0, 0, 0)
    
    const endDate = new Date(currentYear, currentMonth + 1, 0)
    endDate.setHours(0, 0, 0, 0)
    
    let currentWeek: Array<{ date: string; count: number; words: number; isEmpty: boolean }> = []
    const startDay = startDate.getDay()
    
    for (let i = 0; i < startDay; i++) {
      currentWeek.push({ date: '', count: 0, words: 0, isEmpty: true })
    }
    
    const currentDate = new Date(startDate)
    while (currentDate.getTime() <= endDate.getTime()) {
      const dateStr = formatDateString(currentDate)
      const stat = heatmapData[dateStr]
      currentWeek.push({
        date: dateStr,
        count: stat?.count || 0,
        words: stat?.words || 0,
        isEmpty: false
      })
      
      if (currentWeek.length === 7) {
        result.push(currentWeek)
        currentWeek = []
      }
      
      currentDate.setDate(currentDate.getDate() + 1)
    }
    
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) {
        currentWeek.push({ date: '', count: 0, words: 0, isEmpty: true })
      }
      result.push(currentWeek)
    }
    
    return result
  }, [heatmapData])

  const getHeatLevel = (count: number) => {
    return classifyHeatmap(count, getMetricLevels('flomo-heatmap'))
  }

  // 与统计视图 HeatmapCard 统一：五级蓝→深红，统一 0.8 透明度（对应 flomo-heatmap 1/2/5/10/20）
  const getHeatColor = (level: number) => {
    switch (level) {
      case 0: return 'var(--background-modifier-border)'
      case 1: return 'rgba(79,195,247,0.8)'
      case 2: return 'rgba(129,199,132,0.8)'
      case 3: return 'rgba(255,183,77,0.8)'
      case 4: return 'rgba(239,83,80,0.8)'
      case 5: return 'rgba(183,28,28,0.8)'
      default: return 'var(--background-modifier-border)'
    }
  }

  const weekDays = ['日', '一', '二', '三', '四', '五', '六']

  const totalBlocks = blocks.length
  const activeDays = Object.keys(heatmapData).length

  const formatDateTooltip = (dateStr: string, count: number, words: number) => {
    if (!dateStr) return ''
    const date = new Date(dateStr)
    const month = date.getMonth() + 1
    const day = date.getDate()
    const weekDay = weekDays[date.getDay()]
    if (count === 0) return `${month}月${day}日 周${weekDay}：无新增`
    return `${month}月${day}日 周${weekDay}：${count} 个高亮块 · ${words} 字`
  }

  // 选中日详情（点击某天后展示当日创建块数与总字数）
  const selectedStat = selectedDate ? heatmapData[selectedDate] : undefined
  const formatSelectedLabel = (dateStr: string) => {
    const date = new Date(dateStr)
    const month = date.getMonth() + 1
    const day = date.getDate()
    return `${month}月${day}日 周${weekDays[date.getDay()]}`
  }

  const currentMonthName = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' })

  return (
    <div style={{
      padding: '12px',
      backgroundColor: 'var(--background-primary)',
      borderRadius: '8px'
    }}>
      {/* 标题和统计 */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '12px'
      }}>
        <span style={{
          fontSize: '12px',
          fontWeight: 600,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.5px'
        }}>
          📊 活跃度
        </span>
        <div style={{
          fontSize: '11px',
          color: 'var(--text-muted)'
        }}>
          {currentMonthName} · {activeDays} 天活跃 · {totalBlocks} 个笔记
        </div>
      </div>
      
      {/* 热力图主体：顶部横排星期横轴（日一二三四五六）+ 月初留白偏移（保留热力色） */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: gapSize }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(7, ${cellSize}px)`,
          gap: gapSize,
          justifyItems: 'stretch'
        }}>
          {weekDays.map((day) => (
            <div
              key={day}
              style={{
                height: cellSize,
                lineHeight: `${cellSize}px`,
                fontSize: isMobileView ? '12px' : '11px',
                color: 'var(--text-muted)',
                textAlign: 'center'
              }}
            >
              {day}
            </div>
          ))}
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(7, ${cellSize}px)`,
          gap: gapSize,
          justifyItems: 'stretch'
        }}>
          {weeks.flatMap((week, weekIndex) =>
            week.map((day, dayIndex) => (
              <div
                key={`${weekIndex}-${dayIndex}`}
                style={{
                  width: cellSize,
                  height: cellSize,
                  borderRadius: isMobileView ? '6px' : '4px',
                  backgroundColor: day.isEmpty ? 'transparent' : getHeatColor(getHeatLevel(day.count)),
                  cursor: day.isEmpty ? 'default' : 'pointer',
                  transition: 'all 0.15s ease',
                  transform: !day.isEmpty && hoveredDate === day.date ? 'scale(1.15)' : 'scale(1)',
                  boxShadow: selectedDate === day.date ? '0 0 0 2px var(--color-accent)' : 'none',
                  minWidth: cellSize,
                  minHeight: cellSize
                }}
                title={day.isEmpty ? undefined : formatDateTooltip(day.date, day.count, day.words)}
                onMouseEnter={() => !day.isEmpty && setHoveredDate(day.date)}
                onMouseLeave={() => setHoveredDate(null)}
                onClick={() => {
                  if (!day.isEmpty && onDateSelect) {
                    onDateSelect(day.date)
                  }
                }}
              />
            ))
          )}
        </div>
      </div>
      
      {/* 图例 */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        marginTop: '10px',
        justifyContent: 'flex-end'
      }}>
        {[0, 1, 2, 3, 4, 5].map(level => (
          <div
            key={level}
            style={{
              width: '14px',
              height: '14px',
              borderRadius: '3px',
              backgroundColor: getHeatColor(level)
            }}
          />
        ))}
        <span style={{
          fontSize: '10px',
          color: 'var(--text-muted)',
          marginLeft: '4px'
        }}>
          少 → 多
        </span>
      </div>
      
      {/* 悬浮提示 */}
      {hoveredDate && (
        <div style={{
          position: 'absolute',
          padding: '8px 12px',
          backgroundColor: 'var(--background-secondary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '6px',
          fontSize: '12px',
          color: 'var(--text-normal)',
          pointerEvents: 'none',
          zIndex: 100,
          boxShadow: 'var(--shadow-lg)'
        }}>
          {formatDateTooltip(hoveredDate, heatmapData[hoveredDate]?.count || 0, heatmapData[hoveredDate]?.words || 0)}
        </div>
      )}

      {/* 选中日详情：点击某天后显示当日创建高亮块数量与总字数 */}
      {selectedDate && (
        <div style={{
          marginTop: '10px',
          padding: '8px 12px',
          borderRadius: '8px',
          backgroundColor: 'var(--background-secondary)',
          border: '1px solid var(--background-modifier-border)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '12px',
          color: 'var(--text-normal)'
        }}>
          <span style={{ fontWeight: 600 }}>📅 {formatSelectedLabel(selectedDate)}</span>
          {selectedStat && selectedStat.count > 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>
              当日创建 <b style={{ color: 'var(--text-normal)' }}>{selectedStat.count}</b> 个高亮块 · 共 <b style={{ color: 'var(--text-normal)' }}>{selectedStat.words}</b> 字
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>当日无新增高亮块</span>
          )}
        </div>
      )}
    </div>
  )
}