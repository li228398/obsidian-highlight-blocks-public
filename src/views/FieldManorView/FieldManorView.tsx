/**
 * 田野牧场（Field Manor）视图 —— 庄园 MVP（一期）
 *
 * 定位（见方案「九、定稿补充」）：森林=记牢知识；小镇=感受&管理知识社区；
 * 田野牧场=从碎片**创造新知识资产**。本视图为 MVP 一期，覆盖：
 *   - 板块一 每日记录：心情六态（每日至多 1，存 data.json 顶层 key `highlight-blocks-pasture` 的 moodLog）
 *   - 板块二 田野区·日常任务台：收件箱清零（近 7 天新卡）+ 快速采集（追加 callout 到 田野牧场/收件箱.md）
 *   - 板块三 牧场区·知识资源池：主题聚类 + 智能推荐（合成候选对；合成属二期·加工坊，本期仅推荐）
 * 二期已落地：加工坊/成果墙/谷仓归档/成就殿堂/闪念；「入驻小镇」取消（新建块即自动成为小镇居民，无需入驻流程）。
 *
 * 数据存储：心情/任务完成态走 `savePluginDataKey` 全局写锁，命名空间 `highlight-blocks-pasture`，
 * 与 9.7 数据可行性一致。块列表读取插件内存 `plugin.blocks`（高亮块唯一真相）。
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { App, Notice, TFile, normalizePath, Modal, Platform } from 'obsidian'
import { withFileWriteLock } from '../../core/fileLock'
import * as ReactDOM from 'react-dom/client'
import { createPortal } from 'react-dom'
import { HighlightBlock } from '../../types'
import { FarmDashboard, collectActiveFilters, resolveFarmSignal, type FarmJumpTarget } from './FarmDashboard'
import { FlowChain, buildFlowChain } from './FlowChain'
import { savePluginDataKey } from '../../utils/dataLock'
import { generateBlockId } from '../../utils/helpers'
import { clusterDuplicates } from '../../utils/flatDiff'
import {
  computeFieldCandidates, computePastureInfo, computeInbox, computeFilteredInbox,
  computeInboxGroups, computeHealthScoreMap,
  computeNextFieldPicked, computeEnterPasturePatch, parseAutoRipenDays,
  computePendingDispatchIds,
  computeDueRipeMarks, computeAutoPasturePatch,
} from '../../services/fieldManorService'
import { semanticSimilarity } from '../../utils/semanticSimilarity'
import { initAnalyticsStorage, getAnalyticsData, getPastureRaw, setPastureRaw, forceSave } from '../../core/memory/analyticsStorage'
import { landedByPlannedRef } from '../../core/refDiff'
import { buildStrategyActions, rhythmAdvice, weeklyOneLiner } from '../../core/solarAdvice'
import type { IHighlightBlocksPlugin } from '../index'
import { loadPasture, savePasture, addPresetDirToPasture, addBlockToField } from '../../components/field-manor/io'
import { filterPastureReserve } from '../../components/field-manor/dispatch'
import { getMemoryService } from '../../services/memoryService'
import FieldManorBatchBrowse from './FieldManorBatchBrowse'
// 单一定义源：此前本文件另写了一份 BatchBrowsePill（多一个 'pasture'、少一个 'neutral'），
// 与组件里那份结构不等价，传 getPills 时被判为不同类型
import type { BatchBrowsePill } from './FieldManorBatchBrowse'
// P5-3 第一步：注入样式已从本文件抽到独立模块（约 780 行 CSS），改外观去那个文件找
import { FIELD_MANOR_CSS } from './fieldManorStyles'
import { appendMemoriaNote, listMemoriaNotes, deleteMemoriaNote, buildEssayContent, parseEssay, memoriaNow, MemoriaNote } from '../../services/memoriaStore'
import { PastureData, WritingStats, WorkshopRecord, PlannedRef, RipeMark, MOODS, MOOD_VALENCE, computeMoodScore, moodTrend7, DEFAULT_SYNONYMS, normalizeTagWith, blockTags, FishDiscovery, getOracleCard, pickTillCard, elapsedDays, findExactProduct, findSimilarProduct } from '../../components/field-manor/model'
import { MarketPanel } from '../../components/field-manor/panels/market'
import { SolarPanel } from '../../components/field-manor/panels/solar'
import { MoodPanel } from '../../components/field-manor/panels/mood'
import { WorkshopPanel } from '../../components/field-manor/panels/workshop'
import { FieldPanel } from '../../components/field-manor/panels/field'
import { FisheryPanel } from '../../components/field-manor/panels/fishery'
import { BarnPanel } from '../../components/field-manor/panels/barn'
import { PasturePanel } from '../../components/field-manor/panels/pasture'
import { SynthesisPreviewModalContent, ORACLE_PROMPTS, SOCRATIC_TEMPLATES, useNowTick, captureBlock, undoCapture, score, computeRecommendations, scanBacklinks, parseOutlinks, buildSynthesisContent, resolveBlockHeading, writeSynthesisFile, computeMoodStreak, appendFlashNote, appendEssayToMemoria, appendEssayToMemoriaCustom, ManorStats, AchievementDef, ACHIEVEMENTS, wrap, card, hero, h2, btn, disabledBtn, ManorCard, MoodLineChart, SectionBody, todayStr, pathBasename, CardLifecycleCtx, CardLifecycleSets, BlockPreviewCtx } from '../../components/field-manor/panelsShared'
import { deriveWaterLevel, flagsOf, formatWaterLevelIssue } from '../../components/field-manor/stateModel'
import { deriveWaterState, waterAdvice, waterLabel } from '../../components/field-manor/flow'
import { answersOf, checkBind, effectiveSolveState } from '../../components/field-manor/questions'
import { CHIPS, ChipKey, EMPTY_STATES, RATE_DEFS, formatRate, resolveBlockState, BlockState, BLOCK_STATES, STATE_DEFS, STATE_COLORS } from '../../components/field-manor/taxonomy'
import { OverviewPanel, OverviewRateRow, FieldPool } from '../../components/field-manor/panels/overview'
import { safeTheme } from '../../core/schemaGuards'
import { promptTextModal } from '../../utils/promptModal'
import { swallow } from '../../utils/swallow'
import { countTextWords } from '../../utils/wordCountCore'

/**
 * T3.1 规则 4：编辑框（或任何 Obsidian 模态）开着时，视图的全局快捷键必须让路。
 * 不挡的后果很具体：正在改正文时按 `1` 被判「留下」、按 `j/k` 把队列焦点挪走、
 * 按 `x` 直接放走 —— 一次误判要手动撤销，而且用户往往没意识到自己按了什么。
 */
function isModalOpen(): boolean {
  return !!document.querySelector('.modal-container')
}


