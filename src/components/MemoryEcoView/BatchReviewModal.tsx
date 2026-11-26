import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { HighlightBlock } from '../../types'
import { TIME } from '../../constants'
import { ReviewQuality, ReviewDifficulty, MemoryMeta, LeafState, BlockStatus, STATUS_CONFIG, GROWTH_STAGE_CONFIG, computeStatus, computeOverdueDays, getGrowthStage, DailyReviewLimits, DailyReviewCounts, FrozenLevel, nextStageHint } from './types'
import { QUALITY_R_THRESHOLDS } from './constants'
import { isLeech, computeCardRetentionProbability, computeExpectedForgetDate } from './utils/retention'
import { buildTodayQueue, TodayQueueOrder, TodayQueueTier } from './utils/reviewQueue'
import { formatRoundProgress } from './utils/reviewProgress'
import { getLeechThreshold } from '../../core/memory/analyticsStorage'
import { EcoCardCorner } from './EcoCard'
import { ProgressBar } from '../gamification/ProgressBar'
import { getTodayString, toLocalDateStr } from '../../utils/date'
import { getMemoryService } from '../../services/memoryService'
import { safeTags } from '../../core/schemaGuards'

// 自定义复习（Custom Study）筛选条件
export interface CustomReviewFilter {
  tags?: string[]        // 按标签集中复习（命中任一即纳入）
  folder?: string        // 按目录集中复习（filePath 的目录部分精确匹配）
  includeUpcomingDays?: number  // 提前复习窗口：0=仅逾期/新卡；N=额外纳入 N 天内到期
  favoriteOnly?: boolean         // 仅复习收藏的高亮块
}

// 取文件路径的目录部分（跨平台，Obsidian 路径多为 /）
export function getBlockDir(filePath: string): string {
  if (!filePath) return ''
  const norm = filePath.replace(/\\/g, '/')
  const idx = norm.lastIndexOf('/')
  return idx >= 0 ? norm.slice(0, idx) : ''
}

// 自定义复习（Custom Study）筛选：在已排除“今天已复习/冻结”的候选上，
// 按标签命中任一、目录精确匹配、以及“提前复习 N 天内到期”窗口过滤。
// 纯函数，便于单测。新卡(无 meta) 一律纳入；有 meta 者需满足 nextReview <= now + 窗口。
export function customReviewFilter(
  candidates: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  filter: CustomReviewFilter
): HighlightBlock[] {
  const now = Date.now()
  const upcomingMs = (filter.includeUpcomingDays ?? 0) * TIME.MS_PER_DAY
  return candidates.filter(b => {
    const meta = memoryMeta[b.id]
    if (filter.favoriteOnly && !b.isFavorite) return false
    if (filter.tags && filter.tags.length) {
      const bt = b.tags || []
      if (!bt.some(t => filter.tags!.includes(t))) return false
    }
    if (filter.folder && getBlockDir(b.filePath) !== filter.folder) return false
    if (meta) {
      const dueAt = meta.nextReview || 0
      if (dueAt > now + upcomingMs) return false
    }
    return true
  })
}

// 每日新卡 / 复习上限（#4）：在已构建的待复习队列上施加“当日剩余配额”封顶。
// 规则（对齐 Anki）：
//  - 逾期（落叶）卡片不封顶，必须复习，始终纳入；
//  - 新卡（reviewCount===0 / 无 meta）受 newLimit 限制；
//  - 已学卡片的再次复习受 reviewLimit 限制；
//  - 任一配额耗尽则后续同类卡片被剔除（capped=true），但保留原队列顺序/优先级。
// 纯函数，便于单测。limits 中 0 表示不限（对应配额 Infinity）。
export function applyDailyLimit(
  queue: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  counts: DailyReviewCounts,
  limits: DailyReviewLimits
): { queue: HighlightBlock[]; capped: boolean; newUsed: number; reviewUsed: number } {
  const now = Date.now()
  const newQuota = limits.newLimit > 0 ? Math.max(0, limits.newLimit - counts.newCount) : Infinity
  const reviewQuota = limits.reviewLimit > 0 ? Math.max(0, limits.reviewLimit - counts.reviewCount) : Infinity
  let newUsed = 0
  let reviewUsed = 0
  let capped = false
  const result: HighlightBlock[] = []
  for (const b of queue) {
    const meta = memoryMeta[b.id]
    const isOverdue = !!meta && meta.nextReview > 0 && meta.nextReview < now
    const isLearning = !!meta && !!meta.learningKind
    if (isOverdue || isLearning) {
      result.push(b) // 逾期卡 / 学习中卡不封顶
      continue
    }
    const isNew = !meta || (meta.reviewCount ?? 0) === 0
    if (isNew) {
      if (newUsed < newQuota) { result.push(b); newUsed++ }
      else capped = true
    } else {
      if (reviewUsed < reviewQuota) { result.push(b); reviewUsed++ }
      else capped = true
    }
  }
  return { queue: result, capped, newUsed, reviewUsed }
}

