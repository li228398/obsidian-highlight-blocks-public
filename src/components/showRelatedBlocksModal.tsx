import { App, Modal } from 'obsidian'
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock, PluginSettings } from './types'
import { RelatedBlocksModal } from './RelatedBlocksModal'
import { ErrorBoundary } from './ErrorBoundary'

/** 持有插件引用的最小接口，避免与 main.tsx 循环依赖 */
export interface RelatedBlocksPluginLike {
  blocks: HighlightBlock[]
  settings: PluginSettings
  openFileAtLine: (filePath: string, lineNumber?: number, blockId?: string) => Promise<void>
}

let pluginRef: RelatedBlocksPluginLike | null = null

/** 插件加载时注入自身，供卡片更多菜单统一调用 */
export function setRelatedBlocksPlugin(p: RelatedBlocksPluginLike) {
  pluginRef = p
}

/** 弹出「包含标签的相关高亮块」模态（视图内 / 文档内共用） */
export function showRelatedBlocksModal(app: App, block: HighlightBlock) {
  if (!pluginRef) return
  const blocks = pluginRef.blocks
  const tagColors = pluginRef.settings.tagColors
  const onNavigate = (filePath: string, lineNumber: number, blockId: string) => {
    pluginRef!.openFileAtLine(filePath, lineNumber, blockId)
  }
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    constructor(app: App, private block: HighlightBlock) {
      super(app)
    }
    onOpen() {
      const { contentEl, titleEl } = this
      contentEl.empty()
      titleEl.setText('包含标签的相关高亮块')
      const viewEl = contentEl.createDiv({ cls: 'hb-related-blocks-modal' })
      this.root = ReactDOM.createRoot(viewEl)
      this.root.render(
        <ErrorBoundary fallback="相关块面板加载出错">
          <RelatedBlocksModal
            block={this.block}
            blocks={blocks}
            tagColors={tagColors}
            onNavigate={(filePath, lineNumber, blockId) => {
              onNavigate(filePath, lineNumber, blockId)
              this.close()
            }}
          />
        </ErrorBoundary>
      )
    }
    onClose() {
      this.root?.unmount()
      this.contentEl.empty()
    }
  })(app, block)
  modal.open()
}
