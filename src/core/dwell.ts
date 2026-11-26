import { App, normalizePath } from 'obsidian'
import { withFileWriteLock } from './fileLock'
import { swallow } from '../utils/swallow'

// ===== 视图停留时长统计（使用画像维度）=====
// 目标：记录「用户在各本插件视图停留了多久」，且不污染时光档案事件流（单独聚合存储）。
// 防噪音铁律：
//  1. 最小有效停留 MIN_DWELL_MS(3s)：切换抖動/误点/「打开即关」不计。
//  2. 窗口失焦(focus/blur) 与 标签页隐藏(visibilitychange) 时暂停计时——最小化/切到别的 App 不计时。
//  3. 仅统计本插件注册的视图类型，第三方/Markdown 视图忽略。
//  4. 单会话上限 MAX_SESSION_MS(6h)：防卡死/异常长连。
//  5. 当天单视图累计上限 MAX_DAY_VIEW_MS(6h)：异常数据钳制。
//  6. 心跳落盘：每 HEARTBEAT_MS(15s) 把「进行中已有效部分」flush，防崩溃丢数据（不写未达阈值部分）。
//  7. 空闲封顶 idleCapMs(默认 5min)：连续无输入（键盘/鼠标/滚动/触摸）超过此值即停止累计，
//     对齐社区插件 read-progress「单区域空闲封顶」，防挂机虚增时长。
//  8. 保留窗口 retentionDays(默认 180 天)：超期日文件自动裁剪，防膨胀。

export const MIN_DWELL_MS = 3000
export const MAX_SESSION_MS = 6 * 60 * 60 * 1000
export const MAX_DAY_VIEW_MS = 6 * 60 * 60 * 1000
export const HEARTBEAT_MS = 15 * 1000
/** 空闲封顶默认值（毫秒）：连续无输入超过此值即停止累计。 */
export const DEFAULT_IDLE_CAP_MS = 5 * 60 * 1000
/** 默认保留天数（防膨胀）。 */
export const DEFAULT_RETENTION_DAYS = 180

// 本插件注册的视图类型白名单（与 src/views/index.tsx 保持一致）
const KNOWN_VIEW_TYPES = new Set([
  'highlight-blocks-view',
  'highlight-blocks-sidebar-view',
  'memory-eco-view',
  'field-manor-view',
  'writing-desk-view',
  'memoria-view',
  'flomo-view',
  'reference-manager-view',
  'browse-view',
  'health-center-view',
  'stats-view',
])

export type DwellTable = Record<string, number> // viewType -> 累计秒数（整数）

/** 一次「有效停留会话」结束时的回调（viewType + 已结算秒数）。 */
export type DwellSessionListener = (viewType: string, secs: number) => void

