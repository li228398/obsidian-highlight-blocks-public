/**
 * 数据分级阈值注册表回归。
 * 锁死：
 *   - NO_UPPER_BOUND 用 1e12 代替 Infinity（设置 JSON 可序列化）
 *   - 用户覆盖「按索引合并」：覆盖更短时缺失级回退基础定义，且每级必须仍有 bound（防设置页渲染崩）
 *   - upper-bound / lower-bound 两种分类方向相反，边界含等号
 *   - 分段线性插值在同段内连直、跨越边界连续、超出末级取末级分
 */
import { describe, it, expect, afterEach } from '@jest/globals'
import {
  NO_UPPER_BOUND,
  METRIC_REGISTRY,
  setMetricOverrides,
  getMetricLevels,
  getMetricDef,
  classifyMetric,
  classifyHeatmap,
  interpolateScore,
  MetricLevel,
} from '../../src/core/metricThresholds'

afterEach(() => setMetricOverrides(undefined))

describe('注册表完整性', () => {
  it('NO_UPPER_BOUND 是有限大数，序列化不出现 Infinity', () => {
    expect(NO_UPPER_BOUND).toBe(1e12)
    expect(Number.isFinite(NO_UPPER_BOUND)).toBe(true)
    const json = JSON.stringify(METRIC_REGISTRY)
    expect(json).not.toContain('Infinity')
    expect(JSON.parse(json)).toHaveLength(METRIC_REGISTRY.length)
  })

  it('每个定义都有 id/label/unit/kind/levels，且所有阈值都是有限数', () => {
    for (const def of METRIC_REGISTRY) {
      expect(def.id).toBeTruthy()
      expect(def.label).toBeTruthy()
      expect(def.unit).toBeTruthy()
      expect(['upper-bound', 'lower-bound']).toContain(def.kind)
      expect(def.levels.length).toBeGreaterThan(0)
      for (const lv of def.levels) {
        expect(typeof lv.bound).toBe('number')
        expect(Number.isFinite(lv.bound)).toBe(true)
        expect(lv.bound).toBeGreaterThan(0)
      }
    }
  })

  it('开放式分级（无上限）用 NO_UPPER_BOUND 哨兵，而不是 Infinity', () => {
    const openEnded = METRIC_REGISTRY.filter(
      (d) => d.levels[d.levels.length - 1].bound === NO_UPPER_BOUND,
    )
    expect(openEnded.map((d) => d.id).sort()).toEqual([
      'resident-age',
      'resident-completeness',
      'resident-reference',
      'resident-update',
    ])
  })

  it('id 唯一，getMetricDef 能按 id 取回，未知 id 返回 undefined', () => {
    const ids = METRIC_REGISTRY.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(getMetricDef('resident-age')?.label).toBe('居民年龄（天）')
    expect(getMetricDef('不存在')).toBeUndefined()
    expect(getMetricLevels('不存在')).toEqual([])
  })
})

describe('setMetricOverrides - 按索引合并', () => {
  it('undefined 清空覆盖，回到默认定义', () => {
    setMetricOverrides({ 'resident-age': { levels: [{ label: '自定义', bound: 1 }] } })
    expect(getMetricLevels('resident-age')[0].label).toBe('自定义')

    setMetricOverrides(undefined)
    const levels = getMetricLevels('resident-age')
    expect(levels).toHaveLength(5)
    expect(levels[0]).toEqual({ label: '新生儿', bound: 7 })
  })

  it('覆盖比基础短时，缺失级回退基础定义，且每级都仍有 bound', () => {
    setMetricOverrides({ 'resident-age': { levels: [{ label: '婴儿', bound: 3 }] } })
    const levels = getMetricLevels('resident-age')
    expect(levels).toHaveLength(5)
    expect(levels[0]).toEqual({ label: '婴儿', bound: 3 })
    expect(levels[1]).toEqual({ label: '幼年', bound: 30 })
    for (const lv of levels) expect(typeof lv.bound).toBe('number')
  })

  it('覆盖缺 bound 时回退基础阈值（防 undefined.bound 崩设置页）', () => {
    setMetricOverrides({ 'resident-age': { levels: [{ label: '只有名字' } as any] } })
    const levels = getMetricLevels('resident-age')
    expect(levels[0].label).toBe('只有名字')
    expect(levels[0].bound).toBe(7)
  })

  it('覆盖不会丢掉基础定义的 score（插值锚点仍在）', () => {
    setMetricOverrides({ 'resident-obesity': { levels: [{ label: '极瘦', bound: 10 }] } })
    const levels = getMetricLevels('resident-obesity')
    expect(levels[0].label).toBe('极瘦')
    expect(levels[0].bound).toBe(10)
    expect(levels[0].score).toBe(20)
  })

  it('空 levels 数组视为未覆盖', () => {
    setMetricOverrides({ 'resident-age': { levels: [] } })
    expect(getMetricLevels('resident-age')[0]).toEqual({ label: '新生儿', bound: 7 })
  })
})

