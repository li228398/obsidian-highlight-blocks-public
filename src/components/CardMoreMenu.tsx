import { Menu } from 'obsidian'

/**
 * 卡片「更多操作」统一菜单（S0 地基件）
 *
 * 背景：2026-10-27 人工验收里「按钮太多、移动端要收敛」重复出现 8 次，
 * 但全仓没有可复用的菜单组件，11 处各自 `new Menu()` 手搓，行为与排序各不相同。
 * 这里只做「把 items 弹成菜单」这一件事，收纳哪些操作由各视图决定。
 *
 * 两个平台坑（都在本仓库踩过）：
 * 1. **同一 click tick 里同步弹出会被立刻关掉** —— 所以统一延后一帧。
 * 2. **移动端贴着按钮弹**比贴着手指弹更稳：滚动后 clientY 可能已经不在按钮上。
 */
export interface CardMenuItem {
  /** 菜单文案（可带 emoji，与现有菜单风格一致） */
  title: string
  /** Obsidian 图标名，如 'pencil' / 'trash' */
  icon?: string
  /** 点击回调；抛错由调用方负责，这里只吞掉未捕获的 Promise 拒绝 */
  onClick: () => void | Promise<void>
  /** 置灰跳过（而不是弹一条点了没反应的项） */
  disabled?: boolean
  /** 在这一项之前加分隔线（连续的 separatorBefore 只加一条） */
  separatorBefore?: boolean
}

export interface OpenCardMenuOptions {
  /** 触发事件（鼠标右键 / 点按位置） */
  evt?: { clientX: number; clientY: number } | null
  /** 触发按钮；给了就贴着它的下沿弹，移动端更稳 */
  anchorEl?: HTMLElement | null
}

/** 把一组操作弹成 Obsidian 菜单。空列表 / 全 disabled 时不弹空壳。 */
export function openCardMenu(items: CardMenuItem[], options: OpenCardMenuOptions = {}): void {
  const visible = items.filter((item) => !item.disabled)
  if (visible.length === 0) return

  const build = () => {
    const menu = new Menu()
    let lastWasSeparator = true
    for (const item of visible) {
      if (item.separatorBefore && !lastWasSeparator) {
        menu.addSeparator()
        lastWasSeparator = true
      }
      menu.addItem((menuItem) => {
        if (item.icon) menuItem.setIcon(item.icon)
        menuItem.setTitle(item.title)
        menuItem.onClick(() => {
          const result = item.onClick()
          if (result && typeof (result as Promise<void>).catch === 'function') {
            void (result as Promise<void>).catch((err) => console.error('[highlight-blocks] 菜单项执行失败:', item.title, err))
          }
        })
      })
      lastWasSeparator = false
    }

    const rect = options.anchorEl?.getBoundingClientRect()
    if (rect) {
      menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 })
    } else {
      menu.showAtPosition({ x: options.evt?.clientX ?? 0, y: options.evt?.clientY ?? 0 })
    }
  }

  // 延后一帧：同 tick 同步弹出会被 Obsidian 立刻关掉
  window.requestAnimationFrame(build)
}
