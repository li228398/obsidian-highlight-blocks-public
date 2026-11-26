import React from 'react'
import { buildHighlightRegex } from '../utils/highlight'

interface Props {
  text: string
  searchTerm: string
  useRegex?: boolean
}

/**
 * 纯文本搜索高亮（用于非 Markdown 渲染的上下文，如引用列表预览）。
 * 注意：带 Markdown 的内容请改用 MarkdownContent 的 highlight 属性，以保留富文本结构。
 * 这里复用 utils/highlight 的 buildHighlightRegex，避免原版全局正则 .test 的 lastIndex 状态 bug。
 */
export function HighlightedText({ text, searchTerm, useRegex = false }: Props) {
  const regex = buildHighlightRegex(searchTerm, useRegex)
  if (!regex) return <>{text}</>

  const parts: React.ReactNode[] = []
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
    if (idx > last) parts.push(<span key={parts.length}>{text.slice(last, idx)}</span>)
    parts.push(
      <mark key={parts.length} className="hb-search-hit">
        {match}
      </mark>
    )
    last = idx + match.length
  }
  if (last < text.length) parts.push(<span key={parts.length}>{text.slice(last)}</span>)

  return <>{parts}</>
}
