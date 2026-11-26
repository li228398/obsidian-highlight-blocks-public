import { useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'
import { MemoryLogDecade, MemoryLogEntry } from '../../core/memoryLog'
import { getMemoryService } from '../../services/memoryService'
import { SectionTitle } from '../../components/TimeCorridor'
import { isMobile } from '../index'
import { ArchiveCalendar } from '../../components/ArchiveCalendar'
import { DayArchivePanel } from '../../components/DayArchivePanel'
import { LettersPanel } from '../../components/LettersPanel'
import { KIND_LABEL, KIND_COLOR } from '../../components/kindMeta'
import { getReviewLog, getDueReviewCount } from '../../core/memory/analyticsStorage'
import { LettersArchive } from '../../components/LettersArchive'
import { DwellSection } from './DwellSection'
import { computeStreak, buildMilestones, computeYearReview } from './yearReview'
import { swallow } from '../../utils/swallow'

const kindName = (k: string): string => KIND_LABEL[k] || k

/** 时光档案：日历收起状态（仅本设备记忆，避免每次打开都跳回展开） */
const CAL_COLLAPSED_KEY = 'hb-growth-archived-cal-collapsed'

/** 概览卡收起状态：上方筛选/日历层默认收起，进视图先看记录（仅本设备记忆） */
const OVERVIEW_COLLAPSED_KEY = 'hb-growth-overview-collapsed'

// ===== 工具：日期/时间戳 =====
function fmtKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 稳健时间戳：数字(ms)/字符串/Date → ms；非法/越界年份 → null */
function toTs(v: unknown): number | null {
  let ts: number
  if (typeof v === 'number') ts = v
  else if (typeof v === 'string') {
    const n = Number(v)
    ts = Number.isFinite(n) ? n : Date.parse(v)
  } else if (v instanceof Date) ts = v.getTime()
  else return null
  if (!Number.isFinite(ts)) return null
  const y = new Date(ts).getFullYear()
  if (y < 2000 || y > 2100) return null
  return ts
}

/** 连续记录：从最小日到最大日扫一遍 */
const SECONDARY = 'var(--background-secondary)'
const BORDER = 'var(--background-modifier-border)'
const MUTED = 'var(--text-muted)'
const FAINT = 'var(--text-faint)'

/** 单页三主旨：时间 / 成长 / 记录（日历为中心，下部三分区切换代替整页滚动） */
export type GrowthSection = 'time' | 'growth' | 'record'
const SECTION_ITEMS: { key: GrowthSection; icon: string; label: string }[] = [
  { key: 'time', icon: '🕐', label: '时间' },
  { key: 'growth', icon: '🌱', label: '成长' },
  { key: 'record', icon: '📝', label: '记录' },
]

// ===== 阶段 3：时间范围筛选 / 环比 / 记忆（FSRS）=====
export type RangeKey = '7d' | '30d' | 'year' | 'all'
const RANGE_ITEMS: { key: RangeKey; label: string }[] = [
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: 'year', label: '今年' },
  { key: 'all', label: '全部' },
]

/** 返回某范围的起止时间戳（ms）；'all' 起点为 null（不限制） */
function rangeWindow(range: RangeKey): { start: number | null; end: number } {
  const now = new Date()
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime()
  if (range === 'all') return { start: null, end }
  if (range === 'year') {
    const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).getTime()
    return { start, end }
  }
  const days = range === '7d' ? 7 : 30
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1), 0, 0, 0, 0).getTime()
  return { start, end }
}

/** 对「某天→计数」的 map，累加落在 [start,end] 内的天数（start=null 表示全量） */
function sumInRange(map: Record<string, number>, start: number | null, end: number): number {
  let s = 0
  for (const k of Object.keys(map)) {
    const ts = Date.parse(k + 'T00:00:00')
    if (Number.isNaN(ts)) continue
    if (start != null && (ts < start || ts > end)) continue
    s += map[k] || 0
  }
  return s
}

