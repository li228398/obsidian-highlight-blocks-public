import { useEffect, useCallback, useRef } from 'react'
import { FALLBACK_FIRST_INTERVAL_DAYS } from '../constants'
import { HighlightBlock } from '../../../types'
import { MemoryMeta, LeafState, BlockStatus, FrozenLevel, GlobalLitterData, GlacierData, LitterItem, computeStatus, getNetReps } from '../types'
import { updateMemoryMeta, updateGlacierData, updateLitterData, getAnalyticsData } from '../../../core/memory/analyticsStorage'
import { DEFAULT_MEMORY_META } from './useForestData'
import { TIME } from '../../../constants'
import { GlacierSinkDays, resolveGlacierSinkDays } from '../constants'

const NINETY_DAYS = 90 * TIME.MS_PER_DAY
// 注：THAWABLE / PERMANENT 两个阈值当前已无引用（死常量），保留原值不动 ——
// 语义是否真等于"浅层/中层"未经确认，不硬套 constants，避免制造错误关联。
const THAWABLE_THRESHOLD = 30 * TIME.MS_PER_DAY
const PERMANENT_THRESHOLD = 60 * TIME.MS_PER_DAY

/**
 * 初始化旧数据的叶子状态（兼容已有数据）
 */
export function initializeLeafState(meta: MemoryMeta, blockCreatedAt?: number): MemoryMeta {
  const hasNewFields = meta.wateringHistory !== undefined && meta.currentState !== undefined
  
  if (!hasNewFields) {
    const reviewCount = meta.reviewCount || 0
    const netReps = getNetReps(meta)
    // 老数据自愈：身份一律按 computeStatus **重算**，不再按 netReps 写成长值
    // （过去这里会把 leaf/flower/fruit 写进 currentState，正是"逾期块显示成绿叶/开花"的根因）
    const currentState: BlockStatus = computeStatus(meta, blockCreatedAt ?? meta.lastReview ?? Date.now())
    
    const createdAt = blockCreatedAt || meta.lastReview || Date.now()
    const nextReview = (meta.nextReview && meta.nextReview > createdAt) 
      ? meta.nextReview 
      : createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
    
    return {
      ...meta,
      nextReview,
      wateringHistory: meta.lastReview ? [meta.lastReview] : [],
      currentState,
      attachedTreeId: meta.attachedTreeId || 'wild',
      fallenAt: meta.fallenAt ?? null,
      frozenLevel: meta.frozenLevel || 'none'
    }
  }
  
  if (blockCreatedAt && (!meta.nextReview || meta.nextReview === 0 || meta.nextReview <= blockCreatedAt)) {
    meta.nextReview = blockCreatedAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
  }
  
  return meta
}

/**
 * 更新所有叶子的状态（基于90天内浇水次数）
 */
