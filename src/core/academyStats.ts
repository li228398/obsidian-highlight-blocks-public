import { stripTagNamespace } from './tagNamespace'
import type { HighlightBlock } from '../types'

// 院徽图标池（按专业顺序循环取用，与弹窗/主面板共用，保证视觉一致）
export const PROF_ICONS = ['🏛️', '🌌', '🔭', '📜', '⚗️', '🎨', '🏺', '🌿', '⚖️', '🎼', '🗺️', '💡', '🧭', '🪐']

export function getGradeColor(g: string): string {
  switch (g) {
    case 'A+': return '#ca8a04'
    case 'A': return '#16a34a'
    case 'A-': return '#0891b2'
    case 'B': return '#6b7280'
    default: return '#9ca3af'
  }
}

export function getBuildColor(b: string): string {
  if (b === '王牌专业') return '#ca8a04'
  if (b === '重点专业') return '#7c3aed'
  return '#3b82f6'
}

export function getDegreeIcon(d: string): string {
  if (d === '博士') return '🎓'
  if (d === '硕士') return '📜'
  return '📘'
}

// 今天 0 点起（与小镇公告口径一致）
const now = new Date()
const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
export const isTodayNew = (b: HighlightBlock) =>
  !!b.createdAt && new Date(b.createdAt).getTime() >= todayStart.getTime()
export const isTodayActive = (b: HighlightBlock) =>
  !!b.lastModifiedAt && b.lastModifiedAt !== b.createdAt && new Date(b.lastModifiedAt).getTime() >= todayStart.getTime()

export interface TopicStat {
  name: string
  count: number
  todayNew: number
  todayActive: number
  avgRating: number
  subDirs: { name: string; count: number }[]
  repScholars: { title: string; count: number; degree: string }[]
  coMajors: string[]
  score: number
  buildLevel: string
  icon: string
  grade: string
  heat: number
}

/**
 * 一级领域两两共现（「辅修」关系）。
 * 按块去重：同一块即使打了两个同根标签，该领域也只参与一次配对。
 * 抽成独立导出，供「标签分布」与 computeTopicStats 共用同一份口径。
 */
export function computeDomainCooccurrence(blocks: HighlightBlock[]): Array<{ a: string; b: string; count: number }> {
  const counts = new Map<string, number>()
  blocks.forEach(b => {
    const roots = Array.from(new Set((b.tags || []).map((t: string) => stripTagNamespace(t).split('/')[0])))
    for (let i = 0; i < roots.length; i++) {
      for (let j = i + 1; j < roots.length; j++) {
        const key = `${roots[i]}+${roots[j]}`
        counts.set(key, (counts.get(key) || 0) + 1)
      }
    }
  })
  return Array.from(counts.entries())
    .map(([key, count]) => {
      const split = key.indexOf('+')
      return { a: key.slice(0, split), b: key.slice(split + 1), count }
    })
    .sort((x, y) => y.count - x.count)
}

/**
 * 计算「专业画像」：每个一级标签（兴趣领域）的专业维度统计。
 * 弹窗（专业卡片网格 / 专业主页 / 选专业向导）与主视图折叠面板（专业院系一览）共用，
 * 保证学科评估、建设等级、报考热度口径一致。
 * 隐喻借鉴大学「专业 / 学科评估 / 学位」，文案仍保持小镇学院风格。
 *
 * 2026-11-10 口径统一：count 一律按「块」去重，不再按标签路径出现次数累加。
 * 一个块同时打「编程/前端」+「编程/后端」，「编程」仍只算 1 位居民 —— 否则
 * 院系列表的人数会大于展开后 members 的「在读 N」，多标签越用越离谱。
 */
