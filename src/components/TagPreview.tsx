import { HighlightBlock } from '../types'

interface TagPreviewProps {
  /** 将写入文档的最终标签（已去重，不含 # 前缀） */
  tags: string[]
  tagColors?: Record<string, string>
}

/**
 * 标签预览：展示创建/编辑高亮块时「最终将写入文档」的标签集合
 * （快速选择的标签 + 正文中内联输入的 #标签，合并去重）。
 * 只读展示，便于用户在保存前确认。
 */
export function TagPreview({ tags, tagColors = {} }: TagPreviewProps) {
  if (!tags || tags.length === 0) {
    return (
      <div style={{ fontSize: 13, color: 'var(--text-faint)', padding: '4px 0', fontStyle: 'italic' }}>
        无标签（保存后不会写入 #标签）
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '4px 0' }}>
      {tags.map(t => {
        const c = tagColors[t] || 'var(--color-accent)'
        return (
          <span
            key={t}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px 10px',
              borderRadius: 12,
              background: `${c}1f`,
              color: c,
              border: `1px solid ${c}55`,
              fontSize: 13
            }}
          >
            #{t}
          </span>
        )
      })}
    </div>
  )
}
