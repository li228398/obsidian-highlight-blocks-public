import React, { useMemo, useState } from 'react'
import { RococoMedallion, RococoRibbon, RococoWreath } from './RococoCard'
import { ConceptTip } from '../../../../components/ConceptTip.tsx'
import { townMetaphors } from '../../../../components/MetaphorDict.ts'
import { ActivityStream } from './ActivityStream'
import { ResidentCard } from './ResidentCard'
import { hasCompletenessDefect } from '../generators'
import { TIME } from '../../../../constants.ts'
import { getResidentMessage } from '../messageUtils'
import { getDominantDomain } from '../utils/tags.ts'
import { applyResidentFilters } from '../utils/residentFilters'
import { isExcellentResident, isDistressedResident } from '../utils/residentClassify'
import type { ColorPalette } from '../utils/macaron.ts'
import type { CommunityData, HealthMetrics, ResidentVariant } from '../types'
import type { HighlightBlock } from '../../../../types.ts'

type CommunityFilter = '全部' | '老龄化' | '字数偏多' | '字数偏少' | '完整度低' | '更新少' | '未评分' | '有标签' | '无标签' | '正文字数为0'

interface Props {
  community: CommunityData
  colors: ColorPalette
  isMobile: boolean
  referenceCounts: Map<string, number>
  getMetrics: (block: HighlightBlock) => HealthMetrics
  onClose: () => void
  onViewResident: (block: HighlightBlock) => void
  onViewResidentActivity: (block: HighlightBlock) => void
  onEditBlock: (id: string) => void
  communityFilter: CommunityFilter
  setCommunityFilter: (v: CommunityFilter) => void
  communitySearch: string
  setCommunitySearch: (v: string) => void
  communityTagFilter: string | null
  setCommunityTagFilter: (v: string | null) => void
  communityPage: number
  setCommunityPage: (v: number) => void
}

const PER_PAGE = 20

const moodOf = (score: number) => score >= 80 ? '😊' : score >= 60 ? '🙂' : score >= 40 ? '😐' : '😔'

/**
 * 「社区详情」弹窗。抽自 index.tsx（阶段 C3，约 540 行）。
 * 纯物理归位，行为/视觉 100% 不变。
 * - 专属 state `rosterCopied` / `residentGroupBy` 内聚进组件（仅本弹窗使用）。
 * - 四组筛选 state（communityFilter/Search/TagFilter/Page）仍由 index.tsx 持有并经 props 传入，
 *   因为 useResidentActions.handleOpenCommunity 打开弹窗时需要重置它们。
 */
