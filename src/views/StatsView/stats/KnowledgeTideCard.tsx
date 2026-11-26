import React, { useMemo } from 'react'
import { HighlightBlock } from '../../../types'

function getTime(b: HighlightBlock): number {
  return typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
}

const WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
// 一天四个潮汐时段
const TIDES = [
  { name: '深夜潮', range: [0, 6], icon: '🌑' },
  { name: '晨潮', range: [6, 12], icon: '🌅' },
  { name: '午潮', range: [12, 18], icon: '🌊' },
  { name: '夜潮', range: [18, 24], icon: '🌆' }
]

export interface KnowledgeTideCardProps {
  blocks: HighlightBlock[]
  isMobile?: boolean
}

/**
 * 知识潮汐 . 节律剖面：分析产出的周期节律（星期 / 时段的涨落规律）。
 * 维度分工：地震=突发变动、气候=长期趋势、地层=静态分层、生命周期=单主题兴衰；
 * 潮汐=周期性节律(何时写得多/少)，是上述维度都没覆盖的"时间节律"视角。
 */
export const KnowledgeTideCard = React.memo(function KnowledgeTideCard({
  blocks,
  isMobile = false
}: KnowledgeTideCardProps) {
  const data = useMemo(() => {
    const byWeek = [0, 0, 0, 0, 0, 0, 0]
    const byTide = [0, 0, 0, 0]
    let valid = 0
    for (const b of blocks) {
      const t = getTime(b)
      if (!isFinite(t)) continue
      valid++
      const d = new Date(t)
      let wd = d.getDay() - 1 // 0=周一
      if (wd < 0) wd = 6
      byWeek[wd]++
      const h = d.getHours()
      for (let i = 0; i < TIDES.length; i++) {
        if (h >= TIDES[i].range[0] && h < TIDES[i].range[1]) { byTide[i]++; break }
      }
    }
    const maxW = Math.max(...byWeek, 1)
    const maxT = Math.max(...byTide, 1)
    const peakW = byWeek.indexOf(Math.max(...byWeek))
    const lowW = byWeek.indexOf(Math.min(...byWeek))
    const peakT = byTide.indexOf(Math.max(...byTide))
    const lowT = byTide.indexOf(Math.min(...byTide))
    return { byWeek, byTide, maxW, maxT, peakW, lowW, peakT, lowT, valid }
  }, [blocks])

  if (data.valid === 0) {
    return (
      <div style={cardStyle(isMobile)}>
        <div style={headerStyle()}>🌊 知识潮汐</div>
        <div style={{ fontSize: '12px', color: 'var(--text-faint)', padding: '12px 0', textAlign: 'center' }}>
          暂无可分析的时间节律数据
        </div>
      </div>
    )
  }

  const peakWRate = Math.round((data.byWeek[data.peakW] / data.valid) * 100)
  const peakTRate = Math.round((data.byTide[data.peakT] / data.valid) * 100)

  return (
    <div style={cardStyle(isMobile)}>
      <div style={headerStyle()}>
        <span>🌊 知识潮汐</span>
        <span style={{ fontSize: '11px', color: 'var(--text-faint)', fontWeight: 400 }}>
          周期节律 · {data.valid} 块
        </span>
      </div>

      {/* 星期节律 */}
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '10px 0 6px' }}>📅 星期涨落</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '72px' }}>
        {WEEK.map((w, i) => {
          const h = Math.max(4, Math.round((data.byWeek[i] / data.maxW) * 64))
          const isPeak = i === data.peakW
          const isLow = i === data.lowW
          return (
            <div key={w} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
              <div style={{
                width: '100%', height: `${h}px`, borderRadius: '3px 3px 0 0',
                background: isPeak ? 'var(--hb-chart-blue)' : isLow ? 'rgba(120,120,120,0.3)' : 'rgba(130,165,210,0.55)'
              }} />
              <div style={{ fontSize: '9px', color: isPeak ? 'var(--hb-chart-blue)' : 'var(--text-faint)' }}>
                {w.slice(1)}
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
        涨潮日 <b style={{ color: 'var(--hb-chart-blue)' }}>{WEEK[data.peakW]}</b>（{peakWRate}%）
        {' · '}退潮日 <b>{WEEK[data.lowW]}</b>
      </div>

      {/* 时段节律 */}
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '12px 0 6px' }}>🕐 时段涨落</div>
      <div style={{ display: 'flex', gap: '6px' }}>
        {TIDES.map((t, i) => {
          const rate = Math.round((data.byTide[i] / data.maxT) * 100)
          const isPeak = i === data.peakT
          return (
            <div key={t.name} style={{
              flex: 1, padding: '8px 4px', borderRadius: '8px', textAlign: 'center',
              background: isPeak ? 'rgba(130,165,210,0.14)' : 'rgba(120,120,120,0.06)',
              border: isPeak ? '1px solid rgba(130,165,210,0.4)' : '1px solid transparent'
            }}>
              <div style={{ fontSize: '18px' }}>{t.icon}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-normal)', marginTop: '2px' }}>{t.name}</div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: isPeak ? 'var(--hb-chart-blue)' : 'var(--text-muted)', marginTop: '2px' }}>
                {data.byTide[i]} 块
              </div>
              <div style={{ fontSize: '9px', color: 'var(--text-faint)' }}>{rate}%</div>
            </div>
          )
        })}
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px' }}>
        主潮汐时段 <b style={{ color: 'var(--hb-chart-blue)' }}>{TIDES[data.peakT].name}</b>（{peakTRate}%）
        {' · '}计算自创建时间分
      </div>
    </div>
  )
})

function cardStyle(isMobile: boolean): React.CSSProperties {
  return {
    background: 'var(--background-secondary)',
    borderRadius: '12px',
    padding: isMobile ? '14px 12px' : '16px',
    border: '1px solid var(--background-modifier-border)'
  }
}
function headerStyle(): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    fontSize: '15px', fontWeight: 700, color: 'var(--text-normal)', marginBottom: '4px'
  }
}
