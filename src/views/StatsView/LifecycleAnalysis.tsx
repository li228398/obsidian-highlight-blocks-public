import { useState, useMemo } from 'react'
import { HighlightBlock } from '../../types'
import { formatDateString } from '../../utils/date'

interface Props {
  blocks: HighlightBlock[]
  themes?: { name: string; color: string }[]
  tagColors?: Record<string, string>
  isMobile?: boolean
}

type Trend = 'rising' | 'falling' | 'stable'
type SortBy = 'activity' | 'total' | 'changeRate' | 'name'
type FilterTrend = 'all' | 'rising' | 'falling' | 'stable'

interface TrendItem {
  name: string
  color: string
  trend: Trend
  changeRate: number
  prev3Avg: number
  recent3Avg: number
  sampleSmall: boolean
  totalBlocks: number
  recentAvg: number
  peakMonth: string
  peakCount: number
  sparklineData: number[]
  monthlyData: Record<string, number>
}

function calculateTrend(items: { value: number; month: string }[]): { trend: Trend; changeRate: number; prev3Avg: number; recent3Avg: number; sampleSmall: boolean } {
  if (items.length < 2) {
    return { trend: 'stable', changeRate: 0, prev3Avg: 0, recent3Avg: 0, sampleSmall: true }
  }

  const sorted = [...items].sort((a, b) => a.month.localeCompare(b.month))
  // 只看最近 6 个月，避免"远古 1 张 vs 最近几张"放大倍数
  const last6 = sorted.slice(-6)
  const total6 = last6.reduce((sum, i) => sum + i.value, 0)
  const sampleSmall = total6 < 5

  const recent3 = last6.slice(-3)
  const prev3 = last6.slice(0, Math.max(1, last6.length - 3))

  const recent3Avg = recent3.reduce((sum, i) => sum + i.value, 0) / Math.max(1, recent3.length)
  const prev3Avg = prev3.reduce((sum, i) => sum + i.value, 0) / Math.max(1, prev3.length)

  let changeRate = 0
  if (prev3Avg > 0) changeRate = Math.round(((recent3Avg - prev3Avg) / prev3Avg) * 100)
  else if (recent3Avg > 0) changeRate = 100
  // 封顶，避免"1 张→11 张"虚高 1000%+
  changeRate = Math.max(-500, Math.min(500, changeRate))

  let trend: Trend = 'stable'
  if (!sampleSmall) {
    if (changeRate > 15) trend = 'rising'
    else if (changeRate < -15) trend = 'falling'
  }

  return {
    trend,
    changeRate,
    prev3Avg: Math.round(prev3Avg * 10) / 10,
    recent3Avg: Math.round(recent3Avg * 10) / 10,
    sampleSmall
  }
}

