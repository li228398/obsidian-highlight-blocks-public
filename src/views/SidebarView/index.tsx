import { App, EventRef, ItemView, Notice, WorkspaceLeaf, TFile, normalizePath, Platform } from 'obsidian'
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock } from '../types'
import { saveBlocksShardsOnly } from '../../core/storage'
import { BlockService } from '../../services/BlockService'
import { ThemeSidebarView } from './ThemeSidebarView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'
import { swallow } from '../../utils/swallow'

// 侧边栏视图句柄接口
interface SidebarViewHandle {
  scrollToBlock: (blockId: string) => void
}

export class SidebarViewWrapper extends ItemView {
  private container: HTMLElement | null = null
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private currentFilePath: string | null = null
  private viewRef: React.RefObject<SidebarViewHandle> = React.createRef()
  private leafChangeEvent: EventRef | null = null
  private blockService: BlockService | null = null
  
  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
    // 绑定回调为稳定引用：ThemeSidebarView 内部 memo 卡片在 refresh() 时若收到新建闭包会失效重渲染。
    this.handleCopy = this.handleCopy.bind(this)
    this.handleToggleFavorite = this.handleToggleFavorite.bind(this)
    this.handleToggleStar = this.handleToggleStar.bind(this)
    this.showEditModal = this.showEditModal.bind(this)
    this.handleNavigate = this.handleNavigate.bind(this)
    this.handleOpenMemoryForest = this.handleOpenMemoryForest.bind(this)
  }

  private handleNavigate(filePath: string, lineNumber?: number, blockId?: string) {
    this.plugin.openFileAtLine(filePath, lineNumber, blockId)
  }

  private handleOpenMemoryForest() {
    (this.plugin as any).activateMemoryEcoView()
  }

  private getService(): BlockService {
    if (!this.blockService) {
      const plugin = this.plugin
      this.blockService = new BlockService({
        app: this.app,
        blocks: plugin.blocks,
        onBlocksChanged: (blocks: HighlightBlock[]) => { plugin.blocks = blocks },
        onSaveData: async () => { await saveBlocksShardsOnly(plugin.blocks) },
        getAllTags: () => plugin.getAllTags(),
        getAllThemes: () => plugin.settings.themes,
        starMaxCount: plugin.settings.starMaxCount,
      } as any)
    }
    return this.blockService
  }

  async handleCopy(blockId: string) {
    await this.getService().copyContent(blockId)
    await this.refresh()
  }

  async handleToggleFavorite(blockId: string) {
    await this.getService().toggleFavorite(blockId)
    await this.refresh()
  }

  async handleToggleStar(blockId: string) {
    await this.getService().toggleStar(blockId)
    await this.refresh()
  }

  async handleEdit(blockId: string) {
    const block = this.plugin.blocks.find(b => b.id === blockId)
    if (block) {
      this.showEditModal(block)
    }
  }

  async showEditModal(block: HighlightBlock) {
    // 复用 plugin.showEditModal (main.tsx 1444)：统一传齐 themes/allTags/tagColors/blocks/onNavigate 等
    // props，修复视图内编辑弹窗标签候选缺失（原 views 此处传 existingTags/existingThemes，EditBlockModal
    // 不识别这两个 prop 名且缺失 allTags/themes/tagColors/blocks/onNavigate → TagQuickAdd 候选空)。
    await (this.plugin as any).showEditModal(block)
  }

  
  getViewType(): string {
    return HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE
  }
  
  getDisplayText(): string {
    return 'Highlight Sidebar'
  }
  
  getIcon(): string {
    return 'highlighter'
  }
  
  async onOpen() {
    const currentFile = this.plugin.app.workspace.getActiveFile()
    this.currentFilePath = currentFile ? normalizePath(currentFile.path) : null
    
    this.render()
    
    if (this.leafChangeEvent) {
      this.plugin.app.workspace.offref(this.leafChangeEvent)
    }
    
    this.leafChangeEvent = this.plugin.app.workspace.on('active-leaf-change', () => {
      const newFile = this.plugin.app.workspace.getActiveFile()
      this.currentFilePath = newFile ? normalizePath(newFile.path) : null
      this.refresh()
    })
  }
  
  async onClose() {
    if (this.leafChangeEvent) {
      this.plugin.app.workspace.offref(this.leafChangeEvent)
      this.leafChangeEvent = null
    }
    
    if (this.root) {
      this.root.unmount()
      this.root = null
    }
    if (this.container) {
      this.container.empty()
      this.container = null
    }
  }
  
  private render() {
    if (!this.container) {
      const container = this.containerEl.children[1]
      container.empty()
      this.container = container.createDiv({ cls: 'hb-highlight-blocks-sidebar' })
      this.container.style.height = '100%'
    }
    
    if (!this.root && this.container) {
      this.root = ReactDOM.createRoot(this.container)
    }
    
    if (this.root) {
      this.root.render(
        React.createElement(
          ErrorBoundary,
          { fallback: '侧边栏视图加载失败' },
          React.createElement(ThemeSidebarView, {
            ref: this.viewRef,
            app: this.plugin.app,
            blocks: this.plugin.blocks,
            currentFilePath: this.currentFilePath,
            onNavigate: this.handleNavigate,
            tagColors: this.plugin.settings.tagColors || {},
            onCopy: this.handleCopy,
            onToggleFavorite: this.handleToggleFavorite,
            onToggleStar: this.handleToggleStar,
            onEdit: this.showEditModal,
            onOpenMemoryForest: this.handleOpenMemoryForest,
            isMobile: isMobile()
          })
        )
      )
    }
  }
  
  async refresh() {
    if (this.root) {
      this.render()
    }
  }
  
  focusBlock(blockId: string) {
    // 侧栏按"当前文件"过滤：若目标块属于另一个文件，先把侧栏切到该文件，否则永远找不到
    const target = this.plugin.blocks.find(b => b.id === blockId)
    let targetPath: string | null = target && target.filePath ? normalizePath(target.filePath) : null
    if (!targetPath) {
      // 内存未命中：文档内块可能尚未被扫描索引。异步按锚点 ^<id> 全库反查其归属文件，
      // 切到对应文件过滤，保证「定位到侧栏」对未索引块同样可用（避免"找不到"）。
      this.resolveFocusFileByAnchor(blockId).then((p) => {
        if (p && p !== this.currentFilePath) {
          this.currentFilePath = p
          this.refresh()
        }
        setTimeout(() => this.viewRef.current?.scrollToBlock(blockId), 160)
      })
    }
    // B1 修复：先在改写 currentFilePath 前记录是否发生跨文件切换（switched 曾恒为 false）
    const switched = !!targetPath && targetPath !== this.currentFilePath
    if (switched) {
      this.currentFilePath = targetPath
      this.refresh()
    }
    // 等 React 重渲染出目标文件列表后再定位（刚切文件时多等一会）
    let waited = 0
    const tryScroll = () => {
      if (this.viewRef.current) {
        this.viewRef.current.scrollToBlock(blockId)
      } else if (waited < 800) {
        waited += 60
        setTimeout(tryScroll, 60)
      }
    }
    setTimeout(tryScroll, switched ? 120 : 40)
  }

  /** 当内存无该块时，按锚点 ^<id> 全库反查其归属文件路径（供「定位到侧栏」兜底） */
  private async resolveFocusFileByAnchor(blockId: string): Promise<string | null> {
    const id = blockId.replace(/^\^/, '')
    // 单行锚点匹配：用多行全局正则直接 test 全文，避免 text.split('\n') 对超大文件
    // 产生百万级数组 + 逐行遍历的开销（大库下明显卡顿）。命中即返回，单遍零分配。
    const anchorRe = new RegExp('(^|\\n)\\s*>?\\s*\\^' + id + '\\s*($|\\n)', 'm')
    for (const f of this.plugin.app.vault.getMarkdownFiles()) {
      try {
        const text = await this.plugin.app.vault.cachedRead(f)
        if (anchorRe.test(text)) return normalizePath(f.path)
      } catch (e) {
        /* 忽略不可读文件 */
        swallow('views/SidebarView/index:silent', e)
      }
    }
    return null
  }
  
  // 供外部判断视图是否就绪（HB-02）：root 在 onOpen/render 时同步创建，
  // 比 React 18 异步挂载的 viewRef.current 更可靠。focusBlock 内部本就有滚动兜底。
  isViewReady(): boolean {
    return !!this.root || !!this.viewRef.current
  }
}
