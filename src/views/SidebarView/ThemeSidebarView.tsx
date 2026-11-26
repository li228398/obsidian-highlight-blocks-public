import React, { useMemo, useRef, useImperativeHandle, forwardRef, useState, useCallback, useEffect } from 'react'
import { getDueReviewCount } from '../../core/memory/analyticsStorage'
import { App, Platform, Menu, Notice } from 'obsidian'
import { HighlightBlock } from '../../types'
import { formatRelativeTime, getThemeColor, countCharacters, formatRelativeDate } from '../../utils/helpers'
import { truncateByChars } from '../../core/textTruncate'
import { MarkdownContent } from '../../components/MarkdownContent'
import { NoDataEmptyState, SearchEmptyState } from '../../components/EmptyState'
import { TagFilter, TagFilterTag } from '../../components/TagFilter'
import { CollapsibleChips } from '../../components/CollapsibleChips'
import { CopyIcon, MoreIcon, ExternalLinkIcon } from '../../components/Icons'
import { getActivePlugin } from '../../utils/pluginSingleton'
import { safeTags, safeTheme } from '../../core/schemaGuards'
import { dedupeTitleFromContent } from '../../core/blockTitle'
import { showRelatedBlocksModal } from '../../components/showRelatedBlocksModal'
import { addBlockToField } from '../../components/field-manor/io'
import { copyText } from '../../utils/clipboard'
import { guardAsync } from '../../utils/asyncGuard'
import { swallow } from '../../utils/swallow'

const GAP = 10

/** 侧边栏卡片折叠态预览字数：未展开时只渲染前 N 字，超出才需要「展开全文」 */
const SIDEBAR_PREVIEW_CHARS = 500

const sidebarToggleBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '5px 10px',
  borderRadius: '6px',
  border: '1px solid var(--background-modifier-border)',
  backgroundColor: 'transparent',
  color: 'var(--text-muted)',
  cursor: 'pointer',
  fontSize: '11px',
  transition: 'all 0.2s ease'
}

// 常驻摘要条上的小图标按钮（排序 / 主题视图 / 标签 / 档案）
const sidebarIconBtnStyle: React.CSSProperties = {
  padding: '6px 9px',
  borderRadius: '6px',
  border: '1px solid var(--background-modifier-border)',
  backgroundColor: 'var(--background-secondary)',
  color: 'var(--text-muted)',
  fontSize: '12px',
  cursor: 'pointer',
  flex: '0 0 auto',
  lineHeight: 1.2
}

// 知识信使消息结构（含可选联动动作）
interface MessengerMessage {
  id: string
  text: string
  type: 'suggestion' | 'fact' | 'reminder' | 'review'
  action?: { kind: 'theme' | 'tag' | 'review'; value?: string }
}

interface Props {
  app: App
  blocks: HighlightBlock[]
  currentFilePath: string | null
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  tagColors: Record<string, string>
  onCopy?: (blockId: string) => void
  onToggleFavorite?: (blockId: string) => void
  onToggleStar?: (blockId: string) => void
  onEdit?: (block: HighlightBlock) => void
  onOpenMemoryForest?: () => void
  /** 阶段 3.2：移动端标记（由 wrapper 注入，与全插件 isMobile() 统一） */
  isMobile?: boolean
}

interface Handle {
  scrollToBlock: (blockId: string) => void
}

type SortType = 'position' | 'time'
type GroupType = 'all' | 'today' | 'thisWeek'
// 侧边栏虚拟列表的渲染项：块项（按扁平/分组共用）或按文件分组头
type SidebarItem = { type: 'block'; block: HighlightBlock } | { type: 'header'; filePath: string; count: number }

