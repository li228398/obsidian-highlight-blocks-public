import React from 'react'

/**
 * 通用折叠容器 —— 首屏 19 块 → 6 块之后，被收纳的区块都挂进这个壳。
 *
 * 两条纪律（都是踩过坑才定的）：
 *  1. **折叠只用 CSS 隐藏，不卸载 children**。区块里有各自的 useState / useEffect，
 *     一卸载就可能丢"均衡排程预览"这类临时状态；而且搜索与锚点跳转会找不到元素。
 *  2. **标题 key 由调用方以 `id` 单一传入**，内外不再各写一份字符串 ——
 *     2026-10-16 修过一个真 bug：瞭望台某区块的读取 key 与点击 key 写成两个不同字符串，
 *     导致该区块折叠**实际失效**。同类漂移从这里起被结构性消灭。
 */
interface Props {
  /** 唯一标识，同时作为 aria-controls 与折叠状态的锚 */
  id: string
  /** 标题文字（图标请放进 title 里，别再单独传） */
  title: string
  /** 标题右侧的计数/摘要 */
  count?: React.ReactNode
  /** 默认是否收起（默认收起） */
  defaultCollapsed?: boolean
  /**
   * 外部打开信号：传一个递增的数字即可展开。
   * 用于「今天页」的「去采摘 ›」之类的跨区块跳转。
   */
  openSignal?: number
  children: React.ReactNode
}

export const CollapsibleGroup: React.FC<Props> = ({
  id, title, count, defaultCollapsed = true, openSignal = 0, children,
}) => {
  const [collapsed, setCollapsed] = React.useState(defaultCollapsed)

  React.useEffect(() => {
    if (openSignal > 0) setCollapsed(false)
  }, [openSignal])

  return (
    <div className={`hb-memory-group${collapsed ? ' hb-memory-group-collapsed' : ''}`} id={`hb-group-${id}`}>
      <div
        className="hb-memory-group-head"
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        aria-controls={`hb-group-body-${id}`}
        onClick={() => setCollapsed(!collapsed)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCollapsed(!collapsed) }
        }}
      >
        <span className="hb-collapsible-chevron">{collapsed ? '▸' : '▾'}</span>
        <span className="hb-memory-group-title">{title}</span>
        {count !== undefined && <span className="hb-memory-group-count">{count}</span>}
      </div>
      {/* 见文件头纪律 ①：隐藏而非卸载 */}
      <div
        id={`hb-group-body-${id}`}
        className="hb-memory-group-body"
        style={collapsed ? { display: 'none' } : undefined}
      >
        {children}
      </div>
    </div>
  )
}
