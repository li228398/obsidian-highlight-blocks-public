import { stripTagNamespace, getTagNamespaceRoots } from '../../../../core/tagNamespace'
// 标签层级与学科徽章工具（#话术优化）
// 小镇学院数据完全基于居民标签：每位居民可拥有多个标签（tags: string[]），
// 标签之间可能存在层级（用 '/' 分隔，如「编程/前端」「编程/后端」）。
// 本文件把「标签 → 层级树 / 学科徽章 / 数据驱动学习路径 / 主导领域」集中管理，
// 供学院折叠视图、学院详情、居民话术统一复用，取代分散的硬编码字符串。
import type { HighlightBlock } from '../../../../types.ts'

/** 标签层级分隔符（与既有数据约定一致） */
export const TAG_SEPARATOR = '/'

export interface TagNode {
  /** 该层标签名（不含父路径） */
  name: string
  /** 完整路径（含父级，用 TAG_SEPARATOR 连接） */
  path: string
  /** 出现频次：每有一位居民拥有该 path 即 +1 */
  count: number
  /** 层级深度（根=0） */
  depth: number
  /** 子标签 */
  children: TagNode[]
  /** 样例居民标题（最多 4 个） */
  representatives: string[]
}

const parseTagPath = (tag: string): string[] =>
  tag.split(TAG_SEPARATOR).map(s => s.trim()).filter(Boolean)

/**
 * 按 name 合并一组 TagNode（用于公共根前缀下沉后，把「被提升的子级」与「原有的同名根」聚合）。
 * 仅做根级与一层子级的稳健合并；更深的同名冲突属边角场景，保留两个 path 不强行合并。
 */
const mergeByName = (nodes: TagNode[]): TagNode[] => {
  const byName = new Map<string, TagNode>()
  for (const n of nodes) {
    const ex = byName.get(n.name)
    if (!ex) { byName.set(n.name, { ...n, children: [...n.children] }); continue }
    ex.count += n.count
    const repSet = new Set(ex.representatives)
    for (const r of n.representatives) {
      if (!repSet.has(r) && ex.representatives.length < 4) { ex.representatives.push(r); repSet.add(r) }
    }
    for (const c of n.children) {
      const ci = ex.children.find(x => x.path === c.path)
      if (ci) ci.count += c.count
      else ex.children.push({ ...c, children: [...c.children] })
    }
  }
  return [...byName.values()]
}

