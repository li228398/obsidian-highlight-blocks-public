import { useState } from 'react'
import { HighlightBlock } from '../types'

interface TagRelatedBlocksProps {
  /** 高亮块库全部块 */
  blocks: HighlightBlock[]
  /** 当前将写入文档的标签（已去重，不含 # 前缀） */
  tags: string[]
  /** 排除的块（编辑时排除自身，避免把自己列进去） */
  excludeBlockId?: string
  tagColors?: Record<string, string>
  /** 点击某个相关块时的跳转：filePath / lineNumber / blockId */
  onNavigate: (filePath: string, lineNumber: number, blockId: string) => void
  /** 最多展示几条，超出折叠 */
  max?: number
  /** 默认折叠（用于创建/编辑模态，降低整体高度）；自带可点击标题展开 */
  defaultCollapsed?: boolean
}

function stripInlineTags(text: string): string {
  return (text || '').replace(/#[^\s#]+/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * 包含所选标签的高亮块预览：在创建/编辑弹窗底部展示「其它高亮块中，
 * 含有当前所选任意标签的块」，便于在保存前查看关联内容。
 * 任一标签命中即纳入（并集语义）。
 */
export function TagRelatedBlocks({
  blocks,
  tags,
  excludeBlockId,
  tagColors = {},
  onNavigate,
  max = 6,
  defaultCollapsed = false
}: TagRelatedBlocksProps) {
  const lowerTags = tags.map(t => t.toLowerCase()).filter(Boolean)
  const [open, setOpen] = useState(!defaultCollapsed)

  if (lowerTags.length === 0) {
    return (
      <div style={{ fontSize: 13, color: 'var(--text-faint)', fontStyle: 'italic', padding: '4px 0' }}>
        选择或输入标签后，这里会显示包含这些标签的其它高亮块
      </div>
    )
  }

  const related = (blocks || []).filter(
    b => b.id !== excludeBlockId && (b.tags || []).some(t => lowerTags.includes(t.toLowerCase()))
  )

  if (related.length === 0) {
    return (
      <div style={{ fontSize: 13, color: 'var(--text-faint)', fontStyle: 'italic', padding: '4px 0' }}>
        没有其它高亮块包含所选标签
      </div>
    )
  }

  const shown = related.slice(0, max)

  return (
    <div>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-normal)',
          padding: '4px 0', userSelect: 'none'
        }}
      >
        <span>包含标签的相关高亮块（{related.length} 个）{defaultCollapsed && !open ? ' · 点击展开' : ''}</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto', marginTop: 6 }}>
        {shown.map(b => {
          const snippet = stripInlineTags(b.content).substring(0, 90) || '（无正文）'
          return (
            <div
              key={b.id}
              onClick={() => onNavigate(b.filePath, b.lineNumber ?? 0, b.id)}
              style={{
                cursor: 'pointer',
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'var(--background-secondary)',
                border: '1px solid var(--background-modifier-border)'
              }}
            >
              <div style={{
                fontSize: 13, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 4,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
              }}>
                {b.title || (b.content || '').substring(0, 40) || '未命名'}
              </div>
              <div style={{
                fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5,
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
              }}>
                {snippet}
              </div>
              {(b.tags || []).length > 0 && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                  {b.tags.slice(0, 8).map(t => {
                    const c = tagColors[t] || 'var(--color-accent)'
                    return (
                      <span
                        key={t}
                        style={{
                          display: 'inline-flex', alignItems: 'center', padding: '1px 8px',
                          borderRadius: 10, background: `${c}1f`, color: c,
                          border: `1px solid ${c}55`, fontSize: 11
                        }}
                      >
                        #{t}
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
      )}
    </div>
  )
}
