import { MACARON_COLORS, DARK_MACARON_COLORS } from './macaron'

// 健康标签（统一来源，避免多处重复实现导致阈值漂移，#10）
const hbIsDarkMode = (): boolean => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')

export function getHealthLabelGlobal(score: number): { text: string; color: string } {
  const c = hbIsDarkMode() ? DARK_MACARON_COLORS : MACARON_COLORS
  if (score >= 80) return { text: '优秀', color: c.healthy.text }
  if (score >= 60) return { text: '良好', color: c.info.text }
  if (score >= 40) return { text: '关注', color: c.warning.text }
  return { text: '危险', color: c.danger.text }
}

// 心情映射规则（统一来源，避免 index.tsx 与 ResidentDetailContent 重复实现导致阈值漂移，#Phase4）
export function getMoodInfo(healthScore: number, rating: number | null | undefined, ageDays: number): { mood: string; emoji: string; description: string } {
  if (rating === 3) {
    return { mood: '自豪', emoji: '⭐', description: '这位居民今天特别自豪！刚获得3星好评' }
  }
  if (ageDays < 7) {
    return { mood: '好奇', emoji: '🌱', description: '这位居民刚搬来，对一切都很好奇' }
  }
  if (healthScore >= 85) {
    return { mood: '开心', emoji: '😊', description: '这位居民今天心情很好，笑容满面' }
  }
  if (healthScore >= 70) {
    return { mood: '平静', emoji: '🙂', description: '这位居民今天心情平静，正在安静读书' }
  }
  if (healthScore >= 50) {
    return { mood: '一般', emoji: '😐', description: '这位居民今天心情一般，有点沉默' }
  }
  if (healthScore >= 30) {
    return { mood: '低落', emoji: '😔', description: '这位居民今天心情不太好，需要你的关心' }
  }
  return { mood: '忧郁', emoji: '😢', description: '这位居民今天心情很糟，需要你的帮助' }
}

// 幸福指数（统一来源：首页与详情弹窗共用，避免两处公式漂移，#9）
export function calculateHappinessIndex(cache: { population: number; excellentCount: number; ratedCount: number; completeness: number; updateScore: number; ratingAvg: number }): number {
  const excellentRatio = cache.population > 0 ? cache.excellentCount / cache.population : 0
  const ratedRatio = cache.population > 0 ? cache.ratedCount / cache.population : 0
  const completeness = cache.completeness / 100
  const updateScore = cache.updateScore / 100
  const avgRating = cache.ratingAvg / 3
  return Math.round((excellentRatio * 0.2 + ratedRatio * 0.15 + completeness * 0.2 + updateScore * 0.2 + avgRating * 0.25) * 100)
}
