import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { MineView } from './MineView'
import { MINE_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'

export class MineViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return MINE_VIEW_TYPE
  }

  getDisplayText(): string {
    return '矿脉'
  }

  getIcon(): string {
    return 'pickaxe'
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
      <ErrorBoundary fallback="矿脉视图加载出错">
        <MineView
          app={this.app}
          plugin={this.plugin}
          onClose={() => this.leaf.detach()}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()
    this.container = container.createDiv({ cls: 'hb-mine-view-root hb-view-scroll' })
    this.container.style.height = '100%'
    this.container.style.overflow = 'hidden'
    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
