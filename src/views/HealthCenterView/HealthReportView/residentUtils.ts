import { HealthMetrics, ResidentVariant, ResidentSubType } from './types'
export const classifyResidentSubType = (
  variant: ResidentVariant,
  metrics: HealthMetrics,
  hasDefect: boolean,
  rating: number
): ResidentSubType => {
  const isLowMood = metrics.healthScore < 60
  if (variant === 'distressed') {
    if (isLowMood && hasDefect) return 'critical'
    if (isLowMood) return 'lowmood'
    return 'defect'
  }
  if (variant === 'excellent') {
    // 优秀居民分两类：①评分为3分且无完整度缺陷 → quality；②心情值较高 → highmood
    if (rating === 3 && !hasDefect) return 'quality'
    return 'highmood'
  }
  return 'citizen'
}
