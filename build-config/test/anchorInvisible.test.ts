import { describe, it, expect } from '@jest/globals'
import { TFile } from 'obsidian'

import {
  scanFileForBlocks,
  scanDefectiveCalloutsInFile,
  scanBrokenBlocksInFile,
  fixDefectiveCallouts,
} from '../../src/core/storage'
import { parseCalloutToBlock } from '../../src/utils/helpers'

// ===========================================================================
// 「锚点即真相」：没有 ^hl- 锚点的 callout 不进缓存 → 对所有视图隐形。
// 但它必须被「缺陷块」扫描报出来 —— 否则就是静默消失（用户以为块丢了）。
// 同时：围栏代码块 / HTML 注释里的示例既不该入索引，也不该被当成缺陷。
// ===========================================================================
const FILE_PATH = '笔记/测试.md'

function makeApp(initial: string) {
  let content = initial
  const file = new TFile()
  file.path = FILE_PATH
  file.name = '测试.md'
  file.basename = '测试'
  file.extension = 'md'

  const app: any = {
    vault: {
      read: async () => content,
      cachedRead: async () => content,
      modify: async (_f: TFile, data: string) => { content = data },
      getAbstractFileByPath: (p: string) => (p === FILE_PATH ? file : null),
      getMarkdownFiles: () => [file],
      adapter: { exists: async () => false, read: async () => '', write: async () => undefined },
    },
    metadataCache: { getFileCache: () => null },
  }
  return { app, file, read: () => content }
}

/** 两个正常块 + 一个缺锚点块 + 围栏里一个示例 + 注释里一个示例 */
const MIXED_DOC = [
  '前言，普通正文。',
  '',
  '> [!highlight] 块一',
  '> 内容一',
  '> ^hl-1700000000-aaa',
  '',
  '> [!highlight] 缺锚点的块',
  '> 这段不会出现在任何视图里',
  '> [theme:: 测试主题]',
  '',
  '```md',
  '> [!highlight] 围栏里的示例',
  '> 示例正文',
  '> ^hl-1700000000-ccc',
  '```',
  '',
  '<!--',
  '> [!highlight] 注释里的示例',
  '> ^hl-1700000000-ddd',
  '-->',
  '',
  '> [!highlight] 块二',
  '> 内容二',
  '> ^hl-1700000000-bbb',
  '',
].join('\n')

describe('锚点缺失的块：对所有视图隐形，但必须被缺陷扫描接住', () => {
  it('parseCalloutToBlock：没有锚点就返回 null（绝不凭空 mint id）', () => {
    const noAnchor = ['> [!highlight] 没锚点', '> 正文'].join('\n')
    expect(parseCalloutToBlock(noAnchor, FILE_PATH, 0)).toBeNull()

    const withAnchor = ['> [!highlight] 有锚点', '> 正文', '> ^hl-1700000000-aaa'].join('\n')
    expect(parseCalloutToBlock(withAnchor, FILE_PATH, 0)?.id).toBe('hl-1700000000-aaa')
  })

  it('scanFileForBlocks：只索引有锚点的块，围栏/注释里的示例与缺锚点块都不入缓存', async () => {
    const { app, file } = makeApp(MIXED_DOC)
    const blocks = await scanFileForBlocks(app, file)

    expect(blocks.map((b) => b.id).sort()).toEqual(['hl-1700000000-aaa', 'hl-1700000000-bbb'])
  })

  it('scanDefectiveCalloutsInFile：缺锚点块被报为缺陷；围栏/注释里的示例不报', async () => {
    const { app, file } = makeApp(MIXED_DOC)
    const defects = await scanDefectiveCalloutsInFile(app, file)

    expect(defects).toHaveLength(1)
    expect(defects[0].preview).toContain('这段不会出现在任何视图里')
    expect(defects[0].startLine).toBe(6)
  })

  it('口径一致：入索引数 + 缺陷数 = 文档里真实的高亮块数（示例不计）', async () => {
    const { app, file } = makeApp(MIXED_DOC)
    const blocks = await scanFileForBlocks(app, file)
    const defects = await scanDefectiveCalloutsInFile(app, file)

    // 真实块 = 块一、缺锚点块、块二 = 3；围栏与注释里的 2 个示例不算
    expect(blocks.length + defects.length).toBe(3)
  })

  it('一键补锚点：只给真缺陷补，围栏里的示例一个字节都不动', async () => {
    const { app, read } = makeApp(MIXED_DOC)

    const r = await fixDefectiveCallouts(app)

    expect(r.fixed).toBe(1)
    const after = read()
    const fence = after.slice(after.indexOf('```md'), after.indexOf('```', after.indexOf('```md') + 5) + 3)
    expect(fence).toBe([
      '```md',
      '> [!highlight] 围栏里的示例',
      '> 示例正文',
      '> ^hl-1700000000-ccc',
      '```',
    ].join('\n'))
    // 缺锚点的那个块现在有锚点了
    const idx = after.indexOf('> 这段不会出现在任何视图里')
    expect(after.slice(idx, idx + 200)).toMatch(/\^hl-[a-z0-9-]+/)
  })
})

describe('紧邻的两个块（中间没有空行）：off-by-one 回归', () => {
  const ADJACENT = [
    '> [!highlight] 甲',
    '> 甲正文',
    '> ^hl-1700000000-aa1',
    '> [!highlight] 乙',
    '> 乙正文',
    '> ^hl-1700000000-bb2',
    '',
  ].join('\n')

  it('两块都进索引，后一块不会因为 i++ 被跳过', async () => {
    const { app, file } = makeApp(ADJACENT)
    const blocks = await scanFileForBlocks(app, file)
    expect(blocks.map((b) => b.id).sort()).toEqual(['hl-1700000000-aa1', 'hl-1700000000-bb2'])
  })

  it('紧邻的后一块缺锚点时，缺陷扫描也要报出来', async () => {
    const doc = [
      '> [!highlight] 甲',
      '> 甲正文',
      '> ^hl-1700000000-aa1',
      '> [!highlight] 乙（缺锚点）',
      '> 乙正文',
      '',
    ].join('\n')
    const { app, file } = makeApp(doc)

    const blocks = await scanFileForBlocks(app, file)
    const defects = await scanDefectiveCalloutsInFile(app, file)

    expect(blocks).toHaveLength(1)
    expect(defects).toHaveLength(1)
    expect(defects[0].startLine).toBe(3)
  })
})

describe('破损块（有锚点但正文空）：围栏里的空示例不算破损', () => {
  it('只报真实空块，围栏内空示例不报', async () => {
    const doc = [
      '> [!highlight] 真空块',
      '> ^hl-1700000000-eee',
      '',
      '```',
      '> [!highlight] 围栏空示例',
      '> ^hl-1700000000-fff',
      '```',
      '',
    ].join('\n')
    const { app, file } = makeApp(doc)

    const broken = await scanBrokenBlocksInFile(app, file)

    expect(broken.map((b) => b.blockId)).toEqual(['hl-1700000000-eee'])
  })
})
