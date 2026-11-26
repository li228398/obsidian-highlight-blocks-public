import { describe, it, expect } from '@jest/globals'

import { parseTasks, parseImages } from '../../src/services/memoriaStore'

describe('parseTasks（闪念正文里的 - [ ] 任务）', () => {
  it('识别未完成 / 已完成，并记录正文行号', () => {
    const tasks = parseTasks('买牛奶\n- [ ] 写周报\n- [x] 交房租\n  - [ ] 子任务')
    expect(tasks.map((t) => [t.index, t.done, t.text])).toEqual([
      [1, false, '写周报'],
      [2, true, '交房租'],
      [3, false, '子任务'],
    ])
  })

  it('正文里没有任务时返回空数组', () => {
    expect(parseTasks('今天天气不错 #灵感')).toEqual([])
  })

  it('不把普通无序列表误判成任务', () => {
    expect(parseTasks('- 只是个列表项')).toEqual([])
  })
})

describe('parseImages（闪念正文里的图片嵌入）', () => {
  it('同时支持 wiki 嵌入与 markdown 嵌入', () => {
    const imgs = parseImages('看图 ![[附件/a.png|200]] 还有 ![](附件/b%20c.png)')
    expect(imgs.map((i) => i.target)).toEqual(['附件/a.png', '附件/b c.png'])
  })

  it('没有图片时返回空数组', () => {
    expect(parseImages('纯文字闪念')).toEqual([])
  })

  it('不把普通 wiki 链接（无 ! 前缀）误判为图片', () => {
    expect(parseImages('参见 [[某笔记]]')).toEqual([])
  })
})
