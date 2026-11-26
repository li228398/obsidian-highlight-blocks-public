/**
 * 牧场区（知识资源池）面板 —— 从 FieldManorView 主文件内联 section 抽离（2026-08-07，G 阶段收尾）。
 * 与主文件既有 7 个面板（solar/field/workshop/market/fishery/barn）同构：接收主组件下发的散 prop，
 * 自身无状态、不反向依赖父组件。面板拆分回归铁律三件套：props 类型 / 解构 / 调用传参一致。
 */
import React from 'react'
import { Notice } from 'obsidian'
import { HighlightBlock } from '../../../types'
import { PastureData, PlannedRef } from '../model'
import { isPastureDispatched } from '../dispatch'
import { ManorCard, SectionBody, FieldEmptyState, PanelHeader, PanelMeta } from '../panelsShared'

const btn: React.CSSProperties = {
  padding: '5px 10px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)',
  background: 'var(--interactive-normal)', color: 'var(--text-normal)', cursor: 'pointer',
}

export interface PasturePanelProps {
  pd: PastureData
  blocks: HighlightBlock[]
  nowTick: number
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  // 牧场列表/筛选派生
  pastureBlocks: HighlightBlock[]
  pastureReserve: HighlightBlock[]
  pastureReserveFiltered: HighlightBlock[]
  pastureReserveActive: HighlightBlock[]
  pasturePlanned: HighlightBlock[]
  pastureAutoCount: number
  pastureFieldCount: number
  plannedDirs: { direction: string; list: HighlightBlock[] }[]
  decayedSet: Set<string>
  // 牧场第二去向：🛒 待引用（送集市等待引用）
  pastureTradeList: HighlightBlock[]
  pastureTradeSet: Set<string>
  sendToMarket: (ids: string[]) => void
  pathGroups: Record<string, HighlightBlock[]>
  fileGroups: [string, HighlightBlock[]][]
  pastureClusters: { theme: string; list: HighlightBlock[] }[]
  pastureByTheme: Map<string, HighlightBlock[]>
  pathCounts: Record<string, number>
  healthScoreMap: Map<string, number>
  workshopQueueSet: Set<string>
  PASTURE_PATHS: { key: string; icon: string; label: string; color: string }[]
  // 多选/选择态
  pastureSelMode: boolean
  setPastureSelMode: (v: boolean) => void
  pastureSelected: Set<string>
  setPastureSelected: (s: Set<string>) => void
  togglePastureSel: (id: string) => void
  selected: string[]
  selectedBlocks: HighlightBlock[]
  toggleSelect: (id: string) => void
  // 筛选/搜索/排序态
  pastureSearch: string
  setPastureSearch: (v: string) => void
  pastureSort: string
  setPastureSort: (v: any) => void
  pathFilter: string
  setPathFilter: (v: string) => void
  /** 进入途径多选（组内 OR）；空数组 = 不限途径 */
  pathTags: string[]
  setPathTags: React.Dispatch<React.SetStateAction<string[]>>
  srcFilter: string
  setSrcFilter: (v: string) => void
  pathView: 'flat' | 'byPath' | 'byFile' | 'byBed'
  setPathView: (v: 'flat' | 'byPath' | 'byFile' | 'byBed') => void
  collapsedGroups: Set<string>
  toggleGroup: (k: string) => void
  activeTheme: string | null
  setActiveTheme: (v: string | null) => void
  collapsedRecs: boolean
  setCollapsedRecs: (v: boolean) => void
  // 布局
  pastureLayout: 'full' | 'collapsible'
  pastureWin: number
  setPastureWin: (v: number) => void
  pastureCollapsed: boolean
  setPastureCollapsed: (v: boolean) => void
  longCollapse: boolean
  // 推荐/队列
  recs: { a: HighlightBlock; b: HighlightBlock; reason: string }[]
  todoCount: number
  // 复筛（沉淀）：默认全部「待你过手」，用户手动确认过的才算沉淀
  curatedSet: Set<string>
  toggleCurated: (id: string) => void
  /** T2.3：复筛卡上的「不过」= 放走（discarded，7 天内可找回） */
  discardBlock: (id: string) => void
  /** T3.2：「过」= 没主题就先补（可跳过），补完直接算过 */
  passCurateBlock: (b: HighlightBlock) => void
  /** T3.1：就地编辑；未注入时降级为「去原文改」 */
  onEdit?: (b: HighlightBlock) => void
  curatedCount: number
  pendingCurateCount: number
  pendingDispatchCount: number
  plannedRefs: PlannedRef[]
  // 双向闭环：牧场侧决定引用落地状态（blockId → 是否已在目标文档真正引用）
  landedMap: Map<string, boolean>
  // 渲染辅助
  pastureAccent: (b: HighlightBlock) => string | undefined
  pastureCardTop: (b: HighlightBlock) => React.ReactNode
  pathPills: (b: HighlightBlock) => React.ReactNode
  /** 进入途径里**除首个之外**的部分：卡顶已显示首个，来源行再说一遍就是重复 */
  pathPillsRest: (b: HighlightBlock) => React.ReactNode
  renderPastureMenu: (b: HighlightBlock) => React.ReactNode
  sortCmp: <T extends any>(arr: T[], mode: string) => T[]
  elapsedDays: (from: number, to: number) => string
  wsAtMap: Map<string, number>
  // 操作 handler
  setBatch: (v: { open: boolean; mode: 'field' | 'pasture' }) => void
  addToWorkshop: (ids: string[]) => void
  moveOutPasture: (id: string) => Promise<void>
  ensurePlanTag: (id: string) => Promise<void>
  // 跨视图跳转：分页后板块不在同一视图渲染，不能再靠 scrollIntoView 定位，改切视图
  goTab: (t: string) => void
  busy: boolean
}

