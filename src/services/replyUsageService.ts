/**
 * 回复草稿 · 使用台账（P2 / P3 · 2026-11-05）
 *
 * 口径（数据交付-给App方.md §7.6）：
 *   · 使用 ≠ 选中：只有「首次复制 / 标记完成」且卡片仍在 cardIds、正文里还留着原文，才算一次使用；
 *   · usageCount = 去重键 (source, draftId, cardId, mode) 的事件条数，同一草稿改了再复制不重复计数；
 *   · App 只递交事件、插件只重算聚合；本服务是插件侧唯一写入点。
 *
 * 落盘：独立文件 `.obsidian/plugins/<id>/reply-usage.json`，**不塞进 analytics-data.json**
 * （2026-08-05 工坊历史被 storage 竞态覆盖的血案）。read-modify-write 走共享 `withFileWriteLock`。
 *
 * 本文件顶层无 obsidian 运行时依赖，便于单测直接调用纯函数。
 */
import type { HighlightBlock } from '../types'
import { withFileWriteLock } from '../core/fileLock'
import { normalizeCardContent, type ReplyDraftMeta } from './replyDraftService'
import { swallow } from '../utils/swallow'

export const USAGE_CHANGED_EVENT = 'hlb:reply-usage-changed'
export const USAGE_LEDGER_VERSION = 1
/** 只封住无限增长，不是现在就要裁剪（规范 §30：阈值远高于当前实测） */
export const USAGE_EVENT_CAP = 5000

export type UsageMode = 'draft' | 'copy' | 'quote'

export interface UsageEvent {
  source: 'plugin' | 'app'
  draftId: string
  cardId: string
  mode: UsageMode
  ts: number
}

export interface UsageLedger {
  version: number
  events: UsageEvent[]
}

export interface CardUsageStat {
  usageCount: number
  lastUsedAt: number
  recent30d: number
}

export type UsageStats = Record<string, CardUsageStat>

export function emptyLedger(): UsageLedger {
  return { version: USAGE_LEDGER_VERSION, events: [] }
}

function uniq(ids: unknown): string[] {
  return Array.from(new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean)))
}

function normalizeMode(m: unknown): UsageMode {
  return m === 'quote' ? 'quote' : m === 'draft' ? 'draft' : 'copy'
}

/** 幂等键：同一来源、同一草稿、同一张卡、同一模式只算一次 */
export function usageEventKey(e: UsageEvent): string {
  return `${e.source}|${e.draftId}|${e.cardId}|${e.mode}`
}

export function normalizeUsageEvent(raw: any): UsageEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw.source === 'app' ? 'app' : 'plugin'
  const draftId = String(raw.draftId || '').trim()
  const cardId = String(raw.cardId || '').trim()
  if (!draftId || !cardId) return null
  return { source, draftId, cardId, mode: normalizeMode(raw.mode), ts: Number(raw.ts) || 0 }
}

export function normalizeLedger(raw: any): UsageLedger {
  const events: UsageEvent[] = []
  const seen = new Set<string>()
  for (const r of Array.isArray(raw?.events) ? raw.events : []) {
    const e = normalizeUsageEvent(r)
    if (!e) continue
    const k = usageEventKey(e)
    if (seen.has(k)) continue
    seen.add(k)
    events.push(e)
  }
  return { version: USAGE_LEDGER_VERSION, events }
}

/** 合并（老事件保留，新事件只在键不同时追加）；按 ts 倒序，超出上限裁掉最老的 */
export function mergeUsageEvents(base: UsageEvent[], incoming: UsageEvent[]): UsageEvent[] {
  const out: UsageEvent[] = []
  const seen = new Set<string>()
  for (const r of [...(base || []), ...(incoming || [])]) {
    const e = normalizeUsageEvent(r)
    if (!e) continue
    const k = usageEventKey(e)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(e)
  }
  out.sort((a, b) => (b.ts || 0) - (a.ts || 0))
  return out.slice(0, USAGE_EVENT_CAP)
}

export function computeUsageStats(events: UsageEvent[], now: number = Date.now()): UsageStats {
  const cutoff = now - 30 * 24 * 3600 * 1000
  const out: UsageStats = {}
  for (const r of events || []) {
    const e = normalizeUsageEvent(r)
    if (!e) continue
    const s = out[e.cardId] || { usageCount: 0, lastUsedAt: 0, recent30d: 0 }
    s.usageCount += 1
    s.lastUsedAt = Math.max(s.lastUsedAt, e.ts)
    if (e.ts >= cutoff) s.recent30d += 1
    out[e.cardId] = s
  }
  return out
}

