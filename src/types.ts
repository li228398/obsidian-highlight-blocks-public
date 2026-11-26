import type { App } from 'obsidian'

export interface BlockReference {
  blockId: string
  filePath: string
  lineNumber: number
  context?: string
}

// 用户评分类型（1-3星）
export type UserRating = 1 | 2 | 3

/**
 * 卡片状态（C2）：一张卡的明确生命周期。
 * 存在 `dynamic-data.json` 的 BlockMeta.status 里，**不写 markdown**——
 * 所以老库零迁移成本：没有 status 的卡一律走 inboxService 的派生规则。
 */
export type CardStatus = 'inbox' | 'digested' | 'evergreen' | 'archived'

/** 问题台（T7）：问题的三种状态。`dead` = 死胡同（承认想不通，但留着不删） */
export type SolveState = 'open' | 'answered' | 'dead'

/** 问题台（T7）：同一问题的多个候选答案里，主线 / 分支 */
export type BranchState = 'main' | 'branch'

export const CARD_STATUS_LIST: CardStatus[] = ['inbox', 'digested', 'evergreen', 'archived']

export const CARD_STATUS_META: Record<CardStatus, { label: string; icon: string; desc: string; color: string }> = {
  inbox: { label: '待消化', icon: '📥', desc: '刚摘下来，还没想好怎么用', color: 'var(--interactive-accent)' },
  digested: { label: '已消化', icon: '✅', desc: '已经读过/整理过，进入正常流通', color: 'var(--text-muted)' },
  evergreen: { label: '常青', icon: '🌲', desc: '长期有效、值得反复回看', color: 'var(--color-green)' },
  archived: { label: '归档', icon: '📦', desc: '暂时用不到，但不删', color: 'var(--text-faint)' },
}

// 高亮块核心数据结构
export interface HighlightBlock {
  // 唯一标识符（格式：hl-{timestamp}-{randomString}）
  id: string
  
  // 内容相关
  content: string
  /** 标题。用户没设时由扫描合并层用「正文首行」兜底（不写 data.json）。
   *  「用户是否真的设了标题」一律走 core/blockTitle 的 hasUserTitle()，不要直接判空。 */
  title?: string
  /** title 是否为「正文首行自动兜底」的派生值（扫描时计算，随块缓存往返，不写 data.json）。
   *  true=兜底、false=用户标题、undefined=老缓存（用 hasUserTitle 的派生推断兜底）。 */
  titleAuto?: boolean
  note?: string
  
  // 来源信息
  filePath: string
  fileName: string
  lineNumber?: number  // 可选，Obsidian编辑时行号容易变化
  
  // 分类信息
  tags: string[]           // 标签：可以有多个，用于细粒度分类
  theme?: string           // 主题（分组）：唯一的，用于粗粒度分组，每个块只能属于一个主题
  
  // 时间戳（毫秒）
  createdAt: number
  updatedAt: number
  lastAccessedAt: number | null
  fileModifiedAt: number
  lastModifiedAt: number
  
  // 复制统计
  copiedCount: number
  lastCopiedAt: number | null
  
  // 引用统计
  referenceCount: number
  references?: BlockReference[]
  
  // 状态
  isFavorite: boolean
  isStar?: boolean          // 星标（收藏的上位；与 isFavorite 互斥；上限见 starMaxCount）
  
  // 更新统计
  updateCount?: number
  
  // 用户评分（1-3星，可选）
  userRating?: UserRating
  /** 卡片状态（C2）。存 dynamic-data.json，未设置时由 inboxService 派生。
   *  字段名用 cardStatus 而非 status：后者已被记忆森林的身份类型占用（见 BlockStatus） */
  cardStatus?: CardStatus

  // 计划引用（轻量级，不依赖标签，可在随机漫游/卡片上一键标记）
  planToCite?: boolean

