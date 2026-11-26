import { App, Plugin, normalizePath } from 'obsidian'
import { ReviewEvent } from '../../types'
import type { AnalyticsData, MemoryMeta, ForestData, GlacierData, GlobalLitterData, FruitStorageData, DailyReviewLimits, DailyReviewCounts, LearningStepsConfig } from '../../components/MemoryEcoView/types'
import { savePluginDataKey } from '../../utils/dataLock'
import { AtomicFileWriter } from '../../cache/fileUtils'
import { normalizeReviewEvent } from '../../core/schemaGuards'
import { StreamSession, pruneStreamHistory, RoamProgress, normalizeRoamProgress } from '../streamSampler'
import type { LeafQuality } from '../../components/MemoryEcoView/types'

const ANALYTICS_KEY = 'highlight-blocks-analytics'
const ANALYTICS_FILE = 'analytics-data.json' // 方案 A：权威状态搬离 data.json，落到独立非 TTL 文件
const BATCH_SAVE_DELAY = 3000

let pluginRef: Plugin | null = null

// 复用 cacheManager 的 AtomicFileWriter 实例（由 main.tsx 在缓存初始化后注入），
// 使 analytics-data.json 随 cacheManager.shutdown()→flushAll() 一起刷盘。
let fileWriterRef: AtomicFileWriter | null = null

export function setPlugin(plugin: Plugin): void {
  pluginRef = plugin
}

export function setAnalyticsFileWriter(fw: AtomicFileWriter | null): void {
  fileWriterRef = fw
}
const MAX_HEALTH_SNAPSHOTS = 12
const MAX_MOOD_HISTORY = 365
const MAX_DAILY_STRENGTH = 365
const MAX_DAILY_ACTIVITY = 365
const MAX_REVIEW_LOG = 5000            // #5：复习事件日志上限裁剪（防 data.json 膨胀）

interface ActivityData {
  date: string
  newBlocks: number
  reviews: number
  references: number
}

interface DailyStrengthSnapshot {
  date: string
  avgStrength: number
}

interface PendingUpdates {
  memoryMeta?: Record<string, MemoryMeta>
  forestData?: ForestData
  glacierData?: GlacierData
  litterData?: GlobalLitterData
  fruitStorageData?: FruitStorageData
  blockEditCount?: Record<string, number>
  lastAccessTime?: Record<string, number>
  dailyActivity?: ActivityData[]
  dailyStrength?: DailyStrengthSnapshot[]
}

let pendingUpdates: PendingUpdates = {}
let saveTimeout: ReturnType<typeof setTimeout> | null = null
let initialized = false
// 养分变动明细：每次余额变化记录一条（时间/数额/来源），用于养分管理卡片展示。
// 自动上限：≤20 条全保留；>20 条时仅保留最近 1 天的条目（防缓存无限膨胀）。
export type NutrientLogEntry = { ts: number; delta: number; source: string }

// 质量评价每日快照（趋势用）：每天仅记一条，保留最近 14 天。
export type QualitySnapshot = {
  date: string                      // YYYY-MM-DD
  excellent: number
  good: number
  normal: number
  unreviewed: number
}

// 自定义复习预设卡组：至多 10 个。筛选条件与 BatchReviewModal.CustomReviewFilter 对齐。
export type CustomStudyPreset = {
  name: string
  filter: {
    tags?: string[]
    folder?: string
    includeUpcomingDays?: number
    favoriteOnly?: boolean
  }
}

