import React, { useState, useMemo, useEffect } from 'react'
import { Menu } from 'obsidian'
import { MarketCard, DirectionPicker, PanelHeader } from '../panelsShared'
import { swallow } from '../../../utils/swallow'

export function MarketPanel(props: {
  plannedRefs: any
  citeMap: any
  landedMap: any
  openDoc: any
  /** 真正激活写作台侧栏（此前按钮只 openFile 打开 md，文案与行为不符） */
  openWritingDesk: any
  /** 各文档写作进度（字数/目标百分比），与写作台同源 */
  docProgress: any
  batchAssignDirection: any
  scanning: any
  marketSearch: any
  setMarketSearch: any
  plannedDirs: any
  activeDir: any
  dirEditMode: any
  pendingPlanned: any
  refSel: any
  busy: any
  presetDirs: any
  newPresetDir: any
  refDir: any
  refSelOpen: any
  refCardOpen: any
  softUsedIds: any
  blocks: any
  plugin: any
  refCandidates: any
  refSource: any
  candidateLimit: any
  recommendByDir: any
  workshopCandidates: any
  renamingDir: any
  renameInput: any
  workshopDocs: any
  expandedDir: any
  scanCitations: any
  setActiveDir: any
  dissolveDirection: any
  setDirEditMode: any
  removePlanRef: any
  removePlanned: any
  setRefSel: any
  toggleRefSel: any
  pastureAccent: any
  pastureCardTop: any
  onNavigate: any
  removePresetDir: any
  setNewPresetDir: any
  addPresetDir: any
  setRefDir: any
  assignDirection: any
  setRefSelOpen: any
  toggleRefCardOpen: any
  handleAssignDirection: any
  setRefSource: any
  setCandidateLimit: any
  addToWorkshop: any
  setRenamingDir: any
  setRenameInput: any
  renameDirection: any
  newDocAndBind: any
  bindDoc: any
  unbindDoc: any
  bindBlockDoc: any
  toggleExpandDir: any
  openFullTextView: any
  onEdit: any
  onOpenBatchBrowse: any
}) {
  const {
    plannedRefs, citeMap, landedMap, openDoc, openWritingDesk, docProgress, batchAssignDirection, scanning, plannedDirs, activeDir, dirEditMode, pendingPlanned,
    refSel, busy, presetDirs, newPresetDir, refDir, refSelOpen, refCardOpen, softUsedIds,
    blocks, plugin, refCandidates, refSource, candidateLimit, recommendByDir, workshopCandidates,
    renamingDir, renameInput, workshopDocs, expandedDir, scanCitations,
    setActiveDir, dissolveDirection, setDirEditMode, removePlanRef, removePlanned, setRefSel,
    toggleRefSel, pastureAccent, pastureCardTop, onNavigate, removePresetDir, setNewPresetDir,
    addPresetDir, setRefDir, assignDirection, setRefSelOpen, toggleRefCardOpen, handleAssignDirection,
    setRefSource, setCandidateLimit, addToWorkshop, setRenamingDir, setRenameInput, renameDirection,
    newDocAndBind, bindDoc, unbindDoc, bindBlockDoc, toggleExpandDir,
    openFullTextView, onEdit, onOpenBatchBrowse,
    marketSearch, setMarketSearch,
  } = props

  // ④ 集市搜索框：按标题 / 正文过滤待定方向与素材池
  const q = (marketSearch || '').trim().toLowerCase()
  const match = (b: any) => !q || ((b.title || '').toLowerCase().includes(q) || (b.content || '').toLowerCase().includes(q))

  // 集市内部三阶段切换（选料定方向 / 绑文章 / 写进正文），与顶层 5 视图分页风格一致
  const [marketStage, setMarketStage] = useState<'pick' | 'bind' | 'write'>('pick')
  /** 卡名兜底：title → 正文首行 → 占位。 */
  const cardName = (b: any): string =>
    String(b?.title || '').trim() || String(b?.content || '').replace(/\s+/g, ' ').trim().slice(0, 30) || '(无内容)'
  /** 正文预览：多数块的首行本身就是标题，直接渲染会重复一遍，故去掉重复首行 */
  const bodyText = (b: any): string => {
    const raw = String(b?.content || b?.title || '').replace(/\r\n/g, '\n').trim()
    if (!raw) return '(无正文)'
    const lines = raw.split('\n')
    if (lines.length > 1 && (lines[0] || '').trim() === cardName(b)) {
      const rest = lines.slice(1).join('\n').trim()
      if (rest) return rest
    }
    return raw
  }
  // 意向池：块上带「计划引用」标记（随搜索 q 重算，useMemo 缓存）
  const quickPlanBlocks = useMemo(() => (blocks || []).filter((b: any) => (b.planToCite || (b.tags || []).includes('计划引用')) && match(b)), [blocks, q])
  // 方向候选三层（来源分层，只在 DirectionPicker 弹层内分组展示，页面只出现一次）：
  //   ① 在用 —— plannedRefs 里已出现过的方向（用户真正的方向库）
  //   ② 预创 —— 集市「预设方向库」（pd.presetDirs）
  //   ③ 设置页 —— settings.directionTags（用户自定义；不再内置出厂默认，全部留空由用户自行添加）
  const BUILTIN_DIRS: string[] = []
  const clean = (v: any) => String(v ?? '').trim()
  const inUseDirs = useMemo(() => Array.from(new Set(((plannedDirs || []) as any[]).map((g: any) => clean(g?.direction)).filter(Boolean))), [plannedDirs])
  const presetList = useMemo(() => Array.from(new Set(((presetDirs || []) as any[]).map(clean).filter(Boolean))), [presetDirs])
  const settingDirs = useMemo(() => Array.from(new Set(((plugin?.settings?.directionTags || []) as any[]).map(clean).filter(Boolean))), [plugin?.settings?.directionTags])
  const usingBuiltinDirs = inUseDirs.length === 0 && presetList.length === 0 && settingDirs.length === 0
  /** 块 → 计划引用记录 映射：绑文章阶段每行用，避免 O(n²) 的 plannedRefs.find */
  const plannedByBlock = useMemo(() => {
    const m = new Map<string, any>()
    for (const r of (plannedRefs || [])) if (r.blockId) m.set(r.blockId, r)
    return m
  }, [plannedRefs])
  /** 块 → 已绑文档 映射：同上，避免 O(n²) */
  const docPathByBlock = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of (plannedRefs || [])) if (r.blockId && r.docPath) m.set(r.blockId, r.docPath)
    return m
  }, [plannedRefs])
  // 待选去处（去掉已选 + 命中搜索），随 q/refSel 重算
  const pastureCandidates = useMemo(() => (refCandidates || []).filter((b: any) => !refSel.includes(b.id) && match(b)), [refCandidates, refSel, q])
  const pendingList = useMemo(() => (pendingPlanned || []).filter(match), [pendingPlanned, q])

  // ── 已选反馈：让「我选了什么、下一步做什么」始终在视野里 ──
  /** 只看已选（跨来源）：切换「意向池 / 待选去处」后已选卡会离开当前列表，导致用户找不到自己选的东西 */
  const [onlySel, setOnlySel] = useState(false)
  const isSel = (id: string) => (refSel || []).includes(id)
  /** 已选卡（从全库 blocks 取，保证跨来源可见） */
  const selBlocks = useMemo(
    () => (refSel || []).map((id: string) => (blocks || []).find((b: any) => b.id === id)).filter(Boolean),
    [refSel, blocks],
  )
  /** 选择被清空（已归入方向 / 手动清空）时，「仅看已选」自动关闭 */
  useEffect(() => { if ((refSel || []).length === 0) setOnlySel(false) }, [refSel])
  /** 已选置顶（稳定排序：只在已选/未选之间分组，组内保持原序） */
  const selFirst = (list: any[]) => ((refSel || []).length === 0 ? list : [...list].sort((a, b) => (isSel(a.id) ? 0 : 1) - (isSel(b.id) ? 0 : 1)))
  /** 当前网格要展示的卡：已选置顶；「仅看已选」时跨来源只列已选 */
  const gridPlanList = onlySel ? selBlocks : selFirst(quickPlanBlocks)
  const gridPastureList = onlySel ? selBlocks : selFirst(pastureCandidates.slice(0, candidateLimit))

  /** 已经引用判定 */
  const isCited = (blockId: string): boolean => {
    if (landedMap && landedMap.get(blockId)) return true
    const back = (citeMap && citeMap[blockId] && citeMap[blockId].back) || []
    if (back.length > 0) return true
    return !citeMap ? !!(softUsedIds && softUsedIds.has && softUsedIds.has(blockId)) : false
  }
  const decidedCount = plannedRefs.filter((r: any) => !!r.docPath).length
  const citedCount = plannedRefs.filter((r: any) => isCited(r.blockId)).length

  const scrollTo = (id: string) => {
    try { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch (_) {
      /* 忽略 */
      swallow('components/field-manor/panels/market:silent', _)
    }
  }
  /** 跳到某个方向分组：切到「绑文章」阶段、展开该方向并定位 */
  const gotoDir = (dir: string) => {
    setMarketStage('bind')
    setActiveDir(dir)
    setTimeout(() => scrollTo('fm-dir-' + dir), 90)
  }
  /** 方向索引点击：展开该方向并滚过去（本就在绑文章阶段，不再切阶段） */
  const jumpToDir = (dir: string) => {
    setActiveDir(dir)
    setMarketStage('bind')
    setTimeout(() => scrollTo('fm-dir-' + dir), 90)
  }
  /** 文章分组的锚点 id：顶部文章索引点一下滚到该分组 */
  const docAnchorId = (docPath: string) => 'fm-doc-' + encodeURIComponent(docPath).replace(/%/g, '')

  /**
   * 「选文章」菜单（Obsidian 原生 Menu，比一排 select 清爽且不挤）。
   * 方向头传 onFollow=解绑；卡片传 onFollow=跟随方向。
   */
  const showDocMenu = (
    evt: React.MouseEvent,
    opts: { current: string; followLabel: string; onFollow?: () => void; onPick: (doc: string) => void; onNew: () => void },
  ) => {
    evt.stopPropagation()
    const menu = new Menu()
    if (opts.onFollow) menu.addItem((i) => i.setTitle(opts.followLabel).setIcon('corner-down-right').setChecked(!opts.current).onClick(() => opts.onFollow!()))
    menu.addSeparator()
    if ((workshopDocs || []).length === 0) menu.addItem((i) => i.setTitle('（写作台还没有产出文章）').setDisabled(true))
    ;(workshopDocs || []).forEach((d: string) => {
      menu.addItem((i) => i.setTitle(d.split('/').pop() || d).setChecked(opts.current === d).onClick(() => opts.onPick(d)))
    })
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('＋ 新建文章并绑定…').setIcon('plus').onClick(() => opts.onNew()))
    menu.showAtMouseEvent(evt.nativeEvent)
  }

  /** 方向行的「⋯」：送加工区 / 推荐送加工区 / 改名 / 解散 —— 低频动作全收进菜单，方向行只留一个按钮 */
  const showDirMenu = (evt: React.MouseEvent, g: any, rec: any[]) => {
    evt.stopPropagation()
    const menu = new Menu()
    menu.addItem((i) => i.setTitle('🧺 本方向全部送加工区').setIcon('package').onClick(() => void addToWorkshop(g.list.map((b: any) => b.id))))
    if (rec.length > 0) {
      menu.addItem((i) => i.setTitle('✨ 推荐送加工区（同主题 ' + rec.length + ' 张）').setIcon('sparkles').onClick(() => void addToWorkshop(rec.map((b: any) => b.id))))
    }
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('✎ 重命名方向').setIcon('pencil').onClick(() => { setRenamingDir(g.direction); setRenameInput(g.direction) }))
    menu.addItem((i) => i.setTitle('💥 解散方向').setIcon('trash').onClick(() => {
      if (window.confirm('确定解散方向「' + g.direction + '」？该方向下的归组关系将解除（不影响原卡片）。')) void dissolveDirection(g.direction)
    }))
    menu.showAtMouseEvent(evt.nativeEvent)
  }

  /** 卡片「⋯」：跟随方向 / 单独改绑 / 新建 / 看全文 / 定位原文 / 移出计划引用 */
  const showBlockMenu = (evt: React.MouseEvent, b: any, own: string, boundDoc: string) => {
    evt.stopPropagation()
    const menu = new Menu()
    const followName = boundDoc ? boundDoc.split('/').pop() : '方向未绑文章'
    menu.addItem((i) => i.setTitle('⤵ 跟随方向（' + followName + '）').setIcon('corner-down-right').setChecked(!own).onClick(() => void bindBlockDoc(b.id, '')))
    menu.addSeparator()
    if ((workshopDocs || []).length === 0) menu.addItem((i) => i.setTitle('（写作台还没有产出文章）').setDisabled(true))
    ;(workshopDocs || []).forEach((d: string) => {
      menu.addItem((i) => i.setTitle(d.split('/').pop() || d).setChecked(own === d).onClick(() => void bindBlockDoc(b.id, d)))
    })
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('＋ 新建文章并绑定…').setIcon('plus').onClick(() => void newDocAndBind(null, b.id)))
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('👁 查看全文').setIcon('eye').onClick(() => openFullTextView?.(cardName(b), b.content || b.title || '')))
    menu.addItem((i) => i.setTitle('🎯 定位原文').setIcon('target').onClick(() => onNavigate(b.filePath, b.lineNumber, b.id)))
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('移出计划引用').setIcon('trash').onClick(() => {
      if (window.confirm('把这张卡移出计划引用？\n卡片本身不会被删除。')) void removePlanned(b.id)
    }))
    menu.showAtMouseEvent(evt.nativeEvent)
  }

  // ===== 集市↔写作台联动：按产出文档聚合方向 + 引用进度 =====
  const docGroups = useMemo(() => {
    const m = new Map<string, { dirs: string[]; blockIds: string[] }>()
    for (const r of plannedRefs) {
      if (!r.docPath) continue
      if (!m.has(r.docPath)) m.set(r.docPath, { dirs: [], blockIds: [] })
      const g = m.get(r.docPath)!
      for (const d of (r.directions || [])) if (!g.dirs.includes(d)) g.dirs.push(d)
      if (!g.blockIds.includes(r.blockId)) g.blockIds.push(r.blockId)
    }
    return Array.from(m.entries())
      .map(([docPath, v]) => ({
        docPath,
        dirs: v.dirs,
        total: v.blockIds.length,
        cited: v.blockIds.filter((id) => isCited(id)).length,
      }))
      .sort((a, b) => b.total - a.total)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannedRefs, citeMap, landedMap, softUsedIds])

  /**
   * 绑文章阶段的行序：按「文章」聚合（块数多的文章靠前），未绑定的方向统一排在最后。
   * 扁平行 + 组头（group 与上一行不同即渲染组头），避免把每个方向块再包一层容器。
   */
  const UNBOUND_KEY = '__UNBOUND__'
  const bindRows = useMemo(() => {
    const bound = new Map<string, any[]>()
    const unbound: any[] = []
    for (const g of (plannedDirs || [])) {
      const paths = (g.list || []).map((b: any) => docPathByBlock.get(b.id)).filter((x: any) => !!x)
      if (paths.length === 0) { unbound.push(g); continue }
      const k = String(paths[0])
      if (!bound.has(k)) bound.set(k, [])
      bound.get(k)!.push(g)
    }
    const rows: { g: any; group: string; docBlocks: number }[] = []
    Array.from(bound.entries())
      .sort((a, b) => b[1].reduce((s, g) => s + g.list.length, 0) - a[1].reduce((s, g) => s + g.list.length, 0))
      .forEach(([doc, gs]) => gs.forEach((g) => rows.push({ g, group: doc, docBlocks: gs.reduce((s, x) => s + x.list.length, 0) })))
    unbound.forEach((g) => rows.push({ g, group: UNBOUND_KEY, docBlocks: 0 }))
    return rows
  }, [plannedDirs, docPathByBlock])
  const unboundCount = bindRows.filter((r) => r.group === UNBOUND_KEY).length

  const listedTotal = plannedRefs.length
  const citedRate = listedTotal ? Math.round((citedCount / listedTotal) * 100) : 0
  // ===== 闭环四段（术语统一：定方向 / 绑文章 / 写进正文）=====
  const stages: { id: string; emoji: string; label: string; n: any; rgb: string; tip: string; panel?: 'dirs' | 'docs' }[] = [
    { id: 'fm-sec-pending', emoji: '📭', label: '待定方向', n: pendingList.length, rgb: '245,158,11', tip: '已打 #计划引用 标记但还没定方向 —— 闭环第一步' },
    { id: 'fm-sec-dirs', emoji: '🧭', label: '已定方向', n: plannedRefs.length, rgb: '245,158,11', tip: '已归入写作方向', panel: 'dirs' },
    { id: 'fm-sec-docs', emoji: '📄', label: '已绑文章', n: decidedCount, rgb: '16,185,129', tip: '方向已绑定写作台的产出文章', panel: 'docs' },
    { id: 'fm-sec-docs', emoji: '✅', label: '已写进正文', n: citeMap ? citedCount : '—', rgb: '14,165,233', tip: '文章正文里真正写入了 ![[…#^hl-id]]，闭环完成', panel: 'docs' },
  ]

  return (
<>
      <div className="fm-section fm-section--market" id="fm-sec-market">
      <div className="fm-tabpane" data-tab="market">
        <PanelHeader
          badge="🛒"
          title="知识集市 · 引用闭环"
          subtitle="选料定方向 → 绑文章 → 写进正文（三段式闭环）"
          actions={<button className="fm-btn" onClick={scanCitations} disabled={scanning || plannedRefs.length === 0} title="重新扫描当前计划引用的回链 / 出链">{scanning ? '扫描中…' : '🔎 重新扫描引用'}</button>}
        />

        {/* 搜索框 */}
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '8px' }}>
          <input className="fm-input" value={marketSearch} onChange={(e) => setMarketSearch(e.target.value)} placeholder="🔍 搜索标题 / 正文…" style={{ flex: 1, minHeight: 'unset', height: '30px' }} />
          {marketSearch && <button className="fm-btn ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setMarketSearch('')} title="清空搜索">✕</button>}
        </div>

        {/* T6.2：原「闭环概览条」已删 —— 它的三个数字（挑/绑/写）与首页水位六格重复，
            集市里真正要看的只有下面那行「闭环完成度」，留着占首屏高度。 */}

        {/* 闭环总进度 */}
        <div style={{ fontSize: '11px', opacity: 0.78, marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
          <span>闭环完成度 <b style={{ color: 'var(--interactive-accent)' }}>{citedRate}%</b>（{citedCount}/{plannedRefs.length} 块已写进正文）</span>
          <span>{pendingList.length} 待定方向</span>
          <span>{plannedDirs.length} 方向</span>
          <span>{docGroups.length} 篇文章</span>
          <span>{unboundCount} 方向未绑文章</span>
        </div>

        {/* 我的方向 快速跳转 */}
        {plannedDirs.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '10px', marginBottom: '2px' }}>
            <span style={{ fontSize: '12px', opacity: 0.7, whiteSpace: 'nowrap' }}>我的方向：</span>
            {plannedDirs.map((g: any) => (
              <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={g.direction} className="fm-dir-chip" onClick={() => gotoDir(g.direction)} title="点击切换到「绑文章」阶段并定位该方向">
                {g.direction} <span className="fm-count">{g.list.length}</span>
                {dirEditMode && (
                  <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className="fm-dir-del" onClick={(e) => { e.stopPropagation(); dissolveDirection(g.direction) }} title="删除该方向">✕</span>
                )}
              </span>
            ))}
            <button className="fm-dir-edit" onClick={() => setDirEditMode((v: any) => !v)}>{dirEditMode ? '完成' : '管理'}</button>
          </div>
        )}

        {/* 新手向导：动态下一步 + 三步进度清单（解决"完全不知道该做什么"） */}
        {(() => {
          const totalPlanned = plannedRefs.length
          const boundCount = decidedCount
          const citedAll = citeMap ? citedCount : 0
          let current = 0
          if (totalPlanned === 0) current = 0
          else if (pendingList.length > 0) current = 1
          else if (boundCount < totalPlanned) current = 2
          else if (citedAll < boundCount) current = 3
          else current = 4
          const stepStage = (s: number) => (s <= 1 ? 'pick' : s === 2 ? 'bind' : 'write')
          const G = [
            { t: '选料定方向', d: '挑卡并入方向' },
            { t: '绑文章', d: '方向绑写作台文章' },
            { t: '写进正文', d: '块插入正文=✅' },
          ]
          const guideText = current === 0
            ? <>你还没有任何「计划引用」的卡。集市的作用是把高亮块<b>引用进你的文章</b>。→ 去「🔍 筛选」挑块，在卡片上点 <b>⚡ 计划引用</b>，它们会自动出现在这里。</>
            : current === 1
            ? <>现在做 <b>第一步</b>：下方「待定方向」勾选卡片 → 点出现的「🧭 选方向」把它们归入一个方向（可直接新建）。</>
            : current === 2
            ? <>现在做 <b>第二步</b>：在「绑文章」阶段，给每个方向选一篇写作台文章（卡片上的下拉「绑定写作台文档…」）。</>
            : current === 3
            ? <>现在做 <b>第三步</b>：打开写作台那篇文章，用「待嵌入」把块插入正文（写成 <code>![[…#^hl-id]]</code>），集市会自动标 ✅。</>
            : <>🎉 引用闭环已全部完成！所有绑定的块都已在正文里引用。</>
          const emoji = current === 0 ? '🚀' : current === 4 ? '🎉' : '①②③'[current - 1]
          return (
            <div style={{ marginTop: '10px', padding: '12px 14px', borderRadius: '12px', background: 'rgba(14,165,233,.08)', border: '1px solid rgba(14,165,233,.28)' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' }}>
                {G.map((s, i) => {
                  const n = i + 1
                  const cls = current === n ? 'now' : current > n ? 'done' : 'todo'
                  return (
                    <React.Fragment key={s.t}>
                      {i > 0 && <span style={{ opacity: 0.4 }}>→</span>}
                      <span style={{ fontSize: '12px', padding: '3px 10px', borderRadius: '999px', fontWeight: 600,
                        background: cls === 'now' ? 'var(--interactive-accent)' : cls === 'done' ? 'color-mix(in srgb, var(--text-success) 18%, transparent)' : 'var(--background-secondary)',
                        color: cls === 'now' ? 'var(--text-on-accent)' : cls === 'done' ? 'var(--color-green)' : 'var(--text-muted)',
                        border: '1px solid ' + (cls === 'now' ? 'transparent' : cls === 'done' ? 'color-mix(in srgb, var(--text-success) 40%, transparent)' : 'var(--background-modifier-border)') }}>
                        {cls === 'done' ? '✅ ' : '▶ '}{n}. {s.t}
                      </span>
                    </React.Fragment>
                  )
                })}
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                <span style={{ fontSize: '22px', lineHeight: 1 }}>{emoji}</span>
                <div style={{ flex: 1, fontSize: '13px', lineHeight: 1.6 }}>
                  <div style={{ fontWeight: 700, marginBottom: '2px' }}>{current === 0 ? '开始：先去挑卡' : current === 4 ? '闭环完成' : '现在该做'}</div>
                  <div style={{ opacity: 0.92 }}>{guideText}</div>
                </div>
                {current > 0 && current < 4 && (
                  <button className="fm-btn primary" style={{ fontSize: 12, padding: '4px 12px', whiteSpace: 'nowrap' }} onClick={() => setMarketStage(stepStage(current))}>👉 跳到这一步</button>
                )}
              </div>
            </div>
          )
        })()}
        {citeMap === null && plannedRefs.length > 0 && (
          <div className="fm-sub" style={{ marginTop: '6px' }}>进入集市已自动扫描，且在集市内编辑文档（写入 ![[…#^hl-id]]）会实时刷新。若显旧，点右上「🔎 重新扫描引用」手动刷新。</div>
        )}

        {/* 阶段切换条 */}
        <div className="fm-stagebar">
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-stage' + (marketStage === 'pick' ? ' active' : '')} onClick={() => setMarketStage('pick')}>① 选料定方向 <span className="fm-count">{(pendingList.length + (refSource === 'plan' ? quickPlanBlocks.length : refCandidates.length))}</span></span>
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-stage' + (marketStage === 'bind' ? ' active' : '')} onClick={() => setMarketStage('bind')}>② 绑文章 <span className="fm-count">{plannedDirs.length}</span></span>
          <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className={'fm-stage' + (marketStage === 'write' ? ' active' : '')} onClick={() => setMarketStage('write')}>③ 写进正文 <span className="fm-count">{docGroups.length || (citeMap ? citedCount : '—')}</span></span>
        </div>

        {/* ════════ 阶段1 选料定方向 ════════ */}
        {marketStage === 'pick' && (<>
          {/* 待定方向 */}
          <div className="fm-subhead" style={{ marginTop: '16px' }}>📭 第一步 · 待定方向 <span className="fm-count">{pendingList.length}</span></div>
          <div className="fm-sub" style={{ marginTop: 0, marginBottom: '8px' }}>已打 #计划引用 标记但还没定方向。勾选卡片，再用下方「定方向」统一归入。</div>
          {pendingList.length === 0 ? (
            <div className="fm-empty">暂无待定方向的卡，引用闭环已全部启动 🎉</div>
          ) : (
            <div className="fm-masonry" style={{ marginTop: '8px' }}>
              {pendingList.map((b: any) => (
                <MarketCard key={b.id} b={b} title={cardName(b)} body={bodyText(b)} source={<span>📭 待定</span>}
                  selected={refSel.includes(b.id)} onSelect={() => toggleRefSel(b.id)} onNavigate={onNavigate}
                  actions={<button className="fm-btn ghost" style={{ fontSize: 11, padding: '3px 11px' }} onClick={() => removePlanRef(b.id)} disabled={busy}>取消标记</button>} />
              ))}
            </div>
          )}

          {/* 素材池 */}
          <div className="fm-subhead" style={{ marginTop: '16px' }}>🧺 素材池</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '8px' }}>
            <button className={'fm-btn' + (refSource === 'plan' ? ' primary' : ' ghost')} style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => setRefSource('plan')}>⚡ 已标记计划引用 <span className="fm-count">{quickPlanBlocks.length}</span></button>
            <button className={'fm-btn' + (refSource === 'pasture' ? ' primary' : ' ghost')} style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => setRefSource('pasture')}>🐑 待选去处 <span className="fm-count">{refCandidates.length}</span></button>
            {refSel.length > 0 && (
              <button className={'fm-btn' + (onlySel ? ' primary' : '')} style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => setOnlySel((v) => !v)} title="只显示已选中的卡（跨来源）">{onlySel ? '✅ 仅看已选 · 开' : '✅ 仅看已选'} {refSel.length}</button>
            )}
            <button className="fm-btn" style={{ fontSize: 12, padding: '3px 11px', marginLeft: 'auto' }} onClick={() => onOpenBatchBrowse?.()} title="打开沉浸式批量翻阅">📖 批量翻阅</button>
          </div>
          <div className="fm-sub" style={{ marginTop: '4px', marginBottom: '8px' }}>{refSource === 'plan' ? '⚡ 意向池：良田里挂了「🛒 待引用」牌的卡（含全库已标记计划引用的卡）。选入后归入方向，即算成交。' : '📋 供给池：良田里过了二筛的块。选入后归入方向即上架，等待被写进正文成交。'}</div>

          {/* 已选行动条：选中后的唯一「下一步」，放在卡片流正上方并做成醒目块 */}
          {refSel.length > 0 && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '6px', padding: '10px 12px', borderRadius: '10px', background: 'rgba(14,165,233,.1)', border: '1px solid rgba(14,165,233,.38)' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>✅ 已选 {refSel.length} 张</span>
              <span style={{ fontSize: '11px', opacity: 0.75, whiteSpace: 'nowrap' }}>下一步：给它们定一个方向 ↓</span>
              <DirectionPicker
                label="🧭 定方向"
                busy={busy}
                options={{ inUse: inUseDirs, preset: presetList, setting: settingDirs.filter((d) => !inUseDirs.includes(d) && !presetList.includes(d)), builtin: usingBuiltinDirs ? BUILTIN_DIRS : [] }}
                onPick={(d) => { if (!busy) { void batchAssignDirection(d, refSel) } }}
                allowCreate
                onCreate={(name) => { if (!busy) { void addPresetDir(name); void batchAssignDirection(name, refSel) } }}
              />
              <button className="fm-btn" style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => addToWorkshop(refSel)} disabled={busy}>🧺 送加工区</button>
              <button className="fm-btn ghost" style={{ fontSize: 12, padding: '3px 11px', marginLeft: 'auto' }} onClick={() => setRefSel([])} disabled={busy}>清空</button>
            </div>
          )}

          {/* 卡片网格：已选置顶；开启「仅看已选」时跨来源列出已选卡 */}
          <div className="fm-selgrid" style={{ maxHeight: '360px', overflowY: 'auto', marginTop: '8px' }}>
            {refSource === 'plan' ? (
              gridPlanList.length === 0 ? <div className="fm-empty">{onlySel ? '还没有选中的卡' : '还没有标记「计划引用」的卡，可在随机漫游 / 卡片上标记 ⚡'}</div>
              : gridPlanList.map((b: any) => (
                <MarketCard key={b.id} b={b} title={cardName(b)} body={bodyText(b)} source={<span>⚡ 意向</span>}
                  selected={isSel(b.id)} onSelect={() => toggleRefSel(b.id)} onNavigate={onNavigate}
                  actions={<>
                    <button className={'fm-btn' + (isSel(b.id) ? ' ghost' : ' primary')} style={{ fontSize: 11, padding: '3px 11px' }} onClick={() => toggleRefSel(b.id)} disabled={busy}>{isSel(b.id) ? '✅ 已选入（点此移出）' : '➕ 选入'}</button>
                    <button className="fm-btn ghost" style={{ fontSize: 11, padding: '3px 11px' }} onClick={() => { if (plugin?.togglePlanToCite) void plugin.togglePlanToCite(b.id) }} disabled={busy}>↩ 取消标记</button>
                  </>} />
              ))
            ) : (() => {
              const candidates = pastureCandidates
              if (gridPastureList.length === 0) return <div className="fm-empty">{onlySel ? '还没有选中的卡' : '良田里没有待选去处的块'}</div>
              return (
                <>
                  {gridPastureList.map((b: any) => {
                    const cur = plannedByBlock.get(b.id)
                    return (
                      <MarketCard key={b.id} b={b} title={cardName(b)} body={bodyText(b) + (cur && cur.directions?.length ? ' 🧭' + cur.directions.join(' · ') : '')} source={<span>📋 已留下</span>}
                        selected={isSel(b.id)} onSelect={() => toggleRefSel(b.id)} onNavigate={onNavigate}
                        actions={<button className={'fm-btn' + (isSel(b.id) ? ' ghost' : ' primary')} style={{ fontSize: 11, padding: '3px 11px' }} onClick={() => toggleRefSel(b.id)} disabled={busy}>{isSel(b.id) ? '✅ 已选入（点此移出）' : '➕ 选入'}</button>} />
                    )
                  })}
                  {!onlySel && candidates.length > candidateLimit && (
                    <button className="fm-btn" style={{ width: '100%', marginTop: '8px' }} onClick={() => setCandidateLimit((n: any) => n + 20)}>加载更多（剩余 {candidates.length - candidateLimit} 条）</button>
                  )}
                </>
              )
            })()}
          </div>

          {/* 自定义方向（自由文本） */}
          <div className="fm-subhead" style={{ marginTop: '10px' }}>✍️ 自定义方向</div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input className="fm-input" value={refDir} onChange={(e) => setRefDir(e.target.value)} placeholder="输入你自己的引用方向（如：冻土文献综述）" style={{ minHeight: 'unset', height: '32px', flex: 1, minWidth: '180px' }} />
            <button className="fm-btn primary" onClick={assignDirection} disabled={busy || !refDir.trim() || refSel.length === 0}>🧭 定方向（{refSel.length}）</button>
          </div>

          {/* 方向预设库（可选，管理可搜可选的方向） */}
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px' }}>
            <span style={{ fontSize: '11px', opacity: 0.6, whiteSpace: 'nowrap' }}>🏷 预设库：</span>
            {presetDirs.length === 0 && <span style={{ fontSize: '11px', opacity: 0.5 }}>（暂无，下方输入并「＋ 预创」，或在上方选择器里直接新建）</span>}
            {presetDirs.map((d: string) => (
              <span key={d} className="fm-dir-preset" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', padding: '3px 8px', borderRadius: '999px', background: 'rgba(14,165,233,.12)', border: '1px solid rgba(14,165,233,.4)', color: 'var(--text-normal)' }}>
                <span style={{ opacity: 0.85 }}>{d}</span>
                <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} style={{ opacity: 0.55, fontWeight: 700, cursor: 'pointer' }} onClick={() => {
                  if (!window.confirm('删除预设方向「' + d + '」？\n只删预设，已经定过方向的卡片不受影响。')) return
                  void removePresetDir(d)
                }} title="删除该预设方向">✕</span>
              </span>
            ))}
            <input className="fm-input" value={newPresetDir} onChange={(e) => setNewPresetDir(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addPresetDir() }} placeholder="预创新方向…" style={{ minHeight: 'unset', height: '28px', width: '120px' }} />
            <button className="fm-btn" onClick={() => void addPresetDir()} disabled={busy || !newPresetDir.trim()}>＋ 预创</button>
          </div>
        </>)}

        {/* ════════ 阶段2 绑文章 ════════ */}
        {marketStage === 'bind' && (<>
          <div className="fm-subhead" style={{ marginTop: '16px' }}>🧭 第二步 · 绑文章 <span className="fm-count">{plannedDirs.length}</span></div>
          <div className="fm-sub" style={{ marginTop: 0, marginBottom: '8px' }}>给每个方向绑一篇写作台的文章（点蓝色的「＋ 绑文章」）。方向都收在一行，点方向名展开卡片；卡片点一下就能看全文。</div>
          {plannedDirs.length === 0 && <div className="fm-empty"><span className="fm-empty-ico">📌</span>还没有方向 —— 回到「① 选料定方向」勾选卡片并定一个方向。</div>}

          {/* 顶部索引：方向一多就不用一路往下滚，点 chp 直接跳 */}
          {plannedDirs.length > 0 && (
            <div className="fm-bindindex">
              <div className="fm-bindindex-row">
                <span className="fm-bindindex-label">🧭 方向</span>
                {plannedDirs.map((g: any) => {
                  const dp = (g.list || []).map((b: any) => docPathByBlock.get(b.id)).filter((x: any) => !!x)
                  const doc = dp[0] || ''
                  return (
                    <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={g.direction} className={'fm-dir-chip' + (activeDir === g.direction ? ' on' : '') + (doc ? '' : ' warn')}
                      onClick={() => jumpToDir(g.direction)}
                      title={doc ? '已绑：' + doc + ' —— 点开看卡片' : '未绑文章 —— 点开给它绑一篇'}>
                      {doc ? '📄' : '⚠'} {g.direction} <b>{g.list.length}</b>
                    </span>
                  )
                })}
              </div>
              {docGroups.length > 0 && (
                <div className="fm-bindindex-row">
                  <span className="fm-bindindex-label">📄 文章</span>
                  {docGroups.map((dg: any) => (
                    <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={dg.docPath} className="fm-dir-chip" onClick={() => scrollTo(docAnchorId(dg.docPath))}
                      title={'跳到「' + dg.docPath + '」分组 · 已写进正文 ' + dg.cited + '/' + dg.total}>
                      {dg.docPath.split('/').pop()} <b>{dg.total}</b> <span style={{ opacity: .7 }}>✅{dg.cited}</span>
                    </span>
                  ))}
                  {unboundCount > 0 && (
                    <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} className="fm-dir-chip warn" onClick={() => scrollTo('fm-doc-unbound')} title="跳到下面未绑定文章的方向">⚠ {unboundCount} 个方向未绑文章</span>
                  )}
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: plannedDirs.length > 0 ? '10px' : 0 }}>
            {bindRows.map((row: any, rowIdx: number) => {
              const g = row.g
              const showHead = rowIdx === 0 || bindRows[rowIdx - 1].group !== row.group
              const open = activeDir === g.direction
              const cited = g.list.filter((b: any) => isCited(b.id)).length
              const rec = recommendByDir[g.direction] ?? []
              const docPaths = g.list.map((b: any) => docPathByBlock.get(b.id)).filter((x: any) => !!x)
              const boundDoc = docPaths[0] || ''
              const boundMixed = docPaths.length > 1 && new Set(docPaths).size > 1
              return (
                <React.Fragment key={g.direction}>
                  {showHead && (row.group === UNBOUND_KEY ? (
                    <div id="fm-doc-unbound" style={{ fontWeight: 700, fontSize: '13px', marginTop: rowIdx === 0 ? 0 : '14px' }}>
                      🔗 未绑定文章的方向 <span className="fm-count">{unboundCount}</span>
                      <span style={{ fontWeight: 400, fontSize: '11px', opacity: 0.7, marginLeft: 8 }}>选一篇文章即进入「写进正文」</span>
                    </div>
                  ) : (
                    <div id={docAnchorId(row.group)} style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: rowIdx === 0 ? 0 : '14px', padding: '8px 10px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px' }}>📄 {row.group.split('/').pop()}</span>
                      <button className="fm-btn" style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => { openDoc?.(row.group); void openWritingDesk?.() }} title="打开这篇文章并激活写作台侧栏">📝 打开写作台</button>
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>{row.docBlocks} 块</span>
                    </div>
                  ))}
                <div id={'fm-dir-' + g.direction} className="fm-detail" style={{ marginTop: 0 }}>
                  <div className="fm-dir-head" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} style={{ fontWeight: 700, fontSize: '13px', flex: 1, minWidth: '120px', whiteSpace: 'normal', wordBreak: 'break-word', cursor: 'pointer' }}
                      onClick={() => setActiveDir(open ? null : g.direction)} title={open ? '收起该方向的卡片' : '展开该方向的卡片'}>
                      {open ? '▾' : '▸'} 🧭 {g.direction} <span className="fm-count">{g.list.length}</span>
                    </span>
                    {citeMap && <span style={{ fontSize: '11px', opacity: .85, whiteSpace: 'nowrap' }} title="正文里真正写入了引用锚点的块数 / 本方向总块数">✅ {cited}/{g.list.length}</span>}
                    <button className={'fm-btn' + (boundDoc ? '' : ' primary')} style={{ fontSize: 12, padding: '3px 11px', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      onClick={(e) => showDocMenu(e, {
                        current: boundDoc,
                        followLabel: '🚫 解绑（这个方向暂不绑文章）',
                        onFollow: boundDoc ? () => void unbindDoc(g.direction) : undefined,
                        onPick: (d) => void bindDoc(g.direction, d),
                        onNew: () => void newDocAndBind(g.direction, null),
                      })}
                      title={boundDoc ? '当前文章：' + boundDoc + '（点击换绑 / 解绑 / 新建）' : '点这里给该方向绑一篇文章'}>
                      📄 {boundDoc ? boundDoc.split('/').pop() : '＋ 绑文章'}
                    </button>
                    <button className="fm-btn" style={{ padding: '3px 10px' }} onClick={(e) => showDirMenu(e, g, rec)} title="更多：送加工区 / 重命名 / 解散方向">⋯</button>
                  </div>
                  {boundMixed && <div className="fm-sub" style={{ marginTop: 4, opacity: .7 }}>部分卡片单独绑了别的文章（见卡片左下角）</div>}
                  {renamingDir === g.direction && (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }} onClick={(e) => e.stopPropagation()}>
                      <input className="fm-input" style={{ flex: 1 }} value={renameInput} onChange={(e) => setRenameInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void renameDirection(g.direction); if (e.key === 'Escape') setRenamingDir(null) }} autoFocus placeholder="新方向名…" />
                      <button className="fm-btn primary" onClick={() => void renameDirection(g.direction)} disabled={busy}>确认</button>
                      <button className="fm-btn ghost" onClick={() => setRenamingDir(null)}>取消</button>
                    </div>
                  )}
                  {open && (
                    <div className="fm-masonry" style={{ marginTop: '8px' }}>
                      {g.list.map((b: any) => {
                        const c = citeMap?.[b.id]
                        const full = b.content ?? ''
                        const shown = full.length > 120 ? full.slice(0, 120) + '…' : full
                        const done = isCited(b.id)
                        const own = docPathByBlock.get(b.id)
                        return (
                          <MarketCard key={b.id} b={b} title={cardName(b)} body={shown || '(无内容)'}
                            cited={done}
                            onNavigate={onNavigate}
                            actions={<>
                              <span className="fm-cardbind" title={own ? '这张卡单独绑定：' + own : (boundDoc ? '跟随方向的文章：' + boundDoc : '所属方向还没绑文章')}>
                                {own ? '📄 ' + own.split('/').pop() : (boundDoc ? '⤵ 跟随 ' + boundDoc.split('/').pop() : '⤵ 跟随方向')}
                              </span>
                              {c && c.back.length > 0 && (
                                <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} style={{ fontSize: '11px', opacity: 0.8, whiteSpace: 'nowrap', cursor: 'pointer' }} onClick={() => onNavigate(c.back[0])} title={'被引用于 ' + c.back[0]}>↩ {c.back.length} 回链</span>
                              )}
                              <button className="fm-btn ghost" style={{ marginLeft: 'auto', padding: '2px 9px' }} onClick={(e) => showBlockMenu(e, b, own || '', boundDoc)} title="改绑文章 / 看全文 / 定位原文 / 移出">⋯</button>
                            </>} />
                        )
                      })}
                    </div>
                  )}
                </div>
                </React.Fragment>
              )
            })}
          </div>
        </>)}

        {/* ════════ 阶段3 写进正文 ════════ */}
        {marketStage === 'write' && (<>
          <div className="fm-subhead" style={{ marginTop: '16px' }}>✅ 第三步 · 写进正文 <span className="fm-count">{docGroups.length}</span></div>
          <div className="fm-sub" style={{ marginTop: 0, marginBottom: '8px' }}>
            把块真正插进文章正文就算完成。点「打开写作台」→ 在写作台点「待嵌入」插入 → 回到这里自动打勾（无需手动标记）。
          </div>
          {docGroups.length === 0 ? (
            <div className="fm-empty">还没有文章被绑定 —— 回「② 绑文章」给方向选一篇文章。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {docGroups.map((g: any) => {
                const pct = g.total ? Math.round((g.cited / g.total) * 100) : 0
                const restBlocks = (g.blockIds || []).filter((id: string) => !isCited(id))
                return (
                  <div key={g.docPath} className="fm-detail" style={{ marginTop: 0 }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px', wordBreak: 'break-all' }}>📄 {g.docPath.split('/').pop()}</span>
                      <button className="fm-btn primary" style={{ fontSize: 12, padding: '3px 11px' }} onClick={() => { openDoc?.(g.docPath); void openWritingDesk?.() }} title="打开这篇文章并激活写作台侧栏，用「待嵌入」把块插入正文">📝 打开写作台（待嵌入 {restBlocks.length} 块）</button>
                      {docProgress?.[g.docPath]?.goal ? <span className="fm-badge" style={{ background: 'rgba(59,130,246,.14)', color: 'var(--text-normal)' }} title={'本文档写作进度：' + docProgress[g.docPath].words + ' / ' + docProgress[g.docPath].goal + ' 字'}>✍️ {docProgress[g.docPath].words}/{docProgress[g.docPath].goal} 字 · {docProgress[g.docPath].pct}%</span> : <span className="fm-badge" style={{ background: 'color-mix(in srgb, var(--text-muted) 14%, transparent)', color: 'var(--text-muted)' }} title="到写作台给本文档设定目标字数后，这里会显示写作进度">✍️ 未设目标</span>}
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>{g.dirs.length} 个方向 · {g.total} 块</span>
                      <span style={{ fontSize: '11px', fontWeight: 600, marginLeft: 'auto', whiteSpace: 'nowrap', color: g.cited >= g.total ? 'var(--color-green)' : 'var(--text-muted)' }}>{g.cited >= g.total ? '✅ 全部插完' : '还差 ' + restBlocks.length + ' 块'} （{g.cited}/{g.total} · {pct}%）</span>
                    </div>
                    <div style={{ height: '6px', borderRadius: '3px', background: 'color-mix(in srgb, var(--text-muted) 15%, transparent)', overflow: 'hidden', marginTop: '6px' }} title={'插入进度 ' + pct + '%'}>
                      <div style={{ height: '100%', width: pct + '%', background: pct >= 100 ? 'var(--color-green)' : 'var(--interactive-accent)', transition: 'width .2s' }} />
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                      {g.dirs.map((d: string) => (
                        <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} key={d} className="fm-dir-chip" onClick={() => gotoDir(d)} title="切到「绑文章」并展开该方向">🧭 {d}</span>
                      ))}
                    </div>
                    {citeMap === null ? (
                      <div className="fm-sub" style={{ marginTop: '6px', opacity: 0.75 }}>尚未扫描插入进度 —— 点右上「🔎 重新扫描引用」刷新。</div>
                    ) : (
                      <>
                        <div className="fm-sub" style={{ marginTop: '6px', opacity: 0.8 }}>本文档绑定的 {g.total} 块（✅ 已插入 / ○ 未插入，点块名可先看全文）：</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                          {(g.blockIds || []).map((id: string) => {
                            const b = (blocks || []).find((x: any) => x.id === id)
                            const done = isCited(id)
                            return (
                              <button key={id} className="fm-restchip" title={b ? (b.title || b.content || id) : id}
                                style={done ? { borderColor: 'color-mix(in srgb, var(--text-success) 50%, transparent)', color: 'var(--color-green)' } : undefined}
                                onClick={() => { if (b) openFullTextView?.(cardName(b), b.content || b.title || '') }}>
                                {done ? '✅ ' : '○ '}{b ? cardName(b) : id}
                              </button>
                            )
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <details style={{ marginTop: '12px', fontSize: '11px', opacity: 0.75 }}>
            <summary style={{ cursor: 'pointer' }}>插入的到底是什么？（技术说明）</summary>
            <div style={{ marginTop: '6px', lineHeight: 1.7 }}>
              写作台「待嵌入」会把块写成一个引用锚点（<code>![[…]]</code>）。集市扫描到正文里存在该锚点，就自动标 ✅；
              进度没更新时点右上「🔎 重新扫描引用」。
            </div>
          </details>
        </>)}
      </div>
      </div>
</>
  )
}
