/**
 * Flat Diff（扁平化字符级 Diff）核心算法 + 内容重复聚类
 *
 * 原理（参考 diff 插件）：把两段文本的所有换行符（\n）与可选空白去掉，变成两坨连续的
 * "超长字符串"，对这两坨字符串做字符级 LCS 比对；比对完成后，把"匹配/差异"区间按原始
 * 字符偏移回填到原段落，从而无视段落边界 —— 内容被拆到不同段落也不影响判定。
 */

export interface DiffSeg {
  /** 原始字符串起始索引（inclusive） */
  start: number
  /** 原始字符串结束索引（exclusive） */
  end: number
  type: 'equal' | 'del' | 'ins'
}

export interface FlatDiffResult {
  /** 左侧（A）分段：equal=相同 del=仅 A 有（差异） */
  aSegs: DiffSeg[]
  /** 右侧（B）分段：equal=相同 ins=仅 B 有（差异） */
  bSegs: DiffSeg[]
  /** 相似度 0~1 = 相同字符数 / max(扁平长度A, 扁平长度B) */
  similarity: number
}

interface CP {
  ch: string
  idx: number
  len: number
}

function toCodePoints(str: string): CP[] {
  const res: CP[] = []
  let i = 0
  while (i < str.length) {
    const code = str.codePointAt(i)!
    const ch = String.fromCodePoint(code)
    res.push({ ch, idx: i, len: ch.length })
    i += ch.length
  }
  return res
}

interface Flat {
  flat: CP[]
  start: number[] // flat[k] 对应的原始起始索引
  end: number[] // flat[k] 对应的原始结束索引（exclusive）
}

/** 扁平化：去掉 \n/\r（与可选空白），并记录每个扁平字符对应的原始区间 */
function flatten(content: string, ignoreWhitespace: boolean): Flat {
  const cps = toCodePoints(content)
  const flat: CP[] = []
  const start: number[] = []
  const end: number[] = []
  for (const cp of cps) {
    if (cp.ch === '\n' || cp.ch === '\r') continue
    if (ignoreWhitespace && (cp.ch === ' ' || cp.ch === '\t')) continue
    flat.push(cp)
    start.push(cp.idx)
    end.push(cp.idx + cp.len)
  }
  return { flat, start, end }
}

/**
 * 归一化用于"内容签名/相似度"的文本：
 * 去掉行内字段 [key:: value]、换行合并为空格，可选去掉所有空白。
 */
export function normalizeForCompare(content: string, opts?: { ignoreWhitespace?: boolean }): string {
  let s = content || ''
  s = s.replace(/\[[^\]]*::[^\]]*\]/g, ' ')
  s = s.replace(/[\r\n]+/g, ' ')
  if (opts?.ignoreWhitespace) s = s.replace(/\s+/g, '')
  else s = s.replace(/\s+/g, ' ').trim()
  return s
}

function bigramsFromStr(s: string): Set<string> {
  const cps = toCodePoints(s)
  const set = new Set<string>()
  for (let i = 0; i < cps.length - 1; i++) set.add(cps[i].ch + cps[i + 1].ch)
  return set
}

/** Dice 系数（基于字符二元组），用于近重复快速估算 */
import { semanticSimilarity } from './semanticSimilarity'

export function diceSimilarity(a: string, b: string): number {
  const bigA = bigramsFromStr(normalizeForCompare(a, { ignoreWhitespace: true }))
  const bigB = bigramsFromStr(normalizeForCompare(b, { ignoreWhitespace: true }))
  if (bigA.size === 0 && bigB.size === 0) return (a.trim() === b.trim()) ? 1 : 0
  if (bigA.size === 0 || bigB.size === 0) return 0
  const [smaller, larger] = bigA.size <= bigB.size ? [bigA, bigB] : [bigB, bigA]
  let inter = 0
  for (const g of smaller) if (larger.has(g)) inter++
  return (2 * inter) / (bigA.size + bigB.size)
}

/**
 * Flat Diff 主函数：对两段原文做"去换行/可选去空白"后的字符级 LCS 比对，
 * 再把匹配区间回填到原文坐标，便于渲染高亮。
 */
