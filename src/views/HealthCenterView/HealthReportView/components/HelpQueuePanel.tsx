import React, { useMemo } from 'react'
import type { DistressedResident } from '../types'
import { RESIDENT_FILTER_BY_KEY } from '../utils/residentFilters'
import type { ResidentFilterKey } from '../utils/residentFilters'

/**
 * 🤝 需要帮助（2026-11-09 S4）
 *
 * 旧实现是「一张大卡里塞 3 张 ResidentCard + 一组彩色告警瓦片」，一页只装得下两个模块，
 * 而告警瓦片（高龄 / 字数偏多 / 无家可归）和居民名册里的筛选 chip 是同一批口径 —— 同一个入口摆了两遍。
 *
 * 现在按「小镇版图」的读法重排这一页：
 *  1) 待助版图：按问题类型分区，每区一块，面积按人数占比 —— 一眼看出「这批人卡在哪」
 *  2) 今天最该看的 3 位：把「N 位待助」收成「今天 3 位」，点一下就处理
 *  3) 全部待助居民：紧凑行列表（一屏 8–10 位），不再是每屏 3 张大卡
 */

interface HelpQueuePanelProps {
  residents: DistressedResident[]
  maxDisplay: number
  /** 打开居民详情（信纸弹窗） */
  onOpenResident: (resident: DistressedResident) => void
  /** 去照料：直接打开笔记 */
  onCare: (resident: DistressedResident) => void
  /** 带筛选打开居民名册 */
  onOpenRoster: (filterLabel: string) => void
  isNarrow: boolean
}

/** 版图分区：只放「待助居民能被归到哪一类」，顺序按处理优先级排 */
const DISTRICTS: Array<{ key: ResidentFilterKey; icon: string }> = [
  { key: 'aging', icon: '👴' },
  { key: 'fat', icon: '📏' },
  { key: 'homeless', icon: '📋' },
  { key: 'noTag', icon: '🏷️' },
  { key: 'noTitle', icon: '✏️' },
  { key: 'rarelyUpdated', icon: '🕸️' },
]

function moodEmoji(score: number): string {
  if (score >= 85) return '😊'
  if (score >= 70) return '🙂'
  if (score >= 50) return '😐'
  if (score >= 30) return '😔'
  return '😢'
}

