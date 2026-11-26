import { App, ItemView, Notice, WorkspaceLeaf, Platform } from 'obsidian'
import React, { useState } from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock } from '../../types'
import { saveAllBlocksToCache } from '../../core/storage'
import { BlockService } from '../../services/BlockService'
import { FlomoView as FlomoViewComponent } from './FlomoView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { FLOMO_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class FlomoViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null
  private blockService: BlockService | null = null
  private focusedBlockId: string | undefined = undefined

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
    // 绑定回调为稳定引用：FlomoView 内部 memo 卡片在 refresh()/focusBlock() 时若收到新建闭包会失效重渲染。
    this.handleCopy = this.handleCopy.bind(this)
    this.handleNavigate = this.handleNavigate.bind(this)
    this.handleToggleFavorite = this.handleToggleFavorite.bind(this)
    this.handleRate = this.handleRate.bind(this)
    this.showEditModal = this.showEditModal.bind(this)
  }

  private getService(): BlockService {
    if (!this.blockService) {
      const plugin = this.plugin
      this.blockService = new BlockService({
        app: this.app,
        blocks: plugin.blocks,
        onBlocksChanged: (blocks: any) => { plugin.blocks = blocks },
        onSaveData: async () => { await saveAllBlocksToCache(plugin.blocks) },
        getAllTags: () => plugin.getAllTags(),
        getAllThemes: () => plugin.settings.themes,
        starMaxCount: plugin.settings.starMaxCount,
      } as any)
    }
    return this.blockService
  }

  getViewType(): string {
    return FLOMO_VIEW_TYPE
  }

  getDisplayText(): string {
    return '闪念'
  }

  getIcon(): string {
    return 'pencil'
  }

  async onOpen() {
    this.render()
  }

  async onClose() {
    if (this.root) {
      this.root.unmount()
      this.root = null
    }
    if (this.container) {
      this.container.empty()
      this.container = null
    }
  }

  async refresh() {
    if (this.root) {
      this.root.render(withShell(this.plugin, this.renderComponent()))
    }
  }

  /** 供统一定位入口判断就绪（HB-03）：与侧栏同口径，root 存在即可。 */
  isViewReady(): boolean {
    return !!this.root
  }

  /** 滚动并高亮到指定块（溪流/地层「在 Flomo 打开」联动用） */
  async focusBlock(blockId: string) {
    this.focusedBlockId = blockId
    if (this.root) {
      this.root.render(withShell(this.plugin, this.renderComponent()))
    }
  }

  private renderComponent() {
    const plugin = this.plugin
    const themeColors: Record<string, string> = {}
    ;(plugin.settings.themes || []).forEach((t: any) => {
      if (t?.name) themeColors[t.name] = t.color || '#888'
    })

    return (
      <ErrorBoundary fallback="闪念视图加载失败">
        <FlomoViewComponent
          app={this.app}
          plugin={plugin}
          blocks={plugin.blocks}
          tagColors={plugin.settings.tagColors || {}}
          themes={plugin.settings.themes || []}
          themeColors={themeColors}
          isMobile={isMobile()}
          showRelativeTime={plugin.settings.flomoShowRelativeTime !== false}
          defaultSort={plugin.settings.flomoDefaultSort || 'createdAt'}
          focusedBlockId={this.focusedBlockId}
          onBlockFocus={(blockId) => { this.focusedBlockId = blockId }}
          onCopy={this.handleCopy}
          onNavigate={this.handleNavigate}
          onToggleFavorite={this.handleToggleFavorite}
          onEdit={this.showEditModal}
          onRate={this.handleRate}
          onInspiration={() => void (plugin as any).showDailyInspiration?.()}
          onRoam={(blocks) => void (plugin as any).showRandomRoamModal?.(blocks)}
          onQuickNote={() => (plugin as any).openQuickCapture?.('memoria')}
          onDailyReviewPrompt={() => void (plugin as any).promptDailyReviewIfNeeded?.()}
          dailyReviewCount={plugin.settings.dailyReviewCount ?? 3}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()

    this.container = container.createDiv({ cls: 'hb-flomo-view hb-view-scroll' })
    this.container.style.height = '100%'

    const root = ReactDOM.createRoot(this.container)
    this.root = root
    // 移动端不套 ShellHeader（opts.mobile:false）：Flomo 移动端有自己的单行顶栏，
    // 套两层壳头就是用户反馈的「两个头部栏」。「☰ 切视图」改由顶栏直接弹
    // showModulesMenuAt（见 FlomoView.tsx 移动端分支），功能不丢。
    root.render(withShell(this.plugin, this.renderComponent(), { mobile: false }))
  }

  async handleCopy(blockId: string) {
    await this.getService().copyContent(blockId)
  }

  async handleNavigate(filePath: string, lineNumber?: number, blockId?: string) {
    if (blockId) {
      void this.getService().updateMeta(blockId, { lastAccessedAt: Date.now() })
    }
    await this.plugin.openFileAtLine(filePath, lineNumber, blockId)
  }

  async handleToggleFavorite(blockId: string) {
    await this.getService().toggleFavorite(blockId)
    await this.refresh()
  }

  async handleRate(blockId: string, rating: number) {
    await this.getService().setRating(blockId, rating)
    await this.refresh()
    new Notice(`评分已更新: ${rating === 3 ? '⭐⭐⭐' : rating === 2 ? '⭐⭐' : '⭐'}`)
  }

  async showEditModal(block: HighlightBlock) {
    const fresh = this.plugin.blocks.find(b => b.id === block.id) || block
    await (this.plugin as any).showEditModal?.(fresh)
  }
}
