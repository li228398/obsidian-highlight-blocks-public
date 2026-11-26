/**
 * 高亮块 · 对外快照契约（Snapshot Contract）v1.2
 *
 * 用途：把插件内部私有缓存，转成一份「对外稳定」的只读投影，供配套 App / 离线阅读页消费。
 *
 * 设计原则：
 *  1. 本文件不 import obsidian，不碰 IO，纯类型 + 纯函数，可被单测直接调用。
 *  2. 字段只增不删；语义变更才升 schemaVersion。
 *  3. 字数口径不在这里实现 —— 直接复用 `utils/helpers` 的 countCharacters，
 *     任何复制都会与插件视图长期对不上（历史教训：契约里复制过一份，口径差一个正则）。
 *
 * 落盘由 snapshotPublisher 负责；这里是「构建 + 校验」。
 */

import { countCharacters } from '../utils/helpers'

/* ============================ 常量 ============================ */

/** 契约版本：加字段不改，语义变更才 +1 */
export const SNAPSHOT_SCHEMA_VERSION = 1

/** 镜像目录与文件名（相对库根，必须是**可见目录**，不能进 .obsidian） */
export const SNAPSHOT_DIR = '高亮块镜像'
export const SNAPSHOT_FILE = 'snapshot.json'
export const SNAPSHOT_PREV = 'snapshot.prev.json'
export const SNAPSHOT_META = 'snapshot.meta.json'
export const SNAPSHOT_HTML = '高亮块.html'

/**
 * 快照**结构**版本（不是 schemaVersion，仅供插件内部使用，不进契约语义）。
 * 快照结构一变（新增 / 改名字段）就 +1 → 发布指纹随之变化 → 下次导出必然重写一次。
 * 否则「结构改了但块内容没变」会被幂等跳过，新字段永远落不了盘。
 * 2026-11-05 P3：新增每卡 usageCount / lastUsedAt 与顶层 drafts 索引 → 2 升 3。
 */
export const PUBLISH_FORMAT = 3

export const PLUGIN_ID = 'obsidian-highlight-blocks'

/** 单篇文档正文上限（字符）。超出截断并置 truncated=true */
export const MAX_DOC_TEXT_CHARS = 200_000
/**
 * 全部文档正文合计上限（字符）。中文 3 字节/字，6,000,000 字 ≈ 18MB UTF-8，
 * 与「总量 20MB」的口径一致（按最坏情况估，宁可保守）。超出则放弃 docs，只留 context。
 */
export const MAX_TOTAL_DOC_CHARS = 6_000_000

/** 体积三档阈值（按「字符数 × 3 字节」保守估算 UTF-8 字节数） */
export const TIER_NORMAL_MAX_BYTES = 5 * 1024 * 1024
export const TIER_LARGE_MAX_BYTES = 20 * 1024 * 1024

/** 上下文取前后各多少行（默认值，可在设置里改） */
export const CONTEXT_LINES = 10
/** 上下文单侧字数上限（超出硬截断，末尾加 …） */
export const CONTEXT_MAX_CHARS = 800
/** 相邻块的行区间间隔 ≤ 此行数就合并成一段 */
export const MERGE_GAP_LINES = 20
/** 单篇精简文档的字数上限（用户给定硬约束） */
export const EXCERPT_MAX_CHARS = 10_000
/** 「导出这篇全文」按需导出时的单篇上限 */
export const FULL_DOC_MAX_CHARS = 200_000

/* ============================ 类型 ============================ */

/** 动态元数据：只带 App 用得到的字段。diary / lifeEvents 是无上限数组，故意不导出 */
export interface SnapshotMeta {
  copiedCount: number
  lastCopiedAt: number | null
  isFavorite: boolean
  isStar: boolean
  lastAccessedAt: number | null
  userRating?: number
  cardStatus?: string
  planToCite?: boolean
  /** 回复草稿使用台账聚合值（P3）：只由插件重算，App 只读 */
  usageCount?: number
  lastUsedAt?: number | null
}

