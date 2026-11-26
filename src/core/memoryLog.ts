// 时光档案：纯数据层（零 Obsidian/React 依赖，可单测）。
// 负责事件 schema 定义、旬聚合纯函数、时间戳防御。写盘在 services/memoryService。

import { dateKeyOf } from './streamSampler'

/** 实质交互事件类型白名单（仅这些会被记录，纯浏览/打开视图不记） */
export type MemoryLogKind =
  | 'collect' // 首次采集入库
  | 'edit' // 修订正文
  | 'merge' // 合并孪生块
  | 'favorite' // 收藏
  | 'star' // 星标
  | 'rate' // 评分
  | 'tag' // 修改标签/主题
  | 'cite' // 标记计划引用
  | 'reference' // 建立引用
  | 'export' // 导出/复制
  | 'roam' // 漫游抽到（与块重逢）
  | 'review' // fsrs 复习
  | 'delete' // 删除块
  | 'theme' // 主题管理：创新/改名/改色/删除主题（主要功能模块实质交互）
  | 'structure' // 引用结构：计划引用归入方向/决定引用（知识田野·集市）
  | 'workshop' // 工坊合成：牧场合成新文章
  | 'mood' // 居民日记：健康小镇写随笔
  | 'health' // 健康自检：体检/重新扫描引用等维护动作
  | 'dwell' // 视图停留：在本插件某视图的一次有效停留（使用节奏 / 阅读时长）

export const MEMORY_LOG_KINDS: MemoryLogKind[] = [
  'collect', 'edit', 'merge', 'favorite', 'star', 'rate', 'tag',
  'cite', 'reference', 'export', 'roam', 'review', 'delete',
  'theme', 'structure', 'workshop', 'mood', 'health', 'dwell',
]

/** 单条事件记录（落盘形态，按天文件） */
export interface MemoryLogEntry {
  ts: number // 毫秒时间戳
  kind: MemoryLogKind
  blockId?: string // 可回跳；删除后失效
  brief: string // 纯行为摘要，不复制正文
}

/** 单天聚合（复用 groupByDay 思路，但针对日志而非块） */
export interface MemoryLogDay {
  dateKey: string // YYYY-MM-DD
  entries: MemoryLogEntry[]
}

/** 旬聚合单元 */
export interface MemoryLogDecade {
  year: number
  month: number // 1-12
  decade: 0 | 1 | 2 // 0=上旬(1-10) 1=中旬(11-20) 2=下旬(21-月末)
  label: string // 如 "2026-08 上旬"
  days: MemoryLogDay[]
  total: number // 本旬事件总数
}

/** schema guard：手写、零依赖、不抛不删。非法返回 null。 */
export function guardMemoryLogEntry(raw: any): MemoryLogEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const ts = typeof raw.ts === 'number' ? raw.ts : Number(raw.ts)
  if (!Number.isFinite(ts) || ts <= 0) return null
  if (!MEMORY_LOG_KINDS.includes(raw.kind)) return null
  if (typeof raw.brief !== 'string' || !raw.brief) return null
  const entry: MemoryLogEntry = { ts, kind: raw.kind as MemoryLogKind, brief: raw.brief }
  if (typeof raw.blockId === 'string' && raw.blockId) entry.blockId = raw.blockId
  return entry
}

/** 判定某天属于哪个旬（受月份天数影响，非各 10 天） */
export function decadeOfDay(dayOfMonth: number): 0 | 1 | 2 {
  if (dayOfMonth <= 10) return 0
  if (dayOfMonth <= 20) return 1
  return 2
}

export function decadeLabel(year: number, month: number, decade: 0 | 1 | 2): string {
  const dn = ['上旬', '中旬', '下旬'][decade]
  return `${year}-${String(month).padStart(2, '0')} ${dn}`
}

/**
 * 把（已含 entries 的）按天聚合结果聚合成旬。
 * 入参 days 已按 dateKey 分好组；本函数仅做旬划分与统计。
 * dateKeyOf 的年份合理性校验已保证 'unknown' 组被隔离。
 */
export function groupLogsByDecade(days: MemoryLogDay[]): MemoryLogDecade[] {
  const map = new Map<string, MemoryLogDecade>()
  for (const d of days) {
    if (d.dateKey === 'unknown') continue // 非法日期不进时间轴
    const parts = d.dateKey.split('-')
    const year = parseInt(parts[0], 10)
    const month = parseInt(parts[1], 10)
    const day = parseInt(parts[2], 10)
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) continue
    const decade = decadeOfDay(day)
    const key = `${year}-${month}-${decade}`
    let bucket = map.get(key)
    if (!bucket) {
      bucket = { year, month, decade, label: decadeLabel(year, month, decade), days: [], total: 0 }
      map.set(key, bucket)
    }
    bucket.days.push(d)
    bucket.total += d.entries.length
  }
  // 按时间正序：年→月→旬
  return Array.from(map.values()).sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year
    if (a.month !== b.month) return a.month - b.month
    return a.decade - b.decade
  })
}

/** 每天厚度阶梯（事件多的日子更「厚」），与地层厚度阶梯一致 */
export function dayThickness(entryCount: number): number {
  if (entryCount <= 2) return 28
  if (entryCount <= 5) return 44
  if (entryCount <= 10) return 64
  return 80
}

/** 由 MemoryLogEntry 列表先按天分组，再聚合成旬（一站式纯函数，供 memoryService 调用） */
export function buildDecadesFromEntries(entries: MemoryLogEntry[]): MemoryLogDecade[] {
  const byDay = new Map<string, MemoryLogDay>()
  for (const e of entries) {
    const dateKey = dateKeyOf(e.ts) // 复用 streamSampler 防御（秒级/年份校验）
    let day = byDay.get(dateKey)
    if (!day) {
      day = { dateKey, entries: [] }
      byDay.set(dateKey, day)
    }
    day.entries.push(e)
  }
  const days: MemoryLogDay[] = Array.from(byDay.values()).sort((a, b) =>
    a.dateKey === 'unknown' ? 1 : b.dateKey === 'unknown' ? -1 : a.dateKey.localeCompare(b.dateKey)
  )
  return groupLogsByDecade(days)
}
