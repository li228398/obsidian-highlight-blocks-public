import { App, MarkdownView, Notice, TFile, normalizePath } from 'obsidian'
import { HIGHLIGHT_BLOCKS_VIEW_TYPE, VIEW_CATALOG } from './views/index.tsx'
import { appendDraft } from './views/WritingDeskView/WritingDeskView'
import { AddBlockModal } from './components/AddBlockModal'
import { markSelectionStart, completeMultiSelect } from './multiSelect'
import type HighlightBlocksPlugin from './main'
import { withFileWriteLock } from './core/fileLock'
import { recordDiagnostic } from './services/diagnosticService'
import { promptTextModal } from './utils/promptModal'
import { publishSnapshot, exportCurrentDocFullText } from './cache/snapshotPublisher'
import { stripLegacyDynamicMetadata, type LegacyMetaHit } from './core/legacyMetadataCleaner'
import { openReplyDraftModal } from './components/ReplyDraftModal'
import { swallow } from './utils/swallow'
import { recordUsage, makeKey } from './services/usageLogService'
import { UsageLogModal } from './components/UsageLogModal'

/** 「导出这篇全文」：把当前文档原文写到 高亮块镜像/全文/，供细读。不动缓存、不改正文 */
async function runExportDocFull(p: HighlightBlocksPlugin): Promise<void> {
  const r = await exportCurrentDocFullText(p as any)
  if (!r.ok) {
    new Notice(`导出全文失败：${r.error || '未知原因'}`)
    return
  }
  new Notice(`已导出全文：${r.path}（${r.chars} 字）`)
}

/** 导出离线阅读包（高亮块镜像）。失败只提示，绝不打断其它操作 */
async function runExportSnapshot(p: HighlightBlocksPlugin): Promise<void> {
  const includeDocs = (p as any)?.settings?.snapshotIncludeDocs !== false
  const r = await publishSnapshot(p as any, { includeDocs })
  if (!r.ok) {
    new Notice(`离线包导出失败：${r.error || '未知原因'}`)
    return
  }
  if (r.noData) {
    new Notice('当前没有可用的高亮块数据（插件可能仍在扫描中），已保留上一份快照')
    return
  }
  const size = (r.bytes / 1048576).toFixed(2)
  new Notice(
    r.skipped
      ? `离线包无变化（${r.blockCount} 块 / ${r.docCount} 篇）`
      : `已导出离线包：${r.blockCount} 块 / ${r.docCount} 篇 / ${size}MB / ${r.ms}ms`
  )
}

/**
 * 从 main.tsx 抽取的命令注册逻辑。
 * 原 `HighlightBlocksPlugin.registerCommands()` 仅依赖 `this.addCommand` / `this.app`
 * 以及对其它插件方法的调用，故以 `plugin` 透传即可，无需访问私有字段。
 */

/**
 * 【降级为「分组字典」】仅提供 命令 id → 所属模块 的归类信息。
 *
 * 命令的 **id / name 不再写死在清单里**，而由下方 `reg()` 在注册时自动收集到 `COMMAND_CATALOG`。
 * 好处：本表即使漏登记，也只影响「归到哪个组」，**绝不会让命令从功能导航里消失**。
 * （旧版这里就是完整清单，新增命令忘记同步 → 导航里直接找不到，已废弃该用法。）
 */
