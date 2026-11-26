export const TIME = {
  MS_PER_SECOND: 1000,
  MS_PER_MINUTE: 60 * 1000,
  MS_PER_HOUR: 60 * 60 * 1000,
  MS_PER_DAY: 24 * 60 * 60 * 1000
}

export const COLORS = {
  accent: 'var(--color-accent)',
  accentDim: 'var(--color-accent-dim)',
  background: 'var(--background-primary)',
  backgroundSecondary: 'var(--background-secondary)',
  backgroundTertiary: 'var(--background-tertiary)',
  backgroundModifier: 'var(--background-modifier-hover)',
  backgroundBorder: 'var(--background-modifier-border)',
  textNormal: 'var(--text-normal)',
  textMuted: 'var(--text-muted)',
  success: 'var(--color-success)'
}

export const SIZES = {
  mobileBreakpoint: 768,
  defaultItemHeight: 120,
  defaultListHeight: 500
}

export const SHORTCUTS = {
  OPEN_VIEW: [{ modifiers: ['Mod', 'Shift'], key: 'h' }],
  ADD_BLOCK: [{ modifiers: ['Mod', 'Shift'], key: 'b' }],
  REFRESH: [{ modifiers: ['Mod', 'Shift'], key: 'r' }],
  TOGGLE_SIDEBAR: [{ modifiers: ['Mod', 'Shift'], key: 's' }]
}

export const DEFAULT_TAG_COLORS: Record<string, string> = {
  '重要': '#ef4444',
  '想法': '#8b5cf6',
  '学习': '#10b981',
  '参考': '#06b6d4',
  '引用': '#3b82f6',
  '工作': '#f59e0b',
  '灵感': '#ec4899',
  '笔记': '#6b7280',
  '阅读': '#14b8a6',
  '写作': '#f97316',
  '研究': '#8b5cf6',
  '创意': '#f43f5e',
  '生活': '#10b981',
  '未分类': '#6b7280'
}

export const BLOCK_LINK_REGEX = /\[\[([^\]]+)\]\]/g