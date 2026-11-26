/**
 * 融合浏览视图 — 全部文档 / 按高亮块增量
 *
 * 三栏布局（桌面端）：左侧日期条 → 中间文件列表 → 右侧块详情
 * 移动端：单面板切换 + 底部导航
 *
 * 两种模式：
 *  「全部文档」— 所有文件列表，点击文件查看内部全部块
 *  「按高亮块」— 按块 createdAt 日期条（增量）→ 当日有新增块的文档 → 该文档当日新增的块
 *
 * 注：「按文档创建时间（byDocDate）」模式为已废弃方案，相关分支已移除。
 */
import React, { useState, useMemo, useCallback, useRef, useEffect, memo } from 'react'
import { App, Notice } from 'obsidian'
import { HighlightBlock } from '../types'
import { BatchActionBar } from '../../components/BatchActionBar'
import { ComposeArticleModal } from '../../components/ComposeArticleModal'
import { batchAddTags, batchDelete, batchSetCardStatus, batchSetFavorite, batchSetRating, batchSetTheme, BatchCtx, BatchResult } from '../../services/batchOrganizeService'
import { formatDateString } from '../../utils/date'
import { getThemeColor, countCharacters } from '../../utils/helpers'
import { HighlightBlockCard } from '../../components/HighlightBlockCard'
import { StatCard } from '../../components/StatCard'
import { MobileTopBar } from '../../components/MobileTopBar'
import { ViewLeftStatus } from '../../components/ViewLeftStatus'
import { adviseBrowse } from '../../components/viewAdvisor'
import { injectEcoStyles } from '../../components/MemoryEcoView/injectEcoStyles'
import { MobileDrawer } from '../../components/MobileDrawer'
import { useSearchFilter } from '../../hooks/useSearchFilter'
import { SearchBar } from '../../components/SearchBar'
import { safeTheme } from '../../core/schemaGuards'
import type { CardStatus } from '../../types'
import { CARD_STATUS_META } from '../../types'
import { HighlightedText } from '../../components/HighlightedText'
import { FilterPanel } from '../../components/FilterPanel'
import { TagFilter, TagFilterTag, buildTagTree } from '../../components/TagFilter'
import { hasUserTitle } from '../../core/blockTitle'
import { openCardMenu } from '../../components/CardMoreMenu'

// ============ Types ============

type BrowseMode = 'allDocs' | 'byBlockDate'

interface Props {
  app: App
  /** 插件实例：批量组织（换主题/加标签/改评分/收藏/删除）走其权威写回方法 */
  plugin?: any
  blocks: HighlightBlock[]
  tagColors: Record<string, string>
  themes?: { name: string; color: string }[]
  isMobile?: boolean
  onCopy: (blockId: string) => void
  onNavigate: (filePath: string, lineNumber: number, blockId?: string) => void
  onToggleFavorite?: (blockId: string) => void
  onEdit?: (block: HighlightBlock) => void
  onRate?: (blockId: string, rating: number) => void
  /** 设置卡片状态（C2） */
  onSetStatus?: (blockId: string, status: CardStatus | undefined) => void
  showRelativeTime?: boolean
  /** 扫描记录（含 ctime），用于按文档创建日期浏览 */
  scanRecords?: Record<string, { ctime?: number; lastModified?: number }>
}

// ============ Helpers ============

const MONTH_NAMES = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月']
const WEEKDAY_NAMES = ['日','一','二','三','四','五','六']

/**
 * 单个高亮块是否命中当前的「主题 / 标签」筛选。
 * 口径必须与右侧 rightBlocks 的过滤完全一致（含 `:direct` 精确语义与层级前缀匹配），
 * 否则「列表显示的数量」与「点进去看到的块数」会对不上。
 */
export function blockMatchesFilter(
  b: HighlightBlock,
  themeFilter: string | null,
  selectedTag: string | null,
): boolean {
  if (themeFilter && (b.theme || '未分类') !== themeFilter) return false
  if (selectedTag) {
    const isDirect = selectedTag.endsWith(':direct')
    const tagPath = isDirect ? selectedTag.slice(0, selectedTag.length - ':direct'.length) : selectedTag
    const tags = b.tags || []
    const hit = isDirect
      ? tags.includes(tagPath)
      : tags.some(t => t === tagPath || t.startsWith(tagPath + '/'))
    if (!hit) return false
  }
  return true
}

/**
 * 把「主题 / 标签」筛选下钻到**块级**：只保留至少有一个匹配块的文档，
 * 并把每个文档的 blockCount / wordCount 换成**匹配块**的口径。
 *
 * 为什么必须这样：早前实现只筛「哪些文档留下」，却沿用文档预先算好的
 * blockCount / wordCount（= 该文档**全部**块数与字数）。于是选中标签「不漫游」（5 个块）后，
 * 列表里每个文档仍显示它的整体块数（7/5/4/1/1），看起来像「整个文档都算命中」，
 * 顶部「命中 N 条」与中间栏字数也全是全量数字。（用户两次反馈此问题。）
 *
 * 抽成纯函数便于单测，见 build-config/test/browseFilter.test.ts。
 */
export function applyBlockFilterToFiles<
  T extends { filePath: string; blockCount: number; wordCount: number }
