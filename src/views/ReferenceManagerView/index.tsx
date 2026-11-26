import { App, ItemView, Notice, WorkspaceLeaf } from 'obsidian'
import React, { useState } from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock } from '../../types'
import { saveAllBlocksToCache } from '../../core/storage'
import { BlockService } from '../../services/BlockService'
import { loadPasture } from '../../components/field-manor/io'
import { ReferenceManagerView as ReferenceManagerViewComponent } from './ReferenceManagerView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { withShell } from '../../components/ShellHeader'
import { REFERENCE_MANAGER_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'
import { swallow } from '../../utils/swallow'

export class ReferenceManagerViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null
  private blockService: BlockService | null = null
  private referenceFocus: { blockId: string; nonce: number } | undefined = undefined
  /** 工坊联动：被工坊产物用过的块 id（来自 workshopHistory），供「被工坊使用」筛选 */
  private workshopUsedIds: Set<string> = new Set()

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
    return REFERENCE_MANAGER_VIEW_TYPE
  }

  getDisplayText(): string {
    return '引用视图'
  }

  getIcon(): string {
    return 'link'
  }

  async onOpen() {
    this.render()
    void this.reloadWorkshopUsed()
  }

  /** 重新读取工坊产物，刷新「被工坊使用」的块集合；仅在结果变化时重渲染，避免无谓刷新 */
  private async reloadWorkshopUsed(): Promise<void> {
    try {
      const pd = await loadPasture(this.plugin as any)
      const s = new Set<string>()
      for (const h of (pd?.workshopHistory ?? [])) for (const id of (h?.blockIds ?? [])) if (id) s.add(id)
      let changed = s.size !== this.workshopUsedIds.size
      if (!changed) s.forEach((id) => { if (!this.workshopUsedIds.has(id)) changed = true })
      this.workshopUsedIds = s
      if (changed && this.root) this.root.render(withShell(this.plugin, this.renderComponent()))
    } catch (e) {
      /* 牧场数据读不到就当作「没有被工坊使用过的块」，不影响引用视图主流程 */
      swallow('views/ReferenceManagerView/index:silent', e)
    }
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
    void this.reloadWorkshopUsed()
  }

  focusBlockInReference(blockId: string) {
    this.referenceFocus = { blockId, nonce: Date.now() }
    if (this.root) {
      this.root.render(withShell(this.plugin, this.renderComponent()))
    }
  }

  private renderComponent() {
    const plugin = this.plugin

    return (
      <ErrorBoundary fallback="引用视图加载失败">
        <ReferenceManagerViewComponent
          app={this.app}
          blocks={plugin.blocks}
          tagColors={plugin.settings.tagColors || {}}
          themes={plugin.settings.themes || []}
          isMobile={isMobile()}
          showRelativeTime={plugin.settings.referenceShowRelativeTime !== false}
          referenceFocus={(this.plugin as any).pendingReferenceFocus || this.referenceFocus}
          onCopy={(blockId) => void this.handleCopy(blockId)}
          onNavigate={(filePath, lineNumber, blockId, refToBlockId) => void this.handleNavigate(filePath, lineNumber, blockId, refToBlockId)}
          onToggleFavorite={(blockId) => void this.handleToggleFavorite(blockId)}
          onEdit={(block) => void this.showEditModal(block)}
          onRate={(blockId, rating) => void this.handleRate(blockId, rating)}
          onLocateToSidebar={(id: string) => void (plugin as any).locateBlockToSidebar?.(id)}
          workshopUsedIds={this.workshopUsedIds}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    // render() 整体 try/catch：异常若发生在挂载前，React 树不会挂载、容器全空 → 纯黑屏，
    // 而 async onOpen() 会把同步异常吞成 unhandled rejection（Obsidian 控制台不显示），极难定位。
    // 这里显式记录日志，并在视图内给出可见提示（历史教训：漏 import withShell 曾导致长期黑屏）。
    try {
      // 挂载父节点：优先 children[1]（与 BrowseView 同款），非 HTMLElement 时回退 containerEl 自身。
      const raw = this.containerEl.children[1]
      const parent: HTMLElement = raw instanceof HTMLElement ? raw : this.containerEl
      while (parent.firstChild) parent.removeChild(parent.firstChild)

      const mount = document.createElement('div')
      mount.className = 'hb-reference-manager-view hb-view-scroll'
      parent.appendChild(mount)
      this.container = mount
      // 容器根：有确定高度 + flex 列，保证内部 flex:1 / height:100% 占比链成立
      Object.assign(this.container.style, {
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      })

      const root = ReactDOM.createRoot(this.container)
      this.root = root
      root.render(withShell(this.plugin, this.renderComponent()))
    } catch (e) {
      const msg = String((e as any)?.message || e)
      console.error('[HighlightBlocks][RefView] render() 抛错，视图未挂载：', e)
      // 可见兜底：把真实错误直接显示在视图里，不再只留黑屏（用标准 DOM，避免兜底自身再失败）
      try {
        const tip = document.createElement('div')
        tip.textContent = `引用视图渲染失败（请把这段发给开发者）：${msg}`
        Object.assign(tip.style, {
          padding: '16px',
          margin: '12px',
          color: 'var(--text-normal)',
          background: 'var(--background-secondary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '8px',
          fontSize: '13px',
          lineHeight: '1.6',
          whiteSpace: 'pre-wrap',
        })
        this.containerEl.appendChild(tip)
      } catch (e) {
        /* 兜底失败也不影响主流程 */
        swallow('views/ReferenceManagerView/index:silent', e)
      }
    }
  }

  async handleCopy(blockId: string) {
    await this.getService().copyContent(blockId)
  }

  async handleNavigate(filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string) {
    if (blockId) {
      void this.getService().updateMeta(blockId, { lastAccessedAt: Date.now() })
    }
    await this.plugin.openFileAtLine(filePath, lineNumber, blockId, refToBlockId)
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
