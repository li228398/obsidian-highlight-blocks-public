/**
 * 静默失败也要留痕（阶段 0.2）。
 *
 * 为什么需要：全仓原本有 170 处 `catch {}` / `catch (e) {}` 空吞异常。其中大多数是
 * "探测失败就回退"的合理降级，但**出问题时就完全查不到**——用户报「某个功能没反应」，
 * 错误日志里一个字都没有，只能猜。这里把它变成一句话：吞可以，但要留下谁在哪吞的。
 *
 * 三条约束（不然补痕本身会变成新问题）：
 * 1. **限流**：同一站点 60 秒内只上报一次 —— 滚动/渲染类代码每帧都可能失败，
 *    全量上报会把 errorLog（上限 200 条）冲干净，反而把真正的首错挤掉。
 * 2. **不动控制流**：调用方原本 `catch` 后返回什么、继续做什么，一律不变。
 * 3. **不递归**：`diagnosticService` 自己内部失败不回到这里（避免自己吞自己）。
 */
import { recordDiagnostic } from '../services/diagnosticService'

const lastReportedAt = new Map<string, number>()
/** 同一站点两次上报的最小间隔（毫秒） */
const THROTTLE_MS = 60_000

/** 把任意异常压成一行短说明（进日志用，不要堆栈） */
function brief(e: unknown): string {
  if (e instanceof Error) return e.message || e.name
  if (typeof e === 'string') return e
  try {
    return JSON.stringify(e)
  } catch {
    return String(e)
  }
}

/**
 * 吞掉一个异常，但留下痕迹。
 *
 * @param tag 站点标识，建议 `模块名:动作`（如 `ThemeController:rename`），
 *            不要用行号——行号会漂，日志里对不上代码。
 * @param e   捕获到的异常
 */
export function swallow(tag: string, e: unknown): void {
  const now = Date.now()
  const last = lastReportedAt.get(tag) ?? 0
  const text = brief(e)

  // 控制台始终打（debug 级不吵），日志面板按站点限流
  console.debug(`[HB] 忽略异常 ${tag}: ${text}`)

  if (now - last < THROTTLE_MS) return
  lastReportedAt.set(tag, now)
  recordDiagnostic('warn', `已忽略异常 · ${tag}：${text}`)
}

/** 仅测试用：重置限流窗口 */
export function __resetSwallowThrottle(): void {
  lastReportedAt.clear()
}
