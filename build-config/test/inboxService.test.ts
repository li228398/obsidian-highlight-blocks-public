import { describe, it, expect } from '@jest/globals'
import {
  INBOX_THEME,
  computeInboxStats,
  countTextChars,
  filterInboxBlocks,
  formatInboxAgo,
  isInboxBlock,
  isUnassignedBlock,
  normalizeInboxTs,
} from '../../src/core/inboxService'
import type { HighlightBlock } from '../../src/types'

function mk(over: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    content: '',
    theme: '',
    tags: [],
    filePath: '笔记/示例.md',
    fileName: '示例.md',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...over,
  } as HighlightBlock
}

describe('isUnassignedBlock / isInboxBlock', () => {
  it('主题为空或历史「未分类」都算待分配', () => {
    expect(isUnassignedBlock(mk({ id: 'a', theme: '' }))).toBe(true)
    expect(isUnassignedBlock(mk({ id: 'b', theme: undefined }))).toBe(true)
    expect(isUnassignedBlock(mk({ id: 'c', theme: '未分类' }))).toBe(true)
    expect(isUnassignedBlock(mk({ id: 'd', theme: '  未分类  ' }))).toBe(true)
    expect(isUnassignedBlock(mk({ id: 'e', theme: '联邦' }))).toBe(false)
    expect(isUnassignedBlock(mk({ id: 'f', theme: INBOX_THEME }))).toBe(false)
  })

  it('脏数据不抛：theme 是数字 / null / 对象缺失', () => {
    expect(isUnassignedBlock({ theme: 123 } as any)).toBe(false)
    expect(isUnassignedBlock({ theme: null } as any)).toBe(true)
    expect(isUnassignedBlock(null)).toBe(true)
    expect(isUnassignedBlock(undefined)).toBe(true)
  })

  it('只有收件箱主题才算 inbox 块', () => {
    expect(isInboxBlock(mk({ id: 'a', theme: INBOX_THEME }))).toBe(true)
    expect(isInboxBlock(mk({ id: 'b', theme: '' }))).toBe(false)
    expect(isInboxBlock({ theme: 42 } as any)).toBe(false)
  })
})

describe('filterInboxBlocks', () => {
  const blocks = [
    mk({ id: 'empty', theme: '' }),
    mk({ id: 'legacy', theme: '未分类' }),
    mk({ id: 'inbox', theme: INBOX_THEME }),
    mk({ id: 'normal', theme: '联邦' }),
  ]

  it('unassigned 只收空主题与历史未分类', () => {
    expect(filterInboxBlocks(blocks, 'unassigned').map((b) => b.id)).toEqual(['empty', 'legacy'])
  })

  it('inbox 只收收件箱主题', () => {
    expect(filterInboxBlocks(blocks, 'inbox').map((b) => b.id)).toEqual(['inbox'])
  })

  it('all 收两者、排除已有正式主题', () => {
    expect(filterInboxBlocks(blocks, 'all').map((b) => b.id)).toEqual(['empty', 'legacy', 'inbox'])
  })

  it('非数组入参返回空数组而不是抛错', () => {
    expect(filterInboxBlocks(null, 'all')).toEqual([])
    expect(filterInboxBlocks(undefined, 'all')).toEqual([])
    expect(filterInboxBlocks('oops', 'all') as any).toEqual([])
  })
})

describe('normalizeInboxTs', () => {
  it('毫秒原样返回', () => {
    const ms = 1700000000000
    expect(normalizeInboxTs(ms)).toBe(ms)
  })

  it('秒级时间戳补成毫秒', () => {
    expect(normalizeInboxTs(1700000000)).toBe(1700000000000)
  })

  it('数字字符串同样处理，非法值归零', () => {
    expect(normalizeInboxTs('1700000000000')).toBe(1700000000000)
    expect(normalizeInboxTs('abc')).toBe(0)
    expect(normalizeInboxTs(null)).toBe(0)
    expect(normalizeInboxTs(-1)).toBe(0)
    expect(normalizeInboxTs(NaN)).toBe(0)
  })
})

