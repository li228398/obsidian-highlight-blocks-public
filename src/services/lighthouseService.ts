/**
 * 灯塔（Lighthouse）高级搜索服务层。
 *
 * 定位：跨区块的「语义化时间 + 近义召回 + 多维度融合排序」检索，
 * 是全局搜索（SearchIndex）之外的高阶寻路，对应「最后10%功能方案报告」第五章 P0。
 *
 * 设计原则（与全仓铁律一致）：
 *  - 纯逻辑 / 零 UI / 零 React；可单测。
 *  - 复用既有资产，不造双源：
 *      · 关键词命中 → `SearchIndex`（searchService.ts，倒排+通配+并/交集）
 *      · 语义近义分 → `textSimilarity`（utils/similarity.ts，CJK 安全 3-gram Jaccard）
 *      · 时间字段 → `createdAt` / `fileModifiedAt`（HighlightBlock）
 *  - 留存库（用户辛苦找到的块）持久化在 localStorage，跨会话保留。
 */

import { HighlightBlock } from '../types'
import { SearchIndex } from './searchService'
import { textSimilarity } from '../utils/similarity'
import { swallow } from '../utils/swallow'

/* ============================================================
 * 一、语义化时间轴（8 档，相对"现在"）
 * ============================================================ */

export interface TimeBucket {
  key: string
  label: string
  /** 该档的上限毫秒数（相对现在）；null 表示无上限（最老的一档） */
  maxMs: number | null
  /** 排序权重分母用：档位越新分越高，0=最老 */
  order: number
}

const HOUR = 3600_000
const DAY = 24 * HOUR

/** 8 档语义时间轴，由新到老。order 越大越新。 */
export const TIME_BUCKETS: TimeBucket[] = [
  { key: 'justnow', label: '刚刚', maxMs: 1 * HOUR, order: 7 },
  { key: 'today', label: '今天', maxMs: 1 * DAY, order: 6 },
  { key: 'recent', label: '这几天', maxMs: 3 * DAY, order: 5 },
  { key: 'week', label: '本周', maxMs: 7 * DAY, order: 4 },
  { key: 'month', label: '近一月', maxMs: 30 * DAY, order: 3 },
  { key: 'halfyear', label: '近半年', maxMs: 180 * DAY, order: 2 },
  { key: 'lastyear', label: '去年', maxMs: 365 * DAY, order: 1 },
  { key: 'old', label: '往年', maxMs: null, order: 0 },
]

/** 把绝对时间戳映射到语义时间档（按"现在-ts"落入哪一档）。 */
export function bucketOf(ts: number, now: number = Date.now()): TimeBucket {
  const age = now - ts
  if (age < 0) age === 0 // 未来时间按"刚刚"兜底
  for (const b of TIME_BUCKETS) {
    if (b.maxMs === null || age <= b.maxMs) return b
  }
  return TIME_BUCKETS[TIME_BUCKETS.length - 1]
}

/* ============================================================
 * 二、融合排序（修正版 rankLighthouse）
 * ============================================================ */

export type SortDimension = 'created' | 'edited'

export interface LighthouseWeights {
  keyword: number
  semantic: number
  recency: number
  title: number
}

export const DEFAULT_WEIGHTS: LighthouseWeights = {
  keyword: 1.0,
  semantic: 0.6,
  recency: 0.3,
  title: 0.8,
}

export interface LighthouseRanked {
  block: HighlightBlock
  score: number
  keywordScore: number
  semanticScore: number
  recencyScore: number
  titleHit: number
  bucket: TimeBucket
  /** 为什么被召回：关键词命中 / 近义相似 / 同标签 / 模糊兜底（无精确命中时靠语义/子串捞出） */
  recallReason: Array<'keyword' | 'semantic' | 'tag' | 'fuzzy'>
}

function tokenize(query: string): string[] {
  return (query || '')
    .toLowerCase()
    .split(/\s+/)
    .map(s => s.trim())
    .filter(Boolean)
}

/** 把脏数据块的数组字段归一，避免 tags/referencedBy 为对象/字符串时 .some/.forEach 崩溃。 */
function asStrArray(v: any): string[] {
  if (Array.isArray(v)) return v.filter((x: any) => typeof x === 'string')
  if (typeof v === 'string') return [v]
  return []
}

