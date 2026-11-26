﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react'
import { App, Platform, Notice } from 'obsidian'
import { IHighlightBlocksPlugin } from '../../index.tsx'
import { HighlightBlock, DeletedBlockRecord, UserRating } from '../../../types.ts'
import { TIME } from '../../../constants.ts'
import { countCharacters } from '../../../utils/helpers.ts'
import { getCacheManager } from '../../../core/storage.ts'
import { runExclusiveData } from '../../../utils/dataLock.ts'
import { TownHeader } from './components/TownHeader'
import { ActivityStream } from './components/ActivityStream'
import { ResidentDetailContent } from './components/ResidentDetailContent'
import { PlazaMapPanel } from './components/PlazaMapPanel'
import { CommunityRelationsPanel } from './components/CommunityRelationsPanel'
import { MayorSearchModal } from './components/MayorSearchModal'
import { ChroniclePanel } from './components/ChroniclePanel'
import { ResidentCard } from './components/ResidentCard'
import { ConceptTip } from '../../../components/ConceptTip.tsx'
import { townMetaphors } from '../../../components/MetaphorDict.ts'
import { ModalBackdrop } from '../../../components/ModalBackdrop.tsx'
import {
  calculateCompletenessScore,
  calculateUpdateScore,
  calculateHealthMetrics
} from '../../../core/healthCalculations'
import { generateResidentMessage, ResidentMessageContext, NEW_RESIDENT_VOICES, HEALTHY_VOICES, EXCELLENT_VOICES, UPDATED_VOICES } from './utils/residentMessages'
import { calculateHappinessIndex, getMoodInfo, getHealthLabelGlobal } from './utils/calculations'
import { MACARON_COLORS } from './utils/macaron'
import { injectRococoStyles, rococoColors, RococoMedallion, RococoRibbon, RococoWreath } from './components/RococoCard'

// 装载洛可可设计令牌（全局生效，幂等），供小镇视图逐步焕新复用
injectRococoStyles()

import { SettingsModal } from './modals/SettingsModal'
// 2026-11-09 S1b：TownMailModal / ThankYouModal / MayorLogModal 三份同构消息列表合并为 TownInboxModal
import { TownInboxModal } from './modals/TownInboxModal'
import type { InboxItem, InboxSource } from './utils/inbox.ts'
import { TownWeatherModal, TownWeatherType } from './modals/TownWeatherModal'
import { TownWeatherSection } from './components/TownWeatherSection'
import { ExamReportModal } from './modals/ExamReportModal'
import { RatingStatsModal } from './modals/RatingStatsModal'
import { ImageReportModal } from './modals/ImageReportModal'
import { HappinessDetailModal } from './modals/HappinessDetailModal'
import { GrowthDiaryModal } from './modals/GrowthDiaryModal'
import { EventDetailModal } from './modals/EventDetailModal'
import { ResidentRosterModal } from './modals/ResidentRosterModal'
import type { RosterTab } from './modals/ResidentRosterModal'
import { ConfirmDialog } from './components/ConfirmDialog'
import { CommunityDetailModal } from './components/CommunityDetailModal'
import { TownTopBar, TOWN_PAGES } from './components/TownTopBar'
import { CommunityOverviewPanel } from './components/CommunityOverviewPanel'
import { CommunityArchivePanel } from './components/CommunityArchivePanel'
import { TownArchivePanel } from './components/TownArchivePanel'
import { useTagNamespaceVersion } from '../../../utils/useTagNamespaceVersion'
import { AcademyPanel } from './components/AcademyPanel'
import { HelpQueuePanel } from './components/HelpQueuePanel'
import { CareReceiptToast, CareReceipt } from './components/CareReceiptToast'
import { TownDataPanel } from './components/TownDataPanel'
import { openCardMenu } from '../../../components/CardMoreMenu'

import { getExamFunFact, getSeasonData, hasCompletenessDefect, getTownWeather, generateInitialTownMail, generateThankYouMessages, getWeatherForecast, generateMayorEvents, daySeedRandom, getTodaySeed } from './generators'

import { isExcellentResident } from './utils/residentClassify'
import { RESIDENT_FILTER_BY_KEY } from './utils/residentFilters'

import {
  HealthMetrics, CommunityData, DistressedResident, SimilarityGroup, OperationRecord, ConfirmDialogProps,
  CacheData, HonorItem, HealthSnapshot, SeasonData, ThankYouMessage,
  HealthSettings, Props, TownModalId, TownPage
} from './types'
import { DEFAULT_SETTINGS } from './constants'
import { hcLoad, hcSave, hcMigrate, hcLoadSync } from './fileRefs'
import { useHealthReportData } from './hooks/useHealthReportData'
import { useResidentActions } from './hooks/useResidentActions'
import {
  getResidentMessage, normalizeCache, createEmptyCache, getTownNews,
  detectSimilarity, getCommunityMessage
} from './messageUtils'
import { hasUserTitle } from '../../../core/blockTitle'
export type { CommunityData, CacheData, HealthSnapshot, ThankYouMessage, SeasonData } from './types'

// 暗色模式硬编码颜色替换表（浅色→深色）
const DARK_COLOR_MAP: Record<string, string> = {
  // 功能色
  '#10b981': '#34d399',
  '#ef4444': '#f87171',
  '#eab308': '#facc15',
  // 社区卡徽章色
  '#3b82f6': '#60a5fa',
  '#f59e0b': '#fbbf24',
  '#ec4899': '#f472b6',
  '#22c55e': '#4ade80',
  '#6366f1': '#818cf8',
  '#f97316': '#fb923c',
  '#a855f7': '#c084fc',
  '#ea580c': '#f97316',
  '#dc2626': '#f87171',
  '#16a34a': '#22c55e',
  '#92400e': '#f59e0b',
  '#b45309': '#d97706',
  '#ca8a04': '#eab308',
  // chip 暗色底
  '#fef2f2': '#3b1a1a',
  '#fecaca': '#7f1d1d44',
  '#fef3c7': '#2d1f00',
  '#fde68a': '#92400e44',
  '#dcfce7': '#052e16',
  '#bbf7d0': '#14532d44',
  // 错误/警告背景
  '#FFF3E0': '#451a03',
  '#E65100': '#fdba74',
  '#E57373': '#fca5a5',
  // 按钮禁用态
  '#E8E8E8': '#374151',
  '#A0A0A0': '#6b7280',
  // 排行榜奖牌
  '#fbbf24': '#fbbf24',  // 金牌不变
  '#9ca3af': '#9ca3af',  // 银牌不变
  '#d97706': '#d97706',  // 铜牌不变
  // 白色文字
  'white': '#e5e7eb',
}

// ⚡ 模块级颜色变量 —— HealthReportView 在每次渲染时同步更新
// 所有模块级子组件（Card, StatCard, WarningCard, ConfirmDialog, ResidentCard 等）
// 通过闭包访问这些变量，获取当前主题的实时颜色
let colors: typeof MACARON_COLORS = MACARON_COLORS
let dc: (lightHex: string) => string = (lightHex: string): string => lightHex

const isDarkMode = (): boolean => {
  if (typeof document === 'undefined') return false
  return document.body.classList.contains('theme-dark')
}

const darkColor = (lightHex: string): string => {
  return isDarkMode() ? (DARK_COLOR_MAP[lightHex] || lightHex) : lightHex
}

// ═══ 统一居民卡片：五类居民视觉分型（洛可可 v2 基底 · RococoCard.tsx 提供 .hb-resident-card 系列样式） ═══
// citizen(普通) / distressed:{critical 需要关注, lowmood 心情低落, defect 完整度缺陷} / excellent:{quality 三星优质·无缺陷, highmood 心情昂扬}

// ResidentCard 已抽至 ./components/ResidentCard.tsx（阶段 C4，洛可令牌化）

