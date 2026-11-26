import { HighlightBlock } from '../../types'
import type { LeafState, BlockStatus } from '../../types'
import { TIME } from '../../constants'
import { getFsrsConfig } from '../../core/memory/fsrsConfig'
import {
	FALLBACK_FIRST_INTERVAL_DAYS,
	GROWTH_NET_REPS,
	LOOSE_WINDOW_DAYS,
	PRIME_R_THRESHOLD,
	QUALITY_R_THRESHOLDS,
	localMidnight,
} from './constants'

// 叶子状态类型（定义已上移至 src/types.ts，此处 re-export 保持兼容）
export type { LeafState, BlockStatus } from '../../types'

// 冻土分级（五层深度：shallow 浅层 / mid 中层 / deep 深层 / bottom 底层永冻）
export type FrozenLevel = 'none' | 'shallow' | 'mid' | 'deep' | 'bottom' | 'leech-suspended'  // leech-suspended：困难卡被用户暂缓，暂停复习

export interface MemoryMeta {
  lastReview: number
  reviewCount: number
  interval: number
  easeFactor: number
  nextReview: number
  difficulty: number
  daysSinceReview?: number
  strength?: number
  // === 新增字段 ===
  wateringHistory: number[]        // 每次浇水的时间戳数组（用于计算90天内次数）
  currentState: BlockStatus         // 当前**身份**（唯一）：逾期/冻结/苔原/树上三档/嫩芽。成长阶段不存字段，由 getGrowthStage 现算
  attachedTreeId: string            // 所属树ID（主题名或'wild'灌木丛）
  fallenAt: number | null          // 变为落叶的时间戳（用于冻土倒计时）
  frozenLevel: FrozenLevel         // 冻土分级
  pendingRescuePre?: 'yellow' | 'litter' | 'ice'  // 解冻/抢救时捕获的「被挽救前」预警类别，供下次复习写入 ReviewEvent.preCategory 后清除
  tundraPending?: boolean           // 苔原中间态：冻土解冻后待复习标记，复习一次(performReview)后清除并回归正常成长阶段
  tundraFromLevel?: 'surface' | 'shallow' | 'mid' | 'deep' | 'bottom'  // 苔原卡来源冻土层：解冻前所在的层（表层/浅/中/深/底），供冻土区苔原区域显示
  // === FSRS 字段（升级替代旧 SM-2 字段） ===
  fsrsStability?: number            // FSRS 稳定性（天）— 替代旧 easeFactor
  fsrsDifficulty?: number           // FSRS 难度 D（0-1）— 替代旧 difficulty
  fsrsReps?: number                 // FSRS 复习次数
  fsrsLapses?: number               // FSRS 遗忘次数
  fsrsState?: number                // FSRS 卡片状态（0=New, 1=Learning, 2=Review, 3=Relearning）
  // === 学习步骤字段（#3：Learning/Relearning 渐进重现）===
  learningStepIndex?: number         // 当前所处学习步骤下标（0 起）；非学习中为 undefined
  learningDueAt?: number | null      // 学习步骤到期时间戳(ms)；有值时优先于 nextReview 判定可复习；null = 已显式置空
  learningKind?: 'learning' | 'relearning' | null  // 当前是否处于学习中（新卡学习 / 再学习）
  fruitProtected?: boolean          // 果实保护标记：一旦果实永不降级
  isLeech?: boolean                 // #5：困难卡标记（通常由 fsrsLapses>=leechThreshold 派生，可缓存）
  qualityOverride?: LeafQuality     // 手动质量校正：存在时覆盖 computeLeafQuality 的自动判定
}

export interface TreeNode {
  id: string
  name: string
  blockIds: string[]
  health: number
  fruitCount: number
  leafCount: number
  litterCount: number
  budCount: number
  flowerCount: number
  yellowCount: number
  /**
   * 冻结（冻土）/ 苔原中转 的块数。
   *
   * 规矩 B：**树上不挂这两个身份的块**（它们的主场是冻土区 / 苔原区），但树头必须报得出来 ——
   * 「本主题还有多少货、出什么事」不能因为"卡片不挂在树上"就说不清。
   * 注意这两个计数**不参与** `getTreeVitality` 与成熟度（成熟度只描述"树上长成什么样"）。
   */
  frozenCount: number
  thawCount: number
  status: 'seed' | 'seedling' | 'tree' | 'oldTree' | 'deadWood'
}