  // ===== 问题台（T7）=====
  // 全部存 dynamic-data.json，**不写 markdown**（同 cardStatus 思路），所以老库零迁移成本。
  /** 这张卡是一个「问题」（一个具体疑问），答案挂到它下面 */
  isQuestion?: boolean
  /** 问题状态：待答 / 有答案 / 死胡同（想不通，先埋了，不再占注意力） */
  solveState?: SolveState
  /** 作为答案时指向所属问题块 id —— **一答案只认一个问题**（改绑要先解绑） */
  parentBlock?: string
  /** 一个问题的多个候选答案里，谁是主线、谁是分支 */
  branchState?: BranchState
  /** 该问题的首选答案（同一问题最多一个 best） */
  best?: boolean
  /** 路标：从另一个问题跳过来的提示，写一句人话（如「这个问题和『延迟满足』是一回事」） */
  signpost?: string
  /** 路标被回看的次数：用来验证"哪条路真的被走过"，而不是又造一个指标 */
  signpostViews?: number
  /** 跨问题路标（2026-11-01）：这个问题和另一个问题其实是一回事 —— 存目标问题块 id。
   *  与 `signpost` 的区别：`signpost` 是给答案写的**一句话**，这个是指向**另一个问题**的指针。 */
  signpostTo?: string

  /** 待回收：人工排定的「未来可能删掉」标记（视图内块菜单里打标）。
   *  只写 dynamic-data.json，不碰 markdown；回收站「清理候选」页把它单独列在最前。 */
  pendingRecycle?: boolean

  // 居民日记（用户随笔，按块持久化于 highlight-blocks-data）
  diary?: DiaryEntry[]

  // 居民履历事件（用户操作时间线，按块持久化于 highlight-blocks-data）
  lifeEvents?: LifeEvent[]

  // ===== 以下字段长期在使用但一直没声明（类型门禁专项 A 批补齐，2026-10-24）=====
  /** 内容指纹（扫描期计算，用于增量比对；不写 data.json） */
  contentHash?: string
  /** 记忆森林状态快照（由 MemoryEcoView 写入；历史字段多，先宽松收敛） */
  meta?: Record<string, any>
  /** 复习次数（与 meta.reviewCount 同步，供列表层免解包读取） */
  reviewCount?: number
  /** 扫描期临时挂上的源文件引用（不落盘，仅内存） */
  file?: any
}

// 居民日记条目（用户为某位居民写下的随笔/心里话）
export interface DiaryEntry {
  id: string
  text: string
  createdAt: number
}

// 居民履历事件类型（用于「修订时间线」）
export type LifeEventType = 'born' | 'tag' | 'rating' | 'diary' | 'edit' | 'merge' | 'visit' | 'source'

export interface LifeEvent {
  ts: number
  type: LifeEventType
  label: string
}

// 块索引（用于快速查找）
export interface BlockIndex {
  blockId: string
  filePath: string
  lineNumber: number
}

// 文件扫描记录
export interface FileScanRecord {
  filePath: string
  lastModified: number
  scanTime: number
  ctime?: number  // 文件创建时间（v5.37 新增，用于按文档创建日期浏览）
}

// 视图模式
export type ViewMode = 'flomo' | 'browse' | 'report' | 'cardReview' | 'health' | 'referenceManager'

// 排序字段
export type SortBy = 'createdAt' | 'updatedAt' | 'copiedCount' | 'fileName'

// 时间筛选
export type TimeFilter = 'all' | 'today' | 'week' | 'month' | 'year'

// 热力图设置（已废弃：阈值迁移至通用注册表 metricThresholds['flomo-heatmap']，保留字段仅作兼容）
export interface HeatmapSettings {
  level1: number
  level2: number
  level3: number
  level4: number
}

// 数据分级阈值用户覆盖（通用注册表）
export interface MetricThresholdOverride {
  levels: { label: string; bound: number }[]
}

// 主题渐变色配置
export interface ThemeGradient {
  start: string   // 顶部颜色
  middle?: string // 中间颜色（可选）
  end: string     // 底部颜色
}

