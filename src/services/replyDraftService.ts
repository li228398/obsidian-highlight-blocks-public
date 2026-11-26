/**
 * 回复草稿服务（P1 · 2026-11-04）
 *
 * 主流程：素材篮里挑中的高亮块 → 纯正文草稿 .md → 自由删改 → 复制去论坛 → 存档复用。
 * 口径见 docs/回复草稿-方案定稿-2026-11-04.md：
 *   · 卡片编号只写 frontmatter，绝不进正文、绝不进剪贴板文本；
 *   · 草稿独立放「田野牧场/回复草稿」，必须排除出高亮块扫描；
 *   · 撤销选中时按原文精确删段，找不到就只移除编号并提示手动删（优雅降级）。
 *
 * 本文件顶层只用 type import，无任何运行时依赖，便于 build-config/test 直接单测纯函数。
 * 与 App 写作区保持同一手感：撤销用「卡片当前正文」做子串匹配，而不是生成时快照
 * （见 app/src/store.js 的 draftRemove），避免两边各造一套撤销逻辑。
 */
import type { HighlightBlock } from '../types'
import { swallow } from '../utils/swallow'

export const DEFAULT_REPLY_DRAFT_FOLDER = '田野牧场/回复草稿'
const FALLBACK_WORKSHOP_FOLDER = '田野牧场/文章库'

export interface ReplyDraftMeta {
  draftId: string
  cardIds: string[]
  createdAt: number
  updatedAt: number
  source: 'plugin'
  status: 'draft' | 'completed'
  title: string
}

export interface ReplyDraftEntry {
  file: any
  meta: ReplyDraftMeta
  body: string
  preview: string
}

export interface DraftDuplicate {
  level: 'exact' | 'similar'
  entry: ReplyDraftEntry
  jaccard: number
}

/** 既接受插件对象，也接受 settings 对象（扫描排除的调用方两者都有） */
export function getExcludedFolders(pluginOrSettings: any): string[] {
  const s = pluginOrSettings?.settings ?? pluginOrSettings
  const wf = s?.workshopFolder
  const rdf = s?.replyDraftFolder
  return [
    typeof wf === 'string' && wf.trim() ? wf.trim() : FALLBACK_WORKSHOP_FOLDER,
    typeof rdf === 'string' && rdf.trim() ? rdf.trim() : DEFAULT_REPLY_DRAFT_FOLDER,
  ]
}

export function getReplyDraftFolder(pluginOrSettings: any): string {
  return getExcludedFolders(pluginOrSettings)[1]
}

/** 工坊成文产物 + 回复草稿都不参与高亮块扫描 / 引用统计 */
export function isGeneratedDocPath(path: string, pluginOrSettings: any): boolean {
  if (!path) return false
  return getExcludedFolders(pluginOrSettings).some((f) => f && path.startsWith(f + '/'))
}

/** 卡片正文 → 纯文本：去掉锚点、嵌入引用、callout 前缀，保证草稿不会被扫描成高亮块 */
export function normalizeCardContent(raw: unknown): string {
  let s = typeof raw === 'string' ? raw : String(raw ?? '')
  s = s.replace(/\r\n/g, '\n')
  s = s.replace(/!\[\[[^\]]*\]\]/g, '')
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
  s = s.replace(/\[\[([^\]]+)\]\]/g, (_m: string, p1: string) => p1.split('/').pop() || p1)
  s = s.replace(/^\s*>\s*\[![^\]]+\][^\n]*$/gm, '')
  s = s.replace(/^\s*>\s?/gm, '')
  s = s.replace(/[ \t]+\^hl-[A-Za-z0-9_-]+\s*$/gm, '')
  s = s.replace(/^\s*\^hl-[A-Za-z0-9_-]+\s*$/gm, '')
  s = s.replace(/\n{3,}/g, '\n\n')
  return s.trim()
}

export function buildReplyDraftBody(blocks: HighlightBlock[]): string {
  const parts = (Array.isArray(blocks) ? blocks : [])
    .map((b) => normalizeCardContent(b?.content))
    .filter((s) => !!s)
  return parts.length ? parts.join('\n\n') + '\n' : ''
}

/** frontmatter 用最保守的 YAML：标题是 JSON 字符串（合法 YAML 双引号标量），编号是 JSON 数组 */
export function serializeReplyDraft(meta: ReplyDraftMeta, body: string): string {
  const lines = [
    '---',
    `draftId: ${JSON.stringify(String(meta.draftId || ''))}`,
    `cardIds: ${JSON.stringify(meta.cardIds || [])}`,
    `createdAt: ${Number(meta.createdAt) || 0}`,
    `updatedAt: ${Number(meta.updatedAt) || 0}`,
    'source: plugin',
    `status: ${meta.status === 'completed' ? 'completed' : 'draft'}`,
    `title: ${JSON.stringify(String(meta.title || '回复草稿'))}`,
    '---',
    '',
  ]
  return lines.join('\n') + String(body ?? '')
}

