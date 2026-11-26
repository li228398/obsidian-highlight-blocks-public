// 标签 / 主题候选 getter 群：从 main.tsx 抽取，纯计算、无副作用。
// 所有函数接收 plugin（即 HighlightBlocksPlugin 实例），内部互相直接调用（不绕 class 方法，避免递归）。
// 注意：main.tsx 中对应公共方法改为一行委托，保持 IHighlightBlocksPlugin 接口不变。

import { safeTags } from './schemaGuards'
import { swallow } from '../utils/swallow'

export function getAllTags(plugin: any): string[] {
  const tags = new Set<string>()

  // 从所有高亮块中提取标签
  plugin.blocks.forEach((block: any) => {
    safeTags(block).forEach((tag: string) => {
      tags.add(tag.startsWith('#') ? tag : '#' + tag)
    })
  })

  // 尝试从 Obsidian API 获取全局标签
  try {
    const vaultWithTags = plugin.app.vault as unknown as { getAllTags?: () => Record<string, number> }
    if (vaultWithTags.getAllTags) {
      const allTags = vaultWithTags.getAllTags()
      Object.keys(allTags).forEach(tag => {
        tags.add(tag.startsWith('#') ? tag : '#' + tag)
      })
    }
  } catch (e) {
    // API 不可用时忽略
    swallow('core/TagGetters:silent', e)
  }

  return Array.from(tags).sort()
}

/**
 * 高亮块库使用的全部标签（并集）：任一高亮块使用过的标签都算，
 * 不含 Obsidian 全库其它笔记的标签。大小写不敏感集合。
 */
export function getBlockLibraryTags(plugin: any): Set<string> {
  const set = new Set<string>()
  ;(plugin.blocks || []).forEach((b: any) => (b.tags || []).forEach((t: string) => set.add(t.toLowerCase())))
  return set
}

/**
 * 高亮块库标签使用计数（并集）：每个标签被多少个高亮块引用，按引用块数降序。
 * 用于设置页「高亮块标签分布」展示。
 */
export function getBlockLibraryTagCounts(plugin: any): Array<[string, number]> {
  const m = new Map<string, number>()
  ;(plugin.blocks || []).forEach((b: any) => (b.tags || []).forEach((t: string) => {
    const k = t.toLowerCase()
    m.set(k, (m.get(k) || 0) + 1)
  }))
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/**
 * 创建/编辑弹窗可用的标签候选：
 * - 默认（未开启「使用库内所有标签」）：返回「高亮块内所有标签」（任一高亮块用过的并集，不含 Obsidian 全库其它笔记标签）
 * - 开启「使用库内所有标签」：返回 getAllTags()（Obsidian 仓库全库标签，含其它笔记）
 */
export function getEditorAvailableTags(plugin: any): string[] {
  if (plugin.settings.useVaultAllTags) return getAllTags(plugin)
  const seen = new Map<string, string>() // lower -> 原始（带 #）
  ;(plugin.blocks || []).forEach((b: any) => (b.tags || []).forEach((t: string) => {
    const k = t.toLowerCase()
    if (!seen.has(k)) seen.set(k, t.startsWith('#') ? t : '#' + t)
  }))
  return Array.from(seen.values()).sort()
}

/**
 * 编辑弹窗可用标签 = getEditorAvailableTags()，落空时回退直扫 this.blocks + vault.getAllTags()，
 * 杜绝视图内编辑弹窗 allTags 为空、TagQuickAdd 候选空。源 = 真相，多路兜底保证必有候选。
 */
export function getAvailableTagsForEditModal(plugin: any): string[] {
  const primary = getEditorAvailableTags(plugin)
  if (primary.length > 0) return primary
  const seen = new Map<string, string>()
  const add = (raw: string) => {
    const k = raw.toLowerCase()
    if (!seen.has(k)) seen.set(k, raw.startsWith('#') ? raw : '#' + raw)
  }
  for (const b of (plugin.blocks || [])) for (const t of (b.tags || [])) add(t)
  try {
    const v = plugin.app.vault as any
    if (v.getAllTags) for (const t of Object.keys(v.getAllTags())) add(t)
  } catch (_) {
    /* ignore */
    swallow('core/TagGetters:silent', _)
  }
  return Array.from(seen.values()).sort()
}

/**
 * 创建/编辑高亮块弹窗可用的主题候选 = settings.themes（唯一权威源）。
 * 库内 callout 实际用过的「野主题」由启动时 reconcileOrphanThemes 一次性并入 settings.themes，
 * 此处不再动态发现，确保所有界面只从已登记主题中选择，杜绝多入口随手建主题造成数据不一致。
 */
export function getAvailableThemesForEditor(plugin: any): { name: string; color: string; templateId?: number }[] {
  return (plugin.settings.themes || []) as { name: string; color: string; templateId?: number }[]
}
