/**
 * 视图停留统计（dwell）回归。
 * 锁死防噪音铁律：
 *   - 最小有效停留 3s：抖动 / 打开即关不计
 *   - 只统计本插件视图：Markdown / 第三方视图不计
 *   - 空闲封顶默认 5min：挂机不虚增（有效结束时间 = min(now, 最后活动 + cap)）
 *   - 单会话 > 6h 整段丢弃（不是钳到 6h）
 *   - 心跳 15s、保留窗口 180 天；超期日文件被裁剪
 *
 * 手法：mock Date.now 手动推进时间（真实定时器不推进，避免等 15s），
 * 通过 workspace 桩手动触发 active-leaf-change 来制造「切视图」。
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals'
import {
  DwellService,
  MIN_DWELL_MS,
  MAX_SESSION_MS,
  MAX_DAY_VIEW_MS,
  HEARTBEAT_MS,
  DEFAULT_IDLE_CAP_MS,
  DEFAULT_RETENTION_DAYS,
} from '../../src/core/dwell'

const DAY_MS = 86400_000
const DATE_KEY = '2026-10-25'

function mkAdapter(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed))
  const dirs = new Set<string>()
  const adapter = {
    exists: async (p: string) =>
      files.has(p) || dirs.has(p) || [...files.keys()].some((k) => k.startsWith(p + '/')),
    read: async (p: string) => {
      if (!files.has(p)) throw new Error('ENOENT ' + p)
      return files.get(p)!
    },
    write: async (p: string, data: string) => {
      files.set(p, data)
    },
    mkdir: async (p: string) => {
      dirs.add(p)
    },
    list: async (p: string) => ({
      files: [...files.keys()].filter((k) => k.startsWith(p + '/')),
      folders: [],
    }),
    remove: async (p: string) => {
      files.delete(p)
    },
  }
  return { adapter, files }
}

interface Harness {
  svc: DwellService
  files: Map<string, string>
  setView: (v: string) => void
  emitLeafChange: () => void
  advance: (ms: number) => void
  activity: () => void
}

function mkHarness(opts: { view?: string; seed?: Record<string, string> } = {}): Harness {
  const { adapter, files } = mkAdapter(opts.seed)
  let view = opts.view ?? 'stats-view'
  const handlers: Record<string, Array<() => void>> = {}
  const workspace = {
    get activeLeaf() {
      return { view: { getViewType: () => view } }
    },
    on: (name: string, cb: () => void) => {
      ;(handlers[name] ||= []).push(cb)
    },
    off: (name: string, cb: () => void) => {
      handlers[name] = (handlers[name] || []).filter((f) => f !== cb)
    },
  }
  const svc = new DwellService({ workspace, vault: { adapter } } as any, 'plugins/hl')
  return {
    svc,
    files,
    setView: (v: string) => {
      view = v
    },
    emitLeafChange: () => (handlers['active-leaf-change'] || []).forEach((f) => f()),
    advance: (ms: number) => {
      clock.now += ms
    },
    activity: () => {
      document.dispatchEvent(new Event('keydown'))
    },
  }
}

const clock = { now: 0 }
let nowSpy: any

beforeEach(() => {
  clock.now = new Date('2026-10-25T10:00:00').getTime()
  nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock.now)
})

afterEach(() => {
  nowSpy.mockRestore()
})

/** 等异步 flush 落盘（不依赖被 mock 的 Date.now） */
async function waitFor(fn: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = performance.now()
  while (!fn()) {
    if (performance.now() - start > timeoutMs) throw new Error('waitFor 超时')
    await new Promise((r) => setTimeout(r, 5))
  }
}

async function totalsOf(h: Harness, dateKey = DATE_KEY): Promise<Record<string, number>> {
  return h.svc.getDayTotals(dateKey)
}

describe('常量口径', () => {
  it('最小停留 3s / 单会话与单日上限 6h / 心跳 15s / 空闲封顶 5min / 保留 180 天', () => {
    expect(MIN_DWELL_MS).toBe(3000)
    expect(MAX_SESSION_MS).toBe(6 * 60 * 60 * 1000)
    expect(MAX_DAY_VIEW_MS).toBe(MAX_SESSION_MS)
    expect(HEARTBEAT_MS).toBe(15000)
    expect(DEFAULT_IDLE_CAP_MS).toBe(5 * 60 * 1000)
    expect(DEFAULT_RETENTION_DAYS).toBe(180)
    // 关系不变量：最小停留 < 心跳 < 空闲封顶 < 单会话上限
    expect(MIN_DWELL_MS).toBeLessThan(HEARTBEAT_MS)
    expect(HEARTBEAT_MS).toBeLessThan(DEFAULT_IDLE_CAP_MS)
    expect(DEFAULT_IDLE_CAP_MS).toBeLessThan(MAX_SESSION_MS)
  })
})

