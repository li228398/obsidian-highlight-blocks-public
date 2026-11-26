/**
 * 引用检测服务 — 基于 Obsidian 原生双向链接 API
 *
 * 使用 metadataCache.getBacklinksForBlock(blockId) 直接查询反向链接，
 * 不再手动扫描文件或正则解析 [[...]]。
 *
 * Obsidian 会自动索引所有 #^hl-xxx 格式的块引用，此 API 查询的是
 * Obsidian 已经建立好的索引，无需插件自己维护。
 */

import { App } from 'obsidian'
import { HighlightBlock, BlockReference } from '../types'
import { extractBlockIdFromLink } from '../utils/helpers'
import { getExcludedFolders } from './replyDraftService'
import { swallow } from '../utils/swallow'
import { withFileWriteLock } from '../core/fileLock'

// 产物目录（与主库 scanBlocks 排除逻辑同源）：文章库 + 回复草稿。
// 合成产物（正文 + [[...#^hl-xxx]] 引用链接）不是高亮块，不应参与引用统计/悬空审计；
// 回复草稿虽是纯正文，也一并排除，避免用户在草稿里粘贴带锚点的原文时被误扫。
function getExcludedFromApp(app: App): string[] {
  try {
    const plugins = (app as any).plugins?.plugins
    if (plugins) {
      for (const id of Object.keys(plugins)) {
        const p = plugins[id]
        if (p && p.settings) return getExcludedFolders(p)
      }
    }
  } catch (e) {
    /* ignore */
    swallow('services/referenceService:silent', e)
  }
  return getExcludedFolders(null)
}

// 反向链接位置缓存的最小结构（既有 getBacklinksForBlock/降级扫描使用；
// 原代码引用了未定义的 ReferenceCache，此处补上本地类型以通过类型检查）
interface ReferenceCache {
  link: string
  position: { start: { line: number; col?: number; offset?: number }; end?: unknown }
  start?: { line: number; col?: number; offset?: number }
  end?: unknown
  displayText?: string
  original?: string
}

// ============ 核心 API：使用 Obsidian 原生反向链接 ============

/**
 * 获取单个块的所有反向引用（使用 Obsidian 原生 API）
 * 查询 Obsidian 已索引的 metadataCache，O(1) 查找
 */
function getBacklinksForBlock(
  app: App,
  blockId: string
): Map<string, ReferenceCache[]> {
  // @ts-ignore - getBacklinksForBlock 是 Obsidian 内置方法
  const nativeResult = app.metadataCache.getBacklinksForBlock?.(blockId)
  if (nativeResult) return nativeResult
  
  return fallbackScanReferences(app, blockId)
}

/**
 * 降级方案：当 Obsidian API 不可用时，手动扫描文件内容
 */
function fallbackScanReferences(
  app: App,
  blockId: string
): Map<string, ReferenceCache[]> {
  const result = new Map<string, ReferenceCache[]>()
  const cache = app.metadataCache
  
  try {
    const markdownFiles = app.vault.getMarkdownFiles()
    for (const file of markdownFiles) {
      const cacheItem = cache.getFileCache(file)
      if (!cacheItem) continue
      
      const links = cacheItem.links || []
      const blockLinks = links.filter(link => link.link.includes(blockId))
      
      if (blockLinks.length > 0) {
        result.set(file.path, blockLinks.map(link => ({
          link: link.link,
          position: link.position,
          start: link.position.start,
          end: link.position.end,
          displayText: link.displayText,
          original: link.original,
        })))
      }
    }
  } catch (e) {
    // 降级扫描失败，返回空 Map
    swallow('services/referenceService:silent', e)
  }
  
  return result
}

/**
 * 悬空引用：文档里存在指向「不存在的高亮块」的链接（如块被删除后链接未清理）。
 * 仅捕获 hl- 格式（extractBlockIdFromLink 已限定字符集），天然区别于普通 wikilink。
 */
export interface DanglingRef {
  link: string
  blockId: string
  filePath: string
  lineNumber: number
}

