/**
 * 块小传（2026-11-21）：把一块高亮块的「一生」拼成一条倒序时间轴。
 *
 * 设计取舍：
 *  - **不新增任何写盘字段**。数据全部来自两处已存在的东西：
 *    ① 块对象自带的时间戳/计数（createdAt / updatedAt / lastAccessedAt / lastCopiedAt / referenceCount …）
 *    ② `careHistory`（居民档案里「心情轨迹 & 照料记录」用的同一份，utils/careHistory.ts）。
 *    这样「居民档案」与「块小传」同源，不会各存一份事件流。
 *  - 只保留「说得清、看得懂」的里程碑；同一分钟的重复事件合并，避免噪声。
 *  - 渲染层只管排版，排序/文案都在这里，方便单测。
 *
 * 注意：`care` 只记录「分数有变化」的照料动作（见 careHistory.recordCareEvent），
 * 所以写日记之类如果没改变分数就不会出现——小传里用「照料 N 次」兜总数。
 */
import type { CareEvent } from './careHistory'

export type ChronicleKind = 'care' | 'copy' | 'open' | 'edit' | 'birth'

export interface ChronicleEntry {
  /** 时间戳（ms） */
  t: number
  kind: ChronicleKind
  icon: string
  text: string
  /** 仅照料事件：分数变化量（正负） */
  delta?: number
}

/** 小传入参：只要这些字段，方便测试与复用（不依赖 HighlightBlock 全量类型） */
export interface ChronicleBlock {
  createdAt?: number | null
  updatedAt?: number | null
  lastModifiedAt?: number | null
  lastAccessedAt?: number | null
  lastCopiedAt?: number | null
  copiedCount?: number | null
}

/** 「此刻」摘要：只写确定有值的，不猜状态文案 */
export interface ChronicleStatusInput {
  theme?: string | null
  userRating?: number | null
  referenceCount?: number | null
  isStar?: boolean
  isFavorite?: boolean
  planToCite?: boolean
}

/** 同一分钟内视为同一时刻，避免「改完立刻打开」刷出两条几乎一样的记录 */
const SAME_MOMENT_MS = 60 * 1000

const KIND_ICON: Record<ChronicleKind, string> = {
  care: '🍃',
  copy: '📋',
  open: '👀',
  edit: '✏️',
  birth: '🌱',
}

function careIcon(action: string): string {
  if (action === '写日记') return '📝'
  if (action === '评分') return '⭐'
  if (action === '补标签') return '🏷️'
  return '🍃'
}

/** 拼时间轴（倒序，最新在前） */
export function buildBlockChronicle(block: ChronicleBlock, care?: CareEvent[] | null): ChronicleEntry[] {
  const out: ChronicleEntry[] = []
  const push = (t: number | null | undefined, kind: ChronicleKind, text: string, delta?: number) => {
    if (!t || !isFinite(t) || t <= 0) return
    out.push({ t, kind, icon: KIND_ICON[kind], text, delta })
  }

  push(block.createdAt, 'birth', '出生：被圈成高亮块')

  const editedAt = block.lastModifiedAt || block.updatedAt
  // 与出生同一分钟就不重复说「修改」了
  if (editedAt && block.createdAt && editedAt - block.createdAt > SAME_MOMENT_MS) {
    push(editedAt, 'edit', '最后修改')
  } else if (editedAt && !block.createdAt) {
    push(editedAt, 'edit', '最后修改')
  }

  push(block.lastCopiedAt, 'copy', (block.copiedCount || 0) > 1 ? `复制一次（累计 ${block.copiedCount} 次）` : '复制一次')
  push(block.lastAccessedAt, 'open', '最后打开')

  for (const c of care || []) {
    if (!c || !isFinite(c.t)) continue
    const d = Math.round((c.after || 0) - (c.before || 0))
    const sign = d > 0 ? `+${d}` : `${d}`
    out.push({
      t: c.t,
      kind: 'care',
      icon: careIcon(c.action),
      text: `照料：${c.action}　心情 ${Math.round(c.before)} → ${Math.round(c.after)}（${sign}）`,
      delta: d,
    })
  }

  // 倒序 + 同一分钟去重（保留先出现的，即优先级高的照料 > 复制 > 打开 > 修改 > 出生）
  out.sort((a, b) => b.t - a.t)
  const seen: number[] = []
  return out.filter((e) => {
    if (seen.some((t) => Math.abs(t - e.t) < SAME_MOMENT_MS)) return false
    seen.push(e.t)
    return true
  })
}

/** 「此刻」摘要（一句话，词与词之间用 · 连接） */
export function describeChronicleStatus(s: ChronicleStatusInput): string {
  const parts: string[] = []
  if (s.theme) parts.push(`主题「${s.theme}」`)
  else parts.push('还没归主题')
  if (s.userRating && s.userRating > 0) parts.push(`评分 ${'★'.repeat(Math.min(3, s.userRating))}${'☆'.repeat(Math.max(0, 3 - s.userRating))}`)
  if (s.referenceCount && s.referenceCount > 0) parts.push(`被引用 ${s.referenceCount} 次`)
  if (s.isStar) parts.push('已星标')
  else if (s.isFavorite) parts.push('已收藏')
  if (s.planToCite) parts.push('待引用')
  return parts.join(' · ')
}

/** 相对时间（小传里用短格式，和居民档案的 timeAgo 口径一致） */
export function chronicleTimeAgo(t: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - t)
  const m = Math.floor(diff / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  if (d < 365) return `${Math.floor(d / 30)} 个月前`
  return `${Math.floor(d / 365)} 年前`
}

/** 小传标题旁的计数摘要：「3 次照料 · 2 次修改」 */
export function describeChronicleCounts(entries: ChronicleEntry[]): string {
  const care = entries.filter((e) => e.kind === 'care').length
  const edit = entries.filter((e) => e.kind === 'edit').length
  const parts: string[] = []
  if (care) parts.push(`${care} 次照料`)
  if (edit) parts.push(`${edit} 次修改`)
  return parts.join(' · ')
}
