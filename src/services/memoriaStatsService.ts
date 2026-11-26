// MemoriaStats（知识记忆统计）纯计算逻辑下沉（来自 views/StatsView/MemoriaStats.tsx）
// 均为纯函数：无副作用、不依赖 React state / 组件实例，便于单测与隔离修改。

import { HighlightBlock } from '../types'
import { MemoryLogEntry } from '../core/memoryLog'
import { formatDateString } from '../utils/date'
import { countCharacters } from '../utils/helpers'
import { computeMaxStreak, classifyTrend } from '../core/gamificationStats'

// ===== 标签占比嵌套环（饼图）辅助：色相继承 + 极坐标 + 环形扇区路径 =====
// 一级标签按色相环分配基色；二级子标签沿用父级色相、提高明度，以颜色表达归属关系。
const TAG_HUE_PALETTE = [265, 225, 160, 45, 0, 320, 195, 95, 25, 285, 210, 135]
export const tagHue = (i: number): number => TAG_HUE_PALETTE[i % TAG_HUE_PALETTE.length]
export const innerRingColor = (i: number): string => `hsl(${tagHue(i)}, 64%, 48%)`
// 外环子标签：沿用父级色相，但按其在同级中的序号做明度梯度（66%→88%），
// 既保留"同属一个父级"的色相关系，又让 文章/1、文章/2、文章/3 彼此可区分。
export const outerRingColor = (i: number, k = 0, n = 1): string => {
  const light = n > 1 ? 66 + (k / (n - 1)) * 22 : 76
  return `hsl(${tagHue(i)}, 42%, ${light.toFixed(0)}%)`
}

export const polarPoint = (cx: number, cy: number, r: number, deg: number) => {
  const rad = (deg - 90) * Math.PI / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

// 环形扇区（annular sector）路径；角度以「12 点方向为 0°、顺时针」计。
// 处理整圆退化（span≈360°）：拆成两段 180° 弧，否则起止点重合导致不渲染。
export const ringSectorPath = (
  cx: number, cy: number, rIn: number, rOut: number, a0: number, a1: number,
): string => {
  const span = a1 - a0
  if (span >= 359.9) {
    const mid = a0 + 180
    const p0 = polarPoint(cx, cy, rOut, a0)
    const p1 = polarPoint(cx, cy, rOut, mid)
    const p2 = polarPoint(cx, cy, rOut, a1)
    const q0 = polarPoint(cx, cy, rIn, a1)
    const q1 = polarPoint(cx, cy, rIn, mid)
    const q2 = polarPoint(cx, cy, rIn, a0)
    return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${rOut} ${rOut} 0 1 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rOut} ${rOut} 0 1 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} L ${q0.x.toFixed(2)} ${q0.y.toFixed(2)} A ${rIn} ${rIn} 0 1 0 ${q1.x.toFixed(2)} ${q1.y.toFixed(2)} A ${rIn} ${rIn} 0 1 0 ${q2.x.toFixed(2)} ${q2.y.toFixed(2)} Z`
  }
  const p0 = polarPoint(cx, cy, rOut, a0)
  const p1 = polarPoint(cx, cy, rOut, a1)
  const p2 = polarPoint(cx, cy, rIn, a1)
  const p3 = polarPoint(cx, cy, rIn, a0)
  const large = span > 180 ? 1 : 0
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} Z`
}

// ===== 标签树（嵌套环饼图 / 图例共用）=====
export interface TagNode {
  count: number
  children: Record<string, TagNode>
}

export const buildTagTree = (blocks: HighlightBlock[]): Record<string, TagNode> => {
  const tagTree: Record<string, TagNode> = {}

  blocks.flatMap(b => b.tags || []).forEach(tag => {
    const parts = tag.split('/')
    let currentLevel = tagTree

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const fullPath = parts.slice(0, i + 1).join('/')

      if (!currentLevel[part]) {
        currentLevel[part] = { count: 0, children: {} }
      }

      currentLevel[part].count++

      if (i < parts.length - 1) {
        if (!currentLevel[part].children) {
          currentLevel[part].children = {}
        }
        currentLevel = currentLevel[part].children
      }
    }
  })

  return tagTree
}

export const getTagsAtPath = (
  tagTree: Record<string, TagNode>,
  path: string | null,
): [string, TagNode][] => {
  if (!path) {
    return Object.entries(tagTree).sort((a, b) => b[1].count - a[1].count)
  }

  const parts = path.split('/')
  let currentLevel: Record<string, TagNode> = tagTree

  for (const part of parts) {
    if (!currentLevel[part]) {
      return []
    }
    currentLevel = currentLevel[part].children || {}
  }

  return Object.entries(currentLevel).sort((a, b) => b[1].count - a[1].count)
}

export const getFullTagPath = (parentPath: string | null, tag: string): string => {
  return parentPath ? `${parentPath}/${tag}` : tag
}