export const ThemeSidebarView = forwardRef<Handle, Props>(
  ({ app, blocks, currentFilePath, onNavigate, tagColors, onCopy, onToggleFavorite, onToggleStar, onEdit, onOpenMemoryForest, isMobile }, ref) => {
    const listContainerRef = useRef<HTMLDivElement>(null)
    const blockRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const [sortType, setSortType] = useState<SortType>('position')
    const [searchQuery, setSearchQuery] = useState('')
    // 本文档 / 星标 视图切换（合并为一个点击切换）：star=跨文档全部星标块
    const [starFilter, setStarFilter] = useState<'doc' | 'star'>('doc')
    const [lastClickedBlockId, setLastClickedBlockId] = useState<string | null>(null)
    // 浏览模式：列表 ↔ 主题网格。主题网格只服务「星标」tab（跨文档星标块按主题聚合）；
    // 「本文档」tab 只展示当前文档内的块，不提供全库主题聚合（2026-10-04）。
    const [viewMode, setViewMode] = useState<'list' | 'themes'>('list')
    // 进入某个主题后的过滤（点主题卡片进入；空=未过滤）
    const [themeFilter, setThemeFilter] = useState<string | null>(null)
    // 切回「本文档」时强制退出主题网格与主题筛选，避免残留跨文档视图
    useEffect(() => {
      if (starFilter === 'doc') {
        setViewMode('list')
        setThemeFilter(null)
      }
    }, [starFilter])
    const [activeGroup, setActiveGroup] = useState<GroupType>('all')
    const [selectedTag, setSelectedTag] = useState<string | null>(null)
    // 阶段 3.2：优先用外部注入的 isMobile，未注入时回退 Platform.isMobile
    const m = isMobile ?? Platform.isMobile
    // 整块标签区显隐：默认移动端折叠（标签多时节省空间），桌面端展开；可一键切换
    const [tagsVisible, setTagsVisible] = useState<boolean>(!m)
    // 概览区（时光档案按钮 + 统计卡 + 信使面板）折叠：默认移动端收起、桌面展开；状态记忆本设备
    const [overviewVisible, setOverviewVisible] = useState<boolean>(() => {
      try {
        const saved = localStorage.getItem('hb-sidebar-overview-visible')
        if (saved !== null) return saved === '1'
      } catch (_) {
        /* 隐私模式等场景忽略 */
        swallow('views/SidebarView/ThemeSidebarView:silent', _)
      }
      return !Platform.isMobile
    })
    const toggleOverview = useCallback(() => {
      setOverviewVisible(v => {
        try { localStorage.setItem('hb-sidebar-overview-visible', v ? '0' : '1') } catch (_) {
          /* ignore */
          swallow('views/SidebarView/ThemeSidebarView:silent', _)
        }
        return !v
      })
    }, [])
    const rootRef = useRef<HTMLDivElement>(null)
    // 侧边栏真实宽度与「是否移动端」无关：桌面端右侧栏常只有 300~400px。
    // 而全仓响应式规则都写成 @media (max-width:768px)，在 1920 屏上永远不会命中。
    // 这里直接量容器宽度，窄侧栏据此改成单列。
    const [narrow, setNarrow] = useState(false)
    useEffect(() => {
      const el = rootRef.current
      if (!el) return
      const update = () => setNarrow(el.clientWidth > 0 && el.clientWidth < 360)
      update()
      let ro: ResizeObserver | null = null
      if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(update); ro.observe(el) }
      window.addEventListener('resize', update)
      return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
    }, [])
    const searchInputRef = useRef<HTMLInputElement>(null)
    const [showMessenger, setShowMessenger] = useState(false)
    const [messengerMessages, setMessengerMessages] = useState<MessengerMessage[]>([])
    const [dismissedMsgIds, setDismissedMsgIds] = useState<Set<string>>(new Set())
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
    // 按文件分组的折叠状态（仅星标视图「按文件」模式使用）：默认全部展开，可单独折叠某个文件
    const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set())
    const toggleFileCollapse = useCallback((fp: string) => {
      setCollapsedFiles(prev => { const n = new Set(prev); if (n.has(fp)) n.delete(fp); else n.add(fp); return n })
    }, [])
    const toggleExpand = useCallback((id: string) => {
      setExpandedIds(prev => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    }, [])

    const [debouncedQuery, setDebouncedQuery] = useState('')

    useEffect(() => {
      const timeout = setTimeout(() => {
        setDebouncedQuery(searchQuery)
      }, 200)
      return () => clearTimeout(timeout)
    }, [searchQuery])


    const today = useMemo(() => {
      const d = new Date()
      d.setHours(0, 0, 0, 0)
      return d.getTime()
    }, [])

    const weekStart = useMemo(() => {
      const d = new Date()
      const day = d.getDay()
      const diff = day === 0 ? 6 : day - 1
      d.setDate(d.getDate() - diff)
      d.setHours(0, 0, 0, 0)
      return d.getTime()
    }, [])

    const currentBlocks = useMemo(() => {
      // 星标视图：跨文档展示全部已星标块（收藏的上位，上限见设置）
      if (starFilter === 'star') {
        let list = (blocks || []).filter(b => b.isStar)
        const seen = new Set<string>()
        list = list.filter(b => seen.has(b.id) ? false : (seen.add(b.id), true))
        if (debouncedQuery.trim()) {
          const q = debouncedQuery.toLowerCase()
          list = list.filter(b =>
            (b.content && b.content.toLowerCase().includes(q)) ||
            (b.title && b.title.toLowerCase().includes(q)) ||
            (b.tags && safeTags(b).some(t => String(t).toLowerCase().includes(q))) ||
            (b.theme && safeTheme(b).toLowerCase().includes(q))
          )
        }
        // 星标视图原先完全忽略标签与时间筛选：控件显示着、点了没反应，看起来像筛选坏了
        if (selectedTag) list = list.filter(b => b.tags && b.tags.includes(selectedTag))
        if (activeGroup === 'today') list = list.filter(b => b.createdAt >= today)
        else if (activeGroup === 'thisWeek') list = list.filter(b => b.createdAt >= weekStart)
        if (themeFilter) list = list.filter(b => ((safeTheme(b) || '').trim() || '未分类') === themeFilter)
        switch (sortType) {
          case 'position':
            return list.sort((a, b) => (a.filePath || '').localeCompare(b.filePath || '') || (a.lineNumber || 0) - (b.lineNumber || 0))
          case 'time':
            return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          default:
            return list
        }
      }

      if (!currentFilePath) {
        return []
      }

      let filtered = blocks.filter(b => {
        const match =
          b.filePath === currentFilePath ||
          b.filePath.replace(/\\/g, '/') === currentFilePath ||
          b.filePath === currentFilePath.replace(/\\/g, '/')
        return match
      })

      // 按 id 去重：扫描竞态或复制粘贴可能瞬时产生同 id 重复块
      const seenIds = new Set<string>()
      filtered = filtered.filter(b => {
        if (seenIds.has(b.id)) return false
        seenIds.add(b.id)
        return true
      })

      if (activeGroup === 'today') {
        filtered = filtered.filter(b => b.createdAt >= today)
      } else if (activeGroup === 'thisWeek') {
        filtered = filtered.filter(b => b.createdAt >= weekStart)
      }

      if (debouncedQuery.trim()) {
        const query = debouncedQuery.toLowerCase()
        filtered = filtered.filter(b =>
          (b.content && b.content.toLowerCase().includes(query)) ||
          (b.title && b.title.toLowerCase().includes(query)) ||
          (b.tags && safeTags(b).some(t => String(t).toLowerCase().includes(query))) ||
          (b.theme && safeTheme(b).toLowerCase().includes(query))
        )
      }

      if (selectedTag) {
        filtered = filtered.filter(b =>
          b.tags && b.tags.includes(selectedTag)
        )
      }

      if (themeFilter) filtered = filtered.filter(b => ((safeTheme(b) || '').trim() || '未分类') === themeFilter)
      switch (sortType) {
        case 'position':
          return filtered.sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0))
        case 'time':
          return filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        default:
          return filtered
      }
    }, [blocks, currentFilePath, sortType, debouncedQuery, activeGroup, today, weekStart, selectedTag, starFilter, themeFilter])

    // 始终持有最新 currentBlocks，供 scrollToBlock 在清除筛选后读到包含目标块的新列表
    const currentBlocksRef = useRef(currentBlocks)
    useEffect(() => { currentBlocksRef.current = currentBlocks }, [currentBlocks])

    // 星标视图「按文件」模式：按 filePath 分组（组内按行号，文件按组内最新星标时间倒序），
    // 每个文件一个可折叠分组头；折叠时仅移除其块项（分组头保留）。非分组模式退化为扁平块列表。
    const groupByFile = starFilter === 'star' && sortType === 'position'
    const starMax = getActivePlugin()?.settings?.starMaxCount ?? 100
    const starCount = useMemo(() => (blocks || []).filter(b => b.isStar).length, [blocks])
    const renderItems = useMemo<SidebarItem[]>(() => {
      if (!groupByFile) return currentBlocks.map(b => ({ type: 'block', block: b }))
      const groups = new Map<string, HighlightBlock[]>()
      for (const b of currentBlocks) {
        const fp = b.filePath || '未知文件'
        if (!groups.has(fp)) groups.set(fp, [])
        groups.get(fp)!.push(b)
      }
      const keys = [...groups.keys()].sort((a, c) => {
        const ma = Math.max(...groups.get(a)!.map(x => new Date(x.createdAt).getTime()))
        const mb = Math.max(...groups.get(c)!.map(x => new Date(x.createdAt).getTime()))
        return mb - ma
      })
      const out: SidebarItem[] = []
      for (const k of keys) {
        const list = groups.get(k)!
        out.push({ type: 'header', filePath: k, count: list.length })
        if (!collapsedFiles.has(k)) for (const b of list) out.push({ type: 'block', block: b })
      }
      return out
    }, [currentBlocks, groupByFile, collapsedFiles])
    const renderItemsRef = useRef(renderItems)
    useEffect(() => { renderItemsRef.current = renderItems }, [renderItems])

    // 主题分组：只服务星标 tab（跨文档聚合星标块）；本文档 tab 不产生任何全库聚合。
    // 每张主题卡显示：该主题的块数 / 标签数 / 文档数 / 字数。
    const themeGroups = useMemo(() => {
      const src = starFilter === 'star' ? (blocks || []).filter(b => b.isStar) : []
      const map = new Map<string, { n: number; chars: number; tags: Set<string>; files: Set<string> }>()
      const q = debouncedQuery.trim().toLowerCase()
      for (const b of src) {
        if (q && !(
          (b.theme && safeTheme(b).toLowerCase().includes(q)) ||
          (b.tags && safeTags(b).some(t => String(t).toLowerCase().includes(q))) ||
          (b.content && b.content.toLowerCase().includes(q)) ||
          (b.title && b.title.toLowerCase().includes(q))
        )) continue
        const th = (safeTheme(b) || '').trim() || '未分类'
        let g = map.get(th)
        if (!g) { g = { n: 0, chars: 0, tags: new Set(), files: new Set() }; map.set(th, g) }
        g.n++
        g.chars += countCharacters(b.content || '')
        for (const t of safeTags(b)) if (t) g.tags.add(t)
        if (b.filePath) g.files.add(b.filePath)
      }
      return [...map.entries()]
        .map(([theme, g]) => ({
          theme,
          count: g.n,
          chars: g.chars,
          tags: g.tags.size,
          files: g.files.size,
          color: getThemeColor(theme),
          // 主题本该是简短的手填分类，出现扩展名 / 路径分隔符 / 超长文本，多半是把文件名误填进来了
          suspicious: /\.(md|txt|canvas|json)$/i.test(theme) || /[\\/]/.test(theme) || theme.length > 28
        }))
        .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme))
    }, [blocks, starFilter, debouncedQuery])


    // B：一键展开 / 收起全部
    const expandAll = useCallback(() => {
      setExpandedIds(new Set(currentBlocks.map(b => b.id)))
    }, [currentBlocks])
  const collapseAll = useCallback(() => {
    setExpandedIds(new Set())
  }, [])

  // 合并后：当前是否全展开（用于单按钮文字切换）
  const allExpandedNow = currentBlocks.length > 0 && expandedIds.size === currentBlocks.length
  const toggleExpandAll = useCallback(() => {
    if (allExpandedNow) collapseAll()
    else expandAll()
  }, [allExpandedNow, expandAll, collapseAll])

    // 渐进渲染：一次只渲染前 N 项，滚动到底再加载。
    // 侧边栏通常只有 3~4 张卡可见，虚拟化带来的行高估算复杂度（固定 220px / 24 字每行）
    // 反而是「卡片被裁、错位、空白带」反复出现的根源；改成分页后这些估算全部消失。
    const [visibleCount, setVisibleCount] = useState(40)
    useEffect(() => { setVisibleCount(40) }, [starFilter, debouncedQuery, selectedTag, themeFilter, activeGroup, sortType])

    useImperativeHandle(ref, () => ({
      scrollToBlock: (blockId: string) => {
        // 关键修复：清除可能把目标块藏起来的筛选条件（分组/搜索/标签），
        // 否则 currentBlocks 不含该块、findIndex 返回 -1，定位静默失败（表现为"点击无反应"）。
        setActiveGroup('all')
        setSelectedTag(null)
        setThemeFilter(null)
        setSearchQuery('')
        // 自动展开该块，跳过去才能看到正文（而非仅一行折叠预览）
        setExpandedIds(prev => { const n = new Set(prev); n.add(blockId); return n })
        // 按文件分组模式下：若目标块所在文件被折叠，先展开它，否则分组渲染里没有该块、findIndex 返回 -1
        const targetFilePath = currentBlocksRef.current.find(b => b.id === blockId)?.filePath
        if (targetFilePath && collapsedFiles.has(targetFilePath)) {
          setCollapsedFiles(prev => { const n = new Set(prev); n.delete(targetFilePath); return n })
        }
        setLastClickedBlockId(blockId)

        // 分页渲染下目标可能压根没被渲染出来，先把它所在位置展开出来，
        // 否则无论怎么滚都定位不到（这正是原先「点击无反应」的根因之一）。
        const idx = renderItemsRef.current.findIndex(it => it.type === 'block' && it.block.id === blockId)
        if (idx >= 0) setVisibleCount(c => Math.max(c, idx + 5))
        let attempts = 0
        const tryCenter = () => {
          const liveEl = listContainerRef.current?.querySelector(`[data-block-id="${blockId}"]`) as HTMLElement | null
          if (liveEl) {
            liveEl.scrollIntoView({ behavior: attempts === 0 ? 'auto' : 'smooth', block: 'center' })
            return
          }
          if (++attempts > 20) return
          setTimeout(tryCenter, 80)
        }
        // 等一帧让筛选清除 + 展开生效，再开始轮询
        setTimeout(tryCenter, 80)
      }
    }), [])

    const stats = useMemo(() => {
      const blockCount = currentBlocks.length
      const themes = currentBlocks.map(b => b.theme || '').filter(t => t && t.trim() !== '')
      const themeCount = new Set(themes).size
      const totalChars = currentBlocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0)
      const todayBlocks = currentBlocks.filter(b => b.createdAt >= today).length
      const weekBlocks = currentBlocks.filter(b => b.createdAt >= weekStart).length
      const totalCopies = currentBlocks.reduce((sum, b) => sum + (b.copiedCount || 0), 0)

      return { blockCount, themeCount, totalChars, todayBlocks, weekBlocks, totalCopies }
    }, [currentBlocks, today, weekStart])

    // C4 智能：记忆森林里今天待复习的卡片数（全局，挂载时快照一次），复用共享计算
    const dueCount = useMemo(() => getDueReviewCount(), [])

    const allTags = useMemo(() => {
      const tagCounts: Record<string, number> = {}
      currentBlocks.forEach(block => {
        if (block.tags) {
          safeTags(block).forEach(tag => {
            tagCounts[tag] = (tagCounts[tag] || 0) + 1
          })
        }
      })
      return Object.entries(tagCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
    }, [currentBlocks])

    const tagFilterTags = useMemo<TagFilterTag[]>(
      () => allTags.map(([tag, count]) => ({ name: tag, fullPath: tag, directCount: count })),
      [allTags]
    )

    const handleTagSelect = useCallback((tag: string | null) => {
      if (tag === null || selectedTag === tag) {
        setSelectedTag(null)
        setSearchQuery('')
      } else {
        setSelectedTag(tag)
        setSearchQuery(tag)
      }
    }, [selectedTag])

    const handleBlockClick = useCallback((block: HighlightBlock) => {
      setLastClickedBlockId(block.id)
      onNavigate(block.filePath, block.lineNumber, block.id)
    }, [onNavigate])

    const handleSearchFocus = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = 'var(--color-accent)'
      e.currentTarget.style.boxShadow = '0 0 0 2px rgba(var(--color-accent-rgb), 0.2)'
    }, [])

    const handleSearchBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = 'var(--background-modifier-border)'
      e.currentTarget.style.boxShadow = 'inset 0 1px 2px rgba(0, 0, 0, 0.05)'
    }, [])

    const generateMessengerMessages = useCallback(() => {
      const messages: MessengerMessage[] = []
      const now = new Date()
      const hour = now.getHours()

      if (stats.blockCount > 0) {
        messages.push({
          id: 'fact-blockcount',
          text: starFilter === 'star'
            ? `🔵 您共有 ${stats.blockCount} 个星标高亮块，今日新增星标 ${stats.todayBlocks} 个`
            : `📊 当前文档共有 ${stats.blockCount} 个高亮块，今日新增 ${stats.todayBlocks} 个`,
          type: 'fact'
        })
      }

      if (stats.totalChars > 1000) {
        messages.push({
          id: 'fact-chars',
          text: `✍️ 您在这个文档中已经写了 ${Math.round(stats.totalChars / 1000)}k+ 字的笔记`,
          type: 'fact'
        })
      }

      // C4 智能：记忆森林待复习提醒（可点击跳转到记忆森林）
      if (dueCount > 0) {
        messages.push({
          id: 'review-due',
          text: `🌲 记忆森林里有 ${dueCount} 张卡片今天该复习了，去巩固记忆吧`,
          type: 'review',
          action: { kind: 'review' }
        })
      }

      if (hour >= 20 || hour < 6) {
        messages.push({
          id: 'reminder-night',
          text: `🌙 夜深了，注意休息！明天再继续创作吧`,
          type: 'reminder'
        })
      } else if (hour >= 9 && hour < 12) {
        messages.push({
          id: 'suggestion-morning',
          text: `☀️ 上午是思维最活跃的时候，适合深度思考和创作`,
          type: 'suggestion'
        })
      }

      if (stats.blockCount > 5) {
        const themes = [...new Set(currentBlocks.map(b => b.theme).filter(Boolean))] as string[]
        if (themes.length > 0) {
          // 用稳定顺序取第一个主题（避免每次随机导致闪烁）
          const theme = themes[0]
          const themeBlocks = currentBlocks.filter(b => b.theme === theme)
          messages.push({
            id: 'suggestion-theme',
            text: `💡 主题「${theme}」有 ${themeBlocks.length} 个${starFilter === 'star' ? '星标高亮' : '高亮'}块，点此只看该主题`,
            type: 'suggestion',
            action: { kind: 'theme', value: theme }
          })
        }
      }

      if (allTags.length > 3) {
        const popularTag = allTags[0][0]
        messages.push({
          id: 'fact-tag',
          text: `🏷️ 最常用的标签是 #${popularTag}，共使用 ${allTags[0][1]} 次`,
          type: 'fact',
          action: { kind: 'tag', value: popularTag }
        })
      }

      if (stats.totalCopies > 0) {
        messages.push({
          id: 'fact-copies',
          text: `📋 您的高亮块已经被复制 ${stats.totalCopies} 次，很有价值！`,
          type: 'fact'
        })
      }

      setMessengerMessages(messages)
    }, [stats, currentBlocks, allTags, dueCount, starFilter])

    // C1 稳定刷新：仅在文档/统计真正变化时重算，不再每 30s 无脑刷新（避免闪烁）
    useEffect(() => {
      generateMessengerMessages()
    }, [generateMessengerMessages, currentFilePath, stats.blockCount, stats.todayBlocks, stats.totalChars, stats.totalCopies, allTags, currentBlocks.length])

    // C2 消息点击联动
    const handleMessengerAction = useCallback((msg: MessengerMessage) => {
      if (!msg.action) return
      if (msg.action.kind === 'theme' && msg.action.value != null) {
        setSearchQuery(msg.action.value)
      } else if (msg.action.kind === 'tag' && msg.action.value != null) {
        handleTagSelect(msg.action.value)
      } else if (msg.action.kind === 'review') {
        onOpenMemoryForest?.()
      }
    }, [handleTagSelect, onOpenMemoryForest])

    // C3 过滤已关闭的消息
    const visibleMessages = useMemo(
      () => messengerMessages.filter(m => !dismissedMsgIds.has(m.id)),
      [messengerMessages, dismissedMsgIds]
    )

    // 本文档 tab 必为列表视图（主题网格只在星标 tab），无文件时直接给占位
    const showNoFilePlaceholder = !currentFilePath && starFilter !== 'star'
    if (showNoFilePlaceholder) {
      return (
        <div className="hb-sidebar-container" style={{ display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--background-primary)' }}>
          <div className="hb-sidebar-header" style={{ padding: '12px 16px', borderBottom: '1px solid var(--background-modifier-border)' }}>
            <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
              <button onClick={() => setStarFilter('doc')} style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (starFilter === 'doc' ? 'var(--color-accent)' : 'var(--background-modifier-border)'), backgroundColor: starFilter === 'doc' ? 'rgba(var(--color-accent-rgb), 0.12)' : 'var(--background-secondary)', color: starFilter === 'doc' ? 'var(--color-accent)' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: starFilter === 'doc' ? 600 : 400 }}>📄 本文档</button>
              <button onClick={() => setStarFilter('star')} style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (((starFilter as string) === 'star') ? '#0ea5e9' : 'var(--background-modifier-border)'), backgroundColor: ((starFilter as string) === 'star') ? 'rgba(14,165,233,0.12)' : 'var(--background-secondary)', color: ((starFilter as string) === 'star') ? '#0ea5e9' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: ((starFilter as string) === 'star') ? 600 : 400 }}>🔵 星标 ({starCount}/{starMax})</button>
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>📝</div>
            <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '8px' }}>未打开文件</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>请打开一个文档查看高亮块</div>
          </div>
        </div>
      )
    }

    if (currentBlocks.length === 0 && viewMode !== 'themes') {
      const emptyText = starFilter === 'star'
        ? { icon: '🔵', title: '暂无星标高亮块', sub: '给卡片加星标（收藏的上位，上限见设置）后会出现在这里' }
        : { icon: '📝', title: '本文档暂无高亮块', sub: '在笔记中用「> 引用块」格式创建高亮块' }
      return (
        <div className="hb-sidebar-container" style={{ display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--background-primary)' }}>
          <div className="hb-sidebar-header" style={{ padding: '12px 16px', borderBottom: '1px solid var(--background-modifier-border)' }}>
            <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
              <button onClick={() => setStarFilter('doc')} style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (starFilter === 'doc' ? 'var(--color-accent)' : 'var(--background-modifier-border)'), backgroundColor: starFilter === 'doc' ? 'rgba(var(--color-accent-rgb), 0.12)' : 'var(--background-secondary)', color: starFilter === 'doc' ? 'var(--color-accent)' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: starFilter === 'doc' ? 600 : 400 }}>📄 本文档</button>
              <button onClick={() => setStarFilter('star')} style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (starFilter === 'star' ? '#0ea5e9' : 'var(--background-modifier-border)'), backgroundColor: starFilter === 'star' ? 'rgba(14,165,233,0.12)' : 'var(--background-secondary)', color: starFilter === 'star' ? '#0ea5e9' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: starFilter === 'star' ? 600 : 400 }}>🔵 星标 ({starCount}/{starMax})</button>
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>{emptyText.icon}</div>
            <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '8px' }}>{emptyText.title}</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{emptyText.sub}</div>
          </div>
        </div>
      )
    }

    return (
      <div ref={rootRef} className="hb-sidebar-container" style={{ display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--background-primary)' }}>
        <div className="hb-sidebar-header" style={{
          padding: '12px 16px',
          borderBottom: '1px solid var(--background-modifier-border)',
          background: 'linear-gradient(180deg, var(--background-primary) 0%, var(--background-primary) 100%)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <span style={{ fontSize: '18px', fontWeight: 700 }}>{starFilter === 'star' ? '🔵' : '📌'}</span>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="搜索高亮块..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={handleSearchFocus}
              onBlur={handleSearchBlur}
              style={{
                flex: 1,
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--background-modifier-border)',
                backgroundColor: 'var(--background-secondary)',
                color: 'var(--text-normal)',
                fontSize: '13px',
                outline: 'none',
                transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
                boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.05)'
              }}
            />
          </div>

          {/* 本文档 / 星标 切换（合并为一个点击切换） */}
          <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
            <button
              onClick={() => setStarFilter('doc')}
              style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (starFilter === 'doc' ? 'var(--color-accent)' : 'var(--background-modifier-border)'), backgroundColor: starFilter === 'doc' ? 'rgba(var(--color-accent-rgb), 0.12)' : 'var(--background-secondary)', color: starFilter === 'doc' ? 'var(--color-accent)' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: starFilter === 'doc' ? 600 : 400 }}
            >📄 本文档</button>
            <button
              onClick={() => setStarFilter('star')}
              style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid ' + (starFilter === 'star' ? '#0ea5e9' : 'var(--background-modifier-border)'), backgroundColor: starFilter === 'star' ? 'rgba(14,165,233,0.12)' : 'var(--background-secondary)', color: starFilter === 'star' ? '#0ea5e9' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer', fontWeight: starFilter === 'star' ? 600 : 400 }}
            >🔵 星标 ({starCount}/{starMax})</button>
          </div>

          {/* 概览摘要条：收起时只占一行，把纵向空间让给高亮块列表 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
            <button
              onClick={toggleOverview}
              aria-expanded={overviewVisible}
              title={overviewVisible ? '收起概览区' : '展开概览区（统计 / 信使）'}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)', backgroundColor: 'var(--background-secondary)', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer' }}
            >
              <span>📊 {stats.blockCount} 块 · {stats.totalChars} 字 · 💬 {messengerMessages.length}</span>
              <span style={{ fontSize: '10px' }}>{overviewVisible ? '▴ 收起' : '▾ 概览'}</span>
            </button>
            {/* 主题网格入口只服务星标 tab（本文档 tab 不提供全库主题聚合） */}
            {starFilter === 'star' && (
              <button
                onClick={() => setViewMode(v => (v === 'themes' ? 'list' : 'themes'))}
                title={viewMode === 'themes' ? '回到列表视图' : '按主题分组浏览（星标块）'}
                aria-pressed={viewMode === 'themes'}
                style={{ ...sidebarIconBtnStyle, color: viewMode === 'themes' ? 'var(--color-accent)' : 'var(--text-muted)', borderColor: viewMode === 'themes' ? 'var(--color-accent)' : 'var(--background-modifier-border)' }}
              >🗂</button>
            )}
            <button
              onClick={() => setSortType(st => (st === 'position' ? 'time' : 'position'))}
              title={sortType === 'position'
                ? (starFilter === 'star' ? '当前：按文件分组 —— 点击切为按时间' : '当前：按位置排序 —— 点击切为按时间')
                : '当前：按时间 —— 点击切回按文件分组'}
              style={sidebarIconBtnStyle}
            >{sortType === 'position' ? (starFilter === 'star' ? '📁' : '📍') : '🕐'}</button>
            <button
              onClick={() => setTagsVisible(v => !v)}
              title={tagsVisible ? '收起标签区' : `显示标签区 (${allTags.length})`}
              aria-pressed={tagsVisible}
              style={{ padding: '6px 9px', borderRadius: '6px', border: '1px solid ' + (tagsVisible ? 'var(--color-accent)' : 'var(--background-modifier-border)'), backgroundColor: 'var(--background-secondary)', color: tagsVisible ? 'var(--color-accent)' : 'var(--text-muted)', fontSize: '12px', cursor: 'pointer' }}
            >🏷️</button>
          </div>

          {overviewVisible && (
            <>
          <div className="hb-sidebar-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
            {[
              { key: 'total', value: stats.blockCount, label: starFilter === 'star' ? '星标块' : '高亮块', icon: '📝' },
              { key: 'chars', value: stats.totalChars, label: '总字数', icon: '📋' },
              { key: 'messenger', value: messengerMessages.length, label: '信使', icon: '💬' }
            ].map((stat) => (
              <div
                key={stat.key}
                className="hb-sidebar-stat-card"
                onClick={() => {
                  if (stat.key === 'messenger') setShowMessenger(!showMessenger)
                }}
                style={{
                  padding: '10px 6px',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '2px',
                  cursor: stat.key === 'messenger' ? 'pointer' : 'default',
                  border: (stat.key === 'messenger' && showMessenger) ? '1px solid var(--color-accent)' : '1px solid transparent',
                  backgroundColor: (stat.key === 'messenger' && showMessenger) ? 'rgba(var(--color-accent-rgb), 0.1)' : 'var(--background-secondary)',
                  transition: 'all 0.2s ease'
                }}
              >
                <span style={{ fontSize: '16px' }}>{stat.icon}</span>
                <span className="hb-sidebar-stat-value" style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-normal)' }}>{stat.key === 'messenger' ? (showMessenger ? '✓' : stat.value) : stat.value}</span>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{stat.label}</span>
              </div>
            ))}
          </div>

          {showMessenger && (
            <div style={{
              marginTop: '12px',
              padding: '12px',
              background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.1) 0%, rgba(139, 92, 246, 0.1) 100%)',
              borderRadius: '10px',
              border: '1px solid rgba(139, 92, 246, 0.2)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '18px' }}>🤖</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)' }}>知识信使</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span
                    onClick={() => { setDismissedMsgIds(new Set()); generateMessengerMessages() }}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >刷新</span>
                  <span
                    onClick={() => setShowMessenger(false)}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >关闭</span>
                </div>
              </div>
              {/* C3：面板自身可滚动显示全部消息；单个消息可点击联动、可单独关闭 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {visibleMessages.length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '4px 2px' }}>暂无新消息</div>
                ) : (
                  visibleMessages.map((msg) => (
                    <div
                      key={msg.id}
                      onClick={() => handleMessengerAction(msg)}
                      style={{
                        position: 'relative',
                        padding: '8px 22px 8px 10px',
                        background: 'var(--background-primary)',
                        borderRadius: '6px',
                        fontSize: '12px',
                        color: 'var(--text-muted)',
                        borderLeft: msg.type === 'reminder' ? '3px solid #f59e0b' :
                                  msg.type === 'suggestion' ? '3px solid #10b981' :
                                  msg.type === 'review' ? '3px solid #8b5cf6' : '3px solid #3b82f6',
                        cursor: msg.action ? 'pointer' : 'default'
                      }}
                    >
                      {msg.text}
                      <span
                        onClick={(e) => {
                          e.stopPropagation()
                          setDismissedMsgIds(prev => { const n = new Set(prev); n.add(msg.id); return n })
                        }}
                        title="不再提示"
                        style={{
                          position: 'absolute',
                          top: '3px',
                          right: '6px',
                          fontSize: '13px',
                          lineHeight: 1,
                          color: 'var(--text-faint)',
                          cursor: 'pointer'
                        }}
                      >×</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
            </>
          )}
        </div>

        {allTags.length > 0 && tagsVisible && (
          /* 标签区默认只占一行（超出裁掉），点「展开」再换行显示全部标签，避免多行标签把侧栏顶下去 */
          <CollapsibleChips
            className="hb-sidebar-tagrow"
            style={{
              padding: '8px 14px',
              borderBottom: '1px solid var(--background-modifier-border)'
            }}
          >
            <TagFilter
              tags={tagFilterTags}
              selected={selectedTag}
              onSelect={handleTagSelect}
              variant="flat"
              showCount
            />
          </CollapsibleChips>
        )}

        {/* 工具行（排序/展开全部/标签开关）：低频批量操作，纳入概览折叠——紧凑模式下由摘要条 🏷️ 承接标签开关 */}
        {overviewVisible && (
        <div className="hb-sidebar-actions-row" style={{
          padding: '8px 12px',
          backgroundColor: 'var(--background-secondary)',
          borderBottom: '1px solid var(--background-modifier-border)',
          display: 'flex',
          gap: '4px',
          justifyContent: 'center',
          flexWrap: 'wrap'
        }}>
          {false ? (
            <button
              className="hb-sidebar-sort-btn"
              onClick={() => setSortType(st => st === 'position' ? 'time' : 'position')}
              title="点击在「按文件 / 按时间」之间切换"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 10px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '11px',
                backgroundColor: 'transparent',
                color: 'var(--text-muted)',
                transition: 'all 0.2s ease',
                fontWeight: 400
              }}
            >
              <span>{sortType === 'position' ? '📁' : '🕐'}</span>
              <span>{sortType === 'position' ? '按文件' : '按时间'}</span>
            </button>
          ) : (
            <button
              className="hb-sidebar-sort-btn"
              onClick={() => setSortType(st => st === 'position' ? 'time' : 'position')}
              title="点击在「按位置 / 按时间」之间切换"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 10px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '11px',
                backgroundColor: 'transparent',
                color: 'var(--text-muted)',
                transition: 'all 0.2s ease',
                fontWeight: 400
              }}
            >
              <span>{sortType === 'position' ? '📍' : '🕐'}</span>
              <span>{sortType === 'position' ? '按位置' : '按时间'}</span>
            </button>
          )}
          <button onClick={toggleExpandAll} style={sidebarToggleBtnStyle}>{allExpandedNow ? '⬆ 收起全部' : '⬇ 展开全部'}</button>
          {/* 标签区整块显隐开关：标签过多时折叠以节省空间 */}
          <button
            onClick={() => setTagsVisible(v => !v)}
            className="hb-sidebar-tag-area-toggle"
            style={sidebarToggleBtnStyle}
          >
            {tagsVisible ? '🏷️ 收起标签' : `🏷️ 标签 (${allTags.length})`}
          </button>
        </div>
        )}

        {themeFilter && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: '6px',
            padding: '6px 12px',
            backgroundColor: 'var(--background-secondary)',
            borderBottom: '1px solid var(--background-modifier-border)',
            fontSize: '11px'
          }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: getThemeColor(themeFilter), flex: '0 0 auto' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>主题 <b>{themeFilter}</b> · {currentBlocks.length} 块</span>
            <button
              onClick={() => setThemeFilter(null)}
              title="退出主题筛选，回到全部"
              style={{ marginLeft: 'auto', ...sidebarIconBtnStyle, padding: '3px 8px', flex: '0 0 auto' }}
            >✕ 退出</button>
          </div>
        )}

        {viewMode === 'themes' ? (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 12px' }}>
            {themeGroups.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', fontSize: '12px', color: 'var(--text-muted)' }}>
                {debouncedQuery.trim() ? '没有匹配「' + debouncedQuery + '」的主题' : '还没有可归组的高亮块（先给卡片选一个主题）'}
              </div>
            ) : (
              <>
                <div style={{ fontSize: '10px', opacity: 0.6, marginBottom: '8px' }}>
                  共 {themeGroups.length} 个主题（星标范围） · 点击卡片查看该主题下的块
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '1fr 1fr', gap: '8px' }}>
                  {themeGroups.map(g => (
                    <button
                      key={g.theme}
                      onClick={() => { setThemeFilter(g.theme); setViewMode('list') }}
                      title={`查看「${g.theme}」下的 ${g.count} 个块 · ${g.tags} 个标签 · ${g.files} 个文档`}
                      style={{
                        position: 'relative', textAlign: 'left', cursor: 'pointer', overflow: 'hidden',
                        aspectRatio: narrow ? '3 / 1' : '5 / 4', minHeight: narrow ? 88 : 118,
                        padding: '10px', borderRadius: '10px',
                        background: `color-mix(in srgb, ${g.color} 13%, var(--background-secondary))`,
                        border: `1px solid color-mix(in srgb, ${g.color} 38%, var(--background-modifier-border))`
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', minWidth: 0 }}>
                        <span style={{ fontSize: '14px', fontWeight: 700, color: g.color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{g.theme}</span>
                        {g.suspicious && (
                          <span title="疑似把文件名误填成了主题（会让主题分组越用越碎）" style={{ fontSize: '11px', flex: '0 0 auto', lineHeight: 1 }}>⚠️</span>
                        )}
                        <span style={{ fontSize: '10.5px', opacity: 0.62, flex: '0 0 auto', fontVariantNumeric: 'tabular-nums' }}>（{g.chars} 字）</span>
                      </div>
                      <div style={{ position: 'absolute', left: '10px', right: '10px', bottom: '27px', height: '1px', background: `color-mix(in srgb, ${g.color} 30%, transparent)` }} />
                      <div style={{ position: 'absolute', left: '10px', right: '10px', bottom: '8px', display: 'flex', gap: '10px', fontSize: '11px', opacity: 0.9 }}>
                        <span><b>{g.count}</b> 块</span>
                        <span><b>{g.tags}</b> 标签</span>
                        <span><b>{g.files}</b> 文档</span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : currentBlocks.length === 0 ? (
          <div style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '40px 20px',
            textAlign: 'center'
          }}>
            <SearchEmptyState query={debouncedQuery} onClear={() => setSearchQuery('')} />
          </div>
        ) : (
          <div ref={listContainerRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: '0 10px' }}>
            {renderItems.slice(0, visibleCount).map(it => (
              <BlockListItem
                key={it.type === 'header' ? 'h:' + it.filePath : it.block.id}
                item={it}
                collapsedFiles={collapsedFiles}
                onToggleFileCollapse={toggleFileCollapse}
                tagColors={tagColors}
                app={app}
                lastClickedBlockId={lastClickedBlockId}
                handleBlockClick={handleBlockClick}
                blockRefs={blockRefs.current}
                expandedIds={expandedIds}
                onToggleExpand={toggleExpand}
                onCopy={onCopy}
                onToggleFavorite={onToggleFavorite}
                onToggleStar={onToggleStar}
                onEdit={onEdit}
                searchQuery={debouncedQuery}
              />
            ))}
            {visibleCount < renderItems.length && (
              <button
                onClick={() => setVisibleCount(c => c + 40)}
                style={{
                  display: 'block', width: '100%', padding: '10px 12px', margin: '2px 0 14px',
                  borderRadius: '8px', cursor: 'pointer',
                  border: '1px dashed var(--background-modifier-border)',
                  background: 'var(--background-secondary)', color: 'var(--text-muted)', fontSize: '12px'
                }}
              >继续加载（已显示 {Math.min(visibleCount, renderItems.length)} / {renderItems.length}）</button>
            )}
          </div>
        )}
      </div>
    )
  }
)

interface BlockListItemData {
  collapsedFiles: Set<string>
  onToggleFileCollapse: (fp: string) => void
  tagColors: Record<string, string>
  /** 当前搜索词：用于卡片内文字高亮（与筛选共用） */
  searchQuery: string
  app: App
  lastClickedBlockId: string | null
  handleBlockClick: (block: HighlightBlock) => void
  blockRefs: Record<string, HTMLDivElement | null>
  /** 展开态块 id 集合（经 rowProps 传入） */
  expandedIds: Set<string>
  onToggleExpand: (id: string) => void
  onCopy?: (blockId: string) => void
  onToggleFavorite?: (blockId: string) => void
  onToggleStar?: (blockId: string) => void
  onEdit?: (block: HighlightBlock) => void
}

interface BlockListItemProps extends BlockListItemData {
  item: SidebarItem
}

function BlockListItem({ item, collapsedFiles, onToggleFileCollapse, tagColors, app, lastClickedBlockId, handleBlockClick, blockRefs, expandedIds, onToggleExpand, onCopy, onToggleFavorite, onToggleStar, onEdit, searchQuery }: BlockListItemProps) {
  const it = item
  if (!it) return null
  // 按文件分组头：点击折叠/展开该文件下的星标块
  if (it.type === 'header') {
    const fp = it.filePath
    const base = fp.split('/').pop() || fp
    const collapsed = collapsedFiles.has(fp)
    return (
      <div>
      <div
          className="hb-sidebar-file-group"
          onClick={() => onToggleFileCollapse(fp)}
          title="点击折叠 / 展开该文件的星标块"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 10px',
            marginBottom: GAP,
            cursor: 'pointer',
            borderRadius: '6px',
            background: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)'
          }}
        >
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', flex: '0 0 auto' }}>{collapsed ? '▶' : '▼'}</span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>📄 {base}</span>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', flex: '0 0 auto' }}>{it.count}</span>
        </div>
      </div>
    )
  }
  const block = it.block
  if (!block) return null
  const themeColor = getThemeColor(block.theme || '', getActivePlugin()?.settings?.themes, tagColors)
  const fullContent = block.content || ''
  // 渲染层去重：title 常由正文首行派生，卡片同时渲染标题与正文时首句会出现两次。
  // 仅影响显示，不回写 block.content（字数统计仍用全文）。
  const displayContent = dedupeTitleFromContent(block.title, fullContent).content

  // 主题胶囊：主题真实颜色（约 20% 透明度，不遮挡卡片文字）。
  // 加大尺寸 + 近似正方形（圆角由药丸 999 降为 8，纵向 padding 加大使其趋近方形），文字为主题名。
  const themeCapsuleStyle: React.CSSProperties = block.theme
    ? {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: '72%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        padding: '6px 13px',
        borderRadius: 8,
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1.4,
        letterSpacing: '0.3px',
        color: themeColor,
        backgroundColor: `color-mix(in srgb, ${themeColor} 20%, transparent)`,
        border: `1px solid color-mix(in srgb, ${themeColor} 38%, transparent)`,
      }
    : {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: '72%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        padding: '6px 13px',
        borderRadius: 8,
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1.4,
        letterSpacing: '0.3px',
        color: 'var(--text-muted)',
        backgroundColor: 'var(--background-modifier-border)',
        border: '1px solid transparent',
      }

  const moreBtnRef = useRef<HTMLButtonElement>(null)

  // 复用视图内高亮块菜单的同一套操作（编辑/收藏/计划引用/星标/跳转/复制/相关块/知识农场/评分）
  const showActionsMenu = useCallback((pos: { x: number; y: number }) => {
    if (!block) return
    const plugin = getActivePlugin()
    const menu = new Menu()
    if (onEdit) menu.addItem((item) => item.setIcon('pencil').setTitle('编辑').onClick(() => onEdit(block)))
    if (onToggleFavorite) menu.addItem((item) => item.setIcon(block.isFavorite ? 'star' : 'star-empty').setTitle(block.isFavorite ? '取消收藏' : '收藏').onClick(() => onToggleFavorite(block.id)))
    if (onToggleStar) menu.addItem((item) => item.setIcon(block.isStar ? 'star' : 'star-empty').setTitle(block.isStar ? '取消星标' : '星标（收藏的上位，互斥）').onClick(() => onToggleStar(block.id)))
    if (plugin && typeof (plugin as any).togglePlanToCite === 'function') {
      const isPlan = !!block.planToCite
      menu.addItem((item) => item.setIcon(isPlan ? 'pin' : 'pin-off').setTitle(isPlan ? '取消计划引用' : '计划引用').onClick(() => (plugin as any).togglePlanToCite(block.id)))
    }
    if (plugin && typeof (plugin as any).togglePendingRecycle === 'function') {
      const pending = !!block.pendingRecycle
      menu.addItem((item) => item.setIcon(pending ? 'archive-restore' : 'archive').setTitle(pending ? '取消待回收标记' : '🗑️ 标记为待回收').onClick(() => (plugin as any).togglePendingRecycle(block.id)))
    }
    menu.addItem((item) => item.setIcon('file-text').setTitle('跳转到文件').onClick(() => handleBlockClick(block)))
    menu.addItem((item) => item.setIcon('copy').setTitle('复制正文').onClick(() => { onCopy && onCopy(block.id) }))
    menu.addItem((item) => item.setIcon('text-cursor').setTitle('复制选中内容').onClick(async () => {
      const sel = window.getSelection()
      const text = sel ? sel.toString() : ''
      if (text && text.trim().length > 0) {
        await copyText(text, { ok: '已复制选中内容', label: '侧栏菜单·复制选中内容' })
      } else {
        onCopy && onCopy(block.id)
        new Notice('未选中文本，已复制整块正文')
      }
    }))
    menu.addItem((item) => item.setIcon('link').setTitle('复制块引用链接').onClick(async () => {
      const link = `[[${block.fileName}#^${block.id}]]`
      await copyText(link, { ok: `已复制: ${link}`, label: '侧栏菜单·复制块引用链接' })
    }))
    menu.addItem((item) => item.setIcon('tags').setTitle('查看包含标签的相关高亮块').onClick(() => showRelatedBlocksModal(app, block)))
    if (plugin) menu.addItem((item) => item.setIcon('seedling').setTitle('加入收件箱').onClick(guardAsync('侧栏菜单·加入收件箱', async () => { await addBlockToField(plugin as any, block.id) }, '加入收件箱失败')))
    if (plugin && typeof (plugin as any).handleRate === 'function') {
      menu.addSeparator()
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐ (1分)').onClick(() => (plugin as any).handleRate(block.id, 1)))
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐⭐ (2分)').onClick(() => (plugin as any).handleRate(block.id, 2)))
      menu.addItem((item) => item.setIcon('star').setTitle('评分: ⭐⭐⭐ (3分)').onClick(() => (plugin as any).handleRate(block.id, 3)))
    }
    menu.showAtPosition(pos)
  }, [app, block, onCopy, onEdit, onToggleFavorite, onToggleStar, handleBlockClick])

  const handleMoreClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    showActionsMenu({ x: e.clientX, y: e.clientY })
  }, [showActionsMenu])
  const expanded = expandedIds.has(block.id)
  const wordCount = countCharacters(fullContent)

  // 「展开全文」按钮的判定（HB-13，2026-11-12）
  // 旧实现只看字数：折叠态按 SIDEBAR_PREVIEW_CHARS 截断，但**视觉上**真正钳制正文的是
  // `.hb-sidebar-content` 的 `-webkit-line-clamp: 5`。两套口径一错位就出现两种情况：
  //   ① 340 字的卡片被 CSS 钳成 5 行 + …，字数却没超 500 → 没有「展开」入口，正文永远看不全；
  //   ② 42 字的卡片点一下就进入展开态 → 冒出「收起 ▲」，但根本没有可收起的东西。
  // 现在以 CSS 钳制为准：实测 scrollHeight > clientHeight 才算「可展开」，
  // 窗口宽度变化（侧栏拖宽/拖窄）由 ResizeObserver 重新判定；字数只留作超长兜底。
  const clip = useMemo(
    () => truncateByChars(displayContent, SIDEBAR_PREVIEW_CHARS),
    [displayContent]
  )
  const contentRef = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  React.useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    const measure = () => {
      // 展开态已解除钳制，量出来永远"不溢出"，会把「收起」弄没，所以跳过
      if (expanded) return
      setOverflowing(el.scrollHeight - el.clientHeight > 2)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [displayContent, block.id, expanded])
  const dateLabel = formatRelativeDate(new Date(block.createdAt || 0))
  const timeStr = formatRelativeTime(block.createdAt || 0)

  return (
      <div>
      <div
        ref={(el) => { blockRefs[block.id] = el }}
        data-block-id={block.id}
        className={"hb-sidebar-card" + (expanded ? " hb-sidebar-card--expanded" : "")}
        style={{
          height: 'auto',
          marginBottom: GAP,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'visible',
          ...(lastClickedBlockId === block.id ? { background: 'var(--background-modifier-active)', borderColor: themeColor, boxShadow: `0 3px 10px ${themeColor}20` } : {})
        }}
        onClick={() => onToggleExpand(block.id)}
        title="点击展开 / 收起全文"
      >
        <div className="hb-sidebar-date">{dateLabel}</div>
        <div className="hb-sidebar-card-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
          <span
            className="hb-sidebar-theme-capsule"
            title={block.theme ? `主题：${block.theme}` : '未分类'}
            style={themeCapsuleStyle}
          >{block.theme || '未分类'}</span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="hb-sb-iconbtn"
              aria-label="打开"
              title="打开（跳转到文件）"
              onClick={(e) => { e.stopPropagation(); handleBlockClick(block) }}
            >
              <ExternalLinkIcon size={14} />
            </button>
            {onCopy && (
              <button
                type="button"
                className="hb-sb-iconbtn"
                aria-label="复制正文"
                title="复制正文"
                onClick={(e) => { e.stopPropagation(); onCopy(block.id) }}
              >
                <CopyIcon size={14} />
              </button>
            )}
            <button
              ref={moreBtnRef}
              type="button"
              className="hb-sb-iconbtn"
              aria-label="更多操作"
              title="更多操作"
              onClick={handleMoreClick}
            >
              <MoreIcon size={14} />
            </button>
          </div>
        </div>
        {block.title && (
          <div className="hb-card-title">
            <MarkdownContent app={app} content={block.title} sourcePath={block.filePath} inline highlight={searchQuery} />
          </div>
        )}
        <div
          ref={contentRef}
          className="hb-sidebar-content"
          style={{
            marginBottom: block.title || block.theme ? 10 : 0,
            ...(expanded ? { display: 'block', overflow: 'visible' } : {})
          }}
        >
          <MarkdownContent app={app} content={expanded ? displayContent : clip.shown} sourcePath={block.filePath} highlight={searchQuery} />
        </div>
        <div className="hb-sidebar-bottom">
          <span className="hb-sidebar-filename">📄 {block.fileName}</span>
          <span>{wordCount} 字</span>
          {(block.copiedCount || 0) > 0 && <span style={{ color: 'var(--text-muted)' }}>📋 {block.copiedCount}</span>}
          <span style={{ whiteSpace: 'nowrap' }}>{timeStr}</span>
          {(block.isStar) && <span style={{ color: '#0ea5e9' }}>🔵 星标</span>}
        </div>
        {(clip.truncated || overflowing) && (
          <div
            onClick={(e) => { e.stopPropagation(); onToggleExpand(block.id) }}
            style={{ marginTop: 6, fontSize: 12, color: 'var(--color-accent)', cursor: 'pointer', textAlign: 'right', userSelect: 'none', flexShrink: 0 }}
          >
            {/* 与底部统计共用语义字数；`clip.total` 是含空白/标点的原始码点数，不能当字数 */}
            {expanded ? '收起 ▲' : `展开（${wordCount} 字）▾`}
          </div>
        )}
      </div>
    </div>
  )
}

ThemeSidebarView.displayName = 'ThemeSidebarView'
