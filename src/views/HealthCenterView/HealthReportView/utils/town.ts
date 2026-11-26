import { HighlightBlock } from '../../../../types.ts'
import { calculateCompletenessScore, calculateHealthMetrics } from '../../../../core/healthCalculations'
import { communityDistrictName, generateDoorPlate, DoorPlate } from './doorplate'

/**
 * 小镇居民视图·共享数据计算层。
 * 全部为纯函数，输入 blocks / referenceCounts，输出可直接渲染的结构化数据，
 * 供 小镇版图 / 居民群像 / 互助沙龙 / 邻里关系网 四个洛可区块复用。
 */

const MS_PER_DAY = 1000 * 60 * 60 * 24
export const getAgeDays = (b: HighlightBlock): number =>
  Math.floor((Date.now() - (b.createdAt || Date.now())) / MS_PER_DAY)

const getRefCount = (b: HighlightBlock, rc?: Map<string, number>): number =>
  b.id ? (rc?.get(b.id) || 0) : 0

// calculateCompletenessScore 返回 { score, level, missing }；这里要的是分数本身。
// 原写法直接把对象当 number 用，line 77 的 `completeness < 阈值` 恒为 false（needy 角色永远判不出来）。
const getCompleteness = (b: HighlightBlock): number => calculateCompletenessScore(b).score

/* ============ 角色分型 ============ */

export type ResidentRole =
  | 'elder'      // 元老
  | 'star'       // 明星
  | 'lonely'     // 孤独者
  | 'craftsman'  // 匠人
  | 'newcomer'   // 新人
  | 'needy'      // 待助
  | 'scholar'    // 博学
  | 'commoner'   // 普通居民

export interface RoleMeta {
  key: ResidentRole
  label: string
  emoji: string
  /** 角色主题色，用于卡片描边与标签 */
  accent: string
  blurb: string
}

export const ROLE_META: Record<ResidentRole, RoleMeta> = {
  elder:     { key: 'elder',     label: '元老',   emoji: '🏛️', accent: '#8b6f47', blurb: '居住超一年，小镇记忆的守望者' },
  star:      { key: 'star',      label: '明星',   emoji: '🌟', accent: '#c9a227', blurb: '被多篇文档引用，众望所归' },
  lonely:    { key: 'lonely',    label: '孤独者', emoji: '🌙', accent: '#6b7fb0', blurb: '少人问津，渴望一次交谈' },
  craftsman: { key: 'craftsman', label: '匠人',   emoji: '🛠️', accent: '#9c6b4f', blurb: '反复打磨，更新从不间断' },
  newcomer:  { key: 'newcomer',  label: '新人',   emoji: '🌱', accent: '#5a9e6f', blurb: '初来乍到，正打量这座小镇' },
  needy:     { key: 'needy',     label: '待助',   emoji: '🤲', accent: '#c0623f', blurb: '身心欠安或档案不全，正盼人搭把手' },
  scholar:   { key: 'scholar',   label: '博学',   emoji: '📚', accent: '#7c5fa0', blurb: '内容渊博，是一座活图书馆' },
  commoner:  { key: 'commoner',  label: '居民',   emoji: '🏠', accent: '#a98b5e', blurb: '小镇里踏实生活的一份子' },
}

/** 角色分型阈值（集中管理，便于将来微调）。 */
const ROLE_THRESHOLDS = {
  elderDays: 365,        // 居住满一年为元老
  starRefs: 3,           // 被 3+ 篇文档引用为明星
  lonelyDays: 30,        // 满 30 天且无引用为孤独者
  craftsmanUpdates: 5,   // 更新 5+ 次为匠人
  newcomerDays: 7,       // 7 天内入住为新人
  needyCompleteness: 50, // 完整度低于 50 需要搭把手
  needyHealth: 50,       // 或心情健康低于 50 也需关注（对齐设计文档「待助=健康低/完整度低/孤独」）
  scholarWords: 200,     // 内容满 200 字为博学
}