export const getTagWordCount = (blocks: HighlightBlock[], tagPath: string): number => {
  let total = 0
  blocks.forEach(block => {
    (block.tags ?? []).forEach(tag => {
      if (tag === tagPath || tag.startsWith(tagPath + '/')) {
        total += countCharacters(block.content || '')
      }
    })
  })
  return total
}

export const getTagNodeAtPath = (tagTree: Record<string, TagNode>, path: string): TagNode | null => {
  if (!path) return null
  const parts = path.split('/')
  let currentLevel: Record<string, TagNode> = tagTree
  let node: TagNode | null = null
  for (const part of parts) {
    node = currentLevel[part] || null
    if (!node) return null
    currentLevel = node.children || {}
  }
  return node
}

// 前 10 热门标签（用于横向条形图）
export const getTopTags = (blocks: HighlightBlock[]): [string, number][] => {
  const tagCounts: Record<string, number> = {}
  blocks.flatMap(b => b.tags || []).forEach(tag => {
    tagCounts[tag] = (tagCounts[tag] || 0) + 1
  })
  return Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
}

// 主题维度聚合：一次遍历同时产出每个主题的块数 + unique 标签数 + 覆盖文档数。
// 供 Topography / ThemeManagement / StatsView 复用，消除三处重复遍历。
export interface ThemeAggStat {
  theme: string
  count: number
  tagCount: number
  fileCount: number
}
export const getThemeStats = (blocks: HighlightBlock[]): ThemeAggStat[] => {
  const m: Record<string, { count: number; tags: Set<string>; files: Set<string> }> = {}
  for (const b of blocks) {
    const th = b.theme || '未分类'
    if (!m[th]) m[th] = { count: 0, tags: new Set(), files: new Set() }
    m[th].count++
    ;(b.tags || []).forEach(t => m[th].tags.add(t))
    if (b.fileName) m[th].files.add(b.fileName)
  }
  return Object.keys(m).map(theme => ({
    theme,
    count: m[theme].count,
    tagCount: m[theme].tags.size,
    fileCount: m[theme].files.size,
  }))
}

// 主题生命周期格子：按"最后活跃时间 + 近 30 天新增量"把主题归入 5 个阶段。
// 规则简单稳健，仅遍历一次 blocks，供总览页"生命周期格子"卡片复用。
export type LifecycleStage = 'newborn' | 'growing' | 'active' | 'mature' | 'dormant'

export interface LifecycleItem {
  theme: string
  stage: LifecycleStage
  count: number
  recentNew: number   // 近 30 天新增块数
  lastActiveDays: number // 距今天数（最后活跃）
}

export const LIFECYCLE_STAGES: { stage: LifecycleStage; label: string; icon: string }[] = [
  { stage: 'newborn', label: '新生', icon: '🌱' },
  { stage: 'growing', label: '成长', icon: '🌿' },
  { stage: 'active', label: '活跃', icon: '🔥' },
  { stage: 'mature', label: '成熟', icon: '🪴' },
  { stage: 'dormant', label: '沉睡', icon: '💤' },
]

export const getLifecycleGrid = (blocks: HighlightBlock[]): LifecycleItem[] => {
  const now = Date.now()
  const DAY = 24 * 60 * 60 * 1000
  const m: Record<string, { count: number; lastActive: number; recentNew: number }> = {}
  for (const b of blocks) {
    const th = b.theme || '未分类'
    const createdAt = typeof b.createdAt === 'number' ? b.createdAt : Date.parse(b.createdAt)
    if (!m[th]) m[th] = { count: 0, lastActive: 0, recentNew: 0 }
    m[th].count++
    if (createdAt > m[th].lastActive) m[th].lastActive = createdAt
    if (now - createdAt < 30 * DAY) m[th].recentNew++
  }
  return Object.keys(m).map(theme => {
    const d = m[theme]
    const days = Math.max(0, Math.round((now - d.lastActive) / DAY))
    let stage: LifecycleStage
    if (d.recentNew > 0 && d.count <= 3) stage = 'newborn'
    else if (d.recentNew > 0) stage = 'active'
    else if (days <= 90) stage = 'mature'
    else if (days <= 365) stage = 'mature'
    else stage = 'dormant'
    // 成长：近 30 天有新增且已在库较久（>3 块但热度聚集）
    if (d.recentNew > 0 && d.count > 3) stage = 'growing'
    return { theme, stage, count: d.count, recentNew: d.recentNew, lastActiveDays: days }
  })
}

// 复制次数分布（0 / 1-5 / 6-10 / 11-20 / 21+）
export const getCopyDistribution = (blocks: HighlightBlock[]): Record<string, number> => {
  const distribution: Record<string, number> = {
    '0': 0,
    '1-5': 0,
    '6-10': 0,
    '11-20': 0,
    '21+': 0,
  }

  blocks.forEach(block => {
    const count = block.copiedCount || 0
    if (count === 0) distribution['0']++
    else if (count <= 5) distribution['1-5']++
    else if (count <= 10) distribution['6-10']++
    else if (count <= 20) distribution['11-20']++
    else distribution['21+']++
  })

  return distribution
}

