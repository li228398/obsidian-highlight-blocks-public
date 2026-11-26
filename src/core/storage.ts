import { App, normalizePath, TFile, Plugin } from 'obsidian'
import { HighlightBlock, BlockIndex, PluginSettings, FileScanRecord } from '../types'
import { parseCalloutToBlock, enrichBlockTagsFromCache, RE_BLOCK_ID, generateBlockId, contentFingerprint } from '../utils/helpers'
import { deriveFallbackTitle } from './blockTitle'
import { CacheManager, CachedBlock, BLOCKS_CACHE_VERSION, BlocksCache } from '../cache'
import { DEFAULT_TAG_COLORS } from '../constants'
import { savePluginDataKey, loadDataCached } from '../utils/dataLock'
import { withFileWriteLock } from './fileLock'
import { normalizePluginSettings, normalizeScanRecords } from './schemaGuards'
import { DEFAULT_TAG_NAMESPACE_ROOTS, configureTagNamespaces } from './tagNamespace'
import { timeAsync, perfNow, markPerf } from '../utils/perf'
import { swallow } from '../utils/swallow'
import { hasOwnedAnchor } from './anchorGuard'

const SETTINGS_KEY = 'highlight-blocks-settings'
const INDEX_KEY = 'highlight-blocks-index'
const SCAN_RECORDS_KEY = 'highlight-blocks-scan-records'
const BLOCK_DATA_KEY = 'highlight-blocks-data'

const MEMORY_ECO_DATA_KEY = 'highlight-blocks-memory-eco'

const DEFAULT_SCAN_RECORDS_LIMIT = 2000
const CACHE_EXPIRY_DAYS = 90
/**
 * mtime 比较容差（毫秒）。
 * 不同来源的 mtime 精度并不一致（Obsidian 的 file.stat.mtime 与文件系统原始值可能相差不到 1ms），
 * 严格 `record.lastModified < file.stat.mtime` 会让「精度被截断」的文件每轮都被误判为已修改，
 * 从而每轮重扫。真实的内容修改通常领先数百毫秒以上，2ms 容差不会漏判。
 */
const MTIME_TOLERANCE_MS = 2

/**
 * R11-A：让出主线程。在长循环（扫描万级文件）中每处理一批后调用，
 * 把长任务切成多个短任务，释放主线程给 UI/输入，避免大库扫描卡顿。
 */
