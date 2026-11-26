import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { App } from 'obsidian'
import { IHighlightBlocksPlugin } from '../../../index.tsx'
import { HighlightBlock, DeletedBlockRecord } from '../../../../types.ts'
import { countCharacters } from '../../../../utils/helpers.ts'
import { getCacheManager } from '../../../../core/storage.ts'
import { safeTheme } from '../../../../core/schemaGuards.ts'
import { calculateCompletenessScore, calculateUpdateScore, calculateHealthMetrics } from '../../../../core/healthCalculations'
import {
  getResidentMessage, normalizeCache, createEmptyCache, getTownNews,
  detectSimilarity, getCommunityMessage
} from '../messageUtils'
import type { HealthSettings } from '../types'
import type { CommunityData, CacheData, HealthMetrics, HealthSnapshot, ThankYouMessage, OperationRecord, DistressedResident, HonorItem, TownModalId } from '../types'
import type { SeasonData } from '../utils/season'
import { DEFAULT_SETTINGS } from '../constants'
import { hcLoad, hcSave, hcMigrate, hcLoadSync } from '../fileRefs'
import { getReferenceCounts, scanAllReferences } from '../../../../services/referenceService.ts'
import {
  hasCompletenessDefect, getTownWeather, generateInitialTownMail,
  generateThankYouMessages, getWeatherForecast, generateMayorEvents, getTodaySeed,
  getSeasonData
} from '../generators'
import { getMoodInfo } from '../utils/calculations.ts'
import {
  isCriticalResident,
  isEmptyResident,
  isDistressedResident,
  isExcellentResident,
  isThinResident,
  residentReason,
  residentWordCount,
} from '../utils/residentClassify'
import { countByFilter } from '../utils/residentFilters'

export interface ConfirmDialogConfig {
  title: string
  message: string
  affectedCount: number
  examples: string[]
  onConfirm: () => void
  showDontAskAgain?: boolean
}

export interface ResidentWish {
  text: string
  detail: string
  action: string
}

export interface TownMailItem {
  from: string
  subject: string
  content: string
  unread: boolean
  date: string
}

export interface HealthReportDataSetters {
  setIsLoading: (v: boolean) => void
  setCache: (v: CacheData | null) => void
  setHealthSettings: (v: HealthSettings) => void
  setIsLoadingReferences: (v: boolean) => void
  setReferenceCounts: (v: Map<string, number> | ((prev: Map<string, number>) => Map<string, number>)) => void
  setReferenceFiles: (v: Map<string, string[]> | ((prev: Map<string, string[]>) => Map<string, string[]>)) => void
  setTownMailItems: (v: TownMailItem[]) => void
  setThankYouMessages: (v: ThankYouMessage[]) => void
  setSeasonData: (v: SeasonData) => void
  setDeletedBlocks: (v: DeletedBlockRecord[]) => void
  setTownNewsIndex: (v: number | ((prev: number) => number)) => void
  setOperationHistory: (v: OperationRecord[] | ((prev: OperationRecord[]) => OperationRecord[])) => void
  setConfirmConfig: (v: ConfirmDialogConfig | null) => void
  /** 2026-11-09 S1c：弹窗改用注册表 */
  openModal: (id: TownModalId) => void
  setResidentSquare: (v: HighlightBlock[] | ((prev: HighlightBlock[]) => HighlightBlock[])) => void
  setResidentWishes: (v: ResidentWish[] | ((prev: ResidentWish[]) => ResidentWish[])) => void
}

export interface UseHealthReportDataParams {
  app: App
  plugin: IHighlightBlocksPlugin
  blocks: HighlightBlock[]
  isLoading: boolean
  isLoadingReferences: boolean
  cache: CacheData | null
  referenceCounts: Map<string, number>
  deletedBlocks: DeletedBlockRecord[]
  healthSettings: HealthSettings
  operationHistory: OperationRecord[]
  setters: HealthReportDataSetters
}

