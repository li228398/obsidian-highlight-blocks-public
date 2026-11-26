// 时光档案后台服务：将实质交互事件写入插件专属 data/memory-logs/ 目录。
// 不经过 Obsidian data.json（不占用户 vault、不污染 analytics-data.json）。
// 依赖 core/memoryLog 的纯函数（合规：services 可 import core）。
import { App, Notice, normalizePath } from 'obsidian'
import {
  MemoryLogEntry,
  MemoryLogKind,
  MemoryLogDecade,
  guardMemoryLogEntry,
  buildDecadesFromEntries,
} from '../core/memoryLog'
import { swallow } from '../utils/swallow'
export type { MemoryLogKind } from '../core/memoryLog'

const DATA_SUBDIR = 'data'
const LOG_DIR = 'memory-logs'
const DEFAULT_RETENTION_DAYS = 180

// 每个日文件一把串行锁（不同天文件互不阻塞，同天文件严格串行，避免 read-modify-write 竞态）
const fileLocks = new Map<string, Promise<void>>()
function withFileLock(key: string, fn: () => Promise<void>): Promise<void> {
  const prev = fileLocks.get(key) ?? Promise.resolve()
  const run = prev.then(fn, fn) // 失败也继续链，避免锁链断裂
  fileLocks.set(key, run.then(() => {}, () => {}))
  return run
}

