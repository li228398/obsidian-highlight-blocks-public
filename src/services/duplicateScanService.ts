/**
 * 相似 / 重复检测 · 进阶版（回收站配套）
 * ------------------------------------------------------------------
 * 为什么不在 `flatDiff.clusterDuplicates` 上改：① 块数 >1500 直接跳过近似检测，而大库最需要精简；
 * ② 只有一档阈值 0.45，区分不出"几乎相同"与"只是相关"，不敢据此删；
 * ③ 只算 Jaccard，长度悬殊时天然偏低，识别不出**大块包含小块** —— 高亮块里最常见的重复形态
 *   （同一段话既摘完整版又摘摘录版），漏判等于漏掉一半可精简空间。
 *
 * 做法：MinHash + LSH 生成候选（近 O(n)）→ 候选边同时算 Jaccard 与**包含度** → 三档分类；
 * 只有 identical / near 参与并查集合并，related 单独成对不连锁（防链式假大组）。
 * n-gram 一律复用 `utils/similarity`（全仓唯一相似度来源），这里只做候选生成与组合。
 *
 * ⚠️ 召回局限（必须知道，否则会误以为漏判是 bug）：LSH 对**高相似**（≥0.7）召回接近 100%，
 * 越往低相似走召回越低。`related` 档因此是**尽力而为**（能报则报，不保证全报）；
 * `identical` / `near` 才是可依赖的两档 —— 回收站据此给建议，也只在这两档上给。
 */

import { normalizeText, charShingles, jaccardSets } from '../utils/similarity'

export interface DuplicateItem {
  id: string
  content: string
  title?: string
  filePath?: string
  lineNumber?: number
}

export type DuplicateKind = 'identical' | 'near' | 'related'

export interface DuplicateGroup {
  key: string
  kind: DuplicateKind
  memberIds: string[]
  similarity: number
  containment: number
  preview: string
}

export interface DuplicateScanOptions {
  bands?: number
  rowsPerBand?: number
  nearThreshold?: number
  relatedThreshold?: number
  identicalThreshold?: number
  identicalContainment?: number
  /** 达到该包含度判 near（识别"大包小"的摘录） */
  nearContainment?: number
  maxBucket?: number
}

export interface DuplicateScanStats {
  items: number
  candidates: number
  examined: number
  skippedBuckets: number
  scannedAt: number
}

export interface DuplicateScanResult {
  groups: DuplicateGroup[]
  stats: DuplicateScanStats
}

export const DEFAULT_DUP_OPTIONS: Required<DuplicateScanOptions> = {
  bands: 16,
  rowsPerBand: 4,
  nearThreshold: 0.7,
  relatedThreshold: 0.45,
  identicalThreshold: 0.9,
  identicalContainment: 0.95,
  nearContainment: 0.85,
  maxBucket: 40,
}

/** FNV-1a 32 位：不用随机种子 —— 同一批数据两次扫描必须完全一致（可复现才可回归） */
function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

function permute(h: number, seed: number): number {
  const v = Math.imul(h ^ seed, 0x27220a95) >>> 0
  return v === 0 ? 1 : v
}

/** MinHash 签名：估计 Jaccard 用 */
export function minhashSignature(grams: Set<string>, sigLen: number): number[] {
  const sig = new Array<number>(sigLen).fill(0xffffffff)
  for (const g of grams) {
    const h = hash32(g)
    for (let j = 0; j < sigLen; j++) {
      const v = permute(h, 0x9e3779b1 * (j + 1))
      if (v < sig[j]) sig[j] = v
    }
  }
  return sig
}

function bandKey(sig: number[], band: number, rows: number): string {
  let s = String(band)
  const end = Math.min((band + 1) * rows, sig.length)
  for (let i = band * rows; i < end; i++) s += ':' + sig[i]
  return s
}

/** 生成候选对：桶过大 = 该签名段来自常见字词，跳过（宁可少报，不假报） */
export function candidatePairs(
  sigs: number[][],
  opts: Required<DuplicateScanOptions>
): { pairs: Array<[number, number]>; skippedBuckets: number } {
  const seen = new Set<string>()
  const pairs: Array<[number, number]> = []
  let skipped = 0
  for (let b = 0; b < opts.bands; b++) {
    const buckets = new Map<string, number[]>()
    for (let i = 0; i < sigs.length; i++) {
      const key = bandKey(sigs[i], b, opts.rowsPerBand)
      const arr = buckets.get(key)
      if (arr) arr.push(i)
      else buckets.set(key, [i])
    }
    for (const members of buckets.values()) {
      if (members.length < 2) continue
      if (members.length > opts.maxBucket) {
        skipped += 1
        continue
      }
      for (let x = 0; x < members.length; x++) {
        for (let y = x + 1; y < members.length; y++) {
          const a = members[x]
          const c = members[y]
          const key = a < c ? `${a}-${c}` : `${c}-${a}`
          if (seen.has(key)) continue
          seen.add(key)
          pairs.push([Math.min(a, c), Math.max(a, c)])
        }
      }
    }
  }
  return { pairs, skippedBuckets: skipped }
}

