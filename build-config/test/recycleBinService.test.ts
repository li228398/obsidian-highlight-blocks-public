import { describe, it, expect } from '@jest/globals'
import {
  convertRecord,
  applyLimits,
  mergeItems,
  totalBytes,
  loadRecycleBin,
  saveRecycleBin,
  appendRecycleItems,
  planRestore,
  emptyRecycleBinData,
  DEFAULT_RECYCLE_LIMITS,
  type RecycleItem,
  type RecycleBinFs,
} from '../../src/services/recycleBinService'

const DAY = 86400000
const NOW = 1_800_000_000_000

function item(over: Partial<RecycleItem> = {}): RecycleItem {
  return {
    id: `hl-${Math.random().toString(36).slice(2, 7)}`,
    filePath: 'a.md',
    lineNumber: 10,
    title: '标题',
    content: '正文内容',
    theme: 'emerald',
    tags: ['t1'],
    createdAt: NOW - 10 * DAY,
    deletedAt: NOW - DAY,
    deletedBy: 'user',
    meta: {},
    bytes: 50,
    ...over,
  }
}

function memoryFs(seed: Record<string, string> = {}): RecycleBinFs & { dump: Record<string, string> } {
  const store: Record<string, string> = { ...seed }
  return {
    dump: store,
    async read(p: string) {
      return store[p] === undefined ? null : store[p]
    },
    async write(p: string, data: string) {
      store[p] = data
    },
  }
}

describe('convertRecord', () => {
  it('把 DeletedBlockRecord 转成回收项，缺字段补齐不丢信息', () => {
    const it = convertRecord(
      { id: 'hl-1', title: '标题', content: '正文', theme: 'emerald', tags: ['a'], createdAt: 1, deletedAt: 2 },
      'batch',
      42
    )
    expect(it.filePath).toBe('')
    expect(it.lineNumber).toBe(42)
    expect(it.deletedBy).toBe('batch')
    expect(it.meta).toEqual({})
  })

  it('中文按 3 字节估算体积（用于容量淘汰的相对比较）', () => {
    const zh = convertRecord({ id: 'x', title: '', content: '中文五个字', theme: '', tags: [], createdAt: 0, deletedAt: 0 })
    expect(zh.bytes).toBe(15)
    const en = convertRecord({ id: 'y', title: '', content: 'abcde', theme: '', tags: [], createdAt: 0, deletedAt: 0 })
    expect(en.bytes).toBe(5)
  })
})

describe('applyLimits', () => {
  const limits = { maxItems: 3, maxBytes: 1000, maxAgeDays: 30 }

  it('过期先被清掉（30 天前）', () => {
    const items = [item({ deletedAt: NOW - 40 * DAY }), item({ deletedAt: NOW - DAY })]
    const r = applyLimits(items, limits, NOW)
    expect(r.byAge).toBe(1)
    expect(r.items).toHaveLength(1)
  })

  it('超出条数丢最老的', () => {
    const items = [
      item({ deletedAt: NOW - 5 * DAY, bytes: 10 }),
      item({ deletedAt: NOW - 3 * DAY, bytes: 10 }),
      item({ deletedAt: NOW - 2 * DAY, bytes: 10 }),
      item({ deletedAt: NOW - 1 * DAY, bytes: 10 }),
    ]
    const r = applyLimits(items, limits, NOW)
    expect(r.byCount).toBe(1)
    expect(r.items).toHaveLength(3)
    // 保留的三条里不应有最老那条
    expect(r.items.some((i) => i.deletedAt === NOW - 5 * DAY)).toBe(false)
  })

  it('超出体积丢最老的', () => {
    const limits2 = { maxItems: 10, maxBytes: 150, maxAgeDays: 30 }
    const items = [
      item({ deletedAt: NOW - 3 * DAY, bytes: 100 }),
      item({ deletedAt: NOW - 2 * DAY, bytes: 100 }),
    ]
    const r = applyLimits(items, limits2, NOW)
    expect(r.byBytes).toBeGreaterThan(0)
    expect(totalBytes(r.items)).toBeLessThanOrEqual(150)
  })

  it('返回按 deletedAt 倒序（新的在前，UI 直接渲染）', () => {
    const r = applyLimits(
      [item({ deletedAt: NOW - 3 * DAY }), item({ deletedAt: NOW - DAY })],
      limits,
      NOW
    )
    expect(r.items[0].deletedAt).toBeGreaterThan(r.items[1].deletedAt)
  })
})

