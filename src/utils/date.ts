export const getOneYearAgo = (): string => {
  const today = new Date()
  const oneYearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate())
  return formatDateString(oneYearAgo)
}

export const formatDateString = (date: Date): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const formatMonthYear = (date: Date): string => {
  return `${date.getFullYear()}年${date.getMonth() + 1}月`
}

export const getMonthsInRange = (blocks: { createdAt: number }[]): { month: string; year: number; monthIndex: number }[] => {
  if (blocks.length === 0) return []
  
  const months = new Set<string>()
  
  blocks.forEach(block => {
    const date = new Date(block.createdAt)
    const key = `${date.getFullYear()}-${date.getMonth()}`
    months.add(key)
  })
  
  return Array.from(months)
    .map(key => {
      const [year, monthIndex] = key.split('-').map(Number)
      return { month: formatMonthYear(new Date(year, monthIndex)), year, monthIndex }
    })
    .sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year
      return b.monthIndex - a.monthIndex
    })
}

export const getDaysInMonth = (year: number, month: number): string[] => {
  const days: string[] = []
  const date = new Date(year, month, 1)
  
  while (date.getMonth() === month) {
    days.push(formatDateString(date))
    date.setDate(date.getDate() + 1)
  }
  
  return days
}

export const getTodayString = (): string => {
  return formatDateString(new Date())
}

/** 给定时间戳的本地日期字符串 YYYY-MM-DD（本地时区，避免 toISOString 的 UTC 切片跨午夜误判） */
export const toLocalDateStr = (ts: number): string => {
  return formatDateString(new Date(ts))
}