export function useHealthReportData({
  app, plugin, blocks, isLoading, isLoadingReferences, cache, referenceCounts, deletedBlocks, healthSettings, operationHistory, setters
}: UseHealthReportDataParams) {
  const {
    setIsLoading, setCache, setHealthSettings, setIsLoadingReferences,
    setReferenceCounts, setReferenceFiles, setTownMailItems, setThankYouMessages,
    setSeasonData, setDeletedBlocks, setTownNewsIndex, setOperationHistory,
    setConfirmConfig, openModal, setResidentSquare, setResidentWishes
  } = setters
  const townNewsTimerRef = useRef<number | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevBlocksRef = useRef<HighlightBlock[]>([])
  

  

  
  // 异步加载设置
  useEffect(() => {
    hcLoad(plugin, 'settings').then(v => { if (v) setHealthSettings({ ...DEFAULT_SETTINGS, ...v }) })
    hcMigrate(plugin).then(migrated => {
      if (migrated) {
        if (migrated.settings) setHealthSettings({ ...DEFAULT_SETTINGS, ...migrated.settings })
        if (migrated.cache) hcSave(plugin, 'cache', migrated.cache)
        if (migrated.snapshots) hcSave(plugin, 'snapshots', migrated.snapshots)
        if (migrated.skipConfirm) hcSave(plugin, 'skipConfirm', true)
        ;(plugin as any).__hcSync = migrated
      }
    })
  }, [plugin])
  
  const saveSettings = useCallback((settings: HealthSettings) => {
    hcSave(plugin, 'settings', settings)
  }, [plugin])
  
  // 每日种子：让居民广场和心愿单每天变一次，而不是每次渲染都变
  const todaySeed = useMemo(() => new Date().toDateString(), [])
  const seedRandom = useCallback((seed: string, max: number): number => {
    let hash = 0
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash << 5) - hash) + seed.charCodeAt(i)
      hash |= 0
    }
    return Math.abs(hash) % max
  }, [])

  useEffect(() => {
    if (isLoading || isLoadingReferences) return
    
    const timer = setTimeout(() => {
      const excellentBlocks = blocks.filter(b => b.userRating === 3)
      const candidates = excellentBlocks.length >= 3 
        ? excellentBlocks.slice(0, 3)
        : [...excellentBlocks, ...blocks.filter(b => !excellentBlocks.includes(b))].slice(0, 3)
      setResidentSquare(candidates)
      
      const wishes: Array<{ text: string; detail: string; action: string }> = []
      const starCandidates = blocks.filter(b => {
        const refCount = b.id ? (referenceCounts.get(b.id) || 0) : 0
        return refCount === 2
      })
      if (starCandidates.length > 0) {
        const idx = seedRandom(todaySeed + '_star', starCandidates.length)
        const b = starCandidates[idx]
        wishes.push({ text: '我想成为明星居民', detail: `🔗 ${b.title || '...'}被引用2次，再差1次`, action: '🎉 鼓励一下' })
      }
      
      const lonelyBlocks = blocks.filter(b => (b.tags?.length || 0) === 1)
      if (lonelyBlocks.length > 0) {
        const idx = seedRandom(todaySeed + '_lonely', lonelyBlocks.length)
        const b = lonelyBlocks[idx]
        wishes.push({ text: '我想认识更多邻居', detail: `🏷️ ${b.title || '...'}只有1个标签，孤单`, action: '👥 推荐邻居' })
      }
      
      const unhealthyBlocks = blocks.filter(b => {
        const m = calculateHealthMetrics(b, b.id ? (referenceCounts.get(b.id) || 0) : 0)
        return m.healthScore < 60
      })
      if (unhealthyBlocks.length > 0) {
        const idx = seedRandom(todaySeed + '_sick', unhealthyBlocks.length)
        const b = unhealthyBlocks[idx]
        const m = calculateHealthMetrics(b, b.id ? (referenceCounts.get(b.id) || 0) : 0)
        wishes.push({ text: '我想变得更开心', detail: `💖 ${b.title || '...'}心情值${m.healthScore}，即将及格`, action: '🌱 加油打气' })
      }
      
      while (wishes.length < 3) {
        const fallbacks = [
          { text: '我想被评为优质居民', detail: '等待你的评分，1-3分', action: '⭐ 去评分' },
          { text: '我想被更多人引用', detail: '把我写进你的文档吧', action: '🔗 引用我' },
          { text: '我想拥有完整档案', detail: '帮我补充标签和主题', action: '📋 补档案' }
        ]
        const fb = fallbacks[wishes.length]
        if (!wishes.some(w => w.text === fb.text)) wishes.push(fb)
      }
      
      setResidentWishes(wishes.slice(0, 3))
    }, 300)
    
    return () => clearTimeout(timer)
  }, [isLoading, isLoadingReferences, blocks, referenceCounts, todaySeed, seedRandom])

  
  const loadCache = useCallback((): CacheData | null => {
    return null // 改用异步加载，见下方 useEffect
  }, [])
  
  const saveCache = useCallback((data: CacheData) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      hcSave(plugin, 'cache', data)
    }, 500)
  }, [plugin])

  const backupBlocks = useCallback((affectedBlocks: HighlightBlock[], operationType: OperationRecord['type'], description: string) => {
    const backup: { [key: string]: Partial<HighlightBlock> } = {}
    const affectedIds: string[] = []
    
    affectedBlocks.forEach(block => {
      if (block.id) {
        affectedIds.push(block.id)
        backup[block.id] = {
          theme: block.theme,
          tags: block.tags,
          content: block.content,
          updateCount: block.updateCount,
          userRating: block.userRating
        }
      }
    })

    const record: OperationRecord = {
      id: Date.now().toString(),
      type: operationType,
      description,
      timestamp: Date.now(),
      affectedBlocks: affectedIds,
      backup
    }

    setOperationHistory(prev => {
      const updated = [record, ...prev].slice(0, 5)
      return updated
    })
  }, [])

  const undoLastOperation = useCallback(() => {
    if (operationHistory.length === 0) return

    const lastOp = operationHistory[0]
    
    Object.entries(lastOp.backup).forEach(([id, backup]) => {
      const block = blocks.find(b => b.id === id)
      if (block) {
        if (backup.theme !== undefined) block.theme = backup.theme
        if (backup.tags !== undefined) block.tags = backup.tags
        if (backup.content !== undefined) block.content = backup.content
        if (backup.updateCount !== undefined) block.updateCount = backup.updateCount
        if (backup.userRating !== undefined) block.userRating = backup.userRating
      }
    })

    // 触发缓存重算（setRecomputeToken 是稳定的 setter，不需要放入 deps；避免在声明前引用）
    setRecomputeToken(t => t + 1)
    setOperationHistory(prev => prev.slice(1))
  }, [operationHistory, blocks])

  const showConfirm = useCallback((config: {
    title: string
    message: string
    affectedCount: number
    examples: string[]
    onConfirm: () => void
    showDontAskAgain?: boolean
  }) => {
    const skipConfirm = !healthSettings.batchConfirmDialog || hcLoadSync(plugin, 'skipConfirm') === true
    if (skipConfirm && !config.showDontAskAgain) {
      config.onConfirm()
      return
    }
    setConfirmConfig(config)
    openModal('confirmDialog')
  }, [healthSettings.batchConfirmDialog, openModal])

  const loadSnapshots = useCallback((): HealthSnapshot[] => {
    return hcLoadSync(plugin, 'snapshots') || []
  }, [plugin])

  const saveSnapshots = useCallback((snapshots: HealthSnapshot[]) => {
    hcSave(plugin, 'snapshots', snapshots)
  }, [plugin])

  const getRefCount = useCallback((block: HighlightBlock): number => {
    return block.id ? (referenceCounts.get(block.id) || 0) : 0
  }, [referenceCounts])

  const metricsCache = useMemo(() => {
    const cache = new Map<string, HealthMetrics>()
    blocks.forEach(b => {
      const refCount = getRefCount(b)
      cache.set(b.id, calculateHealthMetrics(b, refCount))
    })
    return cache
  }, [blocks, getRefCount])

  const getMetrics = useCallback((block: HighlightBlock): HealthMetrics => {
    return metricsCache.get(block.id) || calculateHealthMetrics(block, getRefCount(block))
  }, [metricsCache, getRefCount])

  // 强制重算缓存的令牌（用于撤销等操作后触发缓存刷新，避免在定义顺序之前的回调里直接调用 compute 函数）
  const [recomputeToken, setRecomputeToken] = useState(0)

  // 生成缓存数据（接受引用计数）
  const generateCacheWithRef = useCallback((_refCounts: Map<string, number>): CacheData => {

    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayDeleted = deletedBlocks.filter(db => db.deletedAt >= todayStart.getTime())

    if (blocks.length === 0) {
      return {
        lastUpdated: Date.now(),
        overallHealth: 0,
        population: 0,
        communityCount: 0,
        townAge: 0,
        weather: 'sunny',
        avgAge: 0,
        avgWordCount: 0,
        completeness: 0,
        updateScore: 0,
        tagCoverage: 0,
        ratingAvg: 0,
        ratedCount: 0,
        unratedCount: 0,
        excellentCount: 0,
        homelessCount: 0,
        agingCount: 0,
        fatCount: 0,
        communities: [],
        distressedResidents: [],
        honorWall: [],
        healthSnapshots: [],
        similarityGroups: [],
        tenderMode: false
      }
    }

    const communityMap = new Map<string, HighlightBlock[]>()
    blocks.forEach(block => {
      const theme = safeTheme(block).trim() ? safeTheme(block) : '无家可归的居民'
      if (!communityMap.has(theme)) communityMap.set(theme, [])
      communityMap.get(theme)!.push(block)
    })

    const communities: CommunityData[] = Array.from(communityMap.entries()).map(([name, blockList]) => {
      const metricsList = blockList.map(b => getMetrics(b))
      const avgHealth = Math.round(metricsList.reduce((sum, m) => sum + m.healthScore, 0) / metricsList.length)
      const avgAgeDays = Math.round(blockList.reduce((sum, b) => {
        const age = Math.floor((Date.now() - (b.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
        return sum + age
      }, 0) / blockList.length)
      const avgWordCount = Math.round(blockList.reduce((sum, b) => sum + countCharacters(b.content || ''), 0) / blockList.length)
      const completeness = calculateCompletenessScore({ ...blockList[0], theme: name !== '无家可归的居民' ? name : '' })
      
      // 口径统一（S0）：老化 / 字数偏多 / 无标签 / 优秀 不再各写一份阈值
      const filterCounts = countByFilter(blockList, getMetrics, ['aging', 'fat', 'noTag'])
      const agingCount = filterCounts.aging
      const fatCount = filterCounts.fat
      const noTagCount = filterCounts.noTag
      const excellentCount = blockList.filter(b => isExcellentResident(b, getMetrics(b))).length
      const newbornCount = blockList.filter(b => {
        const age = Math.floor((Date.now() - (b.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
        return age < 7
      }).length
      const oneStarCount = blockList.filter(b => b.userRating === 1).length
      const neverUpdatedCount = blockList.filter(b => (b.updateCount || 0) === 0).length
      const departedCount = todayDeleted.filter(db => db.theme === name).length

      const community: CommunityData = {
        name,
        population: blockList.length,
        avgHealth,
        avgAge: avgAgeDays,
        avgWordCount,
        completeness: completeness.score,
        agingCount,
        fatCount,
        noTagCount,
        excellentCount,
        newbornCount,
        oneStarCount,
        neverUpdatedCount,
        homelessCount: 0,
        departedCount,
        message: '',
        blocks: blockList
      }
      community.message = getCommunityMessage(community)
      return community
    })

    const allMetrics = blocks.map(b => getMetrics(b))
    const overallHealth = Math.round(allMetrics.reduce((sum, m) => sum + m.healthScore, 0) / allMetrics.length)
    const avgAge = Math.round(blocks.reduce((sum, b) => {
      const age = Math.floor((Date.now() - (b.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
      return sum + age
    }, 0) / blocks.length)
    const avgWordCount = Math.round(blocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0) / blocks.length)
    
    const hasTheme = blocks.filter(b => safeTheme(b).trim()).length
    const hasTags = blocks.filter(b => b.tags && b.tags.length > 0).length
    const completeness = Math.round(((hasTheme + hasTags) / (blocks.length * 2)) * 100)
    
    const updateScores = blocks.map(b => calculateUpdateScore(b.updateCount || 0))
    const updateScore = Math.round(updateScores.reduce((sum, u) => sum + u.score, 0) / updateScores.length)
    
    const tagCoverage = Math.round((hasTags / blocks.length) * 100)
    
    const ratings = blocks.map(b => b.userRating).filter(r => r !== undefined && r !== null)
    const ratingAvg = ratings.length > 0 ? parseFloat((ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(1)) : 0
    const ratedCount = ratings.length
    const unratedCount = blocks.length - ratedCount
    // 口径统一（S0）：全库这几项也走同一份定义，不再手写第二遍
    const globalFilterCounts = countByFilter(blocks, getMetrics, ['aging', 'fat', 'homeless'])
    const excellentCount = blocks.filter(b => isExcellentResident(b, getMetrics(b))).length
    const homelessCount = globalFilterCounts.homeless
    const agingCount = globalFilterCounts.aging
    const fatCount = globalFilterCounts.fat

    // 字数阈值已统一到 utils/residentClassify.ts 的 THIN_WORD_THRESHOLD（S0）

    const distressedResidents: DistressedResident[] = blocks
      .map(block => {
        const metrics = getMetrics(block)
        const hasDefect = hasCompletenessDefect(block)
        const wordCount = residentWordCount(block)
        // 判定与优先级统一走 residentClassify（S0），此处只负责文案
        const reason = residentReason(block, metrics)
        const isCritical = isCriticalResident(block, metrics)
        let message = getResidentMessage(block, metrics)
        if (reason === 'empty') {
          message = '🫥 这位居民正文空空如也（0字），体重太轻了，建议补充一些内容让它健康成长。'
        } else if (reason === 'thin') {
          message = `🪶 这位居民字数偏少（仅 ${wordCount} 字），体重很轻，建议多写一些内容让笔记更充实。`
        }
        return { block, metrics, hasDefect, message, reason, isCritical }
      })
      .filter(item => isDistressedResident(item.block, item.metrics))
      // 排序：重点关注（完整度=0 且 正文字数=0）置顶，其余按心情值升序（最危急在前）
      .sort((a, b) => (Number(b.isCritical) - Number(a.isCritical)) || (a.metrics.healthScore - b.metrics.healthScore))

    const honorWall: HonorItem[] = []
    const today = new Date().toLocaleDateString('zh-CN')

    // 标签统计（提前计算，供「标签体系 / 热门标签」复用）
    const tagMap = new Map<string, number>()
    blocks.forEach(b => (b.tags ?? []).forEach(t => tagMap.set(t, (tagMap.get(t) || 0) + 1)))
    const topTag = Array.from(tagMap.entries()).sort((a, b) => b[1] - a[1])[0]

    // 建镇日：任何非空小镇都以此开篇，足迹永不为空
    if (blocks.length > 0) {
      const foundingTs = Math.min(...blocks.map(b => b.createdAt || Date.now()))
      const foundingDate = new Date(foundingTs).toLocaleDateString('zh-CN')
      honorWall.push({ date: foundingDate, title: '建镇日', description: `小镇在 ${foundingDate} 迎来了第 1 位居民` })
    }

    // 人口里程碑：多档阈值，逐档点亮（中小库也能见到）
    const popTiers = [10, 50, 100, 500, 1000]
    popTiers.forEach(t => {
      if (blocks.length >= t) honorWall.push({ date: today, title: '人口里程碑', description: `小镇人口突破 ${t} 人（现 ${blocks.length} 人）` })
    })

    // 优质居民
    if (excellentCount >= 1) honorWall.push({ date: today, title: '优质居民诞生', description: `首位优质居民出现，共 ${excellentCount} 人` })

    // 主题社区
    if (communityMap.size >= 1) honorWall.push({ date: today, title: '社区建立', description: `小镇建起 ${communityMap.size} 个主题社区` })

    // 标签体系 / 热门标签
    if (hasTags > 0) honorWall.push({ date: today, title: '标签体系', description: `已有 ${tagMap.size} 个标签，${hasTags} 位居民带上了标签` })
    if (topTag && topTag[1] >= 10) honorWall.push({ date: today, title: '热门标签', description: `#${topTag[0]} 被使用 ${topTag[1]} 次` })

    // 首次评级
    if (ratedCount >= 1) honorWall.push({ date: today, title: '首次评级', description: `迎来首次居民评分（共 ${ratedCount} 次）` })

    // 居民搬家
    if (deletedBlocks.length >= 1) honorWall.push({ date: today, title: '居民搬家', description: `共有 ${deletedBlocks.length} 位居民搬离了小镇` })

    // 长寿 / 丰满居民
    if (agingCount >= 1) honorWall.push({ date: today, title: '长寿居民', description: `有 ${agingCount} 位居民在镇上住了超 90 天` })
    if (fatCount >= 1) honorWall.push({ date: today, title: '丰满居民', description: `有 ${fatCount} 位居民内容丰盈（>500 字）` })

    const existingSnapshots = loadSnapshots()
    const newSnapshot: HealthSnapshot = {
      date: new Date().toISOString(),
      overallHealth,
      population: blocks.length,
      // 供「优质居民」环比显示；旧快照没有该字段时按 undefined 处理
      excellentCount
    }
    const healthSnapshots = [...existingSnapshots.slice(-11), newSnapshot]
    
    const townWeather = getTownWeather(overallHealth, avgWordCount, completeness, healthSnapshots)
    const weatherMap: Record<string, 'sunny' | 'cloudy' | 'rainy' | 'snowy'> = {
      '晴朗': 'sunny',
      '多云': 'cloudy',
      '小雨': 'rainy',
      '中雨': 'rainy',
      '大雨': 'rainy'
    }
    const weather: 'sunny' | 'cloudy' | 'rainy' | 'snowy' = weatherMap[townWeather.name] || 'sunny'

    const moodyResidents = blocks.map(b => {
      const metrics = getMetrics(b)
      const ageDays = Math.floor((Date.now() - (b.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
      const mood = getMoodInfo(metrics.healthScore, b.userRating, ageDays)
      const hasDefect = hasCompletenessDefect(b)
      return { block: b, metrics, mood, hasDefect }
    })

    const excellentResidentsCount = moodyResidents.filter(m => m.metrics.healthScore > 80 || m.block.userRating === 3).length
    const distressedResidentsCount = moodyResidents.filter(m => m.metrics.healthScore < 60 || m.hasDefect).length

    // F5：温柔态信号（tenderMode）
    // 当小镇整体连续低落/忧郁的占比偏高（≥40% 且至少有 5 位居民可判断），
    // 触发「温柔态」：小镇视图层据此切换更柔和文案、隐藏部分负面指标角标。
    // 注意：仅作用于小镇视图；记忆森林的逾期/冻土预警不在此范围，保持原警告与紧迫感。
    const MOODY_LOW_WORDS = ['低落', '忧郁']
    const lowMoodCount = moodyResidents.filter(m => MOODY_LOW_WORDS.includes(m.mood.mood)).length
    const tenderMode = moodyResidents.length >= 5 && lowMoodCount / moodyResidents.length >= 0.4

    const earliestDate = blocks.length > 0 ? Math.min(...blocks.map(b => b.createdAt || Date.now())) : Date.now()
    const townAge = Math.floor((Date.now() - earliestDate) / (1000 * 60 * 60 * 24))

    const similarityGroups = detectSimilarity(blocks)

    return {
      lastUpdated: Date.now(),
      overallHealth,
      population: blocks.length,
      communityCount: communityMap.size,
      townAge,
      weather,
      weatherEmoji: townWeather.emoji,
      weatherName: townWeather.name,
      weatherDescription: townWeather.description,
      temperature: townWeather.temperature,
      temperatureDesc: townWeather.temperatureDesc,
      windLevel: townWeather.windLevel,
      windDesc: townWeather.windDesc,
      avgAge,
      avgWordCount,
      completeness,
      updateScore,
      tagCoverage,
      ratingAvg,
      ratedCount,
      unratedCount,
      excellentCount,
      excellentResidentsCount,
      distressedResidentsCount,
      homelessCount,
      agingCount,
      fatCount,
      communities,
      distressedResidents,
      honorWall: honorWall.slice(0, 12),
      healthSnapshots,
      similarityGroups,
      tenderMode
    }
  }, [blocks, loadSnapshots, deletedBlocks, getMetrics])

  // 包装的 useMemo，当引用计数更新时重新计算缓存
  // try/catch 降级：任一算法函数在真实/边界数据下抛错时，返回空缓存而非让整个视图白屏（触发 ErrorBoundary）
  const generateCache = useMemo(() => {
    try {
      return generateCacheWithRef(referenceCounts)
    } catch (e) {
      console.error('[HealthReport] generateCache 计算失败，已降级为空缓存。请把此错误反馈开发者：', e)
      return createEmptyCache()
    }
  }, [generateCacheWithRef, referenceCounts, deletedBlocks, recomputeToken])

  // 快照持久化：移出缓存计算，避免在 useMemo/渲染阶段写盘（StrictMode 双写、竞态）
  // 空仓库不写空快照（#8）
  useEffect(() => {
    if (generateCache && blocks.length > 0) {
      saveSnapshots(generateCache.healthSnapshots)
    }
  }, [generateCache, blocks, saveSnapshots])

  useEffect(() => {
    const cached = loadCache()
    if (cached) {
      setCache(normalizeCache(cached))
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isLoadingReferences) {
      const newCache = normalizeCache(generateCache)
      setCache(newCache)
      saveCache(newCache)
      setIsLoading(false)
    }
  }, [referenceCounts, isLoadingReferences, generateCache, saveCache])

  // 加载引用计数（增量更新）
  useEffect(() => {
    let cancelled = false
    const prevBlocks = prevBlocksRef.current
    
    const loadReferences = async () => {
      setIsLoadingReferences(true)
      try {
        // 统一引用计数到 references.ts 单一真相源（metadataCache 索引，含嵌入引用，天然去重），
        // 弃用 fileRefs.countReferences 的正则全量扫描，消除与引用管理器计数不一致。
        // 引用计数口径：与 main.tsx refreshReferenceCounts 完全一致
        // （getReferenceCounts 排除自引用 + 按文档去重），保证小镇 healthScore 与知识田野统一
        // 原实现用 `!prevBlocks.find(...)` / `!blocks.find(...)` 做差集 → O(块数²)。
        // 改建成 Set 后是 O(块数)，大库下这里是每次引用刷新都跑一遍的热路径。
        const prevIdSet = new Set(prevBlocks.map(p => p.id))
        const curIdSet = new Set(blocks.map(b => b.id))
        const newBlocks = blocks.filter(b => !prevIdSet.has(b.id))
        const deletedBlockIds = prevBlocks.filter(p => !curIdSet.has(p.id)).map(p => p.id).filter(Boolean) as string[]
        
        if (prevBlocks.length === 0) {
          const counts = getReferenceCounts(app, blocks)
          const refs = scanAllReferences(app, blocks)
          const refFiles = new Map<string, string[]>()
          for (const b of blocks) {
            if (!b.id) continue
            refFiles.set(b.id, Array.from(new Set((refs[b.id] || []).map(r => r.filePath))))
          }
          const cm = new Map<string, number>()
          for (const b of blocks) { if (b.id) cm.set(b.id, counts[b.id] || 0) }
          if (!cancelled) { setReferenceCounts(cm); setReferenceFiles(refFiles) }
        } else if (newBlocks.length > 0 || deletedBlockIds.length > 0) {
          const counts = getReferenceCounts(app, newBlocks)
          const refs = scanAllReferences(app, newBlocks)
          const newRefFiles = new Map<string, string[]>()
          for (const b of newBlocks) {
            if (!b.id) continue
            newRefFiles.set(b.id, Array.from(new Set((refs[b.id] || []).map(r => r.filePath))))
          }
          const newCounts = new Map<string, number>()
          for (const b of newBlocks) { if (b.id) newCounts.set(b.id, counts[b.id] || 0) }
          
          if (!cancelled) {
            setReferenceCounts(prev => {
              const updated = new Map(prev)
              deletedBlockIds.forEach(id => { updated.delete(id); })
              newBlocks.forEach(b => {
                if (b.id) updated.set(b.id, newCounts.get(b.id) || 0)
              })
              return updated
            })
            
            setReferenceFiles(prev => {
              const updated = new Map(prev)
              deletedBlockIds.forEach(id => { updated.delete(id); })
              newBlocks.forEach(b => {
                if (b.id) updated.set(b.id, newRefFiles.get(b.id) || [])
              })
              return updated
            })
          }
        }
      } catch (e) {
        console.error('加载引用计数失败:', e)
      } finally {
        if (!cancelled) setIsLoadingReferences(false)
      }
    }
    
    loadReferences()
    prevBlocksRef.current = blocks
    return () => { cancelled = true }
  }, [app, blocks])

  // 引用计数加载完成后，重新扫描居民状态生成邮局信件
  useEffect(() => {
    if (isLoadingReferences) return
    setTownMailItems(generateInitialTownMail(blocks, referenceCounts, getTodaySeed()))
    setThankYouMessages(generateThankYouMessages(blocks))
  }, [isLoadingReferences, blocks, referenceCounts])
  
  // 季节数据更新
  useEffect(() => {
    setSeasonData(getSeasonData())
  }, [])

  useEffect(() => {
    const cm = getCacheManager()
    if (cm) {
      setDeletedBlocks(cm.getDeletedBlocks())
    }
  }, [])

  // 小镇动态自动轮播
  useEffect(() => {
    if (!cache) return
    const news = getTownNews(cache)
    if (news.length <= 1) return
    
    townNewsTimerRef.current = window.setInterval(() => {
      setTownNewsIndex(prev => (prev + 1) % news.length)
    }, 4000)
    
    return () => {
      if (townNewsTimerRef.current) {
        clearInterval(townNewsTimerRef.current)
        townNewsTimerRef.current = null
      }
    }
  }, [cache])
  const weatherForecast = useMemo(() => {
    if (!cache?.healthSnapshots) return []
    return getWeatherForecast(cache.healthSnapshots)
  }, [cache?.healthSnapshots])

  const mayorEvents = useMemo(() => {
    return generateMayorEvents(cache, blocks)
  }, [cache, blocks])
  return {
    saveSettings, todaySeed, seedRandom, loadCache, saveCache, backupBlocks, undoLastOperation, showConfirm,
    loadSnapshots, saveSnapshots, getRefCount, metricsCache, getMetrics, generateCacheWithRef, generateCache,
    weatherForecast, mayorEvents
  }
}
