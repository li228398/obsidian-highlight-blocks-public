// 统一的小镇居民视图调色板（2.0 主题收敛）。
// 视觉主题统一为「黄褐色洛可可（Rococo）」：MACARON_COLORS / DARK_MACARON_COLORS
// 现在直接复用 ROCOCO_COLORS（全部 var(--hb-rococo-*) 令牌，随 .theme-dark 自动适配）。
// 字段结构与历史 MACARON 完全一致，因此所有引用点无需改动即获得洛可风格。
// 真正的调色板见下方 ROCOCO_COLORS，MACARON 仅作兼容别名。

// 洛可可（黄褐色）主题调色板：替换 MACARON 的青/绿/蓝高饱和色，
// 全部用 var(--hb-rococo-*) 令牌，随 .theme-dark 自动适配深/浅色，无需分两套。
// 结构（字段/嵌套键）与 MACARON_COLORS 完全一致，可无缝替换 `colors`。
export const ROCOCO_COLORS = {
  cardBackground: 'var(--hb-rococo-paper-light)',
  healthy:   { bg: 'var(--hb-rococo-ok-bg)',     border: 'var(--hb-rococo-ok)',     text: 'var(--hb-rococo-ok)' },
  warning:   { bg: 'var(--hb-rococo-warn-bg)',   border: 'var(--hb-rococo-warn)',  text: 'var(--hb-rococo-warn)' },
  danger:    { bg: 'var(--hb-rococo-danger-bg)', border: 'var(--hb-rococo-danger)',text: 'var(--hb-rococo-danger)' },
  info:      { bg: 'var(--hb-rococo-info-bg)',   border: 'var(--hb-rococo-info)',  text: 'var(--hb-rococo-info)' },
  textMuted: 'var(--hb-rococo-info)',
  honeyYellow: { bg: 'var(--hb-rococo-warn-bg)', text: 'var(--hb-rococo-matte-gold)' },
  softPink:  { bg: 'var(--hb-rococo-danger-bg)',  border: 'var(--hb-rococo-champagne-pink)', text: 'var(--hb-rococo-champagne-pink)' },
  softPurple:{ bg: 'var(--hb-rococo-info-bg)',    border: 'var(--hb-rococo-info)',  text: 'var(--hb-rococo-info)' },
  softGreen: { bg: 'var(--hb-rococo-ok-bg)',      border: 'var(--hb-rococo-ok)',    text: 'var(--hb-rococo-ok)' },
  softOrange:{ bg: 'var(--hb-rococo-warn-bg)',    border: 'var(--hb-rococo-warn)',  text: 'var(--hb-rococo-warn)' },
  softBlue:  { bg: 'var(--hb-rococo-info-bg)',    border: 'var(--hb-rococo-info)',  text: 'var(--hb-rococo-info)' }
}
// 洛可令牌用 var()，深浅模式共用同一组值
export const DARK_ROCOCO_COLORS = ROCOCO_COLORS

// 兼容别名：历史 MACARON 调色板直接复用洛可令牌，所有引用点自动黄褐洛可化
export const MACARON_COLORS = ROCOCO_COLORS
export const DARK_MACARON_COLORS = DARK_ROCOCO_COLORS



export const isDarkMode = (): boolean => {
  if (typeof document === 'undefined') return false
  return document.body.classList.contains('theme-dark')
}

export const getThemeColors = () => (isDarkMode() ? DARK_MACARON_COLORS : MACARON_COLORS)

// 共享调色板类型：结构与 ROCOCO_COLORS / MACARON_COLORS 完全一致，供视图与模态框复用
export type ColorPalette = typeof ROCOCO_COLORS