interface BatchReviewModalProps {
  blocks: HighlightBlock[]
  memoryMeta: Record<string, MemoryMeta>
  onClose: () => void
  onReview: (blockId: string, quality: ReviewQuality, difficulty: ReviewDifficulty) => void
  onNutrientGain?: (amount: number, source: string) => void
  currentNutrients?: number  // 当前总养分（用于里程碑检测）
  mode: 'today' | 'batch' | 'random' | 'newLeaf' | 'litter' | 'upcoming' | 'emergency' | 'tagBridge' | 'tree'  // 今天的复习/批量/随机/新叶堆/落叶堆/即将逾期/极限抢修/标签桥/按主题复习
  /** 「按主题复习」选中的主题名，仅 mode==='tree' 时显示于标题 */
  treeReviewName?: string
  /** §14.3：「今天的复习」的顺序策略。default = 紧急度梯子；overdueFirst = 逾期整体提前（「抢救逾期」入口） */
  todayOrder?: TodayQueueOrder
  /** §14.3：逾期分档边界（= 掉落满多少天沉入冻土），与落叶堆分组同源，来自设置「冻土节奏」 */
  sinkShallow?: number
  batchSize?: number  // 批量模式时每批数量
  randomCount?: number  // 随机模式时抽取数量
  filter?: CustomReviewFilter  // 自定义复习筛选（提供时优先于 mode 的队列构建规则，且不封顶）
  priorityIds?: string[]  // 智能队列（极限抢修/均衡负载/标签桥）强制复习列表：提供时覆盖 mode 的队列构建，且不封顶
  dailyCounts?: DailyReviewCounts  // 当日已用计数（自定义复习时为 undefined，即不封顶）
  dailyLimits?: DailyReviewLimits  // 当日上限配置（0 = 不限）
  onSetFrozenLevel?: (blockId: string, level: FrozenLevel) => void  // #5：困难卡暂缓/恢复
  /** 本次强制张数（「先救 5 张」等小剂量入口用）；缺省跟随 batchSize */
  sessionLimit?: number
  /** 本次会话里真正跨过成长阈值的增量，用于完成页的「成长结算」 */
  sessionGrowth?: { blooms: number; fruits: number }
  /**
   * 撤销上一次评分（2026-11-16）。**传了才出按钮** —— 没有可撤销对象时不该摆一颗死按钮。
   * 回滚范围：只回滚卡片自己的记忆曲线；今日已评 / 养分 / 连续天数不回滚。
   */
  onUndo?: () => void
  /** 撤销按钮文案（建议带卡名，多卡场景防撤错对象） */
  undoText?: string
}

/**
 * 默认会话张数（2026-11-05 拍板）：
 * - `today` 默认 **0 = 全部**（只受每日上限约束），不再被「批量数量」悄悄封顶；
 * - `random` 用随机数量；
 * - 其他模式沿用「批量数量」；
 * - 显式 `sessionLimit`（「先救 5 张」）优先。
 * 抽成纯函数是为了让这条口径有单测兜住，不再靠人肉记得。
 */
export function defaultSessionSize(
  mode: BatchReviewModalProps['mode'],
  opts: { sessionLimit?: number; batchSize?: number; randomCount?: number },
): number {
  if (mode === 'random') return opts.randomCount ?? 10
  if (opts.sessionLimit !== undefined) return opts.sessionLimit
  return mode === 'today' ? 0 : (opts.batchSize ?? 10)
}

