import React, { useState, useMemo } from 'react'
import { HighlightBlock } from '../../types'
import { formatDateString } from '../../utils/date'
import { countCharacters } from '../../utils/helpers'
import { classifyHeatmap, getMetricLevels } from '../../core/metricThresholds.ts'
import { LifecycleAnalysis } from './LifecycleAnalysis'
import { GrowthChart } from './GrowthChart'
import { HeatmapCard } from './stats/HeatmapCard'
import { KnowledgeEarthquakeCard } from './stats/KnowledgeEarthquakeCard'
import { KnowledgeStrataCard } from './stats/KnowledgeStrataCard'
import { KnowledgeTideCard } from './stats/KnowledgeTideCard'
import { tagHue, innerRingColor, outerRingColor, polarPoint, ringSectorPath, TagNode, buildTagTree, getTagsAtPath as getTagsAtPathSvc, getFullTagPath as getFullTagPathSvc, getTagWordCount as getTagWordCountSvc, getTagNodeAtPath as getTagNodeAtPathSvc, getTopTags, getCopyDistribution as getCopyDistributionSvc, getClimateData as getClimateDataSvc, getInterestingFacts as getInterestingFactsSvc, getUserPersona } from '../../services/memoriaStatsService'
import { getAnalyticsData } from '../../core/memory/analyticsStorage'
import { useMemoryEvents } from '../../hooks/useMemoryEvents'
import { useTagNamespaceVersion } from '../../utils/useTagNamespaceVersion'
import { stripBlockTagNamespaces } from '../../core/tagNamespace'
import { PersonaCard } from './stats/PersonaCard'

// 2026-11-10：删除「自动钻入纯命名空间根」启发式。
// 标签前缀改由 core/tagNamespace 的显式配置统一剥离（见组件入口 stripBlockTagNamespaces），
// 饼图初始看到的一级就是真实领域，不再需要靠「单根 + count 相等」猜是不是前缀。

interface Props {
  blocks: HighlightBlock[]
  isMobile?: boolean
  themes?: { name: string; color: string }[]
  onNavigate?: (filePath: string, lineNumber: number, blockId?: string) => void
}

