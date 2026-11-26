import { App, TFile } from 'obsidian'
import { HighlightBlock } from '../types'
import { scanFileForBlocks } from '../core/storage'
import { perfNow, markPerf } from '../utils/perf'
import { HL_START, calloutDepth } from '../core/anchorGuard'

const RECENT_DAYS = 30
const FAST_SCAN_LIMIT = 50

/**
 * 在文件正文（按行数组）里按「块锚点 ^hl-<id>」定位高亮块的 callout 区段。
 * 不依赖 block.lineNumber，也不依赖旧格式 [id::] 元数据。
 * 返回 { calloutStart, calloutEnd }：calloutStart 为 `> [!highlight` 起始行（支持任意嵌套层级），
 * calloutEnd 为锚点行 `^hl-<id>`（块的最后一行的索引）。找不到返回 {-1,-1}。
 *
 * 纯函数、零副作用，便于单元测试（见 build-config/test/scanService.test.ts）。
 */
export function findCalloutRangeInFile(
  lines: string[],
  blockId: string
): { calloutStart: number; calloutEnd: number } {
  const NOT_FOUND = { calloutStart: -1, calloutEnd: -1 }
  if (!Array.isArray(lines) || lines.length === 0) return NOT_FOUND

  // 归一化：去掉前导 ^（调用方可能传 `^hl-xxx` 或 `hl-xxx`）
  const id = (blockId || '').replace(/^\^/, '')

  // 1) 先按锚点行 `^hl-<id>`（可能带前导空白 / 前导 `>`）定位
  //
  // ⚠️ 严格匹配（BUG 修复）：原实现用 `t.endsWith('^'+id)`，会把**别的笔记里引用该块的正文行**
  // 也判成锚点，例如 `参见 ^hl-abc` 或 `![[笔记#^hl-abc]]`。
  // 后果极严重：findBlockFileAnywhere 按 getMarkdownFiles() 顺序返回首个命中文件 → 命中「引用方」文件，
  // 随后向上回溯 callout 合成伪造 range，上层 unwrapCallout 会**删/改错误文件的正文**。
  // 因此必须要求：该行去掉空白与 callout 前缀 `>` 之后，整行**就是**锚点。
  let anchorLine = -1
  const strictAnchor = new RegExp(`^(?:>\\s*)*\\^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
  for (let i = 0; i < lines.length; i++) {
    const t = (lines[i] || '').trim()
    if (strictAnchor.test(t)) {
      anchorLine = i
      break
    }
  }

  // 1b) 宽松兜底：历史数据里锚点可能写在 callout 内容行行尾（如 `> 正文内容 ^hl-abc`）。
  // 仅当行首为 `>`（即确实位于 callout 内）才认，避免再次误命中引用方的正文行。
  if (anchorLine < 0) {
    for (let i = 0; i < lines.length; i++) {
      const t = (lines[i] || '').trim()
      if (t.startsWith('>') && t.endsWith(`^${id}`)) {
        anchorLine = i
        break
      }
    }
  }

  // 2) 兜底：旧格式 `id:: hl-<id>` 元数据（兼容历史数据）
  if (anchorLine < 0) {
    for (let i = 0; i < lines.length; i++) {
      if ((lines[i] || '').includes(`id:: ${id}`)) {
        anchorLine = i
        break
      }
    }
  }

  if (anchorLine < 0) return NOT_FOUND

  // RH4（2026-11-20）：向上回溯最近的**同层** callout 起始行。
  // 跳过更深的 `[!highlight`（那是嵌套子块），遇到更浅的说明锚点不在 callout 内。
  const anchorDepth = calloutDepth(lines[anchorLine] || '')
  let calloutStart = -1
  for (let i = anchorLine; i >= 0; i--) {
    const t = (lines[i] || '').trim()
    if (!HL_START.test(t)) continue
    // 历史宽松格式（锚点行没有 > 前缀）：无法判断深度，回退为"最近一个 callout"
    if (anchorDepth > 0) {
      const d = calloutDepth(lines[i] || '')
      if (d > anchorDepth) continue
      if (d < anchorDepth) break
    }
    calloutStart = i
    break
  }
  if (calloutStart < 0) return NOT_FOUND

  return { calloutStart, calloutEnd: anchorLine }
}

/**
 * 全库搜索含 ^<id> 锚点的文件，兜底定位被移动/重命名的高亮块（极少触发，仅用于 filePath 滞后场景）。
 * 纯函数（仅依赖传入 app 的 vault 读取），便于测试。
 */
export async function findBlockFileAnywhere(
  app: App,
  blockId: string
): Promise<{ file: TFile; range: { calloutStart: number; calloutEnd: number } } | null> {
  // 计时点：这里是 O(文件数) 的全库兜底读盘，幽灵块多时会成为灾难级瓶颈
  const t0 = perfNow()
  let scanned = 0
  try {
    const id = (blockId || '').replace(/^\^/, '')
    const files = app.vault.getMarkdownFiles()
    for (const file of files) {
      scanned++
      let content = ''
      try {
        content = await app.vault.read(file)
      } catch {
        continue
      }
      const lines = content.split('\n')
      const range = findCalloutRangeInFile(lines, id)
      if (range.calloutStart !== -1) {
        return { file, range }
      }
    }
    return null
  } finally {
    markPerf('定位·全库兜底搜索', perfNow() - t0, `读了 ${scanned} 个文件`)
  }
}

export class ScanService {
  private isScanning = false
  private abortController = new AbortController()
  private lastFullScanTime = 0
  private fullScanInterval = 60 * 60 * 1000

  shouldDoFullScan(): boolean {
    return Date.now() - this.lastFullScanTime >= this.fullScanInterval
  }

  setFullScanTime(time: number = Date.now()) {
    this.lastFullScanTime = time
  }

  abort(): void {
    this.abortController.abort()
    this.isScanning = false
  }

  isRunning(): boolean {
    return this.isScanning
  }

  async fastScanRecentFiles(
    app: App,
    existingData?: Record<string, Partial<HighlightBlock>>
  ): Promise<HighlightBlock[]> {
    if (!this.abortController) {
      this.abortController = new AbortController()
    }

    const files = app.vault.getMarkdownFiles()
    const recentCutoff = Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000

    const recentFiles = files
      .filter(file => file.stat.mtime > recentCutoff)
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, FAST_SCAN_LIMIT)

    const blocks: HighlightBlock[] = []

    for (const file of recentFiles) {
      if (this.abortController.signal.aborted) {
        break
      }
      const fileBlocks = await scanFileForBlocks(app, file, existingData)
      blocks.push(...fileBlocks)
    }

    return blocks
  }
}

let scanServiceInstance: ScanService | null = null

export function getScanService(): ScanService {
  if (!scanServiceInstance) {
    scanServiceInstance = new ScanService()
  }
  return scanServiceInstance
}