/** 交集大小：Jaccard 与包含度共用，避免算两遍 */
export function intersectSize(a: Set<string>, b: Set<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let n = 0
  for (const s of small) if (large.has(s)) n += 1
  return n
}

/**
 * 包含度 = 交集 / 较小集合：专治「大块包含小块」。
 * Jaccard 会被大块的分母压低，导致明明是同一段话却判不出来。
 */
export function containment(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  return intersectSize(a, b) / Math.min(a.size, b.size)
}

/** 三档分类：返回 null = 不相关，直接丢弃 */
export function classify(
  similarity: number,
  contain: number,
  opts: Required<DuplicateScanOptions>
): DuplicateKind | null {
  if (similarity >= opts.identicalThreshold || contain >= opts.identicalContainment) return 'identical'
  if (similarity >= opts.nearThreshold || contain >= opts.nearContainment) return 'near'
  if (similarity >= opts.relatedThreshold) return 'related'
  return null
}

function previewOf(content: string): string {
  const flat = content.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > 60 ? flat.slice(0, 60) + '…' : flat
}

/**
 * 主入口：纯函数，不碰 IO，同样输入必然同样输出。
 * 组 = identical / near 边的连通分量；related 只成对输出，**绝不参与合并**（防链式假大组）。
 */
export function scanDuplicateGroups(
  items: DuplicateItem[],
  options: DuplicateScanOptions = {}
): DuplicateScanResult {
  const opts = { ...DEFAULT_DUP_OPTIONS, ...options } as Required<DuplicateScanOptions>
  const list = (items || []).filter((it) => it && it.id && (it.content || '').trim().length > 0)
  const empty: DuplicateScanStats = {
    items: list.length,
    candidates: 0,
    examined: 0,
    skippedBuckets: 0,
    scannedAt: Date.now(),
  }
  if (list.length < 2) return { groups: [], stats: empty }

  const grams = list.map((it) => charShingles(normalizeText(it.content), 3))
  const sigs = grams.map((g) => minhashSignature(g, opts.bands * opts.rowsPerBand))
  const { pairs, skippedBuckets } = candidatePairs(sigs, opts)

  const parent = list.map((_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }

  const related: Array<{ i: number; j: number; sim: number; contain: number }> = []
  let examined = 0

  for (const [i, j] of pairs) {
    examined += 1
    const sim = jaccardSets(grams[i], grams[j])
    const contain = containment(grams[i], grams[j])
    const kind = classify(sim, contain, opts)
    if (!kind) continue
    if (kind === 'related') {
      related.push({ i, j, sim, contain })
      continue
    }
    union(i, j)
  }

  const clusters = new Map<number, number[]>()
  for (let i = 0; i < list.length; i++) {
    const root = find(i)
    const arr = clusters.get(root)
    if (arr) arr.push(i)
    else clusters.set(root, [i])
  }

  const groups: DuplicateGroup[] = []
  for (const members of clusters.values()) {
    if (members.length < 2) continue
    let best = 0
    let bestContain = 0
    for (let x = 0; x < members.length; x++) {
      for (let y = x + 1; y < members.length; y++) {
        best = Math.max(best, jaccardSets(grams[members[x]], grams[members[y]]))
        bestContain = Math.max(bestContain, containment(grams[members[x]], grams[members[y]]))
      }
    }
    const kind: DuplicateKind =
      best >= opts.identicalThreshold || bestContain >= opts.identicalContainment ? 'identical' : 'near'
    groups.push({
      key: 'dup:' + members.map((i) => list[i].id).join('~'),
      kind,
      memberIds: members.map((i) => list[i].id),
      similarity: best,
      containment: bestContain,
      preview: previewOf(list[members[0]].content),
    })
  }

  // related：已并入某个组的不再重复报
  const grouped = new Set<string>()
  for (const g of groups) for (const id of g.memberIds) grouped.add(id)
  for (const rp of related) {
    const a = list[rp.i].id
    const b = list[rp.j].id
    if (grouped.has(a) || grouped.has(b)) continue
    groups.push({
      key: `rel:${a}~${b}`,
      kind: 'related',
      memberIds: [a, b],
      similarity: rp.sim,
      containment: rp.contain,
      preview: previewOf(list[rp.i].content),
    })
  }

  return {
    groups,
    stats: { items: list.length, candidates: pairs.length, examined, skippedBuckets, scannedAt: Date.now() },
  }
}
