import { App } from 'obsidian'
import { IHighlightBlocksPlugin } from '../../../types.ts'
import { HighlightBlock } from '../../../types.ts'
export interface HealthMetrics {
  ageScore: number
  obesityScore: number
  completenessScore: number
  updateScore: number
  ratingScore: number | null
  referenceCount: number
  referenceBonus: number
  healthScore: number
  ageStage: string
  obesityLevel: string
  obesityLabel: string
  completenessLevel: string
  completenessLabel: string
  updateLevel: string
  ratingLevel: string
  referenceLevel: string
}

export interface CommunityData {
  name: string
  population: number
  avgHealth: number
  avgAge: number
  avgWordCount: number
  completeness: number
  agingCount: number
  fatCount: number
  noTagCount: number
  excellentCount: number
  newbornCount: number
  oneStarCount: number
  neverUpdatedCount: number
  homelessCount: number
  departedCount: number
  message: string
  blocks: HighlightBlock[]
}

export interface SimilarityGroup {
  similarity: number
  blocks: HighlightBlock[]
}

export interface OperationRecord {
  id: string
  type: 'archive' | 'trim' | 'tag' | 'rate' | 'theme' | 'edit'
  description: string
  timestamp: number
  affectedBlocks: string[]
  backup: { [key: string]: Partial<HighlightBlock> }
}

export interface ConfirmDialogProps {
  title: string
  message: string
  affectedCount: number
  examples: string[]
  onConfirm: () => void
  onCancel: () => void
  plugin: IHighlightBlocksPlugin
  showDontAskAgain?: boolean
}

export interface CacheData {
  lastUpdated: number
  overallHealth: number
  population: number
  communityCount: number
  townAge: number
  weather: 'sunny' | 'cloudy' | 'rainy' | 'snowy'
  weatherEmoji?: string
  weatherName?: string
  weatherDescription?: string
  temperature?: number
  temperatureDesc?: string
  windDesc?: string
  windLevel?: number
  avgAge: number
  avgWordCount: number
  completeness: number
  updateScore: number
  tagCoverage: number
  ratingAvg: number
  ratedCount: number
  unratedCount: number
  excellentCount: number
  excellentResidentsCount?: number
  distressedResidentsCount?: number
  homelessCount: number
  agingCount: number
  fatCount: number
  communities: CommunityData[]
  distressedResidents: DistressedResident[]
  honorWall: HonorItem[]
  healthSnapshots: HealthSnapshot[]
  similarityGroups: SimilarityGroup[]
  /** F5：温柔态标记。连日低落/忧郁占比偏高时为 true，仅用于小镇视图软化文案，不影响记忆森林 */
  tenderMode?: boolean
  signature?: string
  greeting?: string
  daysSinceVisit?: number
  dailySnapshots?: Array<{ date: string; newBlocks: number; healthScore?: number }>
}

export interface DistressedResident {
  block: HighlightBlock
  metrics: HealthMetrics
  message: string
  hasDefect?: boolean
  /** 进入「需要帮助的居民」的原因，用于卡片徽标与快捷筛选 */
  reason?: 'lowHealth' | 'defect' | 'thin' | 'empty'
  /** 重点关注：完整度=0 且 正文字数=0（档案完全为空的最危急居民），排序置顶并红色警示 */
  isCritical?: boolean
}

export interface HonorItem {
  date: string
  title: string
  description: string
}

export interface HealthSnapshot {
  date: string
  overallHealth: number
  population: number
  /** 优质居民数（2026-10-24 起写入；旧快照无此字段） */
  excellentCount?: number
  }





export type { SeasonData } from './utils/season'

/** 小镇居民视图的五页（2026-11-09 S2：一条 2000 行的长页拆成纵向 tab） */
export type TownPage = 'plaza' | 'help' | 'community' | 'academy' | 'archive'

/** 小镇居民视图内互斥的弹窗标识（2026-11-09 S1c：16 个 show* 布尔收敛成这一个注册表） */
export type TownModalId =
  | 'examReport'
  | 'settings'
  | 'residentRoster'
  | 'residentDetail'
  | 'weatherDetail'
  | 'happinessDetail'
  | 'communityDetail'
  | 'ratingStats'
  | 'imageReport'
  | 'eventDetail'
  | 'inbox'
  | 'confirmDialog'
  | 'growthDiary'
  | 'mayorSearch'

export interface ThankYouMessage {
  id: string
  fromBlockId: string
  fromTitle: string
  content: string
  timestamp: number
  read: boolean
}

export interface MayorLog {
  id: string
  date: string
  title: string
  content: string
  type: 'event' | 'message' | 'reminder'
}

export interface HealthSettings {
  autoCheckInterval: '6h' | '12h' | '24h'    // 自动体检频率
  showWeatherCard: boolean                     // 天气卡片开关
  autoImageDetection: boolean                  // 影像科自动检测
  maxDistressedDisplay: number                 // 需要帮助居民显示数量(1-10)
  visualStyle: 'anime' | 'minimal'             // 视觉风格
  batchConfirmDialog: boolean                  // 批量操作确认弹窗
  lowCompletenessThreshold: number             // 完整度低阈值(35-100)
  ratingReminder: boolean                      // 评分提醒
  excellentCompletenessCheck: boolean          // 优质居民完整度强制检查
  showResidentSquare: boolean                  // 趣味功能：居民广场
  showTownMail: boolean                        // 趣味功能：小镇邮局
}

export interface Props {
  app: App
  plugin: IHighlightBlocksPlugin
  blocks: HighlightBlock[]
  isMobile?: boolean
}

/** 成长日记条目（由 generateGrowthDiary 生成） */
export interface GrowthRecord {
  date: string
  healthScore: number
  change: number
  milestone?: string
}

/** 居民关系计算结果（calculateResidentRelationships 返回） */
export interface ResidentRelationship {
  relatedBlocks: Array<{
    block: HighlightBlock
    similarity: number
    relationshipType: 'commonTag' | 'reference' | 'neighbor'
  }>
}

export type ResidentVariant = 'citizen' | 'distressed' | 'excellent'
export type ResidentSubType = 'citizen' | 'critical' | 'lowmood' | 'defect' | 'quality' | 'highmood'

export interface ResidentSubStyle {
  emoji: string
  label: string
  bar: string        // 顶部语义色进度条
  ring: string       // 胸像徽章描边
  avatarBg: string   // 胸像徽章底
  chipBg: string     // 徽标底
  chipFg: string     // 徽标字
}