// 块长度（字数）区间分布：反映你的"内容篇幅画像"。
// 分桶与 getCopyDistribution 同风格；返回每桶计数 + 最常见桶 + 平均字数。
export interface LengthBucketStat {
  buckets: { label: string; count: number; min: number; max: number }[]
  mostCommonLabel: string
  mostCommonCount: number
  avgWords: number
}

export const getLengthBuckets = (blocks: HighlightBlock[]): LengthBucketStat => {
  const defs: { label: string; min: number; max: number }[] = [
    { label: '0-20', min: 0, max: 20 },
    { label: '21-50', min: 21, max: 50 },
    { label: '51-100', min: 51, max: 100 },
    { label: '101-200', min: 101, max: 200 },
    { label: '200+', min: 201, max: Infinity },
  ]
  const buckets = defs.map(d => ({ ...d, count: 0 }))
  let totalWords = 0
  const safe = Array.isArray(blocks) ? blocks : []
  for (const b of safe) {
    const content = typeof b.content === 'string' ? b.content : String((b as any).content ?? '')
    const len = countCharacters(content)
    totalWords += len
    const hit = buckets.find(d => len >= d.min && len <= d.max)
    if (hit) hit.count++
  }
  let mostCommonLabel = '—'
  let mostCommonCount = 0
  for (const b of buckets) {
    if (b.count > mostCommonCount) { mostCommonCount = b.count; mostCommonLabel = b.label }
  }
  const avgWords = safe.length > 0 ? Math.round(totalWords / safe.length) : 0
  return { buckets, mostCommonLabel, mostCommonCount, avgWords }
}

// ===== 知识气候数据（纯计算）=====
export interface ClimateForecastItem {
  label: string
  icon: string
  active: boolean
  predicted: number
}
export interface ClimateData {
  temperature: number
  tempChange: number
  tempTrend: 'rising' | 'falling' | 'stable'
  humidity: number
  avgWordsPerBlock: number
  pressure: number
  tagDensity: number
  uniqueTags: number
  stormLevel: string
  stormIcon: string
  maxDaily: number
  maxStreak: number
  topThemes: { name: string; count: number }[]
  forecast: ClimateForecastItem[]
  thisMonthCount: number
  lastMonthCount: number
  tempVerdict: string
  humidityVerdict: string
  pressureVerdict: string
}

