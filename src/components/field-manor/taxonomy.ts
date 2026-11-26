/**
 * 大河田野 · 状态与文案的单一真相源（T0.1）
 * ------------------------------------------------------------------
 * 为什么有这个文件：改版前"同一件事"在 4 个地方各写一套——
 *   CARD_STAGES 五段徽标 / 牧场素材徽标 / 待你过手徽标 / 中转站文案。
 * 结果一张卡上同时挂三四种标记，用户读不出"它现在到底在哪"。
 *
 * 本文件只做三件事，且**不含任何 React / obsidian 依赖**（可在 jest 直接测）：
 *   1. 七态定义（唯一一套）：新进来 / 积压 / 暂放 / 待复筛 / 已留下 / 已用 / 已放走
 *   2. 纯函数：按优先级把一个块的标志位解析成唯一状态 + 计数 + 求和自检
 *   3. 文案常量：chip、状态、来源标签、通过率口径、水情/河况名
 *
 * 方案依据：`生成的文档/2026-10-31/大河田野-方案v6.md` §六、§七
 * 命名依据：`生成的文档/2026-10-31/大河田野-方案v5.md` §二
 *
 * 铁律：
 *   - 一块只能有一个状态（优先级命中即停），否则水位条求和必然不等于总数。
 *   - 状态说"它现在在哪"，来源说"它怎么进来的"，两者分层，不许混成一个徽标。
 */

// ===== 一、七态 =====

/** 七态。顺序即界面顺序：河（未过闸）→ 田（过闸了）→ 出口 */
export const BLOCK_STATES = [
  'new',
  'backlog',
  'parked',
  'gate2',
  'kept',
  'used',
  'released',
] as const

export type BlockState = (typeof BLOCK_STATES)[number]

/** 分区：river = 上排（还没过闸，等筛）；field = 下排（过闸了，等用）；exit = 出口 */
export type StateZone = 'river' | 'field' | 'exit'

export interface BlockStateDef {
  key: BlockState
  zone: StateZone
  /** 界面主标签（大字） */
  label: string
  icon: string
  /** 状态语义色键，映射见 STATE_TONE_VAR */
  tone: BlockState
  /** 一句人话：点开徽标或 tooltip 显示 */
  hint: string
  /** 这个状态下你能做什么 */
  next: string
}

export const STATE_DEFS: Record<BlockState, BlockStateDef> = {
  new: {
    key: 'new',
    zone: 'river',
    label: '新进来',
    icon: '🆕',
    tone: 'new',
    hint: '7 天内进来的，还没动过',
    next: '留下 / 放走 / 再等',
  },
  backlog: {
    key: 'backlog',
    zone: 'river',
    label: '积压',
    icon: '⏳',
    tone: 'backlog',
    hint: '进来超过 7 天，一直没动',
    next: '先清积压',
  },
  parked: {
    key: 'parked',
    zone: 'river',
    label: '暂放',
    icon: '💤',
    tone: 'parked',
    hint: '你说再等等，到期会自己回来',
    next: '提前复筛 / 放走',
  },
  gate2: {
    key: 'gate2',
    zone: 'field',
    label: '待复筛',
    icon: '📥',
    tone: 'gate2',
    hint: '过了初筛，还没过二筛',
    next: '过（进良田）/ 不过（放走）',
  },
  kept: {
    key: 'kept',
    zone: 'field',
    label: '已留下',
    icon: '📋',
    tone: 'kept',
    hint: '过完二筛，在良田里等着被用',
    next: '造文章 / 换引用 / 答问题',
  },
  used: {
    key: 'used',
    zone: 'field',
    label: '已用',
    icon: '✅',
    tone: 'used',
    hint: '已经有产出了（文章 / 引用 / 答案）',
    next: '打开产出',
  },
  released: {
    key: 'released',
    zone: 'exit',
    label: '已放走',
    icon: '🗄',
    tone: 'released',
    hint: '你放走的，在旧料里，7 天内能找回',
    next: '找回 / 粉碎',
  },
}