export interface ForestData {
  trees: TreeNode[]
  health: number
  totalBlocks: number
  fruitCount: number
  litterCount: number
}

export interface NutrientBubble {
  id: string
  keyword: string
  weight: number
  sourceBlockId?: string
}


export interface FrozenBlock {
  blockId: string
  block: HighlightBlock
  frozenAt: number
  daysFrozen: number
}

export interface TundraItem {
  blockId: string
  block: HighlightBlock
  fromLevel: 'surface' | 'shallow' | 'mid' | 'deep' | 'bottom'  // 来源冻土层（解冻前所在层）
}

export interface Monument {
  blockId: string
  title: string
  sealedAt: number
  reason?: string
}

export interface GlacierData {
  frozenBlocks: FrozenBlock[]  // 表层冰叶（手动冻结，🔥融化=复习后回树）
  shallow: FrozenBlock[]       // 浅层冰叶（逾期 30-60 天）
  mid: FrozenBlock[]           // 中层冰叶（逾期 60-120 天）
  deep: FrozenBlock[]          // 深层冰叶（逾期 120-180 天）
  bottom: FrozenBlock[]        // 底层冰叶（逾期 >180 天 · 永冻，需 50 养分抢救）
  monuments: Monument[]
  alarmLevel: 'normal' | 'warning' | 'critical'
}

/**
 * 野生灌木丛归属判定：无主题卡片（含 legacy 的「未分类」）归入野生灌木丛，
 * 主题树只处理有主题的卡片。用户约定：灌木丛=无主题，主题树=有主题。
 */
export function isWildBlock(block: HighlightBlock): boolean {
  const t = block.theme
  return !t || t.trim() === '' || t === '未分类'
}

export type FruitSource = 'forest' | 'glacier'

export interface Fruit {
  id: string
  blockId: string
  block: HighlightBlock
  source: FruitSource
  /**
   * 采摘来源：'manual' = 用户手动点 🍎 采摘；'review' = 复习把卡片养成果实后系统自动入库。
   * 用于果藏区区分"我手动的"与"复习达成的"。
   */
  harvestedBy?: 'manual' | 'review'
  harvestedAt: number
  category?: string
}

export interface ToolItem {
  id: string
  name: string
  description: string
  usageCount: number
}

export interface FruitStorageData {
  fruits: Fruit[]
  tools: ToolItem[]
  totalCount: number
  forestFruits: number
  glacierFruits: number
  /** 手动采摘的果实数量 */
  manualFruits: number
  /** 复习成熟自动入库的果实数量 */
  reviewFruits: number
}

export interface LitterItem {
  blockId: string
  block: HighlightBlock
  strength: number
  status: 'overdue' | 'today' | 'upcoming' | 'new'
  daysOverdue?: number
  fallenAt?: number | null  // 变为落叶的时间戳
  postponeCount?: number     // 延后次数（最多3次）
  isLearning?: boolean       // #3：该卡当前处于学习步骤中（优先复习，不受每日上限封顶）
  isTundra?: boolean         // 苔原卡：冻土解冻待复习，保留在复习队列但不再迁回冻土
  /** upcoming 桶内标记「质量偏低」（R < good），供 UI 提示优先处理 */
  lowQuality?: boolean
}

export interface GlobalLitterData {
  overdue: LitterItem[]
  today: LitterItem[]
  upcoming: LitterItem[]
  totalCount: number
}

export interface ReviewResult {
  blockId: string
  quality: number
  difficulty: 'easy' | 'medium' | 'hard'
  timestamp: number
}

export interface AnalyticsData {
  memoryMeta: Record<string, MemoryMeta>
  forestData: ForestData
  glacierData: GlacierData
  litterData: GlobalLitterData
  dailyMood: Record<string, { mood: string; intensity: number }>
  achievements: Record<string, { unlocked: boolean; unlockedAt: number; blockId?: string }>
  healthSnapshots: Array<{ date: string; score: number; metrics: Record<string, number> }>
}

