import React from 'react'
import { rococoColors } from '../components/RococoCard'
import { ResidentCard } from '../components/ResidentCard'
import { RococoMedallion, RococoRibbon } from '../components/RococoCard'
import { getHealthLabelGlobal as getHealthLabel } from '../utils/calculations'
import { hasCompletenessDefect } from '../generators'
import { isDistressedResident, isExcellentResident } from '../utils/residentClassify'
import type { HighlightBlock } from '../../../../types.ts'

// 暗色模式颜色映射（与父视图保持一致，独立内联以避免跨模块共享耦合）
const DARK_COLOR_MAP: Record<string, string> = {
  '#10b981': '#34d399', '#ef4444': '#f87171', '#eab308': '#facc15',
  '#3b82f6': '#60a5fa', '#f59e0b': '#fbbf24', '#ec4899': '#f472b6',
  '#22c55e': '#4ade80', '#6366f1': '#818cf8', '#f97316': '#fb923c',
  '#a855f7': '#c084fc', '#ea580c': '#f97316', '#dc2626': '#f87171',
  '#16a34a': '#22c3ce', '#92400e': '#f59e0b',
  '#b45309': '#d97706', '#ca8a04': '#eab308',
  '#fef2f2': '#3b1a1a', '#fecaca': '#7f1d1d44', '#fef3c7': '#2d1f00',
  '#fde68a': '#92400e44', '#dcfce7': '#052e16', '#bbf7d0': '#14532d44',
  '#FFF3E0': '#451a03', '#E65100': '#fdba74', '#E57373': '#fca5a5',
  '#E8E8E8': '#374151', '#A0A0A0': '#6b7280',
  '#fbbf24': '#fbbf24', '#9ca3af': '#9ca3af', '#d97706': '#d97706',
  'white': '#e5e7eb'
}

const isDarkMode = (): boolean => {
  if (typeof document === 'undefined') return false
  return document.body.classList.contains('theme-dark')
}

const darkColor = (lightHex: string): string => {
  return isDarkMode() ? (DARK_COLOR_MAP[lightHex] || lightHex) : lightHex
}

interface CommunityOverviewPanelProps {
  communities: any[]
  showAllCommunities: boolean
  onToggleAllCommunities: () => void
  communitySort: '人口' | '心情' | '最近更新' | '待助数'
  onCommunitySort: (s: '人口' | '心情' | '最近更新' | '待助数') => void
  residentSquareFilter: '全部' | '无家可归' | '待助' | '优秀'
  onResidentSquareFilter: (f: '全部' | '无家可归' | '待助' | '优秀') => void
  residentSquareSearch: string
  onResidentSquareSearch: (q: string) => void
  onSelectCommunity: (c: any) => void
  onShowCommunityDetail: () => void
  onOpenCommunity: (c: any) => void
  onViewResidentProfile: (b: any) => void
  isMobile: boolean
  getMetrics: (b: any) => any
}

