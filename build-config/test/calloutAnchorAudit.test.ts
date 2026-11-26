import { describe, it, expect } from '@jest/globals'
import { auditCalloutAnchors } from '../../src/core/calloutAnchorAudit'

describe('auditCalloutAnchors（锚点完整性静态审计）', () => {
  it('正常文档：callout 与锚点一一对应，无问题', () => {
    const lines = [
      '# 标题',
      '',
      '> [!highlight-帝国]',
      '> 正文一行',
      '> #摘录',
      '> ^hl-1785158264-vrlxh',
      '',
      '> [!highlight-联邦]',
      '> ',
      '> 正文二行',
      '> ^hl-1754248517-w6p8e',
    ]
    const a = auditCalloutAnchors(lines)
    expect(a.callouts).toBe(2)
    expect(a.anchors).toBe(2)
    expect(a.issues.length).toBe(0)
  })

  it('写了 callout 却没有锚点 → no-anchor（这类块对视图完全隐形）', () => {
    const lines = [
      '> [!highlight-帝国]',
      '> 正文',
      '> #摘录',
      '',
      '> [!highlight-联邦]',
      '> ^hl-1754248517-w6p8e',
    ]
    const a = auditCalloutAnchors(lines)
    expect(a.issues.filter(i => i.kind === 'no-anchor').length).toBe(1)
    expect(a.issues[0].line).toBe(1)
  })

  it('同一个 callout 内两个锚点 → multi-anchor（解析二义）', () => {
    const lines = [
      '> [!highlight-帝国]',
      '> ^hl-1111-aaaaa',
      '> 正文',
      '> ^hl-2222-bbbbb',
    ]
    const a = auditCalloutAnchors(lines)
    expect(a.issues.filter(i => i.kind === 'multi-anchor').length).toBe(1)
  })

  it('不同 id 的相邻 callout 不报错（锚点归属按源码区间判定）', () => {
    const lines = [
      '> [!highlight-帝国]',
      '> 正文A',
      '> ^hl-1785158264-vrlxh',
      '',
      '> [!highlight-联邦]',
      '> 正文B',
      '> ^hl-1754248517-w6p8e',
    ]
    const a = auditCalloutAnchors(lines)
    expect(a.callouts).toBe(2)
    expect(a.issues.length).toBe(0)
  })

  it('重复 id 报警；但引用链接 / 正文提及不会误报', () => {
    const lines = [
      '> [!highlight-帝国]',
      '> 正文A',
      '> ^hl-1785158264-vrlxh',
      '',
      '> [!highlight-联邦]',
      '> 正文B',
      '> ^hl-1785158264-vrlxh',
      '',
      '这是引用：[[别的笔记#^hl-1785158264-vrlxh]]',
      '正文里也提一句 ^hl-1785158264-vrlxh 不算锚点',
    ]
    const a = auditCalloutAnchors(lines)
    const dups = a.issues.filter(i => i.kind === 'duplicate-id')
    expect(dups.length).toBe(1)
    expect(a.callouts).toBe(2) // 引用行不构成 callout
    expect(a.anchors).toBe(2)  // 只有整行锚点才算
  })
})
