import { HighlightBlock } from '../types'
import { TagRelatedBlocks } from './TagRelatedBlocks'

interface Props {
  /** 当前高亮块（取其 tags 作为筛选条件） */
  block: HighlightBlock
  /** 高亮块库全部块 */
  blocks: HighlightBlock[]
  tagColors?: Record<string, string>
  onNavigate: (filePath: string, lineNumber: number, blockId: string) => void
}

/**
 * 「包含标签的相关高亮块」独立模态：复用 TagRelatedBlocks，
 * 不折叠、最多展示 20 条，点击任意块跳转。
 */
export function RelatedBlocksModal({ block, blocks, tagColors = {}, onNavigate }: Props) {
  const tags = block.tags || []
  return (
    <div style={{ padding: '4px 2px' }}>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.6 }}>
        基于该高亮块的 {tags.length} 个标签
        {tags.length > 0 && (
          <span style={{ marginLeft: 6 }}>
            {tags.slice(0, 12).map(t => (
              <span key={t} style={{ color: 'var(--color-accent)' }}>#{t} </span>
            ))}
          </span>
        )}
      </div>
      <TagRelatedBlocks
        blocks={blocks}
        tags={tags}
        excludeBlockId={block.id}
        tagColors={tagColors}
        onNavigate={onNavigate}
        max={20}
        defaultCollapsed={false}
      />
    </div>
  )
}
