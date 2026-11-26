/**
 * 矿脉候选采集（D1 · IO 层）
 *
 * 只做三件事：按 mtime 决定哪些文件要重扫 → 切正文段 → 交给 `signals.ts` 打分。
 * **不写任何文件、不自动建块**；产出只是候选列表，由 D2 的视图呈现给用户点选。
 */

import { TFile } from 'obsidian'
import type { App } from 'obsidian'
import type { HighlightBlock } from '../../types'
import { charShingles, jaccardSets, normalizeText } from '../../utils/similarity'
import { isCandidateWorthy, paragraphFingerprint } from './fingerprint'
import { rankCandidatesGraded, type GradingOptions } from './grading'
import { type Candidate, type ParagraphRecord } from './signals'
import {
  computeRichVeins,
  resolveVeinThresholds,
  type VeinFile,
  type Veins,
  type VeinThresholdOverride,
} from './richVeins'
import {
  fileNeedsScan,
  pruneCache,
  upsertFile,
  type CachedParagraph,
  type MineCache,
} from './mineCache'

export interface MiningOptions {
  app: App
  blocks: HighlightBlock[]
  cache: MineCache
  /** 最多扫多少个文件（按最近编辑排序，保护性能） */
  maxFiles?: number
  /** 参与相似度比对的块上限（防 O(n*m) 爆炸） */
  maxBlocksForSimilarity?: number
  /** 路径命中这些正则的文件直接跳过（机器生成的目录：日志 / 模板 / 隐藏目录） */
  excludePathPatterns?: RegExp[]
  /**
   * 块数据版本号（plugin.dataVersion）。传了才能启用 shingles 缓存：
   * 版本不变就复用上次算好的 400 块 shingle 集合，不必每次打开视图都重算一遍。
   * 不传则保持旧行为（每次全算）。
   */
  dataVersion?: number
  /** 进度回调：每处理完一个文件（含缓存跳过/读盘失败）调一次，供视图显示「扫描 123/591」 */
  onProgress?: (done: number, total: number) => void
  /**
   * 每处理多少个文件让出一次事件循环（默认 40）。
   * 全库扫描时 600+ 个 cachedRead 连续 await 会卡住输入，必须分批让出；传 0 关闭（测试用）。
   */
  yieldEvery?: number
  /**
   * 富矿体检阈值覆盖（2026-11-11 HB-10）：留空字段 = 按当前库字数分布自适应。
   * 由视图从设置里透传，这里统一走 `resolveVeinThresholds` 解析，UI 只显示结果。
   */
  vein?: VeinThresholdOverride
  /**
   * 候选分级档位（HB-12 阶段二，2026-11-12）：由视图按「严格 / 均衡 / 宽松」映射成
   * targetCount 与 maxLowConfidence —— 严格档 maxLowConfidence=0 时只留过推荐线的段落。
   */
  grade?: GradingOptions
}

/** 默认排除：插件自己的对话日志、模板目录、以及一切点号开头的隐藏目录 */
export const DEFAULT_EXCLUDE_PATH_PATTERNS: RegExp[] = [
  /(^|\/)\.[^/]+\//,      // .obsidian / .trash / 任意隐藏目录
  /对话记录日志/,          // 本插件的对话日志
  /(^|\/)模板(\/|$)/,      // 模板目录
]

export interface MiningResult {
  /** 默认展示的候选：过推荐线的在前，自动补足的低置信在后 */
  candidates: Candidate[]
  /** 其中过刚性推荐线的条数（candidates 里前 recommendedCount 条） */
  recommendedCount: number
  /** 过刚性线但被 perFileLimit 截断前的段落数 */
  aboveLineCount: number
  /** 本次生效的最低展示分（补了低置信时 < 30） */
  effectiveLine: number
  /** 本次实际重读的文件数 */
  scanned: number
  /** mtime 未变、复用缓存段落的文件数（这些段落照样参与打分） */
  skipped: number
  /** 参与筛选的文件总数（排除机器目录后） */
  total: number
  /** 本次实际覆盖的文件数（<= total；全库扫描时相等） */
  covered: number
  /** 识别出的候选段落总数（未过线前）—— 用于空态诊断「是没段落，还是没达到推荐线」 */
  paragraphs: number
  /** 低置信候选（= candidates 里补足的那部分），供视图打「低置信」角标 */
  lowConfidence: Candidate[]
  /** 兼容旧字段，语义同 lowConfidence */
  nearMiss: Candidate[]
  /** 富矿体检：整篇层面的两个排行（零摘录长文 / 最近在写但摘得少） */
  veins: Veins
  cache: MineCache
}