// ===== 叶子状态统一配置 =====
export interface StateConfig {
  icon: string
  label: string
  color: string
  gradient: string
}

/**
 * 旧七态的图标/配色表 —— **产品代码已不使用，只被 `memoryStatus.test.ts` 钉着**。
 *
 * 为什么不删：它是"旧七态长什么样"的**唯一书面记录**（`yellow` = 黄叶、`litter` = 落叶 …），
 * 老数据里仍可能读到这些值，`LEGACY_STATUS_MAP` 也要按同一套语义去归一。
 * 删掉它，这些语义就只剩散落在测试里的字面量了。
 *
 * 现役替代：身份走 `STATUS_CONFIG`（BlockStatus），成长阶段走 `GROWTH_STAGE_CONFIG`（GrowthStage）。
 * ⚠️ 判"死代码"前记得连 `build-config/test` 一起扫 —— 只扫 `src` 会得出相反结论（见规范 §50）。
 */
export const STATE_CONFIG: Record<LeafState, StateConfig> = {
  bud:    { icon: '🌱', label: '嫩芽', color: '#84cc16', gradient: 'rgba(132,204,22,0.1)' },
  leaf:   { icon: '🌿', label: '绿叶', color: '#22c55e', gradient: 'rgba(34,197,94,0.1)' },
  flower: { icon: '🌸', label: '开花', color: '#ec4899', gradient: 'rgba(236,72,153,0.1)' },
  fruit:  { icon: '🍎', label: '果实', color: '#ef4444', gradient: 'rgba(239,68,68,0.1)' },
  yellow: { icon: '🍋', label: '黄叶', color: '#f59e0b', gradient: 'rgba(245,158,11,0.1)' },
  litter: { icon: '🍂', label: '落叶', color: '#92400e', gradient: 'rgba(146,64,14,0.1)' },
  tundra: { icon: '🏔️', label: '苔原', color: '#38bdf8', gradient: 'rgba(56,189,248,0.1)' },
}

// ===== 主题树「生机状态」纯派生（无存储、无迁移，仅由现有 counts 计算）=====
// 与项目“追踪 id、派生显示”铁律一致：树的状态完全由旗下各块的 LeafState 聚合得出。
export type TreeVitalityTier = 'flourish' | 'lush' | 'sprouting' | 'withering' | 'endangered' | 'empty'

export interface TreeVitality {
  tier: TreeVitalityTier
  label: string
  icon: string
  color: string
}

/**
 * 对比「开花(flower+fruit)」与「绿叶(leaf)」占比，并为树附加一个“生机状态”。
 * 设计意图（园丁隐喻）：用户一眼看出“哪棵树繁茂、哪棵要照顾”。
 * - 🥀 濒危枯萎：落叶占比 ≥ 50%
 * - 🍂 略显凋零：黄叶+落叶占比 ≥ 25%
 * - 🌸 繁花似锦：开花占比 ≥ 50%
 * - 🌿 枝繁叶茂：绿叶主导（占比 ≥ 40%，含少量开花）
 * - 🌱 抽枝展叶：以嫩芽为主、少开花（新树）
 * - 待播种：无任何卡片
 */
export function getTreeVitality(tree: {
  budCount: number
  leafCount: number
  flowerCount: number
  fruitCount: number
  yellowCount: number
  litterCount: number
}): TreeVitality {
  const { budCount, leafCount, flowerCount, fruitCount, yellowCount, litterCount } = tree
  const total = budCount + leafCount + flowerCount + fruitCount + yellowCount + litterCount
  if (total === 0) return { tier: 'empty', label: '待播种', icon: '🌱', color: '#84cc16' }

  const bloom = flowerCount + fruitCount
  const bloomRatio = bloom / total
  const wither = yellowCount + litterCount
  const witherRatio = wither / total

  if (witherRatio >= 0.5) return { tier: 'endangered', label: '濒危枯萎', icon: '🥀', color: '#92400e' }
  if (witherRatio >= 0.25) return { tier: 'withering', label: '略显凋零', icon: '🍂', color: '#f59e0b' }
  if (bloomRatio >= 0.5) return { tier: 'flourish', label: '繁花似锦', icon: '🌸', color: '#ec4899' }
  if (leafCount / total >= 0.4) return { tier: 'lush', label: '枝繁叶茂', icon: '🌿', color: '#22c55e' }
  return { tier: 'sprouting', label: '抽枝展叶', icon: '🌱', color: '#84cc16' }
}

