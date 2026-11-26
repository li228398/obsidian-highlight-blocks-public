import { HighlightBlock } from './types'

export interface EarthquakeEvent {
  id: string
  timestamp: number
  magnitude: number
  theme: string
  affectedBlocks: string[]
  type: 'main' | 'aftershock'
  depth: number
  epicenter: { x: number; y: number }
}

export interface EarthquakeStats {
  totalEvents: number
  mainQuakes: number
  aftershocks: number
  strongestMagnitude: number
  recentEvents: EarthquakeEvent[]
}

const MAGNITUDE_THRESHOLD = 0.5

export function detectEarthquakes(blocks: HighlightBlock[], windowHours: number = 24): EarthquakeEvent[] {
  const events: EarthquakeEvent[] = []
  const now = Date.now()
  const windowMs = windowHours * 60 * 60 * 1000
  
  const recentBlocks = blocks.filter(b => {
    const createdAt = typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
    return now - createdAt < windowMs
  })
  
  if (recentBlocks.length === 0) return events
  
  const themeActivity: Record<string, number> = {}
  recentBlocks.forEach(block => {
    const theme = block.theme || '未分类'
    themeActivity[theme] = (themeActivity[theme] || 0) + 1
  })
  
  const totalActivity = recentBlocks.length
  const avgActivity = totalActivity / Math.max(Object.keys(themeActivity).length, 1)
  
  Object.entries(themeActivity).forEach(([theme, count]) => {
    const magnitude = (count - avgActivity) / Math.max(avgActivity, 1)
    
    if (magnitude >= MAGNITUDE_THRESHOLD) {
      const affectedBlocks = recentBlocks
        .filter(b => b.theme === theme)
        .map(b => b.id)
        
      events.push({
        id: `quake-${Date.now()}-${theme}`,
        timestamp: now,
        magnitude: parseFloat(magnitude.toFixed(2)),
        theme,
        affectedBlocks,
        type: 'main',
        depth: Math.min(count, 10),
        epicenter: {
          x: Math.random() * 100,
          y: Math.random() * 100
        }
      })
    }
  })
  
  return events.sort((a, b) => b.magnitude - a.magnitude).slice(0, 5)
}


export function calculateAftershocks(mainQuake: EarthquakeEvent, blocks: HighlightBlock[]): EarthquakeEvent[] {
  const getT = (b: HighlightBlock) => typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
  const themeBlocks = blocks.filter(b => b.theme === mainQuake.theme)
  if (themeBlocks.length <= 1) return []

  // 主震代表时刻取该主题块创作时间的中位数
  const times = themeBlocks.map(getT).sort((a, b) => a - b)
  const shockTime = times[Math.floor(times.length / 2)]
  const afterBlocks = themeBlocks.filter(b => getT(b) > shockTime)
  if (afterBlocks.length === 0) return []

  // 按天聚合余震：主震之后同主题持续产生的块即余震涟漪
  const byDay = new Map<string, string[]>()
  for (const b of afterBlocks) {
    const d = new Date(getT(b))
    const key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key)!.push(b.id)
  }

  const result: EarthquakeEvent[] = []
  for (const [day, ids] of byDay) {
    const count = ids.length
    const magnitude = parseFloat((count / Math.max(mainQuake.depth, 1) * 0.5).toFixed(2))
    result.push({
      id: 'aftershock-' + mainQuake.id + '-' + day,
      timestamp: shockTime,
      magnitude,
      theme: mainQuake.theme + ' · ' + day.slice(5),
      affectedBlocks: ids,
      type: 'aftershock',
      depth: Math.min(count, 5),
      epicenter: mainQuake.epicenter
    })
  }
  return result.sort((a, b) => b.magnitude - a.magnitude).slice(0, 4)
}

export function getEarthquakeStats(blocks: HighlightBlock[]): EarthquakeStats {
  const events = detectEarthquakes(blocks, 72)
  const mainQuakes = events.filter(e => e.type === 'main')
  const aftershocks = events.filter(e => e.type === 'aftershock')
  
  return {
    totalEvents: events.length,
    mainQuakes: mainQuakes.length,
    aftershocks: aftershocks.length,
    strongestMagnitude: Math.max(...events.map(e => e.magnitude), 0),
    recentEvents: events.slice(0, 5)
  }
}

// 标签维度地震：检测近期标签的突发活跃（标签维度版"知识地震"）。
// 复用主题维度的突发检测思路——某标签在近期窗口内出现频次显著高于全量均值即记为一次"标签地震"。
export interface TagQuakeEvent {
  id: string
  timestamp: number
  magnitude: number
  tag: string
  affectedBlocks: string[]
  depth: number
}

const DAY_MS = 24 * 60 * 60 * 1000

export function detectTagEarthquakes(blocks: HighlightBlock[], windowDays: number = 3): TagQuakeEvent[] {
  const now = Date.now()
  const windowMs = windowDays * DAY_MS

  const recent: { tag: string; id: string }[] = []
  for (const b of blocks) {
    const createdAt = typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
    if (now - createdAt < windowMs) {
      for (const tag of b.tags || []) recent.push({ tag, id: b.id })
    }
  }
  if (recent.length === 0) return []

  const tagActivity: Record<string, string[]> = {}
  for (const r of recent) {
    if (!tagActivity[r.tag]) tagActivity[r.tag] = []
    tagActivity[r.tag].push(r.id)
  }

  const totalActivity = recent.length
  const avg = totalActivity / Math.max(Object.keys(tagActivity).length, 1)

  const events: TagQuakeEvent[] = Object.entries(tagActivity).map(([tag, ids]) => {
    const count = ids.length
    const magnitude = parseFloat(((count - avg) / Math.max(avg, 1)).toFixed(2))
    return {
      id: `tagquake-${tag}`,
      timestamp: now,
      magnitude,
      tag,
      affectedBlocks: ids,
      depth: Math.min(count, 10),
    }
  })

  return events.filter(e => e.magnitude >= MAGNITUDE_THRESHOLD)
    .sort((a, b) => b.magnitude - a.magnitude)
    .slice(0, 8)
}

export function getTagEarthquakeStats(blocks: HighlightBlock[]): {
  events: TagQuakeEvent[]
  strongest: number
  windowDays: number
} {
  const events = detectTagEarthquakes(blocks, 3)
  return {
    events,
    strongest: Math.max(...events.map(e => e.magnitude), 0),
    windowDays: 3,
  }
}

export function getMagnitudeLabel(magnitude: number): string {
  if (magnitude >= 2.0) return '特大地震'
  if (magnitude >= 1.5) return '大地震'
  if (magnitude >= 1.0) return '中强地震'
  if (magnitude >= 0.7) return '中等地震'
  if (magnitude >= 0.5) return '小地震'
  return '微震'
}

export function getMagnitudeColor(magnitude: number): string {
  if (magnitude >= 2.0) return '#dc2626'
  if (magnitude >= 1.5) return '#ef4444'
  if (magnitude >= 1.0) return '#f97316'
  if (magnitude >= 0.7) return '#f59e0b'
  if (magnitude >= 0.5) return '#eab308'
  return '#84cc16'
}