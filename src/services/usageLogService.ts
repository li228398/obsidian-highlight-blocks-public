/**
 * 入口使用频次（3.0 批 0 · 2026-11-16）
 *
 * schema 唯一权威：插件源码整合/.codebuddy/memory/三插件方案-跨插件一致性约定.md §一
 *   { version: 1, entries: [{ key: "view:field-manor", kind: "view", at: ISO }] }
 *   - 文件名 usage-log.json（插件数据目录），不塞 data.json（避开工坊历史被覆盖的血案）
 *   - key 前缀只允许 view: / cmd:，只记入口 id + 时间戳，不采集任何内容
 *   - 近 12 周按月分桶，超出即裁剪
 *
 * 刻意不在设置页加分区（与「设置项只减不增」冲突）：改为命令「查看使用频次」开 Modal。
 *
 * 本文件顶层无 obsidian 运行时依赖（withFileWriteLock 也是鸭子类型），便于纯函数单测。
 */
import { withFileWriteLock } from '../core/fileLock'
import { swallow } from '../utils/swallow'

export const USAGE_LOG_VERSION = 1
export const USAGE_KEEP_WEEKS = 12
export const USAGE_RANK_WEEKS = 4
export const USAGE_RANK_LIMIT = 10

export type UsageKind = 'view' | 'cmd'

export interface UsageEntry {
  key: string
  kind: UsageKind
  at: string
}

export interface UsageLog {
  version: number
  entries: UsageEntry[]
}

export interface UsageRank {
  key: string
  kind: UsageKind
  count: number
  lastAt: string
}

export function emptyUsageLog(): UsageLog {
  return { version: USAGE_LOG_VERSION, entries: [] }
}

export function makeKey(kind: UsageKind, id: string): string {
  return `${kind}:${String(id || '').trim()}`
}

/** 非法条目一律丢弃：宁可少算一次，也不能让脏数据污染「从没点过」的判断。 */
export function normalizeEntry(raw: any): UsageEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const key = String(raw.key || '').trim()
  const kind = String(raw.kind || '').trim()
  if (kind !== 'view' && kind !== 'cmd') return null
  if (!key.startsWith(kind + ':') || key.length <= kind.length + 1) return null
  const at = String(raw.at || '').trim()
  if (!at || Number.isNaN(Date.parse(at))) return null
  return { key, kind, at }
}

export function normalizeUsageLog(raw: any): UsageLog {
  const entries: UsageEntry[] = []
  const seen = new Set<string>()
  if (raw && Array.isArray(raw.entries)) {
    for (const item of raw.entries) {
      const e = normalizeEntry(item)
      if (!e) continue
      const sig = `${e.key}|${e.at}`
      if (seen.has(sig)) continue
      seen.add(sig)
      entries.push(e)
    }
  }
  return { version: USAGE_LOG_VERSION, entries }
}

/** 近 12 周按月分桶裁剪：保留 at 所在月份 >= 截止月份，并丢掉明显未来的时间戳。 */
export function pruneUsageLog(
  log: UsageLog,
  nowMs: number = Date.now(),
  weeks: number = USAGE_KEEP_WEEKS,
): UsageLog {
  const cutoffMonth = new Date(nowMs - weeks * 7 * 86400000).toISOString().slice(0, 7)
  return {
    version: USAGE_LOG_VERSION,
    entries: log.entries.filter(
      (e) => e.at.slice(0, 7) >= cutoffMonth && Date.parse(e.at) <= nowMs + 86400000,
    ),
  }
}

/** 近 4 周排行：次数降序，最近使用降序，key 兜底保证输出稳定。 */
export function rankUsage(
  log: UsageLog,
  weeks: number = USAGE_RANK_WEEKS,
  nowMs: number = Date.now(),
  limit: number = USAGE_RANK_LIMIT,
): UsageRank[] {
  const cutoff = nowMs - weeks * 7 * 86400000
  const m = new Map<string, UsageRank>()
  for (const e of log.entries) {
    const ts = Date.parse(e.at)
    if (!Number.isFinite(ts) || ts < cutoff || ts > nowMs + 86400000) continue
    const cur = m.get(e.key)
    if (cur) {
      cur.count++
      if (e.at > cur.lastAt) cur.lastAt = e.at
    } else {
      m.set(e.key, { key: e.key, kind: e.kind, count: 1, lastAt: e.at })
    }
  }
  return Array.from(m.values())
    .sort((a, b) => b.count - a.count || (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0) || a.key.localeCompare(b.key))
    .slice(0, limit)
}

/** 从未点过的入口：入参用 makeKey 生成的全量目录键。 */
export function unusedEntries(log: UsageLog, allKeys: string[]): string[] {
  const used = new Set(log.entries.map((e) => e.key))
  return Array.from(new Set(allKeys.filter((k) => k && !used.has(k))))
}

// ============================== Obsidian IO ==============================

export function usageLogPath(plugin: any): string {
  const id = plugin?.manifest?.id || 'obsidian-highlight-blocks'
  const cfg = plugin?.app?.vault?.configDir || '.obsidian'
  return `${cfg}/plugins/${id}/usage-log.json`
}

export async function loadUsageLog(plugin: any): Promise<UsageLog> {
  try {
    const adapter = plugin?.app?.vault?.adapter
    const path = usageLogPath(plugin)
    // 测试替身 / 未就绪的 vault 可能没有完整 adapter：辅助统计静默降级，不写诊断。
    if (
      !adapter || typeof adapter.exists !== 'function' || typeof adapter.read !== 'function' ||
      !(await adapter.exists(path))
    ) return emptyUsageLog()
    return normalizeUsageLog(JSON.parse(await adapter.read(path)))
  } catch (e) {
    swallow('usage-log:load', e)
    return emptyUsageLog()
  }
}

/**
 * 记录一次入口使用。可 fire-and-forget：内部吞错，绝不影响命令/视图本身。
 * read-modify-write 必须整段持锁，否则同帧多次点击会互相覆盖。
 */
export async function recordUsage(
  plugin: any,
  kind: UsageKind,
  id: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const key = makeKey(kind, id)
  if (!key || key.endsWith(':')) return
  const path = usageLogPath(plugin)
  try {
    await withFileWriteLock(path, async () => {
      const adapter = plugin?.app?.vault?.adapter
      // 同 loadUsageLog：替身 adapter 缺 write 时直接降级，绝不让统计打断命令。
      if (!adapter || typeof adapter.write !== 'function') return
      const cur = await loadUsageLog(plugin)
      const at = new Date(nowMs).toISOString()
      const next = pruneUsageLog(
        { version: USAGE_LOG_VERSION, entries: [...cur.entries, { key, kind, at }] },
        nowMs,
      )
      await adapter.write(path, JSON.stringify(next))
    })
  } catch (e) {
    swallow('usage-log:record', e)
  }
}