/** 命令分组字典：**每一条都必须在下方真正注册**（测试 commandCatalog.test.ts 会对账） */
export const COMMAND_GROUP_DICT: { id: string; name: string; group: string }[] = [
  { id: 'highlight-blocks-open', name: '打开高亮块视图', group: '组织' },
  { id: 'highlight-blocks-open-view-switcher', name: '🧭 切换主视图', group: '组织' },
  { id: 'highlight-blocks-add', name: '创建高亮块', group: '采集' },
  { id: 'highlight-blocks-mark-start', name: '多段选择高亮块（标记起点 / 完成，智能）', group: '采集' },
  { id: 'highlight-blocks-complete-multiselect', name: '完成多段选择并创建高亮块', group: '采集' },
  { id: 'highlight-blocks-refresh', name: '刷新高亮块', group: '组织' },
  { id: 'highlight-blocks-rescan-all', name: '重新扫描所有文件', group: '组织' },
  { id: 'highlight-blocks-open-writing-desk', name: '打开写作台', group: '组织' },
  { id: 'highlight-blocks-verify-current', name: '修复高亮块缓存（当前文档）', group: '组织' },
  { id: 'highlight-blocks-check-and-fix-current', name: '检查并修复当前文档高亮块', group: '组织' },
  { id: 'highlight-blocks-toggle-sidebar', name: '切换侧边栏', group: '检索' },
  { id: 'highlight-blocks-open-sidebar', name: '打开侧边栏视图', group: '检索' },
  { id: 'highlight-blocks-close-sidebar', name: '关闭侧边栏视图', group: '检索' },
  { id: 'memory-eco-open', name: '打开记忆生态视图', group: '复习' },
  { id: 'field-manor-open', name: '打开大河田野', group: '复习' },
  { id: 'highlight-blocks-focus-search', name: '聚焦搜索', group: '检索' },
  { id: 'highlight-blocks-open-memoria', name: '打开闪念灵感', group: '采集' },
  { id: 'highlight-blocks-open-review', name: '打开今日回顾（Flomo）', group: '检索' },
  { id: 'highlight-blocks-quick-capture', name: '快速采集', group: '采集' },
  { id: 'highlight-blocks-quick-note', name: '快速记闪念', group: '采集' },
  { id: 'highlight-blocks-open-stream-strata', name: '溪流与地层', group: '检索' },
  { id: 'highlight-blocks-open-topography', name: '我的用户画像', group: '检索' },
  { id: 'highlight-blocks-open-mine', name: '⛏️ 矿脉 · 库里值得摘的段落', group: '检索' },
  { id: 'highlight-blocks-open-friend', name: '🗣️ 和它聊聊 · 不知道干什么的时候', group: '组织' },
  { id: 'highlight-blocks-open-recycle-bin', name: '🗑️ 回收站 · 精简规模 / 找回删掉的块', group: '组织' },
  { id: 'highlight-blocks-open-lighthouse', name: '灯塔 · 高级搜索', group: '检索' },
  { id: 'highlight-blocks-toggle-lighthouse', name: '灯塔 · 显示/收起左侧边栏', group: '检索' },
  { id: 'highlight-blocks-open-lighthouse-modal', name: '灯塔 · 以弹窗打开（旧版）', group: '检索' },
  { id: 'highlight-blocks-open-starmap', name: '星图', group: '复习' },
  { id: 'highlight-blocks-open-growth-trajectory', name: '打开时光档案', group: '检索' },
  { id: 'highlight-blocks-open-browse', name: '打开浏览视图', group: '检索' },
  { id: 'highlight-blocks-open-inbox', name: '📥 收件箱（处理未分配的高亮块）', group: '组织' },
  { id: 'highlight-blocks-open-frontline', name: '🛡️ 今日战线（每日模态）', group: '复习' },
  { id: 'highlight-blocks-collect-inbox', name: '把未分配的高亮块归入收件箱', group: '组织' },
  { id: 'highlight-blocks-open-reference', name: '打开引用视图', group: '检索' },
  { id: 'highlight-blocks-open-health-center', name: '打开小镇居民', group: '复习' },
  { id: 'highlight-blocks-open-stats', name: '打开统计视图', group: '检索' },
  { id: 'highlight-blocks-export', name: '导出高亮块', group: '维护' },
  { id: 'highlight-blocks-export-snapshot', name: '导出离线阅读包（高亮块镜像）', group: '维护' },
  { id: 'highlight-blocks-export-doc-full', name: '导出这篇全文（供细读）', group: '维护' },
  { id: 'highlight-blocks-data-maintenance', name: '数据维护', group: '维护' },
  { id: 'highlight-blocks-tag-management', name: '标签治理', group: '组织' },
  { id: 'highlight-blocks-cleanup-ghosts', name: '清理幽灵块', group: '维护' },
  { id: 'highlight-blocks-clean-metadata', name: '清理旧动态元数据', group: '维护' },
  { id: 'highlight-blocks-diagnostics', name: '查看诊断 / 错误日志', group: '维护' },
  { id: 'highlight-blocks-selfcheck', name: '全面自检', group: '维护' },
  { id: 'highlight-blocks-clean-dirty', name: '修复高亮块脏数据', group: '维护' },
  { id: 'highlight-blocks-fix-defective', name: '修复缺陷高亮块', group: '维护' },
  { id: 'highlight-blocks-pos-diag', name: '定位诊断统计 (P0)', group: '维护' },
  { id: 'highlight-blocks-migrate-tags', name: '迁移旧标签到文档', group: '组织' },
  { id: 'highlight-blocks-insert-draft-idea', name: '追加写作草稿想法', group: '采集' },
  { id: 'highlight-blocks-open-reply-draft', name: '回复草稿 · 素材篮与存档', group: '组织' },
  { id: 'highlight-blocks-merge-app-usage', name: '立即合并 App 使用记录', group: '组织' },
  { id: 'highlight-blocks-show-usage', name: '查看使用频次', group: '组织' },
]