/**
 * 引用扫描完整结果：有效反向引用（按块 id 聚合）+ 悬空引用（按文件聚合）。
 *
 * existingIds：vault 中**真实存在**的全部高亮块 id（plugin.blocks + metadataCache 里的 hl- 锚点）。
 * 任何「某块是否还存在 / 某引用是否失效」的判定都必须用它，不能只用 plugin.blocks：
 * 块可能仍在 md 里、只是没进内存数组（增量扫描按 mtime 跳过、跨设备同步、缓存未落盘），
 * 只信内存数组会把这类块误判成「已失效」，进而误导用户清理掉真实数据。
 */
export interface ReferenceScanResult {
  refs: Record<string, BlockReference[]>
  dangling: Record<string, DanglingRef[]>
  existingIds: Set<string>
}

/**
 * 扫描所有高亮块的引用关系。
 *
 * 直接基于 Obsidian 已解析的 metadataCache 链接索引（links / embeds）重建反向链接，
 * 而非依赖 getBacklinksForBlock 的缓存行号——后者在源文件被编辑后行号易过期，
 * 导致「引用位置」指向不存在的行（用户反馈的「被引用 200 多次、位置不存在」）。
 * 这样得到的位置即 Obsidian 当前解析的真实行号，且天然去重，不会虚高。
 *
 * 同一遍历内顺带收集「悬空引用」（指向不存在 hl- 块的链接），零额外文件遍历成本；
 * 悬空项不写入 refs（refs 仅含有效引用，保持既有语义），仅单独留在 dangling。
 */
function runScan(
  app: App,
  blocks: HighlightBlock[]
): ReferenceScanResult {
  const idSet = new Set(blocks.map(b => b.id))
  // 合成产物目录：该目录下的文件（正文 + 引用链接）不是高亮块，排除出引用扫描
  const excludedFolders = getExcludedFromApp(app)
  const inWorkshop = (p: string) => excludedFolders.some((f) => !!f && p.startsWith(f + '/'))
  // 收集 vault 中高亮块锚点（已排除合成产物目录），仅用于「目标块真实存在」的兜底判定
  const allHlIds = new Set(idSet)
  const refs: Record<string, BlockReference[]> = {}
  const dangling: Record<string, DanglingRef[]> = {}

  // H3（2026-10-14）：原代码对 vault 做了两次全量 getMarkdownFiles() 遍历
  // （一次收集 hl- 块锚点、一次扫链接）。合并为一次枚举：先把每个文件的 cache 收进数组，
  // 再在内存里跑两遍（收集锚点 + 扫链接），省掉一次全库遍历与重复的 getFileCache 调用。
  const fileCaches: { path: string; cache: any }[] = []
  try {
    for (const file of app.vault.getMarkdownFiles()) {
      if (inWorkshop(file.path)) continue
      fileCaches.push({ path: file.path, cache: app.metadataCache.getFileCache(file) })
    }
  } catch (e) {
    /* 元数据缓存异常时回退到仅主库 idSet */
    swallow('services/referenceService:silent', e)
  }

  // 第一遍：收集 vault 中真实存在的 hl- 块锚点（用于「目标块存在」兜底判定）
  // ⚠️ 2026-10-16 用户错误日志抓到 14 条 `uncaught: TypeError: u.blocks is not iterable`
  //   （堆栈：refreshReferenceCounts → getReferenceCounts → scanAllReferences → runScan）。
  //   真因：**Obsidian 1.4.0 起 `CachedMetadata.blocks` 的类型是 `Record<string, BlockCache>`
  //   （id → 块的字典），不是数组**。上面那句 `if (!cache?.blocks) continue` 只挡 undefined，
  //   挡不住"是个对象"，于是 `for...of` 直接抛 —— 整条引用计数链路每次都挂。
  //   本仓 `cache/memoryCache.getAllCachedBlocks()` 与「更好的仓库」的 cross-doc 都是
  //   `Object.values/entries` 写法，唯独这里漏了。统一改成 Object.values。
  for (const { cache } of fileCaches) {
    if (!cache?.blocks) continue
    for (const b of Object.values(cache.blocks as Record<string, any>)) {
      if (b?.id?.startsWith('hl-')) allHlIds.add(b.id)
    }
  }

  // 第二遍：扫链接，构建反向引用 + 悬空引用。用 Set 去重，替代原 .some 的 O(n) 线性查重。
  const seenRefs = new Set<string>()
  const seenDangling = new Set<string>()
  const add = (blockId: string, filePath: string, lineNumber: number) => {
    const key = blockId + '|' + filePath + '|' + lineNumber
    if (seenRefs.has(key)) return
    seenRefs.add(key)
    if (!refs[blockId]) refs[blockId] = []
    refs[blockId].push({ blockId, filePath, lineNumber, context: undefined })
  }
  const addDangling = (filePath: string, link: string, blockId: string, lineNumber: number) => {
    const key = filePath + '|' + blockId + '|' + lineNumber
    if (seenDangling.has(key)) return
    seenDangling.add(key)
    if (!dangling[filePath]) dangling[filePath] = []
    dangling[filePath].push({ link, blockId, filePath, lineNumber })
  }

  try {
    for (const { path, cache } of fileCaches) {
      // 合成产物（正文 + 引用链接）不是高亮块，不参与引用关系统计与悬空审计
      if (!cache) continue
      const links = [...(cache.links || []), ...(cache.embeds || [])]
      for (const link of links) {
        // extractBlockIdFromLink 仅对 hl- 格式返回非空，普通 wikilink 直接跳过
        const id = extractBlockIdFromLink(link.link)
        if (!id || !link.position?.start) continue
        if (idSet.has(id)) {
          add(id, path, link.position.start.line)
        } else if (allHlIds.has(id)) {
          // 目标块存在于 vault 中（可能是工坊产物），不统计为有效反向引用，也不视为悬空
        } else {
          // 指向不存在的高亮块 —— 悬空引用（失效链接审计）
          addDangling(path, link.link, id, link.position.start.line)
        }
      }
    }
  } catch {
    // 回退：metadataCache 异常时仍用原生 API，至少不崩溃（悬空项留空）
    for (const block of blocks) {
      const backlinks = getBacklinksForBlock(app, block.id)
      ;(backlinks ?? []).forEach((positions, filePath) => {
        positions.forEach(p => add(block.id, filePath, p.start?.line ?? 0))
      })
    }
  }

  return { refs, dangling, existingIds: allHlIds }
}