>(
  files: T[],
  blocksByFile: Map<string, HighlightBlock[]>,
  themeFilter: string | null,
  selectedTag: string | null,
): T[] {
  if (!themeFilter && !selectedTag) return files
  const out: T[] = []
  for (const f of files) {
    const fileBlocks = blocksByFile.get(f.filePath) || []
    const matched = fileBlocks.filter(b => blockMatchesFilter(b, themeFilter, selectedTag))
    if (matched.length === 0) continue
    out.push({
      ...f,
      blockCount: matched.length,
      wordCount: matched.reduce((s, b) => s + countCharacters(b.content || ''), 0),
    })
  }
  // 上游文件列表是按「全部块数」排的，换成匹配数后需重排，否则顺序与显示的数字自相矛盾
  out.sort((a, b) => b.blockCount - a.blockCount)
  return out
}

/**
 * 健壮地获取块的创建时间（毫秒）
 * 优先使用 block.createdAt，若无效则从 block.id 中提取时间戳
 * block.id 格式: hl-{timestamp_seconds}-{random}
 */
function getBlockCreatedAt(block: HighlightBlock): number {
  // 优先使用已有的 createdAt 字段
  if (block.createdAt && block.createdAt > 0) {
    return block.createdAt;
  }
  // 备用方案：从 block.id 中提取时间戳
  if (block.id && block.id.startsWith('hl-')) {
    const parts = block.id.split('-');
    if (parts.length >= 2) {
      const ts = parseInt(parts[1], 10);
      if (!isNaN(ts) && ts > 0) {
        return ts * 1000; // 秒转毫秒
      }
    }
  }
  // 最终备用：当前时间
  return Date.now();
}

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

// ============ Sub-components ============



// ============ Main Component ============