export const getClimateData = (
  blocks: HighlightBlock[],
  totalBlocks: number,
  totalWords: number,
): ClimateData => {
  const now = new Date()
  const thisMonth = now.getMonth()
  const thisYear = now.getFullYear()

  const thisMonthBlocks = blocks.filter(b => {
    const d = new Date(b.createdAt)
    return d.getFullYear() === thisYear && d.getMonth() === thisMonth
  })

  const lastMonth = thisMonth === 0 ? 11 : thisMonth - 1
  const lastMonthYear = thisMonth === 0 ? thisYear - 1 : thisYear
  const lastMonthBlocks = blocks.filter(b => {
    const d = new Date(b.createdAt)
    return d.getFullYear() === lastMonthYear && d.getMonth() === lastMonth
  })

  const thisMonthCount = thisMonthBlocks.length
  const lastMonthCount = lastMonthBlocks.length

  const { change: tempChange, trend: tempTrend } = classifyTrend(thisMonthCount, lastMonthCount)

  const temperature = Math.min(40, Math.max(-10, Math.round(thisMonthCount * 1.2)))

  const avgWordsPerBlock = totalBlocks > 0 ? Math.round(totalWords / totalBlocks) : 0
  const humidity = Math.min(100, Math.max(0, Math.round(avgWordsPerBlock / 5)))

  const totalTags = blocks.reduce((sum, b) => sum + (b.tags?.length || 0), 0)
  const uniqueTags = new Set(blocks.flatMap(b => b.tags || [])).size
  const tagDensity = totalBlocks > 0 ? (totalTags / totalBlocks) : 0
  const pressure = Math.round(1000 + tagDensity * 20 + uniqueTags * 2)

  const dailyCounts: Record<string, number> = {}
  blocks.forEach(b => {
    const dateStr = formatDateString(new Date(b.createdAt))
    dailyCounts[dateStr] = (dailyCounts[dateStr] || 0) + 1
  })
  const counts = Object.values(dailyCounts)
  const maxDaily = counts.length > 0 ? Math.max(...counts) : 0

  const maxStreak = computeMaxStreak(Object.keys(dailyCounts))

  let stormLevel: string
  let stormIcon: string
  if (maxDaily >= 10) {
    stormLevel = '暴雨'
    stormIcon = '⛈️'
  } else if (maxDaily >= 5) {
    stormLevel = '阵雨'
    stormIcon = '🌧️'
  } else if (maxDaily >= 3) {
    stormLevel = '多云'
    stormIcon = '⛅'
  } else {
    stormLevel = '晴朗'
    stormIcon = '☀️'
  }

  const themeCounts: Record<string, number> = {}
  blocks.forEach(b => {
    const theme = b.theme || '未分类'
    themeCounts[theme] = (themeCounts[theme] || 0) + 1
  })

  const topThemes = Object.entries(themeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }))

  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const forecast = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(now)
    d.setDate(d.getDate() + i)
    const dayOfWeek = d.getDay()
    const sameDayWeeks: number[] = []
    Object.entries(dailyCounts).forEach(([dateStr, count]) => {
      const date = new Date(dateStr)
      if (date.getDay() === dayOfWeek) {
        sameDayWeeks.push(count)
      }
    })
    const avgCount = sameDayWeeks.length > 0
      ? sameDayWeeks.reduce((a, b) => a + b, 0) / sameDayWeeks.length
      : 0

    let icon: string
    if (avgCount >= 5) icon = '☀️'
    else if (avgCount >= 3) icon = '⛅'
    else if (avgCount >= 1) icon = '🌤️'
    else icon = '🌙'

    forecast.push({
      label: i === 0 ? '今天' : i === 1 ? '明天' : weekDays[dayOfWeek],
      icon,
      active: avgCount >= 2,
      predicted: Math.round(avgCount * 10) / 10,
    })
  }

  const tempVerdict = thisMonthCount >= 30 ? '活跃' : thisMonthCount >= 15 ? '温和' : thisMonthCount >= 5 ? '偏低' : '冷清'
  const humidityVerdict = avgWordsPerBlock >= 200 ? '详尽' : avgWordsPerBlock >= 80 ? '适中' : '简略'
  const pressureVerdict = uniqueTags >= 20 ? '密集' : uniqueTags >= 8 ? '适中' : '稀疏'

  return {
    temperature,
    tempChange,
    tempTrend,
    humidity,
    avgWordsPerBlock,
    pressure,
    tagDensity,
    uniqueTags,
    stormLevel,
    stormIcon,
    maxDaily,
    maxStreak,
    topThemes,
    forecast,
    thisMonthCount,
    lastMonthCount,
    tempVerdict,
    humidityVerdict,
    pressureVerdict,
  }
}

// ===== 趣味数据（纯计算）=====
export interface InterestingFact {
  icon: string
  text: string
}

export const getInterestingFacts = (
  blocks: HighlightBlock[],
  activeDays: number,
  monthlyData: number[],
  weeklyData: number[],
  hourlyData: number[],
  totalBlocks: number,
  months: string[],
  weekdays: string[],
): InterestingFact[] => {
  const facts: InterestingFact[] = []

  if (totalBlocks === 0) {
    return [{ icon: '📝', text: '还没有任何高亮块，开始记录你的灵感吧！' }]
  }

  const maxMonthly = Math.max(...monthlyData, 1)
  const maxWeekly = Math.max(...weeklyData, 1)
  const maxHourly = Math.max(...hourlyData, 1)

  const mostActiveMonth = monthlyData.indexOf(maxMonthly)
  facts.push({ icon: '📅', text: `最活跃的月份是${months[mostActiveMonth]}，共${maxMonthly}个高亮块` })

  const mostActiveDay = weeklyData.indexOf(maxWeekly)
  facts.push({ icon: '⏰', text: `一周中${weekdays[mostActiveDay]}最活跃，共${maxWeekly}个高亮块` })

  const mostActiveHour = hourlyData.indexOf(maxHourly)
  facts.push({ icon: '🌙', text: `一天中${mostActiveHour}:00最活跃，共${maxHourly}个高亮块` })

  const firstBlock = blocks.reduce((earliest, b) => {
    return new Date(b.createdAt).getTime() < new Date(earliest.createdAt).getTime() ? b : earliest
  }, blocks[0])
  if (firstBlock) {
    const firstDate = new Date(firstBlock.createdAt)
    facts.push({ icon: '🎯', text: `最早的高亮块记录于${firstDate.getFullYear()}年${firstDate.getMonth() + 1}月${firstDate.getDate()}日` })
  }

  const dailyWordCount: Record<string, number> = {}
  blocks.forEach(b => {
    const dateStr = formatDateString(new Date(b.createdAt))
    dailyWordCount[dateStr] = (dailyWordCount[dateStr] || 0) + countCharacters(b.content || '')
  })
  const maxWordsDay = Object.entries(dailyWordCount).reduce((max, [date, words]) => {
    return words > max[1] ? [date, words] : max
  }, ['', 0])
  if (maxWordsDay[1] > 0) {
    facts.push({ icon: '✏️', text: `${maxWordsDay[0]} 的那天一共写了 ${maxWordsDay[1]} 字，一看就是憋了很久才下笔` })
  }

  const dailyBlockCount: Record<string, number> = {}
  blocks.forEach(b => {
    const dateStr = formatDateString(new Date(b.createdAt))
    dailyBlockCount[dateStr] = (dailyBlockCount[dateStr] || 0) + 1
  })
  const maxBlocksDay = Object.entries(dailyBlockCount).reduce((max, [date, count]) => {
    return count > max[1] ? [date, count] : max
  }, ['', 0])
  if (maxBlocksDay[1] > 0) {
    facts.push({ icon: '📊', text: `${maxBlocksDay[0]} 是最高产的一天，共创建了 ${maxBlocksDay[1]} 个高亮块！` })
  }

  const consecutiveDayDates = Array.from(new Set(blocks.map(b => formatDateString(new Date(b.createdAt)))))
  const consecutiveDaysCount = activeDays === 0 ? 0 : computeMaxStreak(consecutiveDayDates)
  facts.push({ icon: '🔥', text: `最长连续记录天数：${consecutiveDaysCount}天` })

  const daysSinceLast = () => {
    if (blocks.length === 0) return '还没有记录'
    const latestDate = new Date(Math.max(...blocks.map(b => new Date(b.createdAt).getTime())))
    const today = new Date()
    const diffDays = Math.floor((today.getTime() - latestDate.getTime()) / (1000 * 60 * 60 * 24))
    if (diffDays === 0) return '今天'
    if (diffDays === 1) return '昨天'
    return `${diffDays}天前`
  }
  facts.push({ icon: '📌', text: `距离上次记录：${daysSinceLast()}` })

  return facts
}