export function PasturePanel(props: { fm: PasturePanelProps }) {
  const {
    pastureBlocks, pastureSelMode, setPastureSelMode, pastureSelected, setPastureSelected, setBatch,
    todoCount, pasturePlanned, plannedRefs, renderPastureMenu, workshopQueueSet, landedMap,
    pastureReserveFiltered, pastureAutoCount, pastureFieldCount, plannedDirs, decayedSet,
    pastureTradeList, pastureTradeSet, sendToMarket,
    selected, pastureReserveActive, pathFilter, setPathFilter, pathTags, setPathTags,
    pastureReserve, healthScoreMap, PASTURE_PATHS, pathCounts,
    pastureSearch, setPastureSearch, pastureSort, setPastureSort,
    pastureLayout, pastureWin, setPastureWin, pastureCollapsed, setPastureCollapsed,
    sortCmp, pastureAccent, pastureCardTop, longCollapse, onNavigate,
    pathPills, pathPillsRest, togglePastureSel, pathGroups, collapsedGroups, toggleGroup,
    fileGroups, pastureClusters, activeTheme, setActiveTheme, pastureByTheme,
    collapsedRecs, setCollapsedRecs, recs, addToWorkshop, busy,
    curatedSet, curatedCount, pendingCurateCount, pendingDispatchCount, toggleCurated, discardBlock, passCurateBlock, onEdit,
    selectedBlocks, elapsedDays, wsAtMap, toggleSelect, nowTick,
    srcFilter, setSrcFilter, pathView, setPathView,
    moveOutPasture, ensurePlanTag, goTab,
  } = props.fm

  /**
   * 统一计数口径（2026-11-01）：面板头、闸带、两区标题**必须取同一份派生结果**。
   * 之前头部写「良田 {pastureBlocks.length}」，而 pastureBlocks 是"池内全部块"（含还没过二筛的），
   * 于是同一屏里「良田 66」和「待复筛 46」互相矛盾 —— 用户看到的就是"怪"。
   * 现在：复筛 = 还没过二筛的；良田 = 过了二筛且还没送出去的（待分发）。
   */
  const sortedCards = sortCmp([...pastureReserveFiltered], pastureSort)
  const pendingCards = sortedCards.filter((b) => !curatedSet.has(b.id))
  const keptCards = sortedCards.filter((b) => curatedSet.has(b.id))
  /**
   * 已分发 = 已经送进某个出口（工坊 / 集市待引用 / 已落地引用）。
   * 它们不算「良田库存」——良田的职责是分发，分发完就该退到折叠行里，
   * 否则「良田 66 块」永远不减少，用户会以为系统没记住他送过什么。
   */
  const isDispatched = (b: HighlightBlock) =>
    isPastureDispatched(b, { workshopQueueSet, pastureTradeSet, landedMap })
  const dispatchedCards = sortCmp(pastureBlocks.filter((b) => curatedSet.has(b.id) && isDispatched(b)), pastureSort)

  /** 良田「畦」视图：按主题分畦。口径是**整块田**（含计划中 / 已分发），
   *  因为"哪一畦最厚、哪一畦最久没动"要按整个良田看，只看剩余待分发会失真。 */
  const [openBeds, setOpenBeds] = React.useState<Set<string>>(new Set())
  const beds = React.useMemo(() => {
    const m = new Map<string, { list: HighlightBlock[]; disp: number }>()
    for (const b of pastureBlocks) {
      if (!curatedSet.has(b.id)) continue
      const theme = (b.theme ?? '').trim() || '未分畦'
      if (!m.has(theme)) m.set(theme, { list: [], disp: 0 })
      const e = m.get(theme)!
      e.list.push(b)
      if (isDispatched(b)) e.disp += 1
    }
    return Array.from(m.entries())
      .map(([theme, e]) => ({
        theme,
        list: e.list,
        total: e.list.length,
        disp: e.disp,
        // 最久没动 = 畦内最早进来的那块等了多少天（越久越该先处理）
        oldest: e.list.reduce((mx, b) => Math.max(mx, Math.floor((nowTick - (b.createdAt ?? nowTick)) / 86400000)), 0),
      }))
      .sort((a, b) => b.oldest - a.oldest || b.total - a.total)
  }, [pastureBlocks, curatedSet, workshopQueueSet, pastureTradeSet, landedMap, nowTick])

  /** 卡片角标：池内卡的两个去向外显 —— 已送工坊 / 已送集市。
   *  HZ-07：右上 ☰ 也放进这一行（原先它独占卡底一整行，看着像"被挤下去"）。
   *  整行 nowrap，窄屏不会把「待你过手」压成逐字竖排。 */
  /**
   * T2.3 复筛卡只留两件事：**过**（进良田等被用）/ **不过**（放走，7 天内可找回）。
   * 去向（送工坊 / 送集市）不在这儿选 —— 那一步属于良田（T4.1），
   * 这一页只回答一个问题："这块真值得用吗"。
   */
  /** P3 动效：过/不过先让卡片左右滑出 200ms 再真正执行，失败时恢复原位（不留一张透明卡） */
  const slideAway = (e: React.MouseEvent<HTMLButtonElement>, dir: 'right' | 'left', run: () => void) => {
    const card = e.currentTarget.closest('.fm-card') as HTMLElement | null
    if (!card || card.classList.contains('fm-card--sliding')) return
    const cls = dir === 'right' ? 'fm-card--slide-right' : 'fm-card--slide-left'
    card.classList.add('fm-card--sliding', cls)
    const restore = () => card.classList.remove('fm-card--sliding', cls)
    window.setTimeout(() => { try { Promise.resolve(run()).catch(restore) } catch { restore() } }, 200)
  }
  const cardActions = (b: HighlightBlock) => {
    if (curatedSet.has(b.id)) {
      // T4.1：过了复筛才谈去向 —— 良田卡就地分发。撤回 / 编辑 / 旧料 / 移出 / 丢弃都在 ⋯ 里，
      // 卡面只留一个主色按钮（方案 §〇 铁律 2）。
      return (<>
        <button className="fm-btn primary" title="造：送进工坊，和别的块拼成一段" onClick={() => addToWorkshop([b.id])} disabled={busy}>🛠 造</button>
        <button className="fm-btn ghost" title="换：挂上「计划引用」牌去集市，写进正文时换成引用" onClick={() => sendToMarket([b.id])} disabled={busy || pastureTradeSet.has(b.id)}>🛒 换</button>
        <span className="fm-card-actions-more">{renderPastureMenu(b)}</span>
      </>)
    }
    return (<>
      <button className="fm-btn primary" title="过了复筛：进良田，等被用（造 / 换 / 答）；没主题会先问一句" onClick={(e) => slideAway(e, 'right', () => void passCurateBlock(b))} disabled={busy}>✓ 过</button>
      <button className="fm-btn ghost" title="不过：放走，7 天内能在旧料找回" onClick={(e) => slideAway(e, 'left', () => void discardBlock(b.id))} disabled={busy}>✕ 不过</button>
      <span className="fm-card-actions-more">{renderPastureMenu(b)}</span>
    </>)
  }

  /** 卡片角标：**只放去向**（工坊中 / 待引用）。
   *  状态一律交给 ManorCard 顶部的七态 pill —— 同一件事在两张皮上说两遍，
   *  正是"看不出这块在哪"的根源（整改方案 §〇 铁律 1）。没有去向就整行不渲染。 */
  const cardBadges = (b: HighlightBlock) => {
    const inWs = workshopQueueSet.has(b.id)
    const inTrade = pastureTradeSet.has(b.id)
    if (!inWs && !inTrade) return null
    return (
      <div className="fm-badge-row">
        {inWs ? <span className="fm-badge fm-badge--ws">🛠 工坊中</span> : null}
        {inTrade ? <span className="fm-badge fm-badge--trade">🛒 待引用</span> : null}
      </div>
    )
  }

  /** 一张良田/复筛卡：四个视图共用同一套 props，别在每个分支里抄一遍 */
  const renderCard = (b: HighlightBlock) => (
    <ManorCard
      key={b.id}
      b={b}
      accent={pastureAccent(b)}
      top={pastureCardTop(b)}
      collapsible={longCollapse}
      subtitle={pathPillsRest(b) ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}><span style={{ opacity: 0.6, marginRight: '4px' }}>来源</span>{pathPillsRest(b)}</div> : undefined}
      onNavigate={onNavigate}
      selected={pastureSelMode ? pastureSelected.has(b.id) : false}
      onSelect={pastureSelMode ? () => togglePastureSel(b.id) : undefined}
      badges={cardBadges(b)}
      actions={cardActions(b)}
    />
  )

  /**
   * 复筛区与分界线抽成常量：良田的视图模式（平铺 / 畦 / 按途径 / 按文档）只决定"下半怎么排"，
   * 不该把上半的复筛区弄丢 —— 之前切到畦视图，复筛区会整块消失。
   */
  /** 当前筛选的一句话摘要：筛选维度分组后，用户需要一眼知道"我现在看的是哪一档" */
  const FILTER_LABELS: Record<string, string> = { all: '全部', curate: '待复筛', curated: '已留下', trade: '待引用', plan: '计划中', treasure: '高分未用' }
  const filterSummary = (() => {
    const pathLabel = FILTER_LABELS[pathFilter] ?? (PASTURE_PATHS.find((p) => p.key === pathFilter)?.label ?? pathFilter)
    const tagLabel = pathTags.length > 0
      ? '途径：' + pathTags.map((k) => PASTURE_PATHS.find((p) => p.key === k)?.label ?? k).join(' / ')
      : ''
    const srcLabel = srcFilter === 'auto' ? '来源：自动过闸' : srcFilter === 'field' ? '来源：初筛直留' : ''
    return [pathLabel, tagLabel, srcLabel].filter(Boolean).join(' · ')
  })()
  const hasAnyFilter = pathFilter !== 'all' || srcFilter !== 'all' || pathTags.length > 0
  const clearAllFilters = () => { setPathFilter('all'); setSrcFilter('all'); setPathTags([]) }

  const jumpToFieldZone = () => {
    const el = document.getElementById('fm-sec-pasture-field')
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  /**
   * B1（2026-11-21）：首屏先回答「现在该做什么」，而不是先摆八格数字。
   * 数字只说明「有什么」，回答不了「我该先做哪件」；这里按
   * 待复筛 → 良田闲置 → 都不适用 的顺序给**唯一**主 CTA。
   */
  const pendingHigh = pendingCards.filter((b) => (healthScoreMap.get(b.id) ?? 0) >= 85).length
  const keptUnused = keptCards.filter((b) => !b.referenceCount).length
  const todayHint = pendingCards.length > 0
    ? {
        tone: 'act',
        head: pendingHigh > 0
          ? `有 ${pendingCards.length} 块待复筛，其中 ${pendingHigh} 块健康分 ≥85`
          : `有 ${pendingCards.length} 块待复筛`,
        body: pendingHigh > 0 ? '先过掉高分那批，剩下的不急着处理。' : '一次过一块，过完就进良田等被用。',
        cta: pendingHigh > 0 ? '⚡ 只看高分待复筛' : '▶ 开始复筛',
        run: () => { setPathFilter('curate'); setPastureSort(pendingHigh > 0 ? 'health' : 'created') },
      }
    : keptCards.length > 0
      ? {
          tone: 'use',
          head: `复筛清空了 —— 良田 ${keptCards.length} 块待分发`,
          body: keptUnused > 0 ? `其中 ${keptUnused} 块还从没被引用过，挑一块去造。` : '都在用了，等新块进田。',
          cta: keptUnused > 0 ? '🛠 去良田挑一块' : '🌾 看良田',
          run: () => { setPathFilter(keptUnused > 0 ? 'curated' : 'all') },
        }
      : null

  const gateZoneJsx = (
    <div className="fm-zone fm-zone--gate2" id="fm-sec-gate2">
      <div className="fm-zone-head">
        <span className="fm-zone-title">📥 复筛 · 还没过二筛</span>
        <span className="fm-count">{pendingCards.length}</span>
        <span className="fm-zone-hint">过 → 进良田等被用；不过 → 放走（7 天内旧料可找回）</span>
      </div>
      {pendingCards.length === 0
        ? <FieldEmptyState icon="🌾" text="没有待复筛的块：初筛还没留下卡" actionLabel="去初筛" onAction={jumpToFieldZone} />
        : <div className="fm-masonry">{pendingCards.map(renderCard)}</div>}
    </div>
  )
  const gateBandJsx = (
    <div className="fm-gate-band" role="button" tabIndex={0}
      onClick={jumpToFieldZone}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jumpToFieldZone() } }}
      title="线上是还没过二筛的；线下是已过二筛的良田。点一下跳到良田">
      <span className="fm-gate-line" />
      <span className="fm-gate-txt">✅ 过了二筛 ↓ 良田 {keptCards.length} 块</span>
      <span className="fm-gate-line" />
      <span className="fm-gate-arrow">▼</span>
    </div>
  )

  return (
    <div className="fm-section fm-section--pasture" id="fm-sec-pasture">
      <div className="fm-tabpane" data-tab="pasture">
        <PanelHeader
          badge="⚖"
          title="复筛 · 良田"
          subtitle={<>上半「复筛」只判值不值得用；下半「良田」只做分发：造 / 换 / 答 <span className="fm-deco">🌿 🌾 ☁️ 🌱 🌻</span></>}
          count={<>📥 复筛 {pendingCards.length} · 🌾 良田 {keptCards.length}</>}
          actions={pastureBlocks.length > 0 ? <button className="fm-btn" onClick={() => { setPastureSelMode(!pastureSelMode); if (pastureSelMode) setPastureSelected(new Set()) }}>{pastureSelMode ? '✓ 完成多选' : '☑ 多选'}</button> : undefined}
          more={[{ title: '📖 批量翻阅', onClick: () => setBatch({ open: true, mode: 'pasture' }) }]}
        />
        {/* B1（2026-11-21）：首屏第一块回答「现在该做什么」，指标条退到它后面 */}
        {todayHint && (
          <div className={`fm-today fm-today--${todayHint.tone}`}>
            <div className="fm-today-main">
              <div className="fm-today-head">{todayHint.head}</div>
              <div className="fm-today-body">{todayHint.body}</div>
            </div>
            <button className="fm-btn primary" onClick={todayHint.run}>{todayHint.cta}</button>
          </div>
        )}
        <div className="fm-insight fm-insight--pasture"><span className="fm-insight-ico">⚖</span><span className="fm-insight-txt">池内共 <b>{pastureBlocks.length}</b> 块：📥 复筛 <b>{pendingCards.length}</b> 块（卡底点「✓ 过」即过二筛）· 🌾 良田 <b>{keptCards.length}</b> 块待分发（送 🛠 工坊 / 🛒 集市 / ❓ 问题台）</span></div>
        {/* 「🧭 计划中」不属于复筛：计划引用是集市的方向牌，只有已过二筛的良田块才可能有。
            2026-11-01 整改：整块下沉到下面的「良田区」，复筛区不再出现任何计划引用元素。 */}
        <div className="fm-subhead" style={{ marginTop: 0 }}>📦 卡片 <span className="fm-count">{pastureReserveFiltered.length}</span></div>
        <div className="fm-statbar">
          <span className="fm-staton"><b>{pastureBlocks.length}</b> 良田</span>
          <span className="fm-staton"><b>{pastureAutoCount}</b> 自动入栏</span>
          <span className="fm-staton"><b>{pastureFieldCount}</b> 初筛直留</span>
          <span className="fm-staton"><b>{plannedDirs.length}</b> 引用方向</span>
          <span className="fm-staton" style={{ background: 'rgba(139,92,246,.12)', borderColor: 'rgba(139,92,246,.4)' }}><b>{pastureTradeSet.size}</b> 🛒 待引用</span>
          {decayedSet.size > 0 && <span className="fm-staton" style={{ background: 'color-mix(in srgb, var(--text-muted) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--text-muted) 40%, transparent)', color: 'var(--text-muted)' }}><b>{decayedSet.size}</b> 🥀 衰减(沉底)</span>}
          <span className="fm-staton" style={{ background: 'rgba(168,85,247,.1)', borderColor: 'rgba(168,85,247,.28)' }}><b>{selected.length}</b> 🧺 已入工坊原料</span>
          {pasturePlanned.length > 0 && (() => {
            let landed = 0
            for (const r of pasturePlanned) if (landedMap.get(r.id)) landed++
            const pending = pasturePlanned.length - landed
            return (<>
              <span className="fm-staton" style={{ background: 'color-mix(in srgb, var(--text-success) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--text-success) 40%, transparent)' }}><b>{landed}</b> 🟢 已落地</span>
              <span className="fm-staton" style={{ background: 'color-mix(in srgb, var(--text-warning) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--text-warning) 40%, transparent)' }}><b>{pending}</b> 🟡 待嵌入</span>
            </>)
          })()}
        </div>
        <div className="fm-flow">
          <span className="fm-flow-step">📥 进良田（自动过闸 / 初筛直留 / 手挑）</span>
          <span className="fm-flow-arrow">→</span>
          <span className="fm-flow-step">⚖ 复筛：过 / 不过</span>
          <span className="fm-flow-arrow">→</span>
          <span className="fm-flow-step">🧭 去向在良田里选</span>
        </div>

        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="fm-input" placeholder="🔍 搜索良田卡…" value={pastureSearch} onChange={(e) => setPastureSearch(e.target.value)} style={{ flex: 1, minWidth: '140px', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', color: 'var(--text-normal)' }} />
          <select className="fm-input" value={pastureSort} onChange={(e) => setPastureSort(e.target.value)} style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', color: 'var(--text-normal)' }}>
            <option value="created">按创建时间</option>
            <option value="health">按健康分</option>
            <option value="source">按来源(自动优先)</option>
          </select>
        </div>
        {pastureSelMode && pastureSelected.size > 0 && (
          <div className="fm-selbar" style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap', alignItems: 'center', position: 'sticky', bottom: '8px', zIndex: 5, padding: '8px 10px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', boxShadow: '0 -2px 10px rgba(0,0,0,.14)' }}>
            <span className="fm-count">已选 {pastureSelected.size}</span>
            <button className="fm-btn primary" title="把选中的块批量送进工坊原料" onClick={() => { addToWorkshop(Array.from(pastureSelected)); setPastureSelected(new Set()) }}>🛠 送工坊</button>
            <button className="fm-btn primary" title="批量挂上「计划引用」牌送集市，等待被引用" onClick={() => { sendToMarket(Array.from(pastureSelected)); setPastureSelected(new Set()) }}>🛒 送集市</button>
            <button className="fm-btn ghost" title="批量退回初筛" onClick={async () => { const ids = Array.from(pastureSelected); for (const id of ids) await moveOutPasture(id); new Notice('已批量退回初筛 ' + ids.length + ' 块'); setPastureSelected(new Set()) }}>退回初筛</button>
            {/* 「计划引用」整条链路归集市（用户 2026-11-01 定）：这里不再出现，免得同一件事两个入口 */}
            <button className="fm-btn ghost" onClick={() => setPastureSelected(new Set())}>取消</button>
          </div>
        )}
        {/* 2026-11-01 §五 筛选维度重组：原来 20 颗 chip 平铺，因为「状态 / 质量 / 来源 / 途径 / 分组」
            五种维度混在一排。现在按维度分组、每组一行小标题；同组内同一时刻只亮一颗（切即替换），跨组叠加。
            上方常驻一行「当前筛选」，任何时候都知道自己在看什么。 */}
        <div className="fm-filter-cur">
          <span className="fm-filter-cur-t">筛选：{filterSummary}</span>
          {hasAnyFilter && (
            <button className="fm-btn ghost fm-filter-cur-x" onClick={clearAllFilters}>✕ 清空</button>
          )}
        </div>
        <div className="fm-fgroup">
          <span className="fm-fgroup-t">状态</span>
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'all' ? ' active' : '')} onClick={() => setPathFilter('all')}>全部 {pastureReserveActive.filter((b) => !workshopQueueSet.has(b.id)).length}</span>
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'curate' ? ' active' : '')} style={{ borderColor: pathFilter === 'curate' ? 'rgba(234,179,8,.6)' : undefined }} onClick={() => setPathFilter(pathFilter === 'curate' ? 'all' : 'curate')} title="过了初筛、还没过二筛的块">📥 待复筛 {pendingCurateCount}</span>
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'curated' ? ' active' : '')} style={{ borderColor: pathFilter === 'curated' ? 'rgba(234,179,8,.6)' : undefined }} onClick={() => setPathFilter(pathFilter === 'curated' ? 'all' : 'curated')} title="过了二筛、已经沉淀为优质资源的块（原「已沉淀」，与「已留下」是同一件事）">⭐ 已留下 {curatedCount}</span>
        </div>
        {/* HZ-09 + P2-3：低频筛选收进抽屉。首屏状态组只留「全部 / 待复筛 / 已留下」3 颗常用，
            「待引用 / 计划中」虽属状态，但是低频出口视角，移进抽屉；筛选摘要行始终显示当前状态，无信息损失。 */}
        <details className="fm-filter-more">
          <summary>
            ⚙️ 筛选 ▾ 质量 · 来源 · 途径 · 分组 · 待引用/计划（低频，默认收起）
          </summary>
          <div className="fm-fgroup">
            <span className="fm-fgroup-t">其它状态</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'trade' ? ' active' : '')} style={{ borderColor: pathFilter === 'trade' ? 'color-mix(in srgb, var(--text-muted) 60%, transparent)' : undefined }} onClick={() => setPathFilter(pathFilter === 'trade' ? 'all' : 'trade')}>🛒 待引用 {pastureTradeSet.size}</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'plan' ? ' active' : '')} style={{ borderColor: pathFilter === 'plan' ? 'color-mix(in srgb, var(--text-warning) 70%, transparent)' : undefined }} onClick={() => setPathFilter(pathFilter === 'plan' ? 'all' : 'plan')} title="已归入引用方向的块（方向本身在集市里管理）">🧭 计划中 {pasturePlanned.length}</span>
          </div>
          <div className="fm-fgroup">
            <span className="fm-fgroup-t">质量</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathFilter === 'treasure' ? ' active' : '')} style={{ borderColor: pathFilter === 'treasure' ? 'color-mix(in srgb, var(--text-success) 60%, transparent)' : undefined }} onClick={() => setPathFilter(pathFilter === 'treasure' ? 'all' : 'treasure')} title="健康分 ≥ 85 且还没送进工坊的块">💎 高分未用 {pastureReserve.filter((b) => (healthScoreMap.get(b.id) ?? 0) >= 85 && !workshopQueueSet.has(b.id)).length}</span>
          </div>
          <div className="fm-fgroup">
            <span className="fm-fgroup-t">来源</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (srcFilter === 'all' ? ' active' : '')} onClick={() => setSrcFilter('all')}>全部</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (srcFilter === 'auto' ? ' active' : '')} style={{ borderColor: srcFilter === 'auto' ? 'color-mix(in srgb, var(--text-muted) 70%, transparent)' : undefined }} onClick={() => setSrcFilter('auto')} title="命中自动过闸规则直接进复筛的块">自动过闸 {pastureAutoCount}</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (srcFilter === 'field' ? ' active' : '')} style={{ borderColor: srcFilter === 'field' ? '#5aa88c' : undefined }} onClick={() => setSrcFilter('field')} title="初筛点了「留下」才进来的块">初筛直留 {pastureFieldCount}</span>
          </div>
          <div className="fm-fgroup">
            <span className="fm-fgroup-t">进入途径 <span style={{ opacity: 0.55, fontWeight: 400 }}>（可多选）</span></span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }}
              className={'fm-chip' + (pathTags.length === 0 ? ' active' : '')}
              onClick={() => setPathTags([])}
            >全部途径</span>
            {PASTURE_PATHS.map((p) => {
              const on = pathTags.includes(p.key)
              return (
                <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }}
                  key={p.key}
                  className={'fm-chip' + (on ? ' active' : '')}
                  style={{ borderColor: on ? p.color : undefined }}
                  onClick={() => setPathTags((prev) => prev.includes(p.key) ? prev.filter((k) => k !== p.key) : [...prev, p.key])}
                  title="可多选：几个途径之间是「或」，与上面的状态 / 来源是「且」"
                >
                  {p.icon} {p.label} {pathCounts[p.key] || 0}
                </span>
              )
            })}
          </div>
          <div className="fm-fgroup">
            <span className="fm-fgroup-t">分组</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathView === 'byBed' ? ' active' : '')} onClick={() => setPathView('byBed')} title="按主题分畦：一眼看哪一畦最厚、哪一畦最久没动">🌱 畦</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathView === 'flat' ? ' active' : '')} onClick={() => setPathView('flat')}>平铺</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathView === 'byPath' ? ' active' : '')} onClick={() => setPathView('byPath')}>按进入途径</span>
            <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-chip' + (pathView === 'byFile' ? ' active' : '')} onClick={() => setPathView('byFile')}>按来源文档</span>
          </div>
        </details>
        {/* 平铺/畦视图各自给空态，这里只兜底两种分组视图 */}
        {pastureReserveFiltered.length === 0 && (pathView === 'byPath' || pathView === 'byFile') && <FieldEmptyState icon="🏡" text="该筛选条件下没有良田卡" actionLabel="清除筛选" onAction={clearAllFilters} />}
        {pathView === 'byBed' ? (<>
          {gateZoneJsx}
          {gateBandJsx}
          <div style={{ marginTop: '8px' }}>
            {beds.length === 0 && <FieldEmptyState icon="🌱" text="还没有良田卡片：复筛过的卡有了主题才会长出畦" actionLabel="去复筛" onAction={() => { setPathFilter('curate'); setPathTags([]) }} />}
            <div className="fm-bedgrid">
              {beds.map((bed) => {
                const open = openBeds.has(bed.theme)
                const pendingInBed = bed.list.filter((b) => !isDispatched(b))
                const toggle = () => setOpenBeds((s) => { const n = new Set(s); if (n.has(bed.theme)) n.delete(bed.theme); else n.add(bed.theme); return n })
                const temp = bed.oldest > 21 ? ' ice' : bed.oldest > 14 ? ' hot' : bed.oldest > 7 ? ' warm' : ' fresh'
                return (
                  <div key={bed.theme} className={'fm-bed' + (open ? ' is-open' : '')}>
                    <div className="fm-bed-head" role="button" tabIndex={0} onClick={toggle}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}
                      title="点开看这一畦里还没发出去的块">
                      <span className="fm-bed-ico">{open ? '▾' : '▸'}</span>
                      <span className="fm-bed-title">🌱 {bed.theme}</span>
                      <span className="fm-count">{bed.total}</span>
                      <span className={'fm-bed-age' + temp} title="这一畦里最久没动的一块已经等了多久">最久 {bed.oldest} 天</span>
                    </div>
                    <div className="fm-bed-meta">
                      待分发 {bed.total - bed.disp}
                      {bed.disp > 0 ? <span> · 已分发 {bed.disp}</span> : null}
                    </div>
                    {/* 整畦批量分发：一次把这一畦还没发出去的块推出去，不用先多选再点 */}
                    {pendingInBed.length > 0 && (
                      <div className="fm-bed-actions">
                        <button className="fm-btn primary" disabled={busy}
                          title={'把这一畦还没发出去的 ' + pendingInBed.length + ' 块全部送进工坊当原料'}
                          onClick={() => {
                            if (pendingInBed.length > 1 && !window.confirm('把这一畦的 ' + pendingInBed.length + ' 块全部送进工坊？')) return
                            addToWorkshop(pendingInBed.map((b) => b.id))
                          }}>🛠 送工坊 {pendingInBed.length}</button>
                        <button className="fm-btn ghost" disabled={busy}
                          title={'把这一畦还没发出去的 ' + pendingInBed.length + ' 块全部挂上「计划引用」牌送集市'}
                          onClick={() => {
                            if (pendingInBed.length > 1 && !window.confirm('把这一畦的 ' + pendingInBed.length + ' 块全部挂去集市待交易？')) return
                            void sendToMarket(pendingInBed.map((b) => b.id))
                          }}>🛒 上集市 {pendingInBed.length}</button>
                      </div>
                    )}
                    {open && (pendingInBed.length === 0
                      ? <FieldEmptyState icon="📤" text="这一畦的卡都发出去了" actionLabel="看全部" onAction={clearAllFilters} />
                      : <div className="fm-masonry fm-bed-blocks">{pendingInBed.map(renderCard)}</div>)}
                  </div>
                )
              })}
            </div>
          </div>
        </>) : pathView === 'flat' ? (
          <SectionBody mode={pastureLayout} itemsLen={pastureReserveFiltered.length} win={pastureWin} setWin={setPastureWin} collapsed={pastureCollapsed} setCollapsed={setPastureCollapsed}>
            {gateZoneJsx}
            {gateBandJsx}

              {/* ── 良田区：过了两次筛，只做分发 ── */}
              <div className="fm-zone fm-zone--field" id="fm-sec-pasture-field">
                <div className="fm-zone-head">
                  <span className="fm-zone-title">🌾 良田 · 待分发</span>
                  <span className="fm-count">{keptCards.length}</span>
                  <span className="fm-zone-hint">造（工坊）/ 换（集市）/ 答（问题台）</span>
                </div>
                {pasturePlanned.length > 0 && (
                  <div style={{ marginBottom: '10px' }}>
                    <div className="fm-subhead" style={{ marginTop: 0 }}>🧭 计划中（已归入引用方向）<span className="fm-count">{pasturePlanned.length}</span></div>
                    <div className="fm-masonry">
                      {pasturePlanned.map((b) => (
                        <ManorCard
                          key={b.id}
                          b={b}
                          accent={pastureAccent(b)}
                          top={pastureCardTop(b)}
                          collapsible={longCollapse}
                          subtitle={<div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}><span style={{ opacity: 0.6, marginRight: '4px' }}>已归入</span>{plannedRefs.filter((r) => r.blockId === b.id).flatMap((r) => (r.directions && r.directions.length ? r.directions : ['未命名方向']).map((d) => <span key={d} className="fm-pill" style={{ background: 'color-mix(in srgb, var(--text-warning) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--text-warning) 40%, transparent)' }}>{d}</span>))}{landedMap.has(b.id) && (<span className={landedMap.get(b.id) ? 'fm-pill fm-pill--landed' : 'fm-pill fm-pill--pending'}>{landedMap.get(b.id) ? '🟢 已落地' : '🟡 待嵌入'}</span>)}</div>}
                          onNavigate={onNavigate}
                          badges={cardBadges(b)}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {keptCards.length === 0
                  ? <FieldEmptyState icon="🌱" text="良田还空着：去复筛把卡留下来" actionLabel="去复筛" onAction={() => { setPathFilter('curate'); setPathTags([]) }} />
                  : <div className="fm-masonry">{keptCards.map(renderCard)}</div>}
                {/* 已分发：只给"送出去了什么、去哪了"，不再给分发按钮（避免重复分发） */}
                {dispatchedCards.length > 0 && (
                  <details className="fm-dispatched">
                    <summary>📤 已分发 <span className="fm-count">{dispatchedCards.length}</span><span className="fm-zone-hint">送出去的，不在这儿重复分发</span></summary>
                    <div className="fm-dispatched-list">
                      {dispatchedCards.slice(0, 80).map((b) => {
                        const toWs = workshopQueueSet.has(b.id)
                        const toTrade = pastureTradeSet.has(b.id)
                        const landed = landedMap.get(b.id) === true
                        const name = b.title || (b.content || '(无内容)').replace(/\s+/g, ' ').trim()
                        return (
                          <div key={b.id} className="fm-dispatched-row fm-card--dense" onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}
                            title={name.slice(0, 140)}>
                            <span className="fm-dispatched-name">{name.length > 40 ? name.slice(0, 40) + '…' : name}</span>
                            <span className="fm-dispatched-tags">
                              {toWs && <span className="fm-dispatched-tag">🛠 工坊</span>}
                              {toTrade && <span className="fm-dispatched-tag">🛒 集市</span>}
                              {landed && <span className="fm-dispatched-tag fm-dispatched-tag--ok">🟢 已落地</span>}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </details>
                )}
              </div>
          </SectionBody>
        ) : pathView === 'byPath' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
            {PASTURE_PATHS.filter((p) => (pathGroups[p.key]?.length ?? 0) > 0).map((p) => {
              const gpActive = pathTags.length === 1 && pathTags[0] === p.key
              return (
                <div key={p.key} className="fm-detail" style={{ marginTop: 0, borderLeft: '3px solid ' + p.color, ...(gpActive ? { background: p.color + '14', borderColor: p.color + '55' } : {}) }}>
                  <div style={{ fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }} onClick={() => toggleGroup(p.key)} title={'点击折叠/展开「' + p.label + '」'}>{collapsedGroups.has(p.key) ? '▸' : '▾'} {p.icon} {p.label} <span className="fm-count">{pathGroups[p.key].length}</span><span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} style={{ marginLeft: 'auto', fontSize: '11px', opacity: 0.7, cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setPathTags(gpActive ? [] : [p.key]) }}>{gpActive ? '✕ 取消' : '只看'}</span></div>
                  <div className="fm-masonry" style={{ marginTop: '8px', display: collapsedGroups.has(p.key) ? 'none' : undefined }}>
                    {pathGroups[p.key].map((b) => (
                      <ManorCard
                        key={b.id}
                        b={b}
                        accent={pastureAccent(b)}
                        top={pastureCardTop(b)}
                        collapsible={true}
                        subtitle={pathPillsRest(b) ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}><span style={{ opacity: 0.6, marginRight: '4px' }}>来源</span>{pathPillsRest(b)}</div> : undefined}
                        onNavigate={onNavigate}
                        selected={pastureSelMode ? pastureSelected.has(b.id) : false}
                        onSelect={pastureSelMode ? () => togglePastureSel(b.id) : undefined}
                        badges={cardBadges(b)}
                        actions={cardActions(b)}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
            {fileGroups.map(([f, list]) => (
              <div key={f} className="fm-detail" style={{ marginTop: 0, borderLeft: '3px solid color-mix(in srgb, var(--text-muted) 60%, transparent)' }}>
                <div style={{ fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }} onClick={() => toggleGroup(f)} title={'点击折叠/展开文档 ' + f}>{collapsedGroups.has(f) ? '▸' : '▾'} 文档 {f} <span className="fm-count">{list.length}</span></div>
                <div className="fm-masonry" style={{ marginTop: '8px', display: collapsedGroups.has(f) ? 'none' : undefined }}>
                  {list.map((b) => (
                    <ManorCard
                      key={b.id}
                      b={b}
                      accent={pastureAccent(b)}
                      top={pastureCardTop(b)}
                      collapsible={true}
                      subtitle={pathPillsRest(b) ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}><span style={{ opacity: 0.6, marginRight: '4px' }}>来源</span>{pathPillsRest(b)}</div> : undefined}
                      onNavigate={onNavigate}
                      selected={pastureSelMode ? pastureSelected.has(b.id) : false}
                      onSelect={pastureSelMode ? () => togglePastureSel(b.id) : undefined}
                      badges={cardBadges(b)}
                      actions={cardActions(b)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="fm-subhead" style={{ marginTop: '14px' }}>主题聚类（池内）<span className="fm-count">{pastureClusters.length}</span></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {pastureClusters.map((c) => (
            <button
              key={c.theme}
              className="fm-chip"
              style={{ ...btn, background: activeTheme === c.theme ? 'var(--interactive-accent)' : 'var(--interactive-normal)', color: activeTheme === c.theme ? 'var(--text-on-accent)' : 'var(--text-normal)' }}
              onClick={() => setActiveTheme(activeTheme === c.theme ? null : c.theme)}
            >
              {c.theme}（{c.list.length}）
            </button>
          ))}
        </div>
        {activeTheme && (
          <div className="fm-detail" style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {pastureByTheme.get(activeTheme)?.slice(0, 20).map((b) => (
              <div key={b.id} className="fm-detail-item" style={{ fontSize: '12px', cursor: 'pointer' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>
                · {b.title || ''}
              </div>
            ))}
          </div>
        )}

        <div className="fm-subhead" style={{ marginTop: '14px', cursor: 'pointer', userSelect: 'none' }} onClick={() => setCollapsedRecs(!collapsedRecs)} title="点击折叠/展开智能推荐">
          <span style={{ display: 'inline-block', transition: 'transform .15s ease', transform: collapsedRecs ? 'rotate(-90deg)' : 'none', marginRight: '4px' }}>▾</span>✨ 智能推荐（合成候选）{recs.length > 0 && <span className="fm-count" style={{ marginLeft: '6px' }}>{recs.length}</span>}
        </div>
        {!collapsedRecs && (recs.length === 0 ? <FieldEmptyState icon="🔗" text="暂无可配对的块：同主题 ≥2 块时才会推荐" actionLabel="看良田" onAction={clearAllFilters} /> :
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {/* 正文与「送工坊」原来同行 + 垂直居中：长正文被压成窄列，按钮像浮在文字上挡住内容。
                改成可换行：窄屏按钮另起一行右对齐（见 FieldManorView 注入的 .fm-rec 规则）。 */}
            {recs.map((r, i) => (
              <div key={i} className="fm-rec" style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12px' }}>
                {/* 这里不能写 inline flex:1（= flex-basis:0），否则窄屏永远不会换行：
                    换行判定看的是基准尺寸，basis 0 时永远"放得下"。flex 交给 .fm-rec-txt 的 CSS。 */}
                <span className="fm-rec-txt">
                  {r.a.title || r.a.content || '(无内容)'} + {r.b.title || r.b.content || '(无内容)'}
                  <span style={{ opacity: 0.6 }}> · {r.reason}</span>
                </span>
                <button className="fm-btn primary fm-rec-btn" style={btn} title="把这两块同主题的块送进工坊原料" onClick={() => addToWorkshop([r.a.id, r.b.id])} disabled={busy}>🛠 送工坊</button>
              </div>
            ))}
          </div>)}
        <div className="fm-subhead" style={{ marginTop: '14px' }}>🛠 工坊原料 <span className="fm-count">{selected.length}</span>
          <button className="fm-link-btn" style={{ marginLeft: 'auto' }} onClick={() => goTab('workshop')} title="切到「工坊」视图继续写作">去工坊写作 →</button>
        </div>
        {selected.length === 0
          ? <FieldEmptyState icon="🛠" text="工坊还没有原料：在良田点卡片菜单送工坊" actionLabel="去良田" onAction={jumpToFieldZone} />
          : <div className="fm-queue">{selectedBlocks.slice(0, 12).map((b) => (
              <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={b.id} className="fm-queue-chip" onClick={() => toggleSelect(b.id)} title="点此移出队列">{b.theme || b.id} · 已等待 {elapsedDays(wsAtMap.get(b.id) ?? 0, nowTick)}<span style={{ opacity: .6 }}> ✕</span></span>
            ))}{selected.length > 12 && <span className="fm-queue-chip" style={{ opacity: .6 }}>…等 {selected.length} 张</span>}</div>}
        <div className="fm-subhead" style={{ marginTop: '14px' }}>🛒 待引用队列 <span className="fm-count">{pastureTradeList.length}</span>
          <button className="fm-link-btn" style={{ marginLeft: 'auto' }} onClick={() => goTab('market')} title="切到「集市」给这些卡定方向">去集市定方向 →</button>
        </div>
        {pastureTradeList.length === 0
          ? <FieldEmptyState icon="🛒" text="还没有待引用的卡：在良田送集市后才会挂引用牌" actionLabel="去良田" onAction={jumpToFieldZone} />
          : <div className="fm-queue">{pastureTradeList.slice(0, 12).map((b) => (
              <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={b.id} className="fm-queue-chip fm-queue-chip--trade" onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)} title="定位到原文（到集市可归入方向）">{b.theme || b.title || b.id}</span>
            ))}{pastureTradeList.length > 12 && <span className="fm-queue-chip fm-queue-chip--trade" style={{ opacity: .6 }}>…等 {pastureTradeList.length} 张</span>}</div>}
      </div>
    </div>
  )
}
