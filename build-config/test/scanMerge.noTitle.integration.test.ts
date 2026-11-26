import { scanFileForBlocks } from '../../src/core/storage'
import { hasUserTitle, deriveFallbackTitle } from '../../src/core/blockTitle'
import { makeApp } from './fixtures'
import { TFile } from 'obsidian'

// 两块高亮块：第一块首行正常（可兜底），第二块首行超长（不兜底 → 标题空）
const SAMPLE_MD = `> [!highlight]
> 我的读书笔记
> 这是关于阅读方法的正文内容，用于验证兜底标题。
^hl-alpha

> [!highlight]
> 一段用于测试的超长标题内容这一行明显超过二十四个字符用来验证不会误当标题处理
> 正文第二段。
^hl-beta
`

function makeFile(path: string): TFile {
  const f = new TFile()
  f.path = path
  f.name = path.split('/').pop() as string
  f.extension = 'md'
  return f
}

/**
 * 锁死 2026-10-22 的跨模块副作用：标题兜底下沉到合并层后，`block.title` 几乎恒非空，
 * 若治理/筛选直接用 `!!block.title` 判断，noTitleCount 会变恒 0、筛子恒空。
 * 这里验证「合并层产出 → titleAuto → hasUserTitle → noTitleCount」整条链路正确。
 */
describe('扫描合并 → 标题兜底 → noTitleCount 数据流（2026-10-22 回归）', () => {
  it('无用户标题：每块 titleAuto=true，hasUserTitle=false，noTitleCount 不含兜底块', async () => {
    const app = makeApp()
    app.vault.read = async () => SAMPLE_MD
    const file = makeFile('笔记/A.md')
    const blocks = await scanFileForBlocks(app, file, {})
    expect(blocks.length).toBe(2)

    for (const b of blocks) {
      expect(b.titleAuto).toBe(true)
      expect(hasUserTitle(b)).toBe(false)
    }

    const normal = blocks.find((b) => b.content.includes('我的读书笔记'))!
    // 首行正常的块被正文首行兜底，且 title 就是兜底值（不是用户标题）
    expect(normal.title).toBe(deriveFallbackTitle(normal.content))
    expect(normal.title.length).toBeGreaterThan(0)

    const longOne = blocks.find((b) => b.content.includes('超长标题内容'))!
    // 2026-10-28（HZ-23 定案 B）：超长首行也兜底（截到句读），做到「块块有名」——
    // 但它仍是自动命名（titleAuto=true / hasUserTitle=false），治理层的「无标题」判断不变。
    expect(longOne.title.length).toBeGreaterThan(0)
    expect(longOne.titleAuto).toBe(true)

    // 两块都没用户标题 → noTitleCount 等于全量（这正是健康页该报的数字）
    const noTitleCount = blocks.filter((b) => !hasUserTitle(b)).length
    expect(noTitleCount).toBe(blocks.length)
  })

  it('用户给某块设标题后重扫：该块 titleAuto=false 保留标题，其余仍兜底', async () => {
    const app = makeApp()
    app.vault.read = async () => SAMPLE_MD
    const file = makeFile('笔记/A.md')

    const first = await scanFileForBlocks(app, file, {})
    const target = first.find((b) => b.content.includes('我的读书笔记'))!
    expect(target.titleAuto).toBe(true)
    expect(hasUserTitle(target)).toBe(false)

    // 模拟「用户在数据里给这块填了标题」后重扫
    const existing = { [target.id]: { title: '用户设的标题' } }
    const second = await scanFileForBlocks(app, file, existing)
    const again = second.find((b) => b.id === target.id)!
    expect(again.title).toBe('用户设的标题')
    expect(again.titleAuto).toBe(false)
    expect(hasUserTitle(again)).toBe(true)

    // 另一块（超长首行）仍无用户标题 → 仍计入 noTitleCount
    const other = second.find((b) => b.id !== target.id)!
    expect(other.titleAuto).toBe(true)
    expect(hasUserTitle(other)).toBe(false)

    const noTitleCount = second.filter((b) => !hasUserTitle(b)).length
    expect(noTitleCount).toBe(1)
  })
})
