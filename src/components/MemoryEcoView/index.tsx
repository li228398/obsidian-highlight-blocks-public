import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import { App, Plugin, Notice } from 'obsidian'
import { HighlightBlock, PluginSettings } from '../../types'
import { TIME } from '../../constants'
import { ForestData, GlacierData, FruitStorageData, Fruit, ToolItem, GlobalLitterData, ReviewQuality, ReviewDifficulty, MemoryMeta, TreeNode, DailyReviewLimits, DailyReviewCounts, FrozenLevel, computeOverdueDays, computeStatus, getGrowthStage, getNetReps, nextStageHint, getTreeVitality, isWildBlock, computeRetentionProbability, computeLeafQuality, GROWTH_STAGE_CONFIG } from './types'
import EcoCardRow from './EcoCardRow'
import TodayQueuePanel from './TodayQueuePanel'
import StatsModal from './StatsModal'
import { UPCOMING_WINDOW_DAYS, DECOMPOSE_NUTRIENT_REWARD, resolveGlacierSinkDays, QUALITY_R_THRESHOLDS, FALLBACK_FIRST_INTERVAL_DAYS, localMidnight, OVERDUE_RESCUE_SIZE, OVERDUE_RESCUE_THRESHOLD, GROWTH_NET_REPS } from './constants'
import { groupLitterOverdue } from './utils/litterGroups'
import { daysUntilFreeze } from './utils/freezeCountdown'
import { ProgressBar } from '../gamification/ProgressBar'
import { useForestData } from './hooks/useForestData'
import { useReviewActions, ratingOf } from './hooks/useReviewActions'
import { useLeafUpdateScheduler } from './hooks/useLeafUpdateScheduler'
import { migrateLitterToGlacier } from './hooks/useLeafUpdateScheduler'
import { useGlacierActions } from './hooks/useGlacierActions'
import { TreeDetailDrawer } from './TreeDetailDrawer'
import { FruitStorageZone } from './FruitStorageZone'
import { PermafrostZone } from './PermafrostZone'
import { AchievementsPanel, Achievement } from './AchievementsPanel'
import { RangerLog } from './RangerLog'
import { initAnalyticsStorage, getAnalyticsData, updateMemoryMeta, updateForestData, updateLitterData, updateGlacierData, updateFruitStorageData, setPlugin, forceSave, getDailyReviewCounts, getDailyReviewLimits, setDailyReviewLimits, setEasyDays, getBatchReviewSize, setBatchReviewSize, getCustomStudyPresets, saveCustomStudyPreset, deleteCustomStudyPreset, incrementDailyReviewCount, getReviewLog, unlockAchievement, getNutrients, addNutrientEntry, getNutrientLog, recordQualitySnapshot, deleteMemoryMeta } from '../../core/memory/analyticsStorage'
import { recordDiagnostic } from '../../services/diagnosticService'
import { useSearchFilter } from '../../hooks/useSearchFilter'
import { SearchBar } from '../SearchBar'
import { FilterPanel } from '../FilterPanel'
import { ConceptTip } from '../ConceptTip'
import { forestMetaphors } from '../MetaphorDict'

import { InlineReviewModal } from './InlineReviewModal'
import { BatchReviewModal, CustomReviewFilter, getBlockDir } from './BatchReviewModal'
import { TodaySection } from './TodaySection'
import { CollapsibleGroup } from './CollapsibleGroup'
import { MetaphorModal } from '../ConceptTip'
import { injectEcoStyles } from './injectEcoStyles'
import { setFsrsConfig } from '../../core/memory/fsrsConfig'
import { ExploreModal } from './ExploreModal'
import { pickExploreSeed, EXPLORE_SEEDS, ExploreMode, calcReviewStreak } from './utils/explore'
import { toLocalDateStr } from '../../utils/date'
import { adviseNewLeaf, adviseLitter, adviseOverall } from './utils/ecoAdvisor'
import { buildTodayQueue, formatQuotaText, TodayQueueOrder } from './utils/reviewQueue'
import { formatRoundNote } from './utils/reviewProgress'
import { buildReviewSnapshot, canUndo, planUndo, undoButtonText, undoResultText, type ReviewUndoSnapshot } from './utils/reviewUndo'
import { saveSettings } from '../../core/storage'
import { CustomStudyPanel } from './panels/CustomStudyPanel'
import { ResourceControlPanel } from './panels/ResourceControlPanel'
import { EcoStatusStrip } from './EcoStatusStrip'


// 补齐缺失的模块样式（幂等，运行时注入，不触达易碎的大 styles.css）
// injectEcoStyles() // 移到 useEffect 中调用，确保在组件挂载后再注入样式

export { setPlugin, forceSave }

/**
 * 成长轴排名（用于里程碑庆祝：仅正向跃迁触发）。
 *
 * 原先身份与成长挤在一张表里：`{ tundra: 0, bud: 0, leaf: 1, flower: 2, fruit: 3 }`。
 * `tundra` 是「刚解冻、复习一次就归位」的中转**身份**，不是成长阶段；把它排进成长轴后，
 * 「解冻 → 长叶」会被判成"升了一级"，于是**每张刚解冻的卡都在放成长庆祝** —— 里程碑就不值钱了。
 *
 * 现在只有成长轴有排名（含嫩芽第 0 级，`bud → leaf` 仍照常庆祝）；
 * 身份传进来一律没有排名，也就不庆祝 —— 解冻不是成长。
 */
const GROWTH_RANK: Record<string, number> = { bud: 0, leaf: 1, flower: 2, fruit: 3 }
function isStageAdvance(oldState: string, newState: string): boolean {
  const o = GROWTH_RANK[oldState]
  const n = GROWTH_RANK[newState]
  return typeof o === 'number' && typeof n === 'number' && n > o
}

// 自定义复习（Custom Study）面板：按标签 / 文件夹集中复习，或提前复习 N 天内到期

// 每日新卡 / 复习上限（#4）设置面板：两个滑块（0 = 不限），并展示当日已用/上限。

// 养分管理卡片：展示余额 + 获取/消耗途径，让"养分"这一循环货币可被理解与管理。

interface Props {
  app: App
  /**
   * 插件实例。组件只读 `settings`（见下方 pluginSettings）并把原对象交给 saveSettings，
   * 不需要 manifest/onload 等 Plugin 成员 —— 视图壳传的是 IHighlightBlocksPlugin（结构化子集），
   * 因此这里不写成 obsidian 的 `Plugin`。
   */
  plugin: any
  blocks: HighlightBlock[]
  onNavigate?: (filePath: string, lineNumber: number, blockId?: string) => void
}

type GrowthMeta = NonNullable<Parameters<typeof getGrowthStage>[0]>

/**
 * 卡片第三行「强度」文案（2026-10-20 精简第 2 步）：
 * 成长阶段 + 净历练次数 + 距下一阶段。用户要看的就是这个 —— 花果是靠复习次数堆起来的，
 * 净历练 = 复习次数 − 遗忘次数，**只涨不降**是设计意图，不要改成会掉档的算法。
 */
function growthStrengthText(meta: GrowthMeta | undefined): string {
  const m = (meta ?? {}) as GrowthMeta
  const stage = getGrowthStage(m)
  const net = getNetReps(m)
  const cfg = GROWTH_STAGE_CONFIG[stage]
  const hint = nextStageHint(net)
  const tail = hint.next ? ` · 还差 ${hint.needReviews} 次${GROWTH_STAGE_CONFIG[hint.next].label}` : ' · 已成型'
  return `${cfg.icon} ${cfg.label} · 培育 ${net} 次${tail}`
}

const DEFAULT_FOREST_DATA: ForestData = {
  trees: [],
  health: 0,
  totalBlocks: 0,
  fruitCount: 0,
  litterCount: 0
}

const DEFAULT_GLACIER_DATA: GlacierData = {
  frozenBlocks: [],
  shallow: [],         // 浅层冰叶（30-60天）
  mid: [],             // 中层冰叶（60-120天）
  deep: [],            // 深层冰叶（120-180天）
  bottom: [],          // 底层冰叶（>180天 · 永冻）
  monuments: [],
  alarmLevel: 'normal'
}

const BUILTIN_TOOLS: ToolItem[] = [
  { id: 'tool-feynman', name: '费曼技巧', description: '用最简单的语言向“外行”解释一个概念；讲不通的地方就是理解薄弱点，回去重学。', usageCount: 0 },
  { id: 'tool-spaced', name: '间隔重复', description: '按遗忘曲线安排复习：刚学时密、熟练后疏，用最少次数换最长记忆。', usageCount: 0 },
  { id: 'tool-pyramid', name: '金字塔原理', description: '结论先行，以上统下；任一层的思想都是其下一层思想的概括。', usageCount: 0 },
  { id: 'tool-first-principles', name: '第一性原理', description: '把问题拆到最基础的真理，再从零推导，不被类比和“向来如此”束缚。', usageCount: 0 },
  { id: 'tool-memory-palace', name: '记忆宫殿', description: '把要记的内容挂到熟悉空间的固定位置上，靠“走一遍”顺序提取。', usageCount: 0 },
  { id: 'tool-cornell', name: '康奈尔笔记', description: '一页分三区：线索 / 笔记 / 总结；复习时遮住笔记，只看线索回忆。', usageCount: 0 },
  { id: 'tool-zettel', name: '卡片盒(Zettelkasten)', description: '每张卡片只写一个想法，用链接连成网络；新笔记从旧笔记的关联里长出来。', usageCount: 0 },
  { id: 'tool-pareto', name: '帕累托(80/20)', description: '20% 的关键输入往往决定 80% 的结果；优先拿下那 20%。', usageCount: 0 },
]

const DEFAULT_FRUIT_STORAGE_DATA: FruitStorageData = {
  fruits: [],
  tools: [],
  totalCount: 0,
  forestFruits: 0,
  glacierFruits: 0,
  manualFruits: 0,
  reviewFruits: 0
}

const DEFAULT_LITTER_DATA: GlobalLitterData = {
  overdue: [],
  today: [],
  upcoming: [],
  totalCount: 0
}

/**
 * §14.2 ① 森林瘦身：默认收起的区块。
 * 只收「不急着动手」的（果仓），首屏留给"该复习的"；用户点标题即可展开，选择写回设置——
 * 也就是红线要求的"设置里能开回来的才允许默认关"。
 * 注：新叶堆/松动枝已合并成一块（§14.2 ②），灌木丛已收缩成一行摘要，冻土本身有逐层折叠，
 * 都不需要再包一层折叠（多一次点击反而挡住「救援」入口）。
 */
const DEFAULT_FOREST_COLLAPSED: Record<string, boolean> = { fruit: true }

/*
 * 逾期徽标的三档配色已内联进落叶堆的 badge（见 EcoCardRow 的 badgeTone）：
 * 逾期 > 冻结线 = 红、≥8 天 = 橙、更短 = 淡黄。原先这里按天数放大字号，
 * 三行卡片行统一字号后不再需要 —— 尺寸交给 CSS，颜色仍在数据侧决定。
 */

