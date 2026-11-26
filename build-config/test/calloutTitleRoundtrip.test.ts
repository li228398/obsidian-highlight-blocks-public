import { describe, it, expect } from '@jest/globals'
import { blockToCallout, parseCalloutToBlock, contentFingerprint } from '../../src/utils/helpers'
import type { HighlightBlock } from '../../src/types'

function mkBlock(patch: Partial<HighlightBlock> = {}): HighlightBlock {
  return {
    id: 'hl-1756800000-abcd1',
    title: '',
    theme: '联邦',
    tags: [],
    content: '',
    note: '',
    filePath: '笔记/札记-07.md',
    fileName: '札记-07.md',
    lineNumber: 10,
    createdAt: 1756800000000,
    updatedAt: 1756800000000,
    copiedCount: 0,
    lastCopiedAt: null,
    isFavorite: false,
    referenceCount: 0,
    ...patch,
  } as HighlightBlock
}

describe('标题不写进 markdown（只存插件数据）', () => {
  it('写盘不输出任何 [title::]，正文原样保留', () => {
    const block = mkBlock({ title: '测试', content: '暂存的想法\n参议院席位均等的设计。', tags: ['摘录'] })
    const text = blockToCallout(block)

    expect(text).not.toContain('[title::')
    expect(text).not.toContain('测试')
    // callout 头 → 正文原文 → 标签行 → 纯锚点
    expect(text.split('\n')).toEqual([
      '> [!highlight-联邦]',
      '> 暂存的想法',
      '> 参议院席位均等的设计。',
      '> #摘录',
      `> ^${block.id}`,
    ])
  })

  it('锚点行必须是整行最后一个 token：id 后面不许跟任何元数据', () => {
    const block = mkBlock({ title: '测试', content: '正文' })
    const last = blockToCallout(block).split('\n').filter(l => l.trim()).pop()!
    expect(last).toBe(`> ^${block.id}`)
    expect(last.replace(/^>\s*/, '')).toMatch(/^\^hl-[a-z0-9-]+$/)
  })

  it('回读：标题回不来（由缓存兜底），但正文与 id 必须完整', () => {
    const block = mkBlock({ title: '测试', content: '暂存的想法\n参议院席位均等的设计。' })
    const back = parseCalloutToBlock(blockToCallout(block), block.filePath, block.lineNumber)
    expect(back!.id).toBe(block.id)
    expect(back!.title).toBe('')
    expect(back!.content).toBe('暂存的想法\n参议院席位均等的设计。')
  })

  it('历史遗留的 [title::] 行：解析时当元数据吃掉，不进正文', () => {
    const text = [
      '> [!highlight-联邦]',
      '> [title:: 测试]',
      '> 第一段',
      '> ^hl-1756800000-abcd1',
    ].join('\n')
    const back = parseCalloutToBlock(text, '笔记/札记-07.md', 10)
    expect(back!.title).toBe('测试')
    expect(back!.content).toBe('第一段')
  })
})

describe('contentFingerprint（正文指纹）', () => {
  it('同内容不同空白 → 同指纹；不同内容 → 不同指纹', () => {
    expect(contentFingerprint('帝国  的\n治理逻辑')).toBe(contentFingerprint('帝国的治理逻辑'))
    expect(contentFingerprint('内容A')).not.toBe(contentFingerprint('内容B'))
  })

  it('空 / 脏数据不抛错', () => {
    expect(contentFingerprint('')).toMatch(/^[0-9a-f]{16}$/)
    expect(contentFingerprint(null)).toMatch(/^[0-9a-f]{16}$/)
    expect(contentFingerprint(undefined)).toMatch(/^[0-9a-f]{16}$/)
  })
})
