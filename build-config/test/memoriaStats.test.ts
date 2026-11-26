import { describe, it, expect } from '@jest/globals'
import { getLengthBuckets } from '../../src/services/memoriaStatsService'
import { HighlightBlock } from '../../src/types'

function mk(content: string, id: string): HighlightBlock {
  return {
    id,
    content,
    theme: 't',
    tags: [],
    filePath: 'f',
    lineNumber: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } as HighlightBlock
}

describe('getLengthBuckets', () => {
  it('统计各区间计数并算出平均字数', () => {
    const blocks = [
      mk('短', 'a'), // 1 字
      mk('中'.repeat(30), 'b'), // 30 字
      mk('中'.repeat(120), 'c'), // 120 字
      mk('中'.repeat(300), 'd'), // 300 字
    ]
    const r = getLengthBuckets(blocks)
    const byLabel = Object.fromEntries(r.buckets.map(b => [b.label, b.count]))
    expect(byLabel['0-20']).toBe(1)
    expect(byLabel['21-50']).toBe(1)
    expect(byLabel['101-200']).toBe(1)
    expect(byLabel['200+']).toBe(1)
    // 平均 = (1+30+120+300)/4 = 112.75 → 113
    expect(r.avgWords).toBe(113)
  })

  it('最常用区间被正确标记', () => {
    const blocks = [
      mk('短', 'a'),
      mk('短', 'b'),
      mk('短', 'c'),
      mk('这是一段中等长度的内容大约三十字左右吧我觉得应该够了', 'd'),
    ]
    const r = getLengthBuckets(blocks)
    expect(r.mostCommonLabel).toBe('0-20')
    expect(r.mostCommonCount).toBe(3)
  })

  it('空输入返回零值且不抛错', () => {
    const r = getLengthBuckets([])
    expect(r.avgWords).toBe(0)
    expect(r.mostCommonCount).toBe(0)
    expect(r.buckets.length).toBe(5)
  })

  it('脏数据防御：content 为非字符串时不抛错', () => {
    const dirty = [
      mk('正常', 'a'),
      { id: 'b', content: 123 as any, theme: 't', tags: [] } as HighlightBlock,
      { id: 'c', content: { bad: 1 } as any, theme: 't', tags: [] } as HighlightBlock,
    ]
    expect(() => getLengthBuckets(dirty)).not.toThrow()
    const r = getLengthBuckets(dirty)
    expect(r.buckets.length).toBe(5)
  })
})