function yieldToMain(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

// R11-A：每批文件数（yield 粒度）。大库下从 200 调小到 50，让出更频繁，
// 避免长批同步解析 callout 卡住主线程（文档打开即空白的根因之一）。
const SCAN_YIELD_CHUNK = 50

/**
 * 计算一行 callout 的嵌套深度：数前导 `>` 的个数（支持 `>` 与 `> > ` 两种写法）。
 * 用于区分「同级/更浅的兄弟块」与「更深层的嵌套块」，
 * 避免把嵌套高亮块（`> > [!highlight]`）误判为下一个块的起点而截断外层块。
 */
function calloutDepth(line: string): number {
  const m = line.match(/^\s*(?:>\s*)+/)
  return m ? (m[0].match(/>/g) || []).length : 0
}


// 新缓存系统实例
let cacheManager: CacheManager | null = null

/**
 * 序列化写入 data.json：委托给全局唯一写锁 savePluginDataKey，
 * 与 analyticsStorage / logService / data 等其他写入路径共享同一把锁，
 * 确保不会因并发读-改-写而相互覆盖。
 */
async function savePluginDataLocked(plugin: Plugin, key: string, value: any): Promise<void> {
  await savePluginDataKey(plugin, key, value)
}

/**
 * 初始化缓存系统
 */
export function initializeCache(plugin: Plugin): CacheManager {
  // 每次初始化都重建缓存管理器（切换 vault 时旧内存缓存会保留幽灵数据）
  if (cacheManager) {
    try { cacheManager.shutdown() } catch (e) { console.warn('[Storage] cacheManager shutdown 失败:', e) }
  }
  cacheManager = new CacheManager(plugin)
  return cacheManager
}

/**
 * 获取缓存管理器
 */
export function getCacheManager(): CacheManager | null {
  return cacheManager
}

export const DEFAULT_SETTINGS: PluginSettings = {
  tagColors: { ...DEFAULT_TAG_COLORS },
  tagNamespaceRoots: [...DEFAULT_TAG_NAMESPACE_ROOTS],
  themes: [],
  defaultTheme: '',
  // 离线包（高亮块镜像）：启动后自动导出一次；默认包含文档全文
  snapshotAutoExport: true,
  snapshotIncludeDocs: true,
  snapshotContextLines: 10,
  snapshotIdleMinutes: 10,
  showSidebar: true,
  viewMode: 'flomo',
  frontlineAutoOpen: false,
  archiveRetentionDays: 180,
  enableIncrementalScan: true,
  scanInterval: 30000,
  scanRecordsLimit: 2000,
  showRelativeTime: true,
  defaultSort: 'createdAt',
  heatmap: {
    level1: 1,
    level2: 2,
    level3: 4,
    level4: 7
  },
  metricThresholds: {},
  enableDailyReview: true,
  dailyReviewCount: 3,
  lastDailyReviewDate: '',
  useVaultAllTags: false,
  fsrsRequestRetention: 0.9,
  fsrsWeights: [],
  glacierSink: { shallow: 30, mid: 60, deep: 120, bottom: 180 },
  forestCollapsed: { fruit: true },
  reviewRecallFirst: false,
  recycleCleanupDays: 0,
  fieldManorLongCardMode: 'expand',
  fieldManorFieldLayout: 'full',
  fieldManorPastureLayout: 'full',
  fieldManorCardDensity: 'cozy',
  pastureRuleStar: true,
  starMaxCount: 100,
  memoriaFolder: '闪念',
  memoriaSoftDelete: true,
  enableViewMemo: false,
  plannedRefsLock: false,
  directionTags: [],
  streamCount: 10,
  streamHistoryLimit: 20,
  tagAliases: {},
  savedSearches: [],
  hubPinned: [],
  friendName: '笔记管家',
  friendMode: 'companion',
  friendShowInput: true,
  friendSessionBudget: 8,
  friendOnboarded: false
}

export async function loadSettings(plugin: Plugin): Promise<PluginSettings> {
  const data = await loadDataCached(plugin)
  const savedSettings = data?.[SETTINGS_KEY] || {}
  const merged = {
    ...DEFAULT_SETTINGS,
    ...savedSettings,
    // 主题以 settings.themes 为唯一权威源：必须用 Array.isArray 区分「空数组（合法，保留）」与
    // 「字段缺失（回退默认）」。2026-09-29 起默认主题已清空（DEFAULT_SETTINGS.themes=[]），
    // 因此缺失时回退为空而非示例主题；新主题一律由用户在设置页/高级管理新增。
    themes: Array.isArray(savedSettings.themes) ? savedSettings.themes : DEFAULT_SETTINGS.themes
  }
  const normalized = normalizePluginSettings(merged)
  // 唯一加载入口：把「命名空间标签根」推给展示层（只影响标签树展示，不改块数据）
  configureTagNamespaces(normalized.tagNamespaceRoots)
  return normalized
}

export async function saveSettings(plugin: Plugin, settings: PluginSettings): Promise<void> {
  // 任何保存路径都同步展示层配置；订阅者会在变更时重绘
  configureTagNamespaces(settings.tagNamespaceRoots)
  await savePluginDataLocked(plugin, SETTINGS_KEY, settings)
}

export async function loadBlockIndex(plugin: Plugin): Promise<BlockIndex[]> {
  const data = await loadDataCached(plugin)
  return data?.[INDEX_KEY] || []
}

export async function saveBlockIndex(plugin: Plugin, index: BlockIndex[]): Promise<void> {
  await savePluginDataLocked(plugin, INDEX_KEY, index)
}

export async function loadScanRecords(plugin: Plugin): Promise<Record<string, FileScanRecord>> {
  const data = await loadDataCached(plugin)
  return normalizeScanRecords(data?.[SCAN_RECORDS_KEY] || {})
}

/**
 * 收集 vault 中现存的 markdown 文件路径，用于清理 scan-records 里的僵尸记录
 * （文件改名 / 移动 / 删除后留下的旧路径，会虚占配额）。
 * 取不到 app/vault 时返回空集 —— 不清僵尸、保留旧行为，不让边界情况中断保存。
 */
function collectLiveMarkdownPaths(plugin: Plugin): Set<string> {
  try {
    const files = plugin.app?.vault?.getMarkdownFiles?.()
    if (!files) return new Set()
    return new Set(files.map(f => f.path))
  } catch {
    return new Set()
  }
}

function cleanExpiredRecords(records: Record<string, FileScanRecord>, limit: number): Record<string, FileScanRecord> {
  const expiryTime = Date.now() - CACHE_EXPIRY_DAYS * 24 * 60 * 60 * 1000
  const cleaned: Record<string, FileScanRecord> = {}
  
  const sortedEntries = Object.entries(records)
    .sort((a, b) => b[1].scanTime - a[1].scanTime)
  
  let count = 0
  for (const [path, record] of sortedEntries) {
    if (count >= limit) break
    if (record.scanTime >= expiryTime) {
      cleaned[path] = record
      count++
    }
  }
  
  return cleaned
}

export async function saveScanRecords(plugin: Plugin, records: Record<string, FileScanRecord>): Promise<void> {
  // 清僵尸：移除 vault 中已不存在的文件路径，避免旧路径虚占 scan-records 配额
  const livePaths = collectLiveMarkdownPaths(plugin)
  const pruned = livePaths.size > 0
    ? Object.fromEntries(Object.entries(records).filter(([p]) => livePaths.has(p)))
    : records
  const limit = (plugin.settings as PluginSettings | undefined)?.scanRecordsLimit || DEFAULT_SCAN_RECORDS_LIMIT
  const cleanedRecords = cleanExpiredRecords(pruned, limit)
  await savePluginDataLocked(plugin, SCAN_RECORDS_KEY, cleanedRecords)
}

/**
 * 后台补齐旧缓存中缺失的 ctime（文件创建时间）
 * 遍历已有扫描记录，对缺失 ctime 的文件异步读取 stat 补全
 */
export async function backfillScanCtime(plugin: Plugin): Promise<void> {
  const records = await loadScanRecords(plugin)
  let hasChanges = false
  
  for (const [path, record] of Object.entries(records)) {
    if (record.ctime) continue

    // 单条记录异常（文件已删除 / 无 stat 等）不应中断整批补齐
    try {
      const file = plugin.app.vault.getAbstractFileByPath(path)
      if (file instanceof TFile) {
        record.ctime = file.stat.ctime
        hasChanges = true
      }
    } catch (e) {
      // 跳过该文件，继续补齐其余记录
      swallow('core/storage:silent', e)
    }
    // 分片处理，避免阻塞事件循环
    await new Promise(r => setTimeout(r, 0))
  }
  
  if (hasChanges) {
    await saveScanRecords(plugin, records)
  }
}

export async function loadBlockData(plugin: Plugin): Promise<Record<string, Partial<HighlightBlock>>> {
  const data = await loadDataCached(plugin)
  return data?.[BLOCK_DATA_KEY] || {}
}

export async function saveBlockData(plugin: Plugin, blockData: Record<string, Partial<HighlightBlock>>): Promise<void> {
  await savePluginDataLocked(plugin, BLOCK_DATA_KEY, blockData)
}

export async function scanFileForBlocks(app: App, file: TFile, existingData?: Record<string, Partial<HighlightBlock>>): Promise<HighlightBlock[]> {
  if (!file) {
    return []
  }
  
  if (!(file instanceof TFile)) {
    return []
  }
  
  if (file.extension !== 'md') {
    return []
  }
  
  const blocks: HighlightBlock[] = []
  let content: string
  try {
    content = await app.vault.read(file)
  } catch (error) {
    return []
  }

  // 不依赖 metadataCache.sections 判断（源编辑后缓存可能滞后/重算中，
  // 误判为“无 callout”而漏扫，导致直接写源码的改动无法同步到视图）。
  // 改为直接基于文件原始内容判断是否含高亮块语法。
  if (!/>\s*\[!highlight/.test(content)) {
    return []
  }
  
  const lines = content.split('\n')
  const skip = buildNonContentMask(lines)

  // H10（2026-10-14）：排除围栏代码块 / HTML 注释内的 `> [!highlight`，
  // 否则用户在代码块里贴 callout 示例会被当成真实高亮块，产出幽灵块。
  //
  // 用预计算 mask 而不是就地维护 inFence 状态：块的 endJ 会越过尾随空行，
  // 有可能正好把围栏起始行「吞掉」（`i = endJ` 后再 i++ 直接跳过它），
  // 状态法随之失步 → 围栏里的示例被索引成块、其锚点还会被上一个缺锚点块偷走。
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (skip[i]) { i++; continue }

    if (line.trim().startsWith('> [!highlight')) {
      let calloutLines: string[] = []
      let j = i
      let endJ = i
      // 当前块的嵌套深度（前导 `>` 个数）；仅当遇到「同级或更浅」的高亮块才视为下一个块起点，
      // 更深层的嵌套高亮块（> > [!highlight]）视作本块内容，避免外层块被截断丢失锚点。
      const baseDepth = calloutDepth(line)

      // 严格收集 callout 内容行：仅接受 > 行、空行、%% 注释包裹行。
      // 锚点 > ^hl-xxx 现在在 callout 内部（带 > 前缀），在循环内一并收集；
      // 下方「锚点前瞻」用于向后兼容外部旧格式 ^hl-xxx 锚点。
      while (j < lines.length) {
        // 围栏/注释行永不属本块，碰到即停（否则会把围栏起始行吞掉，导致后续 fence 失步）
        if (skip[j]) break
        const t = lines[j].trim()
        // 仅接受严格块注释行（整行 %%...%% 包裹），避免把任意以 %% 开头的
        // 代码/CSV 行误并入 callout 内容（隐患A 修复）
        const isBlockComment = /^%%[\s\S]*%%$/.test(t)
        if (t.startsWith('>') || t === '' || isBlockComment) {
          // 遇到「同级/更浅」高亮块的开头：当前行属于下一个块，不纳入本块；
          // 更深层的嵌套高亮块仍属本块内容，继续收集。
          if (j > i && t.startsWith('> [!highlight') && calloutDepth(lines[j]) <= baseDepth) {
            break
          }
          calloutLines.push(lines[j])
          j++
        } else {
          break
        }
      }
      endJ = j

      // 锚点前瞻：从 callout 之后一直寻找 ^hl- 锚点行，直到文件末尾或遇到
      // 「同级/更浅」的下一个「> [!highlight」（避免误吞其它高亮块的锚点）。
      // 注意：不设固定行数上限——否则用户在 callout 正文与锚点间插入较多
      // 内容时，锚点会被漏掉，导致该块无法被索引、删除时提示「找不到起始位置」。
      let anchorIdx = -1
      for (let k = endJ; k < lines.length; k++) {
        // 跳过围栏/注释：示例里的 ^hl-xxx 不能被当成本块的锚点，
        // 否则缺锚点的块会「盗用」下方示例的 id，变成一个 id 指向代码块的幽灵块。
        if (skip[k]) continue
        const t = lines[k].trim()
        if (t.startsWith('> [!highlight') && calloutDepth(lines[k]) <= baseDepth) break
        if (RE_BLOCK_ID.test(t)) {
          anchorIdx = k
          break
        }
      }
      if (anchorIdx !== -1) {
        calloutLines.push(lines[anchorIdx])
        endJ = anchorIdx + 1
      }

      const calloutText = calloutLines.join('\n')
      const block = parseCalloutToBlock(calloutText, normalizePath(file.path), i)

      if (block) {
        // 使用 metadataCache 增强标签（Obsidian 官方索引）
        enrichBlockTagsFromCache(block, app)
        const existing = existingData?.[block.id] || {}
        // 用户真填的标题：data.json 优先，其次 markdown 内联字段（旧格式）。
        // 两者都空 → 才用正文首行兜底，并打上 titleAuto 标记供治理/筛选层区分。
        const userTitle = existing.title || block.title || ''
        blocks.push({
          ...block,
          fileModifiedAt: file.stat.mtime,
          // 标题 / 备注**只存在插件数据里**（markdown 里没有对应标记，见 blockToCallout 注释）：
          // 重扫时必须以缓存为准，否则每次自动重扫都会把用户填的标题抹掉。
          // 标题兜底下沉到合并层（2026-10-22）：markdown 里没有标题标记，只有插件数据有。
          // 若这里不兜底，block.title 永远是空 → 「只看无标题」筛子恒真、按标题搜索恒不中、
          // noTitleCount 统计恒等于全量、镜像快照 title 全空、ResidentCard 永远提示「设置标题」。
          // 用户真填了标题时 existing.title 优先；清空标题保存 → existing.title 为空 → 自动回到兜底。
          // 治理/筛选层判断「用户是否真设了标题」用 hasUserTitle()，它会把兜底值识别出来。
          title: userTitle || deriveFallbackTitle(block.content),
          titleAuto: !userTitle,
          note: existing.note || block.note || '',
          // 正文指纹：id 对不上时按内容找回同一块的钥匙（见 BlockService 指纹兜底）
          contentHash: existing.contentHash || contentFingerprint(block.content),
          createdAt: existing.createdAt || block.createdAt || Date.now(),
          copiedCount: existing.copiedCount || 0,
          lastCopiedAt: existing.lastCopiedAt || null,
          isFavorite: existing.isFavorite || false,
          updatedAt: existing.updatedAt || block.createdAt || Date.now(),
          lastAccessedAt: existing.lastAccessedAt || null,
          userRating: existing.userRating || undefined,
          diary: existing.diary || [],
          lifeEvents: existing.lifeEvents || [],
        })
      }
      i = endJ
    }

    // 修复相邻 callout 漏扫（off-by-one）：收集循环在「下一个 callout 起始行」break 时，
    // endJ 已指向该 callout 起始行。若无条件 i++ 会直接跳过它，导致相邻 callout
    // （中间仅空行/注释，如 A→B）的中间接块漏扫。仅当 endJ 指向普通文本（非 callout 起始）
    // 时才 i++ 前进，确保下一个 callout 被外层循环正确处理。
    if (!(lines[i] && lines[i].trim().startsWith('> [!highlight'))) {
      i++
    }
  }

  // 全文件去重：同一锚点（如复制粘贴产生的重复 ^hl-）只保留第一个，
  // 杜绝侧边栏/全局出现重复块。
  const seen = new Set<string>()
  const deduped: HighlightBlock[] = []
  for (const b of blocks) {
    if (seen.has(b.id)) continue
    seen.add(b.id)
    deduped.push(b)
  }
  return deduped
}

export async function scanAllFiles(app: App, existingData?: Record<string, Partial<HighlightBlock>>): Promise<HighlightBlock[]> {
  const t0 = perfNow()
  const blocks: HighlightBlock[] = []
  const files = app.vault.getMarkdownFiles()
  
  try {
    let processed = 0
    for (const file of files) {
      const fileBlocks = await scanFileForBlocks(app, file, existingData)
      blocks.push(...fileBlocks)
      // R11-A：每批让出主线程，避免大库扫描长任务卡 UI
      if (++processed % SCAN_YIELD_CHUNK === 0) {
        await yieldToMain()
      }
    }
    return blocks
  } finally {
    // 计时点：区分「全量遍历」与「增量扫描」，并给出实际扫了多少文件
    markPerf('扫描·全量遍历', perfNow() - t0, `${files.length} 个文件`)
  }
}

export async function scanModifiedFiles(plugin: Plugin, existingBlocks: HighlightBlock[]): Promise<{ updated: HighlightBlock[], removed: string[] }> {
  const t0 = perfNow()
  const records = await loadScanRecords(plugin)
  const blockData = await loadBlockData(plugin)
  const files = plugin.app.vault.getMarkdownFiles()
  // 诊断用：记录「加载进来时」的记录总数（循环会往 records 补新条目，结尾再统计就不准了）
  const loadedRecords = Object.keys(records || {}).length
  
  const updatedBlocks: HighlightBlock[] = []
  const removedBlockIds: string[] = []
  
  const currentFilePaths = new Set<string>()
  
  // R11-B：按 filePath 预索引，避免循环内 existingBlocks.filter 退化为 O(N×M)
  const blocksByPath = new Map<string, HighlightBlock[]>()
  for (const b of existingBlocks) {
    const p = normalizePath(b.filePath || '')
    const arr = blocksByPath.get(p)
    if (arr) arr.push(b)
    else blocksByPath.set(p, [b])
  }
  
  let processed = 0
  let rescanned = 0 // 实际重扫的文件数：接近 files.length 时说明 scan-records 失效、已退化为全量
  let noRecord = 0 // 完全没有扫描记录（记录丢失 / 键不匹配）
  let staleRecord = 0 // 有记录，但 mtime 已推进（正常改动，或整库 mtime 被同步工具刷新）
  for (const file of files) {
    // R11-A：与 scanAllFiles 对齐，长循环每批让出主线程，避免大库增量扫描卡 UI
    if (++processed % SCAN_YIELD_CHUNK === 0) {
      await yieldToMain()
    }
    const normalizedPath = normalizePath(file.path)
    currentFilePaths.add(normalizedPath)
    
    const record = records[normalizedPath]
    const fileModifiedAt = file.stat.mtime
    
    // R11-B：O(1) 取该文件已有块（原为循环内 filter，万级时亿级比较）
    const existingFileBlocks = blocksByPath.get(normalizedPath) ?? []
    const existingBlockIds = new Set(existingFileBlocks.map(b => b.id))
    
    if (!record || record.lastModified + MTIME_TOLERANCE_MS < fileModifiedAt) {
      rescanned++
      if (!record) noRecord++
      else staleRecord++
      const fileBlocks = await scanFileForBlocks(plugin.app, file, blockData)
      updatedBlocks.push(...fileBlocks)
      
      const newBlockIds = new Set(fileBlocks.map(b => b.id))
      const missingOldIds = [...existingBlockIds].filter(id => !newBlockIds.has(id))
      if (missingOldIds.length > 0) {
        // id=容器哲学：本次重扫未产出某旧 id，不等于块被删——可能是嵌套/瞬态导致扫描漏抓。
        // 直接读文件核对锚点 ^<id> 是否仍在：在则保留（交由下一轮校正），不在才真正判删。
        let fileText: string | null = null
        try { fileText = await plugin.app.vault.read(file) } catch { fileText = null }
        const lines = fileText ? fileText.split('\n') : []
        // RH1（2026-11-20）：只有"有主锚点"才算存活。只剩 ^id 而 callout 头
        // 被删掉的孤儿锚点不再是免死金牌——否则视图留着它，下一次编辑会从
        // 这个锚点往上找到上一块的 callout 头，把别人的正文替换掉。
        for (const oldId of missingOldIds) {
          if (!hasOwnedAnchor(lines, oldId)) removedBlockIds.push(oldId)
        }
      }
      
      records[normalizedPath] = {
        filePath: normalizedPath,
        lastModified: fileModifiedAt,
        scanTime: Date.now(),
        ctime: file.stat.ctime
      }
    } else {
      // 【关键修复】此前这里在「该文件上次没扫出块」时会重新读盘解析，
      // 而库里绝大多数文件本来就不含高亮块（实测 562 个文件中仅约 30 个含块），
      // 于是每轮启动都把 500+ 个无块文件重新读盘解析一遍 —— 增量扫描名存实亡，
      // 实测启动扫描 9.25s 几乎全部耗在这里。
      // mtime 未变 ⇒ 文件内容未变 ⇒ 上次「无块」的结论依然成立，无需读盘。
      if (existingFileBlocks.length > 0) {
        updatedBlocks.push(...existingFileBlocks)
      }
      // 无块文件时什么都不做：沿用「无块」结论，不读盘、也不刷新记录
    }
    
    // R11-A：每批让出主线程，避免大库扫描长任务卡 UI
    if (++processed % SCAN_YIELD_CHUNK === 0) {
      await yieldToMain()
    }
  }
  
  for (const block of existingBlocks) {
    // BUG 修复：currentFilePaths 存的是 normalizePath(file.path)（正斜杠相对路径），
    // 而 block.filePath 来自历史缓存/旧格式，可能未经归一化（反斜杠、前导斜杠等）。
    // 直接 .has(block.filePath) 会把「路径写法不一致」误判成「文件已被删除」，
    // 进而被上层从 updated 里过滤掉 —— 表现为**块在视图中整体消失**（数据其实还在）。
    // 这里两侧统一归一化后再比较。
    if (!currentFilePaths.has(normalizePath(block.filePath || ''))) {
      removedBlockIds.push(block.id)
    }
  }
  
  await saveScanRecords(plugin, records)
  // 计时点：重扫比例是启动扫描成本的关键指标 —— 接近 1:1 说明 scan-records 失效、已退化成全量
  markPerf(
    '扫描·增量',
    perfNow() - t0,
    `重扫 ${rescanned}/${files.length}（无记录 ${noRecord} · 已过期 ${staleRecord} · 载入记录 ${loadedRecords} 条）`
  )
  
  return { updated: updatedBlocks, removed: removedBlockIds }
}

export async function scanSingleFile(plugin: Plugin, file: TFile, existingData?: Record<string, Partial<HighlightBlock>>): Promise<HighlightBlock[]> {
  if (file.extension !== 'md') {
    return []
  }
  return scanFileForBlocks(plugin.app, file, existingData)
}

// ==================== 缺陷高亮块检测（无锚点 callout）====================

/**
 * 一个「缺陷高亮块」：文档中写了 `> [!highlight...]` callout，
 * 但缺少 `^hl-` 锚点（且无 `[id:: hl-xxx]` 兜底），
 * 因此 parseCalloutToBlock 返回 null —— 它对所有视图与缓存完全隐形，
 * 既不产块、也不会被 validateCache 抓到。
 */
export interface DefectiveCallout {
  filePath: string
  fileName: string
  /** callout 起始行（0 基） */
  startLine: number
  /** callout 内容收集结束行（0 基，锚点应插入此处之前） */
  endLine: number
  /** 预览文本（首行标题/正文，截断） */
  preview: string
}

/**
 * 复用与 scanFileForBlocks 完全一致的 callout 收集 + 锚点前瞻逻辑，
 * 返回从 startIdx 开始的一个 callout 的收集范围与解析文本。
 * 调用前需确保 lines[startIdx] 是 `> [!highlight` 开头。
 */
function collectCalloutFrom(lines: string[], startIdx: number, skip?: boolean[]): {
  calloutLines: string[]
  endJ: number
  hasAnchor: boolean
} {
  const calloutLines: string[] = []
  let j = startIdx
  const baseDepth = calloutDepth(lines[startIdx])
  // 围栏 / HTML 注释行（可由调用方传入，避免每个块都重算一遍全文件）
  const mask = skip ?? buildNonContentMask(lines)
  while (j < lines.length) {
    const t = lines[j].trim()
    const isBlockComment = /^%%[\s\S]*%%$/.test(t)
    if (t.startsWith('>') || t === '' || isBlockComment) {
      // 仅「同级/更浅」高亮块视为下一个块起点；更深嵌套高亮块属本块内容
      if (j > startIdx && t.startsWith('> [!highlight') && calloutDepth(lines[j]) <= baseDepth) break
      calloutLines.push(lines[j])
      j++
    } else {
      break
    }
  }
  let endJ = j

  let hasAnchor = false

  // 先检查 callout 内部是否已有锚点（锚点 > ^hl-xxx 在 callout 内部格式）
  for (const l of calloutLines) {
    const stripped = l.trim().replace(/^> ?/, '')
    if (RE_BLOCK_ID.test(stripped)) { hasAnchor = true; break }
  }

  // 再检查 callout 外部后续行是否有旧格式锚点 ^hl-xxx（向后兼容）
  if (!hasAnchor) {
    const anchorWindow = Math.min(endJ + 8, lines.length)
    for (let k = endJ; k < anchorWindow; k++) {
      if (mask[k]) continue   // 示例里的锚点不算本块的
      const t = lines[k].trim()
      if (t.startsWith('> [!highlight') && calloutDepth(lines[k]) <= baseDepth) break
      if (RE_BLOCK_ID.test(t)) {
        calloutLines.push(lines[k])
        endJ = k + 1
        hasAnchor = true
        break
      }
    }
  }

  return { calloutLines, endJ, hasAnchor }
}

/**
 * 标出「不是真实内容」的行：围栏代码块（``` / ~~~）与 HTML 注释（<!-- -->）。
 *
 * 为什么需要：scanFileForBlocks 一直跳过这两类区域，但缺陷块 / 破损块扫描没有 —— 于是
 * 用户在笔记里贴一段 callout 示例（或注释里留一段），会被报成「缺陷高亮块」，
 * 「一键补锚点」还会往代码围栏里插 `^hl-xxx`，把示例改坏。
 * 三处扫描必须用同一套口径，否则「索引里没有、缺陷里却有」的错觉必然出现。
 */
function buildNonContentMask(lines: string[]): boolean[] {
  const skip = new Array<boolean>(lines.length).fill(false)
  let inFence = false
  let inHtmlComment = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence
      skip[i] = true
      continue
    }
    if (inFence) { skip[i] = true; continue }
    if (!inHtmlComment && line.includes('<!--')) {
      inHtmlComment = !line.includes('-->')
    } else if (inHtmlComment && line.includes('-->')) {
      inHtmlComment = false
    }
    if (inHtmlComment) { skip[i] = true; continue }
  }
  return skip
}

