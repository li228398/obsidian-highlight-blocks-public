import { describe, it, expect, jest } from '@jest/globals'

import { runExclusiveData, savePluginDataKey, loadDataCached } from '../../src/utils/dataLock'
import { generateFarewellMessage } from '../../src/services/blockText'
import {
  calculateCompletenessScore,
  calculateRatingScore,
  calculateHealthMetrics,
} from '../../src/core/healthCalculations'
import { semanticSimilarity, semanticTokens } from '../../src/utils/semanticSimilarity'

const DAY = 86400000

// ===========================================================================
// dataLock：全局串行锁（data.json 是插件所有数据的唯一落盘处，覆盖=丢数据）
// ===========================================================================
function makeIO(initial: any = {}) {
  let disk = JSON.parse(JSON.stringify(initial))
  let reads = 0
  let saves = 0
  let failSave = false
  const io = {
    async loadData() {
      reads++
      await new Promise((r) => setTimeout(r, 5))   // 放大读改写空隙
      return JSON.parse(JSON.stringify(disk))
    },
    async saveData(d: any) {
      if (failSave) throw new Error('磁盘写入失败')
      saves++
      await new Promise((r) => setTimeout(r, 5))
      disk = JSON.parse(JSON.stringify(d))
    },
  }
  return {
    io,
    get disk() { return disk },
    get reads() { return reads },
    get saves() { return saves },
    setFailSave(v: boolean) { failSave = v },
  }
}

describe('dataLock：并发写不互相覆盖', () => {
  it('三个模块同时写不同 key，三个 key 都要在', async () => {
    const h = makeIO({ other: 1 })

    await Promise.all([
      savePluginDataKey(h.io, 'memoryMeta', { a: 1 }),
      savePluginDataKey(h.io, 'mineCache', { b: 2 }),
      savePluginDataKey(h.io, 'friend', { c: 3 }),
    ])

    expect(h.disk).toEqual({ other: 1, memoryMeta: { a: 1 }, mineCache: { b: 2 }, friend: { c: 3 } })
  })

  it('mutator 抛错：不落盘、错误向上抛、后续写入仍能执行（锁链不断）', async () => {
    const h = makeIO({ n: 0 })
    await expect(runExclusiveData(h.io, () => { throw new Error('mutator 炸了') })).rejects.toThrow('mutator 炸了')
    expect(h.disk).toEqual({ n: 0 })
    expect(h.saves).toBe(0)

    // 锁链若被断掉，这里会永远挂住
    await savePluginDataKey(h.io, 'after', true)
    expect(h.disk).toEqual({ n: 0, after: true })
  })

  it('saveData 失败也向上抛，且不会把陈旧快照写成功', async () => {
    const h = makeIO({ n: 1 })
    h.setFailSave(true)
    await expect(savePluginDataKey(h.io, 'x', 1)).rejects.toThrow('磁盘写入失败')
    expect(h.disk).toEqual({ n: 1 })
  })

  it('loadDataCached：同一实例只读一次盘；写入后缓存同步刷新', async () => {
    const h = makeIO({ n: 1 })
    const a = await loadDataCached(h.io)
    const b = await loadDataCached(h.io)
    expect(h.reads).toBe(1)
    expect(b).toEqual(a)

    await savePluginDataKey(h.io, 'n', 2)
    const c = await loadDataCached(h.io)
    expect(c.n).toBe(2)
    expect(h.reads).toBe(1)   // 写后复用缓存，不再读盘
  })
})

// ===========================================================================
// blockText：告别文案（纯函数，优先级不能乱——3 星评价要优先于引用/主题）
// ===========================================================================
describe('generateFarewellMessage：优先级', () => {
  const base: any = { createdAt: Date.now() - 10 * DAY }

  it('3 星评价优先于引用数与主题', () => {
    const msg = generateFarewellMessage({ ...base, userRating: 3, referenceCount: 9, theme: '央地' })
    expect(msg).toContain('3星')
    expect(msg).toContain('10天')
  })

  it('被引用 ≥5 次时致谢引用', () => {
    expect(generateFarewellMessage({ ...base, referenceCount: 5 })).toContain('被引用了5次')
  })

  it('有主题时提到主题社区', () => {
    expect(generateFarewellMessage({ ...base, referenceCount: 1, theme: '联邦' })).toContain('"联邦"社区')
  })

  it('新块（<7 天）用「刚来不久」文案', () => {
    const msg = generateFarewellMessage({ ...base, createdAt: Date.now() - 2 * DAY })
    expect(msg).toContain('刚来小镇不久')
  })

  it('老块回落为天数文案', () => {
    const msg = generateFarewellMessage({ ...base, referenceCount: 0 })
    expect(msg).toContain('10天')
  })
})