/** 把脏数据块的文本字段归一为字符串，避免 number/object 调用 .trim()/.includes() 崩溃。 */
function asStr(v: any): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}

function normalizeBlock(b: HighlightBlock): HighlightBlock {
  return {
    ...b,
    tags: asStrArray(b.tags),
    // referencedBy 是历史字段，HighlightBlock 里从来没有过（引用关系统一走 references），删掉避免脏字段回流
    theme: asStr(b.theme),
    title: asStr(b.title),
    content: asStr(b.content),
    fileName: asStr(b.fileName),
  }
}

/** 关键词 TF 得分：标题命中等权 3，正文命中等权 1，再按 token 数归一。 */
function keywordScoreOf(block: HighlightBlock, tokens: string[]): { score: number; titleHit: number } {
  if (tokens.length === 0) return { score: 0, titleHit: 0 }
  const title = (block.title || '').toLowerCase()
  const content = (block.content || '').toLowerCase()
  let titleHits = 0
  let raw = 0
  for (const t of tokens) {
    const inTitle = title.includes(t)
    const inContent = content.includes(t)
    if (inTitle) titleHits++
    // 计数出现次数（简单 TF），标题加权
    if (inTitle) raw += (title.split(t).length - 1) * 3
    if (inContent) raw += content.split(t).length - 1
  }
  const titleHit = titleHits > 0 ? 1 : 0
  // 归一化：除以"理论上限"（每个 token 都命中标题 3 分）
  const norm = raw / (tokens.length * 3)
  return { score: Math.min(1, norm), titleHit }
}

/**
 * 灯塔融合排序。
 * @param blocks    全量区块
 * @param index     已构建的 SearchIndex（用于取关键词候选集）
 * @param query     用户查询
 * @param opts      dimension（按创建/编辑时间分档）、weights、topN、matchMode
 */
