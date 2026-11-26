// 战线（每日模态）状态服务：纯逻辑聚合 + 文件持久化。
// 不占用户 vault，数据落在插件私有 data/frontline.json（随插件目录迁移/卸载）。
// 依赖 core/memoryLog 的类型与 dateKeyOf（合规：services 可 import core）。
import { App, normalizePath } from 'obsidian'
import { MemoryLogEntry, MemoryLogKind } from '../core/memoryLog'
import { dateKeyOf } from '../core/streamSampler'
import { withFileWriteLock } from '../core/fileLock'

/** 任务可追踪的指标：真实 memoryLog 事件种类 + 仅自定义的 manual */
export type FrontlineMetric = MemoryLogKind | 'manual'

export interface FrontlineTask {
  id: string
  title: string
  kind: 'auto' | 'custom'
  metric?: FrontlineMetric
  target: number
  /** 自定义任务已推进进度（自动任务进度按当日事件实时计算，不存此字段） */
  progress: number
  /** 最近一次推进时间戳（ms）；用于反推/失守判定 */
  lastAdvancedTs: number
  createdTs: number
  status: 'active' | 'done' | 'fallen'
  note?: string
}

export interface FrontlineState {
  /** 这些自动任务对应的日期（跨天则重新生成） */
  dateKey: string
  /** 上次自动弹出战线的日期（用于每日仅弹一次） */
  lastShownDate: string | null
  /** 战线连击：连续有完成的日期数（长期沉寂则失守归零） */
  streak: number
  /** 最近一次完成任务的日期（YYYY-MM-DD） */
  lastCompletedDate: string | null
  tasks: FrontlineTask[]
}

const IDLE_DAYS = 2 // 自定义任务超过这么久没推进，开始反推
const DECAY = 1 // 每次反推扣减的进度

const DAY = 86400000

function isYesterday(prevKey: string | null, todayKey: string): boolean {
  if (!prevKey) return false
  const t = new Date(todayKey + 'T00:00:00').getTime()
  const p = new Date(prevKey + 'T00:00:00').getTime()
  return Math.round((t - p) / DAY) === 1
}

function defaultState(): FrontlineState {
  return { dateKey: '', lastShownDate: null, streak: 0, lastCompletedDate: null, tasks: [] }
}

/** 防御性归一：保证返回结构合法，绝不抛、绝不带脏数据 */
function sanitizeState(raw: any): FrontlineState {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((t: any) => t && typeof t === 'object' && typeof t.id === 'string' && typeof t.title === 'string')
        .map((t: any) => ({
          id: t.id,
          title: t.title,
          kind: t.kind === 'custom' ? 'custom' : 'auto',
          metric: typeof t.metric === 'string' ? (t.metric as FrontlineMetric) : undefined,
          target: Number.isFinite(t.target) ? Math.max(1, Math.floor(t.target)) : 1,
          progress: Number.isFinite(t.progress) ? Math.max(0, Math.floor(t.progress)) : 0,
          lastAdvancedTs: Number.isFinite(t.lastAdvancedTs) ? t.lastAdvancedTs : Date.now(),
          createdTs: Number.isFinite(t.createdTs) ? t.createdTs : Date.now(),
          status: t.status === 'done' || t.status === 'fallen' ? t.status : 'active',
          note: typeof t.note === 'string' ? t.note : undefined,
        }))
    : []
  return {
    dateKey: typeof raw.dateKey === 'string' ? raw.dateKey : '',
    lastShownDate: typeof raw.lastShownDate === 'string' ? raw.lastShownDate : null,
    streak: Number.isFinite(raw.streak) ? Math.max(0, Math.floor(raw.streak)) : 0,
    lastCompletedDate: typeof raw.lastCompletedDate === 'string' ? raw.lastCompletedDate : null,
    tasks,
  }
}