/**
 * 扫描单个文件中的缺陷高亮块（无法解析为块的 highlight callout）。
 */
export async function scanDefectiveCalloutsInFile(app: App, file: TFile): Promise<DefectiveCallout[]> {
  if (!(file instanceof TFile) || file.extension !== 'md') return []

  // 快速排除：无 callout 的文件直接跳过（与 scanFileForBlocks 一致）
  const fileCache = app.metadataCache.getFileCache(file)
  if (fileCache?.sections && !fileCache.sections.some(s => s.type === 'callout')) {
    return []
  }

  let content: string
  try {
    content = await app.vault.read(file)
  } catch {
    return []
  }

  const lines = content.split('\n')
  const defects: DefectiveCallout[] = []
  const normalized = normalizePath(file.path)
  const skip = buildNonContentMask(lines)

  let i = 0
  while (i < lines.length) {
    // 围栏 / HTML 注释里的 callout 是示例，不是缺陷块
    if (skip[i]) { i++; continue }
    if (lines[i].trim().startsWith('> [!highlight')) {
      const { calloutLines, endJ } = collectCalloutFrom(lines, i, skip)
      const calloutText = calloutLines.join('\n')
      const block = parseCalloutToBlock(calloutText, normalized, i)
      if (!block) {
        // 预览：取 callout 内首个非类型行的文本
        const previewSrc = calloutLines
          .map(l => l.replace(/^>\s?/, '').trim())
          .filter(l => l && !l.startsWith('[!highlight'))
          .join(' ')
        defects.push({
          filePath: normalized,
          fileName: file.name,
          startLine: i,
          endLine: endJ,
          preview: previewSrc.slice(0, 60) || '（空高亮块）'
        })
      }
      i = endJ
      // 与 scanFileForBlocks 同一处 off-by-one 防护：endJ 可能正指向「下一个紧邻的 callout」起始行，
      // 无条件 i++ 会把它跳过 —— 于是相邻块里的缺陷永远报不出来。
      if (lines[i] && lines[i].trim().startsWith('> [!highlight')) continue
    }
    i++
  }

  return defects
}

