/**
 * 引用视图的块卡片 —— 从 `RefBlockListPanel` 里抽出来的可复用展示组件（HZ-20）。
 *
 * 设计意图（技术储备）：
 *  - **只负责"长什么样"**：主题名 / 热度 / 引用次数 / 工坊徽标 / 正文预览（可高亮搜索词）/ 标签 / 文件名 + 日期 / 分割线。
 *  - **不碰任何业务**：选中、跳转、打开详情都只通过回调传出去；组件内部不读 plugin、不读 vault、不发请求。
 *  - 视觉与原内联实现逐条对齐（用户认可的就是这套观感），因此样式仍走内联，只在最外层加 `hl-ref-block-card`
 *    作为后续换肤/复用的挂点。
 *
 * 复用示例：
 * ```tsx
 * <RefBlockCard block={b} referenceCount={3} heat={30} searchText={q} onSelect={setSelected} />
 * ```
 */
import React from 'react'
import { HighlightedText } from './HighlightedText'
import { formatDate } from '../utils/helpers'
import { safeTags } from '../core/schemaGuards'
import { getHeatColor } from '../views/ReferenceManagerView/utils/referenceHeat'
import type { HighlightBlock } from '../types'

export interface RefBlockCardProps {
  /** 要高亮块对象；只用到 id / theme / content / tags / fileName / createdAt */
  block: HighlightBlock | any
  /** 当前选中（底色变深） */
  selected?: boolean
  /** 手机端：点击直接推进详情页 */
  isMobile?: boolean
  /** 搜索词：给出的正文里命中片段会高亮 */
  searchText?: string
  /** 被引用次数（0 显示「未被引用」） */
  referenceCount?: number
  /** 热度 0–100；不传则按 referenceCount 现算 */
  heat?: number
  /** 覆盖热度配色（默认按热度分绿/黄/红） */
  heatColor?: string
  /** 已被工坊产物用过 → 打「🛠 工坊」徽标 */
  workshopUsed?: boolean
  /** 是否为整列表最后一条：决定底部留白与分割线 */
  isLast?: boolean
  onSelect?: (block: any) => void
  /** 选中后是否自动推进详情（手机端常用） */
  onOpenDetail?: () => void
  /** 额外类名（换肤/埋点用） */
  className?: string
}

export function RefBlockCard({
  block,
  selected = false,
  isMobile = false,
  searchText = '',
  referenceCount = 0,
  heat,
  heatColor,
  workshopUsed = false,
  isLast = false,
  onSelect,
  onOpenDetail,
  className = '',
}: RefBlockCardProps) {
  const heatValue = typeof heat === 'number' ? heat : Math.min(100, Math.round((referenceCount / 10) * 100))
  const heatTint = heatColor ?? getHeatColor(heatValue)
  const tags = safeTags(block)
  const activate = () => {
    onSelect?.(block)
    if (isMobile) onOpenDetail?.()
  }

  return (
    <div
      id={block?.id ? `ref-block-${block.id}` : undefined}
      className={`hl-ref-block-card${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={activate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          activate()
        }
      }}
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        backgroundColor: selected ? 'var(--background-modifier-active)' : 'transparent',
        cursor: 'pointer',
        transition: 'all 0.15s ease',
        textAlign: 'left',
        marginBottom: isLast ? '16px' : '0',
        borderRadius: '4px',
        marginLeft: '-4px',
        marginRight: '-4px',
        padding: '4px',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = selected ? 'var(--background-modifier-active)' : 'var(--background-modifier-hover)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = selected ? 'var(--background-modifier-active)' : 'transparent'
      }}
    >
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
        {/* 1. 主题 + 热度 + 引用次数 + 工坊徽标 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%', marginBottom: '4px' }}>
          <div
            style={{
              fontSize: '18px',
              fontWeight: 600,
              color: 'var(--text-normal)',
              lineHeight: 1.3,
              maxWidth: '65%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {String(block?.theme?.name ?? block?.theme ?? '无主题')}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: '12px', fontWeight: 500, color: heatTint }}
              title="热度：真实被引用次数换算，0–100（10 次封顶）；绿=少量 / 黄=中等 / 红=高频，无引用为 0"
            >
              <span>🔥</span>
              <span>{heatValue}</span>
            </div>

            <div
              style={{
                fontSize: '12px',
                fontWeight: 400,
                color: 'var(--text-muted)',
                backgroundColor: 'transparent',
                border: '1px solid var(--background-modifier-border)',
                borderRadius: '4px',
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              {referenceCount > 0 ? `×${referenceCount}` : '未被引用'}
            </div>

            {workshopUsed && (
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 400,
                  color: 'var(--text-muted)',
                  backgroundColor: 'rgba(168,85,247,.12)',
                  border: '1px solid rgba(168,85,247,.35)',
                  borderRadius: '4px',
                  padding: '1px 6px',
                  flexShrink: 0,
                }}
                title="已被知识工坊的合成产物（文章 / 短文）用过"
              >
                🛠 工坊
              </div>
            )}
          </div>
        </div>

        {/* 2. 正文预览（3 行截断，搜索词高亮） */}
        <div
          style={{
            fontSize: '14px',
            fontWeight: 400,
            color: 'var(--text-muted)',
            lineHeight: 1.4,
            marginBottom: '8px',
            maxHeight: '58.8px',
            overflow: 'hidden',
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            wordBreak: 'break-word',
            whiteSpace: 'pre-wrap',
          }}
        >
          {searchText ? (
            <HighlightedText text={String(block?.content || '')} searchTerm={searchText} />
          ) : (
            String(block?.content || '')
          )}
        </div>

        {/* 3. 标签 */}
        {tags.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {tags.map((tag: string, tagIndex: number) => (
              <span
                key={tagIndex}
                style={{
                  fontSize: '14px',
                  fontWeight: 400,
                  color: 'var(--text-muted)',
                  backgroundColor: 'transparent',
                  border: '1px solid var(--background-modifier-border)',
                  borderRadius: '6px',
                  padding: '2px 8px',
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* 4. 文件名 + 日期 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: isLast ? '0' : '12px' }}>
          <span
            style={{
              fontSize: '13px',
              fontWeight: 400,
              color: 'var(--text-muted)',
              maxWidth: '50%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {String(block?.fileName || '')}
          </span>
          <span style={{ fontSize: '13px', fontWeight: 400, color: 'var(--text-faint)' }}>・</span>
          <span style={{ fontSize: '13px', fontWeight: 400, color: 'var(--text-faint)' }}>{formatDate(block?.createdAt)}</span>
        </div>

        {/* 5. 分割线 */}
        {!isLast && (
          <div
            style={{
              width: '85%',
              margin: '0 auto 12px auto',
              height: '1px',
              backgroundColor: 'var(--background-modifier-border)',
            }}
          />
        )}
      </div>
    </div>
  )
}