/** 构建整镇标签层级树（纯函数，零副作用）。同一 path 跨居民去重计数。 */
export const buildTagHierarchy = (blocks: HighlightBlock[]): TagNode[] => {
  const nodeIndex = new Map<string, TagNode>()
  const ensure = (path: string, name: string, depth: number): TagNode => {
    let n = nodeIndex.get(path)
    if (!n) {
      n = { name, path, count: 0, depth, children: [], representatives: [] }
      nodeIndex.set(path, n)
    }
    return n
  }

  blocks.forEach(b => {
    const title = b.title || ''
    const seen = new Set<string>()
    ;(b.tags || []).forEach(raw => {
      const parts = parseTagPath(stripTagNamespace(raw))
      let acc = ''
      parts.forEach((name, i) => {
        acc = acc ? acc + TAG_SEPARATOR + name : name
        const node = ensure(acc, name, i)
        if (!seen.has(acc)) { node.count++; seen.add(acc) }
        if (title && node.representatives.length < 4 && !node.representatives.includes(title)) {
          node.representatives.push(title)
        }
      })
    })
  })

  // 建立父子链接
  nodeIndex.forEach(node => {
    const idx = node.path.lastIndexOf(TAG_SEPARATOR)
    if (idx > 0) {
      const parent = nodeIndex.get(node.path.slice(0, idx))
      if (parent && !parent.children.includes(node)) parent.children.push(node)
    }
  })

  const sortRec = (n: TagNode) => {
    n.children.sort((a, b) => b.count - a.count)
    n.children.forEach(sortRec)
  }
  const roots = [...nodeIndex.values()].filter(n => !n.path.includes(TAG_SEPARATOR))
  roots.sort((a, b) => b.count - a.count)
  roots.forEach(sortRec)

  // ── 公共根前缀自动下沉 ──
  // 场景：几乎所有居民都挂在同一个父标签下（如统一 #高亮块/联邦、#高亮块/编程…），
  // 一级领域会塌缩成单一「高亮块」节点，真实领域被压到二级，导致主导领域、
  // 跨域拓展建议、学科徽章全部失效。检测到一个明显占多数的根且它有子级时，
  // 把下一层提升为一级领域，恢复区分度。仅影响聚合视图，不改动居民原始标签。
  // 2026-11-10：默认走 core/tagNamespace 的显式配置；只有用户把配置清空（=保留原始层级）
  // 时才回退到旧的「占比 60% 自动下沉」启发式，避免两套逻辑同时生效。
  if (roots.length > 0 && getTagNamespaceRoots().length === 0) {
    const sum = roots.reduce((a, r) => a + r.count, 0)
    let dominant = roots[0]
    for (const r of roots) if (r.count > dominant.count) dominant = r
    const prefix = dominant.path + TAG_SEPARATOR
    if (dominant.count >= sum * 0.6 && dominant.children.length > 0) {
      const lift = (n: TagNode): TagNode => ({
        ...n,
        path: n.path.startsWith(prefix) ? n.path.slice(prefix.length) : n.path,
        depth: n.depth - 1,
        children: n.children.map(lift)
      })
      const merged = mergeByName([
        ...dominant.children.map(lift),
        ...roots.filter(r => r !== dominant)
      ])
      merged.sort((a, b) => b.count - a.count)
      merged.forEach(sortRec)
      return merged
    }
  }

  return roots
}

// ───────────────────────── 学科徽章（领域 → emoji + 主题色） ─────────────────────────
// 集中管理，避免散落在视图内联。支持精确匹配 + 关键词模糊匹配 + 哈希兜底色。
const SUBJECT_BADGE_MAP: Record<string, { emoji: string; color: string }> = {
  '编程': { emoji: '💻', color: '#3b82f6' },
  '代码': { emoji: '💻', color: '#0ea5e9' },
  '开发': { emoji: '🛠️', color: '#0891b2' },
  '技术': { emoji: '⚙️', color: '#475569' },
  '写作': { emoji: '✍️', color: '#ca8a04' },
  '文章': { emoji: '📝', color: '#d97706' },
  '文学': { emoji: '📜', color: '#b45309' },
  '读书': { emoji: '📚', color: '#16a34a' },
  '阅读': { emoji: '📖', color: '#15803d' },
  '笔记': { emoji: '🗒️', color: '#65a30d' },
  '学习': { emoji: '🎓', color: '#7c3aed' },
  '设计': { emoji: '🎨', color: '#ec4899' },
  'UI': { emoji: '🖌️', color: '#db2777' },
  '视觉': { emoji: '👁️', color: '#e11d48' },
  '摄影': { emoji: '📷', color: '#9333ea' },
  '音乐': { emoji: '🎵', color: '#a855f7' },
  '影视': { emoji: '🎬', color: '#c026d3' },
  '游戏': { emoji: '🎮', color: '#7c3aed' },
  '美食': { emoji: '🍳', color: '#f97316' },
  '旅行': { emoji: '✈️', color: '#06b6d4' },
  '运动': { emoji: '🏃', color: '#22c55e' },
  '健康': { emoji: '💪', color: '#10b981' },
  '理财': { emoji: '💰', color: '#eab308' },
  '投资': { emoji: '📈', color: '#84cc16' },
  '情感': { emoji: '💗', color: '#f472b6' },
  '心理': { emoji: '🧠', color: '#6366f1' },
  '工作': { emoji: '💼', color: '#475569' },
  '项目': { emoji: '📋', color: '#0d9488' },
  '生活': { emoji: '🌿', color: '#4d7c0f' }
}
const SUBJECT_BADGE_PALETTE = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#ef4444', '#14b8a6']

