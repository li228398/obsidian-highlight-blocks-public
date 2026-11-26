// 今日来信服务：在「时光档案」内嵌一个轻量「今日来信」面板。
// 设计定位（呼应需求）：
//   - 每封信记录「今日信息」（用户自由文本，最多 500 字）+ 系统「智能推荐今日待做」。
//   - 智能推荐完全基于插件已有数据（dynamic-data / 牧场 / 心情），零 AI、零网络，确定性规则引擎。
//   - 同一天最多储存 10 封；跨天自动落入各自日期，互不挤占。
// 存储：独立 JSON（data/time-letters/<dateKey>.json），与 memory-logs 互不干扰，避免与 analytics-data.json 竞态。
// 合规：services 层，可 import core（纯函数）。
import { App, Notice, normalizePath } from 'obsidian'

const DATA_SUBDIR = 'data'
const LETTER_DIR = 'time-letters'
const MAX_PER_DAY = 10
const MAX_TEXT_LEN = 500

export interface TimeLetterTodo {
  id: string
  text: string
  done: boolean
  // 关联跳转动线（可选）：命令 id 或 blockId，供「去做」按钮使用
  jump?: { type: 'command' | 'block'; target: string }
}

export interface TimeLetter {
  id: string
  dateKey: string
  text: string
  createdAt: number
  todos: TimeLetterTodo[]
  pinned: boolean
}

