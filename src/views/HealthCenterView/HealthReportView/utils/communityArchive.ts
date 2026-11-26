/**
 * 社区档案（2026-11-10）：把一份 CommunityData 变成「可回看」的档案数据。
 *
 * 硬约束（用户拍板）：常驻、可回看、**不导出**，且**不新增任何持久化历史**。
 * 所以「回看」全部从块自带的 createdAt / lastModifiedAt / updatedAt 现算：
 *   - 近 12 个月每月新增（这个社区什么时候热闹过）
 *   - 里程碑（开镇 / 最新入住 / 镇龄 / 近期活跃）
 *   - 最近 5 条动静（谁在什么时候动过）
 * 没有每日快照，也不写 data.json —— 与心情曲线 #4 的取舍一致。
 */
import type { CommunityData } from '../types'
import type { HighlightBlock } from '../../../../types.ts'

const DAY = 86400_000

export interface ArchiveMilestone {
  label: string
  value: string
  detail: string
}

export interface ArchiveRecent {
  block: HighlightBlock
  at: number
  kind: '新建' | '修改'
}

export interface CommunityArchive {
  /** 显示用月份标签，如 ['12月', …, '11月'] */
  labels: string[]
  keys: string[]
  /** 每月新增居民数 */
  monthlyNew: number[]
  milestones: ArchiveMilestone[]
  recent: ArchiveRecent[]
  activeLast7: number
  activeLast30: number
  datedBlocks: number
  /** 无人口时不伪造日期 */
  hasTimeline: boolean
}

export function formatArchiveDate(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function timeAgo(at: number, now: number): string {
  const diff = Math.max(0, now - at)
  if (diff < 60_000) return '刚刚'
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < DAY) return `${Math.floor(diff / (60 * 60_000))} 小时前`
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)} 天前`
  return formatArchiveDate(at)
}

export function buildCommunityArchive(
  community: CommunityData,
  months = 12,
  now = Date.now(),
): CommunityArchive {
  const blocks = community.blocks || []

  const anchor = new Date(now)
  anchor.setDate(1)
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1)
    keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
  }
  const labels = keys.map(k => `${Number(k.slice(5))}月`)
  const keySet = new Set(keys)
  const monthlyNew = Array<number>(months).fill(0)

  let datedBlocks = 0
  let oldestAt: number | null = null
  let newestAt: number | null = null
  // 只存标题字符串，不存块引用：forEach 回调里的赋值不会被 TS 传播到外层，
  // 外层再读块对象会被窄化成 never（实测 TS2339）。顺带少留一份块引用。
  let newestTitle = ''
  let activeLast7 = 0
  let activeLast30 = 0
  const touched: ArchiveRecent[] = []

  blocks.forEach(b => {
    const created = b.createdAt || 0
    if (created > 0) {
      datedBlocks++
      if (oldestAt === null || created < oldestAt) oldestAt = created
      if (newestAt === null || created > newestAt) {
        newestAt = created
        newestTitle = b.title || (b.content || '').slice(0, 12) || '一位居民'
      }
      const dt = new Date(created)
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
      if (keySet.has(key)) monthlyNew[keys.indexOf(key)]++
    }

    const modified = b.lastModifiedAt || b.updatedAt || created || 0
    if (modified > 0) {
      if (now - modified <= 7 * DAY) activeLast7++
      if (now - modified <= 30 * DAY) activeLast30++
      // 只创建没改过的块算「新建」，否则算「修改」
      touched.push({ block: b, at: modified, kind: modified === created ? '新建' : '修改' })
    }
  })

  touched.sort((a, b) => b.at - a.at)

  const milestones: ArchiveMilestone[] = []
  if (oldestAt !== null) {
    milestones.push({
      label: '开镇',
      value: formatArchiveDate(oldestAt),
      detail: `第一位居民入住，至今 ${Math.max(1, Math.floor((now - oldestAt) / DAY))} 天`,
    })
  }
  if (newestAt !== null) {
    milestones.push({ label: '最新入住', value: formatArchiveDate(newestAt), detail: newestTitle.trim() })
  }
  milestones.push({ label: '近 7 天动过', value: `${activeLast7} 位`, detail: '新建或改过都算' })
  milestones.push({ label: '近 30 天动过', value: `${activeLast30} 位`, detail: '看这个社区还在不在长' })

  return {
    labels,
    keys,
    monthlyNew,
    milestones,
    recent: touched.slice(0, 5),
    activeLast7,
    activeLast30,
    datedBlocks,
    hasTimeline: datedBlocks > 0,
  }
}
