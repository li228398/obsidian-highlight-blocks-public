import { Notice } from 'obsidian'
import { formatPerfReport } from '../utils/perf'
import { schedulePersistDiagnosticLog, flushDiagnosticLog, mergeLogHistory } from './diagnosticStore'

// 全局错误捕获 + 控制台错误汇总。
// 目的：把「被 catch 吞掉的控制台错误」与「未捕获的运行时异常」汇总到内存环形缓冲，
// 便于通过「🔍 查看诊断 / 错误日志」命令一键查看/复制，排查「菜单打开失败」等隐蔽问题。
//
// 设计要点：
// - 仅收集带 `[HighlightBlocks]` 前缀的 console.error/warn，不污染其他插件/Obsidian 自身日志。
// - window error / unhandledrejection 捕获所有未捕获异常（之前完全看不到），
//   但会按已知外部签名（如 Dataview 索引被锁文件）过滤，避免误报刷屏。
// - 关键修正：生产构建是单一 main.js 压缩包，错误堆栈【不含】插件 id，故【不再要求】
//   错误必须带本插件前缀才捕获——否则会像「引用视图 withShell is not defined」那样把本插件
//   自身的未捕获异常/Promise 拒绝静默丢弃（黑屏 + 诊断日志空白）。只过滤已知外部签名与
//   明确归属其他插件的错误；其余一律捕获进诊断缓冲，并去重弹 Notice 让故障显形。
// - 卸载时还原 console 包装与监听，避免副作用。

export interface DiagnosticEntry {
  t: number
  level: 'error' | 'warn' | 'info'
  context: string
  message: string
}

export interface ScanHealthSnapshot {
  ts: number
  totalBlocks: number
  activeFile: string
  domCallouts: number
  missingBlockIds: number
  mismatchedBlockIds: number
  cacheFiles: number
  note: string
}

export interface DiagnosticsHost {
  errorLog: DiagnosticEntry[]
  manifest: { version?: string }
  blocks?: any[]
  scanHealth: ScanHealthSnapshot[]
  app?: any
}

let installed = false
let cleanup: (() => void) | null = null
let hostRef: DiagnosticsHost | null = null
const recentContext: string[] = []
const MAX_CONTEXT = 10

export function pushDiagnosticContext(context: string): void {
  recentContext.push(`[${new Date().toLocaleTimeString()}] ${context}`)
  if (recentContext.length > MAX_CONTEXT) recentContext.shift()
}

/**
 * 不经过 console 直接写入诊断缓冲（生产构建 drop:['console'] 会剥掉 console.*，
 * 故诊断型日志必须走此通道才能在「🔍 查看诊断」中留存）。
 */
export function recordDiagnostic(level: 'error' | 'warn' | 'info', message: string): void {
  if (!hostRef) return
  hostRef.errorLog.push({ t: Date.now(), level, context: 'recordDiagnostic', message })
  if (hostRef.errorLog.length > 200) hostRef.errorLog.shift()
  // 2026-11-11：错误日志原本只写内存，重启即清零。此处挂上节流落盘。
  schedulePersistDiagnosticLog(hostRef.errorLog)
}

/**
 * 把磁盘上的历史错误回填到本次会话（异步加载完成后调用）。
 * 必须原地改数组，不能替换引用：installDiagnostics 的闭包持有 host.errorLog 引用。
 */
export function hydrateDiagnosticLog(host: DiagnosticsHost, history: DiagnosticEntry[]): void {
  if (!history || history.length === 0) return
  const merged = mergeLogHistory(history, host.errorLog || [])
  host.errorLog.length = 0
  host.errorLog.push(...merged)
}

/** 记录扫描健康快照：DOM高亮块/缺失blockId/错位blockId/缓存文件数 */
export function pushScanHealth(host: DiagnosticsHost, snap: Omit<ScanHealthSnapshot, 'ts'>): void {
  if (!host.scanHealth) host.scanHealth = []
  host.scanHealth.push({ ...snap, ts: Date.now() })
  if (host.scanHealth.length > 50) host.scanHealth.shift()
}

function getContextSnapshot(): string {
  if (recentContext.length === 0) return '（无最近上下文）'
  return recentContext.join('\n')
}

function fmt(a: any): string {
  if (a instanceof Error) return a.stack || a.message || String(a)
  if (typeof a === 'string') return a
  try { return JSON.stringify(a) } catch { return String(a) }
}

function getObsidianVersion(): string {
  try {
    const v = (window as any).electron?.remote?.app?.getVersion?.()
    if (v) return v
  } catch (e) { console.debug('[HB] 取 Obsidian 版本失败，回落 unknown:', e) }
  return 'unknown'
}