export const FileBrowseView = memo(function FileBrowseView({
  app, plugin, blocks, tagColors, themes = [], isMobile = false,
  onCopy, onNavigate, onToggleFavorite, onEdit, onRate, onSetStatus,
  showRelativeTime = false, scanRecords = {}
}: Props) {
  const [mode, setMode] = useState<BrowseMode>('allDocs')
  // 阶段 2.1：多选模式与批量组织
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [activePanel, setActivePanel] = useState<'left' | 'middle' | 'right'>('left')
  const [expandedYears, setExpandedYears] = useState<Set<string>>(new Set())
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set())
  const [blockLimit, setBlockLimit] = useState(50)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [viewStack, setViewStack] = useState<string[]>(['list'])
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  // 主题/标签筛选 state。必须声明在 rightBlocks / stats / displayFiles 等所有 useMemo 之前，
  // 否则这些 useMemo 的依赖数组在首次渲染时引用 themeFilter 会触发 TDZ（Cannot access before initialization）。
  const [themeFilter, setThemeFilter] = useState<string | null>(null)
  // 「全部文档」列表排序：创建时间 / 修改时间 / 文档内高亮块数量（默认按块数，与旧行为一致）
  const [docSort, setDocSort] = useState<'ctime' | 'mtime' | 'blockCount'>('blockCount')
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

  // 右侧块面板滚动容器引用：搜索后用于自动定位到首个命中
  const rightPanelRef = useRef<HTMLDivElement>(null)

  // ===== 阶段 2.1：批量组织 =====
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }, [])

  /** 统一执行批量操作：集中处理忙碌态、成功/失败提示与清空选择 */
  const runBatch = useCallback(async (label: string, fn: (ctx: BatchCtx, ids: string[]) => Promise<BatchResult>) => {
    if (!plugin || selectedIds.length === 0) return
    setBatchBusy(true)
    try {
      const ctx: BatchCtx = { plugin, getBlocks: () => (plugin.blocks || []) as HighlightBlock[] }
      const res = await fn(ctx, selectedIds)
      if (res.failed.length > 0) {
        new Notice(`${label}：成功 ${res.ok} 个，失败 ${res.failed.length} 个`)
      } else {
        new Notice(`${label}：已完成 ${res.ok} 个`)
      }
      setSelectedIds([])
    } catch (e) {
      new Notice(`${label}失败：${String((e as Error)?.message || e)}`)
    } finally {
      setBatchBusy(false)
    }
  }, [plugin, selectedIds])

  // 搜索定位：选中文件且存在搜索词时，自动滚动右侧面板到正文中第一个高亮命中
  // （highlight 由 MarkdownContent 异步渲染后 applyHighlight 包 <mark>，需延迟等待渲染完成）
  useEffect(() => {
    if (!searchText.trim() || !selectedFile || !rightPanelRef.current) return
    let t1: number | undefined
    let t2: number | undefined
    const tryScroll = () => {
      const hit = rightPanelRef.current?.querySelector('.hb-search-hit')
      if (hit) {
        hit.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return true
      }
      return false
    }
    // 先等一轮渲染+高亮，未命中再补一轮（大块 markdown 渲染较慢时兜底）
    t1 = window.setTimeout(() => {
      if (!tryScroll() && t2 === undefined) t2 = window.setTimeout(tryScroll, 650)
    }, 450)
    return () => {
      if (t1) window.clearTimeout(t1)
      if (t2) window.clearTimeout(t2)
    }
  }, [searchText, selectedFile])

  useEffect(() => { injectEcoStyles() }, [])

  // ---- mode 切换时重置 ----
  const handleModeChange = useCallback((m: BrowseMode) => {
    setMode(m)
    setSelectedDate(null)
    setSelectedFile(null)
    setExpandedYears(new Set())
    setExpandedMonths(new Set())
    setSearchText('')
    setBlockLimit(50)
    setSelectedTag(null)
  }, [setSearchText])

  // ---- 基础数据 ----

  // 文件 → 所有块
  const blocksByFile = useMemo(() => {
    const map = new Map<string, HighlightBlock[]>()
    for (const b of blocks) {
      const fp = b.filePath || ''
      if (!map.has(fp)) map.set(fp, [])
      map.get(fp)!.push(b)
    }
    return map
  }, [blocks])

  // 文件信息列表
  const fileInfos = useMemo(() => {
    return Array.from(blocksByFile.entries()).map(([fp, blks]) => ({
      filePath: fp,
      fileName: fp.split('/').pop() || fp,
      ctime: scanRecords[fp]?.ctime ?? 0,
      mtime: scanRecords[fp]?.lastModified ?? 0,
      blockCount: blks.length,
      wordCount: blks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0),
    }))
  }, [blocksByFile, scanRecords])

  // ---- 按块创建时间分组 ----
  const dateGroups = useMemo(() => {
    const groups: Record<string, HighlightBlock[]> = {}
    blocks.forEach(block => {
      const ds = formatDateString(new Date(getBlockCreatedAt(block)))
      if (!groups[ds]) groups[ds] = []
      groups[ds].push(block)
    })
    return groups
  }, [blocks])

  // 标签树（flomo 式层级标签，供「全部文档」模式筛选复用）
  const tagTree = useMemo(() => buildTagTree(blocks), [blocks])

  // ====== 日期条数据 ======

  // 「按高亮块」日期树：年份 → 月份 → 日期 → 该日期新增块的(文件路径→块数量)
  const blockDateTree = useMemo(() => {
    if (mode !== 'byBlockDate') return new Map<string, Map<string, Map<string, Map<string, number>>>>()
    const yearMap = new Map<string, Map<string, Map<string, Map<string, number>>>>()
    for (const b of blocks) {
      const d = new Date(getBlockCreatedAt(b))
      const y = String(d.getFullYear())
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      if (!yearMap.has(y)) yearMap.set(y, new Map())
      const monthMap = yearMap.get(y)!
      if (!monthMap.has(m)) monthMap.set(m, new Map())
      const dayMap = monthMap.get(m)!
      if (!dayMap.has(day)) dayMap.set(day, new Map())
      const fpMap = dayMap.get(day)!
      const fp = b.filePath || ''
      fpMap.set(fp, (fpMap.get(fp) || 0) + 1)
    }
    return yearMap
  }, [mode, blocks])

  // ====== 中间栏：文件列表 ======

  // 全部文档 - 支持搜索高亮块内容、标签、主题
  const allFiles = useMemo(() => {
    if (mode !== 'allDocs') return []
    let files = fileInfos
    
    if (searchText) {
      const q = searchText.toLowerCase()
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        const matchesContent = fileBlocks.some(b => b.content.toLowerCase().includes(q))
        const matchesTitle = fileBlocks.some(b => (b.title || '').toLowerCase().includes(q))
        const matchesTags = fileBlocks.some(b => b.tags.some(t => t.toLowerCase().includes(q)))
        const matchesTheme = fileBlocks.some(b => (b.theme || '').toLowerCase().includes(q))
        const matchesFileName = f.fileName.toLowerCase().includes(q)
        const matchesFilePath = f.filePath.toLowerCase().includes(q)
        return matchesContent || matchesTitle || matchesTags || matchesTheme || matchesFileName || matchesFilePath
      })
    }

    if (options.hasNoTheme) {
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        return fileBlocks.every(b => !safeTheme(b).trim())
      })
    }
    if (options.hasNoTitle) {
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        return fileBlocks.every(b => !hasUserTitle(b))
      })
    }
    if (options.hasNoTags) {
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        return fileBlocks.every(b => !b.tags || b.tags.length === 0)
      })
    }
    if (options.minWordCount > 0) {
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        return fileBlocks.some(b => countCharacters(b.content || '') >= options.minWordCount)
      })
    }
    // 取成局部常量再进闭包：闭包里读 options.maxWordCount 会丢掉外层 `!== null` 的收窄
    const maxWordCount = options.maxWordCount
    if (maxWordCount !== null && maxWordCount > 0) {
      files = files.filter(f => {
        const fileBlocks = blocksByFile.get(f.filePath) || []
        return fileBlocks.some(b => countCharacters(b.content || '') <= maxWordCount)
      })
    }

    return files.sort((a, b) => b.blockCount - a.blockCount)
  }, [mode, fileInfos, searchText, blocksByFile, options])

  // 按块日期 → 当日有新增块的文档 + 新增块数量
  const blockDateFiles = useMemo(() => {
    if (mode !== 'byBlockDate' || !selectedDate) return []
    const parts = selectedDate.split('-')
    if (parts.length < 3) return []
    const [y, m, d] = parts
    const fpMap = blockDateTree.get(y)?.get(m)?.get(d)
    if (!fpMap) return []
    return Array.from(fpMap.entries()).map(([fp, count]) => {
      const blks = blocksByFile.get(fp) || []
      return {
        filePath: fp,
        fileName: fp.split('/').pop() || fp,
        blockCount: count,
        wordCount: blks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0),
      }
    })
  }, [mode, selectedDate, blockDateTree, blocksByFile])

  const currentFileList = mode === 'allDocs' ? allFiles : blockDateFiles

  // ====== 右侧栏：块列表 ======

  // 右侧块列表：选中文件后，若左侧主题/标签筛选仍生效，只保留该文档内匹配主题或标签的块
  // （而非该文档全部块）；无筛选时行为不变（返回文档全部块）。
  const rightBlocks = useMemo(() => {
    if (!selectedFile) return []
    let list: HighlightBlock[]
    if (mode === 'allDocs') {
      list = blocksByFile.get(selectedFile) || []
    } else if (mode === 'byBlockDate' && selectedDate) {
      const allFileBlocks = blocksByFile.get(selectedFile) || []
      list = allFileBlocks.filter(b => formatDateString(new Date(getBlockCreatedAt(b))) === selectedDate)
    } else {
      list = []
    }
    if (themeFilter) {
      list = list.filter(b => (b.theme || '未分类') === themeFilter)
    }
    if (selectedTag) {
      const isDirect = selectedTag.endsWith(':direct')
      const tagPath = isDirect ? selectedTag.slice(0, ':direct'.length * -1) : selectedTag
      list = list.filter(b => {
        const tags = b.tags || []
        return isDirect ? tags.includes(tagPath) : tags.some(t => t === tagPath || t.startsWith(tagPath + '/'))
      })
    }
    return list
  }, [selectedFile, mode, selectedDate, blocksByFile, themeFilter, selectedTag])

  // ====== 筛选后的文件列表（主题/标签筛选作用于「全部文档」模式）======
  // 放在 stats 之前声明，stats 依赖它；同时必须晚于 themeFilter/selectedTag 的声明（已在顶部）。
  const displayFiles = useMemo(() => {
    if (mode !== 'allDocs') return currentFileList
    // 关键修复：把主题/标签筛选下钻到块级（详见 applyBlockFilterToFiles 的说明）——
    // 此前只筛文档却沿用文档的全部块数，导致「选中某标签后每行仍显示该文档的整体块数」。
    return applyBlockFilterToFiles(currentFileList, blocksByFile, themeFilter, selectedTag)
  }, [mode, themeFilter, selectedTag, currentFileList, blocksByFile])

  // 「全部文档」的最终排序：创建时间 / 修改时间 / 块数。
  // 放在 displayFiles 之后统一排序，覆盖 applyBlockFilterToFiles 内部「按匹配块数」的排序，
  // 保证无论是否启用主题/标签筛选，用户选择的排序都生效。
  const sortedDisplayFiles = useMemo(() => {
    if (mode !== 'allDocs') return displayFiles
    const arr = [...displayFiles] as Array<(typeof displayFiles)[number] & { ctime?: number; mtime?: number }>
    switch (docSort) {
      case 'ctime': return arr.sort((a, b) => (b.ctime || 0) - (a.ctime || 0))
      case 'mtime': return arr.sort((a, b) => (b.mtime || 0) - (a.mtime || 0))
      default: return arr.sort((a, b) => b.blockCount - a.blockCount)
    }
  }, [displayFiles, mode, docSort])

  // ====== 统计 ======
  // 关键修复：统计必须反映「当前筛选/模式下的文件列表」，而非全部块。
  // 否则在按主题/标签/日期筛选时，卡片仍显示全库总数，与中间栏列表内容不符。
  const stats = useMemo(() => {
    const files = displayFiles
    const blockCount = files.reduce((s, f) => s + (f.blockCount || 0), 0)
    const wordCount = files.reduce((s, f) => s + (f.wordCount || 0), 0)
    return { fileCount: files.length, blockCount, wordCount }
  }, [displayFiles])

  const formatWordCount = (count: number) => count >= 10000 ? `${(count/10000).toFixed(1)}万` : count.toLocaleString()

  // ====== 主题筛选（仅全部文档模式）======
  // 主题/标签筛选的 state 已上移到组件顶部（themeFilter/selectedTag 的 useState），
  // 派生列表 displayFiles 已上移到「统计」段之前；此段仅保留主题候选聚合。
  const allThemes = useMemo(() => {
    const map = new Map<string, number>()
    for (const b of blocks) map.set(b.theme || '未分类', (map.get(b.theme || '未分类') || 0) + 1)
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1])
  }, [blocks])

  // ====== 左侧栏内容（桌面左侧面板 / 移动端抽屉共用） ======
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  // 左侧分区状态话术 + 建议（数据派生、非硬编码），供 ViewLeftStatus 使用
  const browseAdvice = useMemo(() => {
    const hasFilter = !!(themeFilter || selectedTag || searchText)
    const filtered = hasFilter ? displayFiles.reduce((s, f) => s + (f.blockCount || 0), 0) : blocks.length
    const filterType = themeFilter ? 'theme' : selectedTag ? 'tag' : searchText ? 'search' : null
    const filterValue = themeFilter || selectedTag || searchText || ''
    return adviseBrowse({ total: blocks.length, filtered, filterType, filterValue })
  }, [blocks, displayFiles, themeFilter, selectedTag, searchText])

  const leftPanelInner = (
    <>
      <ViewLeftStatus advice={browseAdvice} />
      {/* 模式切换按钮 */}
      <div style={{
        display: 'flex', padding: '8px', gap: '4px',
        borderBottom: '1px solid var(--background-modifier-border)',
        background: 'var(--background-primary)', flexShrink: 0
      }}>
        {([
          { key: 'allDocs' as BrowseMode, label: '全部文档', icon: '📋' },
          { key: 'byBlockDate' as BrowseMode, label: '按增量', icon: '📦' },
        ]).map(item => (
          <button
            key={item.key}
            onClick={() => { handleModeChange(item.key) }}
            style={{
              flex: 1, padding: '12px 8px', fontSize: '13px', fontWeight: mode === item.key ? 600 : 400,
              border: 'none', borderRadius: '10px', cursor: 'pointer',
              background: mode === item.key ? 'var(--color-accent)' : 'var(--background-secondary)',
              color: mode === item.key ? 'white' : 'var(--text-normal)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
              transition: 'all 0.15s ease', whiteSpace: 'nowrap'
            }}
          >
            <span style={{ fontSize: '15px' }}>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '12px' }}>
        {/* 统计卡片 */}
        <div className="hb-browse-stats" style={{ display: 'flex', gap: '4px', marginBottom: '12px' }}>
          <StatCard icon="📁" value={stats.fileCount} label="文档" />
          <StatCard icon="📦" value={stats.blockCount} label="块" />
          <StatCard icon="📝" value={formatWordCount(stats.wordCount)} label="字数" color="#5fa8b5" />
        </div>

        {/* 全部文档：搜索 + 主题筛选 */}
        {mode === 'allDocs' && (
          <>
            <input value={searchText} onChange={e => setSearchText(e.target.value)}
              placeholder="搜索文档名..." className="hb-input" style={{ marginBottom: 8, padding: '10px 12px', fontSize: '14px' }} />
            <div className="hb-browse-themes" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <button
                onClick={() => { setThemeFilter(null); closeDrawer() }}
                style={{
                  width: '100%', textAlign: 'left', border: 'none', borderRadius: '8px',
                  padding: '10px 12px', fontSize: '13px', cursor: 'pointer',
                  background: !themeFilter ? 'var(--color-accent)' : 'transparent',
                  color: !themeFilter ? 'white' : 'var(--text-normal)'
                }}
              >📋 全部 ({allFiles.length})</button>
              {allThemes.map(([name, count]) => {
                const tc = getThemeColor(name === '未分类' ? undefined : name, themes, tagColors)
                return (
                  <button
                    key={name}
                    onClick={() => { setThemeFilter(name); closeDrawer() }}
                    style={{
                      width: '100%', textAlign: 'left', border: 'none', borderRadius: '8px',
                      padding: '9px 12px', fontSize: '13px', cursor: 'pointer',
                      borderLeft: `4px solid ${tc}`,
                      background: themeFilter === name ? 'var(--background-modifier-hover)' : 'transparent',
                      color: 'var(--text-normal)', display: 'flex', justifyContent: 'space-between'
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                    <span style={{ fontSize: '12px', opacity: 0.6 }}>{count}</span>
                  </button>
                )
              })}
            </div>
            {/* 标签树筛选（flomo 式层级标签） */}
            <div style={{ marginTop: '14px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '6px' }}>标签</div>
              <TagFilter
                variant="tree"
                tags={tagTree}
                selected={selectedTag}
                onSelect={(t) => setSelectedTag(t)}
                isMobile={isMobile}
              />
              {selectedTag && (
                <button
                  onClick={() => setSelectedTag(null)}
                  style={{ marginTop: 6, fontSize: 12, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--background-modifier-border)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}
                >清除标签筛选</button>
              )}
            </div>
          </>
        )}

        {/* 按增量：日期条 */}
        {mode === 'byBlockDate' && (
          <DateTimeline
            mode={mode}
            blockDateTree={blockDateTree}
            selectedDate={selectedDate}
            expandedYears={expandedYears}
            expandedMonths={expandedMonths}
            onSelectDate={d => { setSelectedDate(d); setSelectedFile(null); if (isMobile) { closeDrawer(); setViewStack(['list']) } }}
            onToggleYear={y => setExpandedYears(prev => { const n = new Set(prev); n.has(y) ? n.delete(y) : n.add(y); return n })}
            onToggleMonth={key => setExpandedMonths(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n })}
            dateGroups={dateGroups}
          />
        )}
      </div>
    </>
  )

  // ====== 渲染：左侧栏（桌面端） ======
  const renderLeftPanel = () => (
    <div className="hb-browse-left" style={isMobile && activePanel !== 'left' ? { display: 'none' } : {}}>
      {leftPanelInner}
    </div>
  )

  // ====== 渲染：中间栏（文件列表） ======
  const renderMiddlePanel = () => {
    const list = mode === 'allDocs' ? sortedDisplayFiles : currentFileList
    const label = mode === 'allDocs' ? '文档列表' : selectedDate || '选择日期'

    return (
      <div className="hb-browse-middle" style={{}}>
        {/* 搜索 */}
        {!isMobile && (
        <div style={{ padding: '8px', borderBottom: '1px solid var(--background-modifier-border)', flexShrink: 0 }}>
          <SearchBar
            searchText={searchText}
            searchHistory={searchHistory}
            onSearchChange={setSearchText}
            onSearch={search}
            onClearHistory={clearHistory}
            onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
            isFilterActive={isFilterActive}
            placeholder={mode === 'allDocs' ? '搜索文档、内容、标签、主题...' : '搜索文档或内容...'}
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

        <div style={{ flex: 1, overflow: 'auto', padding: '8px' }}>
          <div style={{
            fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)',
            padding: '4px 4px 8px', display: 'flex', justifyContent: 'space-between',
            alignItems: 'center', gap: '8px'
          }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label} · {list.length} 个文档 · {list.reduce((sum, f) => sum + (f.wordCount || 0), 0) >= 10000 ? `${(list.reduce((sum, f) => sum + (f.wordCount || 0), 0) / 10000).toFixed(1)}万` : list.reduce((sum, f) => sum + (f.wordCount || 0), 0)} 字</span>
            {/* HZ-21：原来「块数 / 创建 / 修改」三颗 10px 微按钮其实都是排序 → 收成一颗下拉。
                移动端 10px 的命中区根本点不准，且三颗并排看着像三个不同功能。 */}
            {mode === 'allDocs' && (
              <button
                onClick={(e) => {
                  const opts = [
                    { key: 'blockCount' as const, label: '块数（默认）' },
                    { key: 'ctime' as const, label: '创建时间' },
                    { key: 'mtime' as const, label: '修改时间' },
                  ]
                  openCardMenu(opts.map(o => ({
                    title: (docSort === o.key ? '✓ ' : '') + '按' + o.label,
                    onClick: () => setDocSort(o.key),
                  })), { anchorEl: e.currentTarget as HTMLElement })
                }}
                title="排序方式（块数 / 创建时间 / 修改时间）"
                style={{
                  flexShrink: 0, padding: '3px 8px', fontSize: '11px', borderRadius: '6px',
                  border: 'none', background: 'var(--background-modifier-hover)',
                  color: 'var(--text-muted)', cursor: 'pointer', whiteSpace: 'nowrap'
                }}
              >⇅ {docSort === 'blockCount' ? '块数' : docSort === 'ctime' ? '创建' : '修改'}</button>
            )}
          </div>

          {list.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '30px 0', fontSize: '13px' }}>
              {selectedDate ? '该日期无匹配文档' : mode === 'allDocs' ? '无匹配文档' : '请选择左侧日期'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? '0' : '6px' }}>
              {list.map((f, index) => (
                <div key={f.filePath}>
                  <button
                    onClick={() => { setSelectedFile(f.filePath); if (isMobile) setViewStack(['list', 'detail']) }}
                    className={selectedFile === f.filePath ? 'hb-file-item hb-file-item-active' : 'hb-file-item'}
                    style={{
                      // HZ-22：去掉"方框"观感 —— 原来桌面端每条都是 secondary 底色 + 投影，看着像一堆卡片。
                      // 改成纯列表行（透明底 + 底部细分隔线），选中态由 .hb-file-item-active 负责。
                      textAlign: 'left',
                      padding: '9px 10px',
                      borderRadius: '0',
                      transition: 'background 0.12s',
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      width: '100%',
                      boxSizing: 'border-box',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--background-modifier-hover)' }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ 
                          fontSize: '14px', 
                          fontWeight: 600, 
                          color: 'var(--text-normal)', 
                          display: '-webkit-box',
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'normal',
                          lineHeight: 1.5,
                          flex: 1,
                          minWidth: 0
                        }}>📄 {searchText ? <HighlightedText text={f.fileName} searchTerm={searchText} /> : f.fileName}</span>
                        <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'var(--background-secondary)', color: 'var(--text-muted)', flexShrink: 0, alignSelf: 'flex-start' }}>{f.blockCount} 块</span>
                      </div>
                      {mode === 'byBlockDate' && selectedDate && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>📅 {selectedDate}</div>
                      )}
                    </div>
                  </button>
                  {isMobile && index < list.length - 1 && (
                    <div style={{ 
                      height: '1px', 
                      background: 'var(--background-modifier-border)', 
                      margin: '4px auto',
                      width: '85%'
                    }} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ====== 渲染：右侧栏（高亮块卡片） ======

  // 右侧栏统计
  const rightStats = useMemo(() => {
    if (!selectedFile || rightBlocks.length === 0) return null
    const allThemes = [...new Set(rightBlocks.map(b => b.theme).filter(Boolean))]
    const allTags = [...new Set(rightBlocks.flatMap(b => b.tags || []))]
    const totalChars = rightBlocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0)
    return { themes: allThemes.length, tags: allTags.length, chars: totalChars.toLocaleString() }
  }, [selectedFile, rightBlocks])

  // 分页显示右侧卡片，防止一次性渲染过多 DOM
  const displayedBlocks = useMemo(() => rightBlocks.slice(0, blockLimit), [rightBlocks, blockLimit])
  const hasMoreBlocks = rightBlocks.length > blockLimit

  const renderRightPanel = () => {
    const themeColorMap = themes.reduce((acc, t) => { acc[t.name] = t.color; return acc }, {} as Record<string, string>)

    return (
      <div className="hb-browse-right" ref={rightPanelRef} style={{}}>
        <div className="hb-browse-right-inner">
          {!selectedFile ? (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '60px 0' }}>
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>
                {mode === 'allDocs' ? '📂' : '📄'}
              </div>
              <div style={{ fontSize: '13px' }}>选择中间栏文档查看块详情</div>
            </div>
          ) : (
            <>
              <button
                onClick={() => { setSelectedFile(null); if (isMobile) setViewStack(['list']) }}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--text-accent)', fontSize: '12px',
                  padding: '4px 0 10px', textAlign: 'left', lineHeight: 1.5
                }}
              >← 返回文件列表</button>
              <div style={{
                fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)',
                marginBottom: '12px', paddingBottom: '10px',
                borderBottom: '1px solid var(--background-modifier-border)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.6
              }}>
                📄 {selectedFile.split('/').pop()} · {rightBlocks.length} 块
                {mode === 'byBlockDate' && selectedDate && (
                  <span style={{ marginLeft: '8px', fontSize: '11px', color: 'var(--color-accent)' }}>
                    ({selectedDate} 增量)
                  </span>
                )}
              </div>

              {/* 文件路径 */}
              <div style={{
                fontSize: '11px', color: 'var(--text-muted)', marginBottom: '10px',
                padding: '6px 10px', background: 'var(--background-primary)',
                borderRadius: '8px', wordBreak: 'break-all', lineHeight: 1.5
              }}>
                📁 {selectedFile}
                <button
                  className="hb-batch-toggle"
                  title="多选模式：批量打标签 / 换主题 / 改评分 / 收藏 / 删除 / 导出"
                  onClick={() => { setSelectMode(v => !v); setSelectedIds([]) }}
                >
                  {selectMode ? '✓ 多选' : '☑️ 多选'}
                </button>
              </div>

              {/* 统计卡片：主题 / 标签 / 字数 */}
              {rightStats && (
                <div style={{
                  display: 'flex', justifyContent: 'space-around',
                  background: 'var(--background-primary)', borderRadius: '12px',
                  padding: '16px 12px', marginBottom: '12px', gap: '8px'
                }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: '#d98a4e', marginBottom: '2px' }}>
                      {rightStats.themes}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>主题</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: '#7fae6b', marginBottom: '2px' }}>
                      {rightStats.tags}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>标签</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: '#5fa8b5', marginBottom: '2px' }}>
                      {rightStats.chars}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>字数</div>
                  </div>
                </div>
              )}

              <div style={{ 
                display: 'flex', flexDirection: 'column', 
                gap: '16px', minWidth: 0, width: '100%',
                paddingBottom: isMobile ? '80px' : '40px'
              }}>
                {displayedBlocks.map(b => (
                  <div key={b.id} style={{ 
                    minWidth: 0, width: '100%',
                    overflow: 'hidden',
                    borderRadius: '8px',
                    outline: selectMode && selectedIds.includes(b.id) ? '2px solid var(--interactive-accent)' : undefined,
                  }}>
                    {selectMode && (
                      <label className="hb-batch-check">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(b.id)}
                          onChange={() => toggleSelect(b.id)}
                        />
                        <span>选择此块</span>
                      </label>
                    )}
                    <HighlightBlockCard
                      app={app}
                      block={b}
                      onCopy={() => onCopy(b.id)}
                      onNavigate={() => onNavigate(b.filePath, b.lineNumber || 0, b.id)}
                      onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(b.id) : undefined}
                      onEdit={onEdit ? () => onEdit(b) : undefined}
                      onRate={onRate ? (r) => onRate(b.id, r) : undefined}
                      onSetStatus={onSetStatus ? (s) => onSetStatus(b.id, s) : undefined}
                      tagColors={tagColors}
                      themes={themes}
                      isMobile={isMobile}
                      showRelativeTime={showRelativeTime}
                      highlightSearchTerm={searchText}
                    />
                  </div>
                ))}
                {hasMoreBlocks && (
                  <button
                    onClick={() => setBlockLimit(prev => prev + 50)}
                    style={{
                      width: '100%', padding: '10px', border: '1px dashed var(--background-modifier-border)',
                      borderRadius: '8px', background: 'var(--background-primary)',
                      color: 'var(--text-muted)', cursor: 'pointer', fontSize: '13px',
                      transition: 'all 0.15s'
                    }}
                  >
                    📋 加载更多 (已显示 {displayedBlocks.length} / {rightBlocks.length})
                  </button>
                )}
              </div>
              {selectMode && (
                <BatchActionBar
                  count={selectedIds.length}
                  themes={themes}
                  busy={batchBusy}
                  isMobile={isMobile}
                  onSetTheme={(t) => void runBatch('批量换主题', (ctx, ids) => batchSetTheme(ctx, ids, t))}
                  onAddTags={(tags) => void runBatch('批量加标签', (ctx, ids) => batchAddTags(ctx, ids, tags))}
                  onSetRating={(r) => void runBatch('批量改评分', (ctx, ids) => batchSetRating(ctx, ids, r))}
                  onSetFavorite={(on) => void runBatch(on ? '批量收藏' : '批量取消收藏', (ctx, ids) => batchSetFavorite(ctx, ids, on))}
                  onSetStatus={(s) => void runBatch(s ? `批量设状态「${CARD_STATUS_META[s].label}」` : '批量清除状态', (ctx, ids) => batchSetCardStatus(ctx, ids, s))}
                  onExport={() => { plugin?.showExportModal?.(blocks.filter(b => selectedIds.includes(b.id))) }}
                  onCompose={() => setComposeOpen(true)}
                  onDelete={() => {
                    if (!confirm(`确定删除选中的 ${selectedIds.length} 个高亮块吗？此操作会修改文档，不可撤销。`)) return
                    void runBatch('批量删除', (ctx, ids) => batchDelete(ctx, ids))
                  }}
                  onSelectAll={() => setSelectedIds(displayedBlocks.map(b => b.id))}
                  onClear={() => setSelectedIds([])}
                  onExit={() => { setSelectMode(false); setSelectedIds([]) }}
                />
              )}
              {composeOpen && (
                <ComposeArticleModal
                  app={app}
                  plugin={plugin}
                  blocks={blocks.filter(b => selectedIds.includes(b.id))}
                  isMobile={isMobile}
                  onClose={() => setComposeOpen(false)}
                  onDone={() => setSelectedIds([])}
                />
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  // ====== 移动端标题 ======
  const isInDetail = viewStack.length > 1
  const mobileTitle = isInDetail
    ? (selectedFile?.split('/').pop() || '详情')
    : (mode === 'allDocs' ? '全部文档' : selectedDate || '浏览文档')

  // ====== 主渲染 ======

  return (
    <div className="hb-browse-panel">
      {isMobile ? (
        <>
          <MobileTopBar
            showMenu={!isInDetail}
            showBack={isInDetail}
            onMenuClick={() => setDrawerOpen(true)}
            onBackClick={() => { setSelectedFile(null); setViewStack(['list']) }}
            title={isInDetail ? mobileTitle : undefined}
            inlineSearch={!isInDetail ? (
              <SearchBar
                searchText={searchText}
                searchHistory={searchHistory}
                onSearchChange={setSearchText}
                onSearch={search}
                onClearHistory={clearHistory}
                onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
                isFilterActive={isFilterActive}
                placeholder="在全部文档中搜索..."
                showFilter={false}
              />
            ) : undefined}
            actionSlot={!isInDetail ? (
              <button className="hb-mobile-topbar-action" onClick={() => setShowFilterPanel(!showFilterPanel)} aria-label="筛选">⚙️</button>
            ) : undefined}
          />
          <MobileDrawer isOpen={drawerOpen} title="筛选与导航" onClose={() => setDrawerOpen(false)}>
            {leftPanelInner}
          </MobileDrawer>
          <div className="hb-mobile-main-content" style={{ padding: isMobile ? '16px' : undefined }}>
            {isInDetail ? renderRightPanel() : renderMiddlePanel()}
          </div>
        </>
      ) : (
        <>
          {renderLeftPanel()}
          {renderMiddlePanel()}
          {renderRightPanel()}
        </>
      )}
    </div>
  )
})