/**
 * 扫描全库缺陷高亮块。
 */
export async function scanDefectiveCallouts(app: App): Promise<DefectiveCallout[]> {
  const files = app.vault.getMarkdownFiles()
  const all: DefectiveCallout[] = []
  for (const file of files) {
    const defects = await scanDefectiveCalloutsInFile(app, file)
    all.push(...defects)
  }
  return all
}

/**
 * 批量为缺陷高亮块补锚点。按文件分组、行号降序插入，避免行号错位。
 * 每个文件重新读取并重新扫描，确保基于最新内容定位。
 * 返回成功补齐的数量与错误列表。
 */
export async function fixDefectiveCallouts(app: App): Promise<{ fixed: number; errors: string[] }> {
  const errors: string[] = []
  let fixed = 0

  const files = app.vault.getMarkdownFiles()
  for (const file of files) {
    let defects: DefectiveCallout[]
    try {
      defects = await scanDefectiveCalloutsInFile(app, file)
    } catch (e) {
      errors.push(`${file.name}: 扫描失败`)
      continue
    }
    if (defects.length === 0) continue

    try {
      await withFileWriteLock(file.path, async () => {
        // v2026.11.03：读盘与写入都在锁内，且**锁内重新扫描**拿最新行号 ——
        // 旧实现先读盘（锁外）再进锁写入，两者之间的外部改动会让行号漂移，
        // 锚点可能被插到**错误的位置**（插到别的 callout 里），把示例/正文改坏。
        const fresh = await scanDefectiveCalloutsInFile(app, file)
        if (fresh.length === 0) return
        const content = await app.vault.read(file)
        const lines = content.split('\n')
        // 降序插入，靠后的先插不影响靠前的行号
        const sorted = [...fresh].sort((a, b) => b.endLine - a.endLine)
        for (const d of sorted) {
          if (d.endLine < 0 || d.endLine > lines.length) continue
          const anchor = `^${generateBlockId()}`
          lines.splice(d.endLine, 0, anchor)
          fixed++
        }
        await app.vault.modify(file, lines.join('\n'))
      })
    } catch (e) {
      errors.push(`${file.name}: 写入失败`)
    }
  }

  return { fixed, errors }
}

