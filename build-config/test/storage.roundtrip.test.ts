import {
  loadSettings,
  saveSettings,
  loadScanRecords,
  saveScanRecords,
  loadBlockData,
  saveBlockData
} from '../../src/core/storage'
import { FileScanRecord } from '../../src/types'

/** 内存版 DataIO：模拟 Obsidian Plugin 的 data.json 读写，便于 round-trip 测试 */
function mkIO() {
  let store: any = {}
  return {
    loadData: async () => store,
    saveData: async (d: any) => { store = d }
  }
}

describe('storage round-trip', () => {
  it('loadSettings returns saved settings (key fields preserved)', async () => {
    const io = mkIO()
    const settings = {
      showSidebar: false,
      viewMode: 'card' as const,
      themes: [{ name: '测试', color: '#123456' }],
      defaultTheme: '测试'
    }
    await saveSettings(io as any, settings as any)
    const loaded = await loadSettings(io as any)
    expect(loaded.showSidebar).toBe(false)
    expect(loaded.viewMode).toBe('card')
    expect(loaded.themes).toEqual([{ name: '测试', color: '#123456' }])
    expect(loaded.defaultTheme).toBe('测试')
  })

  it('loadSettings fills defaults for missing fields (normalize)', async () => {
    const io = mkIO()
    await saveSettings(io as any, { showSidebar: false } as any)
    const loaded = await loadSettings(io as any)
    // 默认值应补全，且 themes 不应为 undefined
    expect(Array.isArray(loaded.themes)).toBe(true)
    expect(typeof loaded.scanInterval).toBe('number')
  })

  it('loadScanRecords round-trips fresh records', async () => {
    const io = mkIO()
    const now = Date.now()
    const recs: Record<string, FileScanRecord> = {
      'a.md': { filePath: 'a.md', lastModified: now, scanTime: now, ctime: now },
      'b.md': { filePath: 'b.md', lastModified: now, scanTime: now, ctime: now }
    }
    await saveScanRecords(io as any, recs)
    const loaded = await loadScanRecords(io as any)
    expect(Object.keys(loaded).sort()).toEqual(['a.md', 'b.md'])
    expect(loaded['a.md'].filePath).toBe('a.md')
    expect(loaded['a.md'].scanTime).toBe(now)
  })

  it('loadScanRecords drops expired records (>90d)', async () => {
    const io = mkIO()
    const old = Date.now() - 1000 * 60 * 60 * 24 * 200
    const recs: Record<string, FileScanRecord> = {
      'old.md': { filePath: 'old.md', lastModified: old, scanTime: old, ctime: old }
    }
    await saveScanRecords(io as any, recs)
    const loaded = await loadScanRecords(io as any)
    expect(loaded['old.md']).toBeUndefined()
  })

  it('loadBlockData round-trips exactly', async () => {
    const io = mkIO()
    const data: Record<string, any> = {
      'hl-1': { content: 'hello', tags: ['x'], createdAt: 123 },
      'hl-2': { content: 'world', tags: [] }
    }
    await saveBlockData(io as any, data)
    const loaded = await loadBlockData(io as any)
    expect(loaded).toEqual(data)
  })
})
