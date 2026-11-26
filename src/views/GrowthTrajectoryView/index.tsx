import { ItemView, WorkspaceLeaf } from 'obsidian'
import React from 'react'
import { withShell } from '../../components/ShellHeader'
import * as ReactDOM from 'react-dom/client'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { GROWTH_TRAJECTORY_VIEW_TYPE, IHighlightBlocksPlugin } from '../index'
import { GrowthTrajectoryRoot } from './GrowthTrajectoryRoot'

/**
 * 「时光档案」主视图壳：把高亮库的积累轨迹（采集时间线 + 互动日志）
 * 渲染进一个独立标签页。数据在 GrowthTrajectoryRoot 内异步加载，
 * 且随 blocks 变化由 updateViews → refresh 实时刷新。
 */
export class GrowthTrajectoryViewWrapper extends ItemView {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private container: HTMLElement | null = null
  // P0-1 修复：每次 refresh 自增，作为 GrowthTrajectoryRoot 重载互动日志的触发令牌
  private refreshToken = 0

  constructor(leaf: WorkspaceLeaf, private plugin: IHighlightBlocksPlugin) {
    super(leaf)
  }

  getViewType(): string {
    return GROWTH_TRAJECTORY_VIEW_TYPE
  }

  getDisplayText(): string {
    return '时光档案'
  }

  getIcon(): string {
    return 'trending-up'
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
      this.refreshToken++
      this.root.render(withShell(this.plugin, this.renderComponent()))
    }
  }

  private renderComponent() {
    return (
      <ErrorBoundary fallback="时光档案视图加载失败">
        <GrowthTrajectoryRoot
          plugin={this.plugin}
          refreshToken={this.refreshToken}
          pendingSection={(this.plugin as any).pendingGrowthSection}
        />
      </ErrorBoundary>
    )
  }

  private render() {
    const container = this.containerEl.children[1]
    container.empty()

    this.container = container.createDiv({ cls: 'hb-view-scroll' })
    this.container.style.height = '100%'
    // 让外层成为 flex 列：ShellHeader 固定高度、主体用 flex 吃掉剩余空间，
    // 否则「ShellHeader(约 44px) + root(100%)」必然超出 100%，外层多出一条滚动条，
    // 和 tab-body 的内层滚动叠成双层滚动。
    this.container.style.display = 'flex'
    this.container.style.flexDirection = 'column'

    const root = ReactDOM.createRoot(this.container)
    this.root = root
    root.render(withShell(this.plugin, this.renderComponent()))
  }
}