export function rankLighthouse(
  blocks: HighlightBlock[],
  index: SearchIndex,
  query: string,
  opts: {
    dimension?: SortDimension
    weights?: LighthouseWeights
    topN?: number
    matchMode?: 'union' | 'intersection'
  } = {}
): LighthouseRanked[] {
  const tokens = tokenize(query)
  const w = opts.weights ?? DEFAULT_WEIGHTS
  const topN = opts.topN ?? 200
  const dimension = opts.dimension ?? 'created'
  const now = Date.now()
  // 稳健性：把脏数据块的数组字段（tags/referencedBy）归一，避免对象/字符串导致 .some/.forEach 崩溃。
  const list = (blocks || []).map(normalizeBlock)

  // 关键词候选集（SearchIndex 已算好命中）。注意 SearchIndex 会忽略长度 < 2 的词，
  // 单字词（如"床""睡"）无法走倒排，需下方子串兜底补齐。
  const kwCandidates = tokens.length > 0
    ? new Set(index.search(query, opts.matchMode ?? 'union').map(b => b.id))
    : new Set<string>()

  const scored: LighthouseRanked[] = []
  // 近义召回只针对「关键词命中 / 标签命中 / 子串命中」的候选块跑 textSimilarity，
  // 否则对全部块全量跑相似度会在上千块上卡死主线程（一输入即死机）。
  // 性能关键：仅对「关键词命中 / 标签命中」的候选块算近义相似度，并对候选总数设硬上限。
  // textSimilarity 是 O(正文) 昂贵操作，绝不能对全部块跑，否则上千块每次击键全量跑相似度
  // 会卡死主线程（一输入就死机）。
  const SEMANTIC_CAP = 300
  const candidateSet = new Set<string>()
  for (const id of kwCandidates) {
    if (candidateSet.size >= SEMANTIC_CAP) break
    candidateSet.add(id)
  }
  const tagHitIds = new Set<string>()
  const substringHitIds = new Set<string>()
  if (tokens.length > 0) {
    for (const b of list) {
      if (candidateSet.size >= SEMANTIC_CAP) break
      const lowTags = (b.tags || []).map((t: string) => t.toLowerCase())
      const theme = (b.theme || '').toLowerCase()
      const fileName = (b.fileName || '').toLowerCase()
      const title = (b.title || '').toLowerCase()
      const content = (b.content || '').toLowerCase()
      const hitTag = lowTags.some((t: string) => tokens.some(tok => t.includes(tok)))
      // 子串兜底：覆盖 SearchIndex 忽略的单字词 + 主题/文件名/正文命中
      const hitSub =
        (theme && tokens.some(tok => theme.includes(tok))) ||
        (fileName && tokens.some(tok => fileName.includes(tok))) ||
        (title && tokens.some(tok => title.includes(tok))) ||
        (content && tokens.some(tok => content.includes(tok)))
      if (hitTag) {
        tagHitIds.add(b.id)
        candidateSet.add(b.id)
      }
      if (hitSub) {
        substringHitIds.add(b.id)
        candidateSet.add(b.id)
      }
    }
  }

  for (const b of list) {
    const ts = dimension === 'edited' ? (b.fileModifiedAt || b.createdAt) : b.createdAt
    const bucket = bucketOf(ts, now)

    const kw = tokens.length > 0 ? keywordScoreOf(b, tokens) : { score: 0, titleHit: 0 }
    const inKw = kwCandidates.has(b.id)
    const tagHit = tagHitIds.has(b.id)
    const subHit = substringHitIds.has(b.id)

    // 性能关键：仅在「关键词命中 / 标签命中 / 子串命中」的候选块上算近义相似度（昂贵的 O(正文) 操作）。
    // 其余块跳过相似度计算（关键词/标签/子串召回已覆盖），相似度计算量从 O(全部块) 降到 O(命中数)，
    // 避免上千块每次击键全量跑 textSimilarity 卡死主线程（一输入就死机）。
    const semantic = (tokens.length > 0 && candidateSet.has(b.id))
      ? textSimilarity(query, `${b.title || ''} ${(b.content || '').slice(0, 120)}`)
      : 0

    const recencyScore = bucket.order / 7 // 0~1，越新越高

    const reasons: LighthouseRanked['recallReason'] = []

    if (tokens.length === 0) {
      // 空查询：不展示任何结果（由 Modal 层提前 return []，这里仅兜底）。
      reasons.push('fuzzy')
    } else {
      // 召回门限放宽为「或」：关键词命中 OR 标签命中 OR 主题/文件名/正文子串命中 OR 近义相似
      // —— 任一维度沾边即召回。仅展示命中的块；未命中任何维度的块不进入结果（避免无关卡片刷屏）。
      const semanticRecall = semantic >= 0.1
      if (inKw || subHit) reasons.push('keyword')
      if (tagHit) reasons.push('tag')
      if (semanticRecall && !inKw && !subHit && !tagHit) reasons.push('semantic')
      // 关键词/标签/子串零命中但有语义分：标记 fuzzy（模糊兜底召回，体验上"猜中你要找的"）
      if (!inKw && !subHit && !tagHit && semantic > 0 && !semanticRecall) reasons.push('fuzzy')
      // 未命中任何维度的块：不展示（搜索只返回相关结果）。
      if (reasons.length === 0) continue
    }

    const score =
      (inKw || subHit || tagHit ? Math.max(kw.score, 0.15) : 0) * w.keyword +
      w.semantic * semantic +
      w.recency * recencyScore +
      w.title * kw.titleHit

    scored.push({
      block: b,
      score,
      keywordScore: inKw || subHit ? kw.score : 0,
      semanticScore: semantic,
      recencyScore,
      titleHit: kw.titleHit,
      bucket,
      recallReason: reasons,
    })
  }

  scored.sort((a, b) => b.score - a.score)
  return topN > 0 ? scored.slice(0, topN) : scored
}

/* ============================================================
 * 三、灯塔留存库（用户标记/留存的高亮块，跨会话持久化）
 * 对应"灯塔"：点亮迷失的船只——用户对高亮块的专属标记集合。
 * ============================================================ */

export interface LighthouseKeep {
  blockId: string
  savedAt: number
  note?: string
}

const KEEPS_KEY = 'highlight-blocks-lighthouse-keeps'

function safeParse(raw: string | null): LighthouseKeep[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v.filter(k => k && typeof k.blockId === 'string') : []
  } catch {
    return []
  }
}

export function getLighthouseKeeps(): LighthouseKeep[] {
  try {
    return safeParse(localStorage.getItem(KEEPS_KEY))
  } catch {
    return []
  }
}