describe('classifyMetric - 两种方向', () => {
  const age = getMetricDef('resident-age')!

  it('upper-bound：值 < bound 归本级，等于 bound 落入下一级', () => {
    expect(classifyMetric(0, age)).toBe(0)
    expect(classifyMetric(6.9, age)).toBe(0)
    expect(classifyMetric(7, age)).toBe(1)
    expect(classifyMetric(29, age)).toBe(1)
    expect(classifyMetric(30, age)).toBe(2)
    expect(classifyMetric(364, age)).toBe(3)
    expect(classifyMetric(365, age)).toBe(4)
    expect(classifyMetric(1e15, age)).toBe(4)
  })

  it('lower-bound：值 < 首级下限为 0 级，达到某个下限即升一级', () => {
    const heat = getMetricDef('flomo-heatmap')!
    expect(heat.kind).toBe('lower-bound')
    expect(classifyMetric(0, heat)).toBe(0)
    expect(classifyMetric(0.5, heat)).toBe(0)
    expect(classifyMetric(1, heat)).toBe(1)
    expect(classifyMetric(2, heat)).toBe(2)
    expect(classifyMetric(4, heat)).toBe(2)
    expect(classifyMetric(5, heat)).toBe(3)
    expect(classifyMetric(10, heat)).toBe(4)
    expect(classifyMetric(99, heat)).toBe(5)
  })

  it('用户覆盖会直接改变分类结果', () => {
    setMetricOverrides({
      'resident-age': { levels: [{ label: '一', bound: 1 }, { label: '二', bound: 2 }, { label: '三', bound: 3 }] },
    })
    // 合并后 bounds = [1,2,3,365,1e12]
    expect(classifyMetric(0.5, age)).toBe(0)
    expect(classifyMetric(1.5, age)).toBe(1)
    expect(classifyMetric(3, age)).toBe(3)
  })
})

describe('classifyHeatmap / interpolateScore', () => {
  const levels: MetricLevel[] = [
    { label: '一级', bound: 1 },
    { label: '二级', bound: 2 },
    { label: '三级', bound: 5 },
  ]

  it('热力图：count<=0 与空 levels 均为 0 级（不活跃）', () => {
    expect(classifyHeatmap(0, levels)).toBe(0)
    expect(classifyHeatmap(-5, levels)).toBe(0)
    expect(classifyHeatmap(3, [])).toBe(0)
  })

  it('热力图：达到各下限即升一级，可到 levels.length', () => {
    expect(classifyHeatmap(0.5, levels)).toBe(0)
    expect(classifyHeatmap(1, levels)).toBe(1)
    expect(classifyHeatmap(2, levels)).toBe(2)
    expect(classifyHeatmap(5, levels)).toBe(3)
    expect(classifyHeatmap(999, levels)).toBe(3)
  })

  it('插值：value<=0 或空 levels 直接返回 baseScore', () => {
    expect(interpolateScore(0, levels, 7)).toBe(7)
    expect(interpolateScore(-3, levels, 7)).toBe(7)
    expect(interpolateScore(5, [], 7)).toBe(7)
  })

  it('插值：段内线性，边界连续，超出末级取末级分', () => {
    const anchors: MetricLevel[] = [
      { label: '瘦', bound: 20, score: 20 },
      { label: '匀称', bound: 50, score: 60 },
      { label: '胖', bound: 100, score: 40 },
    ]
    expect(interpolateScore(10, anchors, 0)).toBe(10) // 首段 0→20 的一半
    expect(interpolateScore(20, anchors, 0)).toBe(20) // 边界点
    expect(interpolateScore(35, anchors, 0)).toBe(40) // 20→50 的中点
    expect(interpolateScore(50, anchors, 0)).toBe(60)
    expect(interpolateScore(75, anchors, 0)).toBe(50) // 50→100 的中点
    expect(interpolateScore(500, anchors, 0)).toBe(40) // 超出末级
  })

  it('插值：level 缺 score 时用 baseScore 兜底，不产生 NaN', () => {
    const noScore: MetricLevel[] = [{ label: 'a', bound: 10 }, { label: 'b', bound: 20 }]
    expect(interpolateScore(5, noScore, 4)).toBe(4)
    expect(Number.isFinite(interpolateScore(15, noScore, 4))).toBe(true)
  })
})
