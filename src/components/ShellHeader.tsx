/**
 * ShellHeader：跨视图复用的「导航壳」头部。
 *
 * 设计目标（用户需求）：
 *  - 头部高度紧凑，移动端也能正常显示；
 *  - 切换到任意标签页视图时都保留此壳子，方便随时操作（切视图 / 今日概览 / 主题管理 / 更多）；
 *  - 随视图向下滚动时自动隐藏，向上滚动时恢复（sticky + 滚动监听）。
 *
 * 壳子逻辑自包含：直接读 plugin 上的 blocks / settings，并通过 plugin 的方法或激活器打开各视图 / 模态，
 * 因此任意 ItemView 的 wrapper 都能一行注入：`<ShellHeader plugin={plugin} isMobile={...} />`。
 */
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { Menu, Notice, Platform } from 'obsidian'
import { getDueReviewCount } from '../core/memory/analyticsStorage'
import { ThemeManagementPanel } from './ThemeManagementPanel'

type ModuleKey = 'browse' | 'flomo' | 'referenceManager' | 'report' | 'health' | 'cardReview' | 'fieldManor'

const MODULES: { key: ModuleKey; icon: string; label: string; desc: string }[] = [
  { key: 'browse', icon: '📂', label: '浏览', desc: '全部高亮块列表' },
  { key: 'flomo', icon: '📝', label: 'Flomo 回顾', desc: '只读回顾 / 漫游' },
  { key: 'referenceManager', icon: '🔗', label: '引用管理', desc: '引用关系 / 失效修复' },
  { key: 'report', icon: '📊', label: '统计报告', desc: '数量 / 主题 / 标签' },
  { key: 'health', icon: '🏠', label: '小镇居民', desc: '健康巡检 / 体检' },
  { key: 'cardReview', icon: '🌲', label: '复习', desc: 'FSRS 复习卡片' },
  { key: 'fieldManor', icon: '🌾', label: '大河田野', desc: '游戏化创造' },
]

const MODULE_ACTIVATE: Record<ModuleKey, string> = {
  browse: 'activateBrowseView',
  flomo: 'activateFlomoView',
  referenceManager: 'activateReferenceManagerView',
  report: 'activateStatsView',
  health: 'activateHealthCenterView',
  cardReview: 'activateMemoryEcoView',
  fieldManor: 'activateFieldManorView',
}

const EXTRA_VIEWS: { icon: string; label: string; run: (p: any) => void }[] = [
  // 批 2：写作台原本只能靠命令面板打开；它走左侧栏，不进「切标签」的 TAB_VIEWS，
  // 但应和其他视图一样有卡片入口。此处同时供壳头卡片与 showModulesMenuAt 使用。
  { icon: '✍️', label: '写作台 · 从卡片写笔记', run: (p) => p.activateWritingDeskView?.() },
  { icon: '🌌', label: '星图 · 主题标签关系', run: (p) => p.activateStarMapView?.() },
  { icon: '📈', label: '时光档案', run: (p) => p.activateGrowthTrajectoryView?.() },
  { icon: '✨', label: '闪念灵感', run: (p) => p.activateMemoriaView?.() },
  { icon: '⛏️', label: '矿脉 · 值得摘的段落', run: (p) => p.activateMineView?.() },
  { icon: '📒', label: '笔记管家 · 聊天解闷 / 给你找事做', run: (p) => p.activateFriendView?.() },
]

/**
 * 「模块菜单（切视图）」的独立实现（2026-10-14 抽出）。
 *
 * 为什么抽出来：Flomo 视图移动端本来就有自己的单行顶栏（☰ + 搜索 + 操作），
 * 外面再套一层 ShellHeader 就成了「两个头部栏」叠在一起（用户反馈）。
 * 现在移动端 Flomo 不套壳头，但「☰ 切视图」这个入口不能丢 —— 于是把菜单
 * 逻辑抽成独立函数，壳头与 Flomo 顶栏都能调，行为完全一致。
 */
