import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Notice } from 'obsidian'
import { getCacheManager } from '../../core/storage'
import { getReferenceCounts } from '../../services/referenceService'
import { DuplicateDiffView, toMember } from '../../components/DiffView'
import {
  clearRecycleBin,
  loadRecycleItems,
  purgeFromRecycleBin,
  recycleBinPath,
  restoreFromRecycleBin,
} from '../../services/recycleBinStore'
import {
  adapterToFootprintFs,
  gradeFootprint,
  measureFootprint,
  type Footprint,
  type GradedFootprint,
} from '../../services/cacheFootprint'
import { convertRecord, type RecycleItem } from '../../services/recycleBinService'
import {
  scanDuplicateGroups,
  type DuplicateGroup,
  type DuplicateItem,
} from '../../services/duplicateScanService'
import { getAnalyticsData } from '../../core/memory/analyticsStorage'
import { frozenIndex, type FrozenEntry } from '../../utils/frozenState'
import { selectCleanupCandidates, cleanupButtonText, cleanupNoticeText } from './utils/cleanupPolicy'
import { IHighlightBlocksPlugin } from '../index'

type Tab = 'recent' | 'duplicates' | 'candidates'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'recent', label: '最近删除' },
  { id: 'duplicates', label: '近重复' },
  { id: 'candidates', label: '清理候选' },
]

const GRADE_TEXT: Record<string, string> = { ample: '盈余', balanced: '平衡', tense: '紧张', overload: '超载' }

/** 候选规则的短标签：卡片首行只放「为什么列出来」，长说明留在 tooltip 里 */
const CAND_LABEL: Record<string, string> = {
  pending: '待回收',
  thin: '内容过短',
  empty: '空壳',
  title: '同名重复',
  dup: '近重复',
  unused: '零引用',
  stale: '长期未读',
}

/** 一条清理候选：可能是单个块，也可能是一组（重名 / 近重复） */
export interface CandidateRow {
  key: string
  /** pending = 用户自己在块菜单里点的「标记为待回收」，人工判断优先于任何自动规则 */
  kind: 'pending' | 'thin' | 'empty' | 'title' | 'dup' | 'unused' | 'stale'
  /** 建议删除的块 id（"保留首个"的逻辑已在构建时算好） */
  blockIds: string[]
  reason: string
  bytes: number
  risk: 'safe' | 'review'
  /** 内容摘要：不给人看内容就让人删，等于让人闭眼点确认 */
  preview: string
  /** 跳转用：第一条可删块所在的文件与块 id */
  filePath: string
  anchorId: string
  /** 展开后逐条显示每个将被删除的块（组类候选一行会涉及多块） */
  members: CandidateMember[]
}

function summarize(content: string): string {
  const flat = (content || '').replace(/[\s\u3000]+/g, ' ').trim()
  return flat.length > 70 ? flat.slice(0, 70) + '…' : flat
}

function fmtDate(ts?: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * 回收站统一的底部元信息行：来源 · 字数 ·(额外) 改于 · 体积。
 * 三条克制规则：
 * 1. 只给**一个**日期，且优先「改于」（判断"还动不动"看它，不看建库时间）；「建于」放进悬停提示与展开区。
 * 2. 不显示全路径（文件名足够认出是哪一篇），全路径同样在悬停提示里。
 * 3. `compact` 用于展开后的成员行：来源已在上一行路径里，省掉重复来源。
 */
function CardMeta({
  filePath,
  chars,
  createdAt,
  updatedAt,
  bytes,
  extra,
  compact = false,
}: {
  filePath?: string
  chars?: number
  createdAt?: number
  updatedAt?: number
  bytes: number
  /** 插在字数后面的额外标签，如「23 块」「第 128 行」 */
  extra?: string
  compact?: boolean
}) {
  const name = (filePath || '').split('/').pop() || '未知来源'
  const tip = [
    filePath || '未知文件',
    typeof chars === 'number' ? `${chars} 字` : '',
    typeof createdAt === 'number' ? `建于 ${fmtDate(createdAt)}` : '',
    typeof updatedAt === 'number' ? `改于 ${fmtDate(updatedAt)}` : '',
    `${(bytes / 1024).toFixed(1)} KB`,
  ]
    .filter(Boolean)
    .join('\n')
  const cells: React.ReactNode[] = []
  if (!compact) {
    cells.push(
      <span key="src" className="hb-recycle-meta-src" title={tip}>
        {name}
      </span>
    )
  }
  if (typeof chars === 'number') cells.push(<span key="chars">{chars} 字</span>)
  if (extra) cells.push(<span key="extra">{extra}</span>)
  // 只有一个日期；老墓碑没有 updatedAt 就退回 createdAt
  const dateTs = typeof updatedAt === 'number' ? updatedAt : createdAt
  if (typeof dateTs === 'number') {
    cells.push(<span key="d">{typeof updatedAt === 'number' ? '改' : '建'} {fmtDate(dateTs)}</span>)
  }
  return (
    <div className={`hb-recycle-meta${compact ? ' is-compact' : ''}`} title={compact ? undefined : tip}>
      {cells.map((cell, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="hb-recycle-meta-dot">·</span>}
          {cell}
        </React.Fragment>
      ))}
      <span className="hb-recycle-meta-num">{(bytes / 1024).toFixed(1)} KB</span>
    </div>
  )
}

/** 组勾选框：部分选中必须显示半选横线，否则用户会以为「一块都没选」 */
function GroupCheckbox({
  ids,
  selected,
  onToggle,
  label,
}: {
  ids: string[]
  selected: Set<string>
  onToggle: () => void
  label: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  const all = ids.length > 0 && ids.every((id) => selected.has(id))
  const some = ids.some((id) => selected.has(id))
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !all
  }, [some, all])
  return (
    <input
      ref={ref}
      className="hb-recycle-check"
      type="checkbox"
      checked={all}
      onClick={(e) => e.stopPropagation()}
      onChange={onToggle}
      aria-label={label}
    />
  )
}

export interface CandidateGroup {
  /** 分组键 = 来源文件路径（空路径归到 __unknown__） */
  key: string
  fileName: string
  rows: CandidateRow[]
  bytes: number
}

/**
 * 候选按**来源文件**分组（纯函数，便于单测）。
 * 组内：待回收排最前；组间：含待回收的组最前，其次条数多的在前（问题多的文件先看）。
 */
