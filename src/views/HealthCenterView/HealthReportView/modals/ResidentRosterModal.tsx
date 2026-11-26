import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BaseModal } from './BaseModal'
import { ResidentCard } from '../components/ResidentCard'
import { RescueQueueModal } from './RescueQueueModal'
import { ResidentBrowseModal } from './ResidentBrowseModal'
import { getResidentMessage } from '../messageUtils'
import { hasCompletenessDefect } from '../generators'
import { EXCELLENT_MOOD_MIN } from '../utils/residentClassify'
import { applyResidentFilters } from '../utils/residentFilters'
import type { ColorPalette } from '../utils/macaron.ts'
import type { DistressedResident, HealthMetrics } from '../types'
import type { HighlightBlock } from '../../../../types.ts'

/**
 * 居民名册（2026-11-09 S1d）：把「需要帮助的居民」与「优秀居民榜」合成一张双 tab 弹窗。
 *
 * 两者原来是两个弹窗，但骨架完全一样：筛选/排序 chip + ResidentCard 列表 + 15 条分页 +
 * 上一页/下一页 + 翻页回到顶部。差异只在「筛什么」和「卡上要不要名次」。
 * 合并后只留一套分页与滚动逻辑；页码也从父级收回组件内部（原来优秀榜把页码提到父级，
 * 只为关窗时重置，现在组件销毁即重置）。
 *
 * 没并进来的 RatingStatsModal：它是按评分分档的四格 + 未评分快速打分，是「干活清单」
 * 不是「浏览列表」，合进来只会多一个互不相干的 tab。
 */

export type RosterTab = 'help' | 'excellent'
type SortKey = 'health' | 'rating' | 'ref' | 'overall'

interface Props {
  tab: RosterTab
  onTabChange: (tab: RosterTab) => void
  /** 待助榜 */
  residents: DistressedResident[]
  filter: string
  setFilter: (f: string) => void
  search: string
  setSearch: (s: string) => void
  /** 优秀榜 */
  blocks: HighlightBlock[]
  getMetrics: (block: HighlightBlock) => HealthMetrics
  initialSortBy?: SortKey
  referenceCounts: Map<string, number>
  colors: ColorPalette
  /** 逐个照料要写盘（补标签 / 首行命名 / 归社区），需要插件实例 */
  plugin?: any
  onVisit: (block: HighlightBlock) => void
  onEdit: (id: string) => void
  onClose: () => void
}

const FILTERS = ['全部', '老龄化', '字数偏多', '字数偏少', '完整度低', '更新少', '未评分', '优质缺标签', '无家可归', '正文字数为0']
/** 只常显「全部 + 常用 3」，其余收进 ⋯ */
const QUICK = ['全部', '完整度低', '未评分', '无家可归']
const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'overall', label: '综合优秀度' },
  { key: 'health', label: '按心情值' },
  { key: 'rating', label: '按评分' },
  { key: 'ref', label: '按引用次数' },
]
const PAGE_SIZE = 15

const chipStyle = (active: boolean): React.CSSProperties => ({
  height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px',
  background: active ? 'var(--hb-rococo-warn-bg)' : 'var(--hb-rococo-info-bg)',
  border: active ? '1px solid var(--hb-rococo-warn)' : '1px solid var(--background-modifier-border)',
  borderRadius: '10px',
  color: active ? 'var(--hb-rococo-warn)' : 'var(--text-normal)',
  cursor: 'pointer',
})

const tabStyle = (active: boolean): React.CSSProperties => ({
  height: 'auto', minHeight: 40, padding: '7px 14px', fontSize: 12, fontWeight: active ? 700 : 400,
  background: active ? 'var(--hb-rococo-matte-gold)' : 'var(--background-secondary)',
  border: `1px solid ${active ? 'var(--hb-rococo-matte-gold)' : 'var(--background-modifier-border)'}`,
  color: active ? '#2b1f16' : 'var(--text-normal)',
  borderRadius: 10, cursor: 'pointer',
})

const sortChip = (active: boolean): React.CSSProperties => ({
  height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px',
  border: '1px solid var(--background-modifier-border)', borderRadius: '10px', cursor: 'pointer',
  background: active ? 'var(--hb-rococo-ok-bg)' : 'var(--background-secondary)',
  color: active ? 'var(--hb-rococo-ok)' : 'var(--text-normal)',
})

