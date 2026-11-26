import { App, ItemView, Notice, WorkspaceLeaf, TFile, normalizePath, Platform } from 'obsidian'
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock } from '../types'
import { saveAllBlocksToCache } from '../../core/storage'
import { BlockService } from '../../services/BlockService'
import { HighlightsView, HighlightsViewRef } from './HighlightsView'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { HIGHLIGHT_BLOCKS_VIEW_TYPE, IHighlightBlocksPlugin, isMobile } from '../index'

export class HighlightBlocksView extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null
  private viewRef: React.RefObject<HighlightsViewRef> = React.createRef()
  private blockService: BlockService | null = null
  
  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
    // 绑定回调为稳定引用：HighlightsView 内部 HighlightBlockCard 是 memo，
    // 每次 refresh() 若传新建闭包会穿透到上千卡片重渲染。绑定后引用恒定 → memo 生效。
    this.handleCopy = this.handleCopy.bind(this)
    this.handleNavigate = this.handleNavigate.bind(this)
    this.handleToggleFavorite = this.handleToggleFavorite.bind(this)
    this.showEditModal = this.showEditModal.bind(this)
    this.handleRate = this.handleRate.bind(this)
  }

  private getService(): BlockService {
    if (!this.blockService) {
      const plugin = this.plugin
      this.blockService = new BlockService({
        app: this.app,
        blocks: plugin.blocks,
        onBlocksChanged: (blocks: any) => { plugin.blocks = blocks },
        onSaveData: async () => { await saveAllBlocksToCache(plugin.blocks) },
        getAllTags: () => plugin.getAllTags(),
        getAllThemes: () => plugin.settings.themes,
        starMaxCount: plugin.settings.starMaxCount,
      } as any)
    }
    return this.blockService
  }
  
  getViewType(): string {
    return HIGHLIGHT_BLOCKS_VIEW_TYPE
  }
  
  getDisplayText(): string {
    return '今日工作台'
  }
  
  getIcon(): string {
    return 'highlighter'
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
      this.root.render(
        <ErrorBoundary fallback="今日工作台加载失败">
          <HighlightsView 
            app={this.app}
            plugin={this.plugin}
            ref={this.viewRef}
            blocks={this.plugin.blocks}
            tagColors={this.plugin.settings.tagColors}
            themes={this.plugin.settings.themes}
            cardStyle={this.plugin.settings.cardStyle}
            onCreateTheme={(name: string, color: string, templateId?: number) => this.plugin.createTheme(name, color, templateId)}
            onUpdateThemeColor={(name, color) => void this.plugin.updateThemeColor(name, color)}
            onUpdateThemeSkin={(name, scope, skinId) => void this.plugin.updateThemeSkin(name, scope, skinId)}
            onUpdateGlobalSkin={(scope, skinId) => void this.plugin.updateGlobalSkin(scope, skinId)}
            onRenameTheme={(oldName, newName) => this.plugin.renameTheme(oldName, newName)}
            onDeleteTheme={(name) => this.plugin.deleteTheme(name)}
            onOpenModule={this.openModule}
            isMobile={isMobile()}
          />
        </ErrorBoundary>
      )
    }
  }
  
  private render() {
    const container = this.containerEl.children[1]
    container.empty()
    
    this.container = container.createDiv({ cls: 'hb-highlight-blocks-view hb-view-scroll' })
    this.container.style.height = '100%'
    
    const root = ReactDOM.createRoot(this.container)
    this.root = root

    root.render(
      <ErrorBoundary fallback="今日工作台加载失败">
        <HighlightsView 
          app={this.app}
          plugin={this.plugin}
          ref={this.viewRef}
          blocks={this.plugin.blocks}
          tagColors={this.plugin.settings.tagColors}
          themes={this.plugin.settings.themes}
          cardStyle={this.plugin.settings.cardStyle}
          onCreateTheme={(name: string, color: string, templateId?: number) => this.plugin.createTheme(name, color, templateId)}
          onUpdateThemeColor={(name, color) => void this.plugin.updateThemeColor(name, color)}
          onUpdateThemeSkin={(name, scope, skinId) => void this.plugin.updateThemeSkin(name, scope, skinId)}
          onUpdateGlobalSkin={(scope, skinId) => void this.plugin.updateGlobalSkin(scope, skinId)}
          onRenameTheme={(oldName, newName) => this.plugin.renameTheme(oldName, newName)}
          onDeleteTheme={(name) => this.plugin.deleteTheme(name)}
          onOpenModule={this.openModule}
          isMobile={isMobile()}
        />
      </ErrorBoundary>
    )
  }
  
  // 阶段 1：导航壳模块激活 → 对应独立视图
  private openModule = (m: string) => {
    const p = this.plugin as any
    switch (m) {
      case 'browse': p.activateBrowseView?.(); break
      case 'flomo': p.activateFlomoView?.(); break
      case 'referenceManager': p.activateReferenceManagerView?.(); break
      case 'report': p.activateStatsView?.(); break
      case 'health': p.activateHealthCenterView?.(); break
      case 'cardReview': p.activateMemoryEcoView?.(); break
      case 'fieldManor': p.activateFieldManorView?.(); break
    }
  }

  focusBlock(blockId: string) {
    if (this.viewRef.current) {
      this.viewRef.current.focusBlock(blockId)
    }
  }

  // F3：切到 Flomo 模式（供每日回顾推送 / 命令跳转）
  openFlomoMode() {
    if (this.viewRef.current) {
      this.viewRef.current.openFlomoMode()
    }
  }

  // 跳转到引用视图并定位到指定高亮块（供文档菜单「在引用视图查看」）
  focusBlockInReference(blockId: string) {
    if (this.viewRef.current) {
      this.viewRef.current.focusBlockInReference(blockId)
    }
  }
  
  async handleCopy(blockId: string) {
    await this.getService().copyContent(blockId)
    await this.refresh()
  }
  
  async handleNavigate(filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string) {
    // 统一委托到插件的 openFileAtLine，它内部有三条智能路径：
    // 1) refToBlockId → 实时解析引用链接行号（编辑后不偏移）
    // 2) blockId → 锚点校验后精确跳转（或回退行号）
    // 3) 无 blockId → 纯按行号打开
    // 修复：原先 handleNavigate 忽略 lineNumber 且 refToBlockId 被 HighlightsView 类型截断，导致引用定位全部失效
    // 记录真实访问历史：导航到块即视为「访问」，写入 lastAccessedAt，供 flomo 动态流按近期访问衰减排序
    if (blockId) {
      void this.getService().updateMeta(blockId, { lastAccessedAt: Date.now() })
    }
    await this.plugin.openFileAtLine(filePath, lineNumber, blockId, refToBlockId)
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

  async handleRate(blockId: string, rating: number) {
    await this.getService().setRating(blockId, rating)
    await this.refresh()
    new Notice(`评分已更新: ${rating === 3 ? '⭐⭐⭐' : rating === 2 ? '⭐⭐' : '⭐'}`)
  }

  async showEditModal(block: HighlightBlock) {
    // 复用 plugin.showEditModal (main.tsx 1444)：统一传齐 themes/allTags/tagColors/blocks/onNavigate 等
    // props，修复视图内编辑弹窗标签候选缺失（原 views 此处传 existingTags/existingThemes，EditBlockModal
    // 不识别这两个 prop 名且缺失 allTags/themes/tagColors/blocks/onNavigate → TagQuickAdd 候选空)。
    // 此外从内存索引按 id 重新取一次块，保证拿到的是 this.blocks 里的最新版（避免 React 闭包或
    // 异步延迟捕获了陈旧的 block 引用导致 tags/note/title 等字段不全/为空），找不到才退回原 block。
    const fresh = this.plugin.blocks.find(b => b.id === block.id) || block
    await (this.plugin as any).showEditModal(fresh)
  }
}