export const BatchReviewModal: React.FC<BatchReviewModalProps> = ({
  blocks,
  memoryMeta,
  onClose,
  onReview,
  onNutrientGain,
  currentNutrients = 0,
  mode,
  todayOrder = 'default',
  sinkShallow,
  batchSize = 10,
  randomCount = 10,
  filter,
  priorityIds,
  dailyCounts,
  dailyLimits,
  onSetFrozenLevel,
  treeReviewName,
  sessionLimit,
  sessionGrowth,
  onUndo,
  undoText,
}) => {
  const [reviewQueue, setReviewQueue] = useState<HighlightBlock[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [reviewStats, setReviewStats] = useState({ mastered: 0, review: 0, hard: 0, forget: 0 })
  const [isComplete, setIsComplete] = useState(false)
  const [showAnswer, setShowAnswer] = useState(false)
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(new Set())
  /**
   * 上一次评分（撤销用）：撤销时要把本次会话的统计一起退掉 ——
   * 否则完成页写着"这次 3 张完美"，其中一张其实已被撤销。
   */
  const lastReviewRef = useRef<{ blockId: string; quality: ReviewQuality } | null>(null)
  const [capInfo, setCapInfo] = useState<{ capped: boolean; newUsed: number; reviewUsed: number }>({ capped: false, newUsed: 0, reviewUsed: 0 })
  // 本次复习数量（会话级覆盖）：0 = 全部（不做数量截断，只受每日上限约束）；>0 抽取该数量。
  // 2026-11-05 拍板：「今天的复习」默认做完全部队列（像 Anki 的 Due），不再被「批量数量」悄悄封顶；
  // batchSize 只服务 batch/随机等模式，「先救 5 张」用 sessionLimit 显式覆盖。
  const [sessionSize, setSessionSize] = useState<number>(
    () => defaultSessionSize(mode, { sessionLimit, batchSize, randomCount }),
  )
  // 是否已确认开始（配置阶段 → 复习阶段）。确认后数量锁定，不可中途修改，但可随时退出。
  // §v3：**默认直接开始** —— 原先每次点「开始复习」都要先过一遍数量配置屏，
  // 而一流闪卡是点一下就进第一张卡。数量默认取推荐值（见下方 take 兜底），
  // 想改就点复习屏顶部那个「⚙ 改数量」回到配置屏（setStarted(false)）。
  const [started, setStarted] = useState(true)

  // ——— 养分追踪 & 连击系统 ———
  const [totalNutrients, setTotalNutrients] = useState(0)
  const [nutrientCombo, setNutrientCombo] = useState(0)
  const [maxCombo, setMaxCombo] = useState(0)
  const [nutrientToast, setNutrientToast] = useState<{ amount: number; combo: number } | null>(null)
  const nutrientToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 养分里程碑（以 100 为槛）
  const NUTRIENT_MILESTONES = [100, 250, 500, 750, 1000]
  const getMilestonesReached = (start: number, gained: number): number[] => {
    return NUTRIENT_MILESTONES.filter(m => start < m && start + gained >= m)
  }

  // 计算单次复习养分收益
  const calcNutrientGain = useCallback((block: HighlightBlock, quality: ReviewQuality, combo: number): number => {
    const { isOverdue } = computeState(block)
    // 基础收益：逾期落叶分解 8，正常复习 5
    let base = isOverdue ? 8 : 5
    // 质量加成：掌握+2，良好+1，困难0，忘记0
    if (quality === 'mastered') base += 2
    else if (quality === 'review') base += 1
    // 连击加成：每积攒 3 连击 +1（忘记重置）
    const comboBonus = Math.floor(combo / 3)
    return base + comboBonus
  }, [])

  // 清理养分动画计时器
  useEffect(() => {
    return () => {
      if (nutrientToastTimerRef.current) clearTimeout(nutrientToastTimerRef.current)
    }
  }, [])

  // 逾期判定：走**唯一实现** computeOverdueDays（本地日期 0 点边界）。
  // 卡片长什么样（身份/成长）由 getBlockStatus / getGrowthStage 回答，不再混在一个函数里。
  const computeState = (block: HighlightBlock): { isOverdue: boolean } => {
    const meta = memoryMeta[block.id]
    if (!meta) return { isOverdue: false }
    return { isOverdue: computeOverdueDays(meta, block.createdAt) > 0 }
  }
  // 队列筛选也统一走**新身份**（computeStatus）—— 旧 LeafState 口径自此退役，
  // 避免"堆里按旧键筛、卡片按新键显示"两套尺子。
  const getBlockStatus = (block: HighlightBlock): BlockStatus =>
    computeStatus(memoryMeta[block.id] ?? {}, block.createdAt)
  /** 是否已长成果实（成长阶段派生，与身份无关） */
  const isFruitBlock = (block: HighlightBlock): boolean =>
    getGrowthStage(memoryMeta[block.id] ?? {}) === "fruit" || !!memoryMeta[block.id]?.fruitProtected

  // 构建复习队列（纯函数化）：供配置阶段计算候选数 & 确认后构建实际队列复用。
  // take = 抽取数量（0/负数语义由调用方转换为 Infinity）；返回 { queue, capResult }
  const buildQueue = useCallback((take: number): { queue: HighlightBlock[]; capResult: { capped: boolean; newUsed: number; reviewUsed: number } } => {
    const today = new Date()
    // 本地时区日期（与 toLocalDateStr(meta.lastReview) 同口径）：修复 UTC 口径在东八区清晨(0-8点)漏过滤「今天已复习」卡的问题
    const todayStr = toLocalDateStr(today.getTime())
    let queue: HighlightBlock[] = []

    const baseFiltered = blocks.filter(b => {
      const meta = memoryMeta[b.id]
      // 排除冻结的卡片
      if (meta && meta.frozenLevel !== 'none' && meta.frozenLevel !== undefined) return false
      // 排除今天已复习的卡片（学习中卡除外，否则学习步骤无法在同天重现）
      if (meta?.lastReview && !meta.learningKind) {
        const lastReviewDate = toLocalDateStr(meta.lastReview)
        if (lastReviewDate === todayStr) return false
      }
      return true
    })

    // 智能队列（极限抢修/均衡负载/标签桥）：priorityIds 提供时强制按序复习，覆盖 mode 规则
    const isPriority = !!(priorityIds && priorityIds.length)
    const isCustom = !!(filter && (filter.tags?.length || filter.folder || (filter.includeUpcomingDays ?? 0) > 0))
    // id → 块：强制队列与「今天的复习」都要按 id 还原，提到分支外只建一次
    const byId = new Map(blocks.map(b => [b.id, b]))
    if (isPriority) {
      queue = priorityIds!
        .map(id => byId.get(id))
        .filter((b): b is HighlightBlock => !!b && baseFiltered.includes(b))
    } else if (isCustom) {
      // Q2 修复：自定义复习/立即抢修此前忽略「本次复习数量」，现与 baseFiltered 其他分支一致遵守 take
      queue = customReviewFilter(baseFiltered, memoryMeta, filter!).slice(0, take)
    } else if (mode === 'batch') {
      const filtered = baseFiltered.filter(b => {
        const meta = memoryMeta[b.id]
        if (!meta) return true
        if (isFruitBlock(b) && !computeState(b).isOverdue) return false
        return true
      })
      // B4：留存概率低的卡排在最前，强化间隔重复优先复习
      // §v3 质量档退役：直接比 R(t) 阈值（低于 normal 阈值 = 原「普通」档），不再经三档分档
      const qOrder = (id: string) => {
        const r = computeCardRetentionProbability(memoryMeta[id])
        if (r < 0 || r < QUALITY_R_THRESHOLDS.good) return 0
        if (r < QUALITY_R_THRESHOLDS.good) return 1
        return 2
      }
      queue = [...filtered].sort((a, b) => qOrder(a.id) - qOrder(b.id)).slice(0, take)
    } else if (mode === 'today') {
      // §14.3「今天的复习」：分档与排序全部走纯函数 buildTodayQueue（与落叶堆分组同一套边界），
      // 这里只负责把 entry 还原成块。take 仍然生效 —— 与"极限抢修"那种 priorityIds 强制队列不同，
      // 主队列必须尊重用户设的「本次复习数量」和每日上限。
      queue = buildTodayQueue(baseFiltered, memoryMeta, { sinkShallow, order: todayOrder })
        .map(e => byId.get(e.blockId))
        .filter((b): b is HighlightBlock => !!b)
        .slice(0, take)
    } else if (mode === 'newLeaf') {
      queue = baseFiltered.filter(b => {
        // 新叶堆 = 嫩芽 + 树上还没长成果实的块（成长阶段由 getGrowthStage 判）
        const st = getBlockStatus(b)
        return st === 'bud' || (st !== 'loose' && st !== 'fallen' && st !== 'frozen' && st !== 'thaw' && !isFruitBlock(b))
      }).slice(0, take)
    } else if (mode === 'litter') {
      queue = baseFiltered.filter(b => {
        return getBlockStatus(b) === 'fallen'
      }).slice(0, take)
    } else if (mode === 'upcoming') {
      // 松动枝：临近到期（即将逾期）的卡片，整队批量复习
      queue = baseFiltered.filter(b => getBlockStatus(b) === 'loose').slice(0, take)
    } else {
      const shuffled = [...baseFiltered].sort(() => Math.random() - 0.5)
      queue = shuffled.slice(0, take)
    }

    // 学习中卡（Learning/Relearning）始终优先纳入，不受 mode 的 state 过滤限制
    // 智能队列（priorityIds）为强制定向，不额外塞入学习卡，保持队列精确
    const learningBlocks = baseFiltered.filter(b => !!memoryMeta[b.id]?.learningKind)
    if (!isPriority && learningBlocks.length > 0) {
      const learningIds = new Set(learningBlocks.map(b => b.id))
      queue = [...learningBlocks, ...queue.filter(b => !learningIds.has(b.id))].slice(0, take)
    }

    // 每日上限封顶（#4）：自定义复习不封顶；智能队列（priorityIds）强制不封顶；
    // 仅当同时传入 counts/limits 且非强制队列时生效。
    // 初始值带上 queue：否则推断出的类型没有 queue 字段，下面 `capResult.queue` 直接报 TS2339
    let capResult = { capped: false, newUsed: 0, reviewUsed: 0, queue }
    if (!isPriority && dailyCounts && dailyLimits) {
      capResult = applyDailyLimit(queue, memoryMeta, dailyCounts, dailyLimits)
      queue = capResult.queue
    }
    return { queue, capResult }
  }, [blocks, memoryMeta, mode, todayOrder, sinkShallow, batchSize, randomCount, filter, dailyCounts, dailyLimits, priorityIds])

  // 配置阶段（未确认）计算候选总数，用于显示「推荐复习数量」
  const candidateTotal = useMemo(() => buildQueue(Number.MAX_SAFE_INTEGER).queue.length, [buildQueue])
  // 推荐今日复习数量：候选总数与经验上限(20)取小；候选不足则等于候选总数
  const SUGGEST_CAP = 20
  const suggestedSize = Math.min(candidateTotal, SUGGEST_CAP)

  // 初始化复习队列（仅确认开始后构建一次：started/sessionSize 确认后恒定，不随每日数据变化重建，避免打乱进度）
  useEffect(() => {
    if (!started) return
    // 2026-11-05：0 = **真的全部**（此前兜底到 20，导致界面写「全部」却只复习 20 张）。
    // 每日上限仍由 buildQueue → applyDailyLimit 负责，不会一次把整库拉进来。
    const take = sessionSize > 0 ? sessionSize : candidateTotal
    const { queue, capResult } = buildQueue(take)
    setReviewQueue(queue)
    setCurrentIndex(0)
    setReviewedIds(new Set())
    setCapInfo(capResult)
    setIsComplete(queue.length === 0)
    // 仅依赖 started、sessionSize（确认后均锁定）；buildQueue 故意不入依赖，防止复习中 dailyCounts 等变化重建队列
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, sessionSize])

  // 自定义复习时显示专属标题
  const isCustom = !!(filter && (filter.tags?.length || filter.folder || (filter.includeUpcomingDays ?? 0) > 0))
  const modeLabelMap: Record<string, string> = {
    today: '今天的复习', batch: '批量复习', random: '随机复习', newLeaf: '今日待复习',
    litter: '落叶堆复习', upcoming: '松动复习',
    emergency: '极限抢修', tagBridge: '标签桥', tree: '按主题复习'
  }
  const modeLabel = isCustom
    ? '自定义复习'
    : mode === 'tree'
      ? `🌳 ${treeReviewName || '主题'} · 按主题复习`
      : (mode === 'today' && todayOrder === 'overdueFirst' ? '抢救逾期（按逾期倒序）' : (modeLabelMap[mode] ?? '复习'))

  // §14.3「顺序可解释」：主队列每张卡都能说出"为什么排这里"（档位 + 一句话）。
  // 只在 today 模式算，其它模式不额外开销。
  const todayNotes = useMemo(() => {
    if (mode !== 'today') return null
    const m = new Map<string, { tier: TodayQueueTier; tierLabel: string; reason: string }>()
    for (const e of buildTodayQueue(blocks, memoryMeta, { sinkShallow, order: todayOrder })) {
      m.set(e.blockId, { tier: e.tier, tierLabel: e.tierLabel, reason: e.reason })
    }
    return m
  }, [mode, blocks, memoryMeta, sinkShallow, todayOrder])

  const currentBlock = reviewQueue[currentIndex]
  const progress = reviewQueue.length > 0 ? `${currentIndex + 1}/${reviewQueue.length}` : '0/0'
  /** 细行用的「已评 / 还剩」口径（与头部「第几张 / 共几张」区分开，别在同一屏重复同一串数字） */
  const roundProgress = formatRoundProgress(currentIndex, reviewQueue.length)

  // 获取卡片状态配置
  const getBlockStateConfig = (block: HighlightBlock) => {
    const status = getBlockStatus(block)
    return STATUS_CONFIG[status] || STATUS_CONFIG.bud
  }

  // 处理复习评分
  const handleReview = useCallback((quality: ReviewQuality, difficulty: ReviewDifficulty) => {
    if (!currentBlock) return

    onReview(currentBlock.id, quality, difficulty)
    // 记录「复习」实质交互（fire-and-forget，静默降级）
    getMemoryService()?.append('review', currentBlock.id, `复习了《${currentBlock.title || currentBlock.content.slice(0, 12)}》`)

    // ——— 养分结算 ———
    const isForget = quality === 'forget'
    const newCombo = isForget ? 0 : nutrientCombo + 1
    const gain = calcNutrientGain(currentBlock, quality, newCombo)
    setTotalNutrients(prev => prev + gain)
    setNutrientCombo(newCombo)
    setMaxCombo(prev => Math.max(prev, newCombo))
    // 养分来源描述
    const { isOverdue } = computeState(currentBlock)
    const source = isOverdue ? `批量复习-分解${currentBlock.title || '逾期落叶'}` : `批量复习-${quality === 'mastered' ? '掌握' : quality === 'review' ? '良好' : quality === 'hard' ? '困难' : '忘记'}`
    onNutrientGain?.(gain, source)
    // 显示养分漂浮动画
    if (nutrientToastTimerRef.current) clearTimeout(nutrientToastTimerRef.current)
    setNutrientToast({ amount: gain, combo: newCombo })
    nutrientToastTimerRef.current = setTimeout(() => setNutrientToast(null), 1400)

    // 更新统计
    setReviewStats(prev => ({
      ...prev,
      [quality]: prev[quality] + 1
    }))
    lastReviewRef.current = { blockId: currentBlock.id, quality }

    // 下一个卡片
    if (currentIndex < reviewQueue.length - 1) {
      setCurrentIndex(prev => prev + 1)
      setShowAnswer(false)
    } else {
      setIsComplete(true)
    }
  }, [currentBlock, currentIndex, reviewQueue.length, onReview, nutrientCombo, calcNutrientGain, computeState, onNutrientGain])

  /**
   * 撤销上一次评分：先让上层回滚卡片曲线，再把**本次会话**的统计退回去。
   * 注意不做「回到那张卡」：撤销是修记忆曲线，不是重做一次；卡片会按恢复后的到期日重新出现。
   * 养分 / 连击 / 今日配额按设计不回滚（上层提示已写明）。
   */
  const handleUndoClick = useCallback(() => {
    if (!onUndo) return
    const last = lastReviewRef.current
    onUndo()
    if (!last) return
    setReviewStats(prev => ({ ...prev, [last.quality]: Math.max(0, prev[last.quality] - 1) }))
    setReviewedIds(prev => {
      const next = new Set(prev)
      next.delete(last.blockId)
      return next
    })
    lastReviewRef.current = null
  }, [onUndo])

  // §v3 快捷键（对标 Anki）：1/2/3/4 = 忘记/困难/良好/完美，与单卡复习屏同一套键位。
  // 只在复习阶段生效（配置屏里不拦），输入框与 contentEditable 内不拦截。
  useEffect(() => {
    if (!started) return
    const map: Array<[string, ReviewQuality, ReviewDifficulty]> = [
      ['1', 'forget', 'hard'],
      ['2', 'hard', 'hard'],
      ['3', 'review', 'medium'],
      ['4', 'mastered', 'easy'],
    ]
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const hit = map.find(m => m[0] === e.key)
      if (!hit) return
      e.preventDefault()
      handleReview(hit[1], hit[2])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [started, handleReview])

  // 完成界面
  if (isComplete) {
    const total = reviewStats.mastered + reviewStats.review + reviewStats.hard + reviewStats.forget
    const milestones = getMilestonesReached(currentNutrients, totalNutrients)
    return (
      <div className="hb-memory-modal-backdrop" onClick={onClose}>
        <div className="hb-memory-modal-container hb-eco-card-tint" onClick={(e) => e.stopPropagation()}>
      <EcoCardCorner variant="leaves" />
          <div className="hb-memory-modal-header" style={{
            background: 'linear-gradient(145deg, #4CAF50 0%, transparent 100%)',
            borderLeft: '4px solid #4CAF50',
          }}>
            <div className="hb-memory-modal-header-left">
              <span style={{ fontSize: '24px' }}>🎉</span>
              <div className="hb-memory-modal-header-info">
                <span className="hb-memory-modal-state-label" style={{ color: '#4CAF50' }}>
                  复习完成
                </span>
                <span className="hb-memory-modal-source">
                  {modeLabel}
                </span>
              </div>
            </div>
            <button
              className="hb-memory-modal-close-btn"
              onClick={onClose}
              style={{ color: '#4CAF50' }}
            >
              ✕
            </button>
          </div>

          <div className="hb-memory-modal-body">
            {total === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                <div style={{ fontSize: '48px', marginBottom: '16px' }}>🌳</div>
                <div style={{ fontSize: '16px' }}>暂无需要复习的卡片</div>
              </div>
            ) : (
              <div style={{ padding: '20px' }}>
                <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                  <div style={{ fontSize: '48px', marginBottom: '8px' }}>
                    {reviewStats.forget === 0 ? '🎊' : '💪'}
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 600 }}>
                    本次复习 {total} 张卡片
                  </div>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '12px'
                }}>
                  <div style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: 'rgba(76, 175, 80, 0.1)',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '24px' }}>🌟</div>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: '#4CAF50' }}>
                      {reviewStats.mastered}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>掌握</div>
                  </div>
                  <div style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: 'rgba(33, 150, 243, 0.1)',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '24px' }}>😊</div>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: '#2196F3' }}>
                      {reviewStats.review}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>良好</div>
                  </div>
                  <div style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: 'rgba(255, 152, 0, 0.1)',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '24px' }}>😓</div>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: '#FF9800' }}>
                      {reviewStats.hard}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>困难</div>
                  </div>
                  <div style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: 'rgba(244, 67, 54, 0.1)',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '24px' }}>😵</div>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: '#F44336' }}>
                      {reviewStats.forget}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>忘记</div>
                  </div>
                </div>

                {/* ——— 养分收益面板 ——— */}
                {totalNutrients > 0 && (
                  <div className="hb-nutrient-summary" style={{
                    marginTop: '16px',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, rgba(34,197,94,0.08), rgba(16,185,129,0.06))',
                    border: '1px solid rgba(34,197,94,0.2)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '16px' }}>💧</span>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#22c55e' }}>
                        养分 +{totalNutrients}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        → 累计 {currentNutrients + totalNutrients} 💧
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                      {reviewStats.mastered > 0 && <span>🌟掌握{reviewStats.mastered}张 (+{reviewStats.mastered * 7}) </span>}
                      {reviewStats.review > 0 && <span>😊良好{reviewStats.review}张 (+{reviewStats.review * 6}) </span>}
                      {reviewStats.hard > 0 && <span>😓困难{reviewStats.hard}张 (+{reviewStats.hard * 5}) </span>}
                      {reviewStats.forget > 0 && <span>😵忘记{reviewStats.forget}张 (+{reviewStats.forget * 5})</span>}
                    </div>
                    {maxCombo >= 3 && (
                      <div style={{ marginTop: '4px', fontSize: '11px', color: '#ef4444', fontWeight: 600 }}>
                        🔥 最高连击 ×{maxCombo} {maxCombo >= 5 ? '— 势不可挡！' : maxCombo >= 3 ? '— 渐入佳境' : ''}
                      </div>
                    )}
                  </div>
                )}

                {/* 养分里程碑庆祝 */}
                {milestones.length > 0 && (
                  <div className="hb-nutrient-milestone" style={{
                    marginTop: '12px',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, rgba(250,204,21,0.15), rgba(234,179,8,0.1))',
                    border: '1px solid rgba(234,179,8,0.3)',
                    textAlign: 'center',
                    animation: 'nutrientPulse 1.5s ease infinite'
                  }}>
                    <div style={{ fontSize: '28px', marginBottom: '4px' }}>🏆</div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#eab308' }}>
                      {milestones.map(m => {
                        const labels: Record<number, string> = { 100: '🌱 萌芽', 250: '🌿 生长', 500: '🌳 繁茂', 750: '🍎 丰收', 1000: '👑 巅峰' }
                        return `突破 ${m} 养分 · ${labels[m] || ''}`
                      }).join(' ')}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      养分系统解锁新阶段，记忆森林更加茁壮！
                    </div>
                  </div>
                )}

                {/* 成长结算（批 2）：把「本次到底长出了什么」说清楚，而不只是评分统计 */}
                {sessionGrowth && (sessionGrowth.blooms > 0 || sessionGrowth.fruits > 0) && (
                  <div className="hb-memory-review-tip hb-memory-review-tip-positive" style={{ marginTop: '16px', fontWeight: 600 }}>
                    🌳 本次成长：{sessionGrowth.blooms > 0 && `新开 ${sessionGrowth.blooms} 朵花`}
                    {sessionGrowth.blooms > 0 && sessionGrowth.fruits > 0 && ' · '}
                    {sessionGrowth.fruits > 0 && `新结 ${sessionGrowth.fruits} 个果`} —— 你的森林又长大了一点。
                  </div>
                )}
                {/* 双驱动力反馈：正向培育成果 + 负向待守护提示 */}
                {(reviewStats.mastered + reviewStats.review) > 0 && (
                  <div className="hb-memory-review-tip hb-memory-review-tip-positive" style={{ marginTop: sessionGrowth && (sessionGrowth.blooms > 0 || sessionGrowth.fruits > 0) ? '8px' : '16px' }}>
                    🌱 培育成果：{reviewStats.mastered + reviewStats.review} 张卡片记忆更稳固，正朝开花结果成长——好奇心与成就感在积累。
                  </div>
                )}
                {(reviewStats.hard + reviewStats.forget) > 0 && (
                  <div className="hb-memory-review-tip hb-memory-review-tip-loss" style={{ marginTop: '8px' }}>
                    🍂 这次有 {reviewStats.hard + reviewStats.forget} 张没记牢：已按 FSRS 缩短间隔，
                    忘记的卡会进入再学习、很快再次出现 —— 不会直接坠入冻土。
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="hb-memory-modal-footer" style={{ justifyContent: 'center' }}>
            <button
              onClick={onClose}
              style={{
                padding: '12px 32px',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--color-accent)',
                color: 'white',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              完成
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 配置阶段：未确认前可自由设置复习数量并参考推荐值；确认后进入复习且数量锁定
  if (!started) return (
    <div className="hb-memory-modal-backdrop" onClick={onClose}>
      <div className="hb-memory-modal-container hb-eco-card-tint" onClick={(e) => e.stopPropagation()}>
        <EcoCardCorner variant="leaves" />
        {/* 顶部栏 */}
        <div className="hb-memory-modal-header" style={{
          background: 'linear-gradient(145deg, #8b5cf6 0%, transparent 100%)',
          borderLeft: '4px solid #8b5cf6'
        }}>
          <div className="hb-memory-modal-header-left">
            <span className="hb-memory-modal-state-icon">🎯</span>
            <div className="hb-memory-modal-header-info">
              <span className="hb-memory-modal-state-label" style={{ color: '#8b5cf6' }}>准备复习</span>
              <span className="hb-memory-modal-source">{modeLabel}</span>
            </div>
          </div>
          <button className="hb-memory-modal-close-btn" onClick={onClose} style={{ color: '#8b5cf6' }}>✕</button>
        </div>
        {/* 主体 */}
        <div className="hb-memory-modal-body" style={{ padding: '20px' }}>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.7, marginBottom: '18px' }}>
            {mode === 'today'
              ? <>💡 今天待复习共 <b style={{ color: '#8b5cf6' }}>{candidateTotal}</b> 张，默认全部做完（只受每日上限约束）；想小剂量就改下方数量。</>
              : <>💡 推荐今日复习 <b style={{ color: '#8b5cf6' }}>{suggestedSize}</b> 张（当前待复习共 <b>{candidateTotal}</b> 张）。</>}
            确认后将锁定复习数量，复习过程中不可更改，但可随时点击右上角 ✕ 退出（退出后下次可重新设置）。
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px' }}>本次复习数量</span>
            <input
              type="number"
              min={0}
              step={1}
              value={sessionSize}
              onChange={(e) => setSessionSize(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              style={{ width: '72px', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary)', color: 'var(--text-normal)', fontSize: '14px' }}
            />
            <button
              onClick={() => setSessionSize(suggestedSize)}
              style={{ padding: '5px 12px', fontSize: '12px', borderRadius: '6px', border: '1px solid rgba(139,92,246,0.4)', background: 'rgba(139,92,246,0.12)', color: '#8b5cf6', cursor: 'pointer' }}
            >用推荐值</button>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>0 = 全部 · 请设置一个合适的复习数量后开始</div>
        </div>
        {/* 底部操作 */}
        <div className="hb-memory-modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            onClick={onClose}
            style={{ padding: '10px 20px', borderRadius: '8px', border: '1px solid var(--background-modifier-border)', background: 'transparent', color: 'var(--text-muted)', fontSize: '13px', cursor: 'pointer' }}
          >取消</button>
          <button
            onClick={() => setStarted(true)}
            disabled={candidateTotal === 0}
            style={{
              padding: '10px 28px', borderRadius: '8px', border: 'none',
              background: candidateTotal === 0 ? 'var(--background-modifier-border)' : '#8b5cf6',
              color: candidateTotal === 0 ? 'var(--text-muted)' : 'white',
              fontSize: '14px', fontWeight: 600, cursor: candidateTotal === 0 ? 'not-allowed' : 'pointer'
            }}
          >✅ 确认开始复习</button>
        </div>
      </div>
    </div>
  )

  if (!currentBlock) return null

  const sc = getBlockStateConfig(currentBlock)
  const meta = memoryMeta[currentBlock.id]
  const reviewCount = meta?.reviewCount || 0
  const lastReview = meta?.lastReview || 0
  const daysAgo = lastReview ? Math.floor((Date.now() - lastReview) / TIME.MS_PER_DAY) : null
  // 来源、字数、成长进度（底部信息增强）
  const sourceName = currentBlock.fileName
    || (currentBlock.filePath ? currentBlock.filePath.replace(/\\/g, '/').split('/').pop() : '')
    || '未知来源'
  const wordCount = (currentBlock.content || '').replace(/\s/g, '').length
  const stability = meta?.fsrsStability ?? 0
  const netReps = (meta?.fsrsReps ?? reviewCount) - (meta?.fsrsLapses ?? 0)
  const hint = nextStageHint(netReps)
  const stageProgress = hint.next
    ? `距${GROWTH_STAGE_CONFIG[hint.next].label}还需${hint.needReviews > 0 ? ` 培育${hint.needReviews}次` : ''}`.trim()
    : '已长成果实 · 长期记忆'
  const forgetDate = computeExpectedForgetDate(meta)

  return (
    <div className={`hb-memory-modal-backdrop${meta?.tundraPending ? ' hb-tundra-review-backdrop' : ''}`} onClick={onClose}>
      <div className={`hb-memory-modal-container hb-eco-card-tint${meta?.tundraPending ? ' hb-tundra-review' : ''}`} onClick={(e) => e.stopPropagation()}>
      <EcoCardCorner variant="leaves" />
        {/* 顶部栏 */}
        <div className="hb-memory-modal-header" style={{
          // STATUS_CONFIG（身份）没有 gradient 字段（那是旧 LeafState 的 STATE_CONFIG），
          // 原来取 sc.gradient 恒为 undefined → 背景整条失效。改用身份色做淡底。
          background: `linear-gradient(145deg, color-mix(in srgb, ${sc.color} 12%, transparent) 0%, transparent 100%)`,
          borderLeft: `4px solid ${sc.color}`,
        }}>
          <div className="hb-memory-modal-header-left">
            <span className="hb-memory-modal-state-icon">{sc.icon}</span>
              <div className="hb-memory-modal-header-info">
                <span className="hb-memory-modal-state-label" style={{ color: sc.color }}>
                  {sc.label}
                </span>
                <span className="hb-memory-modal-source">
                  {modeLabel}
                </span>
                {/* §14.3 顺序可解释：这一张为什么排在这个位置（悬停给出完整理由） */}
                {todayNotes?.has(currentBlock.id) && (
                  <span
                    className="hb-memory-review-tier"
                    title={todayNotes.get(currentBlock.id)!.reason}
                  >
                    {todayNotes.get(currentBlock.id)!.tierLabel}
                  </span>
                )}
                {meta?.tundraPending && (
                  <span className="hb-memory-review-tundra-badge">🏔️ 苔原 · 复习一次回归正常</span>
                )}
                {meta?.learningKind && (
                  <span className="hb-memory-review-learning">
                    学习中 · {meta.learningKind === 'relearning' ? '再学习' : '新卡学习'}
                  </span>
                )}
                {meta && isLeech(meta, getLeechThreshold()) && (
                  <span className="hb-memory-review-leech">
                    🐌 困难卡
                  </span>
                )}
                {dailyLimits && (
                  <span className="hb-memory-review-daily">
                    今日 · 新卡 {dailyCounts?.newCount ?? 0}/{dailyLimits.newLimit || '∞'} · 复习 {dailyCounts?.reviewCount ?? 0}/{dailyLimits.reviewLimit || '∞'}
                  </span>
                )}
              </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
              {progress}
            </span>
            <button
              className="hb-memory-modal-close-btn"
              onClick={onClose}
              style={{ color: sc.color }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* §v3：一行极细进度 + 「改数量」入口（配置屏不再默认拦截，但需要时回得去） */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 12px', fontSize: '11px', color: 'var(--text-muted)' }}>
          {/* 2026-11-16：这里原来又把头部的 `3/20` 抄了一遍（同一串数字出现两次、且看不出还剩几张）。
              改成「已评 N · 还剩 M · 共 T」—— 头部 `3/20` 表位置，这里表余量，两处语义不重复。 */}
          <span title="当前这张还没评分，所以不计入「已评」">{roundProgress.text}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {/* 撤销上一次评分（2026-11-16）：批量屏是最常用路径，点错「完美」跳几个月后，这里是最顺手的退路。
                只回滚卡片自身曲线，今日计数 / 养分不回滚（提示里写明）。 */}
            {onUndo && (
              <button
                onClick={handleUndoClick}
                title="只撤销最近一次评分（10 分钟内）：卡片记忆曲线回到复习前；今日已评 / 养分 / 连续天数不回滚"
                style={{ background: 'transparent', border: 'none', color: 'var(--text-faint)', cursor: 'pointer', fontSize: '11px', padding: '2px 4px', minHeight: '24px' }}
              >{undoText || '↩ 撤销上一次评分'}</button>
            )}
            <button
              onClick={() => setStarted(false)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-faint)', cursor: 'pointer', fontSize: '11px', padding: '2px 4px', minHeight: '24px' }}
            >⚙ 改数量</button>
          </div>
        </div>

        {/* 进度条：复用共享原语，原内联样式原样传入 → 视觉不变。
            顺带修一个边界：队列为空时原来是 `1/0 → Infinity%`（浏览器按 0 处理但已属脏值），
            现在由 ProgressBar 兜底成 0%。 */}
        <ProgressBar
          trackClassName=""
          fillClassName=""
          value={currentIndex + 1}
          max={reviewQueue.length}
          color={sc.color}
          trackStyle={{ height: '3px', background: 'var(--background-secondary)' }}
          fillStyle={{ height: '100%', transition: 'width 0.3s ease' }}
          ariaLabel="复习进度"
        />

        {/* 本次复习数量（已确认开始 → 锁定，不可中途修改，可随时退出重设） */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 12px', fontSize: '12px', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>本次复习数量</span>
            <span style={{ fontWeight: 700, color: 'var(--text-normal)' }}>{sessionSize > 0 ? `${sessionSize} 张` : '全部'}</span>
            <span>🔒 已锁定 · 当前在列 {reviewQueue.length} 张</span>
          </div>
          {/* 养分连击指示器 */}
          {nutrientCombo >= 2 && (
            <div className="hb-nutrient-combo-badge" style={{
              display: 'inline-flex', alignItems: 'center', gap: '4px',
              padding: '2px 10px', borderRadius: '999px',
              background: nutrientCombo >= 5 ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)',
              color: nutrientCombo >= 5 ? '#ef4444' : '#22c55e',
              fontSize: '12px', fontWeight: 700
            }}>
              🔥 连击 ×{nutrientCombo}
              {nutrientCombo >= 3 && <span style={{ fontSize: '10px' }}>(+{Math.floor(nutrientCombo / 3)}养分)</span>}
            </div>
          )}
          {totalNutrients > 0 && (
            <span style={{ color: '#22c55e', fontWeight: 600 }}>已获 +{totalNutrients}💧</span>
          )}
        </div>

        {/* 到达今日上限提示 */}
        {capInfo.capped && (
          <div className="hb-memory-review-capnotice">
            ⚠️ 已达今日上限，部分卡片未被纳入（逾期卡片仍会复习）
          </div>
        )}

        {/* 内容区 */}
        <div className="hb-memory-modal-body">
          <div className="hb-memory-review-card">
            {currentBlock.title && (
              <div className="hb-memory-review-title">{currentBlock.title}</div>
            )}
            {/* 卡片内容 - 点击显示/隐藏 */}
            <div
              className="hb-memory-review-content"
              onClick={() => setShowAnswer(!showAnswer)}
              style={{ cursor: 'pointer' }}
            >
              {showAnswer ? currentBlock.content : '点击显示内容...'}
            </div>
          </div>

          {/* 来源 + 字数（高亮块出处信息） */}
          <div className="hb-memory-review-origin">
            <span className="hb-memory-review-origin-item" title={currentBlock.filePath || sourceName}>
              📄 {sourceName}
            </span>
            <span className="hb-memory-review-origin-item">✍️ {wordCount} 字</span>
            {safeTags(currentBlock).length > 0 && (
              <span className="hb-memory-review-origin-item" title={safeTags(currentBlock).join(', ')}>
                🏷️ {safeTags(currentBlock).slice(0, 2).join(' · ')}{safeTags(currentBlock).length > 2 ? ` +${safeTags(currentBlock).length - 2}` : ''}
              </span>
            )}
          </div>

          <div className="hb-memory-review-meta">
            {reviewCount > 0 && (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">复习次数</span>
                <span className="hb-memory-review-meta-value">{reviewCount} 次</span>
              </div>
            )}
            {daysAgo !== null && (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">上次复习</span>
                <span className="hb-memory-review-meta-value">
                  {daysAgo === 0 ? '今天' : `${daysAgo} 天前`}
                </span>
              </div>
            )}
            <div className="hb-memory-review-meta-row">
              <span className="hb-memory-review-meta-label">记忆强度</span>
              <span className="hb-memory-review-meta-value" title="FSRS 稳定性天数（复习产出）">
                {meta?.learningKind
                  ? '学习中 · 暂未稳定'
                  : stability >= 1
                  ? `${Math.round(stability)} 天`
                  : stability > 0
                    ? '<1 天'
                    : (reviewCount > 0 ? '— 复习后未建立' : '— 待建立（复习后建立）')}
              </span>
            </div>
            {/* 成长进度（正向激励：培育感 / 成就感） */}
            <div className="hb-memory-review-meta-row hb-memory-review-growth">
              <span className="hb-memory-review-meta-label">🌱 成长进度</span>
              <span className="hb-memory-review-meta-value">{stageProgress}</span>
            </div>
            {meta?.learningKind && meta?.learningDueAt ? (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">下次重现</span>
                <span className="hb-memory-review-meta-value">
                  {Math.max(1, Math.ceil((meta.learningDueAt - Date.now()) / 60000))} 分钟后
                </span>
              </div>
            ) : meta?.interval && meta.interval > 0 ? (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">复习间隔</span>
                <span className="hb-memory-review-meta-value">{meta.interval} 天</span>
              </div>
            ) : null}
            {meta && isLeech(meta, getLeechThreshold()) && (
              <div className="hb-memory-review-meta-row hb-memory-review-leech-control">
                <button
                  className="hb-memory-review-leech-btn"
                  onClick={() => onSetFrozenLevel?.(currentBlock.id, meta.frozenLevel === 'leech-suspended' ? 'none' : 'leech-suspended')}
                >
                  {meta.frozenLevel === 'leech-suspended' ? '🔄 恢复复习' : '⏸ 暂缓困难卡'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 复习按钮 */}
        <div className="hb-memory-modal-footer" style={{ position: 'relative' }}>
          {/* 养分漂浮动画 */}
          {nutrientToast && (
            <div className="hb-nutrient-toast" key={`${currentIndex}-${nutrientToast.amount}`}>
              <span className="hb-nutrient-toast-text">
                +{nutrientToast.amount} 💧
              </span>
              {nutrientToast.combo >= 2 && (
                <span className="hb-nutrient-toast-combo">🔥{nutrientToast.combo}连击</span>
              )}
            </div>
          )}
          <div className="hb-memory-review-section">
            <span className="hb-memory-review-label">掌握程度</span>
            <div className="hb-memory-review-buttons">
              <button
                className="hb-memory-review-btn hb-memory-review-btn-mastered"
                onClick={() => handleReview('mastered', 'easy')}
              >
                <span className="hb-memory-review-emoji">🌟</span>
                <span>掌握</span>
              </button>
              <button
                className="hb-memory-review-btn hb-memory-review-btn-good"
                onClick={() => handleReview('review', 'medium')}
              >
                <span className="hb-memory-review-emoji">😊</span>
                <span>良好</span>
              </button>
              <button
                className="hb-memory-review-btn hb-memory-review-btn-hard"
                onClick={() => handleReview('hard', 'hard')}
              >
                <span className="hb-memory-review-emoji">😓</span>
                <span>困难</span>
              </button>
              <button
                className="hb-memory-review-btn hb-memory-review-btn-forget"
                onClick={() => handleReview('forget', 'hard')}
              >
                <span className="hb-memory-review-emoji">😵</span>
                <span>忘记</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
