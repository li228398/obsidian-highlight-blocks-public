/**
 * 阶段 2.3：保存的搜索（智能文件夹）
 *
 * 把「查询词 + 筛选条件 + 范围」存为命名条目，写入插件设置（随 data.json 持久化，重开插件可一键复用）。
 * 只读/只写 settings.savedSearches，不触碰文档。
 */
import { SavedSearch } from '../types'
import { saveSettings } from '../core/storage'

const EMPTY_RANGES_FALLBACK: SavedSearch['ranges'] = {
  createdStart: '',
  createdEnd: '',
  editedWithin: 0,
  wcMin: '',
  wcMax: '',
}

/** 读取并做 schema guard（脏数据不抛不删，只归一/丢弃坏条目）；置顶优先，其次创建时间倒序 */
export function getSavedSearches(plugin: any): SavedSearch[] {
  const list = plugin?.settings?.savedSearches
  if (!Array.isArray(list)) return []
  return list
    .filter(s => s && typeof s === 'object' && typeof s.id === 'string' && typeof s.name === 'string')
    .map(s => ({
      id: s.id,
      name: String(s.name),
      query: typeof s.query === 'string' ? s.query : '',
      filters: Array.isArray(s.filters) ? s.filters : [],
      ranges: (s.ranges && typeof s.ranges === 'object' ? s.ranges : EMPTY_RANGES_FALLBACK) as SavedSearch['ranges'],
      pinned: !!s.pinned,
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
    }))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt - a.createdAt)
}

async function persist(plugin: any, list: SavedSearch[]): Promise<SavedSearch[]> {
  plugin.settings.savedSearches = list
  await saveSettings(plugin, plugin.settings)
  return getSavedSearches(plugin)
}

export interface SavedSearchInput {
  id?: string
  name: string
  query: string
  filters: SavedSearch['filters']
  ranges: SavedSearch['ranges']
}

/** 新增或更新（传 id 则覆盖该条目） */
export async function saveSavedSearch(plugin: any, input: SavedSearchInput): Promise<SavedSearch[]> {
  const list = getSavedSearches(plugin)
  if (input.id) {
    return persist(plugin, list.map(s => (s.id === input.id
      ? { ...s, name: input.name, query: input.query, filters: input.filters, ranges: input.ranges }
      : s)))
  }
  const now = Date.now()
  const item: SavedSearch = {
    id: 'ss-' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    name: input.name,
    query: input.query,
    filters: input.filters,
    ranges: input.ranges,
    pinned: false,
    createdAt: now,
  }
  return persist(plugin, [...list, item])
}

export async function deleteSavedSearch(plugin: any, id: string): Promise<SavedSearch[]> {
  return persist(plugin, getSavedSearches(plugin).filter(s => s.id !== id))
}

export async function toggleSavedSearchPin(plugin: any, id: string): Promise<SavedSearch[]> {
  return persist(plugin, getSavedSearches(plugin).map(s => (s.id === id ? { ...s, pinned: !s.pinned } : s)))
}

export async function renameSavedSearch(plugin: any, id: string, name: string): Promise<SavedSearch[]> {
  return persist(plugin, getSavedSearches(plugin).map(s => (s.id === id ? { ...s, name } : s)))
}
