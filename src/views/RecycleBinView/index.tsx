import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { RecycleBinView } from './RecycleBinView'
import { RECYCLE_BIN_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'

export class RecycleBinViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return RECYCLE_BIN_VIEW_TYPE
  }

  getDisplayText(): string {
    return '回收站'
  }

  getIcon(): string {
    return 'trash-2'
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
      <ErrorBoundary fallback="回收站加载出错">
        <RecycleBinView app={this.app} plugin={this.plugin} onClose={() => this.leaf.detach()} />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()
    this.container = container.createDiv({ cls: 'hb-recycle-view-root hb-view-scroll' })
    this.container.style.height = '100%'
    this.container.style.overflow = 'hidden'
    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
