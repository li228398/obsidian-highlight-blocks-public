/**
 * 矿脉本地小仓库单测（D2，2026-10-17）
 */

import {
  MAX_IGNORED,
  addIgnored,
  emptyIgnored,
  loadIgnored,
  saveIgnored,
  loadCache,
  saveCache,
  loadCollapsed,
  saveCollapsed,
} from '../../src/services/mining/mineStore'
import { emptyCache, loadMineCache, upsertFile } from '../../src/services/mining/mineCache'

function fakeApp(store: Record<string, string>) {
  return {
    vault: {
      configDir: '.obsidian',
      adapter: {
        exists: async (p: string) => Object.prototype.hasOwnProperty.call(store, p),
        read: async (p: string) => {
          if (!Object.prototype.hasOwnProperty.call(store, p)) throw new Error('not found')
          return store[p]
        },
        write: async (p: string, data: string) => { store[p] = data },
      },
    },
  } as any
}

const PLUGIN = 'obsidian-highlight-blocks'

describe('mine-ignored', () => {
  it('文件不存在 → 空列表', async () => {
    const app = fakeApp({})
    expect((await loadIgnored(app, PLUGIN)).items).toEqual([])
  })

  it('损坏 JSON → 空列表（不抛错）', async () => {
    const store: Record<string, string> = { '.obsidian/plugins/x/mine-ignored.json': '{oops' }
    expect((await loadIgnored(fakeApp(store), PLUGIN)).items).toEqual([])
  })

  it('写入后可读回，且同指纹去重', async () => {
    const store: Record<string, string> = {}
    const app = fakeApp(store)
    let data = emptyIgnored()
    data = addIgnored(data, { fingerprint: 'f1', filePath: 'a.md', skippedAt: 1 })
    data = addIgnored(data, { fingerprint: 'f1', filePath: 'a.md', skippedAt: 2 })
    await saveIgnored(app, PLUGIN, data)
    const back = await loadIgnored(app, PLUGIN)
    expect(back.items).toHaveLength(1)
    expect(back.items[0].skippedAt).toBe(2)
  })

  it('超出上限只保留最近 MAX_IGNORED 条', async () => {
    const store: Record<string, string> = {}
    const app = fakeApp(store)
    let data = emptyIgnored()
    for (let i = 0; i < MAX_IGNORED + 20; i++) {
      data = addIgnored(data, { fingerprint: `f${i}`, filePath: 'a.md', skippedAt: i })
    }
    await saveIgnored(app, PLUGIN, data)
    const back = await loadIgnored(app, PLUGIN)
    expect(back.items).toHaveLength(MAX_IGNORED)
    expect(back.items[0].fingerprint).toBe('f20')
  })

  it('区分「跳过」与「已摘」，旧数据无 kind 时按跳过归一', async () => {
    const store: Record<string, string> = {}
    const app = fakeApp(store)
    let data = emptyIgnored()
    data = addIgnored(data, { fingerprint: 'f1', filePath: 'a.md', skippedAt: 1, kind: 'skipped' })
    data = addIgnored(data, { fingerprint: 'f2', filePath: 'a.md', skippedAt: 2, kind: 'captured' })
    await saveIgnored(app, PLUGIN, data)

    const back = await loadIgnored(app, PLUGIN)
    expect(back.items.find(i => i.fingerprint === 'f1')?.kind).toBe('skipped')
    expect(back.items.find(i => i.fingerprint === 'f2')?.kind).toBe('captured')

    // 旧版文件（没有 kind 字段）读回来应归一为 skipped，不能undefined 漏判
    store['.obsidian/plugins/x/mine-ignored.json'] = JSON.stringify({
      version: 1,
      items: [{ fingerprint: 'old', filePath: 'a.md', skippedAt: 1 }],
    })
    const legacy = await loadIgnored(app, PLUGIN)
    expect(legacy.items[0].kind).toBe('skipped')
  })
})

describe('mine-cache', () => {
  it('损坏 JSON 退回空缓存', async () => {
    const store: Record<string, string> = { '.obsidian/plugins/x/mine-cache.json': 'nope' }
    const c = await loadCache(fakeApp(store), PLUGIN)
    expect(Object.keys(c.files)).toEqual([])
  })

  it('存取往返一致', async () => {
    const store: Record<string, string> = {}
    const app = fakeApp(store)
    const cache = emptyCache()
    cache.files['a.md'] = {
      mtime: 1, size: 2, blockCount: 0,
      paragraphs: [{ fingerprint: 'x', startLine: 1, endLine: 2, textLength: 1, similarity: 0 }],
    }
    await saveCache(app, PLUGIN, cache)
    const back = await loadCache(app, PLUGIN)
    expect(back.files['a.md'].paragraphs[0].fingerprint).toBe('x')
    expect(loadMineCache(JSON.stringify(back)).files['a.md'].mtime).toBe(1)
  })

  it('同一份缓存重复保存不重复写盘（脏检查：rev 未变就跳过）', async () => {
    const store: Record<string, string> = {}
    let writes = 0
    const app = fakeApp(store)
    const rawWrite = app.vault.adapter.write
    app.vault.adapter.write = async (p: string, d: string) => { writes++; return rawWrite(p, d) }

    const cache = emptyCache()
    await saveCache(app, PLUGIN, cache)          // rev=0，首次必写
    expect(writes).toBe(1)
    await saveCache(app, PLUGIN, cache)          // 什么都没变 → 跳过
    await saveCache(app, PLUGIN, cache)          // 再跳过
    expect(writes).toBe(1)

    upsertFile(cache, 'a.md', { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [] })
    await saveCache(app, PLUGIN, cache)          // rev 变了 → 写
    expect(writes).toBe(2)
  })
})

describe('折叠状态', () => {
  it('默认空；写入后可读回', async () => {
    const store: Record<string, string> = {}
    const app = fakeApp(store)
    expect(await loadCollapsed(app, PLUGIN)).toEqual([])
    await saveCollapsed(app, PLUGIN, ['a.md', 'b/c.md'])
    expect(await loadCollapsed(app, PLUGIN)).toEqual(['a.md', 'b/c.md'])
  })

  it('损坏 JSON 退回空（不抛错）', async () => {
    const store: Record<string, string> = { '.obsidian/plugins/x/mine-collapsed.json': 'nope' }
    expect(await loadCollapsed(fakeApp(store), PLUGIN)).toEqual([])
  })
})