/** 自动派发的今日任务（基于 memoryLog 真实可追踪的事件类型，进度当日实时计算） */
function genAutoTasks(): FrontlineTask[] {
  const now = Date.now()
  const specs: { title: string; metric: FrontlineMetric; target: number }[] = [
    { title: '复习 3 个块，让旧知识保持鲜活', metric: 'review', target: 3 },
    { title: '随机漫游 2 次，与旧块重逢', metric: 'roam', target: 2 },
    { title: '给 3 个块整理标签 / 主题', metric: 'tag', target: 3 },
    { title: '建立 2 处引用，织密知识网', metric: 'reference', target: 2 },
    { title: '采集 2 个新灵感', metric: 'collect', target: 2 },
    { title: '修订 2 个块，打磨表达', metric: 'edit', target: 2 },
  ]
  return specs.map((s) => ({
    id: 'auto-' + s.metric,
    title: s.title,
    kind: 'auto' as const,
    metric: s.metric,
    target: s.target,
    progress: 0,
    lastAdvancedTs: now,
    createdTs: now,
    status: 'active' as const,
  }))
}

/** 自定义任务反推：长期沉寂则扣减进度，归零即「失守」 */
function decayTask(t: FrontlineTask): FrontlineTask {
  if (t.kind !== 'custom' || t.status !== 'active') return t
  const daysIdle = Math.floor((Date.now() - t.lastAdvancedTs) / DAY)
  if (daysIdle > IDLE_DAYS) {
    const progress = Math.max(0, t.progress - DECAY)
    return { ...t, progress, status: progress <= 0 ? 'fallen' : 'active', lastAdvancedTs: Date.now() }
  }
  return t
}

/**
 * 跨天调和：重新生成自动任务、保留并反推自定义任务、处理战线连击失守。
 * 纯函数，便于单测与隔离。
 */
export function reconcileState(prev: FrontlineState | null, today: string): FrontlineState {
  const prevKey = prev?.dateKey
  let streak = prev?.streak ?? 0
  let lastCompletedDate = prev?.lastCompletedDate ?? null
  if (prevKey && prevKey !== today) {
    // 跨天且昨天没有完成任何任务 → 战线连击失守归零
    if (lastCompletedDate !== prevKey) streak = 0
  }
  const custom = (prev?.tasks ?? []).filter((t) => t.kind === 'custom').map(decayTask)
  const auto = genAutoTasks()
  return {
    dateKey: today,
    lastShownDate: prev?.lastShownDate ?? null,
    streak,
    lastCompletedDate,
    tasks: [...auto, ...custom],
  }
}

/** 自动任务的当日实时进度（按 memoryLog 当日同类事件计数，封顶 target） */
export function getTaskProgress(
  task: FrontlineTask,
  memoryEvents: MemoryLogEntry[],
  today: string,
): { progress: number; status: FrontlineTask['status'] } {
  if (task.kind === 'custom') return { progress: task.progress, status: task.status }
  if (!task.metric || task.metric === 'manual') return { progress: 0, status: task.status }
  const cnt = memoryEvents.filter((e) => e.kind === task.metric && dateKeyOf(e.ts) === today).length
  const progress = Math.min(task.target, cnt)
  return { progress, status: progress >= task.target ? 'done' : 'active' }
}

/** 自定义任务推进 +1；跨天完成则累加战线连击 */
export function advanceCustomTask(state: FrontlineState, id: string): FrontlineState {
  const today = dateKeyOf(Date.now())
  let justCompleted = false
  const tasks = state.tasks.map((t) => {
    if (t.id !== id || t.kind !== 'custom' || t.status === 'fallen') return t
    const progress = t.progress + 1
    const done = progress >= t.target
    if (done && t.status !== 'done') justCompleted = true
    return { ...t, progress, status: (done ? 'done' : 'active') as FrontlineTask['status'], lastAdvancedTs: Date.now() }
  })
  let { streak, lastCompletedDate } = state
  if (justCompleted && state.lastCompletedDate !== today) {
    streak = isYesterday(state.lastCompletedDate, today) ? state.streak + 1 : 1
    lastCompletedDate = today
  }
  return { ...state, tasks, streak, lastCompletedDate }
}

