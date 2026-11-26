/**
 * 潜主题发现（矿脉第三个页签 · 2026-10-20 从「建议单开视图」降级并入矿脉）
 *
 * ## 它回答的问题
 * 你摘了几百块，标签是随手打的，但从没人告诉你：「A / B / C 这三个标签老是一起出现，
 * 其实它们是一个东西，你该建一个主题了。」—— 这就是共现聚类的用武之地。
 *
 * ## 算法（三句话）
 * 1. **共现**：同一块卡片里同时出现的两个标签，算一次共现。
 * 2. **强关联**：共现次数 ≥3，且支持度 `共现数 / 两个标签中出现较少的次数 ≥ 0.5`
 *    —— 后者很关键，否则"高频标签 × 低频标签"会被误判成强关联。
 * 3. **并查集聚类**：把强关联的标签连成簇，簇内 ≥3 个标签才建议建主题。
 *
 * ## 为什么不自动建
 * 主题是用户的分类意志，机器只能"提"不能"定"。这里只产出建议 + 涉及哪些块，
 * 建不建、叫什么名字，由用户在卡片上决定。零写入、零迁移。
 */
import type { HighlightBlock } from '../../types'

export interface ThemeSuggestion {
  /** 建议作为同一主题的标签簇（按出现频次降序） */
  tags: string[]
  /** 簇内所有强关联标签对的共现次数之和 */
  pairCount: number
  /** 平均支持度 0..1（越高说明这几个标签越"绑在一起"） */
  support: number
  /** 同时含簇内任意两个标签的卡片 id（用于预览/批量操作） */
  blockIds: string[]
  /** 举例：一条代表卡片标题 */
  sampleTitle: string
}

export interface LatentThemeOptions {
  /** 一对标签至少共现几次才算强关联 */
  minPairCooccur?: number
  /** 支持度阈值 */
  minSupport?: number
  /** 簇内至少几个标签才值得建议 */
  minClusterSize?: number
  /** 最多给几条建议 */
  maxSuggestions?: number
}

const DEFAULT_OPTS: Required<LatentThemeOptions> = {
  minPairCooccur: 3,
  minSupport: 0.5,
  minClusterSize: 3,
  maxSuggestions: 8,
}

/** 并查集 */
class DSU {
  private parent = new Map<string, string>()
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x)
    let p = this.parent.get(x)!
    if (p === x) return x
    p = this.find(p)
    this.parent.set(x, p)
    return p
  }
  union(a: string, b: string): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }
}

/** 标签规范化：去首尾空白与开头的 # */
function normTag(t: string): string {
  return String(t ?? '').trim().replace(/^#+/, '').trim()
}

export function findLatentThemes(
  blocks: HighlightBlock[],
  opts: LatentThemeOptions = {},
): ThemeSuggestion[] {
  const o = { ...DEFAULT_OPTS, ...opts }

  // 1. 每块的标签集合（去重、规范化）
  const perBlock: { id: string; title: string; tags: string[] }[] = []
  const freq = new Map<string, number>()
  for (const b of blocks) {
    const tags = Array.from(new Set((b.tags ?? []).map(normTag).filter(t => t.length > 0)))
    if (tags.length < 2) continue
    perBlock.push({ id: b.id, title: b.title || (b.content ?? '').slice(0, 24), tags })
    for (const t of tags) freq.set(t, (freq.get(t) ?? 0) + 1)
  }

  // 2. 标签对共现
  const pair = new Map<string, number>()
  for (const { tags } of perBlock) {
    for (let i = 0; i < tags.length; i++) {
      for (let j = i + 1; j < tags.length; j++) {
        const key = tags[i] < tags[j] ? `${tags[i]}\u0000${tags[j]}` : `${tags[j]}\u0000${tags[i]}`
        pair.set(key, (pair.get(key) ?? 0) + 1)
      }
    }
  }

  // 3. 过滤强关联 + 并查集
  const dsu = new DSU()
  const strongPairs: { a: string; b: string; count: number; support: number }[] = []
  for (const [key, count] of pair) {
    if (count < o.minPairCooccur) continue
    const [a, b] = key.split('\u0000')
    const fa = freq.get(a) ?? 0
    const fb = freq.get(b) ?? 0
    if (fa === 0 || fb === 0) continue
    const support = count / Math.min(fa, fb)
    if (support < o.minSupport) continue
    strongPairs.push({ a, b, count, support })
    dsu.union(a, b)
  }
  if (strongPairs.length === 0) return []

  // 4. 聚成簇
  const clusters = new Map<string, string[]>()
  for (const p of strongPairs) {
    for (const tag of [p.a, p.b]) {
      const root = dsu.find(tag)
      const arr = clusters.get(root) ?? []
      if (!arr.includes(tag)) arr.push(tag)
      clusters.set(root, arr)
    }
  }

  const existingThemes = new Set(blocks.map(b => normTag(b.theme ?? '')).filter(Boolean))

  const out: ThemeSuggestion[] = []
  for (const tags of clusters.values()) {
    if (tags.length < o.minClusterSize) continue
    // 簇内已有两个以上标签就是现成主题 → 不需要再建议
    const already = tags.filter(t => existingThemes.has(t)).length
    if (already >= 2) continue

    const tagSet = new Set(tags)
    let pairCount = 0
    let supportSum = 0
    let supportN = 0
    for (const p of strongPairs) {
      if (tagSet.has(p.a) && tagSet.has(p.b)) {
        pairCount += p.count
        supportSum += p.support
        supportN++
      }
    }

    // 涉及卡片：至少含簇内 2 个标签
    const blockIds: string[] = []
    let sampleTitle = ''
    for (const rec of perBlock) {
      const hit = rec.tags.filter(t => tagSet.has(t)).length
      if (hit >= 2) {
        blockIds.push(rec.id)
        if (!sampleTitle) sampleTitle = rec.title
      }
    }
    if (blockIds.length === 0) continue

    out.push({
      tags: [...tags].sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0)),
      pairCount,
      support: supportN > 0 ? supportSum / supportN : 0,
      blockIds,
      sampleTitle,
    })
  }

  return out
    .sort((a, b) => b.pairCount - a.pairCount || b.blockIds.length - a.blockIds.length)
    .slice(0, o.maxSuggestions)
}