export function groupCandidatesByFile(rows: CandidateRow[]): CandidateGroup[] {
  const m = new Map<string, CandidateGroup>()
  for (const c of rows) {
    const fp = c.filePath || ''
    const g = m.get(fp) ?? {
      key: fp || '__unknown__',
      fileName: fp.split('/').pop() || '（未知文件）',
      rows: [],
      bytes: 0,
    }
    g.rows.push(c)
    g.bytes += c.bytes
    m.set(fp, g)
  }
  const list = [...m.values()]
  for (const g of list) {
    g.rows.sort((a, b) => (a.kind === 'pending' ? 0 : 1) - (b.kind === 'pending' ? 0 : 1))
  }
  list.sort((a, b) => {
    const ap = a.rows.some((r) => r.kind === 'pending') ? 0 : 1
    const bp = b.rows.some((r) => r.kind === 'pending') ? 0 : 1
    return ap - bp || b.rows.length - a.rows.length
  })
  return list
}

/** 摘要两行大约能放下的字数（11 号中文 + 窄侧栏）；超过才值得给「展开」 */
const EXPAND_CHARS = 64

/** 这张卡有没有「更多内容可看」：多块组一定有（要逐条看），单块则看正文是否被截断 */
function needsExpand(members: CandidateMember[]): boolean {
  if (members.length > 1) return true
  const flat = (members[0]?.content || '').replace(/[\s\u3000]+/g, ' ').trim()
  return flat.length > EXPAND_CHARS
}

/** 插件数据目录：优先 manifest.dir（onload 时已注入，这里再兜一层） */
function dataDir(app: any, plugin: IHighlightBlocksPlugin): string {
  const dir = (plugin as any)?.manifest?.dir as string | undefined
  return dir || `${app.vault.configDir}/plugins/${(plugin as any).manifest.id}`
}

export interface CandidateMember {
  id: string
  /** 块标题（有则当卡片标题，把内容让给摘要行） */
  title?: string
  /** 摘要（列表里一行） */
  preview: string
  /** 完整正文（展开后显示，避免看不到全文就误删） */
  content: string
  filePath: string
  fileName: string
  bytes: number
  /** 正文字数（卡片上「N 字」，与体积 KB 分开：字数才是内容量的直觉单位） */
  chars: number
  createdAt?: number
  updatedAt?: number
}

/**
 * 构建候选时的外部上下文。刻意**全部可选**：拿不到就不产出对应规则，
 * 而不是用猜测的字段凑数——误判一条就等于删错一个块。
 *
 * 口径（2026-10-27 确认）：
 * · 零引用 → `referenceService.getReferenceCounts()` 的实时扫描结果（权威）
 * · 长期未读 → `block.reviewCount`（独立字段，注释明确与 meta.reviewCount 同步）+ `createdAt`
 * · 永冻层 → 由 `frozen` 索引判定（2026-11-16 起与记忆森林共用 `utils/frozenState.ts`，不再两套口径）
 */
export interface CandidateContext {
  refCounts?: Record<string, number>
  meta?: Record<
    string,
    {
      reviewCount?: number
      createdAt?: number
      updatedAt?: number
      planToCite?: boolean
      favorite?: boolean
      /** 用户在块菜单里点的「待回收」 */
      pendingRecycle?: boolean
    }
  >
  now?: number
  /** 入库超过多少天且从未复习算「长期未读」 */
  staleDays?: number
  /** 每条规则最多产多少行，防止几千条把界面淹掉 */
  maxPerRule?: number
  /**
   * 冻结状态索引（2026-11-16 新增，`utils/frozenState.ts` 的 `frozenIndex()`）。
   *
   * 为什么必须先判它再产候选：**永冻 / 封存是你在记忆森林里明确要长期保留的块**，
   * 以前回收站看不到这层信息，于是把它们当「长期未读」列出来劝你删。
   * 传了就跳过永久层；不传（旧调用/单测）行为不变。
   */
  frozen?: Map<string, FrozenEntry>
}

/**
 * 清理候选。
 * `dupGroups` 保留在签名里只为兼容既有单测；**视图调用时传空数组**——
 * 近重复有自己的页面（diff / 相似度 / 逐块删除），在候选页再列一遍只是重复噪音。
 */
