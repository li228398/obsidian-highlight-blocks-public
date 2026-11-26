import { HighlightBlock } from '../types'

/**
 * 溪流与地层：纯函数采样与分组逻辑（零 Obsidian/React 依赖，可单测）。
 * 数据契约：溪流/大海只操作块 id 列表，绝不复制块正文；地层按天分组。
 */

export type StrataRange = 'today' | 'week' | 'fifteen' | 'month' | 'custom'

/** 漫游来源：溪流 = 智能随机（高质量优先）；rain = 降水 = 全库纯随机 */
export type StreamKind = 'stream' | 'rain'

export interface StreamSession {
  date: string        // 本地日期 YYYY-MM-DD（该轮漫游发生的天）
  seed: string        // 抽取种子（每日 seed = 日期串；真随机 = 随机串）
  count: number       // 抽取张数
  blockIds: string[]  // 仅存 id，正文实时从 blocks 取，避免数据膨胀
  kind: StreamKind    // 来源：溪流 / 降水
}

/**
 * 漫游轮次进度（存量阅读去重用）。
 * 溪流 / 降水各持一份独立进度，互不污染——溪流的"已抽"不影响降水的"已抽"。
 * 持久化于 analytics-data.json（与 streamHistory 同文件，仅 id 不复制正文）。
 */
export interface RoamProgress {
  seenIds: string[]   // 本轮已抽过的块 id
  round: number       // 第几轮（从 1 开始）
  updatedAt: number   // 最近一次抽取时间戳（毫秒）
}

/** 新建一份干净的轮次进度（schema guard 的权威来源） */
export function createRoamProgress(): RoamProgress {
  return { seenIds: [], round: 1, updatedAt: 0 }
}

/** 防御式归一化：容忍缺失/类型异常，永远返回可安全使用的进度对象 */
export function normalizeRoamProgress(raw: any): RoamProgress {
  if (!raw || typeof raw !== 'object') return createRoamProgress()
  const seen = Array.isArray(raw.seenIds)
    ? raw.seenIds.filter((x: any) => typeof x === 'string')
    : []
  const round = Number.isFinite(raw.round) && (raw.round as number) >= 1 ? Math.floor(raw.round) : 1
  const updatedAt = Number.isFinite(raw.updatedAt) ? (raw.updatedAt as number) : 0
  return { seenIds: seen, round, updatedAt }
}

/**
 * 轮次制抽取（存量阅读核心）。
 * 从"本轮尚未抽过"的块（补集）中抽取 n 张；抽到的并入 seenIds。
 * 当 seenIds 覆盖「当前 blocks 全集」时，视为本轮结束 → 自动重置（seenIds 清空、round+1），
 * 并从全集重新抽取（起点即新轮次的第一批），保证"每卡抽过一次后完整一轮结束再重来"。
 * @param blocks      全部块（实时）
 * @param progress    旧轮次进度（会被返回的新进度替代）
 * @param n           本次抽取数量
 * @param kind       'stream' = 在补集上套用高质量优先；'rain' = 补集内纯随机
 * @param qualityRatio 仅 stream 用，高质量优先比例
 * @returns { batch, progress } 本次抽到的块 + 更新后的进度（含是否刚完成一轮 didCompleteRound）
 */
export function nextRoamBatch(
  blocks: HighlightBlock[],
  progress: RoamProgress,
  n: number,
  kind: StreamKind = 'rain',
  qualityRatio = 0.6,
): { batch: HighlightBlock[]; progress: RoamProgress; didCompleteRound: boolean } {
  if (blocks.length === 0) return { batch: [], progress: normalizeRoamProgress(progress), didCompleteRound: false }
  const take = n <= 0 ? 0 : Math.max(1, Math.min(n, blocks.length))
  const allIds = new Set(blocks.map(b => b.id))

  // 自愈：剔除已被删除的 id（避免某轮永远差几张抽不完）
  const validSeen = (progress.seenIds ?? []).filter(id => allIds.has(id))
  let round = Math.max(1, progress.round ?? 1)

  // 抽前若已覆盖全集 → 本轮结束，重置进入新轮（此批直接来自全集，等价于新轮起点）
  const hadFullCoverage = validSeen.length >= allIds.size
  let workingSeen: string[]
  if (hadFullCoverage) {
    workingSeen = []
    round += 1
  } else {
    workingSeen = validSeen.slice()
  }

  // 补集：本轮尚未抽过的块
  const pool = blocks.filter(b => !workingSeen.includes(b.id))
  let picked: HighlightBlock[]
  if (kind === 'stream') {
    // 在补集上套用现有高质量优先逻辑
    const isQuality = (b: HighlightBlock) => Boolean(b.isStar || b.isFavorite || (b.userRating ?? 0) >= 3)
    const quality = pool.filter(isQuality)
    const rest = pool.filter(b => !isQuality(b))
    const qTake = Math.floor(take * qualityRatio)
    picked = []
    picked.push(...shuffle(quality, Math.random).slice(0, Math.min(qTake, quality.length)))
    const need = take - picked.length
    if (need > 0) picked.push(...shuffle(rest, Math.random).slice(0, Math.min(need, rest.length)))
    if (picked.length < take) picked.push(...shuffle(pool, Math.random).slice(0, take - picked.length))
    picked = shuffle(picked, Math.random).slice(0, take)
  } else {
    // 降水：补集内纯随机
    picked = shuffle(pool, Math.random).slice(0, take)
  }

  // 把本次抽到的并入 seen
  const newSeen = workingSeen.concat(picked.map(b => b.id))
  // 抽后若覆盖全集 → 标记本轮完成（下一轮将在下次抽取时重置并 round+1）
  const didCompleteRound = newSeen.length >= allIds.size
  const finalProgress: RoamProgress = {
    seenIds: newSeen,
    round,
    updatedAt: Date.now(),
  }
  return { batch: picked, progress: finalProgress, didCompleteRound }
}

