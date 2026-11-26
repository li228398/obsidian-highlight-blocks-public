import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import { buildTownMap, communityStreet } from '../utils/town.ts'
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'
import type { CommunityData } from '../types'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

interface Props {
  communities: CommunityData[]
  blocks: HighlightBlock[]
  onOpenCommunity: (community: CommunityData) => void
  // 社区为完整 CommunityData（cache.communities 即 CommunityData[]）
}

function healthColor(v: number): string {
  if (v >= 80) return '#22c55e'
  if (v >= 60) return '#eab308'
  return '#ef4444'
}

export const TownMapSection: React.FC<Props> = ({ communities, blocks, onOpenCommunity }) => {
  const c = colors()
  const districts = buildTownMap(communities, blocks)
  if (districts.length === 0) return null

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>🗺️</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>小镇版图</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 每片街区按人口占地</span>
      </div>

      {/* 羊皮纸版图底图 */}
      <div style={{
        position: 'relative',
        borderRadius: '18px',
        padding: '18px',
        background: 'var(--hb-rococo-paper-grad)',
        border: '1px solid var(--hb-rococo-border)',
        boxShadow: '0 4px 14px rgba(139,115,85,0.12)',
        overflow: 'hidden',
      }}>
        {/* 经纬暗纹 + 罗盘 */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.5,
          backgroundImage:
            'linear-gradient(rgba(201,168,108,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(201,168,108,0.10) 1px, transparent 1px)',
          backgroundSize: '34px 34px',
        }} />
        <div style={{ position: 'absolute', top: '10px', right: '14px', fontSize: '22px', opacity: 0.55, pointerEvents: 'none' }}>🧭</div>

        <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'stretch' }}>
          {districts.map(d => {
            const isHomeless = d.name === '无家可归的居民'
            // 占地：人口越多越宽，区间 0.6~3
            const grow = Math.max(0.6, Math.min(3, 0.6 + d.footprint * 12))
            const hc = healthColor(d.avgHealth)
            // 点击传回原始社区数据（含完整 CommunityData 字段），而非自构造的 district
            const src = communities.find(x => x.name === d.name)
            return (
              <RococoCard
                key={d.name}
                onClick={() => { if (src) onOpenCommunity(src) }}
                innerFrame={false}
                style={{ flex: `${grow} 1 150px`, minWidth: '150px', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '2px', color: 'var(--hb-rococo-matte-gold)', textTransform: 'uppercase' }}>{d.street}{isHomeless ? ' 帐篷区' : ' 街区'}</div>
                  <div title={`平均健康 ${Math.round(d.avgHealth)} 分`} style={{ width: '9px', height: '9px', borderRadius: '50%', background: hc, boxShadow: `0 0 0 3px ${hc}33` }} />
                </div>
                <div style={{ fontSize: '17px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', marginTop: '4px', overflowWrap: 'anywhere' }}>
                  {isHomeless ? '🏚️ ' : ''}{d.name}
                </div>
                <div style={{ marginTop: '10px', display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
                  <span style={{ fontSize: '22px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)' }}>{d.population}</span>
                  <span style={{ fontSize: '11px', color: c.textMuted, marginBottom: '3px' }}>位居民 · 占地 {Math.round(d.footprint * 100)}%</span>
                </div>
                <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--hb-rococo-matte-gold)' }}>
                  平均健康 {Math.round(d.avgHealth)} 分
                </div>
              </RococoCard>
            )
          })}
        </div>

        {/* 图例 */}
        <div style={{ position: 'relative', marginTop: '14px', display: 'flex', gap: '16px', fontSize: '11px', color: c.textMuted, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#22c55e' }} />健康 ≥80</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#eab308' }} />60–79</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#ef4444' }} />＜60</span>
          <span style={{ marginLeft: 'auto' }}>点按街区可查看社区详情</span>
        </div>
      </div>
    </div>
  )
}
