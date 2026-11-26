/**
 * 记忆森林 · 阈值与口径的**单一来源**（2026-10-16 新建，重构方案 P0）
 *
 * 为什么要有这个文件：这些阈值原先散落在 5 处（叶子状态 / 落叶堆分组 / 冻土沉层 /
 * 解冻消耗 / 质量分档），改一处忘四处；更糟的是"逾期"被按**两种口径各算一遍**
 * （types.ts 的日期比较 vs index.tsx 的日期差）—— 两者一旦漂移，堆里分组和叶子显示
 * 就会互相矛盾，正是"落叶堆里混着绿叶开花"那类错乱的土壤。
 *
 * 规矩（写进方案 §九）：
 *   ① 新阈值只加在这里，任何地方要判断天数/概率都从这里取，不要再写魔法数；
 *   ② 改这里的值 = 改全库行为，所以每个常量都注明"现状出处"，便于回归对照。
 */

/** 松动（原"黄叶"）预警窗口：距下次复习 ≤ N 天（含今天）。现状 types.ts 硬编码 3。 */
export const LOOSE_WINDOW_DAYS = 3

/**
 * 落叶堆「即将到期(upcoming)」收容窗口：普通质量卡放宽到 7 天，其它 3 天。
 * 现状 index.tsx:399-401（B4：低质量卡提前进入待复习，强化间隔重复）。
 */
export const UPCOMING_WINDOW_DAYS = { normal: 7, other: 3 } as const

/**
 * 落叶堆 → 冻土自动沉层阈值（掉落满 N 天进哪一层）。**可在设置里调**
 * （设置页「检索与复习 → 记忆森林 · 冻土节奏」）。
 *
 * ⚠️ 四层线**不是等差数列**（30 / 60 / 120 / 180：浅→中 +30，中→深 +60，深→底 +60），
 * 所以不要试图用"起始线 + 固定间距"两个数反推 —— 那样默认值就复现不出原行为，
 * 等于悄悄改了全库口径。这里就老实给四个数，用户改哪个就是哪个。
 * 约束只有一条：必须**依次递增**（由 `resolveGlacierSinkDays` 兜住，见下）。
 */
export const GLACIER_SINK_DEFAULT = { shallow: 30, mid: 60, deep: 120, bottom: 180 } as const

/** 可配范围（单位：天）。四层共用同一区间，单调性由解析函数保证。 */
export const GLACIER_SINK_RANGE = { min: 7, max: 720, step: 1 } as const

/** 设置里存的原始配置（缺省/脏数据一律由 resolveGlacierSinkDays 兜底）。 */
export type GlacierSinkConfig = Partial<GlacierSinkDays>

/** 解析后的四层阈值（天）。 */
export interface GlacierSinkDays {
  shallow: number
  mid: number
  deep: number
  bottom: number
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  // 只认真正的 number：`Number(null)` 是 0、`Number('30')` 是 30，用它们会把空 / 字符串配置
  // 默默当成合法天数（deep:null 会变成 7 天）。这里一律当"没配"处理。
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.min(max, Math.max(min, Math.round(v)))
}

/**
 * 由设置解析出四层阈值 —— **全局唯一口径**，任何需要判断"是否该冻结 / 沉到哪层"的地方都走它。
 *
 * 三条保证：
 *   ① 缺省、非数字、越界 → 回落到该层的默认值（设置被手改脏也不能把森林算崩）；
 *   ② 四层**严格递增**：后面每层至少比前一层大 1 天（用户把中层的数字拖到比浅层小也不会出事）；
 *   ③ 默认调用（无参）恒等于原硬编码 30 / 60 / 120 / 180。
 */
export function resolveGlacierSinkDays(cfg?: GlacierSinkConfig | null): GlacierSinkDays {
  const { min, max } = GLACIER_SINK_RANGE
  const shallow = clampInt(cfg?.shallow, min, max, GLACIER_SINK_DEFAULT.shallow)
  const mid = Math.max(shallow + 1, clampInt(cfg?.mid, min, max, GLACIER_SINK_DEFAULT.mid))
  const deep = Math.max(mid + 1, clampInt(cfg?.deep, min, max, GLACIER_SINK_DEFAULT.deep))
  const bottom = Math.max(deep + 1, clampInt(cfg?.bottom, min, max, GLACIER_SINK_DEFAULT.bottom))
  return { shallow, mid, deep, bottom }
}