/** 把时间戳格式化为本地 YYYY-MM-DD（与插件既有 todayStr 风格一致，避免引入时区依赖）。
 * 对异常/秒级时间戳做防御：返回 'unknown' 作为兜底。
 */
export function dateKeyOf(ts?: number | string): string {
  let n = typeof ts === 'string' ? parseInt(ts, 10) : (typeof ts === 'number' ? ts : NaN)
  if (!Number.isFinite(n) || n <= 0) return 'unknown'
  // 兼容秒级时间戳（某些旧数据可能存的是秒）
  if (n < 1_000_000_000_000) n *= 1000
  const d = new Date(n)
  const y = d.getFullYear()
  // 合理性校验：年份在 2000~2100 之间
  if (y < 2000 || y > 2100) return 'unknown'
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 确定性伪随机：基于字符串 seed 的 xmur3 + sfc32，保证同一天批次稳定 */
function hashSeed(str: string): number {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return h >>> 0
}

function mulberry32(a: number): () => number {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fisher–Yates 洗牌（就地安全副本），rng 提供 [0,1) */
function shuffle<T>(list: T[], rng: () => number): T[] {
  const arr = list.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * 按每日 seed 抽取固定批次：同一天多次调用得到同一批（日更仪式感）。
 * @param blocks 全部块
 * @param dateKey 本地日期 YYYY-MM-DD
 * @param n 抽取数量（<= 总数时截到总数）
 */
export function sampleBySeed(blocks: HighlightBlock[], dateKey: string, n: number): HighlightBlock[] {
  if (blocks.length === 0) return []
  const take = Math.max(1, Math.min(n, blocks.length))
  const rng = mulberry32(hashSeed(`stream:${dateKey}`))
  return shuffle(blocks, rng).slice(0, take)
}

/** 真随机批次：每次调用都可能不同（用于"重新漫游"） */
export function sampleRandom(blocks: HighlightBlock[], n: number): HighlightBlock[] {
  if (blocks.length === 0) return []
  const take = Math.max(1, Math.min(n, blocks.length))
  return shuffle(blocks, Math.random).slice(0, take)
}

/**
 * 降水：全库纯随机漫游。来源不挑质量，完全随机。
 * 是溪流智能随机的"原料池"——溪流可从这个池里筛选高质量卡片。
 */
export function sampleRain(blocks: HighlightBlock[], n: number): HighlightBlock[] {
  return sampleRandom(blocks, n)
}

/**
 * 溪流：智能随机漫游。优先选取"高质量"卡片（星标 / 收藏 / 精华=评分3），
 * 不够则从全库随机（降水式）补足，最后整体洗牌避免头部全是高质量。
 * @param blocks 全部块
 * @param n 抽取数量
 * @param qualityRatio 高质量优先比例（0~1），默认 0.6
 */
export function sampleStream(
  blocks: HighlightBlock[],
  n: number,
  qualityRatio = 0.6,
): HighlightBlock[] {
  if (blocks.length === 0) return []
  const take = Math.max(1, Math.min(n, blocks.length))
  const isQuality = (b: HighlightBlock) => Boolean(b.isStar || b.isFavorite || (b.userRating ?? 0) >= 3)
  const quality = blocks.filter(isQuality)
  const rest = blocks.filter(b => !isQuality(b))
  const qTake = Math.floor(take * qualityRatio)
  const picked: HighlightBlock[] = []
  // 从高质量池取（不足则全取）
  picked.push(...shuffle(quality, Math.random).slice(0, Math.min(qTake, quality.length)))
  // 不足部分从其余随机补足
  const need = take - picked.length
  if (need > 0) {
    picked.push(...shuffle(rest, Math.random).slice(0, Math.min(need, rest.length)))
  }
  // 若高质量池 + 其余仍不足 take（blocks 总数 < take），上面已保证 take<=blocks.length，
  // 但 quality 与 rest 不相交且并集=blocks，故此处必满。仍做一次安全补足：
  if (picked.length < take) {
    const extra = shuffle(blocks, Math.random).slice(0, take - picked.length)
    picked.push(...extra)
  }
  // 整体洗牌，避免"高质量在前"的排列感
  return shuffle(picked, Math.random).slice(0, take)
}

/** 生成一条漫游 session（仅 id，不复制正文） */
export function makeSession(blocks: HighlightBlock[], seed: string, dateKey: string, kind: StreamKind = 'stream'): StreamSession {
  return {
    date: dateKey,
    seed,
    count: blocks.length,
    blockIds: blocks.map(b => b.id),
    kind,
  }
}

/**
 * 大海 FIFO 裁剪：保留最多 limit 条 session，超出删最旧。
 * session 数组约定：index 0 = 最新，末尾 = 最旧（调用方负责 unshift 最新）。
 */
export function pruneStreamHistory(history: StreamSession[], limit: number): StreamSession[] {
  if (limit <= 0) return []
  return history.slice(0, limit)
}

/** 把 session 的 id 列表还原成块（过滤已不存在的 id，避免悬空） */
export function resolveSession(history: StreamSession, blocks: HighlightBlock[]): HighlightBlock[] {
  const byId = new Map(blocks.map(b => [b.id, b]))
  return history.blockIds
    .map(id => byId.get(id))
    .filter((b): b is HighlightBlock => Boolean(b))
}

/**
 * 地层：按天分组并排序。
 * @returns 按时间倒序的天分组（最新一天在前），每天内含按 createdAt 倒序的块。
 */
export interface StrataDayGroup {
  dateKey: string
  count: number
  blocks: HighlightBlock[]
}

/** 为分组选择一个合理时间戳：createdAt 优先，非法则依次 fallback 到 updatedAt/fileModifiedAt/lastModifiedAt。
 * 都非法时返回 0，groupByDay 会把它归到 'unknown' 组。
 */
export function pickStrataTimestamp(b: HighlightBlock): number {
  const candidates = [b.createdAt, b.updatedAt, b.fileModifiedAt, b.lastModifiedAt]
  for (const ts of candidates) {
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
      // 秒级时间戳也接受（dateKeyOf 内部会处理）
      return ts
    }
  }
  return 0
}

export function groupByDay(blocks: HighlightBlock[]): StrataDayGroup[] {
  const map = new Map<string, HighlightBlock[]>()
  for (const b of blocks) {
    const ts = pickStrataTimestamp(b)
    const key = ts > 0 ? dateKeyOf(ts) : 'unknown'
    const arr = map.get(key)
    if (arr) arr.push(b)
    else map.set(key, [b])
  }
  const groups: StrataDayGroup[] = []
  for (const [dateKey, arr] of map) {
    arr.sort((a, b) => pickStrataTimestamp(b) - pickStrataTimestamp(a))
    groups.push({ dateKey, count: arr.length, blocks: arr })
  }
  groups.sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1))
  return groups
}

/** 按范围过滤块（today/week/month/custom[from,to] 毫秒区间） */
export function filterByRange(
  blocks: HighlightBlock[],
  range: StrataRange,
  now: number = Date.now(),
  customFrom?: number,
  customTo?: number,
): HighlightBlock[] {
  if (range === 'today') {
    const start = startOfDay(now)
    return blocks.filter(b => (b.createdAt || 0) >= start)
  }
  if (range === 'week') {
    const start = startOfDay(now) - 6 * 86400000
    return blocks.filter(b => pickStrataTimestamp(b) >= start)
  }
  if (range === 'fifteen') {
    const start = startOfDay(now) - 14 * 86400000
    return blocks.filter(b => pickStrataTimestamp(b) >= start)
  }
  if (range === 'month') {
    const start = startOfDay(now) - 29 * 86400000
    return blocks.filter(b => pickStrataTimestamp(b) >= start)
  }
  // custom
  const from = customFrom ?? 0
  const to = customTo ?? now
  return blocks.filter(b => {
    const t = pickStrataTimestamp(b)
    return t >= from && t <= to
  })
}

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
