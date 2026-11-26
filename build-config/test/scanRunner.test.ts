/**
 * 增量扫描器（ScanService）回归。
 * 锁死：
 *   - 全量扫描节流 1 小时（>= 即超期）
 *   - 快扫只取「30 天内 + 按 mtime 倒序 + 前 50 个」，先过滤后截断
 *   - abort() 是粘性的：取消后同一实例再扫直接返回空
 *   - 中途取消：已扫到的块保留，剩余文件不再读
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals'

jest.mock('../../src/core/storage', () => ({
  scanFileForBlocks: jest.fn(),
}))

import { ScanService, getScanService } from '../../src/services/scanRunner'
import { scanFileForBlocks } from '../../src/core/storage'

const DAY = 86400_000
const mockedScan = scanFileForBlocks as unknown as jest.Mock

function mkFile(path: string, mtime: number) {
  return { path, stat: { mtime } } as any
}

function mkApp(files: any[]) {
  return { vault: { getMarkdownFiles: () => files } } as any
}

beforeEach(() => {
  mockedScan.mockReset()
  mockedScan.mockImplementation(async (_app: any, file: any) => [
    { id: 'blk-' + file.path, content: 'x', theme: '', tags: [], filePath: file.path, lineNumber: 1, createdAt: 0, updatedAt: 0 },
  ])
})

describe('全量扫描节流', () => {
  it('新实例首次必扫；写入当前时间后 1 小时内不再扫；超期恢复', () => {
    const svc = new ScanService()
    expect(svc.shouldDoFullScan()).toBe(true)

    svc.setFullScanTime(Date.now())
    expect(svc.shouldDoFullScan()).toBe(false)

    svc.setFullScanTime(Date.now() - 3600001)
    expect(svc.shouldDoFullScan()).toBe(true)

    // 恰好 1 小时也算超期（>=）
    svc.setFullScanTime(Date.now() - 3600000)
    expect(svc.shouldDoFullScan()).toBe(true)
  })

  it('isRunning 在扫描前后都为 false（当前实现没有翻转 isScanning）', async () => {
    const svc = new ScanService()
    expect(svc.isRunning()).toBe(false)
    await svc.fastScanRecentFiles(mkApp([mkFile('a.md', Date.now())]))
    expect(svc.isRunning()).toBe(false)
  })
})

describe('快扫文件选择', () => {
  it('超过 50 个时只扫最新的 50 个（先按 mtime 倒序，再截断）', async () => {
    const now = Date.now()
    const files = Array.from({ length: 60 }, (_, i) => mkFile(`f${i}.md`, now - i * 60000))
    const svc = new ScanService()
    const blocks = await svc.fastScanRecentFiles(mkApp(files))

    expect(blocks).toHaveLength(50)
    const scanned = mockedScan.mock.calls.map((c) => (c[1] as any).path)
    expect(scanned).toHaveLength(50)
    expect(scanned[0]).toBe('f0.md')
    expect(scanned).toContain('f49.md')
    expect(scanned).not.toContain('f50.md')
    expect(scanned).not.toContain('f59.md')
  })

  it('30 天外的文件一律不扫（即使总数不足 50）', async () => {
    const now = Date.now()
    const files = [
      mkFile('fresh.md', now - 1000),
      mkFile('edge.md', now - 30 * DAY + 60000),
      mkFile('stale.md', now - 30 * DAY - 60000),
    ]
    const svc = new ScanService()
    await svc.fastScanRecentFiles(mkApp(files))

    const scanned = mockedScan.mock.calls.map((c) => (c[1] as any).path)
    expect(scanned.sort()).toEqual(['edge.md', 'fresh.md'])
  })

  it('空库返回空数组，不调用读取', async () => {
    const svc = new ScanService()
    expect(await svc.fastScanRecentFiles(mkApp([]))).toEqual([])
    expect(mockedScan).not.toHaveBeenCalled()
  })
})

describe('取消语义', () => {
  it('abort() 是粘性的：同一实例再扫直接返回空且不读文件', async () => {
    const svc = new ScanService()
    svc.abort()
    const blocks = await svc.fastScanRecentFiles(mkApp([mkFile('a.md', Date.now())]))
    expect(blocks).toEqual([])
    expect(mockedScan).not.toHaveBeenCalled()
  })

  it('扫描途中取消：保留已扫到的块，后续文件不再读', async () => {
    const svc = new ScanService()
    mockedScan.mockReset()
    mockedScan.mockImplementationOnce(async (_app: any, file: any) => {
      svc.abort()
      return [{ id: 'blk-' + file.path, content: 'x' }]
    })
    const now = Date.now()
    const blocks = await svc.fastScanRecentFiles(
      mkApp([mkFile('a.md', now), mkFile('b.md', now - 1000), mkFile('c.md', now - 2000)]),
    )
    expect(blocks).toHaveLength(1)
    expect(mockedScan).toHaveBeenCalledTimes(1)
  })
})

describe('单例', () => {
  it('getScanService 返回同一实例（懒初始化）', () => {
    expect(getScanService()).toBe(getScanService())
  })
})
