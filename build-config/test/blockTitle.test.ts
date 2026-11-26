import { describe, it, expect } from '@jest/globals'
import { dedupeTitleFromContent, normalizeTitleLine, splitCardTitleAndBody, deriveFallbackTitle, hasUserTitle } from '../../src/core/blockTitle'

describe('normalizeTitleLine', () => {
  it('剥离引用符 / ATX 标题符 / 整行强调符', () => {
    expect(normalizeTitleLine('  123  ')).toBe('123')
    expect(normalizeTitleLine('> 123')).toBe('123')
    expect(normalizeTitleLine('## 123')).toBe('123')
    expect(normalizeTitleLine('**123**')).toBe('123')
    expect(normalizeTitleLine('__123__')).toBe('123')
  })

  it('脏数据不炸：null / undefined / 数字', () => {
    expect(normalizeTitleLine(null)).toBe('')
    expect(normalizeTitleLine(undefined)).toBe('')
    expect(normalizeTitleLine(123)).toBe('123')
  })
})

describe('dedupeTitleFromContent', () => {
  it('正文首行与标题相同时剥除该行（标题只显示一次）', () => {
    const r = dedupeTitleFromContent('123', '123\n精英在国家领导人的产生中起着至关重要的作用')
    expect(r.deduped).toBe(true)
    expect(r.content).toBe('精英在国家领导人的产生中起着至关重要的作用')
  })

  it('首行带 Markdown 装饰也算重复', () => {
    expect(dedupeTitleFromContent('123', '# 123\n正文').content).toBe('正文')
    expect(dedupeTitleFromContent('123', '**123**\n正文').content).toBe('正文')
  })

  it('跳过正文开头的空行再比对，并吃掉后续空行', () => {
    expect(dedupeTitleFromContent('标题', '\n\n标题\n\n\n正文').content).toBe('正文')
  })

  it('标题只是正文的前缀时不处理（防误吃数字）', () => {
    const raw = '123456 是编号'
    const r = dedupeTitleFromContent('123', raw)
    expect(r.deduped).toBe(false)
    expect(r.content).toBe(raw)
  })

  it('首行不等于标题时不改动正文', () => {
    const raw = '另一句话\n正文'
    const r = dedupeTitleFromContent('标题', raw)
    expect(r.deduped).toBe(false)
    expect(r.content).toBe(raw)
  })

  it('剥离后正文为空则保留原文（宁可重复也不留空白卡片）', () => {
    const raw = '只有标题'
    const r = dedupeTitleFromContent('只有标题', raw)
    expect(r.deduped).toBe(false)
    expect(r.content).toBe(raw)
  })

  it('标题为空 / 脏数据一律原样返回', () => {
    expect(dedupeTitleFromContent('', '正文').content).toBe('正文')
    expect(dedupeTitleFromContent(null, '正文').content).toBe('正文')
    expect(dedupeTitleFromContent('标题', null).content).toBe('')
    expect(dedupeTitleFromContent(undefined, undefined).content).toBe('')
  })

  it('CRLF 与 LF 都能正确切行', () => {
    expect(dedupeTitleFromContent('标题', '标题\r\n正文').content).toBe('正文')
  })
})