function toLocalDateStr(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

class DwellService {
  private app: App
  private baseDir: string
  private timer: number | null = null
  private current: { viewType: string; startTs: number } | null = null
  private focused = true
  private flushing = false
  // 内存中的当天聚合（未达阈值的进行中时长不写入）
  private dayCache: { date: string; table: DwellTable } | null = null
  private events: { off: () => void }[] = []
  private idleCapMs = DEFAULT_IDLE_CAP_MS
  private retentionDays = DEFAULT_RETENTION_DAYS
  private lastActivity = 0
  private onSession: DwellSessionListener | null = null

  constructor(app: App, baseDir: string) {
    this.app = app
    this.baseDir = baseDir
  }

  /** 设置空闲封顶（毫秒）。非法值忽略。 */
  setIdleCapMs(ms: number): void {
    if (Number.isFinite(ms) && ms > 0) this.idleCapMs = ms
  }

  /** 设置保留天数（超期日文件裁剪）。非法值忽略。 */
  setRetentionDays(days: number): void {
    if (Number.isFinite(days) && days > 0) this.retentionDays = Math.floor(days)
  }

  /** 注册「有效停留会话结束」回调（用于写入时光档案；不设则只做本地聚合）。 */
  setOnSession(cb: DwellSessionListener | null): void {
    this.onSession = cb
  }

  // 由 main 在 onload 调用：接线监听 + 心跳
  start() {
    const ws = this.app.workspace
    const onLeaf = () => this.onLeafChange()
    this.events.push({ off: () => ws.off('active-leaf-change', onLeaf) })
    ws.on('active-leaf-change', onLeaf)

    const onBlur = () => { this.focused = false; this.settle() }
    const onFocus = () => { this.focused = true; this.lastActivity = Date.now(); this.onLeafChange() }
    const onVis = () => {
      if (document.hidden) { this.focused = false; this.settle() }
      else { this.focused = true; this.lastActivity = Date.now(); this.onLeafChange() }
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVis)
    this.events.push({ off: () => window.removeEventListener('blur', onBlur) })
    this.events.push({ off: () => window.removeEventListener('focus', onFocus) })
    this.events.push({ off: () => document.removeEventListener('visibilitychange', onVis) })

    // 空闲封顶：任何输入都刷新「上次活动」时间
    const onActivity = () => { this.lastActivity = Date.now() }
    const acts = ['keydown', 'mousemove', 'mousedown', 'wheel', 'scroll', 'touchstart'] as const
    for (const a of acts) {
      document.addEventListener(a, onActivity, { passive: true })
      this.events.push({ off: () => document.removeEventListener(a, onActivity) })
    }
    this.lastActivity = Date.now()

    // 初始：若启动时就停在某插件视图
    this.onLeafChange()

    // 心跳落盘（崩溃保护）
    this.timer = window.setInterval(() => void this.heartbeatFlush(), HEARTBEAT_MS)
  }

  stop() {
    if (this.timer != null) { window.clearInterval(this.timer); this.timer = null }
    this.events.forEach((e) => e.off())
    this.events = []
    this.settle()
    void this.flush()
  }

  private activeViewType(): string | null {
    const leafAny = (this.app.workspace as any).activeLeaf
    const vt = leafAny?.view?.getViewType?.() as string | undefined
    if (!vt || !KNOWN_VIEW_TYPES.has(vt)) return null
    return vt
  }

  private onLeafChange() {
    const vt = this.focused ? this.activeViewType() : null
    if (!vt) { this.settle(); return }
    if (this.current && this.current.viewType === vt) return // 同视图，继续计时
    this.settle()
    this.current = { viewType: vt, startTs: Date.now() }
  }

  /** 结算进行中的会话（满足条件才计入）。空闲封顶：有效结束时间不超过「上次活动 + 封顶」。 */
  private settle() {
    if (!this.current) return
    const endTs = Math.min(Date.now(), this.lastActivity + this.idleCapMs)
    const elapsed = endTs - this.current.startTs
    const vt = this.current.viewType
    this.current = null
    if (elapsed < MIN_DWELL_MS) return // 防抖動/误点
    if (elapsed > MAX_SESSION_MS) return // 异常长连钳制
    const secs = Math.floor(elapsed / 1000)
    if (secs <= 0) return
    this.addSeconds(vt, secs)
    // 有效会话结束 → 通知外部（时光档案「停留阅读」事件）
    if (this.onSession) {
      try { this.onSession(vt, secs) } catch (e) {
        /* 回调失败不影响聚合 */
        swallow('core/dwell:silent', e)
      }
    }
  }

  // 心跳：把进行中已达阈值的时长 flush（防崩溃丢），但不重复结算 current
  private async heartbeatFlush() {
    if (this.current) {
      const endTs = Math.min(Date.now(), this.lastActivity + this.idleCapMs)
      const elapsed = endTs - this.current.startTs
      if (elapsed >= MIN_DWELL_MS && elapsed <= MAX_SESSION_MS) {
        // 暂存为「临时已计」：把 current.startTs 前移 secs 秒，避免下次重复计
        const secs = Math.floor(elapsed / 1000)
        this.addSeconds(this.current.viewType, secs)
        this.current.startTs = endTs - (elapsed % 1000)
      }
    }
    await this.flush()
  }

  private addSeconds(vt: string, secs: number) {
    const date = toLocalDateStr(Date.now())
    if (!this.dayCache || this.dayCache.date !== date) {
      this.dayCache = { date, table: {} }
    }
    const next = (this.dayCache.table[vt] || 0) + secs
    // 当天单视图上限钳制
    this.dayCache.table[vt] = Math.min(next, Math.floor(MAX_DAY_VIEW_MS / 1000))
  }

  private dirPath(date: string): string {
    return normalizePath(`${this.baseDir}/data/view-dwell/${date}.json`)
  }

  private dwellDir(): string {
    return normalizePath(`${this.baseDir}/data/view-dwell`)
  }

  private async ensureDir(date: string) {
    const dir = this.dwellDir()
    const adapter = this.app.vault.adapter
    if (!(await adapter.exists(dir))) {
      await adapter.mkdir(dir)
    }
    void date
  }

  private async flush() {
    if (this.flushing) return
    if (!this.dayCache) return
    this.flushing = true
    try {
      await this.ensureDir(this.dayCache.date)
      const date = this.dayCache.date
      const path = this.dirPath(date)
      // 快照待落盘增量：await 期间 dayCache 可能被切换/清空，锁体内只用这份快照
      const snapshot: DwellTable = { ...this.dayCache.table }
      const adapter = this.app.vault.adapter
      // H8（2026-10-15）：existing→merged→write 是典型 read-modify-write，必须持同一把锁串行，
      // 否则心跳 flush 与其它写盘交错会把已累计时长整段抹掉（last-write-wins 丢了旧累加值）。
      await withFileWriteLock(path, async () => {
        const existing: DwellTable = (await adapter.exists(path))
          ? (JSON.parse(await adapter.read(path)) as DwellTable)
          : {}
        const merged: DwellTable = { ...existing }
        for (const [k, v] of Object.entries(snapshot)) {
          merged[k] = Math.min((merged[k] || 0) + v, Math.floor(MAX_DAY_VIEW_MS / 1000))
        }
        await adapter.write(path, JSON.stringify(merged, null, 2))
      })
      // 只扣掉**已落盘的快照部分**，保留这期间由心跳新累加的增量
      // （原来是整体 table = {}，写盘期间的 tick 会被静默吞掉）
      const after = this.dayCache
      if (after && after.date === date) {
        for (const [k, v] of Object.entries(snapshot)) {
          const left = (after.table[k] || 0) - v
          if (left > 0) after.table[k] = left
          else delete after.table[k]
        }
      }
      await this.pruneRetention()
    } catch (e) {
      // 静默降级：停留统计失败不影响主流程
      console.warn('[dwell] flush failed:', e)
    } finally {
      this.flushing = false
    }
  }

  /** 裁剪超期日文件（保留窗口）。 */
  private async pruneRetention(): Promise<void> {
    try {
      const adapter = this.app.vault.adapter
      const dir = this.dwellDir()
      if (!(await adapter.exists(dir))) return
      const cutoff = Date.now() - this.retentionDays * 86400000
      const listed = await adapter.list(dir)
      for (const name of listed.files as string[]) {
        const base = name.split('/').pop()?.split('\\').pop() ?? name
        const m = /^(\d{4})-(\d{2})-(\d{2})\.json$/.exec(base)
        if (!m) continue
        const ts = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`).getTime()
        if (ts > 0 && ts < cutoff) {
          await adapter.remove(name).catch(() => {})
        }
      }
    } catch (e) {
      /* 裁剪失败不影响主流程 */
      swallow('core/dwell:silent', e)
    }
  }

  // ===== 查询 API（供 StatsView 展示）=====
  async getDayTotals(dateStr?: string): Promise<DwellTable> {
    const date = dateStr || toLocalDateStr(Date.now())
    const adapter = this.app.vault.adapter
    const path = this.dirPath(date)
    if (!(await adapter.exists(path))) return {}
    try {
      return JSON.parse(await adapter.read(path)) as DwellTable
    } catch {
      return {}
    }
  }

  async getRangeTotals(days: number): Promise<DwellTable> {
    // 2026-11-10 双保险：保留窗口之后根本没有日文件，逐天 exists/read 全是空转。
    // 即使调用方传 10 年（旧 UI 常量 3650），也只读保留窗口内的天数。
    const limit = Math.min(days, DEFAULT_RETENTION_DAYS)
    const out: DwellTable = {}
    const now = Date.now()
    for (let i = 0; i < limit; i++) {
      const date = toLocalDateStr(now - i * 86400000)
      const t = await this.getDayTotals(date)
      for (const [k, v] of Object.entries(t)) out[k] = (out[k] || 0) + v
    }
    return out
  }

  static todayStr = toLocalDateStr
}

let _svc: DwellService | null = null
export function initDwellService(app: App, baseDir: string) {
  if (_svc) { _svc.stop() }
  _svc = new DwellService(app, baseDir)
  _svc.start()
  return _svc
}
export function getDwellService(): DwellService | null {
  return _svc
}
export { DwellService }
