/**
 * 三插件字数口径共享件（`src/utils/wordCountCore.ts`）+ 高亮块各适配层的一致性护栏。
 *
 * 期望值全部写死：这些数字是三个插件共用的对外口径，改正则 / 改预处理必须当场暴露，
 * 不能靠「现算一遍再和自己比」蒙过去。
 */
import { describe, it, expect } from '@jest/globals'
import * as fs from 'fs'
import * as path from 'path'
import {
  countChineseChars,
  countEnglishWords,
  countWords,
  countTextWords,
  formatWordCount,
} from '../../src/utils/wordCountCore'
import { countCharacters } from '../../src/utils/helpers'
import { countTextChars } from '../../src/core/inboxService'
import { countCalloutWords, stripCalloutMeta } from '../../src/utils/calloutWordCount'

const CN12 = '一二三四五六七八九十百千' // 12 个汉字
const EN6 = 'alpha beta gamma delta epsilon zeta' // 6 个英文词

describe('wordCountCore · 三插件共享口径', () => {
  it('中文字符只数 \\u4e00-\\u9fa5，不含标点/数字/字母', () => {
    expect(countChineseChars(CN12)).toBe(12)
    expect(countChineseChars('中文，标点！123 abc')).toBe(4)
    expect(countChineseChars('')).toBe(0)
  })

  it('英文单词按 \\b\\w+\\b 计数，字母数字粘连算一个词', () => {
    expect(countEnglishWords(EN6)).toBe(6)
    expect(countEnglishWords('abc123 foo_bar')).toBe(2)
    expect(countEnglishWords('中文 123 456')).toBe(2) // 数字串各算一个词
  })

  it('countWords 两档口径互斥', () => {
    expect(countWords(CN12, 'chinese')).toBe(12)
    expect(countWords(EN6, 'chinese')).toBe(0)
    expect(countWords(EN6, 'english')).toBe(6)
    expect(countWords(CN12, 'english')).toBe(0)
  })

  it('countTextWords 混合 = 中文 + 英文（中英混排不低估）', () => {
    expect(countTextWords(`${CN12} ${EN6}`)).toBe(18)
    expect(countTextWords('中英 mixed 混排')).toBe(5)
  })

  it('formatWordCount 过万用万字、百万不保留小数', () => {
    expect(formatWordCount(0)).toBe('')
    expect(formatWordCount(9999)).toBe('9999 字')
    expect(formatWordCount(10000)).toBe('1.0 万字')
    expect(formatWordCount(1000000)).toBe('100 万字')
  })
})

describe('高亮块适配层与共享件同源', () => {
  it('countCharacters：纯正文与共享件逐字对齐', () => {
    expect(countCharacters(`${CN12} ${EN6}`)).toBe(18)
    expect(countCharacters('**加粗** 内容')).toBe(4)
    expect(countCharacters('[标题](https://example.com)')).toBe(2)
    expect(countCharacters('')).toBe(0)
  })

  it('countTextChars（收件箱）：既有样例数字不变', () => {
    expect(countTextChars('中文五个字符')).toBe(6)
    expect(countTextChars('hello world')).toBe(2)
    expect(countTextChars('中英 mixed 混排')).toBe(5)
    expect(countTextChars(null)).toBe(0)
  })

  it('countCalloutWords：剥掉锚点/标签/元数据后再计数', () => {
    expect(countCalloutWords(`${CN12} ${EN6}`)).toBe(18)
    // 锚点行、#标签、[元数据::] 都不算正文
    expect(countCalloutWords(`${EN6} ^hl-1700000000-abc12`)).toBe(6)
    expect(countCalloutWords(`${CN12} #标签 [theme:: 主题A]`)).toBe(12)
    // 预处理只做剥离，不动正文
    expect(stripCalloutMeta('正文 ^hl-1-abc')).toBe('正文')
  })
})

describe('字数实现唯一性（源码级护栏）', () => {
  const src = path.join(__dirname, '../../src')
  const read = (p: string) => fs.readFileSync(path.join(src, p), 'utf8')

  it('helpers / 写作台 / 收件箱都委托 countTextWords，不再自写计数正则', () => {
    expect(read('utils/helpers.ts')).toContain('countTextWords(cleaned)')
    expect(read('views/WritingDeskView/WritingDeskView.tsx')).toContain('return countTextWords(text)')
    expect(read('core/inboxService.ts')).toContain('return countTextWords(cleaned)')
    expect(read('utils/calloutWordCount.ts')).toContain('return countTextWords(stripCalloutMeta(raw))')
  })

  it('计数正则只允许出现在共享件里（防止再长出一套）', () => {
    const files = [
      'utils/helpers.ts',
      'views/WritingDeskView/WritingDeskView.tsx',
      'views/FieldManorView/FieldManorView.tsx',
      'core/inboxService.ts',
      'utils/calloutWordCount.ts',
    ]
    for (const f of files) {
      expect(read(f)).not.toMatch(/match\(\/\[\\u4e00/)
    }
  })

  it('侧栏展开按钮与底部统计共用语义字数，不拿截断长度当字数', () => {
    const s = read('views/SidebarView/ThemeSidebarView.tsx')
    expect(s).toContain('展开（${wordCount} 字）')
    expect(s).not.toContain('展开（${clip.total} 字）')
  })
})
