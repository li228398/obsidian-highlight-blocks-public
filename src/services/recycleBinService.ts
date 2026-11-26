/**
 * 回收站 · 数据层（阶段 A-2）
 * ------------------------------------------------------------------
 * 为什么要把墓碑从 `dynamic-data.json` 搬出来：
 *   现有 `DeletedBlockRecord` 挂在 dynamic-data 上，**硬上限 50 条**（超了直接 `slice(0,50)` 丢最老的），
 *   另有 30 天 TTL。dynamic-data 里同时放着评分/收藏/日记等唯一真相，每次删除都要整份落盘。
 * 回收站要长期保留、量大、写频繁，混在一起会拖累那份唯一真相 —— 故独立成 `recycle-bin.json`。
 *
 * 本文件只做**数据形态与纯逻辑**，不决定 UI；读写通过极小的 fs 接口注入，便于单测（不依赖 obsidian）。
 *
 * 范围界定（用户 2026-10-27 拍板）：只收纳**明确删除**的块。
 * `mergeTwinBlocks` / `pruneGhostBlocks` 这类**不写墓碑** —— 它们倒掉的大多是低质块，
 * 不值得为它动 `BlockService` 的护城河代码。
 */

import type { DeletedBlockRecord } from '../types'

export const RECYCLE_BIN_FILE = 'recycle-bin.json'
export const RECYCLE_BIN_VERSION = 1

/** 墓碑来源：只登记会走到 `addDeletedBlock` 的三条路径 */
export type RecycleSource = 'user' | 'batch' | 'file-deleted'

/** 删除瞬间的动态元数据快照 —— `batch-backup` 明确不还原这部分，所以必须由回收站自己带 */
export interface RecycleMetaSnapshot {
  rating?: number
  favorite?: boolean
  cardStatus?: string
  planToCite?: boolean
  copyCount?: number
}

/** 一条回收项 = 删除时的块本体 + 原位信息 + 元数据快照 */
export interface RecycleItem {
  id: string
  filePath: string
  /** 删除时所在行号；老墓碑无此字段，缺失时只能追加到文末 */
  lineNumber?: number
  title: string
  content: string
  theme: string
  tags: string[]
  createdAt: number
  /** 删除前的最后编辑时间（块上有 updatedAt；老墓碑没有则为 undefined） */
  updatedAt?: number
  deletedAt: number
  deletedBy: RecycleSource
  meta: RecycleMetaSnapshot
  /** 体积估算（字节），用于容量淘汰 */
  bytes: number
  /**
   * 删除时的**原始行文本**（含 callout 起止行）。
   * 恢复必须靠它才能忠实还原——光有 title/content 重建不出主题、缩进、时间戳等格式。
   */
  rawText?: string
}

export interface RecycleBinData {
  version: number
  items: RecycleItem[]
}

/** 三轮淘汰阈值：条数 / 体积 / 时间，任一一超限就从最老的开始丢 */
export interface RecycleBinLimits {
  maxItems: number
  maxBytes: number
  maxAgeDays: number
}

export const DEFAULT_RECYCLE_LIMITS: RecycleBinLimits = {
  maxItems: 500,
  maxBytes: 2 * 1024 * 1024,
  maxAgeDays: 30,
}

export function emptyRecycleBinData(): RecycleBinData {
  return { version: RECYCLE_BIN_VERSION, items: [] }
}

/**
 * 体积估算：中文按 3 字节、其余按 1 字节（不用 Buffer，保证移动端可用）。
 * 精度不要求准，只要求**可比较** —— 容量淘汰按相对大小排序即可。
 */
export function estimateBytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    bytes += text.charCodeAt(i) > 0x7f ? 3 : 1
  }
  return bytes
}

/** 把既有 `DeletedBlockRecord` 转成回收项（补齐缺字段，不丢原信息） */
export function convertRecord(
  record: DeletedBlockRecord,
  source: RecycleSource = 'user',
  lineNumber?: number,
  rawText?: string
): RecycleItem {
  const content = record.content ?? ''
  return {
    id: record.id,
    filePath: record.filePath ?? '',
    lineNumber,
    title: record.title ?? '',
    content,
    theme: record.theme ?? '',
    tags: Array.isArray(record.tags) ? [...record.tags] : [],
    createdAt: record.createdAt ?? 0,
    deletedAt: record.deletedAt ?? Date.now(),
    deletedBy: (record.deletedBy as RecycleSource) ?? source,
    meta: {},
    bytes: estimateBytes(content),
    rawText,
  }
}

/**
 * 恢复时的插入计划（纯函数，便于单测）：
 * · 行号有效（0 ≤ n ≤ 行数）→ **原位插回**
 * · 行号缺失 / 越界（文件被改过）→ 追加到末尾，并明确告知"未恢复到原位"
 */
export function planRestore(
  lines: string[],
  lineNumber: number | undefined,
  rawText: string
): { lines: string[]; mode: 'in-place' | 'append' } {
  const block = rawText.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  const blockLines = block.split('\n')
  const valid = typeof lineNumber === 'number' && lineNumber >= 0 && lineNumber <= lines.length

  if (valid) {
    const next = [...lines]
    next.splice(lineNumber as number, 0, ...blockLines)
    return { lines: next, mode: 'in-place' }
  }

  const next = [...lines]
  // 追加时与已有内容隔一个空行，避免和上一个块的末尾粘在一起
  while (next.length > 0 && next[next.length - 1].trim() === '') next.pop()
  if (next.length > 0) next.push('')
  next.push(...blockLines)
  next.push('')
  return { lines: next, mode: 'append' }
}

