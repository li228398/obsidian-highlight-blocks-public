/**
 * 田野牧场（Field Manor）数据模型与纯函数层
 * 从 FieldManorView.tsx 抽取（2026-08-06 重构）：纯类型 + 纯函数，零 React hook、零 IO 依赖。
 */
import type { HighlightBlock, PastureData } from '../types'

// 牧场数据模型（PastureData / WritingStats 及其子类型）已上移至 src/types.ts，
// 此处 re-export 保持对所有 `from '../../components/field-manor/model'` 引用方的兼容。
export type { PastureData, WritingStats, WorkshopRecord, PlannedRef, RipeMark } from '../types'

interface MoodDef { key: string; label: string; emoji: string }
export const MOODS: MoodDef[] = [
  { key: 'excited', label: '兴奋', emoji: '😆' },
  { key: 'happy', label: '开心', emoji: '😄' },
  { key: 'peaceful', label: '平和', emoji: '🧘' },
  { key: 'sad', label: '失落', emoji: '😢' },
  { key: 'tired', label: '疲惫', emoji: '😔' },
  { key: 'irritated', label: '烦躁', emoji: '😤' },
]
export const MOOD_VALENCE: Record<string, number> = { excited: 100, happy: 85, peaceful: 70, sad: 30, tired: 40, irritated: 25 }
export function computeMoodScore(log: { date: string; mood: string }[]): number {
  if (!log.length) return 0
  const recent = log.slice(-30)
  const sum = recent.reduce((s, e) => s + (MOOD_VALENCE[e.mood] ?? 50), 0)
  return Math.round(sum / recent.length)
}
export function moodTrend7(log: { date: string; mood: string }[]): (string | null)[] {
  const out: (string | null)[] = []
  const map = new Map(log.map((e) => [e.date, e.mood]))
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    out.push(map.get(key) ?? null)
  }
  return out
}

