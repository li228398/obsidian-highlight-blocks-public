import { describe, it, expect } from '@jest/globals'
import { findCalloutAnchorLine } from '../../src/services/locationService'

/** 用真实文件 `读书-08.md` 的形状做夹具：连续 callout，每块 2~5 行正文 */
const FILE = [
  '# 读书-08',                                        // 0
  '',                                                 // 1
  '> [!highlight-帝国]',                              // 2
  '> 与上周笔记呼应',                                  // 3
  '> #种子数据/读书 #摘录',                            // 4
  '> ^hl-1785158264-vrlxh',                           // 5
  '',                                                 // 6
  '> [!highlight-联邦]',                              // 7
  '> [title:: 测试]',                                 // 8
  '> 暂存的想法',                                      // 9
  '> #种子数据/读书 #摘录',                            // 10
  '> ^hl-1754248517-w6p8e',                           // 11
  '',                                                 // 12
  '> [!highlight-帝国]',                              // 13
  '> 正文',                                            // 14
  '> ^hl-1781818673-70pea',                           // 15
]

const getLine = (i: number) => FILE[i] ?? ''

describe('findCalloutAnchorLine（文档内点击定位）', () => {
  it('第一个 callout：命中自己的锚点', () => {
    expect(getLine(findCalloutAnchorLine(getLine, 2, FILE.length))).toBe('> ^hl-1785158264-vrlxh')
  })

  it('第二个 callout：不能命中上一个块的锚点（旧 bug：总是选中上一个）', () => {
    const line = findCalloutAnchorLine(getLine, 7, FILE.length)
    expect(getLine(line)).toBe('> ^hl-1754248517-w6p8e')
    expect(line).not.toBe(5)
  })

  it('第三个 callout：同样只认自己（上一块锚点只隔 2 行也不许借用）', () => {
    expect(getLine(findCalloutAnchorLine(getLine, 13, FILE.length))).toBe('> ^hl-1781818673-70pea')
  })

  it('callout 结束后不再越界扫描：无锚点时返回 -1（宁可解析失败，也不写错块）', () => {
    const broken = ['> [!highlight-帝国]', '> 正文没有锚点', '', '> [!highlight-联邦]', '> ^hl-1785158264-vrlxh']
    const g = (i: number) => broken[i] ?? ''
    expect(findCalloutAnchorLine(g, 0, broken.length)).toBe(-1)
  })

  it('区间内多个锚点时取最后一个（本块锚点永远在末尾）', () => {
    const weird = ['> [!highlight-帝国]', '> ^hl-1111-aaaaa', '> 正文', '> ^hl-2222-bbbbb']
    const g = (i: number) => weird[i] ?? ''
    expect(g(findCalloutAnchorLine(g, 0, weird.length))).toBe('> ^hl-2222-bbbbb')
  })

  it('两个 callout 紧邻且中间没有空行时，不能借下一块的锚点', () => {
    const adjacent = [
      '> [!highlight-帝国]',   // 0
      '> 正文',                // 1
      '> ^hl-1111-aaaaa',      // 2
      '> [!highlight-联邦]',   // 3 ← 同层下一个 callout
      '> ^hl-2222-bbbbb',      // 4
    ]
    const g = (i: number) => adjacent[i] ?? ''
    expect(findCalloutAnchorLine(g, 0, adjacent.length)).toBe(2)
  })
})
