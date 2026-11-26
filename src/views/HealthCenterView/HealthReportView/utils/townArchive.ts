/**
 * 小镇档案（2026-11-10）：把全镇现状 + 现成历史拼成一份「可回看」的档案。
 *
 * 用户拍板：常驻、可回看、**不导出**，且不新增任何持久化。
 * 所以历史直接复用两处**已有的**数据，不写 data.json、不做每日快照：
 *   - cache.healthSnapshots：每次重算留下的体检快照（最近约 11 条），这是真正的时间序列
 *   - cache.townAge / blocks.createdAt：建镇日与按月新增
 *   - utils/chronicle.buildChronicle：已有的编年史叙事（快照 + 搬离 + 建镇 + 当下）
 * 全部只读，零副作用；「回看」的粒度由面板切 3 / 6 / 12 个月控制。
 */
import type { HighlightBlock, DeletedBlockRecord } from '../../../../types.ts'
import type { CacheData } from '../types'
import { buildChronicle } from './chronicle'
import type { ChronicleEntry } from './chronicle'

// 日期格式只有一份实现，档案 / 社区档案共用（SSOT，别复制）
export { formatArchiveDate } from './communityArchive'

export interface TownSnapshotPoint {
  date: string
  health: number
  population: number
  excellent: number
}

export interface TownArchiveData {
  labels: string[]
  keys: string[]
  monthlyNew: number[]
  monthlyActive: number[]
  foundedAt: number | null
  townDays: number
  snapshots: TownSnapshotPoint[]
  /** 最近两次快照的心情 / 人口差，不足两条时为 null（不伪造趋势） */
  healthDelta: number | null
  populationDelta: number | null
  chronicle: ChronicleEntry[]
  datedBlocks: number
  hasTimeline: boolean
}

export function buildTownArchive(opts: {
  blocks: HighlightBlock[]
  cache: CacheData
  deletedBlocks: DeletedBlockRecord[]
  months?: number
  now?: number
}): TownArchiveData {
  const { blocks, cache, deletedBlocks } = opts
  const months = opts.months ?? 12
  const now = opts.now ?? Date.now()

  const anchor = new Date(now)
  anchor.setDate(1)
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1)
    keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
  }
  const labels = keys.map(k => `${Number(k.slice(5))}月`)
  const keyIndex = new Map(keys.map((k, i) => [k, i]))
  const monthlyNew = Array<number>(months).fill(0)
  const monthlyActive = Array<number>(months).fill(0)

  let foundedAt: number | null = null
  let datedBlocks = 0

  const bucketOf = (ts: number): number | undefined => {
    const d = new Date(ts)
    return keyIndex.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  blocks.forEach(b => {
    const created = b.createdAt || 0
    if (created > 0) {
      datedBlocks++
      if (foundedAt === null || created < foundedAt) foundedAt = created
      const i = bucketOf(created)
      if (i !== undefined) monthlyNew[i]++
    }
    const modified = b.lastModifiedAt || b.updatedAt || created || 0
    if (modified > 0) {
      const i = bucketOf(modified)
      if (i !== undefined) monthlyActive[i]++
    }
  })

  const snapshots: TownSnapshotPoint[] = (cache.healthSnapshots || [])
    .filter(s => !!s?.date)
    .map(s => ({
      date: s.date,
      health: Math.round(s.overallHealth || 0),
      population: s.population || 0,
      excellent: s.excellentCount || 0,
    }))

  const last = snapshots.length >= 1 ? snapshots[snapshots.length - 1] : null
  const prev = snapshots.length >= 2 ? snapshots[snapshots.length - 2] : null

  const chronicle = buildChronicle({
    healthSnapshots: snapshots.map(s => ({ date: s.date, overallHealth: s.health, population: s.population })),
    deletedBlocks: deletedBlocks || [],
    blocks,
    population: cache.population || blocks.length,
    excellentCount: cache.excellentCount || 0,
  })

  return {
    labels,
    keys,
    monthlyNew,
    monthlyActive,
    foundedAt,
    townDays: cache.townAge || (foundedAt !== null ? Math.max(1, Math.floor((now - foundedAt) / 86400_000)) : 0),
    snapshots,
    healthDelta: last && prev ? last.health - prev.health : null,
    populationDelta: last && prev ? last.population - prev.population : null,
    chronicle,
    datedBlocks,
    hasTimeline: datedBlocks > 0,
  }
}

/** 按面板选中的回看范围裁出最近 N 个月（不改原数组） */
export function sliceArchiveMonths(archive: TownArchiveData, count: number) {
  return {
    labels: archive.labels.slice(-count),
    monthlyNew: archive.monthlyNew.slice(-count),
    monthlyActive: archive.monthlyActive.slice(-count),
  }
}