export function installDiagnostics(host: DiagnosticsHost): void {
  if (installed) return
  installed = true
  hostRef = host


  // ⚠️ 必须用 globalThis.console 取值，不能用裸 console.error——
  // 生产构建 drop:['console'] 会把所有「console.error」引用（含取值）替换成 void 0，
  // 导致下面包装函数里 origError(...) 变成 void 0(...) → "t is not a function"，
  // 进而所有 console 输出崩溃、插件 onload 被拖死。globalThis.console 不被 drop 识别，安全。
  const native = globalThis.console
  const origError = native.error.bind(native)
  const origWarn = native.warn.bind(native)

  const push = (level: 'error' | 'warn' | 'info', context: string, message: string) => {
    host.errorLog.push({ t: Date.now(), level, context, message })
    if (host.errorLog.length > 200) host.errorLog.shift()
    schedulePersistDiagnosticLog(host.errorLog)
  }

  native.error = (...args: any[]) => {
    const first = typeof args[0] === 'string' ? args[0] : ''
    if (first.includes('[HighlightBlocks]')) {
      push('error', 'console.error', args.map(fmt).join(' '))
    }
    origError(...args)
  }

  native.warn = (...args: any[]) => {
    const first = typeof args[0] === 'string' ? args[0] : ''
    if (first.includes('[HighlightBlocks]')) {
      push('warn', 'console.warn', args.map(fmt).join(' '))
    }
    origWarn(...args)
  }

  // 来源归属与误报过滤（两层）：
  //  ① 已知外部签名（白名单，避免刷屏）；
  //  ② 明确归属其他插件：堆栈/文件名明确指向 plugins/<其他id>/ → 丢弃。
  // 注意：本插件生产构建是单一 main.js 压缩包，错误堆栈【不含】插件 id，
  // 故【不再要求 isOurError】——否则会像「引用视图 withShell is not defined」那样
  // 把本插件自身的未捕获异常/拒绝静默丢弃，导致黑屏且诊断日志空白。
  // 只要不是已知外部签名、也不明确属于其他插件，就一律捕获进诊断日志。
  const FOREIGN_ERROR_SIGNATURES = [
    'Cannot index file', // Dataview: failableImport 索引被锁文件失败
    'failableImport',
    'Failed to index file',
  ]
  const PLUGIN_ID = (hostRef.manifest as any)?.id || 'obsidian-highlight-blocks'
  // 明确归属「其他插件」：堆栈含 plugins/<id>/ 且 id 不是本插件 → 视为他插件错误丢弃
  const isOtherPlugin = (msg: string): boolean => {
    const m = typeof msg === 'string' ? msg.match(/plugins\/([^/]+)\//) : null
    if (!m) return false
    return m[1] !== PLUGIN_ID
  }
  const isForeignError = (msg: string): boolean =>
    FOREIGN_ERROR_SIGNATURES.some(s => typeof msg === 'string' && msg.includes(s))

  // 去重：同一条错误 8 秒内只弹一次 Notice，避免刷屏（仍会完整记入诊断缓冲）
  const noticeDedup = new Map<string, number>()
  const shouldNotice = (key: string): boolean => {
    const now = Date.now()
    const last = noticeDedup.get(key) || 0
    if (now - last < 8000) return false
    noticeDedup.set(key, now)
    return true
  }

  const onError = (e: ErrorEvent) => {
    const errObj = e.error as Error | undefined
    const stack = errObj?.stack || ''
    const msg = (errObj && (stack || errObj.message)) || e.message || String(e)
    if (isForeignError(msg)) return
    if (isOtherPlugin(msg) || isOtherPlugin(stack)) return
    const ctx = getContextSnapshot()
    const note = typeof msg === 'string' && msg.includes('is not a function')
      ? '\n提示：此错误发生在压缩代码中，请在 Obsidian 控制台勾选「Preserve log」并在错误发生时查看 DevTools 完整堆栈。'
      : ''
    push('error', 'window.onerror', `最近上下文：\n${ctx}\n\n原始错误：\n${msg}${note}`)
    origError('[HighlightBlocks][未捕获] ' + msg)
    if (shouldNotice(msg)) {
      // 这里不能调 swallow（诊断服务自己就是接收端，会自我递归），失败的 Notice 只走原生 console
      try { new Notice('⚠️ 高亮块插件运行出错（已记入诊断日志）：' + (String(msg).split('\n')[0] || '未知错误')) } catch (e) { console.warn('[HB] 错误提示弹窗失败:', e) }
    }
  }

  const onReject = (e: PromiseRejectionEvent) => {
    const r = e.reason as (Error & { stack?: string }) | any
    const stack = r?.stack || ''
    const msg = (r && (stack || r.message)) || String(r)
    if (isForeignError(msg)) return
    if (isOtherPlugin(msg) || isOtherPlugin(stack)) return
    const ctx = getContextSnapshot()
    push('error', 'unhandledrejection', `最近上下文：\n${ctx}\n\n原始错误：\n${msg}`)
    origError('[HighlightBlocks][未捕获 Promise] ' + msg)
    if (shouldNotice(msg)) {
      try { new Notice('⚠️ 高亮块插件未处理的 Promise 拒绝（已记入诊断日志）：' + (String(msg).split('\n')[0] || '未知错误')) } catch (e) { console.warn('[HB] 错误提示弹窗失败:', e) }
    }
  }

  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onReject)

  cleanup = () => {
    native.error = origError
    native.warn = origWarn
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onReject)
  }
}