export function buildCandidates(
  items: DuplicateItem[],
  dupGroups: DuplicateGroup[] = [],
  ctx: CandidateContext = {}
): CandidateRow[] {
  const out: CandidateRow[] = []
  const byTitle = new Map<string, string[]>()
  const meta = new Map<string, CandidateMember>()
  const now = ctx.now ?? Date.now()
  const staleDays = ctx.staleDays ?? 180
  const maxPerRule = ctx.maxPerRule ?? 30
  /**
   * 永冻 / 封存 → 自动规则一律不再劝删。
   * 只挡"永久"层：浅冻 / 中冻 / 深冻 / 手动冻结仍可能是真正该清理的（且会随天数自然下沉）。
   */
  const frozenPermanent = (id: string): boolean => ctx.frozen?.get(id)?.permanent === true

  for (const it of items) {
    const plain = (it.content || '').trim()
    const mx = ctx.meta?.[it.id]
    const fp = it.filePath ?? ''
    meta.set(it.id, {
      id: it.id,
      title: (it.title || '').trim() || undefined,
      bytes: plain.length * 2,
      preview: summarize(plain),
      content: plain,
      filePath: fp,
      fileName: fp.split('/').pop() || fp,
      chars: plain.length,
      createdAt: mx?.createdAt,
      updatedAt: mx?.updatedAt,
    })
    // 人工标记的待回收：单独成行、不受 maxPerRule 限制，也不再叠加自动规则
    // （同一块出现两行会让人以为有两条候选；人工已点名，自动规则就没必要再劝一次）
    // 顺序要求：**先判人工再判冻结** —— 你亲手点名的优先，哪怕它已被冻住。
    if (mx?.pendingRecycle) {
      out.push({
        key: `pending:${it.id}`,
        kind: 'pending',
        blockIds: [it.id],
        reason: '你标记为待回收',
        bytes: plain.length * 2,
        risk: 'safe',
        preview: summarize(plain),
        filePath: fp,
        anchorId: it.id,
        members: [meta.get(it.id)!],
      })
      continue
    }
    // 永冻 / 封存：你在记忆森林里明确要长期保留的块，自动规则不该再劝一次
    // （放在人工判定之后：人工点名的待回收照样要出，哪怕它已被冻住）
    if (frozenPermanent(it.id)) continue
    if (plain.length > 0 && plain.length < 20) {
      out.push({
        key: `thin:${it.id}`,
        kind: 'thin',
        blockIds: [it.id],
        reason: `内容过短（${plain.length} 字）`,
        bytes: plain.length * 2,
        risk: 'safe',
        preview: summarize(plain),
        filePath: it.filePath ?? '',
        anchorId: it.id,
        members: [meta.get(it.id)!],
      })
    } else if (plain.length === 0) {
      out.push({
        key: `empty:${it.id}`,
        kind: 'empty',
        blockIds: [it.id],
        reason: '内容为空（只剩壳）',
        bytes: 0,
        risk: 'safe',
        preview: '',
        filePath: it.filePath ?? '',
        anchorId: it.id,
        members: [meta.get(it.id)!],
      })
    }
    const t = (it.title || '').trim()
    if (t) {
      const arr = byTitle.get(t)
      if (arr) arr.push(it.id)
      else byTitle.set(t, [it.id])
    }
  }

  const build = (key: string, kind: CandidateRow['kind'], ids: string[], reason: string, risk: 'safe' | 'review'): void => {
    // 已被人工标记待回收的块不再进自动规则：同一块出现两行，用户会以为有两条候选
    // 永冻 / 封存同理：森林里已声明长期保留，回收站不再劝删（dup 组由外部算，这里必须再滤一次）
    const keep = ids.filter((id) => !ctx.meta?.[id]?.pendingRecycle && !frozenPermanent(id))
    if (keep.length === 0) return
    out.push({
      key,
      kind,
      blockIds: keep,
      // `{n}` 用过滤后的真实条数替换：否则会出现「零引用 30 块」但列表只有 28 条
      reason: reason.replace('{n}', String(keep.length)),
      bytes: keep.reduce((s, id) => s + (meta.get(id)?.bytes ?? 0), 0),
      risk,
      preview: meta.get(keep[0])?.preview ?? '',
      filePath: meta.get(keep[0])?.filePath ?? '',
      anchorId: keep[0],
      members: keep.map(
        (id) => meta.get(id) ?? { id, preview: '', content: '', filePath: '', fileName: '', bytes: 0, chars: 0 }
      ),
    })
  }

  for (const [title, ids] of byTitle) {
    if (ids.length > 1) build(`title:${title}`, 'title', ids.slice(1), '同名重复 {n} 块待删，保留其一', 'review')
  }

  for (const g of dupGroups) {
    // related 只是"有点关系"，绝不能进删除建议（算法那头也明确标注为尽力而为）
    if (g.kind === 'related') continue
    const drop = g.memberIds.slice(1)
    build(
      `dup:${g.key}`,
      'dup',
      drop,
      `${g.kind === 'identical' ? '几乎相同' : '疑似重复'} {n} 块待删，保留其一`,
      'review'
    )
  }

  // 零引用：摘了却从没被任何笔记引用过，也没标计划引用 / 收藏
  if (ctx.refCounts) {
    const hits = items
      .filter((it) => {
        const m = ctx.meta?.[it.id]
        if (frozenPermanent(it.id)) return false
        return (ctx.refCounts?.[it.id] ?? 0) === 0 && !m?.favorite && !m?.planToCite
      })
      .slice(0, maxPerRule)
      .map((it) => it.id)
    build(
      'unused',
      'unused',
      hits,
      '零引用 {n} 块，从未被引用过',
      'review'
    )
  }

  // 长期未读：入库很久且复习次数为 0（口径见接口注释）
  if (ctx.meta) {
    const cutoff = now - staleDays * 86400000
    const hits = items
      .filter((it) => {
        const m = ctx.meta?.[it.id]
        const created = m?.createdAt ?? 0
        // 永冻 / 封存的不算「长期未读」：那是你在森林里明确要留的，天数不构成理由
        if (frozenPermanent(it.id)) return false
        return created > 0 && created < cutoff && (m?.reviewCount ?? 0) === 0
      })
      .slice(0, maxPerRule)
      .map((it) => it.id)
    build('stale', 'stale', hits, `从未复习且入库超 ${staleDays} 天 {n} 块`, 'review')
  }

  // 人工标记的排最前：进「清理候选」第一眼就该看到自己点过名的那些
  out.sort((a, b) => (a.kind === 'pending' ? 0 : 1) - (b.kind === 'pending' ? 0 : 1))
  return out
}