export function updateAllLeaves(
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  onUpdateMeta: (blockId: string, meta: MemoryMeta) => void
): Record<string, MemoryMeta> {
  const now = Date.now()
  const updatedMeta: Record<string, MemoryMeta> = {}

  for (const block of blocks) {
    let meta = memoryMeta[block.id]
    // 标记「合成 meta」：无 storage 记录的未复习卡。这类卡不应被写入持久化，
    // 否则每个从未复习的高亮块都会存一条空 meta，既占存储又让「未复习卡」永久滞留。
    const isSynthetic = !memoryMeta[block.id]

    if (!meta) {
      meta = {
        ...DEFAULT_MEMORY_META,
        lastReview: block.createdAt,
        nextReview: block.createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY,
        currentState: 'bud',
        wateringHistory: [],
        attachedTreeId: 'wild',
        fallenAt: null,
        frozenLevel: 'none',
      }
    }

    meta = initializeLeafState(meta, block.createdAt)

    // 过滤90天内的浇水记录
    const recentWaterings = (meta.wateringHistory || []).filter(
      (t: number) => now - t < NINETY_DAYS
    )
    const reviewCount = meta.reviewCount || 0

    // 统一走显示层 V2（本地日期 0 点边界 + 双轴门控）决定写入的 currentState，
    // 使缓存与森林/弹窗显示完全一致，消除存量数据污染（旧逻辑用 reviewCount 阈值
    // + 时间戳边界，会让 currentState 与显示持续漂移）。
    let newState: BlockStatus
    if (reviewCount === 0) {
      // 新卡（从未复习）= 嫩芽，与创建时长无关；并自愈被误写成落叶的存量数据。
      // 嫩芽严格由「是否复习过」决定，复习一次后即转绿叶。
      newState = 'bud'
      meta.fallenAt = null
    } else {
      // 身份（唯一）：逾期即掉落；树上三档由留存概率定。成长阶段不参与。
      newState = computeStatus(meta, block.createdAt)
      // 掉落：记录掉落时间供冻土倒计时；非掉落则清掉（已恢复/未掉落）。
      if (newState === 'fallen') {
        if (!meta.fallenAt) meta.fallenAt = meta.nextReview || now
      } else {
        meta.fallenAt = null
      }
    }

    // 更新元数据
    const prevState = meta.currentState
    const prevWateringLen = (meta.wateringHistory || []).length
    const prevFallenAt = meta.fallenAt ?? null
    meta.currentState = newState
    meta.wateringHistory = recentWaterings

    // 更新内存和存储：仅「已有真实复习数据」的卡才持久化（isSynthetic=false），
    // 未复习的空卡跳过，避免持久化噪音（#记忆森林：每天今日到期假象的根因之一）。
    if (!isSynthetic) {
      updatedMeta[block.id] = meta
      // 仅当状态/浇水历史/掉落时间真正变化才落盘，避免每日更新对大量未变化卡各写一次整 blob（O(n²) 磁盘抖动）
      const changed = newState !== prevState || recentWaterings.length !== prevWateringLen || (meta.fallenAt ?? null) !== prevFallenAt
      if (changed) onUpdateMeta(block.id, meta)
    }
  }

  return updatedMeta
}

/**
 * 将落叶迁移到冻土层（基于掉落时间分级）
 */
export function migrateLitterToGlacier(
  litterData: GlobalLitterData,
  glacierData: GlacierData,
  /** 四层阈值；缺省走设置默认值（{30,30} → 30/60/120/180），调用方应从设置解析后传入 */
  sinkDays: GlacierSinkDays = resolveGlacierSinkDays()
): { newLitterData: GlobalLitterData; newGlacierData: GlacierData; movedCount: number } {
  const now = Date.now()
  // 幂等：已存在于任意冻土层的卡（含手动冻结）不再重复迁移，避免每次重建落叶堆时重复入冻土
  const existingIds = new Set<string>()
  for (const arr of [glacierData.frozenBlocks, glacierData.shallow, glacierData.mid, glacierData.deep, glacierData.bottom]) {
    for (const f of arr) existingIds.add(f.blockId)
  }
  const newLitterItems: LitterItem[] = []
  const newShallow = [...glacierData.shallow]
  const newMid = [...glacierData.mid]
  const newDeep = [...glacierData.deep]
  const newBottom = [...glacierData.bottom]
  let movedCount = 0

  for (const item of litterData.overdue) {
    // 苔原卡（冻土解冻待复习）：保留在复习队列，不再迁回冻土
    // 注：落叶构建(index.tsx)已用 meta?.tundraPending 提前排除苔原卡，正常路径下此分支不可达，仅作防御性保留
    if (item.isTundra) { newLitterItems.push(item); continue }
    // 已在冻土（含手动冻结）→ 从落叶堆移除，但不重复计入冻土
    if (existingIds.has(item.blockId)) continue

    const fallenAt = item.fallenAt || item.block.createdAt
    const daysSinceFallen = (now - fallenAt) / TIME.MS_PER_DAY

    if (daysSinceFallen >= sinkDays.bottom) {
      newBottom.push({ blockId: item.blockId, block: item.block, frozenAt: now, daysFrozen: Math.floor(daysSinceFallen) })
      movedCount++
    } else if (daysSinceFallen >= sinkDays.deep) {
      newDeep.push({ blockId: item.blockId, block: item.block, frozenAt: now, daysFrozen: Math.floor(daysSinceFallen) })
      movedCount++
    } else if (daysSinceFallen >= sinkDays.mid) {
      newMid.push({ blockId: item.blockId, block: item.block, frozenAt: now, daysFrozen: Math.floor(daysSinceFallen) })
      movedCount++
    } else if (daysSinceFallen >= sinkDays.shallow) {
      newShallow.push({ blockId: item.blockId, block: item.block, frozenAt: now, daysFrozen: Math.floor(daysSinceFallen) })
      movedCount++
    } else {
      newLitterItems.push(item)
    }
  }

  return {
    newLitterData: { ...litterData, overdue: newLitterItems },
    newGlacierData: { ...glacierData, shallow: newShallow, mid: newMid, deep: newDeep, bottom: newBottom },
    movedCount
  }
}

