import React, { useMemo, useState } from 'react'
import { HighlightBlock } from '../../../types'
import {
  detectEarthquakes,
  calculateAftershocks,
  getMagnitudeLabel,
  getMagnitudeColor,
  EarthquakeEvent
} from '../../../core/earthquake.ts'

function getTime(b: HighlightBlock): number {
  return typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
}

export interface KnowledgeEarthquakeCardProps {
  blocks: HighlightBlock[]
  isMobile?: boolean
}

/**
 * 知识地震 · 余震监测：把原 MemoriaStats 顶部迷你方块 + 弹窗
 * 单独抽成独立功能区卡片。主震来自 detectEarthquakes，余震来自
 * calculateAftershocks（按主题内中位数时刻之后的同主题块判定），
 * 每条主震可展开查看其后续余震。
 */
export const KnowledgeEarthquakeCard = React.memo(function KnowledgeEarthquakeCard({
  blocks,
  isMobile = false
}: KnowledgeEarthquakeCardProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const analysis = useMemo(() => {
    const mainQuakes = detectEarthquakes(blocks, 72)
    const aftershockMap: Record<string, EarthquakeEvent[]> = {}
    const aftershocks: EarthquakeEvent[] = []
    for (const q of mainQuakes) {
      const as = calculateAftershocks(q, blocks)
      aftershockMap[q.theme] = as
      aftershocks.push(...as)
    }
    const events = [...mainQuakes, ...aftershocks].sort((a, b) => b.magnitude - a.magnitude)
    const themes = new Set(mainQuakes.map(q => q.theme))
    return {
      mainQuakes,
      aftershocks,
      aftershockMap,
      events,
      totalMain: mainQuakes.length,
      totalAfter: aftershocks.length,
      strongest: mainQuakes[0]?.magnitude || 0,
      themeCount: themes.size
    }
  }, [blocks])

  const hasQuakes = analysis.mainQuakes.length > 0

  const cardStyle: React.CSSProperties = {
    background: 'var(--background-primary)',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '16px',
    padding: '20px',
    marginBottom: '28px'
  }

  return (
    <section style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: hasQuakes ? '16px' : 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '26px' }}>🌍</span>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-normal)', margin: 0 }}>知识地震 · 余震监测</h2>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>基于近 72 小时主题活跃度异常</div>
          </div>
        </div>
        {hasQuakes ? (
          <span style={{
            fontSize: '12px', fontWeight: 600, color: 'var(--hb-chart-red)',
            background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
            padding: '4px 10px', borderRadius: '999px'
          }}>主震 {analysis.totalMain} · 余震 {analysis.totalAfter}</span>
        ) : (
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', background: 'var(--background-secondary)', padding: '4px 10px', borderRadius: '999px' }}>地壳平静</span>
        )}
      </div>

      {!hasQuakes ? (
        <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
          🟢 当前 72 小时内未检测到主题创作量异常，知识地壳平静。
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '10px', marginBottom: '16px' }}>
            <StatCard value={`${analysis.totalMain}`} label="主震" />
            <StatCard value={`${analysis.totalAfter}`} label="余震" />
            <StatCard value={analysis.strongest.toFixed(1)} label="最强震级" color="var(--hb-chart-red)" />
            <StatCard value={`${analysis.themeCount}`} label="涉及主题" />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {analysis.mainQuakes.map((q) => {
              const as = analysis.aftershockMap[q.theme] || []
              const open = !!expanded[q.theme]
              return (
                <div key={q.theme} style={{ borderRadius: '10px', overflow: 'hidden', border: `1px solid ${getMagnitudeColor(q.magnitude)}33` }}>
                  <div
                    onClick={() => setExpanded(prev => ({ ...prev, [q.theme]: !prev[q.theme] }))}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px', background: 'var(--background-secondary)', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '18px' }}>🌋</span>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)' }}>主震 · {q.theme}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          影响 {q.affectedBlocks.length} 个高亮块{as.length > 0 ? ` · 余震 ${as.length}` : ''}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '16px', fontWeight: 700, color: getMagnitudeColor(q.magnitude) }}>{q.magnitude.toFixed(2)}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-faint)' }}>{getMagnitudeLabel(q.magnitude)}</div>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--text-faint)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>▾</span>
                    </div>
                  </div>
                  {open && as.length > 0 && (
                    <div style={{ padding: '4px 12px 10px 40px', display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--background-primary)' }}>
                      {as.map(a => (
                        <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--background-secondary)', borderRadius: '8px', borderLeft: `3px solid ${getMagnitudeColor(a.magnitude)}` }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '14px' }}>💧</span>
                            <div>
                              <div style={{ fontSize: '12px', color: 'var(--text-normal)' }}>余震 · {a.theme}</div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '1px' }}>影响 {a.affectedBlocks.length} 个高亮块</div>
                            </div>
                          </div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: getMagnitudeColor(a.magnitude) }}>{a.magnitude.toFixed(2)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {open && as.length === 0 && (
                    <div style={{ padding: '8px 12px 12px 40px', fontSize: '11px', color: 'var(--text-faint)' }}>该主震后暂无同主题余震（单点爆发）。</div>
                  )}
                </div>
              )
            })}
          </div>

          <div style={{ marginTop: '14px', padding: '12px', background: 'var(--background-secondary)', borderRadius: '8px', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <div style={{ fontWeight: 600, color: 'var(--text-normal)', marginBottom: '6px' }}>📝 说明</div>
            当某主题在 72 小时内的创作量显著高于平均水平时触发<b style={{ color: 'var(--text-normal)' }}>主震</b>；主震后同一主题持续产生的相关高亮块记为<b style={{ color: 'var(--text-normal)' }}>余震</b>，反映该知识脉络的后续涟漪。震级越高代表偏离均值的活跃度越强。
          </div>
        </>
      )}
    </section>
  )
})

function StatCard({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <div style={{ padding: '12px 10px', background: 'var(--background-secondary)', borderRadius: '10px', textAlign: 'center' }}>
      <div style={{ fontSize: '22px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: color || 'var(--text-normal)', lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>{label}</div>
    </div>
  )
}
