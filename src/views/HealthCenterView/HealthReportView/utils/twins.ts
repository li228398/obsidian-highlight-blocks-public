import { HighlightBlock } from '../../../../types.ts'
import { normalizeText, charShingles } from '../../../../utils/similarity.ts'
import { semanticSimilarity } from '../../../../utils/semanticSimilarity.ts'

/**
 * 孪生居民检测·内容相似度计算层（纯函数 + 模块级增量缓存）。
 *
 * 目标：找出内容高度雷同的「长得一模一样的居民」，辅助去重。
 *
 * 大仓库性能策略（对标引用计数的按 mtime 增量缓存思路）：
 *  1. 逐块的 shingle 集合与 MinHash 签名按 content 签名（长度+hash）缓存，
 *     content 未变则复用，避免每次渲染重复分词。
 *  2. 用 MinHash-LSH 倒排桶生成候选对，只对「共享签名」的块两两精算语义相似度，
 *     避免朴素 O(n²) 全量两两比较；超大桶（高频签名）直接跳过防退化。
 *
 * F4 升级：精算阶段由「字符 Jaccard」改为「本地语义相似度（semanticSimilarity）」，
 * 可识别同义改写 / 不同表述但同一主题的重复，精度高于纯字符 Jaccard。
 */

/* ---------- 文本归一化与分词（复用 utils/similarity 统一原语，避免口径分叉） ---------- */

/** FNV-1a 32bit 字符串哈希。 */
function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0
  }
  return h >>> 0
}

/* ---------- 逐块增量缓存 ---------- */

interface TwinEntry {
  /** content 签名：长度 + 归一化后哈希，用于判断 content 是否变化 */
  sig: string
  norm: string
  shingles: Set<string>
  /** MinHash 签名：所有 shingle 哈希中最小的 K 个（升序去重），作为 LSH 桶键 */
  minHashes: number[]
}

const MINHASH_K = 8
const __twinCache = new Map<string, TwinEntry>()

/** 缓存上限，超过则清空，避免长时间运行内存泄漏。 */
const CACHE_LIMIT = 8000

function contentSig(norm: string): string {
  return `${norm.length}:${fnv1a(norm)}`
}

function getEntry(block: HighlightBlock): TwinEntry | null {
  const id = block.id
  if (!id) return null
  const norm = normalizeText(block.content || '')
  const sig = contentSig(norm)
  const cached = __twinCache.get(id)
  if (cached && cached.sig === sig) return cached

  const sh = charShingles(norm)
  // MinHash：取所有 shingle 哈希值中最小的 K 个
  const hashes: number[] = []
  for (const s of sh) hashes.push(fnv1a(s))
  hashes.sort((a, b) => a - b)
  const minHashes = Array.from(new Set(hashes)).slice(0, MINHASH_K)

  const entry: TwinEntry = { sig, norm, shingles: sh, minHashes }
  if (__twinCache.size > CACHE_LIMIT) __twinCache.clear()
  __twinCache.set(id, entry)
  return entry
}

/* ---------- 对外主函数 ---------- */

export interface TwinPair {
  a: HighlightBlock
  b: HighlightBlock
  /** 相似度 0~1 */
  similarity: number
}

export interface BuildTwinsOptions {
  /** 判定为孪生的语义相似度阈值（默认 0.45，F4 语义口径较 Jaccard 更宽松） */
  threshold?: number
  /** 最多返回的孪生对数量（默认 12） */
  limit?: number
  /** 归一化后内容最短长度，过短的块直接忽略（默认 12） */
  minLen?: number
  /** LSH 桶大小上限，超过视为高频签名跳过，防 O(n²) 退化（默认 60） */
  maxBucket?: number
}

/**
 * 检测内容高度相似的孪生居民对。
 * 返回相似度降序、去重后的对列表。
 */
export function buildTwins(blocks: HighlightBlock[], opts: BuildTwinsOptions = {}): TwinPair[] {
  const threshold = opts.threshold ?? 0.45
  const limit = opts.limit ?? 12
  const minLen = opts.minLen ?? 12
  const maxBucket = opts.maxBucket ?? 60

  const list = (blocks || []).filter(b => b.id)
  const entries: TwinEntry[] = []
  const valid: HighlightBlock[] = []
  for (const b of list) {
    const e = getEntry(b)
    if (e && e.norm.length >= minLen && e.shingles.size > 0) {
      entries.push(e)
      valid.push(b)
    }
  }
  const n = valid.length
  if (n < 2) return []

  // LSH 倒排：MinHash 签名 → 块下标列表
  const buckets = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    for (const h of entries[i].minHashes) {
      let arr = buckets.get(h)
      if (!arr) { arr = []; buckets.set(h, arr) }
      arr.push(i)
    }
  }

  // 从桶内生成候选对（去重）
  const candidates = new Set<string>()
  for (const arr of buckets.values()) {
    if (arr.length < 2 || arr.length > maxBucket) continue
    for (let x = 0; x < arr.length; x++) {
      for (let y = x + 1; y < arr.length; y++) {
        const i = Math.min(arr[x], arr[y])
        const j = Math.max(arr[x], arr[y])
        candidates.add(`${i},${j}`)
      }
    }
  }

  // 精算语义相似度（F4：替代原字符 Jaccard）
  const pairs: TwinPair[] = []
  for (const key of candidates) {
    const [i, j] = key.split(',').map(Number)
    const sim = semanticSimilarity(valid[i].content || '', valid[j].content || '')
    if (sim >= threshold) {
      pairs.push({ a: valid[i], b: valid[j], similarity: sim })
    }
  }

  return pairs.sort((p, q) => q.similarity - p.similarity).slice(0, limit)
}
