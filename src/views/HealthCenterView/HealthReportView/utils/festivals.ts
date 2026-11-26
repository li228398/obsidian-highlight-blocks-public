import { HighlightBlock } from '../../../../types.ts'

/**
 * 小镇节庆日历 · 纯规则派生（第二阶段备选 ⑧）。
 * 不依赖任何存储 / 时间序列，按当前日期与少量派生指标生成周期性小镇活动，纯展示。
 * 严守「小镇视图不混复习」约束：只基于居民数量 / 优质数等派生，绝不引入 nextReview / fsrs*。
 */

export interface FestivalEvent {
  id: string
  emoji: string
  title: string
  desc: string
  cadence: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  /** 下一次举办日期 */
  nextDate: Date
  /** 距今天数（>=0，已含「今天之后」语义） */
  daysUntil: number
  accent: string
  /** 动态副标题（如本周新人数量），可选 */
  note?: string
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }

/** 下一个指定星期几（0=周日…6=周六），不含今天 */
function nextWeekday(from: Date, weekday: number): Date {
  const d = startOfDay(from)
  const diff = (weekday - d.getDay() + 7) % 7
  return addDays(d, diff === 0 ? 7 : diff)
}

/** 下一个指定日（当月，若已过期则次月） */
function nextMonthDay(from: Date, day: number): Date {
  const d = startOfDay(from)
  let next = new Date(d.getFullYear(), d.getMonth(), day)
  if (next <= d) next = new Date(d.getFullYear(), d.getMonth() + 1, day)
  return next
}

/** 下一个季度首日（1/4/7/10 月 1 日） */
function nextQuarterStart(from: Date): Date {
  const d = startOfDay(from)
  const q = Math.floor(d.getMonth() / 3)
  let y = d.getFullYear(), m = q * 3
  let next = new Date(y, m, 1)
  if (next <= d) { m += 3; if (m > 11) { m -= 12; y++ } next = new Date(y, m, 1) }
  return next
}

/** 下一个元旦（次年 1 月 1 日），用于建镇周年庆（yearly） */
function nextYearStart(from: Date): Date {
  return new Date(from.getFullYear() + 1, 0, 1)
}

export { getAgeDays } from './town'

/** 生成当年（循环）节日列表，按「距今天数」升序。 */
export function buildFestivals(opts: {
  now?: Date
  newResidentCount: number
  excellentCount: number
  population: number
}): FestivalEvent[] {
  const now = opts.now || new Date()
  const dayDiff = (d: Date) => Math.max(0, Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / 86400000))

  // 字面量里不写 daysUntil（它是派生的），先按 Omit 收口，再统一算出来 —— 
  // 原来先断言成 FestivalEvent[] 再 forEach 回填，字面量阶段就缺必填字段
  const raw: Array<Omit<FestivalEvent, 'daysUntil'>> = [
    {
      id: 'welcome', emoji: '🌿', title: '迎新茶会', cadence: 'weekly',
      nextDate: nextWeekday(now, 1), accent: '#5a9e6f',
      desc: '每周一为小镇新面孔备下香茗，彼此认识、交换近况。',
      note: opts.newResidentCount > 0 ? `本周有 ${opts.newResidentCount} 位新居民初来乍到` : '本周暂无新居民报到',
    },
    {
      id: 'market', emoji: '🎪', title: '月光集市', cadence: 'monthly',
      nextDate: nextMonthDay(now, 15), accent: '#c9822f',
      desc: '每月十五，居民在广场支起摊位，分享笔记与灵感。',
    },
    {
      id: 'honor', emoji: '🏅', title: '优质居民表彰大会', cadence: 'quarterly',
      nextDate: nextQuarterStart(now), accent: '#c9a227',
      desc: '每季度首日为心情与健康俱佳的居民授勋。',
      note: opts.excellentCount > 0 ? `当前 ${opts.excellentCount} 位优质居民在榜` : undefined,
    },
    {
      id: 'inventory', emoji: '📚', title: '季度盘点日', cadence: 'quarterly',
      nextDate: nextQuarterStart(now), accent: '#7c5fa0',
      desc: '季度之交，盘点小镇藏书（高亮块），拂去尘埃。',
    },
    {
      id: 'anniversary', emoji: '🎉', title: '建镇周年庆', cadence: 'yearly',
      nextDate: nextYearStart(now), accent: '#c0623f',
      desc: '每年元旦，全镇欢聚庆祝又一年共同成长。',
      note: `小镇现有 ${opts.population} 位居民`,
    },
  ]
  const events: FestivalEvent[] = raw.map(e => ({ ...e, daysUntil: dayDiff(e.nextDate) }))
  return events.sort((a, b) => a.daysUntil - b.daysUntil)
}