// 样式模板属性覆盖（可选，用于微调模板的某个属性）
export interface TemplateOverrides {
  bgGradient?: string
  blurAmount?: string
  boxShadow?: string
  boxShadowHover?: string
  borderRadius?: string
  titleBg?: string
  titleColor?: string
  titleBorder?: string
  contentColor?: string
  beforeContent?: string
  beforeStyle?: string
  afterContent?: string
  afterStyle?: string
}

// 卡片风格（Card Skin）设置：视图内 / 文档内可分别指定，null = 原生默认样式。
// 只影响卡片的材质 / 圆角 / 阴影 / 边框 / 文字色，不影响顶部主题色条的主题色映射。
export interface CardStyleSettings {
  /** 视图内（高亮块视图 / 侧栏 / 各类弹窗）卡片风格 id */
  viewSkinId: number | null
  /** 文档内（Obsidian callout）高亮块风格 id */
  docSkinId: number | null
}

// 主题配置（增强版）
export interface ThemeConfig {
  name: string                    // 主题名称，如 "联邦"
  color: string                  // 主色，如 "#8b5cf6"
  icon?: string                  // 可选图标，如 "📖"
  description?: string           // 可选描述
  gradient?: ThemeGradient       // 可选渐变色配置
  
  // 卡片风格（Card Skin）绑定：按主题分别指定视图内 / 文档内风格，取代旧的单值 templateId。
  // viewSkinId / docSkinId 为 Card Skin id（1-25），null/undefined = 跟随全局 cardStyle 兜底（默认原生）。
  viewSkinId?: number | null
  docSkinId?: number | null

  // 【已废弃】旧版单值模板绑定（v5.19.0），被上面的 viewSkinId/docSkinId 取代，仅保留解析兼容。
  templateId?: number | null
  
  // 模板覆盖（v5.20.0 新增，推荐） - 替换原来的独立字段
  templateOverrides?: TemplateOverrides
  
  // 【已废弃】旧版独立覆盖字段（v5.19.0）- 向后兼容，请使用 templateOverrides
  // 以下字段在旧版数据中可能存在，解析时会被合并到 templateOverrides
  bgGradient?: string
  blurAmount?: string
  boxShadow?: string
  boxShadowHover?: string
  borderRadius?: string
  titleBg?: string
  titleColor?: string
  titleBorder?: string
  contentColor?: string
  beforeContent?: string
  beforeStyle?: string
  afterContent?: string
  afterStyle?: string
}

// 主题 CSS 变量接口（用于动态生成）
export interface ThemeCSSVariables {
  name: string
  selectorName: string  // CSS安全的选择器名称(空格替换为-,特殊字符移除)
  color: string
  rgb: string
  icon: string
  gradient?: ThemeGradient
  className: string  // 用于 CSS 选择器，如 "theme-联邦"
}

// ===== 阶段 2.3：保存的搜索（智能文件夹）=====
export interface SavedFilterRow {
  id: string
  op: 'AND' | 'OR' | 'NOT'
  type: string
  value: string
  value2?: string
  withinDays?: number
}

export interface SavedSearchRanges {
  createdStart: string
  createdEnd: string
  editedWithin: number
  wcMin: string
  wcMax: string
}

export interface SavedSearch {
  id: string
  name: string
  query: string
  filters: SavedFilterRow[]
  ranges: SavedSearchRanges
  pinned?: boolean
  createdAt: number
}

// 插件设置
export interface PluginSettings {
  // 标签颜色映射
  tagColors: Record<string, string>

  // 离线包（高亮块镜像）：启动后自动导出一次；是否包含精简文档
  snapshotAutoExport?: boolean
  snapshotIncludeDocs?: boolean
  // 精简文档：块前后各取几行（默认 10）
  snapshotContextLines?: number
  // 编辑后延迟多少分钟自动导出（0 = 关闭，默认 10）
  snapshotIdleMinutes?: number

