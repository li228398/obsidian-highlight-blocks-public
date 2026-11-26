import React from 'react'

export interface ProgressBarProps {
  /** 轨道外层 className（承载原系统 CSS，如 hb-achievements-progress-container） */
  trackClassName: string
  /** 填充条 className（如 hb-achievements-progress-bar） */
  fillClassName: string
  /** 进度值（与 max 同单位） */
  value: number
  /** 目标值，默认 100；pct = value/max*100 */
  max?: number
  /** 填充条内联背景色（可选；原系统部分进度条用内联 background） */
  color?: string
  /** 轨道额外样式 */
  trackStyle?: React.CSSProperties
  /** 填充条额外样式（与 width / background 合并） */
  fillStyle?: React.CSSProperties
  /** 无障碍标签 */
  ariaLabel?: string
  /** 轨道内附加内容（如居中进度文字），原样渲染在 fill 之后，保持原视觉 */
  children?: React.ReactNode
  /** 轨道 title 提示（原系统部分进度条带 tooltip） */
  title?: string
}

const clampPct = (n: number): number => {
  if (!isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

/**
 * 跨游戏化系统（知识田野 / 小镇居民 / 记忆森林）共享的「线性进度条」原语。
 *
 * 只负责「轨道 + 填充 + width%」这一最小结构：视觉完全由调用方传入的
 * trackClassName / fillClassName / color / *Style 决定，因此替换原系统内联写法后
 * DOM 与 CSS 完全不变（零视觉变化、零行为变化）。
 *
 * 统一处理：① 百分比钳制到 [0,100]；② NaN/Infinity 兜底为 0；③ role=progressbar 无障碍。
 * 仅适用于「外层 track 仅含一个 fill 子节点」的进度条；带标签/圆角/渐变/transition 等
 * 各异写法的站点不在此收敛（避免改视觉）。
 */
export const ProgressBar: React.FC<ProgressBarProps> = ({
  trackClassName,
  fillClassName,
  value,
  max = 100,
  color,
  trackStyle,
  fillStyle,
  ariaLabel,
  // title / children 必须在此解构：组件体用到了它们，漏解构会直接抛 ReferenceError
  // 让每一个使用点（记忆森林、知识田野批量翻阅、收件箱）整块崩掉。
  title,
  children,
}) => {
  const pct = clampPct(max > 0 ? (value / max) * 100 : 0)
  return (
    <div
      className={trackClassName}
      style={trackStyle}
      title={title}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={ariaLabel}
    >
      <div
        className={fillClassName}
        style={{ width: `${pct}%`, ...(color ? { background: color } : {}), ...fillStyle }}
      />
      {children}
    </div>
  )
}