export function showModulesMenuAt(plugin: any, x: number, y: number): void {
  const p = plugin as any
  const menu = new Menu()
  MODULES.forEach((m) => {
    const fn = (p as any)[MODULE_ACTIVATE[m.key]]
    menu.addItem((item) => item.setTitle(`${m.icon} ${m.label}`).onClick(() => fn?.call(p)))
  })
  menu.addSeparator()
  EXTRA_VIEWS.forEach((v) => {
    menu.addItem((item) => item.setTitle(`${v.icon} ${v.label}`).onClick(() => v.run(p)))
  })
  menu.addSeparator()
  menu.addItem((item) => item.setTitle('⬇️ 导出高亮块').onClick(() => p.showExportModal?.()))
  menu.showAtPosition({ x, y })
}

/**
 * 工具菜单单一数据源（3.0 批 2 · 2026-11-16）。
 * 之前 showToolsMenuAt / 移动端 openToolsMenu / 桌面 openMoreMenu 三处各写一遍
 * 「模态页 + 设置 + 检测修复」，改一处另外两处不变。现在三处都调 buildToolsMenu，
 * 只有「今日概览 / 主题 / 溪流」三项因调用场景不同（组件内用 state 开面板）由调用方注入。
 */
interface ToolsMenuItem {
  title: string
  run: (p: any) => void
  disabled?: boolean
  /** 前面插一条分隔线，保持原来三处的分组视觉 */
  sepBefore?: boolean
}

const SHARED_TOOLS_ITEMS: ToolsMenuItem[] = [
  { title: '📥 收件箱', run: (p) => p.showInboxModal?.() },
  { title: '🔦 灯塔 · 高级搜索', run: (p) => p.activateLighthouseSidebar?.() },
  { title: '🧬 我的用户画像', run: (p) => p.showTopographyModal?.() },
  { title: '⛏️ 矿脉 · 值得摘的段落', run: (p) => p.activateMineView?.() },
  {
    title: '⚙️ 设置', sepBefore: true, run: (p) => {
      const app = p.app
      app?.setting?.open()
      const id = p.manifest?.id || 'obsidian-highlight-blocks'
      setTimeout(() => app?.setting?.openTabById(id), 60)
    }
  },
  { title: '🔧 检测与修复（命令）', sepBefore: true, disabled: true, run: () => {} },
  { title: '   检查并修复当前文档', run: (p) => p.checkAndFixCurrentDocument?.() },
  { title: '   清理幽灵块', run: (p) => p.pruneGhostBlocks?.() },
  { title: '   修复高亮块脏数据', run: (p) => p.cleanDirtyBlocks?.() },
  {
    title: '   修复缺陷高亮块', run: (p) => {
      import('../core/storage').then((m: any) => m.fixDefectiveCallouts(p.app).then((res: any) => {
        new Notice(res.fixed > 0 ? `已修复 ${res.fixed} 个缺陷高亮块` : '未发现缺陷高亮块')
      })).catch((err: any) => new Notice('修复缺陷高亮块失败：' + String(err?.message || err)))
    }
  },
  { title: '   全面自检', run: (p) => p.showSelfCheckModal?.() },
  { title: '   数据维护', run: (p) => p.showDataMaintenancePanel?.() },
  { title: '   查看诊断 / 错误日志', run: (p) => p.showDiagnosticModal?.() },
  { title: '   定位诊断统计 (P0)', run: (p) => p.showPosDiagStats?.() },
  { title: '   迁移旧标签到文档', run: (p) => p.migrateLegacyTagsToDocuments?.() },
]

function appendToolsItems(menu: Menu, p: any, items: ToolsMenuItem[]): void {
  for (const it of items) {
    if (it.sepBefore) menu.addSeparator()
    // addItem 返回 Menu（用于链式 addItem），可操作的 MenuItem 只在回调里拿得到。
    menu.addItem((i) => {
      i.setTitle(it.title)
      if (it.disabled) i.setDisabled(true)
      else i.onClick(() => it.run(p))
    })
  }
}

/** quick 为 null 时只出共享组（桌面「更多」）；否则先出三项常用工具再接共享组。 */
function buildToolsMenu(
  menu: Menu,
  plugin: any,
  quick: { frontline: () => void; theme: () => void; stream: () => void } | null,
): void {
  const p = plugin as any
  if (quick) {
    menu.addItem((i) => i.setTitle('🛡️ 今日概览 / 日报').onClick(quick.frontline))
    menu.addItem((i) => i.setTitle('🎨 主题管理').onClick(quick.theme))
    menu.addItem((i) => i.setTitle('🌊 溪流与地层').onClick(quick.stream))
    menu.addSeparator()
  }
  appendToolsItems(menu, p, SHARED_TOOLS_ITEMS)
}

