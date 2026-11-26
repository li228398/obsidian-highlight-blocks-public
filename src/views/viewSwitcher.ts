import { App, Menu, Notice } from 'obsidian'
import {
  IHighlightBlocksPlugin,
  HIGHLIGHT_BLOCKS_VIEW_TYPE,
  BROWSE_VIEW_TYPE,
  FLOMO_VIEW_TYPE,
  MEMORIA_VIEW_TYPE,
  REFERENCE_MANAGER_VIEW_TYPE,
  STATS_VIEW_TYPE,
  HEALTH_CENTER_VIEW_TYPE,
  MEMORY_ECO_VIEW_TYPE,
  FIELD_MANOR_VIEW_TYPE,
  STAR_MAP_VIEW_TYPE,
  MINE_VIEW_TYPE,
  GROWTH_TRAJECTORY_VIEW_TYPE,
  FRIEND_VIEW_TYPE,
  RECYCLE_BIN_VIEW_TYPE,
} from './index'

/**
 * 主视图快速切换器。
 *
 * 只收录「占据新标签页」的主视图（均经 activateViewByType → workspace.getLeaf('tab') 打开）。
 * 刻意排除侧栏视图：写作台（getLeftLeaf，左侧栏）、侧边栏视图（getRightLeaf，右侧栏），
 * 它们不占据新标签页，混在切换列表里会让「切标签」语义含糊。
 */
interface TabViewItem {
  /** 视图类型常量，用于标记「当前所在视图」 */
  type: string
  /** 菜单显示名 */
  name: string
  /** Lucide 图标名 */
  icon: string
  /** 原生 tooltip 描述 */
  desc: string
  /** 插件上的激活方法名 */
  method: string
}

/** 主视图清单（顺序即菜单顺序） */
export const TAB_VIEWS: TabViewItem[] = [
  { type: HIGHLIGHT_BLOCKS_VIEW_TYPE, name: '今日工作台', icon: 'highlighter', desc: '今天该做什么 / 全部模块入口', method: 'activateView' },
  { type: BROWSE_VIEW_TYPE, name: '浏览', icon: 'folder-open', desc: '全部高亮块列表', method: 'activateBrowseView' },
  { type: FLOMO_VIEW_TYPE, name: 'Flomo 回顾', icon: 'pen-line', desc: '只读回顾 / 漫游', method: 'activateFlomoView' },
  { type: MEMORIA_VIEW_TYPE, name: '闪念灵感', icon: 'lightbulb', desc: '创作入口（写闪念年记）', method: 'activateMemoriaView' },
  { type: REFERENCE_MANAGER_VIEW_TYPE, name: '引用管理', icon: 'link', desc: '引用关系 / 失效修复', method: 'activateReferenceManagerView' },
  { type: STATS_VIEW_TYPE, name: '统计报告', icon: 'bar-chart', desc: '数量 / 主题 / 标签', method: 'activateStatsView' },
  { type: HEALTH_CENTER_VIEW_TYPE, name: '小镇居民', icon: 'home', desc: '健康巡检 / 体检', method: 'activateHealthCenterView' },
  { type: MEMORY_ECO_VIEW_TYPE, name: '复习', icon: 'tree-pine', desc: 'FSRS 复习卡片', method: 'activateMemoryEcoView' },
  { type: FIELD_MANOR_VIEW_TYPE, name: '大河田野', icon: 'wheat', desc: '游戏化创造', method: 'activateFieldManorView' },
  { type: STAR_MAP_VIEW_TYPE, name: '星图', icon: 'sparkles', desc: '主题标签关系图谱', method: 'activateStarMapView' },
  { type: MINE_VIEW_TYPE, name: '矿脉', icon: 'pickaxe', desc: '库里值得摘的段落（只推荐）', method: 'activateMineView' },
  { type: FRIEND_VIEW_TYPE, name: '笔记管家', icon: 'message-circle', desc: '聊天解闷 / 答疑 / 不知道干什么时找它', method: 'activateFriendView' },
  { type: GROWTH_TRAJECTORY_VIEW_TYPE, name: '时光档案', icon: 'trending-up', desc: '高亮库积累与你的使用节奏', method: 'activateGrowthTrajectoryView' },
  { type: RECYCLE_BIN_VIEW_TYPE, name: '回收站', icon: 'trash-2', desc: '容量预算 / 找回删掉的块 / 精简规模', method: 'activateRecycleBinView' },
]

/**
 * 弹出「主视图快速切换」菜单。当前所在视图会打勾标记；
 * 已打开的视图只是聚焦（revealLeaf），不会重复开新标签。
 *
 * @param evt 鼠标事件（ribbon 点击）或坐标；命令调用可不传，自动定位到当前视图附近。
 */
export function showViewSwitcher(plugin: IHighlightBlocksPlugin, evt?: MouseEvent | { x: number; y: number }): void {
  const app: App = (plugin as any).app
  const p = plugin as any
  const menu = new Menu()

  // 当前激活视图类型（用于打勾）。getActiveLeaf 在无布局时可能为 null，故全程可选链。
  // 注：getActiveLeaf 已从 Obsidian 官方类型定义中移除（运行时仍在），这里按鸭子类型取，避免升级类型即报错。
  const ws: any = app.workspace
  const activeType = ws?.getActiveLeaf?.()?.view?.getViewType?.() || ''

  for (const v of TAB_VIEWS) {
    menu.addItem((item) => {
      item.setTitle(v.name).setIcon(v.icon)
      if (activeType === v.type) item.setChecked(true)
      // 描述走原生 tooltip（MenuItem 无副标题能力，直接拼进标题会让菜单过宽）
      const dom = (item as any).dom as HTMLElement | undefined
      if (dom && typeof dom.setAttribute === 'function') dom.setAttribute('title', v.desc)
      item.onClick(() => {
        const fn = p[v.method]
        if (typeof fn !== 'function') {
          new Notice(`无法打开「${v.name}」：插件缺少激活方法 ${v.method}`)
          return
        }
        void Promise.resolve(fn.call(p)).catch((e: any) => {
          new Notice(`打开「${v.name}」失败: ${e?.message || e}`)
        })
      })
    })
  }

  // ⚠️ 延迟到下一个宏任务再弹出：从 ribbon 的 click 回调里**同步** showAtMouseEvent 时，
  //    菜单的「点击外部关闭」监听器会在同一次点击仍在冒泡时被注册并随即触发 →
  //    菜单刚弹出就被这一次点击关掉，表现正是「第一次点了没反应、第二次才出来」
  //    （2026-10-10 用户反馈：功能菜单老要点两次）。
  window.setTimeout(() => {
    if (evt && typeof (evt as MouseEvent).clientX === 'number') {
      menu.showAtMouseEvent(evt as MouseEvent)
      return
    }
    if (evt) {
      menu.showAtPosition(evt as { x: number; y: number })
      return
    }
    // 命令调用没有鼠标事件：定位到当前激活视图左上角内侧，取不到则退回窗口顶部居中
    const containerEl = (ws?.getActiveLeaf?.()?.view as any)?.containerEl as HTMLElement | undefined
    if (containerEl && typeof containerEl.getBoundingClientRect === 'function') {
      const r = containerEl.getBoundingClientRect()
      menu.showAtPosition({ x: r.left + 24, y: r.top + 24 })
    } else {
      menu.showAtPosition({ x: Math.max(80, window.innerWidth / 2 - 120), y: 120 })
    }
  }, 0)
}
