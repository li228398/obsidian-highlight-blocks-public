/**
 * 写作台（左侧边栏） · 写作辅助与管理
 * 灵感来自 Obsidian BookSmith 插件。三段式：
 *   顶部：统计卡片（文档数 / 总字数 / 今日字数 / 目标完成度）
 *   中部：田野牧场「加工区」对应文件夹（田野牧场/合成产物）的全部文档
 *   底部：写作统计（实时字数、写作进度、每日写作量、目标完成度、
 *         中断统计、写作天数、日均字数）
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { App, TFile, Notice, MarkdownView, Menu } from 'obsidian'
import type { IHighlightBlocksPlugin } from '../../views/index'
import { loadPasture, savePasture } from '../../components/field-manor/io'
import type { WritingStats } from '../../components/field-manor/model'
import { RefDiffCard } from '../../components/writing-desk/RefDiffCard'
import { dragState } from '../../components/writing-desk/dragState'
import { parseFootnotes, resolveHeadingChain, buildFootnoteEntry } from '../../components/writing-desk/insertRef'
import { extractBlockIdFromLink, displayBlockName } from '../../utils/helpers'
import { withFileWriteLock } from '../../core/fileLock'
import { scanBacklinks } from '../../components/field-manor/panelsShared'
import { CollapsibleChips } from '../../components/CollapsibleChips'
import { promptTextModal } from '../../utils/promptModal'
import { copyText } from '../../utils/clipboard'
import { swallow } from '../../utils/swallow'
import { countTextWords } from '../../utils/wordCountCore'

/** 写作台/文章库文档所在文件夹（与工坊文章产物一致） */
const WORKSHOP_FOLDER = '田野牧场/文章库'

/** 文档写作草稿区标题（与新建草稿文档 createDraft 保持一致） */
export const DRAFT_HEADING = '## 写作构想与草稿'

/** 文档排序方式：工具栏只用一个「排序」按钮承载，点开为单选菜单（'name' 分支 shownDocs 早已支持，此前无 UI 入口） */
const DOC_SORTS: { key: string; label: string }[] = [
  { key: 'mtime', label: '时间' },
  { key: 'words', label: '字数' },
  { key: 'refs', label: '引用' },
  { key: 'name', label: '名称' },
]

function pad2(n: any) { return n < 10 ? '0' + n : '' + n }
function nowStamp() {
  const d = new Date()
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
}

// 脚注三件套（parseFootnotes / resolveHeadingChain / buildFootnoteEntry）
// 原本这里是逐字复制的私有副本，与 components/writing-desk/insertRef.ts 的导出版完全一致。
// 两份并存会让「写作台插入」与「拖拽入编辑器插入」两条路径的脚注格式各自漂移
// （改了一边忘另一边 → 同一文档里出现两种脚注写法）。现统一复用 insertRef 的导出（见上方 import）。

/** 读取文档写作草稿区内容为行数组（无则返回空数组） */
export async function readDraft(app: App, file: TFile): Promise<string[]> {
  let content = ''
  try { content = await app.vault.read(file) } catch { return [] }
  const idx = content.indexOf(DRAFT_HEADING)
  if (idx < 0) return []
  const rest = content.slice(idx + DRAFT_HEADING.length)
  const next = rest.search(/\n##\s/)
  const block = (next < 0 ? rest : rest.slice(0, next)).trim()
  if (!block) return []
  return block.split('\n').map(l => l.trim()).filter(Boolean)
}

/** 向文档写作草稿区追加一条（无则创建于标题后首个 --- 前；再无则文末） */
export async function appendDraft(app: App, file: TFile, text: string): Promise<void> {
  // 在 process 回调内基于最新内容重做插入，避免 read→modify 之间的并发覆盖
  // 写锁（阶段 0.3）：写作台追加草稿与用户手动编辑同一篇时，读-改-写会互相覆盖
  await withFileWriteLock(file.path, () => app.vault.process(file, (data: string) => {
    const content = data
    const line = '**' + nowStamp() + '**：' + text
    const idx = content.indexOf(DRAFT_HEADING)
    if (idx < 0) {
      const hIdx = content.search(/\n#{1,6}\s/)
      const sepIdx = content.indexOf('\n---')
      let insertAt
      if (hIdx >= 0 && (sepIdx < 0 || hIdx < sepIdx)) {
        insertAt = hIdx
      } else if (sepIdx >= 0) {
        insertAt = sepIdx
      } else {
        insertAt = content.length
      }
      const head = content.slice(0, insertAt)
      const tail = content.slice(insertAt)
      const addition = '\n\n' + DRAFT_HEADING + '\n\n' + line + '\n'
      return head + addition + tail
    }
    const rest = content.slice(idx + DRAFT_HEADING.length)
    const next = rest.search(/\n##\s/)
    const blockEnd = (next < 0 ? rest.length : next)
    const before = content.slice(0, idx + DRAFT_HEADING.length + blockEnd)
    const after = content.slice(idx + DRAFT_HEADING.length + blockEnd)
    const sep = before.endsWith('\n') ? '' : '\n'
    return before + sep + line + '\n' + after
  }))
}

interface WritingDeskViewProps {
  app: App
  plugin: IHighlightBlocksPlugin
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
}

interface DocInfo {
  path: string
  name: string
  words: number
  mtime: number
  today: number
  refs: number
  refIds: string[]
}

function todayStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * 统计文档字数：剥掉 frontmatter / 代码块 / 链接语法后，计数交给三插件共享件
 * `utils/wordCountCore`（2026-11-16 统一口径，与超级大纲「字数」视图一致）。
 *
 * 这里保留的是**文档级预处理**（代码块、wikilink、语法符号），不是字数口径；
 * 计数规则（CJK 字符 + 英文词）不在本地另写一份。
 */
function countWords(raw: string): number {
  if (!raw) return 0
  let text = raw
  text = text.replace(/^---[\s\S]*?\n---\n/, '')          // frontmatter
  text = text.replace(/```[\s\S]*?```/g, ' ')             // 代码块
  text = text.replace(/`[^`]*`/g, ' ')                    // 行内代码
  text = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')   // 链接/图片
  text = text.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2') // wikilink
  text = text.replace(/[#>*_~`\-|=]/g, ' ')               // 常见语法符号
  return countTextWords(text)
}

/** 从文档内容提取引用的高亮块 id（hl-xxx） */
function extractRefIds(content: string): string[] {
  const ids = new Set<string>()
  // 与权威引用提取（referenceService / extractBlockIdFromLink）保持一致：
  // 只解析 [[...]] 链接与 ((...)) 嵌入里的块 id，不裸扫全文正则。
  // 原实现 `/hl-[A-Za-z0-9_-]+/g` 全文匹配有三个问题：
  //   1) 会把文档里高亮块**自己的锚点** `^hl-xxx` 也算成引用 → 自引用虚高（「引用数」凭空 +1）；
  //   2) 会误命中代码块 / URL / 散文里恰好出现的 `hl-` 字样；
  //   3) 字符集 [A-Za-z0-9_-] 与 BLOCK_ID_BODY（a-z0-9\-）分叉：
  //      含大写/下划线的 id 这边认、扫描解析（RE_BLOCK_ID）那边不认，
  //      同一份文档在写作台与田野/引用管理两端引用数对不上。
  const re = /\[\[([^\]]+)\]\]|\(\(([^)]+)\)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    const inner = (m[1] ?? m[2] ?? '').trim()
    const id = extractBlockIdFromLink(inner)
    if (id) ids.add(id)
  }
  return [...ids]
}

/** 正文摘要（前 60 字） */
function snippet(content?: string): string {
  if (!content) return ''
  const text = content.replace(/[#>*_~=\-|]/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > 60 ? text.slice(0, 60) + '…' : text
}

/** 相对时间（基于 mtime），用于文档列表「最后编辑」 */
function relTime(ts: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  const day = 86400000
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前'
  if (diff < day) return Math.floor(diff / 3600000) + ' 小时前'
  if (diff < 2 * day) return '昨天'
  if (diff < 7 * day) return Math.floor(diff / day) + ' 天前'
  if (diff < 30 * day) return Math.floor(diff / (7 * day)) + ' 周前'
  return Math.floor(diff / (30 * day)) + ' 个月前'
}

/** 插入前预览浮层定位（跟随光标、贴边自动翻转，避免溢出视口） */
function previewPopStyle(p: { x: number; y: number }) {
  const w = 300, h = 220
  let left = p.x + 14
  let top = p.y + 14
  if (left + w > window.innerWidth) left = p.x - w - 14
  if (top + h > window.innerHeight) top = window.innerHeight - h - 8
  if (left < 8) left = 8
  if (top < 8) top = 8
  return { position: 'fixed' as const, left, top, width: w, maxHeight: h, zIndex: 9999 }
}

function defaultWS(): WritingStats {
  return { goalDaily: 500, todayDate: '', todayBaseline: 0, todayWritten: 0, history: [], lastTotal: 0 }
}

/** 连续/中断分析：传入升序去重的活跃日期数组 */
function analyzeStreaks(days: string[]): { streak: number; interruptions: number; maxGap: number } {
  if (days.length === 0) return { streak: 0, interruptions: 0, maxGap: 0 }
  const toNum = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) }
  const DAY = 86400000
  const sorted = [...new Set(days)].sort()
  let interruptions = 0
  let maxGap = 0
  for (let i = 1; i < sorted.length; i++) {
    const gap = Math.round((toNum(sorted[i]) - toNum(sorted[i - 1])) / DAY)
    if (gap > 1) { interruptions++; maxGap = Math.max(maxGap, gap - 1) }
  }
  // 当前连续天数：从最后一个活跃日往前数连续
  let streak = 1
  for (let i = sorted.length - 1; i > 0; i--) {
    const gap = Math.round((toNum(sorted[i]) - toNum(sorted[i - 1])) / DAY)
    if (gap === 1) streak++
    else break
  }
  // 若最后活跃日不是今天或昨天，视为已中断，连续天数按最后一段仍返回
  return { streak, interruptions, maxGap }
}