  // 阶段 2.2：标签别名 / 同义词（别名 → 规范标签）
  tagAliases?: Record<string, string>

  /** 命名空间标签根（2026-11-10）：展示标签树 / 领域统计时从一级剥掉的前缀，可多根。
   * 只影响展示，不改写块数据；空数组 = 保留原始层级。 */
  tagNamespaceRoots?: string[]
  // 阶段 2.3：保存的搜索（智能文件夹）
  savedSearches?: SavedSearch[]
  
  // 主题配置列表
  themes: ThemeConfig[]

  // 卡片风格（视图内 / 文档内分别设置，null = 原生默认）
  cardStyle?: CardStyleSettings
  // 旧版样式模板 id（1-25）是否已迁移到 Card Skin id（1-20），一次性标记
  skinMigrationDone?: boolean

  // 默认主题
  defaultTheme: string
  
  // UI设置
  showSidebar: boolean
  viewMode: ViewMode
  /** 启动 Obsidian 时是否自动弹出「今日战线」模态（默认关闭，需手动从侧边图标/命令打开） */
  frontlineAutoOpen?: boolean
  /** 时光档案保留天数：memory-logs 与 view-dwell 超期日文件统一裁剪（默认 180，防膨胀） */
  archiveRetentionDays?: number
  
  // 扫描设置
  enableIncrementalScan: boolean
  scanInterval: number
  /** 扫描记录上限：仅保留最近 N 个文件的 mtime（超出的旧文件每次启动重扫）。默认 2000，设置页可自定义。 */
  scanRecordsLimit?: number
  
  // 显示设置
  showRelativeTime: boolean
  defaultSort: SortBy
  
  // 热力图设置（已废弃，仅兼容旧数据）
  heatmap: HeatmapSettings

  // 数据分级阈值用户覆盖（通用注册表）：id -> { levels }
  metricThresholds?: Record<string, MetricThresholdOverride>
  
  // 每日回顾（F 功能：今日回顾横幅 + 随机漫步 + 每日懒触发推送）
  enableDailyReview: boolean      // 是否启用每日回顾推送
  dailyReviewCount: number        // 横幅/推送展示的旧块数量
  lastDailyReviewDate: string     // 上次已推送的本地日期 YYYY-MM-DD（跨日去重）

  // 标签候选范围：默认（false）创建/编辑高亮块仅用「高亮块内所有标签」
  // （并集，任一高亮块用过的标签都算，不含 Obsidian 全库其它笔记的标签）；
  // 开启（true）后改用 Obsidian 仓库的全库标签（含其它笔记的标签）。
  useVaultAllTags: boolean

  // FSRS review-algorithm tunables (Phase 1+2)
  fsrsRequestRetention: number
  fsrsWeights: number[]

  // 记忆森林 · 冻土四层阈值：掉落满 N 天进浅 / 中 / 深 / 底层（天）。
  // 缺省走 GLACIER_SINK_DEFAULT（30/60/120/180）；越界、脏数据、非递增一律由 resolveGlacierSinkDays 兜住。
  glacierSink?: { shallow: number; mid: number; deep: number; bottom: number }

  // 记忆森林 · 瘦身（§14.2 ①）：哪些区块默认收起（key → 是否收起）。缺省 { fruit: true }。
  // 用户点标题即可切换，选择存这里 —— 满足"设置里能开回来的才允许默认关"。
  forestCollapsed?: Record<string, boolean>

  // 记忆森林 · 复习卡「先回忆后揭晓」（2026-11-16）：默认 false = 保持"直接看全文"的旧习惯。
  // 开了之后普通复习卡也先遮住正文，点「揭晓答案」/ 按空格才出现评分按钮（批量复习屏本来就遮内容）。
  reviewRecallFirst?: boolean

  // 回收站 · 半自动清理门槛（2026-11-16）：在回收站里待满 N 天的记录，可一键**勾选**（不删除）。
  // 0 = 关闭（默认）。只接受 30/60/90/180/365，其余脏值一律归 0；删除永远由用户确认。
  recycleCleanupDays?: number

