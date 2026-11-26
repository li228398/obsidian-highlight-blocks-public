/**
 * 健康分计算引擎 — 纯函数，无 React 依赖
 * 从 views/HealthCenterView/HealthReportView/utils/healthCalculations.ts 下沉至 core/（2026-08-07，解 services→views 反向依赖红线）。
 * 仅依赖 core/utils/types/constants（allowed 层）。
 */
import { HighlightBlock } from '../types'
import { TIME } from '../constants'
import { countCharacters } from '../utils/helpers'
import { getMetricDef, getMetricLevels, classifyMetric, interpolateScore } from './metricThresholds'

export interface HealthMetrics {
  ageScore: number; obesityScore: number; completenessScore: number
  updateScore: number; ratingScore: number | null; referenceCount: number
  referenceBonus: number; healthScore: number
  ageStage: string; obesityLevel: string; obesityLabel: string
  completenessLevel: string; completenessLabel: string
  updateLevel: string; ratingLevel: string; referenceLevel: string
}

// ═══ 评分函数 ═══

export function calculateAgeScore(createdAt: number) {
  const ageDays = Math.floor((Date.now() - createdAt) / TIME.MS_PER_DAY)
  const def = getMetricDef('resident-age')!
  const levels = getMetricLevels('resident-age')
  const stage = levels[classifyMetric(ageDays, def)].label
  // 分数保持原连续公式（与断点无关），仅阶段标签走注册表
  const score = Math.max(0, Math.min(100, 100 - ageDays * 0.5))
  return { score, stage }
}

export function calculateObesityScore(content: string) {
  const wc = countCharacters(content)
  const def = getMetricDef('resident-obesity')!
  const levels = getMetricLevels('resident-obesity')
  const idx = classifyMetric(wc, def)
  const raw = interpolateScore(wc, levels, def.baseScore ?? 0)
  const score = Math.max(0, Math.min(100, Math.round(raw)))
  return { score, level: levels[idx].label }
}

export function calculateCompletenessScore(block: HighlightBlock) {
  let score = 0; const missing: string[] = []
  if (block.theme?.trim()) score += 35; else missing.push('主题')
  if (block.tags?.length) score += 35; else missing.push('标签')
  if (block.title?.trim()) score += 30; else missing.push('标题')
  const def = getMetricDef('resident-completeness')!
  const levels = getMetricLevels('resident-completeness')
  const idx = classifyMetric(score, def)
  return { score, level: levels[idx].label, missing }
}

export function calculateUpdateScore(updateCount: number) {
  const def = getMetricDef('resident-update')!
  const levels = getMetricLevels('resident-update')
  const idx = classifyMetric(updateCount, def)
  return { score: levels[idx].score ?? 0, level: levels[idx].label }
}

export function calculateRatingScore(rating: number | null) {
  // 评分是离散分类（1/2/3 星），无数值范围可调，保持原逻辑
  if (rating === 3) return { score: 100, level: '优质' }
  if (rating === 2) return { score: 50, level: '一般' }
  if (rating === 1) return { score: 0, level: '待改进' }
  // 未评分：返回 null，下游既不计入加权基础分，也不给奖励/惩罚（中性）。
  return { score: null, level: '未评分' }
}

export function calculateReferenceBonus(count: number) {
  const def = getMetricDef('resident-reference')!
  const levels = getMetricLevels('resident-reference')
  const idx = classifyMetric(count, def)
  return { bonus: levels[idx].score ?? 0, level: levels[idx].label }
}

export function calculateHealthMetrics(block: HighlightBlock, refCount = 0): HealthMetrics {
  const age = calculateAgeScore(block.createdAt || Date.now())
  const obesity = calculateObesityScore(block.content || '')
  const completeness = calculateCompletenessScore(block)
  const update = calculateUpdateScore(block.updateCount || 0)
  const rating = calculateRatingScore((block as any).userRating ?? null)
  const refBonus = calculateReferenceBonus(refCount)

  // 3星居民不再只看完整度：改为加权基础分 + 评分奖励 + 引用奖励，#Phase4
  // 加权基础分只取 年龄/肥胖/完整度/更新 四项（不含评分）——未评分(null)与低评分块都不会因此被压低，满足"未评不惩罚"。
  const weightedBase = Math.round((age.score + obesity.score + completeness.score + update.score) / 4)
  const ratingBonus = rating.score === 100 ? 15 : rating.score === 50 ? 5 : 0
  const base = rating.score === 100 ? Math.min(100, weightedBase + ratingBonus) : weightedBase
  const healthScore = Math.min(100, base + refBonus.bonus)

  return {
    ageScore: age.score, obesityScore: obesity.score, completenessScore: completeness.score,
    updateScore: update.score, ratingScore: rating.score, referenceCount: refCount,
    referenceBonus: refBonus.bonus, healthScore,
    ageStage: age.stage, obesityLevel: obesity.level, obesityLabel: obesity.level,
    completenessLevel: completeness.level, completenessLabel: completeness.level,
    updateLevel: update.level, ratingLevel: rating.level, referenceLevel: refBonus.level,
  }
}
