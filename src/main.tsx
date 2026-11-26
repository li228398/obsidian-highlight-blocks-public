import './styles.css'
import { 
  App, 
  Editor, 
  MarkdownView, 
  Modal, 
  Menu,
  Notice, 
  Plugin, 
  TFile,
  TAbstractFile,
  WorkspaceLeaf,
  Platform,
  normalizePath,
  EventRef
} from 'obsidian'
import { insertRefBlocksIntoEditor } from './components/writing-desk/insertRef'
import { dragState } from './components/writing-desk/dragState'
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock, PluginSettings, ViewMode, DeletedBlockRecord, LifeEvent, UserRating, CardStatus, CARD_STATUS_META } from './types'
import { BlockMeta } from './cache/types'
import { RandomRoamModal } from './components/RandomRoamModal'
import { DEFAULT_TAG_COLORS } from './constants'
import { isGeneratedDocPath } from './services/replyDraftService'
import { hasOwnedAnchor } from './core/anchorGuard'
// 从拆分模块导入视图类和设置页
import { 
  HighlightBlocksView, 
  SidebarViewWrapper, 
  MemoryEcoViewWrapper,
  FieldManorViewWrapper,
  WritingDeskViewWrapper,
  MemoriaViewWrapper,
  FlomoViewWrapper,
  ReferenceManagerViewWrapper,
  BrowseViewWrapper,
  HealthCenterViewWrapper,
  StatsViewWrapper,
  StarMapViewWrapper,
  MineViewWrapper,
  GrowthTrajectoryViewWrapper,
  LighthouseSidebarViewWrapper,
  FriendViewWrapper,
  RecycleBinViewWrapper,
  HIGHLIGHT_BLOCKS_VIEW_TYPE,
  HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE,
  MEMORY_ECO_VIEW_TYPE,
  FIELD_MANOR_VIEW_TYPE,
  WRITING_DESK_VIEW_TYPE,
  MEMORIA_VIEW_TYPE,
  FLOMO_VIEW_TYPE,
  REFERENCE_MANAGER_VIEW_TYPE,
  BROWSE_VIEW_TYPE,
  HEALTH_CENTER_VIEW_TYPE,
  STATS_VIEW_TYPE,
  STAR_MAP_VIEW_TYPE,
  MINE_VIEW_TYPE,
  GROWTH_TRAJECTORY_VIEW_TYPE,
  LIGHTHOUSE_SIDEBAR_VIEW_TYPE,
  FRIEND_VIEW_TYPE,
  RECYCLE_BIN_VIEW_TYPE,
  registerViewType,
  VIEW_CATALOG,
  IHighlightBlocksPlugin,
  isMobile
} from './views/index.tsx'
import { showViewSwitcher } from './views/viewSwitcher'
import { openFunctionHub } from './components/FunctionHubModal'
import { HighlightBlocksSettingTab } from './settings/SettingTab'
import { 
  loadSettings, saveSettings, loadBlockData, scanAllFiles, scanModifiedFiles, scanFileForBlocks, scanSingleFile,
  initializeCache, getCacheManager, saveFileBlocksToCache, saveAllBlocksToCache, getBlocksFromCache, migrateToNewCache,
  backfillScanCtime
} from './core/storage'
import { publishSnapshot, scheduleIdleExport } from './cache/snapshotPublisher'
import { scanAndIngestAppUsage, type IngestSummary } from './services/usageIngestService'
import { recordUsage } from './services/usageLogService'
import { setActivePlugin } from './utils/pluginSingleton.ts'
import { getScanService } from './services/scanRunner'
import * as scanService from './services/scanService'
import { generateFarewellMessage as generateFarewellMessageText } from './services/blockText'
import { extractBlockIdFromLink, formatRelativeTime, formatDate, formatDateTimeShort, getThemeColor, blockToCallout, parseCalloutToBlock, themeNameToCalloutSuffix } from './utils/helpers'
import { getTodayString } from './utils/date'
import { renderMarkdownToElement } from './utils/renderMarkdown'
import { countCalloutWords } from './utils/calloutWordCount'
import { removeBlockData, setAnalyticsFileWriter, setPlugin, initAnalyticsStorage } from './core/memory/analyticsStorage'
import { getStyleManager, hexToRgb } from './services/styleManager'
import { updateCalloutStyles } from './services/CalloutStyles'
import { applyCardSkins, removeCardSkins } from './services/cardSkinStyles'
import { LEGACY_TEMPLATE_MAP } from './core/cardSkins'
import { getBlockReferences as getBlockReferencesFromCache, scanAllReferences, getReferenceCounts } from './services/referenceService'
import {
  PosDiagState,
  LocatorDiag,
  resolveFileFromCalloutEl as locResolveFileFromCalloutEl,
  getEditorForPath as locGetEditorForPath,
  getEditorForCallout as locGetEditorForCallout,
  resolveAnchorId as locResolveAnchorId,
  resolveAnchorIdForPostprocessor as locResolveAnchorIdForPostprocessor,
  resolveCalloutBlockId as locResolveCalloutBlockId,
  resolveAnchorIdByReadingFile as locResolveAnchorIdByReadingFile,
} from './services/locationService'
import { BlockService } from './services/BlockService'
import { HighlightsView, HighlightsViewRef } from './views/HighlightBlocksView/HighlightsView'
import { MemoryEcoView, setPlugin as setMemoryEcoPlugin, forceSave } from './components/MemoryEcoView'
import { EditBlockModal } from './components/EditBlockModal'
import { AddBlockModal } from './components/AddBlockModal'
import { ThemeManagementPanel } from './components/ThemeManagementPanel'
import { ExportModal } from './components/ExportModal'
import { DataMaintenanceModal } from './components/DataMaintenanceModal'
import { BlockDynamicData } from './core/dataTypes.ts'
import { LogService } from './utils/logService'
import type { LogEntry } from './utils/logService'
import { runExclusiveData } from './utils/dataLock'
import { withFileWriteLock } from './core/fileLock'
import { configureRecycleBin } from './services/recycleBinStore'
import { setMetricOverrides } from './core/metricThresholds.ts'
import { setRelatedBlocksPlugin, showRelatedBlocksModal } from './components/showRelatedBlocksModal'
import { ThemeTemplatePickerModal } from './components/ThemeTemplatePickerModal'
import { installDiagnostics, uninstallDiagnostics, buildDiagnosticReport, DiagnosticEntry, pushDiagnosticContext, recordDiagnostic, hydrateDiagnosticLog } from './services/diagnosticService'
import { configureDiagnosticLog, loadDiagnosticLog, clearDiagnosticLog, flushDiagnosticLog } from './services/diagnosticStore'
import { waitForViewReady } from './services/viewRegistry'
import { onHighlightChange, emitHighlightChange } from './services/changeBus'
import { markBlockWrite, writeQuietRemaining } from './services/writeWindow'
import { registerHighlightBlockCommands } from './registerCommands'
import { swallow } from './utils/swallow'
import { registerVaultEventHandlers } from './registerVaultEvents'
// 性能计时（诊断面板「⏱ 性能计时」分区）：只做埋点统计，不参与业务逻辑
import { installPerfProbes, markPerf } from './utils/perf'

import { runSelfCheck, buildSelfCheckReport } from './services/selfCheck'
import type { CheckResult, CheckStatus } from './services/selfCheck'
import { getAllTags, getBlockLibraryTags, getBlockLibraryTagCounts, getEditorAvailableTags, getAvailableTagsForEditModal, getAvailableThemesForEditor } from './core/TagGetters'
import { safeTags, safeTheme, normalizeHighlightBlock } from './core/schemaGuards'
import { ErrorBoundary } from './components/ErrorBoundary'
import { QuickCaptureModal } from './components/QuickCaptureModal'
import { createTheme, updateThemeColor, updateThemeSkin, updateGlobalSkin, renameTheme, updateThemeInFiles, deleteTheme, switchCurrentFileTheme, showThemeMigrationDialog } from './services/ThemeController'
import { showRandomRoamModal, showExportModal, showDataMaintenancePanel, showTagManagementPanel, showEditModal, showThemeTemplateModal, showStreamStrataModal, showTopographyModal, showLighthouseModal, showStarMapModal, showInboxModal, showFrontlineModal } from './ModalControllers'
import { INBOX_THEME } from './core/inboxService'
import { initMemoryService, getMemoryService, MemoryLogKind } from './services/memoryService'
import { initFrontlineService, getFrontlineService } from './services/frontlineService'
import { initTimeLetterService, getTimeLetterService } from './services/timeLetterService'
import { initDwellService, getDwellService } from './core/dwell'
import { registerMarkdownProcessors, showCalloutMenu } from './components/MarkdownProcessors'
import { copyText } from './utils/clipboard'
// RenderHighlightBlockMeta 用于渲染高亮块元数据
interface RenderHighlightBlockMeta {
  id?: string
  theme?: string
  title?: string
  note?: string
  tags?: string[]
  createdAt?: number
  copiedCount?: number
  isFavorite?: boolean
}

// 扩展 IHighlightBlocksPlugin 接口，添加主插件类需要的方法
interface IHighlightBlocksPluginFull extends IHighlightBlocksPlugin {
  getBlockDynamicData(blockId: string): Promise<BlockMeta>
  toggleFavorite(blockId: string): Promise<void>
  handleRate(blockId: string, rating: UserRating): Promise<void>
  saveBlockContent(blockId: string, content: string): Promise<void>
  editBlock(blockId: string): Promise<void>
  deleteBlock(blockId: string): Promise<void>
  /** 手动移除已失效（源文件已删除/移动）的块：仅清内存与缓存，不触碰源文件 */
  removeInvalidBlock(blockId: string): Promise<void>
  updateBlockDynamicFields(blockId: string, updates: Partial<Pick<HighlightBlock, "copiedCount" | "lastCopiedAt" | "isFavorite" | "updatedAt" | "planToCite">>): Promise<void>
  togglePlanToCite(blockId: string): Promise<void>
  /** 待回收标记：人工排定「未来可能删掉」，在视图内块菜单里打标/取消（只写 dynamic-data） */
  togglePendingRecycle(blockId: string): Promise<void>
  showTagManagementPanel(): void
  showDailyInspiration(): void
  showRandomRoamModal(blocks?: HighlightBlock[]): void
  showStreamStrataModal(): void
  promptDailyReviewIfNeeded(): void
  /** 高亮块库使用的全部标签（并集，任一高亮块用过都算），小写集合 */
  getBlockLibraryTags(): Set<string>
  /** 高亮块库标签使用计数（并集）：返回 [小写tag, 引用块数] 按块数降序 */
  getBlockLibraryTagCounts(): Array<[string, number]>
  /** 创建/编辑弹窗可用的标签候选：默认返回高亮块库标签（并集），开启「使用库内所有标签」后返回 Obsidian 全库标签 */
  getEditorAvailableTags(): string[]
}

export default class HighlightBlocksPlugin extends Plugin implements IHighlightBlocksPluginFull {
  settings: PluginSettings = {
    tagColors: { ...DEFAULT_TAG_COLORS },
    themes: [],
    // 与 core/storage 的 DEFAULT_SETTINGS 保持一致：缺这两项会让 FSRS 的 requestRetention 变 undefined → 排期 NaN
    fsrsRequestRetention: 0.9,
    fsrsWeights: [],
    // 卡片风格：默认 null = 原生默认外观（可一键切回）
    cardStyle: { viewSkinId: null, docSkinId: null },
    defaultTheme: '',
    showSidebar: true,
    viewMode: 'flomo',
    enableIncrementalScan: true,
    scanInterval: 30000,
    showRelativeTime: true,
    defaultSort: 'createdAt',
    heatmap: {
      level1: 1,
      level2: 2,
      level3: 4,
      level4: 7
    },
    metricThresholds: {},
    enableDailyReview: true,
    dailyReviewCount: 3,
    lastDailyReviewDate: '',
    useVaultAllTags: false,
    fieldManorLongCardMode: 'expand',
    fieldManorFieldLayout: 'full',
    fieldManorPastureLayout: 'full',
    fieldManorCardDensity: 'cozy',
    fieldManorDefaultRipenDays: 7
  }
  private _blocks: HighlightBlock[] = []
  dataVersion = 0
  get blocks(): HighlightBlock[] { return this._blocks }
  set blocks(v: HighlightBlock[]) { this._blocks = v; this.dataVersion++ }
  private view: HighlightBlocksView | null = null
  private blockService?: BlockService
  private themeManagementPanelVisible: boolean = false
  private themeManagementRoot: ReturnType<typeof ReactDOM.createRoot> | null = null
  /** 主题管理面板当前实例（Obsidian 原生 Modal，2026-10-22 起替代手写 fixed 覆盖层） */
  private themeModal: Modal | null = null
  exportRoot: ReturnType<typeof ReactDOM.createRoot> | null = null
  dataMaintenanceRoot: ReturnType<typeof ReactDOM.createRoot> | null = null
  private sidebarView: SidebarViewWrapper | null = null
  private memoryEcoView: MemoryEcoViewWrapper | null = null
  private fieldManorView: FieldManorViewWrapper | null = null
  private writingDeskView: WritingDeskViewWrapper | null = null
  private memoriaView: MemoriaViewWrapper | null = null
  private flomoView: FlomoViewWrapper | null = null
  private starMapView: StarMapViewWrapper | null = null
  private mineView: MineViewWrapper | null = null
  private growthTrajectoryView: GrowthTrajectoryViewWrapper | null = null
  private lighthouseSidebarView: LighthouseSidebarViewWrapper | null = null
  private friendView: FriendViewWrapper | null = null
  private recycleBinView: RecycleBinViewWrapper | null = null
  private healthCenterView: HealthCenterViewWrapper | null = null
  private browseView: BrowseViewWrapper | null = null
  private referenceManagerView: ReferenceManagerViewWrapper | null = null
  private statsView: StatsViewWrapper | null = null
  /** 因「不可见」被跳过刷新的视图 key（字段名），待其重新可见时补刷。见 flushPendingViewRefresh */
  private pendingViewRefresh: Set<string> = new Set()
  private pendingGrowthSection: 'time' | 'growth' | 'record' | null = null
  private debounceTimer: number | null = null
  // [DIAG-P0] 会话内 posAtDOM vs metadataCache.blocks 定位对比计数
  private _posDiag = { total: 0, mismatch: 0, mcNull: 0, mcNoBlocks: 0, mcMiss: 0, textFallback: 0, fail: 0 }
  // [ERR-BLOCK] 解析彻底失败的 callout（无法定位的坏块）结构化列表，供诊断面板查看/定位
  private _posDiagErrors: Array<{ ts: number; file: string; line: number | null; text: string; kind: string }> = []
  private scanThrottleTimer: number | null = null
  private refCountTimer: number | null = null
  private leafRefreshTimer: ReturnType<typeof setTimeout> | null = null
  private lastScanFinishAt: number = 0
  private startupTimer: ReturnType<typeof setTimeout> | null = null
  private timers: ReturnType<typeof setTimeout>[] = []
  // 全局 drag/drop 监听句柄（写作台卡片拖入编辑器）：必须在 onunload 摘掉。
  // 否则热重载后旧闭包持有已卸载的 this 常驻，且全局标志位不复位 → 新实例再也不会注册成功。
  private dragDropHandlers: Array<{ type: string; handler: (e: any) => void }> | null = null
  private isScanning = false
  // 启动扫描状态机：'idle'=未启动/已完成；'quick'=快速加载阶段；'deferred'=等待后台全量扫描阶段。
  // 用于串行化「快速加载 → 延迟全量扫描」整条启动序列，避免 quickStartupScan 已 return（isScanning=false）
  // 但后台延迟扫描尚未触发期间，外部 scanBlocks（如 updateBlockMeta 节流扫描）并发写入 this.blocks 造成的双写窗口。
  private startupPhase: 'idle' | 'quick' | 'deferred' = 'idle'
  private pendingScanAfterStartup = false
  // 孤儿主题调和成功旗标：reconcileOrphanThemes 早期是一次性 1.5s 定时器，若那时 blocks 尚未就绪
  // （缓存管理器未加载完 / 快扫未写 this.blocks）就会空手早退且此生不再跑 → 库内主题永远不进
  // 「主题管理」（settings.themes 恒空，静默无感知）。现改为「尽早试一次 + 全量扫描定稿后再补一次」。
  private themesReconciled = false
  private lastGhostPruneAt: number = 0 // last pruneGhostBlocks timestamp (throttle to startup + low freq)
  private readonly GHOST_PRUNE_INTERVAL_MS = 30 * 60 * 1000 // min interval 30min for full ghost-block check
  private ghostPruneHint = false // H6（2026-10-14）：仅扫描检测到删除/异常时才跑存活校验，避免每次扫描都全量校验
  // 缓存写回节流器定时器：合并 OneDrive 实时同步风暴下的高频增量写回
  private cacheSaveTimer: number | null = null
  // 分片模式增量写回：记录本轮节流周期内被 refreshFile 改动过的文件，节流落盘时只写这些分片
  private dirtyFilePaths: Set<string> = new Set()
  calloutStyleId = 'hb-callout-styles'
  private logService!: LogService
  errorLog: DiagnosticEntry[] = []

