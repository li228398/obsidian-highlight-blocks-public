import { applyBlockFilterToFiles, blockMatchesFilter } from '../../src/views/BrowseView/FileBrowseView'

/**
 * 浏览视图「主题 / 标签筛选下钻到块级」回归防护。
 *
 * 用户两次反馈的 bug：选中标签树里的某个标签（如「不漫游」共 5 个块）后，
 * 中间栏文档列表里每个文档显示的仍是**它自己的全部块数**（7/5/4/1/1），
 * 看起来像「含该标签的文档 = 整个文档的块都算命中」。
 * 根因是当时只筛了「哪些文档留下」，没把 blockCount / wordCount 换成匹配块的口径。
 */

const mkBlock = (id: string, filePath: string, tags: string[], content = '内容', theme = '') =>
  ({ id, filePath, tags, content, theme } as any)

describe('browse view: block-level filter', () => {
  // a.md：1 块且命中；b.md：3 块但只有 1 块命中；c.md：0 块命中
  const blocks = [
    mkBlock('hl-1', 'a.md', ['不漫游'], '一二三'),
    mkBlock('hl-2', 'b.md', ['不漫游'], '四五六七'),
    mkBlock('hl-3', 'b.md', ['其他']),
    mkBlock('hl-4', 'b.md', []),
    mkBlock('hl-5', 'c.md', ['其他']),
  ]
  const blocksByFile = new Map<string, any[]>()
  for (const b of blocks) {
    if (!blocksByFile.has(b.filePath)) blocksByFile.set(b.filePath, [])
    blocksByFile.get(b.filePath)!.push(b)
  }
  const files = [
    { filePath: 'a.md', blockCount: 1, wordCount: 3 },
    { filePath: 'b.md', blockCount: 3, wordCount: 10 },
    { filePath: 'c.md', blockCount: 1, wordCount: 5 },
  ]

  it('无筛选时原样返回（保持同一引用，不做无谓重建）', () => {
    expect(applyBlockFilterToFiles(files, blocksByFile, null, null)).toBe(files)
  })

  it('选中标签后：只保留含匹配块的文档', () => {
    const out = applyBlockFilterToFiles(files, blocksByFile, null, '不漫游')
    expect(out.map(f => f.filePath)).toEqual(['a.md', 'b.md']) // c.md 无匹配 → 剔除
  })

  it('数量按「匹配块」计，而不是文档的全部块数', () => {
    const out = applyBlockFilterToFiles(files, blocksByFile, null, '不漫游')
    const b = out.find(f => f.filePath === 'b.md')!
    // b.md 共 3 块但只有 1 块命中 → 必须显示 1（旧实现在这里显示 3，就是用户看到的 bug）
    expect(b.blockCount).toBe(1)
    // 字数同样只算命中块（'四五六七' = 4 字），而不是全量的 10
    expect(b.wordCount).toBe(4)
    expect(b.wordCount).toBeLessThan(files[1].wordCount)
  })

  it('父标签命中子标签的块（层级前缀匹配）', () => {
    const map = new Map([['d.md', [mkBlock('hl-x', 'd.md', ['联邦/erzhe1/123'])]]])
    const f = [{ filePath: 'd.md', blockCount: 1, wordCount: 2 }]
    expect(applyBlockFilterToFiles(f, map, null, '联邦')).toHaveLength(1)
    expect(applyBlockFilterToFiles(f, map, null, '联邦/erzhe1')).toHaveLength(1)
    expect(applyBlockFilterToFiles(f, map, null, '联邦/erzhe1/123')).toHaveLength(1)
    expect(applyBlockFilterToFiles(f, map, null, '欧洲')).toHaveLength(0)
  })

  it(':direct 只匹配标签本身，不吞子标签', () => {
    const map = new Map([['e.md', [mkBlock('hl-y', 'e.md', ['联邦/erzhe1'])]]])
    const f = [{ filePath: 'e.md', blockCount: 1, wordCount: 2 }]
    // 该块只有「联邦/erzhe1」，没有「联邦」本身 → :direct 不应命中
    expect(applyBlockFilterToFiles(f, map, null, '联邦:direct')).toHaveLength(0)
    expect(applyBlockFilterToFiles(f, map, null, '联邦')).toHaveLength(1)
  })

  it('主题筛选同样下钻到块级', () => {
    const map = new Map([['f.md', [
      mkBlock('hl-z1', 'f.md', [], 'x', '帝国'),
      mkBlock('hl-z2', 'f.md', [], 'y', '联邦'),
    ]]])
    const f = [{ filePath: 'f.md', blockCount: 2, wordCount: 2 }]
    const out = applyBlockFilterToFiles(f, map, '帝国', null)
    expect(out).toHaveLength(1)
    expect(out[0].blockCount).toBe(1)
  })

  it('主题 + 标签同时生效时是「与」关系', () => {
    const map = new Map([['g.md', [
      mkBlock('hl-a1', 'g.md', ['T'], 'x', '帝国'),
      mkBlock('hl-a2', 'g.md', ['其他'], 'y', '帝国'),
    ]]])
    const f = [{ filePath: 'g.md', blockCount: 2, wordCount: 2 }]
    const out = applyBlockFilterToFiles(f, map, '帝国', 'T')
    expect(out).toHaveLength(1)
    expect(out[0].blockCount).toBe(1)
  })

  it('结果按匹配块数降序（上游是按全部块数排的，换口径后必须重排）', () => {
    const map = new Map([
      ['g.md', [mkBlock('hl-p1', 'g.md', ['T'])]],
      ['h.md', [mkBlock('hl-p2', 'h.md', ['T']), mkBlock('hl-p3', 'h.md', ['T'])]],
    ])
    const f = [
      { filePath: 'g.md', blockCount: 1, wordCount: 1 },
      { filePath: 'h.md', blockCount: 2, wordCount: 2 },
    ]
    expect(applyBlockFilterToFiles(f, map, null, 'T').map(x => x.filePath)).toEqual(['h.md', 'g.md'])
  })

  it('blockMatchesFilter 基础行为', () => {
    const b = mkBlock('hl-m', 'm.md', ['联邦/erzhe1'])
    expect(blockMatchesFilter(b, null, null)).toBe(true)
    expect(blockMatchesFilter(b, null, '联邦')).toBe(true)
    expect(blockMatchesFilter(b, null, '联邦:direct')).toBe(false)
    expect(blockMatchesFilter(b, null, '欧洲')).toBe(false)
    expect(blockMatchesFilter(mkBlock('hl-n', 'n.md', ['T'], 'c', '帝国'), '帝国', null)).toBe(true)
    expect(blockMatchesFilter(mkBlock('hl-o', 'o.md', []), '帝国', null)).toBe(false)
  })
})