export function isKept(blockId: string): boolean {
  return getLighthouseKeeps().some(k => k.blockId === blockId)
}

export function saveLighthouseKeep(blockId: string, note?: string): LighthouseKeep[] {
  const keeps = getLighthouseKeeps().filter(k => k.blockId !== blockId)
  keeps.unshift({ blockId, savedAt: Date.now(), note })
  try {
    localStorage.setItem(KEEPS_KEY, JSON.stringify(keeps))
  } catch (e) {
    /* 持久化失败静默降级 */
    swallow('services/lighthouseService:silent', e)
  }
  return keeps
}

export function updateLighthouseKeepNote(blockId: string, note: string): LighthouseKeep[] {
  const keeps = getLighthouseKeeps().map(k =>
    k.blockId === blockId ? { ...k, note: note || undefined } : k
  )
  try {
    localStorage.setItem(KEEPS_KEY, JSON.stringify(keeps))
  } catch (e) {
    /* ignore */
    swallow('services/lighthouseService:silent', e)
  }
  return keeps
}

export function removeLighthouseKeep(blockId: string): LighthouseKeep[] {
  const keeps = getLighthouseKeeps().filter(k => k.blockId !== blockId)
  try {
    localStorage.setItem(KEEPS_KEY, JSON.stringify(keeps))
  } catch (e) {
    /* ignore */
    swallow('services/lighthouseService:silent', e)
  }
  return keeps
}

/* ============================================================
 * 四、灯塔搜索历史（最近 5 次，跨会话）
 * ============================================================ */

const HISTORY_KEY = 'highlight-blocks-lighthouse-history'
const MAX_HISTORY = 5

export function getLighthouseHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v.filter(s => typeof s === 'string').slice(0, MAX_HISTORY) : []
  } catch {
    return []
  }
}

export function saveLighthouseHistory(term: string): string[] {
  if (!term || !term.trim()) return getLighthouseHistory()
  const next = [term.trim(), ...getLighthouseHistory().filter(h => h !== term.trim())].slice(0, MAX_HISTORY)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch (e) {
    /* ignore */
    swallow('services/lighthouseService:silent', e)
  }
  return next
}

export function clearLighthouseHistory(): string[] {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch (e) {
    /* ignore */
    swallow('services/lighthouseService:silent', e)
  }
  return []
}

/* ============================================================
 * 五、待解问题（寻物清单）—— 用户记下的模糊寻找，找到后打勾
 * 跨会话持久化，对应「寻物清单/待解问题」构想。
 * ============================================================ */

export interface LighthouseQuest {
  id: string
  /** 问题描述（用户模糊记下的寻找目标） */
  question: string
  /** 创建时间（毫秒时间戳） */
  createdAt: number
  /** 已关联的高亮块 id 列表（一个问题的答案可能分散在多处，支持多关联） */
  linkedBlockIds: string[]
  /** 可选备注：为什么找 / 找到后的感想 */
  note?: string
}

/** 是否已解决（已关联到至少一个块即视为已解决） */
export function isQuestResolved(q: LighthouseQuest): boolean {
  return (q.linkedBlockIds ?? []).length > 0
}

const QUESTS_KEY = 'highlight-blocks-lighthouse-quests'

function safeParseQuests(raw: string | null): LighthouseQuest[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw)
    if (!Array.isArray(v)) return []
    return v.filter(q => q && typeof q.id === 'string' && typeof q.question === 'string')
  } catch {
    return []
  }
}

function persistQuests(quests: LighthouseQuest[]): LighthouseQuest[] {
  try {
    localStorage.setItem(QUESTS_KEY, JSON.stringify(quests))
  } catch (e) {
    /* 持久化失败静默降级 */
    swallow('services/lighthouseService:silent', e)
  }
  return quests
}

/** 返回按创建时间倒序的问题清单（最新在前）。 */
export function listQuests(): LighthouseQuest[] {
  try {
    return safeParseQuests(localStorage.getItem(QUESTS_KEY))
      .sort((a, b) => b.createdAt - a.createdAt)
  } catch {
    return []
  }
}

export function addQuest(question: string): LighthouseQuest[] {
  const q = (question || '').trim()
  if (!q) return listQuests()
  const quests = listQuests()
  quests.unshift({
    id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    question: q,
    createdAt: Date.now(),
    linkedBlockIds: [],
  })
  return persistQuests(quests)
}

