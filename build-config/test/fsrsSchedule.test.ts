/**
 * FSRS 调度公式回归（2026-10-24 机器审查第 2 轮补）
 * ------------------------------------------------------------------
 * 背景：清单第 6 步的 🤖 项「FSRS 公式：Again 后间隔不该变成几百万天（老 bug 回归）、
 * 学习步骤 1/10、评分对应间隔」此前**零专项测试**——现有测试只把 fsrsStability 当数据
 * 字段用，从不断言公式本身。老 bug（Again 走 W2*D^-W3/10 在 D<1 时产生数百万天间隔，
 * 卡片被误判成果实永久移出逾期队列）没有任何防线。
 *
 * 本测试只调已导出的纯函数（advanceLearning / retrievability）+ 读取默认学习步骤配置，
 * 不动产品代码。锁死四条不变量：
 *   ① Again（忘记）→ 稳定性封顶 ≤1 天、间隔 ≤1 天、转再学习、步骤归零（老 bug 回归）；
 *   ② 学习步骤按序推进、走完转 Review（FSRS 接管）、Hard 不推进；
 *   ③ 评分 → 间隔单调：Easy > Good；
 *   ④ 可检索性 R(t) 单调递减且 ∈ (0,1]。
 */
import { advanceLearning, retrievability } from '../../src/components/MemoryEcoView/hooks/useReviewActions'
import { getLearningSteps } from '../../src/core/memory/analyticsStorage'
import type { MemoryMeta } from '../../src/components/MemoryEcoView/types'

const NOW = new Date('2026-10-24T12:00:00').getTime()
const DAY = 86_400_000

function makeMeta(over: Partial<MemoryMeta> = {}): MemoryMeta {
  return {
    lastReview: NOW - 5 * DAY,
    reviewCount: 3,
    interval: 5,
    nextReview: NOW + 30 * DAY,
    difficulty: 0.3,
    fsrsStability: 30,
    fsrsDifficulty: 0.3,
    fsrsReps: 3,
    fsrsLapses: 0,
    learningKind: 'learning',
    learningStepIndex: 0,
    ...over,
  } as MemoryMeta
}

const RATING = { again: 1, hard: 2, good: 3, easy: 4 }

