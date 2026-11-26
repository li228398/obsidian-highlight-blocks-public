// Modal 包装控制器：从 main.tsx 抽取（showRandomRoamModal / showExportModal / showDataMaintenancePanel）。
// 均为纯 UI 创建：接收 plugin 实例，创建/挂载 React 弹窗；main.tsx 对应方法改为一行委托（行为等价）。
// 内联匿名 Modal class 内部的 this（自身 app/plugin/root 字段）保持不变，仅外层 this→plugin。
import { App, Modal, Notice, TFile } from 'obsidian'
import * as ReactDOM from 'react-dom/client'
import React from 'react'
import { HighlightBlock } from './types'
import { isMobile } from './views/index.tsx'
import { RandomRoamModal } from './components/RandomRoamModal'
import { ExportModal } from './components/ExportModal'
import { DataMaintenanceModal } from './components/DataMaintenanceModal'
import { TagManagementPanel } from './components/TagManagementPanel'
import { EditBlockModal } from './components/EditBlockModal'
import { ThemeTemplatePickerModal } from './components/ThemeTemplatePickerModal'
import { getCacheManager } from './core/storage'
import { withFileWriteLock } from './core/fileLock'
import { StreamStrataModal } from './components/StreamStrataModal'
import { TopographyModal } from './components/TopographyModal'
import { LighthouseModal } from './components/LighthouseModal'
import { StarMapCanvas } from './views/StarMapView/StarMapCanvas'
import { ErrorBoundary } from './components/ErrorBoundary'
import { InboxModal } from './components/inbox/InboxModal'
import { FrontlineModal } from './components/frontline/FrontlineModal'
import { INBOX_THEME } from './core/inboxService'
import { swallow } from './utils/swallow'

/**
 * ModalControllers 内部使用的插件最小面，用于收紧 `plugin: any`。
 * 与全局 IHighlightBlocksPlugin（更精简）解耦，仅声明本文件各模态实际调用的成员。
 * 下游组件（TopographyModal/LighthouseModal/StreamStrataModal 等）的 plugin 均为 any，
 * 因此传入 PluginLike 不会破坏其 prop 类型。
 */
interface PluginSettingsLike {
  tagColors?: Record<string, string>
  themes?: any[]
  showRelativeTime?: boolean
  streamCount?: number
}
interface PluginLike {
  app: App
  settings: PluginSettingsLike
  blocks: HighlightBlock[]
  exportRoot?: ReturnType<typeof ReactDOM.createRoot> | null
  dataMaintenanceRoot?: ReturnType<typeof ReactDOM.createRoot> | null
  tagManagementRoot?: ReturnType<typeof ReactDOM.createRoot> | null
  toggleFavorite(blockId: string): void
  togglePlanToCite(blockId: string): void
  openFileAtLine(filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string): void
  showEditModal(block: HighlightBlock): void
  saveBlockContent(blockId: string, content: string): void
  showStreamStrataModal(): void
  showThemeManagementPanel?(): void
  handleRate?(blockId: string, rating: number): void
  activateFlomoViewAndFocus(blockId: string): void
  scanBlocks(): void
  showSelfCheckModal?(): void
  showDiagnosticModal?(): void
  cleanDirtyBlocks?(): void
  pruneGhostBlocks?(): void
  showPosDiagStats?(): void
  getAvailableThemesForEditor(): any[]
  getAvailableTagsForEditModal(): string[]
  createTheme(name: string, color: string, templateId?: number): Promise<{ success: boolean; message: string }>
  updateThemeColor(name: string, color: string): void
  updateThemeSkin(name: string, scope: 'view' | 'doc', skinId: number | null): void
  updateBlockInFile(blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string, existingBlock?: HighlightBlock): Promise<void>
  retitleCalloutTheme(blockId: string, name: string, silent?: boolean): Promise<void>
  refreshViews(): Promise<void>
  /** 一键把无主题后缀（md 里为 > [!highlight]）的块归入「收件箱」主题 */
  collectInboxBlocks?(): Promise<void>
}

