import React, { useState, memo, useCallback, useRef, useEffect, useMemo } from 'react'
import { App, Menu, Notice } from 'obsidian'
import { HighlightBlock, ThemeConfig, CardStatus, CARD_STATUS_META, CARD_STATUS_LIST } from '../types'
import { resolveCardStatus } from '../core/inboxService'
import { BlockDynamicData } from '../core/dataTypes.ts'
import { formatDateWithWeekday, formatRelativeTimeAgo, countCharacters } from '../utils/helpers'
import { splitCardTitleAndBody } from '../core/blockTitle'
import { useThemeColor } from '../hooks/useThemeColor'
import { CopyIcon, StarIcon, CheckIcon, EditIcon, MoreIcon } from './Icons'
import { MarkdownContent } from './MarkdownContent'
import { showRelatedBlocksModal } from './showRelatedBlocksModal'
import { getActivePlugin } from '../utils/pluginSingleton.ts'
import { safeTags } from '../core/schemaGuards'
import { addBlockToField } from './field-manor/io'
import { copyText } from '../utils/clipboard'
import { guardAsync } from '../utils/asyncGuard'

interface Props {
  app: App
  block: HighlightBlock
  dynamicData?: BlockDynamicData
  onCopy: () => void
  onNavigate: () => void
  onNavigateFile?: (filePath: string, lineNumber: number, blockId?: string) => void
  onToggleFavorite?: () => void
  onTogglePlanToCite?: () => void
  onEdit?: (block: HighlightBlock) => void
  onRate?: (rating: number) => void
  /** 设置卡片状态（C2）；传 undefined = 清除显式状态 */
  onSetStatus?: (status: CardStatus | undefined) => void
  tagColors: Record<string, string>
  themes?: ThemeConfig[]
  compact?: boolean
  isMobile?: boolean
  selected?: boolean
  onSelect?: () => void
  showRelativeTime?: boolean
  highlightSearchTerm?: string
  customBadge?: string
  index?: number
  onTagClick?: (tag: string) => void
  onThemeClick?: (theme: string) => void
  /** 简化展示（溪流/地层沉浸模态用）：只显示正文 + 极小来源角标，隐藏主题头/标签/冗余 footer */
  minimal?: boolean
}

/** 评分显示：1→⭐, 2→⭐⭐, 3→👑⭐⭐⭐ */
function StarRating({ rating }: { rating: number }) {
  if (rating === 3) return <span style={{ color: '#c79a3a', fontSize: 12, marginLeft: 4 }} title="评分3/3">👑⭐⭐⭐</span>
  if (rating === 2) return <span style={{ color: '#c79a3a', fontSize: 12, marginLeft: 4 }} title="评分2/3">⭐⭐</span>
  if (rating === 1) return <span style={{ color: '#c79a3a', fontSize: 12, marginLeft: 4 }} title="评分1/3">⭐</span>
  return null
}

