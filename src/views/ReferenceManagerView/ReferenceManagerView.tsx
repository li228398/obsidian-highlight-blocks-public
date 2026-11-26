import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { App, TFile, Notice } from 'obsidian'
import { HighlightBlock, BlockReference } from '../../types'
import { formatDate, countCharacters, extractBlockIdFromLink } from '../../utils/helpers'
import { scanAllReferencesEx, DanglingRef, fixBrokenReferenceLinks } from '../../services/referenceService'
import { HighlightBlockCard } from '../../components/HighlightBlockCard'
import { HighlightedText } from '../../components/HighlightedText'
import { CopyIcon, StarIcon, CheckIcon, ArrowRightIcon, RefreshIcon, SearchIcon, BookmarkIcon, ClockIcon, ExternalLinkIcon, LinkIcon, FileIcon, QuoteIcon } from '../../components/Icons'
import { MobileTopBar } from '../../components/MobileTopBar'
import { MobileDrawer } from '../../components/MobileDrawer'
import { useSearchFilter } from '../../hooks/useSearchFilter'
import { textSimilarity } from '../../utils/similarity'
import { safeTags, safeTheme } from '../../core/schemaGuards'
import { clusterDuplicates, DuplicateGroup } from '../../utils/flatDiff'
import { DuplicateDiffView, anchorLineOf, toMember } from '../../components/DiffView'
import { SearchBar } from '../../components/SearchBar'
import { ViewLeftStatus } from '../../components/ViewLeftStatus'
import { adviseReference } from '../../components/viewAdvisor'
import { injectEcoStyles } from '../../components/MemoryEcoView/injectEcoStyles'
import { FilterPanel } from '../../components/FilterPanel'
import { EgoRow } from './components/EgoRow'
// 注意：本文件自带同名本地实现（formatTimeShort / getTimeGroup / DuplicateGroupsView，语义与
// ./utils/formatTime 的「相对时间」版本不同：这里是按日历天分组）。此前同时 import 同名符号会 TS2440，
// 且运行时本地声明生效——故删掉 import，保持现有显示行为不变。
import { computeBlockHeat, getHeatColor } from './utils/referenceHeat'
import { RefLeftPanel } from './components/RefLeftPanel'
import { RefBlockListPanel } from './components/RefBlockListPanel'
import { RefDetailPanel } from './components/RefDetailPanel'
import { RefDocListPanel } from './components/RefDocListPanel'
import { RefDocDetailPanel } from './components/RefDocDetailPanel'
import { hasUserTitle } from '../../core/blockTitle'
import { swallow } from '../../utils/swallow'

// 辅助函数：格式化时间为 HH:MM 上午/下午
function formatTimeShort(timestamp: number | string): string {
  const d = new Date(typeof timestamp === 'number' ? timestamp : Date.parse(timestamp))
  let hours = d.getHours()
  const minutes = String(d.getMinutes()).padStart(2, '0')
  const period = hours >= 12 ? '下午' : '上午'
  hours = hours % 12
  if (hours === 0) hours = 12
  return `${hours}:${minutes} ${period}`
}

// 辅助函数：获取时间分组标题
function getTimeGroup(timestamp: number | string): string {
  const d = new Date(typeof timestamp === 'number' ? timestamp : Date.parse(timestamp))
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  
  const blockDate = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  
  if (blockDate.getTime() === today.getTime()) return '今天'
  if (blockDate.getTime() === yesterday.getTime()) return '昨天'
  return formatDate(timestamp)
}

/** 空集合常量：workshopUsedIds 缺省时用它，避免每次渲染新建 Set 导致下游 memo 全失效 */
const EMPTY_IDS: Set<string> = new Set()

interface Props {
  app: App
  blocks: HighlightBlock[]
  tagColors: Record<string, string>
  themes?: { name: string; color: string }[]
  isMobile?: boolean
  onCopy: (blockId: string) => void
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  onToggleFavorite?: (blockId: string) => void
  onEdit?: (block: HighlightBlock) => void
  onRate?: (blockId: string, rating: number) => void
  onLocateToSidebar?: (blockId: string) => void
  showRelativeTime?: boolean
  // 外部聚焦：从文档菜单「在引用视图查看」跳入时，定位并选中指定块
  referenceFocus?: { blockId: string; nonce: number }
  // 工坊联动：被工坊产物（合成文章 / 短文）用过的块 id，用于「被工坊使用」筛选
  workshopUsedIds?: Set<string>
}

// B1：ego 图的一行（入链 / 出链邻居），chip + 连线，无物理仿真，移动端 flexWrap 友好

// 🔥 热度（小火花）的刻度与配色（引用管理视图统一使用）
// 热度直接由「真实被引用次数」换算，绝对刻度（满分 100 = 被引用 HEAT_CAP 次封顶），
// 不再相对全库最大值归一 —— 否则全库仅 1 次引用时该块 ref/maxRef=1 → 70 分，造成"引用 1 次就 70+"的困惑。