interface HealthReportAnalyticsData extends AnalyticsData {
  blockEditCount: Record<string, number>
  lastAccessTime: Record<string, number>
  dailyActivity: ActivityData[]
  dailyStrength: DailyStrengthSnapshot[]
  fruitStorageData: FruitStorageData
  dailyReviewCounts: DailyReviewCounts
  dailyReviewLimits: DailyReviewLimits
  /**
   * Easy days（2026-10-20 第 6 步）：轻量日，0=周日 … 6=周六。
   * 到期日落在这些天会被顺延到下一个非轻量日。可选字段 —— 旧存档没这键，读取时统一 `?? []`。
   */
  easyDays?: number[]
  batchReviewSize: number   // 自定义复习数量：每次批量/随机复习抽取数量；0 = 不限（全量）
  customStudyPresets: CustomStudyPreset[]   // 自定义复习预设卡组（≤10）
  nutrientCount: number                // 养分余额（复习产出 / 解冻·抢救消耗），需持久化以避免每次重载回退到初始值
  nutrientLog: NutrientLogEntry[]         // 养分变动明细（时间/数额/来源），≤20 条或仅保留最近 1 天
  learningStepsConfig: LearningStepsConfig
  reviewLog: ReviewEvent[]              // #5：逐次复习事件日志
  leechThreshold: number                // #5：困难卡(leech)阈值，fsrsLapses>=该值即标记
  qualitySnapshots: QualitySnapshot[]   // 质量评价趋势快照（每天一条，保留最近 14 天）
  pasture?: string | null               // P2-1：知识田野牧场数据（序列化 JSON 字符串），从 data.json 顶层键收敛至此文件
}

// 旧存储位置（data.json 顶层键），仅用于一次性迁移。与田野牧场共用同一个字面量（见 core/storageKeys.ts）。
import { PASTURE_STORAGE_KEY as PASTURE_KEY } from '../storageKeys'
import { swallow } from '../../utils/swallow'

// 返回本地日期字符串 YYYY-MM-DD（用于每日计数跨日重置）
function todayStr(): string {
  return new Date().toISOString().split('T')[0]
}

let currentData: HealthReportAnalyticsData = {
  memoryMeta: {},
  forestData: {
    trees: [],
    health: 0,
    totalBlocks: 0,
    fruitCount: 0,
    litterCount: 0
  },
  glacierData: {
    frozenBlocks: [],
    shallow: [],
    mid: [],
    deep: [],
    bottom: [],
    monuments: [],
    alarmLevel: 'normal'
  },
  litterData: {
    overdue: [],
    today: [],
    upcoming: [],
    totalCount: 0
  },
  fruitStorageData: {
    fruits: [],
    tools: [],
    totalCount: 0,
    forestFruits: 0,
    glacierFruits: 0,
    manualFruits: 0,
    reviewFruits: 0
  },
  dailyMood: {},
  achievements: {},
  healthSnapshots: [],
  blockEditCount: {},
  lastAccessTime: {},
  dailyActivity: [],
  dailyStrength: [],
  dailyReviewCounts: { date: todayStr(), newCount: 0, reviewCount: 0 },
  dailyReviewLimits: { newLimit: 20, reviewLimit: 200 },
  // Easy days 默认关闭（空数组 = 不设轻量日，行为与旧版完全一致）
  easyDays: [],
  batchReviewSize: 10,
  customStudyPresets: [],
  nutrientCount: 50,
  nutrientLog: [],
  learningStepsConfig: { learningSteps: [1, 10], relearningSteps: [10] },
  reviewLog: [],
  leechThreshold: 8,
  qualitySnapshots: [],
  pasture: null
}