export function splitFrontmatter(md: string): { front: string; body: string } {
  const text = String(md ?? '').replace(/^\uFEFF/, '')
  if (!text.startsWith('---')) return { front: '', body: text }
  const end = text.indexOf('\n---', 3)
  if (end < 0) return { front: '', body: text }
  const front = text.slice(4, end)
  const closeLineEnd = text.indexOf('\n', end + 1)
  const body = closeLineEnd < 0 ? '' : text.slice(closeLineEnd + 1)
  return { front, body }
}

/** 复制出去的文本：只有正文，没有 frontmatter、没有编号、没有锚点 */
export function stripFrontmatter(md: string): string {
  const { front, body } = splitFrontmatter(md)
  if (!front) return String(md ?? '').replace(/^\n+/, '')
  return body.replace(/^\n+/, '')
}

function parseScalar(v: string): any {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (s.startsWith('[') || s.startsWith('"')) {
    try { return JSON.parse(s) } catch { return s.startsWith('[') ? [] : s.slice(1, -1) }
  }
  return s.replace(/^['"]|['"]$/g, '')
}

export function parseReplyDraftMeta(md: string): ReplyDraftMeta | null {
  const { front } = splitFrontmatter(md)
  if (!front) return null
  const raw: Record<string, any> = {}
  for (const line of front.split('\n')) {
    const i = line.indexOf(':')
    if (i <= 0) continue
    raw[line.slice(0, i).trim()] = parseScalar(line.slice(i + 1))
  }
  if (!raw.draftId || !String(raw.draftId).trim()) return null
  return {
    draftId: String(raw.draftId),
    cardIds: Array.isArray(raw.cardIds) ? raw.cardIds.map(String).filter(Boolean) : [],
    createdAt: Number(raw.createdAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
    source: 'plugin',
    status: raw.status === 'completed' ? 'completed' : 'draft',
    title: String(raw.title || ''),
  }
}

/**
 * 定位「独立一整段」原文。
 * 撤销与二次确认预览共用同一口径，避免弹窗说会删、实际却没删（或反过来）。
 */
function findSegmentRange(src: string, raw: string): { start: number; end: number } | null {
  let from = 0
  for (;;) {
    const i = src.indexOf(raw, from)
    if (i < 0) return null
    const end = i + raw.length
    const before = i === 0 ? '\n' : src[i - 1]
    const after = end >= src.length ? '\n' : src[end]
    const brk = (c: string) => c === '\n' || c === '\r'
    if (brk(before) && brk(after)) return { start: i, end }
    from = i + 1
  }
}

/** 二次确认前给预览：会不会真的动正文、动的是哪一段。纯函数，可单测 */
export function previewCardRemoval(body: string, snapshot: string): { willDrop: boolean; segment: string } {
  const src = String(body ?? '')
  const raw = normalizeCardContent(snapshot)
  if (!raw) return { willDrop: false, segment: '' }
  const hit = findSegmentRange(src, raw)
  return hit ? { willDrop: true, segment: src.slice(hit.start, hit.end) } : { willDrop: false, segment: '' }
}

/** 撤销选中：原文还在就精确摘掉那一段；用户改过就一个字不动 */
export function removeCardFromBody(body: string, snapshot: string): { body: string; dropped: boolean } {
  const src = String(body ?? '')
  const raw = normalizeCardContent(snapshot)
  if (!raw) return { body: src, dropped: false }
  const hit = findSegmentRange(src, raw)
  if (!hit) return { body: src, dropped: false }
  const next = (src.slice(0, hit.start) + src.slice(hit.end))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/[ \t]+$/gm, '')
    .trim()
  return { body: next ? next + '\n' : '', dropped: true }
}

/** 集合语义的原料指纹：忽略勾选顺序，只用于「是不是同一批卡」的提醒（不拦截） */
export function cardSetKey(ids: string[]): string {
  return Array.from(new Set((ids || []).filter(Boolean))).sort().join('|')
}

export function findDuplicateDraft(entries: ReplyDraftEntry[], ids: string[]): DraftDuplicate | null {
  const key = cardSetKey(ids)
  if (!key || !Array.isArray(entries) || !entries.length) return null
  const set = new Set(key.split('|'))
  let best: DraftDuplicate | null = null
  for (const e of entries) {
    const rids = e?.meta?.cardIds || []
    if (!rids.length) continue
    if (cardSetKey(rids) === key) return { level: 'exact', entry: e, jaccard: 1 }
    const rset = new Set(rids)
    let inter = 0
    set.forEach((x) => { if (rset.has(x)) inter++ })
    const union = set.size + rset.size - inter
    const jac = union ? inter / union : 0
    if (jac >= 0.8 && (!best || jac > best.jaccard)) best = { level: 'similar', entry: e, jaccard: jac }
  }
  return best
}

// ============================== Obsidian IO ==============================

function safeTitle(s: string): string {
  return String(s || '').replace(/[\\/:*?"<>|#^\[\]]/g, '_').trim() || '回复草稿'
}

function defaultTitle(now: number): string {
  const d = new Date(now)
  const p = (x: number) => String(x).padStart(2, '0')
  return `回复草稿 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`
}

export function makeDraftId(): string {
  return 'plugin-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
}

async function ensureFolder(app: any, folder: string): Promise<void> {
  let cur = ''
  for (const part of folder.split('/').filter(Boolean)) {
    cur = cur ? cur + '/' + part : part
    if (!app.vault.getAbstractFileByPath(cur)) {
      try { await app.vault.createFolder(cur) } catch (e) {
        /* 已存在或另一会话刚建好 */
        swallow('services/replyDraftService:silent', e)
      }
    }
  }
}

export async function createReplyDraft(
  app: any,
  plugin: any,
  blocks: HighlightBlock[],
  title?: string,
): Promise<any | null> {
  const folder = getReplyDraftFolder(plugin)
  await ensureFolder(app, folder)
  const now = Date.now()
  const meta: ReplyDraftMeta = {
    draftId: makeDraftId(),
    cardIds: (Array.isArray(blocks) ? blocks : []).map((b) => String(b?.id || '')).filter(Boolean),
    createdAt: now,
    updatedAt: now,
    source: 'plugin',
    status: 'draft',
    title: safeTitle(title || defaultTitle(now)),
  }
  const base = safeTitle(meta.title)
  let path = `${folder}/${base}.md`
  let i = 2
  while (app.vault.getAbstractFileByPath(path)) {
    path = `${folder}/${base} (${i}).md`
    i++
  }
  return await app.vault.create(path, serializeReplyDraft(meta, buildReplyDraftBody(blocks)))
}

export async function listReplyDrafts(app: any, plugin: any): Promise<ReplyDraftEntry[]> {
  const folder = getReplyDraftFolder(plugin)
  const files: any[] = (app.vault.getMarkdownFiles() || []).filter(
    (f: any) => !!f?.path && f.path.startsWith(folder + '/'),
  )
  const out: ReplyDraftEntry[] = []
  for (const f of files) {
    try {
      const md = await app.vault.cachedRead(f)
      const meta = parseReplyDraftMeta(md)
      if (!meta) continue
      const body = stripFrontmatter(md)
      out.push({ file: f, meta, body, preview: body.replace(/\s+/g, ' ').trim().slice(0, 90) })
    } catch (e) {
      /* 单个草稿读失败不影响整份列表 */
      swallow('services/replyDraftService:silent', e)
    }
  }
  out.sort((a, b) => (b.meta.createdAt || 0) - (a.meta.createdAt || 0))
  return out
}

export async function readReplyDraft(app: any, file: any): Promise<{ meta: ReplyDraftMeta; body: string } | null> {
  const md = await app.vault.cachedRead(file)
  const meta = parseReplyDraftMeta(md)
  return meta ? { meta, body: stripFrontmatter(md) } : null
}

export async function writeReplyDraft(app: any, file: any, meta: ReplyDraftMeta, body: string): Promise<void> {
  await app.vault.modify(file, serializeReplyDraft({ ...meta, updatedAt: Date.now() }, body))
}

/** 返回 dropped=false 表示正文被用户改过（或原文已变），只移除了编号，需要提示手动删 */
export async function removeCardFromDraft(
  app: any,
  file: any,
  cardId: string,
  fallbackContent?: string,
): Promise<{ dropped: boolean; meta: ReplyDraftMeta | null }> {
  const cur = await readReplyDraft(app, file)
  if (!cur) return { dropped: false, meta: null }
  const r = removeCardFromBody(cur.body, fallbackContent || '')
  const meta: ReplyDraftMeta = { ...cur.meta, cardIds: cur.meta.cardIds.filter((id) => id !== cardId) }
  await writeReplyDraft(app, file, meta, r.dropped ? r.body : cur.body)
  return { dropped: r.dropped, meta }
}

export async function markDraftCompleted(app: any, file: any, completed: boolean): Promise<void> {
  const cur = await readReplyDraft(app, file)
  if (!cur) return
  await writeReplyDraft(app, file, { ...cur.meta, status: completed ? 'completed' : 'draft' }, cur.body)
}

/** 供「复制」按钮使用：拿到的就是可以贴到论坛里的纯文本 */
export async function copyReplyDraftText(app: any, file: any): Promise<string> {
  return stripFrontmatter(await app.vault.cachedRead(file))
}
