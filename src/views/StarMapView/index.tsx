import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { StarMapCanvas } from './StarMapCanvas'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { STAR_MAP_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class StarMapViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return STAR_MAP_VIEW_TYPE
  }

  getDisplayText(): string {
    return '星图'
  }

  getIcon(): string {
    return 'sparkles'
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
    if (this.root) this.root.render(withShell(this.plugin, this.renderComponent()))
  }

  private renderComponent() {
    return (
      <ErrorBoundary fallback="星图视图加载失败">
        <StarMapCanvas
          app={this.app}
          plugin={this.plugin}
          blocks={this.plugin.blocks}
          isMobile={isMobile()}
          onClose={() => this.leaf.detach()}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()
    this.container = container.createDiv({ cls: 'hb-starmap-view hb-view-scroll' })
    this.container.style.height = '100%'
    this.container.style.overflow = 'hidden'
    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
