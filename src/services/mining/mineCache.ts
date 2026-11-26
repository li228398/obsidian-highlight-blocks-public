/**
 * 矿脉扫描缓存（mtime 增量）
 *
 * **v2 修正（2026-10-17）**：v1 只存每文件的段落指纹，导致"未变的文件被整份跳过"，
 * 而候选又需要正文才能展示 —— 结果是第二次打开永远 0 候选。
 * v2 起缓存里**存段落本身**（指纹 + 行范围 + 展示文本 + 与已有块的相似度），
 * 未变的文件不读盘，但候选照样能从缓存里重建（块的上下文每次重算，分数不会过期）。
 *
 * **v4 修正（2026-10-22）**：v3 把整段正文（截断 1000 字）也存进了缓存，
 * 实测 245 个文件把缓存撑到 **11MB** —— 等于把整个库的正文复制了一份放磁盘。
 * 而 Obsidian 的 `cachedRead` 本身就是内存缓存，按行范围回读几乎零成本。
 * v4 起缓存只存**字符数**（打分只需要长度），正文在需要展示时按行范围回读：
 * 打分/排序全程不依赖正文，只有最终入选的少量候选才回读一次（每文件一次）。
 * 版本号 3→4：旧缓存结构不兼容，加载时按空缓存处理（下次打开全量重扫一次）。
 */

export const MINE_CACHE_VERSION = 4

export interface CachedParagraph {
  fingerprint: string
  startLine: number
  endLine: number
  /** 正文字符数（trim 后）：长度信号的依据，替代 v3 的整段 text */
  textLength: number
  /** 与已有高亮块的最高相似度（变了要重算，所以随段落一起存） */
  similarity: number
}

export interface MineFileEntry {
  mtime: number
  size: number
  /** 上次扫时该文件里的高亮块数（仅作参考，实际每次用最新 blocks 重算） */
  blockCount: number
  /** 有效字符数（去空白），供「富矿体检」排行使用；未变文件不重读也能排 */
  words: number
  paragraphs: CachedParagraph[]
}

export interface MineCache {
  version: number
  files: Record<string, MineFileEntry>
  /**
   * 变更计数：每次 upsertFile / pruneCache +1。
   * 用途：`saveCache` 靠它判断「本次有没有真的变过」——没变就跳过写盘。
   * 否则每次打开矿脉视图都会把整份缓存（实测 11MB）重新序列化 + 写一遍，
   * 即使一个文件都没改（同步盘上尤其疼）。
   * 兼容：旧缓存没有该字段时按 0 处理，首次保存必写。
   */
  rev?: number
}

export function emptyCache(): MineCache {
  return { version: MINE_CACHE_VERSION, files: {} }
}

/** 反序列化；任何异常 / 版本不符都退回空缓存（缓存坏了不该阻塞主流程） */
export function loadMineCache(raw: string | null | undefined): MineCache {
  if (!raw) return emptyCache()
  try {
    const parsed = JSON.parse(raw) as MineCache
    if (!parsed || typeof parsed !== 'object' || !parsed.files) return emptyCache()
    if (parsed.version !== MINE_CACHE_VERSION) return emptyCache()
    // v3 → v4 的结构迁移：把旧的整段 text 换成字符数（旧缓存已按版本号被判不兼容，
    // 这里只防御「版本号被外部改成 4 但结构还是 v3」的手改场景）
    for (const key of Object.keys(parsed.files)) {
      const entry = parsed.files[key]
      if (!entry || !Array.isArray(entry.paragraphs)) continue
      entry.paragraphs = entry.paragraphs.map(p => ({
        fingerprint: p.fingerprint,
        startLine: p.startLine,
        endLine: p.endLine,
        textLength: typeof p.textLength === 'number' ? p.textLength : String((p as { text?: string }).text ?? '').trim().length,
        similarity: p.similarity ?? 0,
      }))
    }
    return parsed
  } catch {
    return emptyCache()
  }
}

export function serializeCache(cache: MineCache): string {
  return JSON.stringify(cache)
}

/** 文件是否需要重新扫描（mtime 或 size 变化才算变） */
export function fileNeedsScan(entry: MineFileEntry | undefined, mtime: number, size: number): boolean {
  if (!entry) return true
  return entry.mtime !== mtime || entry.size !== size
}

/** 标记缓存被改动（供 saveCache 的脏检查使用） */
function touch(cache: MineCache): void {
  cache.rev = (cache.rev ?? 0) + 1
}

/** 更新一条文件记录（调用方在扫完该文件后调用） */
export function upsertFile(
  cache: MineCache,
  filePath: string,
  entry: { mtime: number; size: number; blockCount: number; words: number; paragraphs: CachedParagraph[] },
): void {  cache.files[filePath] = {
    mtime: entry.mtime,
    size: entry.size,
    blockCount: entry.blockCount,
    words: entry.words,
    paragraphs: entry.paragraphs,
  }
  touch(cache)
}

/** 清理已不存在文件的记录，防止缓存无限增长 */
export function pruneCache(cache: MineCache, existingFiles: Set<string>): string[] {
  const removed: string[] = []
  for (const key of Object.keys(cache.files)) {
    if (!existingFiles.has(key)) {
      delete cache.files[key]
      removed.push(key)
    }
  }
  if (removed.length > 0) touch(cache)
  return removed
}

/** 新增 / 消失的指纹对比（用于日志与测试） */
export function diffFingerprints(prev: string[], next: string[]): { added: string[]; removed: string[] } {
  const prevSet = new Set(prev)
  const nextSet = new Set(next)
  return {
    added: next.filter(f => !prevSet.has(f)),
    removed: prev.filter(f => !nextSet.has(f)),
  }
}