export function calculateGlacierAlarmLevel(glacierData: GlacierData): 'normal' | 'warning' | 'critical' {
  const totalFrozen = glacierData.shallow.length + glacierData.mid.length + glacierData.deep.length + glacierData.bottom.length
  const permanentRatio = glacierData.bottom.length / Math.max(1, totalFrozen)

  if (permanentRatio > 0.5 || totalFrozen > 100) {
    return 'critical'
  }
  if (permanentRatio > 0.2 || totalFrozen > 50) {
    return 'warning'
  }
  return 'normal'
}

/**
 * 添加浇水记录到历史
 */
export function addWateringToHistory(
  blockId: string,
  memoryMeta: Record<string, MemoryMeta>,
  onUpdateMeta: (blockId: string, meta: MemoryMeta) => void
): void {
  const meta = memoryMeta[blockId]
  if (!meta) return

  const now = Date.now()
  const wateringHistory = [...(meta.wateringHistory || []), now]

  // 只保留90天内的记录
  const recentWaterings = wateringHistory.filter(t => now - t < NINETY_DAYS)

  const updatedMeta: MemoryMeta = {
    ...meta,
    wateringHistory: recentWaterings,
    lastReview: now
  }

  onUpdateMeta(blockId, updatedMeta)
}

/**
 * Hook：每日叶子状态更新调度器
 */
export function useLeafUpdateScheduler(
  blocks: HighlightBlock[],
  memoryMeta: Record<string, MemoryMeta>,
  onUpdateMeta: (blockId: string, meta: MemoryMeta) => void,
  onUpdateLitterData: (data: GlobalLitterData) => void,
  onUpdateGlacierData: (data: GlacierData) => void
) {
  const lastUpdateRef = useRef<number>(0)
  const UPDATE_INTERVAL = 60 * 60 * 1000 // 至少1小时更新一次

  const runDailyUpdate = useCallback(() => {
    const now = Date.now()
    if (now - lastUpdateRef.current < UPDATE_INTERVAL) {
      return
    }
    lastUpdateRef.current = now

    // 1. 更新所有叶子状态
    updateAllLeaves(blocks, memoryMeta, onUpdateMeta)

    // 2. 迁移落叶到冻土层
    const currentData = getAnalyticsData()
    const { newLitterData, newGlacierData } = migrateLitterToGlacier(
      currentData.litterData,
      currentData.glacierData
    )

    onUpdateLitterData(newLitterData)
    onUpdateGlacierData(newGlacierData)
  }, [blocks, memoryMeta, onUpdateMeta, onUpdateLitterData, onUpdateGlacierData])

  // 每次打开视图时执行更新
  useEffect(() => {
    runDailyUpdate()
  }, [runDailyUpdate])
}
