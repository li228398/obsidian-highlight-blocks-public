import {
  findAnchorLine,
  findCalloutStart,
  findCalloutEnd,
  collectBefore,
  collectAfter,
  sectionPathOf,
} from '../../src/cache/snapshotPublisher'

const DOC = [
  '# 第二章 地方分权',
  '',
  '## 2.1 欧洲现代地方分权',
  '',
  '前文第一段。',
  '前文第二段。',
  '',
  '> [!highlight]- 我的标题',
  '> 正文第一行',
  '> 正文第二行',
  '> ^hl-1789513182-ydz20',
  '',
  '后文第一段。',
  '后文第二段。',
].join('\n')

describe('快照 · 锚点定位（只认 ^hl-xxx，不用行号猜）', () => {
  const lines = DOC.split('\n')

  it('能按 id 找到锚点行', () => {
    expect(findAnchorLine(lines, 'hl-1789513182-ydz20')).toBe(10)
  })

  it('找不到的块返回 -1，绝不猜位置', () => {
    expect(findAnchorLine(lines, 'hl-0000000000-nope')).toBe(-1)
  })

  it('向上回溯到 callout 起点、向下合并 callout 行', () => {
    const anchor = findAnchorLine(lines, 'hl-1789513182-ydz20')
    expect(findCalloutStart(lines, anchor)).toBe(7)
    expect(findCalloutEnd(lines, anchor)).toBe(10)
  })

  it('上下文取前后各 3 行，且不把别的块锚点当正文', () => {
    const anchor = findAnchorLine(lines, 'hl-1789513182-ydz20')
    const start = findCalloutStart(lines, anchor)
    const end = findCalloutEnd(lines, anchor)
    expect(collectBefore(lines, start)).toBe('前文第一段。\n前文第二段。')
    expect(collectAfter(lines, end)).toBe('后文第一段。\n后文第二段。')
  })

  it('章节路径从外到内，最多 3 层', () => {
    const anchor = findAnchorLine(lines, 'hl-1789513182-ydz20')
    const start = findCalloutStart(lines, anchor)
    expect(sectionPathOf(lines, start)).toEqual(['第二章 地方分权', '2.1 欧洲现代地方分权'])
  })

  it('没有标题时章节路径为空数组', () => {
    const plain = ['正文', '> [!highlight]', '> 内容', '> ^hl-1-abc'].join('\n').split('\n')
    const anchor = findAnchorLine(plain, 'hl-1-abc')
    expect(anchor).toBe(3)
    expect(sectionPathOf(plain, findCalloutStart(plain, anchor))).toEqual([])
  })
})