// ===== 叶子状态统一计算 =====


/** 净历练 = 成功复习轮次 − 遗忘次数（遗忘拖慢成长，呼应双驱动力负面侧：损失厌恶 / 紧迫感） */
export function getNetReps(meta: {
  fsrsReps?: number
  reviewCount?: number
  fsrsLapses?: number
}): number {
  const reps = meta.fsrsReps ?? meta.reviewCount ?? 0
  const lapses = meta.fsrsLapses ?? 0
  return Math.max(0, reps - lapses)
}

// ===== 成长阶段（纯派生，2026-10-16 从"身份字段"里拆出来）=====

/**
 * 成长阶段：**只由净历练派生，不存字段、不当身份**。
 *
 * 为什么拆出来：`MemoryMeta.currentState` 过去同时装"逾期状态"和"成长阶段"两类语义，
 * 于是同一个块会有两个会说谎的身份（逾期块被写成 leaf/flower/fruit）——
 * 这就是"落叶堆里混着绿叶开花"的根因。成长阶段自此降级为**展示装饰**：
 * 纯函数、随时可重算、永远不会与真实处境矛盾。
 */
export type GrowthStage = 'leaf' | 'flower' | 'fruit'

/**
 * 成长阶段判定（纯函数）：netReps ≥6 果实 / ≥3 开花 / ≥1 绿叶。
 * `meta` 允许缺省（与 computeStatus 一致）：调用方常拿到"还没有 meta 的块"，
 * 少这个默认值就会在渲染期抛 "Cannot read properties of undefined"（2026-10-16 实测踩到）。
 */
export function getGrowthStage(
  meta: {
    fsrsReps?: number
    reviewCount?: number
    fsrsLapses?: number
  } = {},
): GrowthStage {
  const n = getNetReps(meta)
  if (n >= GROWTH_NET_REPS.fruit) return 'fruit'
  if (n >= GROWTH_NET_REPS.flower) return 'flower'
  return 'leaf'
}

// ===== 块身份（唯一）：2026-10-16 方案 P0 定义，P1 起生效 =====

/**
 * 一个块在同一时刻**只有一个身份**。顺序即优先级（最该动手 → 最不用管）：
 *   冻结 → 苔原中转 → 掉落 → 松动 → 树上{精品 → 优质 → 普通} → 嫩芽
 *
 * 与旧 `LeafState` 的关系：旧字段把"逾期状态"和"成长阶段"混在一口锅里，
 * 新身份只描述**处境**（该不该现在动手 + 记得多牢）；成长阶段另走 `getGrowthStage` 派生。
 */
// BlockStatus 已上移至 src/types.ts（避免 components → core 反向依赖），此处仅再导出

/**
 * 老状态 key → 新身份的映射。
 * **注意：成长类老值（leaf / flower / fruit）没有映射** —— 它们本就不该是身份，
 * 遇到时按 meta 重算（见 `computeStatus`），查表只会把错的身份延续下去。
 */
export const LEGACY_STATUS_MAP: Partial<Record<LeafState, BlockStatus>> = {
  yellow: 'loose',
  litter: 'fallen',
  tundra: 'thaw',
}

/**
 * 新身份的**展示配置**（图标 / 文案 / 颜色 / 徽标权重）。
 *
 * 与旧 `STATE_CONFIG`（`LeafState` 七态，成长与逾期混在一口锅）分开：
 * 这里只描述"这块现在是什么处境"，成长阶段请用 `getGrowthStage` 自己算图标。
 *
 * `weight` 是显示比重（规矩 A）：逾期/冻结类身份徽标更大更醒目，
 * 树上三档只是小角标 —— 扫一眼先看到"出事的"，再看到"长得好的"。
 */
export type StatusWeight = 'alert' | 'strong' | 'normal' | 'soft'

export const STATUS_CONFIG: Record<
  BlockStatus,
  { icon: string; label: string; color: string; weight: StatusWeight; hint: string }