  // 矿脉推荐线档位（2026-11-12 HB-12 阶段二）：严格 = 只留过线段，均衡 = 默认补 12 条，宽松 = 补到 30 条
  mineStrictness?: 'strict' | 'balanced' | 'loose'

  // 富矿体检阈值覆盖（2026-11-11 HB-10）：正数 = 手填，缺省 / 0 / 负数 = 按库字数分布自适应。
  // 只影响「矿脉 → 富矿体检」的筛选与文案，不改任何块数据。
  veinThresholds?: { longWords?: number; activeMinWords?: number; activeDays?: number; activeMaxBlocks?: number }

  // 知识田野布局
  fieldManorLongCardMode: 'expand' | 'collapse-long'   // 长卡片：完全展开 / 超长折叠
  fieldManorFieldLayout: 'full' | 'collapsible' | 'virtual'   // 田野区布局：完全展开 / 可折叠 / 虚拟滚动
  fieldManorPastureLayout: 'full' | 'collapsible' | 'virtual' // 牧场区布局
  /** 大河田野卡片密度：compact 紧凑 / cozy 标准 / comfortable 宽松（默认标准） */
  fieldManorCardDensity?: 'compact' | 'cozy' | 'comfortable'
  fieldManorDefaultRipenDays?: number   // 成熟作物默认入牧场天数（牧场界面不单独设置时生效；0 = 关闭）

  // 牧场区「优」知识入池规则（用户可配置哪些条件算「优」及阈值）
  pastureRuleRating?: boolean    // 评分达到阈值即算「优」
  pastureRuleFavorite?: boolean  // 已收藏即算「优」
  pastureRuleRef?: boolean       // 被引用达到阈值即算「优」
  pastureRuleFruit?: boolean     // 记忆森林已采摘果实即算「优」
  pastureRuleHealth?: boolean    // 健康分达到阈值即算「优」
  pastureRuleStar?: boolean      // 已星标即算「优」（星标与收藏互斥）
  pastureRatingThreshold?: number  // 评分阈值（默认 3）
  pastureRefThreshold?: number     // 被引用阈值（默认 2）
  pastureHealthThreshold?: number  // 健康分阈值（默认 85）
  starMaxCount?: number           // 星标上限（默认 100，确保稀缺性）

  // 工坊文章库/写作台文档所在文件夹（文章产物与写作台管理），默认「田野牧场/文章库」
  workshopFolder?: string

  // 闪念/灵感笔记（Memoria 纯文本）存放文件夹，默认「Memoria」
  memoriaFolder?: string
  // 删除闪念是否进入回收站 _trash.md（软删除），默认 true
  memoriaSoftDelete?: boolean

  // 集市「快速归入 / 归入方向」按钮的方向选项（用户可配置）
  directionTags?: string[]

  // 溪流与地层（随机漫游模态）设置
  streamCount?: number           // 每次溪流随机漫游抽取的块数量（默认 10，1–50）
  streamHistoryLimit?: number    // 大海缓存的溪流 session 上限（FIFO，默认 20）

  // 我的用户画像页（Topography）置顶主题：用户手动置顶的主题名列表
  topoPinned?: string[]

  // 灯塔（Lighthouse）高级搜索设置
  lighthouseWeights?: { keyword: number; semantic: number; recency: number; title: number }
  lighthouseTopN?: number   // 结果集上限（默认 50，大库友好）
  lighthouseDimension?: 'created' | 'edited'   // 语义时间轴维度：按创建 / 编辑

  // 命令可见性：被隐藏（不注册到命令面板）的命令 id 列表
  hiddenCommands?: string[]
  // 功能导航「常用固定」：被用户星标到常用区的条目 key（视图=view:<type>，命令=cmd:<id>）
  hubPinned?: string[]