/**
 * 块在原文里的位置与上下文。
 * 可为 null：文件读不到 / 锚点漂移 / 总量超限被放弃 —— 消费端必须容错。
 */
export interface SnapshotContext {
  /** 从块所在行向上扫到的标题层级，最多 3 层；没有标题则空数组 */
  sectionPath: string[]
  /** 块前文（≤ CONTEXT_MAX_CHARS 字） */
  before: string
  /** 块后文（≤ CONTEXT_MAX_CHARS 字） */
  after: string
  /**
   * 0-based 行索引，对应 docs[].text.split('\n')。
   * 显示行号时 +1。闭区间：lineStart ≤ lineEnd。
   */
  lineStart: number
  lineEnd: number
}

export interface SnapshotBlock {
  id: string
  content: string
  title?: string
  note?: string
  tags: string[]
  theme?: string
  filePath: string
  fileName: string
  lineNumber?: number
  createdAt: number
  updatedAt: number
  fileModifiedAt?: number
  contentHash: string
  meta: SnapshotMeta
  context: SnapshotContext | null
}

export interface SnapshotFile {
  path: string
  name: string
  ctime: number
  mtime: number
  blockCount: number
  wordCount: number
}

/** 精简后文档里的一个连续片段（自带行号，App 据此精确渲染） */
export interface SnapshotDocSegment {
  /** 0-based，对应原文 split('\n') 的索引 */
  lineStart: number
  /** 0-based，闭区间 */
  lineEnd: number
  text: string
}

/**
 * 只含「有高亮块的文档」，且默认是**精简版**（围绕高亮块上下区域整合而成），不是整篇原文。
 * 想细读某篇时用「导出这篇全文」按需导出。
 */
export interface SnapshotDoc {
  path: string
  name: string
  ctime: number
  mtime: number
  /** full=原文（仅按需导出时）；excerpt=精简版（常态） */
  mode: 'full' | 'excerpt'
  /** 原文总行数 - 保留行数 */
  omittedLines: number
  /** excerpt 模式下的连续片段；full 模式下为空数组 */
  segments: SnapshotDocSegment[]
  /** 本篇实际保留的正文字数（用于核对 EXCERPT_MAX_CHARS） */
  excerptChars: number
  /** 截断前的原始字符数 */
  textLength: number
  blockCount: number
  /** 是否因超过上限被硬截断（绝不以截断块正文为代价） */
  truncated: boolean
  /** excerpt：各段拼接（段间空行分隔）；full：原文。字段始终存在，旧版 App 不会白屏 */
  text: string
}

export interface SnapshotTombstone {
  id: string
  deletedAt: number
  title?: string
}

export interface Snapshot {
  schemaVersion: number
  pluginVersion: string
  /** 库名（App 拼 obsidian:// 深链要用；vaultId 是 hash，拼不了 URI） */
  vaultName: string
  vaultId: string
  /** 数据生成时间（毫秒）。内容未变时不更新，避免"每次尝试都显示刚刚" */
  generatedAt: number
  blockCount: number
  fileCount: number
  docCount: number
  /** 64 位 hex。对 blocks 按 id 排序后 (id + ':' + contentHash) join('|') 取 sha256 */
  sha256: string
  mode: 'monolith' | 'shards'
  files: SnapshotFile[]
  blocks: SnapshotBlock[]
  docs: SnapshotDoc[]
  deletedBlocks: SnapshotTombstone[]
  /** 精简文档的汇总统计：状态条直接读它，不用遍历全部 docs */
  stats: SnapshotStats
  /** 读取失败 / 总量超限等原因。消费端必须显示，不许静默吞掉 */
  warnings: string[]
  /** 回复草稿最小索引：只有编号与元数据，绝不带正文（§7.6 §1） */
  drafts?: SnapshotDraft[]
  draftsCount?: number
  /** 只算 draftId + 排序 cardIds + createdAt + source；不含 title/status/updatedAt */
  draftsHash?: string
}

