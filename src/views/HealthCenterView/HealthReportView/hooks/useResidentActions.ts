import React, { useCallback } from 'react'
import { App } from 'obsidian'
import { IHighlightBlocksPlugin } from '../../../index.tsx'
import { HighlightBlock, UserRating, DiaryEntry, LifeEvent, LifeEventType } from '../../../../types.ts'
import { CacheData, CommunityData, TownModalId } from '../types'
import { runExclusiveData } from '../../../../utils/dataLock.ts'
import { getCacheManager } from '../../../../core/storage.ts'
import { getMemoryService } from '../../../../services/memoryService.ts'
import { recordCareEvent } from '../utils/careHistory'

export interface ResidentActionsSetters {
  setIsLoading: (v: boolean) => void
  setCache: (v: CacheData | null) => void
  setShowExamComplete: (v: boolean) => void
  setSelectedCommunity: (v: CommunityData | null) => void
  setCommunityFilter: (v: '全部' | '老龄化' | '字数偏多' | '字数偏少' | '完整度低' | '更新少' | '未评分' | '有标签' | '无标签') => void
  setCommunitySearch: (v: string) => void
  setCommunityTagFilter: (v: string | null) => void
  setCommunityPage: (v: number) => void
  /** 2026-11-09 S1c：弹窗改用注册表 */
  openModal: (id: TownModalId) => void
  setSelectedResident: (v: HighlightBlock | null) => void
  setTempTags: (v: string[]) => void
  setResidentRating: (v: number | null) => void
  setEditingTags: (v: boolean) => void
}

export interface ResidentActionsData {
  saveCache: (data: CacheData) => void
  generateCacheWithRef: (refCounts: Map<string, number>) => CacheData
  generateCache: CacheData
}

export interface UseResidentActionsParams {
  app: App
  plugin: IHighlightBlocksPlugin
  blocks: HighlightBlock[]
  cache: CacheData | null
  referenceCounts: Map<string, number>
  selectedResident: HighlightBlock | null
  tempTags: string[]
  setters: ResidentActionsSetters
  data: ResidentActionsData
  /** 取某位居民当前的心情分（用于照料回执的前后对比） */
  getHealthScore?: (block: HighlightBlock) => number
  /** 照料回执：只有分数真的变了才会被调用 */
  onCareReceipt?: (r: { title: string; before: number; after: number }) => void
}