export function MemoriaStats({ blocks: rawBlocks, isMobile = false, themes = [], onNavigate }: Props) {
  // 视图用副本：只剥标签前缀，绝不改原始块数据；配置变更时 nsVersion 递增触发重算
  const nsVersion = useTagNamespaceVersion()
  const blocks = useMemo(() => stripBlockTagNamespaces(rawBlocks), [rawBlocks, nsVersion])
  const [heatmapView, setHeatmapView] = useState<'year' | 'month'>('year')
  const [reportYear, setReportYear] = useState<number | 'all'>('all')
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth())
  const [wordView, setWordView] = useState<'year' | 'week'>('year')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [tagLegendOpen, setTagLegendOpen] = useState(false)
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null)
  const [themeLegendOpen, setThemeLegendOpen] = useState(false)

  const [drillDate, setDrillDate] = useState<string | null>(null)
  
  const currentYear = new Date().getFullYear()
  const currentMonth = new Date().getMonth()
  
  const months = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']
  
  const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  
  const getWeekLabel = (offset: number) => {
    const today = new Date()
    const dayOfWeek = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
    monday.setHours(0, 0, 0, 0)
    
    const targetMonday = new Date(monday)
    targetMonday.setDate(monday.getDate() + offset * 7)
    
    const targetSunday = new Date(targetMonday)
    targetSunday.setDate(targetMonday.getDate() + 6)
    
    const isThisWeek = offset === 0
    
    if (isThisWeek) {
      return '本周'
    }
    
    const month1 = targetMonday.getMonth() + 1
    const day1 = targetMonday.getDate()
    const month2 = targetSunday.getMonth() + 1
    const day2 = targetSunday.getDate()
    
    if (month1 === month2) {
      return `${month1}月${day1}-${day2}日`
    } else {
      return `${month1}月${day1}日-${month2}月${day2}日`
    }
  }
  
  const filteredBlocks = useMemo(() => {
    if (reportYear === 'all') {
      return blocks
    }
    return blocks.filter(b => {
      const blockYear = new Date(b.createdAt).getFullYear()
      return blockYear === reportYear
    })
  }, [blocks, reportYear])

  // 用户画像：口径统一为「全量块」——人格不该随报告年份变化（决策 14）。
  // 报告年份只影响本页其它统计；画像卡下方会注明这一点。
  const memoryEvents = useMemoryEvents()
  const persona = useMemo(() => {
    const mood = getAnalyticsData().dailyMood || {}
    return getUserPersona(blocks, mood, memoryEvents)
  }, [blocks, memoryEvents])

  // P1-B：报告年份切换时，同步热力图/词云的查看年份（reportYear 为数字时跟随，'all' 回到今年）
  React.useEffect(() => {
    if (typeof reportYear === 'number') setSelectedYear(reportYear)
    else setSelectedYear(currentYear)
  }, [reportYear, currentYear])

  // 这三项原本直接写在组件体里（非 memo）：本文件其余 25 项统计都做了 useMemo，唯独漏了这三项，
  // 于是**任意一次 setState 都会重算**，而 totalWords 还要逐块跑 countCharacters（全库字符统计）——
  // 这是本视图最贵的一段计算却完全没有缓存。合并成一次遍历、缓存到 filteredBlocks 变化时才重算。
  const { totalBlocks, totalFiles, totalWords } = useMemo(() => {
    let words = 0
    const files = new Set<string>()
    for (const b of filteredBlocks) {
      words += countCharacters(b.content || '')
      if (b.filePath) files.add(b.filePath)
    }
    return { totalBlocks: filteredBlocks.length, totalFiles: files.size, totalWords: words }
  }, [filteredBlocks])
  
  const activeDays = useMemo(() => {
    const dates = new Set<string>()
    filteredBlocks.forEach(b => {
      const dateStr = formatDateString(new Date(b.createdAt))
      dates.add(dateStr)
    })
    return dates.size
  }, [filteredBlocks])

  // P1-B：activityData 基于 filteredBlocks（受 reportYear 过滤），避免「某年报告」标题下热力图含全量年份数据
  const activityData = useMemo(() => {
    const data: Record<string, number> = {}
    filteredBlocks.forEach(block => {
      const dateStr = formatDateString(new Date(block.createdAt))
      data[dateStr] = (data[dateStr] || 0) + 1
    })
    return data
  }, [filteredBlocks])

  const getYearData = (year: number) => {
    const weeks: { count: number; dateStr: string }[][] = []

    const startDate = new Date(year, 0, 1)
    const dayOfWeek = startDate.getDay()
    const mondayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1
    const firstMonday = new Date(startDate)
    firstMonday.setDate(startDate.getDate() - mondayOffset)

    // 从该年第一周周一开始，按周一到周日填充，直到覆盖全年最后一天所在周
    for (let weekIndex = 0; weekIndex < 54; weekIndex++) {
      const week: { count: number; dateStr: string }[] = []
      for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
        const d = new Date(firstMonday)
        d.setDate(firstMonday.getDate() + weekIndex * 7 + dayIndex)
        const dateStr = formatDateString(d)
        week.push({ count: activityData[dateStr] || 0, dateStr })
      }
      weeks.push(week)

      const lastDayOfWeek = new Date(firstMonday)
      lastDayOfWeek.setDate(firstMonday.getDate() + weekIndex * 7 + 6)
      // 该周最后一日已跨入下一年且至少超过 1 天，即可结束
      if (lastDayOfWeek.getFullYear() > year) break
    }

    return weeks
  }

  const yearData = useMemo(() => getYearData(selectedYear), [selectedYear, activityData])
  const todayDateStr = formatDateString(new Date())
  const isThisYear = selectedYear === currentYear

  // 下钻：当前选中日(YYYY-MM-DD)当天的全部高亮块，按创建时间升序
  // P1-B：下钻数据基于 filteredBlocks，避免跨年同日串数据
  const drillBlocks = useMemo(() => {
    if (!drillDate) return []
    return filteredBlocks
      .filter(b => formatDateString(new Date(b.createdAt)) === drillDate)
      .sort((a, b) => a.createdAt - b.createdAt)
  }, [filteredBlocks, drillDate])


  const monthlyData = useMemo(() => {
    const monthly: number[] = new Array(12).fill(0)
    filteredBlocks.forEach(block => {
      const month = new Date(block.createdAt).getMonth()
      monthly[month]++
    })
    return monthly
  }, [filteredBlocks])

  const weeklyData = useMemo(() => {
    const weekly: number[] = new Array(7).fill(0)
    
    const today = new Date()
    const dayOfWeek = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
    monday.setHours(0, 0, 0, 0)
    
    const targetMonday = new Date(monday)
    targetMonday.setDate(monday.getDate() + weekOffset * 7)
    
    const targetSunday = new Date(targetMonday)
    targetSunday.setDate(targetMonday.getDate() + 6)
    targetSunday.setHours(23, 59, 59, 999)
    
    filteredBlocks.forEach(block => {
      const blockDate = new Date(block.createdAt)
      if (blockDate >= targetMonday && blockDate <= targetSunday) {
        const day = blockDate.getDay()
        const index = day === 0 ? 6 : day - 1
        weekly[index]++
      }
    })
    return weekly
  }, [filteredBlocks, weekOffset])

  const hourlyData = useMemo(() => {
    const hourly: number[] = new Array(24).fill(0)
    filteredBlocks.forEach(block => {
      const hour = new Date(block.createdAt).getHours()
      hourly[hour]++
    })
    return hourly
  }, [filteredBlocks])

  // HZ-28：「上周」序列 —— 同一「周一~周日」窗口整体前移 7 天（与 weeklyData 同一套聚合口径，指标仍是高亮块数量）
  const prevWeeklyData = useMemo(() => {
    const weekly: number[] = new Array(7).fill(0)

    const today = new Date()
    const dayOfWeek = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
    monday.setHours(0, 0, 0, 0)

    const targetMonday = new Date(monday)
    targetMonday.setDate(monday.getDate() + (weekOffset - 1) * 7)

    const targetSunday = new Date(targetMonday)
    targetSunday.setDate(targetMonday.getDate() + 6)
    targetSunday.setHours(23, 59, 59, 999)

    filteredBlocks.forEach(block => {
      const blockDate = new Date(block.createdAt)
      if (blockDate >= targetMonday && blockDate <= targetSunday) {
        const day = blockDate.getDay()
        const index = day === 0 ? 6 : day - 1
        weekly[index]++
      }
    })
    return weekly
  }, [filteredBlocks, weekOffset])

  const maxMonthly = Math.max(...monthlyData, 1)
  const maxWeekly = Math.max(...weeklyData, ...prevWeeklyData, 1)
  const maxHourly = Math.max(...hourlyData, 1)

  const monthlyWordData = useMemo(() => {
    const monthly: number[] = new Array(12).fill(0)
    filteredBlocks.forEach(block => {
      const month = new Date(block.createdAt).getMonth()
      monthly[month] += countCharacters(block.content || '')
    })
    return monthly
  }, [filteredBlocks])

  const weeklyWordData = useMemo(() => {
    const weekly: number[] = new Array(7).fill(0)
    
    const today = new Date()
    const dayOfWeek = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
    monday.setHours(0, 0, 0, 0)
    
    const targetMonday = new Date(monday)
    targetMonday.setDate(monday.getDate() + weekOffset * 7)
    
    const targetSunday = new Date(targetMonday)
    targetSunday.setDate(targetMonday.getDate() + 6)
    targetSunday.setHours(23, 59, 59, 999)
    
    filteredBlocks.forEach(block => {
      const blockDate = new Date(block.createdAt)
      if (blockDate >= targetMonday && blockDate <= targetSunday) {
        const day = blockDate.getDay()
        const index = day === 0 ? 6 : day - 1
        weekly[index] += countCharacters(block.content || '')
      }
    })
    return weekly
  }, [filteredBlocks, weekOffset])

  const maxWordCount = useMemo(() => {
    const data = wordView === 'year' ? monthlyWordData : weeklyWordData
    return Math.max(...data, 1)
  }, [wordView, monthlyWordData, weeklyWordData])

  const dailyData = useMemo(() => {
    const dayMap: Record<string, { count: number; words: number }> = {}
    
    filteredBlocks.forEach(block => {
      const dateStr = formatDateString(new Date(block.createdAt))
      if (!dayMap[dateStr]) {
        dayMap[dateStr] = { count: 0, words: 0 }
      }
      dayMap[dateStr].count++
      dayMap[dateStr].words += countCharacters(block.content || '')
    })
    
    const sortedData = Object.entries(dayMap)
      .map(([date, data]) => ({ date, ...data }))
      .sort((a, b) => a.date.localeCompare(b.date))
    
    let totalCount = 0
    let totalWords = 0
    let prevCount = 0
    let prevWords = 0
    
    return sortedData.map(day => {
      totalCount += day.count
      totalWords += day.words
      
      const countChange = day.count - prevCount
      const wordsChange = day.words - prevWords
      
      const result = {
        ...day,
        totalCount,
        totalWords,
        countChange,
        wordsChange
      }
      
      prevCount = day.count
      prevWords = day.words
      
      return result
    })
  }, [filteredBlocks])

  const dailyStats = useMemo(() => {
    const totalBlocks = dailyData.reduce((sum, day) => sum + day.count, 0)
    const totalWords = dailyData.reduce((sum, day) => sum + day.words, 0)
    // HZ-29 顺带修口径：原来分母是「有记录的天数」，没写东西的日子被排除 → 日均被明显高估。
    // 改成首条到末条的自然日跨度，才是「平均每天写了多少」。
    const spanDays = dailyData.length > 0
      ? Math.round(
          (new Date(dailyData[dailyData.length - 1].date).getTime() - new Date(dailyData[0].date).getTime()) / 86400000
        ) + 1
      : 0
    const avgBlocks = spanDays > 0 ? Math.round(totalBlocks / spanDays) : 0
    const avgWords = spanDays > 0 ? Math.round(totalWords / spanDays) : 0

    return { totalBlocks, totalWords, avgBlocks, avgWords }
  }, [dailyData])

  const tagTree = useMemo(() => buildTagTree(filteredBlocks), [filteredBlocks])

  const getTagsAtPath = (path: string | null): [string, TagNode][] => getTagsAtPathSvc(tagTree, path)

  const getFullTagPath = (parentPath: string | null, tag: string): string => getFullTagPathSvc(parentPath, tag)

  const getTagWordCount = (tagPath: string): number => getTagWordCountSvc(filteredBlocks, tagPath)

  const topLevelTags = useMemo(() => getTagsAtPath(null), [tagTree])

  const heatLevels = useMemo(() => getMetricLevels('flomo-heatmap'), [])
  const getHeatLevel = (count: number) => classifyHeatmap(count, heatLevels)

  const getTopTags = () => {
    const tagCounts: Record<string, number> = {}
    filteredBlocks.flatMap(b => b.tags || []).forEach(tag => {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1
    })
    return Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
  }

  const topTags = useMemo(() => getTopTags(), [filteredBlocks])
  const maxTagCount = Math.max(...topTags.map(t => t[1]), 1)

  // 嵌套环（标签占比饼图）辅助函数已下沉至 services/memoriaStatsService
  const getCopyDistribution = () => getCopyDistributionSvc(filteredBlocks)

  const copyDistribution = useMemo(() => getCopyDistribution(), [filteredBlocks])

  // 饼图图例按标签展示字数：预计算当前层各标签字数，避免每个标签全扫 blocks
  const displayedTagWordCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const [tag] of getTagsAtPath(selectedTag)) {
      const fullPath = getFullTagPath(selectedTag, tag)
      m[fullPath] = getTagWordCount(fullPath)
    }
    return m
  }, [filteredBlocks, selectedTag])
  // 主题矩形树图数据：各主题块数 / 字数 / 占比 / 颜色（树图与底部详情列表共用）
  const themeStats = useMemo(() => {
    const map: Record<string, { count: number; words: number }> = {}
    for (const b of filteredBlocks) {
      if (!b.theme) continue
      const e = map[b.theme] || (map[b.theme] = { count: 0, words: 0 })
      e.count++
      e.words += countCharacters(b.content || '')
    }
    const defaultColors = ['var(--hb-chart-indigo)', 'var(--hb-chart-amber)', 'var(--hb-chart-green)', 'var(--hb-chart-red)', 'var(--hb-chart-violet)', 'var(--hb-chart-cyan)', 'var(--hb-chart-pink)', 'var(--hb-chart-lime)', 'var(--hb-chart-orange)', 'var(--hb-chart-gray)']
    const list = Object.entries(map).map(([theme, v]) => ({ theme, count: v.count, words: v.words, color: '', percent: 0 }))
    list.sort((a, b) => b.count - a.count)
    const total = list.reduce((s, t) => s + t.count, 0) || 1
    list.forEach((t, i) => {
      t.color = themes.find(th => th.name === t.theme)?.color || defaultColors[i % defaultColors.length]
      t.percent = (t.count / total) * 100
    })
    return list
  }, [filteredBlocks, themes])
  // 紧凑小方块图例所需数据：当前层标签、总数、其他归并、前 10 父标签
  const tagLegendData = useMemo(() => {
    const currentTags = getTagsAtPath(selectedTag)
    const total = currentTags.reduce((sum, t) => sum + t[1].count, 0)
    const otherCount = currentTags.slice(10).reduce((sum, [, n]) => sum + n.count, 0)
    const parents = currentTags.slice(0, 10)
    return { currentTags, total, otherCount, parents }
  }, [filteredBlocks, selectedTag])

  // 根据路径从 tagTree 获取标签节点
  const getTagNodeAtPath = (path: string): TagNode | null => getTagNodeAtPathSvc(tagTree, path)

  // 小方块图例：显示当前层标签（一级/子层）及其子标签，颜色与饼图扇区一一对应
  interface SecondaryLegendItem {
    path: string
    node: TagNode
    color: string
    hasChildren: boolean
  }
  const secondaryLegendData = useMemo(() => {
    const MAX = 10
    const buildItems = (parentList: [string, TagNode][], basePath: string | null): SecondaryLegendItem[] => {
      const items: SecondaryLegendItem[] = []
      const shown = parentList.slice(0, MAX)
      const overflow = parentList.slice(MAX)
      shown.forEach(([tag, node], i) => {
        const fullPath = basePath === null ? tag : getFullTagPath(basePath, tag)
        items.push({ path: fullPath, node, color: innerRingColor(i), hasChildren: Object.keys(node.children || {}).length > 0 })
        const children = Object.entries(node.children || {}).sort((a, b) => b[1].count - a[1].count)
        children.forEach(([cTag, cNode], k) => {
          items.push({ path: getFullTagPath(fullPath, cTag), node: cNode, color: outerRingColor(i, k, children.length), hasChildren: false })
        })
      })
      if (overflow.length > 0) {
        const otherCount = overflow.reduce((s, [, n]) => s + n.count, 0)
        items.push({ path: '其他', node: { count: otherCount, children: {} } as TagNode, color: innerRingColor(MAX), hasChildren: false })
      }
      return items
    }
    if (selectedTag === null) {
      return { items: buildItems(getTagsAtPath(null), null), total: tagLegendData.total }
    }
    const currentTags = getTagsAtPath(selectedTag)
    const selfNode = getTagNodeAtPath(selectedTag)
    return {
      items: buildItems(currentTags, selectedTag),
      total: selfNode ? selfNode.count : currentTags.reduce((s, [, n]) => s + n.count, 0)
    }
  }, [filteredBlocks, selectedTag, tagLegendData.total])

  const maxCopyCount = Math.max(...Object.values(copyDistribution), 1)

  const handleExportCSV = () => {
    const headers = ['ID', 'Title', 'Content', 'Theme', 'Tags', 'File', 'Created At', 'Updated At', 'Copied Count']
    const rows = blocks.map(block => [
      block.id,
      block.title || '',
      block.content.replace(/\n/g, ' '),
      block.theme || '',
      block.tags.join(';'),
      block.fileName,
      new Date(block.createdAt).toISOString(),
      new Date(block.updatedAt).toISOString(),
      block.copiedCount
    ])
    
    const csv = [headers.join(','), ...rows.map(row => row.map(cell => `"${cell}"`).join(','))].join('\n')
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `highlight-blocks-report-${formatDateString(new Date())}.csv`
    link.click()
  }
  
  const generateClimateReport = () => {
    const climate = climateData
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth() + 1
    const monthNames = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']
    const monthName = monthNames[now.getMonth()]
    
    const trendEmoji = climate.tempTrend === 'rising' ? '📈' : climate.tempTrend === 'falling' ? '📉' : '➡️'
    const trendText = climate.tempTrend === 'rising' ? '上升' : climate.tempTrend === 'falling' ? '下降' : '持平'
    
    const report = `# 🌤️ ${year}年${monthName}知识气候报告

> 生成时间：${now.toLocaleDateString('zh-CN')}
> 数据来源：高亮块统计

---

## 🌡️ 知识温度

**${climate.temperature}°C** ${trendEmoji} ${trendText} ${Math.abs(climate.tempChange)}%

- 本月新增高亮块：**${climate.thisMonthCount}** 块
- 上月对比：**${climate.lastMonthCount}** 块
- 温度反映本月知识产出的活跃程度

---

## 💧 知识湿度

**${climate.humidity}%**

- 平均每块字数：**${climate.avgWordsPerBlock}** 字
- 湿度反映内容的深度和详实程度
- 湿度越高，说明内容越充实

---

## 🌬️ 知识气压

**${climate.pressure} hPa**

- 标签总数：**${climate.uniqueTags}** 个
- 平均每块标签：**${climate.tagDensity.toFixed(1)}** 个
- 气压反映知识网络的连接密度

---

## ⛈️ 极端事件

**${climate.stormLevel}** ${climate.stormIcon}

- 单日最多高亮块：**${climate.maxDaily}** 块
- 最长连续写作：**${climate.maxStreak}** 天
- 极端事件反映知识产出的峰值表现

---

## 🔥 本月活跃主题 TOP 5

${climate.topThemes.length > 0 ? climate.topThemes.map((t, i) => {
  const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`
  return `${medal} **${t.name}** — ${t.count} 块`
}).join('\n') : '暂无主题数据'}