function dayKeyOf(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

// 每个文件一把串行锁（不同天互不阻塞，同天严格串行，避免 read-modify-write 竞态）
const fileLocks = new Map<string, Promise<void>>()
function withFileLock(key: string, fn: () => Promise<void>): Promise<void> {
  const prev = fileLocks.get(key) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  fileLocks.set(key, run.then(() => {}, () => {}))
  return run
}

// ===== 输入数据归一（防御脏数据，绝不对 tags/theme 直接遍历裸用）=====
function asBool(x: any): boolean {
  return x === true
}
function asNum(x: any): number {
  return typeof x === 'number' && Number.isFinite(x) ? x : 0
}
function asArr(x: any): string[] {
  return Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []
}

export interface LetterContext {
  // 牧场待分流数量（来自 solarAdvice.pendingPastureIds）
  pendPasture: number
  // 心情维度是否偏低（true 进入休耕，只给轻量清理）
  lowMood: boolean
  // 当前星期几 0=周日（用于周期性建议）
  weekday: number
  // 当前是否月初（每月 1-3 号）
  isMonthStart: boolean
}

/**
 * 智能推荐今日待做（纯函数，零 AI、零网络）。
 * 基于插件已有数据确定性生成，按优先级排序，最多返回 6 条。
 * 规则：
 *  1) 计划引用未绑定 → 去集市绑定
 *  2) 牧场待分流 → 一键开批量翻阅
 *  3) 久未复习的收藏/星标块 → 复习唤醒
 *  4) 收件箱积压（未分类） → 处理收件箱
 *  5) 周期性：周一整理上周 / 月初月度回顾
 *  6) 休耕（lowMood）：只保留 1 条最轻的清理建议
 */
export function buildTodayTodos(blocks: any[], ctx: LetterContext): TimeLetterTodo[] {
  const todos: TimeLetterTodo[] = []

  // 1) 计划引用未绑定
  const planCite = blocks.filter((b) => asBool(b?.planToCite))
  if (planCite.length > 0) {
    todos.push({
      id: uid(),
      text: `📌 去集市为 ${planCite.length} 条「计划引用」绑定写作台文档`,
      done: false,
      jump: { type: 'command', target: 'highlight-blocks-open-market' },
    })
  }

  // 2) 牧场待分流
  if (ctx.pendPasture > 0) {
    todos.push({
      id: uid(),
      text: `⚖ 复筛待分流 ${ctx.pendPasture} 张 → 一键开批量翻阅`,
      done: false,
      jump: { type: 'command', target: 'highlight-blocks-open-field-manor' },
    })
  }

  // 3) 久未复习的收藏/星标块（7 天以上未访问）
  const now = Date.now()
  const stale = blocks.filter((b) => {
    const fav = asBool(b?.isFavorite) || asBool(b?.isStar)
    const last = asNum(b?.lastAccessedAt) || asNum(b?.lastCopiedAt)
    if (!fav) return false
    if (last === 0) return true // 从未访问过的收藏值得复习
    return now - last > 7 * 24 * 3600 * 1000
  })
  if (stale.length > 0) {
    const n = Math.min(stale.length, 5)
    todos.push({
      id: uid(),
      text: `🔁 复习 ${n} 张久未回看的收藏/星标块（保持记忆鲜活）`,
      done: false,
      jump: { type: 'command', target: 'highlight-blocks-open-roam' },
    })
  }

  // 4) 收件箱积压（无主题归类）
  const inbox = blocks.filter((b) => {
    const theme = b?.theme
    return !theme || (typeof theme === 'string' && theme.trim() === '')
  })
  if (inbox.length > 0) {
    todos.push({
      id: uid(),
      text: `📥 收件箱还有 ${inbox.length} 张未归类高亮块，先处理最旧的几张`,
      done: false,
      jump: { type: 'command', target: 'highlight-blocks-open-field-manor' },
    })
  }

  // 5) 周期性建议
  if (ctx.weekday === 1) {
    todos.push({
      id: uid(),
      text: '🗓 周一：花 5 分钟整理上周高亮，挑 3 张值得深读的',
      done: false,
    })
  }
  if (ctx.isMonthStart) {
    todos.push({
      id: uid(),
      text: '🌟 月初：做一次月度回顾，看本月高亮主题分布是否均衡',
      done: false,
      jump: { type: 'command', target: 'highlight-blocks-open-stats' },
    })
  }

  // 6) 休耕：心情偏低只保留最轻的一条清理
  if (ctx.lowMood) {
    return [
      {
        id: uid(),
        text: '🌧 今日心情偏低——只做 1 件最轻的待办（如清收件箱），余力再挑一件做',
        done: false,
      },
    ]
  }

  return todos.slice(0, 6)
}

export class TimeLetterService {
  private app: App
  private baseDir: string

  constructor(app: App, baseDir: string) {
    this.app = app
    this.baseDir = baseDir
  }

  private dirPath(): string {
    return normalizePath(`${this.baseDir}/${DATA_SUBDIR}/${LETTER_DIR}`)
  }
  private filePathFor(dateKey: string): string {
    return normalizePath(`${this.dirPath()}/${dateKey}.json`)
  }

  async ensureDir(): Promise<void> {
    try {
      const dir = this.dirPath()
      if (!(await this.app.vault.adapter.exists(dir))) {
        await this.app.vault.adapter.mkdir(dir)
      }
    } catch (err) {
      console.error('[timeLetterService] ensureDir 失败:', err)
      throw err
    }
  }

  /** 读某天的全部来信（已按 pinned 优先、再按时间倒序） */
  async loadDay(dateKey?: string): Promise<TimeLetter[]> {
    const dk = dateKey || dayKeyOf(Date.now())
    const fp = this.filePathFor(dk)
    try {
      if (!(await this.app.vault.adapter.exists(fp))) return []
      const raw = await this.app.vault.adapter.read(fp)
      let arr: any[] = []
      try { arr = JSON.parse(raw) } catch { arr = [] }
      if (!Array.isArray(arr)) return []
      const list = arr.filter((x) => x && typeof x === 'object') as TimeLetter[]
      list.sort((a, b) => {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1
        return (b.createdAt || 0) - (a.createdAt || 0)
      })
      return list
    } catch (err) {
      console.error('[timeLetterService] 读取失败:', err)
      return []
    }
  }

  /**
   * 阶段 4-c：列出所有「有来信文件」的日期 key，按日期倒序（最新在前）。
   * 用于「记录」tab 的往期时间轴（此前只有 loadDay，无法做跨天聚合）。
   */
  async listDates(): Promise<string[]> {
    try {
      const dir = this.dirPath()
      if (!(await this.app.vault.adapter.exists(dir))) return []
      const res = await this.app.vault.adapter.list(dir)
      const out: string[] = []
      for (const f of res.files) {
        const m = f.match(/(\d{4}-\d{2}-\d{2})\.json$/)
        if (m) out.push(m[1])
      }
      // 日期 key 为定长字符串，字典序 == 时间序
      return out.sort().reverse()
    } catch (err) {
      console.error('[timeLetterService] 列目录失败:', err)
      return []
    }
  }

  /** 阶段 4-c：读取往期来信（按日期倒序，最多 limit 天，只返回有信的天） */
  async loadAll(limit = 30): Promise<{ dateKey: string; letters: TimeLetter[] }[]> {
    const dates = (await this.listDates()).slice(0, Math.max(1, limit))
    const out: { dateKey: string; letters: TimeLetter[] }[] = []
    for (const dk of dates) {
      const letters = await this.loadDay(dk)
      if (letters.length > 0) out.push({ dateKey: dk, letters })
    }
    return out
  }

  /** 写回某天全部来信 */
  private async saveDay(dateKey: string, list: TimeLetter[]): Promise<void> {
    const fp = this.filePathFor(dateKey)
    await withFileLock(fp, async () => {
      await this.ensureDir()
      await this.app.vault.adapter.write(fp, JSON.stringify(list))
    })
  }

  /**
   * 新增一封今日来信。
   * @returns 写入后的完整信件；若当日已满 MAX_PER_DAY 返回 null（调用方提示）。
   */
  async addLetter(opts: {
    text: string
    todos: TimeLetterTodo[]
    pinned?: boolean
    dateKey?: string
  }): Promise<TimeLetter | null> {
    const dk = opts.dateKey || dayKeyOf(Date.now())
    const list = await this.loadDay(dk)
    if (list.length >= MAX_PER_DAY) return null
    const letter: TimeLetter = {
      id: uid(),
      dateKey: dk,
      text: (opts.text || '').slice(0, MAX_TEXT_LEN),
      createdAt: Date.now(),
      todos: (opts.todos || []).map((t) => ({ ...t, done: false })),
      pinned: !!opts.pinned,
    }
    list.push(letter)
    await this.saveDay(dk, list)
    return letter
  }

  /** 更新某封信（文本/置顶/待办勾选） */
  async updateLetter(dateKey: string, id: string, patch: Partial<TimeLetter>): Promise<void> {
    const list = await this.loadDay(dateKey)
    const idx = list.findIndex((l) => l.id === id)
    if (idx < 0) return
    const cur = list[idx]
    const next: TimeLetter = { ...cur, ...patch }
    if (typeof patch.text === 'string') next.text = patch.text.slice(0, MAX_TEXT_LEN)
    list[idx] = next
    await this.saveDay(dateKey, list)
  }

  /** 删除某封信 */
  async removeLetter(dateKey: string, id: string): Promise<void> {
    const list = await this.loadDay(dateKey)
    const next = list.filter((l) => l.id !== id)
    await this.saveDay(dateKey, next)
  }

  getMaxPerDay(): number {
    return MAX_PER_DAY
  }
  getMaxTextLen(): number {
    return MAX_TEXT_LEN
  }
}

// 单例（懒初始化，与 memoryService 同模式）
let _svc: TimeLetterService | null = null
export function initTimeLetterService(app: App, baseDir: string): void {
  _svc = new TimeLetterService(app, baseDir)
}
export function getTimeLetterService(): TimeLetterService | null {
  return _svc
}
