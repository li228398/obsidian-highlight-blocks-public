import React, { useMemo, useState } from 'react'
import { HighlightBlock } from '../../../types'
import { countCharacters } from '../../../utils/helpers.ts'
import { getAnalyticsData } from '../../../core/memory/analyticsStorage'

function getTime(b: HighlightBlock): number {
  return typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
}

// 现实地层岩性：从最新(表土/冲积)到最老(基岩)，仅用于左侧岩性色条，不覆盖文字
interface StrataLayer {
  year: number
  count: number
  words: number
  fossil: number
  fossilRate: number
  avgRef: number
  maxRef: number
  /** 累计沉积块数（自上而下） */
  cum: number
  /** 相对上一层的跌幅百分比 */
  drop: number
  /** 是否判定为断层（跌幅 > 50%） */
  fault: boolean
  rock: { name: string; color: string }
}

const STRATA_ROCKS = [
  { name: '表土层', color: '#7cb342' },   // 最新生层(绿)
  { name: '冲积层', color: '#a1887f' },   // 河流沉积(棕)
  { name: '砂岩层', color: '#e0a96d' },   // 砂岩(橙黄)
  { name: '石灰岩', color: '#b0bec5' },   // 灰岩(青灰)
  { name: '页岩层', color: '#8d6e63' },   // 页岩(深棕)
  { name: '片麻岩', color: '#7986cb' },   // 变质岩(蓝紫)
  { name: '花岗基岩', color: '#90a4ae' }  // 最老基底(冷灰)
]

export interface KnowledgeStrataCardProps {
  blocks: HighlightBlock[]
  isMobile?: boolean
}

/**
 * 知识地层 . 沉积剖面：把知识库按创建年份切成地质层，结合真实岩性色带呈现。
 * 维度分工：地震=变动强度、气候=当下活跃度、生命周期=单主题兴衰、地层=整库按年代的横向沉积剖面。
 * 可读性铁律：岩性色只用于左侧细色条，文字始终落在半透明深色底上，绝不直接压在彩色渐变上。
 */