/** 快照里的草稿条目：App 拿它防「隔段时间又挑同一批卡」，不拿正文 */
export interface SnapshotDraft {
  draftId: string
  cardIds: string[]
  createdAt: number
  source: 'plugin' | 'app'
  status: 'draft' | 'completed'
  title: string
  cardSetFp: string
}

/** 精简文档汇总统计（v5 §3.2）。App 已预先兼容：有 stats 优先读，没有就自己 Σ */
export interface SnapshotStats {
  /** 精简后**实际保留**的正文字符数 = Σ docs[].excerptChars */
  excerptChars: number
  /** 精简**前**的原文字符数 = Σ docs[].textLength */
  sourceChars: number
  /** 被精简掉的比例，**0~1 小数**（0.782 = 精简掉 78.2%、保留 21.8%）。原文为 0 时为 0 */
  omittedRatio: number
  /** 各降级档位的文档数，键为 'L0'…'L4'（见 ExcerptLevel） */
  levelCounts: Record<string, number>
}

/* ============================ 同步 sha256 ============================ */

const TE: TextEncoder | null = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null

function utf8Bytes(str: string): Uint8Array {
  if (TE) return TE.encode(str)
  // 兜底：手写 UTF-8。Obsidian（Electron/WebView）与 Node 都提供 TextEncoder，此分支实际不会进入。
  const out: number[] = []
  for (const ch of str) {
    const cp = ch.codePointAt(0) || 0
    if (cp < 0x80) out.push(cp)
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
  }
  return new Uint8Array(out)
}

const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

/**
 * 同步 sha256。**单条路径、无降级分支** —— 降级值不是 sha256 会让消费端校验永久失败
 * （历史教训：契约里曾用 FNV 兜底，产出 16 位十六进制却仍叫 sha256）。
 */
export function sha256Sync(text: string): string {
  const msg = utf8Bytes(text)
  const bitLen = msg.length * 8
  const blocks = Math.ceil((msg.length + 9) / 64)
  const buf = new Uint8Array(blocks * 64)
  buf.set(msg)
  buf[msg.length] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(buf.length - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(buf.length - 4, bitLen >>> 0, false)

  let H: number[] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const w = new Uint32Array(64)

  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]
      const y = w[i - 2]
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7]
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    H = [
      (H[0] + a) >>> 0, (H[1] + b) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0,
      (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0,
    ]
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('')
}

/* ============================ 工具 ============================ */

/** 增量时间轴口径：createdAt 优先，其次从 id（hl-<秒级时间戳>-<rand>）解析 */
export function getBlockCreatedAt(block: { id: string; createdAt?: number }): number {
  if (block.createdAt && block.createdAt > 0) return block.createdAt
  if (block.id && block.id.startsWith('hl-')) {
    const ts = parseInt(block.id.split('-')[1], 10)
    if (!isNaN(ts) && ts > 0) return ts * 1000
  }
  return 0
}

/** 保守估算 UTF-8 字节数（中文按 3 字节算，宁可高估） */
export function estimateBytes(chars: number): number {
  return chars * 3
}

/** 体积分档：决定消费端要不要"按需渲染"或隐藏全文入口。按**实际保留**的正文字数算，不按原文长度 */
export type SnapshotSizeTier = 'normal' | 'large' | 'no-docs'

export function sizeTierOf(snapshot: Snapshot): SnapshotSizeTier {
  const docs = snapshot.docs || []
  const kept = docs.reduce((n, d) => n + (d.excerptChars || (d.text ? d.text.length : 0)), 0)
  const bytes = estimateBytes(kept)
  if (docs.length === 0) return 'no-docs'
  if (bytes <= TIER_NORMAL_MAX_BYTES) return 'normal'
  if (bytes <= TIER_LARGE_MAX_BYTES) return 'large'
  return 'no-docs'
}

/**
 * 镜像统计侧车（snapshot.meta.json）：设置页只读它，避免为了显示几个数字而解析整份 snapshot.json。
 * 由发布器在每次成功写盘后一起写入；App 不消费它（可忽略）。
 */
