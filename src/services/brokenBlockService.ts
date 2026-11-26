import { App, TFile } from 'obsidian'
import { findCalloutRangeInFile } from './scanService'
import { withFileWriteLock } from '../core/fileLock'
import { parseCalloutToBlock } from '../utils/helpers'

/**
 * 破损高亮块的删除（v2026.11.03 加固）。
 *
 * ## 为什么不能直接用「扫描时的行号」
 *
 * 旧实现（DataMaintenanceModal.deleteBroken）拿 `BrokenBlock.startLine/endLine`
 * 直接 `lines.splice(startLine, n)` 把那段正文切掉。那两个行号是**扫描那一刻**的行号：
 * 用户在别的 App / Obsidian 里改过同一篇之后，行号早就漂了 →
 * **静默删掉与该块无关的正文**，而且这段正文不在 Obsidian 回收站里，找不回来。
 *
 * ## 本实现的四道闸（与 BlockService.updateBlockInFile 的 H4 双校验同一套思路）
 *
 * 1. **锁内按锚点重新定位**：`^hl-xxx` 是块的唯一身份，不随前文增删行漂移。
 *    全程走 `withFileWriteLock`，与插件内其它写入串行，避免自己和自己打架。
 * 2. **边界复核**：定位区间的首行必须是 `> [!highlight…]`，末行必须是本块的锚点行。
 *    任何一项不符 → 中止（宁可不删，也不能删错块）。
 * 3. **内容复核**：该块**现在仍然是破损的**（正文去空白后为空或 ≤2 字）才允许删。
 *    用户若已把内容补上，它就不是破损块了，不该被删。
 * 4. **写入时再定位一次**：`vault.process` 自己会读一遍内容，以它读到的为准重算区间，
 *    并做越界检查。
 *
 * 任何一道闸不过 → 返回失败原因并**中止**，绝不"删了再说"。
 */

/** 删除失败的原因（供 UI 决定提示文案）。 */
export type BrokenDeleteReason =
  | 'no-id'        // 破损块没有锚点 id → 无法安全定位
  | 'not-found'    // 文件不存在
  | 'stale'        // 锚点已不在源文件中（被外部删除/改写）→ 行号漂移，绝不按旧行号删
  | 'anchor'       // 定位区间的首尾行不符合「callout 头 + 本块锚点」→ 定位不可信
  | 'parse'        // 无法解析该块 → 不敢动
  | 'fixed'        // 该块内容已被补全，不再是破损块
  | 'error'        // 其它异常（读盘/写盘失败）

export interface BrokenDeleteResult {
  ok: boolean
  reason?: BrokenDeleteReason
  /** 面向用户的中文提示（已含"未删除任何内容"的语义）。 */
  message?: string
}

/** 删除所需的最小字段（与 core/storage 的 BrokenBlock 兼容，避免循环依赖）。 */
export interface BrokenBlockLike {
  filePath: string
  fileName?: string
  blockId: string
  /** 仅用于日志/提示，不参与定位。 */
  startLine?: number
  endLine?: number
  reason?: 'empty' | 'short'
}

const HL_START = /^>\s*(?:>\s*)*\[!highlight/

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 安全删除一个破损高亮块。
 *
 * @param app Obsidian App
 * @param block 破损块信息（必须有 blockId —— 没有 id 无法定位，一律拒绝）
 */
export async function deleteBrokenBlockByAnchor(
  app: App,
  block: BrokenBlockLike
): Promise<BrokenDeleteResult> {
  const id = (block.blockId || '').replace(/^\^/, '')
  if (!id) {
    return {
      ok: false,
      reason: 'no-id',
      message: '⚠️ 该破损块缺少锚点 id，无法安全定位，已中止（未删除任何内容）',
    }
  }

  const file = app.vault.getAbstractFileByPath(block.filePath)
  if (!(file instanceof TFile)) {
    return { ok: false, reason: 'not-found', message: '文件不存在，未做任何修改' }
  }

  try {
    await withFileWriteLock(file.path, async () => {
      // 闸 1：锁内以**最新内容**按锚点重新定位（绝不用扫描时的陈旧行号）
      const latest = await app.vault.read(file)
      const lines = latest.split('\n')
      const range = findCalloutRangeInFile(lines, id)
      if (range.calloutStart < 0 || range.calloutEnd < 0) {
        throw { __reason: 'stale' as const }
      }

      // 闸 2：边界复核 —— 首行必须是 highlight callout，末行必须是本块锚点
      const startLine = (lines[range.calloutStart] || '').trim()
      const endLine = (lines[range.calloutEnd] || '').trim()
      const strictCallout = HL_START.test(startLine)
      const strictAnchor = new RegExp(`^(?:>\\s*)*\\^${escapeRe(id)}\\s*$`).test(endLine)
      if (!strictCallout || !strictAnchor) {
        throw { __reason: 'anchor' as const }
      }

      // 闸 3：内容复核 —— 现在仍然是破损的才允许删
      const calloutText = lines.slice(range.calloutStart, range.calloutEnd + 1).join('\n')
      const parsed = parseCalloutToBlock(calloutText, block.filePath, range.calloutStart)
      if (!parsed) {
        throw { __reason: 'parse' as const }
      }
      // 兜底：解析出来的块 id 必须就是我们要删的那个
      if (parsed.id && parsed.id !== id) {
        throw { __reason: 'anchor' as const }
      }
      const text = (parsed.content || '').replace(/\s/g, '')
      if (text.length > 2) {
        throw { __reason: 'fixed' as const }
      }

      // 闸 4：写入时再定位一次（vault.process 自己会读内容，以它读到的为准）
      await app.vault.process(file, (data: string) => {
        const ls = data.split('\n')
        const cur = findCalloutRangeInFile(ls, id)
        const start = cur.calloutStart >= 0 ? cur.calloutStart : range.calloutStart
        const end = cur.calloutEnd >= 0 ? cur.calloutEnd : range.calloutEnd
        if (start < 0 || end < start || end >= ls.length) {
          throw { __reason: 'stale' as const }
        }
        ls.splice(start, end - start + 1)
        return ls.join('\n')
      })
    })
    return { ok: true }
  } catch (e) {
    const reason = (e as { __reason?: BrokenDeleteReason })?.__reason
    switch (reason) {
      case 'stale':
        console.warn('[brokenBlockService] 源文件已被外部改动，锚点定位不到，已中止删除（未删除任何内容）')
        return {
          ok: false,
          reason: 'stale',
          message: '⚠️ 源文件已被改动，锚点定位不到，已中止删除（未损坏源文件）',
        }
      case 'anchor':
        console.error('[brokenBlockService] 锚点回读校验失败，已中止删除')
        return {
          ok: false,
          reason: 'anchor',
          message: '⚠️ 锚点校验未通过，已中止删除（未损坏源文件）',
        }
      case 'parse':
        return {
          ok: false,
          reason: 'parse',
          message: '⚠️ 无法解析该块，已中止删除（未损坏源文件）',
        }
      case 'fixed':
        return {
          ok: false,
          reason: 'fixed',
          message: 'ℹ️ 该块内容已被补全，不再是破损块，已中止删除',
        }
      default:
        console.error('[brokenBlockService] 删除破损块失败', e)
        return { ok: false, reason: 'error', message: '删除失败' }
    }
  }
}