  // ===== 笔记管家（原虚拟朋友「阿序」）=====
  /** 名字，默认「笔记管家」 */
  friendName?: string
  /** 默认姿态 */
  friendMode?: 'companion' | 'teacher' | 'casual'
  /** 是否显示关键词兜底输入框（第 3 批接入，先留开关） */
  friendShowInput?: boolean
  /** 单场会话最大轮次 */
  friendSessionBudget?: number
  /** 是否已完成首次见面三问 */
  friendOnboarded?: boolean

  // ===== 以下开关长期存在于设置页与默认值里，但接口一直漏声明（类型门禁 A 批，2026-10-24）=====
  /** 是否启用分片存储（block-store 分片） */
  enableSharding?: boolean
  /** 是否启用闪念（Memoria）视图 */
  enableViewMemo?: boolean
  /** 知识田野是否隐藏高级模块（简化界面） */
  fieldManorHideAdvancedModules?: boolean
  /** 计划引用是否锁定（锁定后随机漫游不自动改写计划引用） */
  plannedRefsLock?: boolean
}

// 辅助类型：可选的高亮块更新数据
export type PartialBlockUpdate = Partial<Pick<HighlightBlock, 'content' | 'title' | 'note' | 'tags' | 'theme'>>

// 辅助类型：块元数据（用于JSON序列化）
export interface BlockMetadata {
  id: string
  tags?: string[]
  theme?: string
  title?: string
  note?: string
}

// 辅助类型：排序配置
export interface SortConfig {
  field: SortBy
  order: 'asc' | 'desc'
}

// 视图状态管理
export interface ViewState<T> {
  isLoading: boolean
  isError: boolean
  error?: string
  data?: T
}

// 空状态类型
export type EmptyStateType = 'no-data' | 'search-no-result' | 'filter-no-result' | 'favorites-no-data'

// 删除的块记录（搬离的居民）
export interface DeletedBlockRecord {
  id: string;
  /** 被删除块所属文档路径，用于数据维护面板「恢复到原文档」 */
  filePath?: string;
  title: string;
  content: string;
  theme: string;
  tags: string[];
  createdAt: number;
  deletedAt: number;
  deletedBy?: string;
  farewellMessage?: string;
}

// ===== 记忆生态（MemoryEcoView）核心类型（原定义于 components/MemoryEcoView/types，上移至此以解 core→components 反向依赖）=====
export type LeafState = 'bud' | 'leaf' | 'flower' | 'fruit' | 'yellow' | 'litter' | 'tundra'

/**
 * 块身份（唯一）：2026-10-16 起作为 `MemoryMeta.currentState` 的取值，替代过去
 * "成长阶段与逾期状态混在一口锅"的旧 LeafState。
 * 顺序即优先级：冻结 → 苔原中转 → 掉落 → 松动 → 树上{精品/优质/普通} → 嫩芽。
 *
 * 定义在 src/types.ts（与 LeafState 同层）是为了不制造 components → core 的反向依赖
 * （记忆生态类型当年就是为此上移的）；展示配置 STATUS_CONFIG 仍在 MemoryEcoView/types.ts。
 * 成长阶段（绿叶/开花/果实）不再是身份，由 getGrowthStage(meta) 现算。
 */
export type BlockStatus = 'frozen' | 'thaw' | 'fallen' | 'loose' | 'prime' | 'excellent' | 'normal' | 'bud'

// 复习事件日志：每次复习记录一条事件；上限裁剪避免 data.json 膨胀。
export interface ReviewEvent {
  blockId: string
  ts: number                          // 复习发生时间戳(ms)
  rating: number                      // 1=Again 2=Hard 3=Good 4=Easy（FSRS 量纲）
  kind: 'new' | 'review' | 'learning' | 'relearning'  // 复习时卡片所处阶段
  lapse: boolean                      // 是否真遗忘（仅 Review→Again 计）
  preState?: BlockStatus             // 复习「前」的**身份**（2026-10-16 起；老数据里可能是旧 LeafState，读取方已做兼容）
  preCategory?: 'yellow' | 'litter' | 'ice' | 'other'  // 复习「前」的预警类别：黄叶/落叶/冰叶/其他
  intervalAfterDays?: number          // 复习后下次间隔（天；学习中卡为分钟/1440，可省略）
}