  /**
   * 迁移旧标签：把仅存于内存 block.tags、文档中还没有原生 #标签 行的旧块，
   * 在 callout 结尾（^id 行之前）补一行 `> #标签1 #标签2`。
   * 文档写入后，vault 的 modify 事件会触发重扫，enrichBlockTagsFromCache
   * 自动把原生标签重算进 block.tags —— 无需手动持久化。
   */
  async migrateLegacyTagsToDocuments() {
    let migrated = 0
    let skipped = 0
    for (const block of this.blocks) {
      if (safeTags(block).length === 0) continue
      const file = this.app.vault.getAbstractFileByPath(block.filePath)
      if (!(file instanceof TFile)) { skipped++; continue }
      let fileContent: string
      try {
        fileContent = await this.app.vault.read(file)
      } catch {
        skipped++; continue
      }
      const lines = fileContent.split('\n')
      const idLine = lines.findIndex(l => l.trim() === `^${block.id}`)
      if (idLine < 0) { skipped++; continue }

      const calloutText = lines.slice(0, idLine).join('\n')
      const existing = new Set(
        (calloutText.match(/#[^\s#]+/g) || []).map(t => t.slice(1).toLowerCase())
      )
      const missing = safeTags(block).filter(t => !existing.has(t.toLowerCase()))
      if (missing.length === 0) continue

      const tagLine = '> ' + missing.map(t => '#' + t).join(' ')
      const newLines = [...lines.slice(0, idLine), tagLine, ...lines.slice(idLine)]
      try {
        await withFileWriteLock(file.path, async () => {
          await this.app.vault.modify(file, newLines.join('\n'))
        })
        migrated++
      } catch {
        skipped++
      }
    }
    this.refreshViews()
    new Notice(`已迁移 ${migrated} 个高亮块的标签到文档${skipped ? `（${skipped} 个跳过）` : ''}`)
  }

  // ================ 初始化与注册 ================
  private registerCommands() {
    registerHighlightBlockCommands(this)
  }
  private registerVaultEvents() {
    registerVaultEventHandlers(this)
  }
  private registerMarkdownProcessors() {
    registerMarkdownProcessors(this)
  }

  // ================ UI 交互与菜单 =================
  showCalloutMenu(calloutEl: HTMLElement, rawBlockId: string, event: MouseEvent) {
    showCalloutMenu(this, calloutEl, rawBlockId, event)
  }

  /**
   * R5：根据 callout DOM 元素归属的 workspace leaf 反查真实源文件，
   * 修正分屏 / 非活动文件场景下 getActiveFile() 取到错误文件导致 filePath 错位。
   * 遍历所有 leaf，返回其 view 容器 DOM 包含该 calloutEl 的文件。
   * 已知局限：跨文件 embed 嵌入时会匹配到宿主文件而非被嵌入源（低频，与旧行为同级）。
   */
  private resolveFileFromCalloutEl(calloutEl: HTMLElement): TFile | null {
    return locResolveFileFromCalloutEl(this.app, calloutEl)
  }


  /**
   * 按文件路径找到对应的 Markdown 编辑器（兼容分屏：遍历所有 leaf，而非仅取活动编辑器），
   * 用于从实时源码反查 ^hl- 锚点。
   */
  private getEditorForPath(filePath: string): Editor | null {
    return locGetEditorForPath(this.app, filePath)
  }

  /**
   * 取「真正包含该 callout DOM 节点」的编辑器。仅按文件路径取（getEditorForPath）可能命中别的窗格
   * 的同一个文件编辑器，导致在其上调用 posAtDOM 时该节点不属于其 contentDOM → 返回文档起始行，
   * 进而向下扫命中首个 ^hl- 锚点 → 所有 callout 都被解析成文档内第一个高亮块。用 contentDOM.contains
   * 精确匹配可彻底规避此错位。
   */
  private getEditorForCallout(callout: HTMLElement): Editor | null {
    return locGetEditorForCallout(this.app, callout)
  }

  /**
   * 通过 Obsidian 元数据缓存按 ^hl- 块锚点的位置反查 blockId，
   * 同时兼容 Live Preview 与 Reading 模式（后者无 CodeMirror 编辑器，不能依赖 getEditorForPath）。
   * calloutLine 为 callout 起始源码行；命中多个嵌套 hl- 块时取范围最小（最内）者。
   */
  private resolveAnchorId(filePath: string, calloutLine: number | null): string | null {
    return locResolveAnchorId(this.app, filePath, calloutLine)
  }

  /**
   * postprocessor 专用：纯锚点反查该 callout 归属的 blockId，完全不依赖 this.blocks 内存索引。
   * 锚点即真相——只要源文件里该 callout（起始行 calloutStartLine 之后）存在 ^hl- 块锚点，
   * 就返回其 id。解决 Live Preview 下 ^hl- 常驻 gutter、.callout-content 文本不含锚点、
   * 而块又可能尚未进入内存索引时，dataset.blockId 永远为空、导致编辑/定位/删除全失败的问题。
   * 取起始行之后最近的 hl- 锚点（普通非嵌套块 100% 准确；嵌套块取最内锚点，边角场景可用）。
   */
  private resolveAnchorIdForPostprocessor(filePath: string, calloutStartLine: number): string | null {
    return locResolveAnchorIdForPostprocessor(this.app, filePath, calloutStartLine)
  }

  /**
   * 从 callout DOM 可靠解析其归属的 hl- 块 id（源文件=真相）。
   * Live Preview：用 CM6 posAtDOM 取 callout 源起始行，向下扫描本 callout 范围内首个严格 ^hl- 锚点行。
   * Reading 模式：Live Preview 下 Obsidian 隐藏 `> ^hl-` 锚点行、textContent 不含本块锚点，故必须走编辑器扫描；
   *   而 Reading 模式锚点保留在 textContent，直接用末尾 ^hl- 兜底（严格正则排除正文 [[#^...]] 引用）。
   * 绝不依赖 Obsidian 渲染的 [data-block-id]（会被正文块引用污染 → 点红的弹黄的）。
   */
  private resolveCalloutBlockId(callout: HTMLElement, context?: any): { id: string | null; calloutLine: number | null } {
    const diag: LocatorDiag = {
      posDiag: this._posDiag,
      pushError: (file: string, line: number | null, text: string) => this.pushPosDiagError(file, line, text),
    }
    return locResolveCalloutBlockId(this.app, callout, context, diag)
  }

  /**
   * 当 postprocessor 未能从 DOM 取到 blockId（Live Preview 下 ^hl- 锚点常驻 gutter，
  /**
   * 读源文件反查 callout 归属的 blockId（postprocessor / 编辑菜单的最末兜底）。
   * 针对 callout 内 `> ^hl-xxx` 锚点 metadataCache 不收录、Reading 模式下编辑器不可用、
   * 导致 dataset.blockId 永远为空、创建时间不显示、编辑报"块数据丢失"的问题。
   * 与"锚点=真相"一致：直接读源文件（cachedRead 走 Obsidian 内存缓存，对任意规模 vault 成立且快），
   * 从 callout 起始行向下 range 行内找首个 `^hl-` 锚点。不依赖 this.blocks / metadataCache。
   */
  private async resolveAnchorIdByReadingFile(filePath: string, calloutLine: number | null, range = 80): Promise<string | null> {
    return locResolveAnchorIdByReadingFile(this.app, filePath, calloutLine, range)
  }

  /**
   * 在文档内高亮块底部渲染「创建时间 + 字数」小条（R12）。
   * 可由 postprocessor 同步调用（blockId 已知），也可在异步读源文件兜底发现锚点后补调用。
   * 幂等：已渲染则跳过，避免 Live Preview 重渲染时叠加。
   */
  private ensureCalloutMeta(callout: HTMLElement, blockId: string): void {
    if (!callout || !blockId) return
    if (callout.querySelector('.hl-callout-meta')) return
    if (!document.getElementById('hb-callout-meta-style')) {
      const metaStyle = document.createElement('style')
      metaStyle.id = 'hb-callout-meta-style'
      metaStyle.textContent = [
        '.hl-callout-meta {',
        '  display: flex;',
        '  justify-content: flex-start;',
        '  gap: 10px;',
        '  margin-top: 6px;',
        '  padding: 4px 2px 0;',
        '  font-size: 12.5px;',
        '  line-height: 1.4;',
        '  color: var(--text-faint);',
        '  border-top: 1px dashed var(--background-modifier-border);',
        '  pointer-events: none;',
        '  user-select: none;',
        '}',
        '.hl-callout-meta .hl-meta-time::before { content: "\u{1F5D2} "; }',
        '.hl-callout-meta .hl-meta-count { margin-left: auto; }',
        '.hl-callout-meta .hl-meta-count::before { content: "\u270E "; }',
        '.hl-callout-meta .hl-meta-ref { pointer-events: auto; cursor: pointer; color: var(--text-accent); }',
        '.hl-callout-meta .hl-meta-ref:hover { text-decoration: underline; }',
        '.hl-callout-meta .hl-meta-ref::before { content: "\u{1F517} "; }',
      ].join('\n')
      document.head.appendChild(metaStyle)
    }
    let createdAt = 0
    const candidateIds: string[] = []
    candidateIds.push(blockId)
    // 仅用 callout 末尾（非引用）的 ^hl- 锚点，避免误取正文 [[#^hl-xxx]] 被引用块 id
    const domAnchor = (callout.textContent || '').slice(-300).match(/(?:^|[>\s])\^hl-([a-z0-9\-]+)/)
    if (domAnchor) candidateIds.push('hl-' + domAnchor[1])
    for (const id of candidateIds) {
      if (id && id.startsWith('hl-')) {
        const ts = parseInt(id.split('-')[1], 10)
        if (!isNaN(ts) && ts > 1000000000) { createdAt = ts * 1000; break }
      }
    }
    if (!createdAt) {
      const memBlock = this.blocks.find(b => b.id === blockId)
      if (memBlock && memBlock.createdAt) createdAt = memBlock.createdAt
    }
    const timeStr = createdAt
      ? new Date(createdAt).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : ''
    const rawText = ((callout.querySelector('.callout-content') as HTMLElement)?.textContent || callout.textContent || '')
    const wordCount = countCalloutWords(rawText)
    const metaEl = document.createElement('div')
    metaEl.className = 'hl-callout-meta'
    metaEl.setAttribute('contenteditable', 'false')
    // 安全：用文本节点承载用户可控字段，杜绝 innerHTML XSS
    if (timeStr) {
      const timeSpan = metaEl.createSpan({ cls: 'hl-meta-time' })
      timeSpan.textContent = '创建于 ' + timeStr
    }
    const countSpan = metaEl.createSpan({ cls: 'hl-meta-count' })
    countSpan.textContent = `${wordCount} 字`
    callout.appendChild(metaEl)
    metaEl.dataset.blockId = blockId
    this.updateRefBadge(metaEl, blockId)
  }


  /**
   * 当 postprocessor 未能从 DOM 取到 blockId（Live Preview 下 ^hl- 锚点常驻 gutter，
   * 且内存行号兜底因行号偏移失败时），直接读实时编辑器源码，从 callout 起始行向下扫描
   * 25 行寻找 ^hl- 锚点，再按 id 在 this.blocks 中精确匹配。命中即回填 dataset.blockId。
   * 这是「文档内编辑高亮块 → 无法编辑/块数据丢失」的健壮兜底。
   */
  private resolveBlockFromCalloutDom(calloutEl: HTMLElement): HighlightBlock | null {
    try {
      const file = this.resolveFileFromCalloutEl(calloutEl) || this.app.workspace.getActiveFile()
      if (!file) return null
      // 关键：用真正包含该 callout 节点的编辑器，避免 posAtDOM 在错误编辑器返回文档起始行→误取首个块。
      const ed = this.getEditorForCallout(calloutEl) || this.getEditorForPath(file.path)
      let id: string | null = null
      if (ed) {
        try {
          const cm = (ed as any).cm
          if (cm && typeof cm.posAtDOM === 'function' && cm.contentDOM && cm.contentDOM.contains(calloutEl)) {
            const pos = cm.posAtDOM(calloutEl, 0)
            const startLine = cm.state.doc.lineAt(pos).number

            let endLine = startLine

            try { const ep = cm.posAtDOM(calloutEl, 1e9); endLine = cm.state.doc.lineAt(ep).number } catch (e) { console.warn('[main] 异常', e) }

            const lo = Math.max(0, Math.min(startLine, endLine) - 15)

            const hi = Math.min(Math.max(startLine, endLine) + 3, ed.lineCount() - 1)
            let bestLine = -1
            let bestDist = 999
            for (let i = lo; i <= hi; i++) {
              const m = ed.getLine(i).match(/^\s*>?\s*\^hl-([a-z0-9\-]+)\W*$/)
              if (m) {
                const dist = Math.abs(i - startLine)
                if (dist < bestDist) { bestDist = dist; bestLine = i }
              }
            }
            if (bestLine >= 0) {
              const m = ed.getLine(bestLine).match(/^\s*>?\s*\^hl-([a-z0-9\-]+)\W*$/)
              if (m) id = 'hl-' + m[1]
            }
          }
        } catch (_) {
          /* 忽略 */
          swallow('main:silent', _)
        }
      }
      // Reading 模式 / 编辑器扫描落空：textContent 兜底。
      // 块锚点 ^hl-xxxx 是行尾独立标识符；逐行从末尾找最后一个「行尾块锚点」，
      // 排除文本中间的内嵌引用（如 [[#^hl-...]] / ![[..#^hl-..]]）误命中最末 ^hl-，避免解析到别的块。
      if (!id) {
        const lines = (calloutEl.textContent || '').split('\n')
        for (let i = lines.length - 1; i >= 0; i--) {
          const m = lines[i].match(/^\s*>?\s*\^hl-([a-z0-9\-]+)\s*$/)
          if (m) { id = 'hl-' + m[1]; break }
        }
      }
      if (!id) {
        // [ERR-BLOCK] 点击期也捕获无法解析的 callout（不依赖渲染期采样，避免重载后诊断为空）
        try {
          let dl = null
          const ed2 = this.getEditorForCallout(calloutEl) || (file ? this.getEditorForPath(file.path) : null)
          if (ed2 && (ed2 as any).cm && typeof (ed2 as any).cm.posAtDOM === 'function' && (ed2 as any).cm.contentDOM && (ed2 as any).cm.contentDOM.contains(calloutEl)) {
            const cmx = (ed2 as any).cm
            dl = cmx.state.doc.lineAt(cmx.posAtDOM(calloutEl, 0)).number
          }
          const snip = (calloutEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80)
          const diagFile = this.app.workspace.getActiveFile()
          this.pushPosDiagError(file ? file.path : (diagFile ? diagFile.path : '未知文件'), dl, snip)
        } catch (e) { console.warn('[main] 异常', e) }
        return null
      }
      const b = this.blocks.find(x => x.id === id)
      if (b) {
        ;(calloutEl as HTMLElement).dataset.blockId = id
        return b
      }
      // 锚点命中但块尚未进入内存索引（大库扫描未覆盖该文件 / 增量扫描跳过）——
      // 仍据锚点构造 fallback 块，保证编辑菜单可用，避免"块数据丢失（未找到 id）"。
      ;(calloutEl as HTMLElement).dataset.blockId = id
      return this.createFallbackBlockFromCallout(calloutEl, id)
    } catch (_) {
      /* 忽略 */
      swallow('main:silent', _)
    }
    return null
  }

  /** 当内存中找不到高亮块时，从 DOM 构造 fallback block 并写入缓存，保证编辑菜单始终可用 */
  private createFallbackBlockFromCallout(calloutEl: HTMLElement, blockId: string): HighlightBlock {
    const contentEl = calloutEl.querySelector('.callout-content') as HTMLElement | null
    let content = contentEl?.textContent || ''

    // 去掉旧格式元数据文本，避免正文被污染
    const metaKeys = ['[id::', '[title::', '[created::', '[note::', '[theme::', '[modified::', '[copied::', '[favorite::', '[references::', '[tags::', '[lastCopied::']
    metaKeys.forEach(key => {
      let idx = content.indexOf(key)
      while (idx >= 0) {
        const end = content.indexOf(']', idx)
        if (end > idx) {
          content = content.slice(0, idx) + content.slice(end + 1)
        }
        idx = content.indexOf(key, idx + 1)
      }
    })
    content = content.replace(/\^hl-[a-zA-Z0-9\-]+/g, '').trim()

    // 从正文抽取原生 #标签，避免 fallback 块 tags 为空导致「相关高亮块」弹窗空白
    const tags = Array.from(
      new Set((content.match(/#([^\s#]+)/g) || []).map(t => t.slice(1).trim()).filter(Boolean))
    )

    const calloutType = calloutEl.getAttribute('data-callout') || 'highlight'
    const theme = calloutType.replace('highlight-', '')

    // R5：优先从 callout DOM 归属的 leaf 反查真实源文件，避免分屏/非活动文件下 getActiveFile 错位
    const ownerFile = this.resolveFileFromCalloutEl(calloutEl) || this.app.workspace.getActiveFile()
    const filePath = ownerFile ? ownerFile.path : ''
    const fileName = ownerFile ? ownerFile.name : ''

    const now = Date.now()
    // 优先从块 id 时间戳反推创建时间（与扫描一致），仅当 id 无时间戳时退回 now
    let createdAt = now
    if (blockId && blockId.startsWith('hl-')) {
      const ts = parseInt(blockId.split('-')[1] || '0', 10)
      if (!isNaN(ts) && ts > 1000000000) createdAt = ts * 1000
    }
    const fallback: HighlightBlock = {
      id: blockId,
      content,
      theme: theme || undefined,
      filePath,
      fileName,
      lineNumber: 0,
      tags,
      note: '',
      createdAt,
      updatedAt: now,
      lastAccessedAt: null,
      fileModifiedAt: now,
      lastModifiedAt: now,
      copiedCount: 0,
      lastCopiedAt: null,
      referenceCount: 0,
      references: [],
      isFavorite: false,
      isStar: false
    }

    // 注意：不再把 fallback 推入 this.blocks，否则会因 id 误取而写入「幽灵块」，
    // 表现为侧边栏出现一模一样的重复块、相关高亮块弹窗空白。
    recordDiagnostic('warn', '[HighlightBlocks] createFallbackBlockFromCallout: 内存未命中，已根据 DOM 构造 fallback block（未写入内存） id=' + blockId)
    return fallback
  }

  /**
   * 在文件正文中按「块锚点 ^hl-<id>」定位高亮块的 callout 区段。
   * 不依赖 block.lineNumber（原子写入/暂存/其它进程改文件后 lineNumber 易失效），
   * 也不依赖旧格式 [id::] 元数据（新版块改用块锚点）。
   * 返回 { calloutStart, calloutEnd }：calloutStart 为 `> [!highlight-...` 行，
   * calloutEnd 为锚点行 `^hl-<id>`（块的最后一行的索引）。找不到返回 {-1,-1}。
   */
  /** 全库搜索含 ^<id> 锚点的文件，兜底定位被移动/重命名的高亮块（极少触发，仅用于 filePath 滞后场景） */
  private async findBlockFileAnywhere(blockId: string): Promise<{ file: TFile; range: { calloutStart: number; calloutEnd: number } } | null> {
    return scanService.findBlockFileAnywhere(this.app, blockId)
  }

  private findCalloutRangeInFile(lines: string[], blockId: string): { calloutStart: number; calloutEnd: number } {
    return scanService.findCalloutRangeInFile(lines, blockId)
  }

  /** 删除高亮块callout 语法但保留正文内容（还原为普通文本） */
  async unwrapCallout(blockId: string, calloutEl?: HTMLElement) {
    const normalizedId = blockId.replace(/^\^/, '')
    let block = this.blocks.find(b => b.id === normalizedId || b.id === blockId)
    if (!block) {
      // 内存索引未命中：未必真丢失——可能是扫描尚未覆盖该文件（增量扫描按 mtime 跳过、
      // 或刚创建/刚改完尚未重扫）。不直接报错退出，改走「锚点=真相」兜底，
      // 避免用户明明看到块却删不掉（此前的"找不到该高亮块"误报）。
      console.warn('[unwrapCallout] 内存未命中，改走锚点/文档反查', { normalizedId, totalBlocks: this.blocks.length })
    }

    try {
      // 优先用块记录的文件路径；若路径已失效（分屏/嵌入/路径错位），
      // 退回从 callout DOM 反查真实源文件（R5 同款逻辑），提升删除健壮性。
      // 即使块不在内存索引中，也直接按锚点定位源文件，不依赖 this.blocks。
      let file: TFile | null = block ? this.app.vault.getAbstractFileByPath(block.filePath) as TFile | null : null
      if (!file && calloutEl) {
        file = this.resolveFileFromCalloutEl(calloutEl)
      }
      if (!file) {
        const alt = await this.findBlockFileAnywhere(normalizedId)
        if (alt) file = alt.file
      }
      if (!file) { new Notice('找不到源文件（该高亮块可能已被移动或删除）'); return }

      const content = await this.app.vault.read(file)
      const lines = content.split('\n')

      // 定位 callout 区块：按块锚点 ^hl-<id> 直接搜文件正文（不依赖 block.lineNumber，
      // 原子写入/暂存/其它进程改文件后 lineNumber 易失效→找不到callout起始位置）。
      const range = this.findCalloutRangeInFile(lines, normalizedId)
      let { calloutStart, calloutEnd } = range

      // 按记录路径未定位到，且存在 callout DOM 时，用反查到的真实文件再试一次
      // （覆盖「块记录的 filePath 与渲染位置不一致」的边界，如分屏/路径滞后）。
      if (calloutStart === -1 && calloutEl) {
        const realFile = this.resolveFileFromCalloutEl(calloutEl)
        if (realFile && realFile.path !== file.path) {
          const realContent = await this.app.vault.read(realFile)
          const realRange = this.findCalloutRangeInFile(realContent.split('\n'), normalizedId)
          if (realRange.calloutStart !== -1) {
            file = realFile
            calloutStart = realRange.calloutStart
            calloutEnd = realRange.calloutEnd
          }
        }
      }

      if (calloutStart === -1) {
        new Notice('找不到 callout 起始位置：锚点 ^' + normalizedId + ' 在源文件中未找到（若来自嵌入块，请到原文件操作）')
        return
      }
      if (calloutEnd === -1) {
        new Notice('找不到callout 结束位置（该块可能仅在视图中存在）')
        return
      }

      // 提取正文行（去掉 > 和元数据行）
      const newLines: string[] = []
      for (let i = calloutStart + 1; i < calloutEnd; i++) {
        let line = lines[i]
        if (line === undefined) continue
        const trimmed = line.trim()
        // 跳过元数据行和空引用行
        if (trimmed.startsWith('^hl-') || trimmed.startsWith('[id::')) continue
        if (trimmed === '') { newLines.push(''); continue }
        // 去掉 > 前缀
        if (trimmed.startsWith('>')) {
          line = trimmed.substring(1).trimStart()
        }
        newLines.push(line)
      }

      // 重构文件内容
      const before = lines.slice(0, calloutStart)
      const after = lines.slice(calloutEnd + 1)
      const newContent = [...before, ...newLines, ...after].join('\n')

      await withFileWriteLock(file.path, async () => {
        await this.app.vault.modify(file, newContent)
      })
      new Notice('高亮块已删除，正文内容已保留')
      // 重新扫描
      this.setSafeTimeout(() => this.scanBlocks(), 500)
    } catch (e) {
      recordDiagnostic('error', '[unwrapCallout] 失败: ' + String(e))
      new Notice('删除高亮块失败，请检查控制台')
    }
  }

  /** 显示编辑弹窗 */
  showEditModal(block: HighlightBlock) {
    showEditModal(this, block)
  }

  private showThemeTemplateModal(block: HighlightBlock) {
    showThemeTemplateModal(this, block)
  }

  /**
   * 重写 callout 首行的 highlight-<theme> 为新的主题（块 id/锚点不变，仍是同一块）。
   * silent=true 用于批量场景：不逐块弹 Notice、不逐块触发重扫（由调用方统一收尾）。
   */
  async retitleCalloutTheme(blockId: string, newTheme: string, silent = false) {
    try {
      const block = this.blocks.find(b => b.id === blockId)
      if (!block) return
      const file = this.app.vault.getAbstractFileByPath(block.filePath) as TFile | null
      if (!file) { new Notice('找不到源文件'); return }
      const content = await this.app.vault.read(file)
      const lines = content.split('\n')
      const range = this.findCalloutRangeInFile(lines, blockId)
      const calloutStart = range.calloutStart
      if (calloutStart < 0) { new Notice('找不到 callout 起始位置'); return }
      const firstLine = lines[calloutStart]
      const re = /^(\s*>?\s*\[!highlight)(?:-[^\]]+)?(\])/
      // 主题名经统一清洗；空主题名写回无后缀的 `> [!highlight]`，
      // 绝不产出畸形的 `> [!highlight-]`（文档内主题显示为空白的元凶之一）
      const suffix = themeNameToCalloutSuffix(newTheme)
      const newFirst = firstLine.replace(re, function (_m: string, g1: string, g2: string) {
        return (suffix ? g1 + '-' + suffix : g1) + g2
      })
      if (newFirst === firstLine) return
      lines[calloutStart] = newFirst
      await withFileWriteLock(file.path, async () => {
        await this.app.vault.modify(file, lines.join('\n'))
      })
      block.theme = newTheme
      if (!silent) {
        new Notice('已切换主题：' + newTheme)
        this.setSafeTimeout(() => this.scanBlocks(), 300)
      }
    } catch (e) {
      recordDiagnostic('error', '[retitleCalloutTheme] 失败: ' + String(e))
      new Notice('切换主题失败，请检查控制台')
    }
  }

  /** P4：合并 App 递交的使用事件；只合并，发布快照由调用方按开关决定（避免并发双写） */
  async mergeAppUsage(): Promise<IngestSummary | null> {
    try {
      const deletedIds = new Set<string>(
        (getCacheManager()?.getDeletedBlocks() || [])
          .map((r: any) => String(r?.id || ''))
          .filter(Boolean),
      )
      return await scanAndIngestAppUsage(this, { deletedIds })
    } catch (e) {
      recordDiagnostic('warn', '[mergeAppUsage] 合并 App 使用事件失败: ' + String(e))
      return null
    }
  }

  /** P4：命令面板入口。合并完立刻重发快照，让 App 下一份镜像就能看到新的使用次数 */
  async mergeAppUsageFromCommand(): Promise<void> {
    const s = await this.mergeAppUsage()
    if (!s) { new Notice('没有可合并的使用记录，或镜像目录还没建'); return }
    new Notice(
      `已合并 ${s.applied} 份 · 新增 ${s.accepted} 次使用` +
      (s.skipped ? ` · ${s.skipped} 份已收过` : '') +
      (s.conflicts ? ` · ${s.conflicts} 条冲突见 usage-conflict/` : '') +
      (s.rejected ? ` · ${s.rejected} 份格式不对` : ''),
    )
    if (s.accepted > 0 && this.settings?.snapshotAutoExport !== false) {
      void publishSnapshot(this).catch(() => { /* 静默 */ })
    }
  }

  async onload() {
   try {
    new Notice('🚀 HighlightBlocks 插件已加载！')
    // 回收站文件落在插件自己的数据目录：onload 时把 manifest.dir 注入一次
    try { configureRecycleBin(this.manifest?.dir) } catch (_) {
      /* 取不到就按插件 id 兜底 */
      swallow('main:silent', _)
    }
    // 尽早安装全局错误捕获 + 控制台错误汇总（排查被吞掉的异常）
    // 2026-11-11：errorLog 原本是纯内存缓冲，重启即清零。注入独立文件持久化，
    // 历史异步回填（不 await，保证全局捕获尽早生效）。
    try { configureDiagnosticLog(this.app, this.manifest?.dir) } catch (_) {
      /* 降级为仅内存 */
      swallow('main:silent', _)
    }
    try { installDiagnostics(this as any) } catch (_) {
      /* 诊断不影响主流程 */
      swallow('main:silent', _)
    }
    try {
      void loadDiagnosticLog()
        .then((history) => { if (history.length) hydrateDiagnosticLog(this as any, history) })
        .catch(() => { /* 无历史 / 读失败按空处理 */ })
    } catch (_) {
      /* 忽略 */
      swallow('main:silent', _)
    }
    // 变更事件总线：内存块数据一变就刷视图，不再依赖 active-leaf-change 交互补刷。
    // 同时把「事件 → 卡片上屏」的端到端耗时写进诊断面板性能分区（HB-04 验收指标）。
    try {
      this.register(onHighlightChange((change) => {
        const t0 = Date.now()
        void this.updateViews()
          .then(() => {
            if (typeof change.emittedAt === 'number') {
              const total = Date.now() - change.emittedAt
              markPerf(
                '广播·变更→卡片上屏',
                total,
                `${change.kind}${change.source ? ' · ' + change.source : ''} · 刷新耗时 ${Date.now() - t0}ms`,
              )
            }
          })
          .catch(() => { /* updateViews 内部已逐个视图兜住异常 */ })
      }))
    } catch (_) {
      /* 忽略 */
      swallow('main:silent', _)
    }
    
    // 初始化缓存系统
    // 必须先注入 plugin 实例：analyticsStorage 的 scheduleSave() 以 pluginRef 为落盘前提，
    // 缺失时「记忆森林复习状态 / 成就 / 健康快照」只停留在内存——每次都走 console.warn 静默跳过，
    // 表现为「复习完当下正常，重启后又变回逾期」：nextReview 丢失后
    // computeStatus 回退成 createdAt+2天 的过期值 → 逾期 → 落叶。
    setPlugin(this)
    initializeCache(this)
    const cacheManager = getCacheManager()
    if (cacheManager) {
      await cacheManager.initialize()
      // 将 cacheManager 的原子写实例注入 analyticsStorage，
      // 使记忆森林/小镇居民权威状态写入 analytics-data.json 并随 shutdown() 刷盘
      setAnalyticsFileWriter(cacheManager.getFileWriter())
    }
    
    await this.loadSettings()

    // 离线包（高亮块镜像）：启动后延迟导出一次。失败静默 —— 保存笔记永远优先于导出。
    // P4：先合并 App 递交的使用事件，再发布快照，否则 usageCount 会晚一轮才进镜像。
    // 合并不受「自动导出」开关影响：用户关了导出，写回仍应生效。
    setTimeout(() => {
      void (async () => {
        try { await this.mergeAppUsage() } catch (e) {
          /* 静默 */
          swallow('main:silent', e)
        }
        if (this.settings?.snapshotAutoExport !== false) {
          void publishSnapshot(this).catch(() => { /* 静默 */ })
        }
      })()
    }, 30000)
    if (this.settings?.snapshotAutoExport !== false) {
      // 编辑后延迟导出（默认 10 分钟无新编辑才导）：App 不被连续编辑冲击，也不会长期陈旧
      this.registerEvent(
        this.app.vault.on('modify', () => scheduleIdleExport(this)),
      )
    }

    // 旧版样式模板（1-25）→ 新版卡片风格 Card Skin（1-20）一次性迁移
    try { await this.migrateLegacyTemplateIds() } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 旧版样式模板迁移失败（不影响主流程）: ' + String(_)) }

    // 工坊文件夹重命名迁移：田野牧场/合成产物 → 田野牧场/文章库
    try {
      const OLD_WF = '田野牧场/合成产物'; const NEW_WF = '田野牧场/文章库'
      const oldF = this.app.vault.getAbstractFileByPath(OLD_WF)
      const newF = this.app.vault.getAbstractFileByPath(NEW_WF)
      if (oldF && !newF) { await this.app.vault.rename(oldF, NEW_WF); new Notice('📁 已迁移工坊文件夹：' + OLD_WF + ' → ' + NEW_WF) }
      if ((this.settings.workshopFolder || OLD_WF) === OLD_WF) { this.settings.workshopFolder = NEW_WF; await saveSettings(this, this.settings) }
    } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 工坊文件夹迁移失败（不影响主流程）: ' + String(_)) }

    // 注入插件引用，供「相关高亮块」模态统一调用
    setRelatedBlocksPlugin(this)

    // 注入全局插件单例，供视图组件（如已失效块移除）直接调用
    setActivePlugin(this)

    // 初始化时光档案后台服务（后台捕获实质交互，写入插件私有 data/memory-logs/）
    // 注意：baseDir 传插件目录本身（manifest.dir），由 service 内部拼 /data/memory-logs，
    // 不要在此多带 /data，否则会嵌套成 data/data/memory-logs 导致读不到。
    try {
      initMemoryService(this.app, this.manifest.dir!)
      // 启动即尝试建好目录：让 data/memory-logs 立即可见（可直观判断 init 是否成功）。
      // 不阻塞 onload：若 manifest.dir 此刻暂未就绪，首次交互 append 会兜底再建（锁内 ensureDir）。
      getMemoryService()?.ensureDir().catch((err) => {
        recordDiagnostic('error', '[时光档案] 启动建目录失败（首次交互将重试）: ' + String(err))
        new Notice('时光档案初始化失败：' + String((err as any)?.message || err))
      })
    } catch (err) {
      recordDiagnostic('error', '[时光档案] 初始化失败: ' + String(err))
      new Notice('时光档案初始化失败：' + String((err as any)?.message || err))
    }

    // 初始化「今日来信」服务（时光档案内嵌，独立 JSON 存储 data/time-letters/）
    try { initTimeLetterService(this.app, this.manifest.dir!) } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 今日来信服务初始化失败（该功能将不可用）: ' + String(_)) }

    // 初始化「战线」每日模态状态服务（独立 JSON 存储 data/frontline.json）
    try { initFrontlineService(this.app, this.manifest.dir!) } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 战线服务初始化失败（该功能将不可用）: ' + String(_)) }

    // 每日自动弹出「战线」：仅当天首次启动弹出一次（由 frontline.json 的 lastShownDate 控制）
    // 开关：settings.frontlineAutoOpen（默认 false，即不打断启动流程，需用户主动打开）
    try {
      const fl = getFrontlineService()
      if (fl && this.settings.frontlineAutoOpen) {
        setTimeout(() => {
          fl.loadState().then((s) => {
            const tk = new Date().toISOString().slice(0, 10)
            if (s.lastShownDate !== tk) {
              fl.markShown(tk)
              this.showFrontlineModal()
            }
          }).catch(() => {})
        }, 2500)
      }
    } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 战线自动弹出失败（不影响主流程）: ' + String(_)) }

    // 初始化视图停留时长统计（防噪音：最小3s、失焦暂停、仅本插件视图，写入 data/view-dwell/）
    try { initDwellService(this.app, this.manifest.dir!) } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 视图停留时长统计初始化失败（不影响主流程）: ' + String(_)) }

    // 时光档案 · 阅读/停留：把「视图停留」按设置写入事件流；保留天数统一可配（防膨胀）。
    // 仅在「一次有效会话结束」时记一条（不是每 15s 心跳都记），避免事件流被心跳灌满。
    try {
      const retention = Number(this.settings.archiveRetentionDays ?? 180)
      // 批次 05-S2 / C-2：不再把 dwell 事件写进 memoryLog（与 view-dwell 双写）。
      // 停留时长仍由 core/dwell.ts 的 view-dwell 聚合记录，DwellSection 照常可用。
      // MEMORY_LOG_KINDS 里的 'dwell' 必须保留，否则近 180 天历史日文件会被判非法。
      const dwellSvc = getDwellService()
      if (dwellSvc) dwellSvc.setRetentionDays(retention)
      getMemoryService()?.setRetentionDays(retention)
    } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 停留事件接线失败: ' + String(_)) }

    // 初始化日志服务
    try {
      // 第三个参数直接传实例：LogService 内部按字符串查 app.plugins 的键曾经写错
      // （'highlight-blocks' ≠ 真实目录名 'obsidian-highlight-blocks'），
      // 导致日志既不读盘也不落盘。显式传实例后不再依赖任何字符串约定。
      this.logService = new LogService(this.app, (msg) => recordDiagnostic('error', '[HighlightBlocks] ' + msg), this);
      this.logService?.info('Plugin', '高亮块插件已加载');
    } catch (error) {
      recordDiagnostic('error', '[HighlightBlocks] 日志服务初始化失败: ' + String(error));
    }
    
    // 设置记忆共生视图的插件引用
    setMemoryEcoPlugin(this);
    // 方案 A：插件加载阶段即确保 analytics-data.json 存在（不依赖先打开记忆森林视图），
    // 记忆森林/小镇居民权威状态启动即可持久化，重启不丢。
    await initAnalyticsStorage(this.app);
    
    // 注入主题样式
    const styleManager = getStyleManager();
    if (styleManager) {
      styleManager.injectStyles(this.settings.themes);
    }
    
    // 快速启动：先扫描最近文件显示内容，后台再做完整扫描
    this.startupTimer = setTimeout(() => {
      this.quickStartupScan()
    }, 500)

    // 启动一次性：把库内 callout 用过、但未登记的「野主题」并入 settings.themes（统一主题源，杜绝多入口随手建）
    // 尽早试一次；若彼时 blocks 未就绪会空手早退——由 runStartupFullScan 定稿后补跑兜底（见 themesReconciled）。
    try { setTimeout(() => { this.reconcileOrphanThemesOnce() }, 1500) } catch (_) {
      /* 忽略 */
      swallow('main:silent', _)
    }

    // 视图注册统一走这个包装：registerView 的同时登记到 VIEW_CATALOG，
    // 使「功能自测台」的视图清单与实际注册始终一致（以后增删视图不必再手工维护清单）。
    const regView = (type: string, factory: (leaf: WorkspaceLeaf) => unknown) => {
      registerViewType(type)
      ;(this as any).registerView(type, factory)
    }

    regView(
      HIGHLIGHT_BLOCKS_VIEW_TYPE,
      (leaf) => {
        this.view = new HighlightBlocksView(leaf, this)
        // 视图 leaf 创建晚于 onload 的自动扫描：创建后下一帧主动刷新，
        // 确保拿到 quickStartupScan 已写入的 this.blocks（修复「启动即空、手动刷新才好」）
        setTimeout(() => { void this.updateViews() }, 0)
        return this.view
      }
    )
    
    regView(
      HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE,
      (leaf) => {
        this.sidebarView = new SidebarViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.sidebarView
      }
    )
    
    regView(
      MEMORY_ECO_VIEW_TYPE,
      (leaf) => {
        this.memoryEcoView = new MemoryEcoViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.memoryEcoView
      }
    )
    
    regView(
      FIELD_MANOR_VIEW_TYPE,
      (leaf) => {
        this.fieldManorView = new FieldManorViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.fieldManorView
      }
    )

    regView(
      WRITING_DESK_VIEW_TYPE,
      (leaf) => {
        this.writingDeskView = new WritingDeskViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.writingDeskView
      }
    )

    regView(
      MEMORIA_VIEW_TYPE,
      (leaf) => {
        this.memoriaView = new MemoriaViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.memoriaView
      }
    )

    regView(
      FLOMO_VIEW_TYPE,
      (leaf) => {
        this.flomoView = new FlomoViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.flomoView
      }
    )

    regView(
      REFERENCE_MANAGER_VIEW_TYPE,
      (leaf) => {
        const v = new ReferenceManagerViewWrapper(leaf, this)
        this.referenceManagerView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      BROWSE_VIEW_TYPE,
      (leaf) => {
        const v = new BrowseViewWrapper(leaf, this)
        // 必须保存实例：否则 updateViews() 找不到它，视图内容（含标签树）
        // 只在重新打开时才会刷新 —— 表现为「新建标签后标签树里看不到，重开才好」。
        this.browseView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      HEALTH_CENTER_VIEW_TYPE,
      (leaf) => {
        const v = new HealthCenterViewWrapper(leaf, this)
        this.healthCenterView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      STATS_VIEW_TYPE,
      (leaf) => {
        const v = new StatsViewWrapper(leaf, this)
        this.statsView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      STAR_MAP_VIEW_TYPE,
      (leaf) => {
        const v = new StarMapViewWrapper(leaf, this)
        this.starMapView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      MINE_VIEW_TYPE,
      (leaf) => {
        const v = new MineViewWrapper(leaf, this)
        this.mineView = v
        setTimeout(() => { void this.updateViews() }, 0)
        return v
      }
    )

    regView(
      GROWTH_TRAJECTORY_VIEW_TYPE,
      (leaf) => {
        this.growthTrajectoryView = new GrowthTrajectoryViewWrapper(leaf, this)
        setTimeout(() => { void this.updateViews() }, 0)
        return this.growthTrajectoryView
      }
    )

    // 灯塔检索：左侧边栏常驻（替代原模态，跳转文件后面板不关闭）
    regView(
      LIGHTHOUSE_SIDEBAR_VIEW_TYPE,
      (leaf) => {
        const v = new LighthouseSidebarViewWrapper(leaf, this)
        this.lighthouseSidebarView = v
        return v
      }
    )

    // 虚拟朋友：一个住在笔记库里的人（第 1 批：问候 / 小事 / 无头绪）
    regView(
      FRIEND_VIEW_TYPE,
      (leaf) => {
        const v = new FriendViewWrapper(leaf, this)
        this.friendView = v
        return v
      }
    )

    // 回收站：容量控制台（精简规模 / 找回删掉的块）
    regView(
      RECYCLE_BIN_VIEW_TYPE,
      (leaf) => {
        const v = new RecycleBinViewWrapper(leaf, this)
        this.recycleBinView = v
        return v
      }
    )

    this.addSettingTab(new HighlightBlocksSettingTab(this.app, this))
    this.registerCommands()

    // 使用频次（3.0 批 0）：视图激活只在此处埋点，覆盖全部已注册视图，无需逐视图改。
    // 只认 VIEW_CATALOG 内的本插件视图，避免把别人的 leaf 算进来。
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        const type = (leaf as any)?.view?.getViewType?.() as string | undefined
        if (!type || !VIEW_CATALOG.includes(type)) return
        void recordUsage(this, 'view', type)
      }),
    )

    // 🧭 高亮块：功能导航：一处直达全部功能（视图/命令清单由注册过程自动收集，永不过时）
    this.addCommand({
      id: 'highlight-blocks-open-function-hub',
      name: '高亮块：功能导航',
      callback: () => openFunctionHub(this),
    })
    // 侧边栏图标（ribbon）：只放「高频 + 需一键直达」的入口，其余全部走「高亮块：功能导航」。
    // 图标名一律用 Obsidian 内置 Lucide 图标 —— 无效图标名会让按钮渲染成空白（看起来像"没有这个按钮"）。
    // 功能导航另有命令入口 highlight-blocks-open-function-hub（命令面板 Ctrl/Cmd+P 可搜「功能导航」）。
    this.addRibbonIcon('layout-grid', '🧭 切换主视图', (evt: MouseEvent) => {
      this.showViewSwitcher(evt)
    })

    this.addRibbonIcon('pen-line', '写作台', () => {
      this.activateWritingDeskView()
    })

    this.addRibbonIcon('panel-right', '高亮块侧边栏', () => {
      this.toggleSidebar()
    })

    this.addRibbonIcon('waves', '溪流与地层', () => {
      this.showStreamStrataModal()
    })

    this.addRibbonIcon('search', '灯塔 · 高级搜索', () => {
      void this.activateLighthouseSidebar()
    })

    this.addRibbonIcon('lightbulb', '闪念灵感', () => {
      this.activateMemoriaView()
    })

    this.addRibbonIcon('compass', '高亮块：功能导航', () => {
      openFunctionHub(this)
    })

    // 隔离侧栏激活：getRightLeaf/setViewState 会触发 Obsidian 布局重算，
    // 若旧 orphan leaf 或版本差异导致 isShown 等内部报错，必须 catch 隔离，
    // 绝不能让它冒泡成「插件加载失败」（onLayoutReady 在 onload 之后，本不该影响加载，
    // 但部分 Obsidian 版本会把未捕获异常上报为插件错误）。
    this.app.workspace.onLayoutReady(() => {
      try {
        if (this.settings.showSidebar) {
          void this.activateSidebar().catch((e) => {
            recordDiagnostic('error', '[activateSidebar] 侧栏激活失败（已隔离，不影响插件加载）: ' + String(e))
            console.error('[highlight-blocks] 侧栏激活失败（已隔离，不影响插件加载）', e)
          })
        }
      } catch (e) {
        recordDiagnostic('error', '[onLayoutReady] 侧栏激活异常（已隔离）: ' + String(e))
      }
    })
    
    // 性能探针：给扫描/广播/统计等关键方法装计时（诊断面板可看），自身失败不影响启动
    installPerfProbes(this)

    this.registerVaultEvents()
    
    this.registerMarkdownProcessors()
    // 写作台高亮块拖拽入编辑器（仅在拖拽源自写作台卡片时拦截，否则放行 Obsidian 默认行为）
    try {
      // 自愈：热重载/异常卸载可能残留上实例的监听。先按全局记录摘掉旧的，再注册本实例的，
      // 避免「标志位为 true 但监听已失效/旧闭包常驻」的死锁状态。
      const g = globalThis as any
      try {
        const prev = g.__hbDropHandlers as Array<{ type: string; handler: (e: any) => void }> | undefined
        if (Array.isArray(prev)) {
          prev.forEach(({ type, handler }) => {
            try { document.removeEventListener(type, handler, true) } catch (e) {
              /* noop */
              swallow('main:silent', e)
            }
          })
        }
      } catch (e) {
        /* 读取旧句柄失败忽略 */
        swallow('main:silent', e)
      }

      {
        const onDragOver = (e: DragEvent) => {
          if (!dragState.blockId) return
          const t = e.target as HTMLElement
          if (t && t.closest && t.closest('.cm-editor')) {
            e.preventDefault()
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
          }
        }
        const onDrop = (e: DragEvent) => {
          const id = dragState.blockId
          if (!id) return
          const t = e.target as HTMLElement
          if (!t || !t.closest || !t.closest('.cm-editor')) return
          const view = this.app.workspace.getActiveViewOfType(MarkdownView)
          if (!view || !(view as any).editor) return
          const editor: any = (view as any).editor
          try {
            const cm = (editor as any).cm
            if (cm && typeof cm.posAtCoords === 'function') {
              const pos = cm.posAtCoords({ left: e.clientX, top: e.clientY })
              if (typeof pos === 'number') {
                const lineObj = cm.state.doc.lineAt(pos)
                editor.setCursor({ line: lineObj.number - 1, ch: pos - lineObj.from })
              }
            }
          } catch (e) {
            swallow('main:silent', e)
          }
          e.preventDefault()
          const block = (this as any).blocks?.find((b: any) => b.id === id)
          if (block) {
            const r = insertRefBlocksIntoEditor(this.app, editor, [block])
            new Notice('已拖入引用 ' + r.marks.join(' ') + ' 到「' + (String((view as any).file?.path || '').split('/').pop() || '当前文档') + '」')
          }
          dragState.blockId = null
        }
        document.addEventListener('dragover', onDragOver, true)
        document.addEventListener('drop', onDrop, true)
        this.dragDropHandlers = [
          { type: 'dragover', handler: onDragOver as any },
          { type: 'drop', handler: onDrop as any },
        ]
        ;(globalThis as any).__hbDropHandlers = this.dragDropHandlers
      }
    } catch (e) { recordDiagnostic('error', '[drag-drop] 注册失败（已隔离）: ' + String(e)) }
    this.updateCalloutStyles()
    } catch (fatalErr: any) {
      // onload 期异常：Obsidian 会显示“插件加载失败”但常吞掉真实报错，这里落盘 + 弹窗以便定位
      const detail = (fatalErr && (fatalErr.stack || fatalErr.message)) ? (fatalErr.stack || fatalErr.message) : String(fatalErr)
      try { console.error('[onload:fatal]', detail) } catch (e) {
        swallow('main:silent', e)
      }
      try {
        const fs = require('fs'); const path = require('path')
        const file = path.join(this.manifest.dir || '', 'load-error.log')
        let prev = ''; try { prev = fs.readFileSync(file, 'utf8') } catch (e) {
          swallow('main:silent', e)
        }
        fs.writeFileSync(file, prev + '\n[' + new Date().toISOString() + '][onload:fatal] ' + detail + '\n')
      } catch (e) {
        swallow('main:silent', e)
      }
      try { new Notice('❌ 高亮块 onload 异常: ' + (fatalErr?.message || String(fatalErr)).slice(0, 200), 15000) } catch (e) {
        swallow('main:silent', e)
      }
      throw fatalErr
    }
  }
  
  // ================ 样式管理 ================
  private updateCalloutStyles() {
    // 收集块中实际出现、但 settings.themes 未注册的主题名，
    // 用于在 callout 注入兜底颜色，保证与列表/卡片渲染一致（不灰显）。
    const registered = new Set((this.settings.themes || []).map((t: any) => t.name))
    const extraThemes: string[] = []
    for (const b of this.blocks || []) {
      const th = b.theme
      if (th && !registered.has(th) && !extraThemes.includes(th)) extraThemes.push(th)
    }
    updateCalloutStyles(this.settings.themes, this.calloutStyleId, extraThemes)
    // 主题级 templateId 变更会影响 Card Skin 的覆盖规则，一并刷新
    this.applyCardSkins()
  }

  /** 应用卡片风格（Card Skin）：注入 CSS + 更新 body 作用域 class。外部设置变更时调用。 */
  applyCardSkins(): void {
    applyCardSkins(this.settings)
  }

  /**
   * 一次性迁移：旧版样式模板 id（1-25）→ 新版 Card Skin id（1-20）。
   * 只在首次升级时执行，写完 skinMigrationDone 标记后不再转换，
   * 否则用户新选的 skin id 会被误当成旧 id 二次映射。
   */
  private async migrateLegacyTemplateIds(): Promise<void> {
    if (this.settings.skinMigrationDone) return
    const themes = this.settings.themes || []
    // 备份原值：落盘一旦失败必须回滚，否则下次启动会拿「已转换过的 id」再映射一次
    // （例如 1 晴空 → 5，5 又会被映射成 6 湖泊，造成二次转换）
    const backup = themes.map(t => t.templateId)
    let changed = false
    for (const t of themes) {
      const old = t.templateId
      const mapped = old ? LEGACY_TEMPLATE_MAP[old] : undefined
      if (mapped !== undefined && mapped !== old) {
        // 旧版单值 templateId 统一迁移到文档内风格（docSkinId），视图内留空跟随全局
        t.docSkinId = mapped
        delete t.templateId
        changed = true
      }
    }
    this.settings.skinMigrationDone = true
    try {
      // 无论是否有改动都要落盘：标记本身需要持久化，否则每次启动都重跑迁移
      await saveSettings(this, this.settings)
    } catch (error) {
      themes.forEach((t, i) => { t.templateId = backup[i] })
      this.settings.skinMigrationDone = false
      throw error
    }
    if (changed) {
      recordDiagnostic('info', '[HighlightBlocks] 已将旧版样式模板迁移为卡片风格（Card Skin）')
    }
  }
  
  private hideMetadataElements(parent: HTMLElement, metaKeys: string[]) {
    const paragraphs = parent.querySelectorAll('p')
    paragraphs.forEach(p => {
      const text = p.textContent || ''
      const hasMetaKey = metaKeys.some(key => text.includes(key))
      if (hasMetaKey) {
        (p as HTMLElement).style.display = 'none'
      }
    })
    
    const spans = parent.querySelectorAll('span')
    spans.forEach(span => {
      const text = span.textContent || ''
      const hasMetaKey = metaKeys.some(key => text.includes(key))
      if (hasMetaKey) {
        (span as HTMLElement).style.display = 'none'
      }
    })
    
    const inlineFieldKeys = parent.querySelectorAll('.cm-inline-field-key, .dataview.inline-field-key, .inline-field-key')
    inlineFieldKeys.forEach(keyEl => {
      const parentEl = keyEl.parentElement
      if (parentEl) {
        parentEl.style.display = 'none'
      }
    })
    
    const dataviewInlineFields = parent.querySelectorAll('.dataview.inline-field, .cm-inline-field, .inline-field')
    dataviewInlineFields.forEach(field => {
      (field as HTMLElement).style.display = 'none'
    })
    
    const allElements = parent.querySelectorAll('*')
    allElements.forEach(el => {
      const text = el.textContent || ''
      if (text.trim().startsWith('[id::') || text.trim().startsWith('[title::') || text.trim().startsWith('[theme::') || 
          text.trim().startsWith('[created::') || text.trim().startsWith('[modified::') || text.trim().startsWith('[copied::') ||
          text.trim().startsWith('[favorite::') || text.trim().startsWith('[references::') || text.trim().startsWith('[tags::')) {
        (el as HTMLElement).style.display = 'none'
      }
    })
  }
  
  private hideMetadataEverywhere() {
    const metaKeys = ['[id::', '[title::', '[theme::', '[created::', '[modified::', '[copied::', '[favorite::', '[references::', '[tags::', '[note::', '[lastCopied::', '^hl-']
    
    document.querySelectorAll('.callout[data-callout^="highlight-"] .callout-content').forEach(content => {
      this.hideMetadataElements(content as HTMLElement, metaKeys)
    })
    
    document.querySelectorAll('.hb-highlight-block-container').forEach(container => {
      const children = container.querySelectorAll('*')
      children.forEach(child => {
        const text = child.textContent || ''
        const hasMetaKey = metaKeys.some(key => text.includes(key))
        if (hasMetaKey) {
          (child as HTMLElement).style.display = 'none'
        }
      })
    })
  }

  /**
   * 校验与修复：遍历已渲染的高亮块 callout，按源文件真实 ^hl- 锚点重新校准 dataset.blockId。
   * 修复因历史 bug / 渲染时序导致的「文档内多 callout 一律定位到第一个块」错位。
   * 仅当能可靠取得 callout 起始行（Live Preview 下 .cm-line 的 data-line）时重校准；
   * Reading 模式无可靠起始行则跳过（其异步兜底已处理）。
   */
  private async recalibrateRenderedCallouts(targetPath?: string): Promise<number> {
    const callouts = Array.from(
      document.querySelectorAll('.callout[data-callout^="highlight-"]')
    ) as HTMLElement[]
    let fixed = 0
    for (const callout of callouts) {
      const file = this.resolveFileFromCalloutEl(callout) || this.app.workspace.getActiveFile()
      if (!file) continue
      if (targetPath && normalizePath(file.path) !== normalizePath(targetPath)) continue

      // 源文件=真相：CM6 posAtDOM 取 callout 源行，向下扫首个严格 ^hl- 锚点（排除正文 [[#^...]] 引用），
      // 替代原生 [data-block-id] 子树"最后"（会被正文块引用 id 污染 → 点红的弹黄的）。
      const realId = this.resolveCalloutBlockId(callout).id
      if (!realId) continue
      if (callout.dataset.blockId !== realId) {
        callout.dataset.blockId = realId
        fixed++
      }
      const meta = callout.querySelector('.hl-callout-meta') as HTMLElement | null
      if (meta) {
        meta.dataset.blockId = realId
        this.updateRefBadge(meta, realId)
      }
      this.ensureCalloutMeta(callout, realId)
    }
    return fixed
  }

  /**
   * 一键检查并修复当前文档高亮块：统计 DOM 高亮块、缺失/错位 blockId、缓存数量，
   * 自动执行重校准与 refreshFile，最后打开数据维护面板供进一步校对。
   */
  private async checkAndFixCurrentDocument(): Promise<void> {
    pushDiagnosticContext('checkAndFixCurrentDocument start')
    const file = this.app.workspace.getActiveFile()
    if (!file || file.extension !== 'md') {
      new Notice('当前没有打开的 Markdown 笔记')
      return
    }

    const normalizedPath = normalizePath(file.path)
    const callouts = Array.from(
      document.querySelectorAll('.callout[data-callout^="highlight-"]')
    ) as HTMLElement[]

    const docCallouts = callouts.filter(c => {
      const f = this.resolveFileFromCalloutEl(c)
      return f && normalizePath(f.path) === normalizedPath
    })

    const total = docCallouts.length
    const missingId = docCallouts.filter(c => !c.dataset.blockId).length
    let mismatchId = 0
    for (const c of docCallouts) {
      if (!c.dataset.blockId) continue
      try {
        const realId = this.resolveCalloutBlockId(c).id
        if (realId && c.dataset.blockId !== realId) mismatchId++
      } catch (e) { console.warn('[main] 异常', e) }
    }

    const fileBlocks = this.blocks.filter(b => b.filePath === normalizedPath)
    const cacheCount = fileBlocks.length
    let scanCount = 0
    try {
      const scanned = await scanSingleFile(this, file)
      scanCount = scanned.length
    } catch (e) {
      console.warn('[checkAndFixCurrentDocument] 扫描失败', e)
    }

    let fixed = 0
    let refreshed = false
    try {
      fixed = await this.recalibrateRenderedCallouts(normalizedPath)
    } catch (e) {
      console.warn('[checkAndFixCurrentDocument] 重校准失败', e)
    }

    if (missingId > 0 || mismatchId > 0 || scanCount !== cacheCount) {
      try {
        await this.refreshFile(file)
        refreshed = true
      } catch (e) {
        console.warn('[checkAndFixCurrentDocument] refreshFile 失败', e)
      }
    }

    let missingAfter = missingId
    let mismatchAfter = mismatchId
    try {
      const calloutsAfter = Array.from(
        document.querySelectorAll('.callout[data-callout^="highlight-"]')
      ) as HTMLElement[]
      const docCalloutsAfter = calloutsAfter.filter(c => {
        const f = this.resolveFileFromCalloutEl(c)
        return f && normalizePath(f.path) === normalizedPath
      })
      missingAfter = docCalloutsAfter.filter(c => !c.dataset.blockId).length
      mismatchAfter = 0
      for (const c of docCalloutsAfter) {
        if (!c.dataset.blockId) continue
        try {
          const realId = this.resolveCalloutBlockId(c).id
          if (realId && c.dataset.blockId !== realId) mismatchAfter++
        } catch (e) { console.warn('[main] 异常', e) }
      }
    } catch (e) {
      console.warn('[checkAndFixCurrentDocument] 二次统计失败', e)
    }

    const summary = [
      `《${file.name}》高亮块检查`,
      `DOM 高亮块：${total} 个`,
      `缺失 blockId：${missingId} → ${missingAfter} 个`,
      `blockId 错位：${mismatchId} → ${mismatchAfter} 个`,
      `缓存/扫描：${cacheCount} / ${scanCount}`,
      `即时修复：${fixed} 个`,
      refreshed ? '已刷新文件缓存' : '缓存无需刷新'
    ].join('\n')

    new Notice(summary, 8000)
    console.log('[HighlightBlocks] 当前文档检查/修复结果：\n' + summary)

    // 打开数据维护面板，方便用户进一步校对
    this.showDataMaintenancePanel()
  }

  async refreshFile(file: TFile) {
    if (file.extension !== 'md') return
    
    const newBlocks = await scanSingleFile(this, file)
    const normalizedFilePath = normalizePath(file.path)
    
    const fileBlocks = this.blocks.filter(b => b.filePath === normalizedFilePath)
    const fileBlockIds = new Set(fileBlocks.map(b => b.id))
    const newBlockIds = new Set(newBlocks.map(b => b.id))
    
    const removedBlocks = fileBlocks.filter(b => !newBlockIds.has(b.id))
    const addedBlocks = newBlocks.filter(b => !fileBlockIds.has(b.id))
    const updatedBlocks = newBlocks.filter(b => fileBlockIds.has(b.id))
    
    // 检查哪些高亮块真正有内容变化，需要更新元数据
    const blocksToUpdate: Array<{ old: HighlightBlock; new: HighlightBlock }> = []
    updatedBlocks.forEach(newBlock => {
      const oldBlock = fileBlocks.find(b => b.id === newBlock.id)
      if (oldBlock) {
        // 检查内容、标签、主题、标题是否变化
        const hasContentChanged = oldBlock.content !== newBlock.content
        const hasTagsChanged = JSON.stringify(oldBlock.tags) !== JSON.stringify(newBlock.tags)
        const hasThemeChanged = oldBlock.theme !== newBlock.theme
        const hasTitleChanged = oldBlock.title !== newBlock.title
        
        if (hasContentChanged || hasTagsChanged || hasThemeChanged || hasTitleChanged) {
          blocksToUpdate.push({ old: oldBlock, new: newBlock })
        }
      }
    })
    
    const now = Date.now()

    // 2026-10-14 修复「统计视图有时候会闪烁」：本次文件变动与高亮块**无关**时
    // （纯文本编辑、同步软件写盘、别的插件改文件、甚至本插件自己写回元数据），
    // 直接返回 —— 不重建 this.blocks、不刷任何视图。
    // 否则：modify 事件 → 500ms 防抖 → 这里全量重建 this.blocks（新数组/新对象引用）
    // → updateViews → 统计视图整树重算重绘，所有 useMemo 失效。用户一边编辑一边
    // 开着统计视图，就是每隔约 500ms 一次全量重绘，观感即"闪烁/卡顿"。
    // （blocksToUpdate 已覆盖内容/标签/主题/标题四类真实变化，漏不掉。）
    if (removedBlocks.length === 0 && addedBlocks.length === 0 && blocksToUpdate.length === 0) {
      return
    }

    // 更新内存中的数据
    const updatedBlockIds = new Set(blocksToUpdate.map(b => b.new.id))
    this.blocks = this.blocks
      .filter(b => !removedBlocks.some(rb => rb.id === b.id))
      .map(b => {
        const updated = updatedBlocks.find(ub => ub.id === b.id)
        if (updated) {
          // 保留动态字段（copiedCount, isFavorite 等）
          const oldBlock = fileBlocks.find(ob => ob.id === b.id)
          const shouldUpdateTime = updatedBlockIds.has(b.id)
          return { 
            ...oldBlock,
            content: updated.content, 
            tags: updated.tags, 
            theme: updated.theme,
            title: updated.title,
            updatedAt: shouldUpdateTime ? now : oldBlock?.updatedAt || b.updatedAt
          }
        }
        return b
      })
      .concat(addedBlocks) as HighlightBlock[]
    
    // 将更新写回文档（更新 JSON 元数据）
    if (blocksToUpdate.length > 0) {
      try {
        await this.updateFileMetadata(file, blocksToUpdate)
      } catch (e) {
        recordDiagnostic('error', '[refreshFile] 写回元数据失败: ' + String(e))
      }
    }

    await this.updateViews()

    // 定向补刷侧栏：侧栏按「当前文件」过滤，切到新文件时它会在本文件扫描完成前就先渲染
    // （SidebarView 自己的 active-leaf-change 回调立即 refresh），此刻本文件的块尚未进内存 → 显示空态。
    // 而 updateViews 会跳过「被判为不可见」的视图（记入 pendingViewRefresh），若侧栏这轮被跳过，
    // 它会一直停在空态、要等下一次 active-leaf-change 才补刷。扫描完成后无条件定向刷一次侧栏，
    // 保证它拿到本文件的块（单次 React 渲染，代价可忽略）。
    if (this.sidebarView) {
      try { await this.sidebarView.refresh?.() } catch (e) { console.warn('[HighlightBlocks] 定向补刷侧栏失败', e) }
    }

    // 持久化到缓存，避免新增/修改后的块仅留内存、重启后从旧缓存加载而丢失。
    // 改为节流写回：OneDrive 实时同步风暴下高频刷新若每次都重写 13MB 单体缓存会卡死，
    // 这里合并到 1.5s 最多写一次（scanBlocks 的全量结果仍即时落盘，视图刷新仍由 updateViews 即时生效）。
    this.dirtyFilePaths.add(normalizedFilePath);
    this.scheduleCacheSave()

    // 校验与修复：重扫后按源文件真实锚点重校准已渲染 callout 的 dataset.blockId，
    // 修复「多 callout 一律定位到第一个块」的错位（不依赖页面刷新即可生效）。
    try {
      const fixed = await this.recalibrateRenderedCallouts(normalizedFilePath)
      if (fixed > 0) new Notice('已校验修复当前文档 ' + fixed + ' 个错位高亮块')
    } catch (e) {
      console.warn('[refreshFile] 重校准失败', e)
    }
  }

  /**
   * 更新文件中的高亮块元数据
   */
  private async updateFileMetadata(
    file: TFile,
    blocksToUpdate: Array<{ old: HighlightBlock; new: HighlightBlock }>
  ) {
    if (!(file instanceof TFile)) return
    let content: string
    try {
      content = await this.app.vault.read(file)
    } catch {
      return
    }
    const now = Date.now()
    const originalContent = content

    for (const { old: oldBlock, new: newBlock } of blocksToUpdate) {
      const blockId = oldBlock.id
      const escapedId = blockId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

      // 使用 tempered greedy token 防止跨 callout 匹配
      // (?:(?!> \[!highlight)[\s\S])*? 确保匹配不会跨越到下一个高亮块
      const calloutRegex = new RegExp(
        `> \\[!highlight-[^\\]]+\\](?:(?!> \\[!highlight)[\\s\\S])*?id:: ${escapedId}(?:(?!> \\[!highlight)[\\s\\S])*?^${escapedId}`,
        'gm'
      )

      content = content.replace(calloutRegex, () => {
        const updatedBlock = {
          ...newBlock,
          updatedAt: now,
          id: blockId
        }
        return blockToCallout(updatedBlock)
      })
    }

    // R4：上方正则匹配旧 [id:: ] 元数据；新版块用 ^hl- 锚点、无 id:: 段 → 恒不匹配、content 不变。
    // 仅当内容确有改动时才写回，避免无谓 vault.modify 触发多余 modify 事件与 mtime 变更。
    // （新块的编辑写回由 updateBlockInFile 四阶段事务负责，此处仅兜旧格式块。）
    if (content !== originalContent) {
      await withFileWriteLock(file.path, async () => {
        await this.app.vault.modify(file, content)
      })
    }
  }
  

  
  async quickStartupScan() {
    if (this.isScanning || this.startupPhase !== 'idle') return
    this.startupPhase = 'quick'

    try {
      // 第一步：优先从新缓存系统加载数据
      const cachedBlocks = await getBlocksFromCache()
      if (cachedBlocks.length > 0) {
        this.logService?.info('Scan', `从新缓存系统加载 ${cachedBlocks.length} 个高亮块`)
        this.blocks = cachedBlocks
        // 启动序列首屏数据就绪：强制刷新所有已挂载视图（不依赖 isVisible 时序），
        // 根治「启动即空、必须手动刷新」。
        await this.updateViews(true)

        // 缓存先上屏保证了首屏速度，但用户若在关闭插件期间改了当前文档，
        // 这里要立刻重扫当前文件，不能让开着的文档等 2 秒全量扫描才同步。
        const activeFile = this.app.workspace.getActiveFile()
        if (activeFile?.extension === 'md') {
          try { await this.refreshFile(activeFile) } catch (e) {
            console.warn('[quickStartupScan] 当前文档重扫失败', e)
          }
        }

        // 后台执行完整扫描更新缓存（纳入启动状态机，串行触发，避免并发双写）
        this.scheduleDeferredFullScan()
        return
      }

      // 如果新缓存没有数据，使用旧方法
      const scanService = getScanService()
      const blockData = await loadBlockData(this)

      this.logService?.info('Scan', `开始快速扫描，已有缓存数据: ${Object.keys(blockData).length}`)

      // 快速扫描最近文件
      const recentBlocks = await scanService.fastScanRecentFiles(this.app, blockData)
      this.logService?.info('Scan', `快速扫描完成，找到 ${recentBlocks.length} 个高亮块`)

      this.blocks = recentBlocks
      // 启动序列首屏数据就绪：强制刷新所有已挂载视图（不依赖 isVisible 时序）。
      await this.updateViews(true)

      if (recentBlocks.length === 0) {
        new Notice('⚠️ 快速扫描未找到高亮块，正在后台执行完整扫描...')
        // 缓存与快速扫描都为空时，改为后台延迟全量（不再 await 同步阻塞首屏），
        // 优先让文档文字先渲染出来，高亮块随后补齐，避免「打开即空白」。
        this.scheduleDeferredFullScan()
      } else {
        // 后台执行完整扫描更新缓存（纳入启动状态机，串行触发）
        this.scheduleDeferredFullScan()
      }
    } catch (error) {
      recordDiagnostic('error', '[quickStartupScan] 快速扫描失败: ' + String(error))
      this.logService?.error('Scan', '快速扫描失败', error)
      this.scheduleDeferredFullScan()
    }
  }

  /**
   * 启动序列的「延迟全量扫描」调度：统一用 startupTimer 承载，
   * 与 quickStartupScan 形成串行（不会在 quick 已 return 后还游离一个并发 scanBlocks）。
   */
  private scheduleDeferredFullScan(): void {
    if (this.startupPhase === 'idle') return
    this.startupPhase = 'deferred'
    if (this.startupTimer) clearTimeout(this.startupTimer)
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null
      void this.runStartupFullScan()
    }, 2000)
  }

  /**
   * 启动序列内的全量扫描：进入前重新核对 isScanning（防与外部扫描撞车），
   * 结束后统一复位 startupPhase 并补跑排队中的外部扫描。
   */
  private async runStartupFullScan(): Promise<void> {
    if (this.isScanning) {
      // 外部扫描正在跑，标记结束后补跑一次，保证缓存最新
      this.pendingScanAfterStartup = true
      return
    }
    try {
      await this.scanBlocks()
    } finally {
      this.startupPhase = 'idle'
      if (this.pendingScanAfterStartup) {
        this.pendingScanAfterStartup = false
        // 启动序列结束，补跑一次全量扫描以消化启动期间产生的元数据变更
        void this.scanBlocks()
      }
      // 启动序列彻底完结、this.blocks 已定稿：强制刷新所有已挂载视图，
      // 不依赖 isVisible 时序，根治「启动即空、必须手动刷新」。
      void this.updateViews(true)
      // 孤儿主题调和兜底：早期 1.5s 那次可能因 blocks 未就绪空手早退，
      // 此处 this.blocks 已定稿，补跑一次（成功过则打旗跳过，不会重复弹 Notice）。
      this.reconcileOrphanThemesOnce()
    }
  }

  /**
   * 调和一次孤儿主题（带成功旗标，不会重复执行）。
   * 2026-10-24 修：reconcileOrphanThemes 原先只在 onload+1.5s 跑一次，若那时缓存/扫描未就绪
   * （blocks 为空 → 走全库 cachedRead 又读到空）就静默早退，且再也不跑 —— 表现为库里主题
   * 明明在用，设置「主题管理」却恒为空。现在全量扫描定稿后会再补一次。
   */
  private reconcileOrphanThemesOnce(): void {
    if (this.themesReconciled) return
    void this.reconcileOrphanThemes()
      .then((ok) => { if (ok) this.themesReconciled = true })
      .catch(() => { /* 静默：留给下次启动或手动命令 */ })
  }

  /**
   * 存活校验：遍历 this.blocks，确认每个块在源文件中确实仍存在对应 callout 锚点 ^hl-<id>。
   * 不存在（文件被外部删除/改写，或上轮缓存残留幽灵）的块从内存与缓存一并剔除。
   * 用于治愈「内存有、文件无」的幽灵块（重启残留 / 原子写入漏扫 / 同步工具保留 mtime）。
   * 按文件分组，每文件仅读取一次，避免对大库重复 IO。
   * @returns 被剔除的幽灵块数量
   */
  async pruneGhostBlocks(): Promise<number> {
    if (this.blocks.length === 0) return 0

    const groups = new Map<string, HighlightBlock[]>()
    for (const b of this.blocks) {
      if (!b.filePath) continue
      const arr = groups.get(b.filePath)
      if (arr) arr.push(b)
      else groups.set(b.filePath, [b])
    }

    const ghostIds = new Set<string>()
    for (const [filePath, blocks] of groups) {
      let file = this.app.vault.getAbstractFileByPath(filePath)
      if (!(file instanceof TFile)) {
        // filePath 滞后（改名/移动/缓存旧路径）时，不直接判死——
        // 全库搜锚点兜底，只要文件里仍有 ^hl-<id> 这个容器，块就存活。
        for (const b of blocks) {
          const alt = await this.findBlockFileAnywhere(b.id)
          if (!alt) ghostIds.add(b.id)
        }
        continue
      }
      let content = ''
      try {
        content = await this.app.vault.read(file)
      } catch {
        // 读取失败（文件锁定等瞬态）：保守跳过，不误删存活的块
        continue
      }
      const contentLines = content.split('\n')
      for (const b of blocks) {
        // RH1（2026-11-20）：锚点必须在自己 callout 里才算存活。
        // 旧判据只看 ^id 是否出现，孤儿锚点永远清不掉，形成幽灵块。
        const bFound = hasOwnedAnchor(contentLines, b.id)
        if (!bFound) {
          // 记录路径下未找到，再全库兜底，避免 filePath 滞后误删
          const alt = await this.findBlockFileAnywhere(b.id)
          if (!alt) ghostIds.add(b.id)
        }
      }
    }

    if (ghostIds.size === 0) return 0

    this.blocks = this.blocks.filter(b => !ghostIds.has(b.id))
    const cacheManager = getCacheManager()
    for (const id of ghostIds) {
      await cacheManager?.deleteCachedBlock(id)
      removeBlockData(id)
    }
    this.logService?.info('Scan', `存活校验剔除 ${ghostIds.size} 个幽灵块`)
    return ghostIds.size
  }

  /**
   * 手动移除已失效块（源文件已删除/移动，且尚未被下次扫描清理）。
   * 仅从内存与缓存剔除，不触碰源文件（源文件已不存在）。
   * 供视图层「从列表移除」按钮调用。
   */
  async removeInvalidBlock(blockId: string): Promise<void> {
    if (!this.blocks.some(b => b.id === blockId)) return
    this.blocks = this.blocks.filter(b => b.id !== blockId)
    const cacheManager = getCacheManager()
    await cacheManager?.deleteCachedBlock(blockId)
    removeBlockData(blockId)
    this.logService?.info('Scan', `手动移除失效块 ${blockId}`)
    await saveAllBlocksToCache(this.blocks)
    this.updateViews()
  }

  /**
   * 脏数据修复：遍历内存块，对字段类型异常（tags 非数组 / theme 非字符串 /
   * createdAt 非法）用 normalizeHighlightBlock 归一。仅修类型、不动合法数据、
   * 不删块；修复后整体落盘 + 刷新视图。
   * 返回修复的块数量（0 表示无需修复）。
   */
  async cleanDirtyBlocks(): Promise<number> {
    if (!Array.isArray(this.blocks)) return 0
    const fixed = this.blocks.filter((b) => {
      const raw = b as any
      const badTags = raw.tags != null && !Array.isArray(raw.tags)
      const badTheme = raw.theme != null && typeof raw.theme !== 'string'
      const c = raw.createdAt
      let badCreated = false
      if (c != null) {
        const n = typeof c === 'number' ? c : Number(c)
        if (!Number.isFinite(n)) badCreated = true
        else {
          const ms = n < 1e12 ? n * 1000 : n
          const y = new Date(ms).getFullYear()
          if (y < 2000 || y > 2100) badCreated = true
        }
      }
      return badTags || badTheme || badCreated
    })
    if (fixed.length === 0) return 0
    this.blocks = this.blocks.map((b) => normalizeHighlightBlock(b as any))
    try {
      await saveAllBlocksToCache(this.blocks)
    } catch (e) {
      console.error('[cleanDirtyBlocks] 落盘失败:', e)
    }
    this.updateViews()
    return fixed.length
  }

  async scanBlocks() {
    if (this.isScanning) return
    // 启动序列进行中（quick 已加载，延迟全量尚未触发）：外部扫描请求排队，
    // 等启动序列结束由 runStartupFullScan 统一补跑，避免并发双写 this.blocks。
    if (this.startupPhase !== 'idle') {
      this.pendingScanAfterStartup = true
      return
    }
    this.isScanning = true
    
    try {
      let updatedBlocks: HighlightBlock[]
      if (this.settings.enableIncrementalScan && this.blocks.length > 0) {
        const result = await scanModifiedFiles(this, this.blocks)
        updatedBlocks = result.updated.filter(b => !result.removed.includes(b.id))
      } else {
        const blockData = await loadBlockData(this)
        updatedBlocks = await scanAllFiles(this.app, blockData)
      }
      
      // M4：工坊产物隔离双保险 —— 文章库 + 回复草稿都不进主库（与引用扫描同源）
      updatedBlocks = updatedBlocks.filter(b => !(b.filePath && isGeneratedDocPath(b.filePath, this.settings)))
      
      const oldBlocksMap = new Map<string, HighlightBlock>()
      this.blocks.forEach(b => oldBlocksMap.set(b.id, b))
      
      // H1（2026-10-14）：脏文件集合——只有真正变化的块所属文件才需重写分片
      const dirtyFiles = new Set<string>()
      const mapped = updatedBlocks.map(newBlock => {
        const oldBlock = oldBlocksMap.get(newBlock.id)
        if (oldBlock) {
          // 跨文件移动：同 id + 内容未变时不能直接复用旧对象，否则 filePath 永远停在旧文件；
          // 后续删除按旧路径找不到文件会静默失败，视图里也会一直显示旧路径。
          // 两边文件都标脏：旧文件分片要剔除该块，新文件分片要写入。
          if (oldBlock.filePath !== newBlock.filePath) {
            if (oldBlock.filePath) dirtyFiles.add(oldBlock.filePath)
            if (newBlock.filePath) dirtyFiles.add(newBlock.filePath)
            return {
              ...oldBlock,
              filePath: newBlock.filePath,
              lineNumber: newBlock.lineNumber,
              updatedAt: newBlock.updatedAt ?? oldBlock.updatedAt
            }
          }
          const oldContent = oldBlock.content || ''
          const newContent = newBlock.content || ''
          const oldTags = JSON.stringify(oldBlock.tags || [])
          const newTags = JSON.stringify(newBlock.tags || [])
          const oldTheme = oldBlock.theme || ''
          const newTheme = newBlock.theme || ''
          const oldTitle = oldBlock.title || ''
          const newTitle = newBlock.title || ''

          if (oldContent === newContent && oldTags === newTags && 
              oldTheme === newTheme && oldTitle === newTitle) {
            return oldBlock
          }
        }
        if (newBlock.filePath) dirtyFiles.add(newBlock.filePath)
        return newBlock
      })

      // 全局去重：同一 id 只保留首个（优先旧块，保住收藏/复制数等动态字段），
      // 过滤扫描/竞态/误推产生的重复或幽灵块，杜绝侧边栏出现一模一样的重复块。
      const seenIds = new Set<string>()
      this.blocks = mapped.filter(b => {
        if (seenIds.has(b.id)) return false
        seenIds.add(b.id)
        return true
      })

      // 被删除的块（旧有、最终集合里没有）：其所属文件分片需重写以剔除该块
      let deletedCount = 0
      for (const [id, ob] of oldBlocksMap) {
        if (!seenIds.has(id) && ob.filePath) {
          dirtyFiles.add(ob.filePath)
          deletedCount++
        }
      }
      // H6（2026-10-14）：检测到删除即标记存活校验待跑（异常时才跑 pruneGhostBlocks）
      if (deletedCount > 0) this.ghostPruneHint = true

      // 合并动态元数据（评分/收藏/复制数/日记/人生事件等）：
      // scanAllFiles 仅从旧结构 highlight-blocks-data 合并，读不到 dynamic-data.json 里的 userRating，
      // 会导致牧场区评分入池判定失败（牧场为空）。这里以缓存管理器的动态数据为准补齐。
      {
        const cm = getCacheManager()
        if (cm) {
          this.blocks = this.blocks.map(b => {
            const meta = cm.getBlockMeta(b.id)
            return {
              ...b,
              userRating: meta.userRating ?? b.userRating,
              isFavorite: meta.isFavorite ?? b.isFavorite,
              isStar: meta.isStar ?? b.isStar,
              planToCite: meta.planToCite ?? b.planToCite,
              pendingRecycle: meta.pendingRecycle ?? b.pendingRecycle,
              copiedCount: meta.copiedCount ?? b.copiedCount,
              lastCopiedAt: meta.lastCopiedAt ?? b.lastCopiedAt,
              lastAccessedAt: meta.lastAccessedAt ?? b.lastAccessedAt,
              diary: meta.diary ?? b.diary,
              lifeEvents: meta.lifeEvents ?? b.lifeEvents,
            } as HighlightBlock
          })
        }
      }

      // 存活校验：剔除非文件中真实存在的"幽灵块"（内存有、文件无）。
      // 锚点 ^hl-<id> 是 callout 真实存在的唯一可靠证据，比 mtime 更可信，
      // 治愈 R1（幽灵块随缓存落盘、跨重启残留）与 R2（mtime 信任导致漏扫）。
      // H6（2026-10-14）：存活校验只在「检测到异常 + 已过节流窗口」时跑，平时不全量校验
      if (this.ghostPruneHint && Date.now() - this.lastGhostPruneAt >= this.GHOST_PRUNE_INTERVAL_MS) {
        await this.pruneGhostBlocks()
        this.lastGhostPruneAt = Date.now()
        this.ghostPruneHint = false
      }

      // 保存到新缓存系统（此时 this.blocks 仅含文件中真实存在的块）
      // H1（2026-10-14）：只重写脏文件的分片，不再全量落盘
      await saveAllBlocksToCache(this.blocks, dirtyFiles)
      
      // 刷新引用计数（基于metadataCache）
      this.refreshReferenceCounts()
      
      // 检查是否需要迁移旧数据到新缓存
      const cacheManager = getCacheManager()
      if (cacheManager) {
        const needsMigration = await cacheManager.needsMigration()
        if (needsMigration) {
          this.logService?.info('Scan', '检测到需要迁移旧数据')
          await migrateToNewCache(this, this.blocks)
        }
      }
      
      // 后台补齐旧缓存中缺失的文件创建时间（不阻塞UI）
      backfillScanCtime(this).catch(e => this.logService?.warn('Scan', '补齐 ctime 失败', e))
    } catch (error) {
      recordDiagnostic('error', '[scanBlocks] 扫描失败: ' + String(error))
      new Notice('⚠️ 高亮块扫描失败，请检查控制台错误信息')
    } finally {
      this.isScanning = false
      this.lastScanFinishAt = Date.now()
    }
    
    await this.updateViews()
  }
  
  async rescanAllFiles() {
    this.blocks = []
    const originalEnableIncremental = this.settings.enableIncrementalScan
    this.settings.enableIncrementalScan = false
    await this.scanBlocks()
    this.settings.enableIncrementalScan = originalEnableIncremental
    // 校验与修复：重扫后按源文件真实锚点重校准所有已渲染 callout 的 dataset.blockId
    try {
      const fixed = await this.recalibrateRenderedCallouts()
      new Notice(fixed > 0 ? '已重新扫描并校验修复 ' + fixed + ' 个错位高亮块！' : '已重新扫描所有文件！')
    } catch (e) {
      console.warn('[rescanAllFiles] 重校准失败', e)
      new Notice('已重新扫描所有文件！')
    }
  }
  
  // 判断一个已挂载视图是否处于可见布局中（Obsidian 原生：split/主区/侧边栏中可见即为 true，
  // 隐藏的侧边栏或未激活且不可见的 leaf 返回 false）。不可见的视图不需要刷新——
  // 它们不在屏幕上，且再次激活时会重新挂载并读取最新 this.blocks。
  private isViewVisible(view: { leaf?: WorkspaceLeaf } | null | undefined): boolean {
    const leaf = view?.leaf
    return !!leaf && typeof (leaf as any).isVisible === 'function' && (leaf as any).isVisible()
  }

  async updateViews(force = false) {
    // 优化：只刷新当前可见的视图，避免「点一下收藏/星标 → 5 个视图（含 2000 行知识田野、记忆森林复习视图）
    // 全部整树重渲染」的浪费。
    //
    // ⚠️ 修正一处长期错误假设：原注释写「未激活/不可见视图在再次激活时由 onOpen 重新挂载，
    // 自然拿到最新数据」——**这不成立**。Obsidian 切 tab 不会销毁/重建 ItemView，onOpen 只调一次，
    // 所以「不可见就跳过刷新」会让视图永久停留在旧数据上（用户反馈：新建标签后标签树里看不到，
    // 只有重新打开视图才刷新）。现在改为：跳过的视图记入 pendingViewRefresh，
    // 等它重新可见时由 flushPendingViewRefresh() 补刷（由 active-leaf-change 触发）。
    //
    // force=true 用于启动序列完结、this.blocks 刚被填充的关键时刻：此时必须无条件刷新所有已挂载视图。
    // 2026-11-11（HB-04/05/06）：侧栏与闪念是「当前文档相关」的轻量视图，
    // 无条件刷新。原逻辑对 isViewVisible() 为 false 的 leaf 只记 pending，
    // 要等 active-leaf-change 才补刷 → 表现为「新建块要等点一下才出现」。
    const LIVE_REFRESH_KEYS = new Set(['sidebarView', 'flomoView'])
    const views: Array<[string, any]> = [
      ['view', this.view],
      ['sidebarView', this.sidebarView],
      ['memoryEcoView', this.memoryEcoView],
      ['writingDeskView', this.writingDeskView],
      ['fieldManorView', this.fieldManorView],
      ['starMapView', this.starMapView],
      ['growthTrajectoryView', this.growthTrajectoryView],
      // 灯塔检索左侧栏：必须参与刷新，否则面板在「块索引尚未填充」时打开会拿到空 blocks，
      // 导致筛选下拉的主题/标签候选永久为空（只有退出重进才恢复）。
      ['lighthouseSidebarView', this.lighthouseSidebarView],
      // 小镇居民：实例此前未保存且未纳入刷新，导致「新增/删除高亮块后数据永不变」。
      ['healthCenterView', this.healthCenterView],
      // 浏览视图：标签树/文档列表只在重开视图时才更新（用户反馈的原现场）。
      ['browseView', this.browseView],
      // 引用管理：引用图/失效清单会在块变更后变陈旧。
      ['referenceManagerView', this.referenceManagerView],
      // 统计报告：新增/删除块后统计数字不更新。
      ['statsView', this.statsView],
      // 闪念 / 时光档案：实例早就有保存，但一直没被 updateViews 覆盖。
      ['flomoView', this.flomoView],
      ['memoriaView', this.memoriaView],
    ]
    for (const [key, v] of views) {
      if (!v) continue
      if (force || LIVE_REFRESH_KEYS.has(key) || this.isViewVisible(v)) {
        this.pendingViewRefresh.delete(key)
        try {
          await v.refresh?.()
        } catch (e) {
          console.warn('[HighlightBlocks] 刷新视图失败:', key, e)
        }
      } else {
        // 记下来，等它重新可见时补刷（见 flushPendingViewRefresh）
        this.pendingViewRefresh.add(key)
      }
    }
  }

  /**
   * 补刷「因不可见而错过更新」的视图。由 active-leaf-change 调用。
   *
   * 为什么需要：切 tab 时 Obsidian 不会重新挂载 ItemView，被跳过的 refresh 永远补不回来，
   * 用户看到的就是「在别处改了数据 → 切回来还是旧的 → 必须重开视图」。
   * 这里只处理确实错过更新的视图（pendingViewRefresh 非空），不做无脑全量刷新，避免切 tab 卡顿。
   */
  async flushPendingViewRefresh() {
    if (this.pendingViewRefresh.size === 0) return
    for (const key of Array.from(this.pendingViewRefresh)) {
      const v: any = (this as any)[key]
      if (!v) { this.pendingViewRefresh.delete(key); continue }
      if (this.isViewVisible(v)) {
        this.pendingViewRefresh.delete(key)
        try {
          await v.refresh?.()
        } catch (e) {
          console.warn('[HighlightBlocks] 补刷视图失败:', key, e)
        }
      }
    }
  }
  
  async refreshViews() {
    await this.scanBlocks()
  }

  /**
   * R11-C：扫描节流（trailing）。仅用于自动事件触发的全量 scanBlocks，
   * 合并连发、限制总频次，避免大库持续修改时接连全量扫描卡 UI。
   * 距上次实际扫描 < SCAN_THROTTLE_MS 时，延迟到窗口末再跑一次（保证最终必执行）。
   * 用户手动触发（设置变更/命令/refreshFile 单文件）不在此路径，立即执行。
   */
  private scheduleScanBlocks(): void {
    const SCAN_THROTTLE_MS = 1500
    const sinceLast = Date.now() - (this.lastScanFinishAt ?? 0)
    if (sinceLast < SCAN_THROTTLE_MS) {
      if (this.scanThrottleTimer) return  // 已有 pending 的 trailing 触发，复用
      const wait = SCAN_THROTTLE_MS - sinceLast
      this.scanThrottleTimer = window.setTimeout(() => {
        this.scanThrottleTimer = null
        this.scanBlocks()
      }, wait)
    } else {
      this.scanBlocks()
    }
  }

  /**
   * R-性能：引用计数重算节流（trailing）。
   * 编辑文档时 metadataCache 的 changed/resolved 事件会高频触发，
   * getReferenceCounts 需遍历全库 markdown 文件的元数据，若不节流会随每次
   * 元数据变动全量重扫，拖累视图响应。合并连发，600ms 后才跑一次。
   */
  private scheduleRefreshReferenceCounts(): void {
    if (this.refCountTimer) return
    this.refCountTimer = window.setTimeout(() => {
      this.refCountTimer = null
      this.refreshReferenceCounts()
    }, 2000)
  }

  /**
   * 缓存写回节流器：合并 OneDrive 实时同步风暴下高频触发的 refreshFile，
   * 避免每次改写整个 blocks-cache.json（13MB 单体）被 OneDrive/杀软抢锁导致卡死与重试告警。
   * 全量扫描 scanBlocks 仍即时落盘（结尾 saveAllBlocksToCache），此处仅针对增量刷新节流。
   */
  private scheduleCacheSave(): void {
    if (this.cacheSaveTimer !== null) return
    this.cacheSaveTimer = window.setTimeout(async () => {
      this.cacheSaveTimer = null
      await this.flushDirtyCache()
    }, 1500)
  }

  /**
   * 节流写回：分片模式下只写脏文件的分片（几 KB），彻底跳过 13MB 单体整量重写，
   * 消除 OneDrive 同步盘锁冲突导致的卡顿；非分片模式回退全量单体写回。
   */
  private async flushDirtyCache(): Promise<void> {
    try {
      const cm = getCacheManager() as any
      const sharding = cm && cm.useShardsEnabled === true
      if (sharding && this.dirtyFilePaths.size > 0) {
        for (const fp of this.dirtyFilePaths) {
          await saveFileBlocksToCache(this.blocks, fp)
        }
      } else {
        await saveAllBlocksToCache(this.blocks)
      }
    } catch (e) {
      this.logService?.warn('Cache', '增量缓存写回节流失败', e)
    } finally {
      this.dirtyFilePaths.clear()
    }
  }

  private debounceRefresh(file?: TFile): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    // HB-05：本插件刚写回的文件，把这次刷新顺延到静默窗口之后。
    // 不丢弃事件（外部编辑仍要刷），只是避免「自己写 → 自己又刷」打断用户眼前的卡片。
    const quiet = file ? writeQuietRemaining(file.path) : 0
    this.debounceTimer = window.setTimeout(async () => {
      this.debounceTimer = null
      if (file) {
        await this.refreshFile(file)
      } else {
        // R11-C：自动触发的全量扫描走节流，避免接连全量
        this.scheduleScanBlocks()
      }
    }, 500 + quiet)
  }

  /**
   * 切换文档时轻量刷新：仅对当前活动 md 文件执行 scan + 校验修复，不触发全量扫描。
   * 节流 500ms，避免快速切换文档时反复刷新。只在发现错位时弹出通知，对性能友好。
   */
  private scheduleLeafRefresh(): void {
    if (this.leafRefreshTimer) {
      clearTimeout(this.leafRefreshTimer)
      this.leafRefreshTimer = null
    }
    this.leafRefreshTimer = setTimeout(async () => {
      this.leafRefreshTimer = null
      try {
        const file = this.app.workspace.getActiveFile()
        if (!file || file.extension !== 'md') return
        await this.refreshFile(file)
      } catch (_) {
        /* 静默，顶部有 refreshFile 自身的通知 */
        swallow('main:silent', _)
      }
    }, 500)
  }

  getThemeColor(theme?: string): string {
    return getThemeColor(theme, this.settings?.themes, this.settings?.tagColors)
  }
  
  // ================ 主题管理 ================
  async createTheme(name: string, color: string, templateId?: number): Promise<{ success: boolean; message: string }> {
    return createTheme(this, name, color, templateId)
  }

  /**
   * 把「库里 callout 实际用过、但没在设置里登记」的野主题并入 settings.themes（统一主题源）。
   * 每次启动都跑（不再一次性封死），因为首启之后用户在笔记里手敲的新主题 callout 仍需并回，
   * 否则会变成永久孤儿块、在主题管理里看不到。
   * 优先复用已在内存的 this.blocks（启动扫描已产出）：block.theme 同时覆盖
   * `[!highlight-主题]` 后缀与内联 `[theme:: 主题]` 两种写法，故内联形式也能被并入；
   * 仅当扫描尚未就绪（this.blocks 为空）时退化为全库 md 扫描兜底。
   * 并入是幂等的：已登记的主题名不会重复添加。
   */
  async reconcileOrphanThemes(): Promise<boolean> {
    const configured = this.settings.themes || []
    const names = new Set(configured.map((t: any) => t.name))
    const found = new Set<string>()

    const blocks = (this.blocks as Array<{ theme?: string }> | undefined) || []
    if (blocks.length > 0) {
      for (const b of blocks) {
        const n = (b.theme || '').trim()
        if (n && n !== INBOX_THEME && !names.has(n)) found.add(n)
      }
    } else {
      // 兜底：扫描未完成时退化为全库 md 扫描（兼容旧行为）。
      try {
        const files = this.app.vault.getMarkdownFiles()
        const re = />\s*\[!highlight-([^\]\|\s]+)/g
        for (const file of files) {
          const content = await this.app.vault.cachedRead(file)
          let m: RegExpExecArray | null
          while ((m = re.exec(content))) {
            const n = (m[1] || '').trim()
            if (n && n !== INBOX_THEME && !names.has(n)) found.add(n)
          }
        }
      } catch (_) {
        /* 忽略读取异常 */
        swallow('main:silent', _)
      }
    }

    if (found.size === 0) return false
    const palette = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899']
    let i = configured.length
    for (const name of Array.from(found).sort((a, b) => a.localeCompare(b, 'zh'))) {
      configured.push({ name, color: palette[i % palette.length] })
      i++
    }
    await saveSettings(this, this.settings)
    this.updateCalloutStyles()
    new Notice(`已把 ${found.size} 个库内主题并入「主题管理」：${Array.from(found).join('、')}`)
    return true
  }

  async updateThemeColor(name: string, color: string): Promise<{ success: boolean; message: string }> {
    return updateThemeColor(this, name, color)
  }

  async updateThemeSkin(name: string, scope: 'view' | 'doc', skinId: number | null): Promise<void> {
    return updateThemeSkin(this, name, scope, skinId)
  }

  /** 全局默认卡片风格（未单独指定风格的主题均跟随此默认） */
  async updateGlobalSkin(scope: 'view' | 'doc', skinId: number | null): Promise<void> {
    return updateGlobalSkin(this, scope, skinId)
  }

  async renameTheme(oldName: string, newName: string): Promise<{ success: boolean; message: string }> {
    return renameTheme(this, oldName, newName)
  }

  private async updateThemeInFiles(oldTheme: string, newTheme: string) {
    return updateThemeInFiles(this, oldTheme, newTheme)
  }

  async deleteTheme(name: string): Promise<{ success: boolean; message: string }> {
    return deleteTheme(this, name)
  }

  async switchCurrentFileTheme(oldTheme: string, newTheme: string): Promise<{ success: boolean; message: string }> {
    return switchCurrentFileTheme(this, oldTheme, newTheme)
  }

  getAllTags(): string[] {
    return getAllTags(this)
  }

  getBlockLibraryTags(): Set<string> {
    return getBlockLibraryTags(this)
  }

  getBlockLibraryTagCounts(): Array<[string, number]> {
    return getBlockLibraryTagCounts(this)
  }

  getEditorAvailableTags(): string[] {
    return getEditorAvailableTags(this)
  }

  getAvailableTagsForEditModal(): string[] {
    return getAvailableTagsForEditModal(this)
  }

  getAvailableThemesForEditor(): { name: string; color: string; templateId?: number }[] {
    return getAvailableThemesForEditor(this)
  }
  private async showThemeMigrationDialog(deletingTheme: string, availableThemes: { name: string; color: string }[]): Promise<string | null> {
    return showThemeMigrationDialog(this, deletingTheme, availableThemes)
  }

  // 获取高亮块的引用数据（使用 metadataCache API）
  getBlockReferences(blockId: string): { count: number, files: Array<{ filePath: string, fileName: string, lineNumber: number, context: string }> } {
    const result = getBlockReferencesFromCache(this.app, blockId, this.blocks)
    return {
      count: result.count,
      files: result.files.map(f => ({
        filePath: f.filePath,
        fileName: f.filePath.split('/').pop() || f.filePath,
        lineNumber: f.lineNumber,
        context: f.context || ''
      }))
    }
  }

  /** 刷新所有块的引用计数 */
  private refreshReferenceCounts(): void {
    // 2026-10-16：整段包 try/catch。引用数只是**估值**，扫描失败不该把调用方
    // （以及它所在的视图刷新链路）一起带崩，更不该变成 uncaught 刷屏 ——
    // 用户当天在错误日志里看到 14 条同款报错就是这么来的。失败记诊断日志即可。
    let counts: Record<string, number>
    try {
      counts = getReferenceCounts(this.app, this.blocks)
    } catch (e) {
      recordDiagnostic('error', '[refreshReferenceCounts] 引用扫描失败: ' + String(e))
      return
    }
    for (const block of this.blocks) {
      block.referenceCount = counts[block.id] || 0
    }
    // 派发事件：文档内已渲染的「被引用」角标增量刷新（无需整文档重渲染）。
    try { this.app.workspace.trigger('highlight-blocks:refcounts-updated') } catch (e) {
      /* noop */
      swallow('main:silent', e)
    }
  }

  /**
   * 文档内高亮块底部「被引用 N」角标：按最新 referenceCount 增量更新（不依赖文档重渲染）。
   * 供 postprocessor 首次渲染与 refreshReferenceCounts 派发的 refcounts-updated 事件共用。
   */
  private updateRefBadge(metaEl: HTMLElement, blockId: string): void {
    const refCount = this.blocks.find(b => b.id === blockId)?.referenceCount || 0
    let refEl = metaEl.querySelector('.hl-meta-ref') as HTMLElement | null
    if (refCount > 0) {
      if (!refEl) {
        refEl = document.createElement('span')
        refEl.className = 'hl-meta-ref'
        refEl.addEventListener('click', (e: Event) => {
          e.preventDefault()
          e.stopPropagation()
          this.openReferenceViewForBlock(blockId)
        })
        metaEl.appendChild(refEl)
      }
      refEl.textContent = String(refCount)
    } else if (refEl) {
      refEl.remove()
    }
  }

  /** 打开引用视图并定位到指定高亮块（文档菜单「在引用视图查看」/ 文档内引用数量角标点击共用）。
   *  阶段 1：主视图已退化为导航壳，改为直接激活独立引用视图，并经 pendingReferenceFocus 复用其定位机制。 */
  private async openReferenceViewForBlock(blockId: string): Promise<void> {
    try {
      ;(this as any).pendingReferenceFocus = { blockId, nonce: Date.now() }
      await this.activateReferenceManagerView()
    } catch (err) {
      recordDiagnostic('error', '[HighlightBlocks] 在引用视图查看失败: ' + String(err))
      new Notice('打开失败: ' + (err as Error).message)
    }
  }
  
  // 显示引用对话框
  showReferenceDialog(blockId: string, referenceData: { count: number, files: Array<{ filePath: string, fileName: string, lineNumber: number, context: string }> }): void {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    
    const modal = new (class extends Modal {
      app: App
      plugin: IHighlightBlocksPlugin
      blockId: string
      referenceData: { count: number, files: Array<{ filePath: string, fileName: string, lineNumber: number, context: string }> }
      
      constructor(app: App, plugin: IHighlightBlocksPlugin, blockId: string, referenceData: { count: number, files: Array<{ filePath: string, fileName: string, lineNumber: number, context: string }> }) {
        super(app)
        this.app = app
        this.plugin = plugin
        this.blockId = blockId
        this.referenceData = referenceData
      }
      
      onOpen() {
        const { contentEl } = this
        contentEl.empty()
        
        contentEl.style.padding = '20px'
        contentEl.style.maxWidth = '600px'
        contentEl.style.margin = '0 auto'
        
        // 标题
        const title = contentEl.createEl('h2', { text: '高亮块引用信息' })
        title.style.marginBottom = '16px'
        title.style.color = 'var(--text-normal)'
        
        // 高亮块信息
        const blockInfo = contentEl.createDiv()
        blockInfo.style.marginBottom = '20px'
        blockInfo.style.padding = '16px'
        blockInfo.style.backgroundColor = 'var(--background-secondary)'
        blockInfo.style.borderRadius = '8px'
        
        const blockTitle = blockInfo.createEl('div', { 
          text: block.title || block.content.substring(0, 60)
        })
        blockTitle.style.fontWeight = '600'
        blockTitle.style.marginBottom = '8px'
        
        const blockFile = blockInfo.createEl('div', { 
          text: `📄 ${block.fileName}`
        })
        blockFile.style.fontSize = '12px'
        blockFile.style.color = 'var(--text-muted)'
        
        // 引用计数
        const countInfo = contentEl.createDiv()
        countInfo.style.marginBottom = '16px'
        // 全仓最后一处「模板串塞 innerHTML」：虽然这里只插数字，但保持"用户可控
        // 字段一律走文本节点"的一致口径，方便以后用 grep 一眼判安全（阶段 0.1）
        const countLine = countInfo.createDiv()
        countLine.style.fontSize = '16px'
        countLine.style.fontWeight = '600'
        countLine.style.color = 'var(--text-normal)'
        countLine.textContent = `🔗 被引用到 ${this.referenceData.count} 个文件`
        
        if (this.referenceData.files.length > 0) {
          const fileList = contentEl.createDiv()
          fileList.style.display = 'flex'
          fileList.style.flexDirection = 'column'
          fileList.style.gap = '12px'
          
          this.referenceData.files.forEach(ref => {
            const fileItem = fileList.createDiv()
            fileItem.style.padding = '16px'
            fileItem.style.backgroundColor = 'var(--background-secondary)'
            fileItem.style.borderRadius = '8px'
            fileItem.style.cursor = 'pointer'
            fileItem.style.transition = 'all 0.2s ease'
            
            fileItem.onmouseover = () => {
              fileItem.style.backgroundColor = 'var(--background-modifier-hover)'
            }
            fileItem.onmouseout = () => {
              fileItem.style.backgroundColor = 'var(--background-secondary)'
            }
            fileItem.onclick = () => {
              this.plugin.openFileAtLine(ref.filePath)
              this.close()
            }
            
            const fileName = fileItem.createDiv()
            const svg = fileName.createEl('svg' as any, {
              attr: {
                width: '16', height: '16', viewBox: '0 0 24 24', fill: 'none',
                stroke: 'currentColor', 'stroke-width': '2',
                style: 'margin-right: 8px; display: inline-block; vertical-align: middle;',
              },
            })
            svg.createEl('path' as any, { attr: { d: 'M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' } })
            svg.createEl('polyline' as any, { attr: { points: '13 2 13 9 20 9' } })
            // 安全：用户文档名用文本节点，杜绝 innerHTML XSS
            const nameSpan = fileName.createEl('span', {
              attr: { style: 'font-weight: 600; vertical-align: middle;' },
            })
            nameSpan.textContent = ref.fileName
            
            if (ref.context) {
              const contextText = fileItem.createDiv()
              contextText.style.marginTop = '8px'
              contextText.style.fontSize = '12px'
              contextText.style.color = 'var(--text-muted)'
              contextText.style.paddingLeft = '24px'
              contextText.textContent = ref.context + '...'
            }
            
            const hint = fileItem.createDiv()
            hint.style.marginTop = '8px'
            hint.style.paddingLeft = '24px'
            hint.style.fontSize = '11px'
            hint.style.color = 'var(--color-accent)'
            hint.textContent = '点击跳转到引用位置'
          })
        } else {
          const noRef = contentEl.createDiv()
          noRef.style.textAlign = 'center'
          noRef.style.padding = '40px'
          noRef.style.color = 'var(--text-muted)'
          noRef.textContent = '暂无引用'
        }
      }
      
      onClose() {
        const { contentEl } = this
        contentEl.empty()
      }
    })(this.app, this, blockId, referenceData)
    
    modal.open()
  }
  
  // 打开文件并跳转到 block id（使用 Obsidian 原生双向链接）
  async openFileAtLine(filePath: string, _lineNumber?: number, blockId?: string, refToBlockId?: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) return

    // 引用位置定位：实时解析指向 refToBlockId 的链接所在行，避免文档编辑后缓存行号过期导致跳转错位
    if (refToBlockId) {
      let line = _lineNumber
      try {
        const cache = this.app.metadataCache.getFileCache(file)
        const links = [...(cache?.links || []), ...(cache?.embeds || [])]
        for (const link of links) {
          const id = extractBlockIdFromLink(link.link)
          if (id === refToBlockId && link.position?.start) {
            line = link.position.start.line
            break
          }
        }
      } catch (e) {
        // 解析失败则回退到缓存行号
        swallow('main:silent', e)
      }
      const leaf = this.app.workspace.getLeaf(false)
      await leaf.openFile(file, line != null ? { eState: { line } } : undefined)
      return
    }

    if (blockId) {
      // 校验块锚点是否真实存在于文档：存在则精确跳转；不存在（幽灵块/锚点已失）
      // 则回退到行号定位，避免点击"实际上不存在"的块时无效跳转
      let anchorExists = false
      try {
        const content = await this.app.vault.cachedRead(file)
        anchorExists = content
          .split('\n')
          .some(l => { const t = l.trim(); return t === `^${blockId}` || /^>\s*\^/.test(t) && t.endsWith('^' + blockId) })
      } catch (e) {
        anchorExists = false
      }

      if (anchorExists) {
        await this.app.workspace.openLinkText(`#^${blockId}`, filePath)
        this.highlightCalloutInDocument(blockId)
        return
      }

      // 回退：按行号打开（行号可能随编辑偏移，但至少落在块附近）
      const leaf = this.app.workspace.getLeaf(false)
      await leaf.openFile(file, _lineNumber ? { eState: { line: _lineNumber } } : undefined)
      this.highlightCalloutInDocument(blockId)
      return
    }

    const leaf = this.app.workspace.getLeaf(false)
    // [ERR-BLOCK] 末分支尊重行号
    await leaf.openFile(file, _lineNumber != null ? { eState: { line: _lineNumber } } : undefined)
  }

  /** 文档内跳转到高亮块后，找到对应 callout 并临时脉冲高亮，便于核对跳转位置是否正确 */
  private highlightCalloutInDocument(blockId: string): void {
    let waited = 0
    const tryHighlight = (): boolean => {
      const el = document.querySelector(`.callout[data-block-id="${blockId}"]`) as HTMLElement | null
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('hl-jump-highlight')
        window.setTimeout(() => el.classList.remove('hl-jump-highlight'), 2200)
        return true
      }
      return false
    }
    const tick = () => {
      if (tryHighlight()) return
      if (waited < 1500) {
        waited += 60
        window.setTimeout(tick, 60)
      }
    }
    window.setTimeout(tick, 80)
  }

  async updateBlockDynamicFields(blockId: string, updates: Partial<Pick<HighlightBlock, 'copiedCount' | 'lastCopiedAt' | 'updatedAt' | 'isFavorite' | 'planToCite'>>) {
    // 持久化到 dynamic-data.json（唯一动态元数据权威源）
    const cacheManager = getCacheManager()
    if (cacheManager) {
      cacheManager.updateBlockMeta(blockId, {
        copiedCount: updates.copiedCount,
        lastCopiedAt: updates.lastCopiedAt,
        isFavorite: updates.isFavorite,
        planToCite: updates.planToCite
      })
    }
    // 同步内存块（UI 即时反映）
    const block = this.blocks.find(b => b.id === blockId)
    if (block) {
      if (updates.copiedCount !== undefined) block.copiedCount = updates.copiedCount
      if (updates.lastCopiedAt !== undefined) block.lastCopiedAt = updates.lastCopiedAt
      if (updates.updatedAt !== undefined) block.updatedAt = updates.updatedAt
      if (updates.isFavorite !== undefined) block.isFavorite = updates.isFavorite
      if (updates.planToCite !== undefined) block.planToCite = updates.planToCite
    }
  }

  async togglePlanToCite(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    const next = !block.planToCite
    block.planToCite = next
    getCacheManager()?.updateBlockMeta(blockId, { planToCite: next })
    // ② 标签仅作文档侧呈现：与 planToCite 单一真相源收敛（标记即写 #计划引用，取消即删；失败不影响主流程）
    await this.syncPlanTag(block, next).catch(() => {})
    new Notice(next ? '已加入计划引用' : '已取消计划引用')
    this.recordMemoryLog('cite', blockId, (next ? '标记计划引用' : '取消计划引用') + `《${block.title || block.content}》`)
    this.updateViews()
  }

  /**
   * 待回收标记：人工排定的「未来可能删掉」。只写 dynamic-data.json，不碰 markdown，
   * 所以打标/取消都是瞬时动作、不会改笔记 mtime。
   * 回收站「清理候选」页把它单独列在最前（人工判断优先于任何自动规则）。
   */
  async togglePendingRecycle(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    const next = !block.pendingRecycle
    block.pendingRecycle = next
    getCacheManager()?.updateBlockMeta(blockId, { pendingRecycle: next })
    new Notice(next ? '已标记为待回收 · 到「回收站 › 清理候选」里审' : '已取消待回收标记')
    this.recordMemoryLog('cite', blockId, (next ? '标记待回收' : '取消待回收') + `《${block.title || block.content}》`)
    this.updateViews()
  }

  /**
   * 设置卡片状态（C2）。只写 dynamic-data.json，**不碰 markdown**，
   * 因此没有扫描/迁移成本；传 undefined 表示清除显式状态（回落到主题派生）。
   */
  async setCardStatus(blockId: string, status: CardStatus | undefined): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    if (status === undefined) {
      delete (block as { cardStatus?: CardStatus }).cardStatus
      getCacheManager()?.updateBlockMeta(blockId, { cardStatus: undefined })
    } else {
      ;(block as { cardStatus?: CardStatus }).cardStatus = status
      getCacheManager()?.updateBlockMeta(blockId, { cardStatus: status })
    }
    const label = status ? CARD_STATUS_META[status].label : '未设置（按主题派生）'
    new Notice(`状态已设为「${label}」`)
    this.recordMemoryLog('cite', blockId, `状态改为「${label}」《${block.title || block.content}》`)
    this.updateViews()
  }