export interface SnapshotStat {
  /** 数据生成时间（毫秒） */
  generatedAt: number
  blockCount: number
  docCount: number
  fileCount: number
  /** 精简文档实际保留字数（includeDocs 为 false 时为 0） */
  excerptChars: number
  /** 快照文件字节数（UTF-8 估算，与发布器口径一致） */
  bytes: number
  tier: SnapshotSizeTier
  mode: 'monolith' | 'shards'
  includeDocs: boolean
  /** 发布指纹：插件侧「要不要重写盘」的判据（口径比 snapshot.sha256 更全，见 computePublishFingerprint） */
  fingerprint: string
}

/**
 * 发布指纹：插件侧决定「这次要不要重写盘」的判据。
 *
 * 与 `Snapshot.sha256` 的区别（**别合并**）：
 *  - `sha256` 是**契约字段**，口径固定为「块 id + 块正文」，App 拿它做去重与校验，**不能改**。
 *  - 指纹是**插件内部判据**，口径更全：块正文之外还纳入标题 / 备注 / 标签 / 主题 / 动态元数据、
 *    导出参数（includeDocs / contextLines）与精简文档摘要。
 * 否则会出现「改了标题、改了备注、打了评分、改了上下文行数，导出却被判为无变化」的陈旧问题。
 */
/** cardIds 集合指纹：去重 → 字典序 → join('|') → sha256 前 16 位，忽略勾选顺序 */
export function cardSetFingerprint(ids: string[]): string {
  const s = Array.from(new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))).sort().join('|')
  return sha256Sync(s).slice(0, 16)
}

/** 与 App 侧 contract.draftsDigest 完全同口径：只算不可变字段，按 draftId 排序后 '|' 连接 */
export function draftsDigest(drafts: SnapshotDraft[]): string {
  const parts = (Array.isArray(drafts) ? drafts : []).slice()
    .sort((a, b) => String(a.draftId || '').localeCompare(String(b.draftId || '')))
    .map((d) => [
      String(d.draftId || ''),
      Array.from(new Set((Array.isArray(d.cardIds) ? d.cardIds : []).map(String))).sort().join(','),
      String(d.createdAt != null ? d.createdAt : ''),
      String(d.source || ''),
    ].join(':'))
  return sha256Sync(parts.join('|'))
}

export function computePublishFingerprint(input: {
  blocks: Array<{
    id: string
    contentHash: string
    /** 标题。**必须纳入**：正文不变、只改标题时，指纹不变就会跳过写盘 → 镜像里留着旧标题 */
    title?: string | null
    note?: string | null
    tags?: string[]
    theme?: string | null
    meta?: unknown
  }>
  docs?: Array<{ path: string; textLength?: number; excerptChars?: number }>
  includeDocs: boolean
  contextLines: number
  /** 结构版本，默认 PUBLISH_FORMAT；改结构时递增常量即可，调用方无需传 */
  format?: number
  /** 草稿索引摘要：只新建草稿也要触发重写，否则 App 永远看不到新索引 */
  draftsHash?: string
}): string {
  const blockPart = (input.blocks || [])
    .map((b) => [
      b.id,
      b.contentHash || '',
      b.title ?? '',
      b.note ?? '',
      Array.isArray(b.tags) ? b.tags.join(',') : '',
      b.theme ?? '',
      b.meta == null ? '' : JSON.stringify(b.meta),
    ].join(':'))
    .join('|')
  const docsPart = input.includeDocs
    ? (input.docs || []).map((d) => `${d.path}:${d.textLength ?? 0}:${d.excerptChars ?? 0}`).join('|')
    : ''
  return sha256Sync([
    String(input.format ?? PUBLISH_FORMAT),
    blockPart,
    input.includeDocs ? '1' : '0',
    String(input.contextLines),
    docsPart,
    String(input.draftsHash ?? ''),
  ].join('#'))
}

/* ============================ 精简（excerpt） ============================ */

/** 一个高亮块在原文里的行区间（0-based，闭区间） */
export interface BlockRange {
  id: string
  lineStart: number
  lineEnd: number
}

