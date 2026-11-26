import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { MemoriaStats } from './MemoriaStats'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { STATS_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class StatsViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return STATS_VIEW_TYPE
  }

  getDisplayText(): string {
    return '统计视图'
  }

  getIcon(): string {
    return 'bar-chart-2'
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
    return (
      <ErrorBoundary fallback="统计视图加载失败">
        <MemoriaStats
          blocks={this.plugin.blocks}
          isMobile={isMobile()}
          themes={this.plugin.settings.themes || []}
          onNavigate={(filePath, lineNumber, blockId) => void this.plugin.openFileAtLine(filePath, lineNumber, blockId)}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()

    this.container = container.createDiv({ cls: 'hb-stats-view hb-view-scroll' })
    this.container.style.height = '100%'
    this.container.style.overflow = 'auto'

    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
