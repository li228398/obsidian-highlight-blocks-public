/**
 * 收件箱（Inbox）：聚合「已创建但还没想好怎么分配」的高亮块。
 *
 * 纯逻辑层（零 Obsidian / 零 React），只依赖 schemaGuards，便于单测。
 * 依赖方向：core → core（不 import utils，避免 utils/helpers 的 obsidian 依赖污染）。
 *
 * ★ 铁律：block.theme 可能是数字 / null / 脏字符串，一律经 safeTheme 归一，
 *   绝不对 block.theme 直接 .trim()。
 */
import { CardStatus, HighlightBlock } from '../types'
import { safeCardStatus, safeTags, safeTheme } from './schemaGuards'
// 例外说明：`utils/wordCountCore` 是**零 import** 的纯函数（三插件字数共享件），
// 不引入 obsidian / react，故不破坏本文件「core → core」的依赖约束。
import { countTextWords } from '../utils/wordCountCore'

/** 收件箱主题名：真实写入 settings.themes 的主题，可被分配、改色、删除（非虚拟主题） */
export const INBOX_THEME = '收件箱'

/** 历史兜底显示名：删除主题时曾把内存块改成它，并非真实主题 */
export const LEGACY_UNASSIGNED = '未分类'

export type InboxScope = 'unassigned' | 'inbox' | 'all'

export const INBOX_SCOPE_LABELS: Record<InboxScope, string> = {
  unassigned: '待分配',
  inbox: INBOX_THEME,
  all: '全部',
}

/** 待分配：md 里就是 `> [!highlight]`（无主题后缀），或历史遗留的「未分类」 */
export function isUnassignedBlock(block: unknown): boolean {
  const t = safeTheme(block).trim()
  return t === '' || t === LEGACY_UNASSIGNED
}

/** 已归入收件箱主题 */
export function isInboxBlock(block: unknown): boolean {
  return safeTheme(block).trim() === INBOX_THEME
}

/**
 * 解析卡片状态（C2）：**有显式状态用状态，没有才按主题派生**。
 * 派生规则与老行为一致：待分配 / 已归入收件箱 → inbox，其余 → digested。
 * evergreen / archived 无法派生，只能用户手设。
 */
export function resolveCardStatus(block: unknown): CardStatus {
  const explicit = safeCardStatus((block as { cardStatus?: unknown } | null | undefined)?.cardStatus)
  if (explicit) return explicit
  return isUnassignedBlock(block) || isInboxBlock(block) ? 'inbox' : 'digested'
}

/**
 * 收件箱范围匹配：显式状态优先（用户把它标成"已消化"就不该再占收件箱），
 * 没有状态时走原来的主题派生 —— **老库行为一字不变**。
 */
export function matchesInboxScope(block: unknown, scope: InboxScope): boolean {
  const explicit = safeCardStatus((block as { cardStatus?: unknown } | null | undefined)?.cardStatus)
  if (explicit) return explicit === 'inbox'
  if (scope === 'unassigned') return isUnassignedBlock(block)
  if (scope === 'inbox') return isInboxBlock(block)
  return isUnassignedBlock(block) || isInboxBlock(block)
}

/** 按范围筛选收件箱候选块（脏数组防御：非数组返回空） */
export function filterInboxBlocks(blocks: unknown, scope: InboxScope): HighlightBlock[] {
  const list: HighlightBlock[] = Array.isArray(blocks) ? (blocks as HighlightBlock[]) : []
  return list.filter((b) => matchesInboxScope(b, scope))
}

/** 按状态统计块数（脏数组防御） */
export function countBlocksByStatus(blocks: unknown): Record<CardStatus, number> {
  const list: HighlightBlock[] = Array.isArray(blocks) ? (blocks as HighlightBlock[]) : []
  const out: Record<CardStatus, number> = { inbox: 0, digested: 0, evergreen: 0, archived: 0 }
  for (const b of list) out[resolveCardStatus(b)] += 1
  return out
}

/** 时间戳归一：秒级 / 字符串 / 缺失 / 异常大数 → 毫秒数，非法返回 0 */
export function normalizeInboxTs(v: unknown): number {
  if (v == null) return 0
  const n = typeof v === 'number' ? v : Number(v)
  if (!isFinite(n) || n <= 0) return 0
  // 秒级（< 2001-09-09 的毫秒值）→ 转毫秒
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n)
}

