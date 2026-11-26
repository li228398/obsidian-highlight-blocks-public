import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { HealthReportView } from './HealthReportView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { HEALTH_CENTER_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class HealthCenterViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return HEALTH_CENTER_VIEW_TYPE
  }

  getDisplayText(): string {
    return '小镇居民'
  }

  getIcon(): string {
    return 'users'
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
      <ErrorBoundary fallback="小镇居民视图加载失败">
        <HealthReportView
          app={this.app}
          plugin={this.plugin}
          blocks={this.plugin.blocks}
          isMobile={isMobile()}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()

    this.container = container.createDiv({ cls: 'hb-health-center-view hb-view-scroll' })
    this.container.style.height = '100%'
    this.container.style.overflow = 'auto'

    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
