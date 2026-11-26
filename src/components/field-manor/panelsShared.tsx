/**
 * FieldManorView 共享辅助层（阶段5 拆分）
 * - 纯组件：SynthesisPreviewModalContent / ManorCard / MoodLineChart / SectionBody
 * - 纯函数/常量：合成构建、心情、成就、样式对象
 * 这些单元不依赖主组件的闭包 state，可独立放置，主组件改为 import 复用。
 */
import React, { useState, useEffect, useRef } from 'react'
import { App, Notice, TFile, normalizePath } from 'obsidian'
import { withFileWriteLock } from '../../core/fileLock'
import { splitCardTitleAndBody } from '../../core/blockTitle'
import { HighlightBlock } from '../../types'
import { generateBlockId } from '../../utils/helpers'
import { MOOD_VALENCE } from './model'
import {
  STATE_DEFS,
  STATE_COLORS,
  SOURCE_TAGS,
  resolveBlockState,
  pickSources,
  type BlockStateDef,
  type SourceKey,
} from './taxonomy'
import { copyText } from '../../utils/clipboard'
import { appendMemoriaNote, memoriaNow, buildEssayContent } from '../../services/memoriaStore'
import { swallow } from '../../utils/swallow'

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function SynthesisPreviewModalContent(props: {
  selectedBlocks: HighlightBlock[]
  initialTitle: string
  initialContent: string
  app: App
  onSaveMd: (title: string, content: string) => Promise<void>
  onSaveMemoria: (title: string, content: string) => Promise<void>
  onRemove: (id: string) => void
  onClose: () => void
  busy: boolean
  /** 与已有产物的重合提示（null = 无重合）；保存时会再复查一次，完全重复直接拦下 */
  dupWarning?: { level: 'similar' | 'exact'; text: string } | null
}) {
  const [mode, setMode] = useState<'blocks' | 'edit'>('edit')
  const [title, setTitle] = useState(props.initialTitle)
  const [content, setContent] = useState(props.initialContent)
  const [showSources, setShowSources] = useState(false)
  const regen = async () => {
    const r = await buildSynthesisContent(props.app, props.selectedBlocks)
    setTitle(r.title); setContent(r.content)
  }
  const copyAll = () => {
    const text = '# ' + title + '\n\n' + content
    // 原 try/catch 抓不到异步 reject（writeText 返回 Promise），是假同步保护
    void copyText(text, { ok: '已复制全文（含标题）', fail: '复制失败，请手动选择', label: '合成·复制全文' })
  }
  return (
    <div className="hb-synth-edit">
      <div className="hb-synth-top" style={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--background-primary)', paddingBottom: '8px', borderBottom: '1px solid var(--background-modifier-border)' }}>
        <input className="hb-synth-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="在此输入文章标题…" />
        <div className="hb-synth-actions">
          <button className={'fm-btn' + (mode === 'edit' ? ' primary' : '')} onClick={() => setMode('edit')} title="直接编辑合成稿，所见即所得">✍️ 编辑正文</button>
          <button className={'fm-btn' + (mode === 'blocks' ? ' primary' : '')} onClick={() => setMode('blocks')} title="查看所选原料块原文">🧩 原料分块</button>
          <button className="fm-btn" onClick={copyAll}>📋 复制全文</button>
          <button className="fm-btn" onClick={() => setShowSources((v) => !v)}>{showSources ? '📂 隐藏素材' : '📁 参考素材'}</button>
          <button className="fm-btn ghost" onClick={props.onClose}>↩ 返回工坊</button>
          <button className="fm-btn primary" onClick={() => props.onSaveMd(title, content)} disabled={props.busy || !title.trim()} title="按当前标题与正文生成 .md，写入「田野牧场/文章库」">💾 保存为文章</button>
          <button className="fm-btn" onClick={() => props.onSaveMemoria(title, content)} disabled={props.busy} title="把当前稿存为知识短文（#拼接），写入闪念">📜 存为短文</button>
        </div>
      </div>
      {mode === 'edit' ? (
        <textarea className="hb-synth-area" value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
      ) : (
        <div className="hb-synth-blocks">
          {props.selectedBlocks.map((b, i) => (
            <div key={b.id} className="hb-synth-block">
              <div className="hb-synth-block-h">
                <span className="fm-count">[{i + 1}]</span>
                <span className="hb-synth-block-t">{b.title || '(无标题)'}</span>
                <span className="hb-synth-block-m">{(b.filePath || '').split('/').pop()}{b.theme ? ' · #' + b.theme : ''}</span>
                <button className="fm-btn danger" style={{ padding: '2px 8px' }} onClick={() => props.onRemove(b.id)}>移除</button>
              </div>
              <div className="hb-synth-block-b">{b.content || b.title || '(无内容)'}</div>
            </div>
          ))}
        </div>
      )}
      {showSources && (
        <div className="hb-synth-sources">
          <div className="hb-synth-sources-h">参考素材（{props.selectedBlocks.length} 块原文，供对照润色）</div>
          {props.selectedBlocks.map((b, i) => (
            <div key={b.id} className="hb-synth-src">
              <b>[{i + 1}]</b> {b.content || b.title || '(无内容)'}
              <div className="hb-synth-src-m">《{(b.filePath || '').split('/').pop()}》{b.theme ? ' · #' + b.theme : ''} · ^hl-{b.id}</div>
            </div>
          ))}
        </div>
      )}
      {props.dupWarning && (
        <div className="hb-synth-dup" data-level={props.dupWarning.level} style={{
          display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', lineHeight: 1.5,
          padding: '8px 12px', borderRadius: '8px', marginTop: '8px',
          background: props.dupWarning.level === 'exact' ? 'rgba(239,68,68,.10)' : 'rgba(245,158,11,.10)',
          border: '1px solid ' + (props.dupWarning.level === 'exact' ? 'rgba(239,68,68,.4)' : 'rgba(245,158,11,.4)'),
          color: 'var(--text-normal)',
        }}>
          <span>{props.dupWarning.level === 'exact' ? '🚫' : '⚠'}</span>
          <span>{props.dupWarning.text}</span>
        </div>
      )}
      <div className="hb-synth-foot">
        <span className="hb-synth-hint">直接编辑正文与标题，满意后「保存为文章」或「存为短文」；「返回工坊」不丢已选队列。</span>
      </div>
    </div>
  )
}