export const getSubjectBadge = (name: string): { emoji: string; color: string } => {
  if (SUBJECT_BADGE_MAP[name]) return SUBJECT_BADGE_MAP[name]
  for (const key of Object.keys(SUBJECT_BADGE_MAP)) {
    if (name.includes(key) || key.includes(name)) return SUBJECT_BADGE_MAP[key]
  }
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return { emoji: '📘', color: SUBJECT_BADGE_PALETTE[hash % SUBJECT_BADGE_PALETTE.length] }
}

export interface LearningSuggestion {
  /** 一级领域 */
  domain: string
  emoji: string
  color: string
  /** 建议标题（数据驱动） */
  title: string
  /** 说明（引用真实标签名 / 真实人数） */
  detail: string
  /** 建议的具体子方向（如有） */
  subTag?: string
}

/**
 * 基于真实标签层级生成学习路径推荐（数据驱动，零硬编码话术模板）：
 *  1) 域内兄弟子标签被冷落 → 平衡建议（利用层级，如「编程」下「后端」偏少）；
 *  2) 冷门一级领域 → 跨域拓展建议；
 *  3) 建议不足时，用最热门领域兜底「深耕」。
 */
export const suggestLearningPaths = (blocks: HighlightBlock[], limit = 3): LearningSuggestion[] => {
  const roots = buildTagHierarchy(blocks)
  const total = blocks.length || 1
  const suggestions: LearningSuggestion[] = []
  const seenDomain = new Set<string>()

  const push = (s: LearningSuggestion) => {
    if (seenDomain.has(s.domain)) return
    seenDomain.add(s.domain)
    suggestions.push(s)
  }

  // 1) 域内兄弟子标签被冷落 → 平衡建议
  roots.forEach(root => {
    if (root.children.length >= 2) {
      const sorted = [...root.children].sort((a, b) => a.count - b.count)
      const min = sorted[0]
      const max = sorted[sorted.length - 1]
      if (min.count > 0 && min.count < max.count * 0.5) {
        const badge = getSubjectBadge(root.name)
        push({
          domain: root.name,
          emoji: badge.emoji,
          color: badge.color,
          subTag: min.path,
          title: `补全「${root.name}」版图`,
          detail: `「${root.name}」下常记「${max.name}」，但「${min.name}」仅 ${min.count} 位居民涉猎，不妨也探索。`
        })
      }
    }
  })

  // 2) 冷门一级领域 → 跨域拓展
  const sortedRoots = [...roots].sort((a, b) => a.count - b.count)
  sortedRoots.slice(0, 2).forEach(r => {
    if (r.count > 0 && r.count < total * 0.15) {
      const badge = getSubjectBadge(r.name)
      push({
        domain: r.name,
        emoji: badge.emoji,
        color: badge.color,
        title: `拓展新领域「${r.name}」`,
        detail: `目前仅 ${r.count} 位居民涉猎「${r.name}」，是个值得开垦的方向。`
      })
    }
  })

  // 3) 兜底：主流域「深耕」
  roots.slice(0, limit).forEach(r => {
    if (suggestions.length >= limit || seenDomain.has(r.name)) return
    const badge = getSubjectBadge(r.name)
    push({
      domain: r.name,
      emoji: badge.emoji,
      color: badge.color,
      title: `深耕「${r.name}」`,
      detail: `「${r.name}」是当前最热门方向（${r.count} 位居民），值得持续打磨。`
    })
  })

  return suggestions.slice(0, limit)
}

/** 取整镇 / 社区最热门的一级领域（用于话术引用，如「达成寄语」「学院概况」） */
export const getDominantDomain = (blocks: HighlightBlock[]): { name: string; count: number; emoji: string; color: string } | null => {
  const roots = buildTagHierarchy(blocks)
  if (!roots.length) return null
  const badge = getSubjectBadge(roots[0].name)
  return { name: roots[0].name, count: roots[0].count, emoji: badge.emoji, color: badge.color }
}
