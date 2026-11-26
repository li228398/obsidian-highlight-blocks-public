import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { LighthouseModal } from '../../components/LighthouseModal'
import { LIGHTHOUSE_SIDEBAR_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'

/**
 * 灯塔检索视图（左侧边栏）：把原灯塔模态改为常驻侧栏，
 * 跳转到笔记后面板不关闭，可边看文件边继续检索（对齐 Obsidian 自带搜索的体验）。
 */
export class LighthouseSidebarViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return LIGHTHOUSE_SIDEBAR_VIEW_TYPE
  }

  getDisplayText(): string {
    return '灯塔检索'
  }

  getIcon(): string {
    return 'search'
  }

  async onOpen() {
    this.render()
    // 回到本面板时按最新 blocks 重渲染：React 会保留组件内部状态（关键词/筛选不丢）
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (leaf === this.leaf) this.render()
      })
    )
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
    if (this.root) this.render()
  }

  private render() {
    if (!this.container) {
      const parent = this.containerEl.children[1] as HTMLElement
      parent.empty()
      parent.style.display = 'flex'
      parent.style.flexDirection = 'column'
      parent.style.height = '100%'
      parent.style.overflow = 'hidden'
      this.container = parent.createDiv({ cls: 'hb-lighthouse-sidebar-root' })
      this.container.style.height = '100%'
      this.container.style.overflowY = 'auto'
      this.container.style.overflowX = 'hidden'
    }

    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }

    if (this.root) {
      this.root.render(
        <ErrorBoundary fallback="灯塔检索面板加载失败">
          <LighthouseModal
            app={this.plugin.app}
            plugin={this.plugin}
            blocks={(this.plugin as any).blocks || []}
            onClose={() => { void this.leaf.detach() }}
            embedded
          />
        </ErrorBoundary>
      )
    }
  }
}