// ============ 日期时间条子组件 ============

function DateTimeline({
  blockDateTree, selectedDate,
  expandedYears, expandedMonths,
  onSelectDate, onToggleYear, onToggleMonth,
  dateGroups
}: {
  mode: BrowseMode
  blockDateTree: Map<string, Map<string, Map<string, Map<string, number>>>>
  selectedDate: string | null
  expandedYears: Set<string>
  expandedMonths: Set<string>
  onSelectDate: (date: string) => void
  onToggleYear: (year: string) => void
  onToggleMonth: (key: string) => void
  dateGroups: Record<string, HighlightBlock[]>
}) {
  const yearSet = new Set(blockDateTree.keys())
  const sortedYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a))

  const getDayCount = (year: string, month: string, day: string): number => {
    const fpMap = blockDateTree.get(year)?.get(month)?.get(day)
    if (!fpMap) return 0
    let count = 0
    fpMap.forEach(c => count += c)
    return count
  }

  const getMonthCount = (year: string, month: string): number => {
    let total = 0
    const dayMap = blockDateTree.get(year)?.get(month)
    if (dayMap) dayMap.forEach(fpMap => fpMap.forEach(c => total += c))
    return total
  }

  const getYearCount = (year: string): number => {
    let total = 0
    const monthMap = blockDateTree.get(year)
    if (monthMap) monthMap.forEach(dayMap => dayMap.forEach(fpMap => fpMap.forEach(c => total += c)))
    return total
  }

  const getMonthDays = (year: string, month: string): string[] => {
    const days: string[] = []
    const dayMap = blockDateTree.get(year)?.get(month)
    if (dayMap) dayMap.forEach((_, day) => days.push(`${year}-${month}-${day}`))
    return days.sort((a, b) => Number(b.split('-')[2]) - Number(a.split('-')[2]))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {sortedYears.map(year => {
        const isYearExpanded = expandedYears.has(year)
        const yearMonths: string[] = []
        const ym = blockDateTree.get(year)
        if (ym) ym.forEach((_, m) => yearMonths.push(m))
        yearMonths.sort((a, b) => Number(b) - Number(a))

        return (
          <div key={year}>
            {/* 年份行 */}
            <button
              onClick={() => { onToggleYear(year) }}
              style={{
                width: '100%', padding: '8px 6px', textAlign: 'left',
                border: 'none', borderRadius: '6px', cursor: 'pointer',
                background: 'var(--hb-paper-bg, #f5efe8)',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between'
              }}
            >
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-normal)' }}>
                {isYearExpanded ? '▼' : '▶'} {year}年
              </span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{getYearCount(year)}</span>
            </button>

            {/* 展开的月份 */}
            {isYearExpanded && yearMonths.map(month => {
              const monthKey = `${year}-${month}`
              const isMonthExpanded = expandedMonths.has(monthKey)
              const days = getMonthDays(year, month)

              return (
                <div key={monthKey}>
                  <button
                    onClick={() => { onToggleMonth(monthKey) }}
                    style={{
                      width: '100%', padding: '7px 6px 7px 20px', textAlign: 'left',
                      border: 'none', borderRadius: '6px', cursor: 'pointer',
                      background: 'var(--hb-paper-bg, #f5efe8)',
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-normal)' }}>
                      {isMonthExpanded ? '▼' : '▶'} {MONTH_NAMES[Number(month) - 1]}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{getMonthCount(year, month)}</span>
                  </button>

                  {/* 展开的日期 */}
                  {isMonthExpanded && days.map(date => {
                    const count = getDayCount(date.split('-')[0], date.split('-')[1], date.split('-')[2])
                    if (count === 0) return null
                    const isSel = selectedDate === date
                    const dateObj = new Date(date)
                    const dayNum = dateObj.getDate()
                    const weekday = WEEKDAY_NAMES[dateObj.getDay()]

                    return (
                      <button
                        key={date}
                        onClick={() => onSelectDate(date)}
                        style={{
                          width: '100%', padding: '6px 6px 6px 34px', textAlign: 'left',
                          border: 'none', borderRadius: '6px', cursor: 'pointer',
                          background: isSel ? 'var(--color-accent)' : 'transparent',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          transition: 'all 0.1s'
                        }}
                      >
                        <span style={{
                          fontSize: '12px', fontWeight: isSel ? 600 : 400,
                          color: isSel ? 'white' : 'var(--text-muted)'
                        }}>
                          {dayNum}日 {weekday}
                        </span>
                        <span style={{
                          fontSize: '10px', padding: '1px 6px', borderRadius: '10px',
                          background: isSel ? 'rgba(255,255,255,0.18)' : 'var(--background-secondary)',
                          color: isSel ? 'white' : 'var(--text-muted)'
                        }}>
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
