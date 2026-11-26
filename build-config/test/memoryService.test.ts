/**
 * 回归测试：MemoryService.loadDecades 读取链路。
 *
 * 历史 bug：用 adapter.list() 返回的「完整相对路径」（如 data/memory-logs/2026-08-30.json）
 * 直接匹配 basename 正则 ^\d{4}-\d{2}-\d{2}\.json$，且 read 时又拼一次目录 → 永远读不到 →
 * 时光档案 / 成长轨迹「日记」tab 恒空。本测试用完整路径写盘并断言能读回。
 */
import { MemoryService, initMemoryService, getMemoryService } from '../../src/services/memoryService'
import { MemoryLogEntry } from '../../src/core/memoryLog'

function makeAdapter(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial))
  return {
    files,
    async exists(p: string) {
      if (files.has(p)) return true
      const prefix = p.endsWith('/') ? p : p + '/'
      for (const k of files.keys()) if (k.startsWith(prefix)) return true
      return false
    },
    async mkdir(_p: string) {
      /* no-op：内存实现中目录隐式存在 */
    },
    async write(p: string, c: string) {
      files.set(p, c)
    },
    // 模拟 Obsidian adapter.list：返回含目录的完整相对路径（非 basename）
    async list(dir: string) {
      const prefix = dir.endsWith('/') ? dir : dir + '/'
      const out: string[] = []
      for (const k of files.keys()) {
        const rest = k.slice(prefix.length)
        if (k.startsWith(prefix) && rest.length > 0 && !rest.includes('/')) out.push(k)
      }
      return { files: out, folders: [] }
    },
    async read(p: string) {
      const v = files.get(p)
      if (v === undefined) {
        const e: any = new Error('ENOENT: ' + p)
        e.code = 'ENOENT'
        throw e
      }
      return v
    },
    async remove(p: string) {
      files.delete(p)
    },
  }
}

const BASE = 'pluginDir'

function dayFile(day: string, entries: MemoryLogEntry[]): Record<string, string> {
  return { [`${BASE}/data/memory-logs/${day}.json`]: JSON.stringify(entries) }
}

describe('MemoryService.loadDecades', () => {
  it('读取 adapter.list 返回的完整相对路径（修复前因 basename 正则 + 双重拼路径而恒空）', async () => {
    const day = '2026-08-30'
    const entries: MemoryLogEntry[] = [
      { ts: Date.parse(`${day}T10:00:00`), kind: 'collect', blockId: 'b1', brief: '新建了《x》' },
      { ts: Date.parse(`${day}T12:00:00`), kind: 'favorite', blockId: 'b1', brief: '收藏了《x》' },
    ]
    const svc = new MemoryService({ vault: { adapter: makeAdapter(dayFile(day, entries)) } } as any, BASE)
    const decades = await svc.loadDecades()
    expect(decades.length).toBe(1)
    expect(decades[0].days[0].dateKey).toBe(day)
    expect(decades[0].days[0].entries.length).toBe(2)
  })

  it('跳过非日志文件与非法日期文件，只聚合有效日志', async () => {
    const day = '2026-08-31'
    const entries: MemoryLogEntry[] = [
      { ts: Date.parse(`${day}T10:00:00`), kind: 'roam', blockId: 'b2', brief: '漫游抽到《y》' },
    ]
    const adapter = makeAdapter({
      ...dayFile(day, entries),
      [`${BASE}/data/memory-logs/notes.txt`]: 'ignore me',
      [`${BASE}/data/memory-logs/2026-13-99.json`]: 'bad date file',
    })
    const svc = new MemoryService({ vault: { adapter } } as any, BASE)
    const decades = await svc.loadDecades()
    expect(decades.length).toBe(1)
    expect(decades[0].days[0].entries.length).toBe(1)
  })

  it('空目录返回 [] 而非抛错', async () => {
    const svc = new MemoryService({ vault: { adapter: makeAdapter() } } as any, BASE)
    expect(await svc.loadDecades()).toEqual([])
  })
})

describe('X-01 · initMemoryService 不依赖 Node 全局（移动端 Capacitor 无 process）', () => {
  it('globalThis.process 不存在时不抛 ReferenceError，仍能建出单例', () => {
    const g = globalThis as any
    const saved = g.process
    let err: any = null
    try {
      delete g.process
      initMemoryService(
        { vault: { adapter: { getBasePath: () => '/vault' } } } as any,
        '/vault/.obsidian/plugins/obsidian-highlight-blocks',
      )
    } catch (e) {
      err = e
    } finally {
      g.process = saved
    }
    expect(err).toBeNull()
    expect(getMemoryService()).not.toBeNull()
  })

  it('移动端 adapter 没有 getBasePath 时也照常初始化（相对路径直通）', () => {
    let err: any = null
    try {
      initMemoryService(
        { vault: { adapter: {} } } as any,
        '.obsidian/plugins/obsidian-highlight-blocks',
      )
    } catch (e) {
      err = e
    }
    expect(err).toBeNull()
    expect(getMemoryService()).not.toBeNull()
  })
})

describe('批次 05-S2 · 合并读取实现与历史兼容', () => {
  it('loadEntries 与 loadDecades 都保留，且按 ts 升序返回同一批事件', async () => {
    const day = '2026-09-01'
    const entries: MemoryLogEntry[] = [
      { ts: Date.parse(`${day}T12:00:00`), kind: 'review', brief: '复习' },
      { ts: Date.parse(`${day}T08:00:00`), kind: 'collect', brief: '采集' },
    ]
    const svc = new MemoryService({ vault: { adapter: makeAdapter(dayFile(day, entries)) } } as any, BASE)
    const raw = await svc.loadEntries()
    expect(raw.map((e) => e.kind)).toEqual(['collect', 'review'])
    const decades = await svc.loadDecades()
    expect(decades[0].days[0].entries.length).toBe(2)
  })

  it('近 180 天历史 dwell 事件仍能读出（白名单未删）', async () => {
    const day = '2026-09-02'
    const entries: MemoryLogEntry[] = [
      { ts: Date.parse(`${day}T09:00:00`), kind: 'dwell', brief: '在「记忆森林」停留 3 分' },
    ]
    const svc = new MemoryService({ vault: { adapter: makeAdapter(dayFile(day, entries)) } } as any, BASE)
    const raw = await svc.loadEntries()
    expect(raw.length).toBe(1)
    expect(raw[0].kind).toBe('dwell')
  })
})