/**
 * 运行时命令目录：由下方 reg() 在注册时自动填充 —— **取代手写清单，永不过时**。
 * 设置页「命令可见性」与「功能自测台」共用同一份：以后新增命令自动出现、删除命令自动消失。
 */
export const COMMAND_CATALOG: { id: string; name: string; group: string; modal?: boolean }[] = []

/**
 * 模态命令集合：非采集类的「打开浮层 / 窗口」命令标为 modal，
 * 供功能导航单独成「模态窗口」分区（排除创建 / 编辑高亮块等采集类模态）。
 * 与 COMMAND_GROUP_DICT 一样是「字典式」元数据：漏登记只影响归类、不会让命令从导航里消失。
 */
export const MODAL_COMMAND_IDS = new Set<string>([
  'highlight-blocks-open-inbox',           // 📥 收件箱
  'highlight-blocks-open-stream-strata',   // 🌊 溪流与地层
  'highlight-blocks-open-topography',      // 🧬 我的用户画像
  // 注意：矿脉是左栏视图，不进这个模态集合
  'highlight-blocks-open-lighthouse-modal', // 🔦 灯塔 · 居中弹窗（旧版）
  'highlight-blocks-open-frontline',       // 🛡️ 今日战线
  'highlight-blocks-export',               // 导出
  'highlight-blocks-data-maintenance',     // 数据维护面板
  'highlight-blocks-tag-management',       // 标签治理面板
  'highlight-blocks-diagnostics',          // 查看诊断
  'highlight-blocks-selfcheck',            // 全面自检
  'highlight-blocks-pos-diag',             // 定位诊断统计
])

/**
 * 命令异常统一收口：绝大多数命令回调是 async，裸抛会变成「未处理的 Promise 拒绝」，
 * 由 diagnosticService 的全局兜底接住后持续弹提示，体感很差。这里统一转成 Notice + 诊断日志。
 */
function reportCommandError(id: string, e: unknown): void {
  const msg = e instanceof Error ? (e.stack || e.message) : String(e)
  try { console.error('[command:' + id + ']', msg) } catch (e) {
    /* noop */
    swallow('registerCommands:silent', e)
  }
  try { recordDiagnostic('error', '[command:' + id + '] 执行失败（已隔离）: ' + msg) } catch (e) {
    /* noop */
    swallow('registerCommands:silent', e)
  }
  try { new Notice('命令执行失败（详情见诊断日志）: ' + id) } catch (e) {
    /* noop */
    swallow('registerCommands:silent', e)
  }
}

/** 包一层：同步异常直接 catch，异步异常挂 .catch，返回值原样透传。 */
function safeCallback(id: string, fn: () => unknown): () => unknown {
  return () => {
    try {
      const r = fn() as unknown
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        return (r as Promise<unknown>).catch((e: unknown) => reportCommandError(id, e))
      }
      return r
    } catch (e) {
      return reportCommandError(id, e)
    }
  }
}