export interface InboxStats {
  /** 当前范围块数 */
  total: number
  /** 全库待分配块数（含已归入收件箱的） */
  unassigned: number
  /** 已归入收件箱主题的数量 */
  inbox: number
  /** 涉及文件数 */
  fileCount: number
  /** 涉及文件名（去重，最多 8 个） */
  fileNames: string[]
  /** 总字数 */
  charTotal: number
  /** 平均字数（0 块时为 0） */
  avgChars: number
  /** 今日新增（按 createdAt） */
  todayCount: number
  /** 近 7 日新增 */
  weekCount: number
  /** 最早 / 最晚创建时间（无有效值时为 null） */
  oldest: number | null
  newest: number | null
  /** 高频标签 top5（脏数据防御后统计） */
  topTags: Array<{ tag: string; count: number }>
  /** 按来源文件聚合的块数 top5 */
  topFiles: Array<{ file: string; count: number }>
  /** 待分配 + 收件箱 的总数（与 scope 无关，用于范围切换徽标） */
  allCount: number
}

/**
 * 粗略字数：中文按字、英文按词、标点空白不计入。
 *
 * 2026-11-16 起计数口径委托三插件共享件 `utils/wordCountCore`，本函数只保留
 * 收件箱卡面需要的 markdown 剥离（代码块 / 行内代码 / 链接 / URL / 语法符号）。
 * 对既有样例数字无影响（`中文五个字符`=6、`hello world`=2、`中英 mixed 混排`=5）。
 */
export function countTextChars(text: unknown): number {
  const s = text == null ? '' : String(text)
  if (!s) return 0
  const cleaned = s
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#>*_~|-]/g, ' ')
  return countTextWords(cleaned)
}

function startOfToday(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function computeInboxStats(blocks: unknown, scope: InboxScope = 'all'): InboxStats {
  const list: HighlightBlock[] = Array.isArray(blocks) ? (blocks as HighlightBlock[]) : []
  const scoped = filterInboxBlocks(list, scope)

  const all = filterInboxBlocks(list, 'all')
  const unassigned = filterInboxBlocks(list, 'unassigned').length
  const inbox = filterInboxBlocks(list, 'inbox').length

  let charTotal = 0
  let todayCount = 0
  let weekCount = 0
  let oldest: number | null = null
  let newest: number | null = null
  const fileSet = new Set<string>()
  const fileCountMap = new Map<string, number>()
  const tagCountMap = new Map<string, number>()

  const today0 = startOfToday()
  const week0 = today0 - 7 * 24 * 3600 * 1000

  for (const b of scoped) {
    charTotal += countTextChars((b as any)?.content)

    const ts = normalizeInboxTs((b as any)?.createdAt)
    if (ts > 0) {
      if (ts >= today0) todayCount++
      if (ts >= week0) weekCount++
      if (oldest == null || ts < oldest) oldest = ts
      if (newest == null || ts > newest) newest = ts
    }

    const fp = (b as any)?.filePath
    const fname = typeof fp === 'string' && fp ? (fp.split('/').pop() || fp) : '（未知文件）'
    fileSet.add(fname)
    fileCountMap.set(fname, (fileCountMap.get(fname) || 0) + 1)

    for (const t of safeTags(b)) {
      const tag = String(t).trim()
      if (!tag) continue
      tagCountMap.set(tag, (tagCountMap.get(tag) || 0) + 1)
    }
  }

  const topTags = Array.from(tagCountMap.entries())
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([tag, count]) => ({ tag, count }))

  const topFiles = Array.from(fileCountMap.entries())
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([file, count]) => ({ file, count }))

  return {
    total: scoped.length,
    unassigned,
    inbox,
    fileCount: fileSet.size,
    fileNames: Array.from(fileSet).slice(0, 8),
    charTotal,
    avgChars: scoped.length ? Math.round(charTotal / scoped.length) : 0,
    todayCount,
    weekCount,
    oldest,
    newest,
    topTags,
    topFiles,
    allCount: all.length,
  }
}

// ══════════════════════════════════════════════════════════════════════════
// 知识债务（Knowledge Debt）：收件箱的轻量治理激励子功能
//
// 定位：收件箱积压的卡若长期缺主题/标签/标题/未评分，就是「知识债务」——
// 越积越多、越老越难消化。债务指数把"最近添加却残缺"的卡量化出来，
// 鼓励你补齐（分配主题 / 加标签 / 写标题 / 评分）即"偿债"。
//
// ★ 口径说明：债务层比 HealthCenter 的健康分更严——这里把「未评分」也计为缺陷。
//   这是刻意区分：#Phase4 的"未评不惩罚"只约束 healthScore 的加权中性（不动），
//   而债务是独立的治理激励层，目的是推动你把卡做到完整，两者互不污染。
//
// 衰减：每张卡的缺陷债务按卡龄半衰期衰减（30 天减半），避免旧债变成无底洞——
//   这也顺手补上了"银行隐喻缺衰变"的老问题（债务会随时间淡出）。
// ══════════════════════════════════════════════════════════════════════════

export type InboxDebtType = 'theme' | 'tag' | 'title' | 'rating'

