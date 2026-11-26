import React, { useMemo } from 'react'
import type { HighlightBlock } from '../../../../types.ts'
import type { CacheData } from '../types'

/**
 * 📊 镇务数据（2026-11-09 S4）
 *
 * 替代原来三块各自为政的展示：
 *  - MoodIndicatorsPanel：3 张彩色半圆仪表卡（颜色写死 #22c55e/#3b82f6/#a855f7，暗色不适配）
 *  - UserRatingPanel：一张深绿木牌（#166534 渐变 + 3px 棕边，与整页纸卡不是一套语汇）
 *  - 「⋯ 镇务数据 · 日常事」折叠块：4 张彩色瓦片（4 种渐变）+ 今日寄语
 *
 * 合并后 = 一行数字 + 4 行指标（带进度条）+ 一句寄语，档案页从 7 块变 4 块。
 * 每行都能点：点指标行直接带筛选打开居民名册，点评分行打开评分统计。
 */

interface TownDataPanelProps {
  blocks: HighlightBlock[]
  cache: CacheData
  /** 带筛选打开居民名册 */
  onOpenRoster: (filterLabel: string) => void
  onShowRatingStats: () => void
}

const DAY = 86400000

/** 连续活跃天数：从今天往回数，遇到没有新建居民的一天就停 */
function calcStreak(blocks: HighlightBlock[]): number {
  let streak = 0
  for (let i = 0; i < 30; i++) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const start = new Date(d); start.setHours(0, 0, 0, 0)
    const end = new Date(d); end.setHours(23, 59, 59, 999)
    const has = blocks.some(b => {
      const t = new Date(b.createdAt || Date.now()).getTime()
      return t >= start.getTime() && t <= end.getTime()
    })
    if (has) streak++
    else if (i > 0) break
  }
  return streak
}