/**
 * 兼容旧签名：仅返回有效反向引用（按块 id 聚合）。
 */
export function scanAllReferences(
  app: App,
  blocks: HighlightBlock[]
): Record<string, BlockReference[]> {
  return runScan(app, blocks).refs
}

/**
 * 完整扫描：有效引用 + 悬空引用。供反向按文档视图 / 失效引用审计使用。
 */
export function scanAllReferencesEx(
  app: App,
  blocks: HighlightBlock[]
): ReferenceScanResult {
  return runScan(app, blocks)
}

/**
 * 一键修复失效引用（移动/重命名导致的路径失效）。
 *
 * 场景：文件重命名或移动时，若 Obsidian「自动更新链接」处于关闭状态，
 * 正文里的 [[旧路径#^hl-x]] 不会跟随更新，导致引用失效。
 *
 * 逻辑：扫描所有 markdown 文件中的 hl- 块链接，若链接指向的块 ID 仍存在、
 * 但链接里写的路径与块当前所在文件不一致 → 把链接路径改写回块当前所在文件
 * （优先用唯一 basename，否则用完整 vault 路径），保留锚点与别名。
 * 被删除块导致的悬空引用（块 ID 已不存在）无法自动重指，需手动清理，本函数跳过。
 *
 * @returns fixed 实际修复的链接数
 */
