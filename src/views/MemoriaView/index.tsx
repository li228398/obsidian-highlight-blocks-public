import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { MemoriaView } from './MemoriaView'
import { MEMORIA_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'

export class MemoriaViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return MEMORIA_VIEW_TYPE
  }

  getDisplayText(): string {
    return '闪念灵感'
  }

  getIcon(): string {
    return 'lightbulb'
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
      this.render()
    }
  }

  private render() {
    if (!this.container) {
      const parent = this.containerEl.children[1] as HTMLElement
      parent.empty()
      parent.style.display = 'flex'
      parent.style.flexDirection = 'column'
      parent.style.height = '100%'
      parent.style.overflow = 'hidden'
      parent.style.padding = '0'
      this.container = parent.createDiv({ cls: 'memoria-view-container hb-view-scroll' })
      this.container.style.height = '100%'
    }

    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }

    if (this.root) {
      this.root.render(withShell(this.plugin,
        <ErrorBoundary fallback="闪念灵感视图加载失败">
          <MemoriaView
            app={this.plugin.app}
            plugin={this.plugin}
          />
        </ErrorBoundary>
      ))
    }
  }
}