/**
 * 冻土节奏预设 —— 日常设置**只给这一档**，四条滑块降级进「高级」。
 *
 * 为什么：四层各一个滑块 = 用户要同时理解 4 个数字 + 递增约束，是学习成本最高的
 * 一块；而绝大多数人只是想说"别那么快冻上 / 快点封存"。预设把 4 个数字压成一个选择。
 * 四个滑块本身不删（放高级里），所以「自定义」仍是可达的。
 */
export const GLACIER_SINK_PRESETS = {
  slow: { label: '慢 · 45/90/180/270 天', days: { shallow: 45, mid: 90, deep: 180, bottom: 270 } },
  normal: { label: '中 · 30/60/120/180 天', days: { shallow: 30, mid: 60, deep: 120, bottom: 180 } },
  fast: { label: '快 · 14/30/60/90 天', days: { shallow: 14, mid: 30, deep: 60, bottom: 90 } },
} as const

export type GlacierSinkPresetKey = keyof typeof GLACIER_SINK_PRESETS

/** 反查当前四层阈值落在哪个预设上；对不上就是用户在高级里自己调过。 */
export function matchGlacierSinkPreset(days: GlacierSinkDays): GlacierSinkPresetKey | 'custom' {
  for (const key of Object.keys(GLACIER_SINK_PRESETS) as GlacierSinkPresetKey[]) {
    const p = GLACIER_SINK_PRESETS[key].days
    if (p.shallow === days.shallow && p.mid === days.mid && p.deep === days.deep && p.bottom === days.bottom) return key
  }
  return 'custom'
}

/** 成长阶段阈值（净历练 netReps）：绿叶 / 开花 / 果实。现状 types.ts:371-374。 */
export const GROWTH_NET_REPS = { leaf: 1, flower: 3, fruit: 6 } as const

/**
 * 逾期焦虑治理（2026-11-05 批 2）：
 * 逾期 ≥ 阈值时，首屏主 CTA 从「开始复习 N 张」改成「先救最久 5 张」。
 * 数字就是这次真要做的量，总量退到副标题 —— 防止"被逾期淹没 → 逃避"。
 * 阈值与剂量放在同一处，避免 TodaySection 与启动动作各写一份漂移。
 */
export const OVERDUE_RESCUE_THRESHOLD = 20
export const OVERDUE_RESCUE_SIZE = 5

/** 质量档位阈值（当前留存概率 R）：优质 / 良好。现状 types.ts:304-306。 */
export const QUALITY_R_THRESHOLDS = { excellent: 0.9, good: 0.75 } as const

/**
 * 新梯子里「精品」的留存概率门槛（方案默认值 0.97，配合"从未遗忘"双条件）。
 * 本轮只定义不启用 —— P1 换身份键时才生效，先让 P0 保持零可见变化。
 */
export const PRIME_R_THRESHOLD = 0.97

/** 分解逾期落叶的养分奖励。现状 index.tsx:652（DECOMPOSE_REWARD）。 */
export const DECOMPOSE_NUTRIENT_REWARD = 8

/**
 * 未排程老卡的兜底首次复习间隔（天）：nextReview 缺失或早于创建时间时使用。
 * 现状在 types.ts 与 index.tsx 各写一份 2，这里统一。
 */
export const FALLBACK_FIRST_INTERVAL_DAYS = 2

/**
 * 列表里没标题的块，用正文前多少个字符当标题 —— **全森林统一这一个长度**。
 *
 * 为什么归一：原先这里散着 30 / 25 / 24 / 20 四档（冻土 25、护林员日志 20、
 * 落叶堆 30、成长榜 24），同一张卡在四个分区里被截成四种长度，看着像四个不同的块。
 * 取 24：比 20 少截断、比 30 更不容易在窄屏换行。
 */
export const BLOCK_TITLE_MAX_CHARS = 24

/** 本地时区当天 0 点（供逾期判定使用：以"日期"为边界，避免同一天内被误判成逾期）。 */
export function localMidnight(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