export interface InboxDebtBreakdown {
  type: InboxDebtType
  icon: string
  label: string
  /** 缺陷卡数（去重计数，一张卡同类型只算一次） */
  count: number
  /** 加权债务合计（含时间衰减） */
  weight: number
}

export interface InboxDebtOffender {
  id: string
  title: string
  debt: number
  defects: InboxDebtType[]
}

export interface InboxDebt {
  /** 加权总债务（保留 1 位小数），总览用 */
  total: number
  /** 近 7 日新增卡产生的债务占比（0-100，整数） */
  recentShare: number
  /** 近 7 日有缺陷的卡数 */
  recentCount: number
  /** 各缺陷类型聚合（固定顺序，便于渲染） */
  byType: InboxDebtBreakdown[]
  /** 轻量分级：good 无债务 / warn 可控 / bad 偏高 */
  level: 'good' | 'warn' | 'bad'
  /** 债务最高的一批卡（按加权降序，最多 5 张），用于"优先处理" */
  topOffenders: InboxDebtOffender[]
}

export const INBOX_DEBT_DEFS: Record<InboxDebtType, { icon: string; label: string }> = {
  theme: { icon: '📂', label: '未分配真实主题' },
  tag: { icon: '🏷', label: '缺标签' },
  title: { icon: '📝', label: '缺标题' },
  rating: { icon: '⭐', label: '未评分' },
}

/** 卡龄半衰期（天）：缺陷债务每过这么久减半 */
const DEBT_HALF_LIFE_DAYS = 30
/** 债务分级阈值（加权总债务）：0=good，<8=warn，≥8=bad */
const DEBT_WARN = 8

function cardDefects(b: HighlightBlock): InboxDebtType[] {
  const defects: InboxDebtType[] = []
  const theme = safeTheme(b).trim()
  // 收件箱虚拟主题 / 未分类 / 空 → 都算"未分配真实主题"
  if (!theme || theme === INBOX_THEME || theme === LEGACY_UNASSIGNED) defects.push('theme')
  if (safeTags(b).length === 0) defects.push('tag')
  if (!(b.title?.trim())) defects.push('title')
  if ((b as any).userRating == null) defects.push('rating')
  return defects
}

export function computeInboxDebt(
  blocks: unknown,
  scope: InboxScope = 'all',
  now: number = Date.now(),
): InboxDebt {
  const list: HighlightBlock[] = filterInboxBlocks(Array.isArray(blocks) ? (blocks as HighlightBlock[]) : [], scope)
  const week0 = now - 7 * 24 * 3600 * 1000
  const byTypeMap = new Map<InboxDebtType, { count: number; weight: number }>()
  let total = 0
  let recentDebt = 0
  let recentCount = 0
  const offenders: InboxDebtOffender[] = []

  for (const b of list) {
    const defects = cardDefects(b)
    if (defects.length === 0) continue
    const ts = normalizeInboxTs((b as any)?.createdAt)
    const ageDays = ts > 0 ? Math.max(0, (now - ts) / 86400000) : 0
    const weight = Math.pow(0.5, ageDays / DEBT_HALF_LIFE_DAYS)
    const cardDebt = defects.length * weight
    total += cardDebt
    if (ts >= week0) { recentDebt += cardDebt; recentCount++ }
    for (const d of defects) {
      const e = byTypeMap.get(d) || { count: 0, weight: 0 }
      e.count++
      e.weight += weight
      byTypeMap.set(d, e)
    }
    offenders.push({ id: (b as any).id, title: (b as any).title || '(无标题)', debt: cardDebt, defects })
  }

  const byType: InboxDebtBreakdown[] = (Object.keys(INBOX_DEBT_DEFS) as InboxDebtType[]).map((type) => {
    const e = byTypeMap.get(type)
    return { type, icon: INBOX_DEBT_DEFS[type].icon, label: INBOX_DEBT_DEFS[type].label, count: e?.count ?? 0, weight: e?.weight ?? 0 }
  })

  const level: InboxDebt['level'] = total === 0 ? 'good' : total < DEBT_WARN ? 'warn' : 'bad'

  return {
    total: Math.round(total * 10) / 10,
    recentShare: total > 0 ? Math.round((recentDebt / total) * 100) : 0,
    recentCount,
    byType,
    level,
    topOffenders: offenders.sort((a, b) => b.debt - a.debt).slice(0, 5),
  }
}

/** 相对时间文案（收件箱卡片用，纯展示） */
export function formatInboxAgo(ts: number | null): string {
  if (!ts || !isFinite(ts)) return '时间未知'
  const diff = Date.now() - ts
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`
  const d = new Date(ts)
  const y = d.getFullYear()
  if (!isFinite(y) || y < 2000 || y > 2100) return '时间未知'
  return `${y}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