// ==================== 破损内容块检测（有锚点但内容异常）====================
/**
 * 一个「破损高亮块」：文档中写了 `> [!highlight…]` callout 且有 `^hl-` 锚点，
 * 因此被正常解析为块、对所有视图可见，但**正文内容为空或极短**——
 * 通常是编辑截断、嵌套错乱或被外部工具破坏所致。它不像缺陷块（无锚点）
 * 那样对缓存隐形，反而会作为"空块"出现在各视图，需要单独审计。
 */
export interface BrokenBlock {
  filePath: string
  fileName: string
  /** callout 起始行（0 基） */
  startLine: number
  /** callout 收集结束行（0 基，含锚点），用于删除时整段切除 */
  endLine: number
  blockId: string
  preview: string
  reason: 'empty' | 'short'
}

/** 扫描单文件中的破损高亮块（有锚点但内容空/过短）。 */
export async function scanBrokenBlocksInFile(app: App, file: TFile): Promise<BrokenBlock[]> {
  if (!(file instanceof TFile) || file.extension !== 'md') return []

  const fileCache = app.metadataCache.getFileCache(file)
  if (fileCache?.sections && !fileCache.sections.some(s => s.type === 'callout')) return []

  let content: string
  try {
    content = await app.vault.read(file)
  } catch {
    return []
  }

  const lines = content.split('\n')
  const broken: BrokenBlock[] = []
  const normalized = normalizePath(file.path)
  const skip = buildNonContentMask(lines)

  let i = 0
  while (i < lines.length) {
    // 围栏 / HTML 注释里的 callout 是示例，不是破损块
    if (skip[i]) { i++; continue }
    if (lines[i].trim().startsWith('> [!highlight')) {
      const { calloutLines, endJ, hasAnchor } = collectCalloutFrom(lines, i, skip)
      if (hasAnchor) {
        const block = parseCalloutToBlock(calloutLines.join('\n'), normalized, i)
        if (block) {
          const text = (block.content || '').replace(/\s/g, '')
          if (text.length === 0) {
            broken.push({
              filePath: normalized, fileName: file.name, startLine: i, endLine: endJ,
              blockId: block.id, preview: block.title || '（无标题的空块）', reason: 'empty'
            })
          } else if (text.length <= 2) {
            broken.push({
              filePath: normalized, fileName: file.name, startLine: i, endLine: endJ,
              blockId: block.id, preview: (block.title + ' ' + block.content).trim().slice(0, 40),
              reason: 'short'
            })
          }
        }
      }
      i = endJ
      // 同 scanFileForBlocks：endJ 可能指向紧邻的下一个 callout 起始行，别把它跳过
      if (lines[i] && lines[i].trim().startsWith('> [!highlight')) continue
    }
    i++
  }
  return broken
}