// ===== 渔场（Fishery）：内部勘探 —— 桥梁/镜像/回声/钓鱼/鱼缸（渔场设计稿 v2.1，第七模块） =====
export const DEFAULT_SYNONYMS: Record<string, string[]> = {
  history: ['历史', '史学', 'history'],
  philosophy: ['哲学', '哲思', 'philosophy'],
  politics: ['政治', '政论', 'politics'],
  ai: ['人工智能', 'AI', '智能'],
  ml: ['机器学习', 'ml'],
  fashion: ['时尚', '潮流', 'fashion'],
}
export function normalizeTagWith(map: Record<string, string[]>, tag: string): string {
  const t = (tag || '').replace(/^#/, '').trim().toLowerCase()
  for (const std of Object.keys(map)) {
    if (std.toLowerCase() === t) return std
    if ((map[std] || []).some((s) => (s || '').toLowerCase() === t)) return std
  }
  return t
}
export function blockTags(b: HighlightBlock): string[] {
  const raw = (((b as any).tags as string[]) || [])
  return raw.map((t) => (t || '').replace(/^#/, '').trim()).filter(Boolean)
}
export interface FishDiscovery {
  key: string
  kind: 'bridge' | 'mirror' | 'echo'
  a: HighlightBlock
  b: HighlightBlock
  evidence: string
  priority: number
}

/** 知识占卜：从沉睡卡片里按「遗忘度 + 孤儿度」加权随机抽一张 */
export function getOracleCard(blocks: HighlightBlock[], pd: PastureData): HighlightBlock | null {
  const now = Date.now()
  const excluded = new Set<string>([...(pd.archivedIds ?? []), ...(pd.discarded ?? []).map((d) => d.id)])
  const pool = (blocks || []).filter((b) => !excluded.has(b.id))
  if (pool.length === 0) return null
  const plannedSet = new Set<string>((pd.plannedRefs ?? []).map((r) => r.blockId))
  const scored = pool.map((b) => {
    const touched = Math.max(b.fileModifiedAt ?? 0, b.createdAt ?? 0)
    const forget = now - touched
    const orphan = !plannedSet.has(b.id) ? 1 : 0
    const weight = (orphan ? 2 : 0.4) * (1 + forget / (180 * 86400000))
    return { b, weight: weight * (0.6 + Math.random() * 0.8) }
  })
  scored.sort((a, c) => c.weight - a.weight)
  const topN = Math.max(1, Math.floor(scored.length * 0.4))
  return scored[Math.floor(Math.random() * topN)].b
}
/** 每日耕作：挑选一张「被忽视卡」（>30 天未动且未在牧场/收件箱/已抽） */
export function pickTillCard(blocks: HighlightBlock[], pd: PastureData): HighlightBlock | null {
  const now = Date.now()
  const excluded = new Set<string>([
    ...(pd.archivedIds ?? []),
    ...(pd.discarded ?? []).map((d) => d.id),
    ...(pd.pastureIds ?? []),
    ...(pd.fieldPicked ?? []),
    ...(pd.tillCardId ? [pd.tillCardId] : []),
  ])
  const pool = (blocks || []).filter((b) => !excluded.has(b.id) && now - (b.fileModifiedAt ?? b.createdAt ?? 0) > 30 * 86400000)
  if (pool.length === 0) return null
  pool.sort((a, b) => (b.fileModifiedAt ?? b.createdAt ?? 0) - (a.fileModifiedAt ?? a.createdAt ?? 0))
  const topN = Math.max(1, Math.floor(pool.length * 0.3))
  return pool[Math.floor(Math.random() * topN)]
}

// ===== 工坊产物去重（纯函数层，可单测）=====
// 语义分两档，UI 上的处理也必须不同：
//   · 完全重复（原料集一模一样）→ 硬拦截，不给「仍然拼接」
//   · 高度重合（Jaccard ≥ 阈值） → 软提示，用户可确认后继续
export interface ProductLike {
  id?: string
  title?: string
  file?: string
  time?: number
  blockIds?: string[]
}

/** 原料集指纹：与顺序无关，同一批原料恒定得到同一字符串 */
export function productFingerprint(ids: string[]): string {
  return Array.from(new Set((ids || []).filter(Boolean))).sort().join('|')
}

/** 完全重复：历史上已有产物用了完全相同的原料集（返回最早命中的那条） */
export function findExactProduct(history: ProductLike[], ids: string[]): ProductLike | null {
  const sig = productFingerprint(ids)
  if (!sig || !history || !history.length) return null
  for (const rec of history) {
    if (!rec || !rec.blockIds || rec.blockIds.length === 0) continue
    if (productFingerprint(rec.blockIds) === sig) return rec
  }
  return null
}

/** 高度重合：原料集 Jaccard ≥ threshold（默认 0.8），返回重合度最高的一条 */
export function findSimilarProduct(
  history: ProductLike[],
  ids: string[],
  threshold = 0.8,
): { rec: ProductLike; jaccard: number } | null {
  if (!history || !history.length || !ids || !ids.length) return null
  const set = new Set(ids)
  let best: { rec: ProductLike; jaccard: number } | null = null
  for (const rec of history) {
    const rids = rec?.blockIds ?? []
    if (!rids.length) continue
    if (productFingerprint(rids) === productFingerprint(ids)) continue // 完全重复交给 findExactProduct
    const rset = new Set(rids)
    let inter = 0
    set.forEach((x) => { if (rset.has(x)) inter++ })
    const union = set.size + rset.size - inter
    const jac = union ? inter / union : 0
    if (jac >= threshold && (!best || jac > best.jaccard)) best = { rec, jaccard: jac }
  }
  return best
}

/** 已用于产物的原料块 id 集合（工坊口径：只认 workshopHistory，不含引用兜底） */
export function collectWorkshopUsedIds(history: ProductLike[]): Set<string> {
  const s = new Set<string>()
  for (const h of history ?? []) for (const id of h?.blockIds ?? []) if (id) s.add(id)
  return s
}

/** ① 雪球指数：引用图传递闭包算「网络衍生价值」（纯派生，复用估值与已经引用回链图） */
export function computeSnowball(valMap: Map<string, number>, citeMap: Record<string, { back: string[]; out: string[] }> | null, depth = 3, decay = 0.5): { id: string; own: number; snowball: number; direct: number; network: number }[] {
  const ids = [...valMap.keys()]
  const result: { id: string; own: number; snowball: number; direct: number; network: number }[] = []
  for (const x of ids) {
    const visited = new Set<string>([x])
    let frontier = [x]
    let total = 0
    let direct = 0
    for (let d = 1; d <= depth; d++) {
      const next: string[] = []
      for (const cur of frontier) {
        const back = (citeMap && citeMap[cur] && citeMap[cur].back) || []
        for (const y of back) {
          if (visited.has(y)) continue
          visited.add(y)
          const v = valMap.get(y) ?? 0
          total += v * Math.pow(decay, d)
          if (d === 1) direct++
          next.push(y)
        }
      }
      frontier = next
      if (frontier.length === 0) break
    }
    const own = valMap.get(x) ?? 0
    result.push({ id: x, own, snowball: Math.round(own + total), direct, network: visited.size })
  }
  result.sort((a, b) => b.snowball - a.snowball)
  return result
}

export function elapsedDays(at: number, now: number): string {
  if (!at) return '—'
  const diff = Math.max(0, now - at)
  const d = Math.floor(diff / 86400000)
  if (d >= 1) return d + ' 天'
  const h = Math.floor(diff / 3600000)
  if (h >= 1) return h + ' 小时'
  const m = Math.max(1, Math.floor(diff / 60000))
  return m + ' 分钟'
}


