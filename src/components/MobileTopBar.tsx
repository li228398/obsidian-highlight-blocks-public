import React from 'react'

interface Props {
  title?: string
  showMenu?: boolean
  showBack?: boolean
  rightAction?: React.ReactNode
  onMenuClick?: () => void
  onBackClick?: () => void
  /** 移动端单行模式：把搜索框内联到顶栏并占满剩余空间；提供时隐藏标题 */
  inlineSearch?: React.ReactNode
  /** 内联搜索模式下右侧操作（如齿轮按钮）；不提供则回退 rightAction */
  actionSlot?: React.ReactNode
}

/** 移动端顶部导航栏：菜单按钮 / 返回按钮 + 标题 + 右侧操作；
 *  当提供 inlineSearch 时切换为单行模式：[菜单/返回][搜索框(占满)][actionSlot] */
export const MobileTopBar: React.FC<Props> = ({
  title,
  showMenu = false,
  showBack = false,
  rightAction,
  onMenuClick,
  onBackClick,
  inlineSearch,
  actionSlot
}) => {
  const hasSearch = inlineSearch !== undefined && inlineSearch !== null
  return (
    <div className="hb-mobile-topbar">
      {showBack && (
        <button className="hb-mobile-topbar-btn" onClick={onBackClick} aria-label="返回">
          ←
        </button>
      )}
      {showMenu && (
        <button className="hb-mobile-topbar-btn" onClick={onMenuClick} aria-label="菜单">
          ☰
        </button>
      )}
      {hasSearch ? (
        <div className="hb-mobile-topbar-search">{inlineSearch}</div>
      ) : (
        <span className="hb-mobile-topbar-title">{title}</span>
      )}
      {hasSearch ? (
        actionSlot ? (
          /* 2026-10-14：actionSlot 容器原来复用单按钮的 .hb-mobile-topbar-action（44px 固定宽），
             Flomo 往里放了 3 个按钮 → 132px 挤在 44px 里，必然溢出重叠
             （用户两次反馈"时间流按钮和筛选挤在一起"）。改用自适应宽度的
             .hb-mobile-topbar-actions（见 styles.css）。 */
          <div className="hb-mobile-topbar-actions">{actionSlot}</div>
        ) : rightAction ? (
          <div className="hb-mobile-topbar-action">{rightAction}</div>
        ) : (
          <div style={{ width: 44, flexShrink: 0 }} />
        )
      ) : rightAction ? (
        <div className="hb-mobile-topbar-action">{rightAction}</div>
      ) : (
        <div style={{ width: 44, flexShrink: 0 }} />
      )}
    </div>
  )
}