describe('countTextChars', () => {
  it('中文按字、英文按词、标点不计入', () => {
    expect(countTextChars('中文五个字符')).toBe(6)
    expect(countTextChars('hello world')).toBe(2)
    expect(countTextChars('中英 mixed 混排')).toBe(5) // 中英混排 4 字 + mixed 1 词
    expect(countTextChars('')).toBe(0)
    expect(countTextChars(null)).toBe(0)
  })

  it('剥离 markdown 语法与链接后再统计', () => {
    expect(countTextChars('**加粗** 内容')).toBe(4)
    expect(countTextChars('[标题](https://example.com)')).toBe(2)
  })
})

describe('computeInboxStats', () => {
  // 以「今天 0 点」为基准构造时间戳：避免用 Date.now() - N 在跨日边界上抖动
  const startOfToday = (() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  })()
  const blocks = [
    mk({ id: 'a', theme: '', content: '待分配一号内容', tags: ['待读'], filePath: '笔记/甲.md', fileName: '甲.md', createdAt: startOfToday + 60_000 }),
    mk({ id: 'b', theme: '未分类', content: '待分配二号内容', tags: ['待读', '写作'], filePath: '笔记/乙.md', fileName: '乙.md', createdAt: startOfToday - 3 * 86400_000 }),
    mk({ id: 'c', theme: INBOX_THEME, content: '收件箱内容', tags: ['写作'], filePath: '笔记/甲.md', fileName: '甲.md', createdAt: startOfToday - 40 * 86400_000 }),
    mk({ id: 'd', theme: '联邦', content: '已分配的不该被统计', tags: [], filePath: '笔记/丙.md', fileName: '丙.md', createdAt: startOfToday + 120_000 }),
  ]

  it('待处理数量与来源文件数只统计当前范围', () => {
    const s = computeInboxStats(blocks, 'all')
    expect(s.total).toBe(3)
    expect(s.unassigned).toBe(2)
    expect(s.inbox).toBe(1)
    expect(s.allCount).toBe(3)
    expect(s.fileCount).toBe(2) // 甲、乙
  })

  it('近 7 日 / 今日按 createdAt 统计', () => {
    const s = computeInboxStats(blocks, 'all')
    expect(s.todayCount).toBe(1) // a 在今天 00:01
    expect(s.weekCount).toBe(2) // a（今天）+ b（3 天前），c 是 40 天前不计入
  })

  it('高频标签按次数降序', () => {
    const s = computeInboxStats(blocks, 'all')
    expect(s.topTags.map((t) => t.tag)).toEqual(['待读', '写作'])
    expect(s.topTags[0].count).toBe(2)
  })

  it('主要来源按块数降序', () => {
    const s = computeInboxStats(blocks, 'all')
    expect(s.topFiles[0]).toEqual({ file: '甲.md', count: 2 })
  })

  it('空列表不产生 NaN', () => {
    const s = computeInboxStats([], 'all')
    expect(s.total).toBe(0)
    expect(s.avgChars).toBe(0)
    expect(s.oldest).toBeNull()
    expect(s.newest).toBeNull()
  })
})

describe('formatInboxAgo', () => {
  it('按时间差给出中文相对时间', () => {
    const now = Date.now()
    expect(formatInboxAgo(now - 10_000)).toBe('刚刚')
    expect(formatInboxAgo(now - 5 * 60_000)).toBe('5 分钟前')
    expect(formatInboxAgo(now - 3 * 3600_000)).toBe('3 小时前')
    expect(formatInboxAgo(now - 3 * 86400_000)).toBe('3 天前')
  })

  it('非法 / 缺失时间返回「时间未知」而不是抛错', () => {
    expect(formatInboxAgo(null)).toBe('时间未知')
    expect(formatInboxAgo(0)).toBe('时间未知')
    expect(formatInboxAgo(NaN)).toBe('时间未知')
  })
})
