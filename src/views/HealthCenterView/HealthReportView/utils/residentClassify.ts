/**
 * 居民分类判定 —— 单一真相源（2026-11-09，S0）
 *
 * 背景：重构前「优秀 / 待助 / 需关注 / 缺什么」的判定散在 6+ 处
 * （index.tsx、ExcellentRankingModal、CommunityOverviewPanel、CommunityDetailModal、
 *  ResidentCard、useHealthReportData），阈值各写一份，同一个居民在不同页面会被判成不同结果。
 * 今后所有判定只能从这里取，不许在组件里再写 `healthScore < 60` 这类字面量。
 */
import type { HighlightBlock } from '../../../../types.ts'
import type { HealthMetrics } from '../../../../core/healthCalculations'
import { countCharacters } from '../../../../utils/helpers.ts'
import { safeTags, safeTheme } from '../../../../core/schemaGuards.ts'
import { hasUserTitle } from '../../../../core/blockTitle'
import { hasCompletenessDefect } from '../generators'

/** 字数偏少阈值（与「需要帮助」页的快捷筛选保持同一口径） */
export const THIN_WORD_THRESHOLD = 50
/** 「待助」的心情值上限（S0 沿用旧口径；S6 改公式后换成分位阈值） */
export const DISTRESSED_MOOD_MAX = 60
/** 「优秀」的心情值下限（同上） */
export const EXCELLENT_MOOD_MIN = 80

export type ResidentReason = 'empty' | 'thin' | 'defect' | undefined

/** 正文有效字数（统一走 countCharacters，禁止各处直接 .length） */
export function residentWordCount(block: HighlightBlock): number {
  return countCharacters(block?.content || '')
}

/** 正文空白：0 字（多为空 callout / 内容丢失，比"偏少"更严重） */
export function isEmptyResident(block: HighlightBlock): boolean {
  return residentWordCount(block) === 0
}

/** 字数偏少：0 < 字数 < 50 */
export function isThinResident(block: HighlightBlock): boolean {
  const n = residentWordCount(block)
  return n > 0 && n < THIN_WORD_THRESHOLD
}

/** 重点关注：完整度与字数同时为 0（档案彻底为空） */
export function isCriticalResident(block: HighlightBlock, metrics: HealthMetrics): boolean {
  return metrics.completenessScore === 0 && residentWordCount(block) === 0
}

/** 需要帮助：心情低 / 元数据有缺陷 / 内容过少 */
export function isDistressedResident(block: HighlightBlock, metrics: HealthMetrics): boolean {
  return (
    metrics.healthScore < DISTRESSED_MOOD_MAX ||
    hasCompletenessDefect(block) ||
    isThinResident(block) ||
    isEmptyResident(block)
  )
}

/** 优秀居民：3 星，或心情值 ≥80 */
export function isExcellentResident(block: HighlightBlock, metrics: HealthMetrics): boolean {
  return metrics.ratingScore === 100 || metrics.healthScore > EXCELLENT_MOOD_MIN
}

/** 待助的首要原因（用于文案与排序，顺序即优先级） */
export function residentReason(block: HighlightBlock, metrics: HealthMetrics): ResidentReason {
  if (isEmptyResident(block)) return 'empty'
  if (isThinResident(block)) return 'thin'
  if (hasCompletenessDefect(block)) return 'defect'
  return undefined
}

/** 缺什么（元数据面）：供卡片 chip、待办项、社区统计共用 */
export function residentMissingParts(block: HighlightBlock): Array<'theme' | 'tag' | 'title'> {
  const out: Array<'theme' | 'tag' | 'title'> = []
  if (!safeTheme(block).trim()) out.push('theme')
  if (safeTags(block).length === 0) out.push('tag')
  if (!hasUserTitle(block)) out.push('title')
  return out
}