describe('FSRS 调度公式回归', () => {
  describe('① Again（忘记）不爆炸——「几百万天」老 bug 回归', () => {
    it('高稳定性卡 Again 后稳定性封顶 ≤1 天（绝不大数）', () => {
      const r = advanceLearning(makeMeta({ fsrsStability: 365 }), RATING.again, [1, 10], [10], NOW)
      expect(r.fsrsStability).toBeLessThanOrEqual(1)
      expect(Number.isFinite(r.fsrsStability)).toBe(true)
    })

    it('Again 后间隔 ≤1 天，很快重现（旧公式这里会是数百万天）', () => {
      const r = advanceLearning(makeMeta({ fsrsStability: 365, fsrsDifficulty: 0.01 }), RATING.again, [1, 10], [10], NOW)
      expect(r.interval).toBeLessThanOrEqual(1)
      expect(r.nextReview - NOW).toBeLessThanOrEqual(DAY)
    })

    it('Again → 转再学习状态且步骤归零', () => {
      const r = advanceLearning(makeMeta({ learningKind: 'learning', learningStepIndex: 2 }), RATING.again, [1, 10], [10], NOW)
      expect(r.fsrsState).toBe(3) // RELEARNING
      expect(r.learningStepIndex).toBe(0)
      expect(r.learningKind).toBe('learning') // kind 保留（仍是学习阶段，只是忘记重来）
    })

    it('多次连续 Again 不会累积放大（每轮都封顶）', () => {
      let m = makeMeta({ fsrsStability: 100 })
      for (let i = 0; i < 10; i++) {
        const r = advanceLearning(m, RATING.again, [1, 10], [10], NOW)
        expect(r.fsrsStability).toBeLessThanOrEqual(1)
        expect(r.interval).toBeLessThanOrEqual(1)
        m = { ...m, ...r } as MemoryMeta
      }
    })
  })

  describe('② 学习步骤推进', () => {
    it('默认学习步骤配置存在且为 [1,10] / 再学习 [10]', () => {
      const cfg = getLearningSteps()
      expect(Array.isArray(cfg.learningSteps)).toBe(true)
      expect(cfg.learningSteps.length).toBeGreaterThan(0)
      expect(cfg.learningSteps).toEqual([1, 10])
      expect(cfg.relearningSteps).toEqual([10])
    })

    it('Good 按步骤天数推进；走完转 Review（FSRS 接管）', () => {
      const steps = [2, 5]
      const first = advanceLearning(makeMeta({ learningStepIndex: 0 }), RATING.good, steps, [10], NOW)
      expect(first.learningStepIndex).toBe(1)
      expect(first.interval).toBe(2) // steps[0]
      expect(first.fsrsState).toBe(1) // 仍在 Learning
      expect(first.learningKind).toBe('learning')

      const second = advanceLearning(makeMeta({ learningStepIndex: 1 }), RATING.good, steps, [10], NOW)
      expect(second.learningStepIndex).toBe(0)
      expect(second.learningKind).toBeNull()
      expect(second.fsrsState).toBe(2) // Review
      expect(second.interval).toBeGreaterThanOrEqual(1)
      expect(Number.isFinite(second.nextReview)).toBe(true)
    })

    it('Hard 重复当前步骤：索引与稳定性都不推进', () => {
      const r = advanceLearning(makeMeta({ learningStepIndex: 0, fsrsStability: 7 }), RATING.hard, [2, 5], [10], NOW)
      expect(r.learningStepIndex).toBe(0)
      expect(r.fsrsStability).toBe(7)
      expect(r.interval).toBe(2) // 仍按当前步骤天数
    })

    it('再学习用 relearningSteps（不串用 learningSteps）', () => {
      // 步骤数组长度需 ≥2：第一个 Good 只推进一步（不毕业），才能读到「步骤天数」
      const r = advanceLearning(makeMeta({ learningKind: 'relearning', learningStepIndex: 0 }), RATING.good, [2, 5], [3, 7], NOW)
      expect(r.interval).toBe(3) // relearningSteps[0]，而非 learningSteps[0]=2
      expect(r.learningStepIndex).toBe(1)
      expect(r.fsrsState).toBe(3) // 仍 Relearning
    })

    it('再学习步骤走完 → 毕业转 Review（FSRS 接管）', () => {
      const r = advanceLearning(makeMeta({ learningKind: 'relearning', learningStepIndex: 1 }), RATING.good, [2, 5], [3, 7], NOW)
      expect(r.learningKind).toBeNull()
      expect(r.fsrsState).toBe(2) // Review
      expect(r.interval).toBeGreaterThanOrEqual(1)
    })
  })

  describe('③ 评分 → 间隔单调', () => {
    const graduate = (rating: number): number =>
      advanceLearning(makeMeta({ learningStepIndex: 0, fsrsStability: 2, fsrsReps: 5 }), rating, [5], [10], NOW).interval

    it('Easy 的间隔大于 Good（同状态同稳定性）', () => {
      expect(graduate(RATING.easy)).toBeGreaterThan(graduate(RATING.good))
    })

    it('所有评分的间隔都是有限正数', () => {
      for (const r of [RATING.again, RATING.hard, RATING.good, RATING.easy]) {
        const v = graduate(r)
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThanOrEqual(1)
      }
    })
  })

  describe('④ 可检索性 R(t)', () => {
    it('R(0)=1，随天数衰减，且始终 ∈ (0,1]', () => {
      expect(retrievability(10, 0)).toBeCloseTo(1, 6)
      const r1 = retrievability(10, 1)
      const r5 = retrievability(10, 5)
      const r100 = retrievability(10, 100)
      expect(r1).toBeLessThan(1)
      expect(r5).toBeLessThan(r1)
      expect(r100).toBeLessThan(r5)
      expect(r100).toBeGreaterThan(0)
    })
  })
})