export const HighlightBlockCard = memo(function HighlightBlockCard({ 
  app, block, dynamicData, onCopy, onNavigate, onNavigateFile,
  onToggleFavorite, onEdit, onRate, tagColors, themes = [], compact = false, 
  isMobile = false, selected = false, onSelect, showRelativeTime = false,
  highlightSearchTerm,
  index = 0,
  onTagClick,
  onThemeClick,
  customBadge,
  minimal = false,
  onTogglePlanToCite,
  onSetStatus
}: Props) {
  const [isHovered, setIsHovered] = useState(false)
  const [copied, setCopied] = useState(false)
  const [showReferences, setShowReferences] = useState(false)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const rating = block.userRating
  const isPlanToCite = block.planToCite || dynamicData?.planToCite

  /**
   * 标题层 + 正文净化（**只影响渲染，不改数据、不改笔记原文**，逻辑在 core/blockTitle.ts 可单测）：
   * title 优先；title 为空则正文首行当标题（≤24 字、非纯标签行）；末尾纯标签行不渲染。
   */
  // 注意：helper 返回的是 { title, body }，这里必须改名映射 ——
  // 直接 `const { cardTitle } = split(...)` 会解构出 undefined，整张卡片标题和正文一起消失。
  const { cardTitle, cardBody } = useMemo(() => {
    const parts = splitCardTitleAndBody(block)
    return { cardTitle: parts.title, cardBody: parts.body }
  }, [block])

  // 卡片状态徽标（C2）：显式状态优先，否则按主题派生；派生出来的加浅色提示
  const currentStatus = resolveCardStatus(block)
  const statusMeta = CARD_STATUS_META[currentStatus]
  const statusBadge = (
    <span
      className="hb-card-status-badge"
      title={`状态：${statusMeta.label} —— ${statusMeta.desc}${block.cardStatus ? '' : '（按主题派生，未手动设置）'}`}
      style={{ fontSize: 11, color: statusMeta.color, whiteSpace: 'nowrap' }}
    >{statusMeta.icon} {statusMeta.label}</span>
  )

  
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreBtnRef.current && !moreBtnRef.current.contains(e.target as Node)) setShowReferences(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])
  
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    showActionsMenu({ x: e.clientX, y: e.clientY })
  }, [app, block.isFavorite, dynamicData?.isFavorite, onCopy, onEdit, onNavigate, onToggleFavorite, onTogglePlanToCite, isPlanToCite, rating])

  /** 弹出操作菜单 */
  const showActionsMenu = useCallback((pos: { x: number; y: number }) => {
    if (!block) return
    
    const menu = new Menu()
    if (onEdit) menu.addItem((item) => item.setIcon('pencil').setTitle('编辑').onClick(() => onEdit(block)))
    if (onToggleFavorite) menu.addItem((item) => item.setIcon((dynamicData?.isFavorite || block.isFavorite) ? 'star' : 'star-empty').setTitle((dynamicData?.isFavorite || block.isFavorite) ? '取消收藏' : '收藏').onClick(() => onToggleFavorite()))
    if (onTogglePlanToCite) menu.addItem((item) => item.setIcon(isPlanToCite ? 'pin' : 'pin-off').setTitle(isPlanToCite ? '取消计划引用' : '🔖 计划引用').onClick(() => onTogglePlanToCite()))
    if (getActivePlugin()) menu.addItem((item) => item.setIcon(block.isStar ? 'star' : 'star-empty').setTitle(block.isStar ? '取消星标' : '星标（收藏的上位，互斥）').onClick(() => { const p = getActivePlugin(); if (p && typeof p.toggleStar === 'function') p.toggleStar(block.id) }))
    // 待回收：人工排定「未来可能删掉」。不直接删，只打标，回收站里统一审
    if (getActivePlugin()) menu.addItem((item) => item.setIcon(block.pendingRecycle ? 'archive-restore' : 'archive').setTitle(block.pendingRecycle ? '取消待回收标记' : '🗑️ 标记为待回收').onClick(() => { const p = getActivePlugin(); if (p && typeof p.togglePendingRecycle === 'function') p.togglePendingRecycle(block.id) }))
    menu.addItem((item) => item.setIcon('file-text').setTitle('跳转到文件').onClick(() => onNavigate()))
    menu.addItem((item) => item.setIcon('copy').setTitle('复制正文').onClick(() => { onCopy(); setCopied(true); setTimeout(() => setCopied(false), 2000) }))
    menu.addItem((item) => item.setIcon('text-cursor').setTitle('复制选中内容').onClick(async () => {
      const sel = window.getSelection()
      const text = sel ? sel.toString() : ''
      if (text && text.trim().length > 0) {
        await copyText(text, { ok: '已复制选中内容', label: '卡片菜单·复制选中内容' })
      } else {
        onCopy(); setCopied(true); setTimeout(() => setCopied(false), 2000)
        new Notice('未选中文本，已复制整块正文')
      }
    }))
    menu.addItem((item) => item
      .setIcon('link')
      .setTitle('复制块引用链接')
      .onClick(async () => {
        const link = `[[${block.fileName}#^${block.id}]]`
        await copyText(link, { ok: `已复制: ${link}`, label: '卡片菜单·复制块引用链接' })
      }))

    menu.addItem((item) => item
      .setIcon('tags')
      .setTitle('查看包含标签的相关高亮块')
      .onClick(() => showRelatedBlocksModal(app, block)))
    menu.addItem((item) => item
      .setTitle('🌾 加入初筛（收件箱）')
      .setIcon('seedling')
      .onClick(guardAsync('卡片菜单·加入初筛', async () => {
        const plugin = getActivePlugin()
        if (plugin) await addBlockToField(plugin as any, block.id)
      }, '加入初筛失败')))
    if (onRate) {
      menu.addSeparator()
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐ (1分)').onClick(() => onRate(1)))
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐⭐ (2分)').onClick(() => onRate(2)))
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐⭐⭐ (3分)').onClick(() => onRate(3)))
    }
    if (onSetStatus) {
      menu.addSeparator()
      menu.addItem((item) => item.setIcon('list').setTitle(`状态：${statusMeta.label}`).onClick(() => {}))
      for (const s of CARD_STATUS_LIST) {
        menu.addItem((item) => item
          .setIcon(currentStatus === s ? 'check' : 'circle')
          .setTitle(`${CARD_STATUS_META[s].icon} ${CARD_STATUS_META[s].label} —— ${CARD_STATUS_META[s].desc}`)
          .onClick(() => onSetStatus(s)))
      }
      menu.addItem((item) => item.setIcon('reset').setTitle('清除状态（回到按主题派生）').onClick(() => onSetStatus(undefined)))
    }
    menu.showAtPosition(pos)
  }, [app, block, block.isFavorite, block.id, block.fileName, block.isStar, dynamicData?.isFavorite, onCopy, onEdit, onNavigate, onToggleFavorite, onTogglePlanToCite, isPlanToCite, onRate, rating, onSetStatus, currentStatus])

  /** 点击"更多"按钮 */
  const handleMoreClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    showActionsMenu({ x: e.clientX, y: e.clientY })
  }, [showActionsMenu])

  const handleCopy = useCallback(() => { onCopy(); setCopied(true); setTimeout(() => setCopied(false), 2000) }, [onCopy])

  const handleCardClick = useCallback((e: React.MouseEvent) => {
    // 如果用户选中了文本，不触发选择
    const selection = window.getSelection()
    if (selection && selection.toString().trim().length > 0) return
    onSelect?.()
  }, [onSelect])

  const themeColor = useThemeColor(block.theme, themes, tagColors)

  // 主题级卡片风格覆盖（视图内）：个别主题可在主题管理里指定 viewSkinId，优先于全局 Card Skin。
  // 语义区分：null = 未指定（不挂 class，跟随全局 cardStyle）；0 = 显式默认（原生），需挂 hb-theme-skin-0
  // 以覆盖全局风格；1..25 = 具体 skin。
  const themeSkinId = useMemo<number | null>(() => {
    if (!block.theme) return null
    const hit = (themes || []).find(t => t.name === block.theme)
    return (typeof hit?.viewSkinId === 'number' ? hit.viewSkinId : null)
  }, [block.theme, themes])

  // R6：源文件已删除/移动 → 卡片标记为「已失效」（灰显 + 角标）。
  // 基于 vault 路径自检，无需读取文件内容，开销极低，对所有使用该卡片的视图生效。
  const isInvalid = !!block.filePath && !app.vault.getAbstractFileByPath(block.filePath)

  const cardClass = `highlight-block-card${selected ? ' selected' : ''}${isInvalid ? ' highlight-block-card-invalid' : ''}${themeSkinId !== null ? ` hb-theme-skin-${themeSkinId}` : ''}`

  // 主题色以 CSS 变量下传：顶部主题色条由 CSS 用 color-mix 消费，
  // 卡片风格（skin）只能调浓淡（--hb-skin-header-tint），无法改掉色相，保证主题色映射稳定。
  // ⚠️ 边框绝不能写成内联 `border`：内联样式优先级高于一切样式表，会把 skin 的
  // --hb-skin-border 全部盖掉 → 表现就是「换了皮肤只有背景变，边框/圆角/阴影都没反应」
  // （用户 2026-10-22 实测）。改为下发变量，让 CSS 用
  // `border: var(--hb-skin-border, var(--hb-card-border, 原生默认))` 逐层回退：
  //   有 skin → skin 边框；无 skin → 主题色描边（与旧行为一致）；minimal → none。
  const rootStyle = {
    '--hb-card-border': minimal ? 'none' : `1px solid ${themeColor}22`,
    background: minimal ? 'transparent' : undefined,
    marginTop: minimal ? 0 : 6,
    ...(isInvalid ? { opacity: 0.55, filter: 'grayscale(0.85)' } : {}),
    '--hb-theme-color': themeColor,
  } as React.CSSProperties
  const btnClass = isMobile ? 'hb-btn-action hb-btn-action-touch' : 'hb-btn-action'

  const handleCardKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      // 键盘激活等同点击：触发选择+导航（忽略文本选择判断，键盘场景无选区）
      onSelect?.()
      onNavigate()
    }
  }, [onSelect, onNavigate])

  return (
    <div 
      id={`highlight-block-${block.id}`}
      className={cardClass}
      role="button"
      tabIndex={0}
      aria-label={(block.title || block.content || '高亮块') + '，按 Enter 跳转'}
      style={rootStyle}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={handleCardClick}
      onKeyDown={handleCardKeyDown}
      onContextMenu={handleContextMenu}
    >
      {isInvalid && (
        <div className="hb-card-invalid-banner" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 8, padding: '4px 10px', fontSize: 12,
          background: 'var(--background-modifier-error-rgb, #5c1e1e)',
          color: 'var(--text-error, #e6a0a0)', borderRadius: 4, marginBottom: 6,
        }}>
          <span>⚠️ 已失效（源文件已删除或移动）</span>
          <button
            className={btnClass}
            onClick={(e) => { e.stopPropagation(); getActivePlugin()?.removeInvalidBlock?.(block.id) }}
            style={{ fontSize: 11, padding: '2px 8px' }}
            title="从列表中移除该失效块"
          >从列表移除</button>
        </div>
      )}
      {/* 左侧主题色条 (6px + glow) */}
      {!minimal && <div className="hb-card-left-bar" style={{ backgroundColor: themeColor, boxShadow: `0 1px 3px ${themeColor}40` }} />}

      <div style={{ flex: 1, padding: 0, position: 'relative' }}>
        {minimal ? (
          /* 简化展示：正文优先，空则显示 title，再空则占位；极小来源角标（溪流/地层沉浸模态） */
          <div className="hb-card-body" style={{ userSelect: 'text', padding: '6px 2px' }}>
            {block.content?.trim() ? (
              <div className={compact ? 'hb-card-content-compact' : 'hb-card-content'} style={{ userSelect: 'text' }}>
                <MarkdownContent app={app} content={String(block.content || '')} sourcePath={String(block.filePath || '')} highlight={highlightSearchTerm} />
              </div>
            ) : block.title?.trim() ? (
              <h3 className="hb-card-title" style={{ userSelect: 'text', margin: 0, fontSize: 15, fontWeight: 600 }}>
                <MarkdownContent app={app} content={String(block.title || '')} sourcePath={String(block.filePath || '')} inline highlight={highlightSearchTerm} />
              </h3>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                <div style={{ fontWeight: 500, color: 'var(--text-normal)', marginBottom: 4 }}>{block.fileName}</div>
                这块内容为空，像在等人写下什么。
              </div>
            )}
            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
              <span>{block.content?.trim() ? block.fileName : '点击卡片右上角「更多」→ 编辑'}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {rating ? <StarRating rating={rating} /> : null}
                {(dynamicData?.isFavorite || block.isFavorite) && <span style={{ color: '#c79a3a' }}>⭐</span>}
                {block.isStar && <span style={{ color: '#5b9bd5' }}>🔵</span>}
                {isPlanToCite && <span style={{ color: 'var(--interactive-accent)' }} title="计划引用">🔖</span>}
                {onTogglePlanToCite && (
                  <button
                    className={btnClass}
                    onClick={(e) => { e.stopPropagation(); onTogglePlanToCite() }}
                    title={isPlanToCite ? '取消计划引用' : '加入计划引用'}
                    style={{ fontSize: 11, padding: '1px 5px' }}
                  >{isPlanToCite ? '已计划' : '+计划'}</button>
                )}
              </span>
            </div>
          </div>
        ) : (
          <>
          {/* 头部 */}
      {block.theme ? (
        /* 顶部主题色条：背景色交给 CSS（color-mix 主题色 × --hb-skin-header-tint），
           skin 只能调浓淡，色相恒为 --hb-theme-color，保证主题色映射不被风格覆盖。 */
        <div className="hb-card-header">
          <span
            className="hb-card-theme-label"
            style={{ color: themeColor, ...(onThemeClick ? { cursor: 'pointer' } : {}) }}
            onClick={onThemeClick ? (e: React.MouseEvent) => { e.stopPropagation(); onThemeClick(String((block.theme as any)?.name ?? block.theme ?? '')) } : undefined}
            title={onThemeClick ? `点击聚焦主题「${String((block.theme as any)?.name ?? block.theme ?? '')}」（动态流中加权）` : undefined}
          >📝 {String((block.theme as any)?.name ?? block.theme ?? '未分类')}</span>
          {statusBadge}
          <div style={{ display: 'flex', gap: 8 }}>
            {customBadge && (
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-normal)', background: 'color-mix(in srgb, var(--interactive-accent) 18%, transparent)', padding: '1px 6px', borderRadius: 8, marginRight: 6 }}>
                {customBadge}
              </span>
            )}
            <button className={btnClass} onClick={e => { e.stopPropagation(); handleCopy() }}
              style={copied ? { background: 'var(--color-accent)', color: 'white' } : {}}
              title={copied ? '已复制!' : '复制正文'}>
              <CopyIcon size={14} />
            </button>
            <button ref={moreBtnRef} className={btnClass} onClick={handleMoreClick}
              title="更多操作"><MoreIcon size={14} /></button>
          </div>
        </div>
      ) : (
        <div className="hb-card-header" style={{ backgroundColor: 'var(--background-modifier-border)' }}>
          <span className="hb-card-theme-label" style={{ color: 'var(--text-muted)' }}>📄 未分类</span>
          {statusBadge}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className={btnClass} onClick={e => { e.stopPropagation(); handleCopy() }}
              style={copied ? { background: 'var(--color-accent)', color: 'white' } : {}}
              title={copied ? '已复制!' : '复制正文'}><CopyIcon size={14} /></button>
            <button ref={moreBtnRef} className={btnClass} onClick={handleMoreClick}
              title="更多操作"><MoreIcon size={14} /></button>
          </div>
        </div>
      )}

        {/* 正文区 - user-select: text 允许选中复制 */}
        <div className="hb-card-body" style={{ userSelect: 'text' }}>
          {/* 时间降为次要信息：旧版 14px + 加粗，比标题还重，抢走了卡片的第一眼 */}
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8, fontWeight: 500 }}>
            {formatDateWithWeekday(block.createdAt)}
          </div>
          {/* 标题：title 优先，其次正文首行（见上方 cardTitle 规则） */}
          {cardTitle && (
            <h3 className="hb-card-title" style={{ userSelect: 'text' }}>
              <MarkdownContent app={app} content={cardTitle} sourcePath={String(block.filePath || '')} inline highlight={highlightSearchTerm} />
            </h3>
          )}
          {/* 正文：已剥掉"被提升为标题的首行"与"末尾纯标签行" */}
          {cardBody && (
            <div className={compact ? 'hb-card-content-compact' : 'hb-card-content'} style={{ userSelect: 'text' }}>
              <MarkdownContent app={app} content={cardBody} sourcePath={String(block.filePath || '')} highlight={highlightSearchTerm} />
            </div>
          )}

          {/* 标签 */}
          {block.tags?.length > 0 && (
            <div style={{ marginTop: 12 }}>
              {/* 第一道分割线：虚线，60% 宽，居中。
                  颜色改用 text-faint 混合而非 background-modifier-border —— 后者在深色主题下
                  只有约 9% 白（rgba(255,255,255,.09)），1px 线条几乎不可见（用户反馈"细到看不见"）。 */}
              <div style={{ width: '60%', margin: '0 auto 10px', borderTop: '1px dashed color-mix(in srgb, var(--text-faint) 55%, transparent)' }} />
              <div style={{ paddingTop: 10 }}>
                <div className="hb-tags-row">
                  {safeTags(block).map(tag => (
                    <span
                      key={tag}
                      className={onTagClick ? 'hb-tag hb-tag-clickable' : 'hb-tag'}
                      onClick={onTagClick ? (e) => { e.stopPropagation(); onTagClick(tag) } : undefined}
                      style={onTagClick ? { cursor: 'pointer' } : undefined}
                      title={onTagClick ? `点击筛选含「${tag}」的高亮块` : undefined}
                    >{String(tag).startsWith('#') ? String(tag) : `#${String(tag)}`}</span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 底部 */}
          {/* 第二道分割线：实线，85% 宽，居中（中和 footer 自带上边框，避免重复）。
              与第一道同理提亮：深色主题下 background-modifier-border 几乎不可见。 */}
          <div style={{ width: '85%', margin: '0 auto 10px', borderTop: '1px solid color-mix(in srgb, var(--text-faint) 60%, transparent)' }} />
          <div className="hb-card-footer" style={{ borderTop: 'none' }}>
            <span className="hb-card-footer-item" onClick={e => { e.stopPropagation(); onNavigate() }} style={{ cursor: 'pointer' }}>📄 {block.fileName}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center' }}>
              📝 {countCharacters(block.content)}字
              <StarRating rating={rating || 0} />
            </span>
            {block.updatedAt && <span style={{ color: 'var(--text-faint)' }}>✏️ {formatRelativeTimeAgo(block.updatedAt)}</span>}
            {(dynamicData?.copiedCount || block.copiedCount || 0) > 0 && <span>📋 {dynamicData?.copiedCount || block.copiedCount}次复制</span>}
            {(dynamicData?.isFavorite || block.isFavorite) && <span style={{ color: '#c79a3a' }}>⭐ 已收藏</span>}
            {(block.isStar) && <span style={{ color: '#5b9bd5' }}>🔵 已星标</span>}
            {isPlanToCite && <span style={{ color: 'var(--interactive-accent)' }} title="计划引用">🔖 计划引用</span>}
            {onTogglePlanToCite && (
              <button
                className={btnClass}
                onClick={(e) => { e.stopPropagation(); onTogglePlanToCite() }}
                title={isPlanToCite ? '取消计划引用' : '加入计划引用'}
                style={{ fontSize: 11, padding: '1px 6px', marginLeft: 'auto' }}
              >{isPlanToCite ? '已计划' : '+计划引用'}</button>
            )}
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  )
})
