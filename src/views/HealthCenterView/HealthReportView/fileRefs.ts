import { IHighlightBlocksPlugin } from '../../index.tsx'
import { runExclusiveData } from '../../../utils/dataLock.ts'
// ═══ 小镇居民数据持久化（plugin.saveData，支持 Obsidian Sync，无 5MB 限制） ═══
export const HC_NS = 'healthCenter'

export async function hcLoad(plugin: IHighlightBlocksPlugin, key: string): Promise<any | null> {
  try {
    const data = await (plugin as any).loadData()
    return data?.[HC_NS]?.[key] ?? null
  } catch (e) { console.warn('[HC] 加载失败', e); return null }
}
// ═══ H9（2026-10-15）：小镇居民缓存上限治理 ═══
// 背景（实测桌面库 data.json，2026-10-15）：healthCenter.cache 占 562KB，
// 里面内嵌了整库 block 的完整副本 —— distressedResidents 287KB / communities 179KB / similarityGroups 94KB，
// 且三者都无上限：块越多这份缓存越大，data.json 跟着无限膨胀（写一次 1.4MB）。
// 策略：阈值定在远高于当前实测值的水平（当前 295 / 68 / ≤59），**当下不削任何功能**，
// 只封住"只增不减"的增长口子。别把阈值调低到当前值附近，那会真的藏掉居民的展示。
const HC_MAX_DISTRESSED = 800
const HC_MAX_SIMILARITY_GROUPS = 200
const HC_MAX_COMMUNITY_BLOCKS = 400
const HC_MAX_SNAPSHOTS = 365

function capArray(v: any, max: number): any {
  return Array.isArray(v) && v.length > max ? v.slice(0, max) : v
}

/** 保存前裁剪小镇居民缓存（幂等：未超阈值原样返回） */
export function trimHealthCache(cache: any): any {
  if (!cache || typeof cache !== 'object') return cache
  const out = { ...cache }
  if (Array.isArray(out.distressedResidents)) out.distressedResidents = capArray(out.distressedResidents, HC_MAX_DISTRESSED)
  if (Array.isArray(out.similarityGroups)) out.similarityGroups = capArray(out.similarityGroups, HC_MAX_SIMILARITY_GROUPS)
  if (Array.isArray(out.communities)) {
    out.communities = out.communities.map((c: any) =>
      c && typeof c === 'object' && Array.isArray(c.blocks)
        ? { ...c, blocks: capArray(c.blocks, HC_MAX_COMMUNITY_BLOCKS) }
        : c,
    )
  }
  return out
}

export async function hcSave(plugin: IHighlightBlocksPlugin, key: string, value: any): Promise<void> {
  try {
    // 统一入口做上限裁剪：所有写入路径（迁移 / 防抖保存 / 快照）都过这一道
    const stored = key === 'cache'
      ? trimHealthCache(value)
      : key === 'snapshots'
        ? capArray(value, HC_MAX_SNAPSHOTS)
        : value
    // 经由全局写锁串行写入，避免与其他视图（如记忆森林复习记录）的 data.json 写入相互覆盖
    await runExclusiveData(plugin as any, (data: any) => {
      if (!data[HC_NS]) data[HC_NS] = {}
      data[HC_NS][key] = stored
      return data
    })
  } catch (e) { console.warn('[HC] 保存失败:', key, e) }
}
export function hcLoadSync(plugin: IHighlightBlocksPlugin, key: string): any | null {
  // 同步读取内存缓存（首次渲染用），异步版本在 useEffect 中替换
  return (plugin as any).__hcSync?.[key] ?? null
}
export async function hcMigrate(_plugin: IHighlightBlocksPlugin): Promise<any | null> {
  // 从 localStorage 迁移旧数据
  try {
    const cached = localStorage.getItem('healthCenterCache_v2')
    const settings = localStorage.getItem('healthCenterSettings_v1')
    const snapshots = localStorage.getItem('healthCenterSnapshots_v2')
    if (cached || settings || snapshots) {
      const result: any = {}
      if (settings) try { result.settings = JSON.parse(settings) } catch (e) { console.warn('[HC] 解析 settings 失败', e) }
      if (cached) try { result.cache = JSON.parse(cached) } catch (e) { console.warn('[HC] 解析 cache 失败', e) }
      if (snapshots) try { result.snapshots = JSON.parse(snapshots) } catch (e) { console.warn('[HC] 解析 snapshots 失败', e) }
      result.skipConfirm = localStorage.getItem('healthCenter.skipConfirm') === 'true'
      // 清除 localStorage 旧数据
      localStorage.removeItem('healthCenterCache_v2')
      localStorage.removeItem('healthCenterSettings_v1')
      localStorage.removeItem('healthCenterSnapshots_v2')
      localStorage.removeItem('healthCenter.skipConfirm')
      return result
    }
  } catch (e) { console.warn('[HC] 迁移失败', e) }
  return null
}

// 引用计数已统一到 src/references.ts（scanAllReferences / getReferenceCounts，基于 metadataCache），
// 本文件不再维护独立的正则扫描实现，避免与引用管理器计数口径不一致。

