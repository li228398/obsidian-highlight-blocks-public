/**
 * 数据分级阈值通用注册表（方案 B）
 * 各视图指标（居民健康分、Flomo 热力图等）的「数值范围」断点集中配置。
 * 颜色保持各视图默认，注册表只管数值范围（按需求「只配数值范围」）。
 */
export type MetricKind = 'upper-bound' | 'lower-bound'

export interface MetricLevel {
  /** upper-bound: 值 < bound 归入本级；lower-bound: 值 >= bound 归入本级 */
  label: string
  bound: number
  /** 离散指标的本级固定分（可选；连续插值指标用 score 作为插值锚点） */
  score?: number
}

export interface MetricDef {
  id: string
  label: string
  unit: string
  kind: MetricKind
  /** 默认断点（末级 bound 用 NO_UPPER_BOUND 表示无上限，保证 JSON 可序列化） */
  levels: MetricLevel[]
  /** 连续插值指标在 value=0 处的分数（仅 interpolateScore 使用） */
  baseScore?: number
}

/** 用户覆盖：settings.metricThresholds[id] = { levels: [{label, bound}] } */
export interface MetricOverride {
  levels: { label: string; bound: number }[]
}

/** 代替 Infinity，保证设置 JSON 可序列化（任何真实值都 < 此数） */
export const NO_UPPER_BOUND = 1e12

// 模块级覆盖缓存（插件加载时由 setMetricOverrides 注入）
let overrides: Record<string, MetricLevel[]> = {}

export function setMetricOverrides(o?: Record<string, MetricOverride> | undefined) {
  overrides = {}
  if (o) {
    for (const id of Object.keys(o)) {
      const lv = o[id]?.levels
      if (Array.isArray(lv) && lv.length) {
        overrides[id] = lv.map(l => ({ label: l.label, bound: l.bound }))
      }
    }
  }
}

export function getMetricLevels(id: string): MetricLevel[] {
  const def = METRIC_REGISTRY.find(d => d.id === id)
  if (!def) return []
  const ov = overrides[id]
  if (!ov || ov.length === 0) return def.levels
  // 合并：以基础层级数为准，覆盖按索引生效，缺失/越界项回退基础定义（含 score）。
  // 这样即使用户覆盖的层级数与基础定义不一致（覆盖更短），返回的每一级都保证有 bound，
  // 避免设置页渲染时访问 undefined.bound 导致崩溃。
  return def.levels.map((base, i) => {
    const o = ov[i]
    if (!o) return base
    return {
      label: o.label ?? base.label,
      bound: typeof o.bound === 'number' ? o.bound : base.bound,
      score: typeof o.score === 'number' ? o.score : base.score
    }
  })
}

export function getMetricDef(id: string): MetricDef | undefined {
  return METRIC_REGISTRY.find(d => d.id === id)
}

/** 分类：返回级别索引（0-based） */
export function classifyMetric(value: number, def: MetricDef): number {
  const levels = getMetricLevels(def.id)
  if (levels.length === 0) return 0
  if (def.kind === 'lower-bound') {
    if (value < levels[0].bound) return 0
    let idx = 0
    for (let i = 0; i < levels.length; i++) {
      if (value >= levels[i].bound) idx = i + 1
    }
    return idx
  }
  // upper-bound
  for (let i = 0; i < levels.length; i++) {
    if (value < levels[i].bound) return i
  }
  return levels.length - 1
}

/** 热力图专用（lower-bound, count<=0 为 0 级不活跃） */
export function classifyHeatmap(count: number, levels: MetricLevel[]): number {
  if (count <= 0 || levels.length === 0) return 0
  let idx = 0
  for (let i = 0; i < levels.length; i++) {
    if (count >= levels[i].bound) idx = i + 1
  }
  return idx
}

/** 连续分段线性插值（仅 obesity 这类指标使用；其余离散指标直接用 level.score） */
export function interpolateScore(value: number, levels: MetricLevel[], baseScore = 0): number {
  if (levels.length === 0) return baseScore
  if (value <= 0) return baseScore
  const first = levels[0]
  if (value < first.bound) {
    const s0 = first.score ?? baseScore
    return baseScore + ((value - 0) / (first.bound - 0)) * (s0 - baseScore)
  }
  for (let i = 0; i < levels.length - 1; i++) {
    const lo = levels[i]
    const hi = levels[i + 1]
    if (value < hi.bound) {
      const sLo = lo.score ?? baseScore
      const sHi = hi.score ?? baseScore
      const t = (value - lo.bound) / (hi.bound - lo.bound)
      return sLo + t * (sHi - sLo)
    }
  }
  const last = levels[levels.length - 1]
  return last.score ?? baseScore
}

export const METRIC_REGISTRY: MetricDef[] = [
  {
    id: 'resident-obesity',
    label: '居民肥胖度（字数）',
    unit: '字',
    kind: 'upper-bound',
    baseScore: 0,
    levels: [
      { label: '过瘦', bound: 20, score: 20 },
      { label: '偏瘦', bound: 50, score: 60 },
      { label: '匀称偏瘦', bound: 100, score: 80 },
      { label: '匀称', bound: 200, score: 100 },
      { label: '匀称偏胖', bound: 300, score: 80 },
      { label: '微胖', bound: 500, score: 50 },
      { label: '肥胖', bound: 1000, score: 0 },
    ],
  },
  {
    id: 'resident-age',
    label: '居民年龄（天）',
    unit: '天',
    kind: 'upper-bound',
    levels: [
      { label: '新生儿', bound: 7 },
      { label: '幼年', bound: 30 },
      { label: '青年', bound: 90 },
      { label: '中年', bound: 365 },
      { label: '老年', bound: NO_UPPER_BOUND },
    ],
  },
  {
    id: 'resident-completeness',
    label: '居民完整度（分项得分）',
    unit: '分',
    kind: 'upper-bound',
    levels: [
      { label: '严重缺失', bound: 35 },
      { label: '部分缺失', bound: 70 },
      { label: '良好', bound: 100 },
      { label: '完美', bound: NO_UPPER_BOUND },
    ],
  },
  {
    id: 'resident-update',
    label: '更新活跃度（次数）',
    unit: '次',
    kind: 'upper-bound',
    levels: [
      { label: '从未更新', bound: 1, score: 0 },
      { label: '较少', bound: 5, score: 40 },
      { label: '一般', bound: 10, score: 70 },
      { label: '活跃', bound: NO_UPPER_BOUND, score: 100 },
    ],
  },
  {
    id: 'resident-reference',
    label: '引用加成（被引数）',
    unit: '次',
    kind: 'upper-bound',
    levels: [
      { label: '普通', bound: 3, score: 0 },
      { label: '知名', bound: 10, score: 10 },
      { label: '明星', bound: NO_UPPER_BOUND, score: 20 },
    ],
  },
  {
    id: 'flomo-heatmap',
    label: 'Flomo 热力图等级（每日块数）',
    unit: '块/天',
    kind: 'lower-bound',
    levels: [
      { label: '一级', bound: 1 },
      { label: '二级', bound: 2 },
      { label: '三级', bound: 5 },
      { label: '四级', bound: 10 },
      { label: '五级', bound: 20 },
    ],
  },
]