describe('会话结算', () => {
  it('停留 5s 后切走 → 记 5s，并通知 onSession', async () => {
    const h = mkHarness()
    const seen: Array<[string, number]> = []
    h.svc.setOnSession((vt, secs) => seen.push([vt, secs]))
    h.svc.start()

    h.advance(5000)
    h.setView('markdown')
    h.emitLeafChange()

    expect(seen).toEqual([['stats-view', 5]])
    h.svc.stop()
    await waitFor(() => h.files.size > 0)
    expect(await totalsOf(h)).toEqual({ 'stats-view': 5 })
  })

  it('不足 3s 视为抖动：不计秒、不触发 onSession', async () => {
    const h = mkHarness()
    const seen: Array<[string, number]> = []
    h.svc.setOnSession((vt, secs) => seen.push([vt, secs]))
    h.svc.start()

    h.advance(2000)
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()
    await new Promise((r) => setTimeout(r, 20))

    expect(seen).toEqual([])
    expect(await totalsOf(h)).toEqual({})
  })

  it('非本插件视图（markdown / 第三方）不计时', async () => {
    const h = mkHarness({ view: 'markdown' })
    h.svc.start()
    h.advance(30000)
    h.svc.stop()
    await new Promise((r) => setTimeout(r, 20))

    expect(await totalsOf(h)).toEqual({})
  })

  it('同一视图内切换 leaf 继续累计（不重建会话），换视图才结算', async () => {
    const h = mkHarness()
    h.svc.start()
    h.advance(5000)
    h.emitLeafChange() // 仍是 stats-view
    h.advance(5000)
    h.setView('browse-view')
    h.emitLeafChange()
    h.advance(4000)
    h.svc.stop()
    await waitFor(() => h.files.size > 0)

    expect(await totalsOf(h)).toEqual({ 'stats-view': 10, 'browse-view': 4 })
  })
})

describe('防挂机与异常钳制', () => {
  it('空闲 10 分钟才切走 → 只记满封顶 5 分钟（1000-300=300s 封顶）', async () => {
    const h = mkHarness()
    h.svc.start()
    h.advance(10 * 60 * 1000)
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()
    await waitFor(() => h.files.size > 0)

    expect(await totalsOf(h)).toEqual({ 'stats-view': 300 })
  })

  it('有持续输入时按真实时长累计（不被空闲封顶误伤）', async () => {
    const h = mkHarness()
    h.svc.start()
    // 每分钟一次输入，连做 8 分钟 → 超出 5min 封顶但仍应记 8min
    for (let i = 0; i < 8; i++) {
      h.advance(60000)
      h.activity()
    }
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()
    await waitFor(() => h.files.size > 0)

    expect(await totalsOf(h)).toEqual({ 'stats-view': 480 })
  })

  it('单会话超过 6h 整段丢弃（不是钳到 6h）', async () => {
    const h = mkHarness()
    h.svc.start()
    for (let i = 0; i < 4; i++) {
      h.advance(2 * 60 * 60 * 1000)
      h.activity()
    }
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()
    await new Promise((r) => setTimeout(r, 20))

    expect(await totalsOf(h)).toEqual({})
  })
})

describe('保留窗口', () => {
  it('超期（>180 天）的日文件在落盘后被裁剪，近期文件保留', async () => {
    const oldKey = 'plugins/hl/data/view-dwell/2020-01-01.json'
    const keepKey = 'plugins/hl/data/view-dwell/2026-10-01.json'
    const h = mkHarness({ seed: { [oldKey]: '{}', [keepKey]: '{}' } })
    h.svc.start()
    h.advance(5000)
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()

    await waitFor(() => !h.files.has(oldKey))
    expect(h.files.has(oldKey)).toBe(false)
    expect(h.files.has(keepKey)).toBe(true)
    expect(h.files.has(`plugins/hl/data/view-dwell/${DATE_KEY}.json`)).toBe(true)
  })

  it('保留天数可设置；非法值忽略（仍按 180 天裁剪）', async () => {
    const recentKey = 'plugins/hl/data/view-dwell/2026-07-01.json' // 约 116 天前
    const h = mkHarness({ seed: { [recentKey]: '{}' } })
    h.svc.setRetentionDays(30)
    h.svc.start()
    h.advance(5000)
    h.setView('markdown')
    h.emitLeafChange()
    h.svc.stop()
    await waitFor(() => !h.files.has(recentKey))
    expect(h.files.has(recentKey)).toBe(false)

    const second = mkHarness({ seed: { [recentKey]: '{}' } })
    second.svc.setRetentionDays(NaN)
    second.svc.start()
    second.advance(5000)
    second.setView('markdown')
    second.emitLeafChange()
    second.svc.stop()
    await new Promise((r) => setTimeout(r, 200))
    expect(second.files.has(recentKey)).toBe(true)
  })
})

describe('查询 API', () => {
  it('没有落盘文件时 getDayTotals 返回空对象，不抛错', async () => {
    const h = mkHarness()
    expect(await totalsOf(h)).toEqual({})
    expect(await h.svc.getRangeTotals(3)).toEqual({})
  })

  it('getRangeTotals 汇总多天同名视图秒数', async () => {
    const h = mkHarness({
      seed: {
        [`plugins/hl/data/view-dwell/${DATE_KEY}.json`]: JSON.stringify({ 'stats-view': 10 }),
        'plugins/hl/data/view-dwell/2026-10-24.json': JSON.stringify({ 'stats-view': 20, 'browse-view': 5 }),
      },
    })
    expect(await h.svc.getRangeTotals(2)).toEqual({ 'stats-view': 30, 'browse-view': 5 })
  })
})

describe('T1 · getRangeTotals 只扫保留窗口（2026-11-10）', () => {
  it('即使传入 10 年，exists 也只调用 180 次', async () => {
    const { adapter } = mkAdapter()
    let calls = 0
    const orig = adapter.exists
    adapter.exists = async (p: string) => {
      calls += 1
      return orig(p)
    }
    const svc = new DwellService(
      {
        workspace: {
          get activeLeaf() {
            return { view: { getViewType: () => 'stats-view' } }
          },
          on: () => {},
          off: () => {},
        },
        vault: { adapter },
      } as any,
      'plugins/hl',
    )
    const before = calls
    await svc.getRangeTotals(3650)
    expect(calls - before).toBe(DEFAULT_RETENTION_DAYS)
  })
})