export function WritingDeskView({ app, plugin, onNavigate, isMobile }: WritingDeskViewProps & { isMobile?: boolean }) {
  const [docs, setDocs] = useState<DocInfo[]>([])
  const [stats, setStats] = useState<WritingStats>(defaultWS())
  const [loading, setLoading] = useState(true)
  const [selectedDoc, setSelectedDoc] = useState<string | null>(null)
  const [docFilter, setDocFilter] = useState('')
  const [docGoalInput, setDocGoalInput] = useState('')
  const debRef = useRef<number | null>(null)
  const pdRef = useRef<any>(null)
  const [docSort, setDocSort] = useState('mtime')
  const [folderGroups, setFolderGroups] = useState<string[]>([])
  const [folders, setFolders] = useState<string[]>([])
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(['（未分组）']))
  const [pantry, setPantry] = useState<{ blockId: string; directions: string[]; docPath?: string }[]>([])
  const [pantryDir, setPantryDir] = useState('all')
  const [deskTab, setDeskTab] = useState<'docs' | 'pantry'>('docs')
  const [pantryGroupBy, setPantryGroupBy] = useState<'dir' | 'doc'>('dir')
  const [pantryDoc, setPantryDoc] = useState('all')
  // 批次③：多选批量插入 / 已插入标记 / 插入前预览
  const [selectMode, setSelectMode] = useState(false)
  const [selIds, setSelIds] = useState<Set<string>>(new Set())
  const [insertedIds, setInsertedIds] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<{ b: any; x: number; y: number } | null>(null)
  const previewRef = useRef<HTMLDivElement | null>(null)
  const movePreview = useCallback((x: number, y: number) => {
    const el = previewRef.current
    if (!el) return
    const s = previewPopStyle({ x, y })
    el.style.left = s.left + 'px'
    el.style.top = s.top + 'px'
  }, [])
  // HZ-15：预览浮层是 position:fixed —— 页面一滚动它就停在原地挡住正文；
  // 触摸端还会「点按触发 mouseenter、却永远没有 mouseleave」导致浮层赖着不走。
  // 兜底：滚动 / 点浮层外 / Esc / 视口变化 一律关掉。
  const previewOpen = preview !== null
  useEffect(() => {
    if (!previewOpen) return
    const close = () => setPreview(null)
    const onDown = (e: PointerEvent) => {
      const el = previewRef.current
      if (el && e.target instanceof Node && el.contains(e.target)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('scroll', close, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [previewOpen])
  // HZ-15：触摸设备没有真正的 hover —— 点按会触发 mouseenter 却没有 mouseleave。
  // 所以只在「鼠标 + 精确指针」设备上挂预览浮层；手机端点到卡片就直接跳转（原有主操作）。
  const hoverPreviewOK = typeof window !== 'undefined' && !!window.matchMedia
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  // 阶段 3.2：优先用外部注入的 isMobile（与全插件统一），未注入时回退本地媒体查询
  const isMobileView = isMobile ?? (typeof window !== 'undefined' && !!(window.matchMedia && window.matchMedia('(max-width: 480px)').matches))
  // 概览默认收成一行摘要，把首屏留给文档列表
  const [cardsOpen, setCardsOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(!isMobileView)
  const refTotal = useMemo(() => docs.reduce((sum, d) => sum + d.refs, 0), [docs])
  const workshopFolder = (plugin as any).settings?.workshopFolder || WORKSHOP_FOLDER

  const shownDocs = useMemo(() => {
    const q = docFilter.trim().toLowerCase()
    let result = q ? docs.filter(d => d.name.toLowerCase().includes(q)) : [...docs]
    if (docSort === 'words') result.sort((a, b) => b.words - a.words)
    else if (docSort === 'refs') result.sort((a, b) => b.refs - a.refs)
    else if (docSort === 'name') result.sort((a, b) => a.name.localeCompare(b.name))
    return result
  }, [docs, docFilter, docSort])

  // 按「加工区根目录下的第一级子文件夹」分组（空分组也显示）
  const docGroups = useMemo(() => {
    const wf = workshopFolder
    const map = new Map<string, DocInfo[]>()
    for (const name of folders) map.set(name, [])
    map.set('（未分组）', [])
    for (const d of shownDocs) {
      const rel = d.path.startsWith(wf + '/') ? d.path.slice(wf.length + 1) : d.path
      const seg = rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : '（未分组）'
      if (!map.has(seg)) map.set(seg, [])
      map.get(seg)!.push(d)
    }
    const arr = [...map.entries()].map(([name, items]) => ({
      name,
      items,
      words: items.reduce((sum, x) => sum + x.words, 0),
    }))
    arr.sort((a, b) => b.words - a.words || a.name.localeCompare(b.name))
    return arr
  }, [shownDocs, workshopFolder, folders])

  const toggleGroup = (name: string) => {
    setExpandedGroups(prev => { const nxt = new Set(prev); if (nxt.has(name)) nxt.delete(name); else nxt.add(name); return nxt })
  }
  const patchPasture = useCallback(async (patch: (pd: any) => any) => {
    const pd = await loadPasture(plugin)
    pdRef.current = pd
    const next = patch(pd)
    pdRef.current = next
    await savePasture(plugin, next)
    return next
  }, [plugin])

  const refresh = useCallback(async () => {
    const pd = await loadPasture(plugin)
    setFolderGroups((pd as any).folderGroups || [])
    // 扫描加工区子文件夹，空分组也显示以便后续归类
    const subFolders = new Set<string>()
    for (const f of app.vault.getAllLoadedFiles()) {
      if (!f.path.startsWith(workshopFolder + '/')) continue
      const rel = f.path.slice(workshopFolder.length + 1)
      if (rel.includes('/')) subFolders.add(rel.slice(0, rel.indexOf('/')))
    }
    setFolders([...subFolders].sort((a, b) => a.localeCompare(b)))
    setPantry(((pd as any).plannedRefs || []) as { blockId: string; directions: string[]; docPath?: string }[])
    const ws = pd.writingStats ?? defaultWS()
    const docStats = { ...(pd.docWritingStats || {}) }
    const today = todayStr()
    // 1. 扫描加工区文档（含今日字数 / 引用数量）
    const files = app.vault.getMarkdownFiles().filter(f => f.path.startsWith(workshopFolder + '/'))
    const list: DocInfo[] = []
    let total = 0
    for (const f of files) {
      let words = 0
      let content = ''
      try { content = await app.vault.cachedRead(f); words = countWords(content) } catch { words = 0; content = '' }
      const refIds = extractRefIds(content)
      const prev = docStats[f.path]
      let todayWords = 0
      if (!prev || prev.date !== today) {
        docStats[f.path] = { date: today, baseline: words, today: 0 }
      } else {
        const delta = words - prev.baseline
        if (delta < 0) docStats[f.path] = { date: today, baseline: words, today: 0 }
        else if (delta > prev.today) docStats[f.path] = { ...prev, today: delta }
        todayWords = docStats[f.path].today
      }
      total += words
      list.push({ path: f.path, name: f.basename, words, mtime: f.stat.mtime, today: todayWords, refs: refIds.length, refIds })
    }
    list.sort((a, b) => b.mtime - a.mtime)
    setDocs(list)

    // 2. 全局写作统计（快照法）
    const next: WritingStats = { ...ws, history: [...(ws.history || [])] }
    if (next.todayDate !== today) {
      if (next.todayDate && next.todayWritten > 0) {
        next.history = next.history.filter(x => x.date !== next.todayDate)
        next.history.push({ date: next.todayDate, written: next.todayWritten })
      }
      next.todayDate = today
      next.todayBaseline = total
      next.todayWritten = 0
    } else {
      const delta = total - next.todayBaseline
      if (delta < 0) next.todayBaseline = total
      else if (delta > next.todayWritten) next.todayWritten = delta
    }
    next.lastTotal = total
    setStats(next)
    setLoading(false)

    // 仅在发生变化时落盘，减少写盘频率
    if (JSON.stringify(next) !== JSON.stringify(ws) || JSON.stringify(docStats) !== JSON.stringify(pd.docWritingStats || {})) {
      await patchPasture(pd2 => ({ ...pd2, writingStats: next, docWritingStats: docStats }))
    }
  }, [app, plugin, workshopFolder])

  const createFolderGroup = useCallback(async () => {
    // window.prompt 在 Obsidian(Electron) 下被禁用（返回 null），改用模态输入
    const name = (await promptTextModal(app, {
      title: '新建文章分组',
      hint: '新分组将建在「' + workshopFolder + '/」下。',
      placeholder: '输入分组名…',
      okLabel: '新建分组',
    }) || '').trim()
    if (!name) return
    const safe = name.replace(/[\\/:*?"<>|#^%]/g, '_').trim()
    if (!safe) return
    try {
      await app.vault.createFolder(workshopFolder + '/' + safe)
    } catch (_) {
      /* 已存在 */
      swallow('views/WritingDeskView/WritingDeskView:silent', _)
    }
    const pd = await loadPasture(plugin)
    const next = [...new Set([...(pd as any).folderGroups || [], safe])]
    await patchPasture(pd => ({ ...pd, folderGroups: next }))
    setFolderGroups(next)
    setExpandedGroups(prev => new Set(prev).add(safe))
    new Notice('已新建分组：' + safe)
    await refresh()
  }, [app, plugin, workshopFolder, refresh])

  useEffect(() => { injectWritingDeskStyles() }, [])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, 60000)
    const schedule = () => {
      if (debRef.current) window.clearTimeout(debRef.current)
      debRef.current = window.setTimeout(refresh, 1500)
    }
    const onModify = (f: any) => { if (f instanceof TFile && f.path.startsWith(workshopFolder + '/')) schedule() }
    const evM = app.vault.on('modify', onModify)
    const evC = app.vault.on('create', onModify)
    const evD = app.vault.on('delete', onModify)
    return () => {
      window.clearInterval(timer)
      if (debRef.current) window.clearTimeout(debRef.current)
      app.vault.offref(evM); app.vault.offref(evC); app.vault.offref(evD)
    }
  }, [refresh, app])


  const saveDocGoal = useCallback(async () => {
    if (!selectedDoc) return
    const g = parseInt(docGoalInput, 10)
    if (isNaN(g) || g < 0) return
    const pd = await loadPasture(plugin)
    const ws = pd.writingStats ?? defaultWS()
    const docGoals = { ...(ws.docGoals || {}), [selectedDoc]: g }
    const nextWs = { ...ws, docGoals }
    await patchPasture(pd => ({ ...pd, writingStats: nextWs }))
    setStats(nextWs)
    setDocGoalInput('')
    new Notice('已设定本文档目标字数')
  }, [docGoalInput, selectedDoc, plugin])

  const openDoc = (path: string) => onNavigate(path)

  // 选中文档详情
  const selected = useMemo(() => docs.find(d => d.path === selectedDoc) || null, [docs, selectedDoc])
  const [draftLines, setDraftLines] = useState<string[]>([])
  const [draftInput, setDraftInput] = useState('')
  useEffect(() => {
    let alive = true
    if (selected) {
      const f = app.vault.getAbstractFileByPath(selected.path)
      if (f instanceof TFile) {
        readDraft(app, f).then(lines => { if (alive) setDraftLines(lines) })
      } else { setDraftLines([]) }
    } else { setDraftLines([]) }
    return () => { alive = false }
  }, [selected, app])
  const appendDraftIdea = useCallback(async (text: string) => {
    if (!selected || !text.trim()) return
    const f = app.vault.getAbstractFileByPath(selected.path)
    if (!(f instanceof TFile)) return
    await appendDraft(app, f, text.trim())
    setDraftInput('')
    const lines = await readDraft(app, f)
    setDraftLines(lines)
    plugin.updateViews()
  }, [selected, app, plugin])
  // 本文档目标进度
  const docGoal = selected ? (stats.docGoals?.[selected.path] ?? null) : null
  const docPct = docGoal && selected ? Math.min(100, Math.round((selected.words / docGoal) * 100)) : 0
  const detailIndex = useMemo(() => shownDocs.findIndex(d => d.path === selectedDoc), [shownDocs, selectedDoc])
  // 引用管理：选中文档引用的高亮块
  const refBlocks = useMemo(() => {
    if (!selected) return []
    const all = (plugin as any).blocks || []
    return selected.refIds
      .map((id: string) => all.find((b: any) => b.id === id))
      .filter(Boolean)
  }, [selected, (plugin as any).blocks])

  // 本文档「决定引用」素材：plannedRefs 中 docPath === 当前文档
  const decidedBlocks = useMemo(() => {
    if (!selected) return []
    const all = (plugin as any).blocks || []
    return pantry
      .filter(p => p.docPath === selected.path)
      .map(p => all.find((b: any) => b.id === p.blockId))
      .filter(Boolean)
  }, [selected, pantry, (plugin as any).blocks])

  // 本文档大纲（用于「大纲 / 已引清单」面板）
  const outline = useMemo(() => {
    if (!selected) return []
    const f = app.vault.getAbstractFileByPath(selected.path)
    if (!(f instanceof TFile)) return []
    const heads = app.metadataCache.getFileCache(f as TFile)?.headings || []
    return heads.map(h => ({ level: h.level, heading: h.heading, line: h.position.start.line }))
  }, [selected, app])

  // 全库块 id → block 索引：素材库 / 引用差异按 id 关联时避免 O(n×m) 反复 find
  const blocksById = useMemo(() => {
    const map = new Map<string, any>()
    for (const b of ((plugin as any).blocks || [])) map.set(b.id, b)
    return map
  }, [(plugin as any).blocks])

  // 素材库：已计划引用的高亮块（plannedRefs）
  const pantryDirs = useMemo(() => [...new Set(pantry.flatMap(p => p.directions || []))], [pantry])
  const pantryDocs = useMemo(() => [...new Set(pantry.map(p => p.docPath).filter(Boolean) as string[])], [pantry])
  const [pantryQuery, setPantryQuery] = useState('')
  const pantryBlocks = useMemo(() => {
    const q = pantryQuery.trim().toLowerCase()
    return pantry
      .filter(p => {
        if (pantryGroupBy === 'doc') { if (pantryDoc !== 'all' && p.docPath !== pantryDoc) return false }
        else { if (pantryDir !== 'all' && !(p.directions || []).includes(pantryDir)) return false }
        if (!q) return true
        const b: any = blocksById.get(p.blockId)
        const hay = ((b?.title || '') + ' ' + (b?.content || '') + ' ' + (p.directions || []).join(' ') + ' ' + (p.docPath || '')).toLowerCase()
        return hay.includes(q)
      })
      .map(p => ({ directions: p.directions || [], docPath: p.docPath, block: blocksById.get(p.blockId) }))
      .filter(x => x.block)
  }, [pantry, pantryDir, pantryGroupBy, pantryDoc, pantryQuery, blocksById])

  // 本文档「决定引用」素材（牧场计划引用）→ 引用差异面板 reqRefs
  const reqRefs = useMemo(() => {
    if (!selected) return []
    return pantry
      .filter((p: any) => p.docPath === selected.path)
      .map((p: any) => ({ directions: p.directions || [], docPath: p.docPath, block: blocksById.get(p.blockId) }))
      .filter((x: any) => x.block)
  }, [selected, pantry, blocksById])
  // 写作台 ↔ 集市双向可见：卡片「被引 N 处」。此前只有集市看得到，写作台这边完全看不到，
  // 于是「这张卡到底被用了几次」只能在另一个视图里查，来回切。
  const [citeBackMap, setCiteBackMap] = useState<Record<string, string[]>>({})
  const citeWatchKey = useMemo(
    () => Array.from(new Set([...refBlocks.map((b: any) => b?.id), ...reqRefs.map((r: any) => r?.block?.id)].filter(Boolean))).join(','),
    [refBlocks, reqRefs],
  )
  useEffect(() => {
    let alive = true
    const ids = citeWatchKey ? citeWatchKey.split(',') : []
    if (ids.length === 0) return
    void (async () => {
      try {
        const m: any = await scanBacklinks(app, ids)
        if (!alive) return
        const out: Record<string, string[]> = {}
        for (const k of Object.keys(m || {})) out[k] = m[k]?.back ?? []
        setCiteBackMap(out)
      } catch (e) {
        /* 扫描失败就保持空，不打扰使用 */
        swallow('views/WritingDeskView/WritingDeskView:silent', e)
      }
    })()
    return () => { alive = false }
  }, [app, citeWatchKey])
  const pendingCount = useMemo(() => {
    if (!selected) return 0
    const ids = new Set(selected.refIds || [])
    return reqRefs.filter((x: any) => x.block && !ids.has(x.block.id)).length
  }, [selected, reqRefs])
  const copyEmbed = useCallback((b: any) => {
    const base = String(b.filePath || '').split('/').pop()?.replace(/\.md$/, '') || ''
    // 走 copyText：裸 writeText 失败会变成「未处理的 Promise 拒绝」，且照样提示「已复制」
    void copyText('![[' + base + '#^' + b.id + ']]', { ok: '已复制嵌入引用，粘贴到文档即可', label: '写作台·复制嵌入引用' })
  }, [])

  // 已插入标记：同步「当前活跃编辑器文档」里已引用的高亮块 id 集合
  const syncInserted = useCallback(() => {
    try {
      const ws: any = app.workspace
      if (!ws || typeof ws.getActiveViewOfType !== 'function') { setInsertedIds(new Set()); return }
      const view = ws.getActiveViewOfType(MarkdownView)
      const ed = (view as any)?.editor
      if (ed && typeof ed.getValue === 'function') {
        setInsertedIds(new Set(extractRefIds(ed.getValue())))
      } else if (selected) {
        setInsertedIds(new Set(selected.refIds))
      } else {
        setInsertedIds(new Set())
      }
    } catch {
      setInsertedIds(new Set())
    }
  }, [app, selected])

  useEffect(() => {
    syncInserted()
    const ws: any = app.workspace
    if (!ws || typeof ws.on !== 'function') return
    const onLeafOrEdit = () => syncInserted()
    const evL = ws.on('active-leaf-change', onLeafOrEdit as any)
    const evE = ws.on('editor-change', onLeafOrEdit as any)
    return () => { try { ws.offref(evL); ws.offref(evE) } catch (e) {
      swallow('views/WritingDeskView/WritingDeskView:silent', e)
    } }
  }, [syncInserted, app])

  const toggleSel = useCallback((id: string) => {
    setSelIds(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }, [])

  // X4：把高亮块一键插入到当前活跃文档光标处，并自动维护文末「## 引用来源」脚注
  // 光标处插 [n] 角标；同一源块在本文复用同一 [n]；文末追加含大纲路径 + 块链接的来源清单
  const insertBlockToActiveEditor = useCallback((b: any) => {
    const view = app.workspace.getActiveViewOfType(MarkdownView)
    if (!view || !(view as any).editor) {
      void copyText('[1] ', {
        ok: '当前没有打开的文档，已复制 [1] 标记，请在文档中粘贴并维护「## 引用来源」',
        label: '写作台·复制[1]标记',
      })
      return
    }
    const editor = (view as any).editor
    const file = (view as any).file
    const content = editor.getValue()
    const parsed = parseFootnotes(content)
    const existing = parsed.entries.find((e) => e.blockId === b.id)
    const n = existing ? existing.n : parsed.maxN + 1
    const outline = resolveHeadingChain(app, b)
    const entry = buildFootnoteEntry(n, b, outline)
    // 1) 光标处插入 [n] 角标
    editor.replaceSelection('[' + n + '] ')
    // 2) 仅当本文尚未引用该块时，维护文末「## 引用来源」
    if (!existing) {
      if (parsed.sectionIndex >= 0) {
        const atLine = parsed.lastEntryLine >= 0 ? parsed.lastEntryLine : parsed.sectionIndex
        const ch = editor.getLine(atLine).length
        editor.replaceRange('\n' + entry, { line: atLine, ch })
      } else {
        const lastLine = editor.lastLine()
        const endCh = editor.getLine(lastLine).length
        const prefix = editor.getLine(lastLine).trim() !== '' ? '\n\n' : (content.endsWith('\n') ? '' : '\n')
        editor.replaceRange(prefix + '## 引用来源\n' + entry + '\n', { line: lastLine, ch: endCh })
      }
    }
    const fileName = String(file?.path || '当前文档').split('/').pop()
    new Notice('已插入引用 [' + n + '] 到「' + fileName + '」并维护引用来源')
  }, [app])

  // 批量插入：把多个高亮块一次性插入活跃文档光标处（复用单条插入逻辑）
  const batchInsert = useCallback(() => {
    const blocks = [...selIds].map(id => blocksById.get(id)).filter(Boolean)
    if (blocks.length === 0) return
    const view = app.workspace.getActiveViewOfType(MarkdownView)
    if (!view || !(view as any).editor) {
      new Notice('当前没有打开的文档，无法批量插入，请先打开一个文档')
      return
    }
    blocks.forEach((b: any) => insertBlockToActiveEditor(b))
    new Notice('已批量插入 ' + blocks.length + ' 条引用到「' + String((view as any).file?.path || '当前文档').split('/').pop() + '」')
    setSelIds(new Set()); setSelectMode(false)
    syncInserted()
  }, [app, blocksById, selIds, insertBlockToActiveEditor, syncInserted])

  // ---------- 派生指标 ----------
  const m = useMemo(() => {
    const totalWords = docs.reduce((s, d) => s + d.words, 0)
    const activeDays = [...(stats.history || [])]
    if (stats.todayDate && stats.todayWritten > 0) activeDays.push({ date: stats.todayDate, written: stats.todayWritten })
    const written = activeDays.filter(x => x.written > 0)
    const writingDays = written.length
    const totalWritten = written.reduce((s, x) => s + x.written, 0)
    const avgDaily = writingDays ? Math.round(totalWritten / writingDays) : 0
    const { streak, interruptions, maxGap } = analyzeStreaks(written.map(x => x.date))
    return { totalWords, writingDays, avgDaily, streak, interruptions, maxGap, totalWritten }
  }, [docs, stats])

  // ---------- 批次②：写作台 → 计划引用（决定引用）反向写回 ----------

  /** 把某高亮块「决定引用」到目标文档（回写 plannedRefs.docPath）。
   * 目标优先级：显式传入 > 编辑区当前打开的 Markdown 文档 > 选中文档；都没有则提示。
   * 写入后刷新写作台并广播，田野侧按计划引用 + 实际回链自动感知去向。 */
  const decideRefToDoc = useCallback(async (blockId: string, targetDoc?: string) => {
    let target = targetDoc
    if (!target) {
      const view = app.workspace.getActiveViewOfType(MarkdownView)
      const f = (view as any)?.file
      if (f instanceof TFile) target = f.path
    }
    if (!target) target = selected?.path
    if (!target) { new Notice('请先在编辑区打开或选中一个文档，再绑文章'); return }
    const pd0: any = await loadPasture(plugin)
    const refs: any[] = pd0.plannedRefs || []
    const ex = refs.find((r: any) => r.blockId === blockId)
    const nextRefs = ex
      ? refs.map((r: any) => r.blockId === blockId ? { ...r, docPath: target } : r)
      : [...refs, { blockId, directions: ex?.directions || [], docPath: target }]
    await patchPasture(pd => ({ ...pd, plannedRefs: nextRefs }))
    await refresh()
    plugin.updateViews()
    const b: any = (plugin as any).blocks?.find((x: any) => x.id === blockId)
    new Notice('已绑文章到「' + String(target).split('/').pop() + '」：' + (b?.title || b?.content?.slice(0, 12) || '卡片'))
  }, [app, plugin, selected, refresh])

  /** 解除某块的决定引用（从 plannedRefs 移除） */
  const clearRef = useCallback(async (blockId: string) => {
    const pd0: any = await loadPasture(plugin)
    const nextRefs: any[] = (pd0.plannedRefs || []).filter((r: any) => r.blockId !== blockId)
    await patchPasture(pd => ({ ...pd, plannedRefs: nextRefs }))
    await refresh()
    plugin.updateViews()
    new Notice('已解除该块的绑文章')
  }, [plugin, refresh])

  /** 当前排序方式的中文标签（工具栏单一排序按钮显示用） */
  const docSortLabel = DOC_SORTS.find(o => o.key === docSort)?.label ?? '时间'

  /** 排序下拉：一个按钮 + 单选菜单，取代原来的三个并列 chip */
  const openSortMenu = useCallback((e: React.MouseEvent) => {
    const menu = new Menu()
    DOC_SORTS.forEach(o => {
      menu.addItem(item => item
        .setTitle(o.label)
        .setChecked(docSort === o.key)
        .onClick(() => setDocSort(o.key)))
    })
    menu.showAtMouseEvent((e as any).nativeEvent)
  }, [docSort])

  /** 清空素材库的全部筛选条件（搜索词 + 方向/产出文档过滤） */
  const clearPantryFilters = useCallback(() => {
    setPantryQuery(''); setPantryDir('all'); setPantryDoc('all')
  }, [])

  return (
    <div className="writing-desk-view-container">
      {selected ? (
        <div className="wd-detail-view">
          <div className="wd-detail-bar">
            <button className="wd-back" onClick={() => setSelectedDoc(null)} title="返回文档列表">← 返回</button>
            <button className="wd-nav-arrow" disabled={detailIndex <= 0} onClick={(e) => { if (detailIndex > 0) setSelectedDoc(shownDocs[detailIndex - 1].path) }} title="上一个文档" style={{border:'none', background:'var(--background-secondary)', color:'var(--text-normal)', borderRadius:7, padding:'5px 9px', cursor:'pointer', fontSize:12, fontWeight:700}}>◂</button>
            <button className="wd-nav-arrow" disabled={detailIndex >= shownDocs.length - 1} onClick={(e) => { if (detailIndex < shownDocs.length - 1) setSelectedDoc(shownDocs[detailIndex + 1].path) }} title="下一个文档" style={{border:'none', background:'var(--background-secondary)', color:'var(--text-normal)', borderRadius:7, padding:'5px 9px', cursor:'pointer', fontSize:12, fontWeight:700}}>▸</button>
            <div className="wd-detail-title" title={selected.path}>📄 {selected.name}</div>
            <button className="wd-mini-btn" onClick={() => openDoc(selected.path)} title="在库中打开该文档">↗ 打开</button>
          </div>
          <div className="wd-detail-body">
            <div className="wd-cards3">
              <div className="wd-card"><div className="wd-card-num">{selected.words.toLocaleString()}</div><div className="wd-card-label">总字数</div></div>
              <div className="wd-card"><div className="wd-card-num">{selected.today.toLocaleString()}</div><div className="wd-card-label">今日字数</div></div>
              <div className="wd-card"><div className="wd-card-num">{selected.refs}</div><div className="wd-card-label">引用数</div></div>
            </div>
            <div className="wd-draft-panel">
              <div className="wd-draft-title">📝 写作草稿（持续记录）</div>
              <div className="wd-draft-list">
                {draftLines.length === 0
                  ? <div className="wd-draft-empty">暂无草稿，写一条初始构思吧</div>
                  : draftLines.map((l, i) => <div className="wd-draft-item" key={i}>{l}</div>)}
              </div>
              <textarea className="wd-draft-input" placeholder="写一条想法，自动带时间戳追加到文档草稿区…" value={draftInput} onChange={(e) => setDraftInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { appendDraftIdea(draftInput); } }} />
              <div className="wd-draft-hint">提示：Ctrl / ⌘ + Enter 快速追加到文档草稿区</div>
              <button className="hb-btn-action" onClick={() => appendDraftIdea(draftInput)}>＋ 追加想法</button>
            </div>
            <div className="wd-progress-box">
              <div className="wd-cards3">
                <div className="wd-card"><div className="wd-card-num">{docGoal ? docPct + '%' : '—'}</div><div className="wd-card-label">本文档进度</div></div>
                <div className="wd-card"><div className="wd-card-num">{pendingCount}</div><div className="wd-card-label">待嵌入</div></div>
                <div className="wd-card"><div className="wd-card-num">{refBlocks.length}</div><div className="wd-card-label">已引用</div></div>
              </div>
              <div className="wd-progress"><div className="wd-progress-fill" style={{ width: (docGoal ? docPct : 0) + '%' }} /></div>
              <div className="wd-progress-sub">总 {selected.words.toLocaleString()} / 目标 {docGoal ? docGoal.toLocaleString() : '未设'} 字</div>
              <div className="wd-goal-edit">
                <input type="number" className="wd-goal-input" placeholder={docGoal ? ('本文档目标 ' + docGoal.toLocaleString() + ' 字') : '设定本文档目标字数'} value={docGoalInput} onChange={(e) => setDocGoalInput(e.target.value)} />
                <button className="wd-mini-btn" onClick={saveDocGoal} disabled={!selectedDoc}>设定</button>
              </div>
            </div>
            <div className="wd-head" style={{ marginTop: '14px' }}>
              <span className="wd-head-title">📑 本文档大纲（{outline.length}）</span>
              <span className="wd-head-hint">点击跳转标题</span>
            </div>
            <div className="wd-outline">
              {outline.length === 0 && <div className="wd-empty">该文档暂无标题</div>}
              {outline.map((h, i) => (
                <div key={i} className={'wd-outline-item lv' + h.level} onClick={() => onNavigate(selected.path, h.line)} title={'跳转到：' + h.heading}>
                  <span className="wd-outline-hash">{'#'.repeat(h.level)}</span> {h.heading}
                </div>
              ))}
            </div>
            <div className="wd-head" style={{ marginTop: '14px' }}>
              <span className="wd-head-title">🔗 已引清单（{selected.refIds.length}）</span>
              <span className="wd-head-hint">本文档已引用的高亮块，点击跳转</span>
            </div>
            <div className="wd-ref-list">
              {refBlocks.length === 0 && (
                <div className="wd-empty">该文档暂无引用高亮块<br />正文中用 <code>![[笔记#^hl-xxx]]</code> 引用即可出现在此</div>
              )}
              {refBlocks.map(b => (
                <div key={b.id} className="wd-ref-item" role="button" tabIndex={0}
                  draggable
                  onDragStart={(e) => { dragState.blockId = b.id; try { (e as any).dataTransfer.setData('text/plain', '[1]'); (e as any).dataTransfer.effectAllowed = 'copy' } catch (e) {
                    swallow('views/WritingDeskView/WritingDeskView:silent', e)
                  } }}
                  onDragEnd={() => { dragState.blockId = null }}
                  onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(b.filePath, b.lineNumber, b.id) } }}
                  onMouseEnter={hoverPreviewOK ? (e) => setPreview({ b, x: e.clientX, y: e.clientY }) : undefined}
                  onMouseMove={hoverPreviewOK ? (e) => movePreview(e.clientX, e.clientY) : undefined}
                  onMouseLeave={hoverPreviewOK ? () => setPreview(null) : undefined}
                  title="跳转到该高亮块（可拖入编辑器）">
                  <div className="wd-ref-top">
                    <div className="wd-ref-title">{displayBlockName(b)}</div>
                    <div className="wd-ref-actions">
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); copyEmbed(b) }} title="复制嵌入引用" aria-label="复制嵌入引用">复制</button>
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); insertBlockToActiveEditor(b) }} title="插入引用 [n] 到光标，并自动维护文末「## 引用来源」脚注" aria-label="插入引用到光标">插入</button>
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); decideRefToDoc(b.id, selected?.path) }} title="绑文章到本文档（回写计划引用，让大河田野感知）" aria-label="绑文章到本文档">绑文章</button>
                    </div>
                  </div>
                  <div className="wd-ref-content">{snippet(b.content)}</div>
                </div>
              ))}
            </div>
            <div className="wd-head" style={{ marginTop: '14px' }}>
              <span className="wd-head-title">🧺 本文档已绑文章素材（{decidedBlocks.length}）</span>
              <span className="wd-head-hint">集市「绑文章」绑到本文档的块</span>
            </div>
            <div className="wd-ref-list">
              {decidedBlocks.length === 0 && (
                <div className="wd-empty">本文档暂无「已绑文章」素材<br />在大河田野把高亮块「绑文章」到本文档，即可在此一键复制嵌入</div>
              )}
              {decidedBlocks.map(b => (
                <div key={b.id}
                  className={'wd-ref-item' + (insertedIds.has(b.id) ? ' wd-ref-item--inserted' : '')}
                  role="button" tabIndex={0}
                  draggable
                  onDragStart={(e) => { dragState.blockId = b.id; try { (e as any).dataTransfer.setData('text/plain', '[1]'); (e as any).dataTransfer.effectAllowed = 'copy' } catch (e) {
                    swallow('views/WritingDeskView/WritingDeskView:silent', e)
                  } }}
                  onDragEnd={() => { dragState.blockId = null }}
                  onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(b.filePath, b.lineNumber, b.id) } }}
                  onMouseEnter={hoverPreviewOK ? (e) => setPreview({ b, x: e.clientX, y: e.clientY }) : undefined}
                  onMouseMove={hoverPreviewOK ? (e) => movePreview(e.clientX, e.clientY) : undefined}
                  onMouseLeave={hoverPreviewOK ? () => setPreview(null) : undefined}
                  title="跳转到该高亮块（可拖入编辑器）">
                  <div className="wd-ref-top">
                    <div className="wd-ref-title">{displayBlockName(b)}</div>
                    <div className="wd-ref-actions">
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); copyEmbed(b) }} title="复制嵌入引用，粘贴到文档即可引用" aria-label="复制嵌入引用">复制</button>
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); insertBlockToActiveEditor(b) }} title="插入引用 [n] 到光标，并自动维护文末「## 引用来源」脚注" aria-label="插入引用到光标">插入</button>
                      <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); clearRef(b.id) }} title="解除该块的绑文章" aria-label="解除绑文章">解除</button>
                    </div>
                  </div>
                  {insertedIds.has(b.id)
                    ? <div className="wd-dir-badge wd-inserted-badge">✓ 已写进正文</div>
                    : <div className="wd-dir-badge wd-wait-badge">⏳ 待嵌入</div>}
                  <div className="wd-ref-content">{snippet(b.content)}</div>
                </div>
              ))}
            </div>
            {/* 引用差异卡（待嵌入对比）：放在详情态，选中文档且本文明文有「牧场已绑文章」块时显示。
                RefDiffCard 自带「🔗 引用差异 N」标题与「待嵌入/已落地/计划外」小结，故此不再重复标题。 */}
            {reqRefs.length > 0 && (
              <RefDiffCard
                reqRefs={reqRefs}
                actualIds={new Set(selected.refIds ?? [])}
                onNavigate={onNavigate}
                copyEmbed={copyEmbed}
                insertBlockToActiveEditor={insertBlockToActiveEditor}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="wd-list-view">
          <div className="wd-tabbar" role="tablist">
            <button className={'wd-tab' + (deskTab === 'docs' ? ' wd-tab--on' : '')} role="tab" aria-selected={deskTab === 'docs'} onClick={() => setDeskTab('docs')}>📁 文档</button>
            <button className={'wd-tab' + (deskTab === 'pantry' ? ' wd-tab--on' : '')} role="tab" aria-selected={deskTab === 'pantry'} onClick={() => setDeskTab('pantry')}>🧺 素材库{pantryBlocks.length ? <span className="wd-tab-count">{pantryBlocks.length}</span> : null}</button>
          </div>
          {deskTab === 'docs' && (
          <div className="wd-cards-wrap">
            {cardsOpen ? (
              <>
                <div className="wd-cards-head" onClick={() => setCardsOpen(false)} role="button" tabIndex={0}
                     onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCardsOpen(false) } }}>
                  <span>📊 概览</span>
                  <span className="wd-cards-toggle">▾ 收起</span>
                </div>
                <div className="wd-cards">
                  <div className="wd-card"><div className="wd-card-num">{docs.length}</div><div className="wd-card-label">文档数</div></div>
                  <div className="wd-card"><div className="wd-card-num">{m.totalWords.toLocaleString()}</div><div className="wd-card-label">总字数</div></div>
                  <div className="wd-card"><div className="wd-card-num">{stats.todayWritten.toLocaleString()}</div><div className="wd-card-label">今日字数</div></div>
                  <div className="wd-card"><div className="wd-card-num">{refTotal}</div><div className="wd-card-label">引用总数</div></div>
                </div>
              </>
            ) : (
              <div className="wd-summary" onClick={() => setCardsOpen(true)} role="button" tabIndex={0}
                   onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCardsOpen(true) } }}
                   title="展开完整概览">
                <span className="wd-summary-item"><b>{docs.length}</b> 文档</span>
                <span className="wd-summary-item"><b>{m.totalWords.toLocaleString()}</b> 总字数</span>
                <span className="wd-summary-item"><b>{stats.todayWritten.toLocaleString()}</b> 今日</span>
                <span className="wd-summary-item"><b>{refTotal}</b> 引用</span>
                <span className="wd-cards-toggle">▸</span>
              </div>
            )}
          </div>
          )}
          {deskTab === 'docs' && (
          <div className="wd-docs">
            <div className="wd-head">
              <span className="wd-head-title">📁 加工区文档 <span className="wd-count">{shownDocs.length}</span></span>
              <div className="wd-head-actions">
                <button className="wd-mini-btn wd-refresh-btn" onClick={refresh} title="刷新列表与统计" aria-label="刷新"><span className="wd-refresh-icon">↻</span><span className="wd-refresh-text">刷新</span></button>
              </div>
            </div>
            <div className="wd-toolbar">
              <input type="text" placeholder="筛选文档名…" value={docFilter}
                onChange={e => setDocFilter(e.target.value)}
                className="wd-filter-input"
                aria-label="筛选文档名" />
              <button className="wd-mini-btn wd-sort-btn" onClick={openSortMenu} title="切换排序方式"
                      aria-label={'排序方式：' + docSortLabel} aria-haspopup="menu">排序：{docSortLabel} ▾</button>
              <button className="wd-mini-btn wd-newgroup-btn" onClick={createFolderGroup} title="在加工区下新建一个文章分组文件夹">＋ 分组</button>
              <span className="wd-group-count">共 {docGroups.length} 组 · {shownDocs.length} 篇</span>
            </div>
            <div className="wd-doc-list">
              {loading && <div className="wd-empty">加载中…</div>}
              {!loading && shownDocs.length === 0 && (
                <div className="wd-empty">{docs.length === 0 ? (
                  <>「{workshopFolder}」暂无文档<br />在大河田野·工坊写作即可产出<br /><span style={{ fontSize: 10, color: 'var(--text-faint)' }}>（若文件夹名已改，请在设置 → 加工区/写作台文档文件夹 检查路径）</span></>
                ) : '没有匹配的文档'}</div>
              )}
              {docGroups.map(g => (
                <div key={g.name} className="wd-group">
                  <div className="wd-group-head" onClick={() => toggleGroup(g.name)} title={g.name}>
                    <span className="wd-group-caret">{expandedGroups.has(g.name) ? '▾' : '▸'}</span>
                    <span className="wd-group-name">📁 {g.name}</span>
                    <span className="wd-group-meta">{g.items.length} 篇 · {g.words.toLocaleString()} 字</span>
                  </div>
                  {expandedGroups.has(g.name) && g.items.length === 0 && (
                    <div className="wd-group-empty">该分组暂无文档，可在文档列表中拖拽或移动文件至此</div>
                  )}
                  {expandedGroups.has(g.name) && g.items.map(d => (
                    <div key={d.path} className={'wd-doc-row' + (selectedDoc === d.path ? ' wd-doc-row--active' : '')}
                         onClick={() => setSelectedDoc(d.path)} title={d.path}>
                      <div className="wd-doc-main">
                        <div className="wd-doc-name">{d.name}</div>
                        <div className="wd-doc-data">
                          <span><i>总</i>{d.words.toLocaleString()}</span>
                          <span><i>今</i>{d.today.toLocaleString()}</span>
                          <span><i>引</i>{d.refs}</span>
                        </div>
                      </div>
                      <div className="wd-doc-go">›</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          )}
          {deskTab === 'pantry' && (
          <div className="wd-pantry-page">
          <div className="wd-pantry">
            <div className="wd-head">
              <span className="wd-head-title">🧺 素材库 <span className="wd-count">{pantryBlocks.length}</span>{(pantryQuery.trim() !== '' || pantryDir !== 'all' || pantryDoc !== 'all') && <span className="wd-head-hint"> / 共 {pantry.length}</span>}</span>
              <button className={'wd-mini-btn' + (selectMode ? ' wd-mini-btn--on' : '')} onClick={() => { setSelectMode(o => !o); if (selectMode) setSelIds(new Set()) }} title="多选模式：勾选多个块后批量插入">多选</button>
            </div>
            <div className="wd-search-wrap">
              <input
                className="wd-filter-input wd-pantry-search"
                placeholder="搜索素材：标题 / 内容 / 方向 / 文档…"
                value={pantryQuery}
                onChange={(e) => setPantryQuery(e.target.value)}
              />
              {pantryQuery.trim() !== '' && (
                <button className="wd-search-clear" onClick={() => setPantryQuery('')} title="清除搜索" aria-label="清除搜索">✕</button>
              )}
            </div>
            {selIds.size > 0 && (
              <div className="wd-multisel-bar">
                <span className="wd-multisel-count">已选 {selIds.size}</span>
                <button className="wd-mini-btn wd-mini-btn--accent" onClick={batchInsert} title="批量插入到当前/活跃文档光标处">批量插入</button>
                <button className="wd-mini-btn" onClick={() => { setSelIds(new Set()); setSelectMode(false) }}>取消</button>
              </div>
            )}
            {/* 默认只占一行（放不下的裁掉），「展开」后换行显示全部筛选方向 / 文档 */}
            <CollapsibleChips className="wd-chips">
              <button className={'wd-chip' + (pantryGroupBy === 'dir' ? ' wd-chip--on' : '')} onClick={() => { setPantryGroupBy('dir'); setPantryDir('all') }}>按方向</button>
              <button className={'wd-chip' + (pantryGroupBy === 'doc' ? ' wd-chip--on' : '')} onClick={() => { setPantryGroupBy('doc'); setPantryDoc('all') }}>按产出文档</button>
              <span className="wd-chip-sep" />
              <button
                className={'wd-chip' + ((pantryGroupBy === 'doc' ? pantryDoc === 'all' : pantryDir === 'all') ? ' wd-chip--on' : '')}
                onClick={() => { if (pantryGroupBy === 'doc') setPantryDoc('all'); else setPantryDir('all') }}
              >全部</button>
              {pantryGroupBy === 'doc'
                ? pantryDocs.map(d => (
                  <button key={d} className={'wd-chip' + (pantryDoc === d ? ' wd-chip--on' : '')} onClick={() => setPantryDoc(d)} title={d}>{String(d || '').split('/').pop()}</button>
                ))
                : pantryDirs.map(d => (
                  <button key={d} className={'wd-chip' + (pantryDir === d ? ' wd-chip--on' : '')} onClick={() => setPantryDir(d)} title={d}>{(d || '').slice(0, 12)}</button>
                ))}
            </CollapsibleChips>
            {(pantryQuery.trim() !== '' || pantryDir !== 'all' || pantryDoc !== 'all') && (
              <div className="wd-filter-bar">
                <span className="wd-filter-count">命中 {pantryBlocks.length} / {pantry.length}</span>
                <button className="wd-mini-btn" onClick={clearPantryFilters} title="清除搜索与方向 / 文档筛选">清除筛选</button>
              </div>
            )}
            <div className="wd-ref-list wd-pantry-list">
              {pantry.length === 0 && (
                <div className="wd-empty">暂无素材<br />在大河田野把高亮块「定方向」或「绑文章」到文档，即可进入素材库</div>
              )}
              {pantry.length > 0 && pantryBlocks.length === 0 && (
                <div className="wd-empty">没有匹配的素材<br />
                  <button className="wd-mini-btn" onClick={clearPantryFilters} style={{ marginTop: 6 }}>清除筛选条件</button>
                </div>
              )}
              {pantryBlocks.map(({ block: b, directions, docPath }) => (
                <div key={b.id}
                  className={'wd-ref-item' + (selectMode && selIds.has(b.id) ? ' wd-ref-item--sel' : '') + (insertedIds.has(b.id) ? ' wd-ref-item--inserted' : '')}
                  role="button" tabIndex={0}
                  draggable={!selectMode}
                  onDragStart={(e) => { dragState.blockId = b.id; try { (e as any).dataTransfer.setData('text/plain', '[1]'); (e as any).dataTransfer.effectAllowed = 'copy' } catch (e) {
                    swallow('views/WritingDeskView/WritingDeskView:silent', e)
                  } }}
                  onDragEnd={() => { dragState.blockId = null }}
                  onClick={() => selectMode ? toggleSel(b.id) : onNavigate(b.filePath, b.lineNumber, b.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectMode ? toggleSel(b.id) : onNavigate(b.filePath, b.lineNumber, b.id) } }}
                  onMouseEnter={hoverPreviewOK ? (e) => setPreview({ b, x: e.clientX, y: e.clientY }) : undefined}
                  onMouseMove={hoverPreviewOK ? (e) => movePreview(e.clientX, e.clientY) : undefined}
                  onMouseLeave={hoverPreviewOK ? () => setPreview(null) : undefined}
                  title={selectMode ? '点击勾选 / 取消' : '跳转到该高亮块（可拖入编辑器）'}>
                  {selectMode && (
                    <label className="wd-sel-check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selIds.has(b.id)} onChange={() => toggleSel(b.id)} />
                    </label>
                  )}
                  <div className="wd-ref-top">
                    <div className="wd-ref-title">{displayBlockName(b)}</div>
                    {!selectMode && (
                      <div className="wd-ref-actions">
                        <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); copyEmbed(b) }} title="复制嵌入引用，粘贴到文档即可引用" aria-label="复制嵌入引用">复制</button>
                        <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); insertBlockToActiveEditor(b) }} title="插入引用 [n] 到光标，并自动维护文末「## 引用来源」脚注" aria-label="插入引用到光标">插入</button>
                        {citeBackMap[b.id]?.length ? <span className="wd-mini-btn" style={{ cursor: 'default' }} title={'已被引用于：' + citeBackMap[b.id].join('、')}>🔗 被引 {citeBackMap[b.id].length}</span> : null}
                        <button className="wd-mini-btn" onClick={(e) => { e.stopPropagation(); decideRefToDoc(b.id) }} title="绑文章到当前/活跃文档（回写计划引用）" aria-label="绑文章到文档">绑文章</button>
                      </div>
                    )}
                  </div>
                  {(directions || []).length > 0 && <div className="wd-dir-badge">🧭 {(directions || []).join(' · ') || '未定'}</div>}
                  {docPath && <div className="wd-dir-badge wd-doc-badge">📄 {String(docPath).split('/').pop()}</div>}
                  {insertedIds.has(b.id) && <div className="wd-dir-badge wd-inserted-badge">✓ 已插入</div>}
                  <div className="wd-ref-content">{snippet(b.content)}</div>
                </div>
              ))}
            </div>
          </div>
          </div>
          )}
          {deskTab === 'docs' && (
          <div className="wd-stats">
            <div className="wd-head wd-stats-head" onClick={() => setStatsOpen(o => !o)} style={{ cursor: 'pointer', userSelect: 'none' }}>
              <span className="wd-head-title">📊 写作统计</span>
              <span className="wd-cards-toggle" style={{ fontSize: 11 }}>{statsOpen ? '▾ 收起' : '▸ 展开'}</span>
            </div>
            {statsOpen && (
            <div className="wd-metrics">
              <div className="wd-metric"><div className="wd-metric-num">{m.writingDays}</div><div className="wd-metric-label">写作天数</div></div>
              <div className="wd-metric"><div className="wd-metric-num">{m.avgDaily}</div><div className="wd-metric-label">日均字数</div></div>
              <div className="wd-metric"><div className="wd-metric-num">{m.totalWords}</div><div className="wd-metric-label">累计写作</div></div>
              <div className="wd-metric"><div className="wd-metric-num">{m.streak}</div><div className="wd-metric-label">连续天数</div></div>
              <div className="wd-metric"><div className="wd-metric-num">{m.interruptions}</div><div className="wd-metric-label">中断次数</div></div>
              <div className="wd-metric"><div className="wd-metric-num">{m.maxGap}</div><div className="wd-metric-label">最长中断</div></div>
            </div>
            )}
          </div>
          )}
        </div>
      )}
      {preview && (
        <div className="wd-preview-pop" ref={previewRef} style={previewPopStyle(preview)}>
          <div className="wd-preview-title">{displayBlockName(preview.b)}</div>
          <div className="wd-preview-meta">📄 {String(preview.b.fileName || preview.b.filePath || '').split('/').pop()}</div>
          <div className="wd-preview-content">{preview.b.content || '(空内容)'}</div>
        </div>
      )}
    </div>
  )
}