export function useResidentActions({
  app, plugin, blocks, cache, referenceCounts, selectedResident, tempTags, setters, data,
  getHealthScore, onCareReceipt
}: UseResidentActionsParams) {
  const {
    setIsLoading, setCache, setShowExamComplete,
    setSelectedCommunity, setCommunityFilter, setCommunitySearch, setCommunityTagFilter,
    setCommunityPage, openModal,
    setSelectedResident, setTempTags, setResidentRating,
    setEditingTags
  } = setters
  const { saveCache, generateCacheWithRef, generateCache } = data
  const handleRecheck = useCallback(() => {
    setIsLoading(true)
    setTimeout(() => {
      const newCache = generateCache
      setCache(newCache)
      saveCache(newCache)
      setIsLoading(false)
      setShowExamComplete(true)
      setTimeout(() => setShowExamComplete(false), 4000)
    }, 800)
  }, [generateCache, saveCache])

  const handleVisitResident = useCallback((block: HighlightBlock) => {
    if (block.filePath) {
      if (block.id) {
        app.workspace.openLinkText(`#^${block.id}`, block.filePath)
      } else {
        app.workspace.openLinkText('', block.filePath)
      }
    }
  }, [app])

  const PER_PAGE = 20

  // ── 照料回执（2026-11-09，新功能 #2）────────────────────────────
  // 规则：动作前取一次分，动作后取一次分；变化 <1 分就当没发生（不弹「45 → 45」）。
  const scoreOf = useCallback((block: HighlightBlock) => {
    try { return getHealthScore ? getHealthScore(block) : NaN } catch { return NaN }
  }, [getHealthScore])

  // action 用于照料记录归类（补标签 / 评分 / 写日记）
  const emitReceipt = useCallback((before: number, block: HighlightBlock, action: string) => {
    if (!isFinite(before)) return
    const after = scoreOf(block)
    if (!isFinite(after) || Math.abs(after - before) < 1) return
    const b = Math.round(before)
    const a = Math.round(after)
    if (onCareReceipt) {
      const title = block.title || (block.content || '').slice(0, 12) || '一位居民'
      onCareReceipt({ title, before: b, after: a })
    }
    if (block.id) void recordCareEvent(plugin, block.id, action, b, a)
  }, [onCareReceipt, scoreOf, plugin])

  const handleOpenCommunity = useCallback((community: CommunityData) => {
    setSelectedCommunity(community)
    setCommunityFilter('全部')
    setCommunitySearch('')
    setCommunityTagFilter(null)
    setCommunityPage(1)
    openModal('communityDetail')
  }, [openModal])
  const handleViewResidentProfile = useCallback((block: HighlightBlock) => {
    setSelectedResident(block)
    setTempTags(block.tags || [])
    setResidentRating(block.userRating || null)
    openModal('residentDetail')
  }, [openModal])

  const handleViewResidentDetail = useCallback((block: HighlightBlock) => {
    setSelectedResident(block)
    setTempTags(block.tags || [])
    setResidentRating(block.userRating || null)
    openModal('residentDetail')
  }, [openModal])



  const handleSaveTags = useCallback(async () => {
    if (!selectedResident) return
    const before = scoreOf(selectedResident)
    selectedResident.tags = tempTags
    const newCache = generateCacheWithRef(referenceCounts)
    setCache(newCache)
    saveCache(newCache)
    // 同步写入动态缓存，使启动快路径可恢复履历（不再只依赖 data.json highlight-blocks-data）
    const tagEvent: LifeEvent = { ts: Date.now(), type: 'tag', label: `补充了 ${tempTags.length} 个标签` }
    selectedResident.lifeEvents = [...(selectedResident.lifeEvents || []), tagEvent]
    getCacheManager()?.updateBlockMeta(selectedResident.id, { lifeEvents: selectedResident.lifeEvents })
    setEditingTags(false)
    try {
      await runExclusiveData(plugin, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {}
        const cur = data['highlight-blocks-data'][selectedResident.id] || {}
        data['highlight-blocks-data'][selectedResident.id] = {
          ...cur,
          tags: tempTags,
          lifeEvents: selectedResident.lifeEvents
        }
        return data
      })
    } catch (e) { console.warn('[HC] 保存标签失败:', e) }
    emitReceipt(before, selectedResident, '补标签')
  }, [selectedResident, tempTags, generateCacheWithRef, referenceCounts, saveCache, plugin, scoreOf, emitReceipt])

  const handleUpdateRating = useCallback(async (rating: number) => {
    if (!selectedResident) return
    const before = scoreOf(selectedResident)
    selectedResident.userRating = rating as UserRating
    setResidentRating(rating)
    const ratingEvent: LifeEvent = { ts: Date.now(), type: 'rating', label: `获得了 ${rating} 星评分` }
    selectedResident.lifeEvents = [...(selectedResident.lifeEvents || []), ratingEvent]
    const newCache = generateCacheWithRef(referenceCounts)
    setCache(newCache)
    saveCache(newCache)
    // 同步写入动态缓存，使启动快路径可恢复评分与履历
    getCacheManager()?.updateBlockMeta(selectedResident.id, { userRating: rating, lifeEvents: selectedResident.lifeEvents })
    try {
      await runExclusiveData(plugin, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {}
        const cur = data['highlight-blocks-data'][selectedResident.id] || {}
        data['highlight-blocks-data'][selectedResident.id] = {
          ...cur,
          userRating: rating,
          lifeEvents: selectedResident.lifeEvents
        }
        return data
      })
    } catch (e) { console.warn('[HC] 保存评分失败:', e) }
    emitReceipt(before, selectedResident, '评分')
  }, [selectedResident, generateCacheWithRef, referenceCounts, saveCache, plugin, scoreOf, emitReceipt])

  // 居民日记：为当前居民追加一篇随笔（持久化于 highlight-blocks-data）
  const handleSaveDiary = useCallback(async (text: string) => {
    if (!selectedResident || !text.trim()) return
    const entry: DiaryEntry = {
      id: 'd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      text: text.trim(),
      createdAt: Date.now()
    }
    const before = scoreOf(selectedResident)
    selectedResident.diary = [...(selectedResident.diary || []), entry]
    const diaryEvent: LifeEvent = { ts: Date.now(), type: 'diary', label: '写下了一篇日记' }
    selectedResident.lifeEvents = [...(selectedResident.lifeEvents || []), diaryEvent]
    const newCache = generateCacheWithRef(referenceCounts)
    setCache(newCache)
    saveCache(newCache)
    // 同步写入动态缓存，使启动快路径可恢复日记与履历
    getCacheManager()?.updateBlockMeta(selectedResident.id, { diary: selectedResident.diary, lifeEvents: selectedResident.lifeEvents })
    try {
      await runExclusiveData(plugin, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {}
        const cur = data['highlight-blocks-data'][selectedResident.id] || {}
        data['highlight-blocks-data'][selectedResident.id] = {
          ...cur,
          diary: selectedResident.diary,
          lifeEvents: selectedResident.lifeEvents
        }
        return data
      })
    } catch (e) { console.warn('[HC] 保存日记失败:', e) }
    getMemoryService()?.append('mood', selectedResident.id, `为居民《${selectedResident.title || selectedResident.content?.slice(0, 12) || '未命名'}》写下了一篇日记`)
    emitReceipt(before, selectedResident, '写日记')
  }, [selectedResident, generateCacheWithRef, referenceCounts, saveCache, plugin, scoreOf, emitReceipt])

  // 通用评分处理（用于 RatingStatsModal 逐个评分）
  const handleModalRate = useCallback(async (blockId: string, rating: number) => {
    const block = blocks.find(b => b.id === blockId || b.id?.endsWith(blockId))
    if (!block) return
    block.userRating = rating as UserRating
    const newCache = generateCacheWithRef(referenceCounts)
    setCache(newCache)
    saveCache(newCache)
    // 同步写入动态缓存，使启动快路径可恢复评分
    getCacheManager()?.updateBlockMeta(blockId, { userRating: rating })
    try {
      await runExclusiveData(plugin, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {}
        data['highlight-blocks-data'][blockId] = {
          ...(data['highlight-blocks-data'][blockId] || {}),
          userRating: rating
        }
        return data
      })
    } catch (e) { console.warn('[HC] 保存评分失败:', e) }
  }, [blocks, generateCacheWithRef, referenceCounts, saveCache, plugin])

  // 影像科报告：忽略全部相似项（清空报告，持久化）
  const handleIgnoreSimilarity = useCallback(() => {
    if (!cache) return
    const newCache = { ...cache, similarityGroups: [] }
    setCache(newCache)
    saveCache(newCache)
  }, [cache, saveCache])

  // 影像科报告：一键合并相似项（保留首个居民，合并正文，删除其余）
  const handleMergeSimilarity = useCallback(async () => {
    if (!cache?.similarityGroups?.length) return
    try {
      await runExclusiveData(plugin, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {}
        cache.similarityGroups.forEach((group: any) => {
          if (!group.blocks || group.blocks.length < 2) return
          const first = group.blocks[0]
          const others = group.blocks.slice(1)
          const mergedContent = [first.content, ...others.map((b: any) => b.content)].filter(Boolean).join('\n\n')
          data['highlight-blocks-data'][first.id] = {
            ...(data['highlight-blocks-data'][first.id] || {}),
            content: mergedContent
          }
          others.forEach((b: any) => { delete data['highlight-blocks-data'][b.id] })
        })
        return data
      })
      const newCache = { ...cache, similarityGroups: [] }
      setCache(newCache)
      saveCache(newCache)
    } catch (e) { console.warn('[HC] 合并相似内容失败:', e) }
  }, [cache, plugin, saveCache])
  return {
    handleRecheck, handleVisitResident, handleOpenCommunity, handleViewResidentProfile, handleViewResidentDetail,
    handleSaveTags, handleUpdateRating, handleModalRate, handleIgnoreSimilarity, handleMergeSimilarity, handleSaveDiary,
    PER_PAGE
  }
}