/** 扫描全库破损高亮块。 */
export async function scanBrokenBlocks(app: App): Promise<BrokenBlock[]> {
  const files = app.vault.getMarkdownFiles()
  const all: BrokenBlock[] = []
  for (const file of files) {
    all.push(...await scanBrokenBlocksInFile(app, file))
  }
  return all
}



export async function loadMemoryEcoData(plugin: Plugin): Promise<any> {
  const data = await loadDataCached(plugin)
  return data?.[MEMORY_ECO_DATA_KEY] || {}
}

export async function saveMemoryEcoData(plugin: Plugin, data: any): Promise<void> {
  await savePluginDataLocked(plugin, MEMORY_ECO_DATA_KEY, data)
}

// ==================== 新缓存系统函数 ====================

/**
 * 从旧数据迁移到新缓存
 */
export async function migrateToNewCache(plugin: Plugin, allBlocks: HighlightBlock[]): Promise<void> {
  const manager = getCacheManager()
  if (!manager) return

  // 迁移静态块数据
  const cachedBlocks: CachedBlock[] = allBlocks.map(block => ({
    id: block.id,
    content: block.content,
    title: block.title,
    titleAuto: block.titleAuto,
    tags: block.tags,
    theme: block.theme,
    filePath: block.filePath,
    fileName: block.fileName,
    lineNumber: block.lineNumber,
    createdAt: block.createdAt,
    updatedAt: block.updatedAt,
    note: block.note,
    fileModifiedAt: block.fileModifiedAt
  }))

  if (cachedBlocks.length > 0) {
    await manager.updateCachedBlocks(cachedBlocks)
  }

  // 迁移动态数据（已经在 loadDynamicData 时处理）

  // 清理孤儿数据
  await manager.cleanupOrphanData()

  console.log('[HighlightBlocks] 已迁移到新缓存系统')
}