/** 自动任务当日达成时，累加战线连击（每日仅记一次） */
export function noteAutoCompletion(state: FrontlineState): FrontlineState {
  const today = dateKeyOf(Date.now())
  if (state.lastCompletedDate === today) return state
  const streak = isYesterday(state.lastCompletedDate, today) ? state.streak + 1 : 1
  return { ...state, streak, lastCompletedDate: today }
}

export function createCustomTask(state: FrontlineState, title: string, target: number): FrontlineState {
  const t: FrontlineTask = {
    id: 'custom-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    title: title.trim(),
    kind: 'custom',
    metric: 'manual',
    target: Math.max(1, Math.floor(target) || 1),
    progress: 0,
    lastAdvancedTs: Date.now(),
    createdTs: Date.now(),
    status: 'active',
  }
  return { ...state, tasks: [...state.tasks, t] }
}

export function removeCustomTask(state: FrontlineState, id: string): FrontlineState {
  return { ...state, tasks: state.tasks.filter((t) => t.id !== id) }
}

// ===== 持久化（镜像 MemoryService 的 vault.adapter 写法） =====
class FrontlineService {
  private app: App
  private baseDir: string
  constructor(app: App, baseDir: string) {
    this.app = app
    this.baseDir = baseDir
  }
  private dataPath(): string {
    return normalizePath(`${this.baseDir}/data`)
  }
  private filePath(): string {
    return normalizePath(`${this.dataPath()}/frontline.json`)
  }
  /** 无锁原语：读盘。纯读不会被并发写撕裂，因此不进串行队列。 */
  private async readRaw(): Promise<FrontlineState> {
    try {
      const fp = this.filePath()
      if (!(await this.app.vault.adapter.exists(fp))) return defaultState()
      const raw = await this.app.vault.adapter.read(fp)
      return sanitizeState(JSON.parse(raw))
    } catch {
      return defaultState()
    }
  }

  /** 无锁原语：整篇写盘。**调用方必须已持有同一把锁**。 */
  private async writeRaw(state: FrontlineState): Promise<void> {
    const dp = this.dataPath()
    if (!(await this.app.vault.adapter.exists(dp))) await this.app.vault.adapter.mkdir(dp)
    await this.app.vault.adapter.write(this.filePath(), JSON.stringify(state))
  }

  async loadState(): Promise<FrontlineState> {
    return this.readRaw()
  }

  async saveState(state: FrontlineState): Promise<void> {
    try {
      // H8（2026-10-15）：同一文件的写入串行化。UI 层的任务增删多为「内存 state → 纯函数 → 整篇写」，
      // 并发触发时（快速连点）若不加锁，后写可能覆盖先写、甚至交叉出半个 JSON。
      await withFileWriteLock(this.filePath(), () => this.writeRaw(state))
    } catch (e) {
      console.error('[frontlineService] 保存失败:', e)
    }
  }

  async markShown(dateKey: string): Promise<void> {
    // H8（2026-10-15）：read-modify-write 必须**整体**持同一把锁。
    // 原实现先 loadState 再 saveState，两步之间会插入别的写 → lastShownDate 被覆盖丢失。
    // 这里直接组合 readRaw/writeRaw（两者都不加锁），避免在持锁时再次申请同路径的锁而自锁。
    try {
      await withFileWriteLock(this.filePath(), async () => {
        const s = await this.readRaw()
        s.lastShownDate = dateKey
        await this.writeRaw(s)
      })
    } catch (e) {
      console.error('[frontlineService] 标记已弹失败:', e)
    }
  }
}

let _instance: FrontlineService | null = null
export function initFrontlineService(app: App, baseDir: string): void {
  _instance = new FrontlineService(app, baseDir)
}
export function getFrontlineService(): FrontlineService | null {
  return _instance
}