// ===== 田野牧场（Field Manor）核心类型（原定义于 components/field-manor/model，上移至此以解 core→components 反向依赖）=====
export interface WorkshopRecord {
  id: string; title: string; time: number; blockIds: string[]; file: string
  /** 短文产物写入闪念后的精确定位信息（date_time_startLine / 年文件路径 / 行号）。
   *  有了它，工坊产物卡就能「在闪念中定位」，不必再靠标题字符串反查正文。 */
  memoriaId?: string
  memoriaPath?: string
  memoriaLine?: number
}
export interface PlannedRef { blockId: string; directions: string[]; docPath?: string }
export interface RipeMark { id: string; at: number }

/** 写作台每日写作统计（快照法） */
export interface WritingStats {
  goalDaily: number
  todayDate: string
  todayBaseline: number
  todayWritten: number
  history: { date: string; written: number }[]
  lastTotal: number
  docGoals?: Record<string, number>
}

export interface PastureData {
  moodLog: { date: string; mood: string }[]
  achievements: string[]
  taskDoneIds: string[]
  workshopHistory: WorkshopRecord[]
  archivedIds: string[]
  /** 最近丢弃（初筛觉得无价值直接丢出田野区）：保留 7 天可在谷仓找回 */
  discarded: { id: string; at: number }[]
  plannedRefs: PlannedRef[]
  /** 田野区「标记成熟」：id + 标记时刻（用于定时自动入牧场） */
  ripeMarks: RipeMark[]
  /** 手动/田野晋升入牧场的卡（与五条件自动入池并集） */
  pastureIds: string[]
  /** 用户从牧场移出后加入黑名单：满足条件也不再自动入池 */
  pastureExcluded?: string[]
  /** 牧场·二次筛选确认：用户手动判定「这张已过第二遍手，沉淀为优质」。
   *  自动入栏 / 田野晋升只代表进了池子，不等于审过，因此默认全部为待确认。 */
  pastureCurated?: string[]
  /** 田野区手动挑选进任务台的卡 */
  fieldPicked: string[]
  /** 成熟标记满 N 天自动进入牧场；0 = 关闭 */
  autoRipenDays: number
  /** 写作台：写作字数统计 */
  writingStats?: WritingStats
  /** 写作台：按文档的今日字数快照 */
  docWritingStats?: Record<string, { date: string; baseline: number; today: number }>
  /** 牧场→加工区：已送入加工坊原料队列的卡 */
  workshopQueue: { id: string; at: number }[]
  /** 工坊「自动入坊」标记：id + 标记时刻（normalizePasture 会回写，故在类型上登记） */
  workshopMarks?: { id: string; at: number }[]
  /** 成熟标记满 N 天自动进工坊；0 = 关闭 */
  autoWorkshopDays?: number
  /** 堆肥休眠：用户已重生的卡 */
  rebornIds: string[]
  /** 谷仓堆肥：养分词库 */
  compostLexicon?: string[]
  /** 批量翻阅·稍后暂存 */
  skippedIds?: string[]
  /** 渔场·鱼缸 */
  fishTank?: { id: string; at: number }[]
  /** 渔场·放生记录 */
  releasedFish?: { id: string; at: number }[]
  /** 渔场·已忽略发现项 */
  ignoredDiscoveries?: string[]
  /** 集市·预设归入方向库 */
  presetDirs?: string[]
  /** 写作台·文章合集/分组 */
  folderGroups?: string[]
  /** 渔场·标签同义词映射表 */
  synonymMap?: Record<string, string[]>
  /** ⑩ 知识占卜 */
  oracleDate?: string
  oracleCardId?: string
  /** ⑧ 每日耕作 */
  tillStreak?: number
  tillLastDate?: string
  tillCardId?: string
  tillDoneDate?: string
  /**
   * T5.1 事件表：只记"发生过的流转"，追加式，不存派生结果。
   * 为什么要它：存量比算不出"本周通过率"——`pastureCurated` 只有"现在过没过"，
   * 没有"哪天过的"，所以周口径分母只能靠翻历史。这里补上时间线。
   */
  events?: FlowEvent[]
  /** T6.1 水情三态（下一次切换受 3 天冷却约束，所以要落盘） */
  waterState?: 'flood' | 'normal' | 'dry'
  /** 上次水情写入时刻（ms），冷却判据 */
  waterChangedAt?: number
}

