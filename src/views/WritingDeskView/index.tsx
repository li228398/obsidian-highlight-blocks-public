import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { WritingDeskView } from './WritingDeskView'
import { WRITING_DESK_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

/**
 * 写作台视图（左侧边栏）：写作辅助与管理
 */
export class WritingDeskViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return WRITING_DESK_VIEW_TYPE
  }

  getDisplayText(): string {
    return '写作台'
  }

  getIcon(): string {
    return 'pen-line'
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
      this.container = parent.createDiv({ cls: 'writing-desk-wrapper hb-view-scroll' })
      this.container.style.height = '100%'
    }

    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }

    if (this.root) {
      this.root.render(withShell(this.plugin,
        <ErrorBoundary fallback="写作台视图加载失败">
          <WritingDeskView
            app={this.plugin.app}
            plugin={this.plugin}
            isMobile={isMobile()}
            onNavigate={(filePath: string, lineNumber?: number, blockId?: string) => {
              this.plugin.openFileAtLine(filePath, lineNumber, blockId)
            }}
          />
        </ErrorBoundary>
      ))
    }
  }
}
