/**
 * 诊断 / 错误日志持久化（HB-00，2026-11-11）
 * ------------------------------------------------------------------
 * 背景：`diagnosticService` 的 errorLog 是纯内存环形缓冲（上限 200），
 * 插件一卸载 / Obsidian 一重启就清零，用户之前看到的错误全部消失；
 * 而 `LogService` 虽落盘 data.json，却会被三条启动 info 刷满 500 条上限，
 * 真正的 error 一条都留不住。
 *
 * 本模块把诊断日志写到**独立文件** `diagnostic-log.json`，不碰 data.json：
 * - 不与其他模块争抢 data.json 的全局写锁（见 utils/dataLock.ts 的血案）；
 * - 分级保留：error 最多 200 条、warn 最多 80 条、info 不落盘；
 * - 写入节流 800ms，串行排队，避免高频错误打爆磁盘；
 * - 加载失败一律当「无历史」，绝不影响插件启动。
 *
 * 文件位置与回收站一致：`manifest.dir`（缺省按插件 id 猜）。
 */

import type { DiagnosticEntry } from './diagnosticService'

export const DIAGNOSTIC_LOG_FILE = 'diagnostic-log.json'
export const MAX_PERSISTED_ERRORS = 200
export const MAX_PERSISTED_WARNS = 80
export const MAX_IN_MEMORY = 200
const PERSIST_DELAY_MS = 800

interface FileAdapter {
  read(path: string): Promise<string>
  write(path: string, data: string): Promise<void>
}

let filePath: string | null = null
let adapter: FileAdapter | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let queued: DiagnosticEntry[] | null = null
let writing: Promise<void> = Promise.resolve()

/** 纯函数：按级别挑选要落盘的条目，返回「新→旧」顺序。info 一律不落盘。 */
export function selectPersistedEntries(entries: DiagnosticEntry[]): DiagnosticEntry[] {
  const newestFirst = [...entries].reverse()
  const errors = newestFirst.filter(e => e.level === 'error').slice(0, MAX_PERSISTED_ERRORS)
  const warns = newestFirst.filter(e => e.level === 'warn').slice(0, MAX_PERSISTED_WARNS)
  return [...errors, ...warns].sort((a, b) => b.t - a.t)
}

function isValidEntry(e: any): e is DiagnosticEntry {
  return !!e && typeof e.t === 'number' && typeof e.message === 'string' && typeof e.level === 'string'
}

const keyOf = (e: DiagnosticEntry) => `${e.t}|${e.level}|${e.message}`

/** 纯函数：把磁盘历史（旧→新）与当前会话条目（旧→新）合并，去重后按时间升序，最多 200 条。 */
export function mergeLogHistory(seed: DiagnosticEntry[], current: DiagnosticEntry[]): DiagnosticEntry[] {
  const seen = new Set(current.map(keyOf))
  const extra = seed.filter(e => !seen.has(keyOf(e)))
  return [...current, ...extra].sort((a, b) => a.t - b.t).slice(-MAX_IN_MEMORY)
}

/** onload 时注入一次。失败时静默降级为「仅内存」，不影响主流程。 */
export function configureDiagnosticLog(app: any, manifestDir?: string): void {
  try {
    const dir = manifestDir || `${app.vault.configDir}/plugins/obsidian-highlight-blocks`
    adapter = app.vault.adapter as FileAdapter
    filePath = `${dir}/${DIAGNOSTIC_LOG_FILE}`
  } catch {
    adapter = null
    filePath = null
  }
}

/** 读取跨重启历史，返回「旧→新」顺序。文件里存的是「新→旧」。 */
export async function loadDiagnosticLog(): Promise<DiagnosticEntry[]> {
  if (!adapter || !filePath) return []
  try {
    const raw = await adapter.read(filePath)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    const entries: any[] = Array.isArray(parsed) ? parsed : (parsed?.entries ?? [])
    return entries.filter(isValidEntry).reverse()
  } catch {
    return []
  }
}

/** 节流落盘快照。多次调用只保留最新一份，串行写避免相互覆盖。 */
export function schedulePersistDiagnosticLog(entries: DiagnosticEntry[]): void {
  queued = selectPersistedEntries(entries)
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    void flushDiagnosticLog()
  }, PERSIST_DELAY_MS)
}

/** 立即刷盘（onunload / 导出前调用）。 */
export async function flushDiagnosticLog(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (!adapter || !filePath || !queued) return
  const snapshot = queued
  queued = null
  const target = filePath
  const io = adapter
  writing = writing
    .then(async () => {
      await io.write(target, JSON.stringify({ version: 1, entries: snapshot }))
    })
    .catch(() => { /* 落盘失败不抛，绝不拖垮卸载流程 */ })
  await writing
}

/** 「清空日志」按钮：内存与磁盘一起清，否则重启后旧错误又回来了。 */
export async function clearDiagnosticLog(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  queued = []
  if (!adapter || !filePath) return
  // 必须排进同一条写入链：若此时还有 flush 在飞行中，直接写会被它随后覆盖，
  // 表现为「清空后重启旧日志又出现了」。
  const target = filePath
  const io = adapter
  writing = writing
    .then(async () => {
      await io.write(target, JSON.stringify({ version: 1, entries: [] }))
    })
    .catch(() => { /* 忽略 */ })
  await writing
}

/** 仅测试用：复位模块级状态。 */
export function resetDiagnosticStoreForTest(): void {
  if (timer) clearTimeout(timer)
  timer = null
  queued = null
  adapter = null
  filePath = null
  writing = Promise.resolve()
}