/** 单居民角色分型（按优先级取首个命中）。 */
export function classifyResident(b: HighlightBlock, rc?: Map<string, number>): ResidentRole {
  const age = getAgeDays(b)
  const ref = getRefCount(b, rc)
  const completeness = getCompleteness(b)
  const metrics = calculateHealthMetrics(b, getRefCount(b, rc))
  const wordCount = (b.content || '').length

  if (age >= ROLE_THRESHOLDS.elderDays) return 'elder'
  if (ref >= ROLE_THRESHOLDS.starRefs) return 'star'
  if (ref === 0 && age > ROLE_THRESHOLDS.lonelyDays) return 'lonely'
  if ((b.updateCount || 0) >= ROLE_THRESHOLDS.craftsmanUpdates) return 'craftsman'
  if (age < ROLE_THRESHOLDS.newcomerDays) return 'newcomer'
  if (completeness < ROLE_THRESHOLDS.needyCompleteness || metrics.healthScore < ROLE_THRESHOLDS.needyHealth) return 'needy'
  if (wordCount >= ROLE_THRESHOLDS.scholarWords) return 'scholar'
  return 'commoner'
}

/** 把全部居民按角色分组。返回顺序按 ROLE_META 展示顺序。 */
export function groupByRole(
  blocks: HighlightBlock[],
  rc?: Map<string, number>
): Record<ResidentRole, HighlightBlock[]> {
  const out: Record<ResidentRole, HighlightBlock[]> = {
    elder: [], star: [], lonely: [], craftsman: [],
    newcomer: [], needy: [], scholar: [], commoner: [],
  }
  for (const b of blocks || []) out[classifyResident(b, rc)].push(b)
  return out
}

/* ============ 小镇版图 ============ */

export interface TownDistrict {
  name: string
  population: number
  avgHealth: number
  /** 该社区的街区（门牌街区名，由社区名确定性映射） */
  street: string
  blocks: HighlightBlock[]
  /** 在版图网格中的相对占地（按人口归一化，0~1） */
  footprint: number
}

export const communityStreet = (name: string): string => communityDistrictName(name)

/**
 * 一次性为全部居民计算门牌，供小镇版图 / 居民群像 / 互助沙龙等区块复用，
 * 避免每个胶囊反复排序（generateDoorPlate 内部会对社区成员排序）。
 */
// 函数声明提前定义（hoisting 友好），再用 export 暴露，避免 esbuild minify 时
// 顺序错位导致 import 端拿到 undefined（运行时 `buildAddressBook is not defined`）。
function buildAddressBook(allBlocks: HighlightBlock[]): Map<string, DoorPlate> {
  const map = new Map<string, DoorPlate>()
  for (const b of allBlocks || []) {
    if (b.id) map.set(b.id, generateDoorPlate(b, allBlocks))
  }
  return map
}
export { buildAddressBook }

/** 由社区元数据构建版图地块。 */
export function buildTownMap(
  communities: Array<{ name: string; population: number; avgHealth?: number; blocks?: HighlightBlock[] }>,
  blocks: HighlightBlock[]
): TownDistrict[] {
  const total = communities.reduce((s, c) => s + (c.population || 0), 0) || 1
  return communities
    .map(c => {
      // 归一化社区键：无主题的居民统一归入「无家可归的居民」
      const key = (c.name || '').trim() || '无家可归的居民'
      const communityBlocks = c.blocks || blocks.filter(b => {
        const bk = (b.theme || '').trim() || '无家可归的居民'
        return bk === key
      })
      return {
        name: c.name,
        population: c.population || 0,
        avgHealth: c.avgHealth || 0,
        street: communityStreet(c.name),
        blocks: communityBlocks,
        footprint: (c.population || 0) / total,
      }
    })
    .sort((a, b) => b.population - a.population)
}

/* ============ 互助沙龙 / 市集 ============ */

export interface AidPair {
  needy: HighlightBlock
  needyRole: ResidentRole
  helpers: Array<{ block: HighlightBlock; reason: string; health: number }>
}

/**
 * 待助↔能帮匹配。
 * 需求方：待助 / 孤独者；协助方：同社区或共享标签、健康分高、且自身非待助的居民。
 */
