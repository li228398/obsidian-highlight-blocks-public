import { stripTagNamespace } from '../../../../core/tagNamespace'
/**
 * 学院洞察（2026-11-10）：标签层级树 / 分布 / 时间变化。
 *
 * 设计前提（用户 2026-11-10 指出）：一个高亮块只有一个 theme（社区归属），
 * 但可以有多个 tags，且 tags 用 '/' 表达任意深度的层级。所以学院不能像社区那样
 * 做成「一个块归一个组」的扁平名单，必须按「多值 + 层级」来呈现。
 *
 * 三条硬约束：
 *  1) 纯派生，零持久化 —— 只读块的 createdAt / tags，不写 data.json、不做每日快照。
 *  2) 一律按「块」去重计数，与 academyStats.computeTopicStats 同口径：
 *     一个块同时打「编程/前端」+「编程/后端」，「编程」仍算 1 位居民。
 *  3) 这里保留**原始标签路径**（不做公共根下沉）。院系列表为了可读性会折叠公共前缀，
 *     而「标签层级」要展示的恰恰是用户真实写下的路径，两者是不同视角，不互相覆盖。
 */
import type { HighlightBlock } from '../../../../types.ts'
import { computeDomainCooccurrence } from '../../../../core/academyStats'

export const TAG_SEP = '/'

export interface AcademyTagNode {
  /** 该层名字（不含父路径） */
  name: string
  /** 完整路径 */
  path: string
  /** 根 = 1 */
  depth: number
  /** 按块去重：拥有该路径或其子路径的块数。父节点 ≥ 任一子节点，但不等于子节点之和（多标签可重叠） */
  count: number
  children: AcademyTagNode[]
}

const parseParts = (raw: string): string[] =>
  raw.split(TAG_SEP).map(s => s.trim()).filter(Boolean)

/** 构建整镇原始标签层级树（纯函数）。深度不限，count 按块去重。 */
export function buildAcademyTagTree(blocks: HighlightBlock[]): AcademyTagNode[] {
  const index = new Map<string, AcademyTagNode>()
  const ensure = (path: string, name: string, depth: number): AcademyTagNode => {
    let node = index.get(path)
    if (!node) {
      node = { name, path, depth, count: 0, children: [] }
      index.set(path, node)
    }
    return node
  }

  blocks.forEach(b => {
    const seen = new Set<string>()
    ;(b.tags || []).forEach(raw => {
      let acc = ''
      parseParts(stripTagNamespace(raw)).forEach((name, i) => {
        acc = acc ? acc + TAG_SEP + name : name
        const node = ensure(acc, name, i + 1)
        if (!seen.has(acc)) { seen.add(acc); node.count++ }
      })
    })
  })

  index.forEach(node => {
    const i = node.path.lastIndexOf(TAG_SEP)
    if (i > 0) {
      const parent = index.get(node.path.slice(0, i))
      if (parent && !parent.children.includes(node)) parent.children.push(node)
    }
  })

  const sortRec = (n: AcademyTagNode) => {
    n.children.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    n.children.forEach(sortRec)
  }
  const roots = Array.from(index.values()).filter(n => n.depth === 1)
  roots.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  roots.forEach(sortRec)
  return roots
}

export interface TagDistribution {
  /** 各深度的路径种类数 + 至少写到该深度的块数（漏斗，直观看出「标签有多深」） */
  depths: Array<{ depth: number; paths: number; blocks: number }>
  maxDepth: number
  /** 每块标签数分布：0 / 1 / 2 / 3+ —— 学院与社区最本质的差别 */
  perBlock: Array<{ label: string; count: number }>
  /** 一级领域占比（按块去重）。多标签可重叠，总和可能 > 100% */
  shares: Array<{ name: string; count: number; pct: number }>
  /** 最常一起出现的领域对 */
  pairs: Array<{ a: string; b: string; count: number }>
  total: number
  tagged: number
  coverage: number
}