export function uninstallDiagnostics(): void {
  if (cleanup) {
    try { cleanup() } catch (e) { console.warn('[HB] 诊断服务卸载清理失败:', e) }
    cleanup = null
  }
  installed = false
  // 卸载前把节流窗口里尚未落盘的错误刷出去。
  void flushDiagnosticLog()
}

export function buildDiagnosticReport(host: DiagnosticsHost): string {
  const lines: string[] = []
  lines.push('=== HighlightBlocks 诊断报告 ===')
  lines.push('插件版本: ' + (host.manifest?.version || 'unknown'))
  lines.push('Obsidian 版本: ' + getObsidianVersion())
  lines.push('已缓存块数: ' + (host.blocks ? host.blocks.length : 'unknown'))
  lines.push('收集错误数: ' + host.errorLog.length + '（含跨重启历史，磁盘保留 error 200 / warn 80）')
  lines.push('扫描健康快照数: ' + ((host.scanHealth && host.scanHealth.length) || 0))
  lines.push('生成时间: ' + new Date().toLocaleString())

  // ── 扫描健康快照（最近 10 条，新→旧）──
  const shSnap = host.scanHealth || []
  if (shSnap.length > 0) {
    lines.push('')
    lines.push('--- 最近扫描健康快照（新→旧，最多10条）---')
    const recentSh = shSnap.slice(-10).reverse()
    for (const s of recentSh) {
      lines.push(`[${new Date(s.ts).toLocaleString()}] 文件: ${s.activeFile || '(无)'}`)
      lines.push(`  DOM高亮块: ${s.domCallouts}  缺失blockId: ${s.missingBlockIds}  错位blockId: ${s.mismatchedBlockIds}`)
      lines.push(`  缓存块总数: ${s.totalBlocks}  缓存文件数: ${s.cacheFiles}`)
      if (s.note) lines.push(`  备注: ${s.note}`)
      lines.push('')
    }
  } else {
    lines.push('（暂无扫描健康快照 — 请运行「🩺 检查并修复当前文档高亮块」触发）')
  }

  // ── DOM渲染健康（当前活动文档）──
  try {
    if (host.app) {
      const af = host.app.workspace?.getActiveFile?.()
      if (af) {
        lines.push('')
        lines.push('--- 当前活动文档 DOM 渲染健康 ---')
        lines.push('文件: ' + (af.path || af.name || 'unknown'))
        const el = host.app.workspace?.activeLeaf?.view?.containerEl
        if (el) {
          // 修正：callout 类型实际是 `highlight-<主题>`，精确匹配 "highlight" 永远为 0，必须前缀匹配
          const domCallouts = el.querySelectorAll?.('.callout[data-callout^="highlight"]') || []
          lines.push('DOM 中 class="callout highlight-block" 元素数: ' + domCallouts.length)
          let missing = 0, mismatched = 0
          domCallouts.forEach((elDom: any) => {
            const bid = elDom.dataset?.blockId
            if (!bid) missing++
            else {
              const txt = elDom.querySelector?.('.callout-content')?.textContent || ''
              const m = txt.match(/\^hl-([a-z0-9\-]+)/)
              if (m && m[1] !== bid) mismatched++
            }
          })
          lines.push('缺少 data-block-id: ' + missing)
          lines.push('blockId 与锚点不匹配: ' + mismatched)
        } else {
          lines.push('（无法获取活动视图 DOM）')
        }
      } else {
        lines.push('')
        lines.push('--- 当前活动文档 DOM 渲染健康 ---')
        lines.push('（无活动文件）')
      }
    }
  } catch(e) {
    lines.push('--- DOM渲染健康 收集失败: ' + String(e))
  }

  // ── 性能计时（关键路径耗时聚合，用于判断大库瓶颈在哪）──
  try {
    lines.push('')
    lines.push(formatPerfReport())
  } catch (e) {
    lines.push('')
    lines.push('--- ⏱ 性能计时 ---')
    lines.push('（收集失败: ' + String(e) + '）')
  }

  lines.push('')
  lines.push('--- 最近错误（最多 200 条，新→旧）---')
  const reversed = host.errorLog.slice().reverse()
  if (reversed.length === 0) {
    lines.push('（暂无错误记录）')
  } else {
    for (const e of reversed) {
      lines.push(`[${new Date(e.t).toLocaleString()}] ${e.level} @ ${e.context}`)
      lines.push(e.message)
      lines.push('')
    }
  }
  return lines.join('\n')
}