/**
 * 将 HighlightBlock 转换为 CachedBlock
 */
function toCachedBlock(block: HighlightBlock): CachedBlock {
  return {
    id: block.id,
    content: block.content,
    title: block.title,
    titleAuto: block.titleAuto,
    tags: block.tags,
    theme: block.theme,
    filePath: block.filePath,
    fileName: block.fileName,
    lineNumber: block.lineNumber,
    createdAt: block.createdAt,
    updatedAt: block.updatedAt,
    note: block.note,
    fileModifiedAt: block.fileModifiedAt
  }
}

/** 由块数组重建完整 BlocksCache（内存操作，便宜） */
function buildBlocksCache(blocks: HighlightBlock[]): BlocksCache {
  const cachedBlocks = blocks.map(toCachedBlock)
  const cache = getCacheManager()?.getDefaultBlocksCache() ?? {
    version: BLOCKS_CACHE_VERSION,
    lastUpdated: Date.now(),
    files: {} as Record<string, { mtime: number; blockIds: string[] }>,
    blocks: {} as Record<string, CachedBlock>
  }
  cache.blocks = {}
  cache.files = {}
  for (const block of cachedBlocks) {
    cache.blocks[block.id] = block
    if (!cache.files[block.filePath]) {
      cache.files[block.filePath] = {
        mtime: block.updatedAt,
        blockIds: []
      }
    }
    cache.files[block.filePath].blockIds.push(block.id)
  }
  return cache
}