export function buildMutualAid(
  blocks: HighlightBlock[],
  rc?: Map<string, number>,
  limit = 16
): AidPair[] {
  const all = blocks || []
  const needyOnes = all.filter(b => {
    const role = classifyResident(b, rc)
    return role === 'needy' || role === 'lonely'
  })
  const pairs: AidPair[] = []
  for (const needy of needyOnes) {
    const role = classifyResident(needy, rc)
    const ownTags = new Set(needy.tags || [])
    const ownTheme = needy.theme
    const helpers = all
      .filter(h => h.id !== needy.id && classifyResident(h, rc) !== 'needy' && classifyResident(h, rc) !== 'lonely')
      .map(h => {
        const m = calculateHealthMetrics(h, getRefCount(h, rc))
        let reason = ''
        if (ownTheme && h.theme === ownTheme) reason = `同处「${ownTheme}」社区`
        const shared = (h.tags || []).filter(t => ownTags.has(t))
        if (shared.length > 0) reason = reason ? `${reason} · 共聊${shared.join('、')}` : `共享标签${shared.join('、')}`
        const offerTags = (h.tags || []).filter(t => !ownTags.has(t))
        if (!reason && offerTags.length > 0) reason = `可补「${offerTags.slice(0, 2).join('、')}」等方向`
        return { block: h, reason, health: m.healthScore }
      })
      .filter(h => h.reason)
      .sort((a, b) => b.health - a.health)
      .slice(0, 4)
    if (helpers.length > 0) pairs.push({ needy, needyRole: role, helpers })
    if (pairs.length >= limit) break
  }
  return pairs
}

/** 同主题聚合：把共享主题的块聚成「社区」，供互助沙龙给出「互相引用 / 合并去重」建议。
 * 即使没有任何待助/孤独居民，只要同一主题有多块，也能产出有用的连接建议。 */
export interface ThemeCluster {
  theme: string
  members: HighlightBlock[]
  count: number
}
export function buildThemeClusters(blocks: HighlightBlock[], limit = 12): ThemeCluster[] {
  const map = new Map<string, HighlightBlock[]>()
  for (const b of blocks || []) {
    const t = (b.theme || '').trim()
    if (!t) continue
    if (!map.has(t)) map.set(t, [])
    map.get(t)!.push(b)
  }
  return Array.from(map.entries())
    .map(([theme, members]) => ({ theme, members, count: members.length }))
    .filter(c => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

/* ============ 邻里关系网 / 家族图谱 ============ */

export interface FamilyCluster {
  id: number
  members: HighlightBlock[]
  /** 维系该家族的主要纽带（共享主题 / 标签） */
  bond: string
  size: number
}

/** 并查集：以 sameCommunity / commonTag 为边，把居民聚成家族。 */
export function buildFamilies(blocks: HighlightBlock[], limit = 10): FamilyCluster[] {
  const list = (blocks || []).filter(b => b.id)
  const n = list.length
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] } return x }
  const union = (a: number, b: number) => { parent[find(a)] = find(b) }

  const tagsOf = (b: HighlightBlock) => new Set(b.tags || [])
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = list[i], b = list[j]
      const sameCommunity = a.theme && b.theme && a.theme === b.theme
      const commonTag = [...tagsOf(a)].some(t => tagsOf(b).has(t))
      if (sameCommunity || commonTag) union(i, j)
    }
  }

  const groups = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const r = find(i)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r)!.push(i)
  }

  const clusters: FamilyCluster[] = []
  let cid = 0
  for (const idxs of groups.values()) {
    if (idxs.length < 1) continue
    const members = idxs.map(i => list[i])
    // 以出现最多的共享标签 / 主题作为纽带描述
    const tagFreq = new Map<string, number>()
    members.forEach(m => (m.tags || []).forEach(t => tagFreq.set(t, (tagFreq.get(t) || 0) + 1)))
    const themes = new Set(members.map(m => m.theme).filter(Boolean)) as Set<string>
    let bond = ''
    if (themes.size === 1) bond = `同属「${[...themes][0]}」社区`
    else {
      const topTags = [...tagFreq.entries()].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t)
      bond = topTags.length ? `共聊 ${topTags.join('、')}` : '邻里相邻'
    }
    clusters.push({ id: cid++, members, bond, size: members.length })
  }
  // 家族规模降序，孤立 singleton 排在最后
  return clusters.sort((a, b) => b.size - a.size).slice(0, limit)
}