/** 随机漫游模态：复用 RandomRoamModal 提供单张随机高亮块的沉浸式浏览 */
export function showRandomRoamModal(plugin: PluginLike, blocks?: HighlightBlock[]): void {
  const list = (blocks && blocks.length > 0) ? blocks : plugin.blocks
  if (list.length === 0) {
    new Notice('还没有高亮块，快去创建一些吧！')
    return
  }

  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.empty()
      const viewEl = contentEl.createDiv()
      this.root = ReactDOM.createRoot(viewEl)
      this.root.render(
        <ErrorBoundary fallback="随机漫游面板加载出错">
        <RandomRoamModal
          app={this.app}
          blocks={list}
          tagColors={this.plugin.settings.tagColors}
          themes={this.plugin.settings.themes}
          isMobile={isMobile()}
          showRelativeTime={(this.plugin.settings.showRelativeTime ?? true)}
          onCopy={(id: string) => {
            const b = this.plugin.blocks.find((x: HighlightBlock) => x.id === id)
            if (b) {
              navigator.clipboard.writeText(b.content).then(
                () => new Notice('已复制高亮块内容'),
                () => new Notice('复制失败')
              )
              // 修复 BUG B：复制次数必须写 dynamic-data.json（与 BlockService.copyContent 一致），
              // 否则经旧路径写入 data.json 的 copiedCount 重启后会丢失。
              const cm = getCacheManager()
              if (cm) {
                const cur = (cm.getBlockMeta(id) as any)?.copiedCount || 0
                void cm.updateBlockMeta(id, { copiedCount: cur + 1 })
              }
            }
          }}
          onNavigate={(filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string) => {
            this.plugin.openFileAtLine(filePath, lineNumber, blockId, refToBlockId)
            this.close()
          }}
          onToggleFavorite={(id: string) => { void this.plugin.toggleFavorite(id) }}
          onTogglePlanToCite={(id: string) => { void this.plugin.togglePlanToCite(id) }}
          onRate={(id: string, rating: number) => {
            const cm = getCacheManager()
            if (cm) void cm.updateBlockMeta(id, { userRating: rating as 0 | 1 | 3 })
          }}
          onEdit={(block: HighlightBlock) => { this.plugin.showEditModal(block); this.close() }}
          onSaveContent={(id: string, content: string) => { void this.plugin.saveBlockContent(id, content) }}
          onOpenInFlomo={(id: string) => { this.close(); void this.plugin.activateFlomoViewAndFocus(id) }}
          onClose={() => this.close()}
          onOpenSea={() => { this.plugin.showStreamStrataModal(); this.close() }}
          onReshuffle={() => {}}
          onStreamFinished={() => {}}
        />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

/** 溪流与地层：模式选择 + 溪流随机漫游 + 大海回看 + 地层时间轴 */
export function showStreamStrataModal(plugin: PluginLike): void {
  const list = plugin.blocks as HighlightBlock[]
  // 缓存可能仍在加载：不在此处因 list 为空而提前返回，交由 StreamStrataModal 内部轮询 plugin.blocks，
  // 加载完自动出数据；加载完仍为空才显示空态。
  const streamCount = Math.max(1, Math.min(50, plugin.settings.streamCount ?? 10))

  const modal = new (class extends Modal {
    app: App
    plugin: PluginLike
    root: ReturnType<typeof ReactDOM.createRoot> | null = null

    constructor(app: App, plugin: PluginLike) {
      super(app)
      this.app = app
      this.plugin = plugin
    }

    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      contentEl.style.overflow = 'auto'
      // 移动端近全屏 + 内容区内部滚动（HZ-38：不加这个类，弹窗高度被钳住，
      // 底部说明文字直接裁断且不可滚）
      this.modalEl.addClass('hb-modal-mobile-full')
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="溪流与地层面板加载出错">
        <StreamStrataModal
          app={this.app}
          plugin={this.plugin}
          blocks={list}
          tagColors={this.plugin.settings.tagColors || {}}
          themes={this.plugin.settings.themes || []}
          isMobile={isMobile()}
          showRelativeTime={(this.plugin.settings.showRelativeTime ?? true)}
          streamCount={streamCount}
          onCopy={(b: HighlightBlock) => {
            navigator.clipboard.writeText(b.content).then(
              () => new Notice('已复制高亮块内容'),
              () => new Notice('复制失败')
            )
            const cm = getCacheManager()
            if (cm) {
              const cur = (cm.getBlockMeta(b.id) as any)?.copiedCount || 0
              void cm.updateBlockMeta(b.id, { copiedCount: cur + 1 })
            }
          }}
          onNavigate={(filePath: string, lineNumber?: number, blockId?: string) => {
            this.plugin.openFileAtLine(filePath, lineNumber, blockId)
            this.close()
          }}
          onToggleFavorite={(id: string) => { void this.plugin.toggleFavorite(id) }}
          onTogglePlanToCite={(id: string) => { void this.plugin.togglePlanToCite(id) }}
          onRate={(id: string, rating: number) => { void this.plugin.handleRate?.(id, rating) }}
          onSaveContent={(id: string, content: string) => { void this.plugin.saveBlockContent?.(id, content) }}
          onEdit={(block: HighlightBlock) => { this.plugin.showEditModal(block) }}
          onOpenInFlomo={(id: string) => {
            this.close()
            void this.plugin.activateFlomoViewAndFocus(id)
          }}
          onClose={() => this.close()}
        />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

/** 我的用户画像页（Topography）：首屏画像 + 可折叠的兴趣版图（命令 id 不变） */
export function showTopographyModal(plugin: PluginLike): void {
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      contentEl.style.overflow = 'auto'
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="用户画像面板加载出错">
          <TopographyModal app={this.app} plugin={this.plugin} onClose={() => this.close()} />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

/** 灯塔（Lighthouse）高级搜索：语义时间轴 + 近义召回 + 多维度融合排序 */
export function showLighthouseModal(plugin: PluginLike): void {
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      contentEl.style.overflow = 'auto'
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="灯塔搜索面板加载出错">
          <LighthouseModal app={this.app} plugin={this.plugin} blocks={this.plugin.blocks} onClose={() => this.close()} />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

export function showStarMapModal(plugin: PluginLike): void {
  if (plugin.blocks.length === 0) {
    new Notice('还没有高亮块，快去创建一些吧！')
    return
  }
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      contentEl.style.overflow = 'auto'
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="星图面板加载出错">
          <StarMapCanvas
            app={this.app}
            plugin={this.plugin}
            blocks={this.plugin.blocks}
            isMobile={isMobile()}
            onClose={() => this.close()}
          />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

/**
 * 收件箱（Inbox）：集中处理「已创建但还没想好怎么分配」的高亮块。
 * 分配主题 / 新建主题并分配 / 添加标签 / 跳转原文 / 打开编辑 / 一键归入收件箱。
 */
export function showInboxModal(plugin: PluginLike): void {
  // 主题候选：排除「收件箱」自身（底部已有专门的归入按钮），保留其余可分配主题
  const themeOptions = () =>
    (plugin.settings.themes || [])
      .filter((t: any) => t && typeof t.name === 'string' && t.name.trim() && t.name !== INBOX_THEME)
      .map((t: any) => ({ name: t.name, color: t.color || '#8b5cf6' }))

  const suggestedTags = () => {
    try {
      const tags = plugin.getAvailableTagsForEditModal?.() || []
      return Array.isArray(tags) ? tags.filter(Boolean).slice(0, 8) : []
    } catch {
      return []
    }
  }

  /**
   * 写回后必须让 plugin.blocks 换一个新数组引用：
   * retitleCalloutTheme 只改内存对象属性，引用不变则 React useMemo 不会重算，
   * 卡片不会从收件箱列表里消失。这里立即补一次引用更换 + refreshViews。
   */
  const refreshNow = async () => {
    try {
      plugin.blocks = [...(plugin.blocks || [])]
      await plugin.refreshViews?.()
    } catch (e) {
      /* 刷新失败不影响已完成的写入 */
      swallow('ModalControllers:silent', e)
    }
  }

  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      // HB-22（2026-11-12）：原来 overflow:auto 且不设高度，`.hb-inbox { height:100% }` 找不到真实参照，
      // 卡片一长（正文 + 分配到主题 + 添加标签 ≈460px）整个模态就撑出视口，底部
      // 「← 上一张 / 下一张 →」被挤出屏幕，得先滚到底才点得到。
      // 现在把滚动权交给 `.hb-inbox__scroll`（flex:1 + overflow-y:auto）：容器限高 + 禁自身滚动，
      // 翻页区便永远停在视口内。
      contentEl.style.overflow = 'hidden'
      contentEl.style.height = isMobile() ? '88vh' : 'min(82vh, 880px)'
      contentEl.style.display = 'flex'
      contentEl.style.flexDirection = 'column'
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="收件箱面板加载出错">
          <InboxModal
            blocks={this.plugin.blocks}
            themes={themeOptions()}
            suggestedTags={suggestedTags()}
            isMobile={isMobile()}
            onAssignTheme={async (blockId, theme) => {
              if (!theme || !theme.trim()) return
              // silent：卡片自带 ✅ 回执，不再逐块弹 Notice；刷新由 refreshNow 统一收尾
              await this.plugin.retitleCalloutTheme(blockId, theme, true)
              await refreshNow()
            }}
            onOpenThemeManagement={() => { try { this.plugin.showThemeManagementPanel?.() } catch (_) {
              swallow('ModalControllers:silent', _)
            } }}
            onAddTag={async (blockId, tag) => {
              const clean = (tag || '').trim().replace(/^#/, '')
              if (!clean) return
              const block = (this.plugin.blocks || []).find((b) => b.id === blockId)
              if (!block) return
              const curTags = Array.isArray((block as any).tags) ? (block as any).tags.slice() : []
              const finalTags = Array.from(new Set([...curTags, clean]))
              const content = typeof block.content === 'string' ? block.content : String(block.content ?? '')
              await this.plugin.updateBlockInFile(
                blockId,
                content,
                finalTags,
                block.note,
                block.theme,
                block.title,
                block,
              )
              await refreshNow()
              new Notice(`已添加标签 #${clean}`)
            }}
            onJump={(block) => {
              this.close()
              this.plugin.openFileAtLine(block.filePath, block.lineNumber, block.id)
            }}
            onEdit={(block) => {
              this.plugin.showEditModal(block)
            }}
            onCollectAll={async () => {
              await this.plugin.collectInboxBlocks?.()
              await refreshNow()
            }}
            onClose={() => this.close()}
          />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

/** 战线（每日模态）：复盘陪伴 + 今日任务 + 自定义任务 + 推进/反推/失守 */
export function showFrontlineModal(plugin: PluginLike): void {
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.style.padding = '0'
      contentEl.style.overflow = 'auto'
      this.root = ReactDOM.createRoot(contentEl)
      this.root.render(
        <ErrorBoundary fallback="战线面板加载出错">
          <FrontlineModal
            app={this.app}
            plugin={this.plugin}
            blocks={this.plugin.blocks}
            isMobile={isMobile()}
            onClose={() => this.close()}
          />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      const { contentEl } = this
      contentEl.empty()
    }
  })(plugin.app, plugin)
  modal.open()
}

export function showExportModal(plugin: PluginLike, blocks?: HighlightBlock[]): void {
  // 阶段 2.1：批量导出时只导出选中子集，未传则导出全部
  const target = blocks && blocks.length > 0 ? blocks : plugin.blocks
  if ((target || []).length === 0) {
    new Notice('还没有高亮块，快去创建一些吧！')
    return
  }
  // 若已打开则先清理，避免重复挂载
  if (plugin.exportRoot) {
    plugin.exportRoot.unmount()
    plugin.exportRoot = null
  }
  const existingContainer = document.getElementById('hb-export-modal-container')
  if (existingContainer) existingContainer.remove()

  const container = document.createElement('div')
  container.id = 'hb-export-modal-container'
  document.body.appendChild(container)

  plugin.exportRoot = ReactDOM.createRoot(container)
  const close = () => {
    plugin.exportRoot?.unmount()
    plugin.exportRoot = null
    container.remove()
  }
  plugin.exportRoot!.render(
    <ErrorBoundary fallback="导出面板加载出错">
      <ExportModal blocks={target} onClose={close} isMobile={isMobile()} />
    </ErrorBoundary>
  )
}

/** 数据维护面板：将 DataMaintenanceModal 挂到 body 上 */
export function showDataMaintenancePanel(plugin: PluginLike): void {
  const cacheManager = getCacheManager()
  if (!cacheManager) {
    new Notice('缓存系统未就绪，请稍后再试')
    return
  }

  // 当前笔记上下文：若用户正编辑某篇笔记，把"当前笔记"聚焦卡传给面板
  const active = plugin.app.workspace.getActiveFile()
  const currentFile = active ? { path: active.path, name: active.name } : null

  // 若已打开则先清理，避免重复挂载
  if (plugin.dataMaintenanceRoot) {
    plugin.dataMaintenanceRoot.unmount()
    plugin.dataMaintenanceRoot = null
  }
  const existing = document.getElementById('hb-data-maintenance-container')
  if (existing) existing.remove()

  const container = document.createElement('div')
  container.id = 'hb-data-maintenance-container'
  document.body.appendChild(container)

  plugin.dataMaintenanceRoot = ReactDOM.createRoot(container)
  const close = () => {
    plugin.dataMaintenanceRoot?.unmount()
    plugin.dataMaintenanceRoot = null
    container.remove()
  }
  plugin.dataMaintenanceRoot!.render(
    <ErrorBoundary fallback="数据维护面板加载出错">
      <DataMaintenanceModal
        app={plugin.app}
        cacheManager={cacheManager}
        currentFile={currentFile}
        onFixCurrentFile={() => (plugin as any).checkAndFixCurrentDocument?.()}
        onAfterFix={() => { plugin.scanBlocks() }}
        onRunMaintenance={(key: string) => {
          const p = plugin
          switch (key) {
            case 'selfcheck': p.showSelfCheckModal?.(); break
            case 'diagnostics': p.showDiagnosticModal?.(); break
            case 'cleanDirty': p.cleanDirtyBlocks?.(); break
            case 'pruneGhosts': p.pruneGhostBlocks?.(); break
            case 'cleanMeta': {
              const files = p.app.vault.getMarkdownFiles()
              ;(async () => {
                let cleaned = 0
                for (const file of files) {
                  if (!(file instanceof TFile)) continue
                  let content: string
                  try { content = await p.app.vault.read(file) } catch { continue }
                  const newContent = content.replace(/^> \[(copied|favorite|lastCopied|modified|references)::[^\n]*\n?/gm, '')
                  if (newContent !== content) {
                    await withFileWriteLock(file.path, async () => { await p.app.vault.modify(file, newContent) })
                    cleaned++
                  }
                }
                new Notice(`已清理 ${cleaned} 个文件中的动态元数据`)
              })()
              break
            }
            case 'posDiag': p.showPosDiagStats?.(); break
          }
        }}
        onClose={close}
      />
    </ErrorBoundary>
  )
}

/** 标签治理面板（阶段 2.2）：重命名 / 合并 / 删除 / 别名 —— 将 TagManagementPanel 挂到 body 上 */
export function showTagManagementPanel(plugin: PluginLike): void {
  const containerId = 'hb-tag-management-container'
  if (plugin.tagManagementRoot) {
    plugin.tagManagementRoot.unmount()
    plugin.tagManagementRoot = null
  }
  const existing = document.getElementById(containerId)
  if (existing) existing.remove()

  const container = document.createElement('div')
  container.id = containerId
  document.body.appendChild(container)

  plugin.tagManagementRoot = ReactDOM.createRoot(container)
  const close = () => {
    plugin.tagManagementRoot?.unmount()
    plugin.tagManagementRoot = null
    container.remove()
  }
  plugin.tagManagementRoot!.render(
    <ErrorBoundary fallback="标签治理面板加载出错">
      <TagManagementPanel
        app={plugin.app}
        plugin={plugin}
        blocks={plugin.blocks}
        tagColors={plugin.settings.tagColors || {}}
        isMobile={isMobile()}
        onClose={close}
      />
    </ErrorBoundary>
  )
}

/** 编辑高亮块模态：创建 EditBlockModal（React）编辑已有块内容/标签/主题/备注 */
export function showEditModal(plugin: PluginLike, block: HighlightBlock): void {
  if (!block || !block.id || !/^hl-[a-z0-9-]+$/.test(block.id)) {
    console.error('[HC] showEditModal: block is missing id or id invalid', { block })
    new Notice('无法编辑高亮块：块数据丢失（未找到有效 id）。请尝试刷新视图或重启 Obsidian')
    return
  }
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private block: HighlightBlock, private plugin: PluginLike) {
      super(app)
    }
    onOpen() {
      const { contentEl } = this
      contentEl.empty()
      const viewEl = contentEl.createDiv({ cls: 'hb-highlight-blocks-edit-modal' })
      this.root = ReactDOM.createRoot(viewEl)
      this.root.render(
        <ErrorBoundary fallback="编辑面板加载出错">
        <EditBlockModal
          app={this.app}
          block={this.block}
          onClose={() => this.close()}
          onSave={(blockId, content, tags, note, theme, title) => {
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
      await this.plugin.updateBlockInFile(blockId, content, tags, note, theme, title, this.block)
    }
  })(plugin.app, block, plugin)
  modal.open()
}

/** 文档内高亮块「更多操作 → 设置主题模板」：复用 ThemeTemplatePickerModal 为当前块选择主题 */
export function showThemeTemplateModal(plugin: PluginLike, block: HighlightBlock): void {
  const themes: any[] = (plugin.settings.themes || []).slice()
  if (block.theme && !themes.some((t: any) => t.name === block.theme)) {
    themes.push({ name: block.theme, color: '#8b5cf6' })
  }
  const modal = new ThemeTemplatePickerModal(plugin.app, {
    app: plugin.app,
    currentTheme: block.theme,
    themes,
    onCreateTheme: (n: string, c: string, t?: number) => plugin.createTheme(n, c, t),
    onUpdateThemeColor: (n: string, c: string) => { plugin.updateThemeColor(n, c); plugin.refreshViews().catch(() => {}) },
    onUpdateThemeTemplate: (n: string, t: number | null) => { plugin.updateThemeSkin(n, 'doc', t); plugin.refreshViews().catch(() => {}) },
    onApplyTheme: (name: string) => { plugin.retitleCalloutTheme(block.id, name) }
  })
  modal.open()
}
