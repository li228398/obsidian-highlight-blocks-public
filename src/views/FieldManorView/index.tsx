import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { FieldManorView } from './FieldManorView'
import { FIELD_MANOR_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

/**
 * 知识田野视图类
 */
export class FieldManorViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return FIELD_MANOR_VIEW_TYPE
  }

  getDisplayText(): string {
    return '大河田野'
  }

  getIcon(): string {
    return 'wheat'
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
      this.container = parent.createDiv({ cls: 'field-manor-view-container hb-view-scroll' })
      this.container.style.height = '100%'
    }

    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }

    if (this.root) {
      this.root.render(withShell(this.plugin,
        <ErrorBoundary fallback="大河田野视图加载失败">
          <FieldManorView
            app={this.plugin.app}
            plugin={this.plugin}
            blocks={this.plugin.blocks}
            isMobile={isMobile()}
            onNavigate={(filePath: string, lineNumber?: number, blockId?: string) => {
              this.plugin.openFileAtLine(filePath, lineNumber, blockId)
            }}
            onEdit={(block) => {
              // T3.1 就地编辑：复用全插件统一编辑框（main.tsx showEditModal）。
              // 先取最新块：视图里的 props.blocks 可能是几秒前的快照，拿旧的进编辑框会写回旧正文。
              const fresh = this.plugin.blocks.find((b: any) => b.id === block.id) ?? block
              void (this.plugin as any).showEditModal?.(fresh)
            }}
          />
        </ErrorBoundary>
      ))
    }
  }
}