export function computeTopicStats(blocks: HighlightBlock[]): TopicStat[] {
  // 标签树：同一块对同一 path 只计一次（用 seen 去重，与 buildTagHierarchy 同口径）
  const tagTree: Record<string, any> = {}
  blocks.forEach(b => {
    const seen = new Set<string>()
    ;(b.tags || []).forEach(tagPath => {
      const parts = stripTagNamespace(tagPath).split('/')
      let acc = ''
      let current = tagTree
      parts.forEach((part) => {
        acc = acc ? acc + '/' + part : part
        if (!current[part]) current[part] = { _count: 0, _children: {}, _representatives: [] as string[] }
        if (!seen.has(acc)) {
          seen.add(acc)
          current[part]._count++
          if (b.title) current[part]._representatives.push(b.title)
        }
        current = current[part]._children
      })
    })
  })

  const firstLevelTags = Object.entries(tagTree)
    .map(([name, data]: [string, any]) => ({ name, count: data._count }))
    .sort((a, b) => b.count - a.count)

  const topCooccurrences = computeDomainCooccurrence(blocks).slice(0, 30)

  // 每个居民在每个一级专业下的 block 数（用于学位评定）：同块同根多标签只算一次
  const residentCountByTopic: Record<string, Record<string, number>> = {}
  blocks.forEach(b => {
    const title = b.title || '未命名居民'
    const roots = new Set((b.tags || []).map((t: string) => stripTagNamespace(t).split('/')[0]))
    roots.forEach(root => {
      if (!residentCountByTopic[root]) residentCountByTopic[root] = {}
      residentCountByTopic[root][title] = (residentCountByTopic[root][title] || 0) + 1
    })
  })

  const raw = firstLevelTags.map(({ name, count }, idx) => {
    const members = blocks.filter(b => (b.tags || []).some(t => t === name || t.startsWith(name + '/')))
    const todayNew = members.filter(isTodayNew).length
    const todayActive = members.filter(isTodayActive).length
    const rated = members.filter(m => typeof m.userRating === 'number')
    const avgRating = rated.length > 0 ? rated.reduce((s, m) => s + (m.userRating || 0), 0) / rated.length : 0
    const children = tagTree[name]?._children
      ? Object.entries(tagTree[name]._children)
        .sort(([, a]: [string, any], [, b]: [string, any]) => b._count - a._count)
        .slice(0, 6)
        .map(([cn, cd]: [string, any]) => ({ name: cn, count: cd._count }))
      : []
    const reps = (residentCountByTopic[name]
      ? Object.entries(residentCountByTopic[name]).sort((a, b) => b[1] - a[1]).slice(0, 4)
      : []) as [string, number][]
    const repScholars = reps.map(([title, c]) => ({
      title,
      count: c,
      degree: c >= 5 ? '博士' : c >= 3 ? '硕士' : '学士'
    }))
    const coMajors = topCooccurrences
      .filter(c => c.a === name || c.b === name)
      .map(c => (c.a === name ? c.b : c.a))
      .slice(0, 3)
    const score = count * 1.0 + (todayNew + todayActive) * 3 + avgRating * count * 0.6
    const buildLevel = count >= 20 ? '王牌专业' : count >= 5 ? '重点专业' : '新兴专业'
    return {
      name, count, todayNew, todayActive, avgRating,
      subDirs: children, repScholars, coMajors, score, buildLevel,
      icon: PROF_ICONS[idx % PROF_ICONS.length],
      grade: '' as string, heat: 0
    }
  })

  // 学科评估等级（相对排名分桶，借鉴 ABC 制；头部特优且规模大→A+）
  const maxScore = Math.max(...raw.map(t => t.score), 1)
  const maxHeat = Math.max(...raw.map(x => x.todayNew * 2 + x.todayActive), 1)
  raw.forEach((t, i) => {
    const rankRatio = i / Math.max(raw.length - 1, 1)
    let grade: string
    if (t.count >= 20 && t.score >= maxScore * 0.8) grade = 'A+'
    else if (rankRatio < 0.25) grade = 'A'
    else if (rankRatio < 0.5) grade = 'A-'
    else if (rankRatio < 0.75) grade = 'B'
    else grade = 'C'
    t.grade = grade
    t.heat = (t.todayNew * 2 + t.todayActive) / maxHeat
  })

  return raw
}