export const HealthReportView = memo(function HealthReportView({ app, plugin, blocks, isMobile = false }: Props) {
  const [isLoading, setIsLoading] = useState(true)
  // 2026-11-09 S1c：16 个弹窗布尔 → 一个 activeModal 注册表（同时只可能开一个）。
  // 原来任意两个布尔可同时为 true（居民详情里点社区、确认框叠在别的弹窗上），切成注册表后天然互斥。
  // 折叠态（showAllCommunities / showTownDetail）
  // 与「体检完成」浮条（showExamComplete）不是模态，保持独立。
  const [activeModal, setActiveModal] = useState<TownModalId | null>(null)
  const openModal = useCallback((id: TownModalId) => setActiveModal(id), [])
  const closeModal = useCallback(() => setActiveModal(null), [])
  // 2026-11-09 S2：视图拆五页。JSX 的物理顺序保持原样，只靠条件渲染决定哪一段可见，
  // 所以后续把某段抽成组件时不会影响页内顺序。
  const [page, setPage] = useState<TownPage>('plaza')
  const pageScrollRef = useRef<HTMLDivElement | null>(null)
  const changePage = useCallback((next: TownPage) => {
    setPage(next)
  }, [])
  // 切页后回到顶部：放在 effect 里而不是回调里，任何来源的切换（chip / ☰ / 统计条）都生效。
  // 用 scrollTop = 0 而不是 el.scrollTo() —— jsdom 里 Element 没有 scrollTo，会在挂载时直接抛错。
  useEffect(() => {
    const el = pageScrollRef.current
    if (el) el.scrollTop = 0
  }, [page])
  const [healthSettings, setHealthSettings] = useState<HealthSettings>(() => ({ ...DEFAULT_SETTINGS }))
  // 命名空间标签根变更时递增版本号，用 key 重挂载标签相关面板（即时生效，不必重启）
  const nsVersion = useTagNamespaceVersion()
  const [selectedResident, setSelectedResident] = useState<HighlightBlock | null>(null)
  const [showExamComplete, setShowExamComplete] = useState(false)
  // 2026-11-09 S1：删除 showMoodDetail / manorMoodLog / MoodDetailModal —— 从来没有 setShowMoodDetail(true)，
  // 那个 useEffect（读庄园 moodLog）也永远不会执行，属于纯死代码；心情详情统一走 HappinessDetailModal。
  const [selectedCommunity, setSelectedCommunity] = useState<CommunityData | null>(null)
  // 2026-11-09 S1：人气榜并入优秀榜（进入时传 initialSortBy='ref'），删掉独立弹窗
  const [excellentInitialSort, setExcellentInitialSort] = useState<'health' | 'rating' | 'ref' | 'overall'>('overall')
  // S1d：待助榜 + 优秀榜合并为「居民名册」，tab 由入口决定；页码收回弹窗内部（组件销毁即重置）
  const [rosterTab, setRosterTab] = useState<RosterTab>('help')
  const openRoster = (tab: RosterTab) => { setRosterTab(tab); setActiveModal('residentRoster') }
  // 2026-11-09 S1b：邮局 / 感谢信 / 镇长日志三个弹窗合并为「小镇信箱」，
  // 用一个开关 + 一个初始来源筛选，替代 showTownMail / showThankYou / showMayorLog 三个布尔。
  const [inboxSource, setInboxSource] = useState<'all' | InboxSource>('all')
  const openInbox = (source: 'all' | InboxSource = 'all') => { setInboxSource(source); setActiveModal('inbox') }
  const [selectedEvent, setSelectedEvent] = useState<any>(null)
  const [editingTags, setEditingTags] = useState(false)
  const [tempTags, setTempTags] = useState<string[]>([])
  const [residentRating, setResidentRating] = useState<number | null>(null)
  const [referenceCounts, setReferenceCounts] = useState<Map<string, number>>(new Map())
  const [referenceFiles, setReferenceFiles] = useState<Map<string, string[]>>(new Map())
  const [isLoadingReferences, setIsLoadingReferences] = useState(true)
  const [operationHistory, setOperationHistory] = useState<OperationRecord[]>([])
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string
    message: string
    affectedCount: number
    examples: string[]
    onConfirm: () => void
    showDontAskAgain?: boolean
  } | null>(null)
  const [showAllCommunities, setShowAllCommunities] = useState(true)
  const [communitySort, setCommunitySort] = useState<'人口' | '心情' | '最近更新' | '待助数'>('人口')
  const [showTownDetail, setShowTownDetail] = useState(false)
  const [seasonData, setSeasonData] = useState<SeasonData>(getSeasonData())
  const [thankYouMessages, setThankYouMessages] = useState<ThankYouMessage[]>([])
  // 2026-11-09 S1b：原 `const [, setMayorLogs]` 是死状态——写入后没有任何地方读它，
  // 所以「添加日志」输入框永远加不出条目，随弹窗合并一并移除。
  const [townMailItems, setTownMailItems] = useState<Array<{ from: string; subject: string; content: string; unread: boolean; date: string }>>([])

  const [, setTownNewsIndex] = useState(0)
  const [residentFilter, setResidentFilter] = useState<string>('全部')
  const [residentSearch, setResidentSearch] = useState('')

  const [cache, setCache] = useState<CacheData | null>(() => ({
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
    similarityGroups: []
  }))
  const [communityFilter, setCommunityFilter] = useState<'全部' | '老龄化' | '字数偏多' | '字数偏少' | '完整度低' | '更新少' | '未评分' | '有标签' | '无标签' | '正文字数为0'>('全部')
  const [communitySearch, setCommunitySearch] = useState('')
  const [communityTagFilter, setCommunityTagFilter] = useState<string | null>(null)
  const [residentSquareFilter, setResidentSquareFilter] = useState<'全部' | '无家可归' | '待助' | '优秀'>('全部')
  const [residentSquareSearch, setResidentSquareSearch] = useState('')
  const [communityPage, setCommunityPage] = useState(1)

  const [, setResidentSquare] = useState<HighlightBlock[]>([])
  const [, setResidentWishes] = useState<Array<{ text: string; detail: string; action: string }>>([])
  const [deletedBlocks, setDeletedBlocks] = useState<DeletedBlockRecord[]>([])
  
  const healthData = useHealthReportData({
    app, plugin, blocks,
    isLoading, isLoadingReferences, cache, referenceCounts, deletedBlocks, healthSettings, operationHistory,
    setters: {
      setIsLoading, setCache, setHealthSettings, setIsLoadingReferences,
      setReferenceCounts, setReferenceFiles, setTownMailItems, setThankYouMessages,
      setSeasonData, setDeletedBlocks, setTownNewsIndex, setOperationHistory,
      setConfirmConfig, openModal, setResidentSquare, setResidentWishes
    }
  })
  const {
    saveSettings, todaySeed, seedRandom, loadCache, saveCache, backupBlocks, undoLastOperation, showConfirm,
    loadSnapshots, saveSnapshots, getRefCount, metricsCache, getMetrics, generateCacheWithRef, generateCache,
    weatherForecast, mayorEvents
  } = healthData

  // 照料回执（新功能 #2）：一条就够，后一条直接覆盖前一条 —— 不排队、不累积、不拦点击
  const [careReceipt, setCareReceipt] = useState<CareReceipt | null>(null)
  const careReceiptTimer = useRef<number | null>(null)
  // 照料后让档案内的曲线/日志立即刷新（与回执同一刻触发）
  const [careTick, setCareTick] = useState(0)
  const showCareReceipt = useCallback((r: CareReceipt) => {
    setCareReceipt(r)
    setCareTick(t => t + 1)
    if (careReceiptTimer.current) window.clearTimeout(careReceiptTimer.current)
    careReceiptTimer.current = window.setTimeout(() => setCareReceipt(null), 4200)
  }, [])
  const residentActions = useResidentActions({
    app, plugin, blocks, cache, referenceCounts, selectedResident, tempTags,
    setters: {
      setIsLoading, setCache, setShowExamComplete,
      setSelectedCommunity, setCommunityFilter, setCommunitySearch, setCommunityTagFilter,
      setCommunityPage, openModal,
      setSelectedResident, setTempTags, setResidentRating,
      setEditingTags
    },
    data: { saveCache, generateCacheWithRef, generateCache },
    getHealthScore: (b) => getMetrics(b).healthScore,
    onCareReceipt: showCareReceipt
  })
  const {
    handleRecheck, handleVisitResident, handleOpenCommunity, handleViewResidentProfile, handleViewResidentDetail,
    handleSaveTags, handleUpdateRating, handleModalRate, handleIgnoreSimilarity, handleMergeSimilarity, handleSaveDiary
  } = residentActions
  // ── 批次1：让居民站到数据前面（纯展示派生，不写缓存、不改指标计算） ──
  /** 锚点 → 所在页。跨页跳转必须先切页，等一帧渲染完再滚，否则元素还没挂载、滚不到。 */
  const SECTION_PAGE: Record<string, TownPage> = {
    'tr-section-activity': 'plaza',
    'tr-section-workbench': 'plaza',
    'tr-section-help': 'help',
    'tr-section-community': 'community',
    'tr-section-map': 'community',
    'tr-section-aid': 'community',
    'tr-section-neighbor': 'community',
    'tr-section-overview': 'archive',
    'tr-section-footprint': 'archive',
    'tr-section-excellent': 'archive',
    'tr-section-chronicle': 'archive',
    'tr-section-festival': 'archive',
  }
  const scrollToTownSection = (id: string) => {
    const target = SECTION_PAGE[id]
    if (!target) return
    setPage(target)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }))
  }
  const openResidentFile = (b: HighlightBlock) => {
    setSelectedResident(b)
    setTempTags(b.tags || [])
    setResidentRating(b.userRating || null)
    openModal('residentDetail')
  }
  // S4：帮助页的两种动作 —— 点行进信纸详情、点按钮直接打开笔记照料
  const openDistressedResident = (r: DistressedResident) => {
    setSelectedResident(r.block)
    setTempTags(r.block.tags || [])
    setResidentRating(r.block.userRating || null)
    openModal('residentDetail')
  }
  const careDistressedResident = (r: DistressedResident) => {
    if (r.block.id) plugin.editBlock(r.block.id)
  }

  const createFirstBlock = () => {
    const commands = (app as any)?.commands
    if (commands?.executeCommandById) commands.executeCommandById('obsidian-highlight-blocks:highlight-blocks-add')
    else new Notice('请在任意笔记里选中一段文字，用「创建高亮块」命令添加')
  }
  const exportTownArchive = () => {
    const dataStr = JSON.stringify(cache, null, 2)
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr)
    const linkElement = document.createElement('a')
    linkElement.setAttribute('href', dataUri)
    linkElement.setAttribute('download', '小镇档案_' + new Date().toISOString().split('T')[0] + '.json')
    linkElement.click()
  }
  /** 2026-11-09 S1：原「往期日报」弹窗里的两个动作，搬到编年史标题栏（弹窗本身已删） */
  const exportSnapshots = () => {
    const dataStr = JSON.stringify(cache?.healthSnapshots || [], null, 2)
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr)
    const linkElement = document.createElement('a')
    linkElement.setAttribute('href', dataUri)
    linkElement.setAttribute('download', `日报_${new Date().toISOString().slice(0, 10)}.json`)
    linkElement.click()
  }
  const clearSnapshots = () => {
    if (!cache) return
    const newCache = { ...cache, healthSnapshots: [] }
    setCache(newCache)
    saveCache(newCache)
  }
  const openTownMenu = (anchorEl: HTMLElement) => {
    const helpCount = cache?.distressedResidents?.length || 0
    const unreadThanks = thankYouMessages.filter(m => !m.read).length
    const unreadTotal = unreadThanks + townMailItems.filter(m => m.unread).length
    openCardMenu([
      ...(helpCount > 0 ? [{ title: '🔄 重新体检', onClick: handleRecheck }] : []),
      { title: '📖 成长日记', onClick: () => openModal('growthDiary') },
      // 三个旧入口原样保留，只是都指向同一个信箱、打开时落在对应分栏
      { title: unreadTotal > 0 ? `📮 小镇信箱（${unreadTotal}）` : '📮 小镇信箱', onClick: () => openInbox('all') },
      { title: unreadThanks > 0 ? `💌 感谢反馈（${unreadThanks}）` : '💌 感谢反馈', onClick: () => openInbox('thanks') },
      { title: '📝 镇长日志', onClick: () => openInbox('log') },
      { title: '↩️ 撤销操作', onClick: undoLastOperation, disabled: operationHistory.length === 0 },
      { title: '📄 导出小镇档案', onClick: exportTownArchive },
      { title: '⚙️ 设置', onClick: () => openModal('settings') },
      { title: '🩺 体检报告', onClick: () => openModal('examReport') },
      { title: '🔬 影像科（相似块）', onClick: () => openModal('imageReport') },
      { title: '🔥 人气榜', onClick: () => { setExcellentInitialSort('ref'); openRoster('excellent') } },
    ], { anchorEl })
  }
  /** 2026-11-09 S1b：信箱统一读/跳转分发（原来是三个弹窗各写一套标记已读） */
  const handleInboxRead = (item: InboxItem) => {
    if (item.source === 'mail' && item.mailIndex != null) {
      const idx = item.mailIndex
      setTownMailItems(prev => prev.map((m, i) => (i === idx ? { ...m, unread: false } : m)))
    } else if (item.source === 'thanks' && item.thanksId) {
      const id = item.thanksId
      setThankYouMessages(prev => prev.map(m => (m.id === id ? { ...m, read: true } : m)))
    }
  }
  const handleInboxOpenTarget = (item: InboxItem) => {
    if (item.relatedBlockId) {
      const block = blocks.find(b => b.id === item.relatedBlockId)
      if (block) { closeModal(); handleViewResidentDetail(block) }
      return
    }
    if (item.relatedCommunity) {
      const community = (cache?.communities || []).find(c => c.name === item.relatedCommunity)
      if (community) { closeModal(); handleOpenCommunity(community) }
    }
  }
  const handleInboxMarkAllRead = () => {
    setTownMailItems(prev => prev.map(m => ({ ...m, unread: false })))
    setThankYouMessages(prev => prev.map(m => ({ ...m, read: true })))
  }
  const careList = useMemo(() => (cache?.distressedResidents || []).slice(0, 3).map(r => ({
    block: r.block,
    name: (r.block.title || (r.block.content || '').slice(0, 12) || '一位居民').trim(),
    why: r.message || (r.isCritical ? '需要重点关照' : '档案还差一点'),
  })), [cache])
  const statCards = useMemo(() => {
    if (!cache) return []
    const list = blocks || []
    const nameOf = (b?: HighlightBlock | null) => b ? (b.title || (b.content || '').slice(0, 12) || '一位居民') : ''
    const newest = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
    const latest = [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]
    const oldest = [...list].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0]
    const topRated = list.find((b: any) => b.userRating === 3)
    const biggest = [...(cache?.communities || [])].sort((a: any, b: any) => (b.population || 0) - (a.population || 0))[0]
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    const todayNew = list.filter(b => (b.createdAt || 0) >= todayStart.getTime()).length
    const departed = (cache?.communities || []).reduce((s: number, c: any) => s + (c.departedCount || 0), 0)
    const y = new Date(); y.setDate(y.getDate() - 1)
    const yKey = y.toISOString().split('T')[0]
    const yScore = (cache?.dailySnapshots || []).find((s: any) => s.date === yKey)?.healthScore
    const cards: Array<{ key: string; icon: string; num: string | number; label: string; story: string; who: string; onClick: () => void; numColor?: string }> = [
      { key: 'mood', icon: '💖', num: cache.overallHealth, label: '心情值', story: yScore !== undefined ? (cache.overallHealth >= yScore ? '比昨天好 ' + (cache.overallHealth - yScore) + ' 分' : '比昨天低 ' + (yScore - cache.overallHealth) + ' 分') : '镇上今天很平稳', who: latest ? '刚更新：' + nameOf(latest) : '', onClick: () => openModal('happinessDetail'), numColor: cache.overallHealth >= 80 ? rococoColors.ok : cache.overallHealth >= 60 ? rococoColors.warn : rococoColors.danger },
      { key: 'population', icon: '👥', num: cache.population, label: '人口', story: todayNew > 0 ? '今天新搬来 ' + todayNew + ' 位' : '小镇住了 ' + cache.population + ' 位居民', who: newest ? '新邻居：' + nameOf(newest) : '', onClick: () => scrollToTownSection('tr-section-community') },
      { key: 'community', icon: '🏘️', num: cache.communityCount, label: '社区', story: biggest ? '最热闹的是「' + biggest.name + '」' : '还没有社区', who: biggest ? biggest.population + ' 位邻居' : '', onClick: () => scrollToTownSection('tr-section-community') },
      { key: 'age', icon: '📅', num: cache.townAge + '天', label: '镇龄', story: '小镇开张 ' + cache.townAge + ' 天', who: oldest ? '最年长：' + nameOf(oldest) : '', onClick: () => scrollToTownSection('tr-section-chronicle') },
      { key: 'happiness', icon: '😊', num: calculateHappinessIndex(cache) + '%', label: '幸福指数', story: '评分与档案质量算出来的', who: topRated ? '三星居民：' + nameOf(topRated) : '还没人拿到三星', onClick: () => openModal('happinessDetail'), numColor: calculateHappinessIndex(cache) >= 80 ? rococoColors.ok : calculateHappinessIndex(cache) >= 60 ? rococoColors.warn : rococoColors.danger },
    ]
    if (departed > 0) cards.splice(3, 0, { key: 'departed', icon: '🚪', num: departed, label: '今日搬离', story: '有 ' + departed + ' 位搬去了别处', who: '', onClick: () => scrollToTownSection('tr-section-chronicle'), numColor: rococoColors.danger })
    return cards
  }, [cache, blocks])

  const todayHighlight = useMemo(() => {
    if (!cache) return ''
    if (cache.excellentCount >= 1 && cache.excellentCount < cache.population) {
      return `🎉 小镇诞生了第 ${cache.excellentCount} 位优质居民！`
    }
    if (cache.population >= 100) {
      return `🎈 小镇人口突破 ${cache.population} 人，越来越热闹了！`
    }
    if (cache.completeness >= 80) {
      return `📋 居民档案完整度达到 ${cache.completeness}%，继续保持！`
    }
    if (cache.population === 0) {
      return '🌱 欢迎来到知识小镇，开始创建你的第一个高亮块吧！'
    }
    // 今日新增居民数（createdAt 落在今天 0 点之后）
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayNew = (blocks || []).filter(b => {
      const t = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return t >= todayStart.getTime()
    }).length
    if (todayNew > 0) {
      return `👋 今天有 ${cache.population} 位居民在小镇生活，其中 ${todayNew} 位是新搬来的邻居！`
    }
    return `🏘️ 目前小镇共有 ${cache.population} 位居民，大家都在等你！`
  }, [cache, blocks])

  const recommendedTasks = useMemo(() => {
    if (!cache || !blocks) return []
    const tasks: Array<{
      priority: 'urgent' | 'important' | 'suggestion'
      icon: string
      title: string
      description: string
      count: number
      action: () => void
    }> = []

    const homelessCommunity = cache.communities.find(c => c.name === '无家可归的居民')
    // F5：温柔态下，紧急任务降级为「重要」，弱化压迫感（记忆森林逾期逻辑不在此范围）
    const tender = !!cache?.tenderMode

    if (cache.homelessCount > 0) {
      tasks.push({
        priority: tender ? 'important' : 'urgent',
        icon: '🏚️',
        title: '安置居民',
        description: tender
          ? `有${cache.homelessCount}位居民还没找到合适的社区，慢慢来，有空时帮他们安个家`
          : `为${cache.homelessCount}位无家可归居民分配社区`,
        count: cache.homelessCount,
        action: () => {
          if (homelessCommunity) {
            setSelectedCommunity(homelessCommunity)
            openModal('communityDetail')
          }
        }
      })
    }

    if (cache.agingCount > 0) {
      tasks.push({
        priority: 'important',
        icon: '👴',
        title: '更新档案',
        description: `更新${cache.agingCount}位老龄化居民（创建 ≥90 天）`,
        count: cache.agingCount,
        action: () => {
          setResidentFilter('老龄化')
          openRoster('help')
        }
      })
    }

    if (cache.unratedCount > 0) {
      tasks.push({
        priority: 'important',
        icon: '⭐',
        title: '居民评分',
        description: `为${cache.unratedCount}位居民评分，提升小镇管理质量`,
        count: cache.unratedCount,
        action: () => {
          setResidentFilter('未评分')
          openRoster('help')
        }
      })
    }

    const noTagBlocks = blocks.filter(b => !b.tags || b.tags.length === 0).length
    if (noTagBlocks > 0) {
      tasks.push({
        priority: 'suggestion',
        icon: '🏷️',
        title: '添加标签',
        description: `为${noTagBlocks}位居民添加兴趣标签`,
        count: noTagBlocks,
        action: () => {
          setResidentFilter('全部')
          openRoster('help')
        }
      })
    }

    const incompleteBlocks = blocks.filter(b => {
      const completeness = calculateCompletenessScore(b)
      return completeness.score < 80
    }).length
    if (incompleteBlocks > 0) {
      tasks.push({
        priority: 'suggestion',
        icon: '📋',
        title: '完善档案',
        description: `完善${incompleteBlocks}位居民的档案信息`,
        count: incompleteBlocks,
        action: () => {
          setResidentFilter('全部')
          openRoster('help')
        }
      })
    }

    return tasks.slice(0, 3)
  }, [cache, blocks])

  const weatherEmoji = cache ? (cache.weatherEmoji || { sunny: '☀️', cloudy: '⛅', rainy: '🌧️', snowy: '❄️' }[cache.weather]) : '☀️'
  const weatherDesc = cache ? (cache.weatherName || { sunny: '晴朗', cloudy: '多云', rainy: '下雨', snowy: '下雪' }[cache.weather]) : '晴朗'

  // F5：温柔态文案（仅小镇视图；不影响记忆森林逾期/冻土预警）
  const TENDER_SIGNATURE = '慢慢来，每一个高亮块都是你认真生活过的证明'
  const TENDER_GREETING = `嗨，今天也辛苦啦。${weatherEmoji} ${weatherDesc}，不着急，小镇会一直陪着你`
  const signature = cache?.tenderMode ? TENDER_SIGNATURE : (cache?.signature || '每一个高亮块都是知识的闪光点')
  const greeting = cache?.tenderMode ? TENDER_GREETING : (cache?.greeting || `你好！今天是 ${new Date().toLocaleDateString('zh-CN', { weekday: 'long' })}，${weatherEmoji} ${weatherDesc}`)
  const weatherDescription = cache?.weatherDescription || `${weatherEmoji} 今天小镇天气${weatherDesc}`
  const weatherType = (cache?.weather || 'sunny') as TownWeatherType
  const weatherTip =
    weatherDesc === '晴朗'
      ? '晴朗 = 小镇心情值高，居民活力满满，适合办欢迎会、表彰优秀居民'
      : weatherDesc.includes('雨')
        ? (cache?.tenderMode
            ? '雨天 = 小镇今天有些闷，没关系，慢慢来，你已经做得很好了'
            : '雨天 = 小镇心情值偏低，居民活跃度下降，建议多关注待助居民')
        : '今日小镇心情值平稳，一切如常，适合静心整理档案'

  const summaryItems = useMemo(() => {
    if (!cache) return []
    const items: Array<{ icon: string; text: string; color?: string }> = []
    
    if (cache.excellentCount > 0) {
      items.push({ icon: '⭐', text: `${cache.excellentCount} 位 3 星居民`, color: '#ca8a04' })
    }
    
    const residentsNeedingHelp = (cache.agingCount || 0) + (cache.fatCount || 0) + (cache.homelessCount || 0)
    // F5：温柔态下隐藏「需要帮助」红色角标，缓解压迫感（记忆森林逾期项不受影响）
    if (residentsNeedingHelp > 0 && !cache.tenderMode) {
      items.push({ icon: '🤝', text: `${residentsNeedingHelp} 位居民需要帮助`, color: '#dc2626' })
    }
    
    const totalBlocks = cache.population || 0
    items.push({ icon: '📚', text: `${totalBlocks} 个知识点总计` })
    
    const daysSinceVisit = cache.daysSinceVisit || 0
    if (daysSinceVisit > 0) {
      items.push({ icon: '💛', text: `${daysSinceVisit} 天没来看望大家了`, color: '#f59e0b' })
    }
    
    return items
  }, [cache])

  const townMessages = useMemo(() => {
    if (!cache) return []
    const messages: Array<{ icon: string; from: string; content: string }> = []
    
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayBlocks = blocks.filter(b => new Date(b.createdAt).getTime() >= todayStart.getTime())
    
    // === 1. 今日新生儿（按社区分组）===
    const newbornMessages: string[] = []
    if (todayBlocks.length > 0) {
      const communityNewborns = new Map<string, number>()
      todayBlocks.forEach(block => {
        const community = block.theme || '未分配社区'
        communityNewborns.set(community, (communityNewborns.get(community) || 0) + 1)
      })
      
      const sortedCommunities = Array.from(communityNewborns.entries()).sort((a, b) => b[1] - a[1])
      sortedCommunities.forEach(([community, count]) => {
        if (count === 1) {
          newbornMessages.push(`"${community}"社区迎来1位新生儿`)
        } else {
          newbornMessages.push(`"${community}"社区迎来${count}位新生儿`)
        }
      })
      
      // 总数已在顶部"今日亮点"呈现，此处只播社区分布，避免重复
      messages.push({ 
        icon: '🍼', 
        from: '新生儿报到', 
        content: `${newbornMessages.join('，')}。` 
      })
    }
    
    // === 2. 用户今日操作 ===
    const userActions: string[] = []
    
    const todayEditedBlocks = blocks.filter(b => {
      if (!b.lastModifiedAt) return false
      return new Date(b.lastModifiedAt).getTime() >= todayStart.getTime() && 
             b.lastModifiedAt !== b.createdAt
    })
    if (todayEditedBlocks.length > 0) {
      userActions.push(`编辑了${todayEditedBlocks.length}个高亮块`)
    }
    
    const todayRatedBlocks = blocks.filter(b => {
      if (!b.userRating) return false
      if (!b.createdAt) return false
      const createdDate = new Date(b.createdAt).getTime()
      return createdDate >= todayStart.getTime() || 
             (b.lastModifiedAt && new Date(b.lastModifiedAt).getTime() >= todayStart.getTime())
    })
    if (todayRatedBlocks.length > 0) {
      const threeStarCount = todayRatedBlocks.filter(b => b.userRating === 3).length
      if (threeStarCount > 0) {
        userActions.push(`评价了${todayRatedBlocks.length}个高亮块（含${threeStarCount}个3星好评）`)
      } else {
        userActions.push(`评价了${todayRatedBlocks.length}个高亮块`)
      }
    }
    
    const todayTaggedBlocks = blocks.filter(b => {
      if (!b.tags || b.tags.length === 0) return false
      if (!b.createdAt) return false
      const createdDate = new Date(b.createdAt).getTime()
      return createdDate >= todayStart.getTime() || 
             (b.lastModifiedAt && new Date(b.lastModifiedAt).getTime() >= todayStart.getTime())
    })
    if (todayTaggedBlocks.length > 0) {
      userActions.push(`给${todayTaggedBlocks.length}个块添加了标签`)
    }
    
    if (userActions.length > 0) {
      messages.push({ 
        icon: '👤', 
        from: '我的今日操作', 
        content: userActions.join('，') + '。' 
      })
    }
    
    // === 3. 小镇今日动态 ===
    const news = getTownNews(cache)
    if (news.length > 0) {
      const importantNews = news.find(n => n.includes('🎉') || n.includes('突破') || n.includes('首位')) || news[0]
      messages.push({ icon: '📰', from: '小镇动态', content: importantNews })
    }
    
    // === 4. 数据驱动的居民心声（⑥ 按今日行为择优）===
    type VoiceCand = { from: string; content: string; priority: number }
    const residentVoices: VoiceCand[] = []

    const recentlyCreated = blocks.filter(b => {
      if (!b.createdAt) return false
      // 统一"今天 0 点起"口径，与"我的今日操作"一致，避免昨晚建的块自称"刚搬来"
      return new Date(b.createdAt).getTime() >= todayStart.getTime()
    })
    if (recentlyCreated.length > 0) {
      const newBlock = recentlyCreated[daySeedRandom(getTodaySeed() + '_voice_new', recentlyCreated.length)]
      residentVoices.push({
        from: newBlock.title || '新居民',
        content: NEW_RESIDENT_VOICES[daySeedRandom(getTodaySeed() + '_new_voice', NEW_RESIDENT_VOICES.length)]
          .replace('{name}', newBlock.title ? '「' + newBlock.title + '」' : '居民'),
        priority: 3 // 今日新建 → 最高优先
      })
    }

    const recentlyUpdated = blocks.filter(b => {
      if (!b.lastModifiedAt) return false
      // 统一"今天 0 点起"口径
      return new Date(b.lastModifiedAt).getTime() >= todayStart.getTime() && b.lastModifiedAt !== b.createdAt
    })
    if (recentlyUpdated.length > 0) {
      const updatedBlock = recentlyUpdated[daySeedRandom(getTodaySeed() + '_voice_updated', recentlyUpdated.length)]
      residentVoices.push({
        from: updatedBlock.title || '刚更新的居民',
        content: UPDATED_VOICES[daySeedRandom(getTodaySeed() + '_updated_voice', UPDATED_VOICES.length)],
        priority: 2 // 今日有更新动作
      })
    }

    const excellentBlocks = blocks.filter(b => b.userRating === 3)
    if (excellentBlocks.length > 0) {
      const excellentBlock = excellentBlocks[daySeedRandom(getTodaySeed() + '_voice_excellent', excellentBlocks.length)]
      residentVoices.push({
        from: excellentBlock.title || '优质居民',
        content: EXCELLENT_VOICES[daySeedRandom(getTodaySeed() + '_excellent_voice', EXCELLENT_VOICES.length)],
        priority: 2 // 有 3 星好评内容（用户的正面动作）
      })
    }

    const healthyBlocks = blocks.filter(b => {
      // 传入真实引用数，避免与卡片展示的引用奖励(+10/+20)不一致（先前写死 0）
      const realRefCount = b.id ? (referenceCounts.get(b.id) || 0) : 0
      const metrics = calculateHealthMetrics(b, realRefCount)
      return metrics.healthScore >= 85
    })
    if (healthyBlocks.length > 0) {
      const healthyBlock = healthyBlocks[daySeedRandom(getTodaySeed() + '_voice_healthy', healthyBlocks.length)]
      residentVoices.push({
        from: healthyBlock.title || '快乐居民',
        content: HEALTHY_VOICES[daySeedRandom(getTodaySeed() + '_healthy_voice', HEALTHY_VOICES.length)],
        priority: 1 // 常规健康，无特别今日行为时的兜底
      })
    }

    if (residentVoices.length > 0) {
      // ⑥ 取最高优先级；同级按当日种子取一条，既呼应今日行为又保持每日新鲜
      const maxPriority = Math.max(...residentVoices.map(v => v.priority))
      const topChoices = residentVoices.filter(v => v.priority === maxPriority)
      const chosen = topChoices[daySeedRandom(getTodaySeed() + '_voice_pick', topChoices.length)]
      messages.push({ icon: '💬', from: chosen.from, content: chosen.content })
    }
    
    // === 5. 荣誉墙和邮件 ===
    // ④ 荣誉墙：按「当日种子」轮换，避免每天都是同一句
    if (cache.honorWall.length > 0) {
      const honorIdx = daySeedRandom(getTodaySeed() + '_honor', cache.honorWall.length)
      const honor = cache.honorWall[honorIdx]
      messages.push({ icon: '🏆', from: honor.title, content: honor.description })
    }

    // ④ 邮件：仅在有「未读」邮件时展示，并按当日种子轮换其中一封，避免每天雷同
    const unreadMails = townMailItems.filter(m => m.unread)
    if (unreadMails.length > 0) {
      const mailIdx = daySeedRandom(getTodaySeed() + '_mail', unreadMails.length)
      const mail = unreadMails[mailIdx]
      messages.push({ icon: '💌', from: mail.from, content: mail.subject })
    }
    
    // ⑤ 空状态兜底：今天无任何动态时给一句温馨提示
    if (messages.length === 0) {
      messages.push({
        icon: '🌙',
        from: '小镇管家',
        content: '今天小镇很安静，去给某位居民浇浇水、或记下一个新想法吧～'
      })
    }
    
    return messages.slice(0, 6)
  }, [cache, blocks, townMailItems])

