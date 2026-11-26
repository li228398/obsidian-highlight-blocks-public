/**
 * 单行折叠 chip 行。
 *
 * 场景：标签 / 筛选项很多，但容器很窄（侧栏、写作台素材库）——
 * 默认只占**一行**（放不下的裁掉），右侧给一个「展开 / 收起」按钮，
 * 展开后换行显示全部，从而在不动用时不占用多行竖向空间。
 *
 * 实现要点：
 *  - 折叠态给内容一个 `width:max-content` 的 flex 容器，保证所有 chip 排在**同一行**
 *    且不被 flex-shrink 压扁；外层再 `overflow:hidden` 裁切。
 *  - 用 `scrollWidth > clientWidth` 判断是否真的溢出：不溢出就不显示按钮（默认隐藏但占位，避免来回跳动）。
 *  - ResizeObserver 监听容器宽度变化（拖动侧栏宽度）+ 每次渲染后重测（chip 数量变化）。
 */
import React, { useLayoutEffect, useRef, useState } from 'react'

interface Props {
  children: React.ReactNode
  /** 外层容器类名（复用既有样式，如 wd-chips / hb-sidebar-tagrow） */
  className?: string
  /** 外层容器附加样式（padding / 边框 / 背景等） */
  style?: React.CSSProperties
  /** 折叠态按钮文案 */
  collapsedLabel?: string
  /** 展开态按钮文案 */
  expandedLabel?: string
  /** 是否默认展开 */
  defaultExpanded?: boolean
}

export function CollapsibleChips({
  children,
  className,
  style,
  collapsedLabel = '展开 ▾',
  expandedLabel = '收起 ▴',
  defaultExpanded = false,
}: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [overflow, setOverflow] = useState(false)
  const clipRef = useRef<HTMLDivElement | null>(null)
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded

  // 内容变化（chip 增删）后重测：无依赖数组 ⇒ 每次渲染后都跑一次，同值时 setState 会自行 bail out
  useLayoutEffect(() => {
    const el = clipRef.current
    if (!el || expanded) return
    setOverflow(el.scrollWidth > el.clientWidth + 2)
  })

  // 容器尺寸变化（拖动侧栏宽度 / 面板折叠）后重测
  useLayoutEffect(() => {
    const el = clipRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      if (expandedRef.current) return
      setOverflow(el.scrollWidth > el.clientWidth + 2)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const showToggle = expanded || overflow

  return (
    <div className={className} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, ...style }}>
      <div
        ref={clipRef}
        style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', overflow: 'hidden' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: expanded ? 'wrap' : 'nowrap',
            width: expanded ? '100%' : 'max-content',
          }}
        >
          {children}
        </div>
      </div>
      <button
        type="button"
        className="hb-chiprow-toggle"
        onClick={() => setExpanded((v) => !v)}
        title={expanded ? '收起为一行' : '展开显示全部'}
        style={{
          flex: '0 0 auto',
          padding: '2px 8px',
          borderRadius: 10,
          border: '1px dashed var(--background-modifier-border)',
          background: 'transparent',
          color: 'var(--text-muted)',
          fontSize: 10,
          lineHeight: 1.6,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          visibility: showToggle ? 'visible' : 'hidden',
        }}
      >
        {expanded ? expandedLabel : collapsedLabel}
      </button>
    </div>
  )
}