// ===========================================================================
// healthCalculations：完整度与评分（3 星=100/2 星=50/1 星=0/未评=null）
// ===========================================================================
describe('healthCalculations', () => {
  it('完整度：主题 35 + 标签 35 + 标题 30；缺失项被列出', () => {
    const full: any = { theme: '央地', tags: ['a'], title: 't' }
    expect(calculateCompletenessScore(full)).toMatchObject({ score: 100, missing: [] })

    const empty: any = { theme: '  ', tags: [], title: '' }
    const r = calculateCompletenessScore(empty)
    expect(r.score).toBe(0)
    expect(r.missing).toEqual(['主题', '标签', '标题'])
  })

  it('评分映射：3→100 / 2→50 / 1→0 / 未评→null（不惩罚）', () => {
    expect(calculateRatingScore(3)).toEqual({ score: 100, level: '优质' })
    expect(calculateRatingScore(2)).toEqual({ score: 50, level: '一般' })
    expect(calculateRatingScore(1)).toEqual({ score: 0, level: '待改进' })
    expect(calculateRatingScore(null)).toEqual({ score: null, level: '未评分' })
  })

  it('healthScore 落在 0..100；未评分与 3 星都不越界', () => {
    const block: any = { content: '一段正常长度的高亮内容', createdAt: Date.now() - 3 * DAY, theme: '央地', tags: ['a'], title: 't', updateCount: 1 }
    const unrated = calculateHealthMetrics(block, 0)
    const three = calculateHealthMetrics({ ...block, userRating: 3 }, 0)

    for (const m of [unrated, three]) {
      expect(m.healthScore).toBeGreaterThanOrEqual(0)
      expect(m.healthScore).toBeLessThanOrEqual(100)
    }
    expect(three.healthScore).toBeGreaterThanOrEqual(unrated.healthScore)
  })

  it('引用奖励不会把总分顶过 100', () => {
    const block: any = {
      content: '内容', createdAt: Date.now(), theme: '央地', tags: ['a'], title: 't', updateCount: 9, userRating: 3,
    }
    const m = calculateHealthMetrics(block, 99)
    expect(m.healthScore).toBeLessThanOrEqual(100)
    expect(m.referenceBonus).toBeGreaterThan(0)
  })
})

// ===========================================================================
// semanticSimilarity：同义改写要能认出来，无关文本要拉开距离
// ===========================================================================
describe('semanticSimilarity（本地语义相似度）', () => {
  it('同义改写（读书/阅读、笔记/摘录）相似度明显高于无关文本', () => {
    const twins = semanticSimilarity('我在读书记笔记', '阅读之后做摘录')
    const unrelated = semanticSimilarity('今天北京下了一场大雨', '项目进度汇报与预算调整')

    expect(twins).toBeGreaterThan(0.35)
    expect(unrelated).toBeLessThan(0.35)
    expect(twins).toBeGreaterThan(unrelated)
  })

  it('边界：空串 0、完全相同 1、结果永远在 0~1', () => {
    expect(semanticSimilarity('', '读书')).toBe(0)
    expect(semanticSimilarity('读书', '')).toBe(0)
    expect(semanticSimilarity('读书笔记', '读书笔记')).toBe(1)

    const s = semanticSimilarity('焦虑的时候不想写代码', '写代码让我很焦虑')
    expect(s).toBeGreaterThan(0)
    expect(s).toBeLessThanOrEqual(1)
  })

  it('同义词归一到同一语义桶（syn: 前缀、权重 2）', () => {
    const t = semanticTokens('读书')
    expect(t.get('syn:learn')).toBe(2)
  })
})