> = {
  frozen:    { icon: '🧊', label: '冻结',   color: '#0ea5e9', weight: 'strong', hint: '在冻土层里，需要解冻才能复习' },
  thaw:      { icon: '🌱', label: '苔原中转', color: '#38bdf8', weight: 'strong', hint: '刚从冻土解冻，复习一次就回树上' },
  fallen:    { icon: '🍂', label: '掉落',   color: '#b45309', weight: 'alert',  hint: '已逾期，落在落叶堆里' },
  loose:     { icon: '🍋', label: '松动',   color: '#ca8a04', weight: 'alert',  hint: '快到期了，再不复习就会掉落' },
  prime:     { icon: '★',  label: '精品',   color: '#16a34a', weight: 'soft',   hint: '记得很牢且从未遗忘，默认不进复习队列' },
  excellent: { icon: '●',  label: '优质',   color: '#65a30d', weight: 'soft',   hint: '当前留存概率 ≥ 90%' },
  normal:    { icon: '',   label: '普通',   color: '#a3a3a3', weight: 'soft',   hint: '正常节奏' },
  bud:       { icon: '🌱', label: '嫩芽',   color: '#84cc16', weight: 'normal', hint: '还没复习过的新卡' },
}

/** 徽标权重 → 实际样式（字号/字重/内边距）。规矩 A：逾期越久徽标越大，见 index.tsx 的 overdueBadgeStyle。 */
export const STATUS_WEIGHT_STYLE: Record<StatusWeight, { fontSize: number; fontWeight: number; padding: string }> = {
  alert:  { fontSize: 12.5, fontWeight: 700, padding: '1px 7px' },
  strong: { fontSize: 12,   fontWeight: 700, padding: '1px 6px' },
  normal: { fontSize: 12,   fontWeight: 600, padding: '1px 6px' },
  soft:   { fontSize: 11,   fontWeight: 600, padding: '1px 6px' },
}

/**
 * 成长阶段的展示配置（**与身份分开**：成长管履历，身份管处境）。
 * 名字沿用嫩芽/绿叶/开花/果实 —— 这套是用户已经熟悉的成长语汇，不随身份改名而变。
 */
export const GROWTH_STAGE_CONFIG: Record<GrowthStage, { icon: string; label: string }> = {
  leaf:   { icon: '🌿', label: '绿叶' },
  flower: { icon: '🌸', label: '开花' },
  fruit:  { icon: '🍎', label: '果实' },
}

/** 归一老数据里的状态值：能映射的给新身份，成长类/未知值返回 null（调用方应改为重算）。 */
export function normalizeLegacyStatus(value: unknown): BlockStatus | null {
  if (typeof value !== 'string') return null
  if (value === 'bud') return 'bud'
  return LEGACY_STATUS_MAP[value as LeafState] ?? null
}

/** 生效的下次复习时间：缺失 / 早于创建时间时兜底为"创建 + 2 天"（与落叶堆口径一致）。 */
export function effectiveNextReview(
  meta: { nextReview?: number },
  blockCreatedAt: number
): number {
  return meta.nextReview && meta.nextReview > blockCreatedAt
    ? meta.nextReview
    : blockCreatedAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
}

/**
 * 逾期天数（**唯一实现**，2026-10-16 P0）。
 * 以"本地日期 0 点"为边界：今天到期 = 0 天（不算逾期），昨天及更早 = N 天。
 *
 * 为什么单独一个函数：原先"逾期"被按两种口径各算一遍（本文件的日期比较 vs 落叶堆的
 * 日期差），两者一旦漂移，堆里分组与叶子显示就会互相矛盾。现在叶子状态、落叶堆、
 * 生态建议、批量队列全部走这里（P1/P2 逐步替换完）。
 */
export function computeOverdueDays(
  meta: { nextReview?: number } | MemoryMeta,
  blockCreatedAt: number,
  now: number = Date.now()
): number {
  const nextReview = effectiveNextReview(meta, blockCreatedAt)
  if (!(nextReview > 0)) return 0
  const d = Math.floor((localMidnight(now) - localMidnight(nextReview)) / TIME.MS_PER_DAY)
  return d > 0 ? d : 0
}