// ===== ⑩ 知识占卜 / ⑧ 每日耕作：辅助函数（纯本地，无新数据） =====
const ORACLE_PROMPTS: string[] = [
  '这张现在对你意味着什么？',
  '如果它是对的，你下一步会做什么？',
  '它和今天的心情或正在想的事有关吗？',
  '三年后回头看，这张还重要吗？',
  '它能和哪张你熟悉的卡连成一句话？',
]

// ② 苏格拉底自问：张力问题模板库（模板版先上，LLM 可选）
const SOCRATIC_TEMPLATES: ((t: string[]) => string)[] = [
  (t) => '「' + t[0] + '」与「' + t[1] + '」主张似乎相左。你更认同哪一边？为什么？',
  (t) => '若必须让「' + t[0] + '」指导你下一步行动，你会怎么做？换成「' + t[1] + '」呢？二者能否调和？',
  (t) => '「' + t[0] + '」与「' + t[1] + '」的矛盾在哪？有没有更上层的原则能同时容纳两者？',
  (t) => '把「' + t[0] + '」和「' + t[1] + '」放在一起，你看到了什么单独看时看不到的东西？',
  (t) => '「' + t[0] + '」成立的前提是什么？「' + t[1] + '」会否动摇这个前提？',
]

function useNowTick(ms = 60000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

/** 快速采集：把一条灵感追加为 callout 块到 田野牧场/收件箱.md（复用高亮块锚点 `^hl-<id>`） */
async function captureBlock(app: App, content: string): Promise<string> {
  const folder = '田野牧场'
  const file = normalizePath(`${folder}/收件箱.md`)
  const id = generateBlockId()
  const lines = content.split('\n').map((l) => '> ' + l).join('\n')
  const callout = `\n> [!note] 快速采集\n${lines}\n> ^hl-${id}\n`
  const af = app.vault.getAbstractFileByPath(file)
  if (af instanceof TFile) {
    // 用 vault.process 串行读写，避免多入口并发 append 竞态丢块（8-20 审查 X6）
    await withFileWriteLock(af.path, async () => { await app.vault.process(af, (data) => data + callout) })
  } else {
    try { await app.vault.createFolder(folder) } catch (_) {
      /* 已存在 */
      swallow('components/field-manor/panelsShared:silent', _)
    }
    await withFileWriteLock(file, async () => { await app.vault.create(file, callout.trimStart()) })
  }
  return id
}

/** 撤销最近一次采集：删掉收件箱内对应 `> ^hl-<id>` 的整条 callout（U3） */
export async function undoCapture(app: App, id: string): Promise<void> {
  const file = normalizePath('田野牧场/收件箱.md')
  const af = app.vault.getAbstractFileByPath(file)
  if (!(af instanceof TFile)) return
  const anchor = `> ^hl-${id}`
  await withFileWriteLock(af.path, async () => {
    await app.vault.process(af, (data) => {
      const lines = data.split('\n')
      const out: string[] = []
      let skip = false
      for (const line of lines) {
        if (line.includes(anchor)) { skip = true; continue } // 进入待删 callout
        if (skip) {
          // callout 以「> 」开头；遇非「> 」行表示 callout 结束
          if (line.startsWith('> ')) continue
          skip = false
        }
        out.push(line)
      }
      return out.join('\n')
    })
  })
}

function score(b: HighlightBlock): number {
  let s = 0
  if (b.isFavorite) s += 2
  if (b.userRating) s += b.userRating
  s += Math.min(b.referenceCount ?? 0, 5)
  return s
}

function computeRecommendations(blocks: HighlightBlock[]) {
  const groups = new Map<string, HighlightBlock[]>()
  for (const b of blocks) {
    const t = b.theme?.trim()
    if (!t) continue
    if (!groups.has(t)) groups.set(t, [])
    groups.get(t)!.push(b)
  }
  const recs: { a: HighlightBlock; b: HighlightBlock; reason: string }[] = []
  for (const [theme, list] of groups) {
    if (list.length < 2) continue
    const sorted = [...list].sort((x, y) => score(y) - score(x))
    recs.push({ a: sorted[0], b: sorted[1], reason: `同主题「${theme}」` })
  }
  return recs.slice(0, 8)
}

/** 扫描全库 md：哪些文档以 [[..#^hl-id]] 形式回链了这些块（源文件锚点行不含 #^，天然不误报） */
async function scanBacklinks(app: App, ids: string[]): Promise<Record<string, string[]>> {
  const res: Record<string, string[]> = {}
  const raws = ids.map((id) => (id.startsWith('hl-') ? id.slice(3) : id))
  for (const id of ids) res[id] = []
  const files = app.vault.getMarkdownFiles()
  for (const f of files) {
    let text = ''
    try { text = await app.vault.cachedRead(f) } catch (_) { continue }
    for (let i = 0; i < ids.length; i++) {
      // '#^' + 完整 id 是正确锚点；历史上多处写入点误拼为 '#^hl-' + 完整 id（得到 #^hl-hl-…），
      // 这里把两种写法都算命中，让既有产物也能被识别为回链（写入点已同步修正）。
      if (text.indexOf('#^' + ids[i]) >= 0 || text.indexOf('#^hl-' + ids[i]) >= 0) res[ids[i]].push(f.path)
    }
  }
  return res
}

/** 解析块内容里的 [[..]] 出链目标（去重，忽略 #锚点 与 |别名） */
function parseOutlinks(content: string): string[] {
  const out: string[] = []
  const re = /\[\[([^\]|#]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    const t = m[1].trim()
    if (t && out.indexOf(t) < 0) out.push(t)
  }
  return out
}
function pathBasename(p: string): string { return (p || '').replace(/\.md$/, '') }
/** 拼接标注规范（方案一.1，默认 1+2 组合）：
 *  层1 = [n] 角标 + 文末「## 引用来源」脚注清单（全局溯源；同一源块复用同一 [n]）
 *  层2 = 每块片段前「来源标识行」> 来源：《文档》· #主题 · ^hl-id（脱离脚注区也可贴身溯源） */
async function buildSynthesisContent(app: App, bs: HighlightBlock[]): Promise<{ title: string; content: string; body: string; refs: string }> {
  const now = new Date()
  const ymd = '' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0')
  const title = '文章-' + ymd
  const seen = new Map<string, number>()
  const uniq: HighlightBlock[] = []
  for (const b of bs) { if (!seen.has(b.id)) { seen.set(b.id, uniq.length + 1); uniq.push(b) } }
  const headings = new Map<string, string>()
  await Promise.all(bs.map(async (b) => { headings.set(b.id, await resolveBlockHeading(app, b)) }))
  let body = ''
  let secIdx = 0
  for (const b of bs) {
    const t = (b.content || b.title || '').trim()
    if (!t) continue
    const nn = seen.get(b.id) ?? 0
    const transit = ''
    const doc = (b.fileName || pathBasename(b.filePath || '')).replace(/\.md$/i, '')
    // 锚点必须是 '#^' + 完整 id（id 自带 hl- 前缀）。曾误写成 '#^hl-' + id → '#^hl-hl-xxx'，
    // 与 scanBacklinks 查找的 '#^hl-xxx' 对不上，导致合成短文永远不算「已引用」。
    body += (body ? '\n\n' : '') + transit + t + ' [[' + doc + '#^' + b.id + '|' + nn + ']]'
    secIdx++
  }
  let refs = ''
  for (const b of uniq) {
    const n = seen.get(b.id) ?? 0
    const doc = (b.fileName || pathBasename(b.filePath || '')).replace(/\.md$/i, '')
    const hd = headings.get(b.id) || ''
    refs += '[' + n + '] 来源：《' + doc + '》' + (hd ? ' · ' + hd : '') + '\n'
  }
  const content = body + '\n\n---\n\n## 引用来源\n' + refs
  return { title, content, body, refs }
}

async function resolveBlockHeading(app: App, b: HighlightBlock): Promise<string> {
  try {
    if (!b.filePath) return ''
    const af = app.vault.getAbstractFileByPath(b.filePath)
    if (!(af instanceof TFile)) return ''
    const text = await app.vault.cachedRead(af as TFile)
    const lines = text.split(/\r?\n/)
    let anchorLine = -1
    const idRaw = b.id.startsWith('hl-') ? b.id.slice(3) : b.id
    const reAnchor = new RegExp('(?:^|[^#|\\]])\\^hl-' + idRaw + '(?:\\s|$|[^|])')
    for (let i = 0; i < lines.length; i++) {
      // 排除 wikilink 形式 [[doc#^hl-id|..]]，仅匹配 callout 行尾或独立锚点行
      if (reAnchor.test(lines[i]) && !/\[\[[^\]]*#\^hl-/.test(lines[i])) { anchorLine = i; break }
    }
    if (anchorLine < 0) return ''
    for (let i = anchorLine; i >= 0; i--) {
      const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i])
      if (m) return m[2].trim()
    }
  } catch (e) {
    /* ignore */
    swallow('components/field-manor/panelsShared:silent', e)
  }
  return ''
}
async function writeSynthesisFile(app: App, title: string, content: string, group?: string, baseFolder?: string): Promise<string> {
  const folder0 = baseFolder && baseFolder.trim() ? baseFolder.trim() : '田野牧场/文章库'
  let folder = folder0
  try { await app.vault.createFolder(folder) } catch (_) {
    /* 已存在 */
    swallow('components/field-manor/panelsShared:silent', _)
  }
  if (group && group.trim()) {
    folder = folder + '/' + group.trim().replace(/[\\/:*?"<>|#^%]/g, '_')
    try { await app.vault.createFolder(folder) } catch (_) {
      /* 已存在 */
      swallow('components/field-manor/panelsShared:silent', _)
    }
  }
  // 重名自动避让：默认标题是「文章-YYYYMMDD」，同一天合成第二篇必然撞名，
  // 旧实现直接 create 会抛错（表现为「合成失败：File already exists」），这里改成 -2 / -3 递增。
  let file = folder + '/' + title + '.md'
  if (app.vault.getAbstractFileByPath(file)) {
    let i = 2
    while (app.vault.getAbstractFileByPath(folder + '/' + title + '-' + i + '.md')) i++
    file = folder + '/' + title + '-' + i + '.md'
  }
  await withFileWriteLock(normalizePath(file), async () => { await app.vault.create(normalizePath(file), content) })
  return file
}

/** 心情连续天数：从今天（或昨天）往前数连续有记录的天数 */
function computeMoodStreak(moodLog: { date: string; mood: string }[]): number {
  const days = new Set(moodLog.map((m) => m.date))
  let streak = 0
  const d = new Date()
  if (!days.has(todayStr())) d.setDate(d.getDate() - 1)
  for (;;) {
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    if (!days.has(key)) break
    streak++
    d.setDate(d.getDate() - 1)
  }
  return streak
}

async function appendFlashNote(app: App, folder: string, content: string): Promise<void> {
  const nw = memoriaNow()
  await appendMemoriaNote(app, folder, { date: nw.date, time: nw.time, content: content.trim() })
}
async function appendEssayToMemoria(app: App, folder: string, bs: HighlightBlock[], titleOverride?: string): Promise<{ title: string; note?: any }> {
  const now = new Date()
  const ymd = '' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0')
  const hm = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0')
  const title = titleOverride && titleOverride.trim() ? titleOverride.trim() : ('知识短文-' + ymd + '-' + hm)
  const seen = new Map<string, number>()
  const uniq: HighlightBlock[] = []
  for (const b of bs) { if (!seen.has(b.id)) { seen.set(b.id, uniq.length + 1); uniq.push(b) } }
  const headings = new Map<string, string>()
  await Promise.all(bs.map(async (b) => { headings.set(b.id, await resolveBlockHeading(app, b)) }))
  let body = ''
  for (const b of bs) {
    const t = (b.content || b.title || '').trim()
    if (!t) continue
    const nn = seen.get(b.id) ?? 0
    const hd = headings.get(b.id) || ''
    const src = '来源：《' + (b.fileName || pathBasename(b.filePath || '')).replace(/\.md$/i, '') + '》' + (hd ? ' · ' + hd : '') + (b.theme ? ' · #' + b.theme : '') + ' · ^' + b.id
    body += (body ? '\n\n' : '') + t + ' [' + nn + ']\n' + src
  }
  const refs = uniq.map((b) => ({
    n: seen.get(b.id) ?? 0,
    target: pathBasename(b.filePath || '') + '#^' + b.id,
    label: b.title || (b.content || '').slice(0, 30) || '(无内容)',
    extra: b.theme ? ' · #' + b.theme : '',
  }))
  const content = buildEssayContent(title, body, refs)
  const nw = memoriaNow()
  const note = await appendMemoriaNote(app, folder, { date: nw.date, time: nw.time, content })
  return { title, note }
}

async function appendEssayToMemoriaCustom(app: App, folder: string, title: string, content: string): Promise<{ title: string; note?: any }> {
  const nw = memoriaNow()
  // 用短文格式存储，避免标题被解析为 #标签 导致闪念视图误显示为 flash 卡
  const essayContent = buildEssayContent(title, content.replace(/^#\s+.*\n?/, '').trim(), [])
  const note = await appendMemoriaNote(app, folder, { date: nw.date, time: nw.time, content: essayContent })
  return { title, note }
}

// ============ 统计与成就（统计驱动，实时解锁，无需持久化） ============
interface ManorStats { total: number; processed: number; themes: number; moodStreak: number; moodDays: number; moodScore: number; assets: number; archived: number }
interface AchievementDef { id: string; name: string; emoji: string; desc: string; test: (s: ManorStats) => boolean }
const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-mood', name: '初记心情', emoji: '🌞', desc: '记录第一次心情', test: (s) => s.moodDays >= 1 },
  { id: 'mood-streak-7', name: '心情七连', emoji: '🌈', desc: '连续 7 天记录心情', test: (s) => s.moodStreak >= 7 },
  { id: 'process-10', name: '勤快采集', emoji: '🚜', desc: '累计处理 10 块', test: (s) => s.processed >= 10 },
  { id: 'process-50', name: '田野大师', emoji: '🌟', desc: '累计处理 50 张卡片', test: (s) => s.processed >= 50 },
    { id: 'first-asset', name: '首件资产', emoji: '🧪', desc: '完成第一篇文章', test: (s) => s.assets >= 1 },
  { id: 'asset-5', name: '合成工匠', emoji: '🔨', desc: '累计合成 5 件知识资产', test: (s) => s.assets >= 5 },
  { id: 'theme-5', name: '主题管家', emoji: '🌻', desc: '拥有 5 个主题', test: (s) => s.themes >= 5 },
  { id: 'archive-10', name: '旧料管家', emoji: '🧺', desc: '归档 10 块', test: (s) => s.archived >= 10 },
]

// ============ 样式 ============
const wrap: React.CSSProperties = {
  height: '100%', overflowY: 'auto', padding: '0 16px 16px',
  display: 'flex', flexDirection: 'column', gap: '16px',
  // 原先这里的 background 把 CSS 里「庄园羊皮纸渐变 + 纸纹」整个盖掉了，
  // 导致精心设计的庄园底纹一直没生效。背景交回 .field-manor-view-container 的 CSS。
  color: 'var(--text-normal)',
}
const card: React.CSSProperties = {
  background: 'var(--background-secondary)', borderRadius: '12px',
  padding: '14px 16px', border: '1px solid var(--background-modifier-border)',
  boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
}
const hero: React.CSSProperties = {
  // 同上：内联渐变盖死了 .fm-hero 的油画底（含 .fm-dark 深色变体）。背景交回 CSS。
  borderRadius: '14px', padding: '16px 20px', border: '1px solid var(--background-modifier-border)',
  display: 'flex', alignItems: 'center', gap: '12px',
}
const h2: React.CSSProperties = { margin: '0 0 10px', fontSize: '15px', fontWeight: 700 }
const btn: React.CSSProperties = {
  border: '1px solid var(--background-modifier-border)', borderRadius: '8px',
  padding: '4px 10px', cursor: 'pointer', background: 'var(--interactive-normal)',
  color: 'var(--text-normal)', fontSize: '12px',
}
const disabledBtn: React.CSSProperties = { ...btn, opacity: 0.5, cursor: 'not-allowed' }

// ===== 单卡状态：唯一一套七态（定义与文案见 taxonomy.ts）=====
// 旧实现是 CARD_STAGES 五段"流程阶段"（素材/在制/已合成/已引用/已复习），
// 又与「牧场素材 🐑」「待你过手 🆕」「待交易 🛒」并存 —— 一张卡同时挂三四种标记，
// 用户读不出"它现在到底在哪"。2026-10-31 改版统一成两层：
//   状态 = 它现在在哪（唯一，决定能做什么动作）
//   来源 = 它怎么进来的（可多个，只解释历史）
export interface CardLifecycleSets {
  ripeSet: Set<string>
  pastureSet: Set<string>
  workshopSet: Set<string>
  usedSet: Set<string>
  landedSet: Set<string>
  reviewedSet: Set<string>
  /** 过了二筛（良田成员）。缺省 = 全部未过二筛（卡片会显示"待复筛"） */
  curatedSet?: Set<string>
  /** 暂放（再等等） */
  skippedSet?: Set<string>
  /** 已放走且未找回 */
  releasedSet?: Set<string>
  /** 收件箱内（近 7 天 ∪ 手挑）；缺省时无法区分"新进来/积压"，按积压处理 */
  newSet?: Set<string>
}
export const CardLifecycleCtx = React.createContext<CardLifecycleSets | null>(null)

/** 卡片状态徽标：七态优先级解析 + 文案 + 语义色，全部来自 taxonomy（单一真相源） */
export function useBlockState(id: string): BlockStateDef {
  const sets = React.useContext(CardLifecycleCtx)
  if (!sets) return STATE_DEFS.backlog
  const key = resolveBlockState({
    released: sets.releasedSet?.has(id) ?? false,
    used: sets.usedSet.has(id) || sets.landedSet.has(id),
    curated: sets.curatedSet?.has(id) ?? false,
    ripe: sets.ripeSet.has(id),
    inPool: sets.pastureSet.has(id),
    parked: sets.skippedSet?.has(id) ?? false,
    inInbox: sets.newSet?.has(id) ?? false,
  })
  return STATE_DEFS[key]
}

/**
 * 卡片「查看全文」入口。由 FieldManorView 注入（需要 app / onNavigate / onEdit 闭包），
 * 卡片组件直接消费 Context，避免每个调用点再透传一个 onPreview prop。
 * 未注入时（组件被单独复用）回落为旧的「点击定位原文」行为。
 */
export type BlockPreviewApi = { open: (b: any) => void }
export const BlockPreviewCtx = React.createContext<BlockPreviewApi | null>(null)

/** P1-2 统一选块框：ManorCard 与 MarketCard 原来各写一份完全相同的 24×24 checkbox DOM。 */
export function SelectBox({ selected, onSelect, label }: { selected: boolean; onSelect: () => void; label?: string }) {
  const name = label ?? '选入'
  return (
    <div
      role="checkbox"
      aria-checked={!!selected}
      tabIndex={0}
      aria-label={selected ? '取消选择' : name}
      title={selected ? '取消选择' : name}
      className="fm-selectbox"
      style={{ position: 'absolute', top: '6px', right: '6px', width: '24px', height: '24px', borderRadius: '6px', border: '2px solid ' + (selected ? 'var(--interactive-accent)' : 'var(--background-modifier-border)'), background: selected ? 'var(--interactive-accent)' : 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-on-accent)', fontSize: '14px', zIndex: 2 }}
      onClick={(e) => { e.stopPropagation(); onSelect() }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onSelect() } }}
    >{selected ? '✓' : ''}</div>
  )
}

// 瀑布流卡片（支持长卡片折叠）
function ManorCard(props: {
  b: HighlightBlock
  collapsible: boolean
  /** P1-2 形态变体：dense=紧凑（已分发行/队列 chip），readonly=正文不可点。不传=默认完整卡 */
  variant?: 'default' | 'dense' | 'readonly'
  titlePrefix?: string
  subtitle?: React.ReactNode
  top?: React.ReactNode
  accent?: string
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  /** 底部操作区；不传则整行不渲染（牧场卡的操作已收进右上 ☰，不留空行） */
  actions?: React.ReactNode
  selected?: boolean
  onSelect?: () => void
  badges?: React.ReactNode
  /** 来源标签（它怎么进来的）：最多显示 2 个，其余收成 ＋N。与状态徽标分层，别混 */
  sources?: SourceKey[]
}) {
  const { b, collapsible, titlePrefix, subtitle, top, accent, onNavigate, actions, selected, onSelect, badges, sources, variant = 'default' } = props
  const preview = React.useContext(BlockPreviewCtx)
  const st = useBlockState(b.id)
  const src = pickSources(sources ?? [])
  // 默认收起：长卡不再把瀑布流整列拉长，需要时点卡片看全文模态、或就地展开
  const [expanded, setExpanded] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  // 「要不要显示展开」靠测量，不靠字数猜：中英混排按 140 字猜必然误判，
  // 短句被硬塞省略号、长句又不给展开入口。clamp 交给 CSS（3 行），这里只量真实溢出。
  const [overflow, setOverflow] = useState(false)
  // 卡片要同时显示「标题」和「正文」：此前是 `b.title || b.content` 二选一，
  // 有标题的块正文根本不渲染，于是"两行就省略号、点开编辑才发现正文很长"。
  // 拆分统一走 core/blockTitle：它还会剥掉正文末尾写盘侧补的纯标签行（否则标签显示两次），
  // 并在标题由首行派生时去掉正文里重复的那一行（否则同一句话出现两次）。
  const parts = splitCardTitleAndBody(b)
  const titleTxt: string = parts.title
  const bodyTxt: string = parts.body
  // 字数给「展开 N 字」一个诚实数字：用原始正文长度，不从渲染后的片段反推
  const totalChars = (b.content ?? '').trim().length || titleTxt.length
  React.useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el || !collapsible) return
    const measure = () => {
      // 展开态 clamp 已解除，量出来永远是"不溢出"，会把「收起」按钮弄没，所以跳过
      if (expanded) return
      setOverflow(el.scrollHeight - el.clientHeight > 2)
    }
    measure()
    // 卡片可能先被折叠/隐藏（SectionBody），尺寸变成真实值时要重量一次
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [titleTxt, bodyTxt, collapsible, expanded])
  // 逐项赋值而非 Object.assign 条件对象：后者会推出「某键必不存在」的联合类型，与 CSSProperties 不兼容
  const cardStyle: React.CSSProperties = {}
  if (accent) cardStyle.borderLeft = '3px solid ' + accent
  if (onSelect) cardStyle.position = 'relative'
  if (selected) cardStyle.outline = '2px solid var(--interactive-accent)'
  return (
    <div className={'fm-card' + (variant !== 'default' ? ' fm-card--' + variant : '')} data-id={b.id} style={cardStyle}>
      {top}
      <div className="fm-lifecycle" title={st.label + '：' + st.hint + '（下一步：' + st.next + '）'}>
        <span className="fm-lifecycle-pill" style={{ color: STATE_COLORS[st.key], borderColor: STATE_COLORS[st.key] + '66', background: STATE_COLORS[st.key] + '1a' }}>{st.icon} {st.label}</span>
        {src.shown.length > 0 && (
          <span className="fm-src-row">
            {src.shown.map((s) => (<span key={s.key} className="fm-src" title={SOURCE_TAGS[s.key].hint}>{s.label}</span>))}
            {src.more > 0 && (
              <span className="fm-src fm-src-more" title={src.rest.map((s) => s.label + '：' + SOURCE_TAGS[s.key].hint).join('；')}>＋{src.more}</span>
            )}
          </span>
        )}
      </div>
      {badges}
      {onSelect && <SelectBox selected={!!selected} onSelect={onSelect} />}
      {subtitle}
      <div ref={bodyRef} className={'fm-card-text' + (collapsible ? ' is-clamp' : '') + (expanded ? ' is-expanded' : '')}
        style={{ marginTop: (top || subtitle) ? '4px' : 0, cursor: 'pointer' }}
        title={preview ? '点击查看全文' : '点击定位到原文'}
        onClick={() => (preview ? preview.open(b) : onNavigate(b.filePath, b.lineNumber, b.id))}>
        {titlePrefix}
        {titleTxt ? <div className="fm-card-head">{titleTxt}</div> : null}
        {bodyTxt && bodyTxt !== titleTxt ? <div className="fm-card-body">{bodyTxt}</div> : null}
        {!titleTxt && !bodyTxt ? <div className="fm-card-body">(无内容)</div> : null}
      </div>
      {collapsible && overflow && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="fm-link-btn" onClick={() => setExpanded((e) => !e)}
            title={expanded ? '收起正文' : '在卡片内展开完整正文（共 ' + totalChars + ' 字）'}>
            {expanded ? '▲ 收起' : '▼ 展开 ' + totalChars + ' 字'}
          </button>
        </div>
      )}
      {actions ? <div className="fm-card-actions">{actions}</div> : null}
    </div>
  )
}

/**
 * 全局方向选择器：替代集市里被平铺 6-7 次的 fm-refchip 方向芯片堆。
 * - 受控触发按钮 + 可搜索弹层；来源分层（📌在用/🏷自建/⚙️设置页/🧩内置）只在弹层内分组展示。
 * - 页面只出现一次，集市内所有「定方向」动作共用 onPick。
 * - 支持新建方向（allowCreate + onCreate）、键盘 Esc 关闭、点击外部关闭。
 */
export function DirectionPicker(props: {
  options: { inUse?: string[]; preset?: string[]; setting?: string[]; builtin?: string[] }
  onPick: (dir: string) => void
  allowCreate?: boolean
  onCreate?: (name: string) => void
  busy?: boolean
  placeholder?: string
  label?: string
  align?: 'left' | 'right'
}) {
  const { options, onPick, allowCreate, onCreate, busy, label, align } = props
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)
  const groups: { key: string; title: string; items: string[] }[] = [
    { key: 'inUse', title: '🧭 在用', items: options.inUse || [] },
    { key: 'preset', title: '🏷 自建', items: options.preset || [] },
    { key: 'setting', title: '⚙️ 设置页', items: options.setting || [] },
    { key: 'builtin', title: '🧩 内置', items: options.builtin || [] },
  ]
  const all = Array.from(new Set(groups.flatMap((g) => g.items)))
  const filtered = (items: string[]) =>
    items.filter((d) => !q.trim() || d.toLowerCase().includes(q.trim().toLowerCase()))
  const created = q.trim() && !all.includes(q.trim()) ? q.trim() : ''
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div className="fm-dp" ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button className="fm-btn" disabled={busy} onClick={() => { setOpen((o) => !o); setQ('') }}
        style={{ fontSize: 12, padding: '3px 11px' }} title="选择引用方向（可搜索 / 可新建）">
        {label || '🧭 选方向'} {open ? '▲' : '▼'}
      </button>
      {open && (
        <div className={'fm-dp-pop' + (align === 'right' ? ' fm-dp-pop--right' : '')}>
          <input className="fm-dp-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="搜索方向…"
            onKeyDown={(e) => { if (e.key === 'Enter' && created && allowCreate && onCreate) { onCreate(created); setOpen(false) } }} />
          <div className="fm-dp-list">
            {groups.map((g) => {
              const its = filtered(g.items)
              if (!its.length) return null
              return (
                <div key={g.key} className="fm-dp-group">
                  <div className="fm-dp-gtitle">{g.title}</div>
                  {its.map((d) => (
                    <div key={g.key + d} className="fm-dp-opt" onClick={() => { if (!busy) { onPick(d); setOpen(false) } }}>{d}</div>
                  ))}
                </div>
              )
            })}
            {created && allowCreate && (
              <div className="fm-dp-opt fm-dp-create" onClick={() => { if (onCreate) { onCreate(created); setOpen(false) } }}>
                ＋ 新建「{created}」
              </div>
            )}
            {!all.length && !created && <div className="fm-dp-empty">暂无方向</div>}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * 集市统一卡片：替代 ManorCard / fm-selcard / fm-card 三套并存。
 * 复用 .fm-selcard 类（workshop / fishery 也用，不可改名）。
 * 只负责呈现 + 1-2 个原子操作；「选方向 / 绑文章」等一律交给外部控件，不在卡内展开。
 */
export function MarketCard(props: {
  b: any
  title: string
  body: string
  source?: React.ReactNode
  dirs?: string[]
  cited?: boolean
  selected?: boolean
  onSelect?: () => void
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  actions?: React.ReactNode
}) {
  const { b, title, body, source, dirs, cited, selected, onSelect, onNavigate, actions } = props
  const preview = React.useContext(BlockPreviewCtx)
  const [expanded, setExpanded] = useState(false)
  const isLong = body.length > 120
  const shown = isLong && !expanded ? body.slice(0, 120) + '…' : body
  return (
    <div className={'fm-selcard' + (selected ? ' on' : '')} style={{ position: 'relative' }}>
      {onSelect && <SelectBox selected={!!selected} onSelect={onSelect} />}
      <div className="fm-selcard-title" style={{ cursor: 'pointer', paddingRight: '30px' }}
        onClick={() => (preview ? preview.open(b) : onNavigate(b.filePath, b.lineNumber, b.id))}
        title={preview ? '点击查看全文' : '定位到原文'}>
        {source ? <span className="fm-selcard-src">{source}</span> : null}{title}
        {selected && <span className="fm-selcard-picked">✅ 已选</span>}
      </div>
      <div className={'fm-selcard-body' + (expanded ? '' : ' fm-selcard-body--collapsed')} style={{ cursor: 'pointer' }}
        onClick={() => (preview ? preview.open(b) : setExpanded((e) => !e))}
        title={preview ? '点击查看全文' : (isLong ? (expanded ? '点击收起' : `点击展开（${body.length} 字）`) : undefined)}>
        {shown}{dirs && dirs.length ? <span className="fm-selcard-dirs"> · 🧭{dirs.join(' / ')}</span> : null}
      </div>
      {cited && <span className="fm-selcard-cited">✅ 已引用</span>}
      {actions && <div className="fm-selcard-actions">{actions}</div>}
    </div>
  )
}

// 心情折线图：纵轴自适应取景 + 面积渐变 + 均线/刻度/日期标注，
// 避免心情长期偏高时曲线整条贴顶、看不出起伏
function MoodLineChart(props: { log: { date: string; mood: string }[]; days?: number; onPickDate?: (date: string) => void }) {
  const days = props.days ?? 30
  // 取到局部常量：闭包里再用 props.onPickDate 会丢失「已判空」的窄化
  const onPickDate = props.onPickDate
  const map = new Map(props.log.map((e) => [e.date, e.mood]))
  const fmt = (d: Date) =>
    d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const today = new Date()
  const pts: { date: string; v: number | null }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i)
    const m = map.get(fmt(d))
    pts.push({ date: fmt(d), v: m ? (MOOD_VALENCE[m] ?? 50) : null })
  }
  const W = 320, H = 138, padL = 26, padR = 12, padT = 14, padB = 24
  const innerW = W - padL - padR, innerH = H - padT - padB
  const vals = pts.filter((p) => p.v != null).map((p) => p.v as number)
  // 纵轴自适应：以实际分值区间取景（上下留余量、最少 40 分跨度）
  let lo = 0, hi = 100
  if (vals.length) {
    const mn = Math.min(...vals), mx = Math.max(...vals)
    const mid = (mn + mx) / 2
    const span = Math.max(40, (mx - mn) * 1.5)
    lo = Math.max(0, Math.round(mid - span / 2))
    hi = Math.min(100, Math.round(mid + span / 2))
    if (hi - lo < 40) lo = Math.max(0, hi - 40)
  }
  const spanV = (hi - lo) || 1
  const xAt = (i: number) => padL + (innerW * i) / (days - 1)
  const yAt = (v: number) => padT + innerH * (1 - (v - lo) / spanV)
  const segs: string[] = []
  const dots: { x: number; y: number; v: number }[] = []
  let cur: string[] = []
  pts.forEach((p, i) => {
    if (p.v == null) { if (cur.length) { segs.push(cur.join(' ')); cur = [] } }
    else { cur.push(xAt(i).toFixed(1) + ',' + yAt(p.v).toFixed(1)); dots.push({ x: xAt(i), y: yAt(p.v), v: p.v }) }
  })
  if (cur.length) segs.push(cur.join(' '))
  const avg = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0
  const yAvg = yAt(avg)
  const gridVals = [lo, Math.round((lo + hi) / 2), hi]
  const labelIdx = days > 1 ? [0, Math.floor((days - 1) / 2), days - 1] : [0]
  const mdOf = (iso: string) => { const p = iso.split('-'); return Number(p[1]) + '/' + Number(p[2]) }
  return (
    <div>
      <svg viewBox={'0 0 ' + W + ' ' + H} width="100%" style={{ display: 'block' }} role="img" aria-label="心情折线图">
        <defs>
          <linearGradient id="fmMoodFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--interactive-accent)" stopOpacity={0.18} />
            <stop offset="100%" stopColor="var(--interactive-accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        {gridVals.map((g, i) => (
          <g key={'g' + i}>
            <line x1={padL} y1={yAt(g)} x2={W - padR} y2={yAt(g)} stroke="var(--background-modifier-border)" strokeWidth={1} opacity={0.35} />
            <text x={padL - 5} y={yAt(g) + 3} textAnchor="end" fontSize={8.5} fill="var(--text-muted)" opacity={0.7}>{g}</text>
          </g>
        ))}
        {segs.map((sg, i) => {
          const tk = sg.split(' ')
          const fx = tk[0].split(',')[0]
          const lx = tk[tk.length - 1].split(',')[0]
          const baseY = yAt(lo).toFixed(1)
          return <polygon key={'a' + i} points={sg + ' ' + lx + ',' + baseY + ' ' + fx + ',' + baseY} fill="url(#fmMoodFill)" stroke="none" />
        })}
        {vals.length > 0 && (
          <>
            <line x1={padL} y1={yAvg} x2={W - padR} y2={yAvg} stroke="var(--text-muted)" strokeWidth={1} strokeDasharray="3 3" opacity={0.55} />
            <text x={W - padR} y={yAvg - 3} textAnchor="end" fontSize={8.5} fill="var(--text-muted)" opacity={0.8}>{'均 ' + Math.round(avg)}</text>
          </>
        )}
        {segs.map((sg, i) => (
          <polyline key={i} points={sg} fill="none" stroke="var(--interactive-accent)" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={2.6} fill={'hsl(' + Math.round(18 + (d.v / 100) * 112) + ', 62%, 50%)'} stroke="var(--background-primary)" strokeWidth={1} />
        ))}
        {dots.length > 0 && (
          <circle cx={dots[dots.length - 1].x} cy={dots[dots.length - 1].y} r={5} fill="none" stroke="var(--interactive-accent)" strokeWidth={1.2} opacity={0.5} />
        )}
        {labelIdx.map((i) => (
          <text key={'x' + i} x={xAt(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === days - 1 ? 'end' : 'middle'} fontSize={8.5} fill="var(--text-muted)" opacity={0.7}>{mdOf(pts[i].date)}</text>
        ))}
        {onPickDate && (
          <rect x={0} y={0} width={W} height={H} fill="transparent" style={{ cursor: 'pointer' }}
            onClick={(e) => {
              const r = (e.currentTarget as SVGRectElement).getBoundingClientRect()
              const ratio = (e.clientX - r.left) / r.width
              let idx = Math.round(ratio * (days - 1))
              idx = Math.max(0, Math.min(days - 1, idx))
              const dd = new Date(today); dd.setDate(dd.getDate() - (days - 1 - idx))
              const iso = fmt(dd)
              if (iso <= fmt(today)) onPickDate(iso)
            }} />
        )}
      </svg>
      {vals.length === 0 && <div className="fm-empty" style={{ fontSize: '12px', opacity: 0.6 }}>近 30 天还没有心情记录，记几天就能看到起伏曲线了</div>}
    </div>
  )
}

