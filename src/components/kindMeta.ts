// 事件类型中文标签与配色（时光档案时间轴 / 时光回廊共用）。
// 单独成文件，避免 TimeArchiveModal 与 TimeCorridor 互相循环 import。

export const KIND_LABEL: Record<string, string> = {
  collect: '采集', edit: '修订', merge: '合并', favorite: '收藏', star: '星标',
  rate: '评分', tag: '标签', cite: '计划引用', reference: '引用', export: '导出',
  roam: '漫游重逢', review: '复习', delete: '删除',
  theme: '主题', structure: '引用结构', workshop: '工坊合成', mood: '居民日记', health: '健康自检',
  dwell: '停留阅读',
}

// 配色跟随 Obsidian 主题语义变量（P1-7 重构：原硬编码 hex 在换主题/明暗时不跟随）。
// 每个值内联兜底 var(--text-faint)，避免主题未定义该变量时背景塌陷为透明。
export const KIND_COLOR: Record<string, string> = {
  collect: 'var(--color-blue, var(--text-faint))',
  edit: 'var(--color-purple, var(--text-faint))',
  merge: 'var(--color-pink, var(--text-faint))',
  favorite: 'var(--color-orange, var(--text-faint))',
  star: 'var(--color-yellow, var(--text-faint))',
  rate: 'var(--color-green, var(--text-faint))',
  tag: 'var(--color-cyan, var(--text-faint))',
  cite: 'var(--color-indigo, var(--text-faint))',
  reference: 'var(--color-blue, var(--text-faint))',
  export: 'var(--color-gray, var(--text-faint))',
  roam: 'var(--color-teal, var(--text-faint))',
  review: 'var(--color-green, var(--text-faint))',
  delete: 'var(--color-red, var(--text-faint))',
  theme: 'var(--color-purple, var(--text-faint))',
  structure: 'var(--color-blue, var(--text-faint))',
  workshop: 'var(--color-pink, var(--text-faint))',
  mood: 'var(--color-teal, var(--text-faint))',
  health: 'var(--color-cyan, var(--text-faint))',
  dwell: 'var(--color-gray, var(--text-faint))',
}