export function FieldManorView(props: {
  plugin: IHighlightBlocksPlugin
  app: App
  blocks: HighlightBlock[]
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  onEdit?: (b: HighlightBlock) => void
  /** 阶段 3.2：移动端标记（由 wrapper 注入，与全插件 isMobile() 统一） */
  isMobile?: boolean
}) {
    // ===== 牧场区（优知识资源池）：五条件自动入池 ∪ 手动/田野晋升 =====
  const PLAN_TAG = '计划引用'

  // 牧场入栏元数据：进入途径 + 来源(自动 / 田野)
  const PASTURE_PATHS: { key: string; icon: string; label: string; color: string }[] = [
    { key: 'field', icon: '🌾', label: '初筛直留', color: '#5aa88c' },
    { key: 'rating', icon: '⭐', label: '高评分', color: '#c69036' },
    { key: 'favorite', icon: '❤', label: '收藏', color: '#c25a5a' },
    { key: 'ref', icon: '🔗', label: '高引用', color: '#5a8fd0' },
    { key: 'fruit', icon: '🍎', label: '已用', color: '#5aa88c' },
    { key: 'health', icon: '💯', label: '优质', color: '#8f6fd0' },
    { key: 'plan', icon: '🔖', label: '计划引用', color: '#c69036' },
    { key: 'star', icon: '🔵', label: '星标', color: '#5a9fd8' },
  ]
  const REASON_TEXT: Record<string, string> = {
    field: '由初筛留下、自动进复筛',
    rating: '用户评分达到 3★ 及以上',
    favorite: '已被用户收藏',
    ref: '被其他笔记引用 ≥2 次',
    fruit: '记忆森林里已用过的块',
    health: '健康分 > 85',
    plan: '带有 #计划引用 标签（计划纳入知识网络）',
    star: '已被用户星标（收藏的上位，互斥）',
  }

const { plugin, app, onNavigate, onEdit, isMobile } = props
  const [pd, setPd] = useState<PastureData>({ moodLog: [], achievements: [], taskDoneIds: [], workshopHistory: [], archivedIds: [], discarded: [], plannedRefs: [], ripeMarks: [], pastureIds: [], fieldPicked: [], autoRipenDays: 0, workshopQueue: [], rebornIds: [], presetDirs: [] })
  // pd 的最新值镜像。牧场数据有三处 read-modify-write（耕作打卡 / 自动入牧场 / 丢弃清理），
  // 若各自基于**闭包捕获**的 pd 构造 next：同一帧内两处同时触发时，后落盘的那份会把先落盘的变更整体覆盖
  // （例如「刚打卡 +1」立刻被「自动入牧场」写回的旧副本抹掉）。
  // 统一改用 pdRef.current 作基底，并在算出 next 后**立即推进** pdRef，
  // 这样同帧内的后续写入能叠加在最新结果上，而不是覆盖。
  const pdRef = useRef(pd)
  useEffect(() => { pdRef.current = pd }, [pd])
  // 实时时钟：驱动「成熟天数 / 相对时间」等展示。
  // 原来 60s tick 一次，会让整个田野视图（含农场上百张卡片）整体重渲染；
  // 而这些信息本身是「天」级精度 —— 改为 5 分钟，体感无差但省掉大量无谓重渲染
  const nowTick = useNowTick(300000)
  const [blocks, setBlocks] = useState<HighlightBlock[]>(props.blocks)
  const [capture, setCapture] = useState('')
  const fmSettings = plugin.settings
  // 长卡折叠：卡片默认收起到前 140 字 + 「展开全文 / 👁 全文」两个入口，
  // 避免超长正文把瀑布流整列拉长（此前恒 false，折叠链路整体是死代码）
  const longCollapse = true
  // 阶段 3.2：移动端改用可折叠布局（窄屏下多面板平铺易破版），桌面端保持平铺
  const m = isMobile ?? Platform.isMobile
  const fieldLayout = m ? 'collapsible' : 'full'
  const pastureLayout = m ? 'collapsible' : 'full'
  const defaultRipenDays = fmSettings.fieldManorDefaultRipenDays ?? 7
  const [fieldWin, setFieldWin] = useState(24)
  /** 问题台左侧选中的问题（T7.1 只读配对视图；绑定动作在 T7.2） */
  const [qaFocus, setQaFocus] = useState<string | null>(null)
  /** 迷宫树：入口过滤（默认「进行中」= 不含死胡同，死胡同的意义就是不占注意力） */
  const [qaStateFilter, setQaStateFilter] = useState<'active' | 'open' | 'answered' | 'dead'>('active')
  /** 迷宫树：被折叠的节点。默认展开 4 层，更深的默认收起，手动点开的节点也记在这里 */
  const [qaCollapsed, setQaCollapsed] = useState<Set<string>>(new Set())
  /** 问题台视图：一棵树一条思路（tree）/ 每棵树一行（map） */
  const [qaView, setQaView] = useState<'tree' | 'map'>('tree')
  /** 问题台「＋ 新建问题」候选面板（HB-18）：入口常驻，不再只出现在空状态里 */
  const [qaPickOpen, setQaPickOpen] = useState(false)
  /** P0-2：直接写一句疑问并标成问题块（与「从良田挑」并列，不再只能挑现成的） */
  const [qaDraft, setQaDraft] = useState('')
  const [pastureWin, setPastureWin] = useState(24)
  const [fieldCollapsed, setFieldCollapsed] = useState(fieldLayout === 'collapsible')
  const [pastureCollapsed, setPastureCollapsed] = useState(pastureLayout === 'collapsible')
  const [activeTheme, setActiveTheme] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [activeTab, setActiveTab] = useState<string>('home')
  const hideAdvanced = (props.plugin.settings.fieldManorHideAdvancedModules ?? false)
  /** 批2-③ 卡片密度：紧凑 / 标准 / 宽松，落到根容器 data-density，由 CSS 三档接管 */
  const cardDensity = (props.plugin.settings.fieldManorCardDensity ?? 'cozy')
  // 5 个视图：home(首页=全景+统计+节气) / farm(田作=农场+牧场) / workshop(工坊) / market(集市) / lake(湖仓=渔场+谷仓)
  // 庄园全景格子与各处 goTab 传的是模块 key，这里映射到所属视图（点农场格 → 田作页）
  const VIEW_OF: Record<string, string> = { home: 'home', solar: 'home', field: 'farm', pasture: 'farm', workshop: 'workshop', market: 'market', question: 'question', fishery: 'lake', barn: 'lake', lake: 'lake', farm: 'farm' }
  /** T2.2 六个 chip（定义在 taxonomy.CHIPS）→ 落到哪个视图；冷区 = 偶遇 + 旧料 */
  const CHIP_TAB: Record<ChipKey, string> = { overview: 'home', filter: 'farm', workshop: 'workshop', market: 'market', question: 'question', cold: 'lake' }
  // 高级模块（谷仓 / 渔场）被关闭时，指向它们的跳转要有明确反馈 —— 否则会 setActiveTab('lake')
  // 再被下面的兜底 effect 弹回首页，用户看到「点了没反应」。
  const ADV_ONLY_TABS = ['barn', 'fishery']
  const goTab = (t: string) => {
    if (hideAdvanced && ADV_ONLY_TABS.includes(t)) {
      new Notice('旧料 / 偶遇属于「高级模块」，已在插件设置里关闭')
      return
    }
    setActiveTab(VIEW_OF[t] ?? t)
  }
  // 关闭高级模块时「湖仓」chip 会隐藏；若此刻正停在湖仓视图，会既无内容（渔场/堆肥 display:none）
  // 又没有 chip 可切走 → 自动回首页，避免卡在空白页
  useEffect(() => { if (hideAdvanced && activeTab === 'lake') setActiveTab('home') }, [hideAdvanced, activeTab])
  const [solarFullOpen, setSolarFullOpen] = useState(false)
  /** HB-20 筛选仪表盘：默认收起，收起态头部仍给出完整摘要 */
  const [farmDashOpen, setFarmDashOpen] = useState(false)
  /** HB-21 流转链路：首页已经很长，默认收起，展开才渲染四站 */
  const [flowChainOpen, setFlowChainOpen] = useState(false)
  const [flashQuery, setFlashQuery] = useState('')
  const [flashTab, setFlashTab] = useState<'all' | 'idea'>('all')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [collapsedRecs, setCollapsedRecs] = useState(false)
  const toggleGroup = (k: string) => setCollapsedGroups((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const [fieldSort, setFieldSort] = useState<'created' | 'rating' | 'len' | 'updated'>('created')
  const sortCmp = <T extends any>(arr: T[], mode: string): T[] => {
    const a = (arr as any[]).slice()
    const dir = mode === 'created' || mode === 'updated' ? -1 : 1
    // 收件箱元素是 { b, why } 包装：不拆壳会一直拿 0 比较，排序下拉等于无效
    const val = (raw: any) => {
      const b = raw?.b ?? raw
      if (mode === 'rating') return (b.userRating ?? 0)
      if (mode === 'len') return ((b.content ?? '') as string).length
      if (mode === 'health') return (b.healthScore ?? 0)
      if (mode === 'source') return ((b.filePath ?? '') as string)
      if (mode === 'updated') return (b.updatedAt ?? 0)
      return (b.createdAt ?? 0)
    }
    // 'source' 返回的是字符串，直接相减是 NaN（等于不排序），需分开处理
    return a.sort((x: any, y: any) => {
      const vx = val(x), vy = val(y)
      if (typeof vx === 'string' || typeof vy === 'string') return String(vx).localeCompare(String(vy)) * dir
      return (vx - vy) * dir
    })
  }
  const [flashList, setFlashList] = useState<MemoriaNote[]>([])
  const [flashNonce, setFlashNonce] = useState(0)
  useEffect(() => {
    let alive = true
    const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
    void listMemoriaNotes(app, memFolder, { kind: 'flash', limit: 200 }).then((ls) => {
      if (!alive) return
      const q = flashQuery.trim().toLowerCase()
      let list = ls
      if (flashTab === 'idea') list = ls.filter((n) => (n.tags || []).every((t) => t !== '拼接'))
      if (q) list = list.filter((n) => ((n.content || '') + ' ' + (n.tags || []).join(' ')).toLowerCase().includes(q))
      setFlashList(list)
    }).catch(() => { /* 忽略 */ })
    return () => { alive = false }
  }, [app, plugin, flashQuery, flashTab, flashNonce])
  const [essayNotes, setEssayNotes] = useState<MemoriaNote[]>([])
  const [essayNonce, setEssayNonce] = useState(0)
  useEffect(() => {
    let alive = true
    const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
    void listMemoriaNotes(app, memFolder, { kind: 'essay', limit: 30 }).then((ls) => { if (alive) setEssayNotes(ls) }).catch(() => { /* 忽略 */ })
    return () => { alive = false }
  }, [app, plugin, essayNonce])
  const [solarOpen, setSolarOpen] = useState(true)
  const [selected, setSelected] = useState<string[]>((pd.workshopQueue ?? []).map((x) => (typeof x === 'string' ? x : x.id)))
  const [draftTitle, setDraftTitle] = useState('')
  const [newDocGroup, setNewDocGroup] = useState('')
  const folderGroups = (pd.folderGroups ?? [])
  const [draftText, setDraftText] = useState('')
  // 草稿模式：new=新建文章；continue=在既有文章上续写（插入到「## 写作构想与草稿」段顶部）
  const [draftMode, setDraftMode] = useState<'new' | 'continue'>('new')
  const [continuePath, setContinuePath] = useState('')
  const [workshopDocsOpen, setWorkshopDocsOpen] = useState(false)
  const [docsNonce, setDocsNonce] = useState(0)

  const [flash, setFlash] = useState('')
  const [refSel, setRefSel] = useState<string[]>([])
  const [refSelOpen, setRefSelOpen] = useState(true)
  // 素材池当前 Tab：'plan'=⚡已标记计划引用（意向池） / 'pasture'=📋 待选去处（供给池）
  const [refSource, setRefSource] = useState<'plan' | 'pasture'>('plan')
  const [marketSearch, setMarketSearch] = useState('')
  const [refCardOpen, setRefCardOpen] = useState<Set<string>>(new Set())
  const [candidateLimit, setCandidateLimit] = useState<number>(20)
  const toggleRefCardOpen = useCallback((id: string) => setRefCardOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n }), [])
  const [batch, setBatch] = useState<{ open: boolean; mode: 'field' | 'pasture' | 'market' }>({ open: false, mode: 'field' })
  const [refDir, setRefDir] = useState('')
  const [presetDirs, setPresetDirs] = useState<string[]>(pd.presetDirs ?? [])
  const [newPresetDir, setNewPresetDir] = useState('')
  const addPresetDir = async () => {
    const d = newPresetDir.trim()
    if (!d || presetDirs.includes(d) || busy) return
    setBusy(true)
    try {
      // 以 pdRef.current 为基底（而非闭包捕获的 pd）：牧场数据有多处 read-modify-write，
      // 同帧内「预创方向」若基于旧副本构造 next，会把刚写入的其它变更整体覆盖
      // （典型症状：刚预创的方向 / 刚归入的卡，重启后消失）。
      const base = pdRef.current
      const next: PastureData = { ...base, presetDirs: [...(base.presetDirs ?? []), d] }
      pdRef.current = next
      await savePasture(plugin, next); setPd(next); setPresetDirs(next.presetDirs!)
      setNewPresetDir('')
      new Notice('已预创方向「' + d + '」')
    } finally { setBusy(false) }
  }
  const removePresetDir = async (d: string) => {
    if (busy) return
    setBusy(true)
    try {
      const base = pdRef.current
      const next: PastureData = { ...base, presetDirs: (base.presetDirs ?? []).filter((x) => x !== d) }
      pdRef.current = next
      await savePasture(plugin, next); setPd(next); setPresetDirs(next.presetDirs!)
      new Notice('已删除预设方向「' + d + '」')
    } finally { setBusy(false) }
  }
  const [activeDir, setActiveDir] = useState<string | null>(null)
  const [dirEditMode, setDirEditMode] = useState(false)
  const [citeMap, setCiteMap] = useState<Record<string, { back: string[]; out: string[] }> | null>(null)
  const [scanning, setScanning] = useState(false)
  const [fruitIds, setFruitIds] = useState<Set<string>>(new Set())
  const [showFieldPick, setShowFieldPick] = useState(false)
  const [autoDaysInput, setAutoDaysInput] = useState('')
  const [fieldFilter, setFieldFilter] = useState<'all' | 'ripe' | 'raw' | 'picked'>('all')
  // 渔场状态
  const [fishMode, setFishMode] = useState<'bridge' | 'mirror' | 'echo' | 'fishing'>('fishing')
  const [showTank, setShowTank] = useState(false)
  const [scanNonce, setScanNonce] = useState(0)
  const [fishWater, setFishWater] = useState<'all' | 'recent7' | 'recent30' | 'star3' | 'theme'>('all')
  const [fishTheme, setFishTheme] = useState('')
  const [fishCatch, setFishCatch] = useState<HighlightBlock[]>([])
  const [fishCasting, setFishCasting] = useState(false)

  const reload = useCallback(async () => {
    const data = await loadPasture(plugin)
    setPd(data)
    setSelected((data.workshopQueue ?? []).map((x) => (typeof x === 'string' ? x : x.id)))
    setBlocks(plugin.blocks ?? [])
  }, [plugin])

  useEffect(() => { reload() }, [reload])

  // 与父视图（高亮块主视图）传入的 blocks 保持同步，切换 tab 后不陈旧
  useEffect(() => { setBlocks(props.blocks) }, [props.blocks, plugin.dataVersion])
  // 键盘漫游：j/k 或 ↑/↓ 移动焦点，Enter 打开，仅纯组件区域生效（输入框内不拦截）
  useEffect(() => {
    const root = document.querySelector('.field-manor-view-container') as HTMLElement | null
    if (!root) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (isModalOpen()) return
      // T2.2：暂放区收起 / 枯水折叠时会留下 display:none 的卡，j/k 不许跳进隐形卡
      // （跳进去的表现是"按了 j 但焦点消失了"，因为 scrollIntoView 对隐形元素无效）
      const cards = (Array.from(root.querySelectorAll('.fm-card')) as HTMLElement[])
        .filter((el) => el.offsetParent !== null)
      if (cards.length === 0) return
      const cur = root.querySelector('.fm-card.is-focus') as HTMLElement | null
      let idx = cur ? cards.indexOf(cur) : -1
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(cards.length - 1, idx + 1) }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1) }
      else if (e.key === 'Enter') { if (cur) { const id = cur.dataset.id; const b = blocks.find((x) => x.id === id); if (b) onNavigate(b.filePath, b.lineNumber, b.id) } return }
      else return
      cards.forEach((c) => c.classList.remove('is-focus'))
      const el = cards[idx]; el.classList.add('is-focus'); el.scrollIntoView({ block: 'nearest' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 读取记忆森林果仓：已采摘果实 blockId 集合（牧场自动入池条件之一）；initAnalyticsStorage 幂等
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        await initAnalyticsStorage(app)
        const fruits = getAnalyticsData().fruitStorageData?.fruits ?? []
        if (alive) setFruitIds(new Set(fruits.map((f) => f.blockId)))
      } catch (_) {
        /* 果仓不可用时忽略（不影响其余入池条件） */
        swallow('views/FieldManorView/FieldManorView:silent', _)
      }
    })()
    return () => { alive = false }
  }, [app])

  // 注入一次性样式：滚动条 + 按钮悬停（仅作用于本视图容器，不污染全局）
  useEffect(() => {
    const id = 'field-manor-styles'
    // 主题类：Obsidian 以 body.theme-dark 为准（prefers-color-scheme 在 Obsidian 内不可靠，
    // 否则深色主题会误用浅色羊皮纸变体，导致浅字配浅底、知识田野文字几乎看不见）
    const applyTheme = () => {
      const dark = document.body.classList.contains('theme-dark')
      document.querySelectorAll('.field-manor-view-container').forEach((el: any) => el.classList.toggle('fm-dark', dark))
    }
    applyTheme()
    const mo = new MutationObserver(applyTheme)
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    if (document.getElementById(id)) { mo.disconnect(); return }
    const st = document.createElement('style')
    st.id = id
    st.textContent = FIELD_MANOR_CSS
    document.head.appendChild(st)
  }, [])

  const todayMood = pd.moodLog.find((m) => m.date === todayStr())?.mood ?? null

  // 记心情：默认记今天；传 date 则为补记 / 修改历史某天（心情面板点曲线触发）
  const chooseMood = async (mood: string, date?: string) => {
    if (busy) return
    const d = date ?? todayStr()
    setBusy(true)
    try {
      const next: PastureData = { ...pd, moodLog: pd.moodLog.filter((m) => m.date !== d) }
      next.moodLog.push({ date: d, mood })
      await savePasture(plugin, next)
      setPd(next)
      new Notice(date ? '已记录 ' + d + ' 的心情' : '已记录今日心情')
    } finally { setBusy(false) }
  }

  /**
   * T5.1：往事件表追加一条流转（追加式，只留最近 2000 条）。
   * 事件表只记"发生过什么"，**不参与状态判定**——状态仍由 ripeMarks / pastureCurated 等真源决定，
   * 这样事件表写坏了也不会把卡的状态搞乱。
   */
  const withFlow = (base: PastureData, k: 'gate1' | 'gate2' | 'release' | 'park' | 'recover' | 'used', id: string): PastureData => ({
    ...base,
    events: [...(base.events ?? []), { k, id, at: Date.now() }].slice(-2000),
  })
  const discardBlock = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      // 初筛觉得无价值：直接离开收件箱(taskDoneIds) + 记入「最近丢弃」(谷仓可找回 7 天)
      const next: PastureData = withFlow({
        ...pd,
        taskDoneIds: Array.from(new Set([...pd.taskDoneIds, id])),
        discarded: [...(pd.discarded ?? []).filter((d) => d.id !== id), { id, at: Date.now() }],
      }, 'release', id)
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已放走，可在旧料「最近放走」找回（保留 7 天）')
    } finally { setBusy(false) }
  }

  // ===== ⑩ 知识占卜 / ⑧ 每日耕作：组件内状态与动作 =====
  const todayStr2 = todayStr()
  const addToFieldLocal = async (id: string) => {
    if (busy) return
    if ((pd.fieldPicked ?? []).includes(id)) { new Notice('🔍 已在收件箱里'); return }
    setBusy(true)
    try {
      const next: PastureData = { ...pd, fieldPicked: [...(pd.fieldPicked ?? []), id] }
      await savePasture(plugin, next); setPd(next); new Notice('🔍 已加入收件箱')
    } finally { setBusy(false) }
  }
  const oracleCard = useMemo(() => {
    if (pd.oracleDate !== todayStr2 || !pd.oracleCardId) return null
    return blocks.find((b) => b.id === pd.oracleCardId) ?? null
  }, [pd.oracleDate, pd.oracleCardId, blocks])
  const rollOracle = async () => {
    if (busy) return
    setBusy(true)
    try {
      const card = getOracleCard(blocks, pd)
      if (!card) { new Notice('暂无可占卜的沉睡卡片'); return }
      const next: PastureData = { ...pd, oracleDate: todayStr2, oracleCardId: card.id }
      await savePasture(plugin, next); setPd(next)
    } finally { setBusy(false) }
  }
  const tillCard = useMemo(() => {
    if (pd.tillLastDate !== todayStr2 || !pd.tillCardId) return null
    return blocks.find((b) => b.id === pd.tillCardId) ?? null
  }, [pd.tillLastDate, pd.tillCardId, blocks])
  // 耕作完成自动检测：对今日耕作卡做任一动作(成熟/入农场/丢弃/归档/入牧场)即打卡；tillDoneDate 防重复与 reload 重算
  useEffect(() => {
    if (!tillCard) return
    if (pd.tillDoneDate === todayStr2) return
    const done = (pd.pastureIds ?? []).includes(tillCard.id)
      || (pd.fieldPicked ?? []).includes(tillCard.id)
      || (pd.discarded ?? []).some((d) => d.id === tillCard.id)
      || (pd.archivedIds ?? []).includes(tillCard.id)
      || (pd.ripeMarks ?? []).some((r) => r.id === tillCard.id)
    if (!done) return
    const ns = (pdRef.current.tillStreak ?? 0) + 1
    // 基于 pdRef（最新值）而非闭包 pd，并立即推进，避免同帧内被其它写入覆盖
    const next: PastureData = { ...pdRef.current, tillStreak: ns, tillDoneDate: todayStr2 }
    pdRef.current = next
    savePasture(plugin, next).then(() => setPd((p) => ({ ...p, tillStreak: ns, tillDoneDate: todayStr2 })))
    new Notice('🌱 今日一块 +1，连续 ' + ns + ' 天')
  }, [tillCard, pd.pastureIds, pd.fieldPicked, pd.discarded, pd.archivedIds, pd.ripeMarks, pd.tillDoneDate])
  const rollTill = async () => {
    if (busy) return
    setBusy(true)
    try {
      const card = pickTillCard(blocks, pd)
      if (!card) { new Notice('今天没有待处理的块'); return }
      const next: PastureData = { ...pd, tillLastDate: todayStr2, tillCardId: card.id }
      await savePasture(plugin, next); setPd(next)
    } finally { setBusy(false) }
  }

  // ② 苏格拉底自问：选 2-3 张卡生成张力问题，综合看法存闪念
  const [showSoc, setShowSoc] = useState(false)
  const [socSel, setSocSel] = useState<string[]>([])
  const [socQ, setSocQ] = useState('')
  const [socAns, setSocAns] = useState('')
  const socToggle = (id: string) => {
    setSocSel((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 3) { new Notice('最多选 3 张'); return prev }
      return [...prev, id]
    })
  }
  const socGen = () => {
    if (socSel.length < 2) { new Notice('至少选 2 张卡'); return }
    const titles = socSel.map((id) => { const b = activeBlocks.find((x) => x.id === id); return (b ? (b.title || b.content || '这张卡') : '这张卡').slice(0, 24) })
    const tpl = SOCRATIC_TEMPLATES[Math.floor(Math.random() * SOCRATIC_TEMPLATES.length)]
    setSocQ(tpl(titles))
  }
  const saveSoc = async () => {
    if (busy) return
    if (socSel.length < 2) { new Notice('至少选 2 张卡再对话'); return }
    if (!socAns.trim()) { new Notice('先写下你的综合看法'); return }
    setBusy(true)
    try {
      const cards = socSel.map((sid) => activeBlocks.find((b) => b.id === sid)).filter(Boolean) as HighlightBlock[]
      const quotes = cards.map((c, i) => (i + 1) + '. ' + (c.title || c.content || '未命名').slice(0, 40)).join(' / ')
      const content = '**张力问题**： ' + (socQ || '').replace(/\r?\n/g, ' ') + '\n**素材卡**： ' + quotes.replace(/\r?\n/g, ' ') + '\n**综合看法**： ' + socAns.trim().replace(/\r?\n/g, ' ') + ' #苏格拉底 #拼接'
      const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
      const nw = memoriaNow()
      await appendMemoriaNote(app, memFolder, { date: nw.date, time: nw.time, content })
      new Notice('🗣 已存入闪念（苏格拉底对话，纯文本）')
      setShowSoc(false); setSocSel([]); setSocQ(''); setSocAns('')
    } finally { setBusy(false) }
  }

  // E4：语义路由——从采集文本推断主题（#标签 或 已有主题子串），减少空想归类
  const routeTheme = useMemo(() => {
    const txt = (capture || '').trim()
    if (!txt) return ''
    const tag = txt.match(/#([\w\u4e00-\u9fa5]+)/)
    if (tag) return tag[1]
    const themes = Array.from(new Set(blocks.map((b) => b.theme).filter((x): x is string => !!x)))
    for (const t of themes) if (txt.includes(t)) return t
    return ''
  }, [capture, blocks])
  const [autoRoute, setAutoRoute] = useState(true)
  const doCapture = async () => {
    let c = capture.trim()
    if (!c || busy) return
    if (autoRoute && !/#([\w\u4e00-\u9fa5]+)/.test(c) && routeTheme) c = c + ' #' + routeTheme
    setBusy(true)
    try {
      const writtenId = await captureBlock(app, c)
      setCapture('')
      const n = new Notice('已采集到「田野牧场/收件箱.md」，下次扫描进入收件箱（5 秒内可撤销）', 5000)
      n.noticeEl.createEl('button', { text: '撤销', cls: 'mod-cta' }).addEventListener('click', () => {
        undoCapture(app, writtenId)
          .then(() => new Notice('已撤销本次采集'))
          .catch((err: any) => new Notice('撤销失败：' + (err?.message ?? String(err))))
        n.hide()
      })
      await reload()
    } catch (e: any) {
      new Notice('采集失败：' + (e?.message ?? String(e)))
    } finally { setBusy(false) }
  }

  // 谷仓归档：归档卡从收件箱/聚类/推荐/原料池中排除
  const archivedIds = useMemo(() => pd.archivedIds ?? [], [pd.archivedIds])
  const activeBlocks = useMemo(() => blocks.filter((b) => !archivedIds.includes(b.id)), [blocks, archivedIds])
  const archivedBlocks = useMemo(() => blocks.filter((b) => archivedIds.includes(b.id)), [blocks, archivedIds])

  // 堆肥休眠胶囊：180 天未编辑且非⭐3、未归档/丢弃/已重生的卡
  const rebornIds = useMemo(() => pd.rebornIds ?? [], [pd.rebornIds])
  // 谷仓·休眠：阈值按「估值」分级——高价值卡（被引用≥2 / 星标 / 收藏）延长至 365 天，避免误休眠宝贝
  const dormantBlocks = useMemo(() => blocks.filter((b) => {
    const idle = Date.now() - (b.fileModifiedAt ?? b.createdAt ?? 0)
    const val = (citeMap?.[b.id]?.back?.length ?? 0) + (b.isStar ? 2 : 0) + (b.isFavorite ? 1 : 0)
    const threshold = (val >= 2 ? 365 : 180) * 86400000
    return idle >= threshold && (b.userRating ?? 0) !== 3 && !archivedIds.includes(b.id) && !rebornIds.includes(b.id) && !(pd.discarded ?? []).some((d) => d.id === b.id) && !(pd.fishTank ?? []).some((f) => f.id === b.id)
  }), [blocks, archivedIds, rebornIds, pd.discarded, pd.fishTank, citeMap])
  // 谷仓·分级休眠：按闲置天数分三级（浅眠 180d~1y / 深眠 1~2y / 长眠 >2y）
  const idleDays = (b: HighlightBlock) => Math.floor((Date.now() - (b.fileModifiedAt ?? b.createdAt ?? 0)) / 86400000)
  const dormantTiers = useMemo(() => {
    const shallow: HighlightBlock[] = [], deep: HighlightBlock[] = [], long: HighlightBlock[] = []
    for (const b of dormantBlocks) {
      const d = idleDays(b)
      if (d < 365) shallow.push(b)
      else if (d < 730) deep.push(b)
      else long.push(b)
    }
    return { shallow, deep, long }
  }, [dormantBlocks])
  const compostLexicon = useMemo(() => pd.compostLexicon ?? [], [pd.compostLexicon])

  // ===== 田野区（预处理·初筛）：最近创建 ∪ 最近编辑 ∪ 手动挑选 =====
  const sevenDaysAgo = useMemo(() => Date.now() - 7 * 86400000, [])
  const ripeMarks = useMemo(() => pd.ripeMarks ?? [], [pd.ripeMarks])
  const pastureIds = useMemo(() => pd.pastureIds ?? [], [pd.pastureIds])
  const fieldPicked = useMemo(() => pd.fieldPicked ?? [], [pd.fieldPicked])
  const fieldCandidates = useMemo(() => computeFieldCandidates(activeBlocks, archivedIds, pastureIds), [activeBlocks, archivedIds, pastureIds])

  // ===== 渔场：发现引擎（纯内存计算不持久化；「重新扫描」bump scanNonce 强制重算） =====
  const fishTankList = useMemo(() => pd.fishTank ?? [], [pd.fishTank])
  const ignoredDisc = useMemo(() => pd.ignoredDiscoveries ?? [], [pd.ignoredDiscoveries])
  const synMap = useMemo(() => ({ ...DEFAULT_SYNONYMS, ...(pd.synonymMap ?? {}) }), [pd.synonymMap])
  const fishDiscoveries = useMemo<FishDiscovery[]>(() => {
    void scanNonce
    const pool = activeBlocks
    const out: FishDiscovery[] = []
    const ignored = new Set(ignoredDisc)
    const pairKey = (kind: string, x: string, y: string) => kind + ':' + (x < y ? x + ':' + y : y + ':' + x)
    // 桥梁：跨主题标签共现（同义词归并；共现≥2个标签优先展示）
    const tagIndex = new Map<string, HighlightBlock[]>()
    for (const b of pool) {
      for (const t of blockTags(b)) {
        const std = normalizeTagWith(synMap, t)
        if (!std || std === '闪念' || std === '拼接' || std === '计划引用' || std === '已经引用') continue
        const arr = tagIndex.get(std) ?? []
        if (arr.indexOf(b) < 0) arr.push(b)
        tagIndex.set(std, arr)
      }
    }
    const bridged = new Map<string, { a: HighlightBlock; b: HighlightBlock; tags: string[] }>()
    tagIndex.forEach((arr, tag) => {
      if (arr.length > 40) return
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        const A = arr[i], B = arr[j]
        if ((A.theme || '') === (B.theme || '')) continue
        const k = pairKey('bridge', A.id, B.id)
        if (ignored.has(k)) continue
        const e = bridged.get(k)
        if (e) { if (e.tags.indexOf(tag) < 0) e.tags.push(tag) } else bridged.set(k, { a: A, b: B, tags: [tag] })
      }
    })
    bridged.forEach((v, k) => out.push({ key: k, kind: 'bridge', a: v.a, b: v.b, evidence: '共同标签：' + v.tags.map((t) => '#' + t).join(' '), priority: v.tags.length >= 2 ? 300 + v.tags.length : 200 }))
    // 镜像：近30天卡片语义相似（F4 本地语义相似度 ≥ 0.45，跨主题；替代原字符 Jaccard）
    const cut = Date.now() - 30 * 86400000
    const recent = pool.filter((b) => (b.createdAt || 0) >= cut || (b.fileModifiedAt || 0) >= cut).slice(0, 200)
    const texts = recent.map((b) => ((b.title || '') + ' ' + (b.content || '')).slice(0, 800))
    for (let i = 0; i < recent.length; i++) for (let j = i + 1; j < recent.length; j++) {
      const A = recent[i], B = recent[j]
      if ((A.theme || '') === (B.theme || '')) continue
      const k = pairKey('mirror', A.id, B.id)
      if (ignored.has(k)) continue
      const sim = semanticSimilarity(texts[i], texts[j])
      if (sim >= 0.45) out.push({ key: k, kind: 'mirror', a: A, b: B, evidence: '语义相似度 ' + Math.round(sim * 100) + '%', priority: 100 + Math.round(sim * 100) })
    }
    // 回声：主题A空窗(≥30天,≥3张) × 主题B近7天活跃(≥3张) → 时间路径
    const byTheme = new Map<string, HighlightBlock[]>()
    for (const b of pool) { const t = b.theme || ''; if (!t) continue; const arr = byTheme.get(t) ?? []; arr.push(b); byTheme.set(t, arr) }
    const idleThemes: { theme: string; last: HighlightBlock }[] = []
    const activeThemes: { theme: string; first: HighlightBlock; n: number }[] = []
    const nowMs = Date.now()
    byTheme.forEach((arr, theme) => {
      const sorted = arr.slice().sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0))
      const last = sorted[sorted.length - 1]
      const recent7 = sorted.filter((b) => nowMs - (b.createdAt || 0) <= 7 * 86400000)
      if (recent7.length >= 3) activeThemes.push({ theme, first: recent7[0], n: recent7.length })
      else if (nowMs - (last.createdAt || 0) >= 30 * 86400000 && sorted.length >= 3) idleThemes.push({ theme, last })
    })
    for (const ia of idleThemes) for (const ab of activeThemes) {
      if (ia.theme === ab.theme) continue
      const k = pairKey('echo', ia.last.id, ab.first.id)
      if (ignored.has(k)) continue
      out.push({ key: k, kind: 'echo', a: ia.last, b: ab.first, evidence: '「' + ia.theme + '」空窗 ' + Math.floor((nowMs - (ia.last.createdAt || 0)) / 86400000) + ' 天 → 「' + ab.theme + '」近 7 天新增 ' + ab.n + ' 张', priority: 50 })
    }
    return out.sort((x, y) => y.priority - x.priority)
  }, [activeBlocks, synMap, ignoredDisc, scanNonce])

  // 渔场动作
  const fishIgnore = async (key: string) => {
    const next: PastureData = { ...pd, ignoredDiscoveries: Array.from(new Set([...(pd.ignoredDiscoveries ?? []), key])) }
    setPd(next); await savePasture(plugin, next)
  }
  const fishClearIgnored = async () => {
    const next: PastureData = { ...pd, ignoredDiscoveries: [] }
    setPd(next); await savePasture(plugin, next); new Notice('已清空忽略项，全部发现重新可见')
  }
  const fishBridgeCard = async (d: FishDiscovery) => {
    const label = d.kind === 'bridge' ? '桥接' : d.kind === 'mirror' ? '合并关联' : '时间桥接'
    const text = '【' + label + '】' + (d.a.title || (d.a.content || '').slice(0, 20)) + ' × ' + (d.b.title || (d.b.content || '').slice(0, 20)) + '\n' + d.evidence + '\n- [[' + pathBasename(d.a.filePath || '') + '#^' + d.a.id + '|' + (d.a.title || '卡片A') + ']]\n- [[' + pathBasename(d.b.filePath || '') + '#^' + d.b.id + '|' + (d.b.title || '卡片B') + ']]'
    await captureBlock(app, text)
    await fishIgnore(d.key)
    new Notice('已生成' + label + '，放进收件箱 🌱')
  }
  const fishCast = (n = 1) => {
    const tankSet = new Set((pd.fishTank ?? []).map((f) => f.id))
    const relSet = new Set((pd.releasedFish ?? []).map((f) => f.id))
    let pool = activeBlocks.filter((b) => !tankSet.has(b.id) && !relSet.has(b.id))
    const nowMs = Date.now()
    if (fishWater === 'recent7') pool = pool.filter((b) => nowMs - (b.createdAt || 0) <= 7 * 86400000)
    else if (fishWater === 'recent30') pool = pool.filter((b) => nowMs - (b.createdAt || 0) <= 30 * 86400000)
    else if (fishWater === 'star3') pool = pool.filter((b) => (b.userRating ?? 0) === 3)
    else if (fishWater === 'theme') pool = pool.filter((b) => (b.theme || '') === fishTheme)
    if (!pool.length) { new Notice('没有能配成对的块了，换一批试试 🎲'); return }
    setFishCasting(true)
    setFishCatch([])
    const delay = 600 + Math.floor(Math.random() * 800)
    setTimeout(() => {
      const picks: HighlightBlock[] = []
      const used = new Set<string>()
      for (let i = 0; i < n && used.size < pool.length; i++) {
        let b = pool[Math.floor(Math.random() * pool.length)]
        let guard = 0
        while (used.has(b.id) && guard++ < 60) b = pool[Math.floor(Math.random() * pool.length)]
        if (used.has(b.id)) break
        used.add(b.id); picks.push(b)
      }
      setFishCatch(picks)
      setFishCasting(false)
    }, delay)
  }
  const fishKeep = async (id: string) => {
    if ((pd.fishTank ?? []).some((f) => f.id === id)) { new Notice('已收藏'); return }
    const next: PastureData = { ...pd, fishTank: [...(pd.fishTank ?? []), { id, at: Date.now() }] }
    setPd(next); await savePasture(plugin, next)
    setFishCatch((c) => c.filter((b) => b.id !== id))
    new Notice('已收藏 ⭐')
  }
  const fishRelease = async (id: string) => {
    const next: PastureData = { ...pd, releasedFish: [...(pd.releasedFish ?? []).filter((f) => f.id !== id), { id, at: Date.now() }] }
    setPd(next); await savePasture(plugin, next)
    setFishCatch((c) => c.filter((b) => b.id !== id))
    new Notice('已略过，之后不再抽到')
  }
  const fishRemoveTank = async (id: string) => {
    const next: PastureData = { ...pd, fishTank: (pd.fishTank ?? []).filter((f) => f.id !== id) }
    setPd(next); await savePasture(plugin, next)
  }
  const fishClearTank = async () => {
    if (!window.confirm('确认清空收藏？（不影响块本身）')) return
    const next: PastureData = { ...pd, fishTank: [] }
    setPd(next); await savePasture(plugin, next); new Notice('收藏已清空')
  }
  const fishToField = async (id: string) => {
    if (pd.fieldPicked.includes(id)) { new Notice('已在收件箱里'); return }
    const next: PastureData = { ...pd, fieldPicked: [...pd.fieldPicked, id] }
    setPd(next); await savePasture(plugin, next); new Notice('已放进收件箱 🔍')
  }
  const ripeSet = useMemo(() => new Set(ripeMarks.map((r) => r.id)), [pd.ripeMarks])
  const ripeAtMap = useMemo(() => new Map(pd.ripeMarks.map((r) => [r.id, r.at])), [pd.ripeMarks])
  const wsAtMap = useMemo(() => new Map((pd.workshopQueue ?? []).map((x) => [typeof x === 'string' ? x : x.id, typeof x === 'string' ? 0 : x.at])), [pd.workshopQueue])

  const psRules = plugin.settings
  const ruleRating = psRules.pastureRuleRating ?? true
  const ruleFav = psRules.pastureRuleFavorite ?? true
  const ruleRef = psRules.pastureRuleRef ?? true
  const ruleFruit = psRules.pastureRuleFruit ?? true
  const ruleHealth = psRules.pastureRuleHealth ?? true
  const ruleStar = psRules.pastureRuleStar ?? true
  const ratingTh = psRules.pastureRatingThreshold ?? 3
  const refTh = psRules.pastureRefThreshold ?? 2
  const healthTh = psRules.pastureHealthThreshold ?? 85
  const healthScoreMap = useMemo(() => computeHealthScoreMap(activeBlocks), [activeBlocks])
  const pastureInfo = useMemo(() => computePastureInfo(activeBlocks, {
    fruitIds, pastureIds, ruleRating, ruleFav, ruleRef, ruleFruit, ruleHealth, ruleStar,
    ratingTh, refTh, healthTh, planTag: PLAN_TAG, pastureExcluded: pd.pastureExcluded ?? [], healthScoreMap,
  }), [activeBlocks, fruitIds, pastureIds, ruleRating, ruleFav, ruleRef, ruleFruit, ruleHealth, ruleStar, ratingTh, refTh, healthTh])
  const inbox = useMemo(() => computeInbox(activeBlocks, sevenDaysAgo, fieldPicked, pd.taskDoneIds, pastureInfo), [activeBlocks, pd.taskDoneIds, fieldPicked, pastureInfo, sevenDaysAgo])
  const ripeCount = useMemo(() => inbox.filter(({ b }) => ripeSet.has(b.id)).length, [inbox, ripeSet])
  const fieldPickedInInbox = useMemo(() => inbox.filter(({ b }) => fieldPicked.includes(b.id)).length, [inbox, fieldPicked])
  const filteredInbox = useMemo(() => computeFilteredInbox(inbox, fieldFilter, ripeSet, fieldPicked), [inbox, fieldFilter, ripeSet, fieldPicked])

  const toggleRipe = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      // 以 pdRef 为基底并立即推进：批量标记（ripeGroup 的 forEach）在同一帧内多次调用，
      // 若继续用闭包里的旧 pd/ripeMarks，后一次会把前一次的结果整个覆盖掉，只有最后一张生效。
      const base = pdRef.current
      const baseMarks = base.ripeMarks ?? []
      const has = baseMarks.some((r) => r.id === id)
      const patched: PastureData = { ...base, ripeMarks: has ? baseMarks.filter((r) => r.id !== id) : [...baseMarks, { id, at: Date.now() }] }
      // 只记"留下"，取消留下不记事件（撤销不是流转）
      const next: PastureData = has ? patched : withFlow(patched, 'gate1', id)
      pdRef.current = next
      await savePasture(plugin, next)
      setPd(next)
    } finally { setBusy(false) }
  }
  const moveRipeToPasture = async () => {
    const ids = ripeMarks.map((r) => r.id)
    if (ids.length === 0 || busy) return
    setBusy(true)
    try {
      const next: PastureData = {
        ...pd,
        pastureIds: Array.from(new Set([...pastureIds, ...ids])),
        ripeMarks: [],
        taskDoneIds: Array.from(new Set([...pd.taskDoneIds, ...ids])),
      }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('📥 已把 ' + ids.length + ' 块送去复筛')
    } finally { setBusy(false) }
  }

  // ===== 农场·智能分批 + 键盘流 =====
  const [smartBatch, setSmartBatch] = useState(false)
  const [kbMode, setKbMode] = useState(false)
  const [kbIndex, setKbIndex] = useState(0)
  const [collapsedBatches, setCollapsedBatches] = useState<Set<string>>(new Set())
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const inboxGroups = useMemo(() => computeInboxGroups(filteredInbox), [filteredInbox])
  const flatInbox = smartBatch ? inboxGroups.flatMap((g) => g.items) : filteredInbox
  const kbList = flatInbox
  const ripeGroup = (ids: string[]) => { ids.forEach((id) => { if (!ripeSet.has(id)) toggleRipe(id) }) }
  const renderFocusCard = (item: { b: HighlightBlock; why: string }, idx: number) => {
    const { b, why } = item
    const ripe = ripeSet.has(b.id)
    const accent = ripe ? 'rgba(245,158,11,.55)' : (why === '👆' ? 'rgba(14,165,233,.55)' : 'rgba(16,185,129,.5)')
    const statusLabel = ripe ? '已留下 ' + elapsedDays(ripeAtMap.get(b.id) ?? 0, nowTick) + ' 天' : (why === '👆' ? '手挑' : '新来的')
    return (
      <div key={b.id} ref={(el) => { cardRefs.current[idx] = el }} style={{ outline: kbMode && kbIndex === idx ? '2px solid var(--interactive-accent)' : 'none', borderRadius: '10px', transition: 'outline .1s' }}>
        <ManorCard b={b} collapsible={longCollapse} accent={accent} onNavigate={onNavigate}
          sources={ripe ? ['fieldKeep'] : (why === '👆' ? ['picked'] : [])}
          top={<div className="fm-card-top"><span className={'fm-card-pill' + (ripe ? ' ripe' : (why === '👆' ? ' picked' : ' fresh'))}>{statusLabel}</span><div className="fm-card-top-actions"><button className="fm-btn" style={btn} onClick={() => toggleRipe(b.id)} disabled={busy}>{ripe ? '↩ 取消留下' : '📋 留下'}</button>{(fieldFilter === 'ripe') && <button className="fm-btn primary" style={btn} onClick={() => enterPasture(b.id)} disabled={busy}>📥 去复筛</button>}</div></div>}
          actions={<>{onEdit
            ? <button className="fm-btn ghost" style={btn} onClick={() => onEdit(b)} title="就地改正文 / 标签 / 评分（不换 id、不跳位）">✏ 编辑</button>
            : <button className="fm-btn ghost" style={btn} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)} title="此入口没提供编辑对话框：去原文改">去原文改</button>}<button className="fm-btn ghost" style={btn} onClick={() => archiveBlock(b.id)} disabled={busy}>收进旧料</button><button className="fm-btn danger" style={btn} onClick={() => discardBlock(b.id)} disabled={busy}>放走</button></>} />
      </div>
    )
  }
  const pickToField = async (id: string) => {
    if (busy) return
    const next = computeNextFieldPicked(pd, fieldPicked, id)
    await savePasture(plugin, next)
    setPd(next)
  }

  const enterPasture = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next = withFlow(computeEnterPasturePatch(pd, pastureIds, id), 'gate1', id)
      await savePasture(plugin, next)
      setPd(next)
      new Notice('📥 已送去复筛')
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!kbMode) return
    const handler = (e: KeyboardEvent) => {
      const ae = document.activeElement as HTMLElement | null
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return
      if (isModalOpen()) return
      if (kbList.length === 0) return
      const cur = kbList[kbIndex]
      const move = (d: number) => setKbIndex((i) => Math.max(0, Math.min(kbList.length - 1, i + d)))
      switch (e.key) {
        case 'ArrowDown': case 'j': e.preventDefault(); move(1); break
        case 'ArrowUp': case 'k': e.preventDefault(); move(-1); break
        case 'Enter': case 'r': case 'm': if (cur) toggleRipe(cur.b.id); e.preventDefault(); break
        // T3.1：e = 就地编辑；没注入 onEdit（降级）时才跳原文改
        case 'e': if (cur) { if (onEdit) onEdit(cur.b); else onNavigate(cur.b.filePath, cur.b.lineNumber, cur.b.id) } break
        case 'a': if (cur) enterPasture(cur.b.id); break
        case 'p': if (cur) pickToField(cur.b.id); break
        case 'd': case 'x': if (cur) discardBlock(cur.b.id); break
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [kbMode, kbList, kbIndex, toggleRipe, enterPasture, discardBlock, onNavigate, pickToField])
  useEffect(() => {
    if (kbMode) cardRefs.current[kbIndex]?.scrollIntoView({ block: 'nearest' })
  }, [kbIndex, kbMode])
  useEffect(() => {
    if (kbList.length === 0) { if (kbIndex !== 0) setKbIndex(0); return }
    if (kbIndex > kbList.length - 1) setKbIndex(kbList.length - 1)
  }, [kbList.length, kbIndex])

  const saveAutoDays = async () => {
    if (busy) return
    const parsed = parseAutoRipenDays(autoDaysInput, defaultRipenDays)
    if (parsed.isEmpty) {
      const next: PastureData = { ...pd, autoRipenDays: 0 }
      await savePasture(plugin, next)
      setPd(next); setAutoDaysInput('')
      new Notice(defaultRipenDays > 0 ? '⏱ 已使用默认 ' + defaultRipenDays + ' 天自动进复筛' : '已关闭自动进复筛')
      return
    }
    if (!parsed.ok) return
    const next: PastureData = { ...pd, autoRipenDays: parsed.value }
    await savePasture(plugin, next)
    setPd(next); setAutoDaysInput('')
    new Notice('⏱ 留下的块满 ' + parsed.value + ' 天后自动进复筛')
  }

  // 定时自动入牧场：成熟标记满 autoRipenDays 天的卡自动迁入（仅真有到期卡才落盘；迁移后 due=0 不会循环）
  useEffect(() => {
    const days = (pd.autoRipenDays && pd.autoRipenDays > 0) ? pd.autoRipenDays : defaultRipenDays
    const ids = computeDueRipeMarks(pd, days)
    if (ids.length === 0) return
    // 同上：基于 pdRef 最新值构造，避免与耕作打卡等同帧写入互相覆盖
    const next = computeAutoPasturePatch(pdRef.current, ids)
    pdRef.current = next
    savePasture(plugin, next).then(() => { setPd(next); new Notice('📥 ' + ids.length + ' 块已到期自动进复筛') })
  }, [pd, plugin])

  // 主题聚类（全库口径，供统计概览/成果墙使用）
  const clusters = useMemo(() => {
    const byThemeMap = new Map<string, HighlightBlock[]>()
    for (const b of activeBlocks) {
      const t = b.theme?.trim() || '未分类'
      if (!byThemeMap.has(t)) byThemeMap.set(t, [])
      byThemeMap.get(t)!.push(b)
    }
    return Array.from(byThemeMap.entries())
      .map(([theme, list]) => ({ theme, list }))
      .sort((a, b) => b.list.length - a.list.length)
  }, [activeBlocks])

  // ===== 牧场 · 二次筛选（沉淀）=====
  // 自动入栏 / 田野晋升只说明「进了池子」，不等于你审过；
  // 所以所有卡默认都是「待你过手」，点过「⭐ 标为沉淀」才算二次筛选完成。
  // ⚠️ 这个集合必须在 pastureBlocks 之前定义：沉淀池现在是**独立真源**，见下方注释。
  const curatedSet = useMemo(() => new Set(pd.pastureCurated ?? []), [pd.pastureCurated])
  const pastureMeta = useMemo(() => {
    const map = new Map<string, { paths: string[]; source: 'auto' | 'field' }>()
    for (const [id, why] of pastureInfo) {
      const paths: string[] = []
      if (why.some((w) => w.startsWith('⭐'))) paths.push('rating')
      if (why.some((w) => w.startsWith('❤'))) paths.push('favorite')
      if (why.some((w) => w.startsWith('🔗'))) paths.push('ref')
      if (why.some((w) => w.startsWith('🍎'))) paths.push('fruit')
      if (why.some((w) => w.startsWith('💯'))) paths.push('health')
      if (why.some((w) => w.startsWith('🌾'))) paths.push('field')
      if (why.some((w) => w.startsWith('🔖') || w.startsWith('🧭'))) paths.push('plan')
      if (why.some((w) => w.startsWith('🔵'))) paths.push('star')
      const source = paths.length === 1 && paths[0] === 'field' ? 'field' : 'auto'
      map.set(id, { paths, source })
    }
    return map
  }, [pastureInfo])
  // 沉淀池是**独立真源**：被你 ⭐ 确认过的卡，即使不再命中实时入池条件也留在池内。
  // 否则评分下调 / 引用数下降时，沉淀名单里还留着 id、卡片却已不在池中（"成员会漂"）——
  // 沉淀的意义就在于"我审过了"，不该被规则变化推翻。
  const pastureBlocks = useMemo(
    () => activeBlocks.filter((b) => pastureInfo.has(b.id) || curatedSet.has(b.id)),
    [activeBlocks, pastureInfo, curatedSet],
  )
  const plannedIdSet = useMemo(() => new Set((pd.plannedRefs ?? []).map((r) => r.blockId)), [pd.plannedRefs])
  const pastureReserve = useMemo(() => pastureBlocks.filter((b) => !plannedIdSet.has(b.id)), [pastureBlocks, plannedIdSet])
  const pasturePlanned = useMemo(() => pastureBlocks.filter((b) => plannedIdSet.has(b.id)), [pastureBlocks, plannedIdSet])
  // 集市「计划引用」选卡池 · 供给池：仅牧场待分流（已筛选/高价值）。
  // 原「🌾全库」（含田野待筛选卡）已按用户要求移除，故固定取 pastureReserve。
  const refCandidates = useMemo(() => {
    const base = pastureReserve
    const archivedSet = new Set<string>(archivedIds)
    const seen = new Set<string>()
    const out: HighlightBlock[] = []
    for (const b of base) {
      if (archivedSet.has(b.id) || seen.has(b.id)) continue
      seen.add(b.id)
      out.push(b)
    }
    return out
  }, [pastureReserve, archivedIds])
  const pastureAutoCount = pastureBlocks.filter((b) => pastureMeta.get(b.id)?.source === 'auto').length
  const pastureFieldCount = pastureBlocks.length - pastureAutoCount
  const pathCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const m of pastureMeta.values()) for (const p of m.paths) c[p] = (c[p] ?? 0) + 1
    return c
  }, [pastureMeta])
  const workshopQueueSet = useMemo(() => new Set((pd.workshopQueue ?? []).map((x) => (typeof x === 'string' ? x : x.id))), [pd.workshopQueue])
  // decayed: referenced>=2 but stale>30d and not in workshop queue; demote from intake
  const decayedSet = useMemo(() => {
    const s = new Set<string>()
    for (const x of pastureReserve) {
      if (curatedSet.has(x.id)) continue // 沉淀过的卡是资产，不因闲置被自动降级出待分流
      if ((x.referenceCount ?? 0) >= 2 && !workshopQueueSet.has(x.id) && (Date.now() - (x.fileModifiedAt ?? 0)) / 86400000 > 30) s.add(x.id)
    }
    return s
  }, [pastureReserve, workshopQueueSet])
  const pastureReserveActive = useMemo(() => pastureReserve.filter((b) => !decayedSet.has(b.id)), [pastureReserve, decayedSet])
  const todoCount = useMemo(() => pastureReserveActive.filter((b) => !workshopQueueSet.has(b.id)).length, [pastureReserveActive, workshopQueueSet])
  // 牧场是二次筛选地，池内卡有两个去向：🧺 待分流（→工坊合成） / 🛒 待交易（→集市引用）
  // 待交易 = 已挂「计划引用」牌、但集市还没给它归方向（尚未成交）的池内卡
  const pastureTradeList = useMemo(
    () => pastureReserveActive.filter((b) => !!(b as any).planToCite || ((b.tags ?? []).includes(PLAN_TAG))),
    [pastureReserveActive],
  )
  const pastureTradeSet = useMemo(() => new Set(pastureTradeList.map((b) => b.id)), [pastureTradeList])
  // ===== 牧场 · 二次筛选（沉淀）=====
  // curatedSet 已在 pastureBlocks 之前定义（沉淀池是独立真源，池内成员要能引用它）。
  const curatedCount = useMemo(() => pastureReserveActive.filter((b) => curatedSet.has(b.id)).length, [pastureReserveActive, curatedSet])
  const pendingCurateCount = useMemo(() => pastureReserveActive.filter((b) => !curatedSet.has(b.id)).length, [pastureReserveActive, curatedSet])
  // 「待分流」＝ 既没进工坊队列、也没挂集市引用牌 —— 全库唯一的待处理真源
  // （此前存在 4 套口径：牧场/工坊两套完全恒等，集市与首页建议各宽一档，数字互相打架）
  // 口径已下沉为纯函数 computePendingDispatchIds，供时光信面板与后续中转站复用同一套。
  const pendingDispatchIds = useMemo(
    () => computePendingDispatchIds(pastureReserveActive, workshopQueueSet, pastureTradeSet),
    [pastureReserveActive, workshopQueueSet, pastureTradeSet],
  )
  const pendingDispatchCount = pendingDispatchIds.length
  // 同步到 plugin：不打开本视图的面板（如时光信）也能读到同一个数 ——
  // 此前它们拿不到而硬编码 0，「牧场待分流」永远显示 0。
  useEffect(() => {
    ;(plugin as unknown as { fmPendingDispatchIds?: string[] }).fmPendingDispatchIds = pendingDispatchIds
  }, [plugin, pendingDispatchIds])
  // 今日工作台（2026-11-16）：沿用同一「算好后同步给外部面板」模式，避免首页另算一套口径。
  useEffect(() => {
    ;(plugin as any).fmPendingCurateCount = pendingCurateCount
    ;(plugin as any).fmCuratedCount = curatedCount
  }, [plugin, pendingCurateCount, curatedCount])

  // ===== 中转站（只读监控）=====
  // 各处都有自己的中转/滞留机制（成熟等待、丢弃可找回、鱼缸暂养、工坊队列、稍后暂存……），
  // 语义各不相同、不能合并；但散在各处时"哪里卡住了"根本看不出来。这里只做**只读汇总**：
  // 把滞留项按最久等待时长排到首页，点一下跳到对应页面去处理，不接管任何一处的逻辑。
  interface TransitItem { key: string; label: string; count: number; oldestAt: number | null; tab: string }
  const transitItems = useMemo<TransitItem[]>(() => {
    const items: TransitItem[] = []
    // 高级模块（谷仓 / 渔场）被关闭时，指向它们的项跳过去只会弹"已关闭"提示，索性不列
    const reachable = (tab: string) => !(hideAdvanced && (tab === 'lake' || tab === 'barn'))
    // 各中转队列元素形状不一（ripeMarks/discarded/workshopQueue 带 at，skippedIds/rebornIds 是纯 id 字符串），
    // 这里只关心「有没有 at」，故按 unknown[] 收口，取值时再断言
    const pushArr = (key: string, label: string, arr: readonly unknown[] | undefined, tab: string) => {
      if (!reachable(tab) || !arr || arr.length === 0) return
      let oldestAt: number | null = null
      for (const x of arr) {
        const at = (x as { at?: number } | undefined)?.at
        if (typeof at === 'number' && at > 0 && (oldestAt === null || at < oldestAt)) oldestAt = at
      }
      items.push({ key, label, count: arr.length, oldestAt, tab })
    }
    const pushN = (key: string, label: string, n: number, tab: string) => {
      if (!reachable(tab) || n <= 0) return
      items.push({ key, label, count: n, oldestAt: null, tab })
    }
    pushArr('ripe', '📋 已留下待定去向', pd.ripeMarks, 'field')
    pushArr('discard', '🗑 丢弃可找回', pd.discarded, 'barn')
    pushArr('fish', '⭐ 收藏', pd.fishTank, 'lake')
    pushArr('ws', '🛠 工坊队列', pd.workshopQueue, 'workshop')
    pushArr('skip', '⏭ 稍后暂存', pd.skippedIds, 'pasture')
    pushArr('reborn', '♻ 已重生待用', pd.rebornIds, 'barn')
    pushN('dispatch', '🔀 待选去处', pendingDispatchIds.length, 'farm')
    pushN('curate', '🆕 待你过手', pendingCurateCount, 'farm')
    pushN('trade', '🛒 集市待成交', pastureTradeSet.size, 'market')
    // 有滞留时长的按"最久的"优先（这些才是真正卡住的）；无时长的按数量排后面
    items.sort((a, b) => {
      if (a.oldestAt !== null && b.oldestAt !== null) return a.oldestAt - b.oldestAt
      if (a.oldestAt !== null) return -1
      if (b.oldestAt !== null) return 1
      return b.count - a.count
    })
    return items
  }, [pd.ripeMarks, pd.discarded, pd.fishTank, pd.workshopQueue, pd.skippedIds, pd.rebornIds, pendingDispatchIds, pendingCurateCount, pastureTradeSet, hideAdvanced])
  const toggleCurated = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const base = pdRef.current
      const cur = base.pastureCurated ?? []
      const patched: PastureData = { ...base, pastureCurated: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }
      // 只记"过"，撤回不记（同 gate1 的口径）
      const next: PastureData = cur.includes(id) ? patched : withFlow(patched, 'gate2', id)
      pdRef.current = next
      await savePasture(plugin, next)
      setPd(next)
    } finally { setBusy(false) }
  }
  /**
   * T3.2：把「过」和「补主题」合成一次操作。
   * 没主题的块先弹一句（可跳过），补上后直接算过了 —— 省掉"过完再去找地方补主题"的两次跳转。
   * 「直接落到该主题那一畦」要等 T4.1 良田分畦上线再接，现在只补标签。
   */
  const passCurateBlock = async (b: HighlightBlock) => {
    if (busy) return
    let typed: string | null = null
    if ((b.tags ?? []).length === 0) {
      typed = await promptTextModal(app, {
        title: '过：这块归到哪个主题？',
        hint: '主题就是 #标签，良田按主题分畦（同主题放一起）。跳过也能过，之后在卡上还能补。',
        placeholder: '如：产品思维',
        okLabel: '补上并进良田',
        cancelLabel: '跳过',
      })
    }
    const t = (typed ?? '').trim().replace(/^#+/, '').replace(/\s+/g, '-')
    if (t) {
      try { await appendTagToBlock(b.id, t); new Notice('已补主题 #' + t) }
      catch (e: any) { new Notice('补主题失败：' + (e?.message ?? String(e))) }
    }
    await toggleCurated(b.id)
    new Notice(t ? '已过 · 归入「' + t + '」' : '已过（未补主题）')
  }
  // ===== 问题台（T7.2）：绑定 / 解绑 / 首选 / 死胡同 / 路标 =====
  // 全部只写 dynamic-data（setBlockQA），正文一个字都不动。
  /** 把一块标成问题，并直接选中它，省掉"标完还要再点一下" */
  const qaMarkQuestion = async (id: string) => {
    await (plugin as any).setBlockQA?.(id, { isQuestion: true, solveState: 'open' })
    setQaFocus(id)
    new Notice('已记为问题，右边挑块当答案')
  }
  /** P0-2：直接写问题 —— captureBlock 落 callout（复用 ^hl- 锚点），再标 isQuestion。
   *  新块写入文件后由既有扫描流程进内存，所以提示里明说「扫描后可见」，不假装立刻出现。 */
  const qaCreateQuestion = async () => {
    const text = qaDraft.trim()
    if (!text) return
    setBusy(true)
    try {
      const id = await captureBlock(app, '❓ ' + text)
      await (plugin as any).setBlockQA?.(id, { isQuestion: true, solveState: 'open' })
      setQaDraft('')
      setQaFocus(id)
      setQaPickOpen(false)
      new Notice('已写下问题并标成「问题」，扫描后出现在问题台')
    } catch (e: any) {
      new Notice('写入问题失败：' + (e?.message ?? String(e)))
    } finally { setBusy(false) }
  }
  const qaBind = async (questionId: string, answerId: string) => {
    const res = checkBind(questionId, answerId, activeBlocks as any)
    if (!res.ok) { new Notice('不能绑：' + res.reason); return }
    await (plugin as any).setBlockQA?.(answerId, res.patch)
    new Notice(res.notice ?? '已挂成这个问题的答案')
  }
  const qaUnbind = async (id: string) => {
    await (plugin as any).setBlockQA?.(id, { parentBlock: undefined, branchState: undefined, best: false })
    new Notice('已解绑，这块回到自由身')
  }
  const qaBest = async (questionId: string, id: string) => {
    // 首选唯一：先把兄弟的 best 清掉，否则会出现两个 ⭐
    for (const sib of answersOf(questionId, activeBlocks as any)) {
      if (sib.id !== id && (sib as any).best) await (plugin as any).setBlockQA?.(sib.id, { best: false, branchState: 'branch' })
    }
    await (plugin as any).setBlockQA?.(id, { best: true, branchState: 'main' })
    new Notice('已设为首选答案')
  }
  const qaDead = async (id: string, dead: boolean) => {
    await (plugin as any).setBlockQA?.(id, { solveState: dead ? 'dead' : 'open' })
    new Notice(dead ? '已标成死胡同（卡还在，随时能重开）' : '已重新打开')
  }
  const qaSignpost = async (id: string, current?: string) => {
    const b = plugin.blocks.find((x) => x.id === id) as any
    if (current) {
      // 已有路标：点一次算一次回看，并跳到那块 —— 这条路真的被走过
      await (plugin as any).setBlockQA?.(id, { signpostViews: (b?.signpostViews ?? 0) + 1 })
      if (b?.filePath) onNavigate(b.filePath, b.lineNumber, b.id)
      return
    }
    const txt = await promptTextModal(app, {
      title: '写一句路标',
      hint: '给未来的自己留一句：这个问题和哪件事其实是一回事？',
      placeholder: '如：和「延迟满足」是一回事',
      okLabel: '存下',
    })
    if (txt && txt.trim()) {
      await (plugin as any).setBlockQA?.(id, { signpost: txt.trim(), signpostViews: 1 })
      new Notice('路标已存，之后点 🧭 会累计回看次数')
    }
  }
  /** 跨问题路标（S3）：从这个问题指到另一个问题。只写 dynamic-data，不碰正文 */
  const qaLink = async (fromId: string, toId: string | undefined) => {
    await (plugin as any).setBlockQA?.(fromId, { signpostTo: toId })
    new Notice(toId ? '路标已挂：从这个问题能跳到那一个' : '路标已撤')
  }

  // 加工区候选 = 牧场待分流（牧场经筛选/编辑后等待送工坊的卡），不再取自全库未归档块
  // 工坊候选必须排除已决定送集市的卡：否则一张挂了「计划引用」牌的卡会同时出现在
  // 工坊和集市两个出口里 —— 这就是「工坊与集市共用一个分发」的根源（一卡两投）。
  const workshopCandidates = useMemo(
    () => pastureReserveActive.filter((b) => !workshopQueueSet.has(b.id) && !pastureTradeSet.has(b.id)),
    [pastureReserveActive, workshopQueueSet, pastureTradeSet],
  )
  /** 已用于产物的原料块 id 集合：来源 ① workshopHistory ② 实际被产物引用的块（citeMap 兜底） */
  const usedBlockIds = useMemo(() => {
    const ids = new Set<string>()
    for (const h of (pd.workshopHistory ?? [])) {
      for (const id of (h.blockIds ?? [])) ids.add(id)
    }
    // 兜底：workshopHistory 丢失/未写时，扫描实际产物中的引用反向判定
    if (citeMap) {
      Object.keys(citeMap).forEach((id) => ids.add(id))
    }
    return ids
  }, [pd.workshopHistory, citeMap])

  /** 已用于产物的原料块（与「未用过」同口径：仅在牧场待分流 workshopCandidates 内统计） */
  const wsUsedBlocks = useMemo(() => workshopCandidates.filter((b) => usedBlockIds.has(b.id)), [workshopCandidates, usedBlockIds])
  const [wsUsedFilter, setWsUsedFilter] = useState('all')
  const workshopCandidatesShown = useMemo(() => {
    if (wsUsedFilter === 'fresh') return workshopCandidates.filter((b) => !usedBlockIds.has(b.id))
    if (wsUsedFilter === 'used') return wsUsedBlocks
    return workshopCandidates
  }, [workshopCandidates, usedBlockIds, wsUsedFilter])
  // 与列表口径一致：原先用全库 usedBlockIds.size，但点进去的列表是候选内子集 → 数字永远 ≥ 列表条数
  const wsUsedCount = wsUsedBlocks.length

  // ===== 集市 · 主题摊位：按 #主题 聚成可逛摊位 =====
  // E5：主题演化时间线——每个主题按创建月份统计卡数，看认知是否随时间增长
  const themeTimeline = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const b of blocks) {
      const t = (b.theme || '').trim()
      if (!t) continue
      const d = new Date(b.createdAt ?? 0)
      const m = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      if (!map.has(t)) map.set(t, new Map())
      const mm = map.get(t)!
      mm.set(m, (mm.get(m) ?? 0) + 1)
    }
    return Array.from(map.entries())
      .map(([theme, months]) => { const arr = Array.from(months.entries()).sort(); const counts = arr.map(([, c]) => c); return { theme, months: arr, total: counts.reduce((s, c) => s + c, 0), max: Math.max(1, ...counts) } })
      .sort((a, b) => b.total - a.total)
      .slice(0, 12)
  }, [blocks])
  const themeGroups = useMemo(() => {
    const map = new Map()
    for (const b of activeBlocks) {
      if (archivedIds.includes(b.id)) continue
      const t = (b.theme || '').trim()
      if (!t) continue
      if (!map.has(t)) map.set(t, [])
      map.get(t).push(b)
    }
    return [...map.entries()]
      .map(([theme, blocks]) => ({ theme, count: blocks.length, blocks }))
      .sort((a, b) => b.count - a.count)
  }, [activeBlocks, archivedIds])
  const [stallTheme, setStallTheme] = useState('all')
  const stallBlocks = useMemo(() => {
    if (stallTheme === 'all') return activeBlocks.filter((b) => !archivedIds.includes(b.id) && (b.theme || '').trim())
    const g = themeGroups.find((x) => x.theme === stallTheme)
    return g ? g.blocks.filter((b: any) => !archivedIds.includes(b.id)) : []
  }, [stallTheme, themeGroups, activeBlocks, archivedIds])

  // ===== 集市 · 知识估值排行：健康·复用·新近 三因子估值 =====
  const valuationList = useMemo(() => {
    const now = Date.now()
    const dayMs = 86400000
    return activeBlocks
      .filter((b) => !archivedIds.includes(b.id))
      .map((b) => {
        const health = healthScoreMap.get(b.id) ?? 0
        const ref = b.referenceCount ?? 0
        const reuseRaw =
          ref * 4 +
          (b.isFavorite ? 6 : 0) +
          (b.isStar ? 6 : 0) +
          (b.copiedCount || 0) * 1 +
          (fruitIds.has(b.id) ? 5 : 0) +
          (b.userRating ?? 0) * 3
        const reuse = Math.round(Math.min(reuseRaw, 60) * 0.6)
        const ageDays = Math.max(0, (now - (b.createdAt || 0)) / dayMs)
        const recency = Math.round(Math.max(0, 60 - ageDays) * 0.35)
        const value = Math.round(health * 0.55 + reuse + recency)
        return { id: b.id, title: b.title || b.content || '(无内容)', theme: b.theme || '', health: Math.round(health), reuse, recency, value }
      })
      .sort((a, b) => b.value - a.value)
  }, [activeBlocks, archivedIds, healthScoreMap, fruitIds])

  // ③ 时光胶囊：按 createdAt 分桶看认知演化 + 回链产物
  const outputSet = useMemo(() => {
    const st = new Set<string>()
    for (const h of (pd.workshopHistory ?? [])) for (const id of h.blockIds) st.add(id)
    if (citeMap) for (const k of Object.keys(citeMap)) if ((citeMap[k].back?.length ?? 0) > 0) st.add(k)
    return st
  }, [pd.workshopHistory, citeMap])
  const timelineBuckets = useMemo(() => {
    const valMap = new Map(valuationList.map((v) => [v.id, v.value]))
    const map = new Map<string, { count: number; sum: number; grown: number }>()
    for (const b of activeBlocks) {
      const t = b.createdAt || 0
      if (!t) continue
      const d = new Date(t)
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      const cur = map.get(key) || { count: 0, sum: 0, grown: 0 }
      cur.count++
      cur.sum += valMap.get(b.id) ?? 0
      if (outputSet.has(b.id)) cur.grown++
      map.set(key, cur)
    }
    const arr = [...map.entries()].map(([key, v]) => ({ key, count: v.count, grown: v.grown, avgVal: Math.round(v.sum / Math.max(1, v.count)) }))
    arr.sort((a, b) => (a.key < b.key ? 1 : -1))
    return arr
  }, [activeBlocks, valuationList, outputSet])
  const timelineMax = Math.max(1, ...timelineBuckets.map((b) => b.count))

  const [pathFilter, setPathFilter] = useState<string>('all')
  /**
   * 途径组内多选（组内 OR，与状态/质量/来源组 AND）。
   * 2026-11-21：此前「状态」和「进入途径」共用 pathFilter 这一个单值 ——
   * 选了「待复筛」就再也点不动某个途径（一选就把状态顶掉），跨维度叠加根本做不到。
   */
  const [pathTags, setPathTags] = useState<string[]>([])
  const [srcFilter, setSrcFilter] = useState<string>('all')
  const [pathView, setPathView] = useState<'flat' | 'byPath' | 'byFile' | 'byBed'>('flat')
  const [pastureSearch, setPastureSearch] = useState('')
  const [pastureSort, setPastureSort] = useState<'created' | 'health' | 'source'>('created')
  const [pastureSelMode, setPastureSelMode] = useState(false)
  const [pastureSelected, setPastureSelected] = useState<Set<string>>(new Set())
  const [pastureMenu, setPastureMenu] = useState<string | null>(null)
  const [pastureMenuRect, setPastureMenuRect] = useState<DOMRect | null>(null)
  const renderPastureMenu = (b: HighlightBlock) => {
    const open = pastureMenu === b.id
    const close = () => setPastureMenu(null)
    return (
      <>
        <button className="fm-btn ghost" style={{ ...btn, padding: '2px 8px' }} onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setPastureMenuRect(r); setPastureMenu(open ? null : b.id) }}>☰</button>
        {open && pastureMenuRect && createPortal(
          <div style={{ position: 'fixed', zIndex: 9999 }}>
            <div style={{ position: 'fixed', inset: 0, zIndex: 9998 }} onClick={close} />
            <div className="fm-pmenu" style={{ position: 'fixed', right: Math.max(8, window.innerWidth - pastureMenuRect.right), top: Math.max(8, Math.min(pastureMenuRect.bottom + 4, window.innerHeight - 300)), zIndex: 9999, maxHeight: 'min(320px, 56vh)', overflowY: 'auto', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', boxShadow: '0 8px 24px rgba(0,0,0,.28)', padding: '4px', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '140px' }}>
              {onEdit
                ? <button className="fm-pmenu-item" onClick={() => { close(); onEdit(b) }} disabled={busy}>✏️ 编辑</button>
                : <button className="fm-pmenu-item" onClick={() => { close(); onNavigate(b.filePath, b.lineNumber, b.id) }} disabled={busy} title="此入口没提供编辑对话框：去原文改">去原文改</button>}
              {/* T2.3：「过 / 不过」已上卡片底栏，菜单里不再重复放同一动作 */}
              {/* 2026-11-01：卡面「↩ 撤回」收进这里（卡面只留 造 / 换 + ⋯），避免一排等权按钮 */}
              {curatedSet.has(b.id) && <button className="fm-pmenu-item" onClick={() => { close(); toggleCurated(b.id) }} disabled={busy} title="撤回：这张退回「待复筛」">↩ 退回待复筛</button>}

              <button className="fm-pmenu-item" onClick={() => { close(); addToWorkshop([b.id]) }} disabled={busy} title="分流到知识工坊：与其它卡拼接成文章 / 短文">🛠 送工坊</button>
              <button className="fm-pmenu-item" onClick={() => { close(); archiveBlock(b.id) }} disabled={busy}>📥 收进旧料</button>
              <button className="fm-pmenu-item" onClick={() => { close(); if ((b as any).planToCite) { void plugin.togglePlanToCite(b.id) } else { void sendToMarket([b.id]) } }} disabled={busy}>{(b as any).planToCite ? '↩ 撤出集市' : '🛒 送集市·待交易'}</button>
              <button className="fm-pmenu-item" onClick={() => { close(); moveOutPasture(b.id) }} disabled={busy}>↩ 移出</button>
              <button className="fm-pmenu-item danger" onClick={() => { close(); discardBlock(b.id) }} disabled={busy}>🗑 丢弃</button>
            </div>
          </div>,
          document.body)
        }
      </>
    )
  }
  const togglePastureSel = (id: string) => setPastureSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [expandedDir, setExpandedDir] = useState<Set<string>>(new Set())
  const toggleExpandDir = (id: string) => setExpandedDir((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  // ===== 计划引用（插件内存储，不污染文档） =====
  // 2026-11-16 口径同源：landedMap 原本定义在下方 ~2787，导致上方良田主列表筛选时拿不到，
  // 只能排除 workshopQueue 一项，与 pasture.tsx 的 isDispatched 三出口口径不一致。
  // 依赖 pd(108) / citeMap(275) 均在本段之前定义，故整段上移到此，不改变语义。
  const plannedRefs = useMemo(() => pd.plannedRefs ?? [], [pd.plannedRefs])
  const softUsedIds = useMemo(() => {
    const s = new Set<string>()
    for (const r of plannedRefs) {
      if (r.docPath && app.vault.getAbstractFileByPath(r.docPath)) s.add(r.blockId)
    }
    return s
  }, [plannedRefs, app])
  const landedMapStrict = useMemo(
    () => landedByPlannedRef(plannedRefs, citeMap),
    [plannedRefs, citeMap]
  )
  const isCitedBlock = (blockId: string): boolean => {
    if (landedMapStrict.get(blockId)) return true
    const back = citeMap?.[blockId]?.back ?? []
    if (back.length > 0) return true
    return !citeMap ? softUsedIds.has(blockId) : false
  }
  const landedMap = useMemo(() => {
    const m = new Map<string, boolean>()
    for (const r of plannedRefs) if (r.blockId) m.set(r.blockId, isCitedBlock(r.blockId))
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannedRefs, citeMap, softUsedIds])

  // 引用衰减：被引用(>=2)但长期未动(>30天)且未入加工区的卡降权沉底，避免短期热门长期占池

  const pastureReserveFiltered = useMemo(() => {
    let list = filterPastureReserve(pastureReserveActive, { workshopQueueSet, pastureTradeSet, landedMap })
    if (pathFilter === 'treasure') list = list.filter((b) => (healthScoreMap.get(b.id) ?? 0) >= 85)
    else if (pathFilter === 'curate') list = list.filter((b) => !curatedSet.has(b.id))
    else if (pathFilter === 'curated') list = list.filter((b) => curatedSet.has(b.id))
    else if (pathFilter === 'trade') list = pastureReserveActive.filter((b) => pastureTradeSet.has(b.id))
    else if (pathFilter === 'plan') list = pasturePlanned
    else if (pathFilter !== 'all') list = list.filter((b) => (pastureMeta.get(b.id)?.paths ?? []).includes(pathFilter))
    // 途径组：组内 OR（任一命中），与上面的状态/质量组是 AND
    if (pathTags.length > 0) {
      list = list.filter((b) => {
        const ps = pastureMeta.get(b.id)?.paths ?? []
        return pathTags.some((k) => ps.includes(k))
      })
    }
    if (srcFilter === 'auto') list = list.filter((b) => pastureMeta.get(b.id)?.source === 'auto')
    else if (srcFilter === 'field') list = list.filter((b) => pastureMeta.get(b.id)?.source === 'field')
    const q = pastureSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((b) => {
        const hay = ((b.title ?? '') + ' ' + (b.content ?? '') + ' ' + (b.tags ?? []).join(' ') + ' ' + b.id).toLowerCase()
        return hay.includes(q)
      })
    }
    const sorted = [...list].sort((a, b) => {
      const da = decayedSet.has(a.id) ? 1 : 0
      const db = decayedSet.has(b.id) ? 1 : 0
      if (da !== db) return da - db
      if (pastureSort === 'health') return (healthScoreMap.get(b.id) ?? 0) - (healthScoreMap.get(a.id) ?? 0)
      if (pastureSort === 'source') {
        const sa = pastureMeta.get(a.id)?.source === 'auto' ? 0 : 1
        const sb = pastureMeta.get(b.id)?.source === 'auto' ? 0 : 1
        if (sa !== sb) return sa - sb
        return (b.createdAt ?? 0) - (a.createdAt ?? 0)
      }
      return (b.createdAt ?? 0) - (a.createdAt ?? 0)
    })
    return sorted
  }, [pastureReserve, pastureMeta, pathFilter, pathTags, srcFilter, pastureSearch, pastureSort, decayedSet, healthScoreMap, workshopQueueSet, pastureTradeSet, landedMap, pastureReserveActive, pasturePlanned, curatedSet])
  const pastureAccent = (b: HighlightBlock): string | undefined => {
    const meta = pastureMeta.get(b.id)
    const dom = (meta?.paths?.[0]) || (meta?.source === 'field' ? 'field' : null)
    return PASTURE_PATHS.find((p) => p.key === dom)?.color
  }
  const pastureCardTop = (b: HighlightBlock): React.ReactNode => {
    const meta = pastureMeta.get(b.id)
    const dom = (meta?.paths?.[0]) || (meta?.source === 'field' ? 'field' : null)
    const pdef = PASTURE_PATHS.find((p) => p.key === dom)
    const hmScore = healthScoreMap.get(b.id) ?? 0
    return (
      <div className="fm-card-top" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center', marginBottom: '2px' }}>
        {pdef && <span style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '6px', background: pdef.color + '22', color: pdef.color, border: '1px solid ' + pdef.color + '55' }}>{pdef.icon} {pdef.label}</span>}
        {b.userRating ? <span style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(245,158,11,0.14)', color: '#c69036' }}>⭐ {b.userRating}</span> : null}
        {b.isFavorite ? <span style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(244,63,94,0.14)', color: '#c07080' }}>❤</span> : null}
        <span title="健康分：0~100，综合引用数 / 收藏 / 结构完整度算出来的" style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(139,92,246,0.14)', color: '#8f6fd0' }}>💯 {Math.round(hmScore)} 分</span>
        <span title="被引用次数：全库有多少条高亮块引用了这一块（这是数字标签，不可点击）" style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(59,130,246,0.14)', color: '#5a8fd0' }}>🔗 {b.referenceCount ?? 0} 引</span>
      </div>
    )
  }
  const pathGroups = useMemo(() => {
    const g: Record<string, HighlightBlock[]> = {}
    for (const p of PASTURE_PATHS) g[p.key] = []
    for (const b of pastureReserveFiltered) {
      const m = pastureMeta.get(b.id)
      if (m) for (const pk of m.paths) (g[pk] = g[pk] || []).push(b)
    }
    return g
  }, [pastureReserveFiltered, pastureMeta])
  const fileGroups = useMemo(() => {
    const m = new Map<string, HighlightBlock[]>()
    for (const b of pastureReserveFiltered) {
      const f = pathBasename(b.filePath || '未知文档')
      if (!m.has(f)) m.set(f, [])
      m.get(f)!.push(b)
    }
    return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length)
  }, [pastureReserveFiltered])
  const pathPills = (b: HighlightBlock) => {
    const m = pastureMeta.get(b.id)
    if (!m) return null
    return PASTURE_PATHS.filter((p) => m.paths.includes(p.key)).map((p) => (
      <span key={p.key} className="fm-card-pill" title={REASON_TEXT[p.key] ?? (p.icon + ' ' + p.label)} style={{ background: p.color + '22', borderColor: p.color + '66', color: p.color }}>
        {p.icon} {p.label}
      </span>
    ))
  }
  /** 卡顶已显示首个进入途径（pastureCardTop 的 pdef），来源行只补剩下的，
   *  否则同一张卡上同一个方向说两遍。只剩一个途径时整行返回 null（行不渲染）。 */
  const pathPillsRest = (b: HighlightBlock) => {
    const m = pastureMeta.get(b.id)
    if (!m || m.paths.length < 2) return null
    const first = m.paths[0]
    return PASTURE_PATHS.filter((p) => p.key !== first && m.paths.includes(p.key)).map((p) => (
      <span key={p.key} className="fm-card-pill" title={REASON_TEXT[p.key] ?? (p.icon + ' ' + p.label)} style={{ background: p.color + '22', borderColor: p.color + '66', color: p.color }}>
        {p.icon} {p.label}
      </span>
    ))
  }
  // ② 单一真相源：待定方向由 planToCite 单一标记驱动（MD 标签 #计划引用 仅作文档侧呈现），
  // 二者取并集避免「素材池⚡」与「待定方向」两个池子分裂
  const pendingPlanned = useMemo(
    () => activeBlocks.filter((b) => (((b.planToCite) || ((b.tags ?? []).includes(PLAN_TAG))) && !plannedIdSet.has(b.id))),
    [activeBlocks, plannedIdSet],
  )
  /**
   * 往块的 callout 行尾追加一个 #标签。
   * 铁律（T3.1 规则 1）：**只动正文那一行，绝不碰 `> ^hl-<id>` 锚点行** ——
   * id 是 ripeMarks / discarded / pastureIds / pastureCurated 的唯一钥匙，锚点一丢状态全断。
   * 计划引用与 T3.2「过时补主题」共用这一套写法，避免两份复制漂移。
   */
  const appendTagToBlock = async (id: string, tag: string) => {
    const cleanTag = String(tag || '').replace(/^#+/, '').trim()
    if (!cleanTag) return
    const b = plugin.blocks.find((x) => x.id === id)
    if (!b || !b.filePath) return
    const file = app.vault.getAbstractFileByPath(b.filePath)
    if (!(file instanceof TFile)) return
    const rawId = id.startsWith('hl-') ? id.slice(3) : id
    await withFileWriteLock(file.path, async () => {
      await app.vault.process(file, (data: string) => {
        const lines = data.split(String.fromCharCode(10))
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].trim().startsWith('> ^hl-' + rawId)) {
            const cIdx = i - 1
            if (cIdx >= 0 && !lines[cIdx].includes('#' + cleanTag)) {
              lines[cIdx] = lines[cIdx].replace(/\s+$/, '') + ' #' + cleanTag
            }
            break
          }
        }
        return lines.join(String.fromCharCode(10))
      })
    })
  }
  const ensurePlanTag = async (id: string) => appendTagToBlock(id, PLAN_TAG)
  const removePlanTag = async (id: string) => {
    const b = plugin.blocks.find((x) => x.id === id)
    if (!b || !b.filePath) return
    const file = app.vault.getAbstractFileByPath(b.filePath)
    if (!(file instanceof TFile)) return
    const rawId = id.startsWith('hl-') ? id.slice(3) : id
    await withFileWriteLock(file.path, async () => {
      await app.vault.process(file, (data: string) => {
        const lines = data.split(String.fromCharCode(10))
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].trim().startsWith('> ^hl-' + rawId)) {
            const cIdx = i - 1
            if (cIdx >= 0) {
              const nl = lines[cIdx].replace('#' + PLAN_TAG, '').replace(/\s+/g, ' ').trim()
              lines[cIdx] = nl
            }
            break
          }
        }
        return lines.join(String.fromCharCode(10))
      })
    })
  }
  const moveOutPasture = async (id: string) => {
    if (busy) return
    const wasField = pastureIds.includes(id)
    const next: PastureData = {
      ...pd,
      pastureIds: pastureIds.filter((x) => x !== id),
      pastureExcluded: wasField ? (pd.pastureExcluded ?? []) : Array.from(new Set([...(pd.pastureExcluded ?? []), id])),
      // 移出牧场 ≠ 已处理：不解除 taskDoneIds 会让这张卡既不在牧场、也回不了农场收件箱，
      // 还会被 stats.processed 计入「已处理」，等于凭空消失再也找不回来。
      taskDoneIds: (pd.taskDoneIds ?? []).filter((x) => x !== id),
    }
    await savePasture(plugin, next)
    setPd(next)
    new Notice(wasField ? '已退回初筛（初筛直留卡）' : '已退回初筛（已加入黑名单，满足条件将不再自动过闸）')
  }

  // 池内主题聚类（牧场只聚牧场成员）
  const pastureClusters = useMemo(() => {
    const m = new Map<string, HighlightBlock[]>()
    for (const b of pastureBlocks) {
      const t = b.theme?.trim() || '未分类'
      if (!m.has(t)) m.set(t, [])
      m.get(t)!.push(b)
    }
    return Array.from(m.entries()).map(([theme, list]) => ({ theme, list })).sort((a, b) => b.list.length - a.list.length)
  }, [pastureBlocks])
  const pastureByTheme = useMemo(() => {
    const m = new Map<string, HighlightBlock[]>()
    for (const c of pastureClusters) m.set(c.theme, c.list)
    return m
  }, [pastureClusters])

  const toggleSelect = (id: string) => {
    setQueue(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }
  const dragIdRef = useRef<string | null>(null)
  const reorderSelected = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= selected.length || toIdx >= selected.length) return
    const next = selected.slice()
    const [m] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, m)
    setQueue(next)
  }
  const selectedBlocks = useMemo(() => blocks.filter((b) => selected.includes(b.id)), [blocks, selected])
  const setQueue = (next: string[]) => {
    const n2: PastureData = { ...pd, workshopQueue: next.map((id) => ({ id, at: Date.now() })) }
    setSelected(next)
    setPd(n2)
    void savePasture(plugin, n2)
  }
  /** 清空加工区原料队列（工坊「🧹 清空」用，卡片本身不删除，只是从队列里退出） */
  const clearQueue = () => {
    if ((selected?.length ?? 0) === 0) return
    const n = selected.length
    setQueue([])
    new Notice('🛠 已清空 ' + n + ' 块原料（块仍在良田，未删除）')
  }
  const addToWorkshop = (ids: string[]) => {
    if (!ids || ids.length === 0) return
    const merged = Array.from(new Set([...selected, ...ids]))
    setQueue(merged)
    new Notice('🧺 已加入加工区原料队列：' + Array.from(new Set(ids)).length + ' 张（到加工坊与其它卡拼接成新创作）')
  }

  /** 牧场另一条出路：把池内卡挂上「计划引用」牌送集市，等待被引用（= 待交易） */
  const sendToMarket = async (ids: string[]) => {
    const uniq = Array.from(new Set(ids || []))
    if (uniq.length === 0 || busy) return
    setBusy(true)
    try {
      let n = 0
      for (const id of uniq) {
        const b = blocks.find((x) => x.id === id)
        if (!b) continue
        if (!(b as any).planToCite) { await plugin.togglePlanToCite(id); n++ }
      }
      new Notice(n > 0 ? '🛒 已挂上待交易牌 ' + n + ' 张，到集市「待定方向」里归入方向即成交' : '这些卡已在待交易队列中')
    } finally { setBusy(false) }
  }

  // 合成前防重复，分两档处理：
  //   🚫 完全重复（原料集一模一样）→ 硬拦截，不再给「仍然拼接」按钮（避免产出双胞胎产物）
  //   ⚠  高度重合（Jaccard ≥ 0.8）/ 已用过的块 / 内容近似 → 软提示，用户确认后仍可继续
  const DUP_SIMILAR_THRESHOLD = 0.8
  /** 完全重复时的拦截弹窗：只给「打开已有产物」与「取消」，不给继续入口 */
  const blockExactDuplicate = (rec: { title?: string; file?: string; time?: number }): Promise<boolean> => {
    return new Promise((resolve) => {
      const modal = new (class extends Modal {
        onOpen() {
          const { contentEl } = this
          contentEl.empty()
          contentEl.style.padding = '18px 22px'
          const h = contentEl.createEl('div', { text: '🚫 这批原料已经合成过' })
          h.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:10px;color:var(--text-normal)'
          const sub = contentEl.createEl('div', {
            text: '当前选中的原料卡与已有产物《' + (rec.title || '未命名产物') + '》完全一致，再合成只会得到一篇重复文章。',
          })
          sub.style.cssText = 'font-size:12.5px;line-height:1.7;color:var(--text-muted);margin-bottom:8px'
          const tip = contentEl.createEl('div', { text: '想改稿就打开那篇继续编辑；想换内容就回工坊换掉几张原料卡（换 1 张即不再算完全重复）。' })
          tip.style.cssText = 'font-size:12px;line-height:1.7;color:var(--text-muted);margin-bottom:4px'
          if (rec.file) {
            const p = contentEl.createEl('div', { text: '产物位置：' + rec.file })
            p.style.cssText = 'font-size:11px;color:var(--text-faint);margin-top:6px;word-break:break-all'
          }
          const bar = contentEl.createDiv()
          bar.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:16px'
          const cancel = bar.createEl('button', { text: '回工坊换原料' })
          cancel.addEventListener('click', () => { this.close(); resolve(false) })
          if (rec.file) {
            const open = bar.createEl('button', { text: '📖 打开已有产物' })
            open.style.cssText = 'background:var(--interactive-accent);color:var(--text-on-accent)'
            open.addEventListener('click', () => { this.close(); resolve(false); void openDoc(rec.file as string) })
          }
        }
        onClose() { this.contentEl.empty() }
      })(app)
      modal.open()
    })
  }
  const confirmSynthesisIfNeeded = (blocks: HighlightBlock[]): Promise<boolean> => {
    return new Promise((resolve) => {
      const seen = new Set<string>()
      const deduped: HighlightBlock[] = []
      for (const b of blocks) { if (b && b.id && !seen.has(b.id)) { seen.add(b.id); deduped.push(b) } }
      const ids = deduped.map((b) => b.id)
      const exact = findExactProduct(pd.workshopHistory ?? [], ids)
      if (exact) { void blockExactDuplicate(exact).then(resolve); return }
      const alreadyUsed = deduped.filter((b) => usedBlockIds.has(b.id))
      const groups = clusterDuplicates(deduped, { similarityThreshold: 0.85, enableSimilarity: true }).filter((g) => g.members.length > 1)
      const similar = findSimilarProduct(pd.workshopHistory ?? [], ids, DUP_SIMILAR_THRESHOLD)
      const dupProduct = similar ? { title: similar.rec.title || '未命名产物', jaccard: similar.jaccard } : null
      if (alreadyUsed.length === 0 && groups.length === 0 && !dupProduct) { resolve(true); return }
      const modal = new (class extends Modal {
        onOpen() {
          const { contentEl } = this
          contentEl.empty()
          contentEl.style.padding = '18px 22px'
          const h = contentEl.createEl('div', { text: '⚠ 拼接前提示' })
          h.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:10px;color:var(--text-normal)'
          const sub = contentEl.createEl('div', { text: '检测到以下可能重复的情况，是否继续？' })
          sub.style.cssText = 'font-size:12px;color:var(--text-muted);margin-bottom:8px'
          if (alreadyUsed.length > 0) {
            const t = contentEl.createEl('div', { text: '· 已拼过的块（' + alreadyUsed.length + '）：' })
            t.style.cssText = 'margin:8px 0 4px;font-weight:600;color:var(--text-normal)'
            const list = contentEl.createEl('div')
            list.style.cssText = 'font-size:12px;color:var(--text-muted);max-height:110px;overflow:auto;white-space:pre-wrap'
            list.textContent = alreadyUsed.map((b) => '  ' + (b.title || b.id)).join('\n')
          }
          if (groups.length > 0) {
            const t = contentEl.createEl('div', { text: '· 内容近似重复的块（' + groups.length + ' 组）：' })
            t.style.cssText = 'margin:8px 0 4px;font-weight:600;color:var(--text-normal)'
            const list = contentEl.createEl('div')
            list.style.cssText = 'font-size:12px;color:var(--text-muted);white-space:pre-wrap'
            list.textContent = groups.map((g) => '  ' + g.members.map((m) => m.title || m.id).join('  ↔  ')).join('\n')
          }
          if (dupProduct) {
            const t = contentEl.createEl('div', { text: '· 与已有产物高度重合（约 ' + Math.round(dupProduct.jaccard * 100) + '%）：《' + dupProduct.title + '》—— 可能产生重复产物' })
            t.style.cssText = 'margin:8px 0 4px;font-weight:600;color:var(--text-error)'
          }
          const bar = contentEl.createDiv()
          bar.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:16px'
          const cancel = bar.createEl('button', { text: '取消' })
          cancel.addEventListener('click', () => { this.close(); resolve(false) })
          const ok = bar.createEl('button', { text: '仍然拼接' })
          ok.style.cssText = 'background:var(--interactive-accent);color:var(--text-on-accent)'
          ok.addEventListener('click', () => { this.close(); resolve(true) })
        }
        onClose() { this.contentEl.empty() }
      })(app)
      modal.open()
    })
  }

  // 查看全文模态：复用 Obsidian Modal，避免小卡片看不到内容（灵感/短文/合成产物）
  const openFullTextView = (title: string, body: string) => {
    const modal = new (class extends Modal {
      onOpen() {
        const { contentEl } = this
        contentEl.empty()
        contentEl.style.padding = '18px 22px'
        const h = contentEl.createEl('div', { text: title || '（无标题）' })
        h.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:10px;color:var(--text-normal);white-space:pre-wrap;word-break:break-word'
        const p = contentEl.createEl('div', { text: body })
        p.style.cssText = 'font-size:13px;line-height:1.7;color:var(--text-normal);white-space:pre-wrap;word-break:break-word;max-height:70vh;overflow:auto'
      }
      onClose() { this.contentEl.empty() }
    })(app)
    modal.open()
  }

  // 工坊·主题分拆：一张长卡拆成多张聚焦卡，进入收件箱
  const splitToField = async (id: string) => {
    if (busy) return
    const b = blocks.find((x) => x.id === id)
    if (!b) return
    const text = (b.content || b.title || '').trim()
    if (!text) { new Notice('卡片无内容可拆分'); return }
    const segs = text.split(/\n\s*\n/).flatMap((p) => p.split(/([。！？!?；;])/).reduce((acc: string[], cur: string, idx: number, arr: string[]) => { if (idx % 2 === 0) { acc.push(cur) } else { acc[acc.length - 1] = (acc[acc.length - 1] || '') + cur } return acc }, [])).map((s) => s.trim()).filter((s) => s.length > 0)
    if (segs.length <= 1) { new Notice('该卡片只有一段，无需拆分'); return }
    setBusy(true)
    try {
      for (const seg of segs) {
        const tag = b.theme ? ' #' + b.theme : ''
        await captureBlock(app, seg + tag)
      }
      new Notice('✂ 已拆分为 ' + segs.length + ' 张卡，进入收件箱')
      await reload()
    } catch (e: any) {
      new Notice('拆分失败：' + (e?.message ?? String(e)))
    } finally { setBusy(false) }
  }

  /**
   * 卡片全文预览模态 —— 全卡片统一的「点卡片看全文」入口（通过 BlockPreviewCtx 下发）。
   * 不离开当前页面；「定位原文 / 编辑」降级为模态内的显式按钮，
   * 避免用户只想读一遍却被直接跳走。
   */
  const viewBlockFull = (b: HighlightBlock) => {
    const when = (t?: number) => {
      if (!t) return ''
      const d = new Date(t)
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    }
    const modal = new (class extends Modal {
      onOpen() {
        const { contentEl, modalEl } = this
        contentEl.empty()
        modalEl.addClass('fm-pv-modal')
        contentEl.createEl('div', {
          cls: 'fm-pv-title',
          text: b.title || (b.content || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '（无内容）',
        })

        const meta = contentEl.createDiv({ cls: 'fm-pv-meta' })
        if (b.theme) meta.createSpan({ cls: 'fm-pv-theme', text: '#' + b.theme })
        if (b.createdAt) meta.createSpan({ text: '📅 ' + when(b.createdAt) })
        if (b.filePath) meta.createSpan({ text: '📄 ' + pathBasename(b.filePath) })
        if (b.id) meta.createSpan({ text: '🔖 ' + b.id })

        contentEl.createDiv({ cls: 'fm-pv-body', text: b.content || b.title || '（无内容）' })

        const bar = contentEl.createDiv({ cls: 'fm-pv-actions' })
        const goBtn = bar.createEl('button', { text: '🎯 定位原文' })
        goBtn.title = '跳转到原文所在位置'
        goBtn.onclick = () => { this.close(); onNavigate(b.filePath, b.lineNumber, b.id) }
        if (onEdit) {
          const edBtn = bar.createEl('button', { text: '✏️ 编辑' })
          edBtn.title = '打开高亮块编辑对话框'
          edBtn.onclick = () => { this.close(); onEdit(b) }
        }
        const closeBtn = bar.createEl('button', { text: '关闭', cls: 'mod-cta' })
        closeBtn.onclick = () => this.close()
      }
      onClose() { this.contentEl.empty() }
    })(app)
    modal.open()
  }

  const [splitByTheme, setSplitByTheme] = useState(false)
  const [lastOutput, setLastOutput] = useState<{ title: string; file: string; time: number; n: number } | null>(null)
  const runSynthesis = async () => {
    if (busy || selectedBlocks.length < 2) return
    const go = await confirmSynthesisIfNeeded(selectedBlocks)
    if (!go) return
    setBusy(true)
    try {
      if (splitByTheme) {
        const groups = new Map()
        for (const b of selectedBlocks) { const k = (b.theme || '未分类').trim(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b) }
        const recs = []
        let count = 0
        for (const [theme, gbs] of Array.from(groups.entries())) {
          if (gbs.length === 0) continue
          const { title, content } = await buildSynthesisContent(app, gbs)
          const ttl = theme === '未分类' ? title : title + ' · #' + theme
          const file = await writeSynthesisFile(app, ttl, content, newDocGroup, plugin.settings.workshopFolder)
          recs.push({ id: generateBlockId(), title: ttl, time: Date.now(), blockIds: gbs.map((b: any) => b.id), file })
          count++
        }
        const next = { ...pdRef.current, workshopHistory: [...recs.slice().reverse(), ...(pdRef.current.workshopHistory ?? [])] }
        await savePasture(plugin, next); setPd(next); setQueue([])
        if (recs.length > 0) setLastOutput({ title: recs[0].title, file: recs[0].file, time: Date.now(), n: selectedBlocks.length })
        new Notice('✅ 已按主题拆成 ' + count + ' 篇系列文章')
        return
      }
      const { title, content } = await buildSynthesisContent(app, selectedBlocks)
      const file = await writeSynthesisFile(app, title, content, newDocGroup, plugin.settings.workshopFolder)
      new Notice('✅ 已合成新文章：' + file)
      setLastOutput({ title: title, file: file, time: Date.now(), n: selectedBlocks.length })
      const rec: WorkshopRecord = { id: generateBlockId(), title, time: Date.now(), blockIds: selectedBlocks.map((b) => b.id), file }
      // 以 pdRef.current 为基底：合成是异步流程（可能跨数秒），闭包里的 pd 可能已过期，
      // 用过期副本写回会把这段时间内产生的记录整体覆盖掉（表现就是「刚合成的产物看不到」）。
      const next: PastureData = { ...pdRef.current, workshopHistory: [rec, ...(pdRef.current.workshopHistory ?? [])] }
      await savePasture(plugin, next)
      getMemoryService()?.append('workshop', undefined, `工坊合成了新文章《${title}》（用 ${selectedBlocks.length} 张卡）`)
      setPd(next); setQueue([])
    } catch (e: any) { new Notice('合成失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }
  const createDraft = async () => {
    const body = draftText.trim()
    // ── 续写模式：插入到既有文章「## 写作构想与草稿」段顶部（最新构想在最上）；
    //    若该文章没有这个段，则兜底在文末新建该段再写入，绝不覆盖已有内容。
    if (draftMode === 'continue') {
      if (!continuePath) { new Notice('请先选择要续写的文章'); return }
      if (!body) { new Notice('请先写下要续写的内容'); return }
      if (busy) return
      setBusy(true)
      try {
        const file = app.vault.getAbstractFileByPath(continuePath)
        if (!(file instanceof TFile)) { new Notice('找不到该文章，请在上方「写作区文档」点 🔄 刷新'); return }
        const old = await app.vault.read(file)
        const stamp = new Date().toLocaleString('zh-CN')
        const seg = '---\n\n🕒 ' + stamp + '\n\n' + body + '\n'
        const lines = old.split('\n')
        const idx = lines.findIndex((l) => /^##\s+写作构想与草稿\s*$/.test(l))
        let next: string
        if (idx >= 0) {
          // 插到该标题行正下方（跳过紧随的空行）→ 新构想排在该段最顶部
          let ins = idx + 1
          while (ins < lines.length && lines[ins].trim() === '') ins++
          lines.splice(ins, 0, seg)
          next = lines.join('\n')
        } else {
          // 兜底：无「## 写作构想与草稿」段 → 文末补建该段再写入
          next = old.replace(/\s*$/, '') + '\n\n## 写作构想与草稿\n\n' + seg
        }
        await withFileWriteLock(normalizePath(continuePath), async () => await app.vault.modify(file, next))
        setDraftText('')
        setDocsNonce((x) => x + 1)
        new Notice('✅ 已续写进《' + file.basename + '》' + (idx >= 0 ? '（构想段顶部）' : '（文末新建构想段）'))
        const leaf = app.workspace.getLeaf('tab')
        await leaf.openFile(file)
      } catch (e: any) { new Notice('续写失败：' + (e?.message ?? String(e))) }
      finally { setBusy(false) }
      return
    }
    // ── 新建模式 ──
    const t = draftTitle.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      const folder0 = plugin.settings.workshopFolder || '田野牧场/文章库'
      const folder = newDocGroup && newDocGroup.trim() ? folder0 + '/' + newDocGroup.trim().replace(/[\\/:*?"<>|#^%]/g, '_') : folder0
      try { await app.vault.createFolder(folder0) } catch (_) {
        /* 已存在 */
        swallow('views/FieldManorView/FieldManorView:silent', _)
      }
      try { await app.vault.createFolder(folder) } catch (_) {
        /* 已存在 */
        swallow('views/FieldManorView/FieldManorView:silent', _)
      }
      const safe = t.replace(/[\\/:*?"<>|#^%]/g, '_').trim() || '未命名'
      let fname = folder + '/' + safe + '.md'
      let i = 1
      while (app.vault.getAbstractFileByPath(fname)) { fname = folder + '/' + safe + '-' + (i++) + '.md' }
      const content = '# ' + t + '\n\n## 写作构想与草稿\n\n' + (draftText.trim() || '') + '\n'
      const file = await withFileWriteLock(normalizePath(fname), async () => await app.vault.create(normalizePath(fname), content))
      setDraftTitle(''); setDraftText('')
      new Notice('✅ 已创建草稿：' + fname)
      const rec: WorkshopRecord = { id: generateBlockId(), title: t, time: Date.now(), blockIds: [], file: fname }
      const next: PastureData = { ...pdRef.current, workshopHistory: [rec, ...(pdRef.current.workshopHistory ?? [])] }
      await savePasture(plugin, next); setPd(next)
      const leaf = app.workspace.getLeaf('tab')
      await leaf.openFile(file)
    } catch (e: any) { new Notice('创建草稿失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }
  const runSynthesisToMemoria = async () => {
    if (busy || selectedBlocks.length < 2) return
    const go = await confirmSynthesisIfNeeded(selectedBlocks)
    if (!go) return
    setBusy(true)
    try {
      const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
      const autoTitle = selectedBlocks.slice(0, 2).map((b) => (b.title || b.theme || (b.content || '').trim().slice(0, 8) || '块')).join('·') + (selectedBlocks.length > 2 ? ' 等' + selectedBlocks.length + '篇' : '')
      const { note } = await appendEssayToMemoria(app, memFolder, selectedBlocks, autoTitle)
      const yearFile = memFolder + '/' + new Date().getFullYear() + '.md'
      const blockIdSet = [...selectedBlocks.map((b) => b.id)].sort().join('|')
      const base = pdRef.current // 同上：异步流程里闭包 pd 可能过期，写入统一以最新值为基底
      const prev = (base.workshopHistory ?? []).find((r) => [...(r.blockIds ?? [])].sort().join('|') === blockIdSet)
      let workshopHistory: WorkshopRecord[]
      const memInfo = { memoriaId: note?.id, memoriaPath: note?.path, memoriaLine: note?.startLine }
      if (prev) {
        // HZ-12：更新时**移到最前**。原来原地 map 替换，记录留在列表中间，产物区看不出变化。
        const updated: WorkshopRecord = { ...prev, title: autoTitle + '（短文）', time: Date.now(), file: yearFile, ...memInfo }
        workshopHistory = [updated, ...(base.workshopHistory ?? []).filter((r) => r.id !== prev.id)]
        new Notice('♻ 已更新产物《' + (updated.title || '未命名') + '》，已置顶在「工坊 → 合成产物」')
      } else {
        const rec: WorkshopRecord = { id: generateBlockId(), title: autoTitle + '（短文）', time: Date.now(), blockIds: selectedBlocks.map((b) => b.id), file: yearFile, ...memInfo }
        workshopHistory = [rec, ...(base.workshopHistory ?? [])]
      }
      const next: PastureData = { ...base, workshopHistory }
      await savePasture(plugin, next)
      setPd(next); setQueue([])
      setEssayNonce((x) => x + 1)
      new Notice('已存为知识短文（#拼接 · 正文+[n]链接注释）：' + yearFile)
    } catch (e: any) { new Notice('存为短文失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }

  const openSynthesisModal = async () => {
    if (selected.length < 2) { new Notice('请至少选择 2 个块用于合成'); return }
    const go = await confirmSynthesisIfNeeded(selectedBlocks)
    if (!go) return
    const modal = new (class extends Modal {
      private root: ReturnType<typeof ReactDOM.createRoot> | null = null
      private list: HighlightBlock[] = selectedBlocks
      private initialTitle = ''
      private initialContent = ''
      /** 统一构造 props：原料变化（移除块）后重渲染，避免模态里显示的是打开时的旧快照 */
      private element() {
        const sim = findSimilarProduct(pdRef.current?.workshopHistory ?? [], this.list.map((b) => b.id), DUP_SIMILAR_THRESHOLD)
        const exact = findExactProduct(pdRef.current?.workshopHistory ?? [], this.list.map((b) => b.id))
        const warn = exact
          ? { level: 'exact' as const, text: '这批原料与已有产物《' + (exact.title || '未命名产物') + '》完全一样，保存时会被拦下。想继续就先移除或换掉至少 1 张卡。' }
          : sim
            ? { level: 'similar' as const, text: '与已有产物《' + (sim.rec.title || '未命名产物') + '》原料重合约 ' + Math.round(sim.jaccard * 100) + '%，保存前确认不是重复稿。' }
            : null
        return React.createElement(SynthesisPreviewModalContent, {
          selectedBlocks: this.list,
          initialTitle: this.initialTitle,
          initialContent: this.initialContent,
          app,
          busy,
          dupWarning: warn,
          onRemove: (id: string) => {
            toggleSelect(id)
            this.list = this.list.filter((b) => b.id !== id)
            this.root?.render(this.element())
            this.refreshTitle()
            if (this.list.length < 2) new Notice('已不足 2 块，回工坊再补原料或直接关掉本窗口')
          },
          onClose: () => this.close(),
          onSaveMd: async (t: string, c: string) => {
            // 保存前复查：模态里可能刚移除/加过原料，也可能开了很久、期间已经合成过一次
            const ex = findExactProduct(pdRef.current?.workshopHistory ?? [], this.list.map((b) => b.id))
            if (ex) { new Notice('🚫 这批原料已合成过《' + (ex.title || '未命名产物') + '》，已阻止生成重复产物'); return }
            const safe = t.trim().replace(/[\\/:*?"<>|#^%]/g, '_') || '未命名文章'
            const file = await writeSynthesisFile(app, safe, c)
            const rec: WorkshopRecord = { id: generateBlockId(), title: safe, time: Date.now(), blockIds: this.list.map((b) => b.id), file }
            const base = pdRef.current
            const next: PastureData = { ...base, workshopHistory: [rec, ...(base.workshopHistory ?? [])] }
            await savePasture(plugin, next); setPd(next); setQueue([])
            setLastOutput({ title: safe, file: file, time: Date.now(), n: this.list.length })
            getMemoryService()?.append('workshop', undefined, `工坊合成了新文章《${safe}》（用 ${this.list.length} 张卡）`)
            new Notice('已保存文章：' + file); this.close()
          },
          onSaveMemoria: async (t: string, c: string) => {
            const ex = findExactProduct(pdRef.current?.workshopHistory ?? [], this.list.map((b) => b.id))
            if (ex) { new Notice('🚫 这批原料已合成过《' + (ex.title || '未命名产物') + '》，已阻止生成重复短文'); return }
            const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
            const { note } = await appendEssayToMemoriaCustom(app, memFolder, t, c)
            const yearFile = memFolder + '/' + new Date().getFullYear() + '.md'
            const rec: WorkshopRecord = { id: generateBlockId(), title: t + '（短文）', time: Date.now(), blockIds: this.list.map((b) => b.id), file: yearFile, memoriaId: note?.id, memoriaPath: note?.path, memoriaLine: note?.startLine }
            const base = pdRef.current
            const next: PastureData = { ...base, workshopHistory: [rec, ...(base.workshopHistory ?? [])] }
            await savePasture(plugin, next); setPd(next); setQueue([])
            setEssayNonce((x) => x + 1)
            new Notice('已存为知识短文（#拼接）：' + yearFile); this.close()
          }
        })
      }
      // 不能叫 setTitle：会覆盖 Modal 基类的 setTitle(title: string)，签名不兼容
      private refreshTitle() { this.titleEl.setText('拼接编辑器（' + this.list.length + ' 块）') }
      async onOpen() {
        this.modalEl.addClass('hb-synth-modal-full')
        const { contentEl } = this
        contentEl.empty()
        contentEl.addClass('hb-synth-content')
        const viewEl = contentEl.createDiv({ cls: 'hb-synth-preview-modal' })
        this.root = ReactDOM.createRoot(viewEl)
        const initial = await buildSynthesisContent(app, this.list)
        this.initialTitle = initial.title
        this.initialContent = initial.content
        this.root.render(this.element())
      }
      onClose() { this.root?.unmount() }
    })(app)
    modal.titleEl.setText('拼接编辑器（' + selectedBlocks.length + ' 块）')
    modal.open()
  }

  const removeHistory = async (id: string) => {
    const next: PastureData = { ...pd, workshopHistory: (pd.workshopHistory ?? []).filter((h) => h.id !== id) }
    await savePasture(plugin, next)
    setPd(next)
  }

  // ===== 谷仓归档 =====
  const archiveBlock = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next: PastureData = {
        ...pd,
        archivedIds: Array.from(new Set([...(pd.archivedIds ?? []), id])),
        taskDoneIds: Array.from(new Set([...pd.taskDoneIds, id])),
      }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已收进旧料')
    } finally { setBusy(false) }
  }
  const wakeBlock = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next: PastureData = { ...pd, archivedIds: (pd.archivedIds ?? []).filter((x) => x !== id) }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已唤醒，回到资源池')
    } finally { setBusy(false) }
  }
  const archiveProcessed = async () => {
    if (busy) return
    const discardedSet = new Set((pd.discarded ?? []).map((d) => d.id))
    const candidates = pd.taskDoneIds.filter((id) => !(pd.archivedIds ?? []).includes(id) && !discardedSet.has(id) && blocks.some((b) => b.id === id))
    if (candidates.length === 0) { new Notice('没有可归档的已处理卡片'); return }
    setBusy(true)
    try {
      const next: PastureData = { ...pd, archivedIds: Array.from(new Set([...(pd.archivedIds ?? []), ...candidates])) }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已归档 ' + candidates.length + ' 张已处理卡片')
    } finally { setBusy(false) }
  }

  // 最近丢弃：派生可找回列表 + 找回 + 7 天自动清理
  const discardedMap = useMemo(() => new Map((pd.discarded ?? []).map((d) => [d.id, d.at])), [pd.discarded])
  const liveDiscarded = useMemo(
    () => blocks.filter((b) => {
      const at = discardedMap.get(b.id)
      return at != null && Date.now() - at < 7 * 86400000
    }),
    [blocks, discardedMap],
  )
  const recoverBlock = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next: PastureData = withFlow({
        ...pd,
        discarded: (pd.discarded ?? []).filter((d) => d.id !== id),
        taskDoneIds: pd.taskDoneIds.filter((x) => x !== id),
      }, 'recover', id)
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已找回，回到田野区任务台')
    } finally { setBusy(false) }
  }
  // 堆肥休眠：重生（移出休眠胶囊，保留卡片）/ 粉碎（永久删除）
  const rebornBlock = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next: PastureData = { ...pd, rebornIds: Array.from(new Set([...(pd.rebornIds ?? []), id])) }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已找回，移出长期不动')
    } finally { setBusy(false) }
  }
  const shatterBlock = async (id: string) => {
    if (busy) return
    const refN = (citeMap && citeMap[id] && citeMap[id].back) ? citeMap[id].back.length : 0
    const valN = (() => { const v = valuationList.find((x) => x.id === id); return v ? Math.round(v.value) : 0 })()
    if (!window.confirm('确定永久粉碎这张卡片？\n被引用 ' + refN + ' 次 · 估值 ' + valN + '\n此操作不可恢复。')) return
    setBusy(true)
    try {
      const sb = blocks.find((x) => x.id === id)
      const extracted = (() => {
        const set = new Set<string>()
        const push = (t?: string) => { if (t && t.trim()) set.add(t.trim()) }
        if (sb) {
          push(sb.theme)
          const tags = (sb.content || '').match(/#([\w\u4e00-\u9fa5]+)/g) || []
          tags.forEach((t) => push(t.replace(/^#/, '')))
        }
        const outIds = (citeMap && citeMap[id] && citeMap[id].out) ? citeMap[id].out : []
        for (const rid of outIds) { const rb = blocks.find((x) => x.id === rid); if (rb) set.add(safeTheme(rb).trim()) }
        return Array.from(set).slice(0, 30)
      })()
      await plugin.deleteBlock(id)
      const lex = Array.from(new Set([...(pd.compostLexicon ?? []), ...extracted])).slice(-300)
      const next: PastureData = { ...pd, rebornIds: (pd.rebornIds ?? []).filter((x) => x !== id), compostLexicon: lex }
      await savePasture(plugin, next)
      setPd(next)
      new Notice('已永久粉碎' + (extracted.length ? '，析出 ' + extracted.length + ' 条养分' : ''))
    } finally { setBusy(false) }
  }
  useEffect(() => {
    const cut = () => {
      const limit = Date.now() - 7 * 86400000
      const live = (pd.discarded ?? []).filter((d) => d.at >= limit)
      if (live.length !== (pdRef.current.discarded ?? []).length) {
        // 同上：基于 pdRef 最新值构造，避免与自动入牧场等同帧写入互相覆盖
        const next = { ...pdRef.current, discarded: live }
        pdRef.current = next
        savePasture(plugin, next).then(() => setPd((p) => ({ ...p, discarded: live })))
      }
    }
    cut()
    const t = setInterval(cut, 60000)
    return () => clearInterval(t)
  }, [pd.discarded])

  // ===== 闪念 =====
  const addFlash = async () => {
    const t = flash.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      await appendFlashNote(app, ((plugin as any)?.settings?.memoriaFolder || '闪念') as string, t)
      setFlash('')
      setFlashNonce((x) => x + 1)
      new Notice('闪念已记入「闪念」年文件（纯文本，非高亮块）')
    } catch (e: any) { new Notice('记录失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }
  const removeFlash = async (note: MemoriaNote) => {
    if (busy) return
    setBusy(true)
    try {
      const memFolder = ((plugin as any)?.settings?.memoriaFolder || '闪念') as string
      await deleteMemoriaNote(app, memFolder, note, false)
      setFlashNonce((x) => x + 1)
      new Notice('闪念已删除')
    } catch (e: any) { new Notice('删除失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }

  /** 集市↔写作台联动：按产出文档聚合「计划引用方向数 + 引用进度」，供集市总览与写作台文档列表共用 */
  const docCiteStat = useMemo(() => {
    const isCited = (blockId: string): boolean => isCitedBlock(blockId)
    const m: Record<string, { dirs: number; total: number; cited: number }> = {}
    const dirSets: Record<string, Set<string>> = {}
    for (const r of plannedRefs) {
      if (!r.docPath) continue
      if (!m[r.docPath]) { m[r.docPath] = { dirs: 0, total: 0, cited: 0 }; dirSets[r.docPath] = new Set() }
      m[r.docPath].total++
      if (isCited(r.blockId)) m[r.docPath].cited++
      for (const d of (r.directions || [])) dirSets[r.docPath].add(d)
    }
    for (const p of Object.keys(m)) m[p].dirs = dirSets[p].size
    return m
  }, [plannedRefs, citeMap, landedMap, softUsedIds])
  const plannedDirs = useMemo(() => {
    const blockById = new Map<string, HighlightBlock>()
    for (const b of blocks) blockById.set(b.id, b)
    const m = new Map<string, HighlightBlock[]>()
    for (const r of plannedRefs) {
      const b = blockById.get(r.blockId)
      if (!b) continue
      for (const d of r.directions) {
        if (!m.has(d)) m.set(d, [])
        m.get(d)!.push(b)
      }
    }
    return Array.from(m.entries()).map(([direction, list]) => ({ direction, list }))
  }, [pd.plannedRefs, blocks])
  // ===== 集市仪表盘：市场交易数据 + 概况 =====
  // 取代原「知识估值排行 / 雪球指数」——那两块要做全库估值 + 引用图三层传递闭包，进集市就卡；
  // 这里只做 O(n) 计数，全部复用已有派生（plannedRefs / citeMap / landedMap / plannedDirs）。
  const marketDash = useMemo(() => {
    const isCited = (id: string): boolean => {
      if (landedMap.get(id)) return true
      if ((citeMap?.[id]?.back?.length ?? 0) > 0) return true
      return !citeMap ? softUsedIds.has(id) : false
    }
    const listed = plannedRefs.length
    const bound = plannedRefs.filter((r) => !!r.docPath).length
    const dealt = plannedRefs.filter((r) => isCited(r.blockId)).length
    let backlinks = 0
    if (citeMap) for (const k of Object.keys(citeMap)) backlinks += citeMap[k]?.back?.length ?? 0
    const docs = new Set(plannedRefs.filter((r) => !!r.docPath).map((r) => r.docPath as string)).size
    const topDirs = plannedDirs
      .map((g) => ({ direction: g.direction, total: g.list.length, cited: g.list.filter((b) => isCited(b.id)).length }))
      .sort((a, b) => b.total - a.total || b.cited - a.cited)
      .slice(0, 5)
    return {
      pending: pendingPlanned.length,
      listed, bound, dealt,
      rate: listed ? Math.round((dealt / listed) * 100) : 0,
      dirCount: plannedDirs.length,
      docs, backlinks,
      topDirs,
    }
  }, [plannedRefs, plannedDirs, pendingPlanned, citeMap, landedMap, softUsedIds])

  const recommendByDir = useMemo(() => {
    const map: Record<string, HighlightBlock[]> = {}
    for (const g of plannedDirs) {
      const themes = new Set(g.list.map((b) => b.theme).filter((t) => !!t))
      map[g.direction] = themes.size === 0 ? [] : workshopCandidates.filter((b) => b.theme && themes.has(b.theme))
    }
    return map
  }, [plannedDirs, workshopCandidates])
  const workshopDocs = useMemo(() => {
    const wf = (plugin.settings.workshopFolder || '田野牧场/文章库')
    try { return app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(wf + '/')).map((f) => f.path) } catch { return [] }
  }, [app, plugin, pd.workshopHistory])
  const workshopDocSnip = useMemo(function () {
    const snip: Record<string, { name: string; mtime: number; isSynth: boolean }> = {}
    const wh = pd.workshopHistory || []
    for (let i = 0; i < workshopDocs.length; i++) {
      const pt = workshopDocs[i]
      const f = app.vault.getAbstractFileByPath(pt)
      const nm = pt.split('/').pop() || ''
      const mt = (f instanceof TFile ? f.stat.mtime : 0) || 0
      const isSynth = wh.some(function (h) { return h.file === pt })
      snip[pt] = { name: nm, mtime: mt, isSynth: isSynth }
    }
    return snip
  }, [workshopDocs, pd.workshopHistory])
  const workshopDocsSorted = useMemo(function () {
    return [...workshopDocs].sort(function (a, b) {
      return (workshopDocSnip[b] ? workshopDocSnip[b].mtime : 0) - (workshopDocSnip[a] ? workshopDocSnip[a].mtime : 0)
    })
  }, [workshopDocs, workshopDocSnip])
  /** 集市↔写作台：各文档字数（读盘统计中英文字数，走 Obsidian 缓存）与目标进度。
   *  目标字数存在 writingStats.docGoals（写作台设定），此前只有写作台自己看得到。 */
  const [docWords, setDocWords] = useState<Record<string, number>>({})
  useEffect(() => {
    // 这段会把文章库里的文档逐个读出来算字数。集市只是**展示**它，
    // 停在首页/农场时也去读盘，正是"打开视图就慢"的一大来源。
    if (activeTab !== 'market') return
    let alive = true
    void (async () => {
      const out: Record<string, number> = {}
      for (const p of workshopDocs) {
        try {
          const f = app.vault.getAbstractFileByPath(p)
          if (f instanceof TFile) {
            const t = await app.vault.cachedRead(f)
            out[p] = countTextWords(t)
          }
        } catch (e) {
          /* 读不到就留 0 */
          swallow('views/FieldManorView/FieldManorView:silent', e)
        }
      }
      if (alive) setDocWords(out)
    })()
    return () => { alive = false }
  }, [workshopDocs, app, docsNonce, activeTab])
  const docProgress = useMemo(() => {
    const goals = pd.writingStats?.docGoals ?? {}
    const out: Record<string, { words: number; goal: number; pct: number }> = {}
    for (const p of workshopDocs) {
      const words = docWords[p] ?? 0
      const goal = goals[p] ?? 0
      out[p] = { words, goal, pct: goal > 0 ? Math.min(100, Math.round((words / goal) * 100)) : 0 }
    }
    return out
  }, [workshopDocs, docWords, pd.writingStats])
  /** 真正激活写作台侧栏（此前集市「📝 打开写作台」只 openFile，打开的是 md 文件） */
  const openWritingDesk = () => { void (plugin as any)?.activateWritingDeskView?.() }
  const openDoc = async function (pt: any) {
    const f = app.vault.getAbstractFileByPath(pt)
    if (f instanceof TFile) { await app.workspace.getLeaf().openFile(f); return }
    // 兜底：路径可能省略 .md、或文件被移动过，交给 Obsidian 的链接解析再试一次；
    // 仍失败则明确提示，避免"点了没反应"的困惑
    const resolved = app.metadataCache.getFirstLinkpathDest(pt, '')
    if (resolved) { await app.workspace.getLeaf().openFile(resolved); return }
    new Notice('找不到文件：' + pt + '（可能已被移动或删除）')
  }
  const fmtRelTs = function (ts: any) {
    if (!ts) return '—'
    const diff = Date.now() - ts
    if (diff < 60000) return '刚刚'
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前'
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前'
    if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前'
    const d = new Date(ts)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  }
  const preview = function (text: string, len: number) {
    if (!text) return ''
    return text.length > len ? text.slice(0, len) + '…' : text
  }
  const toggleRefSel = useCallback((id: string) => {
    const adding = !refSel.includes(id)
    const b = (plugin.blocks || []).find((x: any) => x.id === id)
    new Notice(adding ? '已加入引用素材备选：' + (b?.title || b?.content?.slice(0, 12) || '卡片') : '已移出引用素材备选')
    setRefSel((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  }, [refSel, plugin])
  const assignDirection = async () => {
    const dir = refDir.trim()
    if (!dir || refSel.length === 0 || busy) return
    setBusy(true)
    try {
      const rest = plannedRefs.filter((r) => !refSel.includes(r.blockId))
      const added = refSel.map((blockId) => {
        const ex = plannedRefs.find((r) => r.blockId === blockId)
        const dirs = ex ? (ex.directions.includes(dir) ? ex.directions : [...ex.directions, dir]) : [dir]
        return { blockId, directions: dirs, docPath: ex?.docPath }
      })
      const mergedDirs = presetDirs.includes(dir) ? presetDirs : [...presetDirs, dir]
      const next: PastureData = { ...pd, plannedRefs: [...rest, ...added], presetDirs: mergedDirs }
      await savePasture(plugin, next)
      setPd(next); setPresetDirs(mergedDirs)
      for (const blockId of refSel) await ensurePlanTag(blockId)
      setRefSel([]); setRefDir('')
      new Notice('已把 ' + added.length + ' 张卡片归入方向「' + dir + '」')
      getMemoryService()?.append('structure', undefined, `把 ${added.length} 张卡归入引用方向「${dir}」`)
    } finally { setBusy(false) }
  }
  /** 批量归入方向：一次落盘（避免逐块 savePasture 的 N 次写盘），供集市「待定方向」批量归组使用 */
  const batchAssignDirection = async (dir: string, blockIds: string[]) => {
    const d = (dir || '').trim()
    if (!d || blockIds.length === 0 || busy) return
    setBusy(true)
    try {
      const rest = plannedRefs.filter((r) => !blockIds.includes(r.blockId))
      const added = blockIds.map((blockId) => {
        const ex = plannedRefs.find((r) => r.blockId === blockId)
        const dirs = ex ? (ex.directions.includes(d) ? ex.directions : [...ex.directions, d]) : [d]
        return { blockId, directions: dirs, docPath: ex?.docPath }
      })
      const mergedDirs = presetDirs.includes(d) ? presetDirs : [...presetDirs, d]
      const next: PastureData = { ...pd, plannedRefs: [...rest, ...added], presetDirs: mergedDirs }
      await savePasture(plugin, next)
      setPd(next); setPresetDirs(mergedDirs)
      for (const blockId of blockIds) await ensurePlanTag(blockId)
      // 定完方向即清空选择：否则已选条一直占位，用户也看不出「刚才那步成功了没」
      setRefSel([])
      new Notice('已把 ' + added.length + ' 张卡片归入方向「' + d + '」· 下一步：到「② 绑文章」给它选一篇文章')
      getMemoryService()?.append('structure', undefined, `把 ${added.length} 张卡归入引用方向「${d}」`)
    } catch (e: any) {
      new Notice('批量归入方向失败：' + (e?.message ?? String(e)))
    } finally { setBusy(false) }
  }
  const handleAssignDirection = async (dir: string, blockId: string) => {
    if (busy) return
    setBusy(true)
    try {
      const existing = plannedRefs.find((r) => r.blockId === blockId)
      let dirs: string[]
      if (existing) {
        const has = existing.directions.includes(dir)
        dirs = has ? existing.directions.filter((d) => d !== dir) : [...existing.directions, dir]
      } else {
        dirs = [dir]
      }
      const rest = plannedRefs.filter((r) => r.blockId !== blockId)
      const nextRefs = dirs.length > 0 ? [...rest, { blockId, directions: dirs, docPath: existing?.docPath }] : rest
      const next: PastureData = { ...pd, plannedRefs: nextRefs }
      setPd(next)
      await savePasture(plugin, next)
      if (dirs.length > 0) await ensurePlanTag(blockId)
      else await removePlanTag(blockId)
      new Notice(dirs.includes(dir) ? '已归入方向「' + dir + '」' : '已移除方向「' + dir + '」')
    } catch (e) {
      new Notice('归入方向失败：' + (e instanceof Error ? e.message : String(e)))
      throw e
    } finally {
      setBusy(false)
    }
  }
  // 批量翻阅·稍后：持久化到 pd.skippedIds
  const onToggleSkip = useCallback(async (id: string) => {
    const cur = pd.skippedIds ?? []
    const patched: PastureData = { ...pd, skippedIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }
    const next: PastureData = cur.includes(id) ? patched : withFlow(patched, 'park', id)
    setPd(next)
    await savePasture(plugin, next)
  }, [pd, plugin])

  const fieldPillsFn = (b: HighlightBlock): BatchBrowsePill[] => {
    const ripe = ripeSet.has(b.id)
    const picked = fieldPicked.includes(b.id)
    return [{ text: ripe ? '📋 已留下' : (picked ? '👆 手动挑选' : '🆕 新建'), tone: ripe ? 'ripe' : (picked ? 'picked' : 'fresh') }]
  }
  const fieldOpsFn = (b: HighlightBlock) => [
    { label: ripeSet.has(b.id) ? '↩ 取消留下' : '📋 留下', onClick: () => toggleRipe(b.id) },
    { label: '📥 去复筛', primary: true, onClick: () => enterPasture(b.id) },
    { label: '🗄 收进旧料', ghost: true, onClick: () => archiveBlock(b.id) },
    { label: '🗑 丢弃', danger: true, onClick: () => discardBlock(b.id) },
    { label: '✏ 编辑', ghost: true, onClick: () => onEdit?.(b), autoNext: false },
  ]
  const pasturePillsFn = (b: HighlightBlock): BatchBrowsePill[] => {
    const out: BatchBrowsePill[] = [{ text: '📋 备选', tone: 'fresh' }]
    if ((b.userRating ?? 0) === 3) out.push({ text: '⭐3', tone: 'ripe' })
    if ((b as any).isFavorite) out.push({ text: '❤ 收藏', tone: 'picked' })
    if ((b as any).isStar) out.push({ text: '🔵 星标', tone: 'fresh' })
    return out
  }
  const pastureOpsFn = (b: HighlightBlock) => [
    { label: '🧺 入料·送工坊', primary: true, onClick: () => addToWorkshop([b.id]) },
    { label: '🛒 送集市·待交易', ghost: true, onClick: () => void sendToMarket([b.id]) },
    { label: '↩ 退回初筛', ghost: true, onClick: () => moveOutPasture(b.id) },
    { label: '✏ 编辑', ghost: true, onClick: () => onEdit?.(b), autoNext: false },
  ]
  // ===== 集市（引用素材池）批量翻阅：两池合并（⚡计划引用 + 📋 待选去处） =====
  const directionTags = plugin?.settings?.directionTags || []
  const marketPool = useMemo(() => {
    const seen = new Set<string>()
    const out: HighlightBlock[] = []
    for (const b of blocks) if ((b as any).planToCite && !seen.has(b.id)) { seen.add(b.id); out.push(b) }
    for (const b of pastureReserve) if (!seen.has(b.id)) { seen.add(b.id); out.push(b) }
    return out
  }, [blocks, pastureReserve])
  const marketPillsFn = (b: HighlightBlock): BatchBrowsePill[] => {
    const out: BatchBrowsePill[] = []
    if ((b as any).planToCite) out.push({ text: '⚡ 计划引用', tone: 'picked' })
    else if (pastureReserve.some((x) => x.id === b.id)) out.push({ text: '📋 待选去处', tone: 'fresh' })
    if (refSel.includes(b.id)) out.push({ text: '✅ 已选为素材', tone: 'ripe' })
    const pr = plannedRefs.find((r) => r.blockId === b.id)
    if (pr?.directions?.length) out.push({ text: '🧭 ' + pr.directions[0] + (pr.directions.length > 1 ? ' +' : ''), tone: 'neutral' })
    if (out.length === 0) out.push({ text: '🛒 集市', tone: 'neutral' })
    return out
  }
  const marketOpsFn = (b: HighlightBlock) => {
    const isSel = refSel.includes(b.id)
    const ops = [
      { label: isSel ? '✅ 已选为素材' : '🛒 选为引用素材', primary: !isSel, onClick: () => toggleRefSel(b.id) },
    ] as { label: string; onClick: () => void; primary?: boolean; ghost?: boolean; danger?: boolean; autoNext?: boolean }[]
    if ((b as any).planToCite) {
      ops.push({ label: '↩ 取消计划标记', ghost: true, onClick: () => { if (plugin && typeof (plugin as any).togglePlanToCite === 'function') void (plugin as any).togglePlanToCite(b.id) } })
    }
    ops.push({ label: '🧺 入料', ghost: true, onClick: () => addToWorkshop([b.id]) })
    // T3.1 规则 9.4：没注入 onEdit 时不许"点了没反应"——改成跳原文改，文案同步说清楚
    ops.push(onEdit
      ? { label: '✏ 编辑', ghost: true, onClick: () => onEdit(b), autoNext: false }
      : { label: '去原文改', ghost: true, onClick: () => onNavigate(b.filePath, b.lineNumber, b.id), autoNext: false })
    return ops
  }
  const plannedRefsLocked = !!(plugin as any).settings?.plannedRefsLock
  const refuseIfLocked = (act: any) => { if (plannedRefsLocked) { new Notice('计划引用已锁定：请先在设置中关闭「计划引用锁定」再' + act); return true } return false }
  const removePlanned = async (blockId: string) => {
    if (refuseIfLocked('移出')) return
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.filter((r) => r.blockId !== blockId) }
    await savePasture(plugin, next)
    setPd(next)
    await removePlanTag(blockId)
    new Notice('已将卡片移出计划引用（并移除 #计划引用 标签）')
  }
  const removePlanRef = async (blockId: string) => {
    if (refuseIfLocked('取消计划引用')) return
    if (!window.confirm('确认取消该计划引用？\n将同时移除卡片上的 #计划引用 标签，且不可一键恢复。')) return
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.filter((r) => r.blockId !== blockId) }
    await savePasture(plugin, next)
    setPd(next)
    await removePlanTag(blockId)
    new Notice('已取消计划引用（移除文档 #计划引用 标签）')
  }
  const dissolveDirection = async (dir: string) => {
    if (refuseIfLocked('解散方向')) return
    const cnt = plannedRefs.filter((r) => r.directions.includes(dir)).length
    if (!window.confirm('确认解散方向「' + dir + '」？\n将释放 ' + cnt + ' 条计划引用（不会删除卡片本身）。')) return
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.map((r) => ({ ...r, directions: r.directions.filter((d) => d !== dir) })).filter((r) => r.directions.length > 0) }
    await savePasture(plugin, next)
    setPd(next)
    if (activeDir === dir) setActiveDir(null)
  }
  const [renamingDir, setRenamingDir] = useState<string | null>(null)
  const [renameInput, setRenameInput] = useState('')
  const renameDirection = async (oldDir: string) => {
    const nv = renameInput.trim()
    if (!nv || nv === oldDir) { setRenamingDir(null); return }
    setBusy(true)
    try {
      const next: PastureData = { ...pd, plannedRefs: plannedRefs.map((r) => ({ ...r, directions: r.directions.map((d) => d === oldDir ? nv : d) })) }
      await savePasture(plugin, next)
      setPd(next)
      if (activeDir === oldDir) setActiveDir(nv)
      new Notice('方向已改名为「' + nv + '」')
      setRenamingDir(null)
    } finally { setBusy(false) }
  }
  const bindDoc = async (dir: string, docPath: string) => {
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.map((r) => r.directions.includes(dir) ? { ...r, docPath } : r) }
    await savePasture(plugin, next)
    setPd(next)
    new Notice('已决定引用产出文档：' + docPath)
  }
  const unbindDoc = async (dir: string) => {
    if (refuseIfLocked('解除决定引用')) return
    if (!window.confirm('确认解除方向「' + dir + '」的决定引用文档绑定？')) return
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.map((r) => r.directions.includes(dir) ? { ...r, docPath: undefined } : r) }
    await savePasture(plugin, next)
    setPd(next)
    new Notice('已解除决定引用')
  }
  // 单块级决定引用（同一方向下可部分块单独绑到别的文档，覆盖方向级 docPath）
  const bindBlockDoc = async (blockId: string, docPath: string) => {
    if (!docPath && refuseIfLocked('清除单块决定引用')) return
    if (!docPath && !window.confirm('确认清除该块的决定引用文档绑定？')) return
    const next: PastureData = { ...pd, plannedRefs: plannedRefs.map((r) => r.blockId === blockId ? { ...r, docPath } : r) }
    await savePasture(plugin, next)
    setPd(next)
    new Notice(docPath ? '已为单块决定引用产出文档：' + docPath : '已清除该块决定引用')
  }
  // 就地新建文章并绑定（dir 非空=方向级；blockId 非空=单块级）
  const newDocAndBind = async (dir: string | null, blockId: string | null) => {
    const targetFolder = plugin.settings.workshopFolder || '田野牧场/文章库'
    // 用自建输入模态替代 window.prompt：Obsidian(Electron) 下 window.prompt 被禁用并返回 null，
    // 旧写法会让「＋ 新建并绑定…」静默失效。
    const t = (await promptTextModal(app, {
      title: '新建文章并绑定',
      hint: (dir ? '为方向「' + dir + '」' : '为该卡片') + '新建一篇产出文章，建于「' + targetFolder + '」，建好后自动打开。',
      placeholder: '输入文章标题…',
      okLabel: '新建并绑定',
    }))?.trim()
    if (!t) return
    setBusy(true)
    try {
      const folder = plugin.settings.workshopFolder || '田野牧场/文章库'
      try { await app.vault.createFolder(folder) } catch (_) {
        /* 已存在 */
        swallow('views/FieldManorView/FieldManorView:silent', _)
      }
      const safe = t.replace(/[\\/:*?"<>|#^%]/g, '_').trim() || '未命名'
      let fname = folder + '/' + safe + '.md'
      let i = 1
      while (app.vault.getAbstractFileByPath(fname)) { fname = folder + '/' + safe + '-' + (i++) + '.md' }
      const content = '# ' + t + '\n\n## 写作构想与草稿\n\n' + '\n'
      const file = await withFileWriteLock(normalizePath(fname), async () => await app.vault.create(normalizePath(fname), content))
      if (dir) await bindDoc(dir, fname)
      else if (blockId) await bindBlockDoc(blockId, fname)
      new Notice('✅ 已新建并绑定：' + fname)
      const leaf = app.workspace.getLeaf('tab')
      await leaf.openFile(file)
    } catch (e: any) { new Notice('新建并绑定失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }
  const scanCitations = async () => {
    if (scanning || plannedRefs.length === 0) return
    setScanning(true)
    try {
      const ids = plannedRefs.map((r) => r.blockId)
      const back = await scanBacklinks(app, ids)
      const map: Record<string, { back: string[]; out: string[] }> = {}
      for (const id of ids) {
        const b = blocks.find((x) => x.id === id)
        map[id] = {
          back: (back[id] ?? []).filter((p) => p !== b?.filePath),
          out: b ? parseOutlinks(b.content || '') : [],
        }
      }
      setCiteMap(map)
      new Notice('实际引用扫描完成（回链 + 出链）')
    } catch (e: any) { new Notice('扫描失败：' + (e?.message ?? String(e))) }
    finally { setScanning(false) }
  }
  // ===== ① citeMap 自动刷新（闭环命门）=====
  // vault 内容变动（如正文写入 ![[…#^hl-id]]）后防抖重扫，使「已经引用」实时可见
  const scanRef = useRef(scanCitations); scanRef.current = scanCitations
  const plannedRefsAutoRef = useRef(plannedRefs); plannedRefsAutoRef.current = plannedRefs
  const scanningAutoRef = useRef(scanning); scanningAutoRef.current = scanning
  const activeTabAutoRef = useRef(activeTab); activeTabAutoRef.current = activeTab
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const handler = (file?: any) => {
      if (activeTabAutoRef.current !== 'market') return
      // 只在改动文件属于「已绑定文档」集合时才重扫引用，避免任意文件改动都触发全量扫描（读盘很重）
      const boundDocs = new Set((plannedRefsAutoRef.current || []).filter((r: any) => r.docPath).map((r: any) => r.docPath as string))
      if (file && boundDocs.size > 0 && !boundDocs.has(file.path)) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        if (plannedRefsAutoRef.current.length > 0 && !scanningAutoRef.current) void scanRef.current()
      }, 1200)
    }
    const evRef = app.vault.on('modify', handler)
    return () => { if (timer) clearTimeout(timer); app.vault.offref(evRef) }
  }, [app])
  // 切回集市标签页时也重扫一次（覆盖「在别处改完回来」的场景）
  useEffect(() => {
    if (activeTab === 'market' && plannedRefs.length > 0 && !scanning) void scanRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])
  // 进入集市（组件挂载）默认自动扫描一次实际引用，使「已经引用」无需手动点击即可见；轻量、仅扫计划引用
  // BUG 修复：原依赖数组为 []，effect 只在挂载那一帧执行，而此刻 reload() 尚未完成、
  // pd 还是初始空态 → plannedRefs.length === 0 → 条件恒为 false，这段代码**从未真正执行过**（死代码）。
  // 改为跟随 plannedRefs，并用 ref 保证「数据加载完成后只自动扫一次」，
  // 这样既修好了死代码，又不会因 pd 每次变更都重扫而打爆性能。
  const autoScannedRef = useRef(false)
  useEffect(() => {
    if (autoScannedRef.current) return
    if (plannedRefs.length > 0 && !scanning) {
      autoScannedRef.current = true
      void scanCitations()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannedRefs.length, scanning])

  // 节气专用派生数据（产出复盘 / 趋势预测 / 策略清单）默认不算：
  // 它们都要全库遍历（trendForecast 还对每张卡跑一次正则分词），而首页默认并不展示节气面板；
  // 过去每次打开插件都白跑一遍 —— 卡数上千时正是「打开首页顿一下」的主因。
  const solarDataOn = solarFullOpen
  // ===== 统计概览 + 成就（实时计算） =====
  const stats: ManorStats = useMemo(() => ({
    total: blocks.length,
    processed: pd.taskDoneIds.length,
    themes: clusters.filter((c) => c.theme !== '未分类').length,
    moodStreak: computeMoodStreak(pd.moodLog),
    moodDays: pd.moodLog.length,
    moodScore: computeMoodScore(pd.moodLog),
    assets: (pd.workshopHistory ?? []).length,
    archived: (pd.archivedIds ?? []).length,
  }), [blocks, pd, clusters])
  // E7：心情—产出质量分析——哪类心情日创建的卡片健康分/估值更高
  const moodQuality = useMemo(() => {
    const byMood: Record<string, { n: number; health: number; val: number }> = {}
    // 心情按日期建索引：原先每张卡都要 moodLog.find 一次（O(卡数×日志数)），
    // 心情面板改为首页常驻后这条路径每次渲染都会走，上千张卡足以拖慢首页。
    const moodByDate = new Map<string, string>()
    for (const m of pd.moodLog) if (m && m.date) moodByDate.set(m.date, m.mood)
    for (const b of blocks) {
      const d = new Date(b.createdAt ?? 0)
      const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
      const mk = moodByDate.get(ds)
      if (!mk) continue
      const rec = byMood[mk] || (byMood[mk] = { n: 0, health: 0, val: 0 })
      rec.n++
      rec.health += healthScoreMap.get(b.id) ?? 0
      rec.val += (valuationList.find((v) => v.id === b.id)?.value ?? 0)
    }
    return Object.entries(byMood)
      .map(([mood, r]) => ({ mood, n: r.n, health: Math.round(r.health / r.n), val: Math.round(r.val / r.n) }))
      .sort((a, b) => b.health - a.health)
  }, [blocks, pd.moodLog, healthScoreMap, valuationList])
  const unlockedIds = useMemo(() => ACHIEVEMENTS.filter((a) => a.test(stats)).map((a) => a.id), [stats])
  const harvestTop = useMemo(() => clusters.filter((c) => c.theme !== '未分类').slice(0, 5), [clusters])
  const harvestMax = harvestTop.length > 0 ? harvestTop[0].list.length : 1
  const nextAssetMilestone = [1, 3, 5, 10, 20, 50].find((n) => n > stats.assets) ?? null
  const recs = useMemo(() => computeRecommendations(pastureBlocks), [pastureBlocks])
  // 节气看板（M2）：产出复盘 / 策略建议 / 日程统筹
  const production = useMemo(() => {
    if (!solarDataOn) return [] as { theme: string; total: number; last7: number; last30: number }[]
    const now = Date.now()
    const byTheme = new Map<string, { total: number; last7: number; last30: number }>()
    for (const b of blocks) {
      const t = b.theme || '未分类'
      const rec = byTheme.get(t) || { total: 0, last7: 0, last30: 0 }
      rec.total++
      const mtime = b.fileModifiedAt ?? b.createdAt ?? 0
      if (now - mtime <= 7 * 86400000) rec.last7++
      if (now - mtime <= 30 * 86400000) rec.last30++
      byTheme.set(t, rec)
    }
    const arr = Array.from(byTheme.entries()).map(([theme, v]) => ({ theme, ...v }))
    arr.sort((a, b) => b.last30 - a.last30)
    return arr
  }, [blocks, solarDataOn])
  const topTheme = production.length > 0 ? production[0] : null
  const idleThemes = production.filter((p) => p.last30 === 0).map((p) => p.theme)
  const strategy = useMemo(() => {
    const threeStar = pastureBlocks.filter((b) => (b.userRating ?? 0) === 3).length
    const compost = (pd.discarded ?? []).length + (pd.archivedIds ?? []).length
    const unbound = (pd.plannedRefs ?? []).filter((p) => !p.docPath).length
    return { threeStar, compost, unbound }
  }, [pastureBlocks, pd])
  const dueCount = useMemo(() => dormantBlocks.length + (pd.discarded ?? []).length + (pd.archivedIds ?? []).length, [dormantBlocks, pd])

  // 节气看板增强：产出总量 / 动量 / 策略行动清单
  const prodTotals = useMemo(() => {
    if (!solarDataOn) return { last7: 0, prev7: 0, last30: 0 }
    const now = Date.now(); const d7 = 7 * 86400000; const d14 = 14 * 86400000; const d30 = 30 * 86400000
    let last7 = 0, prev7 = 0, last30 = 0
    for (const b of blocks) {
      const mtime = b.fileModifiedAt ?? b.createdAt ?? 0
      const age = now - mtime
      if (age <= d7) last7++
      else if (age <= d14) prev7++
      if (age <= d30) last30++
    }
    return { last7, prev7, last30 }
  }, [blocks, solarDataOn])
  // 复习/灌溉期概念交由记忆森林专门负责，这里不再混入
  const prodMax30 = production.length > 0 ? Math.max.apply(null, production.map((p) => p.last30)) : 1
  const momentum = prodTotals.last7 > prodTotals.prev7 ? '↑ 回升' : prodTotals.last7 < prodTotals.prev7 ? '↓ 放缓' : '→ 持平'
  // 当前节气（按真实日期自动计算，无需手动切换） + 策略行动一键触发
  const TERMS: [string, number, number][] = [['冬至', 12, 22], ['小寒', 1, 5], ['大寒', 1, 20], ['立春', 2, 4], ['雨水', 2, 19], ['惊蛰', 3, 5], ['春分', 3, 20], ['清明', 4, 4], ['谷雨', 4, 20], ['立夏', 5, 5], ['小满', 5, 21], ['芒种', 6, 5], ['夏至', 6, 21], ['小暑', 7, 7], ['大暑', 7, 22], ['立秋', 8, 7], ['处暑', 8, 23], ['白露', 9, 7], ['秋分', 9, 23], ['寒露', 10, 8], ['霜降', 10, 23], ['立冬', 11, 7], ['小雪', 11, 22], ['大雪', 12, 7]]
  const getSolarTerm = (d: Date): string => {
    const terms = TERMS
    const m = d.getMonth() + 1, day = d.getDate()
    let result = '冬至'
    for (const [name, tm, td] of terms) { if (m > tm || (m === tm && day >= td)) result = name }
    return result
  }
  const solarTermNow = getSolarTerm(new Date())

  // 节气 → 季节（用于视觉主题）
  const SEASON_OF_TERM: Record<string, 'spring' | 'summer' | 'autumn' | 'winter'> = {
    '立春': 'spring', '雨水': 'spring', '惊蛰': 'spring', '春分': 'spring', '清明': 'spring', '谷雨': 'spring',
    '立夏': 'summer', '小满': 'summer', '芒种': 'summer', '夏至': 'summer', '小暑': 'summer', '大暑': 'summer',
    '立秋': 'autumn', '处暑': 'autumn', '白露': 'autumn', '秋分': 'autumn', '寒露': 'autumn', '霜降': 'autumn',
    '立冬': 'winter', '小雪': 'winter', '大雪': 'winter', '冬至': 'winter', '小寒': 'winter', '大寒': 'winter'
  }
  const TERM_POEM: Record<string, string> = {
    '立春': '东风解冻，万物始生', '雨水': '獭祭鱼，鸿雁来', '惊蛰': '春雷乍动，蛰虫始振', '春分': '昼夜均，寒暑平', '清明': '气清景明，万物皆显', '谷雨': '雨生百谷，润物无声',
    '立夏': '蝼蝈鸣，蚯蚓出', '小满': '麦粒渐盈，未及全满', '芒种': '有芒之谷，可种可收', '夏至': '日长之至，阳景最长', '小暑': '温风至，蟋蟀居壁', '大暑': '腐草为萤，土润溽暑',
    '立秋': '凉风至，白露生', '处暑': '暑气止，禾乃登', '白露': '露凝而白，秋意渐浓', '秋分': '雷始收声，昼夜复均', '寒露': '露气寒冷，将凝为霜', '霜降': '霜始降，草木黄落',
    '立冬': '水始冰，地始冻', '小雪': '虹藏不见，天气上腾', '大雪': '鹖鴠不鸣，荔挺出', '冬至': '阴极之至，阳气始生', '小寒': '雁北乡，鹊始巢', '大寒': '鸡始乳，征鸟厉疾'
  }
  const getSolarTermDate = (d: Date): { name: string; start: Date; end: Date; nextName: string; totalDays: number; passedDays: number } => {
    const m = d.getMonth() + 1, day = d.getDate()
    let idx = 0
    for (let i = 0; i < TERMS.length; i++) { const [nm, tm, td] = TERMS[i]; if (m > tm || (m === tm && day >= td)) idx = i }
    const [nm, tm, td] = TERMS[idx]
    const start = new Date(d.getFullYear(), tm - 1, td)
    const ni = (idx + 1) % TERMS.length
    const [nnm, ntm, ntd] = TERMS[ni]
    const end = new Date(ntm <= tm ? d.getFullYear() + 1 : d.getFullYear(), ntm - 1, ntd)
    const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000)
    const passedDays = Math.round((d.getTime() - start.getTime()) / 86400000)
    return { name: nm, start, end, nextName: nnm, totalDays, passedDays }
  }
  const solarDate = getSolarTermDate(new Date())
  const seasonNow = SEASON_OF_TERM[solarTermNow] ?? 'spring'
  const seasonGradient: Record<string, string> = {
    spring: 'linear-gradient(135deg, rgba(134,239,172,0.30), rgba(56,189,248,0.18))',
    summer: 'linear-gradient(135deg, rgba(250,204,21,0.28), rgba(34,197,94,0.18))',
    autumn: 'linear-gradient(135deg, rgba(251,146,60,0.28), rgba(168,85,247,0.16))',
    winter: 'linear-gradient(135deg, rgba(96,165,250,0.30), rgba(148,163,184,0.20))'
  }
  const TERM_SUGGEST: Record<string, string> = { '立春': '挑 3 块待选去处的块立题', '雨水': '梳理长文草稿，工坊开拼', '惊蛰': '唤醒长期不动的块，做一次跨主题关联', '春分': '平衡输入输出，写 1 篇短文', '清明': '回顾整理笔记，把低活跃块收进旧料', '谷雨': '补引用关系，丰富关联', '立夏': '冲刺产出，批量翻阅已留下的块', '小满': '小成即记，先攒着', '芒种': '多采集，扩收件箱', '夏至': '年中复盘，调整方向', '小暑': '轻量处理，别硬撑', '大暑': '深读精读，做雪球衍生', '立秋': '收敛主题，聚焦高价值', '处暑': '清仓：粉碎低价值块，记进「重复丢掉的词」', '白露': '链接跨主题，去偶遇抽一对', '秋分': '平衡盘点，更新良田', '寒露': '降温深耕，写长文', '霜降': '收割成果，更新成果墙', '立冬': '储藏：长期不动的块收进旧料', '小雪': '慢节奏，仅维护', '大雪': '年终盘点预热', '冬至': '年度回顾，随机抽一块' }
  const solarInsight = useMemo(() => {
    const parts: string[] = []
    if (momentum.indexOf('回升') >= 0) parts.push('产出动能回升，保持节奏')
    else if (momentum.indexOf('放缓') >= 0) parts.push('产出动能放缓，建议缩短间隔')
    else parts.push('产出平稳，可尝试新主题')
    if (idleThemes.length > 0) parts.push('零产出主题：' + idleThemes.slice(0, 3).join('、'))
    if (topTheme) parts.push('主力主题「' + topTheme.theme + '」近30天 ' + topTheme.last30 + ' 张')
    parts.push('当季宜：' + (TERM_SUGGEST[solarTermNow] ?? '深耕本季主题'))
    return parts.join(' · ')
  }, [momentum, idleThemes, topTheme, solarTermNow])
  const upcomingTerms = useMemo(() => {
    const now = new Date()
    const todayKey = (now.getMonth() + 1) * 100 + now.getDate()
    const ordered = TERMS.map(([name, m, d]) => ({ name, m, d, key: m * 100 + d })).sort((a, b) => a.key - b.key)
    const future = ordered.filter((t) => t.key > todayKey)
    const seq = future.length ? future : ordered
    return seq.slice(0, 3).map((t) => ({ name: t.name, date: t.m + '月' + t.d + '日' }))
  }, [])
  // 📊 趋势预测：基于过去 3 个月（卡片数 + 字数）做简单线性回归，预测下个月
  // 字数统一走三插件共享件（`utils/wordCountCore`），不再本地写正则
  const wordCountOf = (s?: string) => (s ? countTextWords(s) : 0)
  const trendForecast = useMemo(() => {
    if (!solarDataOn) return null
    const now = new Date()
    const months: { key: string; label: string; count: number; words: number }[] = []
    for (let i = 3; i >= 0; i--) { // 含本月往前 4 个月作为窗口（最近 3 个完整月 + 本月）
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      months.push({ key: d.getFullYear() + '-' + (d.getMonth() + 1), label: (d.getMonth() + 1) + '月', count: 0, words: 0 })
    }
    for (const b of blocks) {
      const t = b.fileModifiedAt ?? b.createdAt ?? 0
      if (!t) continue
      const d = new Date(t)
      const key = d.getFullYear() + '-' + (d.getMonth() + 1)
      const slot = months.find((m) => m.key === key)
      if (slot) { slot.count++; slot.words += wordCountOf(b.content) }
    }
    const hist = months.slice(0, 3) // 线性回归只用最近 3 个完整月（不含当前进行中的本月）
    const n = hist.length
    if (n === 0) return null
    const xs = hist.map((_, i) => i)
    const meanX = xs.reduce((s, v) => s + v, 0) / n
    const linreg = (ys: number[]) => {
      const meanY = ys.reduce((s, v) => s + v, 0) / n
      let num = 0, den = 0
      for (let i = 0; i < n; i++) { num += (xs[i] - meanX) * (ys[i] - meanY); den += (xs[i] - meanX) ** 2 }
      const slope = den === 0 ? 0 : num / den
      const intercept = meanY - slope * meanX
      return Math.max(0, Math.round(intercept + slope * n)) // 预测第 4 个点
    }
    const predCount = linreg(hist.map((m) => m.count))
    const predWords = linreg(hist.map((m) => m.words))
    const avgCount = Math.round(hist.reduce((s, m) => s + m.count, 0) / n)
    const avgWords = Math.round(hist.reduce((s, m) => s + m.words, 0) / n)
    const ratio = avgCount > 0 ? predCount / avgCount : 1
    const status: 'down' | 'up' | 'flat' = ratio < 0.8 ? 'down' : ratio > 1.2 ? 'up' : 'flat'
    return { months, hist, predCount, predWords, avgCount, avgWords, ratio, status }
  }, [blocks, solarDataOn])
  const trendWarning = trendForecast && trendForecast.status === 'down'
    ? '⚠ 预计下月产出可能下降（预测 ' + trendForecast.predCount + ' 张，低于近 3 月均值 ' + trendForecast.avgCount + ' 张的 80%），建议设定小目标'
    : trendForecast && trendForecast.status === 'up'
      ? '🌟 预计下月产出将上升（预测 ' + trendForecast.predCount + ' 张，高于近 3 月均值 ' + trendForecast.avgCount + ' 张）'
      : trendForecast ? '➡ 预计下月产出平稳（预测 ' + trendForecast.predCount + ' 张，与近 3 月均值 ' + trendForecast.avgCount + ' 张相当）' : ''

  // 心情气候增强：近 30 天情绪基调 + 心情趋势词
  const moodClimate = useMemo(() => {
    const log = pd.moodLog
    if (!log.length) return { tone: '暂无', toneEmoji: '🌫', trendWord: '记录心情后可见趋势', positive: 0, negative: 0 }
    const recent = log.slice(-30)
    let pos = 0, neg = 0
    for (const e of recent) { const v = MOOD_VALENCE[e.mood] ?? 50; if (v >= 70) pos++; else if (v < 50) neg++ }
    const toneEmoji = pos > neg ? '🌤' : neg > pos ? '🌧' : '⛅'
    const tone = pos > neg ? '整体偏积极' : neg > pos ? '整体偏低落' : '情绪平稳'
    const first = log[0], last = log[log.length - 1]
    const fv = MOOD_VALENCE[first.mood] ?? 50, lv = MOOD_VALENCE[last.mood] ?? 50
    const trendWord = lv > fv + 10 ? '近期心情在回暖 ↑' : lv < fv - 10 ? '近期心情在走低 ↓' : '心情保持平稳 →'
    return { tone, toneEmoji, trendWord, positive: pos, negative: neg }
  }, [pd.moodLog])

  const runStrategyAction = (a: { tab: string; kind?: 'go' | 'toWorkshop' | 'batch'; ids?: string[]; mode?: 'field' | 'pasture' | 'market' }) => {
    if (a.kind === 'toWorkshop' && a.ids && a.ids.length > 0) { void addToWorkshop(a.ids); new Notice('已送 ' + a.ids.length + ' 张进工坊原料队列') }
    else if (a.kind === 'batch' && a.ids && a.ids.length > 0) { setBatch({ open: true, mode: a.mode ?? 'field' }); new Notice('已打开批量翻阅：' + a.ids.length + ' 张') }
    else goTab(a.tab)
  }

  const strategyActions = useMemo(() => {
    if (!solarDataOn) return [] as ReturnType<typeof buildStrategyActions>
    return buildStrategyActions(
      {
        threeStar: strategy.threeStar,
        fishTank: (pd.fishTank ?? []).length,
        unbound: strategy.unbound,
        dormant: dormantBlocks.length,
        compost: strategy.compost,
        fieldCandidates: fieldCandidates.length,
        pendPasture: pendingDispatchIds.length,
      },
      {
        threeStarIds: pastureBlocks.filter((b) => (b.userRating ?? 0) === 3).map((b) => b.id),
        fishTankCount: (pd.fishTank ?? []).length,
        pendPastureIds: pendingDispatchIds,
        fieldCandidateIds: fieldCandidates.map((b) => b.id),
      }
    )
  }, [strategy, pd, dormantBlocks, fieldCandidates, pastureBlocks, solarDataOn])
  // 节奏舒缓建议（冬眠/休耕期只给轻量建议，不逼深度耕作）+ 每周一句话行动摘要
  const rhythmTip = useMemo(
    () => rhythmAdvice(moodClimate, !!trendForecast && trendForecast.status === 'down'),
    [moodClimate, trendForecast]
  )
  const weeklyTip = useMemo(() => weeklyOneLiner(strategyActions, moodClimate), [strategyActions, moodClimate])

  // 集市「卡在决定」的堵点：已定方向但还没绑文章（引用停在"定方向"这一步）
  // 备注：原本只给「全景七格」的集市格用；T2.2 删格后留着给 T2.4 的集市诊断卡。
  const marketPending = plannedRefs.filter((r) => (r.directions?.length ?? 0) > 0 && !r.docPath).length

  // T2.2：全景七格 + 区域表已删（T2.4 用「六格 + 三率」两张卡取代）。
  // 删除理由：七格是"每个模块一个数字"，用户读完仍不知道"今天该动哪一步"；
  // 六格按七态排，读法固定（河三 + 田三），且与水位自检同源。

  // 单卡状态信号集：注入 Context，供所有 ManorCard 渲染唯一一套"七态"徽标（定义见 taxonomy.ts）
  const lifecycleSets = useMemo<CardLifecycleSets>(() => ({
    ripeSet,
    pastureSet: new Set(pastureIds),
    workshopSet: new Set(selected ?? []),
    usedSet: usedBlockIds,
    landedSet: landedMap ? new Set(Array.from(landedMap.keys())) : new Set<string>(),
    reviewedSet: fruitIds,
    curatedSet,
    skippedSet: new Set(pd.skippedIds ?? []),
    releasedSet: new Set(Array.from(discardedMap.keys()).filter((id) => !rebornIds.includes(id))),
    newSet: new Set(inbox.map((it) => it.b.id)),
  }), [ripeSet, pastureIds, selected, usedBlockIds, landedMap, fruitIds, curatedSet, pd.skippedIds, discardedMap, rebornIds, inbox])

  /**
   * T2.1 七态派生 + 水位自检：一块只进一个桶，河 + 田 + 出口 = 活跃块总数。
   * 不平就**不许静默画条**——控制台喊 `[水位不平]`，界面标「数据待校准」，
   * 否则少算的那一块会被当成"丢了"。
   */
  const waterLevel = useMemo(
    () => deriveWaterLevel(activeBlocks.map((b) => b.id), lifecycleSets),
    [activeBlocks, lifecycleSets],
  )
  useEffect(() => {
    if (!waterLevel.ok) console.warn(formatWaterLevelIssue(waterLevel))
  }, [waterLevel])

  /**
   * T6.1 水情三态：近 90 天每日进料数 → 汛/平/枯。
   * 进料口径用块的 `createdAt`（当日新增），不是"过闸"——断流说的是"没有新东西进来"。
   * 状态切换受 3 天冷却约束，所以要把结果落盘（`pd.waterState`）。
   */
  const waterInfo = useMemo(() => {
    const now = Date.now()
    const dayMs = 86400000
    const daily = new Array(90).fill(0) as number[]
    for (const b of blocks) {
      const t = b.createdAt ?? 0
      if (!t) continue
      const idx = Math.floor((now - t) / dayMs)
      if (idx >= 0 && idx < 90) daily[idx] += 1
    }
    return deriveWaterState({ daily, current: pd.waterState, changedAt: pd.waterChangedAt, now })
  }, [blocks, pd.waterState, pd.waterChangedAt])

  /**
   * 汛期的第一个真实界面切换：初筛一屏收到 5 块。
   * 来得多的时候，一屏 24 张没意义（人只会往下滚），5 张刚好"连判一轮"；
   * 离开汛期再恢复原值，不把用户的偏好改掉。
   */
  const prevWinRef = useRef<number | null>(null)
  useEffect(() => {
    if (waterInfo.state === 'flood') {
      if (prevWinRef.current === null) prevWinRef.current = fieldWin
      if (fieldWin !== 5) setFieldWin(5)
    } else if (prevWinRef.current !== null) {
      setFieldWin(prevWinRef.current)
      prevWinRef.current = null
    }
    // 只在状态切换时动手：fieldWin 变化不该反过来触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waterInfo.state])

  /** 近 7 天日流量（index 0 = 今天），水情带上的小柱子用 */
  const daily7 = useMemo(() => {
    const now = Date.now()
    const daily = new Array(7).fill(0) as number[]
    for (const b of blocks) {
      const t = b.createdAt ?? 0
      if (!t) continue
      const idx = Math.floor((now - t) / 86400000)
      if (idx >= 0 && idx < 7) daily[idx] += 1
    }
    return daily
  }, [blocks])

  /** 近 12 周进料数（index 0 = 本周），首页折叠区的柱子用 */
  const weekly12 = useMemo(() => {
    const now = Date.now()
    const W = 7 * 86400000
    const arr = new Array(12).fill(0) as number[]
    for (const b of blocks) {
      const t = b.createdAt ?? 0
      if (!t) continue
      const idx = Math.floor((now - t) / W)
      if (idx >= 0 && idx < 12) arr[idx] += 1
    }
    return arr
  }, [blocks])

  /** T7.1 问题清单：只认 isQuestion（存 dynamic-data，不写正文） */
  const questionList = useMemo(
    () => activeBlocks.filter((b) => b.isQuestion),
    [activeBlocks],
  )

  /** T6.3 52 周日历：近 364 天日进料 + 已有数据跨度周数（不足 8 周不画） */
  const calendarData = useMemo(() => {
    const now = Date.now()
    const dayMs = 86400000
    const days = new Array(364).fill(0) as number[]
    let minCreated = 0
    for (const b of blocks) {
      const t = b.createdAt ?? 0
      if (!t) continue
      if (!minCreated || t < minCreated) minCreated = t
      const idx = Math.floor((now - t) / dayMs)
      if (idx >= 0 && idx < 364) days[idx] += 1
    }
    const weeks = minCreated ? Math.floor((now - minCreated) / (7 * dayMs)) + 1 : 0
    return { days, weeks }
  }, [blocks])

  // 水情变了才落盘（冷却期内不动）；写回后 pd 更新，下一轮条件不成立，不会循环
  useEffect(() => {
    if (waterInfo.cooled) return
    if (pd.waterState === waterInfo.raw) return
    const next = { ...pd, waterState: waterInfo.raw, waterChangedAt: Date.now() }
    pdRef.current = next
    void savePasture(plugin, next)
    setPd(next)
  }, [waterInfo.raw, waterInfo.cooled, pd])

  /** 积压里最久等了多少天：诊断行用它说"最久的等了 N 天"（没积压就是 0） */
  const backlogOldestDays = useMemo(() => {
    const now = Date.now()
    let oldest = 0
    for (const b of activeBlocks) {
      if (resolveBlockState(flagsOf(b.id, lifecycleSets)) !== 'backlog') continue
      const t = b.createdAt ?? 0
      if (!t) continue
      const d = Math.floor((now - t) / 86400000)
      if (d > oldest) oldest = d
    }
    return oldest
  }, [activeBlocks, lifecycleSets])

  /**
   * T2.4 三条通过率。**先按"存量比"算**（事件表 T5.1 还没建，不能假装有周口径）：
   *   初筛 = 在良田的块 ÷（在良田 + 已放走）
   *   复筛 = 已留下 ÷ 在良田
   *   成文 = 已用 ÷ 已留下
   * 分母为 0 时 formatRate 给 `—`，不画 0%。
   */
  const overviewRates = useMemo<OverviewRateRow[]>(() => {
    const WEEK = 7 * 86400000
    const now = Date.now()
    const evs = pd.events ?? []
    const weekEvs = evs.filter((e) => e.at >= now - WEEK)
    const n = (k: string) => weekEvs.filter((e) => e.k === k).length
    const g1 = n('gate1')
    const g2 = n('gate2')
    const rel = n('release')
    // 攒了几周：从第一条事件算，最多算 4 周；不够 4 周只报「攒 X/4 周」
    const first = evs.length ? evs[0].at : 0
    const weeks = first ? Math.min(4, Math.floor((now - first) / WEEK) + 1) : 0
    const hold = weeks < 4 ? `攒 ${weeks}/4 周` : undefined
    const mk = (
      key: string, label: string, num: number, den: number, hint: string, scope: 'week' | 'stock',
    ): OverviewRateRow => {
      const r = formatRate(num, den)
      return {
        key, label, percent: r.percent, fraction: r.fraction, ratio: r.ratio, empty: r.empty,
        hint, scope, hold: r.empty ? undefined : hold,
      }
    }
    return [
      mk('gate1', RATE_DEFS.gate1.label, g1, g1 + rel,
        '初筛：本周留下 ÷（本周留下 + 本周放走）。放走不区分哪道闸，这是当前口径的已知粗糙处', 'week'),
      mk('gate2', RATE_DEFS.gate2.label, g2, g2 + rel,
        '复筛：本周过 ÷（本周过 + 本周放走）', 'week'),
      // 成文率还没进事件表（产出散在 workshopHistory 里），只能给存量比 —— 不拿存量冒充周口径
      mk('produced', RATE_DEFS.produced.label, waterLevel.counts.used, curatedCount,
        '成文：已有产出 ÷ 已留下（存量比：产出事件尚未接入事件表）', 'stock'),
    ]
  }, [pd.events, waterLevel, curatedCount])

  /**
   * T4.1 良田（沉淀池）：存量 / 最久等待 / 田畦（按主题分）/ 四个去向。
   * 主题取块标签的第一个（本插件「主题 = 标签」，不新增字段），没标签的归「未分畦」。
   * 「最久等待」用 `createdAt` 近似 —— 目前没有"入池时间"字段，T5.1 事件表才记进闸时间；
   * 所以这里的天数是**上限**，不是精确等待天数（tooltip 已注明口径）。
   */
  const fieldPool = useMemo<FieldPool>(() => {
    const now = Date.now()
    // T5.1 起了作用：优先用事件表里的"入闸时间"（最早一次 gate1/gate2），
    // 没有事件的老块才退回 createdAt —— 这样"最久等待"从上限变成真实天数。
    const enterAt = new Map<string, number>()
    for (const e of pd.events ?? []) {
      if (e.k !== 'gate1' && e.k !== 'gate2') continue
      const prev = enterAt.get(e.id)
      if (prev === undefined || e.at < prev) enterAt.set(e.id, e.at)
    }
    const daysOf = (b: HighlightBlock) => {
      const t = enterAt.get(b.id) ?? b.createdAt ?? 0
      return t ? Math.max(0, Math.floor((now - t) / 86400000)) : 0
    }
    const bedMap = new Map<string, { count: number; oldestDays: number }>()
    let oldest = 0
    let make = 0, cite = 0, undecided = 0
    const answer = 0 // 答（问题台）T7 才落地，先固定 0，别拿别的数字凑
    for (const b of pastureBlocks) {
      const theme = (b.tags ?? [])[0] ?? '未分畦'
      const d = daysOf(b)
      if (d > oldest) oldest = d
      const cur = bedMap.get(theme) ?? { count: 0, oldestDays: 0 }
      cur.count += 1
      if (d > cur.oldestDays) cur.oldestDays = d
      bedMap.set(theme, cur)
      if (workshopQueueSet.has(b.id)) make++
      else if (pastureTradeSet.has(b.id)) cite++
      else undecided++
    }
    const beds = [...bedMap.entries()]
      .map(([theme, v]) => ({ theme, count: v.count, oldestDays: v.oldestDays }))
      .sort((a, b) => b.oldestDays - a.oldestDays || b.count - a.count)
    return { total: pastureBlocks.length, oldestDays: oldest, beds, directions: { make, cite, answer, undecided } }
  }, [pastureBlocks, workshopQueueSet, pastureTradeSet, pd.events])

  /** 点六格 / 诊断 → 落到对应页并按状态预筛（只显示数字不能动 = 死图） */
  const jumpToState = (st: BlockState) => {
    if (st === 'released') { goTab('barn'); return }
    if (st === 'gate2') { setPathFilter('curate'); setPathTags([]); goTab('pasture'); return }
    if (st === 'kept') { setPathFilter('curated'); setPathTags([]); goTab('pasture'); return }
    if (st === 'used') { setPathFilter('all'); setPathTags([]); goTab('pasture'); return }
    goTab('field')
  }

  // Context 的 value 每次渲染新建对象 → 所有订阅 BlockPreviewCtx 的 ManorCard 无条件重渲染。
  // 用 ref 持有最新实现，value 本身只建一次。
  const viewBlockFullRef = useRef(viewBlockFull)
  viewBlockFullRef.current = viewBlockFull
  const previewCtxValue = useMemo(() => ({ open: (b: any) => viewBlockFullRef.current(b) }), [])

  /** 堆肥词库：把词标签直接插进当前编辑器光标处（原先只能复制再手动粘贴，链路断了一半） */
  const insertTagAtCursor = (t: string) => {
    try {
      const ed: any = (app as any)?.workspace?.activeEditor
      if (!ed || typeof ed.replaceSelection !== 'function') { new Notice('请先在编辑器里打开一个文档，并把光标放到要插入的位置'); return }
      ed.replaceSelection('#' + t)
      new Notice('已把 #' + t + ' 插入到光标处')
    } catch (e: any) {
      new Notice('插入失败：' + (e?.message ?? String(e)))
    }
  }

  /**
   * 问题台「新建问题」候选列表（HB-18，2026-11-12）。
   * 查实结论：问题就是一块 `isQuestion: true` 的高亮块，插件原本只能在「问题台为空」时
   * 从良田挑前 6 块标成问题 —— 有内容以后入口就消失了，所以用户以为「只能选自动生成的」。
   * 现在抽成常驻入口：头部「＋ 新建问题」随时可点，列表给到 12 块，其余引导去良田。
   */
  const renderQaCandidates = (limit: number) => (
    <>
      <div style={{ display: 'flex', gap: '6px', marginTop: '10px', marginBottom: '8px' }}>
        <input
          className="fm-input"
          value={qaDraft}
          onChange={(e) => setQaDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void qaCreateQuestion() }}
          placeholder="直接写一个问题…"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button className="fm-btn primary" disabled={busy || !qaDraft.trim()} onClick={() => void qaCreateQuestion()}>＋ 写成问题</button>
      </div>
      <div style={{ fontSize: '11px', opacity: 0.6, marginBottom: '4px' }}>
        或从良田挑一块标成问题（点一下就行）
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
        {pastureBlocks.slice(0, limit).map((x) => (
          <button
            key={x.id}
            onClick={() => { void qaMarkQuestion(x.id); setQaPickOpen(false) }}
            title={x.content?.slice(0, 120) || ''}
            style={{ textAlign: 'left', padding: '4px 8px', borderRadius: '6px', cursor: 'pointer', border: '1px dashed var(--background-modifier-border)', background: 'transparent', color: 'var(--text-normal)', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            ❓ {(x.title || x.content || '未命名').slice(0, 50)}
          </button>
        ))}
      </div>
      {pastureBlocks.length > limit && (
        <button
          className="fm-chip"
          style={{ marginTop: '6px' }}
          onClick={() => goTab('farm')}
        >良田里还有 {pastureBlocks.length - limit} 块 · 去良田挑 →</button>
      )}
      {pastureBlocks.length === 0 && (
        <div style={{ fontSize: '11px', opacity: 0.6 }}>良田是空的 —— 先把想弄明白的内容摘成高亮块，再回来标成问题。</div>
      )}
    </>
  )

  return (
    <CardLifecycleCtx.Provider value={lifecycleSets}>
    <BlockPreviewCtx.Provider value={previewCtxValue}>
    <div style={wrap} className="field-manor-view-container" data-tab={activeTab} data-density={cardDensity}>
      {pastureMenu && <div style={{ position: 'fixed', inset: 0, zIndex: 25 }} onClick={() => setPastureMenu(null)} />}
      {/* 2026-11-21：原来的左侧 72px「七态水位」竖尺已下线（用户：那列竖着的胶囊去掉）。
          七态数字没有丢，改成首页一张「块都在哪一步」的流程卡片（见下方 fm-map），
          数字仍取 waterLevel.counts（与首页六格、自检同源）。 */}
      <div className="fm-gauge-body">
      {/* P2-2 全局河段位置条：五站定位 + 当前站高亮；farm 一页含「闸/田」两段，故两段同时高亮 */}
      <nav className="fm-flowbar" aria-label="流程位置">
        {([
          { key: 'river', icon: '🌊', label: '河', tab: 'home', hint: '全库高亮块的入口' },
          { key: 'gate', icon: '🚪', label: '闸', tab: 'farm', hint: '初筛：留下还是放走' },
          { key: 'field', icon: '🌾', label: '田', tab: 'farm', hint: '复筛与良田分发' },
          { key: 'workshop', icon: '🛠', label: '工坊', tab: 'workshop', hint: '拼料成文' },
          { key: 'market', icon: '🛒', label: '集市', tab: 'market', hint: '引用闭环' },
        ] as const).map((s, i) => (
          <React.Fragment key={s.key}>
            {i > 0 && <span className="fm-flowbar-arrow" aria-hidden>▸</span>}
            <button
              type="button"
              className={'fm-flowbar-stop' + (activeTab === s.tab ? ' is-current' : '')}
              aria-current={activeTab === s.tab ? 'step' : undefined}
              title={s.hint}
              onClick={() => goTab(s.tab)}
            ><span aria-hidden>{s.icon}</span> {s.label}</button>
          </React.Fragment>
        ))}
      </nav>
      {/* 2026-11-21：首页「工厂流水线」卡（横向滚动，不撑爆视图）。
          用户纠正：真正的分支不是「暂放 / 已放走」那些状态，而是良田分发到
          工坊（出文章）/ 集市（换引用）/ 问题台（长答案）三条**不同流向**。
          主线只有 河 → 田；数字全部同源（waterLevel.counts + 三个分发集合）。 */}
      {activeTab === 'home' && (
        <div className="fm-map">
          <div className="fm-map-head">
            <span className="fm-map-title">🏭 块都在哪一步</span>
            <span className="fm-map-tip">← 横向滑动看完整流向 →</span>
          </div>
          <div className="fm-map-track">
            {([
              { key: 'river', icon: '🌊', label: '河', tab: 'home', n: (waterLevel.counts.new ?? 0) + (waterLevel.counts.backlog ?? 0), states: ['new', 'backlog', 'parked'] as const, hint: '刚进来，还没决定留不留' },
              { key: 'field', icon: '🌾', label: '田', tab: 'farm', n: (waterLevel.counts.gate2 ?? 0) + (waterLevel.counts.kept ?? 0), states: ['gate2', 'kept', 'used'] as const, hint: '过二筛 → 进良田等被用' },
            ] as const).map((stop, i) => (
              <React.Fragment key={stop.key}>
                {i > 0 && <span className="fm-map-arrow" aria-hidden>▸</span>}
                <button type="button" className="fm-map-node" title={stop.hint} onClick={() => goTab(stop.tab)}>
                  <span className="fm-map-node-t">{stop.icon} {stop.label}</span>
                  <span className="fm-map-node-n">{stop.n}</span>
                  <span className="fm-map-node-s">
                    {stop.states.map((k) => (
                      <span key={k} title={`${STATE_DEFS[k].label}：${STATE_DEFS[k].hint}`}>
                        {STATE_DEFS[k].icon}{waterLevel.counts[k] ?? 0}
                      </span>
                    ))}
                  </span>
                </button>
              </React.Fragment>
            ))}
            <span className="fm-map-fork" title="过了复筛的块，分三条不同流向：造 / 换 / 答">⇉ 分发</span>
            {([
              { key: 'workshop', icon: '🛠', label: '工坊', tab: 'workshop', n: workshopQueueSet.size, hint: '把料拼成文章' },
              { key: 'market', icon: '🛒', label: '集市', tab: 'market', n: pastureTradeSet.size, hint: '把块换成正文里的引用' },
              { key: 'question', icon: '❓', label: '问题台', tab: 'question', n: questionList.length, hint: '把块变成问题，等答案从别的块里长出来' },
            ] as const).map((stop) => (
              <React.Fragment key={stop.key}>
                <button type="button" className="fm-map-node fm-map-node--fork" title={stop.hint} onClick={() => goTab(stop.tab)}>
                  <span className="fm-map-node-t">{stop.icon} {stop.label}</span>
                  <span className="fm-map-node-n">{stop.n}</span>
                  <span className="fm-map-node-s">去向</span>
                </button>
                <span className="fm-map-arrow" aria-hidden>▸</span>
              </React.Fragment>
            ))}
            <span className="fm-map-node fm-map-node--end" title="放走的块在旧料里，7 天内能找回">
              <span className="fm-map-node-t">🗄 归档</span>
              <span className="fm-map-node-n">{waterLevel.counts.released ?? 0}</span>
              <span className="fm-map-node-s">旧料 7 天</span>
            </span>
          </div>
          <div className="fm-map-legend">主线只有「河 → 田」；分发是三条<b>不同流向</b>：工坊出文章 · 集市换引用 · 问题台长答案。放走的进旧料，7 天内能找回。</div>
        </div>
      )}
      <div className="fm-topbar">
        {CHIPS.map((c) => {
          // 冷区 = 偶遇 + 旧料，关掉高级模块时整块不存在（不是藏起来，是没内容）
          if (c.key === 'cold' && hideAdvanced) return null
          const tab = CHIP_TAB[c.key]
          return (
            <button key={c.key} className={`fm-chip ${activeTab === tab ? 'active' : ''}`} onClick={() => goTab(tab)}>{c.icon} {c.label}</button>
          )
        })}
      </div>
      {activeTab === 'home' && (<>
      <div style={hero} className="fm-hero">
        <div style={{ fontSize: '28px' }}>🌾</div>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 700 }}>大河田野 · 河口</div>
          <div style={{ fontSize: '12px', opacity: 0.7 }}>{hideAdvanced ? '六处：筛选 · 工坊 · 集市 · 问题台 · 冷区' : '六处：筛选 · 工坊 · 集市 · 问题台 · 冷区（偶遇 / 旧料）'}</div>
          <div style={{ fontSize: '11px', opacity: 0.55, marginTop: '2px' }}>📦 {stats.total} 块 · 🌿 {stats.themes} 主题 · 🧪 {stats.assets} 资产{!hideAdvanced && ' · 🎲 偶遇已启用'} · {hideAdvanced
            ? <>待处理 {dueCount}</>
            : <span style={{cursor:'pointer',color:'var(--interactive-accent)',textDecoration:'underline'}} onClick={() => goTab('barn')} title="查看旧料（长期不动 / 已归档 / 已放走）">待处理 {dueCount}</span>}
            {' · '}
            {/* T6.1 水情 pill：悬停给判定理由与建议，不点也不影响使用 */}
            <span title={`${waterInfo.reason}｜${waterAdvice(waterInfo.state)}${waterInfo.cooled ? '（冷却中，暂不切换）' : ''}`} style={{ cursor: 'help', color: 'var(--interactive-accent)' }}>
              🌊 {waterLabel(waterInfo.state)}{waterInfo.cooled ? '（冷却）' : ''}
            </span></div>
          {!waterLevel.ok && (
            <div style={{ fontSize: '11px', color: 'var(--text-error)', marginTop: '2px' }} title={waterLevel.issues.join('；')}>
              ⚠️ 数据待校准：七态求和 {waterLevel.counted} ≠ 活跃 {waterLevel.uniqueTotal}
            </div>
          )}
        </div>
      </div>

      {/* 零数据引导：还没有任何高亮块时，直接告诉用户第一步做什么 */}
      {stats.total === 0 && (
        <div className="fm-insight" style={{ marginTop: '10px' }}>
          <span className="fm-insight-ico">🚀</span>
          <span className="fm-insight-txt">还没有高亮块。在任意文档里选中一段文字创建高亮块，它就会进入「🔍 筛选」的收件箱 —— 先归类、送工坊拼成文章，再回集市把引用写进正文。</span>
        </div>
      )}

      {/* 统计概览（一期叠加）：只留六格与 hero 里没有的三项，避免和"水位"重复报数 */}
      <div className="fm-stats">
        <div className="fm-stat"><div className="fm-stat-num">{stats.themes}</div><div className="fm-stat-label">🌿 主题数</div></div>
        <div className="fm-stat"><div className="fm-stat-num">{stats.moodStreak}<span style={{ fontSize: '11px', fontWeight: 600 }}> 天</span></div><div className="fm-stat-label">🌞 心情连续</div></div>
        <div className="fm-stat"><div className="fm-stat-num">{stats.assets}</div><div className="fm-stat-label">🧪 知识资产</div></div>
        <div className="fm-stat"><div className="fm-stat-num">{stats.archived}</div><div className="fm-stat-label">🧺 已归档</div></div>
      </div>

      {/* T2.4 总览两张卡：水位（六格 + 分流条 + 一条诊断）/ 三条通过率（带分母） */}
      <OverviewPanel
        counts={waterLevel.counts}
        zones={waterLevel.zones}
        uniqueTotal={waterLevel.uniqueTotal}
        waterOk={waterLevel.ok}
        issues={waterLevel.issues}
        rates={overviewRates}
        weeks={weekly12}
        calendar={calendarData}
        onStateJump={jumpToState}
        onOpenBarn={() => goTab('barn')}
        onFix={(what) => { if (what === 'backlog') goTab('field'); else { setPathFilter(what === 'gate2' ? 'curate' : 'curated'); setPathTags([]); goTab('pasture') } }}
        backlogOldestDays={backlogOldestDays}
        pendingGate2={pendingCurateCount}
        field={fieldPool}
        onOpenBed={(theme) => { setActiveTheme(theme || null); goTab('pasture') }}
        water={{
          state: waterInfo.state,
          weeks: waterInfo.weeks,
          reason: waterInfo.reason,
          advice: waterAdvice(waterInfo.state),
          daily7,
        }}
      />

      {/* HB-21 流转链路：把既有七态 + 三条通过率串成一条链，不新增任何口径 */}
      <FlowChain
        open={flowChainOpen}
        onToggle={() => setFlowChainOpen((v) => !v)}
        onJump={(s) => jumpToState(s as BlockState)}
        data={buildFlowChain({
          counts: waterLevel.counts,
          uniqueTotal: waterLevel.uniqueTotal,
          waterOk: waterLevel.ok,
          issues: waterLevel.issues,
          intake7: daily7.reduce((s, n) => s + n, 0),
          rates: overviewRates,
        })}
      />

      {/* T2.2：原地是「全景七格」，已删；六格 + 三率两张卡见 T2.4 */}
      {/* 中转站（只读）：散在各处的滞留项一览 —— 哪里卡住了点哪里过去处理 */}
      {transitItems.length > 0 && (
        <div className="fm-insight" style={{ marginTop: '10px', alignItems: 'flex-start' }}
          title="各处的滞留项汇总。它只做监控，不改变任何一处的流转规则；点对应项跳到那一页去处理。">
          <span className="fm-insight-ico">🚧</span>
          <span className="fm-insight-txt" style={{ flex: '1 1 auto', minWidth: 0 }}>
            <div style={{ fontWeight: 700, marginBottom: '4px' }}>
              卡住的地方 · {transitItems.length} 类滞留（共 {transitItems.reduce((s, t) => s + t.count, 0)} 项）
              <span style={{ fontWeight: 400, opacity: 0.7, marginLeft: '6px' }}>按等待最久的排前面，点对应项去处理</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {transitItems.map((t) => (
                <span
                  key={t.key}
                  className="fm-chip"
                  onClick={() => goTab(t.tab)}
                  title={`${t.label}：${t.count} 项${t.oldestAt ? `，最久的已等 ${Math.floor((nowTick - t.oldestAt) / 86400000)} 天` : ''} → 跳转处理`}
                >
                  {t.label} {t.count}
                  {t.oldestAt ? ` · 最久 ${Math.floor((nowTick - t.oldestAt) / 86400000)} 天` : ''}
                </span>
              ))}
            </div>
          </span>
        </div>
      )}
      <MoodPanel fm={{ pd, stats, todayMood, MOODS, chooseMood, busy, moodClimate, moodQuality }} />
      </>)}

      {/* 🌞 知识节气 tab：看板 + 每日记录 + 成果墙 + 成就殿堂 */}
      {batch.open && (
        <FieldManorBatchBrowse
          mode={batch.mode}
          blocks={batch.mode === 'field' ? fieldCandidates : batch.mode === 'market' ? marketPool : pastureReserveFiltered}
          onClose={() => setBatch({ open: false, mode: 'field' })}
          getPills={batch.mode === 'field' ? fieldPillsFn : batch.mode === 'market' ? marketPillsFn : pasturePillsFn}
          getOps={batch.mode === 'field' ? fieldOpsFn : batch.mode === 'market' ? marketOpsFn : pastureOpsFn}
          filterOptions={batch.mode === 'market'
            ? [{ key: 'all', label: '全部' }, { key: 'plan', label: '⚡计划引用' }, { key: 'selected', label: '✅已选' }, { key: 'directed', label: '🧭已定方向' }]
            : batch.mode === 'field'
              ? [{ key: 'all', label: '全部' }, { key: 'ripe', label: '📋 留下' }, { key: 'raw', label: '未留下' }, { key: 'picked', label: '👆 我挑' }]
              : [{ key: 'all', label: '全部' }, { key: 'rated', label: '⭐3' }, { key: 'fav', label: '❤ 收藏' }, { key: 'trade', label: '🛒 待交易' }]}
          filterFn={batch.mode === 'market'
            ? (b, k) => k === 'plan' ? !!(b as any).planToCite : k === 'selected' ? refSel.includes(b.id) : k === 'directed' ? ((plannedRefs.find((r) => r.blockId === b.id)?.directions?.length) ?? 0) > 0 : true
            : batch.mode === 'field'
              ? (b, k) => k === 'ripe' ? ripeSet.has(b.id) : k === 'raw' ? !ripeSet.has(b.id) : k === 'picked' ? fieldPicked.includes(b.id) : true
              : (b, k) => k === 'rated' ? (b.userRating ?? 0) === 3 : k === 'fav' ? !!(b as any).isFavorite : k === 'trade' ? pastureTradeSet.has(b.id) : true}
          directions={directionTags}
          onAssignDirection={(blockId, dir) => handleAssignDirection(dir, blockId)}
          skippedIds={pd.skippedIds ?? []}
          onToggleSkip={onToggleSkip}
        />
      )}
      {/* 右下角浮动操作：快速批量翻阅 / 回顶 */}
      {activeTab === 'home' && (<>
      <div className="fm-subhead" style={{ marginTop: '10px', cursor: 'pointer' }} onClick={() => setSolarFullOpen((v) => !v)} title="展开 / 收起完整节气面板（每日记录 / 成果墙 / 成就殿堂）">
        <span style={{ display: 'inline-block', width: '1em' }}>{solarFullOpen ? '▾' : '▸'}</span>🗓 节律 · 完整面板（每日记录 / 成果墙 / 成就殿堂）
      </div>
      {solarFullOpen && (<>
      <SolarPanel fm={{
        pd, blocks, nowTick, elapsedDays, setBatch, solarOpen, setSolarOpen, solarTermNow, solarDate, seasonGradient, seasonNow, TERM_POEM, TERM_SUGGEST, upcomingTerms, prodTotals, momentum, trendForecast, trendWarning, solarInsight, production, prodMax30, topTheme, idleThemes, strategyActions, goTab, runStrategyAction, dueCount, todayMood, MOODS, fieldCandidates, oracleCard, ORACLE_PROMPTS, onNavigate, toggleRipe, addToFieldLocal, discardBlock, rollOracle, tillCard, rollTill, stats, timelineBuckets, timelineMax, showSoc, setShowSoc, setSocSel, socSel, socToggle, activeBlocks, socGen, socQ, socAns, setSocQ, setSocAns, saveSoc, harvestTop, harvestMax, nextAssetMilestone, unlockedIds, ACHIEVEMENTS, busy, rhythmTip, weeklyTip,
      }} />
      </>)}
      </>)}
      {activeTab === 'farm' && (<>
<FieldPanel
  showFieldPick={showFieldPick}
  setShowFieldPick={setShowFieldPick}
  busy={busy}
  ripeMarks={ripeMarks}
  inbox={inbox}
  ripeCount={ripeCount}
  fieldPickedInInbox={fieldPickedInInbox}
  fieldFilter={fieldFilter}
  setFieldFilter={setFieldFilter}
  smartBatch={smartBatch}
  setSmartBatch={setSmartBatch}
  kbMode={kbMode}
  setKbMode={setKbMode}
  fieldSort={fieldSort}
  setFieldSort={setFieldSort}
  fieldCandidates={fieldCandidates}
  fieldPicked={fieldPicked}
  pickToField={pickToField}
  enterPasture={enterPasture}
  filteredInbox={filteredInbox}
  fieldLayout={fieldLayout}
  fieldWin={fieldWin}
  setFieldWin={setFieldWin}
  fieldCollapsed={fieldCollapsed}
  setFieldCollapsed={setFieldCollapsed}
  inboxGroups={inboxGroups}
  collapsedBatches={collapsedBatches}
  setCollapsedBatches={setCollapsedBatches}
  autoDaysInput={autoDaysInput}
  setAutoDaysInput={setAutoDaysInput}
  defaultRipenDays={defaultRipenDays}
  saveAutoDays={saveAutoDays}
  capture={capture}
  setCapture={setCapture}
  doCapture={doCapture}
  autoRoute={autoRoute}
  setAutoRoute={setAutoRoute}
  routeTheme={routeTheme}
  pd={pd}
  blocks={blocks}
  nowTick={nowTick}
  flatInbox={flatInbox}
  moveRipeToPasture={moveRipeToPasture}
  setBatch={setBatch}
  ripeGroup={ripeGroup}
  elapsedDays={elapsedDays}
  renderFocusCard={renderFocusCard}
  sortCmp={sortCmp}
/>

      {/* HB-20 筛选仪表盘：夹在田野筛选区与良田列表之间，数字全部取自下方两个列表的真源数组 */}
      <FarmDashboard
        open={farmDashOpen}
        onToggle={() => setFarmDashOpen((v) => !v)}
        onJump={(target: FarmJumpTarget) => {
          switch (target) {
            case 'field-all': setFieldFilter('all'); goTab('farm'); break
            case 'field-hit': goTab('farm'); break
            case 'pasture-all':
              setPathFilter('all'); setPathTags([]); setSrcFilter('all'); setPastureSearch(''); setActiveTheme(null); goTab('farm'); break
            case 'pasture-hit': goTab('farm'); break
            case 'pool-total':
            case 'pool-pending-dispatch': setPathFilter('all'); setPathTags([]); goTab('farm'); break
            case 'pool-curated': setPathFilter('curated'); setPathTags([]); goTab('farm'); break
            case 'pool-pending-curate': setPathFilter('curate'); setPathTags([]); goTab('farm'); break
            case 'pool-trade': setPathFilter('trade'); setPathTags([]); goTab('farm'); break
          }
          if (target.startsWith('pasture') || target.startsWith('pool')) {
            setTimeout(() => document.getElementById('fm-sec-pasture')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
          }
        }}
        onClear={() => {
          setFieldFilter('all')
          setPathFilter('all')
          setPathTags([])
          setSrcFilter('all')
          setPastureSearch('')
          setActiveTheme(null)
        }}
        data={{
          inboxAll: inbox.length,
          inboxHit: filteredInbox.length,
          pastureAll: pastureReserveActive.length,
          pastureHit: pastureReserveFiltered.length,
          fieldWin,
          pastureWin,
          poolTotal: pastureBlocks.length,
          poolPendingDispatch: pendingDispatchCount,
          poolCurated: curatedCount,
          poolPendingCurate: pendingCurateCount,
          poolTrade: pastureTradeList.length,
          activeFilters: collectActiveFilters({ fieldFilter, pathFilter, pathTags, srcFilter, pastureSearch, activeTheme }),
          signal: resolveFarmSignal({
            hasAnyBlocks: stats.total > 0,
            waterOk: waterLevel.ok,
            inboxAll: inbox.length,
            inboxHit: filteredInbox.length,
            pastureAll: pastureReserveActive.length,
            pastureHit: pastureReserveFiltered.length,
          }),
        }}
      />

      {/* 板块三 牧场区·知识资源池（已抽离为 PasturePanel，见 components/field-manor/panels/pasture.tsx） */}
      <PasturePanel fm={{
        pd, blocks, nowTick, onNavigate, pastureBlocks, pastureReserve, pastureReserveFiltered, pastureReserveActive, pasturePlanned, pastureAutoCount, pastureFieldCount, plannedDirs, decayedSet, pathGroups, fileGroups, pastureClusters, pastureByTheme, pathCounts, healthScoreMap, workshopQueueSet, PASTURE_PATHS, pastureSelMode, setPastureSelMode, pastureSelected, setPastureSelected, togglePastureSel, selected, selectedBlocks, toggleSelect, pastureSearch, setPastureSearch, pastureSort, setPastureSort, pathFilter, setPathFilter, pathTags, setPathTags, srcFilter, setSrcFilter, pathView, setPathView, collapsedGroups, toggleGroup, activeTheme, setActiveTheme, collapsedRecs, setCollapsedRecs, pastureLayout, pastureWin, setPastureWin, pastureCollapsed, setPastureCollapsed, longCollapse, recs, todoCount, curatedSet, toggleCurated, discardBlock, passCurateBlock, onEdit, curatedCount, pendingCurateCount, pendingDispatchCount, plannedRefs, landedMap, pastureAccent, pastureCardTop, pathPills, pathPillsRest, renderPastureMenu, sortCmp, elapsedDays, wsAtMap, setBatch, addToWorkshop, moveOutPasture, ensurePlanTag, goTab, busy, pastureTradeList, pastureTradeSet, sendToMarket,
      }} />
      </>)}

      {/* 加工坊 · 知识合成 */}
      {activeTab === 'workshop' && (<>
<WorkshopPanel
  plugin={plugin}
  app={app}
  blocks={blocks}
  busy={busy}
  pd={pd}
  selected={selected}
  toggleSelect={toggleSelect}
  reorderSelected={reorderSelected}
  dragIdRef={dragIdRef}
  viewBlockFull={viewBlockFull}
  selectedBlocks={selectedBlocks}
  wsAtMap={wsAtMap}
  elapsedDays={elapsedDays}
  nowTick={nowTick}
  openSynthesisModal={openSynthesisModal}
  lastOutput={lastOutput}
  setLastOutput={setLastOutput}
  onNavigate={onNavigate}
  draftTitle={draftTitle}
  setDraftTitle={setDraftTitle}
  newDocGroup={newDocGroup}
  setNewDocGroup={setNewDocGroup}
  folderGroups={folderGroups}
  draftText={draftText}
  setDraftText={setDraftText}
  createDraft={createDraft}
  workshopCandidates={workshopCandidates}
  workshopCandidatesShown={workshopCandidatesShown}
  wsUsedFilter={wsUsedFilter}
  setWsUsedFilter={setWsUsedFilter}
  usedBlockIds={usedBlockIds}
  wsUsedCount={wsUsedCount}
  workshopDocsOpen={workshopDocsOpen}
  setWorkshopDocsOpen={setWorkshopDocsOpen}
  workshopDocs={workshopDocs}
  setDocsNonce={setDocsNonce}
  workshopDocsSorted={workshopDocsSorted}
  workshopDocSnip={workshopDocSnip}
  docCiteStat={docCiteStat}
  fmtRelTs={fmtRelTs}
  openDoc={openDoc}
  openFullTextView={openFullTextView}
  removeHistory={removeHistory}
  clearQueue={clearQueue}
  findExactProduct={findExactProduct}
  findSimilarProduct={findSimilarProduct}
  draftMode={draftMode}
  setDraftMode={setDraftMode}
  continuePath={continuePath}
  setContinuePath={setContinuePath}
  flash={flash}
  setFlash={setFlash}
  addFlash={addFlash}
  flashList={flashList}
  flashQuery={flashQuery}
  setFlashQuery={setFlashQuery}
  removeFlash={removeFlash}
  flashTab={flashTab}
  setFlashTab={setFlashTab}
  essayNotes={essayNotes}
/>
      </>)}
      {activeTab === 'market' && (<>
<MarketPanel
  plannedRefs={plannedRefs}
  citeMap={citeMap}
  landedMap={landedMap}
  openDoc={openDoc}
  openWritingDesk={openWritingDesk}
  docProgress={docProgress}
  batchAssignDirection={batchAssignDirection}
  scanning={scanning}
  marketSearch={marketSearch}
  setMarketSearch={setMarketSearch}
  plannedDirs={plannedDirs}
  activeDir={activeDir}
  dirEditMode={dirEditMode}
  pendingPlanned={pendingPlanned}
  refSel={refSel}
  busy={busy}
  presetDirs={presetDirs}
  newPresetDir={newPresetDir}
  refDir={refDir}
  refSelOpen={refSelOpen}
  refCardOpen={refCardOpen}
  softUsedIds={softUsedIds}
  blocks={blocks}
  plugin={plugin}
  refCandidates={refCandidates}
  refSource={refSource}
  candidateLimit={candidateLimit}
  recommendByDir={recommendByDir}
  workshopCandidates={workshopCandidates}
  renamingDir={renamingDir}
  renameInput={renameInput}
  workshopDocs={workshopDocs}
  expandedDir={expandedDir}

  scanCitations={scanCitations}
  setActiveDir={setActiveDir}
  dissolveDirection={dissolveDirection}
  setDirEditMode={setDirEditMode}
  removePlanRef={removePlanRef}
  setRefSel={setRefSel}
  toggleRefSel={toggleRefSel}
  pastureAccent={pastureAccent}
  pastureCardTop={pastureCardTop}
  onNavigate={onNavigate}
  removePresetDir={removePresetDir}
  setNewPresetDir={setNewPresetDir}
  addPresetDir={addPresetDir}
  setRefDir={setRefDir}
  assignDirection={assignDirection}
  setRefSelOpen={setRefSelOpen}
  toggleRefCardOpen={toggleRefCardOpen}
  handleAssignDirection={handleAssignDirection}
  setRefSource={setRefSource}
  setCandidateLimit={setCandidateLimit}
  addToWorkshop={addToWorkshop}
  setRenamingDir={setRenamingDir}
  setRenameInput={setRenameInput}
  renameDirection={renameDirection}
  newDocAndBind={newDocAndBind}
  bindDoc={bindDoc}
  unbindDoc={unbindDoc}
  bindBlockDoc={bindBlockDoc}
  toggleExpandDir={toggleExpandDir}
  openFullTextView={openFullTextView}

  onEdit={onEdit}
  removePlanned={removePlanned}
  onOpenBatchBrowse={() => setBatch({ open: true, mode: 'market' })}
/>

      {/* 集市 · 主题摊位 */}
      <div className="fm-subhead" style={{ marginTop: 0 }}>📈 主题演化时间线</div>
      {themeTimeline.length === 0 ? (<div className="fm-empty" style={{ fontSize: '12px', opacity: 0.6 }}>暂无主题卡片可绘制演化</div>) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {themeTimeline.map((t) => (
            <div key={t.theme} style={{ fontSize: '12px' }}>
              <div style={{ opacity: 0.85, marginBottom: '2px' }}># {t.theme}（{t.total} 张）</div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '28px' }}>
                {t.months.map(([m, c]) => (<div key={m} title={m + ': ' + c + ' 张'} style={{ flex: '1 1 0', minWidth: '3px', height: Math.max(2, (c / t.max) * 28) + 'px', background: 'rgba(56,189,248,.55)', borderRadius: '2px 2px 0 0' }} />))}
              </div>
              <div style={{ opacity: 0.5, fontSize: '10px', marginTop: '1px' }}>{t.months[0][0]} → {t.months[t.months.length - 1][0]}</div>
            </div>
          ))}
        </div>
      )}
      <div className="fm-subhead" id="fm-market-stalls" style={{ marginTop: '12px' }}>🏪 主题摊位 <span className="fm-count">{themeGroups.length} 个主题 · {themeGroups.reduce((s, g) => s + g.count, 0)} 张卡</span></div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <button className={'fm-chip' + (stallTheme === 'all' ? ' active' : '')} onClick={() => setStallTheme('all')}>全部摊位</button>
        {themeGroups.slice(0, 30).map((g) => (
          <button key={g.theme} className={'fm-chip' + (stallTheme === g.theme ? ' active' : '')} onClick={() => setStallTheme(g.theme)} title={g.theme}>#{(g.theme || '').slice(0, 12)} <b>{g.count}</b></button>
        ))}
      </div>
      {stallTheme === 'all' ? (
        <div className="fm-stallgrid">
          {themeGroups.map((g) => (
            <div key={g.theme} className="fm-stall" role="button" tabIndex={0} onClick={() => setStallTheme(g.theme)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setStallTheme(g.theme) } }}>
              <div className="fm-stall-title"># {g.theme}</div>
              <div className="fm-stall-count">{g.count} 张</div>
              <div className="fm-stall-preview">
                {g.blocks.slice(0, 5).map((b: any) => (
                  <div key={b.id} className="fm-stall-line">{b.title || ''}</div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div>
          <div className="fm-subhead" style={{ fontSize: '13px', marginTop: 0 }}># {stallTheme} 摊位（{stallBlocks.length} 张）<button className="fm-btn ghost" style={{ marginLeft: '8px', padding: '1px 8px' }} onClick={() => setStallTheme('all')}>← 返回</button></div>
          <div className="fm-masonry">
            {stallBlocks.slice(0, 60).map((b: any) => (
              <ManorCard
                key={b.id}
                b={b}
                collapsible={true}
                onNavigate={onNavigate}
                actions={
                  <>
                    <button className="fm-btn ghost" style={btn} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>定位</button>
                    <button className="fm-btn ghost" style={btn} onClick={() => onEdit?.(b)}>编辑</button>
                  </>
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* 集市 · 市场仪表盘：交易数据 + 概况（取代原「知识估值排行 / 雪球指数」，纯 O(n) 轻量派生，不再做全库传递闭包） */}
      <div className="fm-subhead" id="fm-market-dash" style={{ marginTop: '14px' }}>📊 集市仪表盘 · 市场交易概况</div>
      <div className="fm-mdash">
        <div className="fm-mdash-grid">
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.pending}</span><span className="fm-mdash-lab">📭 待定方向</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.listed}</span><span className="fm-mdash-lab">🏷 已挂牌</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.bound}</span><span className="fm-mdash-lab">📄 已绑文章</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.dealt}</span><span className="fm-mdash-lab">✅ 已成交</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.rate}%</span><span className="fm-mdash-lab">📈 成交率</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.dirCount}</span><span className="fm-mdash-lab">🧭 交易方向</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.docs}</span><span className="fm-mdash-lab">📝 产出文章</span></div>
          <div className="fm-mdash-cell"><span className="fm-mdash-num">{marketDash.backlinks}</span><span className="fm-mdash-lab">↩ 引用回链</span></div>
        </div>
        <div className="fm-mdash-funnel">
          {[
            { name: '📭 待定方向', n: marketDash.pending, rgb: '245,158,11' },
            { name: '🏷 已挂牌', n: marketDash.listed, rgb: '245,158,11' },
            { name: '📄 已绑文章', n: marketDash.bound, rgb: '16,185,129' },
            { name: '✅ 已成交', n: marketDash.dealt, rgb: '14,165,233' },
          ].map((s) => {
            const base = Math.max(1, marketDash.pending + marketDash.listed)
            return (
              <div key={s.name} className="fm-mdash-row">
                <span className="fm-mdash-name">{s.name}</span>
                <span className="fm-mdash-track"><span className="fm-mdash-fill" style={{ width: Math.max(3, Math.round((s.n / base) * 100)) + '%', background: 'rgb(' + s.rgb + ')' }} /></span>
                <span className="fm-mdash-val">{s.n}</span>
              </div>
            )
          })}
        </div>
        {marketDash.topDirs.length > 0 && (
          <div className="fm-mdash-top">
            <div style={{ fontSize: '11px', opacity: 0.7, marginBottom: '2px' }}>🏆 方向成交榜（按挂牌量）</div>
            {marketDash.topDirs.map((d) => (
              <div key={d.direction} className="fm-mdash-dir" title={'方向「' + d.direction + '」：已成交 ' + d.cited + ' / 挂牌 ' + d.total}>
                <span className="fm-mdash-name">🧭 {d.direction}</span>
                <span className="fm-mdash-track"><span className="fm-mdash-fill" style={{ width: Math.max(3, d.total ? Math.round((d.cited / d.total) * 100) : 0) + '%', background: 'var(--color-green)' }} /></span>
                <span className="fm-mdash-val">{d.cited}/{d.total}</span>
              </div>
            ))}
          </div>
        )}
        <div className="fm-mdash-note">「成交」= 该卡的引用锚点真正写进了产出文章正文。行情数据来自计划引用与回链扫描，点右上「🔎 重新扫描引用」可刷新。</div>
      </div>
      </>)}
      {/* 问题台 · 问题 ↔ 答案配对（T2.2 先立空壳占位，实做在 T7.1/T7.2） */}
      {activeTab === 'question' && (
        <div className="fm-section fm-section--question" id="fm-sec-question">
          <div className="fm-tabpane" data-tab="question">
            <div className="fm-head">
              <div className="fm-badge">❓</div>
              <div>
                <div className="fm-title">问题台 · 这块能回答什么</div>
                <div className="fm-sub">一个问题只认一个答案，答案能挂路标、记回看次数</div>
              </div>
              {/* HB-18：自定义问题 = 把一块高亮块标成问题；入口常驻，不再只在空状态出现 */}
              <button
                className={'fm-chip' + (qaPickOpen ? ' active' : '')}
                style={{ marginLeft: 'auto' }}
                onClick={() => setQaPickOpen(v => !v)}
                title="把一块现有的高亮块标成「问题」，之后就能往上挂答案"
              >{qaPickOpen ? '收起候选' : '＋ 新建问题'}</button>
            </div>
            {qaPickOpen && (
              <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary-alt)' }}>
                <div style={{ fontSize: '11px', opacity: 0.7, lineHeight: 1.6 }}>
                  问题不是凭空写的：它就是一块被标成「问题」的高亮块 —— 这样答案、引用、回看次数才有地方挂。
                </div>
                {renderQaCandidates(12)}
              </div>
            )}
            {questionList.length === 0 ? (
              <>
                <div className="fm-empty" style={{ marginTop: '10px' }}>
                  <span className="fm-empty-ico">❓</span>
                  {EMPTY_STATES.question}
                </div>
                <div className="fm-insight" style={{ marginTop: '10px' }}>
                  <span className="fm-insight-ico">🧭</span>
                  <span className="fm-insight-txt">问题台要的是「一个真问题」——不是标题，而是你确实想弄明白的那句疑问。把卡标成问题后，答案一块一块挂上去；同一个问题只认一个首选答案。</span>
                </div>
                {/* HB-18：与头部「＋ 新建问题」共用同一份候选列表（空状态只给前 6 块做引导） */}
                {pastureBlocks.length > 0 && renderQaCandidates(6)}
              </>
            ) : (<>
              <div style={{ display: 'flex', gap: '4px', marginTop: '10px' }}>
                <span className={'fm-chip' + (qaView === 'tree' ? ' active' : '')} onClick={() => setQaView('tree')} title="一棵树一条思路：入口 → 岔路 → 死胡同 / 出口">🌳 树</span>
                <span className={'fm-chip' + (qaView === 'map' ? ' active' : '')} onClick={() => setQaView('map')} title="每棵树一行：深度 / 岔路 / 死胡同 / 有没有出口">🗺 地图</span>
              </div>
              {qaView === 'map' ? (
                <div style={{ marginTop: '8px' }}>
                  {((): React.ReactNode => {
                    const kidsOf = (id: string) => answersOf(id, activeBlocks as any) as any[]
                    const stateOf = (b: any) => effectiveSolveState(b, kidsOf(b.id).length)
                    const roots = questionList.filter((q) => !q.parentBlock || !activeBlocks.some((x) => x.id === q.parentBlock))
                    /** 一棵树的体检：最深几层、几个岔路、几个死胡同、有没有走通 */
                    const stat = (root: any) => {
                      let depth = 0, branches = 0, dead = 0, exit = false
                      const walk = (node: any, d: number) => {
                        if (d > 24) return // 脏数据成环时的硬护栏
                        if (d > depth) depth = d
                        if ((node.solveState ?? 'open') === 'dead') dead += 1
                        const kids = kidsOf(node.id)
                        if (kids.length > 1) branches += 1
                        for (const k of kids) {
                          // 出口 = 有首选答案，且那条答案真的被用了（送工坊 / 写进正文）
                          if (k.best && (usedBlockIds.has(k.id) || landedMap.get(k.id) === true)) exit = true
                          walk(k, d + 1)
                        }
                      }
                      walk(root, 0)
                      return { depth, branches, dead, exit }
                    }
                    const rows = roots
                      .map((q) => ({ q, st: stateOf(q), ...stat(q) }))
                      // 没出口的排前面：那是要动手的；同档里深的排前
                      .sort((a, b) => Number(a.exit) - Number(b.exit) || b.depth - a.depth)
                    if (rows.length === 0) {
                      return <div className="fm-empty" style={{ marginTop: '6px' }}><span className="fm-empty-ico">🗺</span>还没有问题，地图是空的</div>
                    }
                    return (<>
                      <div style={{ display: 'flex', gap: '8px', fontSize: '10px', opacity: 0.55, padding: '0 6px 4px' }}>
                        <span style={{ flex: '1 1 auto' }}>入口</span>
                        <span style={{ flex: '0 0 34px', textAlign: 'right' }}>深度</span>
                        <span style={{ flex: '0 0 34px', textAlign: 'right' }}>岔路</span>
                        <span style={{ flex: '0 0 46px', textAlign: 'right' }}>死胡同</span>
                        <span style={{ flex: '0 0 40px', textAlign: 'right' }}>出口</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {rows.map((r) => (
                          <div
                            key={r.q.id} role="button" tabIndex={0}
                            onClick={() => { setQaFocus(r.q.id); setQaView('tree') }}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQaFocus(r.q.id); setQaView('tree') } }}
                            title="点一行 → 回到树视图并选中这棵树"
                            style={{
                              display: 'flex', gap: '8px', alignItems: 'center', padding: '5px 6px', borderRadius: '6px', cursor: 'pointer',
                              border: '1px solid var(--background-modifier-border)',
                              background: r.exit ? 'rgba(90,168,140,.10)' : 'transparent',
                            }}
                          >
                            <span style={{ flex: '1 1 auto', minWidth: 0, fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.st === 'dead' ? '🕳' : r.exit ? '🏁' : r.st === 'answered' ? '✅' : '⏳'} {(r.q.title || r.q.content || '未命名').slice(0, 70)}
                            </span>
                            <span style={{ flex: '0 0 34px', textAlign: 'right', fontSize: '11px', opacity: 0.7 }}>{r.depth + 1}</span>
                            <span style={{ flex: '0 0 34px', textAlign: 'right', fontSize: '11px', opacity: 0.7 }}>{r.branches}</span>
                            <span style={{ flex: '0 0 46px', textAlign: 'right', fontSize: '11px', opacity: r.dead > 0 ? 0.9 : 0.4 }}>{r.dead}</span>
                            <span style={{ flex: '0 0 40px', textAlign: 'right', fontSize: '11px', fontWeight: 700, color: r.exit ? '#5aa88c' : 'var(--text-muted)' }}>{r.exit ? '✅' : '—'}</span>
                          </div>
                        ))}
                      </div>
                      <div className="fm-mdash-note" style={{ marginTop: '6px' }}>
                        「出口」= 这棵树有首选答案，且那条答案已经被用过（送进工坊或写进正文）。没有出口的排在最前。
                      </div>
                    </>)
                  })()}
                </div>
              ) : (
              <div style={{ display: 'flex', gap: '10px', marginTop: '10px', flexWrap: 'wrap' }}>
                {/* 左：迷宫树（入口 → 岔路 → 死胡同 / 出口）
                    入口 = 是问题且没被挂在别人下面；岔路 = 一个问题挂多个答案；出口 = 有首选答案。
                    整行点击只负责"选中"，跳原文走行尾 ↗（2026-11-01 修：之前点一下就跳走，右栏白搭）。 */}
                <div style={{ flex: '1 1 240px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {((): React.ReactNode => {
                    const QA_TONE: Record<string, string> = { dead: '#c69036', answered: '#5aa88c', open: '#4a8ab0' }
                    const kidsOf = (id: string) => answersOf(id, activeBlocks as any) as any[]
                    const stateOf = (b: any) => effectiveSolveState(b, kidsOf(b.id).length)
                    // 入口：是问题，且没有被挂在另一个仍然存在的块下面
                    const roots = questionList.filter((q) => !q.parentBlock || !activeBlocks.some((x) => x.id === q.parentBlock))
                    const shown = qaStateFilter === 'active'
                      ? roots.filter((q) => stateOf(q) !== 'dead')
                      : roots.filter((q) => stateOf(q) === qaStateFilter)
                    const isOpen = (id: string, depth: number) => (depth < 4 ? !qaCollapsed.has(id) : qaCollapsed.has(id))
                    const toggleNode = (id: string) => setQaCollapsed((s) => {
                      const n = new Set(s)
                      if (n.has(id)) n.delete(id); else n.add(id)
                      return n
                    })
                    const openNode = (node: any) => {
                      if (node.isQuestion) setQaFocus(node.id)
                      else onNavigate(node.filePath, node.lineNumber, node.id)
                    }
                    // 老数据里若真成过环（checkBind 只防新增），递归渲染会直接把界面卡死
                    const seenNodes = new Set<string>()
                    const renderNode = (node: any, depth: number, isAnswer: boolean): React.ReactNode => {
                      if (seenNodes.has(node.id)) return null
                      seenNodes.add(node.id)
                      const kids = kidsOf(node.id)
                      const st = stateOf(node)
                      const tone = QA_TONE[st] ?? '#4a8ab0'
                      const open = isOpen(node.id, depth)
                      const canExpand = kids.length > 0
                      const mark = isAnswer ? (node.best ? '⭐' : node.branchState === 'branch' ? '↳' : '·') : '❓'
                      return (
                        <div key={node.id}>
                          <div
                            role="button" tabIndex={0} onClick={() => openNode(node)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNode(node) } }}
                            title={node.isQuestion
                              ? `${kids.length} 个答案 · ${st === 'dead' ? '死胡同' : st === 'answered' ? '有答案' : '待答'}　点击选中，右栏看答案`
                              : '点开这段原文'}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '5px', padding: '3px 6px', borderRadius: '6px',
                              cursor: 'pointer', marginLeft: depth * 12,
                              border: '1px solid ' + (qaFocus === node.id ? tone + '99' : 'transparent'),
                              background: qaFocus === node.id ? tone + '18' : 'transparent',
                            }}
                          >
                            <span
                              onClick={(e) => { e.stopPropagation(); if (canExpand) toggleNode(node.id) }}
                              style={{ width: '10px', flex: '0 0 auto', opacity: canExpand ? 0.7 : 0.18, fontSize: '10px', cursor: canExpand ? 'pointer' : 'default' }}
                            >{canExpand ? (open ? '▾' : '▸') : '·'}</span>
                            <span style={{ flex: '0 0 auto', fontSize: '11px', opacity: 0.85 }}>{mark}</span>
                            <span style={{ flex: '1 1 auto', minWidth: 0, fontSize: '12px', fontWeight: node.isQuestion ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {(node.title || node.content || '未命名').slice(0, 80)}
                            </span>
                            {node.isQuestion && (
                              <span style={{ flex: '0 0 auto', fontSize: '10px', color: tone }}>
                                {st === 'dead' ? '🕳' : st === 'answered' ? '✅' : '⏳'}{kids.length > 0 ? ' ' + kids.length : ''}
                              </span>
                            )}
                            {node.isQuestion && node.signpostTo && activeBlocks.some((x) => x.id === node.signpostTo) && (
                              <span
                                role="button"
                                onClick={(e) => { e.stopPropagation(); setQaFocus(node.signpostTo); setQaCollapsed(new Set()) }}
                                title="路标：这块和另一个问题是一回事，点一下跳过去"
                                style={{ flex: '0 0 auto', fontSize: '10px', opacity: 0.7 }}
                              >🔗</span>
                            )}
                            <span
                              role="button"
                              onClick={(e) => { e.stopPropagation(); onNavigate(node.filePath, node.lineNumber, node.id) }}
                              title="去原文"
                              style={{ flex: '0 0 auto', fontSize: '10px', opacity: 0.5 }}
                            >↗</span>
                          </div>
                          {canExpand && open && <div>{kids.map((k) => renderNode(k, depth + 1, true))}</div>}
                        </div>
                      )
                    }
                    return (<>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '4px' }}>
                        {([['active', '进行中'], ['open', '待答'], ['answered', '有答案'], ['dead', '死胡同']] as const).map(([k, t]) => (
                          <span key={k} className={'fm-chip' + (qaStateFilter === k ? ' active' : '')} onClick={() => setQaStateFilter(k)}
                            title={k === 'active' ? '不含死胡同 —— 死胡同留着，但不再占注意力' : undefined}>
                            {t} {k === 'active' ? roots.filter((q) => stateOf(q) !== 'dead').length : roots.filter((q) => stateOf(q) === k).length}
                          </span>
                        ))}
                      </div>
                      {shown.length === 0
                        ? <div style={{ fontSize: '12px', opacity: 0.7, padding: '6px 2px' }}>
                          {qaStateFilter === 'active' ? '还没有进行中的问题。把一张卡标成问题就能开一棵树。' : '这一档没有问题'}
                        </div>
                        : shown.map((q) => renderNode(q, 0, false))}
                      {qaStateFilter === 'dead' && shown.length > 0 && (
                        <div style={{ fontSize: '10px', opacity: 0.55, marginTop: '4px' }}>死胡同不是删除：点卡片右下的「↩ 重开」随时能回到待答</div>
                      )}
                    </>)
                  })()}
                </div>
                {/* 右：选中问题的答案（best 优先） */}
                <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', opacity: 0.65 }}>
                      {qaFocus ? '这个问题的答案（首选在前）' : '左边点一个问题，这里显示它的答案'}
                    </span>
                    {/* 死胡同开关搬到右栏：树行要紧凑，放不下第二次要操作；这里选中问题后就有 */}
                    {qaFocus && (() => {
                      const q = activeBlocks.find((x) => x.id === qaFocus)
                      if (!q) return null
                      const dead = effectiveSolveState(q, answersOf(qaFocus, activeBlocks as any).length) === 'dead'
                      return (
                        <span
                          role="button"
                          onClick={() => void qaDead(qaFocus, !dead)}
                          title={dead ? '重新打开：回到待答' : '标成死胡同：先埋了，不再占注意力（卡不会删）'}
                          style={{ fontSize: '10px', cursor: 'pointer', textDecoration: 'underline', opacity: 0.75 }}
                        >
                          {dead ? '↩ 重开' : '🕳 标成死胡同'}
                        </span>
                      )
                    })()}
                  </div>
                  {/* S3 路标：从这个问题指到另一个问题（"这俩其实是一回事"）。
                      跳转不在同一屏内展开，直接把另一棵树选中并展开全部，省一次找。 */}
                  {qaFocus && (() => {
                    const q = activeBlocks.find((x) => x.id === qaFocus) as any
                    if (!q) return null
                    const target = q.signpostTo ? activeBlocks.find((x) => x.id === q.signpostTo) : null
                    const others = questionList.filter((x) => x.id !== qaFocus)
                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px', fontSize: '11px' }}>
                        <span style={{ opacity: 0.6 }}>🔗 路标</span>
                        {target ? (<>
                          <span
                            role="button"
                            onClick={() => { setQaFocus(target.id); setQaCollapsed(new Set()) }}
                            title="跳到这条路标指向的问题"
                            style={{ cursor: 'pointer', textDecoration: 'underline', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >→ {(target.title || target.content || '未命名').slice(0, 40)}</span>
                          <span role="button" onClick={() => void qaLink(qaFocus, undefined)} title="撤掉这条路标" style={{ cursor: 'pointer', opacity: 0.55 }}>✕</span>
                        </>) : others.length === 0 ? (
                          <span style={{ opacity: 0.5 }}>只有这一个问题，没得挂</span>
                        ) : (
                          <details style={{ display: 'inline-block' }}>
                            <summary style={{ cursor: 'pointer', opacity: 0.7 }}>＋ 挂一个（这个问题和哪个是一回事）</summary>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '4px', maxHeight: '160px', overflowY: 'auto' }}>
                              {others.slice(0, 20).map((o: any) => (
                                <span
                                  key={o.id}
                                  role="button"
                                  onClick={() => void qaLink(qaFocus, o.id)}
                                  title={(o.title || o.content || '').slice(0, 80)}
                                  style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >→ {(o.title || o.content || '未命名').slice(0, 40)}</span>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    )
                  })()}
                  {qaFocus ? (() => {
                    const ans = answersOf(qaFocus, activeBlocks as any)
                    const cands = pastureBlocks.filter((x) => !x.parentBlock && x.id !== qaFocus).slice(0, 8)
                    return (
                      <>
                        {ans.length === 0 && <div style={{ fontSize: '12px', opacity: 0.7, marginBottom: '6px' }}>还没有答案。下面挑一块挂上去就行。</div>}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {ans.map((a: any) => (
                            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid var(--background-modifier-border)', borderRadius: '7px', padding: '4px 6px' }}>
                              <button
                                onClick={() => onNavigate(a.filePath, a.lineNumber, a.id)}
                                title={a.best ? '首选答案' : a.branchState === 'branch' ? '分支答案' : '主线答案'}
                                style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-normal)', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {a.best ? '⭐ ' : a.branchState === 'branch' ? '↳ ' : '· '}
                                {(a.title || a.content || '未命名').slice(0, 60)}
                              </button>
                              {!a.best && (
                                <span role="button" onClick={() => void qaBest(qaFocus, a.id)} title="设为首选答案（同一问题只会有一个）" style={{ fontSize: '10px', cursor: 'pointer', opacity: 0.75, textDecoration: 'underline' }}>首选</span>
                              )}
                              <span
                                role="button"
                                onClick={() => void qaSignpost(a.id, a.signpost)}
                                title={a.signpost ? `路标：${a.signpost}（点一次 +1 回看）· 看过 ${a.signpostViews ?? 0} 次` : '加一句路标：这个问题和哪件事是一回事'}
                                style={{ fontSize: '10px', cursor: 'pointer', opacity: 0.75 }}
                              >
                                🧭{a.signpost ? ` ${a.signpostViews ?? 0}` : ''}
                              </span>
                              <span role="button" onClick={() => void qaUnbind(a.id)} title="解绑：这块还回自由身" style={{ fontSize: '10px', cursor: 'pointer', opacity: 0.6 }}>✕</span>
                            </div>
                          ))}
                        </div>

                        {cands.length > 0 && (
                          <>
                            <div style={{ fontSize: '11px', opacity: 0.6, margin: '10px 0 4px' }}>从良田挑一块当答案（点一下就绑上）</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                              {cands.map((x) => (
                                <button
                                  key={x.id}
                                  onClick={() => void qaBind(qaFocus, x.id)}
                                  title={x.content?.slice(0, 120) || ''}
                                  style={{ textAlign: 'left', padding: '4px 8px', borderRadius: '6px', cursor: 'pointer', border: '1px dashed var(--background-modifier-border)', background: 'transparent', color: 'var(--text-normal)', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >
                                  + {(x.title || x.content || '未命名').slice(0, 50)}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </>
                    )
                  })() : null}
                </div>
              </div>
              )}
            </>)}
          </div>
        </div>
      )}
      {/* 渔场 · 知识关联发现器（桥梁/镜像/回声/钓鱼/鱼缸）—— 第七模块 */}
      {activeTab === 'lake' && (<>
<FisheryPanel
  hideAdvanced={hideAdvanced}
  blocks={blocks}
  fishTankList={fishTankList}
  fishDiscoveries={fishDiscoveries}
  fishMode={fishMode}
  showTank={showTank}
  ignoredDisc={ignoredDisc}
  fishWater={fishWater}
  fishTheme={fishTheme}
  fishCasting={fishCasting}
  fishCatch={fishCatch}
  setShowTank={setShowTank}
  setFishMode={setFishMode}
  setScanNonce={setScanNonce}
  fishClearIgnored={fishClearIgnored}
  fishRemoveTank={fishRemoveTank}
  onNavigate={onNavigate}
  addToWorkshop={addToWorkshop}
  fishToField={fishToField}
  enterPasture={enterPasture}
  fishClearTank={fishClearTank}
  fishBridgeCard={fishBridgeCard}
  fishIgnore={fishIgnore}
  setFishWater={setFishWater}
  fishCast={fishCast}
  fishKeep={fishKeep}
  fishRelease={fishRelease}
  preview={preview}
  setFishTheme={setFishTheme}
/>

      {/* 谷仓 · 归档 + 最近丢弃 */}
<BarnPanel
  insertTag={insertTagAtCursor}
  hideAdvanced={hideAdvanced}
  busy={busy}
  archivedBlocks={archivedBlocks}
  liveDiscarded={liveDiscarded}
  discardedMap={discardedMap}
  dormantBlocks={dormantBlocks}
  dormantTiers={dormantTiers}
  compostLexicon={compostLexicon}
  archiveProcessed={archiveProcessed}
  onNavigate={onNavigate}
  wakeBlock={wakeBlock}
  recoverBlock={recoverBlock}
  rebornBlock={rebornBlock}
  shatterBlock={shatterBlock}
/>
      </>)}
      </div>
    </div>
    </BlockPreviewCtx.Provider>
    </CardLifecycleCtx.Provider>
  )
}