/** 「工具菜单」独立实现（Flomo 顶栏等外部调用）：主题管理走插件方法，组件内走 state。 */
export function showToolsMenuAt(plugin: any, x: number, y: number): void {
  const p = plugin as any
  const menu = new Menu()
  buildToolsMenu(menu, p, {
    frontline: () => p.showFrontlineModal?.(),
    theme: () => p.showThemeManagementPanel?.(),
    stream: () => p.showStreamStrataModal?.(),
  })
  menu.showAtPosition({ x, y })
}

export function ShellHeader({ plugin, isMobile: isMobileProp }: { plugin: any; isMobile?: boolean }) {
  const [showThemeManagement, setShowThemeManagement] = useState(false)
  // 头部自身宽度过窄时（如写作台所在的左侧栏）收起统计文字，避免与左右按钮挤在一起
  const [headerNarrow, setHeaderNarrow] = useState(false)
  // 同时用窗口宽度兜底：某些环境 Platform.isMobile 不准，或桌面端窗口很窄时也应走移动端布局
  const [isNarrow, setIsNarrow] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)')
    const onChange = () => setIsNarrow(mq.matches)
    onChange()
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  const isMobile = (isMobileProp ?? Platform.isMobile ?? false) || isNarrow

  const blocksCount = plugin.blocks?.length ?? 0
  const themesCount = plugin.settings?.themes?.length ?? 0
  const dueCount = useMemo(() => getDueReviewCount(), [blocksCount])

  const openModule = useCallback((m: ModuleKey) => {
    const fn = (plugin as any)[MODULE_ACTIVATE[m]]
    if (typeof fn === 'function') fn.call(plugin)
  }, [plugin])

  const openModulesMenu = useCallback((e: React.MouseEvent) => {
    const p = plugin as any
    const menu = new Menu()
    MODULES.forEach((m) => {
      menu.addItem((item) => item.setTitle(`${m.icon} ${m.label}`).onClick(() => openModule(m.key)))
    })
    menu.addSeparator()
    EXTRA_VIEWS.forEach((v) => {
      menu.addItem((item) => item.setTitle(`${v.icon} ${v.label}`).onClick(() => v.run(p)))
    })
    menu.addSeparator()
    menu.addItem((item) => item.setTitle('⬇️ 导出高亮块').onClick(() => p.showExportModal?.()))
    menu.showAtMouseEvent((e as any).nativeEvent)
  }, [openModule, plugin])

  // 移动端专用：三项常用工具由本组件注入动作（主题管理用 state），其余全部走共享数据源
  const openToolsMenu = useCallback((e: React.MouseEvent) => {
    const menu = new Menu()
    buildToolsMenu(menu, plugin, {
      frontline: () => plugin.showFrontlineModal?.(),
      theme: () => setShowThemeManagement(true),
      stream: () => plugin.showStreamStrataModal?.(),
    })
    menu.showAtMouseEvent((e as any).nativeEvent)
  }, [plugin])

  // 桌面端「更多」：不含已单独展示的三项，只出共享组
  const openMoreMenu = useCallback((e: React.MouseEvent) => {
    const menu = new Menu()
    buildToolsMenu(menu, plugin, null)
    menu.showAtMouseEvent((e as any).nativeEvent)
  }, [plugin])

  // 滚动隐藏：向下滚隐藏、向上滚恢复。滚动容器是最近的 .hb-view-scroll 祖先。
  const headerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = headerRef.current
    const scroller = el?.closest('.hb-view-scroll') as HTMLElement | null
    if (!scroller) return
    let lastY = scroller.scrollTop
    const onScroll = () => {
      const y = scroller.scrollTop
      if (y > lastY && y > 30) el?.classList.add('hb-nav-header--hidden')
      else el?.classList.remove('hb-nav-header--hidden')
      lastY = y
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [])

  // 按「头部自身宽度」而非窗口宽度判断紧凑模式：桌面端宽窗口 + 窄侧栏组合下，窗口媒体查询不生效
  useEffect(() => {
    const el = headerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width ?? el.clientWidth
      if (w > 0) setHeaderNarrow(w < 400)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 紧凑布局：真移动端，或头部自身很窄（侧栏）。仅影响「统计文字 / 📅」的显隐，保留桌面端图标按钮组
  const dense = isMobile || headerNarrow

  return (
    <>
      <div className={'hb-nav-header' + (isMobile ? ' hb-nav-header--mobile' : '')} ref={headerRef}>
        <div className="hb-nav-left">
          <button
            className="hb-toggle-button hb-nav-icon"
            title="模块菜单（打开视图 / 导出）"
            aria-label="模块菜单"
            onClick={openModulesMenu}
          >☰</button>
          {!dense && (
            <button
              className="hb-toggle-button hb-nav-icon"
              title="今日概览 / 日报"
              aria-label="今日概览"
              onClick={() => (plugin as any).showFrontlineModal?.()}
            >📅</button>
          )}
        </div>

        {!dense && (
          <div className="hb-nav-info">
            <span className="hb-nav-info-main">{blocksCount} 个高亮块</span>
            <span className="hb-nav-info-sep">·</span>
            <span>{themesCount} 主题</span>
            {dueCount > 0 && (
              <>
                <span className="hb-nav-info-sep">·</span>
                <button className="hb-nav-info-due" title={`${dueCount} 张卡片待复习，点击前往复习巩固`} onClick={() => openModule('cardReview')}>
                  🌲 {dueCount} 待复习
                </button>
              </>
            )}
          </div>
        )}

        {isMobile ? (
          <div className="hb-nav-actions">
            <button className="hb-toggle-button hb-nav-icon" title="工具（主题 / 溪流 / 今日概览 / 设置）" aria-label="工具" onClick={openToolsMenu}>⋯</button>
          </div>
        ) : (
          <div className="hb-nav-actions">
            <button className="hb-toggle-button hb-nav-icon" title="主题管理（新建主题 / 管理模板）" aria-label="主题管理" onClick={() => setShowThemeManagement(true)}>🎨</button>
            <button className="hb-toggle-button hb-nav-icon" title="🌊 溪流与地层（随机漫游 / 时间沉积）" aria-label="溪流与地层" onClick={() => (plugin as any).showStreamStrataModal?.()}>🌊</button>
            <button className="hb-toggle-button hb-nav-icon" title="更多（模态页面 / 设置 / 检测修复）" aria-label="更多" onClick={openMoreMenu}>⋯</button>
          </div>
        )}
      </div>

      {showThemeManagement && (
        <ThemeManagementPanel
          blocks={plugin.blocks || []}
          tagColors={plugin.settings?.tagColors || {}}
          themes={plugin.settings?.themes || []}
          cardStyle={plugin.settings?.cardStyle ?? null}
          isMobile={isMobile}
          onUpdateGlobalSkin={(scope: any, skinId: any) => (plugin as any).updateGlobalSkin?.(scope, skinId)}
          onCreateTheme={(name: string, color: string, templateId?: number) => (plugin as any).createTheme?.(name, color, templateId)}
          onUpdateThemeColor={(name: string, color: string) => (plugin as any).updateThemeColor?.(name, color)}
          onUpdateThemeSkin={(name: string, scope: any, skinId: any) => (plugin as any).updateThemeSkin?.(name, scope, skinId)}
          onRenameTheme={(oldName: string, newName: string) => (plugin as any).renameTheme?.(oldName, newName)}
          onDeleteTheme={(name: string) => (plugin as any).deleteTheme?.(name)}
          onClose={() => setShowThemeManagement(false)}
        />
      )}
    </>
  )
}

/** 便捷包裹：在任意视图组件外层套上导航壳头部。需保证根容器带 .hb-view-scroll 以启用滚动隐藏。
 *  `opts.mobile === false` 时移动端**不套壳头**（Flomo 视图移动端自带单行顶栏，
 *  套两层就是「两个头部栏」叠在一起 —— 用户 2026-10-14 反馈；壳头里的
 *  「☰ 切视图 / ⋯ 工具」已由 showModulesMenuAt / showToolsMenuAt 在原顶栏复用）。 */
export function withShell(plugin: any, node: React.ReactNode, opts?: { mobile?: boolean }) {
  if (opts?.mobile === false && (Platform.isMobile ?? false)) {
    return <>{node}</>
  }
  return (
    <>
      <ShellHeader plugin={plugin} />
      {node}
    </>
  )
}