const [menuOpen, setMenuOpen] = useState(false)
  const getHealthLabel = getHealthLabelGlobal

  if (!cache) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔍</div>
          <p style={{ color: 'var(--text-muted)' }}>正在加载心情数据...</p>
        </div>
      </div>
    )
  }

  return (
    <>
    <style>{`
      @keyframes hbFadeInUp {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes hbFadeSlideRight {
        from { opacity: 0; transform: translateX(-16px); }
        to { opacity: 1; transform: translateX(0); }
      }
      @keyframes envelopeOpen {
        0% { opacity: 0; transform: scale(0.9) translateY(-20px); clip-path: inset(0 0 100% 0); }
        40% { opacity: 1; transform: scale(1.02) translateY(-5px); clip-path: inset(0 0 30% 0); }
        70% { transform: scale(0.99) translateY(2px); clip-path: inset(0 0 5% 0); }
        100% { transform: scale(1) translateY(0); clip-path: inset(0 0 0 0); }
      }
      @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      .hb-health-center { --hb-h1: 20px; --hb-h2: 16px; --hb-h3: 14px; --hb-body: 14px; --hb-caption: 12px; --hb-small: 11px; --hb-line: 1.5; }
      .hb-health-center .hb-title { font-size: var(--hb-h1); font-weight: 600; line-height: 1.4; }
      .hb-health-center .hb-section { font-size: var(--hb-h2); font-weight: 600; margin-bottom: 12px; }
      .hb-health-center .hb-stat-num { font-size: 24px; font-weight: 700; line-height: 1.2; }
      .hb-health-center .hb-stat-label { font-size: var(--hb-caption); color: var(--text-muted); }
      .hb-health-center .hb-body { font-size: var(--hb-body); line-height: var(--hb-line); }
      .hb-health-center .hb-caption { font-size: var(--hb-caption); color: var(--text-muted); }
      .hb-health-center .hb-small { font-size: var(--hb-small); color: var(--text-faint); }
      .hb-health-center .hb-topbar{position:sticky;top:0;z-index:6;background:var(--background-primary);display:flex;align-items:center;gap:8px;margin:0 -20px;padding:8px 20px;border-bottom:1px solid var(--background-modifier-border)}
      .hb-health-center .hb-topbar-chips{display:flex;flex-wrap:wrap;gap:6px;flex:1;overflow-x:auto;scrollbar-width:none}
      .hb-health-center .hb-topbar-chips::-webkit-scrollbar{display:none}
      .hb-health-center .hb-topbar-chip{font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);cursor:pointer;white-space:nowrap}
      .hb-health-center .hb-topbar-chip:hover{background:var(--background-modifier-hover)}
      .hb-health-center .hb-topbar-chip.is-active{background:var(--hb-rococo-matte-gold);color:#2b1f16;border-color:var(--hb-rococo-matte-gold);font-weight:600}
      .hb-health-center .hb-menu-btn{display:none;font-size:16px;padding:4px 10px;border-radius:8px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);cursor:pointer}
      .hb-health-center .hb-jump-dropdown{position:absolute;top:100%;left:0;right:0;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-top:none;display:flex;flex-direction:column;padding:6px;gap:4px;max-height:60vh;overflow-y:auto;box-shadow:0 8px 24px rgba(0,0,0,.15);z-index:7}
      .hb-health-center .hb-jump-dropdown .hb-topbar-chip{white-space:normal;text-align:left}
      .hb-jump-anchor{height:0;scroll-margin-top:56px}
      @media (max-width:768px){
        /* 2026-11-09 修复：视图可能被放进窄 pane（窗口窄但不是移动端 App），
           以前这里 display:none 会把五个页面切换器整个藏掉、只剩 ☰，
           表现就是「只有首页、切不动」。改成不换行横向滚动，让切换器永远可见。 */
        .hb-health-center .hb-topbar-chips{display:flex;flex-wrap:nowrap;overflow-x:auto}
        .hb-health-center .hb-topbar-chip{flex:0 0 auto;min-height:34px;font-size:11px;padding:6px 10px}
        .hb-health-center .hb-menu-btn{display:flex}
      }

    `}</style>
    <div ref={pageScrollRef} className="hb-health-center hb-rococo-page" style={{
      flex: 1,
      minHeight: 0,
      overflowY: 'auto',
      overflowX: 'hidden',
      WebkitOverflowScrolling: 'touch',
      padding: '0 20px 20px',
      color: rococoColors.plum
    }}>
      <div style={{ maxWidth: '900px', margin: '0 auto' }}>
        <TownTopBar
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          onOpenMayorSearch={() => openModal('mayorSearch')}
          page={page}
          onChangePage={changePage}
          helpCount={cache?.distressedResidents?.length || 0}
          onJumpSection={scrollToTownSection}
        />
        {page === 'plaza' && <TownHeader 
  signature={signature} 
  weatherEmoji={weatherEmoji} 
  weatherDesc={weatherDesc} 
  textMuted={colors.textMuted}
  greeting={greeting}
  weatherDescription={weatherDescription}
  todayHighlight={todayHighlight}
  summaryItems={summaryItems}
  townMessages={townMessages}
  onViewAllMessages={() => openInbox('all')}
  seasonEmoji={seasonData.seasonEmoji}
  seasonName={seasonData.seasonName}
  seasonDescription={seasonData.seasonDescription}
  recommendedTasks={recommendedTasks}
        />}

        {/* 2026-11-09 修复：非广场页给页头。以前每页顶部都是同一张问候大卡，
            切完一眼看过去还是首页，会被误判成「切换没生效」。 */}
        {page !== 'plaza' && (() => {
          const meta = TOWN_PAGES.find(p => p.id === page)
          if (!meta) return null
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 16px', padding: '4px 2px' }}>
              <span style={{ fontSize: 24 }}>{meta.icon}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>{meta.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{meta.desc}</div>
              </div>
            </div>
          )
        })()}

        {page === 'plaza' && (<>
        <div id="tr-section-activity" className="hb-jump-anchor" />
        <ActivityStream 
  onCreateBlock={createFirstBlock}
  blocks={blocks}
  onViewResident={handleViewResidentDetail}
  onViewCommunity={(name) => {
    const community = cache?.communities?.find(c => c.name === name)
    if (community) handleOpenCommunity(community)
  }}
  textMuted={colors.textMuted}
/>

        {healthSettings.showWeatherCard && (
        <TownWeatherSection
  weather={weatherType}
  weatherEmoji={weatherEmoji}
  weatherDesc={weatherDesc}
  weatherTip={weatherTip}
  temperature={cache?.temperature || 22}
  temperatureDesc={cache?.temperatureDesc || '体感正常'}
  windDesc={cache?.windDesc || '微风'}
  windLevel={cache?.windLevel || 0}
  forecast={weatherForecast}
  onOpen={() => openModal('weatherDetail')}
  onViewExcellent={() => { setExcellentInitialSort('overall'); openRoster('excellent') }}
  onViewHelp={() => { setResidentFilter('无家可归'); openRoster('help') }}
        />)}
        </>)}

        {page === 'community' && (<>
        <div id="tr-section-community" className="hb-jump-anchor" />
        <CommunityOverviewPanel
          communities={cache.communities}
          showAllCommunities={showAllCommunities}
          onToggleAllCommunities={() => setShowAllCommunities(!showAllCommunities)}
          communitySort={communitySort}
          onCommunitySort={setCommunitySort}
          residentSquareFilter={residentSquareFilter}
          onResidentSquareFilter={setResidentSquareFilter}
          residentSquareSearch={residentSquareSearch}
          onResidentSquareSearch={setResidentSquareSearch}
          onSelectCommunity={setSelectedCommunity}
          onShowCommunityDetail={() => openModal('communityDetail')}
          onOpenCommunity={handleOpenCommunity}
          onViewResidentProfile={handleViewResidentProfile}
          isMobile={isMobile}
          getMetrics={getMetrics}
        />

        {/* 📁 社区档案（2026-11-10）：常驻在社区页，可切换回看任一社区，不导出、不落盘 */}
        <CommunityArchivePanel
          key={'arc-' + nsVersion}
          communities={cache.communities}
          onOpenResident={handleViewResidentProfile}
        />

        {/* HZ-26：需要帮助的居民仍在原位置（内容较长，上提会挤掉总览），
            但首屏给一条带数量的快捷入口，点一下直接跳过去。 */}
        {isMobile && cache.distressedResidents.length > 0 && (
          <button
            className="hb-rococo-panel"
            style={{ width: '100%', textAlign: 'left', marginBottom: '16px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px' }}
            onClick={() => document.getElementById('tr-section-help')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <span style={{ fontSize: '15px' }}>🤝</span>
            <span style={{ flex: 1 }}>需要帮助的居民 <strong>{cache.distressedResidents.length}</strong> 位</span>
            <span style={{ color: 'var(--text-muted)' }}>去看看 →</span>
          </button>
        )}
        </>)}

        {page === 'help' && (<>
        {/* 锚点：工作台「去看看需要帮助的 N 位」与首屏快捷入口的跨页落点 */}
        <div id="tr-section-help" className="hb-jump-anchor" />
        <HelpQueuePanel
          residents={cache.distressedResidents}
          maxDisplay={healthSettings.maxDistressedDisplay}
          isNarrow={isMobile || Platform.isMobile}
          onOpenResident={openDistressedResident}
          onCare={careDistressedResident}
          onOpenRoster={(label) => { setResidentFilter(label); openRoster('help') }}
        />
        </>)}


        {page === 'archive' && (<>
        {/* 📊 小镇总览（合并速览和详情） */}
        <div id="tr-section-overview" className="hb-jump-anchor" />
        <div style={{ marginBottom: '20px' }}>
          <div 
            onClick={() => setShowTownDetail(!showTownDetail)}
            style={{ 
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              cursor: 'pointer', padding: '4px 0', marginBottom: '12px'
            }}
          >
            <h3 className="hb-rococo-section-title">
              📊 小镇总览
            </h3>
                <span style={{ fontSize: '12px', color: rococoColors.info, transition: 'transform 0.2s' }}>
                {showTownDetail ? '▲ 收起镇务数据' : '⋯ 镇务数据 · 分布明细 ▼'}
            </span>
          </div>
          
          <div className="hb-rococo-panel" style={{ position: 'relative', padding: (isMobile || Platform.isMobile) ? '12px' : '16px', overflow: 'visible' }}>
            <div style={{ position: 'absolute', top: '-8px', left: '16px', fontSize: '20px', opacity: 0.6 }}>🌸</div>
            <div style={{ position: 'absolute', top: '-5px', right: '20px', fontSize: '18px', opacity: 0.6 }}>🌿</div>
            
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {statCards.map(card => (
                <div
                  key={card.key}
                  className='hb-rococo-stat-card'
                  role='button'
                  tabIndex={0}
                  aria-label={card.label + '，' + card.story}
                  onClick={card.onClick}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.onClick() } }}
                  style={{ cursor: 'pointer', flex: '1 1 132px', minWidth: '132px' }}
                >
                  <span className='hb-rococo-stat-icon'>{card.icon}</span>
                  <div className='hb-rococo-stat-num' style={card.numColor ? { color: card.numColor } : undefined}>{card.num}</div>
                  <div className='hb-rococo-stat-label'>{card.label}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>{card.story}</div>
                  {card.who && <div style={{ fontSize: '10px', color: 'var(--text-accent)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={card.who}>{card.who}</div>}
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>去看看 →</div>
                </div>
              ))}
            </div>

            {/* 展开详情 */}
            {showTownDetail && (
              <div style={{ fontSize: '13px', color: rococoColors.info, marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--hb-rococo-border)' }}>
                {(() => {
                  const ageNewborn = blocks.filter(b => Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY) < 7).length
                  const ageYoung = blocks.filter(b => { const a = Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY); return a >= 7 && a < 30 }).length
                  const ageYouth = blocks.filter(b => { const a = Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY); return a >= 30 && a < 90 }).length
                  const ageMiddle = blocks.filter(b => { const a = Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY); return a >= 90 && a < 365 }).length
                  const ageOld = blocks.filter(b => Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY) >= 365).length
                  const obThin = blocks.filter(b => countCharacters(b.content || '') < 20).length
                  const obLean = blocks.filter(b => { const w = countCharacters(b.content || ''); return w >= 20 && w < 50 }).length
                  const obFitLean = blocks.filter(b => { const w = countCharacters(b.content || ''); return w >= 50 && w < 100 }).length
                  const obFit = blocks.filter(b => { const w = countCharacters(b.content || ''); return w >= 100 && w < 200 }).length
                  const obFitFat = blocks.filter(b => { const w = countCharacters(b.content || ''); return w >= 200 && w < 300 }).length
                  const obChubby = blocks.filter(b => { const w = countCharacters(b.content || ''); return w >= 300 && w < 500 }).length
                  const obFat = blocks.filter(b => countCharacters(b.content || '') >= 500).length
                  const upActive = blocks.filter(b => (b.updateCount || 0) >= 10).length
                  const upNormal = blocks.filter(b => { const u = b.updateCount || 0; return u >= 5 && u < 10 }).length
                  const upLess = blocks.filter(b => { const u = b.updateCount || 0; return u >= 1 && u < 5 }).length
                  const upNever = blocks.filter(b => (b.updateCount || 0) === 0).length
                  const r3 = blocks.filter(b => b.userRating === 3).length
                  const r2 = blocks.filter(b => b.userRating === 2).length
                  const r1 = blocks.filter(b => b.userRating === 1).length
                  const r0 = blocks.filter(b => b.userRating === null || b.userRating === undefined).length
                  const ref3 = blocks.filter(b => (b.referenceCount || 0) >= 3 && (b.referenceCount || 0) < 10).length
                  const ref10 = blocks.filter(b => (b.referenceCount || 0) >= 10).length
                  
                  const total = blocks.length || 1
                  const avgAge = blocks.reduce((sum, b) => sum + Math.floor((Date.now() - (b.createdAt || Date.now())) / TIME.MS_PER_DAY), 0) / total
                  const avgWords = blocks.reduce((sum, b) => sum + countCharacters(b.content || ''), 0) / total
                  const avgUpdates = blocks.reduce((sum, b) => sum + (b.updateCount || 0), 0) / total
                  const ratedBlocks = blocks.filter(b => (b as any).userRating != null)
                  const avgRating = ratedBlocks.length > 0 ? ratedBlocks.reduce((sum, b) => sum + ((b as any).userRating || 0), 0) / ratedBlocks.length : 0
                  const avgRef = blocks.reduce((sum, b) => sum + (b.referenceCount || 0), 0) / total
                  
                  return <>
                    <div style={{ marginBottom: '12px', padding: '8px 12px', background: 'var(--hb-rococo-info-bg)', borderRadius: '8px', fontSize: '12px', color: rococoColors.info, lineHeight: '1.8' }}>
                      <strong>📈 小镇平均数：</strong>
                      平均年龄 {avgAge.toFixed(0)}天 · 平均字数 {avgWords.toFixed(0)}字 · 平均更新 {avgUpdates.toFixed(1)}次 · 平均评分 {avgRating.toFixed(1)}分 · 平均引用 {avgRef.toFixed(1)}次
                    </div>
                    <div style={{ marginBottom: '8px' }}>年龄：新生儿{ageNewborn} · 幼年{ageYoung} · 青年{ageYouth} · 中年{ageMiddle} · 老年{ageOld}</div>
                    <div style={{ marginBottom: '8px' }}>字数：过短{obThin} · 偏短{obLean} · 匀称偏短{obFitLean} · 匀称{obFit} · 匀称偏长{obFitFat} · 微长{obChubby} · 偏长{obFat}</div>
                    <div style={{ marginBottom: '8px' }}>更新：活跃{upActive} · 一般{upNormal} · 较少{upLess} · 从未{upNever}</div>
                    <div style={{ marginBottom: '8px' }}>评分：3分{r3}人 · 2分{r2}人 · 1分{r1}人 · 未评分{r0}人</div>
                    <div style={{ marginBottom: '4px' }}>引用：被引用≥3次: {ref3}人 · ≥10次: {ref10}人</div>
                  </>
                })()}
              </div>
            )}
          </div>
        </div>

        {/* 🏛️ 小镇档案（2026-11-10）：常驻在档案页，可回看 3/6/12 月与编年史，不导出、不落盘 */}
        <TownArchivePanel
          blocks={blocks}
          cache={cache}
          deletedBlocks={deletedBlocks}
        />

        <TownDataPanel
          blocks={blocks}
          cache={cache}
          onOpenRoster={(label) => { setResidentFilter(label); openRoster('help') }}
          onShowRatingStats={() => openModal('ratingStats')}
        />

        {/* 小镇足迹 */}
        <div id="tr-section-footprint" className="hb-jump-anchor" />
        <div style={{ marginBottom: '20px' }}>
          <h3 className="hb-rococo-section-title">
            📜 小镇足迹
          </h3>
          <div className="hb-rococo-panel" style={{ position: 'relative', overflow: 'hidden', padding: (isMobile || Platform.isMobile) ? '12px' : '16px' }}>
            <div style={{ 
              border: '1px dashed var(--hb-rococo-border, #c9a86c)', 
              margin: '4px', 
              borderRadius: '10px',
              padding: '8px'
            }}>
              <div style={{ position: 'relative', paddingLeft: '22px', maxHeight: '260px', overflowY: 'auto' }}>
                {/* 金链/珠串竖线（珍珠串联，替代纯虚线） */}
                <div style={{ position: 'absolute', left: '9px', top: '12px', bottom: '12px', width: '2px', background: 'linear-gradient(180deg, var(--hb-rococo-matte-gold) 0%, #e8d5b5 50%, var(--hb-rococo-matte-gold) 100%)', borderRadius: '1px' }}></div>
                {cache.honorWall.slice(0, 8).map((item, index) => {
                  const eventIcon = item.title.includes('建镇') ? '🏡'
                    : item.title.includes('人口') ? '🏘️'
                    : item.title.includes('社区') ? '🌆'
                    : item.title.includes('优质') ? '👑'
                    : item.title.includes('标签') ? '🏷️'
                    : item.title.includes('评级') ? '⭐'
                    : item.title.includes('搬家') ? '📦'
                    : item.title.includes('长寿') ? '🎂'
                    : item.title.includes('丰满') ? '📚'
                    : '✒️'
                  const eventColor = item.title.includes('建镇') ? '#16a34a'
                    : item.title.includes('人口') ? '#3b82f6'
                    : item.title.includes('社区') ? '#0d9488'
                    : item.title.includes('优质') ? '#ca8a04'
                    : item.title.includes('标签') ? '#7c3aed'
                    : item.title.includes('评级') ? '#f59e0b'
                    : item.title.includes('搬家') ? '#ea580c'
                    : item.title.includes('长寿') ? '#a16207'
                    : item.title.includes('丰满') ? '#8b5e34'
                    : '#8b7355'
                  const isMilestone = item.title.includes('人口') || item.title.includes('优质') || item.title.includes('建镇')
                  return (
                    <div 
                      key={index}
                      onClick={() => { setSelectedEvent(item); openModal('eventDetail') }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        padding: '8px 10px', borderRadius: '6px',
                        cursor: 'pointer', transition: 'all 0.15s',
                        background: 'var(--hb-paper-bg, #f5efe8)',
                        marginBottom: '4px',
                        position: 'relative'
                      }}
                      className="hb-eco-footprint-row"
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'rgba(139, 115, 85, 0.15)' }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--hb-paper-bg, #f5efe8)' }}
                    >
                      {/* 宝石圆点（按事件类型不同宝石色，带高光） */}
                      <div style={{ 
                        position: 'absolute', 
                        left: '-19px', 
                        width: '14px', 
                        height: '14px', 
                        borderRadius: '50%', 
                        background: `radial-gradient(circle at 32% 30%, #fff 0%, ${eventColor} 60%, ${eventColor}aa 100%)`,
                        border: '2px solid var(--hb-paper-bg, #f5efe8)',
                        boxShadow: `0 1px 3px ${eventColor}40`,
                        flexShrink: 0
                      }}></div>
                      {/* 里程碑花环高亮（人口/优质等精华事件） */}
                      {isMilestone && <RococoWreath size={22} style={{ position: 'absolute', left: '-28px', top: '-5px' }} />}
                      <span style={{ fontSize: '14px', width: '24px', textAlign: 'center', flexShrink: 0 }}>{eventIcon}</span>
                      <span style={{ fontSize: '11px', color: eventColor, width: '80px', flexShrink: 0, fontFamily: 'serif', fontWeight: 600 }}>{item.date}</span>
                      <span style={{ fontSize: '13px', fontWeight: 500, color: '#5c4033' }}>{item.title}</span>
                      <span className="hb-eco-footprint-desc" style={{ fontSize: '12px', color: '#9b7b5c', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: 'italic' }}>{item.description}</span>
                    </div>
                  )
                })}
                {cache.honorWall.length === 0 && (
                  <div style={{ color: 'var(--hb-rococo-info)', fontSize: '13px', textAlign: 'center', padding: '20px 8px', fontStyle: 'italic' }}>
                    🌱 小镇还很年轻，继续书写它的故事，足迹会在这里慢慢被点亮。
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 🏆 优秀居民榜（心情值>80 或 三星评级都算优秀） */}
        <div id="tr-section-excellent" className="hb-jump-anchor" />
        <div className="hb-rococo-panel" style={{ marginBottom: '20px', overflow: 'visible' }}>
          <div style={{ 
            backgroundImage: 'var(--hb-rococo-glow), var(--hb-rococo-paper-grad)',
            backgroundSize: 'cover',
            border: '2px solid var(--hb-rococo-matte-gold)',
            borderRadius: '16px',
            padding: (isMobile || Platform.isMobile) ? '12px' : '16px',
            boxShadow: '0 8px 24px rgba(139,115,85,0.16), inset 0 1px 0 var(--hb-rococo-hl)',
            position: 'relative',
            overflow: 'hidden'
          }}>
            <div style={{ position: 'absolute', top: '-8px', left: '-8px', fontSize: '24px', opacity: 0.5 }}>⭐</div>
            <div style={{ position: 'absolute', top: '-8px', right: '-8px', fontSize: '24px', opacity: 0.5 }}>⭐</div>
            <div style={{ position: 'absolute', bottom: '-8px', left: '-8px', fontSize: '24px', opacity: 0.5 }}>⭐</div>
            <div style={{ position: 'absolute', bottom: '-8px', right: '-8px', fontSize: '24px', opacity: 0.5 }}>⭐</div>
            <div style={{ position: 'absolute', top: '-12px', left: '50%', transform: 'translateX(-50%)', fontSize: '32px' }}>👑</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', marginTop: '8px' }}>
              <h3 className="hb-rococo-section-title">
                🏆 优秀居民榜
              </h3>
              <span style={{ fontSize: '12px', color: 'var(--hb-rococo-info)', fontWeight: 400 }}>（共{cache.excellentCount}人）</span>
              <button
                onClick={(e) => { e.stopPropagation(); setExcellentInitialSort('overall'); openRoster('excellent') }}
                style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: '11px', background: 'var(--hb-rococo-matte-gold)', border: '1px solid var(--hb-rococo-ok)', borderRadius: '6px', color: '#2b1f16', cursor: 'pointer', boxShadow: '0 2px 4px rgba(139,115,85,0.3)' }}
              >📋 查看全部</button>
            </div>
            <div className="hb-resident-stack">
              {(() => {
                const ranked = blocks
                  .map(b => ({ block: b, refCount: b.id ? (referenceCounts.get(b.id) || 0) : 0, metrics: getMetrics(b) }))
                  .filter(item => isExcellentResident(item.block, item.metrics))
                  .sort((a, b) => b.metrics.healthScore - a.metrics.healthScore)
                  .slice(0, 3)
                return ranked.map(({ block, refCount, metrics }, index) => (
                  <ResidentCard
                    key={block.id || index}
                    resident={{ block, metrics, message: getResidentMessage(block, metrics), hasDefect: hasCompletenessDefect(block) }}
                    variant="excellent"
                    rank={index}
                    refCount={refCount}
                    onVisit={() => { setSelectedResident(block); openModal('residentDetail') }}
                    onOpenProfile={() => { setSelectedResident(block); openModal('residentDetail') }}
                  />
                ))
              })()}
              {blocks.length === 0 && <div style={{ color: 'var(--hb-rococo-info)', fontSize: '13px', textAlign: 'center', padding: '16px' }}>暂无居民数据</div>}
            </div>
          </div>
        </div>
        </>)}

        {page === 'community' && (<>
        {/* 🗺️ 小镇居民视图（洛可可焕新）：版图 / 群像 / 互助 / 关系网 */}
        {/* ===== 地图区（wrapper） ===== */}
        <PlazaMapPanel
          communities={cache.communities}
          blocks={blocks}
          referenceCounts={referenceCounts}
          onOpenCommunity={handleOpenCommunity}
          onViewResident={handleViewResidentDetail}
        />
        {/* ===== 社区关系网络区（wrapper） ===== */}
        <CommunityRelationsPanel
          blocks={blocks}
          referenceCounts={referenceCounts}
          onViewResident={handleViewResidentDetail}
          onOpenSource={handleVisitResident}
        />
        </>)}

        {page === 'archive' && (<>
        {/* ===== 城镇时间线区（wrapper） ===== */}
        <ChroniclePanel
          healthSnapshots={cache.healthSnapshots}
          deletedBlocks={deletedBlocks}
          blocks={blocks}
          excellentCount={cache.excellentCount}
          onExportSnapshots={exportSnapshots}
          onClearSnapshots={clearSnapshots}
        />


        {/* HZ-26：社区概览已上移到活动流之后（见文件上方），这里不再重复渲染 */}
        </>)}

        {page === 'academy' && (
          <AcademyPanel key={'acad-' + nsVersion} blocks={blocks} onOpenResident={handleVisitResident} />
        )}

