/**
 * 富矿长文的"轻扫描" —— 只给朋友视图挑「从哪篇摘一段」，不做完整矿脉扫描。
 *
 * 为什么不用 `collectMiningCandidates`：那套要逐个读盘解析段落（几百个文件、几十 MB），
 * 朋友视图每次打开都跑一遍是纯浪费；这里只看文件大小与「有没有摘过块」，O(文件数) 且不读盘。
 *
 * 代价：字数是按 UTF-8 字节数 / 3 估的（中文约 3 字节一字），只能用来排序和过门槛，
 * 不对外当"精确字数"展示。
 */

import type { App } from 'obsidian'
import type { HighlightBlock } from '../../types'

const BYTES_PER_CHAR = 3
/** 与矿脉「富矿」同门槛（richVeins.longWords） */
const LONG_WORDS = 800

export interface LongFile {
  path: string
  name: string
  words: number
}

/** 零摘录的长文，按估计字数降序取前 N 篇 */
export function scanLongUntouched(app: App, blocks: HighlightBlock[], limit = 3): LongFile[] {
  try {
    const harvested = new Set(blocks.map(b => b.filePath))
    const out: LongFile[] = []
    for (const file of app.vault.getMarkdownFiles()) {
      if (harvested.has(file.path)) continue
      const words = Math.round((file.stat?.size ?? 0) / BYTES_PER_CHAR)
      if (words < LONG_WORDS) continue
      out.push({ path: file.path, name: file.basename, words })
    }
    out.sort((a, b) => b.words - a.words)
    return out.slice(0, limit)
  } catch {
    // 扫不出来就当没有富矿，不阻塞开场
    return []
  }
}
