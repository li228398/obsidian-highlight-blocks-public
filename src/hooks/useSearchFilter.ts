import { useState, useMemo } from 'react'
import { HighlightBlock } from '../types'
import { useSearch } from './useSearch'

/**
 * 在 useSearch 之上补齐「筛选面板开关 + 滤镜激活态」的公共状态，
 * 消除各视图重复声明 showFilterPanel 与重复计算 isFilterActive 的样板代码。
 *
 * 用法（替换原来的 useSearch + useState(showFilterPanel)）：
 *   const { options, updateOption, search, searchText, setSearchText,
 *           searchHistory, clearHistory, showFilterPanel, setShowFilterPanel, isFilterActive,
 *           availableThemes, availableTags }
 *     = useSearchFilter(blocks)
 * 之后 JSX 里 isFilterActive 直接复用，无需再写那串 hasNoTheme/hasNoTitle/... 布尔表达式。
 */
export function useSearchFilter(blocks: HighlightBlock[] = []) {
  const search = useSearch(blocks)
  const [showFilterPanel, setShowFilterPanel] = useState(false)

  /** 从当前 blocks 提取不重复主题列表（含「未分类」） */
  const availableThemes = useMemo(() => {
    const set = new Set<string>()
    for (const b of blocks) {
      // 稳健性：脏数据块的 theme 可能是 number/object，必须转字符串，否则 .trim() 崩。
      const t = (b.theme == null ? '' : String(b.theme)).trim()
      if (t) set.add(t)
    }
    const arr = Array.from(set).sort((a, b) => a.localeCompare(b))
    arr.push('未分类')
    return arr
  }, [blocks])

  /** 从当前 blocks 提取不重复标签列表 */
  const availableTags = useMemo(() => {
    const set = new Set<string>()
    for (const b of blocks) {
      // 稳健性：脏数据块的 tags 可能是对象/字符串而非数组，必须归一，否则 for...of 崩。
      const tags = Array.isArray(b.tags) ? b.tags : []
      for (const tag of tags) {
        if (typeof tag !== 'string') continue
        const t = tag.trim()
        if (t) set.add(t)
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [blocks])

  const isFilterActive = useMemo(
    () =>
      showFilterPanel ||
      search.options.hasNoTheme ||
      search.options.hasNoTitle ||
      search.options.hasNoTags ||
      search.options.minWordCount > 0 ||
      search.options.maxWordCount !== null ||
      search.options.recentlyEdited ||
      search.options.createdAtDateStart !== null ||
      search.options.createdAtDateEnd !== null ||
      search.options.lastEditedDateStart !== null ||
      search.options.lastEditedDateEnd !== null ||
      search.options.selectedTags.length > 0 ||
      search.options.selectedThemes.length > 0,
    [showFilterPanel, search.options]
  )
  return { ...search, showFilterPanel, setShowFilterPanel, isFilterActive, availableThemes, availableTags }
}
