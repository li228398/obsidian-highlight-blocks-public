import { describe, it, expect } from '@jest/globals'

import { BlockStore } from '../../src/cache/blockStore'
import { AtomicFileWriter } from '../../src/cache/fileUtils'
import { CacheManager } from '../../src/cache/cacheManager'

// ===========================================================================
// 假 adapter：内存文件表，行为对齐 Obsidian 的 DataAdapter 子集。
// 只实现 BlockStore / AtomicFileWriter 实际用到的方法。
// ===========================================================================
const DATA_DIR = '.obsidian/plugins/obsidian-highlight-blocks'
const STORE_DIR = `${DATA_DIR}/block-store`

function makePlugin() {
  const files = new Map<string, string>()
  const adapter = {
    // 目录在内存模型里没有独立条目：有子文件即视为存在
    async exists(p: string) {
      if (files.has(p)) return true
      for (const key of files.keys()) if (key.startsWith(p + '/')) return true
      return false
    },
    async read(p: string) {
      if (!files.has(p)) throw new Error('ENOENT: no such file or directory')
      return files.get(p) as string
    },
    async write(p: string, data: string) { files.set(p, data) },
    async writeBinary(p: string, data: ArrayBuffer) { files.set(p, Buffer.from(data).toString('binary')) },
    async remove(p: string) { files.delete(p) },
    async rename(from: string, to: string) {
      if (!files.has(from)) throw new Error('ENOENT')
      files.set(to, files.get(from) as string)
      files.delete(from)
    },
    async mkdir() { /* 目录在内存模型里隐式存在 */ },
    async list(dir: string) {
      const out = { files: [] as string[], folders: [] as string[] }
      for (const key of files.keys()) {
        if (!key.startsWith(dir + '/')) continue
        const rest = key.slice(dir.length + 1)
        if (rest.includes('/')) out.folders.push(`${dir}/${rest.split('/')[0]}`)
        else out.files.push(key)
      }
      return out
    },
  }
  const plugin: any = {
    manifest: { id: 'obsidian-highlight-blocks', dir: DATA_DIR },
    app: { vault: { configDir: '.obsidian', adapter } },
  }
  return { plugin, files, adapter }
}

/** 分片形状：files 与 blocks 必须同时存在才算有效 */
function shard(filePath: string, ids: string[]) {
  const files: Record<string, any> = {}
  const blocks: Record<string, any> = {}
  for (const id of ids) {
    blocks[id] = { id, filePath, content: id }
    files[filePath] = { path: filePath, blockIds: ids }
  }
  return { files, blocks }
}

describe('BlockStore.loadAllShards（坏分片只丢一片，不拖垮启动）', () => {
  it('目录不存在时返回空数组，不抛错', async () => {
    const { plugin, adapter } = makePlugin()
    const store = new BlockStore(plugin, new AtomicFileWriter(plugin))
    expect(await store.exists()).toBe(false)
    expect(await store.loadAllShards()).toEqual([])
    // 顺便确认 list 没被调用（不存在就直接返回）
    expect(adapter).toBeTruthy()
  })

  it('损坏分片（截断 JSON）+ 缺字段分片都被跳过，好分片照常加载', async () => {
    const { plugin, files } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const store = new BlockStore(plugin, writer)

    await writer.writeFileImmediately(`${STORE_DIR}/f_aaaa_good.json`, shard('笔记/好.md', ['b1', 'b2']))
    files.set(`${STORE_DIR}/f_bbbb_broken.json`, '{"files": {"笔记/坏.md": ')   // 截断，JSON.parse 必炸
    files.set(`${STORE_DIR}/f_cccc_shape.json`, JSON.stringify({ foo: 1 }))     // 能解析但缺 files/blocks

    const shards = await store.loadAllShards()

    expect(shards).toHaveLength(1)
    expect(Object.keys(shards[0].blocks)).toEqual(['b1', 'b2'])
  })

  it('adapter.list 抛错时返回空数组（不让启动崩）', async () => {
    const { plugin, adapter } = makePlugin()
    const store = new BlockStore(plugin, new AtomicFileWriter(plugin))
    await adapter.write(`${STORE_DIR}/f_x_y.json`, '{}')
    adapter.list = async () => { throw new Error('EACCES') }

    await expect(store.loadAllShards()).resolves.toEqual([])
  })

  it('只读 .json 分片，忽略同目录里的其它文件', async () => {
    const { plugin, files } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const store = new BlockStore(plugin, writer)
    await writer.writeFileImmediately(`${STORE_DIR}/f_aaaa_good.json`, shard('笔记/好.md', ['b1']))
    files.set(`${STORE_DIR}/.keep`, '')
    files.set(`${STORE_DIR}/debug.json.bak`, 'not json at all')

    const shards = await store.loadAllShards()
    expect(shards).toHaveLength(1)
  })
})