/** 是否处于松动窗口（即将到期）。刚复习过 24h 内的卡视为"已照料"，不算。 */
function inLooseWindow(
  meta: { lastReview?: number; nextReview?: number },
  blockCreatedAt: number,
  now: number
): boolean {
  const lastReview = meta.lastReview ?? 0
  if (lastReview > 0 && now - lastReview < TIME.MS_PER_DAY) return false
  const daysUntil =
    (localMidnight(effectiveNextReview(meta, blockCreatedAt)) - localMidnight(now)) / TIME.MS_PER_DAY
  return daysUntil <= LOOSE_WINDOW_DAYS
}

/**
 * 块身份（唯一）：一个块在同一时刻只有一个 status。
 *
 * 与成长阶段的分工：旧七态模型曾用同一个函数同时返回"成长阶段 + 逾期状态"，
 * 并把成长值写进 `currentState` 字段（那套已废弃）；本函数只回答"这块现在是什么处境"。
 * 成长阶段请另调 `getGrowthStage(meta)`，两者可以同时成立（如 优质 + 🍎）。
 *
 * ⚠️ P0 只定义并加测试，**尚未接入任何写入方**（接入在 P1，避免一轮改太多）。
 */
export function computeStatus(
  meta: {
    frozenLevel?: FrozenLevel
    tundraPending?: boolean
    reviewCount?: number
    lastReview?: number
    nextReview?: number
    fsrsStability?: number
    fsrsLapses?: number
    qualityOverride?: LeafQuality
  },
  blockCreatedAt: number,
  now: number = Date.now()
): BlockStatus {
  // 冻土 / 苔原是"位置"而非"遗忘程度"，优先级最高：人在冻土里，先谈救援
  if ((meta.frozenLevel ?? 'none') !== 'none') return 'frozen'
  if (meta.tundraPending) return 'thaw'
  // 从未复习 = 嫩芽：它们只是还没被照料，不是被遗忘，不算逾期
  if ((meta.reviewCount ?? 0) === 0) return 'bud'
  if (computeOverdueDays(meta, blockCreatedAt, now) > 0) return 'fallen'
  if (inLooseWindow(meta, blockCreatedAt, now)) return 'loose'
  // 树上三档：按当前留存概率 R 落档；精品额外要求"从未遗忘"
  const p = computeRetentionProbability(meta, now)
  if (p >= 0 && p >= PRIME_R_THRESHOLD && (meta.fsrsLapses ?? 0) === 0) return 'prime'
  if (p >= QUALITY_R_THRESHOLDS.excellent) return 'excellent'
  return 'normal'
}

// ===== 卡片质量评价（由真实留存概率 R(t) 驱动，独立于成长阶段）=====
// 成长阶段(开花/结果)只由净历练 netReps 决定、单调递增不降级；
// 记忆强度则转为「质量评价」维度，避免两套逻辑冲突。
// Phase 3 升级：质量档位由"当下真实留存概率"（FSRS 可提取性 R(t)）决定，
// 而非静态稳定性天数——同一 stability 的卡，久未复习者当下质量更低。
export type LeafQuality = 'excellent' | 'good' | 'normal'

export const QUALITY_CONFIG: Record<LeafQuality, { label: string; color: string; icon: string }> = {
  excellent: { label: '优质', color: '#16a34a', icon: '🥇' },  // 当前留存概率 ≥ 90%
  good:      { label: '良好', color: '#65a30d', icon: '🥈' },  // 当前留存概率 ≥ 75%
  normal:    { label: '普通', color: '#a3a3a3', icon: '🥉' },  // 当前留存概率 < 75%
  // 用奖牌图标而不是叶片类表情：🍂=掉落、🌸/🍎=成长阶段、🌿=新叶 都已占用，
  // 同一个表情不能既表示"状态/成长"又表示"质量"。有护栏测试钉住这三者互不撞车。
}

/**
 * 当前留存概率 R(t) = exp( ln(Rr) * Δt / S )，Δt = 距上次复习天数，Rr = 目标留存率。
 * 无有效稳定性 / 未复习返回 -1（由调用方按"质量待定"处理）。供「质量原因下钻」展示判定依据。
 */
