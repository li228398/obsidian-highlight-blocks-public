import { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { HighlightBlock, SortBy } from '../types'
import { SearchIndex } from '../services/searchService'
import { countCharacters } from '../utils/helpers'
import { safeTheme } from '../core/schemaGuards'
import { hasUserTitle } from '../core/blockTitle'

const STORAGE_KEY = 'highlight-blocks-search-history'

export interface SearchOptions {
  searchText: string
  useRegex: boolean
  /** 多关键词匹配模式：'union'（默认，任一命中=并集 OR）/ 'intersection'（同时命中=交集 AND） */
  searchMatchMode: 'union' | 'intersection'
  searchHistory: string[]
  selectedTags: string[]
  selectedThemes: string[]
  /** 'any'=OR(并集，有任一命中) | 'all'=AND(交集，全部命中) */
  tagFilterMode: 'any' | 'all'
  themeFilterMode: 'any' | 'all'
  dateRange: { start: number | null; end: number | null } | 'today' | 'week' | 'month' | 'year' | 'all'
  minCopies: number
  maxCopies: number | null
  isFavorite: boolean | null
  sortBy: SortBy
  sortOrder: 'asc' | 'desc'
  hasNoTheme: boolean
  hasNoTitle: boolean
  hasNoTags: boolean
  minWordCount: number
  maxWordCount: number | null
  recentlyEdited: boolean
  /** 创建日期自定义范围（YYYY-MM-DD 格式）；任一端非空即启用 */
  createdAtDateStart: string | null
  createdAtDateEnd: string | null
  /** 最近编辑日期自定义范围（YYYY-MM-DD 格式，基于文件 mtime）；任一端非空即启用 */
  lastEditedDateStart: string | null
  lastEditedDateEnd: string | null
  /** 评分筛选：0=全部，-1=仅未评分，1~3=至少 N 星 */
  ratingFilter: number
}

export interface SearchResult {
  blocks: HighlightBlock[]
  highlightedBlocks: HighlightBlock[]
  searchTerm: string
}

const MAX_HISTORY = 10

function loadSearchHistory(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) {
        return parsed.slice(0, MAX_HISTORY)
      }
    }
  } catch {
    console.warn('[useSearch] Failed to load search history from localStorage')
  }
  return []
}

function saveSearchHistory(history: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history))
  } catch {
    console.warn('[useSearch] Failed to save search history to localStorage')
  }
}