export const KnowledgeStrataCard = React.memo(function KnowledgeStrataCard({
  blocks,
  isMobile = false
}: KnowledgeStrataCardProps) {
  const [drillYear, setDrillYear] = useState<number | null>(null)

  const strata = useMemo(() => {
    const metaMap = getAnalyticsData()?.memoryMeta || {}
    const byYear: Record<number, HighlightBlock[]> = {}
    for (const b of blocks) {
      const y = new Date(getTime(b)).getFullYear()
      if (!byYear[y]) byYear[y] = []
      byYear[y].push(b)
    }
    const years = Object.keys(byYear).map(Number).sort((a, b) => b - a) // 新在上
    // 层对象是「先算基础量、再补累计/断层/岩性」三段拼出来的，
    // 不给显式类型时 TS 只认第一段字面量的字段，后面赋的 cum/drop/fault/rock 全部报不存在
    const layers: StrataLayer[] = years.map(y => {
      const arr = byYear[y]
      const words = arr.reduce((s, b) => s + countCharacters(b.content || ''), 0)
      let fossil = 0
      let refSum = 0
      let maxRef = 0
      for (const b of arr) {
        const meta = metaMap[b.id] || {}
        const reviewed = (meta.reviewCount ?? 0) > 0
        const ref = b.referenceCount || 0
        refSum += ref
        if (ref > maxRef) maxRef = ref
        if (!reviewed && ref === 0) fossil++
      }
      const fossilRate = arr.length ? Math.round((fossil / arr.length) * 100) : 0
      const avgRef = arr.length ? refSum / arr.length : 0
      return { year: y, count: arr.length, words, fossil, fossilRate, avgRef, maxRef, cum: 0, drop: 0, fault: false, rock: STRATA_ROCKS[0] }
    })
    // 累计沉积(从上往下的累计块数)
    let cum = 0
    layers.forEach(l => { cum += l.count; l.cum = cum })
    // 断层：相邻(时间相邻)层新增量跌幅>50%
    layers.forEach((l, i) => {
      if (i > 0) {
        const prev = layers[i - 1].count
        l.drop = prev > 0 ? Math.round(((prev - l.count) / prev) * 100) : 0
        l.fault = prev > 0 && l.count < prev * 0.5
      } else {
        l.drop = 0
        l.fault = false
      }
    })
    const maxCount = Math.max(1, ...layers.map(l => l.count))
    const total = blocks.length
    // 油气层：平均引用最高的层
    let oilLayer: number | null = null
    let bestAvg = -1
    layers.forEach(l => { if (l.avgRef > bestAvg) { bestAvg = l.avgRef; oilLayer = l.year } })
    // 岩性：新层(数组头) -> 表土, 老层(数组尾) -> 基岩
    const n = layers.length
    layers.forEach((l, i) => { l.rock = STRATA_ROCKS[Math.min(STRATA_ROCKS.length - 1, Math.floor((i / Math.max(1, n - 1)) * (STRATA_ROCKS.length - 1)))] })
    return { layers, maxCount, total, oilLayer }
  }, [blocks])

  const drillBlocks = useMemo(() => {
    if (drillYear == null) return []
    return blocks
      .filter(b => new Date(getTime(b)).getFullYear() === drillYear)
      .sort((a, b) => getTime(a) - getTime(b))
  }, [blocks, drillYear])

  const wrapStyle: React.CSSProperties = {
    background: 'var(--background-secondary)',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: 12,
    padding: isMobile ? 12 : 16,
    marginBottom: 16
  }
  const titleStyle: React.CSSProperties = {
    fontSize: isMobile ? 14 : 15, fontWeight: 700, color: 'var(--text-normal)', margin: 0, marginBottom: 4
  }
  const subStyle: React.CSSProperties = {
    fontSize: isMobile ? 11 : 12, color: 'var(--text-muted)', margin: 0, marginBottom: 12
  }

  return (
    <div style={wrapStyle}>
      <h3 style={titleStyle}>⛰️ 知识地层 · 沉积剖面</h3>
      <p style={subStyle}>按创建年份剖切，识别石化死知识与油气富集带（共 {strata.total} 块）</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? 10 : 8 }}>
        {strata.layers.map((l) => {
          const widthPct = Math.round((l.count / strata.maxCount) * 100)
          const isOil = strata.oilLayer === l.year
          const thicknessPct = strata.total ? Math.round((l.count / strata.total) * 100) : 0
          // 条形内文字底：半透明深色，保证在任意岩性色上都清晰
          const barInner: React.CSSProperties = {
            flex: 1, minWidth: 60, height: isMobile ? 30 : 26, borderRadius: 6,
            cursor: 'pointer', position: 'relative', overflow: 'hidden',
            display: 'flex', alignItems: 'center', paddingLeft: 10, paddingRight: 10,
            background: 'color-mix(in srgb, var(--background-primary) 72%, transparent)',
            border: '1px solid var(--background-modifier-border)'
          }
          return (
            <div key={l.year} style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 4 : 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {/* 岩性色条 + 年份 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: isMobile ? '100%' : 70 }}>
                  <span style={{
                    width: 8, height: isMobile ? 14 : 22, borderRadius: 3, flexShrink: 0,
                    background: l.rock!.color,
                    opacity: 0.35 + (1 - l.fossilRate / 100) * 0.55 // 石化越高越暗
                  }} title={`${l.rock!.name} · 化石率${l.fossilRate}%`} />
                  <span style={{ color: 'var(--text-normal)', fontWeight: 700, fontSize: isMobile ? 13 : 12 }}>{l.year}</span>
                  {isOil && <span style={{ fontSize: 12 }}>🛢️</span>}
                </div>
              </div>

              <div style={{ ...barInner, flex: isMobile ? 'unset' : 1 }} onClick={() => setDrillYear(drillYear === l.year ? null : l.year)}>
                {/* 厚度填充(岩性色, 半透明, 在文字底之下) */}
                <span style={{
                  position: 'absolute', left: 0, top: 0, bottom: 0, width: widthPct + '%',
                  background: l.rock!.color, opacity: 0.22 + (1 - l.fossilRate / 100) * 0.18,
                  borderRadius: 6, transition: 'width .3s'
                }} />
                <span style={{ position: 'relative', color: 'var(--text-normal)', fontSize: isMobile ? 12 : 11, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {l.count} 块 · {l.words.toLocaleString()} 字 · 厚 {thicknessPct}%{isOil ? ' · 油气层' : ''}
                </span>
                {l.fault && <span style={{ position: 'relative', marginLeft: 'auto', color: 'var(--text-error)', fontSize: isMobile ? 11 : 10 }}>⚠️断层</span>}
              </div>

              <span style={{
                color: 'var(--text-muted)', fontSize: isMobile ? 11 : 11,
                textAlign: isMobile ? 'left' : 'right',
                width: isMobile ? 'auto' : 86, whiteSpace: 'nowrap'
              }}>
                化石 {l.fossilRate}% · 累 {l.cum}
              </span>

              {l.fault && (
                <div style={{ fontSize: 11, color: 'var(--text-error)', marginTop: 2 }}>
                  较上层新增量下跌 {Math.abs(l.drop)}%（创作断代）
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 12, fontSize: 11, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
        <span>🛢️ 油气层 = 平均被引最高的年代</span>
        <span>🪨 化石率 = 从未复习且零引用的死知识占比</span>
        <span>⚠️ 断层 = 相邻层新增断崖</span>
        <span>厚% = 该层占全库块数比例 · 累 = 累计沉积块数</span>
      </div>

      {drillYear != null && (
        <div style={{
          marginTop: 12, padding: 12, borderRadius: 8,
          background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ color: 'var(--text-normal)', fontSize: 13 }}>
              🔍 {drillYear} 年地层钻探（{drillBlocks.length} 块）
              {strata.layers.find(l => l.year === drillYear)?.rock ? ' · ' + strata.layers.find(l => l.year === drillYear)!.rock!.name : ''}
            </strong>
            <span onClick={() => setDrillYear(null)} style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12 }}>收起 ✕</span>
          </div>
          <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {drillBlocks.map(b => {
              const meta = getAnalyticsData()?.memoryMeta?.[b.id] || {}
              const reviewed = (meta.reviewCount ?? 0) > 0
              const ref = b.referenceCount || 0
              const fossil = !reviewed && ref === 0
              return (
                <div key={b.id} style={{
                  fontSize: 12, padding: '4px 8px', borderRadius: 5,
                  background: 'var(--background-secondary)',
                  display: 'flex', justifyContent: 'space-between', gap: 8
                }}>
                  <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {(b.content || '').replace(/\n/g, ' ').slice(0, 48) || '(无内容)'}
                  </span>
                  <span style={{ color: fossil ? 'var(--text-faint)' : 'var(--text-muted)', flexShrink: 0 }}>
                    {fossil ? '🪨' : (ref > 0 ? `🛢️${ref}` : '🌱')}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
})