export function topUsedCards(stats: UsageStats, limit = 5): Array<{ cardId: string } & CardUsageStat> {
  return Object.entries(stats || {})
    .map(([cardId, s]) => ({ cardId, ...s }))
    .sort((a, b) => b.usageCount - a.usageCount || b.lastUsedAt - a.lastUsedAt)
    .slice(0, limit)
}

/**
 * 定稿时的轻量核对（§7 拍板）：只判断「这张卡的原文还在不在」，不做 diff / 哈希 / 全库反查。
 * 正文被改写后原文找不到 → 标「疑似未用」，不计入使用次数，避免把「选了没用」算成用了。
 * 与 P1 撤销同用「卡片当前正文」，不落生成时快照；极短文本（<4 字）无法可靠判定，按已用计。
 */
export function buildUsageEventsForDraft(
  meta: ReplyDraftMeta,
  body: string,
  blocks: HighlightBlock[],
  now: number = Date.now(),
): { events: UsageEvent[]; skippedIds: string[] } {
  const text = String(body ?? '')
  const byId = new Map<string, HighlightBlock>((blocks || []).map((b) => [String(b?.id), b]))
  const events: UsageEvent[] = []
  const skippedIds: string[] = []
  for (const cardId of uniq(meta?.cardIds)) {
    const raw = normalizeCardContent(byId.get(cardId)?.content)
    // 中文 4~5 字已经足够做存在性核对；阈值定高了会把「第二段原文」误当成无法判定
    const stillThere = !raw || raw.length < 4 || text.includes(raw)
    if (!stillThere) { skippedIds.push(cardId); continue }
    events.push({ source: 'plugin', draftId: meta.draftId, cardId, mode: 'draft', ts: now })
  }
  return { events, skippedIds }
}

/**
 * P4 写回预留：把 App 导出的 `hlb-usage-*.json` 摊平成逐卡事件。
 * 只认 schemaVersion=1 + source='app'，其余一律忽略；聚合由插件重算，绝不采信 App 给的数字。
 */
export function normalizeAppUsagePayload(raw: any, now: number = Date.now()): UsageEvent[] {
  if (!raw || raw.schemaVersion !== 1 || raw.source !== 'app' || !Array.isArray(raw.events)) return []
  const out: UsageEvent[] = []
  for (const e of raw.events) {
    const draftId = String(e?.draftId || '').trim()
    if (!draftId) continue
    for (const cardId of uniq(e.cardIds)) {
      out.push({ source: 'app', draftId, cardId, mode: normalizeMode(e.mode), ts: Number(e.ts) || now })
    }
  }
  return out
}

/* ==================== P4 · 离线信封解析（纯函数，可单测） ==================== */

/** App 导出的文件名：hlb-usage-<YYYYMMDD>-<8位hash>.json */
export const USAGE_FILE_RE = /^hlb-usage-\d{8}-[0-9a-f]{8}\.json$/

export function isUsageFileName(name: string): boolean {
  return USAGE_FILE_RE.test(String(name || '').split('/').pop() || '')
}

export interface ParsedEnvelope {
  ok: boolean
  reason?: string
  events: UsageEvent[]
  /** 逐条挑出来的坏事件，写进 usage-conflict/ 而不是静默丢掉 */
  invalid: Array<{ event: any; reason: string }>
}

/** 严格校验外层 schema，逐条展开 cardIds；坏事件不阻断整份文件 */
export function parseUsageEnvelope(raw: any, now: number = Date.now()): ParsedEnvelope {
  const empty = (reason: string): ParsedEnvelope => ({ ok: false, reason, events: [], invalid: [] })
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty('不是 JSON 对象')
  if (raw.schemaVersion !== 1) return empty(`schemaVersion=${raw.schemaVersion}（应为 1）`)
  if (raw.source !== 'app') return empty(`source=${raw.source}（应为 app）`)
  if (!Array.isArray(raw.events)) return empty('缺少 events 数组')
  const events: UsageEvent[] = []
  const invalid: Array<{ event: any; reason: string }> = []
  for (const e of raw.events) {
    const draftId = String(e?.draftId || '').trim()
    const ids = uniq(e?.cardIds)
    if (!draftId || !ids.length) {
      invalid.push({ event: e ?? null, reason: '缺 draftId 或 cardIds' })
      continue
    }
    for (const cardId of ids) {
      events.push({ source: 'app', draftId, cardId, mode: normalizeMode(e.mode), ts: Number(e.ts) || now })
    }
  }
  return { ok: true, events, invalid }
}

/** 失效事件：卡片已删不静默丢弃，交给调用方写 conflict 并在 ack 里计 skipped */
export function splitUsageByDeleted(
  events: UsageEvent[],
  deletedIds: Set<string> | string[],
): { accepted: UsageEvent[]; conflicts: Array<UsageEvent & { reason: string }> } {
  const deleted = deletedIds instanceof Set ? deletedIds : new Set(deletedIds)
  const accepted: UsageEvent[] = []
  const conflicts: Array<UsageEvent & { reason: string }> = []
  for (const e of events || []) {
    if (deleted.has(e.cardId)) conflicts.push({ ...e, reason: '卡片已删除' })
    else accepted.push(e)
  }
  return { accepted, conflicts }
}