export function RecycleBinView({ app, plugin }: { app: any; plugin: IHighlightBlocksPlugin; onClose?: () => void }) {
  const [tab, setTab] = useState<Tab>('recent')
  const [query, setQuery] = useState('')
  const [footprint, setFootprint] = useState<GradedFootprint | null>(null)
  const [deleted, setDeleted] = useState<RecycleItem[]>([])
  const [dupes, setDupes] = useState<DuplicateGroup[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  /** 折叠的**分组**（按来源文件）。这里的展开/折叠是分组语义，不是"全部卡片" */
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  /** 近重复页的小节折叠（title = 同名重复 / content = 内容近似） */
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set())
  /** 展开中的候选（点行展开看全部内容，避免误删） */
  const [openCand, setOpenCand] = useState<string | null>(null)
  /** 引用计数：来自 referenceService 的实时扫描，是"零引用"的唯一权威口径 */
  const [refCounts, setRefCounts] = useState<Record<string, number>>({})
  /** 展开中的重复组（看字符级 diff 才能判断该留哪个） */
  const [openDup, setOpenDup] = useState<string | null>(null)
  /**
   * 手动递增的刷新计数。
   * 视图外改了块字段（如取消待回收）时 `plugin.blocks` 的**数组引用不变**（改的是元素对象），
   * 依赖它的 useMemo 不会重算 → 卡片不会消失。这里显式踢一脚。
   */
  const [tick, setTick] = useState(0)

  const blocks = (plugin as any).blocks ?? []
  const path = recycleBinPath(app)

  const loadBasics = useCallback(async () => {
    try {
      const fp: Footprint = await measureFootprint(
        adapterToFootprintFs({ vault: app.vault }),
        dataDir(app, plugin),
        blocks.length
      )
      setFootprint(gradeFootprint(fp))
    } catch {
      setFootprint(null)
    }
    try {
      setRefCounts(blocks.length > 0 ? getReferenceCounts(app, blocks) : {})
    } catch {
      setRefCounts({})
    }
    try {
      const items = await loadRecycleItems(app, path)
      if (items.length > 0) {
        setDeleted(items)
      } else {
        // 过渡期：新回收站还没有记录时，回退显示旧 dynamic-data 里的那 50 条
        const records = getCacheManager()?.getDeletedBlocks?.() ?? []
        setDeleted(records.map((r: any) => convertRecord(r)))
      }
    } catch {
      setDeleted([])
    }
  }, [app, plugin, blocks.length, path])

  useEffect(() => {
    void loadBasics()
  }, [loadBasics])

  const scanDuplicates = useCallback(() => {
    setScanning(true)
    // 让出一帧再算：扫大库是同步长任务，当场跑会把 loading 态也吞掉
    window.setTimeout(() => {
      try {
        const items: DuplicateItem[] = blocks.map((b: any) => ({
          id: b.id,
          content: b.content ?? '',
          title: b.title,
          filePath: b.filePath,
          lineNumber: b.lineNumber,
        }))
        setDupes(scanDuplicateGroups(items).groups)
      } finally {
        setScanning(false)
      }
    }, 0)
  }, [blocks])

  const candidates = useMemo(() => {
    const items: DuplicateItem[] = blocks.map((b: any) => ({
      id: b.id,
      content: b.content ?? '',
      title: b.title,
      filePath: b.filePath,
    }))
    // 直接复用 ctx.meta 的类型：少写一份镜像类型，就不会再出现「加了字段忘了同步」的漂移
    const metaMap: NonNullable<CandidateContext['meta']> = {}
    for (const b of blocks as any[]) {
      metaMap[b.id] = {
        reviewCount: typeof b.reviewCount === 'number' ? b.reviewCount : undefined,
        createdAt: typeof b.createdAt === 'number' ? b.createdAt : undefined,
        updatedAt: typeof b.updatedAt === 'number' ? b.updatedAt : undefined,
        planToCite: b.planToCite === true,
        favorite: b.isFavorite === true,
        pendingRecycle: b.pendingRecycle === true,
      }
    }
    // 冻结状态：记忆森林的永冻 / 封存是「已声明长期保留」，这里的自动规则必须让路。
    // 读的是 analytics-data.json 的权威状态（插件加载时已 initAnalyticsStorage，不必再等异步）；
    // 拿不到就当空索引 —— 退回旧行为，绝不因为读不到就断言"没冻结"而去多劝删。
    let frozen: Map<string, FrozenEntry> | undefined
    try {
      frozen = frozenIndex(getAnalyticsData().glacierData)
    } catch {
      frozen = undefined
    }
    // 「重复 / 近似」全部归近重复页（那里有 diff、相似度、逐块删除）：
    // · dup（内容近似）不再传进来；· title（同名重复）在这里滤掉，由近重复页顶部小节接管。
    // 候选页只留「内容本身有问题」的：过短 / 空壳 / 零引用 / 长期未读 / 人工待回收。
    return buildCandidates(items, [], { refCounts, meta: metaMap, frozen }).filter((c) => c.kind !== 'title')
  }, [blocks, refCounts, tick])

  /** 人工标记的条数：单独显示，让你一眼知道自己排了多少张要审 */
  const pendingCount = useMemo(() => candidates.filter((c) => c.kind === 'pending').length, [candidates])

  /**
   * 因永冻 / 封存被你"从候选里捞走"的块数。
   * 必须显式告知：否则你记得某块该在这，一看没有会以为是漏算了 —— 沉默的过滤比不做更可疑。
   * 人工点过待回收的不算（它照样会出现在列表里）。
   */
  const frozenSkipped = useMemo(() => {
    try {
      const idx = frozenIndex(getAnalyticsData().glacierData)
      let n = 0
      for (const b of blocks as any[]) {
        if (idx.get(b.id)?.permanent && b.pendingRecycle !== true) n++
      }
      return n
    } catch {
      return 0
    }
  }, [blocks, tick])

  /** 候选按来源文件分组（纯函数在文件顶部，便于单测） */
  const candGroups = useMemo(() => groupCandidatesByFile(candidates), [candidates])

  /** 同名重复组（块标题相同、内容不同）：近重复页顶部小节用，候选页不再列 */
  const titleGroups = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const b of blocks as any[]) {
      const t = String(b.title || '').trim()
      if (!t) continue
      const arr = m.get(t) ?? []
      arr.push(b.id)
      m.set(t, arr)
    }
    return [...m.entries()]
      .filter(([, ids]) => ids.length > 1)
      .map(([title, ids]) => ({ title, ids }))
      .sort((a, b) => b.ids.length - a.ids.length)
  }, [blocks])

  /** id → 块：近重复 diff 需要完整块对象（DuplicateDiffView 吃 DuplicateMember） */
  const blockMap = useMemo(() => {
    const m = new Map<string, any>()
    for (const b of blocks as any[]) m.set(b.id, b)
    return m
  }, [blocks])

  const filteredDeleted = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return deleted
    return deleted.filter((it) => (it.title + it.content).toLowerCase().includes(q))
  }, [deleted, query])

  /**
   * 半自动清理（2026-11-16）：门槛 = 在回收站里待够 N 天（设置项，0 = 关闭）。
   * 只负责**替你打勾**，真正的删除仍是「彻底删除」+ 二次确认 —— 彻底删除不进 Obsidian 回收站，不可恢复。
   */
  const cleanupDays = Number((plugin as any)?.settings?.recycleCleanupDays ?? 0)
  const cleanupPicks = useMemo(
    () => selectCleanupCandidates(deleted, Date.now(), cleanupDays),
    [deleted, cleanupDays]
  )
  const selectCleanup = useCallback(() => {
    if (cleanupPicks.length === 0) return
    setSelected(new Set(cleanupPicks.map((it) => it.id)))
    new Notice(cleanupNoticeText(cleanupPicks.length, cleanupDays))
  }, [cleanupPicks, cleanupDays])

  const toggleSel = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const clearSel = useCallback(() => setSelected(new Set()), [])

  /** 跳到块所在笔记并定位锚点：与仓库里其它视图同一口径（`#^id` + sourcePath） */
  const jumpToBlock = useCallback(
    (filePath: string, id: string) => {
      try {
        void app.workspace.openLinkText(`#^${id}`, filePath || '', false)
      } catch (e) {
        console.warn('[回收站] 跳转失败', e)
      }
    },
    [app]
  )

  /** 恢复（仅最近删除页）：逐条走 store，失败的保留在列表里 */
  const batchRestore = useCallback(async () => {
    const ids = [...selected]
    let ok = 0
    let inPlace = 0
    for (const id of ids) {
      const res = await restoreFromRecycleBin(app, path, id)
      if (res.ok) {
        ok += 1
        if (res.mode === 'in-place') inPlace += 1
      }
    }
    new Notice(`已恢复 ${ok} 条${inPlace < ok ? `（其中 ${ok - inPlace} 条追加到文末）` : '，均在原位'}`)
    clearSel()
    await loadBasics()
  }, [app, path, selected, clearSel, loadBasics])

  /** 彻底删除（仅最近删除页）：从回收站抹掉，不可恢复 */
  const batchPurge = useCallback(async () => {
    const ids = [...selected]
    // P2（2026-11.03）：彻底删除不可恢复（连 Obsidian 回收站都不进）→ 必须二次确认。
    // 以前是单击即执行，手一抖就没了。
    if (ids.length === 0) return
    if (!confirm(
      `彻底删除 ${ids.length} 条记录？\n\n` +
      `这一步**不可恢复**（这些记录不会进 Obsidian 回收站，删了就没了）。\n` +
      `确定要继续吗？`
    )) return
    const n = await purgeFromRecycleBin(app, path, ids)
    new Notice(`已彻底删除 ${n} 条，不可恢复`)
    clearSel()
    await loadBasics()
  }, [app, path, selected, clearSel, loadBasics])

  /** 批量移入回收站（候选页 / 近重复页）：走 plugin.deleteBlock，所以**可回退** */
  const batchDeleteBlocks = useCallback(
    async (ids: string[]) => {
      let ok = 0
      for (const id of ids) {
        try {
          await (plugin as any).deleteBlock?.(id)
          ok += 1
        } catch (e) {
          console.warn('[回收站] 删除失败', id, e)
        }
      }
      if (ok > 0) new Notice(`已移入回收站 ${ok} 块（可在「最近删除」里恢复）`)
      clearSel()
      await loadBasics()
    },
    [plugin, clearSel, loadBasics]
  )

  const handleClear = useCallback(async () => {
    // P2（2026-11-03）：清空回收站不可恢复 → 二次确认，并说清会丢多少条。
    const total = deleted.length
    if (total === 0) return
    if (!confirm(
      `清空回收站？\n\n` +
      `将抹掉 ${total} 条删除记录，**不可恢复**（不进 Obsidian 回收站）。\n` +
      `确定要继续吗？`
    )) return
    const n = await clearRecycleBin(app, path)
    new Notice(`已清空 ${n} 条记录`)
    await loadBasics()
  }, [app, path, deleted.length, loadBasics])

  /** 本月节律：只算两个数，但能把"只增不减"变成一个你每月会看一眼的数字 */
  const monthly = useMemo(() => {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    const added = blocks.filter((b: any) => typeof b.createdAt === 'number' && b.createdAt >= start).length
    const removed = deleted.filter((it) => it.deletedAt >= start).length
    return { added, removed }
  }, [blocks, deleted])

  const selectedBytes = useMemo(() => {
    if (tab === 'recent') {
      return filteredDeleted.filter((it) => selected.has(it.id)).reduce((s, it) => s + it.bytes, 0)
    }
    return candidates.filter((c) => c.blockIds.some((id) => selected.has(id))).reduce((s, c) => s + c.bytes, 0)
  }, [tab, filteredDeleted, candidates, selected])

  return (
    <div className={`hb-recycle-root${selected.size > 0 ? ' is-selecting' : ''}`}>
      {/* ===== 状态卡：容量预算条 ===== */}
      <div className="hb-recycle-panel hb-recycle-status">
        <div className="hb-recycle-panel-head">
          <span className="hb-recycle-panel-title">回收站</span>
          <span className="hb-recycle-sub">精简与清算</span>
          <button className="hb-recycle-btn" onClick={() => void loadBasics()} title="重新度量分片数 / 体积 / .bak 堆积">
            重新度量
          </button>
        </div>

        {footprint ? (
          <>
            <div className="hb-recycle-metrics">
              <span className="hb-recycle-metric-num">{footprint.blockCount.toLocaleString()}</span>
              <span className="hb-recycle-metric-label">块</span>
              <span className="hb-recycle-metric-dot">·</span>
              <span className="hb-recycle-metric-num">{footprint.shardCount}</span>
              <span className="hb-recycle-metric-label">分片</span>
              <span className="hb-recycle-metric-dot">·</span>
              <span className="hb-recycle-metric-num">{(footprint.dataBytes / 1024 / 1024).toFixed(1)}</span>
              <span className="hb-recycle-metric-label">MB</span>
            </div>
            <div className={`hb-recycle-bar is-${footprint.grade}`}>
              <div
                className="hb-recycle-bar-fill"
                style={{ width: `${Math.min(100, Math.max(2, footprint.usage * 100))}%` }}
              />
            </div>
            <div className="hb-recycle-tips">
              <span className={`hb-recycle-badge is-${footprint.grade}`}>{GRADE_TEXT[footprint.grade]}</span>
              <span className="hb-recycle-tip">{footprint.tips[0]}</span>
            </div>
            <div className="hb-recycle-monthly">
              本月 +{monthly.added} 块 · 回收 {monthly.removed} 块
            </div>
          </>
        ) : (
          <div className="hb-recycle-tip">正在度量占用…</div>
        )}
      </div>

      {/* ===== 筛选卡 ===== */}
      <div className="hb-recycle-panel">
        <div className="hb-recycle-seg">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`hb-recycle-seg-btn${tab === t.id ? ' is-active' : ''}`}
              aria-pressed={tab === t.id}
              onClick={() => {
                setTab(t.id)
                clearSel()
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          className="hb-recycle-search"
          type="text"
          value={query}
          placeholder="搜索…"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* ===== 列表卡（唯一允许内部滚动的卡） ===== */}
      <div className="hb-recycle-panel hb-recycle-list">
        {tab === 'recent' && (
          <>
            <div className="hb-recycle-list-foot">
              <span>{filteredDeleted.length} 条删除记录</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {/* 半自动清理：只在门槛开启且真有够老的条目时出现（不摆空按钮，也不做后台自动删） */}
                {cleanupDays > 0 && cleanupPicks.length > 0 && (
                  <button
                    className="hb-recycle-btn"
                    onClick={selectCleanup}
                    title={`只勾选、不删除：勾完之后由你核对并点「彻底删除」再确认（可在设置里改门槛或关掉）`}
                  >
                    {cleanupButtonText(cleanupPicks.length, cleanupDays)}
                  </button>
                )}
                {deleted.length > 0 && (
                  <button className="hb-recycle-btn" onClick={() => void handleClear()}>
                    清空回收站
                  </button>
                )}
              </div>
            </div>
            {filteredDeleted.length === 0 ? (
              <div className="hb-recycle-empty">还没有删除记录。删掉一个高亮块后，它会先到这里，而不是立刻消失。</div>
            ) : (
              filteredDeleted.map((it) => {
                // 正文本来就没被截断的，不给「展开」——否则每张卡都像还有下文
                const canExpand = (it.content || '').trim().length > EXPAND_CHARS
                return (
                  <div key={it.id} className="hb-recycle-row">
                    <div
                      className="hb-recycle-row-main"
                      onClick={() => {
                        if (canExpand) setOpenId(openId === it.id ? null : it.id)
                      }}
                      title={canExpand ? '点开看完整正文' : it.content || '（空）'}
                    >
                      <input
                        className="hb-recycle-check"
                        type="checkbox"
                        checked={selected.has(it.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSel(it.id)}
                        aria-label="选择这条记录"
                      />
                      <span className="hb-recycle-row-title">{it.title || '（无标题）'}</span>
                      {canExpand && (
                        <span className="hb-recycle-row-expand">{openId === it.id ? '收起 ▴' : '展开 ▾'}</span>
                      )}
                    </div>
                    {openId === it.id && (
                      <div className="hb-recycle-detail">
                        <div className="hb-recycle-detail-text">{it.content || '（空）'}</div>
                        <div className="hb-recycle-detail-path">
                          {it.filePath || '未知文件'} · 建于 {fmtDate(it.createdAt)}
                          {it.updatedAt ? ` · 改于 ${fmtDate(it.updatedAt)}` : ''}
                        </div>
                      </div>
                    )}
                    {/* 元信息固定在卡片底部：展开/收起时位置不变，避免同一条信息出现两次 */}
                    <CardMeta
                      filePath={it.filePath}
                      chars={(it.content || '').length}
                      createdAt={it.createdAt}
                      updatedAt={it.updatedAt}
                      bytes={it.bytes}
                      extra={it.lineNumber !== undefined ? `第 ${it.lineNumber + 1} 行` : '位置未知'}
                    />
                  </div>
                )
              })
            )}
          </>
        )}

        {tab === 'duplicates' && (
          <>
            <div className="hb-recycle-list-foot">
              <span>
                {titleGroups.length > 0 ? `${titleGroups.length} 组同名 · ` : ''}
                {dupes === null ? '未扫描' : `${dupes.length} 组近似`}
              </span>
              <button className="hb-recycle-btn is-primary" onClick={scanDuplicates} disabled={scanning}>
                {scanning ? '扫描中…' : '开始扫描'}
              </button>
            </div>

            {/* ===== 小节一：同名重复（标题相同、内容不同；不用扫描，常驻） ===== */}
            {titleGroups.length > 0 && (
              <div className="hb-recycle-group">
                <div
                  className="hb-recycle-group-head"
                  onClick={() =>
                    setCollapsedSections((prev) => {
                      const next = new Set(prev)
                      if (next.has('title')) next.delete('title')
                      else next.add('title')
                      return next
                    })
                  }
                  title="只比较块标题，标题一模一样就算；内容是否真的一样请展开逐块看"
                >
                  <span className="hb-recycle-group-caret">{collapsedSections.has('title') ? '▸' : '▾'}</span>
                  <span className="hb-recycle-group-name">同名重复</span>
                  <span className="hb-recycle-group-stat">{titleGroups.length} 组 · 标题相同、内容不同</span>
                </div>
                {!collapsedSections.has('title') && (
                  <div className="hb-recycle-group-body">
                    {titleGroups.map((tg) => {
                      const key = `title:${tg.title}`
                      const open = openDup === key
                      const first = blockMap.get(tg.ids[0])
                      const preview = String(first?.content || '').replace(/[\s\u3000]+/g, ' ').trim().slice(0, 90)
                      return (
                        <div key={tg.title} className="hb-recycle-row is-candidate">
                          <div
                            className="hb-recycle-row-main"
                            onClick={() => setOpenDup(open ? null : key)}
                            title="展开逐块看内容与文件名，再决定留哪一个"
                          >
                            <span className="hb-recycle-kind is-title">同名重复</span>
                            <span className="hb-recycle-row-title">{tg.title}</span>
                            <span className="hb-recycle-sim">{tg.ids.length} 块</span>
                            <span className="hb-recycle-row-expand">{open ? '收起 ▴' : '展开 ▾'}</span>
                          </div>
                          <div className="hb-recycle-row-sub">{preview || '（无内容）'}</div>
                          {open && (
                            <div className="hb-recycle-detail">
                              {tg.ids.map((id, i) => {
                                const b = blockMap.get(id)
                                if (!b) return null
                                return (
                                  <div key={id} className="hb-recycle-cand-item">
                                    <div className="hb-recycle-cand-head">
                                      <input
                                        className="hb-recycle-check"
                                        type="checkbox"
                                        checked={selected.has(id)}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={() => toggleSel(id)}
                                        aria-label={`选择第 ${i + 1} 块`}
                                      />
                                      <span className="hb-recycle-cand-index">{i + 1}</span>
                                      <span className="hb-recycle-cand-path">{b.filePath || '未知文件'}</span>
                                      {i === 0 && <span className="hb-recycle-cand-base">基准</span>}
                                      <button className="hb-recycle-btn" onClick={() => jumpToBlock(b.filePath, b.id)}>
                                        打开
                                      </button>
                                      <button
                                        className="hb-recycle-btn is-danger"
                                        onClick={() => void batchDeleteBlocks([b.id])}
                                        title="只把这一块移入回收站（可回退）"
                                      >
                                        删这块
                                      </button>
                                    </div>
                                    <CardMeta
                                      chars={(b.content || '').length}
                                      updatedAt={b.updatedAt}
                                      bytes={(b.content || '').length * 2}
                                      compact
                                    />
                                    <div className="hb-recycle-cand-body">{b.content || '（无内容）'}</div>
                                  </div>
                                )
                              })}
                              <div className="hb-recycle-detail-actions">
                                <button
                                  className="hb-recycle-btn"
                                  onClick={() => void batchDeleteBlocks(tg.ids.slice(1))}
                                  title="保留第 1 块，其余移入回收站（可回退）"
                                >
                                  一键删其余 {tg.ids.length - 1} 块
                                </button>
                                <span className="hb-recycle-hint">也可以逐块勾选，再点底部「移入回收站」</span>
                              </div>
                            </div>
                          )}
                          <CardMeta
                            filePath={first?.filePath}
                            chars={(first?.content || '').length}
                            updatedAt={first?.updatedAt}
                            bytes={(first?.content || '').length * 2}
                            extra={`${tg.ids.length} 块`}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ===== 小节二：内容近似（需要扫描） ===== */}
            <div className="hb-recycle-group">
              <div
                className="hb-recycle-group-head"
                onClick={() =>
                  setCollapsedSections((prev) => {
                    const next = new Set(prev)
                    if (next.has('content')) next.delete('content')
                    else next.add('content')
                    return next
                  })
                }
              >
                <span className="hb-recycle-group-caret">{collapsedSections.has('content') ? '▸' : '▾'}</span>
                <span className="hb-recycle-group-name">内容近似</span>
                <span className="hb-recycle-group-stat">
                  {dupes === null ? '未扫描' : `${dupes.length} 组 · 按内容相似度`}
                </span>
              </div>
              {!collapsedSections.has('content') && (
                <div className="hb-recycle-group-body">
                  {dupes === null ? (
                    <div className="hb-recycle-empty">去重是同步计算，库越大越久，所以做成「你点才开始」。</div>
                  ) : dupes.length === 0 ? (
                    <div className="hb-recycle-empty">没有发现内容高度重合的块。</div>
                  ) : (
                    dupes.map((g) => {
                const base = blockMap.get(g.memberIds[0])
                const baseChars = (base?.content ?? '').length
                const blockTitle = String(base?.title ?? '').trim()
                const sim = Math.round(g.similarity * 100)
                const canDelete = g.kind !== 'related'
                return (
                  <div key={g.key} className="hb-recycle-row is-candidate">
                    <div
                      className="hb-recycle-row-main"
                      onClick={() => setOpenDup(openDup === g.key ? null : g.key)}
                      title="点开看字符级 diff、逐块勾选或单块删除"
                    >
                      <span className={`hb-recycle-kind is-${g.kind}`}>
                        {g.kind === 'identical' ? '几乎相同' : g.kind === 'near' ? '疑似重复' : '相关'}
                      </span>
                      <span className="hb-recycle-row-title">
                        {blockTitle || `${g.memberIds.length} 块内容相近`}
                      </span>
                      {/* 相似度是「该不该留」的第一依据，比「N 块」有用得多，放在标题右边常显 */}
                      <span className="hb-recycle-sim" title="字符级相似度：越高越像，几乎相同就没必要留两份">
                        相似 {sim}%
                      </span>
                      <span className="hb-recycle-row-expand">{openDup === g.key ? '收起 ▴' : '看 diff ▾'}</span>
                    </div>
                    {/* 内容摘要**始终**给两行：只靠标题看不出「这两段话到底像在哪」 */}
                    <div className="hb-recycle-row-sub">{g.preview || '（无内容）'}</div>
                    {openDup === g.key && (
                      <div className="hb-recycle-detail">
                        {g.memberIds.map((id, i) => {
                          const b = blockMap.get(id)
                          if (!b) {
                            return (
                              <div key={id} className="hb-recycle-cand-item">
                                <span className="hb-recycle-cand-path">块已不在库中：{id}</span>
                              </div>
                            )
                          }
                          const isBase = i === 0
                          return (
                            <div key={id} className="hb-recycle-cand-item">
                              <div className="hb-recycle-cand-head">
                                {/* 「相关」组只是有点像，不该给勾选框——勾了就能删，等于把提示变成删除建议 */}
                                {canDelete && (
                                  <input
                                    className="hb-recycle-check"
                                    type="checkbox"
                                    checked={selected.has(id)}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={() => toggleSel(id)}
                                    aria-label={`选择第 ${i + 1} 块`}
                                  />
                                )}
                                <span className="hb-recycle-cand-index">{i + 1}</span>
                                <span className="hb-recycle-cand-path">{b.filePath || '未知文件'}</span>
                                {isBase && <span className="hb-recycle-cand-base">基准</span>}
                                <button className="hb-recycle-btn" onClick={() => jumpToBlock(b.filePath, b.id)}>
                                  打开
                                </button>
                                {canDelete && (
                                  <button
                                    className="hb-recycle-btn is-danger"
                                    onClick={() => void batchDeleteBlocks([b.id])}
                                    title="只把这一块移入回收站（可回退）"
                                  >
                                    删这块
                                  </button>
                                )}
                              </div>
                              <CardMeta
                                chars={(b.content || '').length}
                                updatedAt={b.updatedAt}
                                bytes={(b.content || '').length * 2}
                                compact
                              />
                              {!isBase && base && (
                                <DuplicateDiffView
                                  base={toMember(base)}
                                  other={toMember(b)}
                                  ignoreWhitespace={false}
                                  index={i}
                                  similarityOverride={g.similarity}
                                />
                              )}
                            </div>
                          )
                        })}
                        <div className="hb-recycle-detail-actions">
                          {canDelete && g.memberIds.length > 1 && (
                            <button
                              className="hb-recycle-btn"
                              onClick={() => void batchDeleteBlocks(g.memberIds.slice(1))}
                              title="保留第 1 块，其余移入回收站（可回退）"
                            >
                              一键删其余 {g.memberIds.length - 1} 块
                            </button>
                          )}
                          <span className="hb-recycle-hint">
                            {canDelete ? '也可以逐块勾选，再点底部「移入回收站」' : '「相关」只表示有点关系，不建议删除'}
                          </span>
                        </div>
                      </div>
                    )}
                    <CardMeta
                      filePath={base?.filePath}
                      chars={baseChars}
                      createdAt={base?.createdAt}
                      updatedAt={base?.updatedAt}
                      bytes={baseChars * 2}
                      extra={`${g.memberIds.length} 块`}
                    />
                  </div>
                )
                    })
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'candidates' && (
          <>
            <div className="hb-recycle-list-foot">
              <span>
                {candGroups.length} 组 · {candidates.length} 条
                {pendingCount > 0 ? ` · 待回收 ${pendingCount}` : ''}
                {frozenSkipped > 0 ? (
                  <span title="这些块在记忆森林里属于永冻 / 封存（已声明长期保留），自动规则不再劝删；想清理先去森林解冻">
                    {` · 已跳过 ${frozenSkipped} 块永冻/封存`}
                  </span>
                ) : null}
              </span>
              {candGroups.length > 1 && (
                <button
                  className="hb-recycle-btn"
                  onClick={() =>
                    // 展开/收起作用于**分组**；卡片自己的展开不受这个按钮影响
                    setCollapsedGroups(
                      collapsedGroups.size >= candGroups.length ? new Set() : new Set(candGroups.map((g) => g.key))
                    )
                  }
                >
                  {collapsedGroups.size >= candGroups.length ? '全部展开' : '全部收起'}
                </button>
              )}
            </div>
            {candGroups.length === 0 ? (
              <div className="hb-recycle-empty">
                没有命中清理规则。重复 / 近似内容（含同名重复）在「近重复」页统一处理；
                这里只列内容过短、空壳、零引用、长期未读，以及你在任意视图用「⋯ → 标记为待回收」点过名的块。
              </div>
            ) : (
              candGroups.map((g) => {
                const collapsed = collapsedGroups.has(g.key)
                return (
                  <div key={g.key} className={`hb-recycle-group${collapsed ? ' is-collapsed' : ''}`}>
                    <div
                      className="hb-recycle-group-head"
                      onClick={() =>
                        setCollapsedGroups((prev) => {
                          const next = new Set(prev)
                          if (next.has(g.key)) next.delete(g.key)
                          else next.add(g.key)
                          return next
                        })
                      }
                      title={collapsed ? '展开这一组的卡片' : '收起这一组'}
                    >
                      <span className="hb-recycle-group-caret">{collapsed ? '▸' : '▾'}</span>
                      <span className="hb-recycle-group-name">{g.fileName}</span>
                      <span className="hb-recycle-group-stat">
                        {g.rows.length} 条 · 约 {(g.bytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    {!collapsed && (
                      <div className="hb-recycle-group-body">
                        {g.rows.map((c) => {
                // 待回收卡即使正文很短也要能展开：取消标记的按钮在展开区里
                const canExpand = needsExpand(c.members) || c.kind === 'pending'
                // 有块标题 → 标题用标题、内容进摘要行；没标题 → 内容不占标题位，完整给摘要两行
                const memberTitle = String(c.members[0]?.title || '').trim()
                return (
                  <div
                    key={c.key}
                    className={`hb-recycle-row is-candidate${openCand === c.key ? ' is-open' : ''}`}
                  >
                    <div
                      className="hb-recycle-row-main"
                      onClick={() => {
                        if (canExpand) setOpenCand(openCand === c.key ? null : c.key)
                      }}
                      title={canExpand ? '点开看完整内容再决定' : c.preview || '（无内容）'}
                    >
                      <GroupCheckbox
                        ids={c.blockIds}
                        selected={selected}
                        label="选择这一组"
                        onToggle={() => {
                          const all = c.blockIds.every((id) => selected.has(id))
                          setSelected((prev) => {
                            const next = new Set(prev)
                            for (const id of c.blockIds) {
                              if (all) next.delete(id)
                              else next.add(id)
                            }
                            return next
                          })
                        }}
                      />
                      <span className={`hb-recycle-kind is-${c.kind}`}>{CAND_LABEL[c.kind] ?? '候选'}</span>
                      {/* 有块标题才占标题位；没有就别拿内容去凑标题——内容要给摘要行两行的完整可见 */}
                      {memberTitle ? (
                        <span className="hb-recycle-row-title" title={c.reason}>
                          {memberTitle}
                        </span>
                      ) : (
                        <span className="hb-recycle-spacer" />
                      )}
                      {canExpand && (
                        <span className="hb-recycle-row-expand">{openCand === c.key ? '收起 ▴' : '展开 ▾'}</span>
                      )}
                    </div>
                    {openCand === c.key ? (
                      <div className="hb-recycle-detail">
                        {c.members.map((m, i) => (
                          <div key={m.id} className="hb-recycle-cand-item">
                            <div className="hb-recycle-cand-head">
                              {/* 单块候选不重复文件名（底部那行已有）；多块才需要编号 + 各自路径 */}
                              {c.members.length > 1 && (
                                <>
                                  <input
                                    className="hb-recycle-check"
                                    type="checkbox"
                                    checked={selected.has(m.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={() => toggleSel(m.id)}
                                    aria-label={`选择第 ${i + 1} 块`}
                                  />
                                  <span className="hb-recycle-cand-index">{i + 1}</span>
                                  <span className="hb-recycle-cand-path">{m.filePath || '未知文件'}</span>
                                </>
                              )}
                              <button className="hb-recycle-btn" onClick={() => jumpToBlock(m.filePath, m.id)}>
                                打开
                              </button>
                              <button
                                className="hb-recycle-btn is-danger"
                                onClick={() => void batchDeleteBlocks([m.id])}
                                title="只把这一块移入回收站（可回退）"
                              >
                                删这块
                              </button>
                            </div>
                            {/* 单块候选：底部那行已说了同样的字数和日期，这里不再重复；多块才需要逐块区分 */}
                            {c.members.length > 1 && (
                              <CardMeta chars={m.chars} updatedAt={m.updatedAt} bytes={m.bytes} compact />
                            )}
                            <div className="hb-recycle-cand-body">{m.content || '（无内容）'}</div>
                          </div>
                        ))}
                        {c.kind === 'pending' && (
                          <div className="hb-recycle-detail-actions">
                            <button
                              className="hb-recycle-btn"
                              onClick={() => {
                                for (const id of c.blockIds) void (plugin as any).togglePendingRecycle?.(id)
                                setSelected((prev) => {
                                  const next = new Set(prev)
                                  for (const id of c.blockIds) next.delete(id)
                                  return next
                                })
                                setTick((t) => t + 1)
                              }}
                            >
                              取消待回收标记
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="hb-recycle-row-sub">{c.preview || '（无内容）'}</div>
                    )}
                    {/* 元信息只出现在卡片底部这一行：展开前后都在同一位置，不再重复显示时间 */}
                    <CardMeta
                      filePath={c.filePath}
                      chars={c.members.reduce((s, m) => s + m.chars, 0)}
                      createdAt={c.members[0]?.createdAt}
                      updatedAt={c.members[0]?.updatedAt}
                      bytes={c.bytes}
                      extra={c.members.length > 1 ? `共 ${c.members.length} 块` : undefined}
                    />
                  </div>
                )
                        })}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </>
        )}
      </div>

      {/* ===== 批量操作条：有选中才出现，避免常驻占位 ===== */}
      {selected.size > 0 && (
        <div className="hb-recycle-actions">
          <span className="hb-recycle-actions-count">
            已选 {selected.size} 项 · 约 {(selectedBytes / 1024).toFixed(1)} KB
          </span>
          {tab === 'recent' ? (
            <>
              <button className="hb-recycle-btn is-primary" onClick={() => void batchRestore()}>
                恢复
              </button>
              <button className="hb-recycle-btn" onClick={() => void batchPurge()}>
                彻底删除
              </button>
            </>
          ) : (
            <button className="hb-recycle-btn is-primary" onClick={() => void batchDeleteBlocks([...selected])}>
              移入回收站
            </button>
          )}
          <button className="hb-recycle-btn" onClick={clearSel}>
            取消
          </button>
        </div>
      )}
    </div>
  )
}