export function flatDiff(aRaw: string, bRaw: string, ignoreWhitespace = true): FlatDiffResult {
  const A = flatten(aRaw, ignoreWhitespace)
  const B = flatten(bRaw, ignoreWhitespace)
  const n = A.flat.length
  const m = B.flat.length

  if (n === 0 && m === 0) return { aSegs: [], bSegs: [], similarity: 1 }

  // 超大输入（避免 O(n*m) 内存爆炸）：退回 Dice 估算 + 整段判定
  if (n * m > 4_000_000) {
    const sim = diceSimilarity(aRaw, bRaw)
    if (sim >= 0.999) {
      return {
        aSegs: n ? [{ start: A.start[0], end: A.end[n - 1], type: 'equal' }] : [],
        bSegs: m ? [{ start: B.start[0], end: B.end[m - 1], type: 'equal' }] : [],
        similarity: 1,
      }
    }
    return {
      aSegs: n ? [{ start: A.start[0], end: A.end[n - 1], type: 'del' }] : [],
      bSegs: m ? [{ start: B.start[0], end: B.end[m - 1], type: 'ins' }] : [],
      similarity: 0,
    }
  }

  // LCS 动态规划
  const W = m + 1
  const dp = new Int32Array((n + 1) * W)
  for (let i = 1; i <= n; i++) {
    const ai = A.flat[i - 1].ch
    const base = i * W
    const baseUp = (i - 1) * W
    for (let j = 1; j <= m; j++) {
      if (ai === B.flat[j - 1].ch) dp[base + j] = dp[baseUp + j] + 1
      else dp[base + j] = dp[baseUp + j] >= dp[base + (j - 1)] ? dp[baseUp + j] : dp[base + (j - 1)]
    }
  }

  // 回溯得到 equal/del/ins 单字符操作
  type Op = { t: 'eq' | 'del' | 'ins'; a: number; b: number }
  const ops: Op[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && A.flat[i - 1].ch === B.flat[j - 1].ch) {
      ops.push({ t: 'eq', a: i - 1, b: j - 1 }); i--; j--
    } else if (j === 0 || (i > 0 && dp[(i - 1) * W + j] >= dp[i * W + (j - 1)])) {
      ops.push({ t: 'del', a: i - 1, b: -1 }); i--
    } else {
      ops.push({ t: 'ins', a: -1, b: j - 1 }); j--
    }
  }
  ops.reverse()

  // 合并连续同类型操作，并回填到原始坐标
  const aSegs: DiffSeg[] = []
  const bSegs: DiffSeg[] = []
  let eqAStart = -1, eqAEnd = -1, eqBStart = -1, eqBEnd = -1
  let delAStart = -1, delAEnd = -1
  let insBStart = -1, insBEnd = -1
  let eqCount = 0

  const flushEq = () => {
    if (eqAStart >= 0) {
      aSegs.push({ start: A.start[eqAStart], end: A.end[eqAEnd], type: 'equal' })
      bSegs.push({ start: B.start[eqBStart], end: B.end[eqBEnd], type: 'equal' })
      eqAStart = -1
    }
  }
  const flushDel = () => {
    if (delAStart >= 0) {
      aSegs.push({ start: A.start[delAStart], end: A.end[delAEnd], type: 'del' })
      delAStart = -1
    }
  }
  const flushIns = () => {
    if (insBStart >= 0) {
      bSegs.push({ start: B.start[insBStart], end: B.end[insBEnd], type: 'ins' })
      insBStart = -1
    }
  }

  for (const op of ops) {
    if (op.t === 'eq') {
      flushDel(); flushIns()
      if (eqAStart < 0) { eqAStart = op.a; eqAEnd = op.a; eqBStart = op.b; eqBEnd = op.b }
      else { eqAEnd = op.a; eqBEnd = op.b }
      eqCount++
    } else if (op.t === 'del') {
      flushEq(); flushIns()
      if (delAStart < 0) { delAStart = op.a; delAEnd = op.a }
      else delAEnd = op.a
    } else {
      flushEq(); flushDel()
      if (insBStart < 0) { insBStart = op.b; insBEnd = op.b }
      else insBEnd = op.b
    }
  }
  flushEq(); flushDel(); flushIns()

  return { aSegs, bSegs, similarity: eqCount / Math.max(n, m, 1) }
}

// ===== 内容重复聚类 =====

export interface DuplicateMember {
  id: string
  content: string
  filePath: string
  lineNumber: number
  fileName: string
  title: string
}

export interface DuplicateGroup {
  key: string
  type: 'exact' | 'similar'
  members: DuplicateMember[]
  similarity: number
  preview: string
}

interface BlockLike {
  id: string
  content: string
  filePath: string
  fileName?: string
  lineNumber?: number
  title?: string
}