{page === 'plaza' && (<>
        {/* 🔧 小镇工作台 */}
          <div id="tr-section-workbench" className="hb-jump-anchor" />
          <div className="hb-rococo-panel" style={{ marginBottom: '20px', position: 'relative', padding: (isMobile || Platform.isMobile) ? '12px' : '16px', overflow: 'visible' }}>
          <div style={{ position: 'absolute', top: '-8px', left: '16px', fontSize: '20px', opacity: 0.6 }}>🔧</div>
          <div style={{ position: 'absolute', top: '-5px', right: '20px', fontSize: '18px', opacity: 0.6 }}>🛠️</div>
            <h3 className="hb-rococo-section-title">
              🔧 小镇工作台
            </h3>
            
            {/* 今天可以照料的居民（批次1：数字降为角标，主角是居民） */}
            <div style={{ background: 'var(--hb-rococo-warn-bg)', borderRadius: '16px', padding: '16px', marginBottom: '16px', borderLeft: '3px solid var(--hb-rococo-matte-gold)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-normal)' }}>🤝 今天可以照料的居民</span>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', background: 'var(--background-secondary)', borderRadius: '999px', padding: '2px 8px' }}>共 {cache.distressedResidents?.length || 0} 位</span>
              </div>
              {careList.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>今天大家都很好，没有需要照料的居民。</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {careList.map((item, i) => (
                    <div key={item.block.id || i} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', background: 'var(--background-primary)', borderRadius: '12px', padding: '10px 12px' }}>
                      <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.name}>{item.name}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.why}>{item.why}</div>
                      </div>
                      <button
                        className='hb-rococo-primary'
                        style={{ height: 'auto', minHeight: '40px', padding: '6px 14px', fontSize: '12px', borderRadius: '12px', cursor: 'pointer', flex: '0 0 auto' }}
                        onClick={() => openResidentFile(item.block)}
                      >去照料 →</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            
            
            {/* 操作按钮：1 主 CTA + ⋯（批次1） */}
            <div className='hb-town-workbench-cta' style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className='hb-rococo-primary'
                style={{ height: 'auto', minHeight: '40px', padding: '8px 18px', fontSize: '13px', borderRadius: '12px', cursor: 'pointer' }}
                onClick={() => { if ((cache.distressedResidents?.length || 0) > 0) scrollToTownSection('tr-section-help'); else handleRecheck() }}
              >
                {(cache.distressedResidents?.length || 0) > 0 ? '🤝 去看看需要帮助的 ' + cache.distressedResidents.length + ' 位居民' : '🔄 重新体检'}
              </button>
              <button
                aria-label='更多镇务操作'
                title='更多镇务操作'
                style={{ height: 'auto', minHeight: '40px', padding: '8px 16px', fontSize: '16px', borderRadius: '12px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}
                onClick={(e) => openTownMenu(e.currentTarget)}
              >⋯</button>
            </div>
          </div>
        </>)}

      {/* 体检完成提示 */}
      {showExamComplete && (
        <div style={{ 
          position: 'fixed', 
          bottom: isMobile ? 'calc(env(safe-area-inset-bottom, 0px) + 20px)' : '20px', 
          left: '50%', 
          transform: 'translateX(-50%)',
          background: 'var(--hb-rococo-ok-bg)',
          border: '1px solid var(--hb-rococo-border)',
          borderRadius: '12px',
          padding: '16px 24px',
          boxShadow: '0 8px 24px rgba(139,115,85,0.15)',
          animation: 'slideUp 0.3s ease-out'
        }}>
          <div style={{ fontSize: '14px', fontWeight: 'bold', color: rococoColors.ok, marginBottom: '4px' }}>
            🔔 体检完成！
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-normal)', marginBottom: '4px' }}>
            综合心情值：{cache.overallHealth}分（{getHealthLabel(cache.overallHealth).text}）
          </div>
          <div style={{ fontSize: '12px', color: colors.textMuted, fontStyle: 'italic' }}>
            {getExamFunFact(cache)}
          </div>
        </div>
      )}

      {activeModal === 'examReport' && <ExamReportModal cache={cache} colors={colors} getHealthLabel={getHealthLabel} onClose={() => closeModal()} />}

      {activeModal === 'settings' && (
        <SettingsModal
          healthSettings={healthSettings}
          colors={colors}
          onSave={(s) => { setHealthSettings(s); saveSettings(s) }}
          onClose={() => closeModal()}
          app={app}
          cacheManager={getCacheManager()!}
        />
      )}

      {/* 居民名册：🤝 需要帮助 / 🏆 状态最好 两个 tab（S1d 合并） */}
      {activeModal === 'residentRoster' && (
        <ResidentRosterModal
          tab={rosterTab}
          onTabChange={setRosterTab}
          residents={cache.distressedResidents}
          filter={residentFilter}
          setFilter={setResidentFilter}
          search={residentSearch}
          setSearch={setResidentSearch}
          blocks={blocks}
          getMetrics={getMetrics}
          initialSortBy={excellentInitialSort}
          referenceCounts={referenceCounts}
          colors={colors}
          plugin={plugin}
          onVisit={(block) => { setResidentFilter('全部'); setResidentSearch(''); closeModal(); handleViewResidentDetail(block) }}
          onEdit={(id) => plugin.editBlock(id)}
          onClose={() => { setResidentFilter('全部'); setResidentSearch(''); closeModal() }}
        />
      )}

      {activeModal === 'weatherDetail' && <TownWeatherModal
  weather={weatherType}
  weatherEmoji={weatherEmoji}
  weatherDesc={weatherDesc}
  weatherTip={weatherTip}
  temperature={cache?.temperature || 22}
  temperatureDesc={cache?.temperatureDesc || '体感正常'}
      windDesc={cache?.windDesc || '微风'}
  windLevel={cache?.windLevel || 0}
  forecast={weatherForecast}
  calc={{
    overallHealth: cache?.overallHealth ?? 0,
    avgWordCount: cache?.avgWordCount ?? 0,
    completeness: cache?.completeness ?? 0,
    weatherName: cache?.weatherName || '晴朗',
  }}
  onClose={() => closeModal()}
/>}
      {activeModal === 'happinessDetail' && <HappinessDetailModal cache={cache} colors={colors} onClose={() => closeModal()} onViewHelp={() => { closeModal(); scrollToTownSection('tr-section-help') }} />}

      {/* 成长日记弹窗 */}
      {activeModal === 'growthDiary' && cache && (
        <GrowthDiaryModal cache={cache} colors={colors} onClose={() => closeModal()} />
      )}

      {/* 社区走访模态框（增强版） */}
      {activeModal === 'communityDetail' && selectedCommunity && (
        <CommunityDetailModal
          community={selectedCommunity}
          colors={colors}
          isMobile={isMobile}
          referenceCounts={referenceCounts}
          getMetrics={getMetrics}
          onClose={() => closeModal()}
          onViewResident={handleViewResidentProfile}
          onViewResidentActivity={handleViewResidentDetail}
          onEditBlock={(id) => plugin.editBlock(id)}
          communityFilter={communityFilter}
          setCommunityFilter={setCommunityFilter}
          communitySearch={communitySearch}
          setCommunitySearch={setCommunitySearch}
          communityTagFilter={communityTagFilter}
          setCommunityTagFilter={setCommunityTagFilter}
          communityPage={communityPage}
          setCommunityPage={setCommunityPage}
        />
      )}

      {/* 评分统计弹窗 */}
      {activeModal === 'ratingStats' && <RatingStatsModal cache={cache} colors={colors} onClose={() => closeModal()} onRate={handleModalRate} />}

      {/* 影像科报告弹窗 */}
      {activeModal === 'imageReport' && <ImageReportModal cache={cache} colors={colors} onClose={() => closeModal()} onRefresh={() => { const newCache = { ...generateCache, similarityGroups: detectSimilarity(blocks) }; setCache(newCache); saveCache(newCache); }} onMergeAll={handleMergeSimilarity} onIgnoreAll={handleIgnoreSimilarity} />}

      {/* 居民详情弹窗 - 信纸样式 */}
      {activeModal === 'residentDetail' && selectedResident && (
        <div className="hb-town-letter-backdrop" onClick={() => closeModal()}>
          <div className="hb-town-letter-paper" onClick={e => e.stopPropagation()}>
            <ResidentDetailContent
              resident={selectedResident}
              blocks={blocks}
              referenceCounts={referenceCounts}
              referenceFiles={referenceFiles}
              isMobile={Platform.isMobile}
              onClose={() => closeModal()}
              onBack={() => { closeModal(); openModal('communityDetail') }}
              onVisitResident={handleVisitResident}
              onViewResidentDetail={handleViewResidentDetail}
              onUpdateRating={handleUpdateRating}
              onSaveTags={handleSaveTags}
              onSaveDiary={handleSaveDiary}
              onEditBlock={(id) => plugin.editBlock(id)}
              app={plugin.app}
              plugin={plugin}
              careTick={careTick}
              residentRating={residentRating}
              tempTags={tempTags}
              setTempTags={setTempTags}
              setResidentRating={setResidentRating}
              setEditingTags={setEditingTags}
              editingTags={editingTags}
            />
          </div>
        </div>
      )}

      {activeModal === 'confirmDialog' && confirmConfig && (
        <ConfirmDialog
          plugin={plugin}
          colors={colors}
          dc={dc}
          title={confirmConfig.title}
          message={confirmConfig.message}
          affectedCount={confirmConfig.affectedCount}
          examples={confirmConfig.examples}
          onConfirm={confirmConfig.onConfirm}
          onCancel={() => closeModal()}
          showDontAskAgain={confirmConfig.showDontAskAgain}
        />
      )}

      {activeModal === 'mayorSearch' && (
        <MayorSearchModal
          blocks={blocks}
          onViewResident={handleViewResidentDetail}
          onClose={() => closeModal()}
        />
      )}

      {/* 大事记详情弹窗 */}
      {activeModal === 'eventDetail' && selectedEvent && (
        <EventDetailModal event={selectedEvent} colors={colors} onClose={() => closeModal()} />
      )}

      {/* 小镇信箱：邮局来信 / 居民感谢信 / 镇长日志 三源合一 */}
      {activeModal === 'inbox' && (
        <TownInboxModal
          mails={townMailItems}
          thanks={thankYouMessages}
          logs={mayorEvents}
          colors={colors}
          initialSource={inboxSource}
          onRead={handleInboxRead}
          onOpenTarget={handleInboxOpenTarget}
          onMarkAllRead={handleInboxMarkAllRead}
          onClose={() => closeModal()}
        />
      )}
      </div>
      {/* 照料回执：右下角浮条，只在心情分真的变了时出现 */}
      <CareReceiptToast receipt={careReceipt} />
    </div>
  </>
  )
})