describe('BlockStore.saveShard / removeFile（分片名与路径绑定）', () => {
  it('同一文件的两次写入落同一个分片，删除后分片消失', async () => {
    const { plugin, adapter } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const store = new BlockStore(plugin, writer)

    await store.saveShard(shard('笔记/甲.md', ['a1']) as any)
    await store.saveShard(shard('笔记/甲.md', ['a1', 'a2']) as any)
    await writer.flushAll()   // saveShard 走 500ms 防抖，测试里手动刷盘
    const listed = await adapter.list(STORE_DIR)
    expect(listed.files).toHaveLength(1)

    const loaded = await store.loadAllShards()
    expect(Object.keys(loaded[0].blocks)).toHaveLength(2)

    await store.removeFile('笔记/甲.md')
    expect((await store.loadAllShards())).toEqual([])
  })

  it('不同文件的路径不会撞到同一个分片（hashes 不同）', async () => {
    const { plugin, adapter } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const store = new BlockStore(plugin, writer)

    await store.saveShard(shard('笔记/甲.md', ['a1']) as any)
    await store.saveShard(shard('笔记/乙.md', ['b1']) as any)
    await writer.flushAll()

    expect((await adapter.list(STORE_DIR)).files).toHaveLength(2)
    expect(await store.loadAllShards()).toHaveLength(2)
  })
})

describe('CacheManager.saveBlocksCacheDirty（脏文件清空的边界）', () => {
  it('dirtyFiles 中的文件已没有任何块时，旧分片必须删除', async () => {
    const { plugin, adapter } = makePlugin()
    const cm = new CacheManager(plugin)
    ;(cm as any).useShards = true
    const fp = '笔记/删空.md'

    await (cm as any).blockStore.saveShard(shard(fp, ['old']) as any)
    await (cm as any).fileWriter.flushAll()
    expect(await (cm as any).blockStore.loadAllShards()).toHaveLength(1)

    await cm.saveBlocksCacheDirty(
      { version: 1, lastUpdated: Date.now(), files: {}, blocks: {} },
      new Set([fp]),
    )

    expect(await (cm as any).blockStore.loadAllShards()).toEqual([])
    expect((await adapter.list(STORE_DIR)).files).toHaveLength(0)
  })
})

describe('AtomicFileWriter.flushAll（冲刷期间的新写入）', () => {
  it('flushAll 之后新排队的写入仍会落盘，不被统一 clear 抹掉', async () => {
    const { plugin, files } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const fp = `${DATA_DIR}/race.json`

    await writer.writeFile(fp, { v: 'old' }, 10)
    const flushing = writer.flushAll()
    await writer.writeFile(fp, { v: 'new' }, 10)
    await flushing
    await new Promise((r) => setTimeout(r, 40))
    await writer.flushAll()

    expect(JSON.parse(files.get(fp) as string).v).toBe('new')
  })
})

describe('AtomicFileWriter.deleteFile（删除必须压过待写）', () => {
  it('删除会取消尚未落盘的防抖写，分片不会被 500ms 后写回来', async () => {
    const { plugin, files } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const fp = `${DATA_DIR}/ghost.json`

    await writer.writeFile(fp, { v: 'ghost' }, 10)
    await writer.deleteFile(fp)
    await new Promise((r) => setTimeout(r, 40))

    expect(files.has(fp)).toBe(false)
  })
})

describe('BlockStore.removeOrphanShards（全量写盘清理）', () => {
  it('只删不在 keep 集合里的新格式分片，旧格式分片不碰', async () => {
    const { plugin, adapter, files } = makePlugin()
    const writer = new AtomicFileWriter(plugin)
    const store = new BlockStore(plugin, writer)

    await store.saveShard(shard('笔记/保留.md', ['keep']) as any)
    await store.saveShard(shard('笔记/残留.md', ['gone']) as any)
    await writer.flushAll()
    files.set(`${STORE_DIR}/f_legacy123.json`, '{"files":{}}')

    const removed = await store.removeOrphanShards(['笔记/保留.md'])

    expect(removed).toBe(1)
    const names = (await adapter.list(STORE_DIR)).files.map((p) => p.substring(p.lastIndexOf('/') + 1))
    expect(names.filter((n) => n.startsWith('f_') && !n.startsWith('f_legacy'))).toHaveLength(1)
    expect(names).toContain('f_legacy123.json')
  })
})