export const MemoryEcoView: React.FC<Props> = ({ app, plugin, blocks }) => {
  const [analyticsLoaded, setAnalyticsLoaded] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [memoryMeta, setMemoryMeta] = useState<Record<string, MemoryMeta>>({})
  const [forestData, setForestData] = useState<ForestData>(DEFAULT_FOREST_DATA)
  const [glacierData, setGlacierData] = useState<GlacierData>(DEFAULT_GLACIER_DATA)
  const [fruitStorageData, setFruitStorageData] = useState<FruitStorageData>(DEFAULT_FRUIT_STORAGE_DATA)
  const [litterData, setLitterData] = useState<GlobalLitterData>(DEFAULT_LITTER_DATA)
  const [reviewingBlock, setReviewingBlock] = useState<HighlightBlock | null>(null)
  const [postponeCounts, setPostponeCounts] = useState<Record<string, number>>({})
  const [selectedTree, setSelectedTree] = useState<TreeNode | null>(null)
  const [nutrients, setNutrients] = useState(() => getNutrients())
  const [nutrientLog, setNutrientLog] = useState(() => getNutrientLog())
  const [showAchievements, setShowAchievements] = useState(false)
  const [showMetaphorModal, setShowMetaphorModal] = useState(false)
  const [showBatchReview, setShowBatchReview] = useState(false)
  /** 本次会话的强制张数（null = 跟随「批量数量」设置）；「先救 5 张」用它覆盖 */
  const [reviewSessionLimit, setReviewSessionLimit] = useState<number | null>(null)
  /** 本次批量会话里的成长增量，给完成页做「成长结算」 */
  const [sessionGrowth, setSessionGrowth] = useState({ blooms: 0, fruits: 0 })
  // 「均衡负载 balanced」「质量复习 quality」曾在这张表里，但**从来没有 UI 入口**设置过它们
  // （openReview 实际只被 emergency / tagBridge / newLeaf 三处调用）—— 已从类型里删掉，
  // 将来真要做「均衡负载」时再加回来，并同时补 modeLabelMap 与队列筛选实现。
  // `tree` = 「按主题复习」入口（方案 §七增强项：Anki 的 deck 切换，数据里已有 attachedTreeId，零成本补入口）。
  const [batchReviewMode, setBatchReviewMode] = useState<'today' | 'batch' | 'random' | 'newLeaf' | 'litter' | 'upcoming' | 'emergency' | 'tagBridge' | 'tree'>('today')
  /** §14.3：主队列顺序。「今天的复习」= default（紧急度梯子）；「抢救逾期」= overdueFirst */
  const [todayOrder, setTodayOrder] = useState<TodayQueueOrder>('default')
  /** 今日队列面板展开状态（第 4 步：队列可勾选并送进批量复习） */
  const [showTodayQueue, setShowTodayQueue] = useState(false)
  /** 搜索框默认收起，只留右上角一个 🔍（第 4 步） */
  const [showSearch, setShowSearch] = useState(false)
  /** 统计详情弹窗（第 6 步：挽救回来的卡 + 最近复习流水） */
  const [showStats, setShowStats] = useState(false)
  /** §14.3：9 种模式收进「更多」，默认不占首屏 */
  // showMoreModes 已随「更多 ▾」按钮下线（第 3 步：模式全部摊开）
  // 智能队列（极限抢修/均衡负载/标签桥）的强制复习列表：提供时覆盖 BatchReviewModal 的队列构建
  const [priorityIds, setPriorityIds] = useState<string[]>([])
  // 「按主题复习」入口：展开主题选择 + 选中的主题名（进批量屏后显示在标题上）
  const [showTreePicker, setShowTreePicker] = useState(false)
  const [treeReviewName, setTreeReviewName] = useState('')

  /**
   * 所有主题树名（与 `getTreeBlocks` 同口径：`attachedTreeId` 优先，回退 `block.theme`，排除 `wild`）。
   * 没有主题树时「按主题复习」给出空态提示而不是默默点了没反应。
   */
  const treeNames = useMemo(() => {
    const s = new Set<string>()
    for (const b of blocks) {
      const t = memoryMeta[b.id]?.attachedTreeId || b.theme
      if (t && t !== 'wild') s.add(t)
    }
    return [...s].sort((a, b) => a.localeCompare(b, 'zh'))
  }, [blocks, memoryMeta])
  // Phase 4：均衡排程预览计划（用户确认后才写回 nextReview）
  // 均衡排程预览状态已随该功能下线（第 3 步）
  /**
   * 设置的安全视图：`plugin` 的类型是 obsidian 的 `Plugin`（本身没有 settings 字段），
   * 直接写 `plugin.settings.x` 会报 TS2339/TS18046。这里收成一个显式类型，避免每处都 cast。
   */
  const pluginSettings = (plugin as unknown as { settings?: PluginSettings }).settings
  /**
   * 冻土四层阈值：从设置解析（设置页「检索与复习 → 记忆森林 · 冻土节奏」），默认 30/60/120/180。
   * 徽标分档、冻结倒计时、自动沉层三处**必须用同一份**，否则会出现"徽标说快冻结了、倒计时说还有几天"。
   */
  const glacierSink = useMemo(
    () => resolveGlacierSinkDays(pluginSettings?.glacierSink),
    [pluginSettings?.glacierSink],
  )
  /** §14.2 ①：哪些区块被收起（点标题切换，选择存设置，下次打开保持一致） */
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(
    () => { return { ...DEFAULT_FOREST_COLLAPSED, ...(pluginSettings?.forestCollapsed || {}) } },
  )
  /**
   * 折叠状态落盘。
   *
   * 原来是在 `setCollapsedSections` 的 **updater 里**写设置并 `saveSettings` ——
   * updater 必须是纯函数：React 在 StrictMode 下会调两次、在并发模式下调用时机也不确定，
   * 在里面落盘等于把副作用挂在"可能跑两次、可能晚于这次点击"的位置上。
   * 改成「状态变了 → effect 落盘」是标准做法（副作用跟着状态走，不跟着事件走）。
   */
  useEffect(() => {
    if (!pluginSettings) return
    pluginSettings.forestCollapsed = collapsedSections
    // 存不上也不挡交互（设置只是记忆偏好）
    void saveSettings(plugin as any, pluginSettings).catch(() => { /* ignore */ })
  }, [collapsedSections, pluginSettings, plugin])
  /**
   * §14.3：主队列张数（入口按钮上的数字）。与进弹窗后真正的队列**共用同一个纯函数**，
   * 所以按钮上写「今天该复习 N 张」和点进去看到的张数不会对不上。
   */
  // 第 4 步：队列不再只取 length —— 整个条目列表都留着，供「今日队列」面板展开勾选。
  // 带上 todayOrder 让排序策略（默认 / 逾期优先）也能反映到面板里。
  const todayQueue = useMemo(
    () => buildTodayQueue(blocks, memoryMeta, { sinkShallow: glacierSink.shallow, order: todayOrder }),
    [blocks, memoryMeta, glacierSink.shallow, todayOrder],
  )
  const todayQueueCount = todayQueue.length
  /**
   * §14.3：三个主入口的统一开门动作。
   * 一并清掉 `priorityIds` —— 它是「极限抢修/均衡负载/标签桥」的强制列表，留着会被下一种模式误用
   * （旧行为下"用完抢修再点批量复习"，队列仍是抢修那几张）。
   */
  const openReview = useCallback((mode: typeof batchReviewMode, order: TodayQueueOrder = 'default', sessionLimit: number | null = null) => {
    setCustomFilter(null)
    setPriorityIds([])
    setTodayOrder(order)
    setReviewSessionLimit(sessionLimit)
    setSessionGrowth({ blooms: 0, fruits: 0 })
    setBatchReviewMode(mode)
    setShowBatchReview(true)
  }, [])
  /** §14.2 ③：分区建议条默认收进「总建议 → 明细」 */
  const [showDetailAdvice, setShowDetailAdvice] = useState(false)
  const toggleSection = useCallback((key: string) => {
    // updater 保持纯函数（落盘交给上面的 effect）
    setCollapsedSections(prev => ({ ...prev, [key]: !prev[key] }))
  }, [])
  // 2026-10-20 精简第 3 步：均衡排程（applyRebalance / rebalancePreview）已随瞭望台一起下线。
  // 它会成批改写全库 nextReview，属高风险低频操作；需要的话用户仍可逐卡「推迟复习」。
  // 自定义复习（Custom Study）：按标签/文件夹集中复习 + 提前复习
  const [showCustomStudy, setShowCustomStudy] = useState(false)
  const [customFilter, setCustomFilter] = useState<CustomReviewFilter | null>(null)
  const [customTags, setCustomTags] = useState<string[]>([])
  const [customFolder, setCustomFolder] = useState<string>('')
  const [customUpcomingDays, setCustomUpcomingDays] = useState<number>(0)
  const [customFavorite, setCustomFavorite] = useState<boolean>(true)   // 默认仅收藏（未设条件时=全部收藏块）
  const [customPresets, setCustomPresets] = useState<ReturnType<typeof getCustomStudyPresets>>(() => getCustomStudyPresets())
  const [presetName, setPresetName] = useState<string>('')
  // 每日上限（#4）：设置面板开关
  const [showDailyLimit, setShowDailyLimit] = useState(false)
  // 值要读（森林气温依赖它重算），不只是当计数器用
  const [dailyTick, setDailyTick] = useState(0)
  /**
   * 首屏「本次要复习」的真实张数（2026-11-05 拍板后口径）。
   *
   * 旧口径先后有两处坑：① 新卡在 today 里已有一份又被加一次；② 主会话被 batchReviewSize 悄悄封顶。
   * 现在「今天的复习」**默认做完全部队列**（像 Anki 的 Due），只有每日上限能再削。
   * 这里复刻 BatchReviewModal 的 take（0=全部）与 applyDailyLimit 的配额口径，保证「看到的 = 会复习的」。
   */
  const todaySession = useMemo(() => {
    const queueCount = todayQueue.length
    const counts = getDailyReviewCounts()
    const limits = getDailyReviewLimits()
    const newQuota = limits.newLimit > 0 ? Math.max(0, limits.newLimit - counts.newCount) : Infinity
    const reviewQuota = limits.reviewLimit > 0 ? Math.max(0, limits.reviewLimit - counts.reviewCount) : Infinity
    let newInQueue = 0
    for (const e of todayQueue) {
      if ((memoryMeta[e.blockId]?.reviewCount ?? 0) === 0) newInQueue++
    }
    const count = Math.min(newInQueue, newQuota) + Math.min(queueCount - newInQueue, reviewQuota)
    return { queueCount, count }
  }, [todayQueue, memoryMeta, dailyTick])
  /** 今日已评张数（新卡 + 复习）。单卡复习屏那行「今日已评 N · 队列还剩 M」用它 —— 与首屏配额同一口径。 */
  const todayRatedCount = useMemo(() => {
    const counts = getDailyReviewCounts()
    return (counts?.newCount ?? 0) + (counts?.reviewCount ?? 0)
  }, [dailyTick])
  // 🧭 探索模式（补强好奇心）：种子选择弹窗 + 探索队列（不占每日配额）
  const [showExplorePicker, setShowExplorePicker] = useState(false)
  const [exploreMode, setExploreMode] = useState<ExploreMode>('rediscover')
  const [exploreQueue, setExploreQueue] = useState<string[]>([])
  const [exploreIndex, setExploreIndex] = useState(0)
  
  useEffect(() => {
    injectEcoStyles()
  }, [])

  const {
    options,
    updateOption,
    search,
    searchText,
    setSearchText,
    searchHistory,
    clearHistory,
    filteredBlocks,
    showFilterPanel,
    setShowFilterPanel,
    isFilterActive,
    availableThemes,
    availableTags
  } = useSearchFilter(blocks)
  const [achievements, setAchievements] = useState<Achievement[]>([
    { id: 'first_review', name: '初次浇灌', description: '完成第一次卡片复习', icon: '🌱', unlocked: false, progress: 0, target: 1, category: 'forest' },
    { id: 'daily_streak_7', name: '连续一周', description: '连续7天进行复习', icon: '🔥', unlocked: false, progress: 0, target: 7, category: 'forest' },
    { id: 'master_10', name: '知识园丁', description: '掌握10个卡片', icon: '🌟', unlocked: false, progress: 0, target: 10, category: 'forest' },
    { id: 'harvest_5', name: '果实丰收', description: '收获5个果实', icon: '🍎', unlocked: false, progress: 0, target: 5, category: 'forest' },
    { id: 'freeze_10', name: '冰封记忆', description: '封存10个卡片到冻土层', icon: '❄️', unlocked: false, progress: 0, target: 10, category: 'glacier' },
    { id: 'thaw_3', name: '破冰者', description: '解冻3个冻结的卡片', icon: '💧', unlocked: false, progress: 0, target: 3, category: 'glacier' },
    { id: 'permanent_1', name: '永久冰封', description: '拥有第一个永久冰化的卡片', icon: '🧊', unlocked: false, progress: 0, target: 1, category: 'glacier' },
    { id: 'decompose_5', name: '养分循环', description: '分解5个落叶获得养分', icon: '🫧', unlocked: false, progress: 0, target: 5, category: 'swamp' },
    { id: 'volcano_erupt', name: '知识爆发', description: '一次性复习10个卡片', icon: '🌋', unlocked: false, progress: 0, target: 10, category: 'volcano' },
    { id: 'complete_set', name: '主题专家', description: '完成一个主题下所有卡片的复习', icon: '🏆', unlocked: false, progress: 0, target: 1, category: 'explorer' },
    { id: 'discover_wild', name: '荒野探索', description: '复习野生灌木丛中的卡片', icon: '🪴', unlocked: false, progress: 0, target: 1, category: 'explorer' },
    { id: 'tree_planter', name: '种树达人', description: '播种5棵主题树', icon: '🌳', unlocked: false, progress: 0, target: 5, category: 'explorer' },
    { id: 'rediscover_fruit', name: '故地重游', description: '通过探索模式重温果实3次', icon: '🍎', unlocked: false, progress: 0, target: 3, category: 'explorer' },
    { id: 'serendipity_link', name: '奇妙联结', description: '发现3组跨主题的知识联结', icon: '🔗', unlocked: false, progress: 0, target: 3, category: 'explorer' },
  ])

  // 成就状态镜像，供 updateAchievement 同步读最新值并触发持久化
  const achievementsRef = useRef<Achievement[]>(achievements)
  achievementsRef.current = achievements

  // 成长里程碑检测所需镜像：旧 meta / blocks，以及"刚复习过"的卡片集合
  const memoryMetaRef = useRef(memoryMeta); memoryMetaRef.current = memoryMeta
  const blocksRef = useRef(blocks); blocksRef.current = blocks
  const recentlyReviewedRef = useRef<Set<string>>(new Set())
  // 撤销评分（2026-11-16）：只留**最近一张**的快照；ref 供快捷键/回调同步读，state 供按钮显隐
  const undoSnapRef = useRef<ReviewUndoSnapshot | null>(null)
  const [undoSnap, setUndoSnap] = React.useState<ReviewUndoSnapshot | null>(null)
  // 点击复习入口时，把"记忆森林·卡片复习"卡片滚动到视口顶部（#2 自动滚动到上边）
  const reviewCardRef = useRef<HTMLDivElement>(null)
  const scrollReviewCardToTop = () => reviewCardRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  /** 外部打开「我的森林」组的信号：今天页的「去采摘 ›」靠它跨区块跳转 */
  const [forestOpenSignal, setForestOpenSignal] = React.useState(0)

  /**
   * 复习**前**拍快照（撤销用）。必须在 `performReview` 之前调用 —— 之后再取就是新曲线了。
   * 返回值先不落库：`autoHarvested` 要等复习完成才知道，由 commitUndoSnapshot 补齐后再存。
   */
  const captureUndoSnapshot = useCallback((blockId: string, quality: ReviewQuality): ReviewUndoSnapshot => {
    const prev = memoryMetaRef.current[blockId]
    const title = blocksRef.current.find(b => b.id === blockId)?.title
    return buildReviewSnapshot(blockId, prev, ratingOf(quality), title, Date.now())
  }, [])

  /** 复习后补 `autoHarvested` 并把它设为"可撤销的那一次"（覆盖上一次） */
  const commitUndoSnapshot = useCallback((snap: ReviewUndoSnapshot) => {
    const before = snap.prevMeta
    const after = memoryMetaRef.current[snap.blockId]
    // 复习前不是果实、复习后是 → performReview 的 onMaturedToFruit 已经把卡自动入库
    snap.autoHarvested = getGrowthStage(after ?? {}) === 'fruit' && getGrowthStage(before ?? {}) !== 'fruit'
    undoSnapRef.current = snap
    setUndoSnap(snap)
  }, [])

  const updateAchievement = useCallback((id: string, increment = 1) => {
    const prev = achievementsRef.current
    const target = prev.find(a => a.id === id)
    if (!target) return

    const newProgress = Math.min(target.target, target.progress + increment)
    const shouldUnlock = !target.unlocked && newProgress >= target.target

    const next = prev.map(a => a.id === id ? {
      ...a,
      progress: newProgress,
      unlocked: shouldUnlock || a.unlocked,
      unlockedAt: shouldUnlock ? Date.now() : a.unlockedAt
    } : a)

    achievementsRef.current = next
    setAchievements(next)
    if (shouldUnlock) unlockAchievement(id)   // 持久化解锁（重开视图不丢失）
  }, [])

  // 挂载且分析数据加载后，从存储恢复已解锁的成就（之前硬编码 state 会重置，此 effect 仅跑一次）
  const achievementsLoadedRef = useRef(false)
  useEffect(() => {
    if (!analyticsLoaded || achievementsLoadedRef.current) return
    achievementsLoadedRef.current = true
    const stored = getAnalyticsData().achievements
    if (!stored || Object.keys(stored).length === 0) return
    setAchievements(prev => prev.map(a => {
      const s = stored[a.id]
      if (s?.unlocked) return { ...a, unlocked: true, progress: a.target, unlockedAt: s.unlockedAt ?? a.unlockedAt }
      return a
    }))
  }, [analyticsLoaded])

  // 🔥 真实连续复习天数：基于复习事件日志（修复原先硬编码"7天"的 bug）
  const reviewStreak = useMemo(
    () => calcReviewStreak(getReviewLog()),
    [memoryMeta, achievements, analyticsLoaded]
  )

  // 同步"连续一周"成就进度与真实连续天数一致（取代原先每次复习 +1 的粗略逻辑）
  useEffect(() => {
    setAchievements(prev => prev.map(a => {
      if (a.id !== 'daily_streak_7') return a
      const prog = Math.min(a.target, reviewStreak)
      const unlocked = reviewStreak >= a.target
      if (a.progress === prog && a.unlocked === unlocked) return a
      const newlyUnlocked = unlocked && !a.unlocked
      if (newlyUnlocked) unlockAchievement('daily_streak_7')
      return {
        ...a,
        progress: prog,
        unlocked: unlocked || a.unlocked,
        unlockedAt: (unlocked && !a.unlocked) ? Date.now() : a.unlockedAt
      }
    }))
  }, [reviewStreak])

  const [emotionFeedback, setEmotionFeedback] = useState<{
    show: boolean
    type: 'success' | 'achievement' | 'encouragement' | 'warning'
    message: string
    emoji: string
  } | null>(null)

  const [dayKey, setDayKey] = useState(() => new Date().toDateString())
  useEffect(() => {
    const id = setInterval(() => {
      const d = new Date().toDateString()
      setDayKey(prev => (prev === d ? prev : d))
    }, 60 * 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const loadAnalytics = async () => {
      try {
        await initAnalyticsStorage(app)
        setFsrsConfig({ requestRetention: pluginSettings?.fsrsRequestRetention, weights: pluginSettings?.fsrsWeights })
        const data = getAnalyticsData()
        setMemoryMeta(data.memoryMeta || {})
        setForestData(data.forestData || DEFAULT_FOREST_DATA)
        setGlacierData(data.glacierData || DEFAULT_GLACIER_DATA)
        setLitterData(data.litterData || DEFAULT_LITTER_DATA)
        // 从持久化存储加载果仓数据
        const fsData = (data as any).fruitStorageData
        if (fsData) {
          // 工具库为空时注入内置思维模型库（首次/被清空后），让“使用”功能可用、界面不空。
          // 用户使用会累加 usageCount 并随 fruitStorageData 持久化；非空则保留用户的工具。
          if (!Array.isArray(fsData.tools) || fsData.tools.length === 0) {
            fsData.tools = BUILTIN_TOOLS.map(t => ({ ...t }))
          }
          setFruitStorageData(fsData)
        }
        setAnalyticsLoaded(true)
      } catch (error) {
        console.error('Failed to load analytics:', error)
      } finally {
        setIsLoading(false)
      }
    }
    const timer = setTimeout(loadAnalytics, 100)
    return () => clearTimeout(timer)
  }, [app])

  const { forestData: computedForestData } = useForestData(blocks, memoryMeta, dayKey)

  useEffect(() => {
    if (analyticsLoaded) {
      setForestData(computedForestData)
      updateForestData(computedForestData)
    }
  }, [computedForestData, analyticsLoaded])

  // 果仓数据变更时自动持久化
  useEffect(() => {
    if (analyticsLoaded) {
      updateFruitStorageData(fruitStorageData)
    }
  }, [fruitStorageData, analyticsLoaded])

  // 性能优化(2026-07-25)：落叶堆/质量快照签名缓存。memoryMeta 每次复习变化都触发本 effect，
  // 但重建结果往往与上次相同；签名一致则跳过 setState 与写盘，砍掉无效的下游重渲染与磁盘写。
  const litterSigRef = useRef<string>('')
  const litterBlocksRef = useRef<HighlightBlock[] | null>(null)
  const qualitySnapSigRef = useRef<string>('')

  useEffect(() => {
    if (analyticsLoaded && blocks.length > 0) {
      const today = new Date()
      const todayStr = toLocalDateStr(today.getTime())
      const todayMid = localMidnight(today.getTime())
      
      const newLitterData: GlobalLitterData = {
        overdue: [],
        today: [],
        upcoming: [],
        totalCount: 0
      }

      blocks.forEach(block => {
        const meta = memoryMeta[block.id]

        // 苔原卡（冻土解冻中间态）不进入落叶堆/今日队列，仅由冻土区「苔原」区域复习
        if (meta?.tundraPending) return

        // 学习中卡（Learning/Relearning）：到期则优先纳入复习，且不受"今天已复习"隐藏
        if (meta?.learningKind && meta.learningDueAt && meta.learningDueAt <= Date.now()) {
          newLitterData.overdue.push({
            blockId: block.id,
            block,
            strength: Math.max(0.1, meta.fsrsStability ?? 0.5),
            status: 'overdue',
            daysOverdue: 0,
            fallenAt: meta.learningDueAt,
            isLearning: true,
          })
          return
        }

        // ① 今天已复习过的卡片暂时隐藏（类似 todo 勾掉），学习中卡同样适用：
        // 学习步骤按"≥1 天"排程，当日不再重现，避免刚复习完又出现在"即将逾期"。
        if (meta?.lastReview) {
          const lastReviewDate = toLocalDateStr(meta.lastReview)
          if (lastReviewDate === todayStr) {
            return
          }
        }
        
        const isNew = !meta || (meta.reviewCount || 0) === 0
        let nextReviewDate: Date
        let reviewCount: number

        if (isNew || !meta.nextReview || meta.nextReview === 0 || meta.nextReview <= block.createdAt) {
          nextReviewDate = new Date(block.createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY)
          reviewCount = 0
        } else {
          nextReviewDate = new Date(meta.nextReview)
          reviewCount = meta.reviewCount || 0
        }

        const nextReviewStr = toLocalDateStr(nextReviewDate.getTime())
        const daysDiff = Math.floor((localMidnight(nextReviewDate.getTime()) - todayMid) / TIME.MS_PER_DAY)
        // B4：留存概率偏低的卡提前进入「即将逾期」，窗口 3→7 天，强化间隔重复优先复习
        // 窗口值走 constants（单一来源，别再在这里写魔法数）
        // §v3 质量档退役：不再经「优质/良好/普通」分档，直接比 R(t) 阈值（阈值本身仍是单一来源）
        const rNow = meta ? computeRetentionProbability(meta, Date.now()) : -1
        const upcomingWindow = (rNow >= 0 && rNow < QUALITY_R_THRESHOLDS.good)
          ? UPCOMING_WINDOW_DAYS.normal
          : UPCOMING_WINDOW_DAYS.other
        // 逾期天数走**唯一实现** computeOverdueDays（原先这里自己按日期差算一遍，
        // 与叶子状态的口径一旦漂移，堆里分组就会和叶子显示互相矛盾）
        const overdueDays = computeOverdueDays(meta ?? {}, block.createdAt)

        if (isNew) {
          // 从未复习过的新卡：归入「新叶堆/今日待复习」，不计入逾期。
          // （未排程的卡显示"逾期 N 天"是误导，其时间也不会随复习而变化）
          newLitterData.today.push({
            blockId: block.id,
            block,
            strength: 0.5,
            status: 'new'
          })
        } else if (overdueDays > 0) {
          newLitterData.overdue.push({
            blockId: block.id,
            block,
            strength: Math.max(0.1, reviewCount > 0 ? Math.min(1, 0.3 + 0.2 * reviewCount) * Math.exp(daysDiff / 30) : 0.5),
            status: 'overdue',
            daysOverdue: overdueDays,
            fallenAt: meta?.nextReview || meta?.fallenAt || meta?.lastReview || block.createdAt,
            isTundra: meta?.tundraPending === true
          })
        } else if (nextReviewStr === todayStr) {
          newLitterData.today.push({
            blockId: block.id,
            block,
            strength: Math.max(0.1, reviewCount > 0 ? Math.min(1, 0.3 + 0.2 * reviewCount) : 0.5),
            status: 'today'
          })
        } else if (daysDiff <= upcomingWindow) {
          // ② upcoming 收容窗口内的待复习项（普通质量卡窗口放宽到 7 天，见 B4）
          newLitterData.upcoming.push({
            blockId: block.id,
            block,
            strength: Math.max(0.1, reviewCount > 0 ? Math.min(1, 0.3 + 0.2 * reviewCount) * Math.exp(-daysDiff / 30) : 0.5),
            status: 'upcoming',
            lowQuality: rNow >= 0 && rNow < QUALITY_R_THRESHOLDS.good
          })
        }
        // else: nextReview > 3 天的不进入待复习列表
      })
      
      // ③ 排序：逾期按天数降序（最逾期最先），今日按复习次数升序（未复习优先），即将到期按时间升序
      newLitterData.overdue.sort((a, b) => (b.daysOverdue || 0) - (a.daysOverdue || 0))
      newLitterData.today.sort((a, b) => {
        const metaA = memoryMeta[a.blockId]
        const metaB = memoryMeta[b.blockId]
        const countA = metaA?.reviewCount || 0
        const countB = metaB?.reviewCount || 0
        if (countA !== countB) return countA - countB  // 复习次数少的优先
        // 次数相同时，按 lastReview 从旧到新
        return (metaA?.lastReview || 0) - (metaB?.lastReview || 0)
      })
      newLitterData.upcoming.sort((a, b) => {
        const metaA = memoryMeta[a.blockId]
        const metaB = memoryMeta[b.blockId]
        if (!metaA?.nextReview || !metaB?.nextReview) return 0
        return metaA.nextReview - metaB.nextReview       // 越快到期的越靠前
      })

      newLitterData.totalCount = newLitterData.overdue.length + newLitterData.today.length + newLitterData.upcoming.length
      // 落叶自动沉入冻土：逾期且掉落满 shallow 天的卡从落叶堆移除并归入对应冻土层
      // （阈值来自设置，见 glacierSink；幂等，按 blockId 去重，避免每次重建落叶堆时重复入冻土）
      const migrated = migrateLitterToGlacier(newLitterData, getAnalyticsData().glacierData, glacierSink)
      if (migrated.movedCount > 0) {
        handleUpdateGlacierData(migrated.newGlacierData)
      }
      // 签名：落叶堆构成（id+状态+逾期天数）不变且 blocks 引用未变 → 跳过 set/写盘
      const litterSig = [
        migrated.newLitterData.overdue.map(i => `${i.blockId}:${i.daysOverdue || 0}`).join(','),
        migrated.newLitterData.today.map(i => `${i.blockId}:${i.status}`).join(','),
        migrated.newLitterData.upcoming.map(i => i.blockId).join(','),
      ].join('|')
      if (litterBlocksRef.current !== blocks || litterSig !== litterSigRef.current) {
        litterBlocksRef.current = blocks
        litterSigRef.current = litterSig
        setLitterData(migrated.newLitterData)
        updateLitterData(migrated.newLitterData)
      }
      // B2：记录每日质量评价快照（趋势用）；计数与日期均未变化时跳过写盘
      try {
        let excellent = 0, good = 0, normal = 0, unreviewed = 0
        for (const b of blocks) {
          const m = memoryMeta[b.id]
          if (!m || !((m.fsrsStability ?? 0) > 0)) { unreviewed++; continue }
          const q = computeLeafQuality(m, Date.now())
          if (q === 'excellent') excellent++
          else if (q === 'good') good++
          else normal++
        }
        const snapDate = new Date().toISOString().split('T')[0]
        const snapSig = `${snapDate}|${excellent}|${good}|${normal}|${unreviewed}`
        if (snapSig !== qualitySnapSigRef.current) {
          qualitySnapSigRef.current = snapSig
          recordQualitySnapshot({ date: snapDate, excellent, good, normal, unreviewed })
        }
      } catch (e) {
        recordDiagnostic('warn', '记录质量快照失败（可忽略）: ' + String(e))
      }
    }
  }, [blocks, blocks.length, memoryMeta, analyticsLoaded, dayKey, glacierSink])

  const handleUpdateMeta = useCallback((blockId: string, meta: MemoryMeta) => {
    const oldMeta = memoryMetaRef.current[blockId]
    memoryMetaRef.current = { ...memoryMetaRef.current, [blockId]: meta }
    setMemoryMeta(prev => ({ ...prev, [blockId]: meta }))
    updateMemoryMeta(blockId, meta)
    forceSave(app)
    // 成长里程碑：仅对"刚复习过"的卡片检测阶段跃迁并庆祝（叶→花→果）
    if (recentlyReviewedRef.current.has(blockId) && oldMeta) {
      const block = blocksRef.current.find(b => b.id === blockId)
      if (block) {
        // 里程碑只看**成长阶段**（净历练派生），不再从"身份"字段里读 ——
        // 身份管处境（逾期/冻结），成长管履历（开了几朵花），两者本就该分开算。
        const oldStage = getGrowthStage(oldMeta ?? {})
        const newStage = getGrowthStage(meta ?? {})
        if (isStageAdvance(oldStage, newStage)) {
          const label = newStage === 'fruit' ? '🍎 结出果实' : newStage === 'flower' ? '🌸 绽放花朵' : '🌿 抽枝展叶'
          const emoji = newStage === 'fruit' ? '🍎' : newStage === 'flower' ? '🌸' : '🌿'
          showEmotionFeedback('achievement', `成长里程碑：${label}！`, emoji)
        }
      }
      recentlyReviewedRef.current.delete(blockId)
    }
  }, [app])

  // 每日上限（#4）：每次复习发生时累加当日计数（新卡 vs 已学卡）。
  // 依据"复习前"的 meta 判定：无 meta 或 reviewCount===0 视为新卡。
  const recordDailyReview = useCallback((blockId: string) => {
    const meta = memoryMeta[blockId]
    const isNew = !meta || (meta.reviewCount ?? 0) === 0
    incrementDailyReviewCount(isNew ? 'new' : 'review')
    setDailyTick(t => t + 1)
  }, [memoryMeta])

  // 回调：更新 litterData
  const handleUpdateLitterData = useCallback((data: GlobalLitterData) => {
    setLitterData(data)
    updateLitterData(data)
  }, [])

  // 回调：更新 glacierData
  const handleUpdateGlacierData = useCallback((data: GlacierData) => {
    setGlacierData(data)
    updateGlacierData(data)
  }, [])

  // 同时更新内存态与持久化存储（替代裸 setGlacierData，避免手动冻土操作刷新后丢失）
  const persistGlacier = useCallback((updater: GlacierData | ((prev: GlacierData) => GlacierData)) => {
    setGlacierData(prev => {
      const next = typeof updater === 'function' ? (updater as (p: GlacierData) => GlacierData)(prev) : updater
      updateGlacierData(next)
      return next
    })
  }, [])

  // 每日叶子状态更新调度器
  useLeafUpdateScheduler(
    blocks,
    memoryMeta,
    handleUpdateMeta,
    handleUpdateLitterData,
    handleUpdateGlacierData
  )

  // ═══ 果藏区共享助手：入库 / 移除（统一重算 培育/抢救/手动/复习达成 统计）═══
  const addFruitToStorage = useCallback((fruit: Fruit, dedupByBlock = false) => {
    setFruitStorageData(prev => {
      if (dedupByBlock && prev.fruits.some(f => f.blockId === fruit.blockId)) return prev
      const newFruits = [...prev.fruits, fruit]
      return {
        ...prev,
        fruits: newFruits,
        totalCount: newFruits.length,
        forestFruits: newFruits.filter(f => f.source === 'forest').length,
        glacierFruits: newFruits.filter(f => f.source === 'glacier').length,
        manualFruits: newFruits.filter(f => f.harvestedBy === 'manual').length,
        reviewFruits: newFruits.filter(f => f.harvestedBy === 'review').length,
      }
    })
  }, [])

  const removeFruitFromStorage = useCallback((fruitId: string) => {
    setFruitStorageData(prev => {
      const newFruits = prev.fruits.filter(f => f.id !== fruitId)
      return {
        ...prev,
        fruits: newFruits,
        totalCount: newFruits.length,
        forestFruits: newFruits.filter(f => f.source === 'forest').length,
        glacierFruits: newFruits.filter(f => f.source === 'glacier').length,
        manualFruits: newFruits.filter(f => f.harvestedBy === 'manual').length,
        reviewFruits: newFruits.filter(f => f.harvestedBy === 'review').length,
      }
    })
  }, [])

  // 复习把卡片养成果实时，自动入库一枚「复习达成」果实（按 blockId 去重，避免与手动采摘重复）
  const autoHarvestOnMature = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    const fruit: Fruit = {
      id: `fruit-${Date.now()}-${blockId}`,
      blockId,
      block,
      source: 'forest',
      harvestedAt: Date.now(),
      harvestedBy: 'review'
    }
    addFruitToStorage(fruit, true)
  }, [blocks, addFruitToStorage])

  // 「等待采摘」：森林里已成熟(果实态)但尚未入库的卡（含遗留旧数据、或曾被移出果仓的卡），
  // 由 getGrowthStage 派生（判到果实态），无需新增存储。供果仓区「等待采摘」标签页展示与一键采摘。
  const ripeUnpicked = useMemo(() => {
    const inStorage = new Set(fruitStorageData.fruits.map(ff => ff.blockId))
    return blocks
      .filter(b => {
        if (inStorage.has(b.id)) return false
        if (b.meta?.frozenLevel) return false // 冻土中的卡不视为待采摘
        // "是否果实"是成长阶段（净历练派生），与逾期/冻结等身份无关（meta 可能还没加载，故兜底 {}）
        return getGrowthStage(b.meta ?? {}) === 'fruit' || !!b.meta?.fruitProtected
      })
      .map(b => ({ block: b, netReps: getNetReps(b.meta ?? {}), title: b.title || b.content.substring(0, BLOCK_TITLE_MAX_CHARS) }))
  }, [blocks, fruitStorageData.fruits])

  const { performReview, quickReview } = useReviewActions({
    memoryMeta,
    onUpdateMeta: handleUpdateMeta,
    onMaturedToFruit: autoHarvestOnMature
  })

  // ===== 冰川操作 Hook — 统一管理冻土批量/钻探/封存逻辑 =====
  const glacierActions = useGlacierActions({
    glacierData,
    onUpdateGlacier: handleUpdateGlacierData
  })

  const handleWater = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    setReviewingBlock(block)
  }, [blocks])

  // 复习即时奖励：仅累积养分，不污染"养分循环"成就（该成就只计落叶分解所得）
  // 注意：必须定义在 handleQuickWater 之前——后者的 useCallback 依赖数组会立即读取本变量，
  // 若定义在后面会触发 TDZ（Cannot access before initialization）。
  // 养分变更统一入口：写存储（更新余额 + 追加明细 + 自动裁剪上限），再同步本地 state 与 UI。
  // source 标注来源（复习奖励/分解/解冻/抢救等），用于养分管理卡片展示明细。
  const addNutrient = useCallback((delta: number, source: string) => {
    addNutrientEntry(delta, source)
    setNutrients(getNutrients())
    setNutrientLog(getNutrientLog())
  }, [])

  // 分解落叶奖励：复习「逾期落叶」时，落叶归根化为养分，并以此解锁「养分循环」成就（闭环）
  // 数值走 constants（单一来源）
  const DECOMPOSE_REWARD = DECOMPOSE_NUTRIENT_REWARD
  /**
   * 判定某卡复习前是否处于逾期/落叶状态（复习后 currentState 会变，必须在复习前判定）。
   *
   * ⚠️ 第二条**不能**拿存储的 currentState 与 'fallen' 比字符串（那是旧写法，有源码护栏测试拦着）。
   * 老数据里 `currentState` 存的还是旧七态值（'litter' / 'yellow' …），永远不会等于
   * 新身份名 'fallen'，于是这些卡复习后**拿不到"分解落叶"的养分奖励**。
   * 走 `computeStatus` 现算就对老数据也成立（它是纯计算，不读存储的状态字段）。
   */
  const wasOverdueCard = useCallback((blockId: string) => {
    if (litterData.overdue.some(i => i.blockId === blockId)) return true
    const meta = memoryMeta[blockId]
    if (!meta) return false
    const block = blocks.find(b => b.id === blockId)
    if (!block) return false
    return computeStatus(meta, block.createdAt) === 'fallen'
  }, [litterData, memoryMeta, blocks])

  const handleQuickWater = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    const meta = memoryMeta[blockId]
    const netReps = getNetReps(meta || {})
    const hint = nextStageHint(netReps)
    const hintText = hint.next
      ? `再${hint.needReviews}次可${hint.next === 'flower' ? '开花🌸' : '结果🍎'}`
      : '已长成果实🍎'
    const wasOverdue = wasOverdueCard(blockId)
    recordDailyReview(blockId)
    recentlyReviewedRef.current.add(blockId)
    quickReview(blockId, block.createdAt)
    let extra = ''
    if (wasOverdue) {
      // 逾期/落叶卡：仅给"落叶分解"单次奖励，不再叠加"复习正常卡片"，避免重复计养分
      addNutrient(DECOMPOSE_REWARD, '分解逾期落叶')
      updateAchievement('decompose_5')
      extra = `· 🫧落叶分解+${DECOMPOSE_REWARD}养分`
    } else {
      addNutrient(5, '复习正常卡片')
      extra = '· +5养分'
    }
    updateAchievement('first_review')
    updateAchievement('master_10')
    showEmotionFeedback('success', `复习完成！🔥连续${reviewStreak}天 · ${hintText} ${extra}`, '💧')
  }, [blocks, quickReview, updateAchievement, recordDailyReview, addNutrient, memoryMeta, reviewStreak, litterData, wasOverdueCard, DECOMPOSE_REWARD])

  const handleQuickReview = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    setReviewingBlock(block)
    setSelectedTree(null)
  }, [blocks])

  const handleHarvest = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    // 同一张卡只入仓一次（与「复习自然成熟」的 dedupByBlock=true 保持一致）。
    // 否则在落叶堆 / 树抽屉里连点几次「采摘收藏」，总果实数会被自己刷高 —— 长期回报就不值钱了。
    if (fruitStorageData.fruits.some(f => f.blockId === blockId)) {
      showEmotionFeedback('encouragement', '这颗果实已经在果仓里了', '🍎')
      return
    }

    const newFruit: Fruit = {
      id: `fruit-${Date.now()}-${blockId}`,
      blockId,
      block,
      source: 'forest',
      harvestedAt: Date.now(),
      harvestedBy: 'manual'
    }

    addFruitToStorage(newFruit, true)
    updateAchievement('harvest_5')
    showEmotionFeedback('achievement', '收获了果实！', '🍎')
  }, [blocks, fruitStorageData.fruits, addFruitToStorage, updateAchievement])

    const handleBatchWater = useCallback(async (blockIds: string[]) => {
    let totalNutrients = 0
    for (const id of blockIds) {
      const block = blocks.find(b => b.id === id)
      if (block) {
        recordDailyReview(id)
        quickReview(id, block.createdAt)
        const wasOverdue = wasOverdueCard(id)
        addNutrient(5, '批量复习-正常卡片')
        totalNutrients += 5
        if (wasOverdue) {
          addNutrient(DECOMPOSE_REWARD, '批量复习-分解逾期落叶')
          updateAchievement('decompose_5')
          totalNutrients += DECOMPOSE_REWARD
        }
        await new Promise(r => setTimeout(r, 100))
      }
    }
    updateAchievement('volcano_erupt', blockIds.length)
    showEmotionFeedback('success', `批量复习了 ${blockIds.length} 个卡片！+共${totalNutrients}养分`, '💧')
  }, [blocks, quickReview, updateAchievement, recordDailyReview, addNutrient, wasOverdueCard, DECOMPOSE_REWARD])

  const handleBatchFreeze = useCallback((blockIds: string[]) => {
    const now = Date.now()
    const newFrozenBlocks = blockIds.map(id => {
      const block = blocks.find(b => b.id === id)
      return block ? { blockId: id, block, frozenAt: now, daysFrozen: 0 } : null
    }).filter(Boolean)

    persistGlacier(prev => ({
      ...prev,
      frozenBlocks: [...prev.frozenBlocks, ...(newFrozenBlocks as any)]
    }))
    updateAchievement('freeze_10', blockIds.length)
    showEmotionFeedback('success', `已封存 ${blockIds.length} 个卡片到冻土层！`, '❄️')
  }, [blocks, updateAchievement])

  const handleSeal = useCallback((blockId: string) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    
    const now = Date.now()
    persistGlacier(prev => ({
      ...prev,
      frozenBlocks: [...prev.frozenBlocks, { blockId, block, frozenAt: now, daysFrozen: 0 }]
    }))
    updateAchievement('freeze_10')
    showEmotionFeedback('success', '已封存到冻土层！', '❄️')
  }, [blocks, updateAchievement])

  const handleInsertNote = useCallback((fruit: { block: HighlightBlock }) => {
    const activeFile = app.workspace.getActiveFile()
    if (activeFile) {
      const content = fruit.block.content
      app.workspace.activeEditor?.editor?.replaceSelection(content)
      showEmotionFeedback('success', '已插入到笔记！', '📋')
    } else {
      showEmotionFeedback('encouragement', '请先打开一个笔记文件', '📝')
    }
  }, [app])

  // 工具库「使用」：把思维模型插入当前笔记，并累加使用次数（工具库可用化）
  const handleUseTool = useCallback((tool: ToolItem) => {
    const activeFile = app.workspace.getActiveFile()
    if (activeFile) {
      const text = `**${tool.name}**\n${tool.description}`
      app.workspace.activeEditor?.editor?.replaceSelection(text)
      showEmotionFeedback('success', `已插入思维模型「${tool.name}」！`, '📦')
    } else {
      showEmotionFeedback('encouragement', '请先打开一个笔记文件', '📝')
    }
    setFruitStorageData(prev => ({
      ...prev,
      tools: prev.tools.map(t => t.id === tool.id ? { ...t, usageCount: t.usageCount + 1 } : t)
    }))
  }, [app])

  const handleSow = useCallback((fruit: { id: string; block: HighlightBlock }) => {
    const newTreeName = fruit.block.title || fruit.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)
    
    setForestData(prev => {
      const newTree: TreeNode = {
        id: newTreeName,
        name: newTreeName,
        health: 100,
        leafCount: 1,
        fruitCount: 0,
        litterCount: 0,
        budCount: 0,
        flowerCount: 0,
        yellowCount: 0,
        frozenCount: 0,
        thawCount: 0,
        blockIds: [],
        status: 'seed'
      }
      
      return {
        ...prev,
        trees: [...prev.trees, newTree]
      }
    })

    removeFruitFromStorage(fruit.id)

    showEmotionFeedback('achievement', `已播种新主题「${newTreeName}」！`, '🌱')
  }, [updateAchievement])

  const achievementsUnlocked = useMemo(() => {
    return achievements.filter(a => a.unlocked).length
  }, [achievements])

  const handleUpdateNutrients = useCallback((delta: number, source: string) => {
    addNutrientEntry(delta, source)
    setNutrients(getNutrients())
    setNutrientLog(getNutrientLog())
    if (delta > 0) {
      updateAchievement('decompose_5', Math.floor(delta / 20))
    }
  }, [updateAchievement])

  const handleTreeClick = useCallback((tree: TreeNode) => {
    setSelectedTree(tree)
  }, [])

  const handleCloseTreeDetail = useCallback(() => {
    setSelectedTree(null)
  }, [])

  const getTreeBlocks = useCallback((treeId: string) => {
    return blocks.filter(block => {
      const meta = memoryMeta[block.id]
      return meta?.attachedTreeId === treeId || block.theme === treeId
    })
  }, [blocks, memoryMeta])

  /** 按主题复习：拉该主题下「现在该复习」的卡（复用主队列的分档/冻结排除口径），进批量屏 */
  const startTreeReview = useCallback((treeId: string, treeName: string) => {
    const ids = buildTodayQueue(getTreeBlocks(treeId), memoryMeta, { sinkShallow: glacierSink.shallow })
      .map(e => e.blockId)
    setPriorityIds(ids)
    setTreeReviewName(treeName)
    setBatchReviewMode('tree')
    setShowBatchReview(true)
    setShowTreePicker(false)
  }, [getTreeBlocks, memoryMeta, glacierSink.shallow])

  const handlePostpone = useCallback((blockId: string) => {
    const currentCount = postponeCounts[blockId] || 0
    if (currentCount >= 3) return
    
    setPostponeCounts(prev => ({ ...prev, [blockId]: currentCount + 1 }))
    
    const meta = memoryMeta[blockId]
    if (meta) {
      const newDate = new Date(Date.now() + 1 * TIME.MS_PER_DAY)
      handleUpdateMeta(blockId, { ...meta, nextReview: newDate.getTime() })
    }
  }, [postponeCounts, memoryMeta, handleUpdateMeta])

  const handleReview = useCallback((quality: ReviewQuality, difficulty: ReviewDifficulty) => {
    if (!reviewingBlock) return
    const wasOverdue = wasOverdueCard(reviewingBlock.id)
    // 快照必须在 performReview 前后夹住：前拍旧曲线、后补"是否催熟入果仓"
    const undoDraft = captureUndoSnapshot(reviewingBlock.id, quality)
    recordDailyReview(reviewingBlock.id)
    recentlyReviewedRef.current.add(reviewingBlock.id)
    performReview(reviewingBlock.id, quality, difficulty, reviewingBlock.createdAt)
    commitUndoSnapshot(undoDraft)
    if (wasOverdue) {
      // 逾期/落叶卡：仅给"落叶分解"单次奖励，不再叠加"复习正常卡片"，避免重复计养分
      addNutrient(DECOMPOSE_REWARD, '分解逾期落叶')
      updateAchievement('decompose_5')
      showEmotionFeedback('success', `落叶归根！🔥连续${reviewStreak}天 · 🫧落叶分解+${DECOMPOSE_REWARD}养分`, '💧')
    } else {
      if (quality === 'mastered' || quality === 'review') {
        addNutrient(5, '复习正常卡片')
        showEmotionFeedback('success', `复习得很棒！🔥连续${reviewStreak}天 · +5养分`, '💧')
      } else if (quality === 'hard') {
        addNutrient(3, '复习吃力卡片')
        showEmotionFeedback('encouragement', `记得有点吃力，下次会更牢！+3养分`, '💪')
      } else if (quality === 'forget') {
        showEmotionFeedback('warning', `⚠️ 记忆有点模糊 — 这张卡回到了复习队列，记得常来巩固，避免落入落叶堆冻结`, '⚠️')
      }
    }
    setReviewingBlock(null)
  }, [reviewingBlock, performReview, addNutrient, updateAchievement, reviewStreak, wasOverdueCard, DECOMPOSE_REWARD, litterData])

  const handleBatchReview = useCallback((blockId: string, quality: ReviewQuality, difficulty: ReviewDifficulty) => {
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    const wasOverdue = wasOverdueCard(blockId)
    const undoDraft = captureUndoSnapshot(blockId, quality)
    recordDailyReview(blockId)
    // 2026-11-05：批量复习是**最常用**的复习路径，但此前没往 recentlyReviewedRef 里记，
    // 于是「开花/结果」的成长里程碑只在单卡复习时庆祝 —— 最该被看见的成长被吞掉了。
    recentlyReviewedRef.current.add(blockId)
    const stageBefore = getGrowthStage(memoryMetaRef.current[blockId] ?? {})
    performReview(blockId, quality, difficulty, block.createdAt)
    commitUndoSnapshot(undoDraft)
    // 完成页的「成长结算」：只记本次会话里真跨过阈值的卡
    const stageAfter = getGrowthStage(memoryMetaRef.current[blockId] ?? {})
    if (stageAfter === 'flower' && stageBefore !== 'flower' && stageBefore !== 'fruit') {
      setSessionGrowth(g => ({ ...g, blooms: g.blooms + 1 }))
    } else if (stageAfter === 'fruit' && stageBefore !== 'fruit') {
      setSessionGrowth(g => ({ ...g, fruits: g.fruits + 1 }))
    }
    if (wasOverdue) {
      updateAchievement('decompose_5')
    }
    // 养分由 BatchReviewModal 自行计算并通过 onNutrientGain 回传
  }, [blocks, performReview, recordDailyReview, updateAchievement, wasOverdueCard])

  // 批量复习养分回调：由 BatchReviewModal 驱动养分结算
  const handleBatchNutrientGain = useCallback((amount: number, source: string) => {
    addNutrient(amount, source)
  }, [addNutrient])

  // 🧭 探索模式：按种子抽卡并开启探索队列（不占每日配额）
  const startExplore = useCallback((mode: ExploreMode) => {
    const seed = pickExploreSeed(mode, blocks, memoryMeta, fruitStorageData.fruits)
    const meta = EXPLORE_SEEDS.find(s => s.mode === mode)
    if (seed.length === 0) {
      showEmotionFeedback('encouragement', meta?.empty || '暂无可探索的卡片', '🧭')
      return
    }
    setExploreMode(mode)
    setExploreQueue(seed)
    setExploreIndex(0)
    setShowExplorePicker(false)
  }, [blocks, memoryMeta, fruitStorageData])

  const closeExplore = useCallback(() => {
    setExploreQueue([])
    setExploreIndex(0)
  }, [])

  // 🧭 探索复习：真实更新 FSRS，但跳过 recordDailyReview（不占每日配额），并推进队列
  const handleExploreReview = useCallback((quality: ReviewQuality, difficulty: ReviewDifficulty) => {
    const blockId = exploreQueue[exploreIndex]
    const block = blocks.find(b => b.id === blockId)
    if (block) {
      const undoDraft = captureUndoSnapshot(blockId, quality)
      performReview(blockId, quality, difficulty, block.createdAt)
      commitUndoSnapshot(undoDraft)
    }

    // 探索成就（explorer 分类）
    if (exploreMode === 'rediscover' || exploreMode === 'daily') updateAchievement('rediscover_fruit')
    else if (exploreMode === 'serendipity') updateAchievement('serendipity_link')
    else if (exploreMode === 'wild') updateAchievement('discover_wild')

    if (exploreIndex + 1 < exploreQueue.length) {
      setExploreIndex(i => i + 1)
      showEmotionFeedback('success', '继续探索下一张…', '🧭')
    } else {
      showEmotionFeedback('achievement', '探索完成！收获一段好奇之旅', '🧭')
      setExploreQueue([])
      setExploreIndex(0)
    }
  }, [exploreQueue, exploreIndex, exploreMode, blocks, performReview, updateAchievement])

  // #5：困难卡暂缓/恢复（复用合并式更新）
  const handleSetFrozenLevel = useCallback((blockId: string, level: FrozenLevel) => {
    const m = memoryMeta[blockId]
    if (m) handleUpdateMeta(blockId, { ...m, frozenLevel: level })
  }, [memoryMeta, handleUpdateMeta])

  const showEmotionFeedback = useCallback((type: 'success' | 'achievement' | 'encouragement' | 'warning', message: string, emoji: string) => {
    setEmotionFeedback({ show: true, type, message, emoji })
    setTimeout(() => setEmotionFeedback(null), 2500)
  }, [])

  /**
   * 撤销上一次评分（闪卡第三缺口）。
   *
   * **只回滚卡片自己的记忆曲线**（FSRS 稳定度/难度/到期/学习步），今日配额、养分、
   * 连续天数、成就、复习日志一律不动 —— 撤销的语义是"评分点错了"，不是"没复习过"。
   * 这条边界由 `undoResultText()` 原样写进提示，避免用户以为连计数也退了。
   */
  const undoLastReview = useCallback(() => {
    const snap = undoSnapRef.current
    const plan = planUndo(snap, Date.now())
    if (!plan) {
      undoSnapRef.current = null
      setUndoSnap(null)
      showEmotionFeedback('warning', '没有可撤销的评分（只保留最近一次，10 分钟内有效）', '↩️')
      return
    }
    if (plan.kind === 'restore') {
      // 回到复习前的曲线：内存态、ref、落盘三处一起写，否则下一次复习会拿旧的算
      const prevMeta = plan.meta
      memoryMetaRef.current = { ...memoryMetaRef.current, [plan.blockId]: prevMeta }
      setMemoryMeta(prev => ({ ...prev, [plan.blockId]: prevMeta }))
      updateMemoryMeta(plan.blockId, prevMeta)
    } else {
      // 新卡首次复习：整条删掉（写成 {} 会被当成"已有 meta"，卡从此不走新卡初始化）
      const nextMeta = { ...memoryMetaRef.current }
      delete nextMeta[plan.blockId]
      memoryMetaRef.current = nextMeta
      setMemoryMeta(nextMeta)
      deleteMemoryMeta(plan.blockId)
    }
    // 本次复习若把卡催熟并自动入了果仓，那颗果要一并摘掉：果仓里留一张"其实没熟"的卡比多算养分更显眼
    if (plan.autoHarvested) {
      const fruit = fruitStorageData.fruits.find(f => f.blockId === plan.blockId)
      if (fruit) removeFruitFromStorage(fruit.id)
    }
    // 清掉"刚复习过"标记：不清的话下一次复习会拿撤销前的旧 meta 做里程碑比较，误报开花/结果
    recentlyReviewedRef.current.delete(plan.blockId)
    forceSave(app)
    undoSnapRef.current = null
    setUndoSnap(null)
    showEmotionFeedback('success', undoResultText(snap), '↩️')
  }, [app, fruitStorageData, removeFruitFromStorage, showEmotionFeedback])

  /** Ctrl/Cmd+Z 撤销上一次评分（对齐 Anki 的手感）。正在输入框里打字时不抢键。 */
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      if (e.key.toLowerCase() !== 'z') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (!canUndo(undoSnapRef.current, Date.now())) return
      e.preventDefault()
      undoLastReview()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undoLastReview])

  const handleThaw = useCallback((blockId: string, cost = 10) => {
    // 计算来源冻土层（解冻前所在层），供冻土区苔原区域显示其「来自哪个冻土层」
    const fromLevel: 'surface' | 'shallow' | 'mid' | 'deep' | 'bottom' =
      glacierData.frozenBlocks.some(f => f.blockId === blockId) ? 'surface'
      : glacierData.shallow.some(f => f.blockId === blockId) ? 'shallow'
      : glacierData.mid.some(f => f.blockId === blockId) ? 'mid'
      : glacierData.deep.some(f => f.blockId === blockId) ? 'deep'
      : glacierData.bottom.some(f => f.blockId === blockId) ? 'bottom'
      : 'surface'
    // 1. 从冻土区所有数组移除（浅/中/深/底层 + 手动冻结队列），确保不会残留幽灵块
    persistGlacier(prev => ({
      ...prev,
      frozenBlocks: prev.frozenBlocks.filter(f => f.blockId !== blockId),
      shallow: prev.shallow.filter(f => f.blockId !== blockId),
      mid: prev.mid.filter(f => f.blockId !== blockId),
      deep: prev.deep.filter(f => f.blockId !== blockId),
      bottom: prev.bottom.filter(f => f.blockId !== blockId)
    }))
    // 2. 重置 meta 的 frozenLevel，使卡片回到森林
    const meta = memoryMeta[blockId]
    if (meta) {
      // 解冻卡进入「苔原」中间态（区别于正常卡片）：需再复习一次（performReview 清除标记）才回归绿叶/花/果
      handleUpdateMeta(blockId, {
        ...meta,
        frozenLevel: 'none',
        fallenAt: null,
        pendingRescuePre: 'ice',
        tundraPending: true,
        tundraFromLevel: fromLevel,
        currentState: 'thaw',
      })
    }
    // 3. ⚠️ 方案 A（2026-10-20 精简第 2 步）：这里**不再**立刻 handleWater 弹复习框。
    //    原实现：解冻 → 设 tundraPending → 立刻弹框 → 答完 performReview 清标记 → 苔原被整层跳过，
    //    只有「取消弹窗」的卡才会停在苔原，中转站退化成暂存区。
    //    现在：解冻只把卡放进苔原，由用户点卡片自行复习（onReviewTundra），复习完才回树上。
    // 4. 解冻奖励：返还花费养分的 50%（经济闭环），并解锁成就
    const rebate = Math.floor(cost / 2)
    if (rebate > 0) addNutrient(rebate, '解冻返还')
    updateAchievement('thaw_3')
    showEmotionFeedback('success', `💧 解冻成功！花费${cost}养分，返还${rebate}养分，卡片已进苔原🏔️ · 复习一次即回归树上`, '💧')
  }, [glacierData, memoryMeta, handleUpdateMeta, showEmotionFeedback, updateAchievement, addNutrient])

  // 苔原卡集合：从 memoryMeta 派生，供冻土区「苔原」区域展示（含来源冻土层）
  const tundraItems = useMemo(() => {
    const blockMap = new Map(blocks.map(b => [b.id, b]))
    return Object.keys(memoryMeta)
      .filter(id => memoryMeta[id] && memoryMeta[id].tundraPending)
      .map(id => ({
        blockId: id,
        block: blockMap.get(id),
        fromLevel: (memoryMeta[id].tundraFromLevel || 'surface')
      }))
      .filter((t): t is { blockId: string; block: HighlightBlock; fromLevel: 'surface' | 'shallow' | 'mid' | 'deep' | 'bottom' } => !!t.block)
  }, [memoryMeta, blocks])

  // 养分用途扩展（D）：用养分「抢救」尚未冻结、但已逾期/即将冻结的落叶，使其回到正常复习队列并重置冻结倒计时
  const RESCUE_COST = 5
  const handleRescue = useCallback((blockId: string) => {
    if (nutrients < RESCUE_COST) return
    const block = blocks.find(b => b.id === blockId)
    if (!block) return
    const meta = memoryMeta[blockId]
    if (!meta) return
    const now = Date.now()
    handleUpdateNutrients(-RESCUE_COST, '抢救落叶')
    // 回归按当次 R **重落档**（旧代码是"掉回绿叶"，用户观感是"我白复习了"）
    const nextMeta: MemoryMeta = {
      ...meta,
      lastReview: now,
      nextReview: now + Math.max(meta.interval || 1, 1) * TIME.MS_PER_DAY,
      fallenAt: null,
      frozenLevel: 'none',
      pendingRescuePre: 'litter' as const,
      reviewCount: meta.reviewCount + 1,
    }
    handleUpdateMeta(blockId, {
      ...nextMeta,
      currentState: computeStatus(nextMeta, blocks.find(b => b.id === blockId)?.createdAt ?? now),
    })
    showEmotionFeedback('success', `🫧 消耗${RESCUE_COST}养分抢救成功！卡片回到复习队列，冻结倒计时已重置`, '💧')
  }, [nutrients, handleUpdateNutrients, blocks, memoryMeta, handleUpdateMeta, showEmotionFeedback])

  const getHealthColor = useCallback((health: number) => {
    if (health >= 80) return '#22c55e'
    if (health >= 60) return '#10b981'
    if (health >= 40) return '#eab308'
    return '#f97316'
  }, [])

  // 落叶背景：逾期天数越长越枯——浅黄→橙→枯褐
  // 落叶左边界强调色：三行卡片行只用它做强弱提示（原整块背景色的 6 档渐变已随
  // 「一行式」退役 —— 深褐底压在浅色主题上会盖住文字）。
  const getOverdueBorderColor = useCallback((daysOverdue: number) => {
    const d = Math.max(0, daysOverdue || 0)
    if (d <= 3) return '#facc15'
    if (d <= 7) return '#f59e0b'
    if (d <= 14) return '#d97706'
    if (d <= 21) return '#b45309'
    if (d <= 30) return '#78350f'
    return '#451a06'
  }, [])

  const allReviewsScrollRef = useCallback(() => {
    const leavesCard = document.querySelector('.hb-memory-leaves-card')
    if (leavesCard) leavesCard.scrollIntoView({ behavior: 'smooth' })
  }, [])

  /**
   * 展开「🌳 我的森林」并滚到指定区块（2026-11-05）。
   *
   * 为什么需要：折叠组展开是 state 更新，同一次点击里量到的是**折叠前**的位置；
   * 而「去采摘」原先直接滚到 `#hb-group-forest`（组头），果仓在组末且默认收起 ——
   * 用户点了"去采摘"却落在树网格上，是正向激励链路上最扫兴的一处断点。
   * 这里统一：先开组（必要时展开果仓），等 React 提交后再滚。
   */
  const revealInForest = useCallback((selector: string, expandFruit = false) => {
    setForestOpenSignal(n => n + 1)
    if (expandFruit) setCollapsedSections(prev => (prev.fruit ? { ...prev, fruit: false } : prev))
    setTimeout(() => {
      const el = document.querySelector(selector)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }, [])

  // 野生灌木丛统计：只统计「无主题卡片」（含 legacy 未分类），不再统计全部主题树的新叶。
  const bushStats = useMemo(() => {
    let seedling = 0, leaf = 0, flower = 0, fruit = 0, yellowLeaf = 0, fallenLeaf = 0, ice = 0, thaw = 0
    for (const b of blocks) {
      if (!isWildBlock(b)) continue
      const meta = memoryMeta[b.id]
      if (!meta) {
        // 无 meta = 从未复习过的新卡，按创建时间归入嫩芽或绿叶（修复：原先跳过导致全新卡不可见）
        const days = (Date.now() - b.createdAt) / TIME.MS_PER_DAY
        if (days <= 3) seedling++
        else leaf++
        continue
      }
      const rc = meta.reviewCount || 0
      // 身份先判冻土/苔原（手动冻结的块也可能 rc === 0，不能被"新卡"快捷分支吞掉）
      const st = computeStatus(meta, b.createdAt)
      if (st === 'frozen') { ice++; continue }
      if (st === 'thaw') { thaw++; continue }
      if (rc === 0) {
        const days = (Date.now() - b.createdAt) / TIME.MS_PER_DAY
        if (days <= 3) seedling++
        else leaf++
        continue
      }
      // 口径统一到新身份：一块只归一类；冻土由 ice 单独计（不再与落叶重复）
      switch (st) {
        case 'bud': seedling++; break
        case 'loose': yellowLeaf++; break
        case 'fallen': fallenLeaf++; break
        default: {
          const g = getGrowthStage(meta)
          if (g === 'fruit') fruit++
          else if (g === 'flower') flower++
          else leaf++
        }
      }
    }
    return { seedling, leaf, flower, fruit, yellowLeaf, fallenLeaf, ice, thaw }
  }, [blocks, memoryMeta])

  // 临近冻结风险：逾期落叶中「距冻结(设置里的 shallow 天)还剩 ≤7 天」的数量，用于顶部预警
  const freezeRiskSoon = useMemo(() => litterData.overdue.filter(i => {
    const d = daysUntilFreeze(i.fallenAt, glacierSink.shallow)
    return d > 0 && d <= 7
  }).length, [litterData, glacierSink])

  /**
   * 森林气温（批 2 修口径）：不再拿「今日复习数 / 每日上限(默认 200)」算 —— 复习 20 张只 +5，几乎不动。
   * 改成「今日队列完成度」= 已完成 / (已完成 + 队列剩余)：
   * 什么都没做 = 基线 50；做完今天全部待办 = +50；闲置越久再扣最多 50。
   */
  const forestTemp = useMemo(() => {
    const counts = getDailyReviewCounts()
    const done = (counts?.newCount ?? 0) + (counts?.reviewCount ?? 0)
    const pending = todayQueue.length
    const load = done + pending
    const ratio = load > 0 ? done / load : 0
    let lastTs = 0
    for (const b of blocks) {
      const lr = memoryMeta[b.id]?.lastReview ?? 0
      if (lr > lastTs) lastTs = lr
    }
    const idleDays = lastTs > 0 ? Math.floor((Date.now() - lastTs) / TIME.MS_PER_DAY) : 0
    const t = Math.round(50 + Math.min(ratio, 1) * 50 - Math.min(idleDays / 7, 1) * 50)
    return Math.max(0, Math.min(100, t))
  }, [blocks, memoryMeta, dailyTick, todayQueue])

  /**
   * 今日生长（批 2）：净历练**刚跨过**开花/结果线、且今天复习过的卡。
   * 纯派生、不改存储 —— 成长阶段本就由 netReps 现算，不再另存一份会漂移的计数。
   */
  const todayGrowth = useMemo(() => {
    const counts = getDailyReviewCounts()
    const reviews = (counts?.newCount ?? 0) + (counts?.reviewCount ?? 0)
    const todayStr = toLocalDateStr(Date.now())
    let blooms = 0
    let fruits = 0
    for (const b of blocks) {
      const m = memoryMeta[b.id]
      if (!m?.lastReview) continue
      if (toLocalDateStr(m.lastReview) !== todayStr) continue
      const net = getNetReps(m)
      if (net === GROWTH_NET_REPS.flower) blooms++
      else if (net === GROWTH_NET_REPS.fruit) fruits++
    }
    return { reviews, blooms, fruits }
  }, [blocks, memoryMeta, dailyTick])

  /** 近 24h 沉入冻土的张数：损失要发生在眼前，只报新账，不翻老账 */
  const recentSunkCount = useMemo(() => {
    const since = Date.now() - TIME.MS_PER_DAY
    return [glacierData.shallow, glacierData.mid, glacierData.deep, glacierData.bottom]
      .reduce((n, arr) => n + arr.filter(f => (f.frozenAt ?? 0) >= since).length, 0)
  }, [glacierData])

  // 极限抢修（第 3 步删瞭望台时丢掉的入口，这里补回）：最久逾期的 5 张，强制队列、不受每日上限约束。
  // 与「🛡️ 抢救逾期」的区别：那个只是把今天的队列重排（仍受配额封顶），这个是绕过配额直接打最危险的卡。
  const emergencyIds = useMemo(() => [...litterData.overdue]
    .sort((a, b) => (b.daysOverdue ?? 0) - (a.daysOverdue ?? 0))
    .slice(0, 5)
    .map(i => i.blockId), [litterData])

  const forestTempBand = forestTemp >= 75
    ? { label: '炎热', color: '#ef4444' }
    : forestTemp >= 60
      ? { label: '温暖', color: '#f59e0b' }
      : forestTemp >= 40
        ? { label: '温和', color: '#22c55e' }
        : forestTemp >= 25
          ? { label: '偏凉', color: '#38bdf8' }
          : { label: '寒冷', color: '#3b82f6' }

  // 2026-10-20 精简第 1 步：13 个跳转 chip + ☰ 下拉整条删除。
  // 原因：其中 5 个的目标在已收起的折叠组内，点了只会滚到空白；页面收敛到 4 块后也不需要跳转。
  if (isLoading) {
    return (
      <div className="hb-memory-loading">
        <div className="hb-memory-loading-skeleton">
          <div className="hb-memory-skeleton-header">
            <div className="hb-memory-skeleton-icon" />
            <div className="hb-memory-skeleton-title" />
          </div>
          <div className="hb-memory-skeleton-row">
            <div className="hb-memory-skeleton-card" />
            <div className="hb-memory-skeleton-card" />
            <div className="hb-memory-skeleton-card" />
          </div>
          <div className="hb-memory-skeleton-row">
            <div className="hb-memory-skeleton-bar" />
            <div className="hb-memory-skeleton-bar short" />
            <div className="hb-memory-skeleton-bar short" />
          </div>
          <div className="hb-memory-skeleton-row">
            <div className="hb-memory-skeleton-block" />
            <div className="hb-memory-skeleton-block" />
          </div>
          <div className="hb-memory-skeleton-list">
            <div className="hb-memory-skeleton-item" />
            <div className="hb-memory-skeleton-item" />
            <div className="hb-memory-skeleton-item" />
          </div>
        </div>
        <span className="hb-memory-loading-text">🌲 记忆森林正在生长...</span>
      </div>
    )
  }

  const overdueCount = litterData.overdue.length

  // 即将逾期（今天到期 + 未来 1~3 天，已排程卡）预警统计。
  // 与块身份口径（computeStatus 的 'fallen'）统一：today 中排除新卡(status==='new')，
  // 因为新卡尚未排程、不算"即将逾期"。
  const yellowScheduledToday = litterData.today.filter(t => t.status === 'today').length

  // 即将永冻的深层冰叶：距永冻(底层层线)仅剩 ≤14 天的 deep 卡（「今天」卡的 ❄️ 小卡在用）
  const FREEZE_PERMANENT_DAYS = glacierSink.bottom
  const NEAR_FREEZE_WINDOW = 14
  const nearFreezeCount = glacierData.deep.filter(
    (t) => (FREEZE_PERMANENT_DAYS - t.daysFrozen) <= NEAR_FREEZE_WINDOW
  ).length

  // ===== 生态状态提醒（数据驱动文案 + 建议，见 utils/ecoAdvisor）=====
  const newCardCount = litterData.today.filter(t => t.status === 'new').length
  const maxDaysOverdue = litterData.overdue.reduce((m, i) => Math.max(m, i.daysOverdue || 0), 0)
  const newLeafAdvice = adviseNewLeaf({ newCards: newCardCount, dueToday: yellowScheduledToday, upcoming: litterData.upcoming.length })
  // §14.2 ③：五条分区建议 → 一条总建议（按"先干哪件"排序），细则收进「明细」
  const overallAdvice = adviseOverall({
    dueToday: litterData.today.length,
    upcoming: litterData.upcoming.length,
    overdue: overdueCount,
    freezeRiskSoon,
    waitingFruit: ripeUnpicked.length,
  })
  const litterAdvice = adviseLitter({ overdue: overdueCount, maxDaysOverdue, freezeRiskSoon, sinkShallow: glacierSink.shallow })

  return (
    <div className="hb-memory-eco-container">
      {/* ===== 顶部工具条：搜索 / 筛选收成右上角两个小按钮，点开才占一行。
          必须放在「今天」卡之前 —— 放在它后面会被三张统计小卡压在中间（截图里的错位）。 ===== */}
      <div className="hb-eco-topbar">
        <button
          className={`hb-eco-topbar-btn${showSearch ? ' is-on' : ''}`}
          onClick={() => setShowSearch(v => !v)}
          title="搜索记忆森林中的卡片"
        >
          🔍 {showSearch ? '收起' : '搜索'}
        </button>
        <button
          className={`hb-eco-topbar-btn${isFilterActive ? ' is-on' : ''}`}
          onClick={() => setShowFilterPanel(v => !v)}
          title="按主题 / 标签 / 文件夹筛选"
        >
          ⚙ 筛选{isFilterActive ? ' · 已启用' : ''}
        </button>
        <button
          className="hb-eco-topbar-btn"
          onClick={() => setShowStats(true)}
          title="统计详情：挽救回来的卡 + 最近复习流水"
        >
          📊 统计
        </button>
      </div>
      <StatsModal
        open={showStats}
        onClose={() => setShowStats(false)}
        reviewLog={getReviewLog()}
        blocks={blocks}
        summary={{
          total: blocks.length,
          learned: blocks.filter(b => (memoryMeta[b.id]?.reviewCount ?? 0) > 0).length,
          fruit: computedForestData.fruitCount,
          overdue: overdueCount,
          frozen: glacierData.frozenBlocks.length + glacierData.shallow.length + glacierData.mid.length + glacierData.deep.length + glacierData.bottom.length,
        }}
      />
      <TodaySection
        data={{
          // 只有「已排程、今天到期」的卡才算到期；新卡单独计数，避免同一个块算两遍
          dueToday: yellowScheduledToday,
          newCards: newCardCount,
          queueCount: todaySession.queueCount,
          sessionCount: todaySession.count,
          upcomingCount: litterData.upcoming.length,
          overdueCount,
          maxDaysOverdue,
          ripeCount: ripeUnpicked.length,
          nearFreezeCount,
          streak: reviewStreak,
          // 森林概况（第 7 步）
          learnedCount: blocks.filter(b => (memoryMeta[b.id]?.reviewCount ?? 0) > 0).length,
          totalCards: blocks.length,
          fruitCount: computedForestData.fruitCount,
          frozenCount: glacierData.frozenBlocks.length + glacierData.shallow.length + glacierData.mid.length + glacierData.deep.length + glacierData.bottom.length,
          health: computedForestData.health,
          todayReviews: todayGrowth.reviews,
          todayBlooms: todayGrowth.blooms,
          todayFruits: todayGrowth.fruits,
          recentSunkCount,
        }}
        handlers={{
          onStartReview: () => {
            scrollReviewCardToTop()
            // 逾期超过阈值：主 CTA 就是「先救 5 张」，避免被总量吓退
            if (overdueCount >= OVERDUE_RESCUE_THRESHOLD && todaySession.count > 0) openReview('today', 'overdueFirst', OVERDUE_RESCUE_SIZE)
            else openReview('today', 'default')
          },
          onRescue: () => { scrollReviewCardToTop(); openReview('today', 'overdueFirst') },
          // 去采摘：落在果仓本身（并展开果仓），不是森林顶部的树网格
          onHarvest: () => revealInForest('.hb-fruit-container', true),
          // 快永冻：进冻土区看深冻卡；只有没有永冻风险时才退回落叶前的「即将到期」
          onPlan: () => {
            if (nearFreezeCount > 0) revealInForest('.hb-permafrost-container')
            else { scrollReviewCardToTop(); openReview('upcoming') }
          },
        }}
      />
      {/* 搜索框（点顶部 🔍 才出现，不占常驻空间） */}
      {showSearch && (
        <div className="hb-memory-search-card">
          <SearchBar
            searchText={searchText}
            searchHistory={searchHistory}
            onSearchChange={setSearchText}
            onSearch={search}
            onClearHistory={clearHistory}
            onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
            isFilterActive={isFilterActive}
            placeholder="搜索记忆森林中的卡片..."
            showFilter={true}
          />
        </div>
      )}
      <CollapsibleGroup id="more" title="🔧 更多 · 复习模式 / 自定义复习">
      <div className="hb-memory-primary-card" ref={reviewCardRef}>
        {/* 2026-10-20 精简第 3 步：这里原先挤着 7 个复习入口（今天的复习 / 抢救逾期 / 随机几张 /
            更多 / 每日上限 / 概念说明）＋养分 chip＋果实/冻结计数＋成就按钮 —— 全部与「今天」卡
            和养分卡重复。现在只留一行标题 + 3 个小按钮，其余模式在下面直接摊开，不再藏在「更多」里。 */}
        <div className="hb-memory-section-header">
          <span className="hb-memory-section-title">⚙️ 复习模式与设置</span>
          <div className="hb-memory-section-actions">
            <button className="hb-memory-section-btn" onClick={() => setShowAchievements(true)}>🏆 成就 {achievementsUnlocked}</button>
            <button className="hb-memory-section-btn" onClick={() => { setShowDailyLimit(!showDailyLimit); setShowCustomStudy(false) }}>每日上限</button>
            <button className="hb-memory-section-btn" onClick={() => setShowMetaphorModal(true)}>概念说明</button>
          </div>
        </div>
        {/* §14.3：限额可见 —— "安排复习"要先看得见今天还剩多少额度（数据早已存在，只是没露出来） */}
        <div className="hb-memory-quota-row">
          <span className="hb-memory-quota-text">
            {formatQuotaText(getDailyReviewCounts(), getDailyReviewLimits())}
          </span>
          <span className="hb-memory-quota-hint">
            {todayQueueCount > 0
              ? `队列里还有 ${todayQueueCount} 张待复习`
              : '今天没有到期的卡片，森林很安静'}
          </span>
        </div>
        {/* 第 3 步：复习模式全部摊开 —— 不再藏在「更多 ▾」按钮后面多一次点击 */}
        <div className="hb-memory-more-modes">
            <button
              className="hb-memory-review-btn"
              onClick={() => setShowTodayQueue(v => !v)}
              title="展开今天的复习队列：按紧急度排好、每张卡写明为什么排这里，勾选后可以只复习选中的那些"
            >
              📋 今日队列（{todayQueueCount}）{showTodayQueue ? ' ▴' : ' ▾'}
            </button>
            <button
              className="hb-memory-review-btn"
              disabled={emergencyIds.length === 0}
              onClick={() => {
                if (emergencyIds.length === 0) return
                scrollReviewCardToTop()
                setCustomFilter(null)
                setPriorityIds(emergencyIds)
                setBatchReviewMode('batch')
                setShowBatchReview(true)
              }}
              title={emergencyIds.length > 0
                ? `直接复习最久逾期的 ${emergencyIds.length} 张（强制队列，不受每日上限约束）`
                : '当前没有逾期卡，不需要抢修'}
            >
              ⚡ 极限抢修{emergencyIds.length > 0 ? ` (${emergencyIds.length})` : ''}
            </button>
            <button className="hb-memory-review-btn" onClick={() => { scrollReviewCardToTop(); openReview('batch') }}>
              📚 批量复习
            </button>
            <button className="hb-memory-review-btn" onClick={() => { scrollReviewCardToTop(); openReview('upcoming') }}>
              🍋 仅松动
            </button>
            <button className="hb-memory-review-btn" onClick={() => { scrollReviewCardToTop(); openReview('litter') }}>
              🍂 落叶堆
            </button>
            <button className="hb-memory-review-btn" onClick={() => { scrollReviewCardToTop(); openReview('newLeaf') }}>
              🌱 今日待复习
            </button>
            <button
              className="hb-memory-review-btn hb-memory-explore-entry"
              onClick={() => { scrollReviewCardToTop(); setShowExplorePicker(true) }}
              title="跟随好奇心重温与发现，不占每日复习配额"
            >
              🧭 探索模式
            </button>
            <button className="hb-memory-review-btn" onClick={() => { scrollReviewCardToTop(); setShowCustomStudy(!showCustomStudy) }}>
              🎯 自定义复习
            </button>
            <button
              className="hb-memory-review-btn"
              onClick={() => { scrollReviewCardToTop(); setShowTreePicker(v => !v) }}
              title="挑一个主题树，只复习这个主题里现在该复习的卡（Anki 的 deck 切换）"
            >
              📚 按主题复习
            </button>
            {showTreePicker && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, width: '100%' }}>
                {treeNames.length === 0
                  ? <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>还没有主题树，先给卡片归个主题吧</span>
                  : treeNames.map(name => (
                      <button
                        key={name}
                        onClick={() => startTreeReview(name, name)}
                        style={{ fontSize: 12, padding: '4px 10px', borderRadius: 14, border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', cursor: 'pointer' }}
                      >
                        🌳 {name}
                      </button>
                    ))
                }
              </div>
            )}
        </div>

        {/* 今日队列面板（第 4 步）：队列原本只有一个数字，现在能展开、能勾选、能直接送进批量复习。
            走 priorityIds 强制队列 —— 顺序就是队列顺序，且不受每日上限封顶。 */}
        {showTodayQueue && (
          <TodayQueuePanel
            entries={todayQueue}
            blocks={blocks}
            onStart={(ids) => {
              if (ids.length === 0) return
              setCustomFilter(null)
              setPriorityIds(ids)
              setBatchReviewMode('batch')
              setShowBatchReview(true)
            }}
          />
        )}
        {/* 2026-10-20 精简第 1 步：删掉「📢 落叶堆N逾期 | 成熟度X% | 待复习N块」报警条 ——
            三个数字在「今天」卡与树网格里各有一份，这条只是再抄一遍。
            §14.2 ③：一条总建议 + 「明细」开关 —— 原来五条建议条各说一句，要读五遍才知道先干哪件 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <EcoStatusStrip advice={overallAdvice} />
          </div>
          <button
            className="hb-memory-section-btn"
            onClick={() => setShowDetailAdvice(v => !v)}
            title="展开后可见各区域（待复习 / 落叶堆 / 冻土 / 果仓）的分项建议"
          >
            {showDetailAdvice ? '收起明细 ▴' : '看明细 ▾'}
          </button>
        </div>
      </div>
      {/* 2026-10-20 精简第 1 步：删掉「🛡️ 守护记忆森林」危机面板。
          它的三个数字（逾期/将掉落/将冻结）分别已在「今天」卡的 ⚠️ 小卡、
          落叶堆行内「N天后冻结」倒计时里；抢救入口也在今天卡的「抢救逾期」。 */}

      {/* ===== 筛选面板 ===== */}
      {showFilterPanel && (
        <FilterPanel
          options={options}
          onUpdateOption={updateOption}
          onClose={() => setShowFilterPanel(false)}
          availableThemes={availableThemes}
          availableTags={availableTags}
        />
      )}

      {/* ===== 自定义复习面板 ===== */}
      {showCustomStudy && (
        <CustomStudyPanel
          blocks={blocks}
          tags={customTags}
          folder={customFolder}
          upcomingDays={customUpcomingDays}
          favoriteOnly={customFavorite}
          presets={customPresets}
          onTagsChange={setCustomTags}
          onFolderChange={setCustomFolder}
          onDaysChange={setCustomUpcomingDays}
          onFavoriteChange={setCustomFavorite}
          presetName={presetName}
          onPresetNameChange={setPresetName}
          onLoadPreset={(i) => {
            const p = customPresets[i]
            if (!p) return
            setCustomTags(p.filter.tags ? [...p.filter.tags] : [])
            setCustomFolder(p.filter.folder || '')
            setCustomUpcomingDays(p.filter.includeUpcomingDays ?? 0)
            setCustomFavorite(!!p.filter.favoriteOnly)
          }}
          onDeletePreset={(i) => {
            deleteCustomStudyPreset(i)
            setCustomPresets(getCustomStudyPresets())
          }}
          onSavePreset={() => {
            const name = presetName.trim() || `预设 ${customPresets.length + 1}`
            const res = saveCustomStudyPreset({
              name,
              filter: {
                tags: customTags.length ? [...customTags] : undefined,
                folder: customFolder || undefined,
                includeUpcomingDays: customUpcomingDays,
                favoriteOnly: customFavorite,
              },
            })
            if (res.ok) {
              setCustomPresets(getCustomStudyPresets())
              setPresetName('')
            } else {
              new Notice(res.reason || '保存预设失败')
            }
          }}
          onClose={() => setShowCustomStudy(false)}
          onStart={() => {
            const filter: CustomReviewFilter = {
              tags: customTags.length ? customTags : undefined,
              folder: customFolder || undefined,
              includeUpcomingDays: customUpcomingDays,
              favoriteOnly: customFavorite,
            }
            setCustomFilter(filter)
            setBatchReviewMode('batch')
            setShowCustomStudy(false)
            setShowBatchReview(true)
            // 自动滚动主列表到首个匹配卡片，便于回顾"对应位置"
            setTimeout(() => {
              const matchId = blocks.find(b => {
                const m = memoryMeta[b.id]
                if (filter.favoriteOnly && !b.isFavorite) return false
                if (filter.tags?.length) {
                  const bt = new Set((b.tags || []).map(t => (t || '').trim()).filter(Boolean))
                  if (!filter.tags.some(t => bt.has(t))) return false
                }
                if (filter.folder) {
                  if (!(b.filePath || '').includes(filter.folder)) return false
                }
                const upcomingDays = filter.includeUpcomingDays ?? 0
                if (upcomingDays > 0 && m) {
                  const days = ((m.nextReview || 0) - Date.now()) / TIME.MS_PER_DAY
                  if (!(days >= 0 && days <= upcomingDays)) return false
                }
                return true
              })?.id
              if (!matchId) return
              const el = document.querySelector(`.hb-memory-list-container [data-block-id="${matchId}"]`) as HTMLElement | null
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }, 0)
          }}
        />
      )}

      {/* ===== 养分 / 每日上限区（wrapper） ===== */}
      <ResourceControlPanel
        showDailyLimit={showDailyLimit}
        nutrients={nutrients}
        nutrientLog={nutrientLog}
        onDailyLimitClose={() => setShowDailyLimit(false)}
        onNewChange={(n) => { setDailyReviewLimits({ ...getDailyReviewLimits(), newLimit: n }); setDailyTick(t => t + 1) }}
        onReviewChange={(n) => { setDailyReviewLimits({ ...getDailyReviewLimits(), reviewLimit: n }); setDailyTick(t => t + 1) }}
        onBatchChange={(n) => { setBatchReviewSize(n); setDailyTick(t => t + 1) }}
        onEasyDaysChange={(d) => { setEasyDays(d); setDailyTick(t => t + 1) }}
        temperature={{
          /* 森林气温（原瞭望台温度计）：第 7 步并入养分卡内部，不再单独占一张卡。
             口径沿用瞭望台：50 为基线，今日复习占比越高越热（最多 +50），越久没复习越冷（最多 -50）。 */
          value: forestTemp,
          label: forestTempBand.label,
          color: forestTempBand.color,
        }}
      >
        {/* ===== 护林员日志（今日待复习队列） ===== */}
        <RangerLog
          blocks={blocks}
          memoryMeta={memoryMeta}
          litterData={litterData}
          onHarvest={handleHarvest}
          onViewAll={allReviewsScrollRef}
          onBatchReview={() => openReview('today')}
          sinkShallow={glacierSink.shallow}
          onBatchWater={handleBatchWater}
        />
      </ResourceControlPanel>

      {/* 2026-10-20 精简第 3 步：删掉「森林瞭望台」（11 段统计仪表板）与「⚖️ 均衡排程」。
          瞭望台里真正有用的两组卡（🚑 挽救回来 / ❄️ 快冻上）与下面各分区完全重复：
          快冻上的卡 = 落叶堆行内的「N 天后冻结」胶囊 + 顶部 banner；
          挽救回来的卡 = 复习日志里的一次事件，看历史请到「统计 / 日志」。
          均衡排程会改写全库 nextReview，属高风险低频操作，直接下线。 */}
      </CollapsibleGroup>

      <div id="hb-section-eco" className="hb-jump-anchor" />
      <CollapsibleGroup id="forest" title="🌳 我的森林 · 树 / 落叶 / 冻土 / 果仓" openSignal={forestOpenSignal}>
      {/* 2026-10-20 精简第 1 步：删掉「📊 生态数据」四指标条。
          成熟度在树卡与瞭望台各有一份、待复习项 = 今天卡主数字、连续复习在「今天」卡角标、
          果实总数在果仓 tab 与今天卡都有 —— 这里是把四处数字再抄一遍。 */}

      <div className="hb-memory-primary-card hb-memory-forest-card">
        <div className="hb-memory-section-header">
          <span className="hb-memory-section-title">🌳 森林概览</span>
          <span className="hb-memory-section-subtitle">你是这片记忆森林的园丁：浇水滋养 · 采摘果实 · 静待花开</span>
        </div>
        <div className="hb-memory-tree-grid">
          {computedForestData.trees.map((tree) => {
            const vitality = getTreeVitality(tree)
            // 时间流逝视觉：树内最后一次复习距今越久，沉睡程度越高
            const treeIdleDays = (() => {
              let last = 0
              for (const bid of (tree.blockIds || [])) {
                const m = memoryMeta[bid]
                if (m && m.lastReview) last = Math.max(last, m.lastReview)
              }
              if (last <= 0) {
                // 从未复习：用最老块的创建时间估计
                for (const bid of (tree.blockIds || [])) {
                  const b = blocks.find(bl => bl.id === bid)
                  if (b && b.createdAt) last = Math.max(last, b.createdAt)
                }
              }
              return last > 0 ? Math.floor((Date.now() - last) / TIME.MS_PER_DAY) : 999
            })()
            const treeDormant = treeIdleDays >= 30 ? 'withered' : treeIdleDays >= 14 ? 'sleeping' : null
            return (
            <div 
              key={tree.id} 
              className={`hb-memory-secondary-card${treeDormant ? ' hb-tree-dormant' : ''}`}
              style={treeDormant ? { opacity: treeDormant === 'withered' ? 0.66 : 0.82 } : undefined}
              onClick={() => handleTreeClick(tree)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div className="hb-memory-tree-name">{tree.name}</div>
                {treeDormant && (
                  <span title={treeDormant === 'withered' ? `已 ${treeIdleDays} 天未复习，树木枯木化` : `已 ${treeIdleDays} 天未复习，树木沉睡`}
                    style={{ fontSize: '12px', padding: '1px 7px', borderRadius: '10px', border: '1px solid', fontWeight: 600, color: treeDormant === 'withered' ? '#a16207' : '#64748b', borderColor: treeDormant === 'withered' ? '#a16207' : '#64748b', background: 'rgba(255,255,255,0.04)' }}>
                    {treeDormant === 'withered' ? '🥀 枯木' : '💤 沉睡'}
                  </span>
                )}
              </div>
              <div className="hb-memory-tree-health" style={{ color: getHealthColor(tree.health) }}>
                  成熟度 {tree.health}%
                </div>
              <div 
                style={{ display: 'inline-block', marginTop: '6px', padding: '2px 8px', fontSize: '11px', borderRadius: '10px', border: '1px solid', color: vitality.color, borderColor: vitality.color, background: 'rgba(255,255,255,0.04)' }}
                title="由开花/绿叶占比派生的生机状态"
              >
                {vitality.icon} {vitality.label}
              </div>
              <div className="hb-memory-tree-summary" title="规矩 B：一个块只出现在一个区域 —— 树上只挂树上状态的块，其余各回各的区域（松动枝 / 落叶堆 / 冻土 / 苔原），但计数仍留在树头">
                <span className="hb-memory-tree-summary-total">本主题 {tree.budCount + tree.leafCount + tree.flowerCount + tree.fruitCount + tree.yellowCount + tree.litterCount + tree.frozenCount + tree.thawCount} 块</span>
                <span className="hb-memory-tree-summary-item">🌳 树上 {tree.budCount + tree.leafCount + tree.flowerCount + tree.fruitCount}</span>
                {tree.yellowCount > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#a16207' }}>🍋 松动 {tree.yellowCount}</span>}
                {tree.litterCount > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#b45309' }}>🍂 掉落 {tree.litterCount}</span>}
                {tree.frozenCount > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#0891b2' }}>❄️ 冻结 {tree.frozenCount}</span>}
                {tree.thawCount > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#16a34a' }}>🌱 苔原 {tree.thawCount}</span>}
              </div>
              <div className="hb-memory-tree-stats" title="树上成长分布（成长是派生装饰，不占身份）">
                <div className="hb-memory-tree-stat-item">
                  <span className="hb-memory-tree-stat-icon">🌱</span>
                  <span className="hb-memory-tree-stat-label">嫩芽</span>
                  <span className="hb-memory-tree-stat-value">{tree.budCount}</span>
                </div>
                <div className="hb-memory-tree-stat-item">
                  <span className="hb-memory-tree-stat-icon">🌿</span>
                  <span className="hb-memory-tree-stat-label">新叶</span>
                  <span className="hb-memory-tree-stat-value">{tree.leafCount}</span>
                </div>
                <div className="hb-memory-tree-stat-item">
                  <span className="hb-memory-tree-stat-icon">🌸</span>
                  <span className="hb-memory-tree-stat-label">开花</span>
                  <span className="hb-memory-tree-stat-value">{tree.flowerCount}</span>
                </div>
                <div className="hb-memory-tree-stat-item">
                  <span className="hb-memory-tree-stat-icon">🍎</span>
                  <span className="hb-memory-tree-stat-label">果实</span>
                  <span className="hb-memory-tree-stat-value">{tree.fruitCount}</span>
                </div>
              </div>
            </div>
          )}
        )}
        </div>
      </div>

      <div className="hb-memory-primary-card hb-memory-swamp-card">
        <div className="hb-memory-section-header">
          <span className="hb-memory-section-title">🪴 野生灌木丛</span>
          <button className="hb-memory-section-btn" onClick={() => {
            const wildIds = blocks.filter(b => isWildBlock(b)).map(b => b.id)
            if (wildIds.length === 0) {
              showEmotionFeedback('encouragement', '灌木丛中没有待浇水的卡片', '🪴')
              return
            }
            handleBatchWater(wildIds)
          }}>🌱 批量浇水</button>
        </div>
        <div className="hb-memory-bush-row">
          {/* §14.2 ②：灌木丛不再单列一套统计 —— 改用与主题树**同一个**「树头摘要」格式：
              同一套词汇、同一处口径，也不再和树头计数比着看两套数。 */}
          {(() => {
            const onTree = bushStats.seedling + bushStats.leaf + bushStats.flower + bushStats.fruit
            const total = onTree + bushStats.yellowLeaf + bushStats.fallenLeaf + bushStats.ice + bushStats.thaw
            return (
              <div className="hb-memory-tree-summary" title="灌木丛 = 没有主题归属的高亮块（含 legacy 未分类），口径与主题树一致">
                <span className="hb-memory-tree-summary-total">共 {total} 块</span>
                <span className="hb-memory-tree-summary-item">🌳 树上 {onTree}</span>
                {bushStats.yellowLeaf > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#a16207' }}>🍋 松动 {bushStats.yellowLeaf}</span>}
                {bushStats.fallenLeaf > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#b45309' }}>🍂 掉落 {bushStats.fallenLeaf}</span>}
                {bushStats.ice > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#0891b2' }}>❄️ 冻结 {bushStats.ice}</span>}
                {bushStats.thaw > 0 && <span className="hb-memory-tree-summary-item" style={{ color: '#16a34a' }}>🌱 苔原 {bushStats.thaw}</span>}
              </div>
            )
          })()}
          <button className="hb-memory-bush-detail-btn" onClick={() => {
            const wildBlocks = blocks.filter(b => isWildBlock(b))
            if (wildBlocks.length === 0) {
              showEmotionFeedback('encouragement', '灌木丛中没有卡片', '🪴')
              return
            }
            // 构建虚拟灌木丛树节点，打开详情抽屉
            const wildTree: TreeNode = {
              id: 'wild',
              name: '野生灌木丛',
              health: 100,
              leafCount: bushStats.leaf,
              fruitCount: bushStats.fruit,
              litterCount: bushStats.fallenLeaf,
              budCount: bushStats.seedling,
              flowerCount: bushStats.flower,
              yellowCount: bushStats.yellowLeaf,
              frozenCount: bushStats.ice,
              thawCount: bushStats.thaw,
              blockIds: wildBlocks.map(b => b.id),
              status: 'tree'
            }
            setSelectedTree(wildTree)
          }}>进入详情</button>
        </div>
      </div>

      {/* §14.2 ②：原「全局新叶堆」+「松动枝」合并为一块 —— 两者本来渲染的
          today / upcoming 就有重叠，同一个块出现在两张卡里正是规矩 B 要消灭的东西。 */}
      <div className="hb-memory-primary-card hb-memory-leaves-card">
        <div className="hb-memory-section-header">
            <span className="hb-memory-section-title">🌱 今日待复习</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="hb-memory-section-btn" onClick={() => { setBatchReviewMode('newLeaf'); setCustomFilter(null); setShowBatchReview(true) }}>
                📚 批量复习
              </button>
              <button className="hb-memory-section-btn" onClick={() => { setBatchReviewMode('upcoming'); setCustomFilter(null); setShowBatchReview(true) }}>
                🍋 仅松动
              </button>
              <button className="hb-memory-section-btn" onClick={() => {
              const newLeafIds = [...litterData.today, ...litterData.upcoming].map(item => item.blockId)
              if (newLeafIds.length === 0) {
                showEmotionFeedback('encouragement', '今日待复习为空', '🌱')
                return
              }
              handleBatchWater(newLeafIds)
            }}>⚡ 批量浇水</button>
          </div>
        </div>
        {showDetailAdvice && <EcoStatusStrip advice={newLeafAdvice} />}
        <div className="hb-memory-list-container">
          {(litterData.today.length > 0 || litterData.upcoming.length > 0) ? (
            /* 第 2 步：改用统一三行卡片行 —— 整卡点击 = 复习，浇水/采摘/冻结收进右上角 ⋯ */
            <div className="hb-eco-row-list">
            {[...litterData.today, ...litterData.upcoming].slice(0, 10).map((item) => (
              <div key={item.blockId} data-block-id={item.blockId}>
                <EcoCardRow
                  badge={
                    item.status === 'new'
                      ? { text: '新卡', color: '#0ea5e9', background: 'rgba(14,165,233,0.12)' }
                      : item.status === 'today'
                        ? { text: '今天到期', color: '#16a34a', background: 'rgba(34,197,94,0.12)' }
                        : { text: '即将到期', color: '#a16207', background: 'rgba(234,179,8,0.14)' }
                  }
                  meta={item.block.theme || '未分类'}
                  title={item.block.title || item.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)}
                  fullText={item.block.content}
                  strength={growthStrengthText(memoryMeta[item.blockId])}
                  actions={[
                    { label: '浇水复习', onClick: () => handleWater(item.blockId) },
                    { label: '采摘收藏', onClick: () => handleHarvest(item.blockId) },
                    { label: '冻结封存', onClick: () => handleSeal(item.blockId) },
                  ]}
                  onOpen={() => handleWater(item.blockId)}
                  openHint="点击复习这张卡"
                  accent="#22c55e"
                />
              </div>
            ))}
            </div>
          ) : (
            <div className="hb-memory-empty-list">
              <span className="hb-memory-empty-icon">🌱</span>
              <span>暂无待复习卡片</span>
              <span className="hb-memory-empty-hint">试着创建一张新高亮卡片，开始你的记忆森林之旅</span>
            </div>
          )}
        </div>
      </div>

      <div className="hb-memory-primary-card hb-memory-overdue-card">
        <div className="hb-memory-section-header">
            <span className="hb-memory-section-title">🍂 全局落叶堆</span>
            <div className="hb-memory-section-actions">
              <button className="hb-memory-section-btn" onClick={() => { setBatchReviewMode('litter'); setCustomFilter(null); setShowBatchReview(true) }}>
                📚 批量复习
              </button>
            <button className="hb-memory-section-btn" onClick={() => handleBatchWater(litterData.overdue.map(item => item.blockId))}>🌱 批量浇水</button>
            <button className="hb-memory-section-btn" onClick={() => handleBatchFreeze(litterData.overdue.map(item => item.blockId))}>❄️ 批量冻结</button>
          </div>
        </div>
        {showDetailAdvice && <EcoStatusStrip advice={litterAdvice} />}
        {freezeRiskSoon > 0 && (
          <div className="hb-freeze-risk-banner" style={{ color: '#b45309', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.4)', borderRadius: 8, padding: '6px 10px', margin: '0 0 8px', fontSize: 13 }}>
            ⏳ {freezeRiskSoon} 片落叶即将冻结（≤7天内），复习它们可化为养分、避免冰封
          </div>
        )}
        <div className="hb-memory-list-container">
          {litterData.overdue.length > 0 ? (groupLitterOverdue(litterData.overdue, glacierSink.shallow).map(g => (
              <React.Fragment key={g.label}>
                <div className="hb-memory-list-group-title" style={{ fontSize: 11, fontWeight: 700, color: g.tone, padding: '6px 2px 4px' }}>
                  {g.label}（{g.items.length}）
                </div>
                {/* 第 2 步：统一三行卡片行。整卡点击 = 复习；五个原本的 emoji 方块
                    （🌱🍎❄️⏰🫧）全部改成 ⋯ 菜单里的文字项。 */}
                <div className="hb-eco-row-list">
                {g.items.slice(0, 10).map((item) => {
                  const d = daysUntilFreeze(item.fallenAt, glacierSink.shallow)
                  const riskColor = d <= 3 ? '#ef4444' : d <= 7 ? '#f59e0b' : '#94a3b8'
                  const postponeLeft = 3 - (postponeCounts[item.blockId] || 0)
                  const overdueDays = item.daysOverdue || 0
                  // 逾期越久徽标越刺眼（原 overdueBadgeStyle 的三档语义，搬到 badge 上，
                  // 尺寸交给 CSS 统一，不再随天数放大挤行）
                  const badgeTone = overdueDays > glacierSink.shallow
                    ? { color: '#dc2626', background: 'rgba(220,38,38,0.14)' }
                    : overdueDays >= 8
                      ? { color: '#b45309', background: 'rgba(245,158,11,0.16)' }
                      : { color: '#a16207', background: 'rgba(245,158,11,0.08)' }
                  return (
                    <div key={item.blockId} data-block-id={item.blockId}>
                      <EcoCardRow
                        badge={
                          item.isLearning
                            ? { text: '刚开始学', color: '#0ea5e9', background: 'rgba(14,165,233,0.12)' }
                            : { text: `逾期 ${overdueDays} 天`, ...badgeTone }
                        }
                        meta={`${item.block.theme || '未分类'} · ${item.block.title ? '' : '无标题'}`}
                        title={item.block.title || item.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)}
                        fullText={item.block.content}
                        strength={growthStrengthText(memoryMeta[item.blockId])}
                        risk={d > 0 && d <= 10
                          ? { text: `${d} 天后冻结`, color: riskColor, hint: `逾期满 ${glacierSink.shallow} 天会冻上（解冻需 5 养分/张；天数可在「设置 → ❄️ 冻土节奏」里改）` }
                          : undefined}
                        actions={[
                          { label: '浇水复习', onClick: () => handleWater(item.blockId) },
                          { label: '采摘收藏', onClick: () => handleHarvest(item.blockId) },
                          { label: '冻结封存', onClick: () => handleSeal(item.blockId) },
                          { label: '推迟复习', hint: `剩余 ${postponeLeft}/3 次`, disabled: postponeLeft <= 0, onClick: () => handlePostpone(item.blockId) },
                          { label: '养分抢救', hint: `${RESCUE_COST} 养分 · 重置冻结倒计时`, disabled: nutrients < RESCUE_COST, onClick: () => handleRescue(item.blockId) },
                        ]}
                        onOpen={() => handleWater(item.blockId)}
                        openHint="点击复习这张卡"
                        accent={getOverdueBorderColor(item.daysOverdue || 0)}
                      />
                    </div>
                  )
                })}
                </div>
              </React.Fragment>
            ))
          ) : (
            <div className="hb-memory-empty-list">
              <span className="hb-memory-empty-icon">🍂</span>
              <span>暂无逾期落叶</span>
              <span className="hb-memory-empty-hint">保持良好复习节奏，落叶堆空空如也就是最好的状态</span>
            </div>
          )}
        </div>
      </div>

      <div className="hb-memory-bottom-cards">
        {/* 冻土区 */}
        <PermafrostZone
          glacierData={glacierData}
          nutrients={nutrients}
          sinkDays={glacierSink}
          tundraItems={tundraItems}
          onReviewTundra={handleWater}
          strengthOf={(id) => growthStrengthText(memoryMeta[id])}
          onMelt={(blockId) => {
            // 融化：从冻土移除 → 重置frozenLevel → 触发复习
            persistGlacier(prev => ({
              ...prev,
              frozenBlocks: prev.frozenBlocks.filter(f => f.blockId !== blockId)
            }))
            const meta = memoryMeta[blockId]
            if (meta) {
              // 融化后回到**真实处境**：nextReview 仍逾期就是"掉落"，否则按 R 落树上档
              handleUpdateMeta(blockId, {
                ...meta,
                frozenLevel: 'none',
                fallenAt: null,
                currentState: computeStatus(meta, blocks.find(b => b.id === blockId)?.createdAt ?? Date.now())
              })
            }
            handleWater(blockId)
          }}
          onSeal={(blockId) => {
            const block = blocks.find(b => b.id === blockId)
            if (block) {
              const now = Date.now()
              persistGlacier(prev => ({
                ...prev,
                frozenBlocks: prev.frozenBlocks.filter(f => f.blockId !== blockId),
                monuments: [...prev.monuments, { blockId, block, title: block.title || '封存块', sealedAt: now }]
              }))
            }
          }}
          onBatchMelt={() => {
            const result = glacierActions.batchMelt()
            if (result.success && result.meltedCount > 0) {
              showEmotionFeedback('success', `批量解冻了 ${result.meltedCount} 个卡片！`, '💧')
            } else {
              showEmotionFeedback('encouragement', '冻土层中没有可解冻的卡片', '❄️')
            }
          }}
          onDrill={() => {
            const frozen = glacierActions.drillRandom()
            if (frozen) {
              handleWater(frozen.blockId)
              showEmotionFeedback('success', '随机钻探成功！', '✨')
            } else {
              showEmotionFeedback('encouragement', '冻土层中没有可钻探的卡片', '❄️')
            }
          }}
          onOpenMonument={() => {
            if (glacierData.monuments.length > 0) {
              showEmotionFeedback('success', `冻土区共有 ${glacierData.monuments.length} 座纪念碑`, '🗿')
            } else {
              showEmotionFeedback('encouragement', '暂无纪念碑，封存卡片到冻土可创建', '🗿')
            }
          }}
          onThaw={handleThaw}
          onUpdateNutrients={handleUpdateNutrients}
          showAdvice={showDetailAdvice}
        />

        {/* 果藏 */}
        <FruitStorageZone
          storageData={fruitStorageData}
          waitingFruits={ripeUnpicked}
          onUseTool={handleUseTool}
          onRemoveFruit={removeFruitFromStorage}
          onInsertNote={handleInsertNote}
          onSow={handleSow}
          onPick={handleHarvest}
          collapsed={!!collapsedSections.fruit}
          onToggleCollapse={() => toggleSection('fruit')}
          showAdvice={showDetailAdvice}
        />
      </div>
      </CollapsibleGroup>

      {/* 树详情抽屉 */}
      {selectedTree && (
        <TreeDetailDrawer
          tree={selectedTree}
          blocks={getTreeBlocks(selectedTree.id)}
          health={selectedTree.health}
          memoryMeta={memoryMeta}
          onClose={handleCloseTreeDetail}
          onWater={handleQuickWater}
          onReview={handleQuickReview}
        />
      )}

      {reviewingBlock && (
        <InlineReviewModal
          reviewingBlock={reviewingBlock}
          memoryMeta={memoryMeta}
          onClose={() => setReviewingBlock(null)}
          onReview={handleReview}
          onSetFrozenLevel={handleSetFrozenLevel}
          roundNote={formatRoundNote(todayRatedCount, todayQueueCount)}
          recallFirst={pluginSettings?.reviewRecallFirst === true}
        />
      )}

      {/* 🧭 探索模式：种子选择弹窗 */}
      {showExplorePicker && (
        <ExploreModal
          onPick={startExplore}
          onClose={() => setShowExplorePicker(false)}
        />
      )}

      {/* 🧭 探索复习：复用 InlineReviewModal 的谜面→揭晓交互（不占每日配额） */}
      {exploreQueue.length > 0 && (() => {
        const exploreBlock = blocks.find(b => b.id === exploreQueue[exploreIndex])
        if (!exploreBlock) return null
        const seedMeta = EXPLORE_SEEDS.find(s => s.mode === exploreMode)
        return (
          <InlineReviewModal
            reviewingBlock={exploreBlock}
            memoryMeta={memoryMeta}
            onClose={closeExplore}
            onReview={handleExploreReview}
            onSetFrozenLevel={handleSetFrozenLevel}
            exploreMode
            exploreHint={seedMeta ? `${seedMeta.icon} ${seedMeta.title} · ${seedMeta.prompt}` : undefined}
            exploreProgress={exploreQueue.length > 1 ? `${exploreIndex + 1} / ${exploreQueue.length}` : undefined}
          />
        )
      })()}

      {/* 批量复习/随机复习弹窗 */}
      {showBatchReview && (
        <BatchReviewModal
          blocks={blocks}
          memoryMeta={memoryMeta}
          onClose={() => {
            setShowBatchReview(false)
            // 关门即清强制队列：`priorityIds` 只在「极限抢修/均衡负载/标签桥」那一次有效，
            // 留着会被下一次打开的任何模式误用（旧行为下"用完抢修再点批量复习"队列还是抢修那几张）
            setPriorityIds([])
            setTodayOrder('default')
            setReviewSessionLimit(null)
          }}
          onReview={handleBatchReview}
          onNutrientGain={handleBatchNutrientGain}
          currentNutrients={nutrients}
          onSetFrozenLevel={handleSetFrozenLevel}
          mode={batchReviewMode}
          treeReviewName={treeReviewName}
          todayOrder={todayOrder}
          sinkShallow={glacierSink.shallow}
          sessionLimit={reviewSessionLimit ?? undefined}
          sessionGrowth={sessionGrowth}
          batchSize={getBatchReviewSize()}
          randomCount={getBatchReviewSize()}
          filter={customFilter ?? undefined}
          priorityIds={priorityIds.length ? priorityIds : undefined}
          dailyCounts={customFilter ? undefined : getDailyReviewCounts()}
          dailyLimits={customFilter ? undefined : getDailyReviewLimits()}
          // 撤销：只有真的存在可撤销快照时才给按钮，避免摆一颗点了没反应的死按钮
          onUndo={canUndo(undoSnap, Date.now()) ? undoLastReview : undefined}
          undoText={undoButtonText(undoSnap)}
        />
      )}

      {/* 成就面板 */}
      {showAchievements && (
        <AchievementsPanel
          achievements={achievements}
          onClose={() => setShowAchievements(false)}
        />
      )}

      {/* 隐喻说明模态框 */}
      {showMetaphorModal && (
        <MetaphorModal
          items={forestMetaphors.items}
          title={forestMetaphors.title}
          description={forestMetaphors.description}
          onClose={() => setShowMetaphorModal(false)}
        />
      )}

      {emotionFeedback && (
        <div className="hb-memory-feedback" style={emotionFeedback.type === 'warning' ? { borderColor: '#ef4444', color: '#ef4444', background: 'rgba(239,68,68,0.12)' } : undefined}>
          <span className="hb-memory-feedback-emoji">{emotionFeedback.emoji}</span>
          <span className="hb-memory-feedback-message">{emotionFeedback.message}</span>
        </div>
      )}
    </div>
  )
}

