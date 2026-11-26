/**
 * 居民阅历称号（2026-11-09，v4 方案新功能 #3）
 *
 * 存在的理由：现在「住得久」只以「老龄化」这个扣分项的身份出现 —— 老笔记在小镇里
 * 是一笔债。同一件事换个说法：住得久 = 有阅历，是资产。
 *
 * 只按创建天数派生（纯函数、不写缓存、不动指标），所以不会影响心情值 / 待助判定：
 *   ≥365 天  常青树
 *   ≥180 天  老住户
 *   ≥ 90 天  老邻居
 *   < 90 天  不给称号（新居民本来就不该有头衔，发称号会变成通胀）
 *
 * ⚠️ 「老龄化」判定仍在 metrics 里（`ageStage` 中年/老年，影响体质与心情公式）。
 * 把那个判定降级属于 S6（改公式要观察数值震荡），本轮只加正向称号，不动判定。
 */
import type { HighlightBlock } from '../../../../types.ts'
import { TIME } from '../../../../constants.ts'

export interface ResidentTitle {
  icon: string
  label: string
  /** 悬浮说明：写清口径，避免「凭什么他有称号」 */
  hint: string
}

export function residentAgeDays(block: HighlightBlock): number {
  const ts = block.createdAt || Date.now()
  return Math.max(0, Math.floor((Date.now() - ts) / TIME.MS_PER_DAY))
}

export function residentTitle(block: HighlightBlock): ResidentTitle | null {
  const days = residentAgeDays(block)
  if (days >= 365) return { icon: '🌳', label: '常青树', hint: `住了 ${days} 天，是小镇的活历史` }
  if (days >= 180) return { icon: '🏡', label: '老住户', hint: `住了 ${days} 天，街坊都认得` }
  if (days >= 90) return { icon: '🌿', label: '老邻居', hint: `住了 ${days} 天，稳稳当当` }
  return null
}