export interface EvictResult {
  /** 按 deletedAt 倒序（新的在前），UI 可直接渲染 */
  items: RecycleItem[]
  byAge: number
  byCount: number
  byBytes: number
}

/**
 * 淘汰顺序：先时间 → 再条数 → 再体积，每轮都从**最老**的开始丢。
 */
export function applyLimits(
  input: RecycleItem[],
  limits: RecycleBinLimits = DEFAULT_RECYCLE_LIMITS,
  now: number = Date.now()
): EvictResult {
  const cutoff = now - limits.maxAgeDays * 86400000
  let byAge = 0
  let byCount = 0
  let byBytes = 0

  const kept = input.filter((it) => {
    const alive = it.deletedAt >= cutoff
    if (!alive) byAge += 1
    return alive
  })

  const sorted = [...kept].sort((a, b) => a.deletedAt - b.deletedAt)

  while (sorted.length > limits.maxItems) {
    sorted.shift()
    byCount += 1
  }

  let total = sorted.reduce((s, it) => s + it.bytes, 0)
  while (sorted.length > 0 && total > limits.maxBytes) {
    const dropped = sorted.shift()
    if (!dropped) break
    total -= dropped.bytes
    byBytes += 1
  }

  return { items: sorted.reverse(), byAge, byCount, byBytes }
}

/** 新墓碑合并进已有数据，并立刻过一遍淘汰；同 id 保留最新那条 */
export function mergeItems(
  data: RecycleBinData,
  incoming: RecycleItem[],
  limits: RecycleBinLimits = DEFAULT_RECYCLE_LIMITS,
  now: number = Date.now()
): { data: RecycleBinData; evicted: EvictResult } {
  const map = new Map<string, RecycleItem>()
  for (const it of data.items) map.set(it.id, it)
  for (const it of incoming) map.set(it.id, it)
  const evicted = applyLimits([...map.values()], limits, now)
  return { data: { version: RECYCLE_BIN_VERSION, items: evicted.items }, evicted }
}

export function totalBytes(items: RecycleItem[]): number {
  return items.reduce((s, it) => s + it.bytes, 0)
}

/** 三个分页：最近删除（可恢复）/ 近重复 / 清理候选 */
export type RecycleTab = 'recent' | 'duplicates' | 'candidates'

/** 风险等级：决定按钮是"建议"还是"危险操作" */
export type RecycleRisk = 'safe' | 'review' | 'risky'

/** 一条清理候选（近重复组 / 低价值组共用同一形态，UI 才不用分两套渲染） */
export interface RecycleCandidate {
  key: string
  kind: 'near-duplicate' | 'lonely' | 'unrated' | 'stale' | 'thin' | 'unused'
  title: string
  /** 涉及块数 */
  count: number
  /** 清理后可回收的字节估算 */
  reclaimBytes: number
  risk: RecycleRisk
  detail: string
}

// ─────────────────────────────── 读写 ───────────────────────────────

/** 极小的读写接口：只要这两个方法，方便用内存假实现做单测 */
export interface RecycleBinFs {
  read(path: string): Promise<string | null>
  write(path: string, data: string): Promise<void>
}

/** 读取回收站；文件不存在 / 解析失败一律返回空数据 —— 回收站挂了不能影响主流程 */
export async function loadRecycleBin(fs: RecycleBinFs, path: string): Promise<RecycleBinData> {
  try {
    const raw = await fs.read(path)
    if (!raw) return emptyRecycleBinData()
    const parsed = JSON.parse(raw) as RecycleBinData
    if (!parsed || !Array.isArray(parsed.items)) return emptyRecycleBinData()
    // 老数据补字段，避免 UI 里到处判空
    return {
      version: RECYCLE_BIN_VERSION,
      items: parsed.items.map((it) => ({
        ...it,
        meta: it.meta ?? {},
        tags: it.tags ?? [],
        bytes: typeof it.bytes === 'number' ? it.bytes : estimateBytes(it.content ?? ''),
      })),
    }
  } catch {
    return emptyRecycleBinData()
  }
}

export async function saveRecycleBin(fs: RecycleBinFs, path: string, data: RecycleBinData): Promise<void> {
  await fs.write(path, JSON.stringify(data))
}

/**
 * 追加一批墓碑并落盘：读 → 合并 → 淘汰 → 写，一次做完，避免多处各自写造成互相覆盖。
 * `now` 显式可注入：**淘汰必须可复现**，不能依赖调用发生在哪一刻。
 */
export async function appendRecycleItems(
  fs: RecycleBinFs,
  path: string,
  incoming: RecycleItem[],
  limits: RecycleBinLimits = DEFAULT_RECYCLE_LIMITS,
  now: number = Date.now()
): Promise<{ data: RecycleBinData; evicted: EvictResult }> {
  const current = await loadRecycleBin(fs, path)
  const merged = mergeItems(current, incoming, limits, now)
  await saveRecycleBin(fs, path, merged.data)
  return merged
}