export function ReferenceManagerView({ 
  app,
  blocks, 
  tagColors, 
  themes,
  isMobile = false, 
  onCopy, 
  onNavigate, 
  onToggleFavorite, 
  onEdit,
  onRate,
  onLocateToSidebar,
  showRelativeTime = true,
  referenceFocus,
  workshopUsedIds
}: Props) {
  const wsUsedIds = workshopUsedIds ?? EMPTY_IDS
  const [selectedNav, setSelectedNav] = useState<string>('all')
  const [selectedBlock, setSelectedBlock] = useState<HighlightBlock | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  // 视图模式：按高亮块（现有）/ 按文档（反向，查看每个文档引用了哪些高亮块）
  const [viewMode, setViewMode] = useState<'byBlock' | 'byDoc'>('byBlock')
  const [selectedDoc, setSelectedDoc] = useState<string | null>(null)
  const [onlyDangling, setOnlyDangling] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [viewStack, setViewStack] = useState<string[]>(['list'])
  // 修复失效引用后强制重新扫描的反增计数
  const [fixTick, setFixTick] = useState(0)
  const [fixingRefs, setFixingRefs] = useState(false)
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

  // ====== 按文档反向视图数据 ======
  // 复用扫描层 scanAllReferencesEx（有效引用 refs + 悬空引用 dangling），仅做反查索引，
  // 零新扫描；与「按高亮块」视图共享同一份引用扫描结果，不缓存两份块数据。
  const refScan = useMemo(() => scanAllReferencesEx(app, blocks), [app, blocks, fixTick])
  // 复用 refScan.refs（scanAllReferencesEx 完整结果），零额外全库扫描，消除双扫；
  // 置于 refScan 声明之后，避免 TDZ（依赖数组引用 refScan 须在声明后）
  const blockReferences = useMemo(() => refScan.refs, [refScan])
  const blockById = useMemo(() => {
    const m = new Map<string, HighlightBlock>()
    for (const b of blocks) m.set(b.id, b)
    return m
  }, [blocks])
  // 文档 → 它引用到的高亮块 id 集合（目标块可能定义在别的文档里）
  const docRefBlockIds = useMemo(() => {
    const map: Record<string, Set<string>> = {}
    for (const refs of Object.values(refScan.refs)) {
      for (const r of refs) {
        if (!map[r.filePath]) map[r.filePath] = new Set()
        map[r.filePath].add(r.blockId)
      }
    }
    return map
  }, [refScan])
  const danglingDocCount = useMemo(
    () => Object.values(refScan.dangling).filter(arr => arr.length > 0).length,
    [refScan]
  )

  // 一键修复失效引用：重命名/移动文件导致 [[旧路径#^hl-x]] 路径失效时，回写到块当前所在文件
  const handleFixReferences = useCallback(async () => {
    if (fixingRefs) return
    // ⚠️ 这是**全库改写文档正文**的破坏性操作（vault.process 直接改 md，且无备份/无撤销），
    // 与 DataMaintenanceModal / FieldManorView 等同类操作保持一致，必须先二次确认。
    // 顺带：失效数为 0 时直接返回，避免白跑一遍全库扫描。
    const danglingCount = Object.values(refScan.dangling).reduce((n, arr) => n + (arr?.length || 0), 0)
    if (danglingCount === 0) {
      new Notice('未发现需要修复的失效引用')
      return
    }
    if (!confirm(
      `将把 ${danglingCount} 处失效引用重指到高亮块当前所在文件。\n` +
      `此操作会直接修改对应文档的正文，且不可自动撤销。\n\n确认继续？`
    )) return
    setFixingRefs(true)
    try {
      const { fixed } = await fixBrokenReferenceLinks(app, blocks)
      setFixTick(t => t + 1)
      if (fixed > 0) {
        new Notice(`已修复 ${fixed} 处失效引用（重指到块当前所在文件）`)
      } else {
        new Notice('未发现需要修复的失效引用')
      }
    } catch (e) {
      console.error('[HighlightBlocks] 修复失效引用失败', e)
      new Notice('修复失效引用时出错，详见控制台')
    } finally {
      setFixingRefs(false)
    }
  }, [app, blocks, fixingRefs, refScan])
  // 文档列表（受搜索 / 仅失效筛选影响）
  const docList = useMemo(() => {
    const fps = new Set<string>([...Object.keys(docRefBlockIds), ...Object.keys(refScan.dangling)])
    let list = Array.from(fps).map(fp => ({
      filePath: fp,
      fileName: fp.split('/').pop() || fp,
      refBlockCount: docRefBlockIds[fp]?.size || 0,
      danglingCount: refScan.dangling[fp]?.length || 0,
    }))
    if (onlyDangling) list = list.filter(d => d.danglingCount > 0)
    if (searchText.trim()) {
      const q = searchText.toLowerCase()
      list = list.filter(d => String(d.fileName || '').toLowerCase().includes(q) || String(d.filePath || '').toLowerCase().includes(q))
    }
    return list.sort((a, b) => (b.refBlockCount + b.danglingCount) - (a.refBlockCount + a.danglingCount))
  }, [docRefBlockIds, refScan, onlyDangling, searchText])

  // A：统一引用图（出链/入链），作为 getDescendants / calculatePageRank / 出链面板 / ego 图的唯一数据源
  // 出链：解析每个块正文中的 [[hl-xxx]]，仅保留指向已知高亮块的引用
  // 入链（inMap）：由出链反向推导，与 getBacklinksForBlock 互补（聚焦高亮块之间的引用关系）
  const refGraph = useMemo(() => {
    const idSet = new Set(blocks.map(b => b.id))
    const out: Record<string, string[]> = {}
    const inMap: Record<string, string[]> = {}
    blocks.forEach(b => {
      const targets = new Set<string>()
      // 与权威引用提取（references.ts / metadataCache）保持一致：同时捕获
      // [[...]] 链接与 ((...)) 嵌入，统一经 extractBlockIdFromLink 解析块 ID，
      // 消除与 scanAllReferences 在"嵌入引用"上的分叉（审计 §四.20）
      const matches = String(b.content || '').match(/\[\[([^\]]+)\]\]|(\(\([^)]+\)\))/g) || []
      for (const m of matches) {
        const inner = m.slice(2, -2).trim()
        const id = extractBlockIdFromLink(inner)
        if (id && idSet.has(id) && id !== b.id) targets.add(id)
      }
      out[b.id] = [...targets]
      targets.forEach(t => { (inMap[t] = inMap[t] || []).push(b.id) })
    })
    return { out, inMap }
  }, [blocks])

  // 失效引用（byBlock 视角）：自身正文引用了已不存在的高亮块的块
  // （与 byDoc 的 onlyDangling 互补：那边是「文档含有指向缺失块的链接」，这边是「块自身含有断链」）
  const danglingOutBlockIds = useMemo(() => {
    const ids = new Set<string>()
    // ⚠️ 必须用 refScan.existingIds（plugin.blocks ∪ metadataCache 里真实的 hl- 锚点）判定，
    // 不能只用 plugin.blocks：块完全可能仍在 md 里、只是没进内存数组
    // （增量扫描按 mtime 跳过 / 跨设备同步 / 缓存未落盘 / 缺陷块未入库）。
    // 只信内存数组会把这类块判成「已失效」，视图据此染色/筛选，
    // 会误导用户手动清理掉**真实存在**的数据。
    const exists = refScan.existingIds
    for (const b of blocks) {
      const outs = refGraph.out[b.id]
      if (outs && outs.some(t => !exists.has(t))) ids.add(b.id)
    }
    return ids
  }, [blocks, refGraph, refScan])

  // D：孪生/相似块检测（按需触发，预筛候选避免全库 O(n²)）
  const [similarBlocks, setSimilarBlocks] = useState<Array<{ block: HighlightBlock; score: number }>>([])
  const [similarLoading, setSimilarLoading] = useState(false)

  // C：选中块后异步加载每条引用的上下文文字（读取引用所在文件对应行）
  const [refContexts, setRefContexts] = useState<Record<string, string>>({})
  useEffect(() => {
    const refs = selectedBlock ? (blockReferences[selectedBlock.id] || []) : []
    if (refs.length === 0) { setRefContexts({}); return }
    let cancelled = false
    const load = async () => {
      const fileCache = new Map<string, string>()
      const next: Record<string, string> = {}
      for (const ref of refs) {
        try {
          let content = fileCache.get(ref.filePath)
          if (content === undefined) {
            const file = app.vault.getAbstractFileByPath(ref.filePath)
            content = file instanceof TFile ? await app.vault.cachedRead(file) : ''
            fileCache.set(ref.filePath, content)
          }
          const line = (content.split('\n')[ref.lineNumber] || '').trim()
          const ctx = line.length > 90 ? line.slice(0, 90) + '…' : line
          if (ctx) next[`${ref.filePath}:${ref.lineNumber}`] = ctx
        } catch (e) {
          // 单条引用上下文读取失败不影响其余
          swallow('views/ReferenceManagerView/ReferenceManagerView:silent', e)
        }
      }
      if (!cancelled) setRefContexts(next)
    }
    load()
    return () => { cancelled = true }
  }, [selectedBlock, blockReferences, app])

  // 外部聚焦：从文档菜单「在引用视图查看」跳入时，重置筛选（确保块可见）并选中+滚动到目标块。
  // 全程守卫：目标块不存在 / DOM 未就绪均静默跳过，绝不抛错导致引用视图崩溃。
  useEffect(() => {
    if (!referenceFocus) return
    const targetId = referenceFocus.blockId
    setSelectedNav('all')
    setSearchText('')
    const b = blockById.get(targetId)
    if (b) setSelectedBlock(b)
    const domId = `ref-block-${targetId}`
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(domId)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => cancelAnimationFrame(raf)
  }, [referenceFocus, blockById])

  // C：引用来源分布（按文件分组计数，取 top3）
  const referenceSources = useMemo(() => {
    if (!selectedBlock) return []
    const refs = blockReferences[selectedBlock.id] || []
    const map = new Map<string, number>()
    refs.forEach(r => map.set(r.filePath, (map.get(r.filePath) || 0) + 1))
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([fp, c]) => ({ name: fp.split('/').pop() || fp, count: c }))
  }, [selectedBlock, blockReferences])

  // 重复块检测：复用设置页同款 clusterDuplicates（精确 + 近似聚簇），按组返回，避免独立 O(n²)。
  const duplicateGroups = useMemo<DuplicateGroup[]>(() => {
    if (selectedNav !== 'duplicates') return []
    return clusterDuplicates(
      blocks.filter(b => String(b.content || '').trim().length >= 10).map(toMember),
      { similarityThreshold: 0.45, enableSimilarity: true }
    ).filter(g => g.members.length >= 2)
  }, [selectedNav, blocks])

  const dupMemberIds = useMemo(() => {
    const s = new Set<string>()
    duplicateGroups.forEach(g => g.members.forEach(m => s.add(m.id)))
    return s
  }, [duplicateGroups])

  const getFilteredBlocks = useMemo(() => {
    let filtered = blocks
    
    if (searchText.trim()) {
      const query = searchText.toLowerCase()
      filtered = filtered.filter(block => 
        String(block.content || '').toLowerCase().includes(query) ||
        String(block.title || '').toLowerCase().includes(query) ||
        safeTags(block).some(tag => tag.toLowerCase().includes(query))
      )
    }

    if (options.hasNoTheme) {
      filtered = filtered.filter(b => !safeTheme(b).trim())
    }
    if (options.hasNoTitle) {
      filtered = filtered.filter(b => !hasUserTitle(b))
    }
    if (options.hasNoTags) {
      filtered = filtered.filter(b => !b.tags || b.tags.length === 0)
    }
    if (options.minWordCount > 0) {
      filtered = filtered.filter(b => countCharacters(b.content || '') >= options.minWordCount)
    }
    // 局部常量：闭包内读 options.maxWordCount 会丢收窄
    const maxWordCount = options.maxWordCount
    if (maxWordCount !== null && maxWordCount > 0) {
      filtered = filtered.filter(b => countCharacters(b.content || '') <= maxWordCount)
    }
    
    switch (selectedNav) {
      case 'mostReferenced':
        // 仅保留有被引用的块（而非全集仅排序），与「全部」形成区分
        return filtered
          .filter(block => (blockReferences[block.id]?.length || 0) > 0)
          .sort((a, b) =>
            (blockReferences[b.id]?.length || 0) - (blockReferences[a.id]?.length || 0)
          )
      case 'noReference':
        return filtered.filter(block => (blockReferences[block.id]?.length || 0) === 0)
      case 'isolated':
        // 孤立块：既无被引用（入链=0）又不引用其它块（出链=0），纯内容沉淀、无任何连接
        return filtered.filter(block =>
          (blockReferences[block.id]?.length || 0) === 0 &&
          (refGraph.out[block.id]?.length || 0) === 0
        )
      case 'mostLinking':
        // 高外链 hub：自身正文引用大量其它高亮块的块（出链维度，补足现有仅入链排序）
        return filtered
          .filter(block => (refGraph.out[block.id]?.length || 0) > 0)
          .sort((a, b) => (refGraph.out[b.id]?.length || 0) - (refGraph.out[a.id]?.length || 0))
      case 'duplicates':
        // 重复块：内容相似度超阈值，便于合并/清理
        return filtered.filter(block => dupMemberIds.has(block.id))
      case 'dangling':
        // 失效引用：自身正文含有指向已删除/不存在高亮块的断链
        return filtered.filter(block => danglingOutBlockIds.has(block.id))
      case 'favorites':
        return filtered.filter(block => block.isFavorite)
      case 'workshopUsed':
        // 被工坊使用：已写进某篇合成产物（文章库 .md 或闪念短文）的卡
        return filtered
          .filter(block => wsUsedIds.has(block.id))
          .sort((a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
      case 'recentlyUpdated':
        // 近 7 天有变动的块：用可靠的文件 mtime（fileModifiedAt），避免 updatedAt 仅内存不可靠
        return filtered
          .filter(block => Date.now() - (block.fileModifiedAt || block.createdAt) < 604800000)
          .sort((a, b) =>
            (b.fileModifiedAt || b.createdAt) - (a.fileModifiedAt || a.createdAt)
          )
      default:
        return filtered.sort((a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
    }
  }, [blocks, selectedNav, searchText, blockReferences, options, refGraph, dupMemberIds, wsUsedIds])

  const handleCopy = (blockId: string) => {
    onCopy(blockId)
    setCopiedId(blockId)
    setTimeout(() => setCopiedId(null), 2000)
  }

  // 🔥 热度（显示用）：由「真实被引用次数」按绝对刻度换算（满分 100 = 被引用 HEAT_CAP 次封顶），
  // 不再相对全库最大值归一 —— 之前全库仅 1 次引用时该块 ref/maxRef=1 → 70 分，造成"随机 70+"的困惑。
  // 现在「被引用 1 次」= 10 分（绿色），「被引用 8+ 次」才进入红色区间，符合直觉。
  const blockHeat = useMemo((): Record<string, number> => {
    const map: Record<string, number> = {}
    blocks.forEach(b => {
      const ref = blockReferences[b.id]?.length || 0
      map[b.id] = computeBlockHeat(ref)
    })
    return map
  }, [blocks, blockReferences])

  // 内容相似度直接复用全仓唯一来源 textSimilarity（utils/similarity），
  // 不再保留本地包装函数（审计 §四.20：消除"重复自 similarity.ts"双源）

  const getRelatedBlocks = useMemo((): Record<string, Array<{block: HighlightBlock, score: number}>> => {
    const result: Record<string, Array<{block: HighlightBlock, score: number}>> = {}
    
    blocks.forEach(block => {
      const related: Array<{block: HighlightBlock, score: number}> = []
      
      blocks.forEach(otherBlock => {
        if (otherBlock.id === block.id) return
        
        let score = 0
        
        const commonTags = (Array.isArray(block.tags) ? block.tags : []).filter(tag => (Array.isArray(otherBlock.tags) ? otherBlock.tags : []).includes(tag)).length
        score += commonTags * 2
        
        const referenceCount = (Array.isArray(blockReferences[otherBlock.id]) ? blockReferences[otherBlock.id] : []).filter(
          ref => ref.filePath === block.filePath
        ).length || 0
        score += referenceCount * 3

        // 大库优化：仅当两块存在「共同标签」或「同文件引用关系」时才计算最贵的字符相似度；
        // 否则 score 必为 0（不入榜），跳过 textSimilarity 调用，避免 O(n²) 全量字符比较。
        let contentSimilarity = 0
        if (commonTags > 0 || referenceCount > 0) {
          contentSimilarity = textSimilarity(
            String(block.content || ''),
            String(otherBlock.content || '')
          )
        }
        score += contentSimilarity * 5
        
        if (score > 0) {
          related.push({ block: otherBlock, score: Math.round(score * 10) / 10 })
        }
      })
      
      result[block.id] = related.sort((a, b) => b.score - a.score).slice(0, 10)
    })
    
    return result
  }, [blocks, blockReferences])

  const calculateMutationRate = (block: HighlightBlock): number => {
    const createdAt = new Date(block.createdAt).getTime()
    const now = Date.now()
    const daysExisted = Math.max(1, (now - createdAt) / (1000 * 60 * 60 * 24))
    // 数据源改用块自带的 updateCount（原 (block as any).blockEditCount 字段不存在、恒为 0）
    const editCount = block.updateCount ?? 0
    return Math.min(1, editCount / daysExisted)
  }

  // 后代（被引用）：基于统一引用图（inMap），与 calculatePageRank 的数据源一致
  const getDescendants = (block: HighlightBlock): HighlightBlock[] => {
    const ids = refGraph.inMap[block.id] || []
    return ids
      .map(id => blocks.find(b => b.id === id))
      .filter((b): b is HighlightBlock => !!b)
  }

  // 两块之间的遗传相似度（标签重合 0.5 + 内容 Jaccard 0.5）
  const pairwiseSimilarity = (block: HighlightBlock, relative: HighlightBlock): number => {
    const tagOverlap = safeTags(block).filter(tag => relative.tags.includes(tag)).length
    const tagSimilarity = safeTags(block).length > 0 ? tagOverlap / safeTags(block).length : 0
    const contentSimilarity = textSimilarity(
      block.content || '',
      relative.content || ''
    )
    return tagSimilarity * 0.5 + contentSimilarity * 0.5
  }

  // 遗传相似度：显式传 relativeId 时算两块相似度；否则对本块全部「后代（被引用）」取平均。
  const calculateGeneticSimilarity = (block: HighlightBlock, relativeId?: string): number => {
    if (relativeId) {
      const rel = blocks.find(b => b.id === relativeId)
      if (!rel) return 0
      return Math.round(pairwiseSimilarity(block, rel) * 100) / 100
    }
    const descendants = getDescendants(block)
    if (descendants.length === 0) return 0
    const avg = descendants.reduce((s, d) => s + pairwiseSimilarity(block, d), 0) / descendants.length
    return Math.round(avg * 100) / 100
  }

  const stats = useMemo(() => {
    const totalBlocks = blocks.length
    const blocksWithReferences = blocks.filter(b => (blockReferences[b.id]?.length || 0) > 0).length
    const totalReferences = blocks.reduce((sum, b) => sum + (blockReferences[b.id]?.length || 0), 0)
    const mostReferencedBlock = [...blocks].sort((a, b) => 
      (blockReferences[b.id]?.length || 0) - (blockReferences[a.id]?.length || 0)
    )[0]
    
    return { totalBlocks, blocksWithReferences, totalReferences, mostReferencedBlock }
  }, [blocks, blockReferences])

  const navItems = [
    { id: 'all', label: '全部高亮块' },
    { id: 'mostReferenced', label: '被引用最多' },
    { id: 'mostLinking', label: '外链最多' },
    { id: 'noReference', label: '未被引用' },
    { id: 'isolated', label: '孤立块' },
    { id: 'duplicates', label: '重复块' },
    { id: 'dangling', label: '失效引用' },
    { id: 'recentlyUpdated', label: '最近更新' },
    { id: 'favorites', label: '我的收藏' },
    { id: 'workshopUsed', label: '被工坊使用' }
  ]

  useEffect(() => { injectEcoStyles() }, [])

  // 左侧分区状态话术 + 建议：引用网络中双链与悬空链接（数据派生）
  const refAdvice = useMemo(() => {
    const idSet = new Set(blocks.map(b => b.id))
    let linked = 0
    let dangling = 0
    const linkRe = /\[\[[^\[\]]+\]\]/g
    for (const b of blocks) {
      const m = typeof b.content === 'string' ? b.content.match(linkRe) : null
      if (m && m.length) {
        linked++
        for (const tok of m) {
          const inner = tok.slice(2, -2)
          const idPart = inner.split('#').pop() || ''
          const id = idPart.startsWith('^') ? idPart.slice(1) : idPart
          if (id.startsWith('hl-') && !idSet.has(id)) dangling++
        }
      }
    }
    return adviseReference({ total: blocks.length, linked, dangling })
  }, [blocks])

  // 导航计数：一次性 memo，避免每次渲染对 9 个筛选项各跑 blocks.filter（大库 O(n×9) 卡顿）
  const navCounts = useMemo<Record<string, number | null>>(() => {
    const week = 7 * 24 * 60 * 60 * 1000
    const c: Record<string, number | null> = {
      all: stats.totalBlocks,
      mostReferenced: stats.blocksWithReferences,
      mostLinking: blocks.filter(b => (refGraph.out[b.id]?.length || 0) > 0).length,
      noReference: stats.totalBlocks - stats.blocksWithReferences,
      isolated: blocks.filter(b =>
        (blockReferences[b.id]?.length || 0) === 0 &&
        (refGraph.out[b.id]?.length || 0) === 0
      ).length,
      // 仅在选中时精确计数（避免常态 O(n²)），未选中显示 null 不占位
      duplicates: selectedNav === 'duplicates' ? dupMemberIds.size : null,
      dangling: danglingOutBlockIds.size,
      recentlyUpdated: blocks.filter(b =>
        Date.now() - (b.fileModifiedAt || b.createdAt) < week
      ).length,
      favorites: blocks.filter(b => b.isFavorite).length,
      workshopUsed: blocks.filter(b => wsUsedIds.has(b.id)).length
    }
    return c
  }, [blocks, blockReferences, refGraph, stats, danglingOutBlockIds, dupMemberIds, selectedNav, wsUsedIds])

  const leftPanel = (
    <RefLeftPanel
      refAdvice={refAdvice}
      viewMode={viewMode}
      onViewMode={setViewMode}
      stats={stats}
      onlyDangling={onlyDangling}
      onOnlyDangling={setOnlyDangling}
      docList={docList}
      danglingDocCount={danglingDocCount}
      navItems={navItems}
      selectedNav={selectedNav}
      navCounts={navCounts}
      onSelectNav={setSelectedNav}
      onSelectBlock={() => { setSelectedBlock(null); setSelectedDoc(null) }}
      onCloseDrawer={() => setDrawerOpen(false)}
      isMobile={isMobile}
    />
  )

  // 按时间分组的数据
  const groupedBlocks = useMemo(() => {
    const groups: Record<string, HighlightBlock[]> = {}
    
    getFilteredBlocks.forEach(block => {
      const groupKey = getTimeGroup(block.createdAt)
      if (!groups[groupKey]) {
        groups[groupKey] = []
      }
      groups[groupKey].push(block)
    })
    
    return groups
  }, [getFilteredBlocks])

  const rightPanel = (
    <RefBlockListPanel
      app={app}
      isMobile={isMobile}
      searchText={searchText}
      searchHistory={searchHistory}
      onSearchChange={setSearchText}
      onSearch={() => search(searchText)}
      onClearHistory={clearHistory}
      showFilterPanel={showFilterPanel}
      onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
      isFilterActive={isFilterActive}
      options={options}
      onUpdateOption={updateOption}
      onCloseFilter={() => setShowFilterPanel(false)}
      availableThemes={availableThemes}
      availableTags={availableTags}
      selectedNav={selectedNav}
      duplicateGroups={duplicateGroups}
      workshopUsedIds={wsUsedIds}
      onNavigate={onNavigate}
      getFilteredBlocks={getFilteredBlocks}
      groupedBlocks={groupedBlocks}
      selectedBlock={selectedBlock}
      blockReferences={blockReferences}
      blockHeat={blockHeat}
      onSelectBlock={setSelectedBlock}
      onPushDetail={() => setViewStack(['list', 'detail'])}
    />
  )

  const detailPanel = selectedBlock && (
    <RefDetailPanel
      app={app}
      isMobile={isMobile}
      selectedBlock={selectedBlock}
      blockReferences={blockReferences}
      blockHeat={blockHeat}
      copiedId={copiedId}
      handleCopy={handleCopy}
      onToggleFavorite={onToggleFavorite}
      onEdit={onEdit}
      onLocateToSidebar={onLocateToSidebar}
      onRate={onRate}
      tagColors={tagColors}
      themes={themes}
      showRelativeTime={showRelativeTime}
      searchText={searchText}
      onNavigate={onNavigate}
      onSelectBlock={setSelectedBlock}
      onClearSelection={() => setSelectedBlock(null)}
      referenceSources={referenceSources}
      refContexts={refContexts}
      refGraph={refGraph}
      blocks={blocks}
      calculateMutationRate={calculateMutationRate}
      calculateGeneticSimilarity={calculateGeneticSimilarity}
      getDescendants={getDescendants}
      pairwiseSimilarity={pairwiseSimilarity}
      similarLoading={similarLoading}
      similarBlocks={similarBlocks}
      onFindSimilar={() => {
        if (!selectedBlock) return
        setSimilarLoading(true)
        const base = selectedBlock
        const candidates = blocks.filter(b =>
          b.id !== base.id && (
            b.tags.some(t => base.tags.includes(t)) ||
            Math.abs(String(b.content || '').length - String(base.content || '').length) < 200
          )
        )
        const scored = candidates
          .map(b => ({ block: b, score: pairwiseSimilarity(base, b) }))
          .filter(x => Math.round(x.score * 100) >= 1)
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
        setSimilarBlocks(scored)
        setSimilarLoading(false)
      }}
    />
  )

  // ====== 按文档：文档列表面板（复用右栏外壳） ======
  const docListPanel = (
    <RefDocListPanel
      isMobile={isMobile}
      searchText={searchText}
      searchHistory={searchHistory}
      onSearchChange={setSearchText}
      onSearch={() => search(searchText)}
      onClearHistory={clearHistory}
      showFilterPanel={showFilterPanel}
      onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
      isFilterActive={isFilterActive}
      onlyDangling={onlyDangling}
      docList={docList}
      fixingRefs={fixingRefs}
      onFixReferences={handleFixReferences}
      selectedDoc={selectedDoc}
      onSelectDoc={(path) => { setSelectedDoc(path); setViewStack(['list', 'detail']) }}
      onPushDetail={() => setViewStack(['list', 'detail'])}
    />
  )

  // ====== 按文档：选中文档引用的块详情（含失效引用卡片） ======
  const docDetailBlocks: HighlightBlock[] = selectedDoc
    ? Array.from(docRefBlockIds[selectedDoc] || []).map(id => blockById.get(id)).filter((b): b is HighlightBlock => !!b)
    : []
  const docDangling: DanglingRef[] = selectedDoc ? (refScan.dangling[selectedDoc] || []) : []
  const docDetailPanel = selectedDoc && (
    <RefDocDetailPanel
      app={app}
      isMobile={isMobile}
      selectedDoc={selectedDoc}
      docRefBlockIds={docRefBlockIds}
      blockById={blockById}
      refScan={refScan}
      blockReferences={blockReferences}
      onNavigate={onNavigate}
      handleCopy={handleCopy}
      onToggleFavorite={onToggleFavorite}
      onEdit={onEdit}
      onRate={onRate}
      tagColors={tagColors}
      themes={themes}
      showRelativeTime={showRelativeTime}
      searchText={searchText}
    />
  )

  // ====== 移动端布局：顶部导航栏 + 左侧抽屉 + viewStack 导航 ======
  if (isMobile) {
    const isInDetail = viewStack.length > 1
    const mobileTitle = isInDetail
      ? (viewMode === 'byDoc'
          ? (selectedDoc?.split('/').pop() || '文档引用')
          : (selectedBlock?.title || String(selectedBlock?.content || '').substring(0, 20) + (selectedBlock && String(selectedBlock.content || '').length > 20 ? '...' : '') || '引用详情'))
      : '引用管理'

    return (
      <>
        <MobileTopBar
          showMenu={!isInDetail}
          showBack={isInDetail}
          onMenuClick={() => setDrawerOpen(true)}
          onBackClick={() => { setSelectedBlock(null); setSelectedDoc(null); setViewStack(['list']) }}
          title={isInDetail ? mobileTitle : undefined}
          inlineSearch={!isInDetail ? (
            <SearchBar
              searchText={searchText}
              searchHistory={searchHistory}
              onSearchChange={setSearchText}
              onSearch={() => search(searchText)}
              onClearHistory={clearHistory}
              onToggleFilter={() => setShowFilterPanel(!showFilterPanel)}
              isFilterActive={isFilterActive}
              placeholder="搜索引用内容..."
              showFilter={false}
            />
          ) : undefined}
          actionSlot={!isInDetail ? (
            <button className="hb-mobile-topbar-action" onClick={() => setDrawerOpen(true)} aria-label="筛选">⚙️</button>
          ) : undefined}
        />
        <MobileDrawer isOpen={drawerOpen} title="引用筛选" onClose={() => setDrawerOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            {leftPanel}
          </div>
        </MobileDrawer>
        <div className="hb-mobile-main-content" style={{ padding: isMobile ? '16px' : undefined }}>
          {isInDetail ? (
            <div style={{ padding: isMobile ? '0 0 80px' : '0' }}>
              {viewMode === 'byDoc' ? docDetailPanel : detailPanel}
            </div>
          ) : (
            viewMode === 'byDoc' ? docListPanel : rightPanel
          )}
        </div>
      </>
    )
  }

  // ====== 桌面端布局 ======
  return (
    <div style={{
      display: 'flex',
      flex: 1,
      minHeight: 360,
      borderRadius: '16px',
      overflow: 'hidden',
      boxShadow: '0 4px 24px rgba(0,0,0,0.1)'
    }}>
      {leftPanel}
      {viewMode === 'byDoc' ? docListPanel : rightPanel}
      {viewMode === 'byDoc' ? docDetailPanel : detailPanel}
    </div>
  )
}

// 引用视图「重复块」：按重复组展示，组内可展开字符级 diff 对比，每块可「打开」跳原文档
function DuplicateGroupsView({ app, groups, onNavigate, isMobile }: {
  app: App
  groups: DuplicateGroup[]
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  isMobile?: boolean
}) {
  const [diffIdx, setDiffIdx] = useState<number | null>(null)
  const [ignoreWs, setIgnoreWs] = useState(true)
  const diffOpenBtn: React.CSSProperties = {
    padding: '3px 8px', fontSize: 12, borderRadius: 6,
    border: '1px solid var(--background-modifier-border)',
    background: 'var(--background-modifier-hover)', color: 'var(--text-normal)', cursor: 'pointer'
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: isMobile ? '80px' : '0' }}>
      {groups.map((g, gi) => {
        const open = diffIdx === gi
        return (
          <div key={g.key} style={{ borderRadius: 8, background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', overflow: 'hidden' }}>
            <div
              onClick={() => setDiffIdx(open ? null : gi)}
              style={{ padding: 10, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{
                    padding: '1px 6px', borderRadius: 4, fontSize: 11,
                    background: g.type === 'exact' ? 'rgba(217,140,140,0.15)' : 'rgba(199,154,58,0.18)',
                    color: g.type === 'exact' ? '#d98c8c' : '#c79a3a',
                  }}>{g.type === 'exact' ? '精确' : '近似'}</span>
                  <span>{g.members.length} 块</span>
                  {g.type === 'similar' && (
                    <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>相似度 {(g.similarity * 100).toFixed(0)}%</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                  {g.preview}
                </div>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{open ? '▲' : '▼'}</span>
            </div>

            {open && (
              <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {g.members.map(m => (
                    <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
                      <span style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        📄 {m.fileName} · 行 {anchorLineOf(app, m) + 1}
                      </span>
                      <button onClick={() => onNavigate(m.filePath, m.lineNumber, m.id)} style={{ ...diffOpenBtn, flexShrink: 0 }}>
                        打开
                      </button>
                    </div>
                  ))}
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={ignoreWs} onChange={e => setIgnoreWs(e.target.checked)} />
                  忽略空白与标点差异
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {g.members.slice(1).map((m, idx) => (
                    <DuplicateDiffView key={m.id} base={g.members[0]} other={m} ignoreWhitespace={ignoreWs} index={idx + 1} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}