  /**
   * 问题台（T7）：写问答动态字段。
   * 要点与 setCardStatus 一致：**先改内存里的 block，再落 dynamic-data**，
   * 两步顺序反了会出现"界面不更新、重启才生效"或"写了但被下一次扫描覆盖"。
   */
  async setBlockQA(blockId: string, patch: Partial<{
    isQuestion: boolean
    solveState: 'open' | 'answered' | 'dead' | undefined
    parentBlock: string | undefined
    branchState: 'main' | 'branch' | undefined
    best: boolean
    signpost: string | undefined
    signpostViews: number
    signpostTo: string | undefined
  }>): Promise<void> {
    const block = this.blocks.find((b) => b.id === blockId)
    if (!block) return
    Object.assign(block as unknown as Record<string, unknown>, patch)
    getCacheManager()?.updateBlockMeta(blockId, patch as never)
    this.updateViews()
  }

  /** 让 #计划引用 标签与 planToCite 单一真相源收敛：文档侧呈现，标记即写、取消即删 */
  private async syncPlanTag(block: HighlightBlock, on: boolean): Promise<void> {
    if (!block.filePath) return
    const file = this.app.vault.getAbstractFileByPath(block.filePath)
    if (!(file instanceof TFile)) return
    const rawId = block.id.startsWith('hl-') ? block.id.slice(3) : block.id
    const PLAN_TAG = '计划引用'
    // 写锁（阶段 0.3）：勾选/取消「计划引用」会改正文，与编辑器自动保存并发时
    // process 的读-改-写会互相覆盖，导致标签写了又没
    await withFileWriteLock(file.path, () => this.app.vault.process(file, (data: string) => {
      const lines = data.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().startsWith('> ^hl-' + rawId)) {
          const cIdx = i - 1
          if (cIdx >= 0) {
            if (on) {
              if (!lines[cIdx].includes('#' + PLAN_TAG)) lines[cIdx] = lines[cIdx].replace(/\s+$/, '') + ' #' + PLAN_TAG
            } else {
              lines[cIdx] = lines[cIdx].replace('#' + PLAN_TAG, '').replace(/\s+/g, ' ').trim()
            }
          }
          break
        }
      }
      return lines.join('\n')
    }))
  }

  async getBlockDynamicData(blockId: string): Promise<BlockMeta> {
    const cacheManager = getCacheManager()
    if (!cacheManager) return { copiedCount: 0, lastCopiedAt: null, isFavorite: false, lastAccessedAt: null } as BlockMeta
    return cacheManager.getBlockMeta(blockId) ?? { copiedCount: 0, lastCopiedAt: null, isFavorite: false, lastAccessedAt: null }
  }

  async toggleFavorite(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    block.isFavorite = !block.isFavorite
    // 仅持久化动态元数据到 dynamic-data.json（启动合并只认此文件）；旧 dataLayer 不负责 isFavorite 持久化，否则重启丢失。
    getCacheManager()?.updateBlockMeta(blockId, { isFavorite: block.isFavorite })
    this.recordMemoryLog('favorite', blockId, (block.isFavorite ? '收藏了' : '取消收藏') + `《${block.title || block.content}》`)
    this.updateViews()
  }

  async toggleStar(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    const max = this.settings.starMaxCount ?? 100
    if (!block.isStar) {
      if (this.blocks.filter(b => b.isStar).length >= max) {
        new Notice('星标已达上限（' + max + '），无法再添加')
        return
      }
      block.isStar = true
      block.isFavorite = false
      getCacheManager()?.updateBlockMeta(blockId, { isStar: true, isFavorite: false })
    } else {
      block.isStar = false
      getCacheManager()?.updateBlockMeta(blockId, { isStar: false })
    }
    this.recordMemoryLog('star', blockId, (block.isStar ? '星标了' : '取消星标') + `《${block.title || block.content}》`)
    this.updateViews()
  }

  /** 溪流/降水漫游：评分三档（0 未评 / 1 一般 / 3 精华），写回 dynamic-data.json 的 userRating */
  async handleRate(blockId: string, rating: UserRating): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    block.userRating = rating
    getCacheManager()?.updateBlockMeta(blockId, { userRating: rating })
    const rlabel = rating === 3 ? '精华' : rating === 1 ? '一般' : '未评'
    this.recordMemoryLog('rate', blockId, `为《${block.title || block.content}》评分：${rlabel}`)
    this.updateViews()
  }

  /** 内联小编辑器保存：仅改正文，复用既有 updateBlockInFile 改写路径 */
  async saveBlockContent(blockId: string, content: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (!block) return
    await this.getBlockService().updateBlockInFile(
      blockId,
      content,
      block.tags || [],
      (block as any).note,
      block.theme,
      block.title,
      block
    )
    new Notice('已保存正文')
    this.recordMemoryLog('edit', blockId, `修订了《${block.title || block.content}》`)
  }

  async editBlock(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    if (block) {
      const existingThemes = this.settings.themes.map(t => t.name)
      
      const modal = new (class extends Modal {
        private root: ReturnType<typeof ReactDOM.createRoot> | null = null
        constructor(app: App, private block: HighlightBlock, private plugin: IHighlightBlocksPlugin) {
          super(app)
        }

        onOpen() {
          const { contentEl } = this
          contentEl.empty()

          const viewEl = contentEl.createDiv({ cls: 'hb-highlight-blocks-edit-modal' })
          this.root = ReactDOM.createRoot(viewEl)
          this.root.render(
            <ErrorBoundary>
            <EditBlockModal
              app={this.app}
              block={this.block}
              onClose={() => this.close()}
              onSave={(blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string) => {
                this.handleSave(blockId, content, tags, note, theme, title)
                this.close()
              }}
              isMobile={isMobile()}
              themes={(() => {
  const _seen = new Set()
  const _list: any[] = []
  const _add = (t: any) => { if (!t || !t.name || _seen.has(t.name)) return; _seen.add(t.name); _list.push(t) }
  const _cfg = ((this.plugin.settings && this.plugin.settings.themes) || [])
  for (const t of _cfg) _add(t)
  const _bt = this.block && this.block.theme
  if (_bt) _add({ name: _bt, color: '#6366f1' })
  for (const b of (this.plugin.blocks || [])) {
    const t = b && b.theme
    if (t && typeof t === 'string') {
      const ex = _cfg.find((c: any) => c.name === t)
      _add(ex || { name: t, color: '#6366f1' })
    }
  }
  for (const t of (this.plugin.getAvailableThemesForEditor() || [])) _add(t)
  return _list
})()}
              allTags={this.plugin.getAvailableTagsForEditModal()}
              tagColors={this.plugin.settings.tagColors}
              blocks={this.plugin.blocks}
              onNavigate={(filePath: string, lineNumber: number, blockId: string, refToBlockId?: string) => this.plugin.openFileAtLine(filePath, lineNumber, blockId, refToBlockId)}
              onCreateTheme={(name: string, color: string, templateId?: number) => this.plugin.createTheme(name, color, templateId)}
              onUpdateThemeColor={(name: string, color: string) => this.plugin.updateThemeColor(name, color)}
              onUpdateThemeTemplate={(name: string, templateId: number | null) => this.plugin.updateThemeSkin(name, 'doc', templateId)}
            />
            </ErrorBoundary>
          )
        }

        onClose() {
          this.root?.unmount()
          const { contentEl } = this
          contentEl.empty()
        }

        async handleSave(blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string) {
          await this.plugin.updateBlockInFile(blockId, content, tags, note, theme, title)
        }
      })(this.app, block, this)

      modal.open()
    }
  }

  private getBlockService(): BlockService {
    if (!this.blockService) {
      this.blockService = new BlockService({
        app: this.app,
        blocks: this.blocks,
        onBlocksChanged: (blocks) => { this.blocks = blocks },
        onSaveData: async () => { await saveAllBlocksToCache(this.blocks) },
        getAllTags: () => this.getAllTags(),
        getAllThemes: () => this.settings.themes,
        starMaxCount: this.settings.starMaxCount,
        refreshViews: () => this.refreshViews(),
        runExclusiveData: (io, mutator) => runExclusiveData(io, mutator),
        removeBlockData: (id) => removeBlockData(id),
        generateFarewellMessage: (b) => generateFarewellMessageText(b)
      });
    }
    return this.blockService;
  }

  async deleteBlock(blockId: string): Promise<void> {
    const block = this.blocks.find(b => b.id === blockId)
    const label = block ? `《${block.title || block.content}》` : ''
    await this.getBlockService().deleteBlock(blockId)
    this.recordMemoryLog('delete', blockId, `删除了${label}`)
  }

  /**
   * 合并孪生居民：把 b 的正文并入 a（写入 callout 文件，彻底删除 b 的文件块），
   * 并在 data.json / 内存中合并内容、移除 b。不触发「遣散」告别消息。
   * 合并是破坏性操作，调用方应先二次确认。
   */
  async mergeTwinBlocks(aId: string, bId: string): Promise<void> {
    return this.getBlockService().mergeTwinBlocks(aId, bId)
  }

  private generateFarewellMessage(block: HighlightBlock): string {
    return generateFarewellMessageText(block)
  }

  async updateBlockInFile(blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string, existingBlock?: HighlightBlock, opts?: { silent?: boolean }) {
    // 先标记写回窗口：这次 vault.modify 是我们自己造成的，
    // 防抖刷新要顺延到窗口结束，否则用户眼前的卡片会在 500ms 后被整树 churn 一次（HB-05 回跳）。
    const writePath = existingBlock?.filePath ?? this.blocks.find(b => b.id === blockId)?.filePath
    if (writePath) markBlockWrite(writePath)
    const result = await this.getBlockService().updateBlockInFile(blockId, content, tags, note, theme, title, existingBlock, opts)
    // 视图内编辑：文档写回是即时的，视图不应再等 500ms 文件防抖（HB-05）。
    try { emitHighlightChange({ kind: 'update', blockIds: [blockId], filePath: writePath, source: 'updateBlockInFile' }) } catch (_) {
      /* 忽略 */
      swallow('main:silent', _)
    }
    return result
  }
  
  // ================ 视图管理 ================
  private async activateViewByType(viewType: string): Promise<WorkspaceLeaf | null> {
    const { workspace } = this.app
    
    const existingLeaf = workspace.getLeavesOfType(viewType).first()
    if (existingLeaf) {
      workspace.revealLeaf(existingLeaf)
      return existingLeaf
    }
    
    const leaf = workspace.getLeaf('tab')
    await leaf.setViewState({ type: viewType })
    workspace.revealLeaf(leaf)
    return leaf
  }
  
  async activateView() {
    await this.activateViewByType(HIGHLIGHT_BLOCKS_VIEW_TYPE)
  }
  
  async activateMemoryEcoView() {
    await this.activateViewByType(MEMORY_ECO_VIEW_TYPE)
  }

  async activateFieldManorView() {
    await this.activateViewByType(FIELD_MANOR_VIEW_TYPE)
  }

  async activateMemoriaView() {
    await this.activateViewByType(MEMORIA_VIEW_TYPE)
  }

  async activateFlomoView() {
    await this.activateViewByType(FLOMO_VIEW_TYPE)
  }

  /** 打开 Flomo 视图并滚动+高亮到指定块（溪流/地层「在 Flomo 打开」联动） */
  async activateFlomoViewAndFocus(blockId: string): Promise<void> {
    await this.locateBlockToView(blockId, 'flomo')
  }

  /** 全局快捷捕获：唤起弹窗把灵感写入 收件箱.md（inbox）或 记一条闪念（memoria） */
  openQuickCapture(target: 'inbox' | 'memoria' = 'inbox') {
    const memoriaFolder = (this.settings?.memoriaFolder || '闪念') as string
    const modal = new QuickCaptureModal(this.app, target, memoriaFolder)
    modal.open()
  }

  async activateReferenceManagerView() {
    await this.activateViewByType(REFERENCE_MANAGER_VIEW_TYPE)
  }

  async activateBrowseView() {
    await this.activateViewByType(BROWSE_VIEW_TYPE)
  }

  async activateHealthCenterView() {
    await this.activateViewByType(HEALTH_CENTER_VIEW_TYPE)
  }

  async activateStatsView() {
    await this.activateViewByType(STATS_VIEW_TYPE)
  }

  async activateStarMapView() {
    await this.activateViewByType(STAR_MAP_VIEW_TYPE)
  }

  /** 矿脉：库内候选推荐（只推荐不自动摘） */
  async activateMineView() {
    await this.activateViewByType(MINE_VIEW_TYPE)
  }

  /** 虚拟朋友：打开对话视图（每次打开都重新装配上下文并开一场新会话） */
  async activateFriendView() {
    await this.activateViewByType(FRIEND_VIEW_TYPE)
  }

  /** 回收站：容量控制台 */
  async activateRecycleBinView() {
    await this.activateViewByType(RECYCLE_BIN_VIEW_TYPE)
  }

  async activateGrowthTrajectoryView(section?: 'time' | 'growth' | 'record') {
    this.pendingGrowthSection = section ?? null
    await this.activateViewByType(GROWTH_TRAJECTORY_VIEW_TYPE)
    // P0-2 修复：视图已打开时 activateViewByType 只 reveal 不重建，这里主动刷一次，
    // 让 GrowthTrajectoryRoot 消费 pendingGrowthSection 并切到目标 tab。
    this.growthTrajectoryView?.refresh?.()
  }

  async activateWritingDeskView() {
    const { workspace } = this.app
    const existing = workspace.getLeavesOfType(WRITING_DESK_VIEW_TYPE)
    if (existing.length > 0) {
      workspace.revealLeaf(existing[0])
      return
    }
    // 与灯塔同一原则：不替换用户左栏里现有的面板。
    // getLeftLeaf(false) + setViewState 会把左栏当前标签（文件浏览器/搜索/大纲）直接顶掉。
    let leaf: WorkspaceLeaf | null = null
    const ws: any = workspace
    if (typeof ws.ensureSideLeaf === 'function') {
      leaf = await ws.ensureSideLeaf(WRITING_DESK_VIEW_TYPE, 'left', { active: true, reveal: true, split: false })
    } else {
      leaf = workspace.getLeftLeaf(false) || workspace.getLeftLeaf(true)
      if (leaf) await leaf.setViewState({ type: WRITING_DESK_VIEW_TYPE, active: true })
    }
    if (!leaf) return
    workspace.revealLeaf(leaf)
  }

  /**
   * 打开「灯塔检索」左侧边栏。
   *
   * ⚠️ 绝不允许清理左栏里的其它标签：
   * 旧实现有一个 detachOtherLeftLeaves()，会把左栏里除灯塔外的所有 leaf 全部 detach
   * （注释理由是「让灯塔独占整栏高度」），后果是把用户的**文件浏览器 / 搜索 / 大纲等原生面板直接关掉且不恢复**；
   * 用户再关掉灯塔，左栏就只剩「侧边栏为空，请尝试拖动一个标签页到此处」。
   * 那是不可逆的用户状态破坏，已彻底移除，改用官方 ensureSideLeaf：
   * 只确保「灯塔」这一个视图存在，绝不触碰别人的标签（份额高度换取用户布局安全）。
   */
  async activateLighthouseSidebar(): Promise<WorkspaceLeaf | null> {
    const { workspace } = this.app
    try {
      const existing = workspace.getLeavesOfType(LIGHTHOUSE_SIDEBAR_VIEW_TYPE).first()
      if (existing) {
        workspace.revealLeaf(existing)
        // 重新激活时补齐最新 blocks（避免还停留在旧的空索引快照上）
        await this.lighthouseSidebarView?.refresh()
        return existing
      }
      let leaf: WorkspaceLeaf | null = null
      const ws: any = workspace
      if (typeof ws.ensureSideLeaf === 'function') {
        // Obsidian 1.7.2+：已存在则复用、不存在则新建，非破坏性
        leaf = await ws.ensureSideLeaf(LIGHTHOUSE_SIDEBAR_VIEW_TYPE, 'left', { active: true, reveal: true, split: false })
      } else {
        // 老版本兜底：复用左栏已有 leaf 或新建一个，同样不关闭任何其它标签
        leaf = workspace.getLeftLeaf(false) || workspace.getLeftLeaf(true)
        if (leaf) await leaf.setViewState({ type: LIGHTHOUSE_SIDEBAR_VIEW_TYPE, active: true })
      }
      if (!leaf) {
        new Notice('无法创建左侧边栏')
        return null
      }
      workspace.revealLeaf(leaf)
      // 刚挂载时可能赶上块索引尚未填充，主动刷新一次确保主题/标签候选非空
      await this.lighthouseSidebarView?.refresh()
      return leaf
    } catch (e) {
      recordDiagnostic('error', '[activateLighthouseSidebar] 打开失败（已隔离）: ' + String(e))
      return null
    }
  }

  /** 开关灯塔侧边栏（已存在则收起） */
  async toggleLighthouseSidebar(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(LIGHTHOUSE_SIDEBAR_VIEW_TYPE).first()
    if (existing) {
      await existing.detach()
      this.lighthouseSidebarView = null
    } else {
      await this.activateLighthouseSidebar()
    }
  }
  
  async activateSidebar() {
    const { workspace } = this.app
    
    const existingLeaves = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE)
    if (existingLeaves.length > 0) {
      // 孤儿 leaf 自愈：view 为空(broken/已被销毁)时先 detach，再走下方重建，避免一直显示"插件不再活动"
      if (!existingLeaves[0].view) {
        try {
          await existingLeaves[0].detach()
          this.sidebarView = null
        } catch (e) {
          console.error('[highlight-blocks] 清理失效侧栏 leaf 失败', e)
        }
        // 继续往下重建
      } else {
        workspace.revealLeaf(existingLeaves[0])
        return
      }
    }
    
    // 同上：用 ensureSideLeaf 非破坏地确保本视图存在，不顶掉用户右栏的
    // 大纲 / 反向链接 / 标签等原生面板。
    // ⚠️ 该方法会在 onLayoutReady 里随 settings.showSidebar 自动执行，
    // 若用旧的 getRightLeaf(false)+setViewState，等于每次启动都换掉用户的右栏。
    let rightLeaf: WorkspaceLeaf | null = null
    const ws: any = workspace
    if (typeof ws.ensureSideLeaf === 'function') {
      rightLeaf = await ws.ensureSideLeaf(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE, 'right', { active: true, reveal: true, split: false })
    } else {
      rightLeaf = workspace.getRightLeaf(false) || workspace.getRightLeaf(true)
      if (rightLeaf) {
        await rightLeaf.setViewState({ type: HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE, active: true })
      }
    }

    if (!rightLeaf) {
      new Notice('无法创建右侧边栏')
      return
    }

    workspace.revealLeaf(rightLeaf)
  }
  
  showThemeManagementPanel() {
    this.themeManagementPanelVisible = true
    this.renderThemeManagementPanel()
  }

  /**
   * 主题管理面板（卡片风格的唯一入口）。
   *
   * 【2026-10-22 修复「弹窗被盖住 / 只露出一条」】
   * 旧实现是手写 `position: fixed + z-index:1000` 的覆盖层挂到 document.body：
   * 设置页本身也是 Obsidian 的 modal（层级与层叠上下文都更高），于是这个覆盖层
   * 被设置页盖住 / 被裁成一条，用户看到的就是「先被设置页面盖住，再被主题管理盖住」。
   * 改用 Obsidian 原生 `Modal`：层级、Esc 关闭、焦点圈禁、移动端适配全部交给平台，
   * 不再自己猜 z-index。
   */
  renderThemeManagementPanel() {
    // 幂等：重复打开先收掉上一个，避免叠两层
    if (this.themeManagementRoot) {
      try { this.themeManagementRoot.unmount() } catch (e) {
        /* 已卸载则忽略 */
        swallow('main:silent', e)
      }
      this.themeManagementRoot = null
    }
    if (this.themeModal) { try { this.themeModal.close() } catch (e) {
      /* 已关闭则忽略 */
      swallow('main:silent', e)
    } ; this.themeModal = null }

    const modal = new Modal(this.app)
    this.themeModal = modal
    // 尺寸：桌面宽 940 / 高 760，小屏自动收缩（Modal 自带移动端处理）
    modal.modalEl.style.width = 'min(940px, 94vw)'
    modal.modalEl.style.maxWidth = '94vw'
    modal.modalEl.style.height = 'min(760px, 86vh)'
    modal.modalEl.style.maxHeight = '86vh'
    modal.modalEl.style.display = 'flex'
    modal.modalEl.style.flexDirection = 'column'
    modal.modalEl.style.overflow = 'hidden'
    modal.contentEl.style.padding = '0'
    modal.contentEl.style.margin = '0'
    // 内容区整体可滚动：面板内还有二级列表（主题列表 / 皮肤网格），不给滚动会被裁掉
    modal.contentEl.style.overflowY = 'auto'
    modal.contentEl.style.overflowX = 'hidden'

    const handleClose = () => {
      this.themeManagementPanelVisible = false
      if (this.themeManagementRoot) {
        try { this.themeManagementRoot.unmount() } catch (e) {
          /* 已卸载则忽略 */
          swallow('main:silent', e)
        }
        this.themeManagementRoot = null
      }
      modal.close()
    }
    // Esc / 点遮罩 / 关闭按钮都会走到 onClose：这里只做清理，不再移除手写 DOM
    modal.onClose = () => {
      this.themeManagementPanelVisible = false
      if (this.themeManagementRoot) {
        try { this.themeManagementRoot.unmount() } catch (e) {
          /* 已卸载则忽略 */
          swallow('main:silent', e)
        }
        this.themeManagementRoot = null
      }
      if (this.themeModal === modal) this.themeModal = null
    }


    const handleImportThemes = async (imported: Array<{ name: string; color: string; templateId?: number; docSkinId?: number }>) => {
      for (const t of imported) {
        if (!t || !t.name) continue
        const existing = this.settings.themes.find(x => x.name === t.name)
        if (existing) {
          existing.color = t.color
          // 导入的旧 templateId / docSkinId 统一落到文档内风格
          if (t.docSkinId) existing.docSkinId = t.docSkinId
          else if (t.templateId) existing.docSkinId = t.templateId
          else delete existing.docSkinId
        } else {
          this.settings.themes.push({
            name: t.name,
            color: t.color,
            ...(t.docSkinId ? { docSkinId: t.docSkinId } : (t.templateId ? { docSkinId: t.templateId } : {}))
          })
        }
      }
      await saveSettings(this, this.settings)
      this.updateCalloutStyles()
      if (this.themeManagementRoot) {
        try { this.themeManagementRoot.unmount() } catch (e) {
          /* 已卸载则忽略 */
          swallow('main:silent', e)
        }
        this.themeManagementRoot = null
      }
      // 导入后面板整体重开一次（Modal 版：close 会触发 onClose 清理，再 render 新的）
      handleClose()
      this.renderThemeManagementPanel()
    }
    
    const handleCreateTheme = async (themeName: string, color: string, templateId?: number) => {
      const existingTheme = this.settings.themes.find(t => t.name === themeName)
      if (existingTheme) {
        return { success: false, message: `主题「${themeName}」已存在` }
      }
      
      this.settings.themes.push({ 
        name: themeName, 
        color,
        ...(templateId ? { templateId } : {})
      })
      await saveSettings(this, this.settings)
      this.updateCalloutStyles()
      return { success: true, message: '' }
    }
    
    const handleUpdateThemeColor = (themeName: string, color: string) => {
      const theme = this.settings.themes.find(t => t.name === themeName)
      if (theme) {
        theme.color = color
        saveSettings(this, this.settings)
        this.updateCalloutStyles()
      }
    }
    
    const handleUpdateThemeSkin = (themeName: string, scope: 'view' | 'doc', skinId: number | null) => {
      const theme = this.settings.themes.find(t => t.name === themeName)
      if (theme) {
        if (scope === 'view') {
          if (skinId == null) delete theme.viewSkinId
          else theme.viewSkinId = skinId
        } else {
          if (skinId == null) delete theme.docSkinId
          else theme.docSkinId = skinId
        }
        saveSettings(this, this.settings)
        this.updateCalloutStyles()
      }
    }
    
    // 全局默认皮肤：统一走 ThemeController（内部已 saveSettings + 刷新视图 + 重注入 callout 样式）
    const handleUpdateGlobalSkin = (scope: 'view' | 'doc', skinId: number | null) => {
      void updateGlobalSkin(this, scope, skinId).catch((e) => {
        recordDiagnostic('error', '[updateGlobalSkin] 失败: ' + String(e))
        new Notice('设置卡片风格失败')
      })
    }

    const handleRenameTheme = async (oldName: string, newName: string) => {
      const existingTheme = this.settings.themes.find(t => t.name === newName)
      if (existingTheme) {
        return { success: false, message: `主题「${newName}」已存在` }
      }
      
      const theme = this.settings.themes.find(t => t.name === oldName)
      if (theme) {
        theme.name = newName
        await saveSettings(this, this.settings)
      }
      return { success: true, message: '' }
    }
    
    // 委托 ThemeController.deleteTheme：弹迁移对话框 → 回写 md 文件 → 更新内存块 → 保存设置。
    // 旧实现只改内存再重扫：md 里的 callout 仍是旧主题名，重扫后又被读回来，
    // 表现为「视图里显示未分类、文档里还是旧主题」来回抖动。
    const handleDeleteTheme = async (themeName: string) => {
      const res = await deleteTheme(this, themeName)
      if (res.success || res.message !== '已取消删除') {
        new Notice(res.message || '删除主题失败')
      }
    }
    
    const root = ReactDOM.createRoot(modal.contentEl)
    this.themeManagementRoot = root
    root.render(
      <ErrorBoundary fallback="主题管理面板加载出错">
        <ThemeManagementPanel
          blocks={this.blocks}
          tagColors={this.settings.tagColors}
          themes={this.settings.themes}
          isMobile={Platform.isMobile}
          cardStyle={this.settings.cardStyle ?? null}
          onUpdateGlobalSkin={handleUpdateGlobalSkin}
          onCreateTheme={handleCreateTheme}
          onUpdateThemeColor={handleUpdateThemeColor}
          onUpdateThemeSkin={handleUpdateThemeSkin}
          onRenameTheme={handleRenameTheme}
          onDeleteTheme={handleDeleteTheme}
          onImportThemes={handleImportThemes as any}
          onClose={handleClose}
        />
      </ErrorBoundary>
    )
    modal.open()
  }
  
  async toggleSidebar() {
    const { workspace } = this.app
    
    const existingLeaf = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).first()
    if (existingLeaf) {
      await existingLeaf.detach()
      this.sidebarView = null
    } else if (this.settings.showSidebar && !isMobile()) {
      await this.activateSidebar()
    }
  }
  
  async openSidebar() {
    const { workspace } = this.app
    
    let existingLeaf = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).first()
    if (!existingLeaf) {
      await this.activateSidebar()
      existingLeaf = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).first()
    }
    
    if (existingLeaf && !existingLeaf.view) {
      await this.activateSidebar()
    }
    
    // 每次都从 leaf 重取（HB-02）：leaf 被重建后，缓存的 this.sidebarView 可能
    // 仍指向已 detach 的旧实例，此时视图明明开着却永远判为「未就绪」。
    const leaf = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).first()
    if (leaf && leaf.view instanceof SidebarViewWrapper) {
      this.sidebarView = leaf.view
    }
  }
  
  async closeSidebar() {
    const { workspace } = this.app
    
    const existingLeaf = workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).first()
    if (existingLeaf) {
      await existingLeaf.detach()
      this.sidebarView = null
    }
  }

  /**
   * 统一定位入口（HB-02/03）：视图已打开即视为就绪，未打开则自动打开后再定位。
   * 实例每次从 workspace leaf 实时取，不信任插件缓存字段；就绪不以 React ref
   * 挂载为硬门槛（各视图 focusBlock 内部已有滚动兜底）。
   */
  async locateBlockToView(blockId: string, target: 'sidebar' | 'flomo'): Promise<boolean> {
    const isSidebar = target === 'sidebar'
    const viewType = isSidebar ? HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE : FLOMO_VIEW_TYPE
    const label = isSidebar ? '侧边栏' : 'Flomo'
    try {
      if (isSidebar) await this.openSidebar()
      else await this.activateFlomoView()
      const view = await waitForViewReady<any>(
        () => {
          const leaf = this.app.workspace.getLeavesOfType(viewType).first()
          const v = leaf?.view as any
          return v && typeof v.focusBlock === 'function' ? v : null
        },
        (v) => typeof v.isViewReady !== 'function' || v.isViewReady(),
        { timeoutMs: 3000, intervalMs: 40 }
      )
      if (!view) {
        new Notice(label + '视图未能打开，请重试')
        recordDiagnostic('warn', '[locateBlockToView] ' + label + ' 视图 3s 内未就绪: ' + blockId)
        return false
      }
      if (isSidebar) this.sidebarView = view
      else this.flomoView = view
      // focusBlock 可能是 async；兜住拒绝，别让它变成 unhandledrejection 又被诊断面板记一笔。
      try {
        Promise.resolve(view.focusBlock(blockId)).catch((scrollErr: unknown) => {
          recordDiagnostic('warn', '[locateBlockToView] 滚动定位失败: ' + String(scrollErr))
        })
      } catch (err) {
        recordDiagnostic('warn', '[locateBlockToView] 滚动定位失败: ' + String(err))
      }
      return true
    } catch (err) {
      recordDiagnostic('error', '[HighlightBlocks] 定位到' + label + '失败: ' + String(err))
      new Notice('定位失败: ' + (err as Error).message)
      return false
    }
  }

  // 供引用视图等外部入口调用：打开侧栏并把指定块滚动+高亮到可见位置
  async locateBlockToSidebar(blockId: string) {
    await this.locateBlockToView(blockId, 'sidebar')
  }
  
  async loadSettings() {
    this.settings = await loadSettings(this)
    // 迁移旧英文 Memoria 文件夹 -> 中文「闪念」
    try {
      const app = this.app
      const flashFolder = '闪念'
      const legacy = 'Memoria'
      const flashExists = !!app.vault.getAbstractFileByPath(flashFolder)
      if (!flashExists && app.vault.getAbstractFileByPath(legacy)) {
        app.workspace.onLayoutReady(async () => {
          try {
            const legacyFile = app.vault.getAbstractFileByPath(legacy)
            if (legacyFile) { await app.vault.rename(legacyFile, flashFolder) }
            this.settings.memoriaFolder = '闪念'
            await saveSettings(this as any, this.settings)
          } catch (e) { recordDiagnostic('error', '[HighlightBlocks] 迁移闪念文件夹失败: ' + String(e)) }
        })
      }
    } catch (_) { recordDiagnostic('warn', '[HighlightBlocks] 闪念文件夹迁移检查失败（不影响主流程）: ' + String(_)) }
    
    // 迁移旧 heatmap 阈值到通用注册表（flomo-heatmap），保留旧字段仅作兼容
    if (this.settings.heatmap) {
      const hm = this.settings.heatmap
      const existing = this.settings.metricThresholds || {}
      if (!existing['flomo-heatmap']) {
        existing['flomo-heatmap'] = {
          levels: [
            { label: '一级', bound: hm.level1 },
            { label: '二级', bound: hm.level2 },
            { label: '三级', bound: hm.level3 },
            { label: '四级', bound: hm.level4 },
          ],
        }
        this.settings.metricThresholds = existing
      }
    }
    setMetricOverrides(this.settings.metricThresholds)
  }
  
  // F3：每日懒触发推送——每天首次打开 FlomoView 时调用，按 lastDailyReviewDate 跨日去重
  promptDailyReviewIfNeeded(): void {
    const s = this.settings
    if (!s.enableDailyReview) return
    const today = getTodayString()
    if (s.lastDailyReviewDate === today) return
    const n = s.dailyReviewCount
    // 标记为今日已推送，避免同日重复
    s.lastDailyReviewDate = today
    saveSettings(this as any, s).catch((e) => recordDiagnostic('error', '[HighlightBlocks] 保存每日回顾标记失败: ' + String(e)))
    new Notice(
      `📖 今日回顾：为你准备了 ${n} 条值得重温的旧块。打开 Flomo 视图查看吧！`,
      8000
    )
  }

  async showDailyInspiration() {
    if (this.blocks.length === 0) {
      new Notice('还没有高亮块，快去创建一些吧！')
      return
    }
    
    const today = new Date().toDateString()
    const seed = today.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)
    const randomIndex = seed % this.blocks.length
    const inspirationBlock = this.blocks[randomIndex]
    
    const modal = new (class extends Modal {
      app: App
      plugin: IHighlightBlocksPluginFull
      block: HighlightBlock
      
      constructor(app: App, plugin: IHighlightBlocksPluginFull, block: HighlightBlock) {
        super(app)
        this.app = app
        this.plugin = plugin
        this.block = block
      }
      
      onOpen() {
        const { contentEl } = this
        contentEl.empty()
        
        contentEl.style.padding = '20px'
        contentEl.style.maxWidth = '500px'
        contentEl.style.margin = '0 auto'
        
        const header = contentEl.createDiv()
        header.style.textAlign = 'center'
        header.style.marginBottom = '20px'
        
        const icon = header.createDiv()
        icon.innerHTML = `
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" stroke-width="1.5">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="M2 17l10 5 10-5"/>
            <path d="M2 12l10 5 10-5"/>
          </svg>
        `
        icon.style.marginBottom = '12px'
        
        const title = header.createEl('h2', { text: '✨今日灵感' })
        title.style.color = 'var(--text-normal)'
        title.style.fontSize = '22px'
        title.style.marginBottom = '4px'
        
        const subtitle = header.createEl('p')
        const now = new Date()
        subtitle.textContent = `${now.toLocaleDateString('zh-CN', { 
          year: 'numeric', 
          month: 'long', 
          day: 'numeric',
          weekday: 'long'
        })} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
        subtitle.style.color = 'var(--text-muted)'
        subtitle.style.fontSize = '14px'
        
        const container = contentEl.createDiv()
        container.style.background = 'linear-gradient(135deg, var(--color-accent)10 0%, var(--color-accent)05 100%)'
        container.style.borderRadius = '12px'
        container.style.padding = '20px'
        container.style.borderLeft = '4px solid var(--color-accent)'
        
        if (this.block.title) {
          const blockTitle = container.createEl('div')
          blockTitle.textContent = this.block.title
          blockTitle.style.fontSize = '18px'
          blockTitle.style.fontWeight = '600'
          blockTitle.style.color = 'var(--text-normal)'
          blockTitle.style.marginBottom = '12px'
          blockTitle.style.paddingLeft = '8px'
          blockTitle.style.borderLeft = '3px solid var(--color-accent)'
        }
        
        const content = container.createEl('div')
        content.textContent = this.block.content
        content.style.fontSize = '16px'
        content.style.lineHeight = '1.8'
        content.style.color = 'var(--text-normal)'
        content.style.whiteSpace = 'pre-wrap'
        content.style.wordBreak = 'break-word'
        content.style.marginBottom = '16px'
        
        const tags = container.createDiv()
        tags.style.display = 'flex'
        tags.style.flexWrap = 'wrap'
        tags.style.gap = '8px'
        tags.style.marginBottom = '16px'
        
        if (safeTags(this.block).length > 0) {
          safeTags(this.block).forEach(tag => {
            const tagEl = tags.createEl('span')
            tagEl.textContent = '#' + tag
            tagEl.style.padding = '4px 12px'
            tagEl.style.borderRadius = '20px'
            tagEl.style.backgroundColor = 'var(--background-secondary)'
            tagEl.style.fontSize = '12px'
            tagEl.style.color = 'var(--text-muted)'
          })
        }
        
        const meta = container.createDiv()
        meta.style.display = 'flex'
        meta.style.justifyContent = 'space-between'
        meta.style.fontSize = '12px'
        meta.style.color = 'var(--text-muted)'
        
        const source = meta.createEl('span')
        source.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>'
        source.append(' ' + (this.block.fileName ?? ''))
        
        const copyCount = meta.createEl('span')
        copyCount.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
        copyCount.append(' 已复制' + (this.block.copiedCount ?? 0) + ' 次')
        
        const buttonContainer = contentEl.createDiv()
        buttonContainer.style.display = 'flex'
        buttonContainer.style.gap = '12px'
        buttonContainer.style.marginTop = '20px'
        
        const copyBtn = buttonContainer.createEl('button', { text: '📋 复制内容' })
        copyBtn.style.flex = '1'
        copyBtn.style.padding = '12px'
        copyBtn.style.borderRadius = '8px'
        copyBtn.style.border = '1px solid var(--background-modifier-border)'
        copyBtn.style.backgroundColor = 'var(--background-secondary)'
        copyBtn.style.color = 'var(--text-normal)'
        copyBtn.style.cursor = 'pointer'
        copyBtn.style.fontSize = '14px'
        copyBtn.addEventListener('click', () => {
          // 原为裸调用 writeText：失败即全局「未处理的 Promise 拒绝」，且界面照样显示「已复制」
          void copyText(this.block.content, { label: '调用弹窗·复制内容' }).then((ok) => {
            copyBtn.textContent = ok ? '✓ 已复制' : '✗ 复制失败'
            setTimeout(() => {
              copyBtn.textContent = '📋 复制内容'
            }, 2000)
          })
        })
        
        const navigateBtn = buttonContainer.createEl('button', { text: '📄 查看原文' })
        navigateBtn.style.flex = '1'
        navigateBtn.style.padding = '12px'
        navigateBtn.style.borderRadius = '8px'
        navigateBtn.style.border = 'none'
        navigateBtn.style.backgroundColor = 'var(--color-accent)'
        navigateBtn.style.color = 'white'
        navigateBtn.style.cursor = 'pointer'
        navigateBtn.style.fontSize = '14px'
        navigateBtn.addEventListener('click', async () => {
          if (this.block.filePath && this.block.id) {
            await this.app.workspace.openLinkText(`#^${this.block.id}`, this.block.filePath)
          }
          this.close()
        })
        
        const refreshBtn = buttonContainer.createEl('button', { text: '🔄 换一个' })
        refreshBtn.style.padding = '12px 16px'
        refreshBtn.style.borderRadius = '8px'
        refreshBtn.style.border = '1px solid var(--background-modifier-border)'
        refreshBtn.style.backgroundColor = 'var(--background-secondary)'
        refreshBtn.style.color = 'var(--text-normal)'
        refreshBtn.style.cursor = 'pointer'
        refreshBtn.style.fontSize = '14px'
        refreshBtn.addEventListener('click', () => {
          this.close()
          this.plugin.activateMemoriaView()
        })
      }
      
      onClose() {
        const { contentEl } = this
        contentEl.empty()
      }
    })(this.app, this, inspirationBlock)
    
    modal.open()
  }

  /** 随机漫游模态（委托 core/ModalControllers） */
  showRandomRoamModal(blocks?: HighlightBlock[]): void {
    return showRandomRoamModal(this, blocks)
  }

  /** 溪流与地层模态（委托 core/ModalControllers） */
  showStreamStrataModal(): void {
    return showStreamStrataModal(this)
  }

  /** 时光档案已并入「成长轨迹」主视图的「记录」区块：直接定位到该区块 */
  showTimeArchiveModal(): void {
    return void this.activateGrowthTrajectoryView('record')
  }

  showTopographyModal(): void {
    return showTopographyModal(this)
  }

  showLighthouseModal(): void {
    return showLighthouseModal(this)
  }

  /** 弹出「主视图快速切换」菜单（ribbon 按钮 / 命令共用） */
  showViewSwitcher(evt?: MouseEvent | { x: number; y: number }): void {
    return showViewSwitcher(this, evt)
  }

  showStarMapModal(): void {
    return showStarMapModal(this)
  }

  /** 收件箱模态（委托 ModalControllers）：处理还没分配主题的高亮块 */
  showInboxModal(): void {
    return showInboxModal(this)
  }

  /** 战线（每日模态）：复盘陪伴 + 今日任务 + 自定义任务 + 推进/反推/失守（委托 ModalControllers） */
  showFrontlineModal(): void {
    return showFrontlineModal(this)
  }

  /**
   * 一键归入收件箱：把 md 里无主题后缀（> [!highlight]）与历史「未分类」的块，
   * 统一标记为真实的「收件箱」主题（主题不存在时自动创建），之后可像普通主题一样分配/改色。
   */
  async collectInboxBlocks(): Promise<void> {
    const isUnassigned = (b: any) => {
      const t = b?.theme == null ? '' : String(b.theme).trim()
      return t === '' || t === '未分类'
    }
    const targets = (this.blocks || []).filter(isUnassigned)
    if (targets.length === 0) {
      new Notice('没有待分配的高亮块，收件箱是空的')
      return
    }

    // 保证「收件箱」是真实主题（可被分配、改色、删除），而非视图里的虚拟兜底
    if (!(this.settings.themes || []).some((t: any) => t?.name === INBOX_THEME)) {
      await createTheme(this, INBOX_THEME, '#6366f1')
    }

    let ok = 0
    for (const b of targets) {
      try {
        await this.retitleCalloutTheme(b.id, INBOX_THEME, true)
        ok++
      } catch (e) {
        recordDiagnostic('error', '[collectInboxBlocks] 失败: ' + String(e))
      }
    }

    this.blocks = [...this.blocks]
    await this.refreshViews() // 内部已 scanBlocks，统一收尾一次即可
    new Notice(`已把 ${ok} 个高亮块归入「${INBOX_THEME}」`)
  }

  /** 统一记录「实质交互」事件（fire-and-forget，失败静默降级） */
  recordMemoryLog(kind: MemoryLogKind, blockId: string | undefined, brief: string): void {
    const svc = getMemoryService()
    if (!svc) return
    svc.append(kind, blockId, brief)
  }

  /** 导出高亮块（委托 ModalControllers）；传 blocks 则只导出选中子集 */
  showExportModal(blocks?: HighlightBlock[]): void {
    return showExportModal(this, blocks)
  }

  /** 数据维护面板（委托 core/ModalControllers） */
  showDataMaintenancePanel(): void {
    return showDataMaintenancePanel(this)
  }

  /** 标签治理面板（阶段 2.2，委托 ModalControllers） */
  showTagManagementPanel(): void {
    return showTagManagementPanel(this)
  }

  private setSafeTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      const index = this.timers.indexOf(timer)
      if (index > -1) {
        this.timers.splice(index, 1)
      }
      callback()
    }, delay)
    this.timers.push(timer)
    return timer
  }
  
  private clearAllTimers(): void {
    for (const timer of this.timers) {
      clearTimeout(timer)
    }
    this.timers = []
  }
  
  // ── 供「功能导航 → 首页 → 错误与运行日志」读取的只读访问器（2026-10-16）──
  // logService 是 private，UI 组件不该直接摸；这里只暴露三个只读快照方法。

  /** 最近 N 条日志（最新在前）。 */
  getRecentLogs(limit = 5): LogEntry[] {
    if (!this.logService) return []
    return this.logService.getLogs().slice(0, Math.max(0, limit))
  }

  /** 日志总条数。 */
  getLogCount(): number {
    return this.logService ? this.logService.getLogs().length : 0
  }

  /** 按级别取日志（首页用 error 级别算「几个错误」）。 */
  getLogsByLevel(level: LogEntry['level']): LogEntry[] {
    return this.logService ? this.logService.getLogsByLevel(level) : []
  }

  /** 公开入口：打开「诊断 / 错误日志」弹窗（功能导航首页的「查看全部」用）。 */
  openDiagnosticModal(): void {
    this.showDiagnosticModal()
  }

  /** 打开诊断/错误日志弹窗：汇总控制台错误与被吞掉的未捕获异常，便于排查「菜单打开失败」等问题 */
  showDiagnosticModal() {
    const modal = new Modal(this.app)
    modal.titleEl.setText('🔍 HighlightBlocks 诊断 / 错误日志')
    const report = buildDiagnosticReport(this as any)
    const pre = modal.contentEl.createEl('pre', { text: report })
    pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;max-height:60vh;overflow:auto;font-size:12px;background:var(--background-secondary);padding:8px;border-radius:6px;'
    const bar = modal.contentEl.createDiv()
    bar.style.cssText = 'margin-top:8px;display:flex;gap:8px;'
    const copyBtn = bar.createEl('button', { text: '📋 复制诊断报告' })
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(report); new Notice('已复制诊断报告到剪贴板') }
      catch { new Notice('复制失败，请手动选择文本复制') }
    })
    const clearBtn = bar.createEl('button', { text: '🧹 清空日志' })
    clearBtn.addEventListener('click', () => {
      // 原地清空：hostRef 持有同一个数组引用；同时清掉磁盘历史，否则重启后旧错误又回来。
      this.errorLog.length = 0
      void clearDiagnosticLog()
      new Notice('已清空错误日志（含已保存的历史）')
      modal.close()
    })
    modal.open()
  }
  /**
   * 🩺 全面自检：一键检测多个视图/功能/数据层（环境、块索引、当前文档渲染、记忆元数据、
   * 复习日志、质量快照、每日上限、质量分布、收藏评分、块存储分片、迁移状态、运行时错误），
   * 分组彩色展示，支持一键复制报告与重新检测。
   */
  async showSelfCheckModal() {
    const modal = new Modal(this.app)
    modal.titleEl.setText('🩺 高亮块全面自检')
    const root = modal.contentEl
    const summaryEl = root.createDiv()
    summaryEl.style.cssText = 'font-weight:600;margin-bottom:8px;font-size:14px;'
    const listEl = root.createDiv()
    listEl.style.cssText = 'max-height:60vh;overflow:auto;'
    const bar = root.createDiv()
    bar.style.cssText = 'margin-top:10px;display:flex;gap:8px;'
    const copyBtn = bar.createEl('button', { text: '📋 复制报告' })
    const rerunBtn = bar.createEl('button', { text: '🔄 重新检测' })
    const fixBtn = bar.createEl('button', { text: '🧹 修复脏数据' })
    let report = ''
    const sym = (st: CheckStatus) => (st === 'ok' ? '✅' : st === 'warn' ? '⚠️' : '❌')
    const render = async () => {
      listEl.empty()
      summaryEl.setText('检测中…')
      let results: CheckResult[] = []
      try {
        results = await runSelfCheck(this)
      } catch (e: any) {
        summaryEl.setText('自检执行异常：' + (e?.message || String(e)))
        return
      }
      getMemoryService()?.append('health', undefined, '运行了一次健康自检')
      const ok = results.filter((r) => r.status === 'ok').length
      const warn = results.filter((r) => r.status === 'warn').length
      const err = results.filter((r) => r.status === 'error').length
      summaryEl.setText(`${sym('ok')} ${ok} 通过   ${sym('warn')} ${warn} 警告   ${sym('error')} ${err} 错误`)
      const groups = [...new Set(results.map((r) => r.group))]
      for (const g of groups) {
        const gh = listEl.createEl('div', { text: g })
        gh.style.cssText = 'font-weight:600;margin:10px 0 4px;color:var(--text-accent);'
        for (const r of results.filter((x) => x.group === g)) {
          const row = listEl.createEl('div')
          row.style.cssText = 'display:flex;gap:6px;padding:4px 0;border-bottom:1px solid var(--background-modifier-border);align-items:baseline;'
          const dot = row.createEl('span', { text: sym(r.status) })
          dot.style.cssText = 'flex:0 0 auto;'
          const name = row.createEl('span', { text: r.name })
          name.style.cssText = 'flex:0 0 120px;font-weight:600;'
          const det = row.createEl('span', { text: r.detail })
          det.style.cssText = 'flex:1 1 auto;color:var(--text-muted);font-size:12px;'
        }
      }
      report = buildSelfCheckReport(results, this)
      const hasDirty = results.some((r) => r.group === '脏数据' && r.status !== 'ok')
      ;(fixBtn as HTMLButtonElement).disabled = !hasDirty
      fixBtn.style.opacity = hasDirty ? '1' : '0.5'
    }
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(report); new Notice('已复制自检报告到剪贴板') }
      catch { new Notice('复制失败，请手动选择文本复制') }
    })
    rerunBtn.addEventListener('click', () => { render() })
    fixBtn.addEventListener('click', async () => {
      ;(fixBtn as HTMLButtonElement).disabled = true
      const n = await this.cleanDirtyBlocks()
      new Notice(n > 0 ? `已修复 ${n} 个脏数据块` : '未发现需要修复的脏数据')
      render()
    })
    modal.open()
    render()
  }


  /** [ERR-BLOCK] 记录一个解析失败的 callout，按 file#line（行未知时 file::text）去重，避免同一坏块被反复录入 */
  private pushPosDiagError(file: string, line: number | null, text: string): void {
    const key = line != null ? file + '#' + line : file + '::' + text
    if (this._posDiagErrors.some(e => (e.line != null ? e.file + '#' + e.line : e.file + '::' + e.text) === key)) return
    this._posDiagErrors.push({ ts: Date.now(), file, line, text, kind: 'fail' })
    if (this._posDiagErrors.length > 100) this._posDiagErrors.shift()
  }

  /** [DIAG-P0] 展示本会话 posAtDOM 估算 vs metadataCache.blocks 权威锚点行的对比统计 */
  showPosDiagStats() {
    const d = this._posDiag
    const lines: string[] = []
    lines.push('=== 定位诊断统计 (P0) ===')
    const comparable = d.total - d.mcNull - d.mcNoBlocks - d.mcMiss
    lines.push(`采样样本(本会话 posAtDOM 成功解析的 callout): ${d.total}`)
    lines.push(`可对比(在 metadataCache.blocks 中找到该锚点): ${comparable}`)
    lines.push(`锚点行不一致(posAtDOM≠metadataCache): ${d.mismatch}`)
    lines.push(`metadataCache 缓存缺失(已解析id不在blocks中): ${d.mcMiss}`)
    lines.push(`textContent(400字符)兜底命中(posAtDOM 完全失败): ${d.textFallback}`)
    lines.push(`解析失败(posAtDOM窗口与textContent均无锚点): ${d.fail}`)
    lines.push(`metadataCache 缓存未就绪(getFileCache=null): ${d.mcNull}`)
    lines.push(`文件无 blocks 属性: ${d.mcNoBlocks}`)
    lines.push(`锚点不在 blocks 中(id 键缺失): ${d.mcMiss}`)
    let verdict: string
    if (d.total === 0) {
      verdict = '⚠️ 本会话尚未采集样本：请打开/滚动过含高亮块的文档后重试。'
    } else if (d.mcNull > 0) {
      verdict = `🟠 ${d.mcNull} 次 metadataCache 未就绪(getFileCache=null)，属时序问题，需等 resolved 或 await 单文件重扫后再取。可对比 ${comparable} 次。`
    } else if (d.mcMiss > 0 || d.mcNoBlocks > 0) {
      verdict = `🔴 ${d.mcMiss + d.mcNoBlocks} 次锚点未进 metadataCache.blocks（id键缺失/无blocks）。§6 想用其作权威源会解析失败！需确认块锚点为何未被索引。可对比 ${comparable} 次。`
    } else if (d.fail > 0) {
      verdict = `🔴 出现 ${d.fail} 次解析彻底失败（posAtDOM窗口+textContent均无锚点）→ 即大库"id缺失"根因；修复后 fail 应降为 0。`
    } else if (d.mismatch === 0 && d.textFallback === 0) {
      verdict = `✅ ${comparable} 次对比 posAtDOM 与 metadataCache.blocks 完全一致，当前定位稳定。P0 改用 metadataCache 属健壮性增强、非紧急。`
    } else if (d.mismatch > 0) {
      verdict = `🔴 已出现 ${d.mismatch} 次锚点行偏差，posAtDOM 估算不可靠 → 值得改用 metadataCache.blocks。`
    } else {
      verdict = `🟠 已 ${d.textFallback} 次命中脆弱兜底路径(textContent) → 建议改用 metadataCache.blocks。`
    }
    lines.push('')
    lines.push(verdict)
    const report = lines.join('\n')
    recordDiagnostic('warn', '[DIAG-P0] 统计\n' + report)
    const modal = new Modal(this.app)
    modal.titleEl.setText('📊 定位诊断统计 (P0)')
    const pre = modal.contentEl.createEl('pre', { text: report })
    pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;max-height:60vh;overflow:auto;font-size:13px;background:var(--background-secondary);padding:8px;border-radius:6px;'
    // ── [ERR-BLOCK] 错误块列表：点击定位到文档中对应 callout ──
    if (this._posDiagErrors.length > 0) {
      const errWrap = modal.contentEl.createDiv()
      errWrap.style.cssText = 'margin-top:12px;'
      const h = errWrap.createEl('div', { text: `⚠️ 无法解析的高亮块（${this._posDiagErrors.length} 个，点击定位）` })
      h.style.cssText = 'font-weight:600;margin-bottom:6px;color:var(--text-error);'
      this._posDiagErrors.slice().reverse().forEach((e) => {
        const row = errWrap.createEl('div')
        row.style.cssText = 'display:flex;gap:6px;align-items:baseline;padding:4px 6px;margin-bottom:4px;border:1px solid var(--background-modifier-border);border-radius:6px;cursor:pointer;background:var(--background-secondary);'
        const loc = e.line != null ? '行 ' + (e.line + 1) : '行未知'
        const fname = (e.file || '').split('/').pop()
        const a = row.createEl('span', { text: '📍 ' + fname + ' · ' + loc })
        a.style.cssText = 'flex:0 0 auto;color:var(--text-accent);font-weight:600;white-space:nowrap;'
        const b = row.createEl('span', { text: e.text ? '「' + e.text + '」' : '（无文本内容）' })
        b.style.cssText = 'flex:1 1 auto;color:var(--text-muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
        row.addEventListener('click', () => {
          this.openFileAtLine(e.file, e.line != null ? e.line : undefined)
          modal.close()
        })
        row.addEventListener('mouseenter', () => { row.style.background = 'var(--background-modifier-hover)' })
        row.addEventListener('mouseleave', () => { row.style.background = 'var(--background-secondary)' })
      })
    }
    modal.open()
  }

  /** 设置页改动后同步「时光档案保留天数」到 dwell / memory 两个服务。 */
  applyArchiveSettings(): void {
    const retention = Number(this.settings.archiveRetentionDays ?? 180)
    try { getDwellService()?.setRetentionDays(retention) } catch (_) {
      /* ignore */
      swallow('main:silent', _)
    }
    try { getMemoryService()?.setRetentionDays(retention) } catch (_) {
      /* ignore */
      swallow('main:silent', _)
    }
  }

  async onunload() {
    // 停留时长统计：结算并落盘后停止监听
    try { getDwellService()?.stop() } catch (_) {
      /* ignore */
      swallow('main:silent', _)
    }
    // 卸载诊断（还原 console 包装 + 移除监听）；先把节流窗口里的错误刷盘
    try { await flushDiagnosticLog() } catch (_) {
      /* ignore */
      swallow('main:silent', _)
    }
    try { uninstallDiagnostics() } catch (_) {
      /* ignore */
      swallow('main:silent', _)
    }
    // 关闭缓存系统
    const cacheManager = getCacheManager()
    if (cacheManager) {
      await cacheManager.shutdown()
    }
    
    // 记忆森林/小镇居民数据：退出前强制落盘，补齐 BATCH_SAVE_DELAY（3s）防抖窗口外的丢失风险（崩溃/强退时最多丢 3s 复习记录）
    try {
      await forceSave(this.app)
    } catch (_) {
      /* 退出阶段忽略落盘失败 */
      swallow('main:silent', _)
    }

    // 移除动态样式
    try {
      const styleManager = getStyleManager();
      if (styleManager) {
        styleManager.removeStyles();
      }
    } catch (error) {
      recordDiagnostic('error', '[HighlightBlocks] 移除样式失败: ' + String(error));
    }

    // 移除卡片风格样式与 body 作用域 class
    try { removeCardSkins() } catch (_) {
      /* 退出阶段忽略 */
      swallow('main:silent', _)
    }
    
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    if (this.startupTimer) {
      clearTimeout(this.startupTimer)
      this.startupTimer = null
    }
    if (this.scanThrottleTimer) {
      clearTimeout(this.scanThrottleTimer)
      this.scanThrottleTimer = null
    }
    if (this.refCountTimer) {
      clearTimeout(this.refCountTimer)
      this.refCountTimer = null
    }
    if (this.leafRefreshTimer) {
      clearTimeout(this.leafRefreshTimer)
      this.leafRefreshTimer = null
    }
    // 复位启动状态机，避免卸载发生在启动序列中途时残留非空 phase 干扰下次 onload
    this.startupPhase = 'idle'
    this.pendingScanAfterStartup = false
    this.clearAllTimers()

    // 摘掉全局 drag/drop 监听（写作台卡片拖入编辑器），并复位全局记录，
    // 否则热重载后旧闭包常驻 + 标志位不复位，新实例永远注册不上。
    if (this.dragDropHandlers) {
      this.dragDropHandlers.forEach(({ type, handler }) => {
        try { document.removeEventListener(type, handler, true) } catch (e) {
          /* 退出阶段忽略 */
          swallow('main:silent', e)
        }
      })
      this.dragDropHandlers = null
      try {
        ;(globalThis as any).__hbDropHandlers = null
        ;(globalThis as any).__hbDropRegistered = false
      } catch (e) {
        /* 退出阶段忽略 */
        swallow('main:silent', e)
      }
    }
    
    if (this.themeManagementRoot) {
      try { this.themeManagementRoot.unmount() } catch (e) {
        /* 退出阶段忽略 */
        swallow('main:silent', e)
      }
      this.themeManagementRoot = null
    }
    if (this.themeModal) {
      try { this.themeModal.close() } catch (e) {
        /* 退出阶段忽略 */
        swallow('main:silent', e)
      }
      this.themeModal = null
    }
    if (this.exportRoot) {
      this.exportRoot.unmount()
      this.exportRoot = null
    }
    if (this.dataMaintenanceRoot) {
      this.dataMaintenanceRoot.unmount()
      this.dataMaintenanceRoot = null
    }
    document.getElementById('hb-data-maintenance-container')?.remove()
    
    const { workspace } = this.app
    workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_VIEW_TYPE).forEach(leaf => {
      leaf.detach()
    })
    workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE).forEach(leaf => {
      leaf.detach()
    })
    workspace.getLeavesOfType(LIGHTHOUSE_SIDEBAR_VIEW_TYPE).forEach(leaf => {
      leaf.detach()
    })
    workspace.getLeavesOfType(MEMORY_ECO_VIEW_TYPE).forEach(leaf => {
      leaf.detach()
    })
    
    this.view = null
    this.sidebarView = null
    this.memoryEcoView = null
    this.writingDeskView = null
    this.flomoView = null
    // 补齐实例复位，避免插件重载后残留指向已 detach 视图的引用
    // （updateViews 会对它们调 refresh()，虽然 refresh 内部有 root 判空，但引用应清干净）
    this.fieldManorView = null
    this.memoriaView = null
    this.starMapView = null
    this.growthTrajectoryView = null
    this.lighthouseSidebarView = null
    this.healthCenterView = null
    this.browseView = null
    this.referenceManagerView = null
    this.statsView = null
    this.pendingViewRefresh.clear()
  }
}