export const CommunityDetailModal: React.FC<Props> = (props) => {
  const {
    community, colors, isMobile, referenceCounts, getMetrics,
    onClose, onViewResident, onViewResidentActivity, onEditBlock,
    communityFilter, setCommunityFilter, communitySearch, setCommunitySearch,
    communityTagFilter, setCommunityTagFilter, communityPage, setCommunityPage,
  } = props

  const [rosterCopied, setRosterCopied] = useState(false)
  const [residentGroupBy, setResidentGroupBy] = useState<'none' | 'role'>('none')

  const blocks = community.blocks || []

  const handleExportRoster = () => {
    const lines = [
      '# 社区名册 · ' + community.name,
      '居民人数：' + community.population + '　平均心情：' + community.avgHealth,
      '导出时间：' + new Date().toLocaleString('zh-CN'),
      '',
      ...blocks.map((b, i) => {
        const m = getMetrics(b)
        const cat = isExcellentResident(b, m) ? '优秀' : isDistressedResident(b, m) ? '待助' : '普通'
        const tags = (b.tags || []).join('、') || '—'
        return String(i + 1).padStart(2, '0') + '. ' + (b.title || '(无标题)') + ' ｜ ' + cat + ' ｜ 心情' + m.healthScore + ' ｜ 标签：' + tags
      })
    ]
    const text = lines.join('\n')
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => { setRosterCopied(true); setTimeout(() => setRosterCopied(false), 2200) }).catch(() => {})
    }
  }

  // 居民筛选 + 标签筛选 + 搜索：统一走 residentFilters（S0），不再各写一套阈值
  const filteredBlocks = applyResidentFilters({
    items: blocks,
    getBlock: (b: HighlightBlock) => b,
    getMetrics,
    filter: communityFilter,
    search: communitySearch,
    tagFilter: communityTagFilter,
  })

  const totalPages = Math.max(1, Math.ceil(filteredBlocks.length / PER_PAGE))
  const pagedBlocks = filteredBlocks.slice((communityPage - 1) * PER_PAGE, communityPage * PER_PAGE)

  // 收集所有标签
  const allTags = [...new Set(blocks.flatMap(b => b.tags || []))]

  // 计算统计
  // 2026-11-09 S3：原来用 filteredBlocks 算「近 7 天新增」，一换筛选数字就变（筛「未评分」后只剩未评分里的新增），
  // 应该是这个社区的整体新增，与当前筛选无关。同时原变量名 todayCount + 文案「本月新增」和实际口径（7 天）都不符。
  const recentWeekCount = blocks.filter(b => {
    const age = Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY)
    return age < 7
  }).length

  // 社区门口的三位「代表」：优先待助（需要被看见），其次优质（值得认识），不足再按心情值补
  const representatives = useMemo(() => {
    const scored = blocks.map(b => ({ block: b, metrics: getMetrics(b) }))
    const distressed = scored.filter(x => isDistressedResident(x.block, x.metrics))
    const excellent = scored.filter(x => isExcellentResident(x.block, x.metrics))
    const rest = scored
      .filter(x => !isDistressedResident(x.block, x.metrics) && !isExcellentResident(x.block, x.metrics))
      .sort((a, b) => b.metrics.healthScore - a.metrics.healthScore)
    return [
      ...distressed.slice(0, 2).map(x => ({ ...x, badge: '🤝' })),
      ...excellent.slice(0, 2).map(x => ({ ...x, badge: '👑' })),
      ...rest.map(x => ({ ...x, badge: '' })),
    ].slice(0, 3)
  }, [blocks, getMetrics])


  // 社区脉搏（2026-11-09）：让这一页看起来「有人住」，而不是一串列表项。
  // 只用已有字段（lastModifiedAt / updatedAt / createdAt），不新增数据结构。
  const pulse = useMemo(() => {
    const now = Date.now(); const DAY = TIME.MS_PER_DAY
    const items = blocks
      .map(b => ({ block: b, ts: b.lastModifiedAt || b.updatedAt || b.createdAt || 0 }))
      .sort((a, b) => b.ts - a.ts)
    const agoText = (ts: number) => {
      if (!ts) return '很久以前'
      const diff = now - ts
      if (diff < 3600000) return Math.max(1, Math.floor(diff / 60000)) + ' 分钟前'
      if (diff < DAY) return Math.floor(diff / 3600000) + ' 小时前'
      const d = Math.floor(diff / DAY)
      if (d < 30) return d + ' 天前'
      return Math.floor(d / 30) + ' 个月前'
    }
    const todayCount = items.filter(x => now - x.ts < DAY).length
    const weekCount = items.filter(x => now - x.ts < 7 * DAY).length
    const recent = items.slice(0, 3).map(x => ({ block: x.block, ago: agoText(x.ts) }))
    const latestAgo = items.length ? agoText(items[0].ts) : '还没有人住进来'
    const latestName = items.length ? (items[0].block.title || '一位居民') : ''
    const line = items.length === 0
      ? '这里还没有居民。'
      : todayCount === 0
        ? '今天这栋楼还没亮灯，上一次有人来是 ' + latestAgo + '，' + latestName + ' 家还留着灯。'
        : todayCount + ' 位邻居今天动过手上的活，「' + community.name + '」还在呼吸。'
    return { todayCount, weekCount, latestAgo, recent, line }
  }, [blocks, community.name])
  return (
    <div className="hb-modal-backdrop" onClick={onClose}>
      <div className="hb-modal-content hb-community-detail-modal" onClick={e => e.stopPropagation()}
        style={{ display: 'flex', flexDirection: 'column', overflowY: 'auto', maxHeight: '90vh' }}>
        {/* 头部 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexShrink: 0 }}>
          <button onClick={onClose} style={{ fontSize: '14px', color: colors.textMuted, cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>← 返回小镇</button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
            <RococoMedallion size={44} color="var(--hb-rococo-matte-gold)">{community.name.slice(0, 1)}</RococoMedallion>
            <RococoRibbon>{community.name}</RococoRibbon>
          </div>
          <button onClick={handleExportRoster} className="hb-rococo-btn" style={{ flexShrink: 0 }}>
            {rosterCopied ? '✅ 已复制' : '📋 导出名册'}
          </button>
        </div>

        {/* 批次3：社区门口 —— 先看人，再看数字 */}
        <div style={{ marginBottom: '16px', padding: '14px', background: 'var(--background-secondary)', borderRadius: '16px', borderLeft: '3px solid var(--hb-rococo-matte-gold)' }}>
          <div style={{ fontSize: '13px', lineHeight: 1.6, marginBottom: '10px' }}>{community.message ? '"' + community.message + '"' : '今天这个社区很安静，邻居们都在忙自己的事。'}</div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px', alignItems: 'center' }}>
            {representatives.map(({ block: b, badge }, i) => (
              <span key={b.id || i} style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {badge ? badge + ' ' : ''}{b.title || (b.content || '').slice(0, 10) || '一位居民'}
              </span>
            ))}
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>共 {blocks.length || community.population} 位邻居</span>
          </div>
          <button className='hb-rococo-primary' onClick={() => document.getElementById('cd-roster')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} style={{ height: 'auto', minHeight: 40, padding: '6px 14px', fontSize: '12px', borderRadius: '12px', cursor: 'pointer' }}>挨家看看 →</button>
        </div>

        {/* 社区脉搏：一行「活着的证据」+ 最近 3 条动静，点一行就进那位居民的档案 */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, marginBottom: 8 }}>
            <span style={{ color: pulse.todayCount > 0 ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-info)', fontWeight: 600 }}>
              {pulse.todayCount > 0 ? '🟢' : '🌙'} 今天 {pulse.todayCount} 位邻居动过
            </span>
            <span style={{ color: 'var(--text-muted)' }}>· 近 7 天 {pulse.weekCount} 位 · 最近一次 {pulse.latestAgo}</span>
          </div>
          <div className="hb-rococo-list">
            {pulse.recent.map(({ block: b, ago }) => (
              <div
                key={b.id || b.title}
                className="hb-rococo-row"
                role="button"
                tabIndex={0}
                title={b.title}
                onClick={() => onViewResident(b)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onViewResident(b) } }}
              >
                <span className="hb-rococo-row-icon">{moodOf(getMetrics(b).healthScore)}</span>
                <span className="hb-rococo-row-main">
                  <span className="hb-rococo-row-title">{b.title || '一位居民'}</span>
                  <span className="hb-rococo-row-sub">{ago} · {b.theme || '无社区'} · 心情 {getMetrics(b).healthScore}</span>
                </span>
                <span className="hb-rococo-row-chev">›</span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic', marginTop: 6 }}>{pulse.line}</div>
        </div>

        <details style={{ marginBottom: '16px' }}>
          <summary style={{ minHeight: 40, display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: '12px', color: 'var(--text-muted)' }}>⋯ 社区台账（概况 / 动态 / 里程碑）</summary>
        {/* 社区概况 */}
        <div style={{
          padding: '0',
          backgroundImage: 'var(--hb-rococo-glow), var(--hb-rococo-paper-grad)',
          backgroundSize: 'cover',
          backgroundRepeat: 'no-repeat',
          borderRadius: '12px',
          marginBottom: '12px',
          flexShrink: 0,
          boxShadow: '0 4px 16px rgba(139,115,85,0.14), 0 1px 3px rgba(0,0,0,0.04)',
          overflow: 'hidden',
          border: '1px solid var(--hb-rococo-border)'
        }}>
          <div style={{ height: '4px', background: 'linear-gradient(90deg, var(--hb-rococo-border-fine) 0%, var(--hb-rococo-matte-gold) 50%, var(--hb-rococo-border-fine) 100%)' }}></div>
          <div style={{ padding: '14px 16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ fontSize: '20px' }}>📊</div>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>社区概况</div>
                  <div style={{ fontSize: '10px', color: colors.textMuted }}>Community Overview</div>
                </div>
              </div>
              <ConceptTip item={townMetaphors.items.find(item => item.key === 'community')!} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '12px' }}>
              <div style={{
                padding: '10px 12px',
                background: 'var(--hb-rococo-info-bg)',
                borderRadius: '8px',
                border: '1px solid var(--hb-rococo-border-fine)'
              }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--hb-rococo-info)' }}>{community.population}</div>
                <div style={{ fontSize: '11px', color: colors.textMuted }}>🏠 居民人数</div>
              </div>
              <div style={{
                padding: '10px 12px',
                background: 'var(--hb-rococo-ok-bg)',
                borderRadius: '8px',
                border: '1px solid var(--hb-rococo-border-fine)'
              }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--hb-rococo-ok)' }}>{community.avgHealth}</div>
                <div style={{ fontSize: '11px', color: colors.textMuted }}>💖 平均心情值</div>
              </div>
              {recentWeekCount > 0 && (
                <div style={{
                  padding: '10px 12px',
                  background: 'var(--hb-rococo-ok-bg)',
                  borderRadius: '8px',
                  border: '1px solid var(--hb-rococo-border-fine)'
                }}>
                  <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--hb-rococo-ok)' }}>+{recentWeekCount}</div>
                  <div style={{ fontSize: '11px', color: colors.textMuted }}>🍼 近 7 天新增</div>
                </div>
              )}
              {community.excellentCount > 0 && (
                <div style={{
                  padding: '10px 12px',
                  background: 'var(--hb-rococo-ok-bg)',
                  borderRadius: '8px',
                  border: '1px solid var(--hb-rococo-border-fine)'
                }}>
                  <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--hb-rococo-ok)' }}>{community.excellentCount}</div>
                  <div style={{ fontSize: '11px', color: colors.textMuted }}>👑 优质居民</div>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              {community.agingCount > 0 && (
                <span style={{
                  padding: '3px 8px',
                  fontSize: '10px',
                  background: 'var(--hb-rococo-danger-bg)',
                  borderRadius: '10px',
                  color: 'var(--hb-rococo-danger)'
                }}>👴 老龄化 {community.agingCount}人</span>
              )}
              {community.fatCount > 0 && (
                <span style={{
                  padding: '3px 8px',
                  fontSize: '10px',
                  background: 'var(--hb-rococo-warn-bg)',
                  borderRadius: '10px',
                  color: 'var(--hb-rococo-warn)'
                }}>📏 字数偏多 {community.fatCount}人</span>
              )}
              <span style={{
                padding: '3px 8px',
                fontSize: '10px',
                background: 'var(--hb-rococo-ok-bg)',
                borderRadius: '10px',
                color: 'var(--hb-rococo-ok)'
              }}>📝 活跃 {community.population - community.neverUpdatedCount}人</span>
            </div>
            <div style={{
              padding: '10px 12px',
              background: 'var(--hb-rococo-info-bg)',
              borderRadius: '8px',
              borderLeft: '3px solid var(--hb-rococo-matte-gold)'
            }}>
              <div style={{ fontSize: '11px', color: colors.textMuted, fontStyle: 'italic', lineHeight: '1.5' }}>
                "{community.message}"
              </div>
            </div>
          </div>
        </div>

        {/* 社区动态墙 */}
        <ActivityStream
          blocks={blocks}
          onViewResident={(block: HighlightBlock) => onViewResidentActivity(block)}
          textMuted={colors.textMuted}
          communityName={community.name}
        />

        {/* 社区目标与里程碑 */}
        {(() => {
          const milestones = [
            {
              id: 'pop5', icon: '🏠', name: '初具规模', desc: '居民达5人',
              current: community.population, target: 5, color: 'var(--text-muted)'
            },
            {
              id: 'pop10', icon: '🏘️', name: '繁荣社区', desc: '居民达10人',
              current: community.population, target: 10, color: 'var(--hb-rococo-matte-gold)'
            },
            {
              id: 'health70', icon: '💖', name: '心情舒畅', desc: '平均心情值达70',
              current: community.avgHealth, target: 70, color: 'var(--hb-rococo-matte-gold)'
            },
            {
              id: 'health80', icon: '✨', name: '幸福社区', desc: '平均心情值达80',
              current: community.avgHealth, target: 80, color: 'var(--hb-rococo-matte-gold)'
            },
            {
              id: 'excel3', icon: '👑', name: '精英荟萃', desc: '优质居民达3人',
              current: community.excellentCount, target: 3, color: 'var(--hb-rococo-matte-gold)'
            },
            {
              id: 'active', icon: '🔥', name: '活力四射', desc: '活跃居民占比80%',
              current: community.population > 0 ? Math.round(((community.population - community.neverUpdatedCount) / community.population) * 100) : 0, target: 80, color: 'var(--hb-rococo-warn)'
            },
          ]
          const unlockedCount = milestones.filter(m => m.current >= m.target).length
          const nextMilestone = milestones.find(m => m.current < m.target)
          const communityDominant = getDominantDomain(blocks)

          return (
            <div style={{ marginBottom: '12px', flexShrink: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', paddingBottom: '6px', borderBottom: '1px solid var(--hb-rococo-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '14px' }}>🎯</span>
                  <RococoRibbon>目标与里程碑</RococoRibbon>
                </div>
                <span style={{ fontSize: '11px', color: colors.textMuted }}>{unlockedCount}/{milestones.length} 已达成</span>
              </div>

              {nextMilestone && (
                <div style={{
                  padding: '10px 12px',
                  background: `linear-gradient(145deg, ${nextMilestone.color}15 0%, ${nextMilestone.color}08 100%)`,
                  borderRadius: '8px',
                  border: `1px solid ${nextMilestone.color}30`,
                  marginBottom: '10px'
                }}>
                  <div style={{ fontSize: '12px', color: nextMilestone.color, fontWeight: 600, marginBottom: '4px' }}>
                    {nextMilestone.icon} 当前目标：{nextMilestone.name}
                  </div>
                  <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '6px' }}>
                    {nextMilestone.desc}（当前 {nextMilestone.current}/{nextMilestone.target}）
                  </div>
                  <div style={{ height: '6px', background: `${nextMilestone.color}20`, borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%',
                      width: `${Math.min(100, (nextMilestone.current / nextMilestone.target) * 100)}%`,
                      background: nextMilestone.color,
                      borderRadius: '3px',
                      transition: 'width 0.3s ease'
                    }}></div>
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {milestones.map(m => {
                  const unlocked = m.current >= m.target
                  return (
                    <div key={m.id} style={{
                      padding: '8px 10px',
                      background: unlocked
                        ? `linear-gradient(145deg, ${m.color}12 0%, ${m.color}05 100%)`
                        : 'var(--hb-rococo-cream)',
                      borderRadius: '6px',
                      border: `1px solid ${unlocked ? m.color + '30' : 'var(--hb-rococo-border-fine)'}`,
                      textAlign: 'center',
                      opacity: unlocked ? 1 : 0.6,
                      transition: 'all 0.2s'
                    }}>
                      <div style={{ fontSize: '16px', marginBottom: '2px' }}>{unlocked ? m.icon : '🔒'}</div>
                      <div style={{ fontSize: '10px', fontWeight: 600, color: unlocked ? m.color : colors.textMuted }}>{m.name}</div>
                      <div style={{ fontSize: '9px', color: colors.textMuted, marginTop: '1px' }}>
                        {m.current}/{m.target}
                      </div>
                    </div>
                  )
                })}
              </div>
              {/* 达成寄语：花环高亮，已全达成则庆祝，否则给予期许 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px', padding: '8px 10px', background: 'rgba(201,168,108,0.1)', borderRadius: '8px', border: '1px dashed var(--hb-rococo-border, #c9a86c)' }}>
                <RococoWreath size={32}>{unlockedCount >= milestones.length ? '🌟' : '🌱'}</RococoWreath>
                <span style={{ fontSize: '11px', color: 'var(--hb-rococo-plum-ink)', fontStyle: 'italic' }}>
                  {unlockedCount >= milestones.length
                    ? `「${community.name}」已点亮全部 ${milestones.length} 座里程碑，愿这份圆满长留心间。`
                    : `已达成 ${unlockedCount}/${milestones.length} 座里程碑，小镇居民最爱「${communityDominant ? communityDominant.name : '知识'}」，这块心田我们陪你一起耕耘。`}
                </span>
              </div>
            </div>
          )
        })()}
        </details>

        {/* 居民筛选 + 标签筛选 + 搜索 */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap', flexShrink: 0 }}>
          {(['全部', '老龄化', '字数偏多', '字数偏少', '完整度低', '更新少', '未评分', '有标签', '无标签', '正文字数为0'] as const).map(f => (
            <button key={f} onClick={() => { setCommunityFilter(f); setCommunityPage(1) }}
              style={{
                padding: isMobile ? '9px 14px' : '5px 12px',
                fontSize: isMobile ? '13px' : '11px',
                background: communityFilter === f
                  ? 'var(--hb-rococo-ok-bg)'
                  : 'var(--hb-rococo-cream)',
                color: communityFilter === f ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-plum-ink)',
                border: `1px solid ${communityFilter === f ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-border)'}`,
                borderRadius: '20px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                boxShadow: communityFilter === f
                  ? '0 2px 8px rgba(184,150,90,0.2)'
                  : '0 1px 3px rgba(0,0,0,0.04)'
              }}>
              {f}
            </button>
          ))}
        </div>
        <details style={{ marginBottom: '12px' }}>
          <summary style={{ minHeight: 40, display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: '11px', color: 'var(--text-muted)' }}>⋯ 按标签筛选</summary>
        <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap', flexShrink: 0, alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: colors.textMuted }}>🏷️</span>
          {allTags.slice(0, 8).map(tag => (
            <button key={tag} onClick={() => { setCommunityTagFilter(communityTagFilter === tag ? null : tag); setCommunityPage(1) }}
              style={{
                padding: isMobile ? '8px 12px' : '3px 10px',
                fontSize: isMobile ? '13px' : '11px',
                background: communityTagFilter === tag
                  ? 'var(--hb-rococo-info-bg)'
                  : 'var(--hb-rococo-cream)',
                color: communityTagFilter === tag ? 'var(--hb-rococo-info)' : 'var(--hb-rococo-plum-ink)',
                border: `1px solid ${communityTagFilter === tag ? 'var(--hb-rococo-info)' : 'var(--hb-rococo-border)'}`,
                borderRadius: '12px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                boxShadow: communityTagFilter === tag
                  ? '0 2px 8px rgba(37, 99, 235, 0.2)'
                  : '0 1px 3px rgba(0,0,0,0.04)'
              }}>
              #{tag}
            </button>
          ))}
        </div>
        </details>
        <input value={communitySearch} onChange={e => { setCommunitySearch(e.target.value); setCommunityPage(1) }}
          placeholder="🔎 搜索居民..."
          style={{
            padding: '8px 14px',
            fontSize: '12px',
            background: 'var(--hb-rococo-cream)',
            border: '1px solid var(--hb-rococo-border)',
            borderRadius: '10px',
            color: 'var(--hb-rococo-plum-ink)',
            outline: 'none',
            marginBottom: '10px',
            flexShrink: 0,
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            transition: 'all 0.2s ease'
          }}
          onFocus={(e) => {
            (e.target as HTMLInputElement).style.borderColor = 'var(--hb-rococo-matte-gold)';
            (e.target as HTMLInputElement).style.boxShadow = '0 0 0 2px rgba(201,168,108,0.18), 0 2px 8px rgba(0,0,0,0.08)';
          }}
          onBlur={(e) => {
            (e.target as HTMLInputElement).style.borderColor = 'var(--hb-rococo-border)';
            (e.target as HTMLInputElement).style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)';
          }}
        />

        {/* 居民列表 */}
        <div id='cd-roster' className='hb-jump-anchor' />
        <div style={{ flexShrink: 0, maxHeight: '50vh', overflowY: 'auto', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <div style={{ fontSize: '11px', color: colors.textMuted }}>
              👥 共{filteredBlocks.length}位居民，第{communityPage}页/共{totalPages}页
            </div>
            <button
              onClick={() => setResidentGroupBy(g => g === 'role' ? 'none' : 'role')}
              className="hb-rococo-mini-badge"
              style={{ cursor: 'pointer', border: residentGroupBy === 'role' ? '1.5px solid var(--hb-rococo-matte-gold)' : undefined, fontWeight: residentGroupBy === 'role' ? 700 : 400 }}
            >
              {residentGroupBy === 'role' ? '🗂️ 已分组' : '🗂️ 按角色分组'}
            </button>
          </div>
          {/* HB-14（2026-11-12）：居民卡间距从 6px 提到令牌值 12px，否则深色底上三张卡糊成一块 */}
          <div className="hb-resident-stack">
            {residentGroupBy === 'role'
              ? (['excellent', 'distressed', 'citizen'] as const).map(g => {
                const groupBlocks = pagedBlocks.filter(b => {
                  const m = getMetrics(b)
                  const d = hasCompletenessDefect(b)
                  const r = b.userRating || 0
                  const v: ResidentVariant = (m.healthScore > 80 || r === 3) ? 'excellent' : (m.healthScore < 60 || d) ? 'distressed' : 'citizen'
                  return v === g
                })
                if (!groupBlocks.length) return null
                const groupMeta = g === 'excellent' ? { label: '优秀居民', color: 'var(--hb-rococo-ok)' } : g === 'distressed' ? { label: '待助居民', color: 'var(--hb-rococo-danger)' } : { label: '普通居民', color: 'var(--hb-rococo-info)' }
                return (
                  <div key={g} style={{ marginTop: g === 'excellent' ? 0 : '8px' }}>
                    <RococoRibbon style={{ fontSize: '11px' }}>{groupMeta.label}（{groupBlocks.length}）</RococoRibbon>
                    <div className="hb-resident-stack" style={{ marginTop: '6px' }}>
                      {groupBlocks.map((block, i) => {
                        const metrics = getMetrics(block)
                        const hasDefect = hasCompletenessDefect(block)
                        const rating = block.userRating || 0
                        const variant: ResidentVariant = (metrics.healthScore > 80 || rating === 3) ? 'excellent' : (metrics.healthScore < 60 || hasDefect) ? 'distressed' : 'citizen'
                        return (
                          <ResidentCard
                            key={block.id || i}
                            resident={{ block, metrics, message: getResidentMessage(block, metrics), hasDefect }}
                            variant={variant}
                            refCount={block.id ? (referenceCounts.get(block.id) || 0) : 0}

                            onOpenProfile={() => onViewResident(block)}
                            onVisit={() => onViewResident(block)}
                            onEdit={variant === 'distressed' ? () => onEditBlock(block.id) : undefined}
                          />
                        )
                      })}
                    </div>
                  </div>
                )
              })
              : pagedBlocks.map((block, i) => {
                const metrics = getMetrics(block)
                const hasDefect = hasCompletenessDefect(block)
                const rating = block.userRating || 0
                const variant: ResidentVariant = (metrics.healthScore > 80 || rating === 3) ? 'excellent'
                  : (metrics.healthScore < 60 || hasDefect) ? 'distressed' : 'citizen'
                return (
                  <ResidentCard
                    key={block.id || i}
                    resident={{ block, metrics, message: getResidentMessage(block, metrics), hasDefect }}
                    variant={variant}
                    refCount={block.id ? (referenceCounts.get(block.id) || 0) : 0}

                    onOpenProfile={() => onViewResident(block)}
                    onVisit={() => onViewResident(block)}
                    onEdit={variant === 'distressed' ? () => onEditBlock(block.id) : undefined}
                  />
                )
              })
            }
          </div>
        </div>

        {/* 分页 */}
        {totalPages > 1 && (
          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', paddingTop: '12px', flexShrink: 0, borderTop: '1px solid var(--hb-rococo-border)' }}>
            <button onClick={() => setCommunityPage(Math.max(1, communityPage - 1))} disabled={communityPage === 1}
              style={{
                padding: '5px 10px',
                fontSize: '11px',
                background: 'linear-gradient(145deg, var(--hb-paper-bg, #f5efe8) 0%, var(--hb-paper-border, #ebe5dc) 100%)',
                border: '1px solid var(--background-modifier-border)',
                borderRadius: '8px',
                cursor: 'pointer',
                opacity: communityPage === 1 ? 0.5 : 1,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                transition: 'all 0.2s ease'
              }}>◀</button>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              let p: number
              if (totalPages <= 5) p = i + 1
              else if (communityPage <= 3) p = i + 1
              else if (communityPage >= totalPages - 2) p = totalPages - 4 + i
              else p = communityPage - 2 + i
              return (
                <button key={p} onClick={() => setCommunityPage(p)}
                  style={{
                    padding: '5px 12px',
                    fontSize: '11px',
                    background: communityPage === p
                      ? 'var(--hb-rococo-ok-bg)'
                      : 'linear-gradient(145deg, var(--hb-paper-bg, #f5efe8) 0%, var(--hb-paper-border, #ebe5dc) 100%)',
                    color: communityPage === p ? 'var(--hb-rococo-ok)' : 'var(--text-normal)',
                    border: `1px solid ${communityPage === p ? 'var(--hb-rococo-ok)' : 'var(--background-modifier-border)'}`,
                    borderRadius: '8px',
                    cursor: 'pointer',
                    boxShadow: communityPage === p
                      ? '0 2px 8px rgba(34, 197, 94, 0.2)'
                      : '0 1px 3px rgba(0,0,0,0.04)',
                    transition: 'all 0.2s ease'
                  }}>
                  {p}
                </button>
              )
            })}
            <button onClick={() => setCommunityPage(Math.min(totalPages, communityPage + 1))} disabled={communityPage === totalPages}
              style={{
                padding: '5px 10px',
                fontSize: '11px',
                background: 'linear-gradient(145deg, var(--hb-paper-bg, #f5efe8) 0%, var(--hb-paper-border, #ebe5dc) 100%)',
                border: '1px solid var(--background-modifier-border)',
                borderRadius: '8px',
                cursor: 'pointer',
                opacity: communityPage === totalPages ? 0.5 : 1,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                transition: 'all 0.2s ease'
              }}>▶</button>
          </div>
        )}

        {/* 社区专属建议 */}
        <div style={{
          padding: '10px 12px',
          background: 'linear-gradient(145deg, var(--hb-paper-bg, #f5efe8) 0%, var(--hb-paper-border, #ebe5dc) 100%)',
          backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='0.03'/%3E%3C/svg%3E\")",
          backgroundRepeat: 'repeat',
          borderRadius: '8px',
          flexShrink: 0,
          marginTop: '8px',
          borderLeft: '4px solid var(--hb-rococo-warn)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
        }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--hb-rococo-warn)', marginBottom: '4px' }}>💊 社区专属建议</div>
          <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '6px' }}>
            {community.excellentCount > 0 && community.avgHealth < 80
              ? `有${community.excellentCount}位优质居民完整度偏低，建议补全元数据。`
              : community.homelessCount > 0
                ? '有居民无家可归，建议分配主题。'
                : '社区运行正常，继续保持。'}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {community.excellentCount > 0 && <div style={{
              padding: '5px 12px',
              fontSize: '11px',
              background: 'var(--hb-rococo-warn-bg)',
              border: '1px solid rgba(234, 88, 12, 0.3)',
              borderRadius: '8px',
              color: 'var(--hb-rococo-warn)',
              cursor: 'default',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>🎯 补全优质居民元数据</div>}
            {community.fatCount > 3 && <div style={{
              padding: '5px 12px',
              fontSize: '11px',
              background: 'var(--hb-rococo-warn-bg)',
              border: '1px solid rgba(234, 88, 12, 0.3)',
              borderRadius: '8px',
              color: 'var(--hb-rococo-warn)',
              cursor: 'default',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>🎯 批量精简偏长居民</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