function dayKeyOf(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export class MemoryService {
  private app: App
  private baseDir: string
  private static _warnedWriteFail = false
  private retentionDays = DEFAULT_RETENTION_DAYS

  constructor(app: App, baseDir: string) {
    this.app = app
    this.baseDir = baseDir
  }

  /** 设置保留天数（超期日文件裁剪）。非法值忽略。 */
  setRetentionDays(days: number): void {
    if (Number.isFinite(days) && days > 0) this.retentionDays = Math.floor(days)
  }

  private dataPath(): string {
    return normalizePath(`${this.baseDir}/${DATA_SUBDIR}`)
  }

  private dirPath(): string {
    // 插件私有 data 目录：.obsidian/plugins/<plugin-dir>/data/memory-logs
    // 不占用户 vault，随插件目录迁移/卸载
    return normalizePath(`${this.dataPath()}/${LOG_DIR}`)
  }

  private filePathFor(dayKey: string): string {
    return normalizePath(`${this.dirPath()}/${dayKey}.json`)
  }

  /** 确保 data 目录与 memory-logs 目录存在；自身吞错不向外抛，由调用方决定是否提示 */
  async ensureDir(): Promise<void> {
    try {
      const dp = this.dataPath()
      if (!(await this.app.vault.adapter.exists(dp))) {
        await this.app.vault.adapter.mkdir(dp)
      }
      const logDir = this.dirPath()
      if (!(await this.app.vault.adapter.exists(logDir))) {
        await this.app.vault.adapter.mkdir(logDir)
      }
    } catch (err) {
      console.error('[memoryService] ensureDir 失败:', err)
      throw err
    }
  }

  /** 记录一条事件（fire-and-forget，调用方无需 await，错误静默降级） */
  append(kind: MemoryLogKind, blockId: string | undefined, brief: string): void {
    const entry: MemoryLogEntry = { ts: Date.now(), kind, brief }
    if (blockId) entry.blockId = blockId
    if (!guardMemoryLogEntry(entry)) return // schema 校验不过则丢弃，绝不写脏数据
    const dayKey = dayKeyOf(entry.ts)
    const fp = this.filePathFor(dayKey)
    void withFileLock(fp, async () => {
      try {
        await this.ensureDir()
        let arr: any[] = []
        if (await this.app.vault.adapter.exists(fp)) {
          const raw = await this.app.vault.adapter.read(fp)
          try { arr = JSON.parse(raw) } catch { arr = [] }
        }
        if (!Array.isArray(arr)) arr = []
        arr.push(entry)
        await this.app.vault.adapter.write(fp, JSON.stringify(arr))
        this.scheduleRetention()
      } catch (err) {
        // 后台记录失败不应影响主流程，但首次失败显式提示，避免静默无感知
        console.error('[memoryService] 写入事件日志失败:', err)
        if (!MemoryService._warnedWriteFail) {
          MemoryService._warnedWriteFail = true
          try {
            new Notice('时光档案写入失败（详见控制台）；事件未记录：' + String((err as any)?.message || err))
          } catch (e) {
            /* Notice 不可用时忽略 */
            swallow('services/memoryService:silent', e)
          }
        }
      }
    })
  }

  /** 静默裁剪超期日文件，避免无限膨胀 */
  scheduleRetention(): void {
    const cutoff = Date.now() - this.retentionDays * 24 * 3600 * 1000
    const logDir = this.dirPath()
    void withFileLock('__retention__', async () => {
      try {
        if (!(await this.app.vault.adapter.exists(logDir))) return
        const listed = await this.app.vault.adapter.list(logDir)
        const files = listed.files
        for (const name of files) {
          // adapter.list 返回含目录的完整相对路径，需取 basename 再校验
          const base = name.split('/').pop()?.split('\\').pop() ?? name
          const m = /^(\d{4})-(\d{2})-(\d{2})\.json$/.exec(base)
          if (!m) continue
          const ts = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`).getTime()
          if (ts > 0 && ts < cutoff) {
            await this.app.vault.adapter.remove(name).catch(() => {})
          }
        }
      } catch (err) {
        console.error('[memoryService] 裁剪事件日志失败:', err)
      }
    })
  }

  /**
   * 单一读取实现：列目录 → 逐日文件读 → schema 校验。
   * 批次 05-S2 / C-4：原先 loadDecades / loadEntries 各写了一遍同样的遍历，现合并到这里；
   * 两个公开方法签名与返回形态都不变（loadEntries 仍被用户画像 / 战线消费）。
   */
  private async readRange(fromDay?: string, toDay?: string): Promise<MemoryLogEntry[]> {
    const logDir = this.dirPath()
    if (!(await this.app.vault.adapter.exists(logDir))) return []
    const listed = await this.app.vault.adapter.list(logDir)
    const entries: MemoryLogEntry[] = []
    for (const name of listed.files) {
      // adapter.list 返回含目录的完整相对路径，需取 basename 再校验
      const base = name.split('/').pop()?.split('\\').pop() ?? name
      if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(base)) continue
      const day = base.slice(0, 10)
      if (fromDay && day < fromDay) continue
      if (toDay && day > toDay) continue
      try {
        const raw = await this.app.vault.adapter.read(name)
        const arr = JSON.parse(raw)
        if (!Array.isArray(arr)) continue
        for (const item of arr) {
          const e = guardMemoryLogEntry(item)
          if (e) entries.push(e)
        }
      } catch {
        // 单文件损坏不影响整体
        continue
      }
    }
    return entries
  }

  /** 读取保留范围内全部事件并聚合成旬（用于模态展示） */
  async loadDecades(): Promise<MemoryLogDecade[]> {
    try {
      return buildDecadesFromEntries(await this.readRange())
    } catch (err) {
      console.error('[memoryService] 读取事件日志失败:', err)
      return []
    }
  }

  /** 读取保留范围内全部原始事件（按 ts 升序），供用户画像/战线按小时与日期聚合 */
  async loadEntries(): Promise<MemoryLogEntry[]> {
    try {
      const entries = await this.readRange()
      entries.sort((a, b) => a.ts - b.ts)
      return entries
    } catch (err) {
      console.error('[memoryService] 读取事件日志失败:', err)
      return []
    }
  }
}

// 单例（延迟初始化，由 main 注入 app）
let _instance: MemoryService | null = null

/** 把插件目录路径转为相对于 vault 根的路径，适配 Obsidian vault.adapter 的相对路径语义 */
function toVaultRelative(baseDir: string, vaultBasePath: string): string {
  const b = baseDir.replace(/\\/g, '/').replace(/\/+$/g, '')
  const v = vaultBasePath.replace(/\\/g, '/').replace(/\/+$/g, '')
  if (!v) return b
  // Windows 盘符大小写不敏感
  if (b.toLowerCase().startsWith(v.toLowerCase() + '/')) {
    return b.slice(v.length + 1)
  }
  return b
}

export function initMemoryService(app: App, baseDir: string): void {
  // Obsidian vault.adapter 以 vault 根为工作目录，需要相对路径才能正确读写。
  // manifest.dir 在桌面端通常是绝对路径，必须切片成 .obsidian/plugins/<id> 这种相对路径。
  const vaultBase = (app.vault.adapter as any).getBasePath?.() || ''
  const relDir = vaultBase ? toVaultRelative(baseDir, vaultBase) : baseDir
  // ⚠️ 移动端（Capacitor，无 Node 运行时）根本没有全局 `process`。直接写 `process?.env?.X`
  // 救不了：可选链只挡 null/undefined，挡不住**未声明标识符** → ReferenceError，整个
  // initMemoryService 抛错 → 时光档案所有读写不可用（2026-11-12 用户手机报错 X-01）。
  // 一律经 globalThis 取，取不到就是 undefined，天然安全。
  const proc = (globalThis as any).process
  if (proc?.env?.NODE_ENV === 'development' || proc?.env?.HB_DEBUG_MEMORY) {
    // eslint-disable-next-line no-console
    console.log('[memoryService] baseDir=%s relDir=%s', baseDir, relDir)
  }
  _instance = new MemoryService(app, relDir)
}
export function getMemoryService(): MemoryService | null {
  return _instance
}
