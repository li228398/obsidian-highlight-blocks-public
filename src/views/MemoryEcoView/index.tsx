import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { MemoryEcoView } from '../../components/MemoryEcoView'
import { MEMORY_ECO_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'

/**
 * 记忆森林视图类 - 卡片复习
 */
export class MemoryEcoViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  
  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }
  
  getViewType(): string {
    return MEMORY_ECO_VIEW_TYPE
  }
  
  getDisplayText(): string {
    // 与模块菜单 / 视图切换器统一叫「记忆森林」；旧名「卡片复习」只在 tab 标题里出现过
    return '记忆森林'
  }
  
  getIcon(): string {
    return 'tree-pine'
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
      // 父级容器：确保弹性布局高度链完整（兼容 Obsidian 16px view-content padding）
      parent.style.display = 'flex'
      parent.style.flexDirection = 'column'
      parent.style.height = '100%'
      parent.style.overflow = 'hidden'
      this.container = parent.createDiv({ cls: 'memory-eco-view-container hb-view-scroll' })
      this.container.style.height = '100%'
    }
    
    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }
    
    if (this.root) {
      this.root.render(withShell(this.plugin,
        <ErrorBoundary fallback="记忆森林视图加载失败">
          <MemoryEcoView
            app={this.plugin.app}
            plugin={this.plugin}
            blocks={this.plugin.blocks}
            onNavigate={(filePath: string, lineNumber?: number, blockId?: string) => {
              this.plugin.openFileAtLine(filePath, lineNumber, blockId)
            }}
          />
        </ErrorBoundary>
      ))
    }
  }

  private async showEditModal(block: any) {
    await (this.plugin as any).showEditModal(block)
  }
}