/** 一次流转事件。`park`/`recover` 记了但暂不参与算率（留给 T6 水情与 T7 问题台）。 */
export interface FlowEvent {
  k: 'gate1' | 'gate2' | 'release' | 'park' | 'recover' | 'used'
  /** 块 id（不带 hl- 前缀，与其它 state 字段一致） */
  id: string
  /** 发生时刻（ms） */
  at: number
}

/**
 * 插件公共接口（原定义于 views/index.tsx，上移至此避免 components 反向依赖 views）。
 * 由 main.tsx 的 HighlightBlocksPlugin 实现，视图/组件/service 以最小面引用插件能力。
 */
export interface IHighlightBlocksPlugin {
  settings: any
  blocks: HighlightBlock[]
  dataVersion: number
  app: App
  getAllTags(): string[]
  createTheme(name: string, color: string, viewSkinId?: number | null, docSkinId?: number | null): Promise<{ success: boolean; message: string }>
  updateThemeColor(name: string, color: string): Promise<{ success: boolean; message: string }>
  updateThemeSkin(name: string, scope: 'view' | 'doc', skinId: number | null): Promise<void>
  updateGlobalSkin(scope: 'view' | 'doc', skinId: number | null): Promise<void>
  renameTheme(oldName: string, newName: string): Promise<{ success: boolean; message: string }>
  deleteTheme(name: string): Promise<{ success: boolean; message: string }>
  updateBlockInFile(blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string): Promise<void>
  openFileAtLine(filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string): Promise<void>
  editBlock(blockId: string): Promise<void>
  /** 永久删除一张卡片（同时记录记忆日志） */
  deleteBlock(blockId: string): Promise<void>
  mergeTwinBlocks(aId: string, bId: string): Promise<void>
  loadData(): Promise<any>
  saveData(data: any): Promise<void>
  activateWritingDeskView(): Promise<void>
  activateMemoriaView(): Promise<void>
  toggleStar(blockId: string): Promise<void>
  togglePlanToCite(blockId: string): Promise<void>
  /** 设置卡片状态（C2）；传 undefined = 清除显式状态，回落到主题派生 */
  setCardStatus(blockId: string, status: CardStatus | undefined): Promise<void>
  /**
   * 问题台（T7）：写问答相关动态字段。
   * **只进 dynamic-data.json，不碰 markdown** —— 正文里不留任何痕迹，老库零迁移。
   * 传 `undefined` 表示清除该字段（解绑就是传 `parentBlock: undefined`）。
   */
  setBlockQA(blockId: string, patch: Partial<{
    isQuestion: boolean
    solveState: SolveState | undefined
    parentBlock: string | undefined
    branchState: BranchState | undefined
    best: boolean
    signpost: string | undefined
    signpostViews: number
    signpostTo: string | undefined
  }>): Promise<void>
  openQuickCapture(target?: 'inbox' | 'memoria'): void
  updateViews(force?: boolean): Promise<void>
  /** 编辑块时的可用主题（含临时主题，供 ThemeCombobox 用） */
  getAvailableThemesForEditor(): { name: string; color: string; templateId?: number }[]
  /** 编辑块时的可用标签（库标签 + 当前块标签，去重） */
  getAvailableTagsForEditModal(): string[]
}