---

## 📆 未来 7 日活跃度预报

> 取每个未来日期对应星期几的历史日均新增块数作为预估（☀️≥5 / ⛅≥3 / 🌤️≥1 / 🌙<1 块·日），仅供参考

${climate.forecast.map(d => {
  return `- ${d.label}：${d.icon} 约 ${d.predicted} 块/日（${d.active ? '活跃' : '平静'}）`
}).join('\n')}

---

## 📊 统计概览

| 指标 | 数值 |
|------|------|
| 总高亮块数 | ${totalBlocks} |
| 总字数 | ${totalWords} |
| 活跃天数 | ${activeDays} |
| 主题数 | ${new Set(filteredBlocks.map(b => b.theme || '未分类')).size} |
| 标签数 | ${climate.uniqueTags} |

---

*本报告由高亮块插件自动生成*
`
    
    const blob = new Blob([report], { type: 'text/markdown;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `知识气候报告-${year}-${String(month).padStart(2, '0')}.md`
    link.click()
  }
  
  const getClimateData = () => getClimateDataSvc(filteredBlocks, totalBlocks, totalWords)

  // 气候分析涉及多轮全量扫描 blocks，渲染期被多处引用，预计算一次避免每帧重复计算
  const climateData = useMemo(() => getClimateData(), [filteredBlocks])
  // 定性判读 → 配色（让隐喻数字可直观理解）
  const verdictColor = (v: string) =>
    v === '活跃' || v === '详尽' || v === '密集' ? 'var(--hb-chart-green)'
    : v === '温和' || v === '适中' ? 'var(--hb-chart-blue)'
    : v === '偏低' || v === '简略' || v === '稀疏' ? 'var(--hb-chart-amber)'
    : 'var(--hb-chart-red)'

  // 趣味数据同样涉及多轮全量扫描，渲染期只算一次
  // 函数声明（hoisted）避免被上方 interestingFacts 的 useMemo 在初始化前调用触发 TDZ
  function getInterestingFacts() {
    return getInterestingFactsSvc(filteredBlocks, activeDays, monthlyData, weeklyData, hourlyData, totalBlocks, months, weekdays)
  }
  const interestingFacts = useMemo(
    () => getInterestingFacts(),
    [filteredBlocks, activeDays, monthlyData, weeklyData, hourlyData, totalBlocks]
  )

  return (
    <div
      className="hb-memoria-stats-container"
      style={{
        padding: isMobile ? '16px 12px 40px' : '56px 48px 64px',
        maxWidth: '1000px',
        margin: '0 auto',
        width: '100%',
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        boxSizing: 'border-box'
      }}
    >
      {/* HZ-27：头部原来是单行 flex，标题被年份按钮 + 导出按钮两头挤，中文无空格断点 → 逐字竖排。
          改法：允许换行；标题强制 nowrap 且不参与挤压；手机上把「年份切换」整组折到第二行，导出只留图标。 */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        rowGap: '10px',
        flexWrap: 'wrap',
        marginBottom: isMobile ? '18px' : '32px'
      }}>
        <span style={{ fontSize: isMobile ? '20px' : '24px', order: isMobile ? 1 : 0 }}>📊</span>
        <h1 style={{
          fontSize: isMobile ? '18px' : '20px',
          fontWeight: 700,
          color: 'var(--text-normal)',
          letterSpacing: '0.3px',
          margin: 0,
          whiteSpace: 'nowrap',
          flex: '0 0 auto',
          order: isMobile ? 2 : 0
        }}>
          {reportYear === 'all' ? '统计报告' : `${reportYear}年统计报告`}
        </h1>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          marginLeft: isMobile ? 0 : 'auto',
          order: isMobile ? 4 : 0,
          flex: isMobile ? '1 1 100%' : '0 0 auto',
          justifyContent: isMobile ? 'flex-start' : 'flex-start'
        }}>
          <button
            onClick={() => setReportYear('all')}
            style={{
              padding: '3px 8px',
              border: '1px solid var(--background-modifier-border)',
              background: reportYear === 'all' ? 'var(--interactive-accent)' : 'var(--background-primary)',
              color: reportYear === 'all' ? 'white' : 'var(--text-muted)',
              borderRadius: '999px',
              fontSize: '11px',
              cursor: 'pointer',
              transition: 'all 0.12s'
            }}
          >
            全部
          </button>
          <button
            onClick={() => setReportYear(typeof reportYear === 'number' ? reportYear - 1 : currentYear)}
            style={{
              width: '24px',
              height: '24px',
              padding: '0',
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-primary)',
              color: 'var(--text-muted)',
              borderRadius: '999px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.12s, color 0.12s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--background-modifier-hover)'
              e.currentTarget.style.color = 'var(--interactive-accent)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--background-primary)'
              e.currentTarget.style.color = 'var(--text-muted)'
            }}
          >
            ◀
          </button>
          <button
            style={{
              padding: '3px 12px',
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-primary)',
              color: 'var(--text-muted)',
              borderRadius: '999px',
              fontSize: '11px',
              cursor: 'pointer',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {reportYear === 'all' ? currentYear : reportYear}年
          </button>
          <button
            onClick={() => setReportYear(typeof reportYear === 'number' ? reportYear + 1 : currentYear)}
            style={{
              width: '24px',
              height: '24px',
              padding: '0',
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-primary)',
              color: 'var(--text-muted)',
              borderRadius: '999px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.12s, color 0.12s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--background-modifier-hover)'
              e.currentTarget.style.color = 'var(--interactive-accent)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--background-primary)'
              e.currentTarget.style.color = 'var(--text-muted)'
            }}
          >
            ▶
          </button>
        </div>
        <div style={{
          marginLeft: isMobile ? 'auto' : '8px',
          order: isMobile ? 3 : 0,
          flex: '0 0 auto'
        }}>
          <button
            onClick={handleExportCSV}
            title="导出 CSV"
            style={{
              padding: isMobile ? '5px 9px' : '6px 14px',
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-primary)',
              color: 'var(--text-muted)',
              borderRadius: '8px',
              fontSize: '12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'background 0.12s, color 0.12s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--background-modifier-hover)'
              e.currentTarget.style.color = 'var(--interactive-accent)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--background-primary)'
              e.currentTarget.style.color = 'var(--text-muted)'
            }}
          >
            <span>📥</span>
            {!isMobile && <span>导出 CSV</span>}
          </button>
        </div>
      </div>

      {/* 2026-10-15：原「各视图停留时长」卡（DwellCard）迁到「时光档案 · 时间 · 停留」——
          它的定位是「看插件使用情况」，与时光档案一致；同一份数据不在这里重复展示（SSOT）。 */}

      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)',
        gap: '12px',
        marginBottom: '28px'
      }}>
        <div className="hb-overview-stat-card">
          <div className="hb-overview-stat-value" style={{ background:'linear-gradient(135deg,var(--text-normal),color-mix(in srgb,var(--interactive-accent) 70%,var(--text-normal)))', WebkitBackgroundClip:'text', backgroundClip:'text', color:'transparent' }}>{totalBlocks}</div>
          <div className="hb-overview-stat-label">高亮块</div>
        </div>
        <div className="hb-overview-stat-card">
          <div className="hb-overview-stat-value" style={{ background:'linear-gradient(135deg,var(--text-normal),color-mix(in srgb,var(--interactive-accent) 70%,var(--text-normal)))', WebkitBackgroundClip:'text', backgroundClip:'text', color:'transparent' }}>{totalFiles}</div>
          <div className="hb-overview-stat-label">文件</div>
        </div>
        <div className="hb-overview-stat-card">
          <div className="hb-overview-stat-value" style={{ background:'linear-gradient(135deg,var(--text-normal),color-mix(in srgb,var(--interactive-accent) 70%,var(--text-normal)))', WebkitBackgroundClip:'text', backgroundClip:'text', color:'transparent' }}>{totalWords.toLocaleString()}</div>
          <div className="hb-overview-stat-label">总字数</div>
        </div>
        <div className="hb-overview-stat-card">
          <div className="hb-overview-stat-value" style={{ background:'linear-gradient(135deg,var(--text-normal),color-mix(in srgb,var(--interactive-accent) 70%,var(--text-normal)))', WebkitBackgroundClip:'text', backgroundClip:'text', color:'transparent' }}>{activeDays}</div>
          <div className="hb-overview-stat-label">活跃天数
          </div>
        </div>
        

      </div>

      <KnowledgeEarthquakeCard blocks={filteredBlocks} isMobile={isMobile} />
      <KnowledgeStrataCard blocks={filteredBlocks} isMobile={isMobile} />
      <KnowledgeTideCard blocks={filteredBlocks} isMobile={isMobile} />
      <PersonaCard blocks={blocks} persona={persona} isMobile={isMobile} />
      {typeof reportYear === 'number' && (
        <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
          人格画像基于全部 {blocks.length} 块计算（不随报告年份变化）；本页其余指标为 {reportYear} 年数据。
        </div>
      )}


      <HeatmapCard
        isMobile={isMobile}
        heatmapView={heatmapView}
        setHeatmapView={setHeatmapView}
        selectedYear={selectedYear}
        setSelectedYear={setSelectedYear}
        selectedMonth={selectedMonth}
        setSelectedMonth={setSelectedMonth}
        yearData={yearData}
        activityData={activityData}
        getHeatLevel={getHeatLevel}
        heatLevels={heatLevels}
        todayDateStr={todayDateStr}
        isThisYear={isThisYear}
        currentYear={currentYear}
        currentMonth={currentMonth}
        drillDate={drillDate}
        setDrillDate={setDrillDate}
        drillBlocks={drillBlocks}
        onNavigate={onNavigate}
        blocks={blocks}
      />
      <GrowthChart blocks={blocks} scope={reportYear} isMobile={isMobile} />
      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            📊 高亮块日报表
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <button
              onClick={() => {
                if (selectedMonth === 0) {
                  setSelectedYear(selectedYear - 1)
                  setSelectedMonth(11)
                } else {
                  setSelectedMonth(selectedMonth - 1)
                }
              }}
              style={{
                width: '24px',
                height: '24px',
                padding: '0',
                border: '1px solid var(--background-modifier-border)',
                background: 'var(--background-primary)',
                color: 'var(--text-muted)',
                borderRadius: '999px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background 0.12s, color 0.12s'
              }}
            >
              ◀
            </button>
            <button
              style={{
                padding: '3px 10px',
                border: '1px solid var(--background-modifier-border)',
                background: 'var(--background-primary)',
                color: 'var(--text-muted)',
                borderRadius: '999px',
                fontSize: '11px',
                cursor: 'pointer',
                fontVariantNumeric: 'tabular-nums'
              }}
            >
              {selectedYear}年{months[selectedMonth]}
            </button>
            <button
              onClick={() => {
                if (selectedMonth === 11) {
                  setSelectedYear(selectedYear + 1)
                  setSelectedMonth(0)
                } else {
                  setSelectedMonth(selectedMonth + 1)
                }
              }}
              style={{
                width: '24px',
                height: '24px',
                padding: '0',
                border: '1px solid var(--background-modifier-border)',
                background: 'var(--background-primary)',
                color: 'var(--text-muted)',
                borderRadius: '999px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background 0.12s, color 0.12s'
              }}
            >
              ▶
            </button>
          </div>
        </div>
        <div style={{ 
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px',
          overflow: 'hidden'
        }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--background-modifier-border)' }}>
            <div style={{ textAlign: 'center', fontSize: '16px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '8px' }}>
              日报表
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '32px', fontSize: '14px', color: 'var(--text-muted)' }}>
              <div>
                <span>日均块数量</span>
                <span style={{ marginLeft: '8px', color: 'var(--text-normal)', fontWeight: 600 }}>{dailyStats.avgBlocks}</span>
              </div>
              <div>
                <span>日均块字数</span>
                <span style={{ marginLeft: '8px', color: 'var(--text-normal)', fontWeight: 600 }}>{dailyStats.avgWords}</span>
              </div>
            </div>
          </div>
          
          <div style={{ padding: '16px' }}>
            <svg viewBox={`0 0 600 220`} style={{ width: '100%', height: isMobile ? '190px' : '220px', display: 'block' }}>
              <defs>
                <linearGradient id="countAreaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="var(--interactive-accent)" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="var(--interactive-accent)" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="wordsAreaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="var(--hb-chart-green)" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="var(--hb-chart-green)" stopOpacity="0" />
                </linearGradient>
              </defs>
              
              {(() => {
                const filteredDaily = dailyData.filter(item => {
                  const date = new Date(item.date)
                  return date.getFullYear() === selectedYear && date.getMonth() === selectedMonth
                })
                
                if (filteredDaily.length === 0) {
                  return (
                    <text x="300" y="90" textAnchor="middle" fontSize="14" fill="var(--text-faint)">
                      本月暂无数据
                    </text>
                  )
                }
                
                // HZ-29：原来画「累计值」且两条线各按自身峰值归一 → 两条几乎重合的斜线，既看不出每天节奏也读不出量级。
                // 改成：X 轴按日历日排布（缺日补 0，间距 = 真实日期）+ 当日新增双轴（左块数 / 右字数）+ 刻度数字 + 数据点。
                const byDate = new Map(filteredDaily.map(d => [d.date, d]))
                const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate()
                const series = Array.from({ length: daysInMonth }, (_, i) => {
                  const day = i + 1
                  const dateStr = formatDateString(new Date(selectedYear, selectedMonth, day))
                  const rec = byDate.get(dateStr)
                  return { day, count: rec ? rec.count : 0, words: rec ? rec.words : 0 }
                })
                const maxCount = Math.max(...series.map(s => s.count), 1)
                const maxWords = Math.max(...series.map(s => s.words), 1)
                const padL = 32
                const padR = 46
                const padT = 14
                const padB = 30
                const chartWidth = 600 - padL - padR
                const chartHeight = 220 - padT - padB
                const stepX = chartWidth / Math.max(series.length - 1, 1)
                const xAt = (i: number) => padL + i * stepX
                const yCount = (v: number) => padT + chartHeight - (v / maxCount) * chartHeight
                const yWords = (v: number) => padT + chartHeight - (v / maxWords) * chartHeight
                const countPoints = series.map((s, i) => `${xAt(i).toFixed(1)},${yCount(s.count).toFixed(1)}`).join(' ')
                const wordsPoints = series.map((s, i) => `${xAt(i).toFixed(1)},${yWords(s.words).toFixed(1)}`).join(' ')
                const monthBlocks = series.reduce((a, s) => a + s.count, 0)
                const monthWords = series.reduce((a, s) => a + s.words, 0)
                const labelEvery = series.length > 20 ? 5 : 2

                return (
                  <g>
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
                      <g key={ratio}>
                        <line
                          x1={padL}
                          y1={padT + chartHeight * (1 - ratio)}
                          x2={padL + chartWidth}
                          y2={padT + chartHeight * (1 - ratio)}
                          stroke="var(--background-modifier-border)"
                          strokeWidth="1"
                          strokeDasharray={ratio === 0 ? undefined : '3,4'}
                        />
                        <text
                          x={padL - 6}
                          y={padT + chartHeight * (1 - ratio) + 3}
                          textAnchor="end"
                          fontSize="9"
                          fill="var(--text-faint)"
                        >
                          {Math.round(maxCount * ratio)}
                        </text>
                        <text
                          x={padL + chartWidth + 6}
                          y={padT + chartHeight * (1 - ratio) + 3}
                          textAnchor="start"
                          fontSize="9"
                          fill="var(--hb-chart-green)"
                        >
                          {Math.round(maxWords * ratio)}
                        </text>
                      </g>
                    ))}

                    <polygon
                      points={`${padL},${padT + chartHeight} ${countPoints} ${padL + chartWidth},${padT + chartHeight}`}
                      fill="url(#countAreaGradient)"
                    />
                    <polyline
                      points={wordsPoints}
                      fill="none"
                      stroke="var(--hb-chart-green)"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={countPoints}
                      fill="none"
                      stroke="var(--interactive-accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {series.map((s, i) =>
                      s.words > 0 ? (
                        <circle key={`dw-${s.day}`} cx={xAt(i)} cy={yWords(s.words)} r={1.8} fill="var(--hb-chart-green)">
                          <title>{`${s.day} 日 · ${s.words} 字`}</title>
                        </circle>
                      ) : null
                    )}
                    {series.map((s, i) =>
                      s.count > 0 ? (
                        <circle key={`dc-${s.day}`} cx={xAt(i)} cy={yCount(s.count)} r={2.4} fill="var(--interactive-accent)">
                          <title>{`${s.day} 日 · ${s.count} 个高亮块`}</title>
                        </circle>
                      ) : null
                    )}

                    {series.map((s, i) =>
                      s.day === 1 || s.day === series.length || s.day % labelEvery === 0 ? (
                        <text
                          key={`dx-${s.day}`}
                          x={xAt(i)}
                          y={padT + chartHeight + 16}
                          textAnchor="middle"
                          fontSize="9.5"
                          fill="var(--text-faint)"
                        >
                          {s.day}
                        </text>
                      ) : null
                    )}

                    <g transform="translate(2, 8)">
                      <rect x="0" y="0" width="12" height="4" fill="var(--interactive-accent)" rx="2" />
                      <text x="17" y="4" fontSize="10.5" fill="var(--text-faint)">{`当日块数 ${monthBlocks}`}</text>
                      <rect x="0" y="14" width="12" height="4" fill="var(--hb-chart-green)" rx="2" />
                      <text x="17" y="18" fontSize="10.5" fill="var(--text-faint)">{`当日字数 ${monthWords}`}</text>
                    </g>
                  </g>
                )
              })()}
            </svg>
          </div>
          
          <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
            <div style={{ 
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              padding: '8px 16px',
              background: 'var(--background-secondary)',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-faint)'
            }}>
              <div>日期</div>
              <div style={{ textAlign: 'right' }}>块数</div>
              <div style={{ textAlign: 'right' }}>字数</div>
            </div>
            {(() => {
              const filteredDaily = dailyData
                .filter(d => {
                  const date = new Date(d.date)
                  return date.getFullYear() === selectedYear && date.getMonth() === selectedMonth
                })
                .sort((a, b) => b.date.localeCompare(a.date))
              
              return filteredDaily.length > 0 ? (
                filteredDaily.map((day, index) => (
                  <div 
                    key={day.date}
                    style={{ 
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 1fr',
                      padding: '8px 16px',
                      borderBottom: index < filteredDaily.length - 1 ? '1px solid var(--background-modifier-border)' : 'none',
                      fontSize: '14px',
                      color: 'var(--text-normal)'
                    }}
                  >
                    <div style={{ color: 'var(--text-muted)' }}>{day.date}</div>
                    <div style={{ textAlign: 'right', display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: '6px' }}>
                      <span style={{ fontWeight: 600, color: day.count > 0 ? 'var(--hb-chart-green)' : day.count < 0 ? 'var(--hb-chart-red)' : 'var(--text-muted)' }}>
                        {day.count > 0 ? `+${day.count}` : day.count < 0 ? `${day.count}` : day.count}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>({day.totalCount})</span>
                    </div>
                    <div style={{ textAlign: 'right', display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: '6px' }}>
                      <span style={{ fontWeight: 500, color: day.words > 0 ? 'var(--hb-chart-green)' : day.words < 0 ? 'var(--hb-chart-red)' : 'var(--text-muted)' }}>
                        {day.words > 0 ? `+${day.words}` : day.words < 0 ? `${day.words}` : day.words}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>({day.totalWords.toLocaleString()})</span>
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-faint)', fontSize: '14px' }}>
                  暂无数据
                </div>
              )
            })()}
          </div>
          <div style={{ 
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            padding: '10px 16px',
            background: 'var(--background-secondary)',
            fontSize: '14px',
            fontWeight: 600,
            color: 'var(--text-normal)'
          }}>
            <div style={{ color: 'var(--text-muted)' }}>汇总</div>
            <div style={{ textAlign: 'right', display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: '6px' }}>
              <span style={{ color: 'var(--hb-chart-green)' }}>+{dailyStats.totalBlocks}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>({dailyData.length > 0 ? dailyData[dailyData.length - 1].totalCount : 0})</span>
            </div>
            <div style={{ textAlign: 'right', display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: '6px' }}>
              <span style={{ color: 'var(--hb-chart-green)' }}>+{dailyStats.totalWords.toLocaleString()}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>({dailyData.length > 0 ? dailyData[dailyData.length - 1].totalWords.toLocaleString() : 0})</span>
            </div>
          </div>
        </div>
      </div>


      <div style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            📝 字数统计
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', border: '1px solid var(--background-modifier-border)', borderRadius: '999px', overflow: 'hidden' }}>
              <button
                onClick={() => setWordView('year')}
                style={{
                  padding: '3px 10px',
                  border: 'none',
                  background: wordView === 'year' ? 'var(--interactive-accent)' : 'var(--background-primary)',
                  color: wordView === 'year' ? 'white' : 'var(--text-muted)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  transition: 'all 0.12s'
                }}
              >
                年度
              </button>
              <button
                onClick={() => setWordView('week')}
                style={{
                  padding: '3px 10px',
                  border: 'none',
                  background: wordView === 'week' ? 'var(--interactive-accent)' : 'var(--background-primary)',
                  color: wordView === 'week' ? 'white' : 'var(--text-muted)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  transition: 'all 0.12s'
                }}
              >
                周度
              </button>
            </div>
            {wordView === 'year' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <button
                  onClick={() => setSelectedYear(Math.max(2020, selectedYear - 1))}
                  style={{
                    width: '24px',
                    height: '24px',
                    border: 'none',
                    background: 'var(--background-primary)',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                    cursor: 'pointer',
                    borderRadius: '4px',
                    transition: 'all 0.12s'
                  }}
                >
                  ◀
                </button>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', minWidth: '45px', textAlign: 'center' }}>
                  {selectedYear}年
                </span>
                <button
                  onClick={() => setSelectedYear(Math.min(2030, selectedYear + 1))}
                  style={{
                    width: '24px',
                    height: '24px',
                    border: 'none',
                    background: 'var(--background-primary)',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                    cursor: 'pointer',
                    borderRadius: '4px',
                    transition: 'all 0.12s'
                  }}
                >
                  ▶
                </button>
              </div>
            )}
            {wordView === 'week' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <button
                  onClick={() => setWeekOffset(weekOffset - 1)}
                  style={{
                    width: '24px',
                    height: '24px',
                    border: 'none',
                    background: 'var(--background-primary)',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                    cursor: 'pointer',
                    borderRadius: '4px',
                    transition: 'all 0.12s'
                  }}
                >
                  ◀
                </button>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', minWidth: '100px', textAlign: 'center' }}>
                  {getWeekLabel(weekOffset)}
                </span>
                <button
                  onClick={() => setWeekOffset(weekOffset + 1)}
                  style={{
                    width: '24px',
                    height: '24px',
                    border: 'none',
                    background: 'var(--background-primary)',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                    cursor: 'pointer',
                    borderRadius: '4px',
                    transition: 'all 0.12s'
                  }}
                >
                  ▶
                </button>
              </div>
            )}
          </div>
        </div>
        <div style={{ height: '200px', position: 'relative', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <svg viewBox="0 0 1200 200" preserveAspectRatio="none" style={{ width: isMobile ? '1200px' : '100%', height: '100%', minWidth: isMobile ? '1200px' : '100%' }}>
            <defs>
              <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--hb-chart-green)" />
                <stop offset="100%" stopColor="var(--hb-chart-blue)" />
              </linearGradient>
              <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--hb-chart-green)" stopOpacity="0.15" />
                <stop offset="100%" stopColor="var(--hb-chart-green)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {(() => {
              const data = wordView === 'year' ? monthlyWordData : weeklyWordData
              const labels = wordView === 'year' ? months : weekdays
              const width = 1200
              const height = 170
              const paddingLeft = 20
              const paddingRight = 20
              const chartWidth = width - paddingLeft - paddingRight
              
              if (data.length === 0 || maxWordCount === 0) {
                return (
                  <g>
                    <text x={width / 2} y={height / 2} textAnchor="middle" fontSize="14" fill="var(--text-faint)">
                      暂无数据
                    </text>
                  </g>
                )
              }
              
              const stepX = chartWidth / Math.max(data.length - 1, 1)
              const xOf = (i: number) => paddingLeft + i * stepX
              // 头部预留 46px（原 30px）：峰值标签原来正好顶到 viewBox 上沿，
              // 与左上角「9.5k 峰值」注释挤在一起（用户 2026-10-14：数字显示有瑕疵）。
              const HEADROOM = 46
              const yOf = (count: number) => height - (count / maxWordCount) * (height - HEADROOM)

              const points = data.map((count, index) => `${xOf(index)},${yOf(count)}`).join(' ')
              const areaPoints = `${paddingLeft},${height} ${points} ${paddingLeft + chartWidth},${height}`

              // 平均数线：只对有数据的时段取平均（零值时段会稀释均值、把线压到接近 0，
              // 反而没参考价值），右端放「平均 X」小标签。横贯全图的参考线，
              // 一眼看出"这个月比平常高还是低"（用户 2026-10-14 提议加）。
              const nonZero = data.filter(c => c > 0)
              const avg = nonZero.length > 0 ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length : 0
              const avgY = yOf(avg)
              const fmtNum = (c: number) => (c >= 1000 ? `${(c / 1000).toFixed(1)}k` : String(Math.round(c)))

              // 数字标签避让（2026-10-14）：原来每个非零点都画标签，密集/周度数据下
              // 相邻标签框会互相压。现在按重要度贪婪保留：末点与峰值必留，
              // 其余按数值降序，与已保留标签横向间距 < 48px 的放弃。
              const kept: Array<{ index: number; count: number; x: number; y: number }> = []
              const mustKeep = new Set<number>()
              let peakIdx = 0
              data.forEach((c, i) => { if (c > data[peakIdx]) peakIdx = i })
              if (data[peakIdx] > 0) mustKeep.add(peakIdx)
              if (data[data.length - 1] > 0) mustKeep.add(data.length - 1)
              for (const idx of [...mustKeep].sort((a, b) => a - b)) {
                kept.push({ index: idx, count: data[idx], x: xOf(idx), y: yOf(data[idx]) })
              }
              const rest = data
                .map((count, index) => ({ count, index }))
                .filter(c => c.count > 0 && !mustKeep.has(c.index))
                .sort((a, b) => b.count - a.count)
              for (const c of rest) {
                if (kept.every(k => Math.abs(k.x - xOf(c.index)) >= 48)) {
                  kept.push({ index: c.index, count: c.count, x: xOf(c.index), y: yOf(c.count) })
                }
              }

              return (
                <g>
                  <text x={paddingLeft} y={12} fontSize="10" fill="var(--text-faint)">
                    {maxWordCount >= 1000 ? `${(maxWordCount / 1000).toFixed(1)}k` : maxWordCount} 峰值
                  </text>
                  {/* 平均数参考线 */}
                  {avg > 0 && (
                    <>
                      <line
                        x1={paddingLeft} y1={avgY} x2={paddingLeft + chartWidth} y2={avgY}
                        stroke="var(--text-faint)" strokeWidth="1" strokeDasharray="6,4" opacity="0.75"
                      />
                      <text x={paddingLeft + chartWidth} y={avgY - 6} textAnchor="end" fontSize="10" fill="var(--text-faint)">
                        {`平均 ${fmtNum(avg)}`}
                      </text>
                    </>
                  )}
                  <polygon points={areaPoints} fill="url(#areaGradient)" />
                  <polyline
                    points={points}
                    fill="none"
                    stroke="url(#lineGradient)"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {data.map((count, index) => {
                    const x = xOf(index)
                    const y = yOf(count)
                    // 零值画空心小点：原来实心大点贴在基线上，和 X 轴标签糊成一团
                    if (count <= 0) {
                      return <circle key={index} cx={x} cy={y} r="3" fill="var(--background-primary)" stroke="var(--hb-chart-green)" strokeWidth="1.5" opacity="0.6" />
                    }
                    return <circle key={index} cx={x} cy={y} r="5" fill="var(--hb-chart-green)" stroke="var(--background-primary)" strokeWidth="2" />
                  })}
                  {kept.map((c) => (
                    <g key={`lbl-${c.index}`}>
                      <rect
                        x={c.x - 22}
                        y={Math.max(4, c.y - 32)}
                        width="44"
                        height="22"
                        rx="4"
                        fill="var(--background-primary)"
                        stroke="var(--background-modifier-border)"
                        strokeWidth="1"
                      />
                      {/* 文字衬底（halo）：折线穿过标签时数字仍然可读 */}
                      <text
                        x={c.x}
                        y={Math.max(18, c.y - 17)}
                        textAnchor="middle"
                        fontSize="11"
                        fill="var(--text-normal)"
                        fontWeight="700"
                        stroke="var(--background-primary)"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        {c.count > 1000 ? `${(c.count / 1000).toFixed(1)}k` : c.count}
                      </text>
                    </g>
                  ))}
                  {labels.map((label, index) => {
                    const x = xOf(index)
                    return (
                      <text key={label} x={x} y={195} textAnchor="middle" fontSize="11" fill="var(--text-faint)">
                        {label}
                      </text>
                    )
                  })}
                </g>
              )
            })()}
          </svg>
        </div>
      </div>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            📅 周度分布
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <button
              onClick={() => setWeekOffset(Math.max(-52, weekOffset - 1))}
              style={{
                width: '24px',
                height: '24px',
                border: 'none',
                background: 'var(--background-primary)',
                color: 'var(--text-muted)',
                fontSize: '14px',
                cursor: 'pointer',
                borderRadius: '4px',
                transition: 'all 0.12s'
              }}
            >
              ◀
            </button>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)', minWidth: '100px', textAlign: 'center' }}>
              {getWeekLabel(weekOffset)}
            </span>
            <button
              onClick={() => setWeekOffset(Math.min(52, weekOffset + 1))}
              style={{
                width: '24px',
                height: '24px',
                border: 'none',
                background: 'var(--background-primary)',
                color: 'var(--text-muted)',
                fontSize: '14px',
                cursor: 'pointer',
                borderRadius: '4px',
                transition: 'all 0.12s'
              }}
            >
              ▶
            </button>
          </div>
        </div>
        {/* HZ-28：柱状图 → 本周 / 上周双折线（同一「周一~周日」口径，指标仍是高亮块数量） */}
        {(() => {
          const W = 320
          const H = 148
          const padL = 26
          const padR = 10
          const padT = 14
          const padB = 20
          const cw = W - padL - padR
          const ch = H - padT - padB
          const yMax = maxWeekly
          const xAt = (i: number) => padL + (cw * i) / 6
          const yAt = (v: number) => padT + ch - (ch * Math.max(0, Math.min(v, yMax))) / yMax
          const toPoints = (series: number[]) =>
            series.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ')
          const ticks = [0, yMax / 2, yMax]
          const curTotal = weeklyData.reduce((a, b) => a + b, 0)
          const prevTotal = prevWeeklyData.reduce((a, b) => a + b, 0)
          return (
            <>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                style={{ width: '100%', height: isMobile ? '128px' : '148px', display: 'block' }}
                role="img"
                aria-label={`周度分布：本周 ${curTotal} 个高亮块，上周 ${prevTotal} 个`}
              >
                {ticks.map((t, i) => (
                  <g key={`wb-tick-${i}`}>
                    <line
                      x1={padL}
                      y1={yAt(t)}
                      x2={W - padR}
                      y2={yAt(t)}
                      stroke="var(--background-modifier-border)"
                      strokeWidth={1}
                      strokeDasharray={i === 0 ? undefined : '3 3'}
                    />
                    <text x={padL - 5} y={yAt(t) + 3} textAnchor="end" fontSize="9" fill="var(--text-faint)">
                      {Math.round(t)}
                    </text>
                  </g>
                ))}
                {prevTotal > 0 && (
                  <polyline
                    points={toPoints(prevWeeklyData)}
                    fill="none"
                    stroke="var(--text-faint)"
                    strokeWidth="1.6"
                    strokeDasharray="4 3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                <polyline
                  points={toPoints(weeklyData)}
                  fill="none"
                  stroke="var(--interactive-accent)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {prevTotal > 0 &&
                  prevWeeklyData.map((v, i) => (
                    <circle key={`wb-prev-${i}`} cx={xAt(i)} cy={yAt(v)} r={2} fill="var(--text-faint)" />
                  ))}
                {weeklyData.map((v, i) => (
                  <g key={`wb-cur-${i}`}>
                    <circle cx={xAt(i)} cy={yAt(v)} r={2.6} fill="var(--interactive-accent)" />
                    {v > 0 && (
                      <text x={xAt(i)} y={yAt(v) - 6} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                        {v}
                      </text>
                    )}
                  </g>
                ))}
                {weekdays.map((label, i) => (
                  <text key={`wb-x-${label}`} x={xAt(i)} y={H - 6} textAnchor="middle" fontSize="9.5" fill="var(--text-faint)">
                    {label}
                  </text>
                ))}
              </svg>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap',
                  marginTop: '2px',
                  fontSize: '11px',
                  color: 'var(--text-faint)'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '12px', height: '2px', background: 'var(--interactive-accent)', borderRadius: '2px' }} />
                  本周 {curTotal} 块
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '12px', borderTop: '2px dashed var(--text-faint)' }} />
                  上周 {prevTotal} 块
                </span>
              </div>
            </>
          )
        })()}
      </div>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '8px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            🌙 时段分布
          </h3>
        </div>
        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ display: 'flex', alignItems: 'stretch', gap: '4px', height: '120px', padding: '0 2px', minWidth: isMobile ? '540px' : 'auto' }}>
          {hourlyData.map((count, index) => {
            const height = count > 0 ? Math.max((count / maxHourly) * 100, 2) : 0
            const isMax = count === maxHourly && count > 0
            return (
              <div key={index} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', height: '100%' }}>
                <div style={{ height: '12px', fontSize: '10px', color: 'var(--text-faint)', fontVariantNumeric: 'tabular-nums' }}>
                  {count > 0 && count}
                </div>
                <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', minHeight: '1px' }}>
                  <div
                    style={{
                      width: '100%',
                      background: count > 0
                        ? 'linear-gradient(180deg, var(--interactive-accent), color-mix(in srgb, var(--interactive-accent) 60%, transparent))'
                        : 'var(--background-modifier-border)',
                      opacity: count > 0 ? (isMax ? 1 : 0.85) : 0.5,
                      borderRadius: '2px 2px 0 0',
                      minHeight: '2px',
                      height: `${height}%`
                    }}
                    title={`${count} 个高亮块`}
                  />
                </div>
                <span style={{ fontSize: '9px', color: 'var(--text-faint)' }}>{index}:00</span>
              </div>
            )
          })}
        </div>
        </div>
      </div>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '8px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            📋 复制次数分布
          </h3>
        </div>
        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px', height: '130px', padding: '0 2px', minWidth: isMobile ? '360px' : 'auto' }}>
          {Object.entries(copyDistribution).map(([range, count]) => {
            const height = count > 0 ? Math.max((count / maxCopyCount) * 100, 2) : 0
            const colors = ['var(--hb-chart-gray-light)', 'var(--hb-chart-indigo)', 'var(--hb-chart-violet)', 'var(--hb-chart-purple)', 'var(--hb-chart-fuchsia)']
            const colorIndex = Object.keys(copyDistribution).indexOf(range)
            const isMax = count === maxCopyCount && count > 0
            return (
              <div key={range} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', height: '100%' }}>
                <div style={{ height: '12px', fontSize: '11px', color: 'var(--text-faint)', fontVariantNumeric: 'tabular-nums' }}>
                  {count > 0 && count}
                </div>
                <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', minHeight: '1px' }}>
                  <div
                    style={{
                      width: '100%',
                      background: count > 0
                        ? `linear-gradient(180deg, ${colors[colorIndex]}, color-mix(in srgb, ${colors[colorIndex]} 60%, transparent))`
                        : 'var(--background-modifier-border)',
                      opacity: count > 0 ? (isMax ? 1 : 0.85) : 0.5,
                      borderRadius: '3px 3px 0 0',
                      minHeight: '2px',
                      height: `${height}%`
                    }}
                    title={`${count} 个`}
                  />
                </div>
                <span style={{ fontSize: '10px', color: 'var(--text-faint)' }}>{range}</span>
              </div>
            )
          })}
        </div>
        </div>
      </div>

      {topLevelTags.length > 0 && (
        <div style={{ marginBottom: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <h3 style={{ 
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--text-muted)',
              letterSpacing: '0.3px',
              margin: 0
            }}>
              🏷️ 标签占比饼图
            </h3>
            {selectedTag && (
              <button
                onClick={() => {
                  const parts = selectedTag.split('/')
                  if (parts.length > 1) {
                    setSelectedTag(parts.slice(0, -1).join('/'))
                  } else {
                    setSelectedTag(null)
                  }
                }}
                style={{
                  padding: '3px 10px',
                  border: '1px solid var(--background-modifier-border)',
                  background: 'var(--background-primary)',
                  color: 'var(--text-muted)',
                  borderRadius: '6px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  transition: 'all 0.12s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--background-modifier-hover)'
                  e.currentTarget.style.color = 'var(--interactive-accent)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--background-primary)'
                  e.currentTarget.style.color = 'var(--text-muted)'
                }}
              >
                ← 返回上级
              </button>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '16px', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ width: isMobile ? '260px' : '280px', height: isMobile ? '260px' : '280px', position: 'relative' }}>
                            <svg viewBox="0 0 160 160" style={{ width: '100%', height: '100%' }}>
                {(() => {
                  const CX = 80, CY = 80
                  const INNER_RIN = 26, INNER_ROUT = 46
                  const OUTER_RIN = 54, OUTER_ROUT = 74
                  const MAX_INNER = 10

                  const allInner = getTagsAtPath(selectedTag)
                  const innerTotal = allInner.reduce((sum, t) => sum + t[1].count, 0) || 1
                  const displayInner = allInner.slice(0, MAX_INNER)
                  const otherCount = allInner.slice(MAX_INNER).reduce((sum, [, n]) => sum + n.count, 0)

                  const segs: React.ReactNode[] = []
                  let cursor = 0

                  displayInner.forEach(([tag, node], i) => {
                    const count = node.count
                    const ang = (count / innerTotal) * 360
                    const a0 = cursor
                    const a1 = cursor + ang
                    const fullPath = getFullTagPath(selectedTag, tag)
                    const hasChildren = Object.keys(node.children || {}).length > 0

                    // 内环：一级（当前选中层的直接子标签）
                    segs.push(
                      <path
                        key={`inner-${fullPath}`}
                        d={ringSectorPath(CX, CY, INNER_RIN, INNER_ROUT, a0, a1)}
                        fill={innerRingColor(i)}
                        stroke="var(--background-primary)"
                        strokeWidth={1.3}
                        style={{ cursor: hasChildren ? 'pointer' : 'default', transition: 'opacity 0.15s' }}
                        onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.82' }}
                        onMouseLeave={(e) => { e.currentTarget.style.opacity = '1' }}
                        onClick={() => hasChildren && setSelectedTag(fullPath)}
                      >
                        {/* SVG 元素没有 title 属性，原生 tooltip 要写成 <title> 子元素 */}
                        <title>{`${fullPath} · ${count} 块${hasChildren ? '（含子标签，见外环）' : ''}`}</title>
                      </path>
                    )

                    // 外环：仅在该父标签角度范围内、按其子标签块数细分；无子级则此处留空
                    if (hasChildren) {
                      const childEntries = Object.entries(node.children).sort((a, b) => b[1].count - a[1].count)
                      let cc = a0
                      childEntries.forEach(([cTag, cNode], k) => {
                        const cAng = (cNode.count / count) * ang
                        const ca0 = cc
                        const ca1 = cc + cAng
                        const cPath = getFullTagPath(fullPath, cTag)
                        segs.push(
                          <path
                            key={`outer-${cPath}`}
                            d={ringSectorPath(CX, CY, OUTER_RIN, OUTER_ROUT, ca0, ca1)}
                            fill={outerRingColor(i, k, childEntries.length)}
                            stroke="var(--background-primary)"
                            strokeWidth={1.3}
                            style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
                            onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.82' }}
                            onMouseLeave={(e) => { e.currentTarget.style.opacity = '1' }}
                            onClick={() => {
                              const hasGrand = Object.keys(cNode.children || {}).length > 0
                              hasGrand && setSelectedTag(cPath)
                            }}
                          >
                            <title>{`${cPath} · ${cNode.count} 块`}</title>
                          </path>
                        )
                        cc = ca1
                      })
                    }

                    cursor = a1
                  })

                  // 「其他」归并切片（仅内环，无子级）
                  if (otherCount > 0) {
                    const ang = (otherCount / innerTotal) * 360
                    const a0 = cursor
                    const a1 = cursor + ang
                    segs.push(
                      <path
                        key="inner-__other__"
                        d={ringSectorPath(CX, CY, INNER_RIN, INNER_ROUT, a0, a1)}
                        fill={innerRingColor(displayInner.length)}
                        stroke="var(--background-primary)"
                        strokeWidth={1.3}
                        style={{ cursor: 'default' }}
                      >
                        <title>{`其他 · ${otherCount} 块`}</title>
                      </path>
                    )
                  }

                  return segs
                })()}
                <circle cx="80" cy="80" r="24" fill="var(--background-primary)" />
                <text x="80" y="74" textAnchor="middle" fontSize="11" fill="var(--text-muted)">
                  标签占比
                </text>
                <text x="80" y="92" textAnchor="middle" fontSize="18" fontWeight={600} fill="var(--text-normal)">
                  {getTagsAtPath(selectedTag).length}
                </text>
              </svg>
            </div>
          {/* 紧凑小方块图例（常见色块样式，电脑端/移动端通用，自动换行） */}
          <div style={{ width: '100%', maxWidth: '560px', marginTop: '2px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px', lineHeight: 1.5 }}>
              说明：下方色块颜色与饼图各扇区一一对应，代表对应标签的高亮块占比；点击带「→」的标签可下钻查看子标签。
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px' }}>
              {secondaryLegendData.items.map((item) => {
                const percentage = secondaryLegendData.total > 0 ? ((item.node.count / secondaryLegendData.total) * 100).toFixed(1) : '0'
                return (
                  <div
                    key={item.path}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: item.hasChildren ? 'pointer' : 'default' }}
                    onClick={() => item.hasChildren && item.path !== '其他' && setSelectedTag(item.path)}
                    title={`${item.path} · ${item.node.count} 块（${percentage}%）${item.hasChildren ? ' · 点击下钻' : ''}`}
                  >
                    <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: item.color, flexShrink: 0 }} />
                    <span style={{ fontSize: '12px', color: 'var(--text-normal)' }}>{item.path}</span>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{item.node.count} 块 · {percentage}%</span>
                  </div>
                )
              })}
              {secondaryLegendData.items.length === 0 && (
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>暂无标签</span>
              )}
            </div>
          </div>
          {/* 详细横条图例（位于饼图底部，全宽；默认折叠，避免标签过多时占据过长区域） */}
          <div style={{ width: '100%', maxWidth: '560px' }}>
            <button type="button" onClick={() => setTagLegendOpen(o => !o)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '8px 10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '12px' }}>
              <span>📊 详细标签列表（含字数 / 占比）</span>
              <span style={{ transform: tagLegendOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>▾</span>
            </button>
            {tagLegendOpen && (
            <div style={{ 
              width: '100%',
              maxWidth: '560px',
              display: 'flex', 
              flexDirection: 'column', 
              gap: '6px',
              padding: '6px 0 0',
              marginTop: '6px'
            }}>
            {(() => {
              const currentTags = getTagsAtPath(selectedTag)
              const total = currentTags.reduce((sum, t) => sum + t[1].count, 0)
              const otherCount = currentTags.slice(10).reduce((sum, [, n]) => sum + n.count, 0)
              const parents = currentTags.slice(0, 10)
              return (
                <>
                  {parents.map(([tag, node], index) => {
                const hasChildren = Object.keys(node.children || {}).length > 0
                const fullPath = getFullTagPath(selectedTag, tag)
                const percentage = total > 0 ? ((node.count / total) * 100).toFixed(1) : '0'
                const childEntries = Object.entries(node.children || {})
                  .sort((a, b) => b[1].count - a[1].count)
                return (
                  <React.Fragment key={fullPath}>
                    <div
                      key={fullPath}
                      style={{
                        padding: '8px',
                        background: 'var(--background-primary)',
                        borderRadius: '8px',
                        cursor: hasChildren ? 'pointer' : 'default'
                      }}
                      onClick={() => hasChildren && setSelectedTag(fullPath)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div
                            style={{
                              width: '24px',
                              height: '24px',
                              borderRadius: '50%',
                              background: innerRingColor(index),
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '11px',
                              fontWeight: 600,
                              color: 'white'
                            }}
                          >
                            {fullPath.charAt(0)}
                          </div>
                          <span style={{ fontSize: '14px', color: 'var(--text-normal)', fontWeight: 500 }}>
                            {fullPath}
                          </span>
                          {hasChildren && <span style={{ fontSize: '12px', color: 'var(--text-faint)' }}>→</span>}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-normal)' }}>
                            {node.count} 块
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            {displayedTagWordCounts[fullPath] ?? 0} 字
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ flex: 1, height: '4px', background: 'var(--background-modifier-border)', borderRadius: '2px', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${percentage}%`,
                              background: innerRingColor(index),
                              borderRadius: '2px'
                            }}
                          />
                        </div>
                        <span style={{ fontSize: '12px', color: innerRingColor(index), fontVariantNumeric: 'tabular-nums' }}>
                          {percentage}%
                        </span>
                      </div>
                    </div>
                    {childEntries.map(([cTag, cNode], k) => {
                      const cPath = getFullTagPath(fullPath, cTag)
                      const cPct = total > 0 ? ((cNode.count / total) * 100).toFixed(1) : '0'
                      const cHasChildren = Object.keys(cNode.children || {}).length > 0
                      return (
                        <div
                          key={cPath}
                          style={{
                            padding: '6px 8px 6px 36px',
                            marginLeft: '8px',
                            background: 'var(--background-secondary)',
                            borderRadius: '6px',
                            cursor: cHasChildren ? 'pointer' : 'default',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between'
                          }}
                          onClick={() => cHasChildren && setSelectedTag(cPath)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{ width: '10px', height: '10px', borderRadius: '3px', background: outerRingColor(index, k, childEntries.length) }} />
                            <span style={{ fontSize: '13px', color: 'var(--text-normal)' }}>{cPath}</span>
                            {cHasChildren && <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>→</span>}
                          </div>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            {cPct}%
                          </span>
                        </div>
                      )
                    })}
                  </React.Fragment>
                )
              })
              }
              {otherCount > 0 && (
                <div
                  key="__other__"
                  style={{
                    padding: '8px',
                    background: 'var(--background-primary)',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: innerRingColor(Math.min(10, currentTags.length)), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 600, color: 'white' }}>…</div>
                    <span style={{ fontSize: '14px', color: 'var(--text-normal)', fontWeight: 500 }}>其他</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-normal)' }}>{otherCount} 块</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{((otherCount / total) * 100).toFixed(1)}%</div>
                  </div>
                </div>
              )}
            </>)
            })()}
            </div>
            )}
          </div>
          </div>
        </div>
      )}

      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '8px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            📦 主题矩形树图
          </h3>
        </div>
        <div style={{ 
          height: '200px',
          width: '100%',
          position: 'relative',
          background: 'var(--background-primary)',
          borderRadius: '10px',
          overflow: 'hidden'
        }}>
          {(() => {
            const total = themeStats.reduce((s, t) => s + t.count, 0) || 1
            const getThemeColor = (themeName: string): string =>
              themeStats.find(t => t.theme === themeName)?.color || 'var(--hb-chart-gray)'
            
            if (themeStats.length === 0) {
              return (
                <div style={{ 
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-faint)',
                  fontSize: '12px'
                }}>
                  暂无主题数据
                </div>
              )
            }
            
            interface Rect {
              x: number
              y: number
              w: number
              h: number
              theme: string
              count: number
              color: string
            }
            
            const sortedThemes: [string, number][] = themeStats.slice(0, 8).map(t => [t.theme, t.count])
            
            const treemapLayout = (items: [string, number][], x: number, y: number, w: number, h: number): Rect[] => {
              if (items.length === 0) return []
              if (items.length === 1) {
                return [{
                  x, y, w, h,
                  theme: items[0][0],
                  count: items[0][1],
                  color: getThemeColor(items[0][0])
                }]
              }
              
              const total = items.reduce((sum, t) => sum + t[1], 0)
              const totalArea = w * h
              const avgArea = totalArea / items.length
              
              const shouldSplitVertical = w > h
              
              let cumulative = 0
              const splitIndex = items.findIndex((_, i) => {
                cumulative += items[i][1]
                return cumulative / total >= 0.5
              })
              
              if (splitIndex === -1) return []
              
              const leftItems = items.slice(0, splitIndex + 1)
              const rightItems = items.slice(splitIndex + 1)
              const leftTotal = leftItems.reduce((sum, t) => sum + t[1], 0)
              const rightTotal = rightItems.reduce((sum, t) => sum + t[1], 0)
              
              if (shouldSplitVertical) {
                const leftWidth = (leftTotal / total) * w
                return [
                  ...treemapLayout(leftItems, x, y, leftWidth, h),
                  ...treemapLayout(rightItems, x + leftWidth, y, w - leftWidth, h)
                ]
              } else {
                const topHeight = (leftTotal / total) * h
                return [
                  ...treemapLayout(leftItems, x, y, w, topHeight),
                  ...treemapLayout(rightItems, x, y + topHeight, w, h - topHeight)
                ]
              }
            }
            
            const rects = treemapLayout(sortedThemes, 0, 0, 100, 100)
            
            return rects.map((rect) => {
              const percentage = Math.round((rect.count / total) * 100)
              const fontSize = Math.max(8, Math.min(14, Math.sqrt(rect.w * rect.h) * 0.6))
              
              return (
              <div
                key={rect.theme}
                onClick={() => setSelectedTheme(rect.theme)}
                style={{
                    position: 'absolute',
                    left: `${rect.x}%`,
                    top: `${rect.y}%`,
                    width: `${rect.w}%`,
                    height: `${rect.h}%`,
                    background: rect.color,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'opacity 0.2s',
                    minWidth: '50px',
                    minHeight: '50px',
                    boxSizing: 'border-box',
                    border: '1px solid rgba(255,255,255,0.1)'
                  }}
                  onMouseEnter={(e) => { 
                    e.currentTarget.style.opacity = '0.9'
                  }}
                  onMouseLeave={(e) => { 
                    e.currentTarget.style.opacity = '1'
                  }}
                  title={`${rect.theme}: ${rect.count} 个 (${percentage}%)`}
                >
                  <span style={{ 
                    fontSize: `${fontSize}px`, 
                    color: 'rgba(255,255,255,0.9)',
                    textAlign: 'center', 
                    padding: '0 4px', 
                    wordBreak: 'break-word',
                    maxWidth: '90%',
                    fontWeight: 700
                  }}>
                    {rect.theme}
                  </span>
                  <span style={{ 
                    fontSize: `${fontSize - 2}px`, 
                    color: 'rgba(255,255,255,0.7)', 
                    marginTop: '2px' 
                  }}>
                    {percentage}%
                  </span>
                </div>
              )
            })
          })()}
          {selectedTheme && (
            <button type="button" onClick={() => setSelectedTheme(null)} style={{ position: 'absolute', top: 6, left: 6, zIndex: 2, padding: '2px 8px', fontSize: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.4)', background: 'rgba(0,0,0,0.35)', color: 'white', cursor: 'pointer' }}>
              ← 返回全部主题
            </button>
          )}
        </div>
        {selectedTheme ? (() => {
          const themeBlocks = filteredBlocks.filter(b => b.theme === selectedTheme)
          const themeCount = themeBlocks.length
          const themeWords = themeBlocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0)
          const themePercent = totalBlocks > 0 ? (themeCount / totalBlocks) * 100 : 0
          // 近6月
          const monthMap = new Map<string, number>()
          const now = new Date()
          for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
            monthMap.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, 0)
          }
          themeBlocks.forEach(b => {
            const d = new Date(b.createdAt)
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
            if (monthMap.has(key)) monthMap.set(key, (monthMap.get(key) || 0) + 1)
          })
          const months = Array.from(monthMap.entries())
          const maxMonth = Math.max(1, ...months.map(([, c]) => c))
          // 主题内 TOP 标签
          const tagCounts: Record<string, number> = {}
          themeBlocks.forEach(b => (b.tags || []).forEach(t => { const k = t.split('/')[0]; tagCounts[k] = (tagCounts[k] || 0) + 1 }))
          const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 5)
          return (
            <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-normal)' }}>🔍 主题下钻：{selectedTheme}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{themeCount} 块 / {themeWords} 字 / {themePercent.toFixed(1)}%</div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>近 6 个月新增趋势</div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 60, marginBottom: 12 }}>
                {months.map(([m, c]) => {
                  const h = Math.max(4, (c / maxMonth) * 50)
                  return (
                    <div key={m} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <div style={{ width: '100%', height: h, borderRadius: 3, background: c === 0 ? 'rgba(128,128,128,0.15)' : 'var(--interactive-accent)', minWidth: 16 }} />
                      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{m.slice(5)}</span>
                      <span style={{ fontSize: 10, color: 'var(--text-normal)', fontWeight: 600 }}>{c}</span>
                    </div>
                  )
                })}
              </div>
              {topTags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>常用标签：</span>
                  {topTags.map(([t, c]) => (
                    <span key={t} style={{ fontSize: 10, padding: '2px 8px', borderRadius: 10, background: 'var(--background-modifier-border)', color: 'var(--text-normal)' }}>#{t} {c}</span>
                  ))}
                </div>
              )}
            </div>
          )
        })() : (
          <div style={{ marginTop: 12, padding: '12px 12px', borderRadius: 10, background: 'var(--background-secondary)', border: '1px dashed var(--background-modifier-border)', color: 'var(--text-muted)', fontSize: 12, textAlign: 'center' }}>
            点击上方主题块，可下钻查看近 6 个月趋势与常用标签
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={() => setThemeLegendOpen(o => !o)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12, padding: isMobile ? '8px 2px' : '8px 0' }}>
            <span>📊 主题详情（含字数 / 占比）</span>
            <span style={{ transform: themeLegendOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>▾</span>
          </button>
          {themeLegendOpen && (
            <div style={{ marginTop: 4 }}>
              {selectedTheme && (
                <div onClick={() => setSelectedTheme(null)} style={{ cursor: 'pointer', fontSize: '11px', color: 'var(--interactive-accent)', padding: '4px 0', marginBottom: 4 }}>← 返回全部主题</div>
              )}
              {themeStats.map(t => {
                const active = selectedTheme === t.theme
                return (
                  <div key={t.theme} onClick={() => setSelectedTheme(t.theme)} style={{ cursor: 'pointer', padding: '6px 0', borderTop: '1px solid var(--background-modifier-border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: t.color, display: 'inline-block', flexShrink: 0 }} />
                        <span style={{ fontSize: '12px', fontWeight: active ? 700 : 500, color: 'var(--text-normal)' }}>{t.theme}</span>
                      </span>
                      <span style={{ display: 'flex', gap: 8, fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                        <span>{t.count} 块</span>
                        <span>{t.words} 字</span>
                        <span style={{ color: 'var(--interactive-accent)', minWidth: 44, textAlign: 'right' }}>{t.percent.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div style={{ height: 4, marginTop: 4, borderRadius: 2, background: 'var(--background-modifier-border)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${Math.min(100, t.percent)}%`, background: t.color }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <LifecycleAnalysis 
        blocks={filteredBlocks} 
        themes={themes}
        isMobile={isMobile}
      />

      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ 
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--text-muted)',
              letterSpacing: '0.3px',
              margin: 0
            }}>
              🌤️ 知识气候报告
            </h3>
            <p style={{ fontSize: '12px', color: 'var(--text-faint)', margin: '4px 0 0 0', lineHeight: '1.5' }}>
              用天气隐喻展示知识生态状态：温度反映月度产出，湿度反映内容密度，气压反映标签网络，风暴反映极端事件。
            </p>
          </div>
          <button
            onClick={generateClimateReport}
            style={{
              padding: '6px 12px',
              fontSize: '12px',
              borderRadius: '6px',
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-secondary)',
              color: 'var(--text-normal)',
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            📄 生成报告
          </button>
        </div>
        <div style={{ 
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px',
          padding: '16px'
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px', marginBottom: '16px' }}>
            <div style={{ textAlign: 'center', padding: '12px 8px', background: 'rgba(245, 158, 11, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '24px', marginBottom: '6px' }}>🌡️</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--hb-chart-amber)', fontVariantNumeric: 'tabular-nums' }}>
                {climateData.temperature}°C
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>知识温度</div>
              <div style={{ fontSize: '10px', color: verdictColor(climateData.tempVerdict), fontWeight: 600, marginTop: '2px' }}>
                {climateData.tempTrend === 'rising' ? '↑ ' : climateData.tempTrend === 'falling' ? '↓ ' : ''}{climateData.tempVerdict}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-faint)', marginTop: '2px' }}>
                本月新增 {climateData.thisMonthCount} 块
              </div>
            </div>
            <div style={{ textAlign: 'center', padding: '12px 8px', background: 'rgba(59, 130, 246, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '24px', marginBottom: '6px' }}>💧</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--hb-chart-blue)', fontVariantNumeric: 'tabular-nums' }}>
                {climateData.humidity}%
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>知识湿度</div>
              <div style={{ fontSize: '10px', color: verdictColor(climateData.humidityVerdict), fontWeight: 600, marginTop: '2px' }}>
                {climateData.humidityVerdict}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-faint)', marginTop: '2px' }}>
                块均 {climateData.avgWordsPerBlock} 字
              </div>
            </div>
            <div style={{ textAlign: 'center', padding: '12px 8px', background: 'rgba(16, 185, 129, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '24px', marginBottom: '6px' }}>🌬️</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--hb-chart-green)', fontVariantNumeric: 'tabular-nums' }}>
                {climateData.pressure}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>知识气压</div>
              <div style={{ fontSize: '10px', color: verdictColor(climateData.pressureVerdict), fontWeight: 600, marginTop: '2px' }}>
                {climateData.pressureVerdict}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-faint)', marginTop: '2px' }}>
                唯一 {climateData.uniqueTags} 标签
              </div>
            </div>
            <div style={{ textAlign: 'center', padding: '12px 8px', background: 'rgba(239, 68, 68, 0.08)', borderRadius: '8px' }}>
              <div style={{ fontSize: '24px', marginBottom: '6px' }}>{climateData.stormIcon}</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--hb-chart-red)', fontVariantNumeric: 'tabular-nums' }}>
                {climateData.stormLevel}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>极端事件</div>
              <div style={{ fontSize: '10px', color: 'var(--text-faint)', marginTop: '2px' }}>
                单日最多 {climateData.maxDaily} 块
              </div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', paddingTop: '16px', borderTop: '1px solid var(--background-modifier-border)' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                <span style={{ fontSize: '14px' }}>🔥</span>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)' }}>本月活跃主题</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {climateData.topThemes.length > 0 ? (
                  climateData.topThemes.slice(0, 4).map((theme, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                      <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, marginRight: '8px' }}>
                        {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`} {theme.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 500, flexShrink: 0 }}>{theme.count} 块</span>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: '12px', color: 'var(--text-faint)' }}>暂无主题数据</div>
                )}
              </div>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                <span style={{ fontSize: '14px' }}>📅</span>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)' }}>连续写作记录</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>最长连续天数</span>
                  <span style={{ color: 'var(--hb-chart-violet)', fontWeight: 600 }}>🏆 {climateData.maxStreak} 天</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>本月新增</span>
                  <span style={{ color: 'var(--hb-chart-green)', fontWeight: 600 }}>📈 {climateData.thisMonthCount} 块</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>上月对比</span>
                  <span style={{ color: climateData.tempTrend === 'rising' ? 'var(--hb-chart-green)' : climateData.tempTrend === 'falling' ? 'var(--hb-chart-red)' : 'var(--text-faint)', fontWeight: 600 }}>
                    {climateData.tempTrend === 'rising' ? '↑' : climateData.tempTrend === 'falling' ? '↓' : '→'} {climateData.lastMonthCount} 块
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--background-modifier-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <span style={{ fontSize: '14px' }}>📆</span>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)' }}>未来 7 日活跃度预报</span>
              <span style={{ fontSize: '11px', color: 'var(--text-faint)' }} title="取每个未来日期对应星期几的历史日均新增块数作为预估">取近几周同星期几的日均新增估算</span>
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>
              {climateData.forecast.map((day, index) => (
                <div 
                  key={index}
                  style={{ 
                    flex: 1, 
                    textAlign: 'center', 
                    padding: '8px 4px',
                    background: day.active ? 'rgba(16, 185, 129, 0.1)' : 'var(--background-secondary)',
                    borderRadius: '6px'
                  }}
                >
                  <div style={{ fontSize: '16px', marginBottom: '2px' }} title={`预估计日均新增约 ${day.predicted} 块`}>{day.icon}</div>
                  <div style={{ fontSize: '10px', color: 'var(--text-normal)', fontWeight: 500 }}>{day.label}</div>
                  <div style={{ fontSize: '9px', color: 'var(--text-faint)' }}>≈{day.predicted}块/日</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ marginBottom: '12px' }}>
          <h3 style={{ 
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.3px',
            margin: 0
          }}>
            💡 有趣的发现
          </h3>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {interestingFacts.map((fact, index) => (
            <div
              key={index}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '12px',
                padding: '10px 14px',
                background: 'var(--background-primary)',
                border: '1px solid var(--background-modifier-border)',
                borderRadius: '8px',
                fontSize: '14px',
                color: 'var(--text-normal)',
                lineHeight: '1.55',
                borderLeft: '3px solid color-mix(in srgb, var(--interactive-accent) 60%, transparent)'
              }}
            >
              <span style={{ fontSize: '16px', lineHeight: '1.5' }}>{fact.icon}</span>
              <span>{fact.text}</span>
            </div>
          ))}
        </div>
      </div>


    </div>
  )
}