export function computeRetentionProbability(
  meta: { fsrsStability?: number; lastReview?: number } | MemoryMeta,
  now: number = Date.now()
): number {
  const s = meta.fsrsStability ?? 0
  const last = meta.lastReview
  if (!(s > 0) || !last) return -1
  const Rr = getFsrsConfig().requestRetention
  const elapsedDays = Math.max(0, (now - last) / TIME.MS_PER_DAY)
  return Math.exp(Math.log(Rr) * elapsedDays / s)
}

/**
 * 质量评价：由真实留存概率决定，与成长阶段解耦。
 * - 优质 p≥90% / 良好 p≥75% / 普通 <75%。
 * - 未复习 / 无有效稳定性：返回 'normal'（"质量待定"由调用方另行统计）。
 * - 手动校正：meta.qualityOverride 存在时直接返回它（覆盖自动判定）。
 */
export function computeLeafQuality(
  meta: { fsrsStability?: number; lastReview?: number; qualityOverride?: LeafQuality } | MemoryMeta,
  now: number = Date.now()
): LeafQuality {
  if (meta && meta.qualityOverride) return meta.qualityOverride
  const p = computeRetentionProbability(meta, now)
  if (p < 0) return 'normal'
  if (p >= QUALITY_R_THRESHOLDS.excellent) return 'excellent'
  if (p >= QUALITY_R_THRESHOLDS.good) return 'good'
  return 'normal'
}

/**
 * 成长进度提示（单一驱动：净历练 netReps，见 `getGrowthStage`）。
 * 成长阶段单调递增、不降级，故「距下一阶段」只需算还差几次复习；记忆强度不参与门控。
 *
 * 阈值**不再硬编码**：与 `getGrowthStage` 共用 `GROWTH_NET_REPS`，否则"阶段判定按 3 次开花"
 * 而"提示说还差 2 次"这种不一致迟早出现。返回类型也收紧成 `GrowthStage`（此前写的是旧的
 * `LeafState`，会把 'yellow' / 'litter' 这些**成长阶段里根本不存在的值**也放进来）。
 */
export function nextStageHint(netReps: number): {
  next: GrowthStage | null
  needReviews: number
} {
  const { leaf, flower, fruit } = GROWTH_NET_REPS
  if (netReps >= fruit) return { next: null, needReviews: 0 }                                       // 已果实
  if (netReps >= flower) return { next: 'fruit',  needReviews: Math.max(0, fruit - netReps) }      // 开花 → 果实
  if (netReps >= leaf) return { next: 'flower', needReviews: Math.max(0, flower - netReps) }        // 绿叶 → 开花
  return { next: 'leaf', needReviews: Math.max(0, leaf - netReps) }                                  // 嫩芽 → 绿叶
}

export type ReviewQuality = 'mastered' | 'review' | 'hard' | 'forget'

export type ReviewDifficulty = 'easy' | 'medium' | 'hard'

// ===== 每日新卡 / 复习上限（#4）=====
// 持久化：按“本地日期”滚动计数（跨日自动清零），与 settings 中的上限配置分离。
export interface DailyReviewLimits {
  newLimit: number    // 每日新卡上限；0 = 不限
  reviewLimit: number // 每日复习上限；0 = 不限
}

export interface DailyReviewCounts {
  date: string        // 本地日期 YYYY-MM-DD（用于跨日重置）
  newCount: number    // 当日已学新卡数（reviewCount===0 的卡片首次复习）
  reviewCount: number // 当日已复习数（已学过卡片的再次复习）
}

// ===== 学习步骤配置（#3）=====
// 分钟级步骤：新卡首次复习按 learningSteps 渐进重现；卡片被"忘记"按 relearningSteps 重现。
export interface LearningStepsConfig {
  learningSteps: number[]    // 新卡学习步骤（分钟），默认 [1, 10]
  relearningSteps: number[]  // 再学习步骤（分钟），默认 [10]
}

// ===== 复习事件日志（#5：真实留存率 + leech 推导的数据基础）=====
// 定义已上移至 src/types.ts（core 合法引用层），此处 re-export 保持兼容。
// ⚠️ `LeafState` 不在这里重复 re-export —— 文件顶部已有一处，重复会让 TS 报 TS2300 Duplicate identifier。
export type { ReviewEvent } from '../../types'