/** 将一个高亮块关联到问题（已关联则幂等，支持同一问题绑定多个块）。 */
export function linkQuestBlock(id: string, blockId: string): LighthouseQuest[] {
  if (!blockId) return listQuests()
  const quests = listQuests().map(q =>
    q.id === id && !(q.linkedBlockIds || []).includes(blockId)
      ? { ...q, linkedBlockIds: [...(q.linkedBlockIds || []), blockId] }
      : q
  )
  return persistQuests(quests)
}

/** 取消一个高亮块与问题的关联。 */
export function unlinkQuestBlock(id: string, blockId: string): LighthouseQuest[] {
  const quests = listQuests().map(q =>
    q.id === id
      ? { ...q, linkedBlockIds: (q.linkedBlockIds || []).filter(b => b !== blockId) }
      : q
  )
  return persistQuests(quests)
}

export function updateQuestNote(id: string, note: string): LighthouseQuest[] {
  const quests = listQuests().map(q =>
    q.id === id ? { ...q, note: note || undefined } : q
  )
  return persistQuests(quests)
}

export function removeQuest(id: string): LighthouseQuest[] {
  return persistQuests(listQuests().filter(q => q.id !== id))
}

/* ============================================================
 * 六、灯塔搜索（分词 + 结构化筛选 + 采纳加权）
 * 对应「搜索框占主体 + 漏斗展开高级筛选」。
 *  - 主搜索框自由文本：空格/逗号(，)/分号(；)均为分隔符，不进匹配；
 *    多词默认隐式 AND（全部命中）；引号"..."强制短语不拆。
 *  - 高级筛选：逐行 AND/OR/NOT + 结构化条件（主题/标签/文件/文件夹/
 *    收藏/星标/计划引用/灯塔标记/创建时间/编辑时间/字数区间）。
 *  - 采纳加权：复用「待解问题 → 关联」作为隐式反馈，提升后续排序。
 * ============================================================ */

export type FilterOp = 'AND' | 'OR' | 'NOT'
export type FilterType =
  | 'theme'
  | 'tag'
  | 'rating'
  | 'text'
  | 'file'
  | 'folder'
  | 'favorite'
  | 'star'
  | 'planToCite'
  | 'lighthouse'
  | 'createdWithin'
  | 'editedWithin'
  | 'wordCount'

export interface FilterRow {
  id: string
  op: FilterOp
  type: FilterType
  /** 文本/数值条件值（主题/标签/文件/文件夹/评分/自由文本词） */
  value: string
  /** 字数区间/时间区间的第二值（min–max 的 max；日期区间的结束日） */
  value2?: string
  /** 时间快捷：最近 N 天（createdWithin/editedWithin 用） */
  withinDays?: number
}

/**
 * 解析自由文本查询 → token 数组。
 *  - 引号 `"..."` 内部视为整体短语（不按分隔符拆）。
 *  - 其余按 空格/逗号(含中文)/分号 切开，这些分隔符本身不入匹配。
 */
export function parseQueryTokens(query: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|([^\s,，;；]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(query ?? '')) !== null) {
    const tok = (m[1] ?? m[2] ?? '').trim().toLowerCase()
    if (tok) out.push(tok)
  }
  return out
}

/** 块的可检索文本（内容/标题/主题/标签/文件），正向命中与排除词共用同一口径。 */
function blockHay(block: HighlightBlock): string {
  return [
    typeof block.content === 'string' ? block.content : '',
    typeof block.title === 'string' ? block.title : '',
    typeof block.theme === 'string' ? block.theme : '',
    Array.isArray(block.tags) ? block.tags.join(' ') : '',
    typeof block.fileName === 'string' ? block.fileName : '',
  ]
    .join(' ')
    .toLowerCase()
}

/** 自由文本命中判定：所有 token 都需在块文本中出现 → 隐式 AND。 */
function textHitAll(block: HighlightBlock, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const hay = blockHay(block)
  return tokens.every(t => hay.includes(t))
}

