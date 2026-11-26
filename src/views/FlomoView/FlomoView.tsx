import React, { useState, useMemo, memo, useCallback, useRef, useEffect } from 'react'
import { App } from 'obsidian'
import { HighlightBlock, SortBy } from '../../types'
import { formatDate, formatRelativeTime, groupByTimeRange, sortBlocks, countCharacters } from '../../utils/helpers'
import { formatDateString } from '../../utils/date'
import { sortByInterest, getBehaviorInterestHistory, calculateInterestScore, rerankWithDiversity, InterestRecord } from '../../utils/sorting'
import { HighlightBlockCard } from '../../components/HighlightBlockCard'
import { HeatmapCalendar } from '../../components/HeatmapCalendar'
import { GroupedVirtualScroll } from '../../components/GroupedVirtualScroll'
import { MobileTopBar } from '../../components/MobileTopBar'
import { showToolsMenuAt } from '../../components/ShellHeader'
import { MobileDrawer } from '../../components/MobileDrawer'
import { useSearchFilter } from '../../hooks/useSearchFilter'
import { SearchBar } from '../../components/SearchBar'
import { ViewLeftStatus } from '../../components/ViewLeftStatus'
import { adviseFlomo } from '../../components/viewAdvisor'
import { injectEcoStyles } from '../../components/MemoryEcoView/injectEcoStyles'
import { FilterPanel } from '../../components/FilterPanel'
import { TagFilter, buildTagTree, TagFilterTag } from '../../components/TagFilter'
import { safeTheme } from '../../core/schemaGuards'
import { hasUserTitle } from '../../core/blockTitle'
import { openCardMenu } from '../../components/CardMoreMenu'

interface Props {
  app: App
  /** 插件实例：移动端顶栏的「☰ 切视图 / ⋯ 工具」要调插件上的激活与弹窗方法（2026-10-16 补传，原先漏了导致 TS2552） */
  plugin?: any
  blocks: HighlightBlock[]
  tagColors: Record<string, string>
  themes?: { name: string; color: string }[]
  themeColors?: Record<string, string>
  isMobile?: boolean
  onCopy: (blockId: string) => void
  onNavigate: (filePath: string, lineNumber: number, blockId?: string) => void
  onToggleFavorite?: (blockId: string) => void
  onEdit?: (block: HighlightBlock) => void
  onRate?: (blockId: string, rating: number) => void
  onBlockFocus?: (blockId: string) => void
  focusedBlockId?: string
  onInspiration?: () => void
  onRoam?: (blocks: HighlightBlock[]) => void
  onQuickNote?: () => void
  onDailyReviewPrompt?: () => void
  dailyReviewCount?: number
  showRelativeTime?: boolean
  defaultSort?: SortBy
}

