import React, { useState, useMemo } from 'react'
import { HighlightBlock } from '../types'

/**
 * 标签筛选数据节点（树形）。
 * - flat 模式只需 name / fullPath，count 字段可省略。
 * - tree 模式：父节点用 totalCount（含子标签总数）显示，子节点用 directCount（直接匹配数）。
 */
export interface TagFilterTag {
  name: string
  fullPath: string
  directCount?: number
  totalCount?: number
  children?: TagFilterTag[]
}

/**
 * 从块列表构建分级标签树（移植自 FlomoView 的原生实现，统一复用）。
 * 父标签的 totalCount 包含其所有子标签的块数；directCount 为直接匹配该标签的块数。
 */
export function buildTagTree(blocks: HighlightBlock[]): TagFilterTag[] {
  const allTags = [...new Set(blocks.flatMap(b => b.tags || []))]
  const tree: Record<string, any> = {}

  allTags.forEach(tag => {
    const parts = tag.split('/')
    let currentLevel = tree
    let fullPath = ''
    parts.forEach((part, index) => {
      fullPath = index === 0 ? part : `${fullPath}/${part}`
      const directCount = blocks.filter(b => b.tags && b.tags.includes(fullPath)).length
      if (!currentLevel[part]) {
        currentLevel[part] = { name: part, directCount, totalCount: directCount, children: {}, fullPath }
      } else {
        currentLevel[part].directCount = directCount
        currentLevel[part].totalCount = directCount
      }
      currentLevel = currentLevel[part].children
    })
  })

  const calculateTotalCount = (node: any): number => {
    let total = node.directCount
    if (node.children) {
      Object.values(node.children).forEach((child: any) => { total += calculateTotalCount(child) })
    }
    node.totalCount = total
    return total
  }
  Object.values(tree).forEach((root: any) => calculateTotalCount(root))

  const buildTreeArray = (node: Record<string, any>): TagFilterTag[] => {
    return Object.values(node)
      .filter((n: any) => n.totalCount > 0 || (n.children && Object.keys(n.children).length > 0))
      .map((n: any) => ({
        name: n.name,
        fullPath: n.fullPath,
        directCount: n.directCount,
        totalCount: n.totalCount,
        children: Object.keys(n.children).length > 0 ? buildTreeArray(n.children) : undefined
      }))
  }
  return buildTreeArray(tree)
}

interface TagFilterProps {
  /** 标签树（tree 模式）或扁平标签列表（flat 模式） */
  tags: TagFilterTag[]
  /** 当前选中的标签 fullPath（单选，null 表示全部）；tree 模式含 `${fullPath}:direct` 表示"仅直接匹配" */
  selected: string | null
  /** 选中回调，再次点击已选项返回 null（取消筛选） */
  onSelect: (fullPath: string | null) => void
  variant?: 'tree' | 'flat'
  /** tree 模式是否显示搜索框 */
  searchable?: boolean
  /** flat 模式最多展示的标签数 */
  maxVisible?: number
  /** flat 模式是否显示计数（tag.directCount / totalCount），如 `#tag (3)` */
  showCount?: boolean
  /** 视觉变体：default（Obsidian 原生配色）/ rococo（洛可可主题） */
  styleVariant?: 'default' | 'rococo'
  /** 标签色映射（tree 模式）。⚠️ 已废弃不再渲染：原先用于标签前的彩色 "#" 方块，
   *  在密集的树里是纯视觉噪音，已按用户要求移除。保留字段仅为兼容既有调用方，传了也不生效。 */
  tagColors?: Record<string, string>
  isMobile?: boolean
}

