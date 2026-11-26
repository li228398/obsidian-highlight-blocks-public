/**
 * 矿脉的本地小仓库（D2/D3）
 *
 * 两个文件，都放在插件数据目录下：
 *  - `mine-ignored.json`：用户点「跳过」的段子指纹（上限 500，超出丢最旧）
 *  - `mine-cache.json`：D1 的扫描缓存（mtime/size/指纹数组），让未变的文件不重扫
 *
 * 与农场的 `ignoredDiscoveries` **刻意分开**：一边是"这段我不想摘"，一边是"这条发现我没兴趣"，
 * 混在一起会让任一侧的上限/清理逻辑影响另一边。
 */

import type { App } from 'obsidian'
import { loadMineCache, serializeCache, type MineCache } from './mineCache'

export const MAX_IGNORED = 500

export type MineDecision = 'skipped' | 'captured'

export interface MineIgnoredItem {
  fingerprint: string
  filePath: string
  skippedAt: number
  /** skipped=用户点过跳过；captured=已摘成高亮块（两种都不再推荐，但可分别查看/恢复） */
  kind?: MineDecision
}

export interface MineIgnoredFile {
  version: number
  items: MineIgnoredItem[]
}

export function emptyIgnored(): MineIgnoredFile {
  return { version: 2, items: [] }
}

function filePathFor(app: App, pluginId: string, name: string): string {
  return `${app.vault.configDir}/plugins/${pluginId}/${name}`
}

/** 读取忽略/已摘列表；文件不存在 / 损坏都退回空列表（不阻塞视图）。旧版无 kind 的按 skipped 归一 */
export async function loadIgnored(app: App, pluginId: string): Promise<MineIgnoredFile> {
  try {
    const path = filePathFor(app, pluginId, 'mine-ignored.json')
    if (!(await app.vault.adapter.exists(path))) return emptyIgnored()
    const parsed = JSON.parse(await app.vault.adapter.read(path)) as MineIgnoredFile
    if (!parsed || !Array.isArray(parsed.items)) return emptyIgnored()
    return {
      version: 2,
      items: parsed.items
        .filter(i => i && typeof i.fingerprint === 'string')
        .map(i => ({ ...i, kind: i.kind === 'captured' ? 'captured' : 'skipped' })),
    }
  } catch {
    return emptyIgnored()
  }
}

export async function saveIgnored(app: App, pluginId: string, data: MineIgnoredFile): Promise<void> {
  const path = filePathFor(app, pluginId, 'mine-ignored.json')
  await app.vault.adapter.write(path, JSON.stringify({ version: 2, items: data.items.slice(-MAX_IGNORED) }))
}

/** 加入一条跳过记录并返回新的忽略集合（保持上限） */
export function addIgnored(data: MineIgnoredFile, item: MineIgnoredItem): MineIgnoredFile {
  const items = data.items.filter(i => i.fingerprint !== item.fingerprint)
  items.push(item)
  return { version: 1, items: items.slice(-MAX_IGNORED) }
}

export async function loadCache(app: App, pluginId: string): Promise<MineCache> {
  try {
    const path = filePathFor(app, pluginId, 'mine-cache.json')
    if (!(await app.vault.adapter.exists(path))) return loadMineCache(null)
    return loadMineCache(await app.vault.adapter.read(path))
  } catch {
    return loadMineCache(null)
  }
}

/**
 * 最近一次成功写盘的位置 + rev + 结构签名。
 * 用模块级变量而不是写进缓存本身：rev 与签名都能从缓存现算，重启后天然一致，
 * 不会出现「重启后误判为干净」。
 */
let lastWritten: { path: string; rev: number; sig: string } | null = null

/**
 * 结构签名：O(文件数) 而非 O(字节数) 的廉价指纹。
 * 覆盖 rev 覆盖不到的情况——有人直接改 `cache.files[...]` 而没走 upsertFile
 * （迁移 / 测试 / 未来的新写入路径），此时 rev 不变但文件集合变了，签名能发现。
 */
function cacheSignature(cache: MineCache): string {
  const keys = Object.keys(cache.files)
  let h = keys.length
  for (const k of keys) {
    const e = cache.files[k]
    h = (h * 31 + k.length + (e.mtime | 0) + (e.size | 0) * 7 + (e.paragraphs?.length ?? 0) * 13) | 0
  }
  return `${keys.length}:${h}`
}

/**
 * 保存矿脉缓存，带脏检查：**本次没有真的改动就不写盘**。
 *
 * 旧实现无条件 `JSON.stringify` + 写整个文件。而矿脉视图每次打开都会跑一遍采集，
 * 文件都没变时也会把整份缓存（实测 11MB）重新序列化并写一遍 —— 序列化和写盘双倍浪费，
 * 在 OneDrive / iCloud 同步盘上还会反复触发上传与锁竞争。
 *
 * 判脏用两个廉价信号（都不到 1ms）：变更计数 rev + 结构签名。任一变化才写。
 */
export async function saveCache(app: App, pluginId: string, cache: MineCache): Promise<void> {
  const path = filePathFor(app, pluginId, 'mine-cache.json')
  const rev = cache.rev ?? 0
  const sig = cacheSignature(cache)
  if (lastWritten && lastWritten.path === path && lastWritten.rev === rev && lastWritten.sig === sig) return
  await app.vault.adapter.write(path, serializeCache(cache))
  lastWritten = { path, rev, sig }
}

/** 折叠状态：哪些文件分组当前是收起的（持久化，重启后保持） */
export async function loadCollapsed(app: App, pluginId: string): Promise<string[]> {
  try {
    const path = filePathFor(app, pluginId, 'mine-collapsed.json')
    if (!(await app.vault.adapter.exists(path))) return []
    const parsed = JSON.parse(await app.vault.adapter.read(path)) as { files?: string[] }
    return Array.isArray(parsed?.files) ? parsed.files.filter(f => typeof f === 'string') : []
  } catch {
    return []
  }
}

export async function saveCollapsed(app: App, pluginId: string, files: string[]): Promise<void> {
  const path = filePathFor(app, pluginId, 'mine-collapsed.json')
  await app.vault.adapter.write(path, JSON.stringify({ version: 1, files }))
}
