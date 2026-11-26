import React, { useMemo, useState } from 'react'
import type { CommunityData } from '../types'
import type { HighlightBlock } from '../../../../types.ts'
import { buildCommunityArchive, timeAgo } from '../utils/communityArchive'
import { getDominantDomain } from '../utils/tags'

/**
 * 📁 社区档案（2026-11-10）：常驻在社区页，不是点开才在的弹窗。
 *
 * 「常驻」= 始终在页面上；「可回看」= 任意切换社区 + 最近看过快速返回 + 近 12 月时间轴 + 最近动静。
 * 「不导出」= 用户明确不要导出按钮（社区详情弹窗里原有的名册导出保持不动，两者互不干扰）。
 *
 * 不新增任何统计口径：概况直接读 CommunityData 既有字段，时间轴 / 里程碑 / 动静全部由
 * utils/communityArchive 从块自带时间戳现算，零持久化、零每日快照。
 * 社区选择状态只留在组件内（会话级），不写 settings —— 关掉视图重开回到最大社区，符合「不做持久化」。
 */
interface Props {
  communities: CommunityData[]
  onOpenResident: (block: HighlightBlock) => void
}

/** 常显的社区 chip 数，其余收进 ⋯ */
const QUICK = 6

/** 用 div[role=button]：Obsidian 给原生 button 写死 30px，会把 40px 触摸目标压成竖条 */
const Chip: React.FC<{
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}> = ({ active, onClick, children }) => (
  <div
    className={`hb-arc-chip ${active ? 'is-active' : ''}`}
    role="button"
    tabIndex={0}
    aria-pressed={active}
    onClick={onClick}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}
  >{children}</div>
)

const DistBar: React.FC<{ label: string; value: number; max: number; suffix: string }> = ({ label, value, max, suffix }) => (
  <div className="hb-arc-dist-row">
    <span className="hb-arc-dist-label">{label}</span>
    <div className="hb-arc-dist-track">
      <div className="hb-arc-dist-fill" style={{ width: `${max > 0 ? Math.min(100, value / max * 100) : 0}%` }} />
    </div>
    <span className="hb-arc-dist-num">{value}{suffix}</span>
  </div>
)

const ArchiveBars: React.FC<{ values: number[]; labels: string[] }> = ({ values, labels }) => {
  const max = Math.max(...values, 1)
  return (
    <div className="hb-arc-bars" role="img" aria-label={labels.map((l, i) => `${l} 新增 ${values[i]} 位`).join('、')}>
      {values.map((v, i) => (
        <div key={i} className="hb-arc-bar-col" title={`${labels[i]}：新增 ${v} 位`}>
          <div className="hb-arc-bar-track">
            <div className="hb-arc-bar-fill" style={{ height: v > 0 ? `${Math.max(10, v / max * 100)}%` : 0 }} />
          </div>
          <div className="hb-arc-bar-label">{labels[i]}</div>
        </div>
      ))}
    </div>
  )
}