const Bar: React.FC<{ value: number; color: string }> = ({ value, color }) => (
  <span style={{
    display: 'block', height: 6, borderRadius: 3, marginTop: 5,
    background: 'var(--hb-rococo-info-bg)', overflow: 'hidden',
  }}>
    <span style={{
      display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, value))}%`,
      background: color, borderRadius: 3, transition: 'width .3s ease',
    }} />
  </span>
)

interface MetricRowProps {
  icon: string
  label: string
  value: string
  barValue: number
  barColor: string
  hint: string
  onClick: () => void
}

const MetricRow: React.FC<MetricRowProps> = ({ icon, label, value, barValue, barColor, hint, onClick }) => (
  <div
    className="hb-rococo-row"
    role="button"
    tabIndex={0}
    title={hint}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}
    style={{ alignItems: 'flex-start' }}
  >
    <span className="hb-rococo-row-icon" style={{ marginTop: 1 }}>{icon}</span>
    <span className="hb-rococo-row-main">
      <span className="hb-rococo-row-title">{label}</span>
      <span className="hb-rococo-row-sub">{hint}</span>
      <Bar value={barValue} color={barColor} />
    </span>
    <span className="hb-rococo-row-num">{value}</span>
    <span className="hb-rococo-row-chev">›</span>
  </div>
)

export const TownDataPanel: React.FC<TownDataPanelProps> = ({ blocks, cache, onOpenRoster, onShowRatingStats }) => {
  const todayStat = useMemo(() => {
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    const yStart = new Date(todayStart); yStart.setDate(yStart.getDate() - 1)
    const todayCount = blocks.filter(b => new Date(b.createdAt || Date.now()).getTime() >= todayStart.getTime()).length
    const yCount = blocks.filter(b => {
      const t = new Date(b.createdAt || 0).getTime()
      return t >= yStart.getTime() && t < todayStart.getTime()
    }).length
    const today = new Date().toISOString().split('T')[0]
    const yKey = new Date(Date.now() - DAY).toISOString().split('T')[0]
    const snaps = cache.dailySnapshots || []
    const todayScore = snaps.find(s => s.date === today)?.healthScore ?? cache.overallHealth
    const yScore = snaps.find(s => s.date === yKey)?.healthScore
    return {
      todayCount,
      countDiff: todayCount - yCount,
      todayScore,
      scoreDiff: yScore !== undefined ? todayScore - yScore : undefined,
      streak: calcStreak(blocks),
    }
  }, [blocks, cache.dailySnapshots, cache.overallHealth])

  const rated = cache.ratedCount || 0
  const unrated = cache.unratedCount || 0

  const wish = (() => {
    const distressed = cache.distressedResidentsCount || 0
    if (distressed > 0) return `🤝 当前有 ${distressed} 位居民需要帮助，去看看他们吧`
    if (todayStat.todayCount >= 3) return `🎉 今天新增了 ${todayStat.todayCount} 位居民，小镇越来越热闹了`
    if (cache.overallHealth >= 80) return `💖 小镇心情值 ${cache.overallHealth} 分，居民们状态很好`
    if (cache.overallHealth < 50) return `💙 小镇心情值 ${cache.overallHealth} 分，建议多更新内容提升活力`
    if (cache.excellentCount >= 3) return `👑 已有 ${cache.excellentCount} 位优质居民，小镇人才济济`
    return `📊 小镇共 ${blocks.length} 位居民，平均心情值 ${cache.overallHealth} 分，平稳运行中`
  })()

  return (
    <div style={{ marginBottom: 20 }}>
      <h3 className="hb-rococo-section-title">
        <span className="ico">📊</span>
        <span className="txt">镇务数据</span>
        <span className="hint">点任意一行看细节</span>
      </h3>

      {/* 一行数字：替代原来 4 张彩色瓦片 */}
      <div className="hb-rococo-panel" style={{ padding: '10px 14px', marginBottom: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 12, color: 'var(--hb-rococo-plum-ink)' }}>
          <span title="今天新建的居民">
            今日新增 <b style={{ fontSize: 15 }}>{todayStat.todayCount}</b>
            {todayStat.countDiff !== 0 && (
              <span style={{ marginLeft: 4, fontSize: 11, color: todayStat.countDiff > 0 ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-danger)' }}>
                {todayStat.countDiff > 0 ? `↑${todayStat.countDiff}` : `↓${Math.abs(todayStat.countDiff)}`}
              </span>
            )}
          </span>
          <span title="今天的小镇综合心情值">
            今日心情 <b style={{ fontSize: 15 }}>{todayStat.todayScore}</b>
            {todayStat.scoreDiff !== undefined && todayStat.scoreDiff !== 0 && (
              <span style={{ marginLeft: 4, fontSize: 11, color: todayStat.scoreDiff > 0 ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-danger)' }}>
                {todayStat.scoreDiff > 0 ? `↑${todayStat.scoreDiff}` : `↓${Math.abs(todayStat.scoreDiff)}`}
              </span>
            )}
          </span>
          <span title="连续有新建居民的天数">连续活跃 <b style={{ fontSize: 15 }}>{todayStat.streak}</b> 天</span>
          <span title="小镇建立至今">小镇 <b style={{ fontSize: 15 }}>{cache.townAge}</b> 天</span>
        </div>
      </div>

      {/* 4 行指标 */}
      <div className="hb-rococo-list">
        <MetricRow
          icon="🧩" label="完整度" value={`${cache.completeness}`}
          barValue={cache.completeness} barColor="var(--hb-rococo-ok)"
          hint="主题 / 标签 / 标题齐全的比例 · 点击看缺哪块"
          onClick={() => onOpenRoster('完整度低')}
        />
        <MetricRow
          icon="🕒" label="更新度" value={`${cache.updateScore}`}
          barValue={cache.updateScore} barColor="var(--hb-rococo-warn)"
          hint="最近还在被修改的比例 · 点击看很久没动的居民"
          onClick={() => onOpenRoster('更新少')}
        />
        <MetricRow
          icon="🏷️" label="标签覆盖" value={`${cache.tagCoverage}%`}
          barValue={cache.tagCoverage} barColor="var(--hb-rococo-matte-gold)"
          hint="至少有一个标签的居民占比 · 点击看没标签的居民"
          onClick={() => onOpenRoster('无标签')}
        />
        <MetricRow
          icon="⭐" label="平均评分" value={`${cache.ratingAvg}★`}
          barValue={(cache.ratingAvg / 3) * 100} barColor="var(--hb-rococo-plum-ink)"
          hint={`${rated} 位已评分 · ${unrated} 位未评分 · 点击看评分分布`}
          onClick={onShowRatingStats}
        />
      </div>

      {/* 今日寄语 */}
      <div style={{
        marginTop: 10, padding: '10px 12px',
        borderRadius: 12, borderLeft: '3px solid var(--hb-rococo-matte-gold)',
        background: 'var(--hb-rococo-info-bg)',
        fontSize: 12, color: 'var(--hb-rococo-plum-ink)', fontStyle: 'italic', lineHeight: 1.6,
      }}>💬 {wish}</div>
    </div>
  )
}
