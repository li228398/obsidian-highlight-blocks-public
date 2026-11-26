import { App, TFile } from 'obsidian'

/** 解析文档内「## 引用来源」脚注区：返回区块行号、已有序号列表、最大序号、末条行号 */
export function parseFootnotes(content: string) {
  const lines = content.split('\n')
  let sectionIndex = -1
  const entries: { n: number; blockId: string }[] = []
  let lastEntryLine = -1
  let maxN = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (sectionIndex < 0) {
      if (/^##\s+引用来源\s*$/.test(line)) { sectionIndex = i; continue }
    } else {
      const m = /^\[(\d+)\]\s+.*?#\^([\w-]+)/.exec(line)
      if (m) {
        const n = parseInt(m[1], 10)
        entries.push({ n, blockId: m[2] })
        lastEntryLine = i
        if (n > maxN) maxN = n
      }
    }
  }
  return { sectionIndex, entries, lastEntryLine, maxN }
}

/** 取高亮块在其源文档中的完整祖先标题链（大纲路径），如「一级 › 二级 › 三级」 */
export function resolveHeadingChain(app: App, b: any): string {
  try {
    if (!b.filePath) return ''
    const af = app.vault.getAbstractFileByPath(b.filePath)
    if (!(af instanceof TFile)) return ''
    const cache = app.metadataCache.getFileCache(af as TFile)
    const heads = cache?.headings || []
    const blkLine = typeof b.lineNumber === 'number' ? b.lineNumber : -1
    const byLevel: Record<number, string> = {}
    for (const h of heads) {
      if (h.position.start.line < blkLine) byLevel[h.level] = h.heading
    }
    const chain: string[] = []
    for (let l = 1; l <= 6; l++) if (byLevel[l]) chain.push(byLevel[l])
    return chain.join(' › ')
  } catch (e) { return '' }
}

/** 构造单条脚注：[n] 《源文档》 › 大纲路径 · [[源文档#^id|标题]] */
export function buildFootnoteEntry(n: number, b: any, outline: string): string {
  const src = (b.fileName || String(b.filePath || '').split('/').pop() || '').replace(/\.md$/i, '')
  const label = (b.title || (b.content || '').slice(0, 20) || '块').replace(/[\r\n]/g, ' ')
  return `[${n}] 《${src}》${outline ? ' › ' + outline : ''} · [[${src}#^${b.id}|${label}]]`
}

/** 把一个或多个高亮块插入到 CodeMirror 编辑器光标处，并自动维护文末「## 引用来源」脚注清单。
 * 同一源块在本文复用同一 [n]；新块追加到脚注区。返回插入的角标与新增条数。
 * 写作台「插入/批量插入」与 main.tsx「拖拽入编辑器」共用此逻辑，保证脚注一致。 */
export function insertRefBlocksIntoEditor(app: App, editor: any, blocks: any[]): { marks: string[]; added: number } {
  if (!editor || typeof editor.getValue !== 'function') {
    return { marks: [], added: 0 }
  }
  const content = editor.getValue()
  const parsed = parseFootnotes(content)
  let nextN = parsed.maxN
  const marks: string[] = []
  const newEntries: string[] = []
  for (const b of blocks) {
    if (!b || !b.id) continue
    const ex = parsed.entries.find(e => e.blockId === b.id)
    let n: number
    if (ex) n = ex.n
    else {
      nextN += 1
      n = nextN
      newEntries.push(buildFootnoteEntry(n, b, resolveHeadingChain(app, b)))
    }
    marks.push('[' + n + ']')
  }
  if (marks.length === 0) return { marks, added: 0 }
  editor.replaceSelection(marks.join(' ') + ' ')
  if (newEntries.length) {
    if (parsed.sectionIndex >= 0) {
      const atLine = parsed.lastEntryLine >= 0 ? parsed.lastEntryLine : parsed.sectionIndex
      const ch = editor.getLine(atLine).length
      editor.replaceRange('\n' + newEntries.join('\n'), { line: atLine, ch })
    } else {
      const lastLine = editor.lastLine()
      const endCh = editor.getLine(lastLine).length
      const prefix = editor.getLine(lastLine).trim() !== '' ? '\n\n' : (content.endsWith('\n') ? '' : '\n')
      editor.replaceRange(prefix + '## 引用来源\n' + newEntries.join('\n') + '\n', { line: lastLine, ch: endCh })
    }
  }
  return { marks, added: newEntries.length }
}