export const CommunityArchivePanel: React.FC<Props> = ({ communities, onOpenResident }) => {
  const sorted = useMemo(
    () => [...communities].sort((a, b) => b.population - a.population || a.name.localeCompare(b.name)),
    [communities],
  )
  const [activeName, setActiveName] = useState<string | null>(null)
  const [recentNames, setRecentNames] = useState<string[]>([])

  const active = sorted.find(c => c.name === activeName) || sorted[0]
  const archive = useMemo(() => active ? buildCommunityArchive(active) : null, [active])
  const dominant = useMemo(() => active ? getDominantDomain(active.blocks || []) : null, [active])

  if (!active || !archive) {
    return (
      <div className="hb-rococo-panel" style={{ marginBottom: 20, padding: '18px 16px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>📁 还没有社区档案</div>
        <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)', lineHeight: 1.6 }}>
          给高亮块归入社区后，这里会常驻一份可回看的档案。
        </div>
      </div>
    )
  }

  const select = (name: string) => {
    setActiveName(name)
    setRecentNames(prev => [name, ...prev.filter(n => n !== name)].slice(0, 3))
  }
  const otherNames = sorted.slice(QUICK).map(c => c.name)
  const recentToShow = recentNames.filter(n => n !== active.name && sorted.some(c => c.name === n))
  const pop = Math.max(active.population, 1)
  const bars = [
    { label: '优秀居民', value: active.excellentCount, suffix: ' 位' },
    { label: '老龄化', value: active.agingCount, suffix: ' 位' },
    { label: '无标签', value: active.noTagCount, suffix: ' 位' },
    { label: '从未更新', value: active.neverUpdatedCount, suffix: ' 位' },
  ]

  return (
    <div style={{ marginBottom: 20 }}>
      <h3 className="hb-rococo-section-title">
        <span className="ico">📁</span>
        <span className="txt">社区档案</span>
        <span className="hint">常驻 · 可回看 · 不导出</span>
      </h3>

      {/* 切换社区：常显最大的 6 个，其余进 ⋯ */}
      <div className="hb-arc-switch">
        {sorted.slice(0, QUICK).map(c => (
          <Chip key={c.name} active={c.name === active.name} onClick={() => select(c.name)}>
            {c.name} <span className="hb-arc-chip-num">{c.population}</span>
          </Chip>
        ))}
        {otherNames.length > 0 && (
          <details className="hb-arc-more">
            <summary>⋯ 其他 {otherNames.length} 个</summary>
            <div className="hb-arc-more-list">
              {otherNames.map(n => <Chip key={n} onClick={() => select(n)}>{n}</Chip>)}
            </div>
          </details>
        )}
      </div>

      {recentToShow.length > 0 && (
        <div className="hb-arc-recent">
          <span>最近看过</span>
          {recentToShow.map(n => (
            <Chip key={n} onClick={() => select(n)}>↩ {n}</Chip>
          ))}
        </div>
      )}

      {/* 卡 1：概况 —— 全部读 CommunityData 既有字段 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-arc-head">
          <span className="hb-arc-name">🏘️ {active.name}</span>
          <span className="hb-arc-sub">共 {active.population} 位居民</span>
        </div>
        <div className="hb-arc-nums">
          <span>平均心情 <b>{active.avgHealth}</b></span>
          <span>平均字数 <b>{active.avgWordCount}</b></span>
          <span>完整度 <b>{active.completeness}%</b></span>
          <span>平均镇龄 <b>{active.avgAge} 天</b></span>
        </div>
        {active.message && <div className="hb-arc-quote">「{active.message}」</div>}
        {dominant && (
          <div className="hb-arc-dominant">最常涉猎 {dominant.emoji} {dominant.name} · {dominant.count} 位</div>
        )}
        <div className="hb-rococo-row-label" style={{ marginTop: 10 }}>居民构成</div>
        {bars.map(b => <DistBar key={b.label} label={b.label} value={b.value} max={pop} suffix={b.suffix} />)}
      </div>

      {/* 卡 2：时间轴 + 里程碑 —— 回看这个社区怎么长起来的 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-rococo-row-label">近 {archive.labels.length} 个月 · 每月新增居民</div>
        {archive.hasTimeline
          ? <ArchiveBars values={archive.monthlyNew} labels={archive.labels} />
          : <div className="hb-arc-empty">这个社区的居民没有可用的创建时间，画不出时间轴。</div>}
        <div className="hb-arc-milestones">
          {archive.milestones.map(m => (
            <div key={m.label} className="hb-arc-milestone">
              <div className="hb-arc-m-label">{m.label}</div>
              <div className="hb-arc-m-value">{m.value}</div>
              <div className="hb-arc-m-detail" title={m.detail}>{m.detail}</div>
            </div>
          ))}
        </div>
        <div className="hb-arc-note">按块自带的创建时间现算，不存历史快照；补标签 / 改评分不会改写开镇日。</div>
      </div>

      {/* 卡 3：最近动静 —— 点一行回看那位居民 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-rococo-row-label">最近动静 · 点一行回看这位居民</div>
        {archive.recent.length === 0 ? (
          <div className="hb-arc-empty">还没有居民动过。</div>
        ) : (
          <div className="hb-rococo-list">
            {archive.recent.map((r, i) => {
              const title = (r.block.title || (r.block.content || '').slice(0, 14) || '未命名居民').trim()
              return (
                <div
                  key={(r.block.id || 'x') + i}
                  className="hb-rococo-link-row"
                  role="button"
                  tabIndex={0}
                  title={title}
                  onClick={() => onOpenResident(r.block)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenResident(r.block) } }}
                >
                  <span>{r.kind === '新建' ? '🌱' : '✏️'}</span>
                  <span className="hb-arc-r-title">{title}</span>
                  <span className="hb-arc-r-time">{timeAgo(r.at, Date.now())}</span>
                  <span>↗</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default CommunityArchivePanel