export interface UsageAck {
  file: string
  status: 'applied' | 'partial' | 'rejected' | 'skipped'
  appliedAt: number
  accepted: number
  skipped: number
  conflicts: any[]
  reason?: string
}

export function makeUsageAck(
  file: string,
  status: UsageAck['status'],
  appliedAt: number,
  detail: Partial<UsageAck> = {},
): UsageAck {
  const ack: UsageAck = {
    file, status, appliedAt,
    accepted: detail.accepted ?? 0,
    skipped: detail.skipped ?? 0,
    conflicts: detail.conflicts ?? [],
  }
  if (detail.reason) ack.reason = detail.reason
  return ack
}

// ============================== Obsidian IO ==============================

export function usageLedgerPath(plugin: any): string {
  const id = plugin?.manifest?.id || 'obsidian-highlight-blocks'
  const cfg = plugin?.app?.vault?.configDir || '.obsidian'
  return `${cfg}/plugins/${id}/reply-usage.json`
}

export async function loadUsageLedger(plugin: any): Promise<UsageLedger> {
  try {
    const adapter = plugin?.app?.vault?.adapter
    if (!adapter) return emptyLedger()
    const path = usageLedgerPath(plugin)
    if (!(await adapter.exists(path))) return emptyLedger()
    return normalizeLedger(JSON.parse(await adapter.read(path)))
  } catch {
    return emptyLedger()
  }
}

/** 无锁原语：只能在已持有锁的 read-modify-write 里调用（规范 §29.2 禁止锁嵌套） */
async function writeUsageLedgerRaw(plugin: any, ledger: UsageLedger): Promise<void> {
  const adapter = plugin?.app?.vault?.adapter
  if (!adapter) return
  await adapter.write(usageLedgerPath(plugin), JSON.stringify(ledger))
}

export function saveUsageLedger(plugin: any, ledger: UsageLedger): Promise<void> {
  return withFileWriteLock(usageLedgerPath(plugin), () => writeUsageLedgerRaw(plugin, normalizeLedger(ledger)))
}

export interface RecordUsageResult {
  added: number
  skipped: string[]
  stats: UsageStats
}

/** 首次复制 / 标记完成都调它；幂等键保证同一草稿每卡只算一次 */
export async function recordDraftUsage(
  plugin: any,
  meta: ReplyDraftMeta,
  body: string,
  blocks: HighlightBlock[],
  now: number = Date.now(),
): Promise<RecordUsageResult> {
  const built = buildUsageEventsForDraft(meta, body, blocks, now)
  const path = usageLedgerPath(plugin)
  const result = await withFileWriteLock(path, async () => {
    const cur = await loadUsageLedger(plugin)
    const events = mergeUsageEvents(cur.events, built.events)
    const added = events.length - cur.events.length
    if (added > 0) await writeUsageLedgerRaw(plugin, { version: USAGE_LEDGER_VERSION, events })
    return { added: Math.max(0, added), stats: computeUsageStats(events, now) }
  })
  if (result.added > 0) emitUsageChanged()
  return { ...result, skipped: built.skippedIds }
}

/** P4：把已摊平的事件并入台账；同一把写锁内完成 read-modify-write（规范 §29.1） */
export async function appendUsageEvents(
  plugin: any,
  incoming: UsageEvent[],
): Promise<{ added: number; stats: UsageStats }> {
  const path = usageLedgerPath(plugin)
  const result = await withFileWriteLock(path, async () => {
    const cur = await loadUsageLedger(plugin)
    const events = mergeUsageEvents(cur.events, incoming)
    const added = Math.max(0, events.length - cur.events.length)
    if (added > 0) await writeUsageLedgerRaw(plugin, { version: USAGE_LEDGER_VERSION, events })
    return { added, stats: computeUsageStats(events) }
  })
  if (result.added > 0) emitUsageChanged()
  return result
}

/** 兼容入口：直接吃 App 的原始信封（不做文件级校验，文件级走 parseUsageEnvelope） */
export async function ingestAppUsage(plugin: any, payload: any): Promise<{ added: number; stats: UsageStats }> {
  return appendUsageEvents(plugin, normalizeAppUsagePayload(payload))
}

function emitUsageChanged(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event !== 'undefined') {
      window.dispatchEvent(new Event(USAGE_CHANGED_EVENT))
    }
  } catch (e) {
    /* 非 DOM 环境（测试桩）忽略 */
    swallow('services/replyUsageService:silent', e)
  }
}