function Sparkline({ data, color, rising }: { data: number[]; color: string; rising: boolean }) {
  if (data.length < 2) return <span style={{ color: 'var(--text-faint)', fontSize: '10px' }}>数据不足</span>
  
  const width = 80
  const height = 24
  const padding = 2
  const max = Math.max(...data)
  const min = Math.min(...data)
  const range = max - min || 1
  
  const points = data.map((v, i) => {
    const x = padding + (i / (data.length - 1)) * (width - padding * 2)
    const y = height - padding - ((v - min) / range) * (height - padding * 2)
    return `${x},${y}`
  }).join(' ')
  
  const lineColor = rising ? '#10b981' : color
  
  return (
    <svg width={width} height={height} style={{ overflow: 'visible' }}>
      <polyline
        points={points}
        fill="none"
        stroke={lineColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={padding + (1) * (width - padding * 2)}
        cy={height - padding - ((data[data.length - 1] - min) / range) * (height - padding * 2)}
        r="2"
        fill={lineColor}
      />
    </svg>
  )
}

export function LifecycleAnalysis({ blocks, themes = [], tagColors = {}, isMobile = false }: Props) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [activeTab, setActiveTab] = useState<'theme' | 'tag'>('theme')
  const [filterTrend, setFilterTrend] = useState<FilterTrend>('all')
  const [sortBy, setSortBy] = useState<SortBy>('activity')
  const [selectedItem, setSelectedItem] = useState<string | null>(null)
  
  const themeData = useMemo(() => {
    const now = new Date()
    const monthlyThemeBlocks: Record<string, Record<string, number>> = {}
    
    blocks.forEach(b => {
      const d = new Date(b.createdAt)
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const theme = b.theme || '未分类'
      
      if (!monthlyThemeBlocks[monthKey]) monthlyThemeBlocks[monthKey] = {}
      monthlyThemeBlocks[monthKey][theme] = (monthlyThemeBlocks[monthKey][theme] || 0) + 1
    })
    
    const allThemes = new Set<string>()
    Object.values(monthlyThemeBlocks).forEach(monthData => {
      Object.keys(monthData).forEach(t => allThemes.add(t))
    })
    
    const themeColors: Record<string, string> = {}
    themes.forEach(t => { themeColors[t.name] = t.color })
    
    const trendItems: TrendItem[] = []
    
    allThemes.forEach(theme => {
      const monthlyValues = Object.entries(monthlyThemeBlocks)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, data]) => ({ month, value: data[theme] || 0 }))
      
      const totalBlocks = monthlyValues.reduce((s, m) => s + m.value, 0)
      const recentMonths = monthlyValues.slice(-3)
      const recentAvg = recentMonths.length > 0 ? recentMonths.reduce((s, m) => s + m.value, 0) / recentMonths.length : 0
      
      const peakEntry = monthlyValues.reduce((max, m) => m.value > max.value ? m : max, { month: '-', value: 0 })
      
      const { trend, changeRate, prev3Avg, recent3Avg, sampleSmall } = calculateTrend(monthlyValues)
      
      const sparklineData = monthlyValues.map(m => m.value)
      
      trendItems.push({
        name: theme,
        color: themeColors[theme] || '#6366f1',
        trend,
        changeRate,
        prev3Avg,
        recent3Avg,
        sampleSmall,
        totalBlocks,
        recentAvg: Math.round(recentAvg * 10) / 10,
        peakMonth: peakEntry.month,
        peakCount: peakEntry.value,
        sparklineData,
        monthlyData: Object.fromEntries(monthlyValues.map(m => [m.month, m.value]))
      })
    })
    
    return trendItems
  }, [blocks, themes])
  
  const tagData = useMemo(() => {
    const now = new Date()
    const monthlyTagBlocks: Record<string, Record<string, number>> = {}
    
    blocks.forEach(b => {
      const d = new Date(b.createdAt)
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      
      ;(b.tags || []).forEach(tag => {
        const firstLevelTag = tag.split('/')[0]
        if (!monthlyTagBlocks[monthKey]) monthlyTagBlocks[monthKey] = {}
        monthlyTagBlocks[monthKey][firstLevelTag] = (monthlyTagBlocks[monthKey][firstLevelTag] || 0) + 1
      })
    })
    
    const allTags = new Set<string>()
    Object.values(monthlyTagBlocks).forEach(monthData => {
      Object.keys(monthData).forEach(t => allTags.add(t))
    })
    
    const trendItems: TrendItem[] = []
    
    allTags.forEach(tag => {
      const monthlyValues = Object.entries(monthlyTagBlocks)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, data]) => ({ month, value: data[tag] || 0 }))
      
      const totalBlocks = monthlyValues.reduce((s, m) => s + m.value, 0)
      const recentMonths = monthlyValues.slice(-3)
      const recentAvg = recentMonths.length > 0 ? recentMonths.reduce((s, m) => s + m.value, 0) / recentMonths.length : 0
      
      const peakEntry = monthlyValues.reduce((max, m) => m.value > max.value ? m : max, { month: '-', value: 0 })
      
      const { trend, changeRate, prev3Avg, recent3Avg, sampleSmall } = calculateTrend(monthlyValues)
      
      const sparklineData = monthlyValues.map(m => m.value)
      
      trendItems.push({
        name: `#${tag}`,
        color: tagColors[tag] || '#8b5cf6',
        trend,
        changeRate,
        prev3Avg,
        recent3Avg,
        sampleSmall,
        totalBlocks,
        recentAvg: Math.round(recentAvg * 10) / 10,
        peakMonth: peakEntry.month,
        peakCount: peakEntry.value,
        sparklineData,
        monthlyData: Object.fromEntries(monthlyValues.map(m => [m.month, m.value]))
      })
    })
    
    return trendItems
  }, [blocks, tagColors])
  
  const currentData = activeTab === 'theme' ? themeData : tagData
  
  const filteredData = useMemo(() => {
    let data = [...currentData]
    
    if (filterTrend !== 'all') {
      data = data.filter(item => item.trend === filterTrend)
    }
    
    switch (sortBy) {
      case 'activity':
        data.sort((a, b) => b.recentAvg - a.recentAvg)
        break
      case 'total':
        data.sort((a, b) => b.totalBlocks - a.totalBlocks)
        break
      case 'changeRate':
        data.sort((a, b) => Math.abs(b.changeRate) - Math.abs(a.changeRate))
        break
      case 'name':
        data.sort((a, b) => a.name.localeCompare(b.name))
        break
    }
    
    return data
  }, [currentData, filterTrend, sortBy])
  
  const snapshot = useMemo(() => {
    const rising = currentData.filter(i => i.trend === 'rising').sort((a, b) => b.changeRate - a.changeRate)
    const falling = currentData.filter(i => i.trend === 'falling').sort((a, b) => a.changeRate - b.changeRate)
    const stable = currentData.filter(i => i.trend === 'stable').sort((a, b) => b.totalBlocks - a.totalBlocks)
    
    return { rising, falling, stable }
  }, [currentData])
  
  const trendIcon = (trend: Trend) => {
    if (trend === 'rising') return '📈'
    if (trend === 'falling') return '📉'
    return '➡️'
  }
  
  const trendColor = (trend: Trend) => {
    if (trend === 'rising') return '#10b981'
    if (trend === 'falling') return '#ef4444'
    return 'var(--text-muted)'
  }
  
  const TrendBadge = ({ item }: { item: TrendItem }) => (
    <span style={{
      fontSize: '11px',
      fontWeight: 600,
      color: trendColor(item.trend),
      marginLeft: '4px'
    }}>
      {trendIcon(item.trend)} {item.changeRate > 0 ? '+' : ''}{item.changeRate}%
    </span>
  )
  
  const TrendCard = ({ item }: { item: TrendItem }) => (
    <div
      onClick={() => setSelectedItem(selectedItem === item.name ? null : item.name)}
      style={{
        padding: '10px 12px',
        background: 'var(--background-secondary)',
        borderRadius: '8px',
        cursor: 'pointer',
        transition: 'all 0.15s',
        border: selectedItem === item.name ? `1px solid ${item.color}` : '1px solid transparent'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
          <span style={{ 
            width: '8px', 
            height: '8px', 
            borderRadius: '50%', 
            background: item.color,
            flexShrink: 0
          }} />
          <span style={{ 
            fontSize: '12px', 
            fontWeight: 500, 
            color: 'var(--text-normal)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}>
            {item.name}
          </span>
          <TrendBadge item={item} />
        </div>
        <Sparkline data={item.sparklineData} color={item.color} rising={item.trend === 'rising'} />
      </div>
      
      {selectedItem === item.name && (
        <div style={{ 
          marginTop: '10px', 
          paddingTop: '10px', 
          borderTop: '1px solid var(--background-modifier-border)',
          fontSize: '11px',
          color: 'var(--text-muted)'
        }}>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <span>总块数: <strong style={{ color: 'var(--text-normal)' }}>{item.totalBlocks}</strong></span>
            <span>近3月: <strong style={{ color: 'var(--text-normal)' }}>{item.recentAvg}/月</strong></span>
            <span>峰值: <strong style={{ color: 'var(--text-normal)' }}>{item.peakMonth}({item.peakCount})</strong></span>
          </div>
          <div style={{ marginTop: '8px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {Object.entries(item.monthlyData).slice(-6).map(([month, count]) => (
              <span key={month} style={{
                padding: '2px 6px',
                background: 'var(--background-modifier-border)',
                borderRadius: '4px',
                fontSize: '10px'
              }}>
                {month}: {count}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
  
  if (currentData.length === 0) {
    return (
      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', margin: 0 }}>
            📊 主题与标签生命周期分析
          </h3>
        </div>
        <div style={{ 
          padding: '32px', 
          textAlign: 'center', 
          color: 'var(--text-faint)', 
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px'
        }}>
          暂无主题或标签数据
        </div>
      </div>
    )
  }
  
  return (
    <div style={{ marginBottom: '28px' }}>
      <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', margin: 0 }}>
          📊 主题与标签生命周期分析
        </h3>
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            padding: '4px 10px',
            fontSize: '12px',
            borderRadius: '6px',
            border: 'none',
            background: 'var(--background-secondary)',
            color: 'var(--text-normal)',
            cursor: 'pointer'
          }}
        >
          {isExpanded ? '收起 ▴' : '展开 ▾'}
        </button>
      </div>
      
      {/* 默认折叠状态 - 快照 */}
      {!isExpanded && (
        <div style={{ 
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px',
          padding: '16px'
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(1, 1fr)' : 'repeat(3, 1fr)', gap: '12px' }}>
            <div style={{ padding: '12px', background: 'rgba(16, 185, 129, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#10b981', marginBottom: '8px' }}>
                🔥 热门上升
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {snapshot.rising.slice(0, 2).map(item => (
                  <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {item.name}
                    </span>
                    <span style={{ color: '#10b981', fontWeight: 600, marginLeft: '4px', flexShrink: 0, fontSize: '10px' }}>
                      +{item.changeRate}% (近3月均 {item.recent3Avg})
                    </span>
                  </div>
                ))}
                {snapshot.rising.length === 0 && <span>暂无</span>}
              </div>
            </div>
            
            <div style={{ padding: '12px', background: 'rgba(239, 68, 68, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#ef4444', marginBottom: '8px' }}>
                📉 明显下降
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {snapshot.falling.slice(0, 2).map(item => (
                  <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {item.name}
                    </span>
                    <span style={{ color: '#ef4444', fontWeight: 600, marginLeft: '4px', flexShrink: 0, fontSize: '10px' }}>
                      {item.changeRate}% (近3月均 {item.recent3Avg})
                    </span>
                  </div>
                ))}
                {snapshot.falling.length === 0 && <span>暂无</span>}
              </div>
            </div>
            
            <div style={{ padding: '12px', background: 'rgba(107, 114, 128, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
                ➡️ 平稳
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {snapshot.stable.slice(0, 2).map(item => (
                  <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {item.name}
                    </span>
                    <span style={{ color: 'var(--text-muted)', marginLeft: '4px', flexShrink: 0, fontSize: '10px' }}>
                      {item.sampleSmall ? '样本不足' : `${item.changeRate > 0 ? '+' : ''}${item.changeRate}% (近3月均 ${item.recent3Avg})`}
                    </span>
                  </div>
                ))}
                {snapshot.stable.length === 0 && <span>暂无</span>}
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* 展开状态 - 完整列表 */}
      {isExpanded && (
        <div style={{ 
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px',
          padding: '16px'
        }}>
          {/* Tab + 筛选排序 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                onClick={() => setActiveTab('theme')}
                style={{
                  padding: '6px 12px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'theme' ? 'var(--interactive-accent)' : 'var(--background-secondary)',
                  color: activeTab === 'theme' ? 'white' : 'var(--text-normal)',
                  cursor: 'pointer'
                }}
              >
                主题
              </button>
              <button
                onClick={() => setActiveTab('tag')}
                style={{
                  padding: '6px 12px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'tag' ? 'var(--interactive-accent)' : 'var(--background-secondary)',
                  color: activeTab === 'tag' ? 'white' : 'var(--text-normal)',
                  cursor: 'pointer'
                }}
              >
                标签
              </button>
            </div>
            
            <div style={{ display: 'flex', gap: '8px' }}>
              <select
                value={filterTrend}
                onChange={e => setFilterTrend(e.target.value as FilterTrend)}
                style={{
                  padding: '6px 10px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-secondary)',
                  color: 'var(--text-normal)',
                  cursor: 'pointer'
                }}
              >
                <option value="all">全部</option>
                <option value="rising">上升</option>
                <option value="falling">下降</option>
                <option value="stable">平稳</option>
              </select>
              
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as SortBy)}
                style={{
                  padding: '6px 10px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-secondary)',
                  color: 'var(--text-normal)',
                  cursor: 'pointer'
                }}
              >
                <option value="activity">活跃度</option>
                <option value="total">总块数</option>
                <option value="changeRate">变化率</option>
                <option value="name">名称</option>
              </select>
            </div>
          </div>
          
          {/* 趋势列表 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '400px', overflowY: 'auto' }}>
            {filteredData.map(item => (
              <TrendCard key={item.name} item={item} />
            ))}
            {filteredData.length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-faint)' }}>
                暂无符合条件的{activeTab === 'theme' ? '主题' : '标签'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