/** 上排（河）与下排（田）——首页六格就是按这个分区排的 */
export const ZONE_OF: Record<BlockState, StateZone> = {
  new: 'river',
  backlog: 'river',
  parked: 'river',
  gate2: 'field',
  kept: 'field',
  used: 'field',
  released: 'exit',
}

/** 首页六格：河三格 + 田三格（已放走单独一行，不占格） */
export const WATER_LEVEL_CELLS: BlockState[] = ['new', 'backlog', 'parked', 'gate2', 'kept', 'used']

export const ZONE_LABELS: Record<StateZone, string> = {
  river: '河 · 还没过闸',
  field: '田 · 过闸了',
  exit: '出口',
}

export const STATE_TONE_VAR: Record<BlockState, string> = {
  new: 'var(--fm-state-new)',
  backlog: 'var(--fm-state-backlog)',
  parked: 'var(--fm-state-parked)',
  gate2: 'var(--fm-state-gate2)',
  kept: 'var(--fm-state-kept)',
  used: 'var(--fm-state-used)',
  released: 'var(--fm-state-released)',
}

/**
 * 内联徽标用的十六进制色（需要拼 alpha 后缀，`var()` 拼不了）。
 * 与 STATE_TONE_VAR 同义；改色两处一起改。色系：蓝→琥珀→沙→青→深青→灰绿→砖红，
 * 不用红绿表好坏（中文语境红=涨）。
 */
export const STATE_COLORS: Record<BlockState, string> = {
  new: '#5a9fd8',
  backlog: '#c69036',
  parked: '#b89868',
  gate2: '#5aa88c',
  kept: '#4a8ab0',
  used: '#7a8a7a',
  released: '#b06a5a',
}

// ===== 二、状态解析（纯函数） =====

/**
 * 判定一个块需要的标志位。全部由现有数据派生，**不新增字段**：
 *   inInbox  ← computeInbox（近 7 天 ∪ 手动挑选，且未 done）
 *   picked   ← pd.fieldPicked
 *   ripe     ← pd.ripeMarks（初筛点了"留"）
 *   inPool   ← computePastureInfo（自动过闸 ∪ 初筛直留）
 *   curated  ← pd.pastureCurated（过了二筛，沉淀为优质）
 *   used     ← workshopHistory.blockIds ∪ 已落地引用
 *   parked   ← pd.skippedIds
 *   released ← pd.discarded 且未 reborn
 */
export interface BlockStateFlags {
  inInbox?: boolean
  picked?: boolean
  ripe?: boolean
  inPool?: boolean
  curated?: boolean
  used?: boolean
  parked?: boolean
  released?: boolean
}

/**
 * 七态解析：**优先级从高到低，命中即停**。
 * 顺序不可随意的原因：
 *   - released 最优先：放走的块即使曾经产出过，也该在旧料里被找回，不该继续算"已用"。
 *   - used 先于 kept：有产出就是已用，不能再算库存。
 *   - curated 先于 gate2：过了二筛就是良田成员，不能再算"待复筛"。
 *   - parked 先于 new/backlog：暂放是用户显式决定，不能被"新进来"覆盖。
 */
export function resolveBlockState(f: BlockStateFlags): BlockState {
  if (f.released) return 'released'
  if (f.used) return 'used'
  if (f.curated) return 'kept'
  if (f.ripe || f.inPool) return 'gate2'
  if (f.parked) return 'parked'
  if (f.inInbox) return 'new'
  return 'backlog'
}

export type StateCounts = Record<BlockState, number>

export function emptyStateCounts(): StateCounts {
  return { new: 0, backlog: 0, parked: 0, gate2: 0, kept: 0, used: 0, released: 0 }
}

/** 统计一组块的状态分布（一块只计一次） */
export function countStates(flagsList: BlockStateFlags[]): StateCounts {
  const out = emptyStateCounts()
  for (const f of flagsList) out[resolveBlockState(f)] += 1
  return out
}

