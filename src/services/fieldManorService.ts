// 知识田野 / 牧场区 纯计算逻辑（下沉自 FieldManorView.tsx）
// 这些函数均为纯函数：无副作用、不依赖 React state / 组件，便于单测与隔离修改。
import { HighlightBlock } from '../types'
import { PastureData, RipeMark } from '../types'
import { calculateHealthMetrics } from '../core/healthCalculations'
import { swallow } from '../utils/swallow'

export type InboxItem = { b: HighlightBlock; why: string }

export interface PastureInfoOptions {
  fruitIds: Set<string>
  pastureIds: string[]
  ruleRating: boolean
  ruleFav: boolean
  ruleRef: boolean
  ruleFruit: boolean
  ruleHealth: boolean
  ruleStar: boolean
  ratingTh: number
  refTh: number
  healthTh: number
  planTag: string
  pastureExcluded: string[]
  healthScoreMap: Map<string, number>
}

// 田野候选：尚未归档、尚未入牧场的活跃卡片
export function computeFieldCandidates(
  activeBlocks: HighlightBlock[],
  archivedIds: string[],
  pastureIds: string[],
): HighlightBlock[] {
  const archived = new Set(archivedIds)
  return activeBlocks.filter((b) => !archived.has(b.id) && !pastureIds.includes(b.id))
}

// 牧场自动入池条件：返回 blockId -> 命中的原因标签列表
export function computePastureInfo(
  activeBlocks: HighlightBlock[],
  opt: PastureInfoOptions,
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const b of activeBlocks) {
    if (opt.pastureExcluded.includes(b.id)) continue
    const why: string[] = []
    if (opt.ruleRating && (b.userRating ?? 0) >= opt.ratingTh) why.push('⭐' + opt.ratingTh)
    if (opt.ruleFav && b.isFavorite) why.push('❤ 收藏')
    if (opt.ruleStar && b.isStar) why.push('🔵 星标')
    if (opt.ruleRef && (b.referenceCount ?? 0) >= opt.refTh) why.push('🔗 被引用多')
    if (opt.ruleFruit && opt.fruitIds.has(b.id)) why.push('🍎 已用')
    if (opt.ruleHealth) {
      try {
        if ((opt.healthScoreMap.get(b.id) ?? 0) > opt.healthTh) why.push('💯 >' + opt.healthTh + '分')
      } catch (_) {
        /* 单卡计算失败忽略 */
        swallow('services/fieldManorService:silent', _)
      }
    }
    if ((b.tags ?? []).includes(opt.planTag)) why.push('📌 计划引用')
    if (why.length === 0 && opt.pastureIds.includes(b.id)) why.push('🌾 初筛直留')
    if (why.length > 0) map.set(b.id, why)
  }
  return map
}

// 农场收件箱：近 7 天新卡 + 手动挑选卡，排除已完成与已入池
export function computeInbox(
  activeBlocks: HighlightBlock[],
  sevenDaysAgo: number,
  fieldPicked: string[],
  taskDoneIds: string[],
  pastureInfo: Map<string, string[]>,
): InboxItem[] {
  const seen = new Set<string>()
  const out: InboxItem[] = []
  const add = (b: HighlightBlock, why: string) => { if (!seen.has(b.id)) { seen.add(b.id); out.push({ b, why }) } }
  for (const b of activeBlocks) if ((b.createdAt ?? 0) >= sevenDaysAgo) add(b, '🆕')
  const pickedSet = new Set(fieldPicked)
  for (const id of fieldPicked) {
    const b = activeBlocks.find((x) => x.id === id)
    if (b) add(b, '👆')
  }
  void pickedSet
  return out
    .filter(({ b }) => !taskDoneIds.includes(b.id) && !pastureInfo.has(b.id))
    .sort((x, y) => Math.max(y.b.fileModifiedAt ?? 0, y.b.createdAt ?? 0) - Math.max(x.b.fileModifiedAt ?? 0, x.b.createdAt ?? 0))
}

// 按筛选条件过滤收件箱
export function computeFilteredInbox(
  inbox: InboxItem[],
  fieldFilter: 'all' | 'ripe' | 'raw' | 'picked',
  ripeSet: Set<string>,
  fieldPicked: string[],
): InboxItem[] {
  if (fieldFilter === 'ripe') return inbox.filter(({ b }) => ripeSet.has(b.id))
  if (fieldFilter === 'raw') return inbox.filter(({ b }) => !ripeSet.has(b.id))
  if (fieldFilter === 'picked') return inbox.filter(({ b }) => fieldPicked.includes(b.id))
  return inbox
}