/**
 * 拆分查询词（HB-24）：`-词` 为排除词，其余为正向词；引号内短语原样保留，
 * 所以 `"-待办"` 是短语而不是排除语法，词内连字符 `high-light` 也不会被误伤。
 * cleanQuery 是把排除词从原文剔除后的串，供语义排序继续吃到原始短语结构。
 */
export function splitQuery(query: string): { positive: string[]; negative: string[]; cleanQuery: string } {
  const re = /"([^"]+)"|([^\s,，;；]+)/g
  const positive: string[] = []
  const negative: string[] = []
  const src = query ?? ''
  let clean = ''
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    if (m[1] !== undefined) {
      const t = m[1].trim().toLowerCase()
      if (t) positive.push(t)
      continue
    }
    const tok = (m[2] ?? '').trim()
    if (!tok) continue
    if (tok.startsWith('-') && tok.length > 1) {
      negative.push(tok.slice(1).toLowerCase())
      clean += src.slice(last, m.index) + ' '
      last = m.index + m[0].length
    } else {
      positive.push(tok.toLowerCase())
    }
  }
  clean += src.slice(last)
  return { positive, negative, cleanQuery: clean.trim() }
}

/**
 * 日期区间判定。`value`/`value2` 为 `YYYY-MM-DD`（可只填一侧：只有 start→不早于；只有 end→不晚于）。
 * 解析失败一律放行（容错优先，不因脏输入误杀结果）。
 */
function matchDateRange(ts: number | undefined, start?: string, end?: string): boolean {
  if (!start && !end) return true
  if (!ts || !isFinite(ts)) return false
  try {
    const s = start ? new Date(start + 'T00:00:00').getTime() : null
    const e = end ? new Date(end + 'T23:59:59').getTime() : null
    if (s !== null && isFinite(s) && ts < s) return false
    if (e !== null && isFinite(e) && ts > e) return false
    return true
  } catch {
    return true
  }
}

/** 单行结构化条件判定（导出给 UI 层用于「说明搜索含义」统计每个条件的命中数）。 */
export function matchFilterRow(block: HighlightBlock, row: FilterRow): boolean {
  switch (row.type) {
    case 'theme': {
      const t = (row.value || '').trim().toLowerCase()
      return t ? (typeof block.theme === 'string' ? block.theme : '').toLowerCase() === t : true
    }
    case 'tag': {
      const t = (row.value || '').trim().toLowerCase()
      if (!t) return true
      const tags = Array.isArray(block.tags) ? block.tags.map(x => String(x).toLowerCase()) : []
      return tags.includes(t)
    }
    case 'file': {
      const t = (row.value || '').trim().toLowerCase()
      return t ? (block.fileName || '').toLowerCase().includes(t) : true
    }
    case 'folder': {
      const t = (row.value || '').trim().toLowerCase()
      return t ? (block.filePath || '').toLowerCase().includes(t) : true
    }
    case 'rating': {
      // 评分 1–3 星（UserRating = 1 | 2 | 3）
      const want = parseInt(row.value || '0', 10)
      if (!want) return true
      const r = typeof block.userRating === 'number' ? block.userRating : 0
      return r === want
    }
    case 'text': {
      const raw = (row.value || '').trim()
      if (!raw) return true
      // 一行内多词 = 全部命中（AND）；引号 "..." 短语视为整体不拆分
      const toks = parseQueryTokens(raw)
      if (toks.length === 0) return true
      const hay = [
        typeof block.content === 'string' ? block.content : '',
        typeof block.title === 'string' ? block.title : '',
        typeof block.theme === 'string' ? block.theme : '',
        Array.isArray(block.tags) ? block.tags.join(' ') : '',
        typeof block.fileName === 'string' ? block.fileName : '',
      ]
        .join(' ')
        .toLowerCase()
      return toks.every(t => hay.includes(t))
    }
    case 'favorite':
      return !!block.isFavorite
    case 'star':
      return !!block.isStar
    case 'planToCite':
      return !!block.planToCite
    case 'lighthouse':
      return isKept(block.id)
    case 'createdWithin': {
      const d = row.withinDays ?? 0
      if (d > 0) return Date.now() - (block.createdAt || 0) <= d * 86400000
      // 未选"最近 N 天"时，按 value/value2 的日期区间判定
      return matchDateRange(block.createdAt, row.value, row.value2)
    }
    case 'editedWithin': {
      const d = row.withinDays ?? 0
      const ts = block.fileModifiedAt || block.updatedAt || block.createdAt || 0
      return d > 0 ? Date.now() - ts <= d * 86400000 : true
    }
    case 'wordCount': {
      const min = parseInt(row.value || '0', 10) || 0
      const max = row.value2 ? parseInt(row.value2, 10) : Infinity
      const len = (typeof block.content === 'string' ? block.content : '').length
      return len >= min && len <= max
    }
    default:
      return true
  }
}