export function useSearch(blocks: HighlightBlock[] = []) {
  const searchIndex = useMemo(() => new SearchIndex(), [])
  
  useEffect(() => {
    if (blocks && blocks.length > 0) {
      searchIndex.buildIndex(blocks)
    }
  }, [blocks, searchIndex])

  const [options, setOptions] = useState<SearchOptions>({
    searchText: '',
    useRegex: false,
    searchMatchMode: 'union',
    searchHistory: loadSearchHistory(),
    selectedTags: [],
    selectedThemes: [],
    tagFilterMode: 'any',
    themeFilterMode: 'any',
    dateRange: 'all',
    minCopies: 0,
    maxCopies: null,
    isFavorite: null,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    hasNoTheme: false,
    hasNoTitle: false,
    hasNoTags: false,
    minWordCount: 0,
    maxWordCount: null,
    recentlyEdited: false,
    createdAtDateStart: null,
    createdAtDateEnd: null,
    lastEditedDateStart: null,
    lastEditedDateEnd: null,
    ratingFilter: 0,
  })

  const debounceRef = useRef<number | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  const addToHistory = useCallback((term: string) => {
    if (!term.trim()) return
    setOptions(prev => {
      const newHistory = prev.searchHistory.filter(h => h !== term)
      newHistory.unshift(term)
      const trimmedHistory = newHistory.slice(0, MAX_HISTORY)
      saveSearchHistory(trimmedHistory)
      return {
        ...prev,
        searchHistory: trimmedHistory
      }
    })
  }, [])

  const clearHistory = useCallback(() => {
    saveSearchHistory([])
    setOptions(prev => ({ ...prev, searchHistory: [] }))
  }, [])

  const updateOption = useCallback(<K extends keyof SearchOptions>(
    key: K,
    value: SearchOptions[K]
  ) => {
    setOptions(prev => ({ ...prev, [key]: value }))
  }, [])

  const filteredBlocks = useMemo(() => {
    let result: HighlightBlock[]

    if (options.searchText && !options.useRegex) {
      result = searchIndex.search(options.searchText, options.searchMatchMode || 'union')
    } else {
      result = [...blocks]
    }

    if (options.searchText && options.useRegex) {
      let regex: RegExp
      try {
        regex = new RegExp(options.searchText, 'gi')
      } catch {
        regex = new RegExp(options.searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
      }

      result = result.filter(b =>
        regex.test(b.content) ||
        regex.test(b.fileName) ||
        regex.test(b.title || '') ||
        (b.tags && b.tags.some(t => regex.test(t))) ||
        regex.test(b.theme || '')
      )
    }

    if (options.selectedTags.length > 0) {
      if (options.tagFilterMode === 'all') {
        result = result.filter(b =>
          b.tags && options.selectedTags.every(tag => b.tags.includes(tag))
        )
      } else {
        result = result.filter(b =>
          b.tags && options.selectedTags.some(tag => b.tags.includes(tag))
        )
      }
    }

    if (options.selectedThemes.length > 0) {
      if (options.themeFilterMode === 'all') {
        result = result.filter(b =>
          options.selectedThemes.every(t => t === (b.theme || '未分类'))
        )
      } else {
        result = result.filter(b =>
          options.selectedThemes.includes(b.theme || '未分类')
        )
      }
    }

    if (options.isFavorite !== null) {
      result = result.filter(b => b.isFavorite === options.isFavorite)
    }

    // 评分筛选（0=全部，-1=仅未评分，1~3=至少 N 星；rating 字段为 1|2|3，未评分为 undefined）
    if (options.ratingFilter !== 0) {
      if (options.ratingFilter === -1) {
        result = result.filter(b => !b.userRating)
      } else {
        result = result.filter(b => (b.userRating || 0) >= options.ratingFilter)
      }
    }

    if (options.minCopies > 0) {
      result = result.filter(b => b.copiedCount >= options.minCopies)
    }

    const maxCopies = options.maxCopies
    if (maxCopies !== null && maxCopies > 0) {
      result = result.filter(b => b.copiedCount <= maxCopies)
    }

    if (options.dateRange !== 'all') {
      const now = Date.now()
      let startDate: number
      let endDate: number = now

      if (typeof options.dateRange === 'object') {
        if (options.dateRange.start === null) return []
        startDate = options.dateRange.start
        endDate = options.dateRange.end || now
      } else {
        switch (options.dateRange) {
          case 'today':
            startDate = new Date().setHours(0, 0, 0, 0)
            break
          case 'week':
            startDate = now - 7 * 24 * 60 * 60 * 1000
            break
          case 'month':
            startDate = now - 30 * 24 * 60 * 60 * 1000
            break
          case 'year':
            startDate = now - 365 * 24 * 60 * 60 * 1000
            break
          default:
            startDate = 0
        }
      }

      result = result.filter(b => b.createdAt >= startDate && b.createdAt <= endDate)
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

    const maxWordCount = options.maxWordCount
    if (maxWordCount !== null && maxWordCount > 0) {
      result = result.filter(b => countCharacters(b.content || '') <= maxWordCount)
    }

    // 「最近编辑」：只显示近 7 天内修改过的文件（基于文件 mtime，可靠）
    if (options.recentlyEdited) {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
      result = result.filter(b => {
        const ts = b.fileModifiedAt || b.createdAt
        return ts >= sevenDaysAgo
      })
    }

    // 自定义创建日期范围（YYYY-MM-DD）
    if (options.createdAtDateStart !== null || options.createdAtDateEnd !== null) {
      const start = options.createdAtDateStart ? new Date(options.createdAtDateStart + 'T00:00:00').getTime() : 0
      const end = options.createdAtDateEnd ? new Date(options.createdAtDateEnd + 'T23:59:59.999').getTime() : Infinity
      result = result.filter(b => b.createdAt >= start && b.createdAt <= end)
    }

    // 自定义最近编辑日期范围（YYYY-MM-DD，基于文件 mtime）
    if (options.lastEditedDateStart !== null || options.lastEditedDateEnd !== null) {
      const start = options.lastEditedDateStart ? new Date(options.lastEditedDateStart + 'T00:00:00').getTime() : 0
      const end = options.lastEditedDateEnd ? new Date(options.lastEditedDateEnd + 'T23:59:59.999').getTime() : Infinity
      result = result.filter(b => {
        const ts = b.fileModifiedAt || b.createdAt
        return ts >= start && ts <= end
      })
    }

    if (!options.searchText || options.useRegex) {
      result.sort((a, b) => {
        const aVal = a[options.sortBy]
        const bVal = b[options.sortBy]
        if (aVal < bVal) return options.sortOrder === 'asc' ? -1 : 1
        if (aVal > bVal) return options.sortOrder === 'asc' ? 1 : -1
        return 0
      })
    }

    return result
  }, [blocks, options, searchIndex])

  const highlightedBlocks = useMemo(() => {
    if (!options.searchText) return []
    
    let regex: RegExp
    try {
      regex = options.useRegex
        ? new RegExp(options.searchText, 'gi')
        : new RegExp(options.searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    } catch {
      return []
    }

    return filteredBlocks.filter(b => regex.test(b.content))
  }, [filteredBlocks, options.searchText, options.useRegex])

  const search = useCallback((term: string) => {
    setIsSearching(true)
    
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
    }

    debounceRef.current = window.setTimeout(() => {
      setOptions(prev => ({ ...prev, searchText: term }))
      if (term.trim()) {
        addToHistory(term)
      }
      setIsSearching(false)
    }, 300)
  }, [addToHistory])

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current)
      }
    }
  }, [])

  return {
    options,
    updateOption,
    search,
    searchText: options.searchText,
    setSearchText: (text: string) => setOptions(prev => ({ ...prev, searchText: text })),
    filteredBlocks,
    highlightedBlocks,
    isSearching,
    searchHistory: options.searchHistory,
    addToHistory,
    clearHistory,
    reset: () => {
      saveSearchHistory([])
      setOptions({
        searchText: '',
        useRegex: false,
        searchMatchMode: 'union',
        searchHistory: [],
        selectedTags: [],
        selectedThemes: [],
        tagFilterMode: 'any',
        themeFilterMode: 'any',
        dateRange: 'all',
        minCopies: 0,
        maxCopies: null,
        isFavorite: null,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        hasNoTheme: false,
        hasNoTitle: false,
        hasNoTags: false,
        minWordCount: 0,
        maxWordCount: null,
        recentlyEdited: false,
        createdAtDateStart: null,
        createdAtDateEnd: null,
        lastEditedDateStart: null,
        lastEditedDateEnd: null,
        ratingFilter: 0,
      })
    }
  }
}