export const CommunityOverviewPanel: React.FC<CommunityOverviewPanelProps> = ({
  communities,
  showAllCommunities,
  onToggleAllCommunities,
  communitySort,
  onCommunitySort,
  residentSquareFilter,
  onResidentSquareFilter,
  residentSquareSearch,
  onResidentSquareSearch,
  onSelectCommunity,
  onShowCommunityDetail,
  onOpenCommunity,
  onViewResidentProfile,
  isMobile,
  getMetrics
}) => {
  return (
    <div className="hb-rococo-panel" style={{ marginBottom: '20px' }}>
      <div
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', cursor: 'pointer' }}
        onClick={onToggleAllCommunities}
      >
        <h3 className="hb-rococo-section-title">
          🏘️ 社区一览
          <span style={{ fontSize: '12px', color: rococoColors.info, fontWeight: 'normal' }}>
            {communities.length}个社区，{showAllCommunities ? '展开' : '折叠'}
          </span>
        </h3>
        <span style={{ fontSize: '16px', color: rococoColors.info, transition: 'transform 0.2s', transform: showAllCommunities ? 'rotate(0deg)' : 'rotate(-90deg)' }}>
          ▼
        </span>
      </div>
      {showAllCommunities && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {(() => {
            const homelessCommunity = communities.find(c => c.name === '无家可归的居民')
            if (homelessCommunity && homelessCommunity.population > 0) {
              let squareBlocks = homelessCommunity.blocks
              // 判定统一走 residentClassify（S0）
              if (residentSquareFilter === '待助') squareBlocks = squareBlocks.filter((b: HighlightBlock) => isDistressedResident(b, getMetrics(b)))
              if (residentSquareFilter === '优秀') squareBlocks = squareBlocks.filter((b: HighlightBlock) => isExcellentResident(b, getMetrics(b)))
              if (residentSquareSearch) { const q = residentSquareSearch.toLowerCase(); squareBlocks = squareBlocks.filter((b: any) => (b.title || b.content || '').toLowerCase().includes(q) || (b.tags || []).some((t: any) => t.toLowerCase().includes(q))) }
              return (
                <div key="homeless-square" className="hb-rococo-tint" style={{
                  width: '100%',
                  padding: '20px',
                  backgroundImage: 'var(--hb-rococo-glow), var(--hb-rococo-paper-grad)',
                  backgroundSize: 'cover',
                  borderRadius: '12px',
                  border: '2px dashed var(--hb-rococo-matte-gold)',
                  boxShadow: '0 4px 20px rgba(201,168,108,0.15)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                    <div style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '50%',
                      background: 'var(--hb-rococo-ribbon)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '20px',
                      boxShadow: '0 4px 8px rgba(201,168,108,0.3)'
                    }}>🏛️</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)' }}>居民广场</h4>
                      <p style={{ fontSize: '11px', color: 'var(--hb-rococo-info)', margin: '2px 0 0 0' }}>无家可归的居民聚集地 · {homelessCommunity.population}位居民</p>
                    </div>
                    <button onClick={() => { onSelectCommunity(homelessCommunity); onShowCommunityDetail() }} className="hb-rococo-btn" style={{ flexShrink: 0 }}>
                      👀 走访
                    </button>
                  </div>
                  {/* 筛选 + 搜索（承接无家可归者的统一归口） */}
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {(['全部', '待助', '优秀'] as const).map(f => (
                      <button key={f} onClick={() => onResidentSquareFilter(f)} className="hb-rococo-mini-badge" style={{ cursor: 'pointer', padding: isMobile ? '8px 14px' : undefined, fontSize: isMobile ? '13px' : undefined, border: residentSquareFilter === f ? '1.5px solid var(--hb-rococo-matte-gold)' : undefined, fontWeight: residentSquareFilter === f ? 700 : 400 }}>
                        {f === '全部' ? '🌈 全部' : f === '待助' ? '🤝 待助' : '👑 优秀'}
                      </button>
                    ))}
                    <input value={residentSquareSearch} onChange={e => onResidentSquareSearch(e.target.value)}
                      placeholder="🔎 搜索居民..."
                      style={{ flex: 1, minWidth: '120px', padding: '6px 12px', fontSize: '12px', background: 'var(--hb-rococo-cream)', border: '1px solid var(--hb-rococo-border)', borderRadius: '10px', color: 'var(--hb-rococo-plum-ink)', outline: 'none' }} />
                  </div>
                  {/* 沙龙名录：滚动展示全部，去掉前 6 截断 */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '12px', maxHeight: '300px', overflowY: 'auto' }}>
                    {squareBlocks.length > 0 ? squareBlocks.map((block: any, i: any) => (
                      <div key={block.id || i} style={{ flex: '0 0 auto', width: '170px' }}>
                        <ResidentCard
                          resident={{ block, metrics: getMetrics(block), message: '', hasDefect: hasCompletenessDefect(block) }}
                          variant="citizen"
                          compact
                          onVisit={() => onViewResidentProfile(block)}
                        />
                      </div>
                    )) : (
                      <div style={{ fontSize: '11px', color: 'var(--hb-rococo-info)', padding: '8px' }}>没有符合条件的居民</div>
                    )}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--hb-rococo-plum-ink)', fontStyle: 'italic', padding: '8px', background: 'var(--hb-rococo-info-bg)', borderRadius: '6px' }}>
                    "{homelessCommunity.message}"
                  </div>
                </div>
              )
            }
            return null
          })()}
          {/* 社区一览排序工具栏 */}
          <div style={{ display: 'flex', gap: '6px', marginBottom: '12px', flexWrap: 'wrap' }}>
            {(['人口', '心情', '最近更新'] as const).map(s => (
              <button key={s} onClick={() => onCommunitySort(s)}
                className="hb-rococo-mini-badge"
                style={{ cursor: 'pointer', padding: isMobile ? '8px 14px' : undefined, fontSize: isMobile ? '13px' : undefined, border: communitySort === s ? '1.5px solid var(--hb-rococo-matte-gold)' : undefined, fontWeight: communitySort === s ? 700 : 400 }}>
                {s === '人口' ? '👥 人口' : s === '心情' ? '💖 心情' : '🕒 最近更新'}
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(360px, 100%), 1fr))', gap: '16px' }}>
          {communities.filter(c => c.name !== '无家可归的居民')
            .sort((a, b) => communitySort === '人口' ? b.population - a.population
              : communitySort === '心情' ? b.avgHealth - a.avgHealth
              : ((b as any).lastUpdatedAt || (b as any).updatedAt || 0) - ((a as any).lastUpdatedAt || (a as any).updatedAt || 0))
            .map((community, index) => {
            const themeColors: { [key: string]: { bg: string; border: string; badge: string } } = {
              '编程': { bg: '#dbeafe', border: '#3b82f6', badge: '#3b82f6' },
              '写作': { bg: '#fef3c7', border: '#f59e0b', badge: '#f59e0b' },
              '设计': { bg: '#fce7f3', border: '#ec4899', badge: '#ec4899' },
              '学习': { bg: '#dcfce7', border: '#22c55e', badge: '#22c55e' },
              '工作': { bg: '#e0e7ff', border: '#6366f1', badge: '#6366f1' },
              '生活': { bg: '#ffedd5', border: '#f97316', badge: '#f97316' },
              '阅读': { bg: '#f3e8ff', border: '#a855f7', badge: '#a855f7' },
              '思考': { bg: '#fed7aa', border: '#ea580c', badge: '#ea580c' }
            }
            const themeColor = themeColors[community.name] || { bg: '#fef3c7', border: '#f59e0b', badge: '#f59e0b' }
            const healthColor = getHealthLabel(community.avgHealth).color

            const getCommunityMoodEmoji = (avgHealth: number): string => {
              if (avgHealth >= 90) return '😄'
              if (avgHealth >= 80) return '😊'
              if (avgHealth >= 70) return '🙂'
              if (avgHealth >= 60) return '😐'
              if (avgHealth >= 50) return '😕'
              if (avgHealth >= 40) return '😔'
              if (avgHealth >= 30) return '😢'
              return '😭'
            }

            return (
              <div
                key={index}
                onClick={() => onOpenCommunity(community)}
                className="hb-community-card hb-rococo-tint"
                style={{
                  background: 'var(--background-secondary)',
                  border: '1px solid var(--background-modifier-border)',
                  borderLeft: `4px solid ${themeColor.border}`
                }}
              >
                  {/* 社区门楣：左侧圆形徽标（社区名首字花环） + 缎带社区名 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                    <RococoMedallion size={40} color={themeColor.border}>{community.name.slice(0, 1)}</RococoMedallion>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <RococoRibbon>{community.name}</RococoRibbon>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {/* 环形心情仪表（弧线进度 + 中心 emoji） */}
                    <RococoMedallion size={62} progress={community.avgHealth} color={healthColor}>
                      {getCommunityMoodEmoji(community.avgHealth)}
                    </RococoMedallion>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                      <span className="hb-rococo-mini-badge">💖 {community.avgHealth}分</span>
                      <span className="hb-rococo-mini-badge">🏠 {community.population}人</span>
                    </div>
                    <button onClick={(e) => { e.stopPropagation(); onOpenCommunity(community) }} className="hb-rococo-btn" style={{ flexShrink: 0 }}>
                      👀 走访
                    </button>
                  </div>

                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '6px',
                    marginBottom: '8px'
                  }}>
                    {community.agingCount > 0 && (
                      <span style={{
                        padding: '2px 6px',
                        background: darkColor('#fef2f2'),
                        border: `1px solid ${darkColor('#fecaca')}`,
                        borderRadius: '4px',
                        fontSize: '11px',
                        color: darkColor('#dc2626')
                      }}>👴{community.agingCount}老化</span>
                    )}
                    {community.fatCount > 0 && (
                      <span style={{
                        padding: '2px 6px',
                        background: darkColor('#fef3c7'),
                        border: `1px solid ${darkColor('#fde68a')}`,
                        borderRadius: '4px',
                        fontSize: '11px',
                        color: darkColor('#d97706')
                      }}>📏{community.fatCount}字数偏多</span>
                    )}
                    {community.excellentCount > 0 && (
                      <span style={{
                        padding: '2px 6px',
                        background: darkColor('#fef3c7'),
                        border: `1px solid ${darkColor('#fbbf24')}`,
                        borderRadius: '4px',
                        fontSize: '11px',
                        color: darkColor('#b45309')
                      }}>👑{community.excellentCount}优质</span>
                    )}
                    {community.newbornCount > 0 && (
                      <span style={{
                        padding: '2px 6px',
                        background: darkColor('#dcfce7'),
                        border: `1px solid ${darkColor('#bbf7d0')}`,
                        borderRadius: '4px',
                        fontSize: '11px',
                        color: darkColor('#16a34a')
                      }}>👶+{community.newbornCount}</span>
                    )}
                    {community.departedCount > 0 && (
                      <span style={{
                        padding: '2px 6px',
                        background: darkColor('#fef2f2'),
                        border: `1px solid ${darkColor('#fecaca')}`,
                        borderRadius: '4px',
                        fontSize: '11px',
                        color: darkColor('#dc2626')
                      }}>🚪-{community.departedCount}</span>
                    )}
                  </div>

                  {community.blocks && (
                    <div style={{ fontSize: '12px', color: 'var(--text-normal)' }}>
                      🔥 热门：{(() => {
                        const tagFreq: Record<string, number> = {}
                        community.blocks.forEach((b: any) => (b.tags ?? []).forEach((t: any) => tagFreq[t] = (tagFreq[t] || 0) + 1))
                        return Object.entries(tagFreq).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag, cnt]) => `#${tag}(${cnt})`).join(' ')
                      })()}
                    </div>
                  )}

                  {/* 社区动态摘要：数据驱动一句话（新增/搬离/整体心情） */}
                  {/* 2026-11-09：先给「今天有没有人动过」—— 让社区列表也看得出哪块地在呼吸 */}
                  {(() => {
                    const list = (community.blocks || []) as any[]
                    if (list.length === 0) return null
                    const now = Date.now()
                    const DAY = 86400000
                    const todayActive = list.filter(b => {
                      const ts = b.lastModifiedAt || b.updatedAt || b.createdAt || 0
                      return ts && now - ts < DAY
                    }).length
                    return (
                      <div style={{ fontSize: '12px', marginBottom: '4px', color: todayActive > 0 ? 'var(--hb-rococo-ok)' : 'var(--text-muted)' }}>
                        {todayActive > 0 ? '🟢' : '🌙'} {todayActive > 0 ? `今天 ${todayActive} 位动过` : '今天还没人动过'}
                        {community.avgHealth < 60 && <span style={{ color: 'var(--text-muted)' }}> · 心情偏低</span>}
                      </div>
                    )
                  })()}
                  {(community.newbornCount > 0 || community.departedCount > 0 || community.avgHealth < 60) && (
                    <div style={{ fontSize: '12px', color: 'var(--text-normal)', marginBottom: '4px' }}>
                      📊 本周
                      {community.newbornCount > 0 && ` +${community.newbornCount} 位新居民`}
                      {community.departedCount > 0 && ` · ${community.departedCount} 位搬离`}
                      {community.avgHealth < 60 && ' · 整体心情偏低，需关注'}
                    </div>
                  )}

                  <div className="hb-community-card-message" style={{ color: 'var(--text-normal)' }}>
                    "{community.message}"
                  </div>

                  <div style={{
                    position: 'absolute',
                    top: '50%',
                    right: '-4px',
                    transform: 'translateY(-50%)',
                    width: '8px',
                    height: '30px',
                    background: 'var(--text-muted)',
                    borderRadius: '0 4px 4px 0'
                  }}></div>
              </div>
            )
          })}
          </div>
        </div>
      )}
    </div>
  )
}
