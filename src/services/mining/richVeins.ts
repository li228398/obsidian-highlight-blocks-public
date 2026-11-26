/**
 * 富矿体检（D4 · 纯函数）
 *
 * 「矿脉」第二个页签：不看单段，看**整篇笔记**——哪些文件最值得你回去摘。
 *
 * 口径（阈值由 `resolveVeinThresholds` 统一解析，改一处就改全页）：
 *  - 零摘录的长文：整篇一个高亮块都没有，且字数 ≥ longWords
 *  - 最近在写但摘得少：最近 activeDays 天编辑过、块数 ≤ activeMaxBlocks、字数 ≥ activeMinWords
 *
 * 2026-11-11（HB-10）：原先 longWords=800 / activeMinWords=400 是硬编码，
 * 对「文档普遍几万字」的库等于没有门槛（15033 字也被算成「摘得少」）。
 * 现在改为：**按当前库字数分布自适应（P90 / P75）+ 设置项可覆盖**，
 * 并把实际生效的阈值回传给 UI 显示，避免文案与逻辑漂移。
 *
 * 说明：本插件**没有 per-file 编辑次数**（`core/dwell.ts` 只记视图类型秒数），
 * 所以不做"改过最多"这种排行，改用"最近还在写"——数据是真的，不凑。
 */

export interface VeinFile {
  path: string
  /** 有效字符数（去空白） */
  words: number
  blockCount: number
  mtime: number
  /** 该文件内高亮块被引用次数之和 */
  backlinks: number
}

export interface VeinThresholds {
  /** 「零摘录的长文」字数门槛 */
  longWords: number
  /** 「最近在写但摘得少」的天数窗口 */
  activeDays: number
  /** 「最近在写但摘得少」的块数上限 */
  activeMaxBlocks: number
  /** 「最近在写但摘得少」的字数门槛 */
  activeMinWords: number
}

export const DEFAULT_VEIN_THRESHOLDS: VeinThresholds = {
  longWords: 800,
  activeDays: 7,
  activeMaxBlocks: 2,
  activeMinWords: 400,
}

/** 设置里可覆盖的字段（留空 = 跟随自适应） */
export interface VeinThresholdOverride {
  longWords?: number
  activeMinWords?: number
  activeDays?: number
  activeMaxBlocks?: number
}

/** 样本太少时不做自适应（几十篇的小库分位数没有代表性） */
export const VEIN_AUTO_MIN_SAMPLES = 20

/** 线性插值分位数（q ∈ [0,1]），输入必须已升序 */
export function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0
  if (sortedAsc.length === 1) return sortedAsc[0]
  const pos = (sortedAsc.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sortedAsc[lo]
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (pos - lo)
}

function positiveInt(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined
  return Math.round(v)
}

/**
 * 解析本次实际使用的阈值。
 * - 自适应：longWords = max(默认 800, P90)，activeMinWords = max(默认 400, P75)；
 * - 覆盖：设置里填了正数就用它（`0` / 空 / 负数视为「跟随自适应」）；
 * - **不强制 activeMinWords < longWords**：两组口径语义不同（一个看「0 块长文」，
 *   一个看「近期 0–2 块」），用户把近期门槛设得比长文门槛还高是合理诉求。
 */
export function resolveVeinThresholds(
  files: VeinFile[],
  override: VeinThresholdOverride = {},
): { thresholds: VeinThresholds; source: 'auto' | 'manual' } {
  const words = files
    .map(f => f.words)
    .filter(w => typeof w === 'number' && Number.isFinite(w) && w > 0)
    .sort((a, b) => a - b)

  const auto = words.length >= VEIN_AUTO_MIN_SAMPLES
    ? {
      longWords: Math.max(DEFAULT_VEIN_THRESHOLDS.longWords, Math.round(quantile(words, 0.9))),
      activeMinWords: Math.max(DEFAULT_VEIN_THRESHOLDS.activeMinWords, Math.round(quantile(words, 0.75))),
    }
    : {
      longWords: DEFAULT_VEIN_THRESHOLDS.longWords,
      activeMinWords: DEFAULT_VEIN_THRESHOLDS.activeMinWords,
    }

  const manualLong = positiveInt(override.longWords)
  const manualActive = positiveInt(override.activeMinWords)

  return {
    thresholds: {
      longWords: manualLong ?? auto.longWords,
      activeMinWords: manualActive ?? auto.activeMinWords,
      activeDays: positiveInt(override.activeDays) ?? DEFAULT_VEIN_THRESHOLDS.activeDays,
      activeMaxBlocks: positiveInt(override.activeMaxBlocks) ?? DEFAULT_VEIN_THRESHOLDS.activeMaxBlocks,
    },
    source: manualLong !== undefined || manualActive !== undefined ? 'manual' : 'auto',
  }
}

export interface Veins {
  /** 零摘录的长文（按字数降序） */
  longUntouched: VeinFile[]
  /** 最近在写但摘得少（按最近编辑降序） */
  activeSparse: VeinFile[]
  /**
   * 整库密度分布（2026-10-20 新增：把「内容密度地图」并进富矿体检，不再单开视图）。
   * 不画热图 —— 一行数字就能回答"库里有多少富矿、多少荒地"。
   */
  distribution: {
    /** 富矿：0 块 + 长文 */
    rich: number
    /** 有矿：0 块 + 中等长度 */
    medium: number
    /** 已开采：至少 1 块 */
    harvested: number
    /** 荒地：0 块 + 短于中等门槛 */
    sparse: number
    total: number
  }
  /** 本次实际生效的阈值（UI 用它显示「≥ N 字」，避免文案与逻辑漂移） */
  thresholds: VeinThresholds
  /** 阈值来源：auto = 按库分布自适应，manual = 设置里覆盖过 */
  thresholdSource: 'auto' | 'manual'
}

export function computeRichVeins(
  files: VeinFile[],
  now: number = Date.now(),
  t: VeinThresholds = DEFAULT_VEIN_THRESHOLDS,
  source: 'auto' | 'manual' = 'auto',
): Veins {
  const windowMs = t.activeDays * 86400000

  const longUntouched = files
    .filter(f => f.blockCount === 0 && f.words >= t.longWords)
    .sort((a, b) => b.words - a.words)

  const activeSparse = files
    .filter(f =>
      now - f.mtime <= windowMs &&
      f.blockCount <= t.activeMaxBlocks &&
      f.words >= t.activeMinWords,
    )
    .sort((a, b) => b.mtime - a.mtime)

  // 四层必须互斥且合起来等于 total。2026-11-11（HB-10）：手填阈值可能让
  // activeMinWords > longWords，旧实现里 rich 与 sparse 就会重叠（占比加起来超过 100%），
  // 所以 medium / sparse 都以 longWords 为外边界，口径始终是「先分长文，再分长短」。
  const distribution = {
    rich: files.filter(f => f.blockCount === 0 && f.words >= t.longWords).length,
    medium: files.filter(f => f.blockCount === 0 && f.words < t.longWords && f.words >= t.activeMinWords).length,
    harvested: files.filter(f => f.blockCount > 0).length,
    sparse: files.filter(f => f.blockCount === 0 && f.words < t.longWords && f.words < t.activeMinWords).length,
    total: files.length,
  }

  return { longUntouched, activeSparse, distribution, thresholds: t, thresholdSource: source }
}