export async function fixBrokenReferenceLinks(
  app: App,
  blocks: HighlightBlock[]
): Promise<{ fixed: number }> {
  const blockById = new Map<string, HighlightBlock>()
  for (const b of blocks) blockById.set(b.id, b)
  if (blockById.size === 0) return { fixed: 0 }

  // 统计每个 basename 在 vault 内的出现次数，用于决定写入「basename」还是「完整路径」
  const basenameCount = new Map<string, number>()
  for (const b of blocks) {
    const base = (b.filePath || '').replace(/\.md$/, '').split('/').pop() || ''
    if (base) basenameCount.set(base, (basenameCount.get(base) || 0) + 1)
  }

  const files = app.vault.getMarkdownFiles()
  let fixed = 0

  for (const file of files) {
    const cache = app.metadataCache.getFileCache(file)
    if (!cache) continue
    const links = [...(cache.links || []), ...(cache.embeds || [])]
    if (links.length === 0) continue

    let changed = false
    let fixedInFile = 0

    // 在 process 内读取最新内容并重做改写，避免 read→modify 间的竞态覆盖
    // 写锁（阶段 0.3）：批量修引用时会连续重写同一批笔记，若同时有别的入口
    // （元数据清理 / 主题改名 / 用户编辑触发的自动修复）也在写同一文件，
    // vault.process 的读-改-写仍会互相覆盖，必须按路径串行。
    await withFileWriteLock(file.path, () => app.vault.process(file, (data: string) => {
    const lines = data.split('\n')

    for (const link of links) {
      const startLine = link.position?.start?.line
      if (startLine == null) continue
      const id = extractBlockIdFromLink(link.link)
      if (!id || !blockById.has(id)) continue
      const targetPath = (blockById.get(id)!.filePath || '').replace(/\.md$/, '')
      if (!targetPath) continue

      // 仅处理带路径的链接；裸 [[hl-x]] / ((hl-x)) 由 Obsidian 按 ID 解析，无需修正
      const inner = link.link
      const hashIdx = inner.indexOf('#')
      if (hashIdx <= 0) continue
      const pathPart = inner.slice(0, hashIdx).trim()
      if (!pathPart) continue

      // 当前链接路径是否已正确解析到块所在文件
      const resolved = app.metadataCache.getFirstLinkpathDest(pathPart, file.path)
      if (resolved && resolved.path.replace(/\.md$/, '') === targetPath) continue

      // 选择写入路径：basename 唯一则写 basename，否则写完整路径
      const base = targetPath.split('/').pop() || targetPath
      let writePath = base
      const unique = (basenameCount.get(base) || 0) <= 1
      if (!unique) {
        writePath = targetPath
      } else {
        const r = app.metadataCache.getFirstLinkpathDest(base, file.path)
        if (!r || r.path.replace(/\.md$/, '') !== targetPath) writePath = targetPath
      }

      // 改写该行内该链接的路径部分（保留 #^id 与别名），匹配 [[path#...]] 与 ![[path#...]]
      const line = lines[startLine]
      const escapedPath = pathPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(`(!?\\[\\[)${escapedPath}(#[^\\]]*\\])(\\]\\])`, 'g')
      const newLine = line.replace(re, (_m, open: string, anchor: string, close: string) => `${open}${writePath}${anchor}${close}`)
      if (newLine !== line) {
        lines[startLine] = newLine
        changed = true
        fixed++
      }
    }

      return lines.join('\n')
    }))
  }

  return { fixed }
}

/**
 * 仅悬空引用（指向不存在 hl- 块的链接），按文件聚合。
 */
export function scanDanglingReferences(
  app: App,
  blocks: HighlightBlock[]
): Record<string, DanglingRef[]> {
  return runScan(app, blocks).dangling
}

/**
 * 获取单个块的引用清单
 */
export function getBlockReferences(
  app: App,
  blockId: string,
  blocks: HighlightBlock[]
): { count: number; files: { filePath: string; lineNumber: number; context?: string }[] } {
  const refs = scanAllReferences(app, blocks)
  const list = refs[blockId] || []
  return {
    count: list.length,
    files: list.map(r => ({ filePath: r.filePath, lineNumber: r.lineNumber, context: undefined }))
  }
}

/**
 * 获取所有高亮块的引用计数统计
 */
export function getReferenceCounts(
  app: App,
  blocks: HighlightBlock[]
): Record<string, number> {
  const refs = scanAllReferences(app, blocks)
  const counts: Record<string, number> = {}
  for (const block of blocks) {
    const list = refs[block.id] || []
    const fs = new Set<string>()
    for (const r of list) {
      if (r.filePath === block.filePath) continue // 排除自引用，防估值被自引用刷高
      fs.add(r.filePath)
    }
    counts[block.id] = fs.size // 去重：同一文档多次引用只算 1
  }
  return counts
}

// ============ 事件监听 ============