export function TagFilter({
  tags,
  selected,
  onSelect,
  variant = 'flat',
  searchable = false,
  maxVisible,
  showCount = false,
  styleVariant = 'default',
  isMobile = false
}: TagFilterProps) {
  const [expandedTags, setExpandedTags] = useState<Set<string>>(new Set())
  const [searchQuery, setSearchQuery] = useState('')

  const palette = (sel: boolean) => styleVariant === 'rococo'
    ? {
        bg: sel ? 'var(--hb-rococo-info-bg)' : 'var(--hb-rococo-cream)',
        fg: sel ? 'var(--hb-rococo-info)' : 'var(--hb-rococo-plum-ink)',
        border: sel ? 'var(--hb-rococo-info)' : 'var(--hb-rococo-border)',
        shadow: sel ? '0 2px 8px rgba(37, 99, 235, 0.2)' : '0 1px 3px rgba(0,0,0,0.04)'
      }
    : {
        bg: sel ? 'var(--color-accent)' : (variant === 'tree' ? 'transparent' : 'var(--background-secondary)'),
        fg: sel ? 'white' : 'var(--text-normal)',
        border: 'var(--background-modifier-border)',
        shadow: 'none'
      }

  const chipStyle = (sel: boolean, isFlat: boolean): React.CSSProperties => {
    const c = palette(sel)
    return {
      background: c.bg,
      color: c.fg,
      border: `1px solid ${c.border}`,
      borderRadius: isFlat ? '12px' : '8px',
      cursor: 'pointer',
      transition: 'all 0.2s ease',
      boxShadow: c.shadow
    }
  }

  // 搜索过滤（仅 tree 模式）
  const visibleTags = useMemo(() => {
    if (variant !== 'tree' || !searchable || !searchQuery.trim()) return tags
    const q = searchQuery.toLowerCase()
    const filterTree = (nodes: TagFilterTag[]): TagFilterTag[] => {
      // 显式标注返回类型：否则 `children: undefined` 会把元素推断成宽对象，后面的类型谓词不成立
      return nodes.map((node): TagFilterTag | null => {
        const matches = node.name.toLowerCase().includes(q) || node.fullPath.toLowerCase().includes(q)
        const filteredChildren = node.children ? filterTree(node.children) : []
        if (matches || filteredChildren.length > 0) {
          return { ...node, children: filteredChildren.length > 0 ? filteredChildren : undefined }
        }
        return null
      }).filter((n): n is TagFilterTag => n !== null)
    }
    return filterTree(tags)
  }, [tags, variant, searchable, searchQuery])

  // flat 截断
  const flatTags = useMemo(() => {
    if (variant !== 'flat' || !maxVisible) return tags
    return tags.slice(0, maxVisible)
  }, [tags, variant, maxVisible])

  if (variant === 'tree') {
    const renderNode = (node: TagFilterTag, depth = 0): React.ReactNode => {
      const hasChildren = !!node.children && node.children.length > 0
      const isExpanded = expandedTags.has(node.fullPath)
      const displayCount = hasChildren ? (node.totalCount ?? 0) : (node.directCount ?? 0)
      const isSelected = selected === node.fullPath

      // 层级视觉降噪（用户要求）：越深的标签字号越小、颜色越淡，避免子标签与父标签抢视觉焦点。
      // 同时**去掉标签前的紫色 "#" 图标** —— 每个标签一个彩色方块，在密集的树里是纯噪音，
      // 选中态仍由 chipStyle 的背景色区分，不影响可用性。
      // 注意：仅在未选中时套用层级颜色；选中时保留 chipStyle 的前景色，
      // 否则高亮底上会变成灰字（对比度不足）。
      const levelFontSize = depth === 0 ? 13 : depth === 1 ? 12 : 11
      const levelColor = depth === 0
        ? 'var(--text-normal)'
        : depth === 1 ? 'var(--text-muted)' : 'var(--text-faint)'

      // 层级前缀：用「灰色小短横随层级递增」替代已移除的紫色 # 方块，表达标签深度。
      // 不选 H1/H2 编号——那是「文档标题」语义，标签不是标题，编号会误导；
      // 也不靠把字变淡来体现层级（之前一度压到 text-faint 太淡，反而让层级「看不见」）。
      // 改用：缩进树线 + 字号递减 + 前缀短横数 三重信号。前缀字号小于标签、颜色比标签名更淡，不抢视觉。
      // depth0 无前缀；depth1/2/3+ 分别 1/2/3 个 em-dash（封顶 3 个，避免窄屏过长）。
      const levelMarker = depth === 0 ? null : (
        <span
          aria-hidden
          style={{
            color: 'var(--text-muted)',
            fontSize: '10px',
            lineHeight: 1,
            marginRight: '4px',
            flexShrink: 0,
            userSelect: 'none',
            letterSpacing: '-1px',
          }}
        >{'\u2014'.repeat(Math.min(depth, 3))}</span>
      )
      // （直接）节点挂在父标签的 children 里，逻辑上算子级，前缀按 depth+1
      const directMarker = (
        <span
          aria-hidden
          style={{
            color: 'var(--text-muted)',
            fontSize: '10px',
            lineHeight: 1,
            marginRight: '4px',
            flexShrink: 0,
            userSelect: 'none',
            letterSpacing: '-1px',
          }}
        >{'\u2014'.repeat(Math.min(depth + 1, 3))}</span>
      )

      const toggleExpand = (e: React.MouseEvent) => {
        e.stopPropagation()
        const next = new Set(expandedTags)
        if (isExpanded) next.delete(node.fullPath); else next.add(node.fullPath)
        setExpandedTags(next)
      }
      const select = (e: React.MouseEvent) => {
        e.stopPropagation()
        onSelect(selected === node.fullPath ? null : node.fullPath)
      }

      return (
        <div key={node.fullPath}>
          <div style={{
            ...chipStyle(isSelected, false),
            width: '100%', padding: isMobile ? '5px 8px' : (depth === 0 ? '8px 10px' : '6px 10px'),
            fontSize: levelFontSize, fontWeight: isSelected ? 600 : 400,
            color: isSelected ? undefined : levelColor,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none'
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, overflow: 'hidden' }} onClick={select}>
              {hasChildren && (
                <span onClick={toggleExpand} style={{
                  fontSize: '10px', opacity: 0.55, width: '14px', height: '28px', flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '5px',
                  cursor: 'pointer'
                }}>{isExpanded ? '▼' : '▶'}</span>
              )}
              {!hasChildren && <span style={{ width: '14px', flexShrink: 0 }} />}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={node.fullPath}>{levelMarker}{node.name}</span>
            </span>
            <span style={{ fontSize: depth === 0 ? '14px' : '13px', fontWeight: 600, opacity: 0.7, marginLeft: '12px', flexShrink: 0 }}>{displayCount}</span>
          </div>

          {hasChildren && isExpanded && (
            <div style={{
              marginLeft: '12px',
              paddingLeft: '8px',
              borderLeft: '1px solid var(--background-modifier-border)',
              marginTop: '1px'
            }}>
              {/* 直接使用父标签的块（:direct 节点）—— 视作子级，同样降噪 */}
              {node.directCount ? (
                <div key={`${node.fullPath}:direct`} style={{
                  ...chipStyle(selected === `${node.fullPath}:direct`, false),
                  width: '100%', padding: isMobile ? '5px 8px' : '6px 10px',
                  fontSize: depth === 0 ? 12 : 11,
                  fontWeight: selected === `${node.fullPath}:direct` ? 600 : 400,
                  color: selected === `${node.fullPath}:direct` ? undefined : 'var(--text-muted)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none'
                }}
                onClick={() => onSelect(selected === `${node.fullPath}:direct` ? null : `${node.fullPath}:direct`)}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                    <span style={{ width: '14px', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{directMarker}{node.name}（直接）</span>
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 600, opacity: 0.7, marginLeft: '12px', flexShrink: 0 }}>{node.directCount}</span>
                </div>
              ) : null}
              {node.children!.map(child => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      )
    }

    return (
      <div>
        {searchable && (
          <div style={{ marginBottom: '10px' }}>
            <input
              type="text" placeholder="搜索标签..." value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%', padding: '10px 14px', fontSize: '14px',
                backgroundColor: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)',
                borderRadius: '8px', color: 'var(--text-normal)', outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.2s ease'
              }}
              onFocus={(e) => { e.target.style.borderColor = 'var(--color-accent)' }}
              onBlur={(e) => { e.target.style.borderColor = 'var(--background-modifier-border)' }}
            />
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {visibleTags.length > 0
            ? visibleTags.map(node => renderNode(node))
            : <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>无匹配标签</div>}
        </div>
      </div>
    )
  }

  // flat 变体
  const flatPadding = styleVariant === 'rococo'
    ? (isMobile ? '8px 12px' : '3px 10px')
    : '6px 10px'
  const flatFontSize = styleVariant === 'rococo'
    ? (isMobile ? '13px' : '11px')
    : '12px'

  return (
    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
      {flatTags.map(tag => {
        const sel = selected === tag.fullPath
        const count = showCount ? (tag.directCount ?? tag.totalCount) : undefined
        return (
          <button
            key={tag.fullPath}
            className="hb-tag-pill"
            onClick={() => onSelect(sel ? null : tag.fullPath)}
            style={{ ...chipStyle(sel, true), padding: flatPadding, fontSize: flatFontSize }}
          >
            #{tag.name}{count != null ? ` (${count})` : ''}
          </button>
        )
      })}
    </div>
  )
}
