/**
 * 矿脉内容质量过滤单测（2026-10-17，来自用户真实库的噪音样本）
 */

import { isProseWorthy, linkRatio, MIN_CANDIDATE_CHARS } from '../../src/services/mining/fingerprint'
import { DEFAULT_EXCLUDE_PATH_PATTERNS } from '../../src/services/mining/miningService'

const prose = '枢密院的议事规则并非成文，而是靠三代的默契维持；一旦有人试图把默契写成条文，这套平衡就会立刻失效。'

describe('内容质量过滤', () => {
  it('正常散文通过', () => {
    expect(isProseWorthy(prose)).toBe(true)
  })

  it('链接串（收藏页/索引页的列表项）被拦掉', () => {
    const linkList = '- [[6民本与皇权与贵族王权/6.4民本思想/6.4.1民本/6.4.1.5民本#杨阳、賴伯然｜传统民本论的起源、理论构建与双重面相]] - [[1城市规划包括其它杂谈/1.14城市资源配置#刘红芹｜城市层级、融资能力与都市圈…]]'
    expect(isProseWorthy(linkList)).toBe(false)
  })

  it('分隔线与纯符号行被拦掉', () => {
    expect(isProseWorthy('---')).toBe(false)
    expect(isProseWorthy('=== ***')).toBe(false)
  })

  it('元数据脚注（最后更新 / 共 N 条收藏）被拦掉', () => {
    expect(isProseWorthy('--- *最后更新：2026/10/17 15:09:17 · 共 9 条收藏*')).toBe(false)
    expect(isProseWorthy('*最后更新：2026/10/17 15:09:17 · 共 9 条收藏*')).toBe(false)
  })

  it('过短段落被拦掉', () => {
    expect(isProseWorthy('太短了')).toBe(false)
    expect(isProseWorthy('x'.repeat(MIN_CANDIDATE_CHARS - 1))).toBe(false)
  })

  it('正文里带一两个链接不算链接串', () => {
    const withLink = '这件事的来龙去脉见 [[笔记A/索引]]，但真正的转折点发生在第二年春天，此后再没有人提起那次会议。'
    expect(isProseWorthy(withLink)).toBe(true)
  })

  it('linkRatio 数值合理', () => {
    expect(linkRatio(prose)).toBe(0)
    expect(linkRatio('[[a/b/c/d/e/f/g]]')).toBeGreaterThan(0.5)
  })
})

describe('路径排除', () => {
  const hit = (p: string) => DEFAULT_EXCLUDE_PATH_PATTERNS.some(re => re.test(p))

  it('排除隐藏目录、本插件对话日志、模板目录', () => {
    expect(hit('.obsidian/plugins/x/data.json.md')).toBe(true)
    expect(hit('0高亮块插件对话记录日志/260725.md')).toBe(true)
    expect(hit('模板/日记模板.md')).toBe(true)
  })

  it('正常笔记不误伤', () => {
    expect(hit('2.1封建/草稿/枢密院.md')).toBe(false)
    expect(hit('0 收件箱/2026-10-17.md')).toBe(false)
    expect(hit('我的模板笔记.md')).toBe(false) // 只有整段是"模板"目录才排除
  })
})
