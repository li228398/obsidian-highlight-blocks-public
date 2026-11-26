import { describe, it, expect } from '@jest/globals'
import {
  measureFootprint,
  gradeFootprint,
  formatBytes,
  DEFAULT_FOOTPRINT_THRESHOLDS,
  type Footprint,
  type FootprintFs,
} from '../../src/services/cacheFootprint'

const KB = 1024
const MB = 1024 * KB

/** 假 fs：只描述"这个目录里有什么文件、各多大"，不碰真实磁盘 */
function fakeFs(entries: Record<string, number>): FootprintFs {
  const norm = (p: string) => p.replace(/\\/g, '/')
  return {
    async exists(p: string) {
      const n = norm(p)
      return n === 'd' || n === 'd/block-store' || Object.keys(entries).some((f) => f.startsWith(n + '/'))
    },
    async list(p: string) {
      const n = norm(p)
      const under = Object.keys(entries).filter(
        (f) => f.startsWith(n + '/') && !f.slice(n.length + 1).includes('/')
      )
      return { files: under, folders: n === 'd' ? ['d/block-store'] : [] }
    },
    async stat(p: string) {
      const size = entries[norm(p)]
      return size === undefined ? null : { size }
    },
  }
}

/** 用户桌面库的真实形态（2026-10-27 实测，取整便于断言） */
const REAL_LIB: Record<string, number> = {
  'd/data.json': 1409 * KB,
  'd/mine-cache.json': 1381 * KB,
  'd/analytics-data.json': 510 * KB,
  'd/blocks-cache.json': 295 * KB,
  'd/dynamic-data.json': 5 * KB,
  'd/main.js': 2700 * KB,
  'd/styles.css': 314 * KB,
  'd/analytics-data.json.bak-1789430111167': 189 * KB,
  'd/analytics-data.json.bak-1789430519375': 272 * KB,
  'd/analytics-data.json.bak-1789514340911': 459 * KB,
  'd/block-store/f_a.json': 4 * KB,
  'd/block-store/f_b.json': 4 * KB,
  'd/block-store/f_c.msgpack': 3 * KB,
}

describe('measureFootprint', () => {
  it('排除构建产物（main.js / styles.css / manifest）不计入数据占用', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    expect(fp.files.map((f) => f.name)).not.toContain('main.js')
    expect(fp.files.map((f) => f.name)).not.toContain('styles.css')
  })

  it('分片以 block-store 为准，json 与 msgpack 都计', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    expect(fp.shardCount).toBe(3)
    expect(fp.shardBytes).toBe(11 * KB)
  })

  it('时间戳型 .bak 单列为堆积量，无时间戳的 .bak 算普通数据文件', async () => {
    const fs = fakeFs({ ...REAL_LIB, 'd/data.json.bak': 100 * KB })
    const fp = await measureFootprint(fs, 'd', 5000)
    expect(fp.bakCount).toBe(3)
    expect(fp.bakBytes).toBe((189 + 272 + 459) * KB)
    expect(fp.files.map((f) => f.name)).toContain('data.json.bak')
  })

  it('顶层文件按体积倒序，最大的排第一', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    expect(fp.files[0].name).toBe('data.json')
  })

  it('dataBytes = 分片 + 顶层数据文件 + .bak（不含产物）', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    const fileBytes = fp.files.reduce((s, f) => s + f.bytes, 0)
    expect(fp.dataBytes).toBe(fp.shardBytes + fileBytes + fp.bakBytes)
  })

  it('目录不存在返回空度量且不抛异常', async () => {
    const fp = await measureFootprint(fakeFs({}), 'missing', 0)
    expect(fp.shardCount).toBe(0)
    expect(fp.dataBytes).toBe(0)
    expect(fp.files).toEqual([])
  })
})

describe('gradeFootprint', () => {
  const base: Footprint = {
    measuredAt: 0,
    blockCount: 0,
    shardCount: 0,
    shardBytes: 0,
    files: [],
    bakCount: 0,
    bakBytes: 0,
    dataBytes: 0,
    dir: 'd',
  }

  it('三轴都远低于软阈值 → 盈余，且明说"不用清"', () => {
    const g = gradeFootprint({ ...base, shardCount: 71, blockCount: 2000, dataBytes: 4 * MB })
    expect(g.grade).toBe('ample')
    expect(g.tips.join()).toContain('不用清')
    expect(g.headroom).toBeGreaterThan(0.4)
  })

  it('某一轴越软阈值 → 紧张（禁止用加权平均抹平单轴红线）', () => {
    const g = gradeFootprint({ ...base, shardCount: 400, blockCount: 10, dataBytes: 1 })
    expect(g.grade).toBe('tense')
    expect(g.bindingAxis).toBe('shards')
  })

  it('取最吃紧的一轴作为 bindingAxis', () => {
    const g = gradeFootprint({ ...base, shardCount: 100, dataBytes: 6 * MB, blockCount: 100 })
    expect(g.bindingAxis).toBe('bytes')
  })

  it('越过硬阈值 → 超载，且提示已影响检索与复习', () => {
    const g = gradeFootprint({ ...base, shardCount: DEFAULT_FOOTPRINT_THRESHOLDS.shardHard, blockCount: 1 })
    expect(g.grade).toBe('overload')
    expect(g.tips.join()).toContain('已会影响检索与复习')
  })

  it('用户桌面库实测形态落在盈余档（71 分片 / 约 4.5MB）', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 2000)
    expect(gradeFootprint(fp).grade).toBe('ample')
  })

  it('.bak 堆积会额外给出回收提示', () => {
    const g = gradeFootprint({ ...base, bakCount: 5, bakBytes: 920 * KB })
    expect(g.tips.join()).toContain('纯堆积')
  })
})

describe('formatBytes', () => {
  it('按 1024 进制输出 B / KB / MB', () => {
    expect(formatBytes(0)).toBe('0')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(295 * KB)).toBe('295 KB')
    expect(formatBytes(1409 * KB)).toBe('1.4 MB')
  })
})

describe('T2 · 缓存子目录计入容量（2026-11-10）', () => {
  it('data/memory-logs 与 data/view-dwell 的逐日文件算进 dataBytes', async () => {
    const withCache = {
      ...REAL_LIB,
      'd/data/memory-logs/2026-11-09.json': 20 * KB,
      'd/data/memory-logs/2026-11-10.json': 30 * KB,
      'd/data/view-dwell/2026-11-10.json': 7 * KB,
    }
    const fp = await measureFootprint(fakeFs(withCache), 'd', 5000)
    const base = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    expect(fp.files.find(f => f.name === 'data/memory-logs/')?.bytes).toBe(50 * KB)
    expect(fp.files.find(f => f.name === 'data/view-dwell/')?.bytes).toBe(7 * KB)
    expect(fp.dataBytes - base.dataBytes).toBe(57 * KB)
  })

  it('没有缓存子目录时不多出条目', async () => {
    const fp = await measureFootprint(fakeFs(REAL_LIB), 'd', 5000)
    expect(fp.files.map(f => f.name)).not.toContain('data/memory-logs/')
  })
})