describe('splitCardTitleAndBody（卡片标题/正文拆分）', () => {
  it('title 为空 → 首行当标题，且从正文里去掉（真实库 333/333 块都是这个形状）', () => {
    const r = splitCardTitleAndBody({
      title: '',
      content: '与上周笔记呼应\n联邦制的核心在于主权的分层配置。\n参议院席位均等。',
      tags: ['种子数据/研究'],
    })
    expect(r.title).toBe('与上周笔记呼应')
    expect(r.titleFromContent).toBe(true)
    expect(r.body).toBe('联邦制的核心在于主权的分层配置。\n参议院席位均等。')
  })

  it('末尾纯标签行不再渲染（标签由下方胶囊展示，避免显示两次）', () => {
    const r = splitCardTitleAndBody({
      title: '测试',
      content: '测试\n正文一句\n#种子数据/研究 #方法论',
      tags: ['种子数据/研究', '方法论'],
    })
    expect(r.title).toBe('测试')
    expect(r.body).toBe('正文一句')
  })

  it('末尾标签行里有不属于本块的标签 → 不当成元数据行，保留原文', () => {
    const raw = '正文\n#甲 #乙'
    const r = splitCardTitleAndBody({ title: '', content: raw, tags: ['甲'] })
    expect(r.body).toContain('#甲 #乙')
  })

  it('首行过长（像正文句子）→ 切到句读当标题，后半句留在正文（HZ-23 Q3-B）', () => {
    const long = '确认偏误最容易被自己的经验喂养，你越熟悉某条路径越难看见它的反面。'
    const r = splitCardTitleAndBody({ title: '', content: `${long}\n第二段` })
    expect(r.title).toBe('确认偏误最容易被自己的经验喂养')
    expect(r.titleFromContent).toBe(true)
    expect(r.body).toBe('你越熟悉某条路径越难看见它的反面。\n第二段')
  })

  it('首行超长且没有句读 → 硬截到 maxTitleLen 并补省略号，不再返回空标题', () => {
    const long = '这是一段明显超过二十四个字的正文首行内容用来验证不会误当标题处理'
    const r = splitCardTitleAndBody({ title: '', content: `${long}\n第二段` })
    expect(r.title).toBe(`${long.slice(0, 24)}…`)
    expect(r.body).toBe(`${long.slice(24)}\n第二段`)
  })

  it('首行是纯标签行 → 不提升为标题（该形态只会由手写标签造成，保留原文不动）', () => {
    const r = splitCardTitleAndBody({ title: '', content: '#种子数据/研究\n正文', tags: ['种子数据/研究'] })
    expect(r.title).toBe('')
    expect(r.body).toBe('#种子数据/研究\n正文')
  })

  it('有 title 且正文首行与标题重复 → 只显示一次', () => {
    const r = splitCardTitleAndBody({ title: '测试', content: '测试\n正文', tags: [] })
    expect(r.title).toBe('测试')
    expect(r.body).toBe('正文')
  })
})

describe('deriveFallbackTitle（扫描合并层兜底标题）', () => {
  it('取第一个非空行并归一（去引用符/标题符/空格）', () => {
    expect(deriveFallbackTitle('\n\n> ## 首行标题  \n正文')).toBe('首行标题')
  })

  it('过长 → 截断兜底（保证块块有名，不再返回空）', () => {
    const long = '这是一段明显超过二十四个字的正文首行内容用来验证不会误当标题处理'
    expect(deriveFallbackTitle(long)).toBe(`${long.slice(0, 24)}…`)
    expect(deriveFallbackTitle('确认偏误最容易被自己的经验喂养，后半句很长很长很长很长')).toBe('确认偏误最容易被自己的经验喂养')
  })

  it('纯标签行 / 空内容 → 不兜底（返回空串）', () => {
    expect(deriveFallbackTitle('#种子数据/研究\n正文')).toBe('')
    expect(deriveFallbackTitle('   \n\n')).toBe('')
    expect(deriveFallbackTitle(null)).toBe('')
    expect(deriveFallbackTitle(undefined)).toBe('')
  })
})

describe('hasUserTitle（用户是否真的设过标题）', () => {
  it('titleAuto 标记优先：true=兜底、false=用户标题', () => {
    expect(hasUserTitle({ title: '标题A', content: '正文', titleAuto: true })).toBe(false)
    expect(hasUserTitle({ title: '标题A', content: '标题A\n正文', titleAuto: false })).toBe(true)
  })

  it('titleAuto 缺失（老缓存）时按「是否等于首行兜底值」推断', () => {
    expect(hasUserTitle({ title: '首行标题', content: '首行标题\n正文' })).toBe(false)
    expect(hasUserTitle({ title: '我的标题', content: '首行标题\n正文' })).toBe(true)
  })

  it('空标题 / 脏数据 → false', () => {
    expect(hasUserTitle({ title: '', content: '正文' })).toBe(false)
    expect(hasUserTitle({ content: '正文' })).toBe(false)
    expect(hasUserTitle(null)).toBe(false)
  })

  it('首行过长兜底不出标题时，任何非空标题都算用户标题', () => {
    const long = '这是一段明显超过二十四个字的正文首行内容用来验证不会误当标题处理'
    expect(hasUserTitle({ title: long, content: `${long}\n第二段` })).toBe(true)
  })
})