export function sumCounts(counts: StateCounts): number {
  return BLOCK_STATES.reduce((s, k) => s + (counts[k] ?? 0), 0)
}

/**
 * 水位自检：六格 + 放走 必须等于活跃块总数（不含已粉碎）。
 * 不相等时**不许静默画条**——界面显示"数据待校准"，控制台打 [水位不平]。
 */
export function checkWaterLevel(
  counts: StateCounts,
  activeTotal: number,
): { ok: boolean; counted: number; activeTotal: number; diff: number } {
  const counted = sumCounts(counts)
  return { ok: counted === activeTotal, counted, activeTotal, diff: counted - activeTotal }
}

// ===== 三、来源标签（它怎么进来的）=====

export const SOURCE_TAGS = {
  fieldKeep: { label: '初筛直留', hint: '你在初筛点了「留下」' },
  autoGate: { label: '自动过闸', hint: '命中复筛的自动进闸规则' },
  picked: { label: '你手挑的', hint: '从收件箱手动挑进来的' },
  highRating: { label: '高评分', hint: '评分达到入闸阈值' },
  favorite: { label: '收藏', hint: '被标为收藏' },
  star: { label: '星标', hint: '被标为星标' },
  highRef: { label: '高引用', hint: '被引用的次数达到阈值' },
  plan: { label: '计划引用', hint: '块上挂了计划引用标签' },
  used: { label: '已用', hint: '已经被文章 / 引用 / 答案用过' },
  autoGate2: { label: '自动进复筛', hint: '留下满 N 天后自动推进' },
  health: { label: '优质', hint: '健康分达到入闸阈值' },
} as const

export type SourceKey = keyof typeof SOURCE_TAGS

export interface PickedSources {
  shown: { key: SourceKey; label: string }[]
  /** 被折叠起来的来源（供 ＋N 的 tooltip 逐条列出，不做悬停菜单） */
  rest: { key: SourceKey; label: string }[]
  more: number
}

/**
 * 来源标签最多显示 2 个，其余收成 "＋N"。
 * 手机上没有 hover，所以第 3 个起必须能点开看，不能靠悬浮。
 */
export function pickSources(keys: SourceKey[], max = 2): PickedSources {
  const uniq = Array.from(new Set(keys))
  const toItem = (k: SourceKey) => ({ key: k, label: SOURCE_TAGS[k].label })
  return {
    shown: uniq.slice(0, max).map(toItem),
    rest: uniq.slice(max).map(toItem),
    more: Math.max(0, uniq.length - max),
  }
}

/**
 * 把 `computePastureInfo` 产出的入池原因（带 emoji 的中文字符串）翻成来源键。
 * 做这层是为了**不把展示字符串当协议**：面板改 emoji 时只需改这里，不用全库找。
 * 认不出的原因直接丢弃（不猜），宁可少一个来源标签也不要贴错。
 */
export function sourceKeysFromReasons(reasons: string[]): SourceKey[] {
  const out: SourceKey[] = []
  const push = (k: SourceKey) => { if (!out.includes(k)) out.push(k) }
  for (const r of reasons) {
    if (!r) continue
    if (r.includes('初筛直留')) { push('fieldKeep'); continue }
    if (r.includes('自动过闸')) { push('autoGate'); continue }
    if (r.includes('已用')) { push('used'); continue }
    if (r.includes('收藏')) { push('favorite'); continue }
    if (r.includes('星标')) { push('star'); continue }
    if (r.includes('被引用')) { push('highRef'); continue }
    if (r.includes('计划引用')) { push('plan'); continue }
    if (r.includes('优质') || r.includes('分')) { push('health'); continue }
    if (r.startsWith('⭐')) { push('highRating'); continue }
  }
  return out
}

// ===== 四、通过率口径 =====

export type RateKey = 'gate1' | 'gate2' | 'produced'

export interface RateDef {
  key: RateKey
  label: string
  /** 分子说人话 */
  numerator: string
  /** 分母说人话 */
  denominator: string
  /** 事件表上线前只能算存量比时的名字 */
  stockLabel: string
}

