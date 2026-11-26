import { App, ItemView, Notice, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock, CardStatus } from '../../types'
import { saveAllBlocksToCache } from '../../core/storage'
import { BlockService } from '../../services/BlockService'
import { FileBrowseView } from './FileBrowseView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { BROWSE_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class BrowseViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null
  private blockService: BlockService | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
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
    return BROWSE_VIEW_TYPE
  }

  getDisplayText(): string {
    return '浏览'
  }

  getIcon(): string {
    return 'folder-open'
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

  private renderComponent() {
    const plugin = this.plugin

    return (
      <ErrorBoundary fallback="浏览视图加载失败">
        <FileBrowseView
          app={this.app}
          plugin={plugin}
          blocks={plugin.blocks}
          tagColors={plugin.settings.tagColors || {}}
          themes={plugin.settings.themes || []}
          isMobile={isMobile()}
          scanRecords={(plugin as any).scanRecords || {}}
          onCopy={(blockId) => void this.handleCopy(blockId)}
          onNavigate={(filePath, lineNumber, blockId) => void this.handleNavigate(filePath, lineNumber, blockId)}
          onToggleFavorite={(blockId) => void this.handleToggleFavorite(blockId)}
          onEdit={(block) => void this.showEditModal(block)}
          onRate={(blockId, rating) => void this.handleRate(blockId, rating)}
          onSetStatus={(blockId, status) => void this.handleSetStatus(blockId, status)}
          showRelativeTime={plugin.settings.showRelativeTime !== false}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()

    this.container = container.createDiv({ cls: 'hb-browse-view hb-view-scroll' })
    this.container.style.height = '100%'

    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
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

  /** 设置卡片状态（C2）：只写 dynamic-data.json，不碰 markdown */
  async handleSetStatus(blockId: string, status: CardStatus | undefined) {
    await (this.plugin as any).setCardStatus?.(blockId, status)
    await this.refresh()
  }

  async showEditModal(block: HighlightBlock) {
    const fresh = this.plugin.blocks.find(b => b.id === block.id) || block
    await (this.plugin as any).showEditModal?.(fresh)
  }
}