/** 切段：去 frontmatter、跳过代码围栏与 callout，按空行分段并记录行号 */
export function splitParagraphs(content: string): { text: string; startLine: number; endLine: number }[] {
  const lines = content.split('\n')
  const out: { text: string; startLine: number; endLine: number }[] = []

  let i = 0
  if (lines[0]?.trim() === '---') {
    i = 1
    while (i < lines.length && lines[i].trim() !== '---') i++
    i++
  }

  let inFence = false
  let buf: string[] = []
  let startLine = 0

  const flush = () => {
    if (buf.length > 0) {
      const text = buf.join('\n').trim()
      // 行号用 1-based（与 Obsidian 编辑器行号一致），便于直接展示与跳转
      if (text && isCandidateWorthy(text)) out.push({ text, startLine: startLine + 1, endLine: startLine + buf.length })
      buf = []
    }
  }

  for (; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()

    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      flush()
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (trimmed.startsWith('>')) { flush(); continue }
    if (trimmed === '') { flush(); continue }
    if (trimmed.startsWith('#')) { flush(); continue }

    if (buf.length === 0) startLine = i
    buf.push(line)
  }
  flush()

  return out
}

/** 段落与已有高亮块的最高相似度（块侧 shingles 由调用方预计算） */
export function maxSimilarity(text: string, blockShingles: Set<string>[]): number {
  if (blockShingles.length === 0) return 0
  const shingles = charShingles(normalizeText(text))
  if (shingles.size === 0) return 0
  let best = 0
  for (const bs of blockShingles) {
    const s = jaccardSets(shingles, bs)
    if (s > best) best = s
    if (best >= 0.9) break
  }
  return best
}

/**
 * 块 shingles 的进程内缓存（相似度比对的基准集）。
 *
 * 旧实现每次打开矿脉视图都对前 N 个块重算一遍 `charShingles`，而块数据经常几小时不动，
 * 这部分是纯浪费。缓存键用 `dataVersion:块数`：块内容一变 dataVersion 就 +1，自动失效。
 */
let shinglesCache: { key: string; value: Set<string>[] } | null = null

function getBlockShingles(blocks: HighlightBlock[], key: string, maxBlocks: number): Set<string>[] {
  if (shinglesCache && shinglesCache.key === key) return shinglesCache.value
  const value = blocks
    .slice(0, maxBlocks)
    .map(b => charShingles(normalizeText(b.content ?? '')))
    .filter(s => s.size > 0)
  shinglesCache = { key, value }
  return value
}

/**
 * 给入选候选补回正文：按文件分组，每文件只 `cachedRead` 一次，再按行范围切片。
 * 读失败/文件已删 → 正文留空并附一句提示（不能因此让整轮采集失败）。
 */
async function hydrateTexts(app: App, list: Candidate[]): Promise<void> {
  const byFile = new Map<string, Candidate[]>()
  for (const c of list) {
    if (c.record.text) continue
    const arr = byFile.get(c.record.filePath)
    if (arr) arr.push(c)
    else byFile.set(c.record.filePath, [c])
  }
  for (const [path, group] of byFile) {
    try {
      const file = app.vault.getAbstractFileByPath(path)
      if (!(file instanceof TFile)) {
        for (const c of group) c.record.text = '（文件已不存在）'
        continue
      }
      const lines = (await app.vault.cachedRead(file)).split('\n')
      for (const c of group) {
        const from = Math.max(0, c.record.startLine - 1)
        const to = Math.min(lines.length, c.record.endLine)
        c.record.text = lines.slice(from, to).join('\n')
      }
    } catch {
      for (const c of group) c.record.text = '（正文读取失败）'
    }
  }
}

