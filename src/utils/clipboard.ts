/**
 * 剪贴板安全写入（三插件里最容易被忽略的一类「未处理的 Promise 拒绝」）
 *
 * 为什么单独收口：
 * - `navigator.clipboard.writeText()` 在**非安全上下文 / 无权限 / 移动端 WebView** 下必然 reject；
 * - 调用点历史上多为「裸调用」或 `void writeText(...)` 或 `try { writeText() } catch`——
 *   后两者**根本抓不到异步 reject**（try/catch 只能抓同步 throw），于是冒泡成全局
 *   「未处理的 Promise 拒绝」并弹红色提示；
 * - 更糟的是失败时界面还提示「已复制」，属于假成功。
 *
 * 本函数永不 reject，失败写诊断日志（「🔍 查看诊断」可查）+ 一句人话提示。
 */
import { Notice } from 'obsidian'
import { recordDiagnostic } from '../services/diagnosticService'
import { swallow } from './swallow'

export interface CopyOptions {
  /** 成功提示文案（不传则静默） */
  ok?: string
  /** 失败提示文案 */
  fail?: string
  /** 诊断日志里的来源标签 */
  label?: string
}

/** @returns 是否复制成功 */
export async function copyText(text: string, opts: CopyOptions = {}): Promise<boolean> {
  const {
    ok,
    fail = '复制失败：剪贴板不可用（可能非安全上下文或无权限）',
    label = 'clipboard',
  } = opts
  try {
    await navigator.clipboard.writeText(text)
    if (ok) {
      try { new Notice(ok) } catch (_) {
        /* noop */
        swallow('utils/clipboard:silent', _)
      }
    }
    return true
  } catch (e) {
    const msg = e instanceof Error ? (e.stack || e.message) : String(e)
    try { recordDiagnostic('warn', `[${label}] 复制失败（已隔离）: ${msg}`) } catch (_) {
      /* noop */
      swallow('utils/clipboard:silent', _)
    }
    try { new Notice(fail, 6000) } catch (_) {
      /* noop */
      swallow('utils/clipboard:silent', _)
    }
    return false
  }
}