describe('mergeItems', () => {
  it('同 id 重复进来保留后写那条（同一块被删两次）', () => {
    const base = { ...emptyRecycleBinData(), items: [item({ id: 'same', content: '旧' })] }
    const r = mergeItems(base, [item({ id: 'same', content: '新' })], DEFAULT_RECYCLE_LIMITS, NOW)
    expect(r.data.items).toHaveLength(1)
    expect(r.data.items[0].content).toBe('新')
  })

  it('合并后立刻过一遍淘汰', () => {
    const old = item({ deletedAt: NOW - 60 * DAY })
    const r = mergeItems(emptyRecycleBinData(), [old], DEFAULT_RECYCLE_LIMITS, NOW)
    expect(r.evicted.byAge).toBe(1)
    expect(r.data.items).toHaveLength(0)
  })
})

describe('planRestore（恢复落点）', () => {
  it('行号有效 → 原位插回，且行数正确增加', () => {
    const lines = ['# 标题', '', '第一段', '', '第二段']
    const raw = '> [!highlight] 被删的块\n> 正文一行'
    const r = planRestore(lines, 2, raw)
    expect(r.mode).toBe('in-place')
    expect(r.lines.length).toBe(lines.length + 2)
    expect(r.lines[2]).toContain('被删的块')
    // 原位插入 2 行后，原来的「第一段」被推到第 4 行，「第二段」到第 6 行
    expect(r.lines[4]).toBe('第一段')
    expect(r.lines[6]).toBe('第二段')
  })

  it('行号越界（文件被改短）→ 追加到末尾，并清掉多余结尾空行', () => {
    const lines = ['a', 'b', '', '']
    const r = planRestore(lines, 99, '> [!highlight] 块\n> 内容')
    expect(r.mode).toBe('append')
    expect(r.lines[0]).toBe('a')
    expect(r.lines[1]).toBe('b')
    expect(r.lines[2]).toBe('')
    expect(r.lines[3]).toContain('块')
  })

  it('行号缺失（老墓碑）→ 追加，不报错', () => {
    const r = planRestore(['唯一一行'], undefined, '> [!highlight] 块')
    expect(r.mode).toBe('append')
    expect(r.lines.join('\n')).toContain('块')
  })

  it('空文件追加不产生前导空行', () => {
    const r = planRestore([], undefined, '> [!highlight] 块')
    expect(r.mode).toBe('append')
    expect(r.lines[0]).toContain('块')
  })
})

describe('读写', () => {
  it('文件不存在 → 空数据，不抛异常', async () => {
    expect((await loadRecycleBin(memoryFs(), 'p')).items).toEqual([])
  })

  it('JSON 损坏 → 空数据（回收站坏了不能拖垮主流程）', async () => {
    const fs = memoryFs({ p: '{ 这不是 json' })
    expect((await loadRecycleBin(fs, 'p')).items).toEqual([])
  })

  it('老数据缺 meta / tags / bytes 会被补齐', async () => {
    const fs = memoryFs({ p: JSON.stringify({ version: 1, items: [{ id: 'a', content: '中文', deletedAt: NOW }] }) })
    const data = await loadRecycleBin(fs, 'p')
    expect(data.items[0].meta).toEqual({})
    expect(data.items[0].tags).toEqual([])
    expect(data.items[0].bytes).toBe(6)
  })

  it('appendRecycleItems 一次完成 读→合并→淘汰→写', async () => {
    const fs = memoryFs()
    const r = await appendRecycleItems(fs, 'p', [item({ id: 'keep', deletedAt: NOW - DAY })], DEFAULT_RECYCLE_LIMITS, NOW)
    expect(r.data.items).toHaveLength(1)
    expect(fs.dump['p']).toContain('keep')

    const again = await appendRecycleItems(fs, 'p', [item({ id: 'expired', deletedAt: NOW - 60 * DAY })], DEFAULT_RECYCLE_LIMITS, NOW)
    expect(again.evicted.byAge).toBe(1)
    expect(again.data.items.map((i) => i.id)).toEqual(['keep'])
  })

  it('saveRecycleBin 写进去后能被 load 读回', async () => {
    const fs = memoryFs()
    await saveRecycleBin(fs, 'p', { version: 1, items: [item({ id: 'rt' })] })
    const data = await loadRecycleBin(fs, 'p')
    expect(data.items.map((i) => i.id)).toEqual(['rt'])
  })
})