export function GrowthTrajectoryRoot({
  plugin,
  refreshToken,
  pendingSection,
}: {
  plugin: any
  refreshToken?: number
  pendingSection?: any
}) {
  const [decades, setDecades] = useState<MemoryLogDecade[]>([])
  const [loading, setLoading] = useState(true)
  // 读取失败要显式告诉用户：原先静默吞掉 → 坏数据显示成「那天什么都没发生」
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  // 阶段 3：时间范围筛选（约束日历高亮 + 统计 + 环比基准窗口）
  const [range, setRange] = useState<RangeKey>('all')
  // 阶段 4-b：事件类型筛选（null=全部；'collect'=仅采集；其它=某一 kind），热力与清单同步过滤
  const [kindFilter, setKindFilter] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    setLoading(true)
    setLoadError(false)

    // HZ-31（移动端）：「互动日志读取失败」多半不是数据坏了，而是**视图打开早于服务初始化**。
    // 原来 getMemoryService() 为 null 就直接报错卡，手机上冷启动很容易撞上；这里先等一拍（最多约 1s）再判定失败。
    const attempt = (tries: number) => {
      if (!alive) return
      const svc = getMemoryService()
      if (!svc) {
        if (tries < 8) {
          timer = setTimeout(() => attempt(tries + 1), 120)
          return
        }
        setLoading(false)
        setLoadError(true)
        return
      }
      svc
        .loadDecades()
        .then((ds) => {
          if (alive) {
            setDecades(ds)
            setLoading(false)
          }
        })
        .catch((e) => {
          // 2026-10-15：原先静默 catch → 用户无法区分「这天真没记录」与「读不出来」
          console.warn('[growth] 读取记忆日志失败:', e)
          if (alive) {
            setDecades([])
            setLoading(false)
            setLoadError(true)
          }
        })
    }
    attempt(0)

    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
    // P0-1 修复：依赖 refreshToken（每次视图 refresh 自增），让已打开的视图在块变更 / 互动日志
    // 追加后重新拉取 memory-logs，而不是停留在挂载那一刻的静态快照。
  }, [refreshToken, reloadKey])

  const blocks = Array.isArray(plugin?.blocks) ? plugin.blocks : []

  const {
    legend,
    milestones,
    stats,
    dayMap,
    prevInteractions,
    prevBlocks,
    reviewCount,
    reviewStreak,
    dueCount,
    yearInput,
    daysSinceActive,
  } = useMemo(() => {
    const now = new Date()
    // —— 采集时间线：来自块的 createdAt（可靠，即使互动日志为空也不空）——
    const collCount: Record<string, number> = {}
    const collFirst: Record<string, string> = {}
    const blockTs: number[] = []
    for (const b of blocks) {
      const ts = toTs((b as any).createdAt)
      if (ts == null) continue
      const dk = fmtKey(new Date(ts))
      collCount[dk] = (collCount[dk] || 0) + 1
      if (!collFirst[dk]) collFirst[dk] = (b as any).id
      blockTs.push(ts)
    }

    // —— 互动时间线：来自 memoryLog 事件（可能为空）——
    const interCount: Record<string, number> = {}
    const interKindCount: Record<string, Record<string, number>> = {}
    const interFirst: Record<string, string> = {}
    const entries: MemoryLogEntry[] = []
    for (const dec of decades) {
      for (const day of dec.days) {
        for (const e of day.entries) {
          entries.push(e)
          const dk = fmtKey(new Date(e.ts))
          interCount[dk] = (interCount[dk] || 0) + 1
          if (!interKindCount[e.kind]) interKindCount[e.kind] = {}
          interKindCount[e.kind][dk] = (interKindCount[e.kind][dk] || 0) + 1
          if (!interFirst[dk] && e.blockId) interFirst[dk] = e.blockId
        }
      }
    }

    // —— 阶段 3：按所选范围过滤 ——
    const win = rangeWindow(range)
    const inRange = (ts: number) => win.start == null || (ts >= win.start && ts <= win.end)
    const blockTsInRange = blockTs.filter(inRange)
    const entriesInRange = entries.filter((e) => inRange(e.ts))
    const collCountInRange: Record<string, number> = {}
    for (const k of Object.keys(collCount)) {
      const ts = Date.parse(k + 'T00:00:00')
      if (win.start == null || (ts >= win.start && ts <= win.end)) collCountInRange[k] = collCount[k]
    }
    const interCountInRange: Record<string, number> = {}
    for (const k of Object.keys(interCount)) {
      const ts = Date.parse(k + 'T00:00:00')
      if (win.start == null || (ts >= win.start && ts <= win.end)) interCountInRange[k] = interCount[k]
    }

    // —— 阶段 4-b：图例（范围内各类事件计数；「采集」作为伪类置顶）——
    const legend: { kind: string; count: number }[] = []
    {
      const kc = new Map<string, number>()
      for (const e of entriesInRange) kc.set(e.kind, (kc.get(e.kind) || 0) + 1)
      for (const [kind, count] of kc) legend.push({ kind, count })
      legend.sort((a, b) => b.count - a.count)
      if (blockTsInRange.length > 0) legend.unshift({ kind: 'collect', count: blockTsInRange.length })
    }

    // —— 阶段 4-b：按 kindFilter 决定「参与聚合的数据层」——
    const isAll = kindFilter == null
    const isCollect = kindFilter === 'collect'
    const collActive: Record<string, number> = isAll || isCollect ? collCountInRange : {}
    let interActive: Record<string, number> = {}
    if (isAll) interActive = interCountInRange
    else if (!isCollect) {
      const byDay = interKindCount[kindFilter as string] || {}
      for (const k of Object.keys(byDay)) {
        const ts = Date.parse(k + 'T00:00:00')
        if (win.start == null || (ts >= win.start && ts <= win.end)) interActive[k] = byDay[k]
      }
    }
    const entriesActive = isAll
      ? entriesInRange
      : isCollect
        ? []
        : entriesInRange.filter((e) => e.kind === kindFilter)

    // —— 合并为「当天活跃度」map（范围 + 类型双重约束）——
    const keySet = new Set([...Object.keys(collActive), ...Object.keys(interActive)])
    const keys = Array.from(keySet).sort()
    const dayMap = new Map<string, { count: number; firstBlockId?: string }>()
    for (const k of keys) {
      const count = (collActive[k] || 0) + (interActive[k] || 0)
      dayMap.set(k, { count, firstBlockId: interFirst[k] || collFirst[k] })
    }

    const milestones = buildMilestones(collActive, entriesActive)
    const { longestStreak, currentStreak } = computeStreak(keys)

    const stats = {
      totalBlocks: sumInRange(collActive, win.start, win.end),
      totalInteractions: sumInRange(interActive, win.start, win.end),
      activeDays: keys.length,
      longestStreak,
      currentStreak,
    }

    // —— 阶段 3：环比，当前窗口 vs 紧邻的等长前一窗口（跟随类型筛选）——
    let prevInteractions = 0
    let prevBlocks = 0
    if (win.start != null) {
      const len = win.end - win.start
      const pEnd = win.start - 1
      const pStart = win.start - len
      prevInteractions = sumInRange(
        isAll || isCollect ? interCount : interKindCount[kindFilter as string] || {},
        pStart,
        pEnd,
      )
      prevBlocks = sumInRange(isAll || isCollect ? collCount : {}, pStart, pEnd)
    }

    // —— 阶段 3：记忆（FSRS 复习），复用 analyticsStorage 的 reviewLog ——
    let reviewCount = 0
    let reviewStreak = 0
    try {
      const log = getReviewLog()
      const inR = log.filter((e) => inRange(e.ts))
      reviewCount = inR.length
      reviewStreak = computeStreak([...inR.map((e) => fmtKey(new Date(e.ts)))].sort()).currentStreak
    } catch (e) {
      /* reviewLog 未初始化时忽略 */
      swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
    }
    let dueCount = 0
    try {
      dueCount = getDueReviewCount()
    } catch (e) {
      /* 同上 */
      swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
    }

    // —— 阶段 4-e：回归提示（全量口径，久未活跃）——
    const allKeys = Array.from(new Set([...Object.keys(collCount), ...Object.keys(interCount)])).sort()
    let daysSinceActive: number | null = null
    if (allKeys.length > 0) {
      const last = Date.parse(allKeys[allKeys.length - 1] + 'T00:00:00')
      const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      daysSinceActive = Math.max(0, Math.floor((today0 - last) / 86400000))
    }

    return {
      dayMap,
      legend,
      milestones,
      stats,
      prevInteractions,
      prevBlocks,
      reviewCount,
      reviewStreak,
      dueCount,
      yearInput: { collCount, interCount, entries },
      daysSinceActive,
    }
  }, [blocks, decades, range, kindFilter])

  const onNavigate = (blockId?: string) => {
    if (!blockId) return
    const b = blocks.find((x: any) => x.id === blockId)
    if (!b) {
      new Notice('该高亮块已不存在（日志仍保留）')
      return
    }
    plugin.openFileAtLine(b.filePath || b.file, b.lineNumber, blockId)
  }

  // —— 日历为中心：上部展示月/周，下部三分区切换；点日期 → 选中并下钻到「记录」——
  const today = new Date()
  const [displayDate, setDisplayDate] = useState<Date>(() =>
    isMobile()
      ? new Date(today.getFullYear(), today.getMonth(), 1)
      : new Date(today.getFullYear(), today.getMonth() - 1, 1)
  )
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()))
  const [bottomTab, setBottomTab] = useState<GrowthSection>(() => {
    const p = (plugin as any).pendingGrowthSection
    if (p === 'time' || p === 'growth' || p === 'record') return p
    if (p === 'diary' || p === 'letters') return 'record'
    if (p === 'activity' || p === 'evolution') return 'time'
    return 'record'
  })

  // P0-2 修复：pendingGrowthSection 是「一次性」指令（菜单点「时光档案 · 记录」等）。
  // 已挂载的视图不会重跑上面的 useState 初始化器，所以这里用 effect 在每次 refresh 传入新
  // pendingSection 时消费它并立即清空，保证视图已打开时也能正确切 tab。
  useEffect(() => {
    const p: any = pendingSection
    let mapped: GrowthSection | null = null
    if (p === 'time' || p === 'growth' || p === 'record') mapped = p
    else if (p === 'diary' || p === 'letters') mapped = 'record'
    else if (p === 'activity' || p === 'evolution') mapped = 'time'
    if (mapped) {
      setBottomTab(mapped)
      try {
        ;(plugin as any).pendingGrowthSection = null
      } catch (e) {
        /* 私有字段不可写时忽略 */
        swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
      }
    }
  }, [pendingSection])

  const handleSelectDate = (d: Date) => {
    setSelectedDate(d)
    setBottomTab('record')
  }

  // 日历收起：收起后上部只留「本周一行」，把纵向空间让给下方内容
  const [calCollapsed, setCalCollapsed] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(CAL_COLLAPSED_KEY)
      if (saved != null) return saved === '1'
    } catch (e) {
      /* 隐私模式等场景忽略 */
      swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
    }
    // HZ-31：手机上日历默认收起成「本周一行」—— 否则首屏大半屏都是日历，内容看不到
    return isMobile()
  })
  const toggleCalCollapsed = () => {
    setCalCollapsed((v) => {
      const nv = !v
      try {
        window.localStorage.setItem(CAL_COLLAPSED_KEY, nv ? '1' : '0')
      } catch (e) {
        /* 隐私模式等场景忽略 */
        swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
      }
      return nv
    })
  }

  // 概览卡：把「使用情况 / 时间范围 / 日历 / 事件筛选」收成一行摘要，默认收起给记录区让位。
  // 与 calCollapsed 是两层：概览收起时整个筛选区隐藏；展开后日历仍按 calCollapsed 决定收放。
  const [overviewCollapsed, setOverviewCollapsed] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(OVERVIEW_COLLAPSED_KEY)
      if (saved != null) return saved === '1'
    } catch (e) {
      swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
    }
    return true
  })
  const toggleOverviewCollapsed = () => {
    setOverviewCollapsed((v) => {
      const nv = !v
      try {
        window.localStorage.setItem(OVERVIEW_COLLAPSED_KEY, nv ? '1' : '0')
      } catch (e) {
        swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
      }
      return nv
    })
  }

  const showEmpty = stats.totalBlocks === 0 && stats.totalInteractions === 0

  // 阶段 3：范围标签 + 互动环比（当前窗口 vs 紧邻等长前一窗口）
  const rangeLabel = RANGE_ITEMS.find((r) => r.key === range)?.label ?? ''
  const interDelta =
    range !== 'all' && prevInteractions > 0
      ? Math.round(((stats.totalInteractions - prevInteractions) / prevInteractions) * 100)
      : null
  // 2026-10-15：prevBlocks 一直在算、却从未展示（死计算）。这里接上「采集环比」——
  // 与互动环比同一窗口口径，让「采集 / 互动」两条数字条都能看到趋势。
  const blocksDelta =
    range !== 'all' && prevBlocks > 0
      ? Math.round(((stats.totalBlocks - prevBlocks) / prevBlocks) * 100)
      : null

  // 阶段 4-e：回归提示（> 7 天未活跃时给一句温和提示 + 快速入口）
  const REGRESSION_DAYS = 7
  const showRegression = daysSinceActive != null && daysSinceActive > REGRESSION_DAYS

  // 阶段 4-d：年度回顾导出（Markdown → 活动文档草稿区；无活动文档则新建笔记）
  const exportYearReview = async () => {
    // 05-S2 按需：年度回顾只在点按钮时算，不再挂在首屏 useMemo 上
    let log: { ts: number }[] = []
    try {
      log = getReviewLog()
    } catch (e) {
      /* reviewLog 未初始化时忽略 */
      swallow('views/GrowthTrajectoryView/GrowthTrajectoryRoot:silent', e)
    }
    const yr = computeYearReview(yearInput, log, new Date())
    const y = yr.year
    const lines: string[] = []
    lines.push(`# ${y} 年度回顾 · 时光档案`)
    lines.push('')
    lines.push(`> 由「时光档案」自动生成于 ${new Date().toLocaleString()}。`)
    lines.push('')
    lines.push(`- 采集高亮块：**${yr.blocks}** 个`)
    lines.push(`- 互动：**${yr.interactions}** 次`)
    lines.push(`- 复习：**${yr.reviewCount}** 次`)
    lines.push(`- 最长连续记录：**${yr.longestStreak}** 天`)
    if (yr.topKinds.length > 0) {
      lines.push(`- 高频动作：${yr.topKinds.map((k) => `${kindName(k.kind)}（${k.count}）`).join('、')}`)
    }
    if (yr.milestones.length > 0) {
      lines.push('')
      lines.push('## 里程碑')
      for (const m of yr.milestones) lines.push(`- ${m.dateKey} · ${m.label}`)
    }
    const md = lines.join('\n')
    try {
      const app = plugin?.app
      const active = app?.workspace?.getActiveFile?.()
      if (active && app?.vault) {
        const { appendDraft } = await import('../WritingDeskView/WritingDeskView')
        await appendDraft(app, active, md)
        new Notice(`已把 ${y} 年度回顾追加到当前文档的写作草稿区`)
        return
      }
      if (app?.vault) {
        const path = `${y}-年度回顾-时光档案.md`
        const exist = app.vault.getAbstractFileByPath?.(path)
        if (exist) await app.vault.append(exist, '\n\n' + md)
        else await app.vault.create(path, md)
        new Notice(`已生成笔记：${path}`)
        return
      }
      new Notice('无法导出：未获取到 Obsidian 应用实例')
    } catch (e) {
      new Notice('导出失败：' + String((e as any)?.message || e))
    }
  }

  // 空态按分区给不同的下一步：原先三个 tab 共用一句话，点 tab 完全没有变化，交互是死的
  const EMPTY_BY_TAB: Record<string, { ico: string; text: string }> = {
    time: { ico: '🕐', text: '还没有时间足迹。采集或互动第一个高亮块后，上方热力日历会点亮你的一天。' },
    growth: { ico: '🌱', text: '还没有成长数据。在其它视图里收藏、修订、引用、漫游重逢卡片，这里会慢慢记下你的节奏。' },
    record: { ico: '📝', text: '还没有记录。选中日历上的某一天看当天下钻，或写一封「今日来信」给未来的自己。' },
  }
  const emptyCard = (
    <div className="hb-gt-empty">
      <span className="hb-gt-empty-ico" aria-hidden="true">
        {(EMPTY_BY_TAB[bottomTab] ?? EMPTY_BY_TAB.time).ico}
      </span>
      <div className="hb-gt-empty-text">{(EMPTY_BY_TAB[bottomTab] ?? EMPTY_BY_TAB.time).text}</div>
      <div className="hb-gt-empty-hint">
        采集高亮块、或在其它视图里收藏、修订、引用、漫游重逢它们时，这里会自动形成你的积累轨迹——且不占用你的文档区。
      </div>
    </div>
  )
  // 加载骨架屏：原先渲染在页面最底部，加载中会同时看到完整内容 + 底部骨架；
  // 改为放进 tab-body 内，作为内容占位。
  const loadingCard = (
    <div className="hb-gt-loading" aria-hidden="true">
      <div className="hb-memory-loading-skeleton" style={{ height: 14, marginBottom: 10 }} />
      <div className="hb-memory-loading-skeleton" style={{ height: 14, width: '65%', marginBottom: 10 }} />
      <div className="hb-memory-loading-skeleton" style={{ height: 64 }} />
    </div>
  )
  // 读取失败态（2026-10-15）：原先 catch 里静默 setLoading(false)，坏数据会显示成
  // 「这天什么都没发生」，用户无从区分「真的没有」与「读不出来」。这里显式提示 + 可重试。
  const errorCard = (
    <div className="hb-gt-empty">
      <span className="hb-gt-empty-ico" aria-hidden="true">
        ⚠️
      </span>
      <div className="hb-gt-empty-text">互动日志读取失败，下方记录可能不完整。</div>
      <div className="hb-gt-empty-hint">
        数据仍保存在插件目录里，通常重试一次即可恢复；若持续失败，可到「数据维护」里做一次自检修复。
      </div>
      <button type="button" className="hb-gt-note-btn" onClick={() => setReloadKey((k) => k + 1)}>
        重试
      </button>
    </div>
  )

  const timeSection = (
    <section className="hb-gt-section hb-gt-section--time">
      <SectionTitle
        icon="🕐"
        text="时间"
        sub="上方热力日历已把你的活跃足迹铺开——这里补几句关键的时间节奏。"
      />
      <div className="hb-ta-time-overview">
        <p className="hb-ta-time-line">
          你累计在 <b>{stats.activeDays}</b> 天里留下过痕迹，
          最长连续 <b>{stats.longestStreak}</b> 天{stats.currentStreak > 0 ? `，当前已连续 ${stats.currentStreak} 天` : ''}。
        </p>
        <p className="hb-ta-time-line hb-ta-time-sub">
          点上方任意日期，下方「记录」会自动跳到那一天的下钻。
        </p>
      </div>

      {/* 阶段 4-e：回归提示（久未活跃时的温和提示 + 快速入口） */}
      {showRegression && (
        <div className="hb-gt-note">
          <span aria-hidden="true">🌤</span>
          <span>
            已 <b>{daysSinceActive}</b> 天没有新的痕迹了——不着急，随时回来点亮一格就好。
          </span>
          <button
            type="button"
            className="hb-gt-note-btn"
            onClick={() => plugin?.app?.commands?.executeCommandById?.('highlight-blocks-open-roam')}
          >
            去重逢一张旧卡
          </button>
        </div>
      )}

      {/* 2026-10-15：停留（使用画像）从「统计视图」迁回——它属于「看插件使用情况」这个定位 */}
      <DwellSection plugin={plugin} range={range} />

      {/* 阶段 3：记忆腿（FSRS 复习），让「时间」完整覆盖 采集 → 互动 → 记忆 */}
      <div style={{ marginTop: 18 }}>
        <SectionTitle icon="🧠" text="记忆" sub="把 FSRS 复习接进来：你不仅留下过痕迹、互动过，也在主动复习它们。" />
        {reviewCount === 0 && dueCount === 0 ? (
          <div style={{ fontSize: 12, color: FAINT }}>尚无复习记录（开启记忆复习后，这里会显示你的复习节奏）。</div>
        ) : (
          <div className="hb-gt-statgrid">
            <DataCard icon="🔁" title="区间复习" value={reviewCount > 0 ? `${reviewCount} 次` : '—'} />
            <DataCard icon="🔥" title="复习连续" value={reviewStreak > 0 ? `${reviewStreak} 天` : '—'} />
            <DataCard icon="⏳" title="待复习" value={dueCount > 0 ? `${dueCount} 张` : '—'} />
          </div>
        )}
      </div>
    </section>
  )

  // 采集 / 互动 占比：数字条按「本窗口两者之和」归一，一眼看出你偏采集还是偏互动
  const sparkTotal = Math.max(1, stats.totalBlocks + stats.totalInteractions)
  const collPct = Math.round((stats.totalBlocks / sparkTotal) * 100)
  const interPct = 100 - collPct

  const growthSection = (
    <section className="hb-gt-section hb-gt-section--growth">
      <SectionTitle icon="🌱" text="成长" sub="这里记载你与高亮块走过的路——关键节点与你的习惯，而非又一组数字仪表盘（精细统计请移步「统计视图」）。" />

      {/* 一句话概览：叙事化，不堆卡片 */}
      <div style={{ fontSize: 12.5, color: 'var(--text-normal)', lineHeight: 1.7, marginBottom: 18 }}>
        你已采集 <b>{stats.totalBlocks}</b> 个高亮块，完成 <b>{stats.totalInteractions}</b> 次互动，最长连续记录 <b>{stats.longestStreak}</b> 天。下面是这段关系的故事，而不是更多图表。
      </div>

      {/* 采集 / 互动 占比条：原先是两条无刻度、无 hover、还可能同色的装饰性 sparkline，
          占了两行却只传达两个数字；改为数字条后信息更直接，也更省空间。 */}
      <div className="hb-gt-spark">
        <div className="hb-gt-spark-row">
          <span className="hb-gt-spark-label">采集 · {rangeLabel}</span>
          <span className="hb-gt-bar" title={`采集 ${stats.totalBlocks} 次，占本窗口采集+互动的 ${collPct}%`}>
            <span className="hb-gt-bar-fill" style={{ width: collPct + '%' }} />
          </span>
          <span className="hb-gt-spark-val">{stats.totalBlocks}</span>
        </div>
        <div className="hb-gt-spark-row">
          <span className="hb-gt-spark-label">互动 · {rangeLabel}</span>
          <span className="hb-gt-bar" title={`互动 ${stats.totalInteractions} 次，占本窗口采集+互动的 ${interPct}%`}>
            <span className="hb-gt-bar-fill is-green" style={{ width: interPct + '%' }} />
          </span>
          <span className="hb-gt-spark-val">{stats.totalInteractions}</span>
        </div>
      </div>

      {/* 阶段 3：环比对比（当前窗口 vs 紧邻等长前一窗口）—— 采集 + 互动各一条 */}
      {(blocksDelta != null || interDelta != null) && (
        <div className="hb-gt-delta-rows">
          {blocksDelta != null && (
            <div className="hb-gt-delta-row">
              <span>采集环比</span>
              <span className={'hb-gt-delta' + (blocksDelta > 0 ? ' is-up' : blocksDelta < 0 ? ' is-down' : '')}>
                {blocksDelta > 0 ? '↑' : blocksDelta < 0 ? '↓' : '→'} {Math.abs(blocksDelta)}%
              </span>
              <span className="hb-gt-delta-hint">（对比上一等长周期）</span>
            </div>
          )}
          {interDelta != null && (
            <div className="hb-gt-delta-row">
              <span>互动环比</span>
              <span className={'hb-gt-delta' + (interDelta > 0 ? ' is-up' : interDelta < 0 ? ' is-down' : '')}>
                {interDelta > 0 ? '↑' : interDelta < 0 ? '↓' : '→'} {Math.abs(interDelta)}%
              </span>
              <span className="hb-gt-delta-hint">（对比上一等长周期）</span>
            </div>
          )}
        </div>
      )}

      {/* 成就里程碑 */}
      <div style={{ marginBottom: 18 }}>
        <SectionTitle icon="🏅" text="成就里程碑" sub="你与高亮块关系里的关键节点。" />
        {milestones.length === 0 ? (
          <div style={{ fontSize: 12, color: FAINT }}>继续积累，里程碑会在这里出现。</div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {milestones.map((m, i) => (
              <div key={i} title={m.dateKey} className="hb-gt-chip">
                <span aria-hidden="true">{m.icon}</span>
                <span>{m.label}</span>
                <span className="hb-gt-chip-date">{m.dateKey.slice(2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 阶段 4-d：年度回顾导出（Markdown）—— 零数据时导出的是空壳，故仅在有内容时出现 */}
      {stats.totalBlocks > 0 && (
      <div className="hb-gt-note">
        <span aria-hidden="true">📤</span>
        <span>
          把 {new Date().getFullYear()} 年的采集 / 互动 / 复习 / 里程碑整理成一段 Markdown，追加到当前文档草稿区（无活动文档则新建笔记）。
        </span>
        <button type="button" className="hb-gt-note-btn" onClick={exportYearReview}>
          导出 {new Date().getFullYear()} 年度回顾
        </button>
      </div>
      )}
    </section>
  )

  const historyToday = useMemo(() => {
    const m = selectedDate.getMonth() + 1
    const d = selectedDate.getDate()
    const curY = selectedDate.getFullYear()
    const out: { year: number; key: string; count: number }[] = []
    for (const dec of decades) {
      for (const day of dec.days) {
        if (!day.dateKey) continue
        const p = day.dateKey.split('-')
        if (+p[1] === m && +p[2] === d && +p[0] !== curY) {
          out.push({ year: +p[0], key: day.dateKey, count: day.entries.length })
        }
      }
    }
    return out.sort((a, b) => b.year - a.year)
  }, [decades, selectedDate])

  const recordSection = (
    <section className="hb-gt-section hb-gt-section--record">
      <SectionTitle
        icon="📝"
        text="记录"
        sub="你与高亮块一起留下的日记：上方选中日期的下钻，以及写给时间的信。"
      />

      <div style={{ marginBottom: 20 }}>
        <SectionTitle icon="📖" text="时光档案 · 当日下钻" sub="展示上方选中日期你做过的事；点具体事件可跳回对应高亮块。" />
        <DayArchivePanel
          decades={decades}
          selectedDate={selectedDate}
          onNavigate={onNavigate}
          kindFilter={kindFilter}
        />
      </div>

      <div style={{ marginBottom: 20 }}>
        <SectionTitle icon="✉️" text="今日来信" sub="记录今日信息，或让系统基于你的高亮数据智能推荐几件待做。" />
        <LettersPanel plugin={plugin} />
      </div>

      {/* 阶段 4-c：跨天信件聚合（往期来信时间轴） */}
      <div>
        <SectionTitle icon="🗂️" text="往期来信" sub="把你写给时间的信按天汇聚成一条回望的线索；点「看这天」可跳到当日下钻。" />
        <LettersArchive onSelectDate={handleSelectDate} />
      </div>

      {historyToday.length > 0 && (
        <div className="hb-gt-history">
          <SectionTitle icon="📜" text="历史上的今天" sub="往年同一天，你与高亮块的故事。" />
          <div className="hb-gt-history-list">
            {historyToday.map((h) => (
              <button
                key={h.key}
                type="button"
                className="hb-gt-history-item"
                aria-label={`历史上的今天：${h.year} 年，共 ${h.count} 条记录`}
                onClick={() => handleSelectDate(new Date(h.year, selectedDate.getMonth(), selectedDate.getDate()))}
              >
                <b>{h.year}</b> 年 · {h.count} 条记录
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )

  return (
    <div className={'hb-gt-root' + (overviewCollapsed ? ' is-overview-collapsed' : '')}>
      <div className="hb-gt-nav">
        {/* 2026-10-15：原先这里是「时光档案」标题，与页头 ShellHeader 的视图名重复；
            改为说明用途的栏内小标签 + 计数摘要，把重复的标题位让给信息。 */}
        <div className="hb-gt-nav-sum">
          <span className="hb-gt-nav-eyebrow">使用情况</span>
          <span className="hb-gt-nav-count">
            {rangeLabel} · 共 {stats.totalInteractions + stats.totalBlocks} 条
          </span>
        </div>
        <button
          type="button"
          className="hb-gt-overview-toggle"
          aria-expanded={!overviewCollapsed}
          aria-label={overviewCollapsed ? '展开筛选与日历' : '收起筛选与日历'}
          onClick={toggleOverviewCollapsed}
        >
          {overviewCollapsed ? '⌄ 展开筛选' : '⌃ 收起筛选'}
        </button>
        {/* 阶段 3：时间范围筛选（阶段 5 收敛为 .hb-gt-range 类） */}
        <div className="hb-gt-range" role="group" aria-label="时间范围">
          {RANGE_ITEMS.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => setRange(r.key)}
              className={'hb-gt-range-btn' + (range === r.key ? ' is-active' : '')}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* HZ-31：宽屏时「日历 + 只看条」整体当左列（.hb-gt-side）；手机上该 wrapper 用 display:contents，
          子元素回到原来的竖排顺序，不影响移动端布局 */}
      <div className="hb-gt-side">
      {/* 上部：日历（主角）。收起时只保留「本周一行」，把空间让给下方内容 */}
      <div className={'hb-gt-top' + (calCollapsed ? ' is-collapsed' : '')}>
        <ArchiveCalendar
          dayMap={dayMap}
          displayDate={displayDate}
          onDisplayChange={setDisplayDate}
          selectedDate={selectedDate}
          onSelectDate={handleSelectDate}
          isMobile={isMobile()}
          collapsed={calCollapsed}
          onToggleCollapse={toggleCalCollapsed}
        />
      </div>

      {/* 阶段 4-b：事件类型筛选条（点图例只看某一类，热力与清单同步过滤） */}
      {legend.length > 0 && (
        <div className="hb-gt-kindbar" role="group" aria-label="事件类型筛选">
          <span className="hb-gt-kindbar-label">只看</span>
          <button
            type="button"
            className={'hb-gt-kindchip' + (kindFilter == null ? ' is-active' : '')}
            aria-pressed={kindFilter == null}
            onClick={() => setKindFilter(null)}
          >
            全部
          </button>
          {legend.map((l) => {
            const active = kindFilter === l.kind
            const color = l.kind === 'collect' ? KIND_COLOR['collect'] : KIND_COLOR[l.kind] || 'var(--text-faint)'
            const label = l.kind === 'collect' ? '采集' : KIND_LABEL[l.kind] || l.kind
            return (
              <button
                key={l.kind}
                type="button"
                className={'hb-gt-kindchip' + (active ? ' is-active' : '')}
                aria-pressed={active}
                onClick={() => setKindFilter(active ? null : l.kind)}
              >
                <span className="hb-gt-kinddot" style={{ background: color }} aria-hidden="true" />
                <span>{label}</span>
                <span className="hb-gt-kindnum">{l.count}</span>
              </button>
            )
          })}
        </div>
      )}
      </div>

      {/* 下部 3/5：三分区切换 */}
      <div className="hb-gt-bottom">
        <div className="hb-gt-tabs" role="tablist" aria-label="时光档案分区">
          {SECTION_ITEMS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={bottomTab === t.key}
              onClick={() => setBottomTab(t.key)}
              className={'hb-gt-tab' + (bottomTab === t.key ? ' hb-gt-tab-active' : '')}
            >
              <span aria-hidden="true">{t.icon}</span> {t.label}
            </button>
          ))}
        </div>
        <div className="hb-gt-tab-body">
          {loading ? (
            loadingCard
          ) : loadError ? (
            errorCard
          ) : showEmpty ? (
            emptyCard
          ) : bottomTab === 'time' ? (
            timeSection
          ) : bottomTab === 'growth' ? (
            growthSection
          ) : (
            recordSection
          )}
        </div>
      </div>

    </div>
  )
}

/** 紧凑数据卡（阶段 5：inline style 收敛为 .hb-gt-card 系列类） */
function DataCard({ icon, title, value }: { icon: string; title: string; value: string }) {
  return (
    <div className="hb-gt-card">
      <div className="hb-gt-card-title">
        <span aria-hidden="true">{icon}</span>
        <span>{title}</span>
      </div>
      <div className="hb-gt-card-value">{value}</div>
    </div>
  )
}

