/**
 * 搜索高亮工具：在已渲染的 DOM（含 Markdown 富文本）中高亮匹配文本。
 *
 * 设计要点：
 * - 用 DOM 后处理（walk text node + 包裹 <mark>）而非纯文本替换，
 *   这样 Markdown 渲染后的标题/列表/链接等结构都能保留，仅文字被高亮。
 * - 每次高亮前先清除上一次的高亮，避免重复嵌套。
 * - 支持字面量（默认）与正则（useRegex）两种模式，均大小写不敏感。
 */

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 根据搜索词构造大小写不敏感的全局匹配正则；非法正则自动回退为字面量 */
export function buildHighlightRegex(term: string, useRegex: boolean): RegExp | null {
  if (!term || !term.trim()) return null
  const make = (pattern: string): RegExp | null => {
    try {
      return new RegExp(pattern, 'gi')
    } catch {
      return null
    }
  }
  const regex = useRegex ? make(term) : make(escapeRegExp(term))
  // 正则模式非法（如未闭合括号）→ 回退字面量
  return regex ?? make(escapeRegExp(term))
}

const HIT_CLASS = 'hb-search-hit'

/** 清除容器内已有的搜索高亮（仅我们自己的 class，不影响页面原有 <mark>） */
export function clearHighlight(root: HTMLElement): void {
  const marks = root.querySelectorAll(`mark.${HIT_CLASS}`)
  marks.forEach((mark) => {
    const parent = mark.parentNode
    if (!parent) return
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark)
    parent.normalize()
  })
}

/**
 * 在 root 内遍历文本节点，把匹配 term 的片段包裹成 <mark class="hb-search-hit">。
 * 调用前会先 clearHighlight，保证可重复安全调用。
 */
export function applyHighlight(root: HTMLElement, term: string, useRegex: boolean): void {
  const regex = buildHighlightRegex(term, useRegex)
  if (!regex) return

  clearHighlight(root)

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const el = node.parentElement
      if (!el) return NodeFilter.FILTER_REJECT
      const tag = el.tagName
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'MARK') return NodeFilter.FILTER_REJECT
      // 已经在某个高亮 mark 内部（理论上已清掉，防御性）
      if (el.closest(`mark.${HIT_CLASS}`)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    }
  })

  const textNodes: Text[] = []
  let n: Node | null
  while ((n = walker.nextNode())) textNodes.push(n as Text)

  for (const node of textNodes) {
    const text = node.nodeValue || ''
    regex.lastIndex = 0
    if (!regex.test(text)) continue

    const frag = document.createDocumentFragment()
    let last = 0
    let m: RegExpExecArray | null
    regex.lastIndex = 0
    while ((m = regex.exec(text)) !== null) {
      const idx = m.index
      const match = m[0]
      if (match.length === 0) {
        regex.lastIndex++
        continue
      }
      if (idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)))
      const mark = document.createElement('mark')
      mark.className = HIT_CLASS
      mark.textContent = match
      frag.appendChild(mark)
      last = idx + match.length
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)))
    if (frag.childNodes.length) node.parentNode?.replaceChild(frag, node)
  }
}
