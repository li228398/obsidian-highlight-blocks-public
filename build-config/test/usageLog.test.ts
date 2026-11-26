/**
 * 入口使用频次（3.0 批 0 · 2026-11-16）回归
 *
 * 锁的是跨插件一致性约定 §一 的 schema 语义，不锁 UI：
 *  - key 前缀 / kind 必须对应，脏条目宁可丢弃；
 *  - 12 周按月裁剪、4 周排行；
 *  - 「从未点过」按全量目录键补集算，不能把 view/cmd 搞混。
 */
import { describe, it, expect } from '@jest/globals'
import {
  emptyUsageLog, makeKey, normalizeEntry, normalizeUsageLog, pruneUsageLog,
  rankUsage, unusedEntries, USAGE_LOG_VERSION,
  type UsageEntry, type UsageLog,
} from '../../src/services/usageLogService'

const NOW = Date.parse('2026-11-16T12:00:00.000Z')
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86400000).toISOString()
const entry = (kind: 'view' | 'cmd', id: string, daysAgo: number): UsageEntry => ({
  key: makeKey(kind, id), kind, at: iso(daysAgo),
})

describe('usage-log · schema 归一化', () => {
  it('合法 view / cmd 条目通过，key 与 kind 一一对应', () => {
    expect(normalizeEntry({ key: 'view:field-manor', kind: 'view', at: iso(1) })).toEqual({
      key: 'view:field-manor', kind: 'view', at: iso(1),
    })
    expect(normalizeEntry({ key: 'cmd:highlight-blocks-add', kind: 'cmd', at: iso(1) })?.kind).toBe('cmd')
  })

  it('前缀不符、空 id、非法时间一律丢弃', () => {
    expect(normalizeEntry({ key: 'cmd:field-manor', kind: 'view', at: iso(1) })).toBeNull()
    expect(normalizeEntry({ key: 'view:', kind: 'view', at: iso(1) })).toBeNull()
    expect(normalizeEntry({ key: 'view:x', kind: 'other', at: iso(1) })).toBeNull()
    expect(normalizeEntry({ key: 'view:x', kind: 'view', at: 'not-a-date' })).toBeNull()
  })

  it('整份日志归一化会去重同 key + 同时间戳的重复条目', () => {
    const e = entry('view', 'stats-view', 1)
    const log = normalizeUsageLog({ version: 9, entries: [e, { ...e }, { key: 'bad', kind: 'view', at: iso(1) }] })
    expect(log.version).toBe(USAGE_LOG_VERSION)
    expect(log.entries).toEqual([e])
  })
})

describe('usage-log · 裁剪与排行', () => {
  it('近 12 周按月分桶裁剪：旧月份删除，本月与边界月保留', () => {
    const log: UsageLog = {
      version: USAGE_LOG_VERSION,
      entries: [entry('view', 'old', 120), entry('view', 'edge', 80), entry('cmd', 'fresh', 1)],
    }
    const pruned = pruneUsageLog(log, NOW)
    expect(pruned.entries.map((e) => e.key)).toEqual(['view:edge', 'cmd:fresh'])
  })

  it('明显未来的时间戳不进日志', () => {
    const log: UsageLog = { version: USAGE_LOG_VERSION, entries: [{ key: 'view:future', kind: 'view', at: iso(-10) }] }
    expect(pruneUsageLog(log, NOW).entries).toEqual([])
  })

  it('近 4 周排行按次数降序，超过 4 周的点击不计数', () => {
    const log: UsageLog = {
      version: USAGE_LOG_VERSION,
      entries: [
        entry('view', 'a', 1), entry('view', 'a', 2), entry('view', 'a', 3),
        entry('cmd', 'b', 1), entry('cmd', 'b', 2),
        entry('view', 'ancient', 60),
      ],
    }
    const top = rankUsage(log, 4, NOW)
    expect(top.map((r) => r.key)).toEqual(['view:a', 'cmd:b'])
    expect(top[0].count).toBe(3)
    expect(top[1].count).toBe(2)
  })

  it('排行默认只给前 10 名', () => {
    const entries: UsageEntry[] = Array.from({ length: 15 }, (_, i) => entry('cmd', `c${i}`, i + 1))
    expect(rankUsage({ version: 1, entries }, 4, NOW)).toHaveLength(10)
  })

  it('从未点过的入口按全量目录键补集算', () => {
    const log: UsageLog = { version: 1, entries: [entry('view', 'field-manor', 1), entry('cmd', 'add', 2)] }
    const all = ['view:field-manor', 'view:stats', 'cmd:add', 'cmd:refresh']
    expect(unusedEntries(log, all)).toEqual(['view:stats', 'cmd:refresh'])
  })

  it('空日志给出全部目录键，且保持输入顺序', () => {
    expect(unusedEntries(emptyUsageLog(), ['view:a', 'cmd:b'])).toEqual(['view:a', 'cmd:b'])
  })
})