export async function initAnalyticsStorage(app: App): Promise<void> {
  if (initialized) return

  let shouldRemoveOldKey = false
  let fileExisted = false

  try {
    if (fileWriterRef) {
      const newPath = fileWriterRef.getCacheFilePath(ANALYTICS_FILE)
      // 方案 A 修正：旧版本把 analytics-data.json 写到了 vault 根目录（裸文件名被 AtomicFileWriter
      // 当作 vault 相对路径），现统一落到插件目录。若插件目录文件缺失但 vault 根存在旧文件，
      // 读入并写回插件目录后删除根目录副本（一次性迁移）。
      if (!(await fileWriterRef.exists(newPath))) {
        const oldData = await fileWriterRef.readJSON<HealthReportAnalyticsData>(ANALYTICS_FILE)
        if (oldData) {
          await fileWriterRef.writeFileImmediately(newPath, oldData)
          try { await fileWriterRef.deleteFile(ANALYTICS_FILE) } catch (e) {
            /* 忽略 */
            swallow('core/memory/analyticsStorage:silent', e)
          }
        }
      }

      const fileData = await fileWriterRef.readJSON<HealthReportAnalyticsData>(newPath)
      if (fileData) {
        // 新文件存在且解析成功 → 直接使用
        currentData = { ...currentData, ...fileData }
        currentData.glacierData = normalizeGlacierData(currentData.glacierData)
        // 新文件已是权威源，标记待清理 data.json 旧 key（方案 A 后续：真瘦身）
        shouldRemoveOldKey = true
        fileExisted = true
      } else if (pluginRef) {
        // 新文件缺失或解析失败（损坏）→ 回退 data.json 旧 key，并一次性迁移写回新文件
        const data = await pluginRef.loadData()
        if (data && data[ANALYTICS_KEY]) {
          currentData = { ...currentData, ...JSON.parse(data[ANALYTICS_KEY]) }
          currentData.glacierData = normalizeGlacierData(currentData.glacierData)
          await fileWriterRef.writeFileImmediately(newPath, currentData)
          // 迁移成功，新文件已成权威源，标记待清理旧 key
          shouldRemoveOldKey = true
          fileExisted = true
        }
      }
    } else if (pluginRef) {
      // 降级：fileWriter 未注入（极端情况），仍走旧 data.json 路径，保证不崩溃
      const data = await pluginRef.loadData()
      if (data && data[ANALYTICS_KEY]) {
        currentData = { ...currentData, ...JSON.parse(data[ANALYTICS_KEY]) }
        currentData.glacierData = normalizeGlacierData(currentData.glacierData)
      }
    }

    // ===== P2-1 牧场数据迁移：从 data.json 旧顶层键收敛到 analytics-data.json 的 pasture 子键 =====
    if (pluginRef && currentData.pasture == null) {
      const data = await pluginRef.loadData()
      if (data && data[PASTURE_KEY]) {
        currentData.pasture = JSON.stringify(data[PASTURE_KEY])
        shouldRemoveOldKey = true
        fileExisted = true
      }
    }
  } catch (e) {
    // 如果加载失败，使用默认数据
    swallow('core/memory/analyticsStorage:silent', e)
  }

  // 方案 A：确保 analytics-data.json 在插件加载阶段即存在，不再依赖「先打开记忆森林视图」。
  // 文件缺失（首启 / 从未打开视图 / 被误删）且无旧 key 可迁移时，落盘默认结构，
  // 使记忆森林/小镇居民权威状态在启动后即可持久化，重启不丢。
  if (fileWriterRef && !fileExisted) {
    try {
      await fileWriterRef.writeFileImmediately(fileWriterRef.getCacheFilePath(ANALYTICS_FILE), currentData)
      fileExisted = true
    } catch (e) {
      console.error('[MemoryEcoView] 创建 analytics-data.json 失败（可忽略，下次变更时重试）:', e)
    }
  }

  // 方案 A 后续：analytics-data.json 已成为唯一权威源，物理删除 data.json 旧 key 真正瘦身。
  // 注意：删除后 data.json 不再作为损坏兜底（单点故障），已与用户确认接受。
  if (shouldRemoveOldKey && pluginRef) {
    try {
      // savePluginDataKey 写 undefined → JSON 序列化时该顶层 key 被省略，即物理删除
      await savePluginDataKey(pluginRef, ANALYTICS_KEY, undefined)
      // P2-1：牧场数据已迁入 analytics-data.json，物理删除 data.json 旧 pasture 顶层键
      await savePluginDataKey(pluginRef, PASTURE_KEY, undefined)
    } catch (e) {
      console.error('[MemoryEcoView] 清理 data.json 旧 analytics/pasture key 失败（可忽略，下次启动重试）:', e)
    }
  }

  initialized = true
}

export function getAnalyticsData(): HealthReportAnalyticsData {
  return currentData
}

// ===== P2-1：牧场数据读写（收敛到 analytics-data.json 的 pasture 顶层键）=====
// 牧场数据以序列化字符串存入 currentData.pasture，随 analytics 整体持久化（原子写/防抖/损坏回退全复用）。
export function getPastureRaw(): string | null {
  return currentData.pasture ?? null
}

export function setPastureRaw(raw: string | null): void {
  currentData.pasture = raw
  scheduleSave()
}

// ===== 溪流/大海：游牧 session 历史（存于 pasture JSON 的 streamHistory 子键，仅 id 不复制正文）=====
const STREAM_LIMIT_DEFAULT = 20

