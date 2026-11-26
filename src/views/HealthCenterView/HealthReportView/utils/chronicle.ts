import { HighlightBlock, DeletedBlockRecord } from '../../../../types.ts'

/**
 * 小镇编年史 · 叙事化时间线（第二阶段备选 ⑦）。
 * 数据源：healthSnapshots（最近历次体检，最多约 11 条）+ deletedBlocks（搬离记录）+ blocks（建镇日 / 当前人口）。
 * 把多源事件按时间归并成一条「小镇从建镇到当下」的叙事编年史。
 * 注意：healthSnapshots 仅在每次重算时保留最近 11 条（见 index.tsx），故编年史偏「近期」而非真实年度全史，
 * 因此融合建镇日与当前里程碑，让时间线首尾完整、不显单薄。
 * 严守「小镇视图不混复习」约束：只基于居民/社区派生事件。
 */

export interface ChronicleEntry {
  ts: number
  year: number
  emoji: string
  title: string
  desc: string
  kind: 'founded' | 'snapshot' | 'departed' | 'milestone'
}

export function buildChronicle(opts: {
  healthSnapshots: Array<{ date?: string; overallHealth?: number; population?: number }>
  deletedBlocks: DeletedBlockRecord[]
  blocks: HighlightBlock[]
  population: number
  excellentCount: number
}): ChronicleEntry[] {
  const entries: ChronicleEntry[] = []

  // 建镇日：最早 createdAt
  const createdAts = (opts.blocks || []).map(b => b.createdAt || 0).filter(Boolean)
  if (createdAts.length) {
    const founded = Math.min(...createdAts)
    entries.push({
      ts: founded, year: new Date(founded).getFullYear(), emoji: '🏡',
      title: '小镇奠基', desc: '第一位居民搬入，小镇的故事由此开始。', kind: 'founded',
    })
  }

  // 历次体检快照
  ;(opts.healthSnapshots || []).forEach(s => {
    const ts = s.date ? new Date(s.date).getTime() : 0
    if (!ts) return
    const health = Math.round(s.overallHealth || 0)
    entries.push({
      ts, year: new Date(ts).getFullYear(), emoji: '🩺',
      title: `全镇体检 · 心情 ${health}`,
      desc: `居民平均心情 ${health} 分，共 ${s.population || 0} 位在册。`,
      kind: 'snapshot',
    })
  })

  // 居民离别（搬离）
  ;(opts.deletedBlocks || []).forEach(d => {
    const ts = d.deletedAt || 0
    if (!ts) return
    const base = `「${d.title || '无名居民'}」离开了小镇`
    const tail = d.theme ? `，原居「${d.theme}」` : ''
    entries.push({
      ts, year: new Date(ts).getFullYear(), emoji: '👋',
      title: `居民离别 · ${d.title || '无名'}`,
      desc: d.farewellMessage || `${base}${tail}。`,
      kind: 'departed',
    })
  })

  // 当下里程碑（最新节点，让时间线收束于此刻）
  if (opts.population > 0) {
    const now = Date.now()
    entries.push({
      ts: now, year: new Date(now).getFullYear(), emoji: '🌟',
      title: '当下小镇',
      desc: `现有 ${opts.population} 位居民${opts.excellentCount > 0 ? `，其中 ${opts.excellentCount} 位优质` : ''}。`,
      kind: 'milestone',
    })
  }

  return entries.sort((a, b) => a.ts - b.ts)
}
