/**
 * 视图模块聚合入口
 * - 共享定义：视图类型常量、插件接口、移动端检测
 * - 各 Obsidian ItemView 壳类拆分在同级文件，这里统一 re-export
 */

import { Platform } from 'obsidian'

// 插件接口已上移至 types.ts（避免 components 反向依赖 views），这里 re-export 保持旧引用兼容
export type { IHighlightBlocksPlugin } from '../types'

// 各视图壳类
export { HighlightBlocksView } from './HighlightBlocksView'
export { SidebarViewWrapper } from './SidebarView'
export { MemoryEcoViewWrapper } from './MemoryEcoView'
export { FieldManorViewWrapper } from './FieldManorView'
export { WritingDeskViewWrapper } from './WritingDeskView'
export { MemoriaViewWrapper } from './MemoriaView'
export { FlomoViewWrapper } from './FlomoView'
export { ReferenceManagerViewWrapper } from './ReferenceManagerView'
export { BrowseViewWrapper } from './BrowseView'
export { HealthCenterViewWrapper } from './HealthCenterView'
export { StatsViewWrapper } from './StatsView'
export { StarMapViewWrapper } from './StarMapView'
export { MineViewWrapper } from './MineView'
export { GrowthTrajectoryViewWrapper } from './GrowthTrajectoryView'
export { LighthouseSidebarViewWrapper } from './LighthouseSidebarView'
export { FriendViewWrapper } from './FriendView'
export { RecycleBinViewWrapper } from './RecycleBinView'

// 视图类型常量
export const HIGHLIGHT_BLOCKS_VIEW_TYPE = 'highlight-blocks-view'
export const HIGHLIGHT_BLOCKS_SIDEBAR_VIEW_TYPE = 'highlight-blocks-sidebar-view'
export const MEMORY_ECO_VIEW_TYPE = 'memory-eco-view'
export const FIELD_MANOR_VIEW_TYPE = 'field-manor-view'
export const WRITING_DESK_VIEW_TYPE = 'writing-desk-view'
export const MEMORIA_VIEW_TYPE = 'memoria-view'
export const FLOMO_VIEW_TYPE = 'flomo-view'
export const REFERENCE_MANAGER_VIEW_TYPE = 'reference-manager-view'
export const BROWSE_VIEW_TYPE = 'browse-view'
export const HEALTH_CENTER_VIEW_TYPE = 'health-center-view'
export const STATS_VIEW_TYPE = 'stats-view'
export const STAR_MAP_VIEW_TYPE = 'star-map-view'
export const MINE_VIEW_TYPE = 'mine-view'
export const GROWTH_TRAJECTORY_VIEW_TYPE = 'growth-trajectory-view'
export const LIGHTHOUSE_SIDEBAR_VIEW_TYPE = 'lighthouse-sidebar-view'
export const FRIEND_VIEW_TYPE = 'friend-view'
export const RECYCLE_BIN_VIEW_TYPE = 'recycle-bin-view'

/**
 * 运行时视图目录：由 main.tsx 的 `regView()` 包装函数在 registerView 时自动填充。
 *
 * 【为什么不让各视图清单手写】
 * 手写清单（如 viewSwitcher 的 TAB_VIEWS）一旦与 registerView 不同步就会「新增的视图在导航里找不到 /
 * 已删除的视图仍显示成死链」。改为注册即登记后：新增视图自动出现、删除自动消失，**永不过时**。
 * 注意：这里保存的是**已注册的视图类型**；展示用的名称/图标/描述等元数据仍由 viewSwitcher.TAB_VIEWS
 * 提供（查不到就回退用类型名，不会漏项）。
 */
export const VIEW_CATALOG: string[] = []
export function registerViewType(type: string): void {
  if (!type) return
  if (!VIEW_CATALOG.includes(type)) VIEW_CATALOG.push(type)
}

// 移动端检测
export function isMobile(): boolean {
  return Platform.isMobile
}