/** 注入写作台样式（作用域 .writing-desk-view-container，不污染全局） */

export function injectWritingDeskStyles() {
  const id = 'writing-desk-styles'
  document.getElementById(id)?.remove()
  const st = document.createElement('style')
  st.id = id
  st.textContent = `.writing-desk-view-container{height:100%;overflow:hidden;padding:10px;font-size:12px}
.writing-desk-view-container .wd-list-view,.writing-desk-view-container .wd-detail-view{position:relative;z-index:1;height:100%;display:flex;flex-direction:column;gap:10px;overflow-y:auto;background:var(--background-primary)}
.writing-desk-view-container .wd-cards{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.writing-desk-view-container .wd-cards-wrap{margin-bottom:0}
.writing-desk-view-container .wd-cards-head{display:flex;justify-content:space-between;align-items:center;cursor:pointer;font-size:12px;color:var(--text-muted);padding:2px 4px;user-select:none}
.writing-desk-view-container .wd-cards-toggle{font-size:11px;color:var(--text-faint)}
/* 概览摘要条：默认收成一行，点击展开为完整卡片——把首屏留给文档列表 */
.writing-desk-view-container .wd-summary{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:7px 10px;border:1px solid var(--background-modifier-border);border-radius:9px;background:var(--background-secondary);cursor:pointer;font-size:11px;color:var(--text-muted);line-height:1.4}
.writing-desk-view-container .wd-summary:hover{border-color:var(--interactive-accent)}
.writing-desk-view-container .wd-summary-item{white-space:nowrap}
.writing-desk-view-container .wd-summary-item b{color:var(--interactive-accent);font-weight:700;margin-right:2px}
.writing-desk-view-container .wd-summary .wd-cards-toggle{margin-left:auto}
.writing-desk-view-container .wd-card{background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:8px 10px;text-align:left}
.writing-desk-view-container .wd-card:hover{border-color:var(--interactive-accent)}
.writing-desk-view-container .wd-card-num{font-size:17px;font-weight:700;color:var(--interactive-accent);line-height:1.2;font-variant-numeric:tabular-nums}
.writing-desk-view-container .wd-card-label{font-size:10px;color:var(--text-muted);margin-top:1px}
.writing-desk-view-container .wd-cards3{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.writing-desk-view-container .wd-progress-box{position:relative;z-index:2;background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:8px;margin-bottom:6px}
.writing-desk-view-container .wd-progress-sub{font-size:10px;color:var(--text-muted);margin-top:6px;text-align:center}
.writing-desk-view-container .wd-goal-edit{display:flex;gap:6px;margin-top:8px}
.writing-desk-view-container .wd-goal-input{flex:1;min-width:0;padding:5px 8px;border-radius:8px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);font-size:12px}
.writing-desk-view-container .wd-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:6px}
.writing-desk-view-container .wd-stats-head{margin-bottom:0}
.writing-desk-view-container .wd-cards-toggle{color:var(--text-muted);font-weight:500}
.writing-desk-view-container .wd-head-title{font-weight:600;color:var(--text-normal)}
.writing-desk-view-container .wd-head-hint{font-size:10px;color:var(--text-faint)}
.writing-desk-view-container .wd-count{display:inline-block;min-width:18px;padding:0 5px;border-radius:9px;background:var(--background-modifier-hover);color:var(--text-normal);font-size:11px;text-align:center;font-weight:600}
.writing-desk-view-container .wd-head-actions{display:flex;align-items:center;gap:4px}
.writing-desk-view-container .wd-mini-btn{border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);border-radius:6px;padding:3px 9px;cursor:pointer;font-size:11px}
.writing-desk-view-container .wd-mini-btn:hover{background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-newgroup-btn{background:var(--interactive-accent);color:var(--text-on-accent);border-color:transparent;font-weight:600}
.writing-desk-view-container .wd-newgroup-btn:hover{filter:brightness(1.1)}
.writing-desk-view-container .wd-docs{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
/* 合并工具条：筛选 + 排序 + 分组 + 计数 一行（窄屏自动换行） */
.writing-desk-view-container .wd-toolbar{display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap}
.writing-desk-view-container .wd-toolbar .wd-filter-input{flex:1 1 120px;min-width:0;margin-top:0}
.writing-desk-view-container .wd-sort-btn{flex:0 0 auto;white-space:nowrap}
.writing-desk-view-container .wd-group-count{margin-left:auto;font-size:10px;color:var(--text-faint);white-space:nowrap}
/* 文档列表：容器本身不再自带边框/背景，层级交给「组卡」承担 */
.writing-desk-view-container .wd-doc-list{display:flex;flex-direction:column;gap:8px;flex:1;overflow-y:auto;min-height:0}
.writing-desk-view-container .wd-group{margin-bottom:0;border-radius:10px;overflow:hidden;border:1px solid var(--background-modifier-border);background:var(--background-secondary);padding:6px;display:flex;flex-direction:column;gap:6px}
.writing-desk-view-container .wd-group-head{display:flex;align-items:center;gap:8px;padding:7px 8px;background:transparent;cursor:pointer;user-select:none;position:sticky;top:0;z-index:1;border-radius:7px;transition:background .12s}
.writing-desk-view-container .wd-group-head:hover{background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-group-caret{font-size:11px;color:var(--text-muted);width:14px;text-align:center;transition:transform .15s}
.writing-desk-view-container .wd-group-name{font-weight:700;color:var(--text-normal);font-size:13px;display:flex;align-items:center;gap:5px}
.writing-desk-view-container .wd-group-meta{margin-left:auto;font-size:10px;color:var(--text-muted);background:var(--background-primary);padding:2px 8px;border-radius:999px;white-space:nowrap}
.writing-desk-view-container .wd-group-empty{padding:8px 10px;font-size:11px;color:var(--text-faint);font-style:italic}
/* 文档行 = 组内独立小卡（此前是 border-bottom 列表，三层边框叠在一起） */
.writing-desk-view-container .wd-doc-row{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:8px;background:var(--background-primary);border:1px solid var(--background-modifier-border);cursor:pointer;transition:background .12s,border-color .12s}
.writing-desk-view-container .wd-doc-row:hover{background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-doc-row--active{background:var(--background-modifier-hover);box-shadow:inset 3px 0 0 var(--interactive-accent)}
.writing-desk-view-container .wd-doc-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.writing-desk-view-container .wd-doc-name{font-weight:600;color:var(--text-normal);white-space:normal;word-break:break-word;line-height:1.35;font-size:13px}
.writing-desk-view-container .wd-doc-data{display:flex;gap:10px;align-items:center;font-size:10px;color:var(--text-muted)}
.writing-desk-view-container .wd-doc-data span{display:inline-flex;align-items:center;gap:2px;background:transparent;border:none;padding:0}
.writing-desk-view-container .wd-doc-data i{font-style:normal;color:var(--text-faint);font-size:10px}
.writing-desk-view-container .wd-doc-go{font-size:18px;color:var(--text-faint);line-height:1;flex:0 0 auto;transition:color .12s,transform .12s}
.writing-desk-view-container .wd-doc-row:hover .wd-doc-go{color:var(--interactive-accent);transform:translateX(2px)}
.writing-desk-view-container .wd-empty{padding:16px 8px;text-align:center;color:var(--text-muted);line-height:1.7}
.writing-desk-view-container .wd-empty code{background:var(--background-secondary);padding:1px 5px;border-radius:5px;color:var(--text-muted);font-size:11px}
.writing-desk-view-container .wd-goal{background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:8px;margin-bottom:8px}
.writing-desk-view-container .wd-goal-top{display:flex;justify-content:space-between;color:var(--text-normal);margin-bottom:5px}
.writing-desk-view-container .wd-goal-pct{color:var(--interactive-accent);font-weight:700}
.writing-desk-view-container .wd-progress{height:8px;border-radius:5px;background:var(--background-modifier-border);overflow:hidden}
.writing-desk-view-container .wd-progress-fill{height:100%;background:var(--interactive-accent);border-radius:5px;transition:width .3s}
.writing-desk-view-container .wd-goal-edit{display:flex;gap:6px;margin-top:7px}
.writing-desk-view-container .wd-goal-edit input{flex:1;min-width:0;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:6px;padding:3px 7px;color:var(--text-normal);font-size:11px}
.writing-desk-view-container .wd-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
.writing-desk-view-container .wd-metric{background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:7px 4px;text-align:center}
.writing-desk-view-container .wd-metric-num{font-size:16px;font-weight:700;color:var(--interactive-accent);font-variant-numeric:tabular-nums}
.writing-desk-view-container .wd-metric-label{font-size:10px;color:var(--text-muted);margin-top:2px}
.writing-desk-view-container .wd-detail-bar{display:flex;align-items:center;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--background-modifier-border);position:sticky;top:0;background:var(--background-primary);z-index:2}
.writing-desk-view-container .wd-back{border:none;background:var(--background-secondary);color:var(--text-normal);border-radius:7px;padding:5px 11px;cursor:pointer;font-size:12px;font-weight:600;transition:background .12s,color .12s}
.writing-desk-view-container .wd-back:hover{background:var(--interactive-accent);color:var(--text-on-accent)}
.writing-desk-view-container .wd-nav-arrow:hover:not(:disabled){background:var(--interactive-accent);color:var(--text-on-accent)}
.writing-desk-view-container .wd-nav-arrow:disabled{opacity:.3;cursor:default}
.writing-desk-view-container .wd-detail-title{flex:1;min-width:0;font-weight:600;color:var(--text-normal);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.writing-desk-view-container .wd-detail-body{display:flex;flex-direction:column;gap:12px;padding-top:4px;flex:1;min-height:0;overflow-y:auto}
.writing-desk-view-container .wd-doc-summary{display:flex;gap:18px;font-size:13px;color:var(--text-muted);flex-wrap:wrap}
.writing-desk-view-container .wd-doc-summary b{color:var(--text-normal);font-weight:700;margin-left:3px}
.writing-desk-view-container .wd-ref-list{display:flex;flex-direction:column;gap:8px}
.writing-desk-view-container .wd-ref-item{padding:9px 11px;border-radius:9px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);cursor:pointer;transition:border-color .12s,transform .08s}
.writing-desk-view-container .wd-ref-item:hover{border-color:var(--interactive-accent)}
.writing-desk-view-container .wd-ref-item:active{transform:scale(.99)}
.writing-desk-view-container .wd-ref-title{font-size:12px;font-weight:600;color:var(--text-normal);margin-bottom:3px;white-space:normal;word-break:break-word}
.writing-desk-view-container .wd-ref-content{font-size:11px;color:var(--text-muted);white-space:normal;word-break:break-word;line-height:1.4}
.writing-desk-view-container .wd-chips{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:0}
.writing-desk-view-container .wd-chip{border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-muted);border-radius:11px;padding:3px 9px;cursor:pointer;font-size:11px;transition:border-color .12s,color .12s}
.writing-desk-view-container .wd-chip:hover{border-color:var(--interactive-accent);color:var(--text-normal)}
/* 选中态：先给不支持 color-mix 的降级值，再覆盖为跟随主题的 accent 淡底 */
.writing-desk-view-container .wd-chip--on{background:var(--background-modifier-hover);border-color:var(--interactive-accent);color:var(--text-normal);font-weight:600}
.writing-desk-view-container .wd-chip--on{background:color-mix(in srgb,var(--interactive-accent) 16%,transparent)}
.writing-desk-view-container .wd-pantry-list{flex:1;min-height:0;overflow-y:auto}
.writing-desk-view-container .wd-pantry-page{display:flex;flex-direction:column;gap:8px;flex:1;min-height:0}
/* Tab = segmented control：一个凹槽内的两段，不再是两个独立大按钮 */
.writing-desk-view-container .wd-tabbar{position:sticky;top:0;z-index:3;display:flex;gap:2px;margin-bottom:8px;padding:2px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:9px}
.writing-desk-view-container .wd-tab{flex:1 1 0;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:none;background:transparent;color:var(--text-muted);border-radius:7px;padding:5px 11px;font-size:12px;cursor:pointer;font-weight:600;white-space:nowrap;transition:background .12s,color .12s}
.writing-desk-view-container .wd-tab:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.writing-desk-view-container .wd-tab--on{background:var(--interactive-accent);color:var(--text-on-accent)}
.writing-desk-view-container .wd-tab-count{display:inline-block;min-width:16px;padding:0 5px;border-radius:9px;background:var(--background-modifier-hover);color:inherit;font-size:10px;text-align:center}
.writing-desk-view-container .wd-ref-top{display:flex;flex-direction:column;align-items:stretch;gap:5px}
.writing-desk-view-container .wd-ref-top .wd-ref-title{margin-bottom:0}
.writing-desk-view-container .wd-ref-actions{display:flex;flex-wrap:wrap;gap:4px}
.writing-desk-view-container .wd-ref-top .wd-mini-btn{flex:0 0 auto;padding:2px 7px}
/* 徽标：语义色改用 Obsidian 调色板变量，背景统一用 hover 底（不硬编码十六进制） */
.writing-desk-view-container .wd-dir-badge{display:inline-block;font-size:10px;color:var(--color-cyan);background:var(--background-modifier-hover);border-radius:6px;padding:1px 6px;margin:3px 0}
.writing-desk-view-container .wd-chip-sep{width:1px;height:16px;background:var(--background-modifier-border);margin:0 3px;display:inline-block}
.writing-desk-view-container .wd-doc-badge{background:var(--background-modifier-hover);color:var(--color-green)}
.writing-desk-view-container .wd-draft-panel{background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:8px;margin-bottom:6px}
.writing-desk-view-container .wd-draft-title{font-size:12px;font-weight:700;color:var(--text-normal);margin-bottom:6px}
.writing-desk-view-container .wd-draft-list{display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;margin-bottom:6px}
.writing-desk-view-container .wd-draft-empty{font-size:11px;color:var(--text-muted);padding:4px 2px}
.writing-desk-view-container .wd-draft-item{font-size:11px;color:var(--text-normal);line-height:1.5;padding:4px 6px;background:var(--background-secondary);border-radius:6px;border-left:2px solid var(--interactive-accent)}
.writing-desk-view-container .wd-draft-input{width:100%;min-height:46px;resize:vertical;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:8px;padding:6px 8px;color:var(--text-normal);font-size:12px;margin-bottom:6px}
.writing-desk-view-container .wd-draft-panel .hb-btn-action{width:100%;border:none;background:var(--color-accent);color:var(--text-on-accent);border-radius:8px;padding:7px;font-size:12px;font-weight:600;cursor:pointer}
@media (max-width: 640px){
.writing-desk-view-container{padding:6px}
.writing-desk-view-container .wd-list-view,.writing-desk-view-container .wd-detail-view{gap:8px;overflow:hidden;padding-bottom:env(safe-area-inset-bottom)}
.writing-desk-view-container .wd-toolbar{gap:6px;margin-bottom:6px}
.writing-desk-view-container .wd-filter-input{padding:5px 7px;font-size:12px}
.writing-desk-view-container .wd-refresh-text{display:none}
.writing-desk-view-container .wd-newgroup-btn{padding:2px 7px;font-size:10px}
.writing-desk-view-container .wd-group-count{font-size:9px}
.writing-desk-view-container .wd-doc-data{gap:6px;font-size:10px}
.writing-desk-view-container .wd-doc-data i{font-size:9px;padding:0 1px}
.writing-desk-view-container .wd-tabbar{padding:4px;gap:4px}
.writing-desk-view-container .wd-tab{flex:1 1 0;font-size:12px;padding:5px 10px}
.writing-desk-view-container .wd-cards{grid-template-columns:repeat(2,1fr);gap:4px}
.writing-desk-view-container .wd-card{padding:6px 8px}
.writing-desk-view-container .wd-card-num{font-size:14px}
.writing-desk-view-container .wd-card-label{font-size:9px}
.writing-desk-view-container .wd-cards3{grid-template-columns:repeat(3,1fr);gap:4px}
.writing-desk-view-container .wd-metrics{grid-template-columns:repeat(3,1fr);gap:4px}
.writing-desk-view-container .wd-metric-num{font-size:15px}
.writing-desk-view-container .wd-metric-label{font-size:9px}
.writing-desk-view-container .wd-doc-row{padding:9px 10px}
.writing-desk-view-container .wd-doc-data{gap:8px;font-size:10px}
.writing-desk-view-container .wd-group-head{position:sticky;top:0;background:var(--background-primary);z-index:2}
.writing-desk-view-container .wd-draft-input,.writing-desk-view-container textarea{min-height:42px}
.writing-desk-view-container .wd-filter-input{font-size:12px;padding:6px 8px}
/* 移动端/侧边栏：筛选与排序垂直堆叠，占满宽度 */
.writing-desk-view-container .wd-toolbar .wd-filter-input{flex:1 1 100%;width:100%;box-sizing:border-box}
.writing-desk-view-container .wd-group-count{margin-left:0}
.writing-desk-view-container .wd-group-meta{margin-left:0}
}
@media (max-width: 360px){
.writing-desk-view-container .wd-tabbar{gap:4px}
.writing-desk-view-container .wd-tab{padding:3px 7px;font-size:11px;border-radius:5px}
.writing-desk-view-container .wd-cards{grid-template-columns:repeat(2,1fr);gap:3px}
.writing-desk-view-container .wd-card-num{font-size:13px}
.writing-desk-view-container .wd-card-label{font-size:9px}
}
/* 键盘焦点反馈：wd-ref-item / wd-doc-row 带 tabIndex，此前完全没有 focus 样式 */
.writing-desk-view-container .wd-ref-item:focus-visible,
.writing-desk-view-container .wd-doc-row:focus-visible,
.writing-desk-view-container .wd-mini-btn:focus-visible,
.writing-desk-view-container .wd-tab:focus-visible{outline:none;box-shadow:0 0 0 2px var(--color-accent)}
.writing-desk-view-container .wd-mini-btn:active{filter:brightness(.92)}
/* 触屏：把 19~26px 的小按钮放大到 32px 以上，避免侧边栏里点不准 */
@media (pointer: coarse){
.writing-desk-view-container .wd-mini-btn{padding:7px 12px;font-size:12px}
.writing-desk-view-container .wd-ref-top .wd-mini-btn{padding:7px 11px}
.writing-desk-view-container .wd-chip{padding:6px 12px;font-size:12px;border-radius:14px}
.writing-desk-view-container .wd-tab{padding:8px 12px}
.writing-desk-view-container .wd-back{padding:8px 13px}
.writing-desk-view-container .wd-outline-item{padding:7px 10px}
}

.writing-desk-view-container .wd-refdiff{margin-bottom:6px}
.writing-desk-view-container .wd-refdiff-summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:6px}
.writing-desk-view-container .wd-badge{font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;border:1px solid var(--background-modifier-border)}
.writing-desk-view-container .wd-badge--warn{color:var(--color-yellow);background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-badge--ok{color:var(--color-green);background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-badge--extra{color:var(--color-purple);background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-copy-pending{margin-left:auto}
.writing-desk-view-container .wd-refdiff-label{font-size:10px;color:var(--text-faint);margin:4px 2px 2px}
.writing-desk-view-container .wd-ref-item--ok{box-shadow:inset 3px 0 0 var(--color-green)}
.writing-desk-view-container .wd-ref-item--extra{box-shadow:inset 3px 0 0 var(--color-purple);opacity:.85}
.writing-desk-view-container .wd-mini-btn--on{border-color:var(--interactive-accent);background:var(--background-modifier-hover);color:var(--text-normal);font-weight:600}
.writing-desk-view-container .wd-mini-btn--on{background:color-mix(in srgb,var(--interactive-accent) 16%,transparent)}
.writing-desk-view-container .wd-mini-btn--accent{background:var(--interactive-accent);color:var(--text-on-accent);border-color:transparent;font-weight:600}
.writing-desk-view-container .wd-multisel-bar{display:flex;align-items:center;gap:6px;padding:6px 8px;margin-bottom:6px;background:var(--background-secondary);border:1px solid var(--interactive-accent);border-radius:8px}
.writing-desk-view-container .wd-multisel-count{font-size:11px;color:var(--text-normal);font-weight:600}
.writing-desk-view-container .wd-sel-check{position:absolute;top:8px;right:8px;z-index:2}
.writing-desk-view-container .wd-sel-check input{width:16px;height:16px;cursor:pointer;accent-color:var(--interactive-accent)}
.writing-desk-view-container .wd-ref-item{position:relative}
.writing-desk-view-container .wd-ref-item--sel{border-color:var(--interactive-accent);background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-ref-item--inserted{box-shadow:inset 3px 0 0 var(--color-green)}
.writing-desk-view-container .wd-inserted-badge{color:var(--color-green);background:var(--background-modifier-hover)}
.writing-desk-view-container .wd-outline{display:flex;flex-direction:column;gap:1px;max-height:200px;overflow-y:auto;padding:4px 2px;background:var(--background-secondary);border-radius:8px;border:1px solid var(--background-modifier-border);margin-bottom:6px}
.writing-desk-view-container .wd-outline-item{padding:3px 8px;border-radius:5px;font-size:11px;color:var(--text-muted);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.writing-desk-view-container .wd-outline-item:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.writing-desk-view-container .wd-outline-item.lv1{font-weight:700;color:var(--text-normal);padding-left:8px}
.writing-desk-view-container .wd-outline-item.lv2{padding-left:20px}
.writing-desk-view-container .wd-outline-item.lv3{padding-left:32px}
.writing-desk-view-container .wd-outline-item.lv4{padding-left:44px}
.writing-desk-view-container .wd-outline-item.lv5{padding-left:56px}
.writing-desk-view-container .wd-outline-item.lv6{padding-left:68px}
.writing-desk-view-container .wd-outline-hash{color:var(--text-faint);margin-right:3px}
.writing-desk-view-container .wd-preview-pop{background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:10px;padding:10px 12px;box-shadow:0 8px 28px rgba(0,0,0,.35);overflow:hidden;pointer-events:none}
.writing-desk-view-container .wd-preview-title{font-size:13px;font-weight:700;color:var(--text-normal);margin-bottom:3px}
.writing-desk-view-container .wd-preview-meta{font-size:10px;color:var(--text-faint);margin-bottom:6px}
.writing-desk-view-container .wd-preview-content{font-size:12px;color:var(--text-muted);line-height:1.5;white-space:pre-wrap;overflow:hidden}
  /* 打磨新增：桌面输入框/状态徽标/滚动模型，避免依赖内联样式与移动端遗漏 */
  .writing-desk-view-container .wd-filter-input{margin-top:6px;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:6px;padding:5px 8px;color:var(--text-normal);font-size:11px;box-sizing:border-box;width:100%}
  .writing-desk-view-container .wd-refresh-btn{display:inline-flex;align-items:center;gap:2px}
  .writing-desk-view-container .wd-refresh-btn:hover .wd-refresh-icon{transform:rotate(90deg);transition:transform .3s}
  .writing-desk-view-container .wd-wait-badge{color:var(--color-yellow);background:var(--background-modifier-hover)}
  .writing-desk-view-container .wd-doc-data .wd-meta-time{color:var(--text-faint)}
  .writing-desk-view-container .wd-pantry-search{margin:4px 0 2px}
  .writing-desk-view-container .wd-draft-hint{font-size:10px;color:var(--text-faint);margin-top:4px}
  .writing-desk-view-container .wd-list-view{overflow:hidden}
  .writing-desk-view-container .wd-detail-view{overflow:hidden}
  .writing-desk-view-container .wd-pantry{display:flex;flex-direction:column;flex:1;min-height:0;overflow-y:auto}
  @media (max-width:640px){.writing-desk-view-container .wd-pantry{overflow-y:auto}}
  /* 素材库：搜索清除按钮 / 命中计数 / 清除筛选条 */
  .writing-desk-view-container .wd-search-wrap{position:relative;display:block}
  .writing-desk-view-container .wd-search-wrap .wd-filter-input{padding-right:26px}
  .writing-desk-view-container .wd-search-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;width:18px;height:18px;border:none;background:var(--background-secondary);color:var(--text-muted);cursor:pointer;font-size:11px;line-height:1;padding:0;border-radius:50%}
  .writing-desk-view-container .wd-search-clear:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
  .writing-desk-view-container .wd-filter-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px}
  .writing-desk-view-container .wd-filter-count{font-size:10px;color:var(--text-faint)}
}`

  document.head.appendChild(st)
}