/**
 * 条件行是否已填完整。
 * 未填完的行（例如刚点「＋ 添加条件」但还没选主题）必须视为无效，
 * 否则会出现「筛选面板刚打开、什么都没填，结果却列出了全部高亮块」。
 */
export function isFilterRowActive(row: FilterRow | null | undefined): boolean {
  if (!row) return false
  switch (row.type) {
    // 布尔条件无需取值，添加即生效
    case 'star':
    case 'favorite':
    case 'planToCite':
    case 'lighthouse':
      return true
    case 'createdWithin':
    case 'editedWithin':
      return (row.withinDays ?? 0) > 0 || !!(row.value || row.value2)
    case 'wordCount':
      return !!(row.value || row.value2)
    default:
      return !!(row.value && String(row.value).trim())
  }
}

/**
 * 结构化筛选合并：OR=并集（先算并集再与主体求交），AND=交集，NOT=排除。
 * 注意：旧实现把「首行」无条件作为基准，会导致 OR 行覆盖掉 AND 结果；
 * 现按 op 分组计算，三类条件互不干扰，可任意组合。
 */
export function applyStructuredFilters(blocks: HighlightBlock[], rows: FilterRow[]): HighlightBlock[] {
  let result = (blocks || []).map(normalizeBlock)
  const andRows = (rows || []).filter(r => r.op === 'AND')
  const orRows = (rows || []).filter(r => r.op === 'OR')
  const notRows = (rows || []).filter(r => r.op === 'NOT')

  // OR：命中任一即可 → 先求所有 OR 行的并集，再与当前结果求交
  if (orRows.length > 0) {
    const orSet = new Set<string>()
    for (const row of orRows) {
      for (const b of result) {
        if (matchFilterRow(b, row)) orSet.add(b.id)
      }
    }
    result = result.filter(b => orSet.has(b.id))
  }

  // AND：全部满足
  for (const row of andRows) {
    result = result.filter(b => matchFilterRow(b, row))
  }

  // NOT：命中任一条即排除
  for (const row of notRows) {
    result = result.filter(b => !matchFilterRow(b, row))
  }

  return result
}

/** 统计一段文本中命中了多少次查询词（用于结果卡片「命中 N 次」）。 */
export function countTokenHits(text: string, tokens: string[]): number {
  if (!text || tokens.length === 0) return 0
  const lower = text.toLowerCase()
  let n = 0
  for (const t of tokens) {
    if (!t) continue
    let from = 0
    while (true) {
      const i = lower.indexOf(t, from)
      if (i < 0) break
      n += 1
      from = i + t.length
    }
  }
  return n
}

/* ---- 采纳计数（隐式反馈）：独立 localStorage，避免污染 dynamic-data 模式 ---- */
const ADOPT_KEY = 'highlight-blocks-lighthouse-adoption'