export const RATE_DEFS: Record<RateKey, RateDef> = {
  gate1: {
    key: 'gate1',
    label: '初筛',
    numerator: '本周留下',
    denominator: '留下 + 放走（不含暂放）',
    stockLabel: '初筛留存比',
  },
  gate2: {
    key: 'gate2',
    label: '复筛',
    numerator: '本周过二筛',
    denominator: '过二筛 + 二筛放走',
    stockLabel: '复筛留存比',
  },
  produced: {
    key: 'produced',
    label: '成文',
    numerator: '本周有产出',
    denominator: '过二筛总数',
    stockLabel: '产出比',
  },
}

export interface RateText {
  /** 百分比文案；分母为 0 时是 '—' */
  percent: string
  /** 分数文案，如 31/48；分母为 0 时是 '0/0' */
  fraction: string
  /** 是否无数据（界面显示 '—' 而不是 0%） */
  empty: boolean
  /** 0~1，画微条用 */
  ratio: number
}

/**
 * 通过率展示：**永远带分母**（31/48），分母为 0 显示 '—' 而不是 0%。
 * 参考图里最值钱的一点就是分母露出来——用户能自己核对。
 */
export function formatRate(numerator: number, denominator: number): RateText {
  const n = Number.isFinite(numerator) ? Math.max(0, numerator) : 0
  const d = Number.isFinite(denominator) ? Math.max(0, denominator) : 0
  if (d <= 0) return { percent: '—', fraction: '0/0', empty: true, ratio: 0 }
  const r = Math.min(1, n / d)
  return {
    percent: Math.round(r * 100) + '%',
    fraction: n + '/' + d,
    empty: false,
    ratio: r,
  }
}

// ===== 五、水情 / 河况 =====

export const WATER_STATES = {
  flood: { label: '汛期', hint: '来得猛', advice: '一屏 5 块，先保通过，别保精致' },
  normal: { label: '平水', hint: '正常', advice: '按平常节奏筛' },
  low: { label: '枯水', hint: '没新料', advice: '去翻旧料，或去偶遇碰一对' },
  unknown: { label: '水情未定', hint: '还差几周数据', advice: '攒够 4 周才判得准' },
} as const

export type WaterStateKey = keyof typeof WATER_STATES

export const RIVER_HEALTH = {
  smooth: { label: '通畅', advice: '不用管' },
  silting: { label: '偏堵', advice: '今天清 5 块' },
  blocked: { label: '堵塞', advice: '开洪峰模式，批量放走' },
  repeat: { label: '反复', advice: '去旧料翻一遍' },
  dry: { label: '河床干了', advice: '去收件箱看看，或者去旧料翻翻' },
  unknown: { label: '数据未定', advice: '攒够 30 块再看' },
} as const

export type RiverHealthKey = keyof typeof RIVER_HEALTH

// ===== 六、导航与空状态 =====

export const CHIPS = [
  { key: 'overview', label: '总览', icon: '🧭' },
  { key: 'filter', label: '筛选', icon: '🔍' },
  { key: 'workshop', label: '工坊', icon: '🛠' },
  { key: 'market', label: '集市', icon: '🛒' },
  { key: 'question', label: '问题台', icon: '❓' },
  { key: 'cold', label: '冷区', icon: '🐚' },
] as const

export type ChipKey = (typeof CHIPS)[number]['key']

/** 空状态统一说"下一步去哪"，不写"暂无数据" */
export const EMPTY_STATES = {
  gate1: '这里空了。去收件箱看看有没有新东西',
  gate2: '没有待复筛的。去初筛留几块',
  kept: '良田空着。去复筛过几块',
  workshop: '还没有文章。从良田挑 3 块就能起一篇',
  market: '货架空了。去良田上几件',
  question: '还没有要答的题。先问一句「这块能回答什么」',
  cold: '这里干净',
  overview: '河床是干的。去收件箱看看，或者去旧料翻翻',
} as const

export type EmptyStateKey = keyof typeof EMPTY_STATES