// 区块布局包装：可折叠 / 全量（2026-11-16 P0-4：删掉从未传入的 virtual 分支）
// win/setWin 暂留为可选，兼容调用方签名；fieldWin 另用于初筛临时收敛，P5 拆分时再清。
function SectionBody(props: {
  mode: 'full' | 'collapsible'
  itemsLen: number
  win?: number
  setWin?: (n: number) => void
  collapsed: boolean
  setCollapsed: (b: boolean) => void
  children: React.ReactNode
}) {
  const { mode, itemsLen, collapsed, setCollapsed, children } = props
  if (mode === 'collapsible') {
    return (
      <div>
        <button className="fm-btn" style={{ marginBottom: '8px' }} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? '▸ 展开（共 ' + itemsLen + '）' : '▾ 收起'}
        </button>
        {!collapsed && children}
      </div>
    )
  }
  return <>{children}</>
}

/**
 * P1-1 面板统一头：徽标 + 标题/副标题 + 最多两颗主操作，其余进 ⋯ 菜单。
 * 只借结构，不改配色 —— 颜色继续走既有 fm-* / --hb-* 令牌。
 * 注意：⋯ 菜单用 CardMoreMenu 的 rAF 延迟实现，避免「要点两次」平台坑。
 */
export function PanelHeader({
  badge,
  title,
  subtitle,
  count,
  actions,
  more,
}: {
  badge: string
  title: string
  subtitle?: React.ReactNode
  count?: React.ReactNode
  /** 最多两颗主操作；超出的调用方应放进 more */
  actions?: React.ReactNode
  more?: Array<{ title: string; onClick: () => void; disabled?: boolean }>
}) {
  const [menuOpen, setMenuOpen] = React.useState(false)
  const anchorRef = React.useRef<HTMLButtonElement>(null)
  return (
    <div className="fm-head">
      <div className="fm-badge">{badge}</div>
      <div>
        <div className="fm-title">{title}</div>
        {subtitle && <div className="fm-sub">{subtitle}</div>}
      </div>
      {count != null && <span className="fm-count" style={{ marginLeft: 'auto' }}>{count}</span>}
      {actions}
      {more && more.length > 0 && (
        <>
          <button
            ref={anchorRef}
            className="fm-btn ghost"
            aria-label="更多操作"
            title="更多操作"
            onClick={() => setMenuOpen((v) => !v)}
          >⋯</button>
          {menuOpen && (
            <div className="fm-pmenu" style={{ position: 'absolute', right: 8, top: 44, zIndex: 20 }}>
              {more.map((m) => (
                <button key={m.title} className="fm-pmenu-item" disabled={m.disabled} onClick={() => { setMenuOpen(false); m.onClick() }}>{m.title}</button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** P1-1 面板指标行：一行指标，可折叠（默认展开，折叠后只留一行摘要）。 */
export function PanelMeta({
  summary,
  children,
  defaultCollapsed = false,
}: {
  summary: React.ReactNode
  children: React.ReactNode
  defaultCollapsed?: boolean
}) {
  const [collapsed, setCollapsed] = React.useState(defaultCollapsed)
  return (
    <div className="fm-panel-meta">
      <button className="fm-btn ghost" onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}>
        {collapsed ? '▸ 指标' : '▾ 指标'} {summary}
      </button>
      {!collapsed && children}
    </div>
  )
}

export {
  SynthesisPreviewModalContent,
  ORACLE_PROMPTS,
  SOCRATIC_TEMPLATES,
  useNowTick,
  captureBlock,
  score,
  computeRecommendations,
  scanBacklinks,
  parseOutlinks,
  buildSynthesisContent,
  resolveBlockHeading,
  writeSynthesisFile,
  computeMoodStreak,
  appendFlashNote,
  appendEssayToMemoria,
  appendEssayToMemoriaCustom,
  ACHIEVEMENTS,
  wrap,
  card,
  hero,
  h2,
  btn,
  disabledBtn,
  ManorCard,
  MoodLineChart,
  SectionBody,
  todayStr,
  pathBasename,
}

/** P1-4 统一空态：一句为什么 + 一个可点下一步。九个面板共用，避免同一状态两处文案。 */
export function FieldEmptyState({
  icon = '🌿',
  text,
  actionLabel,
  onAction,
}: {
  icon?: string
  text: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="fm-empty">
      <span className="fm-empty-ico">{icon}</span>
      <span>{text}</span>
      {onAction && actionLabel && (
        <button type="button" className="fm-empty-action" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  )
}

// 类型必须用 export type 单独导出：isolatedModules 下值导出列表里混类型会报 TS1205
export type { ManorStats, AchievementDef }