export const FlomoView = memo(function FlomoView({ 
  app,
  plugin,
  blocks, 
  tagColors, 
  themes = [],
  themeColors = {},
  isMobile = false, 
  onCopy, 
  onNavigate, 
  onToggleFavorite,
  onEdit,
  onRate,
  onBlockFocus,
  focusedBlockId,
  onInspiration,
  onRoam,
  onQuickNote,
  onDailyReviewPrompt,
  dailyReviewCount = 3,
  showRelativeTime = true,
  defaultSort = 'createdAt'
}: Props) {
  const [selectedTimeFilter, setSelectedTimeFilter] = useState<'all' | 'today' | 'week' | 'month' | 'year' | 'favorites'>('all')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null)
  // Flomo 不支持按「文件名」排序，故 fileName 时回退到创建时间
  const [sortBy, setSortBy] = useState<'createdAt' | 'updatedAt' | 'copiedCount' | 'wordCount' | 'themeGroup'>(defaultSort === 'fileName' ? 'createdAt' : defaultSort)
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [selectedRetrieval, setSelectedRetrieval] = useState<string | undefined>(undefined)
  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined)
  const [flowMode, setFlowMode] = useState<'timeline' | 'dynamic'>('timeline')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showMobileSearch, setShowMobileSearch] = useState(false)
  const [showReviewBanner, setShowReviewBanner] = useState(true)  // F1：今日回顾横幅展开状态
  const [explainOpen, setExplainOpen] = useState(() => !isMobile)  // 移动端模式说明默认折叠
  const {
    options,
    updateOption,
    search,
    searchText,
    setSearchText,
    searchHistory,
    clearHistory,
    showFilterPanel,
    setShowFilterPanel,
    isFilterActive,
    availableThemes,
    availableTags
  } = useSearchFilter(blocks)


  
  const interestHistory = useMemo<InterestRecord[]>(() => {
    return getBehaviorInterestHistory(blocks)
  }, [blocks])
  
  const allTags = useMemo(() => {
    return [...new Set(blocks.flatMap(b => b.tags || []))]
  }, [blocks])

  const tagTree = useMemo<TagFilterTag[]>(() => buildTagTree(blocks), [blocks])

  // F1：今日回顾——取最久未更新的 N 条旧块（reviewCount 未持久化到块，以 updatedAt 升序代理“久未复习”）
  const reviewBlocks = useMemo<HighlightBlock[]>(() => {
    if (blocks.length === 0) return []
    return [...blocks]
      .sort((a, b) => (a.updatedAt - b.updatedAt) || (a.createdAt - b.createdAt))
      .slice(0, dailyReviewCount)
  }, [blocks, dailyReviewCount])

  // F3：懒触发——FlomoView 挂载（即当天首次打开）时请求每日推送（插件侧按日期去重）
  useEffect(() => { injectEcoStyles() }, [])

  // 左侧分区状态话术 + 建议：灵感总量与近 7 天新增（数据派生）
  const flomoAdvice = useMemo(() => {
    const now = Date.now()
    const week = 7 * 24 * 3600 * 1000
    const recent7 = blocks.filter(b => b.createdAt && now - b.createdAt < week).length
    const favorites = blocks.filter(b => b.isFavorite).length
    return adviseFlomo({ total: blocks.length, recent7, favorites })
  }, [blocks])

  useEffect(() => {
    onDailyReviewPrompt?.()
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const filteredBlocks = useMemo(() => {
    let result = [...blocks]
    
    if (selectedTag) {
      // 使用 startsWith 逻辑：点击父标签时显示包含父标签及所有子标签的块
      // 如果 selectedTag 以特殊标记结尾（如 :direct），则只显示直接使用该标签的块
      if (selectedTag.endsWith(':direct')) {
        const actualTag = selectedTag.slice(0, -7)  // 移除 ':direct' 后缀
        result = result.filter(b => b.tags.includes(actualTag))
      } else {
        result = result.filter(b => b.tags.some(t => t === selectedTag || t.startsWith(selectedTag + '/')))
      }
    }
    
    if (selectedRetrieval) {
      switch (selectedRetrieval) {
        case 'noTags':
          result = result.filter(b => b.tags.length === 0)
          break
        case 'noTheme':
          result = result.filter(b => !b.theme)
          break
      }
    }
    
    if (searchText.trim()) {
      const query = searchText.toLowerCase()
      result = result.filter(b =>
        b.content.toLowerCase().includes(query) ||
        b.title?.toLowerCase().includes(query) ||
        b.tags.some(t => t.toLowerCase().includes(query)) ||
        b.theme?.toLowerCase().includes(query)
      )
    }

    if (options.hasNoTheme) {
      result = result.filter(b => !safeTheme(b).trim())
    }
    if (options.hasNoTitle) {
      result = result.filter(b => !hasUserTitle(b))
    }
    if (options.hasNoTags) {
      result = result.filter(b => !b.tags || b.tags.length === 0)
    }
    if (options.minWordCount > 0) {
      result = result.filter(b => countCharacters(b.content || '') >= options.minWordCount)
    }
    // 局部常量：闭包内读 options.maxWordCount 会丢收窄
    const maxWordCount = options.maxWordCount
    if (maxWordCount !== null && maxWordCount > 0) {
      result = result.filter(b => countCharacters(b.content || '') <= maxWordCount)
    }
    if (options.recentlyEdited) {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
      result = result.filter(b => (b.updatedAt || b.createdAt) >= sevenDaysAgo)
    }
    
    if (selectedDate) {
      result = result.filter(b => {
        const blockDate = formatDateString(new Date(b.createdAt))
        return blockDate === selectedDate
      })
    } else if (selectedTimeFilter !== 'all') {
      const now = Date.now()
      const today = new Date().setHours(0, 0, 0, 0)
      const weekStart = new Date(today - (new Date().getDay() - 1) * 86400000).setHours(0, 0, 0, 0)
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).setHours(0, 0, 0, 0)
      const yearStart = new Date(new Date().getFullYear(), 0, 1).setHours(0, 0, 0, 0)
      
      switch (selectedTimeFilter) {
        case 'today':
          result = result.filter(b => b.createdAt >= today)
          break
        case 'week':
          result = result.filter(b => b.createdAt >= weekStart)
          break
        case 'month':
          result = result.filter(b => b.createdAt >= monthStart)
          break
        case 'year':
          result = result.filter(b => b.createdAt >= yearStart)
          break
        case 'favorites':
          result = result.filter(b => b.isFavorite)
          break
      }
    }
    
    if (flowMode === 'dynamic') {
      // 多样性重排：相关性排序 + 60/30/10 配额 + 滑动打散，防信息茧房
      return rerankWithDiversity(result, interestHistory).ordered
    }
    
    return sortBlocks(result, sortBy, sortOrder)
  }, [blocks, selectedTimeFilter, selectedTag, sortBy, sortOrder, selectedRetrieval, selectedDate, searchText, flowMode, interestHistory, options])

  // 动态流下被判定为"探索性内容"的块 id 集合，用于渲染 🧭 角标
  const dynamicExploreIds = useMemo(() => {
    if (flowMode !== 'dynamic') return new Set<string>()
    return rerankWithDiversity(filteredBlocks, interestHistory).exploreIds
  }, [filteredBlocks, interestHistory, flowMode])
  
  // 判断是否需要按时间分组
  const needsTimeGrouping = sortBy === 'createdAt' || sortBy === 'updatedAt'
  const grouped = useMemo(() => {
    if (needsTimeGrouping) {
      return groupByTimeRange(filteredBlocks)
    } else {
      // 对于其他排序方式，不按时间分组，直接显示全部
      return { '': filteredBlocks }
    }
  }, [filteredBlocks, needsTimeGrouping])
  
  const stats = useMemo(() => {
    const today = new Date().setHours(0, 0, 0, 0)
    return {
      total: blocks.length,
      tags: allTags.length,
      todayCount: blocks.filter(b => b.createdAt >= today).length
    }
  }, [blocks, allTags])
  
  const handleCopy = useCallback((blockId: string) => {
    onCopy(blockId)
  }, [onCopy])
  
  const handleNavigate = useCallback((filePath: string, lineNumber: number, blockId?: string) => {
    onNavigate(filePath, lineNumber, blockId)
  }, [onNavigate])
  
  const handleToggleFavorite = useCallback((blockId: string) => {
    if (onToggleFavorite) {
      onToggleFavorite(blockId)
    }
  }, [onToggleFavorite])
  
  const contentContainerRef = useRef<HTMLDivElement>(null)
  // HZ-17：移动端真正滚动的是父级 `.hb-mobile-main-content`，这里持有它的 ref 才能「一键回顶」
  const mobileMainRef = useRef<HTMLDivElement>(null)
  const [showBackTop, setShowBackTop] = useState(false)
  
  const groupedArray = useMemo(() => {
    const result: { group: string; items: HighlightBlock[] }[] = []
    Object.entries(grouped).forEach(([group, items]) => {
      result.push({ group, items })
    })
    return result
  }, [grouped])
  
  const favoritesCount = blocks.filter(b => b.isFavorite).length
  const noTagsCount = blocks.filter(b => (b.tags ?? []).length === 0).length
  const noThemeCount = blocks.filter(b => !b.theme).length
  
  const timeFilterCounts = useMemo(() => {
    const now = Date.now()
    const today = new Date().setHours(0, 0, 0, 0)
    const weekStart = new Date(today - (new Date().getDay() - 1) * 86400000).setHours(0, 0, 0, 0)
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).setHours(0, 0, 0, 0)
    const yearStart = new Date(new Date().getFullYear(), 0, 1).setHours(0, 0, 0, 0)
    
    return {
      today: blocks.filter(b => b.createdAt >= today).length,
      week: blocks.filter(b => b.createdAt >= weekStart).length,
      month: blocks.filter(b => b.createdAt >= monthStart).length,
      year: blocks.filter(b => b.createdAt >= yearStart).length
    }
  }, [blocks])
  
  const filterButtons = useMemo(() => [
    { filter: 'all' as const, label: '全部笔记', icon: '📋', count: blocks.length },
    { filter: 'favorites' as const, label: '收藏', icon: '⭐', count: favoritesCount },
    { filter: 'today' as const, label: '今天', icon: '☀️', count: timeFilterCounts.today },
    { filter: 'week' as const, label: '本周', icon: '📅', count: timeFilterCounts.week },
    { filter: 'month' as const, label: '本月', icon: '🗓️', count: timeFilterCounts.month },
    { filter: 'year' as const, label: '今年', icon: '📆', count: timeFilterCounts.year }
  ], [blocks.length, favoritesCount, timeFilterCounts])
  
  const retrievalOptions = useMemo(() => [
    { key: 'noTags', label: '无标签', count: noTagsCount },
    { key: 'noTheme', label: '无主题', count: noThemeCount }
  ], [noTagsCount, noThemeCount])


  // ====== 移动端标题 ======
  const mobileTitle = selectedTag ? (
    selectedTag.endsWith(':direct') 
      ? `#${selectedTag.slice(0, -7)}（直接）` 
      : `#${selectedTag}`
  ) : (
    selectedTimeFilter === 'all' ? '全部笔记' :
    selectedTimeFilter === 'today' ? '今天' :
    selectedTimeFilter === 'week' ? '本周' :
    selectedTimeFilter === 'month' ? '本月' : '今年'
  )

  // ====== 抽屉内任一选项点击后自动关闭 ======
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  // ====== 侧边栏内容（桌面左侧栏 / 移动端抽屉共用） ======
  const sidebarContent = (
    <>
      <ViewLeftStatus advice={flomoAdvice} />
      {/* 统计卡片 */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gap: '10px',
        marginBottom: '16px'
      }}>
        <div className="hb-flomo-stat-card">
          <div className="hb-flomo-stat-value" style={{ color: 'var(--color-accent)' }}>{stats.total}</div>
          <div className="hb-flomo-stat-label">笔记</div>
        </div>
        <div className="hb-flomo-stat-card">
          <div className="hb-flomo-stat-value" style={{ color: 'var(--color-accent)' }}>{stats.tags}</div>
          <div className="hb-flomo-stat-label">标签</div>
        </div>
        <div className="hb-flomo-stat-card">
          <div className="hb-flomo-stat-value" style={{ color: 'var(--color-accent)' }}>{stats.todayCount}</div>
          <div className="hb-flomo-stat-label">今日</div>
        </div>
      </div>

      {/* 热力图 */}
      <div style={{ marginBottom: '16px', overflowX: 'auto' }}>
        <HeatmapCalendar 
          blocks={blocks} 
          onDateSelect={(date) => {
            if (selectedDate === date) {
              setSelectedDate(undefined)
            } else {
              setSelectedDate(date)
              setSelectedTimeFilter('all')
              setSelectedRetrieval(undefined)
            }
            closeDrawer()
          }}
          selectedDate={selectedDate}
        />
      </div>

      {/* 清除日期筛选按钮 */}
      {selectedDate && (
        <div style={{ marginBottom: '16px' }}>
          <button
            onClick={() => { setSelectedDate(undefined); closeDrawer() }}
            style={{
              width: '100%', padding: '10px 14px', textAlign: 'left',
              border: 'none', borderRadius: '8px', backgroundColor: 'var(--color-accent)',
              color: 'white', cursor: 'pointer', fontSize: '14px', fontWeight: 600,
              transition: 'all 0.15s ease', display: 'flex', alignItems: 'center', justifyContent: 'space-between'
            }}
          >
            <span>📅 {selectedDate}</span>
            <span style={{ fontSize: '16px' }}>✕</span>
          </button>
        </div>
      )}

      {/* 时间筛选 */}
      <div style={{ marginBottom: '16px' }}>
        <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>时间</h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {filterButtons.map((btn) => (
            <button
              key={btn.filter}
              onClick={() => { setSelectedTimeFilter(btn.filter); setSelectedRetrieval(undefined); closeDrawer() }}
              style={{
                width: '100%', padding: '10px 14px', textAlign: 'left', border: 'none',
                borderRadius: '8px', backgroundColor: selectedTimeFilter === btn.filter ? 'var(--color-accent)' : 'transparent',
                color: selectedTimeFilter === btn.filter ? 'white' : 'var(--text-normal)',
                cursor: 'pointer', fontSize: '14px', fontWeight: selectedTimeFilter === btn.filter ? 600 : 400, transition: 'all 0.15s ease'
              }}
            >
              <span style={{ marginRight: '8px' }}>{btn.icon}</span>
              {btn.label}
              <span style={{ float: 'right', fontSize: '12px', opacity: 0.7 }}>{btn.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 检索式 */}
      <div style={{ marginBottom: '16px' }}>
        <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>检索式</h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {retrievalOptions.map((option) => (
            <button
              key={option.key}
              onClick={() => { setSelectedRetrieval(selectedRetrieval === option.key ? undefined : option.key); setSelectedTimeFilter('all'); closeDrawer() }}
              style={{
                width: '100%', padding: '10px 14px', textAlign: 'left', border: 'none',
                borderRadius: '8px', backgroundColor: selectedRetrieval === option.key ? 'var(--color-accent)' : 'transparent',
                color: selectedRetrieval === option.key ? 'white' : 'var(--text-normal)',
                cursor: 'pointer', fontSize: '14px', fontWeight: selectedRetrieval === option.key ? 600 : 400, transition: 'all 0.15s ease'
              }}
            >
              <span style={{ marginRight: '8px' }}>🔍</span>
              {option.label}
              <span style={{ float: 'right', fontSize: '12px', opacity: 0.7 }}>{option.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 标签筛选 - 分级标签树（共享 TagFilter 组件） */}
      {allTags.length > 0 && (
        <div>
          <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>标签</h4>
          <TagFilter
            variant="tree"
            tags={tagTree}
            selected={selectedTag}
            onSelect={(t) => { setSelectedTag(t); closeDrawer() }}
            searchable
            tagColors={tagColors}
          />
        </div>
      )}
    </>
  )

  // ====== 主内容区（卡片列表 + 搜索 + 排序） ======
  const mainContent = (
    <>
      {/* F1：今日回顾横幅 */}
      {reviewBlocks.length > 0 && (
        <div style={{ marginBottom: '16px', padding: '14px', borderRadius: '12px', background: 'linear-gradient(135deg, var(--background-secondary), var(--background-primary))', border: '1px solid var(--background-modifier-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: showReviewBanner ? '10px' : 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)' }}>
              📖 今日回顾 · {reviewBlocks.length} 条
            </div>
            <button
              onClick={() => setShowReviewBanner(v => !v)}
              style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px' }}
            >
              {showReviewBanner ? '收起' : '展开'}
            </button>
          </div>
          {showReviewBanner && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {reviewBlocks.map(b => (
                <div
                  key={b.id}
                  onClick={() => onNavigate(b.filePath, b.lineNumber ?? 0, b.id)}
                  style={{ cursor: 'pointer', padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)' }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {b.title || (b.content || '').substring(0, 40) || '未命名'}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    更新于 {formatRelativeTime(b.updatedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 标题行 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-normal)', margin: 0 }}>
          <span style={{ marginRight: '8px' }}>📝</span>
          {mobileTitle}
        </h2>
        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>共 {filteredBlocks.length} 条</div>
      </div>

      <div className="hb-flomo-toolbar">
      {/* 搜索框（移动端已上移到顶栏单行，桌面端保留） */}
      {!isMobile && (
      <div className="hb-search-bar" style={{ width: '100%', marginBottom: '12px' }}>
        <SearchBar
          searchText={searchText}
          searchHistory={searchHistory}
          onSearchChange={setSearchText}
          onSearch={search}
          onClearHistory={clearHistory}
          onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
          isFilterActive={isFilterActive}
          placeholder="搜索高亮块..."
          showFilter={true}
        />
      </div>
      )}
      {/* 筛选面板 */}
      {showFilterPanel && (
        <FilterPanel
          options={options}
          onUpdateOption={updateOption}
          onClose={() => setShowFilterPanel(false)}
          availableThemes={availableThemes}
          availableTags={availableTags}
        />
      )}

            {/* 模式切换（移动端已合并至顶部导航栏的切换按钮，此处仅桌面端显示） */}
      {!isMobile && (
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px', backgroundColor: 'var(--background-secondary)', borderRadius: '8px', marginBottom: '12px' }}>
        <button onClick={() => setFlowMode('timeline')} style={{ padding: '8px 16px', border: 'none', borderRadius: '6px', backgroundColor: flowMode === 'timeline' ? 'var(--color-accent)' : 'transparent', color: flowMode === 'timeline' ? 'white' : 'var(--text-normal)', fontSize: '13px', fontWeight: flowMode === 'timeline' ? 600 : 400, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s ease' }}>
          <span>⏱️</span>时间流
        </button>
        <button onClick={() => setFlowMode('dynamic')} style={{ padding: '8px 16px', border: 'none', borderRadius: '6px', backgroundColor: flowMode === 'dynamic' ? 'var(--color-accent)' : 'transparent', color: flowMode === 'dynamic' ? 'white' : 'var(--text-normal)', fontSize: '13px', fontWeight: flowMode === 'dynamic' ? 600 : 400, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s ease' }}>
          <span>🌀</span>动态流
        </button>
      </div>
      )}
      </div>

      {/* 模式说明（移动端默认折叠，点击展开） */}
      <div style={{ padding: '10px 12px', backgroundColor: 'var(--background-tertiary)', borderRadius: '8px', borderLeft: '3px solid var(--color-accent)', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }} onClick={() => setExplainOpen(o => !o)}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            <strong style={{ color: 'var(--text-normal)' }}>{flowMode === 'timeline' ? '⏱️ 时间流' : '🌀 动态流'}</strong>
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', userSelect: 'none' }}>{explainOpen ? '收起 ▲' : '说明 ▼'}</span>
        </div>
        {explainOpen && (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.6', marginTop: '6px' }}>
            {flowMode === 'timeline' ? <span>：按照创建或更新时间顺序显示您的笔记，最新的内容优先展示。</span> : <span>：依据您近期的访问、复制与收藏行为动态排序（越活跃越靠前），自动识别您近期关注的主题，让相关度高的笔记优先显示，帮助您发现知识之间的联系。</span>}
          </div>
        )}
      </div>

      {/* F2：随机漫步入口 */}
      {onInspiration && (
        <button
          onClick={onInspiration}
          style={{ width: '100%', marginBottom: '12px', padding: '10px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', backgroundColor: 'var(--background-primary)', color: 'var(--text-normal)', fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
        >
          🎲 随机漫步
        </button>
      )}

      {/* 随机漫游入口 */}
      {blocks.length > 0 && (
        <button
          onClick={() => onRoam?.(blocks)}
          style={{ width: '100%', marginBottom: '12px', padding: '10px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', backgroundColor: 'var(--background-primary)', color: 'var(--text-normal)', fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
        >
          🧭 随机漫游
        </button>
      )}

      {/* 就地记闪念：发现灵感立刻写下，打通发现→记录闭环（X2） */}
      {onQuickNote && (
        <button
          onClick={onQuickNote}
          style={{ width: '100%', marginBottom: '12px', padding: '10px', border: '1px solid var(--interactive-accent)', borderRadius: '8px', backgroundColor: 'var(--interactive-accent)', color: 'var(--text-on-accent)', fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
        >
          ✍️ 记一条闪念
        </button>
      )}

      {/* HZ-17：① 切流给一颗**带文字**的常显按钮（原来只有顶栏一个 ⏱️ 图标，点错旁边 ⚙️ 就"变成别的界面"）；
          ② 5 颗排序胶囊收成一颗「⇅ 排序：当前项」+ 菜单（原来 5 颗各自看像 5 个功能）。 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <button
          onClick={() => setFlowMode(flowMode === 'timeline' ? 'dynamic' : 'timeline')}
          style={{
            padding: '7px 12px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px',
            backgroundColor: flowMode === 'dynamic' ? 'var(--interactive-accent)' : 'var(--background-secondary)',
            color: flowMode === 'dynamic' ? 'var(--text-on-accent)' : 'var(--text-normal)',
            fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', minHeight: '34px'
          }}
          title="切换时间流（按时间排）与动态流（按关注度推荐）"
        >
          {flowMode === 'timeline' ? '⏱ 时间流' : '🌀 动态流'} ⇄
        </button>
        <button
          onClick={(e) => {
            if (flowMode === 'dynamic') return
            const sorts = [
              { key: 'createdAt' as const, label: '创建时间' },
              { key: 'updatedAt' as const, label: '更新时间' },
              { key: 'copiedCount' as const, label: '复制次数' },
              { key: 'wordCount' as const, label: '字数' },
              { key: 'themeGroup' as const, label: '主题分组' },
            ]
            openCardMenu([
              ...sorts.map(s => ({
                title: (sortBy === s.key ? '✓ ' : '') + '按' + s.label,
                onClick: () => { setSortBy(s.key as any); setSortOrder('desc') },
              })),
              {
                title: sortOrder === 'desc' ? '⇵ 改为升序' : '⇵ 改为降序',
                separatorBefore: true,
                onClick: () => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc'),
              },
            ], { anchorEl: e.currentTarget as HTMLElement })
          }}
          disabled={flowMode === 'dynamic'}
          style={{
            padding: '7px 12px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px',
            backgroundColor: 'var(--background-secondary)', color: 'var(--text-normal)',
            fontSize: '13px', cursor: flowMode === 'dynamic' ? 'default' : 'pointer',
            display: 'flex', alignItems: 'center', gap: '4px', minHeight: '34px',
            opacity: flowMode === 'dynamic' ? 0.5 : 1
          }}
          title={flowMode === 'dynamic' ? '动态流按关注度排序，切回时间流后可自选排序' : '排序方式与升降序'}
        >
          ⇅ {({ createdAt: '创建时间', updatedAt: '更新时间', copiedCount: '复制次数', wordCount: '字数', themeGroup: '主题分组' } as Record<string, string>)[sortBy as string] || '创建时间'} {sortOrder === 'desc' ? '↓' : '↑'}
        </button>
      </div>



{flowMode === 'dynamic' && (() => {
    const topTags = [...interestHistory].sort((a, b) => b.weight - a.weight).slice(0, 3)
    if (topTags.length === 0) return null
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12, padding: '6px 10px', borderRadius: 8, background: 'var(--background-secondary)', fontSize: 12, color: 'var(--text-muted)' }}>
        <span>🔥 本周关注：</span>
        {topTags.map(t => (
          <span key={t.tag} onClick={() => setSelectedTag(t.tag)} style={{ cursor: 'pointer', padding: '2px 8px', borderRadius: 10, background: 'color-mix(in srgb, var(--interactive-accent) 22%, transparent)', color: 'var(--text-normal)', fontWeight: 600 }}>{t.tag}</span>
        ))}
      </div>
    )
  })()}

      {/* 卡片列表 */}
      {filteredBlocks.length === 0 ? (() => {
        // HZ-18：搜索/筛选命中 0 条时，原来还提示「使用 highlight-block 创建第一个」——
        // 明明是筛掉了却说库里没内容。分开两种空态，并给一键清除。
        const filtered = !!(searchText.trim() || selectedTag || selectedTheme)
        return (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>{filtered ? '🔍' : '✨'}</div>
            <p style={{ fontSize: '18px', marginBottom: '8px' }}>{filtered ? '没有匹配的高亮块' : '这里空空如也'}</p>
            {filtered ? (
              <>
                <p style={{ fontSize: '14px', marginBottom: '12px' }}>
                  当前条件{searchText.trim() ? `「${searchText.trim()}」` : ''}
                  {selectedTag ? ` · #${selectedTag}` : ''}
                  {selectedTheme ? ` · 主题 ${selectedTheme}` : ''} 下没有结果
                </p>
                <button
                  className="hb-btn-ghost"
                  style={{ minHeight: '36px', padding: '0 14px' }}
                  onClick={() => { setSearchText(''); setSelectedTag(null); setSelectedTheme(null) }}
                >清除搜索与筛选</button>
              </>
            ) : (
              <p style={{ fontSize: '14px' }}>使用 <code>`highlight-block`</code> 创建你的第一个高亮块</p>
            )}
          </div>
        )
      })() : filteredBlocks.length <= 50 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '80px' }}>
          {Object.entries(grouped).map(([group, groupBlocks]) => (
            <div key={group}>
              {needsTimeGrouping && group && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid var(--background-modifier-border)' }}>
                  <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>{group}</h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{groupBlocks.length} 条</span>
                </div>
              )}
              {groupBlocks.map(block => (
                <HighlightBlockCard key={block.id} block={block} onCopy={() => handleCopy(block.id)} onNavigate={() => handleNavigate(block.filePath, block.lineNumber || 0, block.id)} onToggleFavorite={onToggleFavorite ? () => handleToggleFavorite(block.id) : undefined} app={app} onEdit={onEdit ? () => onEdit(block) : undefined} onRate={onRate ? (r) => onRate(block.id, r) : undefined} tagColors={tagColors} themes={themes} isMobile={isMobile} showRelativeTime={showRelativeTime} highlightSearchTerm={searchText} onTagClick={(tag) => setSelectedTag(tag)} onThemeClick={(t) => setSelectedTheme(t)} customBadge={flowMode === 'dynamic' ? (dynamicExploreIds.has(block.id) ? '🧭探索' : `🔥${Math.round(calculateInterestScore(block, interestHistory, selectedTheme ?? undefined))}`) : undefined} />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div ref={contentContainerRef} style={{ flex: 1, minHeight: 0 }}>
          <GroupedVirtualScroll<HighlightBlock>
            groups={groupedArray} itemHeight={120} groupHeaderHeight={50} getItemKey={(b) => b.id}
            resetKey={searchText + '|' + sortBy + '|' + sortOrder + '|' + (selectedTag ?? '') + '|' + flowMode}
            renderGroupHeader={(group, itemCount) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid var(--background-modifier-border)' }}>
                <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>{group}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{itemCount} 条</span>
              </div>
            )}
            renderItem={(block) => (
              <div style={{ marginBottom: '12px' }}>
                <HighlightBlockCard key={block.id} block={block} onCopy={() => handleCopy(block.id)} onNavigate={() => handleNavigate(block.filePath, block.lineNumber || 0, block.id)} onToggleFavorite={onToggleFavorite ? () => handleToggleFavorite(block.id) : undefined} app={app} onEdit={onEdit ? () => onEdit(block) : undefined} onRate={onRate ? (r) => onRate(block.id, r) : undefined} tagColors={tagColors} themes={themes} isMobile={isMobile} showRelativeTime={showRelativeTime} highlightSearchTerm={searchText} onTagClick={(tag) => setSelectedTag(tag)} onThemeClick={(t) => setSelectedTheme(t)} customBadge={flowMode === 'dynamic' ? (dynamicExploreIds.has(block.id) ? '🧭探索' : `🔥${Math.round(calculateInterestScore(block, interestHistory, selectedTheme ?? undefined))}`) : undefined} />
              </div>
            )}
          />
        </div>
      )}
    </>
  )

  // ====== 移动端布局：顶部导航栏 + 左侧抽屉 + 主屏卡片列表 ======
  if (isMobile) {
    return (
      <>
        <MobileTopBar
          showMenu={true}
          onMenuClick={() => setDrawerOpen(true)}
          inlineSearch={
            <SearchBar
              searchText={searchText}
              searchHistory={searchHistory}
              onSearchChange={setSearchText}
              onSearch={search}
              onClearHistory={clearHistory}
              onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
              isFilterActive={isFilterActive}
              placeholder="搜索高亮块..."
              showFilter={false}
            />
          }
                    actionSlot={
            <>
              {/* 2026-10-14：三个按钮全部图标化。原来「⏱️时间流」是文字按钮，
                  在 44px 固定宽里必然被裁/压到邻居，用户反馈"和筛选挤在一起"。 */}
              <button
                className="hb-mobile-topbar-action"
                onClick={() => setFlowMode(flowMode === 'timeline' ? 'dynamic' : 'timeline')}
                aria-label="切换时间流/动态流"
                title={flowMode === 'timeline' ? '当前：时间流 · 点按切换为动态流' : '当前：动态流 · 点按切换为时间流'}
              >
                {flowMode === 'timeline' ? '⏱️' : '🌀'}
              </button>
              {/* HZ-18：这里原来还有一颗「☰ 切视图」，与左上角 ☰（打开"筛选与导航"抽屉）重复 ——
                  抽屉里本来就有视图切换，同一屏两颗 ☰ 会挤掉搜索框宽度。只保留抽屉那一颗。 */}
              <button className="hb-mobile-topbar-action" onClick={() => setShowFilterPanel(!showFilterPanel)} aria-label="筛选">⚙️</button>
            </>
          }
        />
        <MobileDrawer isOpen={drawerOpen} title="筛选与导航" onClose={() => setDrawerOpen(false)}>
          {sidebarContent}
          {/* 壳头的「⋯ 工具」在移动端没了落脚处，收进抽屉底部（今日概览/主题/溪流/设置/检测修复） */}
          <div className="hb-flomo-drawer-tools">
            <button
              className="hb-flomo-drawer-tools-btn"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                setDrawerOpen(false)
                showToolsMenuAt(plugin, r.left, r.top)
              }}
            >
              {/* HZ-19：原来这行写满「今日概览 / 主题 / 溪流 / 设置 / 检测修复」25 个字，
                  手机上必折行、又贴在最底部，看着像上一版残留的尾巴。压缩成一个工具图标 + 短文案，样式改成轻量行。 */}
              ⚙️ 更多工具
            </button>
          </div>
        </MobileDrawer>
        <div
          className="hb-mobile-main-content"
          ref={mobileMainRef}
          style={{ padding: '16px' }}
          onScroll={(e) => {
            const top = (e.currentTarget as HTMLDivElement).scrollTop
            setShowBackTop(top > 400)
          }}
        >
          {mainContent}
        </div>
        {/* HZ-17：一键回到顶部（长列表滚很久才回得去）。滚动超过一屏才出现，避免常驻遮挡。 */}
        {showBackTop && (
          <button
            className="hb-flomo-backtop"
            onClick={() => {
              mobileMainRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
              contentContainerRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
              setShowBackTop(false)
            }}
            title="回到顶部"
            aria-label="回到顶部"
          >↑</button>
        )}
      </>
    )
  }

  // ====== 桌面端布局 ======
  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', flexDirection: 'row' }}>
      {/* 左侧边栏 */}
      <div style={{ width: '280px', flexShrink: 0, minHeight: 0, backgroundColor: 'var(--background-secondary)', borderRight: '1px solid var(--background-modifier-border)', padding: '20px', overflowY: 'auto' }}>
        {sidebarContent}
      </div>

      {/* 右侧内容区 */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '24px', maxWidth: '800px', margin: '0 auto', width: '100%' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ fontSize: '24px', fontWeight: 600, color: 'var(--text-normal)', margin: 0 }}>
              <span style={{ marginRight: '8px' }}>📝</span>
              {mobileTitle}
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>共 {filteredBlocks.length} 条</div>
          </div>

          {/* 搜索框 */}
          <div className="hb-search-bar" style={{ width: '100%', maxWidth: '400px' }}>
            <SearchBar
              searchText={searchText}
              searchHistory={searchHistory}
              onSearchChange={setSearchText}
              onSearch={search}
              onClearHistory={clearHistory}
              onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
              isFilterActive={isFilterActive}
              placeholder="搜索高亮块..."
              showFilter={true}
            />
          </div>
          {/* 筛选面板 - 桌面端也必须渲染（修复点击⚙️打不开筛选） */}
          {showFilterPanel && (
            <FilterPanel
              options={options}
              onUpdateOption={updateOption}
              onClose={() => setShowFilterPanel(false)}
              availableThemes={availableThemes}
              availableTags={availableTags}
            />
          )}

          {/* 模式切换 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px', backgroundColor: 'var(--background-secondary)', borderRadius: '8px' }}>
            <button onClick={() => setFlowMode('timeline')} style={{ padding: '6px 14px', border: 'none', borderRadius: '6px', backgroundColor: flowMode === 'timeline' ? 'var(--color-accent)' : 'transparent', color: flowMode === 'timeline' ? 'white' : 'var(--text-normal)', fontSize: '12px', fontWeight: flowMode === 'timeline' ? 600 : 400, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s ease' }}><span>⏱️</span>时间流</button>
            <button onClick={() => setFlowMode('dynamic')} style={{ padding: '6px 14px', border: 'none', borderRadius: '6px', backgroundColor: flowMode === 'dynamic' ? 'var(--color-accent)' : 'transparent', color: flowMode === 'dynamic' ? 'white' : 'var(--text-normal)', fontSize: '12px', fontWeight: flowMode === 'dynamic' ? 600 : 400, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s ease' }}><span>🌀</span>动态流</button>
          </div>

          {/* 模式说明 */}
          <div style={{ padding: '10px 12px', backgroundColor: 'var(--background-tertiary)', borderRadius: '8px', borderLeft: '3px solid var(--color-accent)' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.6' }}>
              <strong style={{ color: 'var(--text-normal)' }}>{flowMode === 'timeline' ? '⏱️ 时间流' : '🌀 动态流'}</strong>
              {flowMode === 'timeline' ? <span>：按照创建或更新时间顺序显示您的笔记，最新的内容优先展示。</span> : <span>：依据您近期的访问、复制与收藏行为动态排序（越活跃越靠前），自动识别您近期关注的主题，让相关度高的笔记优先显示，帮助您发现知识之间的联系。</span>}
            </div>
          </div>

          {/* 随机漫游入口 */}
          {blocks.length > 0 && (
            <button
              onClick={() => onRoam?.(blocks)}
              style={{ width: '100%', marginBottom: '12px', padding: '10px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', backgroundColor: 'var(--background-primary)', color: 'var(--text-normal)', fontSize: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              🧭 随机漫游
            </button>
          )}

          {/* 就地记闪念（移动端）：发现灵感立刻写下（X2） */}
          {onQuickNote && (
            <button
              onClick={onQuickNote}
              style={{ width: '100%', marginBottom: '12px', padding: '10px', border: '1px solid var(--interactive-accent)', borderRadius: '8px', backgroundColor: 'var(--interactive-accent)', color: 'var(--text-on-accent)', fontSize: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              ✍️ 记一条闪念
            </button>
          )}

          {/* 排序选项 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>排序:</span>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {[{ key: 'createdAt', label: '创建时间', icon: '📅' }, { key: 'updatedAt', label: '更新时间', icon: '🔄' }, { key: 'copiedCount', label: '复制次数', icon: '📋' }, { key: 'wordCount', label: '字数', icon: '📝' }, { key: 'themeGroup', label: '主题分组', icon: '📁' }].map(item => (
                <button key={item.key} onClick={() => { if (sortBy === item.key) { setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc') } else { setSortBy(item.key as any); setSortOrder('desc') } }} style={{ padding: '6px 10px', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', backgroundColor: flowMode === 'timeline' && sortBy === item.key ? 'var(--color-accent)' : 'var(--background-secondary)', color: flowMode === 'timeline' && sortBy === item.key ? 'white' : 'var(--text-normal)', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', transition: 'all 0.2s ease', opacity: flowMode === 'dynamic' ? 0.5 : 1 }} disabled={flowMode === 'dynamic'}>
                  <span>{item.icon}</span>{item.label}{flowMode === 'timeline' && sortBy === item.key && <span style={{ fontSize: '10px' }}>{sortOrder === 'desc' ? '↓' : '↑'}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>

  

        {/* 卡片列表 - 桌面端 */}
        {filteredBlocks.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>✨</div>
            <p style={{ fontSize: '16px', marginBottom: '8px' }}>这里空空如也</p>
            <p style={{ fontSize: '12px' }}>使用 <code>`highlight-block`</code> 创建你的第一个高亮块</p>
          </div>
        ) : filteredBlocks.length <= 50 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {Object.entries(grouped).map(([group, groupBlocks]) => (
              <div key={group}>
                {needsTimeGrouping && group && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid var(--background-modifier-border)' }}>
                    <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>{group}</h3>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{groupBlocks.length} 条</span>
                  </div>
                )}
                {groupBlocks.map(block => (
                  <HighlightBlockCard key={block.id} block={block} onCopy={() => handleCopy(block.id)} onNavigate={() => handleNavigate(block.filePath, block.lineNumber || 0, block.id)} onToggleFavorite={onToggleFavorite ? () => handleToggleFavorite(block.id) : undefined} app={app} onEdit={onEdit ? () => onEdit(block) : undefined} onRate={onRate ? (r) => onRate(block.id, r) : undefined} tagColors={tagColors} themes={themes} isMobile={false} showRelativeTime={showRelativeTime} highlightSearchTerm={searchText} onTagClick={(tag) => setSelectedTag(tag)} onThemeClick={(t) => setSelectedTheme(t)} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div ref={contentContainerRef} style={{ height: 'calc(100vh - 280px)' }}>
            <GroupedVirtualScroll<HighlightBlock>
              groups={groupedArray} itemHeight={120} groupHeaderHeight={50} getItemKey={(b) => b.id}
              renderGroupHeader={(group, itemCount) => (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid var(--background-modifier-border)' }}>
                  <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>{group}</h3>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{itemCount} 条</span>
                </div>
              )}
              renderItem={(block) => (
                <div style={{ marginBottom: '12px' }}>
                  <HighlightBlockCard key={block.id} block={block} onCopy={() => handleCopy(block.id)} onNavigate={() => handleNavigate(block.filePath, block.lineNumber || 0, block.id)} onToggleFavorite={onToggleFavorite ? () => handleToggleFavorite(block.id) : undefined} app={app} onEdit={onEdit ? () => onEdit(block) : undefined} onRate={onRate ? (r) => onRate(block.id, r) : undefined} tagColors={tagColors} themes={themes} isMobile={false} showRelativeTime={showRelativeTime} highlightSearchTerm={searchText} onTagClick={(tag) => setSelectedTag(tag)} onThemeClick={(t) => setSelectedTheme(t)} />
                </div>
              )}
            />
          </div>
        )}
      </div>
    </div>
  )
})