export const ResidentRosterModal: React.FC<Props> = ({
  tab, onTabChange, residents, filter, setFilter, search, setSearch,
  blocks, getMetrics, initialSortBy, referenceCounts, colors, plugin,
  onVisit, onEdit, onClose,
}) => {
  const [page, setPage] = useState(1)
  const [sortBy, setSortBy] = useState<SortKey>(initialSortBy || 'overall')
  // 逐个照料 / 逐个看看：同一个弹窗内切换形态（不叠第二个 Modal，避免 Esc / 遮罩互相打架）
  const [stage, setStage] = useState<'list' | 'rescue' | 'browse'>('list')
  const listRef = useRef<HTMLDivElement | null>(null)

  const reset = () => setPage(1)
  const switchTab = (t: RosterTab) => { onTabChange(t); reset() }

  const helpFiltered = useMemo(() => applyResidentFilters({
    items: residents,
    getBlock: (r: DistressedResident) => r.block,
    getMetricsOfItem: (r: DistressedResident) => r.metrics,
    filter,
    search,
  }), [residents, filter, search])

  const ranked = useMemo(() => blocks.map(b => ({
    block: b,
    health: getMetrics(b).healthScore,
    rating: (b as any).userRating || 0,
    ref: b.id ? (referenceCounts.get(b.id) || 0) : 0,
  })).filter(r => r.health > EXCELLENT_MOOD_MIN || r.rating === 3)
    .sort((a, b) => {
      switch (sortBy) {
        case 'health': return b.health - a.health
        case 'rating': return b.rating - a.rating
        case 'ref': return b.ref - a.ref
        default: return (b.ref * 3 + b.health + b.rating * 10) - (a.ref * 3 + a.health + a.rating * 10)
      }
    }), [blocks, getMetrics, referenceCounts, sortBy])

  const total = tab === 'help' ? helpFiltered.length : ranked.length
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)

  // 翻页 / 换 tab / 换筛选或排序后把可见列表拉回顶部（HZ-25 的老问题）
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    el.scrollTop = 0
    let p: HTMLElement | null = el.parentElement
    while (p) {
      if (p.scrollHeight > p.clientHeight + 4) { p.scrollTop = 0; break }
      p = p.parentElement
    }
  }, [page, tab, sortBy, filter, search])

  if (stage === 'rescue') {
    return (
      <RescueQueueModal
        residents={helpFiltered}
        plugin={plugin}
        onBack={() => setStage('list')}
        onClose={onClose}
        resumeKey={filter}
      />
    )
  }

  if (stage === 'browse') {
    return (
      <ResidentBrowseModal
        residents={ranked.map(r => r.block)}
        plugin={plugin}
        getMetrics={getMetrics}
        referenceCounts={referenceCounts}
        onVisit={onVisit}
        onEdit={onEdit}
        onClose={() => setStage('list')}
        resumeKey={`browse:${sortBy}`}
      />
    )
  }

  const pageItemsHelp = helpFiltered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const pageItemsExcellent = ranked.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  return (
    <BaseModal
      onClose={onClose}
      title={tab === 'help' ? '🤝 需要帮助的居民' : '🏆 小镇里状态最好的居民'}
      maxWidth={560}
    >
      {/* 双 tab：两张表共用这一套骨架，只换「筛什么」和卡上要不要名次 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button style={tabStyle(tab === 'help')} onClick={() => switchTab('help')}>
          🤝 需要帮助 <span style={{ opacity: 0.7 }}>{residents.length}</span>
        </button>
        <button style={tabStyle(tab === 'excellent')} onClick={() => switchTab('excellent')}>
          🏆 状态最好 <span style={{ opacity: 0.7 }}>{ranked.length}</span>
        </button>
      </div>

      {tab === 'help' ? (
        <>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
            {QUICK.map(f => (
              <button key={f} onClick={() => { setFilter(f); reset() }} style={chipStyle(filter === f)}>{f}</button>
            ))}
            <details>
              <summary style={{ ...chipStyle(false), display: 'inline-flex', alignItems: 'center', listStyle: 'none' }}>⋯ 更多筛选</summary>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, minWidth: 220 }}>
                {FILTERS.filter(f => !QUICK.includes(f)).map(f => (
                  <button key={f} onClick={() => { setFilter(f); reset() }} style={chipStyle(filter === f)}>{f}</button>
                ))}
              </div>
            </details>
          </div>

          <input
            type="text"
            placeholder="🔍 搜索居民名称..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); reset() }}
            style={{
              width: '100%', padding: '8px 12px', minHeight: 40, boxSizing: 'border-box',
              background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)',
              borderRadius: 10, color: 'var(--text-normal)', fontSize: 16, marginBottom: 12,
            }}
          />

          {plugin && helpFiltered.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <button
                className="hb-rococo-primary"
                onClick={() => setStage('rescue')}
                style={{ height: 'auto', minHeight: 40, padding: '6px 16px', fontSize: 12, borderRadius: 10, fontWeight: 600, cursor: 'pointer' }}
              >逐个照料 {helpFiltered.length} 位 →</button>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>一人一屏，缺什么当场点一下补上</span>
            </div>
          )}
        </>
      ) : (
        <>
          <details style={{ marginBottom: 10 }}>
            <summary style={{ cursor: 'pointer', minHeight: 40, display: 'flex', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)' }}>⋯ 评选口径</summary>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.6, padding: '6px 10px', background: 'var(--background-secondary)', borderRadius: 10 }}>
              心情值 &gt; 80 或拿到 3 星评分的居民会进榜；综合优秀度 = 引用次数 × 3 + 心情值 + 评分 × 10。
            </div>
          </details>
          <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            {SORTS.map(s => (
              <button key={s.key} onClick={() => { setSortBy(s.key); reset() }} style={sortChip(sortBy === s.key)}>{s.label}</button>
            ))}
          </div>

          {plugin && ranked.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <button
                className="hb-rococo-primary"
                onClick={() => setStage('browse')}
                style={{ height: 'auto', minHeight: 40, padding: '6px 16px', fontSize: 12, borderRadius: 10, fontWeight: 600, cursor: 'pointer' }}
              >逐个看看 {ranked.length} 位 →</button>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>一人一屏，顺手照料或翻到下一位</span>
            </div>
          )}
        </>
      )}

      {/* HB-14：间距走 --hb-resident-gap（12px），不再各处内联 8px */}
      <div ref={listRef} className="hb-resident-stack">
        {total === 0 ? (
          tab === 'help' ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '36px 16px', fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
              <div>这个条件下没有居民，换个筛选或清空搜索看看。</div>
              <button onClick={() => { setFilter('全部'); setSearch(''); reset() }} style={chipStyle(false)}>看看全部居民</button>
            </div>
          ) : (
            <div style={{ padding: '36px 16px', textAlign: 'center', fontSize: 13, color: colors.textMuted }}>
              还没有居民进榜。给高亮块打 3 星，或把档案补完整让心情值涨过 80，他们就会出现在这里。
            </div>
          )
        ) : (
          <>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', paddingLeft: 2 }}>
              {tab === 'help' && helpFiltered.length !== residents.length
                ? `已筛选：${helpFiltered.length} / ${residents.length} 位`
                : `共 ${total} 位`} · 第 {safePage} / {totalPages} 页
            </div>

            {tab === 'help'
              ? pageItemsHelp.map((resident, index) => (
                  <ResidentCard
                    key={resident.block.id || index}
                    resident={resident}
                    variant="distressed"
                    refCount={resident.block.id ? (referenceCounts.get(resident.block.id) || 0) : 0}
                    onVisit={() => onVisit(resident.block)}
                    onOpenProfile={() => onVisit(resident.block)}
                    onEdit={() => onEdit(resident.block.id)}
                  />
                ))
              : pageItemsExcellent.map((r, i) => {
                  const gRank = (safePage - 1) * PAGE_SIZE + i
                  const m = getMetrics(r.block)
                  return (
                    <ResidentCard
                      key={r.block.id || i}
                      resident={{ block: r.block, metrics: m, message: getResidentMessage(r.block, m), hasDefect: hasCompletenessDefect(r.block) }}
                      variant="excellent"
                      rank={gRank}
                      refCount={r.ref}
                      onVisit={() => onVisit(r.block)}
                      onOpenProfile={() => onVisit(r.block)}
                    />
                  )
                })}

            {totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <button onClick={() => setPage(Math.max(1, safePage - 1))} disabled={safePage === 1}
                  style={{ ...sortChip(false), opacity: safePage === 1 ? 0.5 : 1 }}>◀ 上一页</button>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{safePage} / {totalPages}</span>
                <button onClick={() => setPage(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages}
                  style={{ ...sortChip(false), opacity: safePage >= totalPages ? 0.5 : 1 }}>下一页 ▶</button>
              </div>
            )}
          </>
        )}
      </div>
    </BaseModal>
  )
}