function loadAdoption(): Record<string, number> {
  try {
    const raw = localStorage.getItem(ADOPT_KEY)
    const v = raw ? JSON.parse(raw) : {}
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** 一次采纳（待解问题关联成功时调用）：该块计数 +1。 */
export function bumpAdoption(blockId: string): void {
  if (!blockId) return
  const map = loadAdoption()
  map[blockId] = (map[blockId] || 0) + 1
  try {
    localStorage.setItem(ADOPT_KEY, JSON.stringify(map))
  } catch (e) {
    /* ignore */
    swallow('services/lighthouseService:silent', e)
  }
}

export function getAdoptionMap(): Record<string, number> {
  return loadAdoption()
}

export interface SearchOpts {
  smart?: boolean
  filters?: FilterRow[]
  weights?: LighthouseWeights
  topN?: number
}

/** 召回原因（灯塔结果的"为什么命中"标签）。 */
export type RecallReason = 'keyword' | 'semantic' | 'tag' | 'fuzzy'

/** 带相关度与召回原因的一条灯塔结果（供 UI 展示「匹配度」与"为何命中"）。 */
export interface LighthouseHit {
  block: HighlightBlock
  /** 最终排序分（含采纳加权），仅用于排序。 */
  score: number
  /** 0~1 的匹配度（相对本轮最高分归一），用于展示「匹配度 %」。 */
  match: number
  /** 为什么被召回：关键词 / 近义 / 标签 / 模糊兜底。 */
  recallReason: RecallReason[]
}

/**
 * 统一搜索入口（保留相关度与召回原因，2026-11-18）。
 *
 * 用户诉求「搜索结果按相关度排序、先看匹配度最高的几篇」：旧实现 `searchLighthouse`
 * 把 `rankLighthouse` 算好的 score / recallReason **丢掉**、只返回 block 数组，
 * 且普通模式给所有命中块**同一个恒定基础分**（等于只按采纳次数排序，没有相关度）。
 * 这里保留分数并让普通模式也按关键词 TF 相关度排序。
 */
export function searchLighthouseRanked(
  blocks: HighlightBlock[],
  index: SearchIndex,
  query: string,
  opts: SearchOpts = {}
): LighthouseHit[] {
  const filters = opts.filters || []
  const { positive, negative, cleanQuery } = splitQuery(query)
  let result = applyStructuredFilters(blocks, filters)

  // 排除词先于一切生效：命中任一排除词的块直接剔除，智能模式也绕不过去。
  if (negative.length > 0) {
    result = result.filter(b => !negative.some(n => blockHay(b).includes(n)))
  }

  const tokens = positive
  const adoption = getAdoptionMap()
  const maxAdopt = Math.max(1, ...Object.values(adoption))
  const hits: Array<{ b: HighlightBlock; s: number; reasons: RecallReason[] }> = []

  if (opts.smart && tokens.length > 0) {
    const ranked = rankLighthouse(result, index, cleanQuery, {
      dimension: 'created',
      weights: opts.weights,
      topN: opts.topN ?? 200,
      matchMode: 'union',
    })
    // 智能模式零命中：自动回退到普通子串 AND，避免「明明有内容却搜不到」的空结果
    if (ranked.length === 0) {
      for (const b of result.filter(x => textHitAll(x, tokens))) {
        const normA = (adoption[b.id] || 0) / maxAdopt
        hits.push({ b, s: 0.5 + normA * 0.3, reasons: ['keyword'] })
      }
    } else {
      for (const r of ranked) {
        const normA = (adoption[r.block.id] || 0) / maxAdopt
        hits.push({
          b: r.block,
          s: r.score * 0.7 + normA * 0.3,
          reasons: (r.recallReason as RecallReason[]) || ['keyword'],
        })
      }
    }
  } else {
    // 普通模式：子串 AND 命中 → 用关键词 TF 相关度（标题加权）排序，而不是恒定 1 分。
    for (const b of result.filter(x => textHitAll(x, tokens))) {
      const normA = (adoption[b.id] || 0) / maxAdopt
      const kw = tokens.length > 0 ? keywordScoreOf(b, tokens).score : 0
      hits.push({ b, s: kw * 0.7 + normA * 0.3, reasons: tokens.length > 0 ? ['keyword'] : [] })
    }
  }

  // 稳定排序：分数降序，平局保持原相对顺序（Array.sort 在 V8 已稳定）。
  hits.sort((x, y) => y.s - x.s)
  const top = hits.length ? hits[0].s : 0
  return hits.map(h => ({
    block: h.b,
    score: h.s,
    // 匹配度归一 0~1：相对本轮最高分（无分时全 0）
    match: top > 0 ? Math.max(0, Math.min(1, h.s / top)) : 0,
    recallReason: h.reasons,
  }))
}

/**
 * 统一搜索入口（供 Modal 调用，兼容旧签名）：返回 block 数组。
 * 需要分数/召回原因时用 `searchLighthouseRanked`。
 */
export function searchLighthouse(
  blocks: HighlightBlock[],
  index: SearchIndex,
  query: string,
  opts: SearchOpts = {}
): HighlightBlock[] {
  return searchLighthouseRanked(blocks, index, query, opts).map(h => h.block)
}
