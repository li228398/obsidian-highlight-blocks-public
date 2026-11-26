import { App, Plugin } from 'obsidian'
import { savePluginDataKey } from './dataLock'

export interface LogEntry {
  timestamp: number
  level: 'info' | 'warn' | 'error' | 'fatal'
  category: string
  message: string
  details?: any
}

const LOGS_KEY = 'highlight-blocks-logs'

export class LogService {
  private logs: LogEntry[] = []
  private maxLogs = 500
  private initialized = false
  private pendingLogs: LogEntry[] = []
  private plugin: Plugin | null = null
  private debugMode = false
  // 日志写入失败的回调（由调用方注入，避免 utils 反向依赖 services）
  private reportError: (msg: string) => void

  constructor(app: App, reportError?: (msg: string) => void, plugin?: Plugin) {
    this.reportError = reportError ?? (() => {})
    // 优先用调用方直接传进来的实例（最稳，不依赖任何字符串约定）。
    if (plugin) {
      this.plugin = plugin
    } else {
      // 兜底查 app.plugins.plugins。⚠ 2026-10-16 修复：
      // 该表的键是**插件目录名 = manifest.id**，本插件为 'obsidian-highlight-blocks'；
      // 历史代码写的是 'highlight-blocks' —— 那个键根本不存在，于是 this.plugin 恒为 null，
      // init() 不读盘、saveLogs() 直接 return → **日志既不加载也不落盘（重启即清空）**，
      // 而 LogService 正是「错误日志」面板的数据源，用户等于看不到历史问题。
      const map = (app as any)?.plugins?.plugins
      if (map) {
        this.plugin = map['obsidian-highlight-blocks'] ?? map['highlight-blocks'] ?? null
      }
    }
    this.init().then(() => {
      this.processPendingLogs()
    })
  }

  private async init() {
    if (this.initialized) return
    
    try {
      if (this.plugin) {
        const data = await this.plugin.loadData()
        if (data && data[LOGS_KEY]) {
          this.logs = JSON.parse(data[LOGS_KEY])
        }
      }
    } catch {
      this.logs = []
    }
    
    this.initialized = true
    this.addLogDirect('info', 'LogService', '日志服务已初始化')
  }

  private processPendingLogs() {
    for (const log of this.pendingLogs) {
      this.addLogDirect(log.level, log.category, log.message, log.details)
    }
    this.pendingLogs = []
  }

  private addLogDirect(level: LogEntry['level'], category: string, message: string, details?: any) {
    const entry: LogEntry = {
      timestamp: Date.now(),
      level,
      category,
      message,
      details
    }
    
    this.logs.unshift(entry)
    this.trimLogs()
    
    if (this.initialized) {
      this.saveLogs()
    }
  }

  /**
   * 分级保留（2026-11-11）：旧实现等日志涨到 500 条再整体 slice，
   * 而每次启动都会写三条 info，几十次启动后就把所有 error/warn 挤光了。
   * 现在按级别各自限额：info 100 / warn 150 / error 200 / fatal 200，
   * 高等级日志永不被低等级启动日志挤掉。
   */
  private trimLogs(): void {
    const caps: Record<string, number> = { info: 100, warn: 150, error: 200, fatal: 200 }
    const counts: Record<string, number> = {}
    const kept: LogEntry[] = []
    for (const entry of this.logs) {
      const cap = caps[entry.level] ?? 100
      const n = (counts[entry.level] ?? 0) + 1
      counts[entry.level] = n
      if (n <= cap && kept.length < this.maxLogs) kept.push(entry)
    }
    this.logs = kept
  }

  setDebugMode(enabled: boolean): void {
    this.debugMode = enabled
  }

  info(category: string, message: string, details?: any) {
    this.addLog('info', category, message, details)
    if (this.debugMode) {
      console.log(`[HighlightBlocks] ${category}: ${message}`, details)
    }
  }

  warn(category: string, message: string, details?: any) {
    this.addLog('warn', category, message, details)
    if (this.debugMode) {
      console.warn(`[HighlightBlocks] ${category}: ${message}`, details)
    }
  }

  error(category: string, message: string, details?: any) {
    this.addLog('error', category, message, details)
    console.error(`[HighlightBlocks] ${category}: ${message}`, details)
  }

  fatal(category: string, message: string, details?: any) {
    this.addLog('fatal', category, message, details)
    console.error(`[HighlightBlocks][FATAL] ${category}: ${message}`, details)
  }

  private addLog(level: LogEntry['level'], category: string, message: string, details?: any) {
    if (!this.initialized) {
      this.pendingLogs.push({
        timestamp: Date.now(),
        level,
        category,
        message,
        details
      })
      return
    }
    
    this.addLogDirect(level, category, message, details)
  }

  private async saveLogs() {
    if (!this.initialized) return
    if (!this.plugin) return
    
    try {
      // 经由全局写锁串行写入。日志写入非常高频，若裸写 data.json 会覆盖掉
      // 并发写入的复习记录（memoryMeta）等数据
      await savePluginDataKey(this.plugin, LOGS_KEY, JSON.stringify(this.logs))
    } catch (error) {
      this.reportError('保存日志失败: ' + String(error))
    }
  }

  getLogs(): LogEntry[] {
    return [...this.logs]
  }

  getLogsByLevel(level: LogEntry['level']): LogEntry[] {
    return this.logs.filter(log => log.level === level)
  }

  getLogsByCategory(category: string): LogEntry[] {
    return this.logs.filter(log => log.category === category)
  }

  clearLogs() {
    this.logs = []
    this.saveLogs()
  }

  async exportLogs(): Promise<string> {
    await this.saveLogs()
    try {
      if (this.plugin) {
        const data = await this.plugin.loadData()
        return data && data[LOGS_KEY] ? JSON.stringify(JSON.parse(data[LOGS_KEY]), null, 2) : JSON.stringify(this.logs, null, 2)
      }
      return JSON.stringify(this.logs, null, 2)
    } catch {
      return JSON.stringify(this.logs, null, 2)
    }
  }
}