export async function collectMiningCandidates(opts: MiningOptions): Promise<MiningResult> {
  const { app, blocks, cache } = opts
  // 2026-11-11（HB-01）：旧默认 300 会把 600+ 篇的库砍掉一半，用户看到「只覆盖最近编辑的 300 个」。
  // 0 = 覆盖全库；未变文件不读盘、只从缓存重建候选，所以全库主要成本在首次。
  const maxFiles = opts.maxFiles ?? 0
  const yieldEvery = opts.yieldEvery ?? 40
  const maxBlocks = opts.maxBlocksForSimilarity ?? 400
  const excludes = opts.excludePathPatterns ?? DEFAULT_EXCLUDE_PATH_PATTERNS

  const files: TFile[] = app.vault
    .getMarkdownFiles()
    .filter(f => !excludes.some(re => re.test(f.path)))
    .sort((a, b) => b.stat.mtime - a.stat.mtime)
  const existing = new Set(files.map(f => f.path))

  const perFile = new Map<string, { count: number; backlinks: number }>()
  for (const b of blocks) {
    const cur = perFile.get(b.fileName) ?? { count: 0, backlinks: 0 }
    cur.count += 1
    cur.backlinks += b.referenceCount ?? 0
    perFile.set(b.fileName, cur)
  }

  // shingles 缓存键：块数据版本 + 块数（版本不变即复用；不传 dataVersion 时退化为每次重算）
  const shinglesKey = opts.dataVersion != null
    ? `${opts.dataVersion}:${blocks.length}:${maxBlocks}`
    : `volatile:${Date.now()}`
  const blockShingles = getBlockShingles(blocks, shinglesKey, maxBlocks)

  const records: ParagraphRecord[] = []
  const veinFiles: VeinFile[] = []
  let scanned = 0
  let skipped = 0
  const now = Date.now()

  const targets = maxFiles > 0 ? files.slice(0, maxFiles) : files
  let processed = 0
  /** 三个出口（缓存跳过 / 读盘失败 / 正常扫完）都要报一次，否则进度条会卡在中间 */
  const tick = () => {
    processed++
    opts.onProgress?.(processed, targets.length)
  }

  for (const file of targets) {
    // 全库扫描时每 N 个文件让出一次宏任务：600+ 个连续 await 会卡住输入与滚动（规范 §21）
    if (yieldEvery > 0 && processed > 0 && processed % yieldEvery === 0) {
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    const prev = cache.files[file.path]
    const mtime = file.stat.mtime
    const size = file.stat.size
    const stats = perFile.get(file.path) ?? { count: 0, backlinks: 0 }
    const minutesSinceEdit = mtime > 0 ? (now - mtime) / 60000 : 1e9

    // 未变的文件：不读盘，但**照样从缓存重建候选**（块数/反链/编辑时间用最新值重算，
    // 分数不会因为"文件没动"而过期）。v1 在这里整份跳过，导致第二次打开永远是 0 候选。
    if (!fileNeedsScan(prev, mtime, size)) {
      skipped++
      for (const p of prev.paragraphs) {
        records.push({
          filePath: file.path,
          startLine: p.startLine,
          endLine: p.endLine,
          text: '',                // v4 起缓存不存正文；长度走 textLength，展示时再回读
          textLength: p.textLength ?? 0,
          fingerprint: p.fingerprint,
          fileBlockCount: stats.count,
          minutesSinceEdit,
          maxBlockSimilarity: p.similarity,
          fileBacklinks: stats.backlinks,
        })
      }
      // 富矿体检用缓存里的字数（未变文件不重读也能排）
      veinFiles.push({ path: file.path, words: prev.words ?? 0, blockCount: stats.count, mtime, backlinks: stats.backlinks })
      tick()
      continue
    }

    let content = ''
    try {
      content = await app.vault.cachedRead(file)
    } catch {
      tick()
      continue
    }

    const paragraphs: CachedParagraph[] = []
    const words = content.replace(/\s/g, '').length

    for (const para of splitParagraphs(content)) {
      const fp = paragraphFingerprint(para.text)
      if (!fp) continue
      const similarity = maxSimilarity(para.text, blockShingles)
      const textLength = para.text.trim().length
      paragraphs.push({
        fingerprint: fp,
        startLine: para.startLine,
        endLine: para.endLine,
        textLength,
        similarity,
      })
      records.push({
        filePath: file.path,
        startLine: para.startLine,
        endLine: para.endLine,
        text: para.text,
        textLength,
        fingerprint: fp,
        fileBlockCount: stats.count,
        minutesSinceEdit,
        maxBlockSimilarity: similarity,
        fileBacklinks: stats.backlinks,
      })
    }

    upsertFile(cache, file.path, { mtime, size, blockCount: stats.count, words, paragraphs })
    veinFiles.push({ path: file.path, words, blockCount: stats.count, mtime, backlinks: stats.backlinks })
    scanned++
    tick()
  }

  pruneCache(cache, existing)

  // 一遍算分，产出「推荐 + 低置信」两组。过线不足目标数时自动补 Top N 低置信，
  // 这样默认打开就有内容，而不是让用户去点「放宽推荐线」（HB-01 / Q7）。
  const graded = rankCandidatesGraded(records, opts.grade)
  const candidates: Candidate[] = [...graded.recommended, ...graded.lowConfidence]

  // v4 起缓存不存正文，入选的少量候选按行范围回读一次（每文件只读一次，cachedRead 命中内存缓存）。
  // 打分/排序全程不需要正文 —— 只有最终要展示给用户看的那几条才付这个成本。
  await hydrateTexts(app, candidates)

  // 富矿体检：阈值先按本次扫到的字数分布解析（P90 / P75），设置里有正数则覆盖
  const veinResolved = resolveVeinThresholds(veinFiles, opts.vein)

  return {
    candidates,
    recommendedCount: graded.recommended.length,
    aboveLineCount: graded.aboveLineCount,
    effectiveLine: graded.effectiveLine,
    scanned,
    skipped,
    total: files.length,
    covered: targets.length,
    paragraphs: records.length,
    lowConfidence: graded.lowConfidence,
    nearMiss: graded.lowConfidence,
    veins: computeRichVeins(veinFiles, now, veinResolved.thresholds, veinResolved.source),
    cache,
  }
}