export const HelpQueuePanel: React.FC<HelpQueuePanelProps> = ({
  residents, maxDisplay, onOpenResident, onCare, onOpenRoster, isNarrow,
}) => {
  const total = residents.length

  const districts = useMemo(() => {
    return DISTRICTS
      .map(({ key, icon }) => {
        const def = RESIDENT_FILTER_BY_KEY[key]
        const count = residents.filter(r => def.test(r.block, r.metrics)).length
        return { key, icon, label: def.label, hint: def.hint, count }
      })
      .filter(d => d.count > 0)
      .sort((a, b) => b.count - a.count)
  }, [residents])

  // 今天最该看的 3 位：心情最低的（同一口径，不另起一套判定）
  const todayThree = useMemo(
    () => [...residents].sort((a, b) => a.metrics.healthScore - b.metrics.healthScore).slice(0, 3),
    [residents]
  )

  if (total === 0) {
    return (
      <div className="hb-rococo-panel" style={{ marginBottom: 20, padding: '18px 16px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--hb-rococo-plum-ink)', marginBottom: 4 }}>🌿 今天没有需要帮助的居民</div>
        <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)' }}>小镇状态不错，去广场看看动态吧。</div>
      </div>
    )
  }

  return (
    <div style={{ marginBottom: 20 }}>
      {/* ── 1. 待助版图：按问题类型分区，面积按人数 ── */}
      <h3 className="hb-rococo-section-title">
        <span className="ico">🗺️</span>
        <span className="txt">待助版图</span>
        <span className="hint">{total} 位 · 按问题类型分片</span>
      </h3>
      <div style={{
        position: 'relative',
        borderRadius: 18,
        padding: isNarrow ? 12 : 16,
        background: 'var(--hb-rococo-paper-grad)',
        border: '1px solid var(--hb-rococo-border)',
        boxShadow: '0 4px 14px rgba(139,115,85,0.12)',
        overflow: 'hidden',
        marginBottom: 18,
      }}>
        {/* 经纬暗纹 + 罗盘：与小镇版图同一套底图语汇 */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.5,
          backgroundImage:
            'linear-gradient(rgba(201,168,108,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(201,168,108,0.10) 1px, transparent 1px)',
          backgroundSize: '34px 34px',
        }} />
        <div style={{ position: 'absolute', top: 10, right: 14, fontSize: 22, opacity: 0.55, pointerEvents: 'none' }}>🧭</div>

        <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'stretch' }}>
          {districts.map(d => {
            const pct = Math.round((d.count / total) * 100)
            const grow = Math.max(0.8, Math.min(3, 0.8 + (d.count / total) * 3))
            return (
              <div
                key={d.key}
                role="button"
                tabIndex={0}
                title={`${d.label}（${d.hint}）· ${d.count} 位`}
                onClick={() => onOpenRoster(d.label)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenRoster(d.label) } }}
                style={{
                  flex: `${grow} 1 150px`,
                  minWidth: isNarrow ? 130 : 150,
                  padding: '12px 14px',
                  backgroundImage: 'var(--hb-rococo-glow), var(--hb-rococo-paper-grad)',
                  border: '1px solid var(--hb-rococo-border-fine)',
                  borderRadius: 14,
                  cursor: 'pointer',
                  color: 'var(--hb-rococo-plum-ink)',
                }}
              >
                <div style={{ fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', color: 'var(--hb-rococo-matte-gold)' }}>待助 · 一类</div>
                <div style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Georgia, serif', marginTop: 4, overflowWrap: 'anywhere' }}>
                  {d.icon} {d.label}
                </div>
                <div style={{ marginTop: 8, display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                  <span style={{ fontSize: 22, fontWeight: 700, lineHeight: 1 }}>{d.count}</span>
                  <span style={{ fontSize: 11, color: 'var(--hb-rococo-info)', marginBottom: 2 }}>位 · 占 {pct}%</span>
                </div>
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--hb-rococo-matte-gold)' }}>去处理 →</div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── 2. 今天最该看的 3 位 ── */}
      <h3 className="hb-rococo-section-title">
        <span className="ico">☀️</span>
        <span className="txt">今天最该看的 3 位</span>
        <span className="hint">心情最低的，先照顾他们</span>
      </h3>
      <div className="hb-rococo-list" style={{ marginBottom: 18 }}>
        {todayThree.map(r => {
          const score = r.metrics.healthScore
          return (
            <div key={r.block.id || r.block.title} style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
              <div
                className="hb-rococo-row"
                role="button"
                tabIndex={0}
                style={{ flex: '1 1 auto', minWidth: 0 }}
                title={r.message}
                onClick={() => onOpenResident(r)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenResident(r) } }}
              >
                <span className="hb-rococo-row-icon">{r.isCritical ? '🔴' : moodEmoji(score)}</span>
                <span className="hb-rococo-row-main">
                  <span className="hb-rococo-row-title">{r.block.title || '未命名居民'}</span>
                  <span className="hb-rococo-row-sub">{r.message}</span>
                </span>
                <span className="hb-rococo-row-num">{score}</span>
                <span className="hb-rococo-row-unit">分</span>
              </div>
              <button
                className="hb-rococo-btn"
                style={{ flex: '0 0 auto', height: 'auto', minHeight: 36, alignSelf: 'center', whiteSpace: 'nowrap' }}
                onClick={() => onCare(r)}
              >去照料</button>
            </div>
          )
        })}
      </div>

      {/* ── 3. 全部待助居民：紧凑行，一屏更多 ── */}
      <h3 className="hb-rococo-section-title">
        <span className="ico">📋</span>
        <span className="txt">全部待助居民</span>
        <span className="hint">共 {total} 位</span>
      </h3>
      <div className="hb-rococo-list">
        {residents.slice(0, maxDisplay).map(r => {
          const score = r.metrics.healthScore
          const ageDays = Math.floor((Date.now() - (r.block.createdAt || Date.now())) / 86400000)
          return (
            <div
              key={r.block.id || r.block.title}
              className="hb-rococo-row"
              role="button"
              tabIndex={0}
              title={r.message}
              onClick={() => onOpenResident(r)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenResident(r) } }}
            >
              <span className="hb-rococo-row-icon">{r.isCritical ? '🔴' : moodEmoji(score)}</span>
              <span className="hb-rococo-row-main">
                <span className="hb-rococo-row-title">{r.block.title || '未命名居民'}</span>
                <span className="hb-rococo-row-sub">
                  心情 {score} · {ageDays} 天
                  {r.hasDefect ? ' · 元数据不齐' : ''}
                  {r.block.tags && r.block.tags.length > 0 ? ` · ${r.block.tags.slice(0, 2).join(' / ')}` : ' · 无标签'}
                </span>
              </span>
              <span className="hb-rococo-row-num">{score}</span>
              <span className="hb-rococo-row-unit">分</span>
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          className="hb-rococo-btn"
          style={{ height: 'auto', minHeight: 36 }}
          onClick={() => onOpenRoster('全部')}
        >📋 查看全部 {total} 位</button>
        <button
          className="hb-rococo-btn"
          style={{ height: 'auto', minHeight: 36, background: 'var(--background-secondary)', color: 'var(--hb-rococo-plum-ink)', border: '1px solid var(--hb-rococo-border-fine)' }}
          onClick={() => onOpenRoster('无家可归')}
        >🏷️ 先补标签</button>
      </div>
    </div>
  )
}