export interface ExcerptOptions {
  /** 块前后各取几行，默认 CONTEXT_LINES */
  contextLines?: number
  /** 间隔 ≤ 此值的相邻区间合并成一段，默认 MERGE_GAP_LINES */
  mergeGapLines?: number
  /** 单篇字数上限，默认 EXCERPT_MAX_CHARS */
  maxChars?: number
  /** 重点块（有备注/收藏/星标/评分）—— 降级时它们保留完整窗口 */
  priorityIds?: Set<string>
}

export type ExcerptLevel = 0 | 1 | 2 | 3 | 4

export interface ExcerptResult {
  segments: SnapshotDocSegment[]
  omittedLines: number
  excerptChars: number
  /** 是否触发硬降级 */
  truncated: boolean
  /** 实际生效的降级档位 */
  level: ExcerptLevel
  contextLines: number
  /** 因单篇上限被挤出精简视图的块数（这些块的正文仍在 blocks[] 里，只是文档视图不展示） */
  droppedBlockCount: number
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function segmentText(lines: string[], s: number, e: number): string {
  return lines.slice(s, e + 1).join('\n')
}

function charsOf(segments: SnapshotDocSegment[]): number {
  return segments.reduce((n, s) => n + s.text.length, 0)
}

/** 按 contextLines 展开 → 按间隔合并 → 得到候选片段 */
function candidateSegments(
  lines: string[],
  ranges: BlockRange[],
  contextLines: number,
  mergeGapLines: number,
  priorityIds?: Set<string>,
): SnapshotDocSegment[] {
  const last = lines.length - 1
  const expanded = ranges
    .map((r) => {
      const ctx = priorityIds && !priorityIds.has(r.id) ? Math.min(2, contextLines) : contextLines
      return { s: clamp(r.lineStart - ctx, 0, last), e: clamp(r.lineEnd + ctx, 0, last), id: r.id }
    })
    .filter((r) => r.e >= r.s)
    .sort((a, b) => a.s - b.s || a.e - b.e)

  const out: SnapshotDocSegment[] = []
  for (const r of expanded) {
    const prev = out[out.length - 1]
    if (prev && r.s <= prev.lineEnd + mergeGapLines + 1) {
      if (r.e > prev.lineEnd) {
        prev.text = prev.text + '\n' + segmentText(lines, prev.lineEnd + 1, r.e)
        prev.lineEnd = r.e
      }
    } else {
      out.push({ lineStart: r.s, lineEnd: r.e, text: segmentText(lines, r.s, r.e) })
    }
  }
  return out
}

/**
 * 把一篇文档压成「围绕高亮块的精简版」。
 *
 * 性质：体积只跟块数和窗口有关，与文档长度脱钩；摘得越密，片段越重叠、越接近全文。
 *
 * 降级顺序（单篇超 maxChars 时）：
 *   L1 窗口减半 → L2 窗口 3 行 + 收紧合并间隔 → L3 重点块保全文窗口、普通块只留 ±2 行
 *   → L4 仍超则整段舍弃（普通块优先），**绝不为省字数截断块正文本身**。
 */
export function buildDocExcerpt(lines: string[], ranges: BlockRange[], options: ExcerptOptions = {}): ExcerptResult {
  const maxChars = options.maxChars ?? EXCERPT_MAX_CHARS
  const priorityIds = options.priorityIds

  const finish = (segments: SnapshotDocSegment[], level: ExcerptLevel, contextLines: number): ExcerptResult => {
    const kept = segments.reduce((n, s) => n + (s.lineEnd - s.lineStart + 1), 0)
    return {
      segments,
      omittedLines: Math.max(0, lines.length - kept),
      excerptChars: charsOf(segments),
      truncated: false,
      level,
      contextLines,
      droppedBlockCount: 0,
    }
  }

  if (ranges.length === 0) {
    return {
      segments: [],
      omittedLines: lines.length,
      excerptChars: 0,
      truncated: false,
      level: 0,
      contextLines: options.contextLines ?? CONTEXT_LINES,
      droppedBlockCount: 0,
    }
  }

  // L0 / L1 / L2 / L3：逐级重算，第一个不超标的就用
  const l0 = candidateSegments(lines, ranges, options.contextLines ?? CONTEXT_LINES, options.mergeGapLines ?? MERGE_GAP_LINES)
  if (charsOf(l0) <= maxChars) return finish(l0, 0, options.contextLines ?? CONTEXT_LINES)

  const l1 = candidateSegments(lines, ranges, 5, options.mergeGapLines ?? MERGE_GAP_LINES)
  if (charsOf(l1) <= maxChars) return finish(l1, 1, 5)

  const l2 = candidateSegments(lines, ranges, 3, 10)
  if (charsOf(l2) <= maxChars) return finish(l2, 2, 3)

  const l3 = candidateSegments(lines, ranges, options.contextLines ?? CONTEXT_LINES, 10, priorityIds)
  if (charsOf(l3) <= maxChars) return finish(l3, 3, options.contextLines ?? CONTEXT_LINES)

  // L4：先保证"每个块自身至少出现一次"，再用剩余预算按序补片段。
  //    仍装不下的块会被挤出精简视图（正文仍在 blocks[]，只在文档视图里不展示），
  //    用 droppedBlockCount 告知，绝不为省字数截断块正文本身。
  const minSegs: SnapshotDocSegment[] = ranges
    .map((r) => ({ lineStart: r.lineStart, lineEnd: r.lineEnd, text: segmentText(lines, r.lineStart, r.lineEnd) }))
    .sort((a, b) => a.lineStart - b.lineStart)
  const minimal: SnapshotDocSegment[] = []
  for (const s of minSegs) {
    const prev = minimal[minimal.length - 1]
    if (prev && s.lineStart <= prev.lineEnd + 1) {
      if (s.lineEnd > prev.lineEnd) {
        prev.text = prev.text + '\n' + segmentText(lines, prev.lineEnd + 1, s.lineEnd)
        prev.lineEnd = s.lineEnd
      }
    } else {
      minimal.push({ ...s })
    }
  }
  const out: SnapshotDocSegment[] = []
  let total = 0
  for (const s of minimal) {
    if (total + s.text.length > maxChars) continue
    out.push(s)
    total += s.text.length
  }
  const covered = new Set<number>()
  for (const s of out) for (let i = s.lineStart; i <= s.lineEnd; i++) covered.add(i)
  const dropped = ranges.filter((r) => {
    for (let i = r.lineStart; i <= r.lineEnd; i++) if (covered.has(i)) return false
    return true
  }).length
  const kept = out.reduce((n, s) => n + (s.lineEnd - s.lineStart + 1), 0)
  return {
    segments: out,
    omittedLines: Math.max(0, lines.length - kept),
    excerptChars: total,
    truncated: true,
    level: 4,
    contextLines: options.contextLines ?? CONTEXT_LINES,
    droppedBlockCount: dropped,
  }
}

/* ============================ 构建 ============================ */

export interface SnapshotBlockInput {
  id: string
  content: string
  title?: string
  note?: string
  tags?: string[]
  theme?: string
  filePath: string
  fileName: string
  lineNumber?: number
  createdAt: number
  updatedAt: number
  fileModifiedAt?: number
  /** 由发布器按锚点定位后给出；取不到一律 null，不要瞎猜 */
  context?: SnapshotContext | null
}

export interface BuildSnapshotInput {
  pluginVersion: string
  vaultName: string
  vaultId: string
  mode: 'monolith' | 'shards'
  blocks: SnapshotBlockInput[]
  /** 动态元数据（dynamic-data.json.blocks），按 id */
  metaById: Record<string, Partial<SnapshotMeta>>
  /** 扫描记录，提供 ctime / lastModified */
  scanRecords?: Record<string, { ctime?: number; lastModified?: number }>
  /** 缓存里的 files[].mtime，优先级高于 scanRecords.lastModified */
  fileMtime?: Record<string, number>
  /** 文档全文（只含有块的文档）；发布器负责读取与截断 */
  docs?: SnapshotDoc[]
  /** 各降级档位的文档数（'L0'…'L4'）；由发布器在精简时统计，用于 stats.levelCounts */
  levelCounts?: Record<string, number>
  deletedBlocks?: SnapshotTombstone[]
  warnings?: string[]
  now?: number
}

/**
 * 纯函数：把插件状态转成快照对象。调用方负责序列化与原子写盘。
 * 同步实现 —— sha256 用同步版本，332 块是毫秒级，不需要异步队列。
 */
export function buildSnapshot(input: BuildSnapshotInput): Snapshot {
  const now = input.now ?? Date.now()
  const metaById = input.metaById || {}
  const scanRecords = input.scanRecords || {}
  const fileMtime = input.fileMtime || {}

  const blocks: SnapshotBlock[] = []
  for (const b of input.blocks) {
    const m = metaById[b.id] || {}
    blocks.push({
      id: b.id,
      content: b.content || '',
      title: b.title,
      note: b.note,
      tags: Array.isArray(b.tags) ? b.tags.slice() : [],
      theme: b.theme,
      filePath: b.filePath || '',
      fileName: b.fileName || (b.filePath || '').split('/').pop() || '',
      lineNumber: b.lineNumber,
      createdAt: b.createdAt || 0,
      updatedAt: b.updatedAt || 0,
      fileModifiedAt: b.fileModifiedAt,
      contentHash: sha256Sync(b.content || ''),
      meta: {
        copiedCount: m.copiedCount ?? 0,
        lastCopiedAt: m.lastCopiedAt ?? null,
        isFavorite: !!m.isFavorite,
        isStar: !!m.isStar,
        lastAccessedAt: m.lastAccessedAt ?? null,
        userRating: m.userRating,
        cardStatus: m.cardStatus,
        planToCite: m.planToCite,
      },
      context: b.context ?? null,
    })
  }

  // 按 id 排序：同一内容必须产出同一份序列化结果，这是"内容幂等"的前提
  blocks.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))

  const fileMap = new Map<string, SnapshotFile>()
  for (const b of blocks) {
    const fp = b.filePath || ''
    let f = fileMap.get(fp)
    if (!f) {
      const sr = scanRecords[fp]
      f = {
        path: fp,
        name: b.fileName || fp.split('/').pop() || fp,
        ctime: sr?.ctime ?? 0,
        mtime: fileMtime[fp] ?? sr?.lastModified ?? 0,
        blockCount: 0,
        wordCount: 0,
      }
      fileMap.set(fp, f)
    }
    f.blockCount++
    f.wordCount += countCharacters(b.content)
  }
  const files = Array.from(fileMap.values()).sort((x, y) => (x.path < y.path ? -1 : 1))

  const docs = (input.docs || []).slice().sort((x, y) => (x.path < y.path ? -1 : 1))
  const docBlockCount = new Map<string, number>()
  for (const b of blocks) docBlockCount.set(b.filePath, (docBlockCount.get(b.filePath) || 0) + 1)
  for (const d of docs) {
    if (typeof d.blockCount !== 'number') d.blockCount = docBlockCount.get(d.path) || 0
  }

  // stats：状态条直接读，免得消费端遍历全部 docs。口径与 sizeTierOf 一致（都按**实际保留**算）
  const statsExcerptChars = docs.reduce((n, d) => n + (d.excerptChars || 0), 0)
  const statsSourceChars = docs.reduce((n, d) => n + (d.textLength || 0), 0)
  const stats: SnapshotStats = {
    excerptChars: statsExcerptChars,
    sourceChars: statsSourceChars,
    omittedRatio: statsSourceChars > 0
      ? Math.min(1, Math.max(0, 1 - statsExcerptChars / statsSourceChars))
      : 0,
    levelCounts: { ...(input.levelCounts || {}) },
  }

  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    pluginVersion: input.pluginVersion,
    vaultName: input.vaultName,
    vaultId: input.vaultId,
    generatedAt: now,
    blockCount: blocks.length,
    fileCount: files.length,
    docCount: docs.length,
    sha256: sha256Sync(blocks.map((b) => b.id + ':' + b.contentHash).join('|')),
    mode: input.mode,
    files,
    blocks,
    docs,
    stats,
    deletedBlocks: input.deletedBlocks || [],
    warnings: input.warnings || [],
  }
}

