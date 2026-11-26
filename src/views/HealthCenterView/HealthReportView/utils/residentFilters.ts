/**
 * 居民筛选 —— 单一真相源（2026-11-09，S0）
 *
 * 重构前同一批筛选在三个地方各写一份，而且口径互相打架：
 *   「字数偏多」：待助列表 = metrics 肥胖档(≥300) / 社区走访 = >200 字 / 社区统计 = >500 字 / UI 文案 = ">500字"
 *   「完整度低」：待助列表 = completenessScore<50 / 社区走访 = 字数<50 或无标签或无标题（完全两回事）
 *   「更新少」：待助列表 = updateCount 档位 / 社区走访 = 距更新 >30 天
 *   「未评分」：一处在用 !userRating（0 也算未评分）
 * 结果：同一个居民在不同页面被判成不同结果。
 *
 * 现在统一到这里，阈值取自 core/metricThresholds 的注册表（唯一权威），
 * 文案提示也写进 hint，UI 不再手写字面量。
 *
 * ⚠️ 2026-11-09 现状：上面这些已全部收敛 —— 待助列表 / 社区走访 / 社区统计 / 优秀榜
 * 都走本文件，别处不要再写阈值。边界由 build-config/test/residentFilterConsistency.test.ts
 * 锁死：改阈值要同步改测试，并确认 countByFilter 与 applyResidentFilters 给出同一个数字
 * （社区卡上显示「字数偏多 12 人」，点进去就必须正好 12 条）。
 */
import type { HighlightBlock } from '../../../../types.ts'
import type { HealthMetrics } from '../../../../core/healthCalculations'
import { safeTags, safeTheme } from '../../../../core/schemaGuards.ts'
import { hasUserTitle } from '../../../../core/blockTitle'
import { hasCompletenessDefect } from '../generators'
import {
  isEmptyResident,
  isThinResident,
  residentWordCount,
} from './residentClassify'

const MS_PER_DAY = 24 * 60 * 60 * 1000
const STALE_UPDATE_DAYS = 30

export type ResidentFilterKey =
  | 'all'
  | 'aging'
  | 'fat'
  | 'thin'
  | 'empty'
  | 'lowCompleteness'
  | 'rarelyUpdated'
  | 'unrated'
  | 'excellentThin'
  | 'homeless'
  | 'noTag'
  | 'hasTag'
  | 'noTitle'
  | 'defect'

export interface ResidentFilterDef {
  key: ResidentFilterKey
  /** 界面显示名（保持与历史文案一致，避免用户找不到熟悉的筛选项） */
  label: string
  /** 口径说明，直接显示在 tooltip / 副标题上，防止文案与实现再次脱节 */
  hint: string
  test: (block: HighlightBlock, metrics: HealthMetrics) => boolean
}

export const RESIDENT_FILTERS: ResidentFilterDef[] = [
  { key: 'all', label: '全部', hint: '不筛选', test: () => true },
  {
    key: 'aging',
    label: '老龄化',
    // 边界（测试已锁死）：resident-age 是 upper-bound，classifyMetric 用 `value < bound`，
    // ageDays=90 落到「中年」档（89 还是青年）。所以口径是「≥90 天」。
    // 旧实现写的是 `age > 90`，正好漏掉第 90 天那批 —— 统一后已修正。
    hint: '创建 ≥90 天（中年及以上）',
    test: (_b, m) => m.ageStage === '中年' || m.ageStage === '老年',
  },
  {
    key: 'fat',
    label: '字数偏多',
    hint: '正文 ≥300 字（微胖及以上）',
    test: (_b, m) => m.obesityLevel === '微胖' || m.obesityLevel === '肥胖',
  },
  { key: 'thin', label: '字数偏少', hint: '1–49 字', test: (b) => isThinResident(b) },
  { key: 'empty', label: '正文字数为0', hint: '正文空白', test: (b) => isEmptyResident(b) },
  {
    key: 'lowCompleteness',
    label: '完整度低',
    hint: '完整度 <50 分（主题/标签/标题不齐）',
    test: (_b, m) => m.completenessScore < 50,
  },
  {
    key: 'rarelyUpdated',
    label: '更新少',
    hint: '从未更新，或超过 30 天没动',
    test: (b) => {
      if ((b.updateCount || 0) === 0) return true
      const last = b.updatedAt || b.createdAt || Date.now()
      return (Date.now() - last) / MS_PER_DAY > STALE_UPDATE_DAYS
    },
  },
  { key: 'unrated', label: '未评分', hint: '还没打星', test: (_b, m) => m.ratingScore === null },
  {
    key: 'excellentThin',
    label: '优质缺标签',
    hint: '3 星但元数据没补齐',
    test: (_b, m) => m.ratingScore === 100 && m.completenessScore < 100,
  },
  {
    key: 'homeless',
    label: '无家可归',
    hint: '没有归入任何社区',
    test: (b) => !safeTheme(b).trim(),
  },
  { key: 'noTag', label: '无标签', hint: '一个标签都没有', test: (b) => safeTags(b).length === 0 },
  { key: 'hasTag', label: '有标签', hint: '至少一个标签', test: (b) => safeTags(b).length > 0 },
  { key: 'noTitle', label: '缺标题', hint: '标题还是按首行临时兜的', test: (b) => !hasUserTitle(b) },
  { key: 'defect', label: '缺元数据', hint: '主题 / 标签 / 标题缺其一', test: (b) => hasCompletenessDefect(b) },
]

