import { HighlightBlock } from '../types'
import { countCharacters } from './helpers'

// 知识地层剖面图：把"积累"与"变化"用堆叠柱 + 字数折线讲成一个故事。
// 数据全部基于当前存活 blocks（硬删除后已不存在），故"存量"= 至今保留的块。

export type GrowthGranularity = 'month' | 'xun' | 'day' // 月 / 旬 / 日

export interface GrowthMonth {
  year: number
  monthIndex: number // 0-11
  xun?: number // 仅旬粒度：1=第1旬(1-10) 2=第2旬(11-20) 3=第3旬(21-30) 4=第4旬(仅31天月=31)。一旬正常10天，每月最后一旬吸收剩余天数（2月8-9天、31天月第4旬仅1天）
  xunStartDay?: number
  xunEndDay?: number
  day?: number // 仅日粒度：该月第几天（1-31）
  label: string // 例："1月" / "3月上旬" / "7/19"
  added: number // 该时段新增块数（createdAt 落在该时段）
  carryover: number // 存量（createdAt 早于该时段起点的存活块累计）
  total: number // carryover + added（柱总高度）
  words: number // 截止该时段末，所有存活块的累计字数（折线右轴）
}

export type GrowthScope = number | 'all'

type PeriodKey = { year: number; monthIndex: number; xun: number | null; day?: number }

// 生成连续月份序列（含跨年），用于地层叙事；空月也保留，让存量底座连续。
export function generateContinuousMonths(
  startYear: number,
  startMonth: number, // 0-11
  endYear: number,
  endMonth: number // 0-11
): { year: number; monthIndex: number }[] {
  const result: { year: number; monthIndex: number }[] = []
  let y = startYear
  let m = startMonth
  while (y < endYear || (y === endYear && m <= endMonth)) {
    result.push({ year: y, monthIndex: m })
    m++
    if (m > 11) {
      m = 0
      y++
    }
    if (y > endYear) break
  }
  return result
}

// 时段起点/终点（毫秒）。旬：第1旬=1日、第2旬=11日、第3旬=21日、第4旬=31日（仅31天月）；
// 每旬正常10天，但每月最后一旬吸收剩余天数（2月=8/9天，31天月第4旬=1天）。
function periodBounds(
  year: number,
  monthIndex: number,
  xun: number
): { start: number; end: number } {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const startDay = (xun - 1) * 10 + 1
  const endDay = Math.min(startDay + 9, daysInMonth)
  const start = new Date(year, monthIndex, startDay).getTime()
  const end = new Date(year, monthIndex, endDay + 1).getTime() // 末日次日0点（含末日当天）
  return { start, end }
}

function xunLabel(monthIndex: number, xun: number): string {
  return `${monthIndex + 1}月 旬${xun}`
}

// 计算单时段（月/旬/日）的 added/carryover/words
function computePeriod(
  blocks: HighlightBlock[],
  p: PeriodKey
): GrowthMonth {
  let start: number, end: number, label: string
  let xunNum: number | undefined
  let xunStartDay: number | undefined
  let xunEndDay: number | undefined

  if (p.day) {
    start = new Date(p.year, p.monthIndex, p.day).getTime()
    end = new Date(p.year, p.monthIndex, p.day + 1).getTime()
    label = `${p.monthIndex + 1}/${p.day}`
    // 附带该日所属旬号（方便上层按旬分组）
    const dm = new Date(p.year, p.monthIndex + 1, 0).getDate()
    xunNum = p.day <= 10 ? 1 : p.day <= 20 ? 2 : dm === 31 && p.day === 31 ? 4 : 3
  } else if (p.xun) {
    ({ start, end } = periodBounds(p.year, p.monthIndex, p.xun))
    xunStartDay = (p.xun - 1) * 10 + 1
    xunEndDay = Math.min(xunStartDay + 9, new Date(p.year, p.monthIndex + 1, 0).getDate())
    xunNum = p.xun
    label = xunLabel(p.monthIndex, p.xun)
  } else {
    start = new Date(p.year, p.monthIndex, 1).getTime()
    end = new Date(p.year, p.monthIndex + 1, 1).getTime()
    label = `${p.monthIndex + 1}月`
  }

  let added = 0
  let carryover = 0
  let words = 0

  for (const b of blocks) {
    const t = b.createdAt
    if (t < start) {
      carryover++
      words += countCharacters(b.content || '')
    } else if (t < end) {
      added++
      words += countCharacters(b.content || '')
    }
  }

  return {
    year: p.year,
    monthIndex: p.monthIndex,
    ...(xunNum !== undefined ? { xun: xunNum } : {}),
    ...(xunStartDay !== undefined ? { xunStartDay, xunEndDay } : {}),
    ...(p.day ? { day: p.day } : {}),
    label,
    added,
    carryover,
    total: carryover + added,
    words
  }
}

// 构建时段序列（月或旬），保证连续、0 新增时段也留底座；不渲染尚未开始的未来时段。
function buildPeriods(
  startYear: number,
  startMonth: number,
  scope: GrowthScope,
  granularity: GrowthGranularity,
  now: Date
): PeriodKey[] {
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth()
  const nowMs = now.getTime()

  // 选择起止月
  let endYear: number, endMonth: number
  if (scope === 'all') {
    endYear = currentYear; endMonth = currentMonth
  } else {
    if (scope > currentYear) return []
    endYear = scope; endMonth = scope === currentYear ? currentMonth : 11
  }

  const months = generateContinuousMonths(startYear, startMonth, endYear, endMonth)
  const periods: PeriodKey[] = []
  for (const mo of months) {
    if (granularity === 'month') {
      periods.push({ year: mo.year, monthIndex: mo.monthIndex, xun: null })
    } else if (granularity === 'day') {
      const daysInMonth = new Date(mo.year, mo.monthIndex + 1, 0).getDate()
      for (let d = 1; d <= daysInMonth; d++) {
        const dayStart = new Date(mo.year, mo.monthIndex, d).getTime()
        if (dayStart <= nowMs) periods.push({ year: mo.year, monthIndex: mo.monthIndex, xun: null, day: d })
      }
    } else {
      // 旬
      const daysInMonth = new Date(mo.year, mo.monthIndex + 1, 0).getDate()
      const xunCount = daysInMonth === 31 ? 4 : 3
      for (let xu = 1; xu <= xunCount; xu++) {
        const { start } = periodBounds(mo.year, mo.monthIndex, xu)
        if (start <= nowMs) periods.push({ year: mo.year, monthIndex: mo.monthIndex, xun: xu })
      }
    }
  }
  return periods
}

// 计算地层剖面序列。scope='all' 走全历史连续时段；scope=具体年 走该年。
// granularity='month' 按月；'xun' 按旬（每旬正常10天，每月最后一旬吸收剩余天数，如2月8-9天、31天月份第4旬仅1天）。
export function computeGrowthSeries(
  blocks: HighlightBlock[],
  scope: GrowthScope,
  granularity: GrowthGranularity = 'month'
): GrowthMonth[] {
  if (blocks.length === 0) return []

  const now = new Date()

  // 确定起点月（最早块所在月）
  let minTime = Infinity
  for (const b of blocks) {
    if (b.createdAt < minTime) minTime = b.createdAt
  }
  const start = new Date(minTime)

  const periods = buildPeriods(
    start.getFullYear(),
    start.getMonth(),
    scope,
    granularity,
    now
  )

  return periods.map(p => computePeriod(blocks, p))
}