/* ============================ 校验 ============================ */

export interface ValidateResult {
  ok: boolean
  errors: string[]
  warnings: string[]
  tier: SnapshotSizeTier
}

const HEX64 = /^[0-9a-f]{64}$/

/**
 * 消费端（App / 发布前自检）校验。
 * 三条硬校验 + 若干软提示，专门拦"半截文件"与"版本错配"。
 */
export function validateSnapshot(raw: unknown, supportedSchema: number = SNAPSHOT_SCHEMA_VERSION): ValidateResult {
  const errors: string[] = []
  const warnings: string[] = []
  const empty: ValidateResult = { ok: false, errors: ['快照不是对象'], warnings, tier: 'no-docs' }
  if (!raw || typeof raw !== 'object') return empty
  const s = raw as Snapshot

  if (typeof s.schemaVersion !== 'number') errors.push('缺少 schemaVersion')
  else if (s.schemaVersion > supportedSchema) {
    errors.push(`schemaVersion ${s.schemaVersion} 高于支持版本 ${supportedSchema}（应降级为只读）`)
  }

  if (!Array.isArray(s.blocks)) errors.push('缺少 blocks 数组')
  if (!Array.isArray(s.files)) errors.push('缺少 files 数组')

  if (typeof s.blockCount === 'number' && Array.isArray(s.blocks) && s.blockCount !== s.blocks.length) {
    errors.push(`blockCount 声明 ${s.blockCount} 与实际 ${s.blocks.length} 不符（可能是截断写入）`)
  }

  // 哈希必须是 64 位 hex：长度不对说明走了降级实现或被截断，必须拦下
  if (typeof s.sha256 !== 'string' || !HEX64.test(s.sha256)) {
    errors.push('sha256 不是 64 位十六进制（可能被截断或走了非 sha256 实现）')
  }

  const ids = new Set<string>()
  for (const b of s.blocks || []) {
    if (!b || !b.id) {
      errors.push('存在缺少 id 的块')
      break
    }
    if (ids.has(b.id)) warnings.push(`重复块 id: ${b.id}`)
    ids.add(b.id)
    if (typeof b.createdAt !== 'number') warnings.push(`块 ${b.id} 缺少 createdAt，增量视图将回退到 id 时间戳`)
    if (b.context) {
      const c = b.context
      if (typeof c.lineStart !== 'number' || typeof c.lineEnd !== 'number') {
        warnings.push(`块 ${b.id} 的 context 行号缺失，无法在文档内高亮`)
      } else if (c.lineStart > c.lineEnd) {
        warnings.push(`块 ${b.id} 的 context 行号区间颠倒（${c.lineStart} > ${c.lineEnd}）`)
      }
    }
  }

  for (const f of s.files || []) {
    if (!f || !f.path) errors.push('存在缺少 path 的文件项')
  }

  const docs = s.docs || []
  for (const d of docs) {
    if (typeof d.text !== 'string') warnings.push(`文档 ${d.path || '?'} 缺少正文，全文视图不可用`)
    if (d.truncated) warnings.push(`文档 ${d.path || '?'} 过长已截断，仅显示前 ${MAX_DOC_TEXT_CHARS} 字`)
  }

  if (!s.generatedAt) warnings.push('缺少 generatedAt，无法提示数据陈旧度')
  if (typeof s.docCount === 'number' && docs.length !== s.docCount) {
    warnings.push(`docCount 声明 ${s.docCount} 与实际 ${docs.length} 不符`)
  }
  for (const w of s.warnings || []) warnings.push(`插件提示：${w}`)

  return { ok: errors.length === 0, errors, warnings, tier: sizeTierOf(s) }
}
