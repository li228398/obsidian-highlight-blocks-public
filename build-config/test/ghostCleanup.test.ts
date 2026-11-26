import { describe, it, expect } from '@jest/globals'
import { TFile } from 'obsidian'

import { scanModifiedFiles } from '../../src/core/storage'

// ===========================================================================
// 幽灵块清理：缓存里有、源文件里锚点已不在 → 增量扫描必须把它判删；
// 但「扫描这一轮没抓到这个 id」不等于块被删（嵌套/瞬态会漏抓），
// 所以只有源文件里确实找不到 `^<id>` 才允许移除。
// ===========================================================================
function makeFile(path: string) {
  const f = new TFile()
  f.path = path
  f.name = path.split('/').pop() as string
  f.basename = f.name.replace(/\.md$/, '')
  f.extension = 'md'
  return f
}

function makePlugin(content: string, file: TFile) {
  const plugin: any = {
    app: {
      vault: {
        getMarkdownFiles: () => [file],
        read: async () => content,
        getAbstractFileByPath: (p: string) => (p === file.path ? file : null),
      },
      metadataCache: { getFileCache: () => null },
    },
    // 无扫描记录 / 无块数据 → 走「重扫该文件」分支
    loadData: async () => ({}),
    saveData: async () => undefined,
    settings: {},
  }
  return plugin
}

function blk(id: string, filePath: string): any {
  return { id, content: 'x', filePath, fileName: 'a.md', title: '', theme: '', tags: [], lineNumber: 0 }
}

describe('scanModifiedFiles（幽灵块清理）', () => {
  it('源里已无锚点的旧块被移除，仍在源里的保留', async () => {
    const file = makeFile('笔记/a.md')
    const content = ['> [!highlight] 保留', '> 保留正文', '> ^hl-1700000000-keep', ''].join('\n')
    const plugin = makePlugin(content, file)

    const r = await scanModifiedFiles(plugin, [
      blk('hl-1700000000-keep', '笔记/a.md'),
      blk('hl-1700000000-gone', '笔记/a.md'),
    ])

    expect(r.removed).toEqual(['hl-1700000000-gone'])
    expect(r.updated.map((b) => b.id)).toEqual(['hl-1700000000-keep'])
  })

  // RH1（2026-11-20）：存活口径从「锚点还在」收紧为「锚点有主」。
  // 只剩 ^id、上方 callout 头已被删的孤儿锚点不再免死——否则视图留着它，
  // 下一次编辑会从这个锚点往上找到上一块的 callout 头，把别人的正文替换掉。
  it('孤儿锚点（callout 头已被删）→ 判删', async () => {
    const file = makeFile('笔记/b.md')
    const content = ['普通正文', '^hl-1700000000-orphan', ''].join('\n')
    const plugin = makePlugin(content, file)

    const r = await scanModifiedFiles(plugin, [blk('hl-1700000000-orphan', '笔记/b.md')])

    expect(r.removed).toEqual(['hl-1700000000-orphan'])
  })

  it('锚点有主、但本轮扫描没产出（嵌套/瞬态）→ 不判删，等下一轮校正', async () => {
    const file = makeFile('笔记/c.md')
    // 内层高亮块被外层吞作内容，扫描只产出外层块；内层锚点本身仍有主 → 保留
    const content = [
      '> [!highlight] outer',
      '> outer body',
      '> > [!highlight] inner',
      '> > inner body',
      '> > ^hl-1700000000-inner',
      '> ^hl-1700000000-outer',
      ''
    ].join('\n')
    const plugin = makePlugin(content, file)

    const r = await scanModifiedFiles(plugin, [
      blk('hl-1700000000-outer', '笔记/c.md'),
      blk('hl-1700000000-inner', '笔记/c.md')
    ])

    expect(r.removed).toEqual([])
  })
})