function previewOf(content: string): string {
  const flat = content.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > 60 ? flat.slice(0, 60) + '…' : flat
}

/**
 * 对全部高亮块做内容重复聚类：
 * 1) 精确重复：归一化签名完全一致的归为一组（size>1）。
 * 2) 近似重复：对剩余"单例"用语义相似度（semanticSimilarity）+ 字符二元组倒排索引做近重复聚类（默认阈值 0.45，与小镇孪生/渔场镜像一致）。
 *    块数过大时自动跳过近似检测，避免卡顿。
 */
export function clusterDuplicates(
  blocks: BlockLike[],
  opts?: { similarityThreshold?: number; enableSimilarity?: boolean; maxBlocksForSimilarity?: number },
): DuplicateGroup[] {
  const threshold = opts?.similarityThreshold ?? 0.45
  const enableSimilarity = opts?.enableSimilarity ?? true
  const maxBlocks = opts?.maxBlocksForSimilarity ?? 1500

  const members: DuplicateMember[] = (blocks || [])
    .filter(b => b && b.id && b.content && b.content.trim().length > 0)
    .map(b => ({
      id: b.id,
      content: b.content,
      filePath: b.filePath,
      lineNumber: b.lineNumber ?? 0,
      fileName: b.fileName || b.filePath.split('/').pop() || '',
      title: b.title || '',
    }))

  // —— 精确重复 ——
  const bySig = new Map<string, DuplicateMember[]>()
  for (const mb of members) {
    const sig = normalizeForCompare(mb.content, { ignoreWhitespace: true })
    if (!sig) continue
    const arr = bySig.get(sig)
    if (arr) arr.push(mb)
    else bySig.set(sig, [mb])
  }

  const groups: DuplicateGroup[] = []
  const usedExact = new Set<string>()
  for (const [sig, arr] of bySig) {
    if (arr.length > 1) {
      groups.push({
        key: 'exact:' + sig.slice(0, 16),
        type: 'exact',
        members: arr,
        similarity: 1,
        preview: previewOf(arr[0].content),
      })
      arr.forEach(m => usedExact.add(m.id))
    }
  }

  // —— 近似重复（近重复聚类）——
  const singles = members.filter(m => !usedExact.has(m.id))
  if (enableSimilarity && singles.length >= 2 && singles.length <= maxBlocks) {
    const bigOf = singles.map(m => bigramsFromStr(normalizeForCompare(m.content, { ignoreWhitespace: true })))
    const inv = new Map<string, number[]>()
    for (let i = 0; i < singles.length; i++) {
      for (const g of bigOf[i]) {
        const a = inv.get(g)
        if (a) a.push(i)
        else inv.set(g, [i])
      }
    }
    const parent = singles.map((_, i) => i)
    const find = (x: number): number => {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] }
      return x
    }
    const union = (a: number, b: number) => {
      const ra = find(a); const rb = find(b)
      if (ra !== rb) parent[ra] = rb
    }
    for (let i = 0; i < singles.length; i++) {
      const candCount = new Map<number, number>()
      for (const g of bigOf[i]) {
        const lst = inv.get(g)
        if (!lst) continue
        for (const j of lst) {
          if (j <= i) continue
          candCount.set(j, (candCount.get(j) || 0) + 1)
        }
      }
      const cands = [...candCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
      for (const [j] of cands) {
        if (semanticSimilarity(singles[i].content, singles[j].content) >= threshold) union(i, j)
      }
    }
    const byRoot = new Map<number, number[]>()
    for (let i = 0; i < singles.length; i++) {
      const r = find(i)
      const a = byRoot.get(r)
      if (a) a.push(i)
      else byRoot.set(r, [i])
    }
    for (const [, idxs] of byRoot) {
      if (idxs.length < 2) continue
      const arr = idxs.map(i => singles[i])
      const sample = arr.slice(0, 8)
      let sum = 0; let cnt = 0
      for (let x = 0; x < sample.length; x++) {
        for (let y = x + 1; y < sample.length; y++) {
          sum += semanticSimilarity(sample[x].content, sample[y].content)
          cnt++
        }
      }
      const sim = cnt > 0 ? sum / cnt : 1
      groups.push({
        key: 'similar:' + idxs[0],
        type: 'similar',
        members: arr,
        similarity: sim,
        preview: previewOf(arr[0].content),
      })
    }
  }

  groups.sort((a, b) => b.members.length - a.members.length || b.similarity - a.similarity)
  return groups
}