// ===== 用户画像（纯计算，零副作用，可单测）=====
// 输入：高亮块数组 + 可选心情历史（analyticsStorage.dailyMood）。
// 输出：5 维度画像 + 综合人格标签 + 拟人化描述，供 PersonaCard / PersonaModal 使用。
export type TimeBucket = 'dawn' | 'morning' | 'afternoon' | 'evening' | 'night'
export interface PersonaDimension {
  key: string
  title: string
  icon: string
  metrics: { label: string; value: string }[]
  insight: string
}
export interface UserPersona {
  // 综合人格
  archetype: string
  archetypeIcon: string
  /** 主题专注度（主题深耕者 / 有所侧重 / 博学涉猎者）：headline 与徽章里用的就是它，页面别再自己算一套 */
  focusType: string
  headline: string
  // 多标签徽章（卡片/模态顶部展示）
  badges: string[]
  // 概览关键数字（卡片展示用）
  highlights: { label: string; value: string }[]
  // 5 维度明细（模态展示用）
  dimensions: PersonaDimension[]
  // 是否有情绪数据（决定是否展示情绪维度）
  hasMoodData: boolean
}

const TIME_BUCKETS: { key: TimeBucket; label: string; icon: string; range: [number, number] }[] = [
  { key: 'dawn', label: '凌晨', icon: '🌅', range: [0, 5] },
  { key: 'morning', label: '上午', icon: '🌞', range: [6, 11] },
  { key: 'afternoon', label: '下午', icon: '☀️', range: [12, 17] },
  { key: 'evening', label: '傍晚', icon: '🌆', range: [18, 21] },
  { key: 'night', label: '深夜', icon: '🌙', range: [22, 23] },
]
const timeBucketOf = (h: number): TimeBucket => {
  for (const b of TIME_BUCKETS) if (h >= b.range[0] && h <= b.range[1]) return b.key
  return 'night'
}

