import { App } from 'obsidian'
import { HighlightBlock } from '../types'
import { scanFileForBlocks } from '../core/storage'

const RECENT_DAYS = 30
const FAST_SCAN_LIMIT = 50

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