function readPastureJson(): any {
  try {
    const raw = currentData.pasture
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writePastureJson(obj: any): void {
  currentData.pasture = JSON.stringify(obj)
  scheduleSave()
}

/** 读取大海缓存的漫游 session 列表（index 0 = 最新） */
export function getStreamHistory(): StreamSession[] {
  const p = readPastureJson()
  if (!Array.isArray(p.streamHistory)) return []
  // 兼容旧数据：无 kind 字段的默认视为 'stream'
  // 默认值必须在展开之后显式兜底，否则旧数据缺 kind 时这里也不会补上
  return p.streamHistory.map((s: StreamSession) => ({ ...s, kind: s.kind ?? 'stream' }))
}

/**
 * 把一轮溪流漫游追加进大海（FIFO 裁剪，默认上限 20）。
 * @param session 本次漫游的元数据（仅 id）
 * @param limit 大海上限（来自 settings.streamHistoryLimit）
 */
export function pushStreamSession(session: StreamSession, limit: number = STREAM_LIMIT_DEFAULT): void {
  const p = readPastureJson()
  const list: StreamSession[] = Array.isArray(p.streamHistory) ? p.streamHistory : []
  list.unshift(session) // 最新在前
  p.streamHistory = pruneStreamHistory(list, Math.max(1, limit))
  writePastureJson(p)
}

/**
 * 从大海删除某条溪流历史。
 * @param date 该轮漫游的日期串（session.date，天然唯一：同一天只沉淀一批）
 * @returns 是否实际删除了条目
 */
export function removeStreamSession(date: string): boolean {
  const p = readPastureJson()
  const list: StreamSession[] = Array.isArray(p.streamHistory) ? p.streamHistory : []
  if (list.length === 0) return false
  const next = list.filter(s => s.date !== date)
  if (next.length === list.length) return false
  p.streamHistory = next
  writePastureJson(p)
  return true
}

// ===== 漫游轮次进度（溪流 / 降水 独立游标，存量阅读去重）=====
// roamRain：降水的轮次游标；roamStream：溪流的轮次游标。两者互不污染。
function readRoamProgress(key: 'roamRain' | 'roamStream'): RoamProgress {
  const p = readPastureJson()
  return normalizeRoamProgress(p?.[key])
}

function writeRoamProgress(key: 'roamRain' | 'roamStream', progress: RoamProgress): void {
  const p = readPastureJson()
  p[key] = { seenIds: progress.seenIds ?? [], round: Math.max(1, progress.round ?? 1), updatedAt: progress.updatedAt ?? 0 }
  writePastureJson(p)
}

export function getRainProgress(): RoamProgress {
  return readRoamProgress('roamRain')
}

export function saveRainProgress(progress: RoamProgress): void {
  writeRoamProgress('roamRain', progress)
}

export function getStreamProgress(): RoamProgress {
  return readRoamProgress('roamStream')
}

export function saveStreamProgress(progress: RoamProgress): void {
  writeRoamProgress('roamStream', progress)
}

/**
 * 当前待复习（已到期）卡片数量：有复习记录、设定了下次复习时间、且下次复习时间已到、
 * 且未被冻结/暂缓的卡片。供顶栏「N 张待复习」徽标与记忆森林提醒横幅共用，避免重复实现。
 */
export function getDueReviewCount(): number {
  try {
    const now = Date.now()
    return Object.values(currentData.memoryMeta || {}).filter(m =>
      (m.reviewCount ?? 0) > 0 &&
      (m.nextReview ?? 0) > 0 &&
      m.nextReview <= now &&
      m.frozenLevel !== 'bottom' &&
      m.frozenLevel !== 'leech-suspended'
    ).length
  } catch {
    return 0
  }
}

/**
 * 冻土数据迁移归一化：兼容旧版本（仅 thawable/permanent 两层）存储，
 * 将其平滑映射到新的五层结构（shallow/mid/deep/bottom），并补齐缺失字段，
 * 避免旧数据加载后访问 .shallow 等未定义数组导致崩溃。
 */
export function normalizeGlacierData(g: any): GlacierData {
  const src: any = g || {}
  const legacyThawable: any[] = Array.isArray(src.thawable) ? src.thawable : []
  const legacyPermanent: any[] = Array.isArray(src.permanent) ? src.permanent : []
  return {
    frozenBlocks: Array.isArray(src.frozenBlocks) ? src.frozenBlocks : [],
    shallow: Array.isArray(src.shallow) ? src.shallow : legacyThawable,
    mid: Array.isArray(src.mid) ? src.mid : [],
    deep: Array.isArray(src.deep) ? src.deep : [],
    bottom: Array.isArray(src.bottom) ? src.bottom : legacyPermanent,
    monuments: Array.isArray(src.monuments) ? src.monuments : [],
    alarmLevel: src.alarmLevel ?? 'normal'
  }
}

export function updateMemoryMeta(blockId: string, meta: MemoryMeta): void {
  currentData.memoryMeta[blockId] = meta
  scheduleSave()
}

/**
 * 整条删掉某块的记忆状态（2026-11-16，撤销评分用）。
 *
 * 为什么要有它：新卡的**首次**复习会凭空创建 meta，撤销就必须把整条删掉，
 * 不能写成 `{}` —— 空对象在 `performReview` 眼里算「已有 meta」，会跳过新卡初始化路径，
 * 卡片从此卡在"半张新卡"状态（没有 fsrsStability、也不走 Learning 步进）。
 */
export function deleteMemoryMeta(blockId: string): void {
  if (!Object.prototype.hasOwnProperty.call(currentData.memoryMeta, blockId)) return
  delete currentData.memoryMeta[blockId]
  scheduleSave()
}

/**
 * 整体恢复记忆森林数据（覆盖语义，导入备份用）。
 * 仅覆盖备份中实际导出的字段（memoryMeta/forestData/glacierData/achievements），
 * 其余运行态字段（reviewLog/dailyMood 等）保留，避免无谓丢失可重算数据。
 */
export function restoreAnalyticsData(data: Partial<HealthReportAnalyticsData>): void {
  if (!data) return
  if (data.memoryMeta) currentData.memoryMeta = data.memoryMeta
  if (data.forestData) currentData.forestData = data.forestData
  if (data.glacierData) currentData.glacierData = normalizeGlacierData(data.glacierData)
  if (data.achievements) currentData.achievements = data.achievements
  if (data.litterData) currentData.litterData = data.litterData
  if (data.fruitStorageData) currentData.fruitStorageData = data.fruitStorageData
  scheduleSave()
}

/**
 * 记录每日质量评价快照（趋势用）。同一天只保留最新一条，最多保留 14 天。
 */
export function recordQualitySnapshot(snapshot: QualitySnapshot): void {
  if (!snapshot || !snapshot.date) return
  const list = currentData.qualitySnapshots || (currentData.qualitySnapshots = [])
  const idx = list.findIndex(s => s.date === snapshot.date)
  if (idx >= 0) list[idx] = snapshot
  else list.push(snapshot)
  // 仅保留最近 14 天
  if (list.length > 14) list.splice(0, list.length - 14)
  scheduleSave()
}

/**
 * 手动质量校正：设置/清除某卡的 qualityOverride（覆盖自动 R(t) 判定）。
 * quality 为 null 表示恢复自动判定。
 */
export function setQualityOverride(blockId: string, quality: LeafQuality | null): void {
  const meta = currentData.memoryMeta[blockId]
  if (!meta) {
    if (quality === null) return
    // 该卡尚无 meta（理论不该发生，因校正入口只在已复习卡出现），补一个最小 meta
    currentData.memoryMeta[blockId] = { qualityOverride: quality } as MemoryMeta
    scheduleSave()
    return
  }
  if (quality === null) delete (meta as any).qualityOverride
  else meta.qualityOverride = quality
  scheduleSave()
}

export function getQualitySnapshots(): QualitySnapshot[] {
  return currentData.qualitySnapshots || []
}

export function updateForestData(data: ForestData): void {
  currentData.forestData = data
  scheduleSave()
}

export function updateGlacierData(data: GlacierData): void {
  currentData.glacierData = data
  scheduleSave()
}

export function updateLitterData(data: GlobalLitterData): void {
  currentData.litterData = data
  scheduleSave()
}

export function updateFruitStorageData(data: FruitStorageData): void {
  currentData.fruitStorageData = data
  scheduleSave()
}

export function removeBlockData(blockId: string): void {
  delete currentData.memoryMeta[blockId]
  
  currentData.glacierData = {
    ...currentData.glacierData,
    frozenBlocks: currentData.glacierData.frozenBlocks.filter(f => f.blockId !== blockId),
    shallow: currentData.glacierData.shallow.filter(f => f.blockId !== blockId),
    mid: currentData.glacierData.mid.filter(f => f.blockId !== blockId),
    deep: currentData.glacierData.deep.filter(f => f.blockId !== blockId),
    bottom: currentData.glacierData.bottom.filter(f => f.blockId !== blockId),
    monuments: currentData.glacierData.monuments.filter(m => m.blockId !== blockId)
  }
  
  currentData.litterData = {
    ...currentData.litterData,
    overdue: currentData.litterData.overdue.filter(l => l.blockId !== blockId),
    today: currentData.litterData.today.filter(l => l.blockId !== blockId),
    upcoming: currentData.litterData.upcoming.filter(l => l.blockId !== blockId)
  }
  
  currentData.fruitStorageData = {
    ...currentData.fruitStorageData,
    fruits: currentData.fruitStorageData.fruits.filter(f => f.blockId !== blockId)
  }
  
  delete currentData.blockEditCount[blockId]
  delete currentData.lastAccessTime[blockId]
  
  scheduleSave()
}

export function updateBlockEditCount(blockId: string, count: number): void {
  currentData.blockEditCount[blockId] = count
  scheduleSave()
}

export function incrementBlockEditCount(blockId: string): void {
  currentData.blockEditCount[blockId] = (currentData.blockEditCount[blockId] || 0) + 1
  scheduleSave()
}

export function updateLastAccessTime(blockId: string, timestamp: number): void {
  currentData.lastAccessTime[blockId] = timestamp
  scheduleSave()
}

export function addDailyActivity(date: string, newBlocks: number, reviews: number, references: number): void {
  const existingIndex = currentData.dailyActivity.findIndex(d => d.date === date)
  if (existingIndex >= 0) {
    currentData.dailyActivity[existingIndex] = { date, newBlocks, reviews, references }
  } else {
    currentData.dailyActivity.push({ date, newBlocks, reviews, references })
  }
  cleanOldDailyActivity()
  scheduleSave()
}

export function addDailyStrength(date: string, avgStrength: number): void {
  const existingIndex = currentData.dailyStrength.findIndex(d => d.date === date)
  if (existingIndex >= 0) {
    currentData.dailyStrength[existingIndex] = { date, avgStrength }
  } else {
    currentData.dailyStrength.push({ date, avgStrength })
  }
  cleanOldDailyStrength()
  scheduleSave()
}

export function addDailyMood(date: string, mood: string, intensity: number): void {
  currentData.dailyMood[date] = { mood, intensity }
  cleanOldMoodHistory()
  scheduleSave()
}

export function unlockAchievement(achievementId: string, blockId?: string): void {
  if (!currentData.achievements[achievementId]?.unlocked) {
    currentData.achievements[achievementId] = {
      unlocked: true,
      unlockedAt: Date.now(),
      blockId
    }
    scheduleSave()
  }
}

export function addHealthSnapshot(date: string, score: number, metrics: Record<string, number>): void {
  currentData.healthSnapshots.push({ date, score, metrics })
  cleanOldSnapshots()
  scheduleSave()
}

export async function saveAnalyticsData(app?: App, data?: HealthReportAnalyticsData, immediate: boolean = false): Promise<void> {
  const dataToSave = data || currentData
  const cleanedData = cleanUpData(dataToSave)

  try {
    if (fileWriterRef) {
      // 方案 A：权威状态写入独立非 TTL 文件（复用 cacheManager 的原子写实例）
      if (immediate) {
        await fileWriterRef.writeFileImmediately(fileWriterRef.getCacheFilePath(ANALYTICS_FILE), cleanedData)
      } else {
        await fileWriterRef.writeFile(fileWriterRef.getCacheFilePath(ANALYTICS_FILE), cleanedData, BATCH_SAVE_DELAY)
      }
    } else if (pluginRef) {
      // 降级：fileWriter 未注入时仍写 data.json（兼容旧路径）
      await savePluginDataKey(pluginRef, ANALYTICS_KEY, JSON.stringify(cleanedData))
    }
  } catch (error) {
    console.error('[MemoryEcoView] Failed to save analytics:', error)
  }
}

function scheduleSave(): void {
  if (saveTimeout) {
    clearTimeout(saveTimeout)
  }
  
  saveTimeout = setTimeout(async () => {
    try {
      if (pluginRef) {
        await saveAnalyticsData(pluginRef.app)
      } else if (fileWriterRef) {
        // 即使 pluginRef 未注入，只要原子写实例可用就必须落盘。
        // saveAnalyticsData 的 app 参数实际未使用（真正写盘靠 fileWriterRef），
        // 这里若因缺 pluginRef 就跳过，会导致复习状态只存在于内存、重启即丢。
        await saveAnalyticsData()
      } else {
        console.warn('[MemoryEcoView] pluginRef 与 fileWriterRef 均未注入，analytics 无法落盘')
      }
    } catch (error) {
      console.error('[MemoryEcoView] Failed to save analytics data:', error)
    }
    pendingUpdates = {}
  }, BATCH_SAVE_DELAY)
}

function cleanUpData(data: HealthReportAnalyticsData): HealthReportAnalyticsData {
  return {
    ...data,
    healthSnapshots: data.healthSnapshots.slice(-MAX_HEALTH_SNAPSHOTS),
    dailyMood: Object.fromEntries(
      Object.entries(data.dailyMood).slice(-MAX_MOOD_HISTORY)
    ),
    dailyActivity: data.dailyActivity?.slice(-MAX_DAILY_ACTIVITY) || [],
    dailyStrength: data.dailyStrength?.slice(-MAX_DAILY_STRENGTH) || []
  }
}

function cleanOldSnapshots(): void {
  if (currentData.healthSnapshots.length > MAX_HEALTH_SNAPSHOTS) {
    currentData.healthSnapshots = currentData.healthSnapshots.slice(-MAX_HEALTH_SNAPSHOTS)
  }
}

function cleanOldMoodHistory(): void {
  const entries = Object.entries(currentData.dailyMood)
  if (entries.length > MAX_MOOD_HISTORY) {
    currentData.dailyMood = Object.fromEntries(entries.slice(-MAX_MOOD_HISTORY))
  }
}

function cleanOldDailyActivity(): void {
  if (currentData.dailyActivity.length > MAX_DAILY_ACTIVITY) {
    currentData.dailyActivity = currentData.dailyActivity.slice(-MAX_DAILY_ACTIVITY)
  }
}

function cleanOldDailyStrength(): void {
  if (currentData.dailyStrength.length > MAX_DAILY_STRENGTH) {
    currentData.dailyStrength = currentData.dailyStrength.slice(-MAX_DAILY_STRENGTH)
  }
}

export function forceSave(app: App): Promise<void> {
  if (saveTimeout) {
    clearTimeout(saveTimeout)
    saveTimeout = null
  }
  return saveAnalyticsData(app, undefined, true)
}

// ═══ 每日新卡 / 复习上限（#4）═══
// 读取当日计数：若存储日期与本地今天不一致，则先跨日重置再返回（仅保留当天数据，不累积历史）。
export function getDailyReviewCounts(): DailyReviewCounts {
  const t = todayStr()
  if (!currentData.dailyReviewCounts || currentData.dailyReviewCounts.date !== t) {
    currentData.dailyReviewCounts = { date: t, newCount: 0, reviewCount: 0 }
  }
  return currentData.dailyReviewCounts
}

// 读取用户设置的上限（0 = 不限）
export function getDailyReviewLimits(): DailyReviewLimits {
  return currentData.dailyReviewLimits
}

// ═══ Easy days（轻量日，2026-10-20 第 6 步）═══
/** 读轻量日（0=周日…6=周六）。旧存档没这键 → 空数组 = 不启用。 */
export function getEasyDays(): number[] {
  return Array.isArray(currentData.easyDays) ? currentData.easyDays.filter(d => d >= 0 && d <= 6) : []
}

/** 写轻量日（去重 + 排序，非法值丢弃）。空数组 = 关闭。 */
export function setEasyDays(days: number[]): void {
  const clean = Array.from(new Set(days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
  currentData.easyDays = clean
  scheduleSave()
}

// ═══ 学习步骤配置（#3）═══
export function getLearningSteps(): LearningStepsConfig {
  return currentData.learningStepsConfig
}

export function setLearningSteps(cfg: LearningStepsConfig): void {
  currentData.learningStepsConfig = cfg
  scheduleSave()
}

// ═══ 复习事件日志（#5）═══
export function getReviewLog(): ReviewEvent[] {
  return currentData.reviewLog.map((ev) => normalizeReviewEvent(ev))
}

// 追加一条复习事件，超出上限则丢弃最旧（FIFO 裁剪）
export function appendReviewLog(ev: ReviewEvent): void {
  currentData.reviewLog.push(ev)
  if (currentData.reviewLog.length > MAX_REVIEW_LOG) {
    currentData.reviewLog = currentData.reviewLog.slice(-MAX_REVIEW_LOG)
  }
  scheduleSave()
}

export function clearReviewLog(): void {
  currentData.reviewLog = []
  scheduleSave()
}

// ═══ 困难卡(leech)阈值（#5）═══
export function getLeechThreshold(): number {
  return currentData.leechThreshold
}

export function setLeechThreshold(threshold: number): void {
  currentData.leechThreshold = Math.max(1, threshold | 0)
  scheduleSave()
}

export function setDailyReviewLimits(limits: DailyReviewLimits): void {
  currentData.dailyReviewLimits = limits
  scheduleSave()
}

// 自定义复习数量：每次批量/随机复习抽取的数量（0 = 不限，全量）
export function getBatchReviewSize(): number {
  return currentData.batchReviewSize ?? 10
}

export function setBatchReviewSize(n: number): void {
  currentData.batchReviewSize = Math.max(0, n | 0)
  scheduleSave()
}

// 自定义复习预设卡组：至多 10 个，超出拒绝保存
const CUSTOM_PRESET_MAX = 10
export function getCustomStudyPresets(): CustomStudyPreset[] {
  return currentData.customStudyPresets ?? []
}
export function saveCustomStudyPreset(preset: CustomStudyPreset): { ok: boolean; reason?: string } {
  if (!preset.name?.trim()) return { ok: false, reason: '预设名称不能为空' }
  if (!currentData.customStudyPresets) currentData.customStudyPresets = []
  if (currentData.customStudyPresets.length >= CUSTOM_PRESET_MAX) {
    return { ok: false, reason: `预设卡组已达上限 ${CUSTOM_PRESET_MAX} 个` }
  }
  currentData.customStudyPresets.push({ name: preset.name.trim(), filter: preset.filter })
  scheduleSave()
  return { ok: true }
}
export function deleteCustomStudyPreset(index: number): void {
  if (!currentData.customStudyPresets) return
  currentData.customStudyPresets.splice(index, 1)
  scheduleSave()
}

// ═══ 养分余额（复习产出 / 解冻·抢救消耗）═══
export function getNutrients(): number {
  return currentData.nutrientCount ?? 0
}

export function setNutrients(n: number): void {
  currentData.nutrientCount = Math.max(0, Math.min(1000, Math.round(n)))
  scheduleSave()
}

/**
 * 统一养分变动入口：更新余额（0–100 钳制）+ 追加明细日志（带来源）+ 自动裁剪上限。
 * 日志上限规则：≤20 条全保留；>20 条时仅保留最近 1 天的条目（防缓存无限膨胀）。
 */
export function addNutrientEntry(delta: number, source: string): void {
  const newBalance = Math.max(0, Math.min(1000, getNutrients() + delta))
  currentData.nutrientCount = newBalance
  const log = currentData.nutrientLog || []
  log.push({ ts: Date.now(), delta, source })
  let capped = log
  if (log.length > 20) {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000
    capped = log.filter(e => e.ts >= cutoff)
  }
  currentData.nutrientLog = capped
  scheduleSave()
}

export function getNutrientLog(): NutrientLogEntry[] {
  return currentData.nutrientLog || []
}

// 复习发生时累加当日计数；kind='new' 表示首次复习（新卡），否则为再次复习。
export function incrementDailyReviewCount(kind: 'new' | 'review'): void {
  const c = getDailyReviewCounts()
  if (kind === 'new') c.newCount += 1
  else c.reviewCount += 1
  scheduleSave()
}