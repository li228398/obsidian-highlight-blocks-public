/**
 * 异步回调统一收口（DOM 监听 / 右键菜单项专用）
 *
 * 为什么需要：命令面板的回调已在 registerCommands.safeCallback 里包过，
 * 但 `menu.addItem(i => i.onClick(async () => …))` 和
 * `el.addEventListener('click', async () => …)` 这两类回调**没有任何人 catch**——
 * 一旦内部 await 抛错（例如剪贴板在非安全上下文/无权限时必然 reject、
 * 视图打开失败、写盘失败），就会冒泡成全局「未处理的 Promise 拒绝」并弹红色提示，
 * 对用户来说既吓人又没法定位。
 *
 * 这里不是吞错：异常仍完整写入诊断日志（「🔍 查看诊断」可查堆栈），
 * 只是把「未处理」变成「已处理 + 一句人话」。
 */
import { Notice } from 'obsidian'
import { recordDiagnostic } from '../services/diagnosticService'
import { swallow } from './swallow'

/** 记录并提示一次异步失败（保留堆栈进诊断日志） */
export function reportAsyncError(label: string, e: unknown, failText = '操作失败'): void {
  const msg = e instanceof Error ? (e.stack || e.message) : String(e)
  try {
    recordDiagnostic('error', `[${label}] 执行失败（已隔离）: ${msg}`)
  } catch (_) {
    /* noop */
    swallow('utils/asyncGuard:silent', _)
  }
  try {
    new Notice(`${failText}（详情见「🔍 查看诊断」）`, 6000)
  } catch (_) {
    /* noop */
    swallow('utils/asyncGuard:silent', _)
  }
}

/**
 * 包一层：同步异常直接 catch，异步异常挂 .catch，统一返回 void，
 * 可直接赋给 `onClick(...)` / `addEventListener('click', ...)`。
 */
export function guardAsync<A extends unknown[]>(
  label: string,
  fn: (...args: A) => unknown,
  failText = '操作失败',
): (...args: A) => void {
  return (...args: A) => {
    try {
      const r = fn(...args)
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        ;(r as Promise<unknown>).catch((e: unknown) => reportAsyncError(label, e, failText))
      }
    } catch (e) {
      reportAsyncError(label, e, failText)
    }
  }
}