export const RESIDENT_FILTER_BY_KEY: Record<ResidentFilterKey, ResidentFilterDef> = RESIDENT_FILTERS.reduce(
  (acc, f) => { acc[f.key] = f; return acc },
  {} as Record<ResidentFilterKey, ResidentFilterDef>,
)

/** 界面 chip 的显示顺序（沿用旧顺序，新增项追加在后面） */
export const RESIDENT_FILTER_LABELS: string[] = RESIDENT_FILTERS.map(f => f.label)

const LABEL_TO_KEY = new Map<string, ResidentFilterKey>(RESIDENT_FILTERS.map(f => [f.label, f.key]))

/**
 * 兼容旧的字符串筛选值（各页面 useState<string> 存的是中文标签）。
 * 未知值按「全部」处理，不抛错 —— 历史设置里可能残留已删除的筛选项。
 */
export function filterKeyOf(label: string | undefined | null): ResidentFilterKey {
  if (!label) return 'all'
  return LABEL_TO_KEY.get(label) || 'all'
}

/** 单个居民是否命中筛选项 */
export function matchResidentFilter(
  label: string | undefined | null,
  block: HighlightBlock,
  metrics: HealthMetrics,
): boolean {
  const def = RESIDENT_FILTER_BY_KEY[filterKeyOf(label)]
  return def ? def.test(block, metrics) : true
}

export interface ApplyFiltersOptions<T> {
  items: T[]
  getBlock: (item: T) => HighlightBlock
  /** 从 block 现算 metrics（列表项只有 block 时用这个） */
  getMetrics?: (block: HighlightBlock) => HealthMetrics
  /** 列表项里已经带了 metrics（如 DistressedResident）时用这个，避免重算 */
  getMetricsOfItem?: (item: T) => HealthMetrics
  /** 中文筛选标签，未知值按「全部」 */
  filter?: string | null
  search?: string | null
  /** 标签筛选（社区走访用），空则忽略 */
  tagFilter?: string | null
  /** 额外过滤谓词（例如社区走访里限定本社区） */
  extra?: (item: T) => boolean
}

/** 统一执行「筛选 + 搜索 + 标签筛选」，所有居民列表都走这里 */
export function applyResidentFilters<T>(opts: ApplyFiltersOptions<T>): T[] {
  const { items, getBlock, getMetrics, getMetricsOfItem, filter, search, tagFilter, extra } = opts
  const key = filterKeyOf(filter)
  const def = RESIDENT_FILTER_BY_KEY[key]
  const q = (search || '').trim().toLowerCase()
  const tag = (tagFilter || '').trim().toLowerCase()

  return items.filter(item => {
    if (extra && !extra(item)) return false
    const block = getBlock(item)
    if (!block) return false

    if (def && key !== 'all') {
      const metrics = getMetricsOfItem ? getMetricsOfItem(item) : getMetrics ? getMetrics(block) : null
      if (metrics && !def.test(block, metrics)) return false
    }

    if (tag) {
      const tags = safeTags(block).map(t => t.toLowerCase())
      if (!tags.includes(tag)) return false
    }

    if (q) {
      const title = (block.title || '').toLowerCase()
      const content = (block.content || '').toLowerCase()
      const tags = safeTags(block).join(' ').toLowerCase()
      if (!title.includes(q) && !content.includes(q) && !tags.includes(q)) return false
    }

    return true
  })
}

/** 分区统计（社区卡 / 巡检台 / 待助概览共用），避免各处再算一遍 */
export function countByFilter(
  blocks: HighlightBlock[],
  getMetrics: (block: HighlightBlock) => HealthMetrics,
  keys: ResidentFilterKey[],
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const key of keys) {
    const def = RESIDENT_FILTER_BY_KEY[key]
    out[key] = def ? blocks.filter(b => def.test(b, getMetrics(b))).length : 0
  }
  return out
}

/** 字数口径统一出口（避免组件里直接 countCharacters(...) 再写死阈值） */
export { residentWordCount }
