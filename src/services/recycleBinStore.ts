/**
 * 回收站 · 落盘与恢复（阶段 B）
 * ------------------------------------------------------------------
 * 数据层在 `recycleBinService`（纯逻辑），这里只做三件事：找到文件、写进去、按计划插回原文。
 *
 * 三个安全底线：
 *   1. 恢复写回**一律过 `withFileWriteLock`** —— 旧实现（DataMaintenanceModal）直接 `vault.process`，
 *      与扫描重写 / 用户编辑并发时会互相覆盖。
 *   2. 恢复用 `rawText`（删除时截下的原始行），**不用 title+content 重建** —— 重建会丢主题、缩进、时间戳。
 *   3. 恢复成功后才从回收站移除记录；写回失败则记录保持原样，用户还能再试一次。
 */

import { App, TFile } from 'obsidian'
import { withFileWriteLock } from '../core/fileLock'
import { swallow } from '../utils/swallow'
import {
  appendRecycleItems,
  loadRecycleBin,
  planRestore,
  saveRecycleBin,
  DEFAULT_RECYCLE_LIMITS,
  RECYCLE_BIN_FILE,
  type RecycleBinFs,
  type RecycleItem,
  type EvictResult,
} from './recycleBinService'



/** plugin.onload 时注入一次，避免每个调用点都去翻 app.plugins 内部结构 */
let configuredDir: string | undefined

export function configureRecycleBin(manifestDir?: string): void {
  configuredDir = manifestDir
}

/** 回收站文件路径：显式传入 > onload 注入的 manifest.dir > 按插件 id 猜 */
export function recycleBinPath(app: App, manifestDir?: string, pluginId?: string): string {
  const dir = manifestDir || configuredDir || `${app.vault.configDir}/plugins/${pluginId ?? 'obsidian-highlight-blocks'}`
  return `${dir}/${RECYCLE_BIN_FILE}`
}

/** 把 vault adapter 收成数据层要的两个方法；读失败一律当"没有这个文件" */
function adapterFs(app: App): RecycleBinFs {
  const adapter = app.vault.adapter as unknown as {
    read(p: string): Promise<string>
    write(p: string, data: string): Promise<void>
    exists?(p: string): Promise<boolean>
    rename?(a: string, b: string): Promise<void>
    remove?(p: string): Promise<void>
  }
  const atomic = typeof adapter.exists === 'function' && typeof adapter.rename === 'function' && typeof adapter.remove === 'function'
  return {
    read: async (p) => {
      try {
        return await adapter.read(p)
      } catch {
        // 原子写中断时目标可能只剩 .bak：自动回 rename，避免整个回收站被判为空
        if (atomic) {
          try {
            const bak = `${p}.bak`
            if (await adapter.exists!(bak)) {
              await adapter.rename!(bak, p)
              return await adapter.read(p)
            }
          } catch (e) {
            swallow('services/recycleBinStore:recover-bak', e)
          }
        }
        return null
      }
    },
    write: async (p, data) => {
      // 2026-11-20 审计 H1：回收站是删除动作的唯一完整副本。
      // 旧实现裸 adapter.write，半途失败会让整份墓碑损坏 → 删除不可恢复。
      if (!atomic) {
        await adapter.write(p, data)
        return
      }
      const tmp = `${p}.tmp`
      const bak = `${p}.bak`
      await adapter.write(tmp, data)
      if (await adapter.exists!(bak)) await adapter.remove!(bak)
      if (await adapter.exists!(p)) await adapter.rename!(p, bak)
      try {
        await adapter.rename!(tmp, p)
      } catch (e) {
        // rename 失败也要把旧副本放回去，不能让目标消失
        if (await adapter.exists!(bak)) await adapter.rename!(bak, p)
        throw e
      }
    },
  }
}

export async function loadRecycleItems(app: App, path: string): Promise<RecycleItem[]> {
  return (await loadRecycleBin(adapterFs(app), path)).items
}

/**
 * 记录一次删除（由 BlockService.deleteBlock 调用）。
 *
 * 返回本次写入触发的**淘汰统计**（v2026.11.03，P2）：
 * 回收站有三重上限（500 条 / 2MB / 30 天），以前淘汰是**静默**的 ——
 * 用户以为还能恢复，其实已经被丢了。现在把统计带回调用方，明确告知。
 */
export async function recordDeletion(app: App, path: string, item: RecycleItem): Promise<EvictResult> {
  const { evicted } = await appendRecycleItems(adapterFs(app), path, [item], DEFAULT_RECYCLE_LIMITS)
  return evicted
}

export interface RestoreResult {
  ok: boolean
  mode?: 'in-place' | 'append'
  reason?: string
}

/**
 * 恢复一条记录：原位插回（行号有效）或追加到文末（文件已变动）。
 * 返回 mode 让 UI 如实告诉用户"回到了原位"还是"补在末尾"。
 */
export async function restoreFromRecycleBin(app: App, path: string, id: string): Promise<RestoreResult> {
  const fs = adapterFs(app)
  const data = await loadRecycleBin(fs, path)
  const item = data.items.find((it) => it.id === id)
  if (!item) return { ok: false, reason: '这条记录已经不在回收站里了' }

  const target = app.vault.getAbstractFileByPath(item.filePath)
  if (!(target instanceof TFile)) {
    return { ok: false, reason: `原文件已不存在：${item.filePath || '(空路径)'}` }
  }

  // 没有原始行文本时退化为用正文重建 —— 能救回来，但会丢格式，必须让调用方知道
  const raw = item.rawText ?? item.content
  if (!raw.trim()) return { ok: false, reason: '记录里没有内容，无法恢复' }

  let mode: 'in-place' | 'append' = 'append'
  await withFileWriteLock(target.path, async () => {
    await app.vault.process(target, (text: string) => {
      const plan = planRestore(text.split('\n'), item.lineNumber, raw)
      mode = plan.mode
      return plan.lines.join('\n')
    })
  })

  // 写回成功才移除记录：失败时保持原样，用户还能重试
  const rest = data.items.filter((it) => it.id !== id)
  await saveRecycleBin(fs, path, { ...data, items: rest })
  return { ok: true, mode }
}

/** 彻底删除（不可恢复）：只从回收站移除，不动正文（正文在删除时就已拿掉） */
export async function purgeFromRecycleBin(app: App, path: string, ids: string[]): Promise<number> {
  const fs = adapterFs(app)
  const data = await loadRecycleBin(fs, path)
  const drop = new Set(ids)
  const kept = data.items.filter((it) => !drop.has(it.id))
  const removed = data.items.length - kept.length
  if (removed > 0) await saveRecycleBin(fs, path, { ...data, items: kept })
  return removed
}

/** 清空回收站 */
export async function clearRecycleBin(app: App, path: string): Promise<number> {
  const fs = adapterFs(app)
  const data = await loadRecycleBin(fs, path)
  await saveRecycleBin(fs, path, { ...data, items: [] })
  return data.items.length
}