// 收件箱按主题分组（智能分批用）
export function computeInboxGroups(
  filteredInbox: InboxItem[],
): { theme: string; items: InboxItem[] }[] {
  const map = new Map<string, InboxItem[]>()
  for (const it of filteredInbox) {
    const key = it.b.theme || '未分类'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(it)
  }
  return Array.from(map.entries()).map(([theme, items]) => ({ theme, items }))
}

// 计算健康分映射（牧场入池条件前置）
export function computeHealthScoreMap(
  activeBlocks: HighlightBlock[],
): Map<string, number> {
  const m = new Map<string, number>()
  for (const b of activeBlocks) {
    try { m.set(b.id, calculateHealthMetrics(b, b.referenceCount ?? 0).healthScore) } catch (_) { m.set(b.id, 0) }
  }
  return m
}

// 挑选/取消挑选到田野：返回新的 pasture 数据（纯计算，副作用由调用方执行）
export function computeNextFieldPicked(
  pd: PastureData,
  fieldPicked: string[],
  id: string,
): PastureData {
  const has = fieldPicked.includes(id)
  return { ...pd, fieldPicked: has ? fieldPicked.filter((x) => x !== id) : [...fieldPicked, id] }
}

// 入牧场补丁：返回新的 pasture 数据（pastureIds + taskDoneIds 去重合并）
export function computeEnterPasturePatch(
  pd: PastureData,
  pastureIds: string[],
  id: string,
): PastureData {
  return {
    ...pd,
    pastureIds: Array.from(new Set([...pastureIds, id])),
    taskDoneIds: Array.from(new Set([...pd.taskDoneIds, id])),
    // 单卡入牧场同时清成熟标记：与「批量成熟入牧场」「定时自动入牧场」一致，
    // 否则 ripeMark 残留会让该卡继续留在农场「待晋升缓冲区」，造成"两边都有等待晋升"的错乱
    ripeMarks: (pd.ripeMarks ?? []).filter((r) => r.id !== id),
  }
}

// 解析自动入牧场天数输入：空串视为使用默认；NaN 视为非法（ok=false）
export interface ParsedAutoDays { value: number; ok: boolean; isEmpty: boolean }
export function parseAutoRipenDays(
  raw: string,
  defaultRipenDays: number,
): ParsedAutoDays {
  const s = (raw ?? '').trim()
  if (s === '') return { value: 0, ok: true, isEmpty: true }
  const n = Math.max(1, Math.floor(Number(s)))
  if (Number.isNaN(n)) return { value: 0, ok: false, isEmpty: false }
  return { value: n, ok: true, isEmpty: false }
}

// 定时自动入牧场：返回已到期的成熟卡 id 列表（纯计算，不落盘）
export function computeDueRipeMarks(pd: PastureData, days: number): string[] {
  if (days <= 0) return []
  const due = (pd.ripeMarks ?? []).filter((r: RipeMark) => Date.now() - r.at >= days * 86400000)
  return due.map((r) => r.id)
}

// 定时自动入牧场补丁：把到期卡并入 pasture（纯计算）
export function computeAutoPasturePatch(pd: PastureData, ids: string[]): PastureData {
  if (ids.length === 0) return pd
  return {
    ...pd,
    pastureIds: Array.from(new Set([...(pd.pastureIds ?? []), ...ids])),
    ripeMarks: (pd.ripeMarks ?? []).filter((r) => !ids.includes(r.id)),
    taskDoneIds: Array.from(new Set([...pd.taskDoneIds, ...ids])),
  }
}

// 牧场·待分流口径：池内卡里既没进工坊队列、也没挂集市引用牌的部分 —— 全库唯一待处理真源。
// 抽成纯函数供多处复用（知识田野视图 / 时光信面板 / 后续中转站），避免各算一套数字打架。
export function computePendingDispatchIds(
  reserve: HighlightBlock[],
  workshopQueueIds: Set<string>,
  tradeIds: Set<string>,
): string[] {
  return reserve
    .filter((b) => !workshopQueueIds.has(b.id) && !tradeIds.has(b.id))
    .map((b) => b.id)
}
