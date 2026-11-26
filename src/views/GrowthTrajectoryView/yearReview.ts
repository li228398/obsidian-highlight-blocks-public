/**
 * 年度回顾计算（05-S2「按需 5 项」第一项）。
 *
 * 2026-11-10：从 GrowthTrajectoryRoot 的主 useMemo 里整段移出，只在用户点
 * 「导出年度回顾」时算一次。首屏渲染不再为一次全年遍历 + computeStreak 付账。
 *
 * 顺带修掉旧逻辑的口径 bug：原来用 rangeWindow(range).end 当「今年上限」，
 * 用户把范围切到历史区间时年度回顾会被截断；这里固定用 now 作上限，
 * 真正做到声明说的「固定算今年且不受 range / 类型筛选影响」。
 */
import type { MemoryLogEntry } from '../../core/memoryLog'

export interface YearReviewInput {
  /** 全量（未按 range 过滤）的按日采集数 */
  collCount: Record<string, number>
  /** 全量（未按 range 过滤）的按日互动数 */
  interCount: Record<string, number>
  /** 全量原始事件 */
  entries: MemoryLogEntry[]
}

export interface YearMilestone {
  icon: string
  label: string
  dateKey: string
}

export interface YearReview {
  year: number
  blocks: number
  interactions: number
  reviewCount: number
  longestStreak: number
  topKinds: { kind: string; count: number }[]
  milestones: YearMilestone[]
}

function fmtKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 最长连续记录天数 + 当前连续天数（keys 需为 YYYY-MM-DD 且已排序） */
export function computeStreak(keys: string[]): { longestStreak: number; currentStreak: number } {
  if (keys.length === 0) return { longestStreak: 0, currentStreak: 0 }
  const set = new Set(keys)
  const min = new Date(keys[0] + 'T00:00:00')
  const max = new Date(keys[keys.length - 1] + 'T00:00:00')
  let best = 0
  let run = 0
  const cur = new Date(min)
  while (cur <= max) {
    if (set.has(fmtKey(cur))) {
      run++
      best = Math.max(best, run)
    } else run = 0
    cur.setDate(cur.getDate() + 1)
  }
  let cs = 0
  const c2 = new Date(max)
  while (set.has(fmtKey(c2))) {
    cs++
    c2.setDate(c2.getDate() - 1)
  }
  return { longestStreak: best, currentStreak: cs }
}

/** 里程碑：采集数跨越 1/10/50/100/200/500 + 首次动作类事件 */
export function buildMilestones(
  collCountByDay: Record<string, number>,
  entries: MemoryLogEntry[]
): YearMilestone[] {
  const out: YearMilestone[] = []
  if (entries.length === 0 && Object.keys(collCountByDay).length === 0) return out

  const marks = [1, 10, 50, 100, 200, 500]
  const sortedKeys = Object.keys(collCountByDay).sort()
  let cum = 0
  for (const k of sortedKeys) {
    const before = cum
    cum += collCountByDay[k] || 0
    for (const m of marks) {
      if (before < m && cum >= m) out.push({ icon: '🌱', label: `第 ${m} 个高亮块`, dateKey: k })
    }
  }

  const seen = new Set<string>()
  const mKind: Record<string, { icon: string; label: string }> = {
    roam: { icon: '🤝', label: '首次漫游重逢' },
    mood: { icon: '💌', label: '首次居民日记' },
    workshop: { icon: '🛠️', label: '首次工坊合成' },
    theme: { icon: '🎨', label: '首次主题管理' },
    review: { icon: '🔁', label: '首次复习' },
  }
  for (const e of entries) {
    const dk = fmtKey(new Date(e.ts))
    if (mKind[e.kind] && !seen.has(e.kind)) {
      seen.add(e.kind)
      out.push({ icon: mKind[e.kind].icon, label: mKind[e.kind].label, dateKey: dk })
    }
  }
  out.sort((a, b) => a.dateKey.localeCompare(b.dateKey))
  return out.slice(0, 10)
}

/** 只在点「导出年度回顾」时调用；固定今年、不依赖任何 range / 筛选参数 */
export function computeYearReview(
  input: YearReviewInput,
  reviewLog: { ts: number }[],
  now: Date = new Date()
): YearReview {
  const { collCount, interCount, entries } = input
  const yearStart = new Date(now.getFullYear(), 0, 1).getTime()
  const end = now.getTime()
  const inYear = (ts: number) => ts >= yearStart && ts <= end

  const yearColl: Record<string, number> = {}
  for (const k of Object.keys(collCount)) {
    const ts = Date.parse(k + 'T00:00:00')
    if (inYear(ts)) yearColl[k] = collCount[k]
  }
  const yearEntries = entries.filter((e) => inYear(e.ts))
  const yearKeys = Array.from(
    new Set([
      ...Object.keys(yearColl),
      ...Object.keys(interCount).filter((k) => inYear(Date.parse(k + 'T00:00:00'))),
    ])
  ).sort()
  const yearKindCount = new Map<string, number>()
  for (const e of yearEntries) yearKindCount.set(e.kind, (yearKindCount.get(e.kind) || 0) + 1)

  return {
    year: now.getFullYear(),
    blocks: Object.values(yearColl).reduce((s, n) => s + n, 0),
    interactions: yearEntries.length,
    reviewCount: reviewLog.filter((e) => inYear(e.ts)).length,
    longestStreak: computeStreak(yearKeys).longestStreak,
    topKinds: Array.from(yearKindCount.entries())
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    milestones: buildMilestones(yearColl, yearEntries),
  }
}