export function registerHighlightBlockCommands(plugin: HighlightBlocksPlugin) {
  // 抽取边界：本函数对插件实例只读其公开/内部方法，用 p 透传避免私有可见性约束。
  const p = plugin as any
  const app: App = plugin.app
  // 命令可见性：隐藏列表中的命令不注册到命令面板（设置页切换，重启后生效）
  const hidden = new Set<string>((p.settings?.hiddenCommands as string[] | undefined) || [])
  // 热重载 / 重复调用时避免目录累积重复项
  COMMAND_CATALOG.length = 0
  const reg = (def: { id: string; name?: string; [k: string]: unknown }) => {
    // ① 先无条件登记进运行时目录（**早于 hidden 判断**）：
    //    设置页「命令可见性」必须看到「全量」命令（含当前被隐藏的），
    //    否则被隐藏的命令将永远无法重新启用。
    COMMAND_CATALOG.push({
      id: def.id,
      name: String(def.name ?? def.id),
      group: COMMAND_GROUP_DICT.find((c) => c.id === def.id)?.group ?? '其它',
      modal: MODAL_COMMAND_IDS.has(def.id),
    })
    if (hidden.has(def.id)) return
    // 统一错误隔离：45 条命令不必逐个写 try/catch，注册处包一层即可
    const wrapped: { id: string; [k: string]: unknown } = { ...def }
    if (typeof def.callback === 'function') {
      const rawCallback = def.callback as () => unknown
      wrapped.callback = safeCallback(def.id, () => {
        // 使用频次（3.0 批 0）：命令执行处统一埋点一次，fire-and-forget 不影响命令本身。
        void recordUsage(p, 'cmd', def.id)
        return rawCallback()
      })
    }
    plugin.addCommand(wrapped as any)
  }

  reg({
    id: 'highlight-blocks-open',
    name: '打开高亮块视图',
    callback: () => p.activateView(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'h' }]
  })

  // 主视图快速切换：弹出菜单列出所有「占新标签页」的视图（不含写作台/侧边栏等侧栏视图）。
  // 不预置快捷键，避免与用户现有绑定冲突；可在 Obsidian 快捷键设置里自行指定。
  reg({
    id: 'highlight-blocks-open-view-switcher',
    name: '🧭 切换主视图',
    callback: () => p.showViewSwitcher()
  })

  reg({
    id: 'highlight-blocks-add',
    name: '创建高亮块',
    callback: () => {
      const activeView = app.workspace.getActiveViewOfType(MarkdownView)
      const editor = activeView?.editor
      if (editor) {
        new AddBlockModal(plugin, editor).open()
      } else {
        new Notice('请先打开一个Markdown 文件')
      }
    },
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'b' }]
  })

  reg({
    id: 'highlight-blocks-refresh',
    name: '刷新高亮块',
    callback: () => p.refreshViews(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'r' }]
  })

  reg({
    id: 'highlight-blocks-rescan-all',
    name: '重新扫描所有文件',
    callback: () => p.rescanAllFiles()
  })

  reg({
    id: 'highlight-blocks-open-writing-desk',
    name: '打开写作台（左侧栏）',
    callback: () => p.activateWritingDeskView()
  })

  // 回复草稿：素材篮 → 纯文本草稿 → 复制去论坛。测试桩没有 vault.create，入口内部会自行跳过
  reg({
    id: 'highlight-blocks-open-reply-draft',
    name: '回复草稿 · 素材篮与存档',
    callback: () => openReplyDraftModal(app, p, Array.isArray(p.blocks) ? p.blocks : [])
  })

  // P4：把 App 导出的 hlb-usage-*.json 放回 高亮块镜像/usage/ 后，可立即合并，不必等重启
  reg({
    id: 'highlight-blocks-merge-app-usage',
    name: '立即合并 App 使用记录',
    callback: () => { void (p as any).mergeAppUsageFromCommand?.() }
  })

  reg({
    id: 'highlight-blocks-verify-current',
    name: '🔧 修复高亮块缓存（当前文档）',
    callback: async () => {
      const file = app.workspace.getActiveFile()
      if (!file) { new Notice('当前没有打开的笔记'); return }
      let fixed = 0
      try { fixed = await p.recalibrateRenderedCallouts(normalizePath(file.path)) } catch (_: any) { console.warn('[HC] 重校当前文档 callout 失败', _) }
      await p.refreshFile(file)
      new Notice(fixed > 0 ? ('已修复当前文档 ' + fixed + ' 个错位高亮块缓存') : '当前文档高亮块缓存已正常')
    }
  })

  reg({
    id: 'highlight-blocks-check-and-fix-current',
    name: '🩺 检查并修复当前文档高亮块',
    callback: async () => {
      await p.checkAndFixCurrentDocument()
    }
  })

  reg({
    id: 'highlight-blocks-toggle-sidebar',
    name: '切换侧边栏',
    callback: () => p.toggleSidebar(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 's' }]
  })

  reg({
    id: 'highlight-blocks-open-sidebar',
    name: '打开高亮块侧边栏视图（右侧）',
    callback: () => p.openSidebar()
  })

  reg({
    id: 'highlight-blocks-close-sidebar',
    name: '关闭侧边栏视图',
    callback: () => p.closeSidebar()
  })

  reg({
    id: 'memory-eco-open',
    name: '打开记忆生态视图',
    callback: () => p.activateMemoryEcoView()
  })

  reg({
    id: 'field-manor-open',
    name: '打开大河田野',
    callback: () => p.activateFieldManorView(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'f' }]
  })

  reg({
    id: 'highlight-blocks-focus-search',
    name: '聚焦搜索',
    callback: () => {
      const leaf = app.workspace.getLeavesOfType(HIGHLIGHT_BLOCKS_VIEW_TYPE).first()
      if (leaf) {
        app.workspace.revealLeaf(leaf)
      }
    }
  })

  reg({
    id: 'highlight-blocks-open-memoria',
    name: '打开闪念灵感（灵感笔记）',
    callback: () => p.activateMemoriaView(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'm' }]
  })

  reg({
    id: 'highlight-blocks-open-review',
    name: '打开今日回顾（Flomo 视图）',
    callback: () => p.activateFlomoView()
  })

  reg({
    id: 'highlight-blocks-quick-capture',
    name: '⚡ 快速采集（随手记灵感到收件箱）',
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'C' }],
    callback: () => p.openQuickCapture('inbox')
  })

  reg({
    id: 'highlight-blocks-quick-note',
    name: '✍️ 快速记闪念',
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'N' }],
    callback: () => p.openQuickCapture('memoria')
  })

  reg({
    id: 'highlight-blocks-open-stream-strata',
    name: '🌊 溪流与地层（随机漫游 / 时间沉积）',
    callback: () => p.showStreamStrataModal()
  })

  // 阶段 5：原「highlight-blocks-open-time-archive / 📖 打开时光轨迹（日记）」与下方
  // 「highlight-blocks-open-growth-trajectory」最终都指向 GROWTH_TRAJECTORY_VIEW_TYPE 同一视图，
  // 属重复命令（且命名与清单名不一致），已合并为后者；此处仅保留一条。
  reg({
    id: 'highlight-blocks-open-topography',
      name: '🧬 我的用户画像',
      callback: () => p.showTopographyModal()
    })

    reg({
      id: 'highlight-blocks-open-mine',
      name: '⛏️ 矿脉 · 库里值得摘的段落',
      callback: () => p.activateMineView()
    })

  reg({
    id: 'highlight-blocks-open-friend',
    name: '🗣️ 笔记管家 · 聊天解闷 / 不知道干什么的时候',
    callback: () => p.activateFriendView?.()
  })

  reg({
    id: 'highlight-blocks-open-recycle-bin',
    name: '🗑️ 回收站 · 精简规模 / 找回删掉的块',
    callback: () => (p as any).activateRecycleBinView?.()
  })

  reg({
    id: 'highlight-blocks-open-lighthouse',
    name: '🔦 灯塔 · 高级搜索（左侧边栏）',
    callback: () => p.activateLighthouseSidebar?.()
  })

  reg({
    id: 'highlight-blocks-toggle-lighthouse',
    name: '🔦 灯塔 · 显示 / 收起左侧边栏',
    callback: () => p.toggleLighthouseSidebar?.()
  })

  reg({
    id: 'highlight-blocks-open-lighthouse-modal',
    name: '🔦 灯塔 · 以居中弹窗打开（旧版）',
    callback: () => p.showLighthouseModal()
  })

  reg({
    id: 'highlight-blocks-open-starmap',
    name: '🌌 星图 · 主题标签关系',
    callback: () => p.activateStarMapView(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'k' }]
  })

  reg({
    id: 'highlight-blocks-open-growth-trajectory',
    name: '📈 打开时光档案',
    callback: () => p.activateGrowthTrajectoryView()
  })

  reg({
    id: 'highlight-blocks-open-browse',
    name: '打开浏览视图',
    callback: () => p.activateBrowseView()
  })

  reg({
    id: 'highlight-blocks-open-inbox',
    name: '📥 收件箱（处理未分配的高亮块）',
    callback: () => p.showInboxModal()
  })

  reg({
    id: 'highlight-blocks-open-frontline',
    name: '🛡️ 今日战线（每日模态）',
    callback: () => p.showFrontlineModal()
  })

  reg({
    id: 'highlight-blocks-collect-inbox',
    name: '把未分配的高亮块归入「收件箱」主题',
    callback: () => void p.collectInboxBlocks()
  })

  reg({
    id: 'highlight-blocks-open-reference',
    name: '打开引用视图',
    callback: () => p.activateReferenceManagerView()
  })

  reg({
    id: 'highlight-blocks-open-health-center',
    name: '打开小镇居民',
    callback: () => p.activateHealthCenterView(),
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'g' }]
  })

  reg({
    id: 'highlight-blocks-open-stats',
    name: '打开统计视图',
    callback: () => p.activateStatsView()
  })

  reg({
    id: 'highlight-blocks-export',
    name: '导出高亮块',
    callback: () => p.showExportModal()
  })

  reg({
    id: 'highlight-blocks-export-snapshot',
    name: '导出离线阅读包（高亮块镜像）',
    callback: () => void runExportSnapshot(p)
  })

  reg({
    id: 'highlight-blocks-export-doc-full',
    name: '导出这篇全文（供细读）',
    callback: () => void runExportDocFull(p)
  })

  reg({
    id: 'highlight-blocks-data-maintenance',
    name: '数据维护（缓存校对 / 缺陷块检测）',
    callback: () => p.showDataMaintenancePanel()
  })

  reg({
    id: 'highlight-blocks-tag-management',
    name: '标签治理（重命名 / 合并 / 删除 / 别名）',
    callback: () => p.showTagManagementPanel()
  })

  reg({
    id: 'highlight-blocks-cleanup-ghosts',
    name: '清理幽灵块（删除内存/缓存中文件已不存在的块）',
    callback: async () => {
      const n = await p.pruneGhostBlocks()
      new Notice(n > 0 ? `已清理 ${n} 个幽灵块` : '未发现幽灵块，缓存健康')
    }
  })

  reg({
    id: 'highlight-blocks-clean-metadata',
    name: '清理文档中的旧动态元数据',
    callback: async () => {
      // M13 修复：原实现直接全库整篇覆盖（无二次确认），且正则只认 `> [key:: value]`——
      // 那是插件**从未写过**的形式（历史写入的是普通行 `[copied:: 3]`），
      // 于是真实残留一条都清不掉，反而会删掉用户手写的 Dataview 行内字段。
      // 现在：先扫描 → 展示将被删的行并二次确认 → 再逐文件精确删除。
      const files = app.vault.getMarkdownFiles()
      const targets: { file: TFile; hits: LegacyMetaHit[]; cleaned: string }[] = []
      let totalHits = 0
      for (const file of files) {
        if (!(file instanceof TFile)) continue
        let content: string
        try {
          content = await app.vault.read(file)
        } catch {
          continue
        }
        const { cleaned, hits } = stripLegacyDynamicMetadata(content)
        if (hits.length === 0) continue
        // 清理后整篇为空 → 不写（绝不能把用户的笔记清成空文件）
        if (cleaned.trim() === '') continue
        targets.push({ file, hits, cleaned })
        totalHits += hits.length
      }
      if (targets.length === 0) {
        new Notice('未发现旧版动态元数据，无需清理')
        return
      }
      const preview = targets
        .slice(0, 8)
        .map(t => `${t.file.path}：${t.hits[0].line.trim()}`)
        .join('\n')
      const ok = window.confirm(
        `将清理 ${targets.length} 个文件中的 ${totalHits} 行旧版动态元数据。\n\n` +
          '只删除形如 [copied:: 3] 的整行（插件旧版写入的机器值），' +
          '不会动你手写的其它行，也不会碰引用块里的 [xxx:: ...]。\n\n' +
          `将被删除的行（最多列 8 条）：\n${preview}\n\n确认继续？`
      )
      if (!ok) {
        new Notice('已取消清理')
        return
      }
      let cleaned = 0
      for (const t of targets) {
        try {
          await withFileWriteLock(t.file.path, async () => {
            await app.vault.modify(t.file, t.cleaned)
          })
          cleaned++
        } catch (e) {
          /* 单个文件失败不影响其余 */
          swallow('registerCommands:silent', e)
        }
      }
      new Notice(`已清理 ${cleaned} 个文件中的旧动态元数据（共 ${totalHits} 行）`)
    }
  })

  reg({
    id: 'highlight-blocks-diagnostics',
    name: '🔍 查看诊断 / 错误日志',
    callback: () => p.showDiagnosticModal()
  })

  reg({
    id: 'highlight-blocks-selfcheck',
    name: '🩺 全面自检（一键检测多视图/功能）',
    callback: () => p.showSelfCheckModal()
  })

  reg({
    id: 'highlight-blocks-clean-dirty',
    name: '🧹 修复高亮块脏数据（tags/theme/createdAt 类型异常）',
    callback: async () => {
      const n = await p.cleanDirtyBlocks()
      new Notice(n > 0 ? `已修复 ${n} 个脏数据块` : '未发现需要修复的脏数据')
    }
  })

  reg({
    id: 'highlight-blocks-fix-defective',
    name: '🔧 修复缺陷高亮块（为无锚点 highlight callout 补 ^hl- 锚点）',
    callback: async () => {
      try {
        const { fixDefectiveCallouts } = await import('./core/storage')
        const res = await fixDefectiveCallouts(p.app)
        new Notice(res.fixed > 0 ? `已修复 ${res.fixed} 个缺陷高亮块${res.errors.length ? `（${res.errors.length} 处失败）` : ''}` : '未发现缺陷高亮块')
      } catch (e) {
        new Notice('修复缺陷高亮块失败：' + String((e as any)?.message || e))
      }
    }
  })

  reg({
    id: 'highlight-blocks-pos-diag',
    name: '📊 定位诊断统计 (P0)',
    callback: () => p.showPosDiagStats()
  })

  reg({
    id: 'highlight-blocks-migrate-tags',
    name: '迁移旧标签到文档（让 Obsidian 标签面板识别）',
    callback: async () => {
      await p.migrateLegacyTagsToDocuments()
    }
  })

  // 在当前活动文档的写作草稿区追加一条想法（自动带时间戳）
  reg({
    id: 'highlight-blocks-insert-draft-idea',
    name: '📝 追加写作草稿想法（自动时间戳）',
    callback: async () => {
      const file = app.workspace.getActiveFile()
      if (!(file instanceof TFile)) { new Notice('请先打开一个 Markdown 文档'); return }
      // window.prompt 在 Obsidian(Electron) 下被禁用（返回 null），必须走模态输入
      const text = await promptTextModal(app, {
        title: '追加写作草稿想法',
        hint: '将自动带时间戳追加到当前文档的「写作构想与草稿」区。',
        placeholder: '写一条想法…',
        okLabel: '追加',
      })
      if (text === null || !text.trim()) { new Notice('已取消'); return }
      await appendDraft(app, file, text.trim())
      new Notice('已追加到写作草稿区')
    }
  })

  // 跨段落「标记起点 → 完成选择」创建高亮块（移动端跨段精准选择）
  // 智能切换：无起点时标记起点；已有起点时视为「完成选择」
  reg({
    id: 'highlight-blocks-mark-start',
    name: '多段选择高亮块（标记起点 / 完成，智能）',
    callback: () => { markSelectionStart(p) },
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'm' }]
  })
  reg({
    id: 'highlight-blocks-complete-multiselect',
    name: '完成多段选择并创建高亮块',
    callback: () => { completeMultiSelect(p) },
    hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'Enter' }]
  })

  // 使用频次（3.0 批 0）：按跨插件约定不新增设置分区，命令打开 Modal。
  reg({
    id: 'highlight-blocks-show-usage',
    name: '查看使用频次',
    callback: () => {
      const allKeys = [
        ...VIEW_CATALOG.map((v) => makeKey('view', v)),
        ...COMMAND_CATALOG.map((c) => makeKey('cmd', c.id)),
      ]
      new UsageLogModal(app, p, allKeys).open()
    },
  })
}