/**
 * 保存扫描后的所有块到新缓存。
 * - 传 dirtyFiles（H1 2026-10-14）：只重写这些文件的独立分片，消除「扫描结束即全量落盘」写放大。
 * - 不传：原行为（整量重写，用于迁徙/未知改动文件等低频或全量场景）。
 */
export async function saveAllBlocksToCache(
  blocks: HighlightBlock[],
  dirtyFiles?: Set<string>,
): Promise<void> {
  // 计时点：非分片模式下这里是「整量重写 13MB 单体缓存」，大库写放大嫌疑点
  return timeAsync('缓存·整量重写', async () => {
    const manager = getCacheManager()
    if (!manager) return
    const cache = buildBlocksCache(blocks)
    if (dirtyFiles && dirtyFiles.size > 0) {
      await manager.saveBlocksCacheDirty(cache, dirtyFiles)
    } else {
      await manager.saveBlocksCache(cache)
    }
  }, blocks.length + ' 块')
}

/**
 * Step3：按文件增量保存——只写该文件的分片（几 KB），跳过 13MB 旧单体整量重写。
 * 用于 refreshFile（单文件扫描/刷新）等高频场景，写放大大幅降低。
 * 注意：读取以分片为准（loadAllCaches 优先分片），单体仅作回滚基线、允许略滞后。
 */
export async function saveFileBlocksToCache(blocks: HighlightBlock[], filePath: string): Promise<void> {
  const manager = getCacheManager()
  if (!manager) return
  await manager.writeShardForPath(buildBlocksCache(blocks), filePath)
}

/**
 * Step3：只写分片、跳过单体整量重写（用于视图编辑回调 onSaveData，拿不到具体文件）。
 * 写所有分片（N×几 KB，远小于 13MB 单体），读以分片为准。
 */
export async function saveBlocksShardsOnly(blocks: HighlightBlock[]): Promise<void> {
  const manager = getCacheManager()
  if (!manager) return
  await manager.writeShardsOnly(buildBlocksCache(blocks))
}

/**
 * 从缓存获取所有块（合并静态和动态数据）
 */
export async function getBlocksFromCache(): Promise<HighlightBlock[]> {
  const manager = getCacheManager()
  if (!manager) return []

  // 走 CacheManager 的记忆化合并（静态缓存 + 动态元数据），
  // 仅首次聚合、之后命中缓存，避免每次启动全量 O(N) 重建
  return manager.getMergedBlocks()
}

// ==================== 流式扫描接口 ====================

import { StreamFileScanner, quickStreamScan } from '../cache/streamParser';

/**
 * 流式扫描单个文件（优化内存使用）
 */
export async function streamScanFile(
  app: App,
  file: TFile,
  existingData?: Record<string, Partial<HighlightBlock>>
): Promise<HighlightBlock[]> {
  return await quickStreamScan(app, file, existingData);
}

/**
 * 流式扫描所有文件（带进度回调）
 */
export async function streamScanAllFiles(
  app: App,
  existingData: Record<string, Partial<HighlightBlock>> | undefined,
  onProgress?: (processed: number, total: number, block: HighlightBlock) => void
): Promise<HighlightBlock[]> {
  const scanner = new StreamFileScanner(app);
  const files = app.vault.getMarkdownFiles();
  const blocks: HighlightBlock[] = [];
  
  for (let i = 0; i < files.length; i++) {
    for await (const block of scanner.scanFile(files[i], existingData)) {
      blocks.push(block);
      onProgress?.(i + 1, files.length, block);
    }
  }
  
  return blocks;
}

/**
 * 检查文件是否需要重新扫描
 */
export async function needsRescan(
  plugin: Plugin,
  file: TFile,
  records: Record<string, FileScanRecord>
): Promise<boolean> {
  const normalizedPath = normalizePath(file.path);
  const record = records[normalizedPath];
  
  if (!record) return true;
  return record.lastModified < file.stat.mtime;
}

/**
 * 增量流式扫描（只扫描变化的文件）
 */
export async function incrementalStreamScan(
  plugin: Plugin,
  existingData: Record<string, Partial<HighlightBlock>>
): Promise<{ updated: HighlightBlock[]; changed: number; total: number }> {
  const files = plugin.app.vault.getMarkdownFiles();
  const records = await loadScanRecords(plugin);
  
  const updated: HighlightBlock[] = [];
  let changed = 0;
  
  for (const file of files) {
    if (await needsRescan(plugin, file, records)) {
      const fileBlocks = await streamScanFile(plugin.app, file, existingData);
      updated.push(...fileBlocks);
      changed++;
      
      // 更新扫描记录
      records[normalizePath(file.path)] = {
        filePath: file.path,
        lastModified: file.stat.mtime,
        scanTime: Date.now(),
        ctime: file.stat.ctime
      };
    }
  }
  
  await saveScanRecords(plugin, records);
  
  return { updated, changed, total: files.length };
}