export function computeTagDistribution(blocks: HighlightBlock[], tree: AcademyTagNode[]): TagDistribution {
  const total = blocks.length
  let tagged = 0
  let maxDepth = 0
  const perBlock = [0, 0, 0, 0] // 0 / 1 / 2 / 3+
  const blocksAtDepth = new Map<number, Set<string>>()

  blocks.forEach(b => {
    const tags = (b.tags || []).filter(t => parseParts(t).length > 0)
    if (tags.length > 0) tagged++
    const slot = Math.min(tags.length, 3)
    perBlock[slot]++
    let deepest = 0
    tags.forEach(raw => {
      const d = parseParts(raw).length
      deepest = Math.max(deepest, d)
    })
    maxDepth = Math.max(maxDepth, deepest)
    for (let d = 1; d <= deepest; d++) {
      if (!blocksAtDepth.has(d)) blocksAtDepth.set(d, new Set())
      blocksAtDepth.get(d)!.add(b.id)
    }
  })

  const depthPaths = new Map<number, number>()
  const walk = (n: AcademyTagNode) => {
    depthPaths.set(n.depth, (depthPaths.get(n.depth) || 0) + 1)
    n.children.forEach(walk)
  }
  tree.forEach(walk)

  const depths: TagDistribution['depths'] = []
  for (let d = 1; d <= Math.max(maxDepth, 1); d++) {
    depths.push({
      depth: d,
      paths: depthPaths.get(d) || 0,
      blocks: blocksAtDepth.get(d)?.size || 0,
    })
  }

  const shares = tree
    .map(root => ({ name: root.name, count: root.count, pct: total > 0 ? Math.round(root.count / total * 100) : 0 }))
    .slice(0, 8)

  return {
    depths,
    maxDepth,
    perBlock: [
      { label: '0 个', count: perBlock[0] },
      { label: '1 个', count: perBlock[1] },
      { label: '2 个', count: perBlock[2] },
      { label: '3 个及以上', count: perBlock[3] },
    ],
    shares,
    pairs: computeDomainCooccurrence(blocks).slice(0, 6),
    total,
    tagged,
    coverage: total > 0 ? Math.round(tagged / total * 100) : 0,
  }
}

export type DomainTrend = 'rising' | 'falling' | 'steady' | 'dormant' | 'new'

export interface DomainTimeline {
  /** 显示用标签，如 ['6月', …, '11月'] */
  labels: string[]
  /** YYYY-MM，与 labels 同序 */
  keys: string[]
  series: Array<{
    name: string
    counts: number[]
    total: number
    delta: number
    trend: DomainTrend
  }>
  rising: string[]
  dormant: string[]
  /** 近 N 月有新增记录的块数（createdAt 缺失或过早的不计） */
  datedBlocks: number
}

/**
 * 按月分桶的领域新增走势。
 * 只看 createdAt（"这个方向什么时候开始被记"），不看修改时间 —— 否则一次批量补标签
 * 会把所有老领域都顶成「本月新兴」。无效 / 过早时间戳直接跳过，不挤进最早那一桶。
 */
export function computeDomainTimeline(
  blocks: HighlightBlock[],
  monthCount = 6,
  now = Date.now(),
): DomainTimeline {
  const anchor = new Date(now)
  anchor.setDate(1)
  const keys: string[] = []
  for (let i = monthCount - 1; i >= 0; i--) {
    const m = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1)
    keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
  }
  const labels = keys.map(k => `${Number(k.slice(5))}月`)
  const keySet = new Set(keys)

  const buckets = new Map<string, number[]>()
  let datedBlocks = 0
  blocks.forEach(b => {
    const t = b.createdAt
    if (!t || t <= 0) return
    const dt = new Date(t)
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
    if (!keySet.has(key)) return
    const col = keys.indexOf(key)
    const roots = new Set((b.tags || []).map(x => parseParts(x)[0]).filter(Boolean))
    if (roots.size === 0) return
    datedBlocks++
    roots.forEach(root => {
      if (!buckets.has(root)) buckets.set(root, Array(monthCount).fill(0))
      buckets.get(root)![col]++
    })
  })

  const series = Array.from(buckets.entries())
    .map(([name, counts]) => {
      const total = counts.reduce((s, n) => s + n, 0)
      const last = counts[counts.length - 1]
      const prev = counts.length > 1 ? counts[counts.length - 2] : 0
      const delta = last - prev
      const nonZero = counts.filter(n => n > 0).length
      let trend: DomainTrend
      if (last === 0 && nonZero > 0) trend = 'dormant'
      else if (nonZero === 1 && last > 0) trend = 'new'
      else if (delta > 0) trend = 'rising'
      else if (delta < 0) trend = 'falling'
      else trend = 'steady'
      return { name, counts, total, delta, trend }
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, 8)

  return {
    labels,
    keys,
    series,
    rising: series.filter(s => s.trend === 'rising' || s.trend === 'new').map(s => s.name),
    dormant: series.filter(s => s.trend === 'dormant').map(s => s.name),
    datedBlocks,
  }
}
