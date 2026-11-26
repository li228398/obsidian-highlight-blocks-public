import { App } from 'obsidian'
import { renderMarkdownToElement, clearMarkdownCache } from '../../src/utils/renderMarkdown'
import { clearMarkdownRenderCache } from '../../src/components/MarkdownContent'

/**
 * 回归：删除正文尾部后，正文框显示新内容、预览/侧栏却还显示旧内容。
 * 根因是渲染缓存只取前 200 字做键，尾部改动命中了旧 DOM。
 */
describe('Markdown 渲染缓存失效', () => {
  const app = {} as App
  const head = '共同前缀文字'.repeat(40)

  beforeEach(() => clearMarkdownCache())

  it('前 200 字相同但尾部不同时，必须重新渲染', async () => {
    const oldText = `${head}\n旧尾部段落`
    const newText = `${head}\n新尾部段落`
    expect(oldText.slice(0, 200)).toBe(newText.slice(0, 200))

    const before = await renderMarkdownToElement(app, oldText, '')
    expect(before.textContent).toContain('旧尾部段落')

    const after = await renderMarkdownToElement(app, newText, '')
    expect(after.textContent).toContain('新尾部段落')
    expect(after.textContent).not.toContain('旧尾部段落')
  })

  it('统一清理入口可调用，且清理后仍可正常渲染', async () => {
    const text = `${head}\n清理后正文`
    await renderMarkdownToElement(app, text, '')
    expect(() => clearMarkdownRenderCache()).not.toThrow()
    const el = await renderMarkdownToElement(app, text, '')
    expect(el.textContent).toContain('清理后正文')
  })
})