export const getUserPersona = (
  blocks: HighlightBlock[],
  dailyMood: Record<string, { mood: string; intensity: number }> = {},
  memoryEvents: MemoryLogEntry[] = [],
): UserPersona => {
  const empty: UserPersona = {
    archetype: '新手上路',
    archetypeIcon: '🌱',
    focusType: '暂无主题数据',
    headline: '还没有足够的高亮块，开始记录你的灵感吧！',
    badges: [],
    highlights: [],
    dimensions: [],
    hasMoodData: Object.keys(dailyMood).length > 0,
  }
  if (!blocks || blocks.length === 0) return empty

  // ① 采集习惯：按时段分桶（优先用 memoryLog 互动时间戳，更真实反映作息；无互动则退回采集时间）
  const bucketCount: Record<TimeBucket, number> = { dawn: 0, morning: 0, afternoon: 0, evening: 0, night: 0 }
  const weekdayCount = [0, 0, 0, 0, 0, 0, 0]
  const dates = new Set<string>()
  blocks.forEach(b => {
    const d = new Date(b.createdAt)
    if (isNaN(d.getTime())) return
    bucketCount[timeBucketOf(d.getHours())]++
    weekdayCount[d.getDay()]++
    dates.add(formatDateString(d))
  })

  // 互动事件分桶（review/roam/edit/reference… 这些才是真正的「与块相处」时刻）
  const interactionEvents = (memoryEvents || []).filter((e) => typeof e.ts === 'number' && Number.isFinite(e.ts))
  const interactionBucket: Record<TimeBucket, number> = { dawn: 0, morning: 0, afternoon: 0, evening: 0, night: 0 }
  const interactionDates = new Set<string>()
  interactionEvents.forEach((e) => {
    const d = new Date(e.ts)
    if (isNaN(d.getTime())) return
    interactionBucket[timeBucketOf(d.getHours())]++
    interactionDates.add(formatDateString(d))
  })

  const activeBucketCount = interactionEvents.length > 0 ? interactionBucket : bucketCount
  const topBucket = (Object.entries(activeBucketCount) as [TimeBucket, number][])
    .sort((a, b) => b[1] - a[1])[0]
  const topBucketMeta = TIME_BUCKETS.find(t => t.key === topBucket[0])!
  const weekendDays = weekdayCount[0] + weekdayCount[6]
  const weekdayDays = weekdayCount.slice(1, 6).reduce((s, n) => s + n, 0)
  const weekendRatio = weekdayDays + weekendDays > 0 ? Math.round((weekendDays / (weekdayDays + weekendDays)) * 100) : 0

  // 连续天数：合并「采集日」与「互动日」，取较长者；并算当前连击（截至今天/昨天）
  const allDates = new Set<string>([...dates, ...interactionDates])
  const sortedDates = Array.from(allDates).sort()
  let streak = 1, best = 1
  for (let i = 1; i < sortedDates.length; i++) {
    const diff = (new Date(sortedDates[i]).getTime() - new Date(sortedDates[i - 1]).getTime()) / 86400000
    if (diff === 1) { streak++; best = Math.max(best, streak) } else if (diff > 1) streak = 1
  }
  // 当前连击：从今天往前数连续天数（今天没动但昨天动了也算连着）
  const todayKey = formatDateString(new Date())
  const yestKey = formatDateString(new Date(Date.now() - 86400000))
  let currentStreak = 0
  if (allDates.has(todayKey) || allDates.has(yestKey)) {
    let cursor = allDates.has(todayKey) ? todayKey : yestKey
    currentStreak = 1
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const prev = formatDateString(new Date(new Date(cursor).getTime() - 86400000))
      if (allDates.has(prev)) { currentStreak++; cursor = prev } else break
    }
  }

  // ② 内容偏好：标签 + 命名空间 + 长短文
  const tagCount: Record<string, number> = {}
  const nsCount: Record<string, number> = {}
  let shortN = 0, longN = 0
  blocks.forEach(b => {
    ;(b.tags ?? []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1 })
    const ns = (b.theme || (b.tags?.[0]?.split('/')[0]) || '未分类')
    nsCount[ns] = (nsCount[ns] || 0) + 1
    const len = countCharacters(b.content || '')
    if (len <= 40) shortN++; else longN++
  })
  const topTags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const topNs = Object.entries(nsCount).sort((a, b) => b[1] - a[1])[0]
  const themeCount = Object.keys(nsCount).length
  const favRatio = blocks.length > 0 ? Math.round(((blocks.filter(b => b.isStar || b.isFavorite).length) / blocks.length) * 100) : 0
  const lenPref = longN > shortN * 1.5 ? '长文深思者' : shortN > longN * 1.5 ? '金句收藏家' : '长短兼顾'
  // 主题专注度：最大主题占比（集中度）。越高越专注单线，越低越广撒网。
  const focusRatio = themeCount > 0 && topNs ? Math.round((topNs[1] / blocks.length) * 100) : 0
  const focusType = focusRatio >= 50 ? '主题深耕者'
    : focusRatio >= 30 ? '有所侧重'
    : '博学涉猎者'

  // ③ 复盘行为 + 影响力 + 修订活跃度
  const copyTotal = blocks.reduce((s, b) => s + (b.copiedCount || 0), 0)
  const rated = blocks.filter(b => b.userRating).length
  const diaryTotal = blocks.reduce((s, b) => s + (b.diary?.length || 0), 0)
  const copyHeavy = blocks.filter(b => (b.copiedCount || 0) >= 5).length
  const refTotal = blocks.reduce((s, b) => s + (b.referenceCount || 0), 0)
  const refHeavy = blocks.filter(b => (b.referenceCount || 0) >= 3).length
  const updateTotal = blocks.reduce((s, b) => s + (b.updateCount || 0), 0)

  // ③-b 复盘与重逢（来自 memoryLog 互动事件，比采集时间更能反映真实使用）
  const reviewCnt = interactionEvents.filter(e => e.kind === 'review').length
  const roamCnt = interactionEvents.filter(e => e.kind === 'roam').length
  const editCnt = interactionEvents.filter(e => e.kind === 'edit').length
  const revisitCnt = reviewCnt + roamCnt
  const lastInteractionTs = interactionEvents.length ? Math.max(...interactionEvents.map(e => e.ts)) : 0
  const daysSinceInteraction = lastInteractionTs ? Math.floor((Date.now() - lastInteractionTs) / 86400000) : -1

  // ④ 成长轨迹：本月 vs 上月
  const now = new Date()
  const thisYear = now.getFullYear(), thisMonth = now.getMonth()
  const lastMonth = thisMonth === 0 ? 11 : thisMonth - 1
  const lastYear = thisMonth === 0 ? thisYear - 1 : thisYear
  let thisMonthCount = 0, lastMonthCount = 0
  blocks.forEach(b => {
    const d = new Date(b.createdAt)
    if (isNaN(d.getTime())) return
    if (d.getFullYear() === thisYear && d.getMonth() === thisMonth) thisMonthCount++
    else if (d.getFullYear() === lastYear && d.getMonth() === lastMonth) lastMonthCount++
  })
  const growthDelta = thisMonthCount - lastMonthCount
  const growthTrend = growthDelta > 0 ? 'up' : growthDelta < 0 ? 'down' : 'flat'
  const growthText = growthDelta > 0 ? `比上月多了 ${growthDelta} 个`
    : growthDelta < 0 ? `比上月少了 ${Math.abs(growthDelta)} 个`
    : '和上月持平'

  // ⑤ 情绪气候（有数据才计算）
  const moodEntries = Object.entries(dailyMood)
  const hasMoodData = moodEntries.length > 0
  let moodInsight = ''
  const moodMetrics: { label: string; value: string }[] = []
  if (hasMoodData) {
    const avg = moodEntries.reduce((s, [, m]) => s + (m.intensity || 0), 0) / moodEntries.length
    moodMetrics.push({ label: '记录天数', value: `${moodEntries.length} 天` })
    moodMetrics.push({ label: '平均情绪强度', value: avg.toFixed(1) })
    const recent = moodEntries.slice(-7)
    const recentAvg = recent.reduce((s, [, m]) => s + (m.intensity || 0), 0) / Math.max(recent.length, 1)
    moodInsight = recentAvg >= avg
      ? '最近一周情绪比总体更稳，状态在回暖，挺好的。'
      : '最近情绪略低于你的平均线，给自己一点喘息的空间也无妨。'
  }

  // ⑤ 综合人格标签（组合规则，温柔陪伴风；按身份权重排序，archetype 取首位）
  const tags: string[] = []
  // 强习惯身份优先（夜间/凌晨独特）
  if (topBucket[0] === 'night' || topBucket[0] === 'dawn') tags.push('夜间采集者')
  // 内容特征身份（更能代表"你是谁"）
  if (lenPref === '金句收藏家') tags.push('金句收藏家')
  if (lenPref === '长文深思者') tags.push('长文深思者')
  if (focusType === '主题深耕者') tags.push('主题深耕者')
  if (focusType === '博学涉猎者') tags.push('博学涉猎者')
  if (favRatio >= 30) tags.push('精品收藏家')
  // 影响力 / 行为特征身份
  if (refHeavy >= Math.max(2, Math.round(blocks.length * 0.12))) tags.push('知识联结者')
  if (updateTotal >= blocks.length * 2) tags.push('持续打磨者')
  if (copyHeavy >= Math.max(2, Math.round(blocks.length * 0.15))) tags.push('高频复用者')
  if (weekendRatio >= 45) tags.push('周末灵感型')
  if (best >= 14) tags.push('习惯坚守者')
  if (blocks.length >= 1 && blocks.length < 10) tags.push('初露锋芒')
  // 时段补充（不抢主位）
  if (topBucket[0] === 'morning') tags.push('晨型记录者')
  if (tags.length === 0) tags.push('随性记录者')

  const archetype = tags[0]
  const archetypeIcon = topBucket[0] === 'night' || topBucket[0] === 'dawn' ? '🌙'
    : topBucket[0] === 'morning' ? '🌞' : '🌾'
  const headline = `你是「${archetype}」——${topBucketMeta.icon} 偏好在${topBucketMeta.label}记录，`
    + `${topTags.length > 0 ? `常驻「${topTags[0][0]}」等 ${themeCount} 个主题，${focusType}；` : ''}`
    + `${lenPref === '金句收藏家' ? '偏爱短小精悍的金句。' : lenPref === '长文深思者' ? '偏爱长文深思。' : '长短皆宜。'}`
    + `${refHeavy > 0 ? '你的不少块已被知识网络反复引用。' : ''}`
    + `${thisMonthCount > 0 ? `这个月已经写下 ${thisMonthCount} 个，${growthText}。` : ''}`

  const highlights = [
    { label: '人格画像', value: archetype },
    { label: '活跃时段', value: `${topBucketMeta.icon} ${topBucketMeta.label}` },
    { label: '最长连击', value: `${best} 天` },
    { label: '本月新增', value: `${thisMonthCount} 个` },
    { label: '主题数', value: `${themeCount} 个` },
    { label: '被引次数', value: `${refTotal} 次` },
    { label: '收藏占比', value: `${favRatio}%` },
    { label: '当前连击', value: `${currentStreak} 天` },
    { label: '互动总数', value: `${interactionEvents.length} 次` },
  ]

  const dimensions: PersonaDimension[] = [
    {
      key: 'habit', title: '采集习惯', icon: '⏰',
      metrics: [
        { label: '最活跃时段', value: `${topBucketMeta.label}（${topBucket[1]} 个）` },
        { label: '周末占比', value: `${weekendRatio}%` },
        { label: '最长连击', value: `${best} 天` },
        { label: '活跃天数', value: `${dates.size} 天` },
      ],
      insight: best >= 14 ? '你已经把记录变成了日常，这份坚持很难得。'
        : best >= 5 ? '记录节奏不错，再稳一点就能养成习惯。'
        : '记录还比较随性，挑个固定时间会更容易坚持。',
    },
    {
      key: 'preference', title: '内容偏好', icon: '🏷️',
      metrics: [
        { label: '高频标签', value: topTags.slice(0, 3).map(t => t[0]).join('、') || '暂无' },
        { label: '主题数', value: `${themeCount} 个` },
        { label: '常驻主题', value: topNs ? topNs[0] : '未分类' },
        { label: '长度偏好', value: lenPref },
        { label: '专注类型', value: focusType },
        { label: '最大主题占比', value: `${focusRatio}%` },
        { label: '收藏占比', value: `${favRatio}%` },
      ],
      insight: focusType === '主题深耕者'
        ? `你在「${topNs ? topNs[0] : '某主题'}」上扎得很深，是一条清晰的主线。`
        : focusType === '博学涉猎者'
        ? '你的兴趣很广，像在多处同时开荒，视野开阔是好事。'
        : topTags.length > 0
        ? `你对「${topTags[0][0]}」投入最多，说明这是你当前最在意的方向。`
        : '标签还没怎么打，给块加个标签会让画像更清晰。',
    },
    {
      key: 'growth', title: '成长轨迹', icon: '📈',
      metrics: [
        { label: '本月新增', value: `${thisMonthCount} 个` },
        { label: '上月新增', value: `${lastMonthCount} 个` },
        { label: '环比变化', value: growthText },
        { label: '累计总量', value: `${blocks.length} 个` },
      ],
      insight: growthTrend === 'up'
        ? '这个月你写得更勤了，势头不错，继续保持。'
        : growthTrend === 'down'
        ? '这个月节奏慢了些，没关系，记录本就不该有压力。'
        : '这个月和上月一样稳，稳定的输出也是一种力量。',
    },
    {
      key: 'review', title: '影响与修订', icon: '🔁',
      metrics: [
        { label: '总复制次数', value: `${copyTotal} 次` },
        { label: '高频复用块', value: `${copyHeavy} 个` },
        { label: '被引次数', value: `${refTotal} 次` },
        { label: '高影响力块', value: `${refHeavy} 个` },
        { label: '块修订次数', value: `${updateTotal} 次` },
        { label: '已评分块', value: `${rated} 个` },
        { label: '日记产出', value: `${diaryTotal} 篇` },
      ],
      insight: refHeavy > 0
        ? '你的不少块被知识网络反复引用，它们已经是真正的知识枢纽了。'
        : copyHeavy > 0
        ? '有不少块被你反复调用，它们已经是你真正的知识资产了。'
        : '复制和引用不多，也许可以多在写作时回看、引用这些块。',
    },
    {
      key: 'revisit', title: '重逢节奏', icon: '🌗',
      metrics: [
        { label: '复习次数', value: `${reviewCnt} 次` },
        { label: '漫游重逢', value: `${roamCnt} 次` },
        { label: '编辑互动', value: `${editCnt} 次` },
        { label: '最近互动', value: daysSinceInteraction < 0 ? '暂无' : daysSinceInteraction === 0 ? '今天' : `${daysSinceInteraction} 天前` },
      ],
      insight: revisitCnt > 0
        ? '你常在回顾中与旧块重逢，知识在你脑里是「活」的，这比单纯囤积更有价值。'
        : '最近少有回顾动作，挑一篇旧笔记随机漫游一下，或许会有新发现。',
    },
  ]
  if (hasMoodData) {
    dimensions.push({
      key: 'mood', title: '情绪气候', icon: '🌤️',
      metrics: moodMetrics,
      insight: moodInsight,
    })
  }

  return { archetype, archetypeIcon, focusType, headline, badges: tags, highlights, dimensions, hasMoodData }
}
