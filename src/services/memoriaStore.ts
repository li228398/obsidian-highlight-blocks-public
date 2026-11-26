import { App, TFile, normalizePath, Notice } from 'obsidian'
import { withFileWriteLock } from '../core/fileLock'
import { swallow } from '../utils/swallow'

// =====================================================================
// Memoria 纯文本闪念/短文存储 v2
// 物理结构：folder/YYYY.md
//   # YYYY
//   ## YYYY-MM-DD 星期几
//   - HH:MM 内容首行
//     续行（两个空格缩进，合并为正文；允许空行分段）
//
// v2 关键变化：
// 1) 写盘改为「外科手术式行级编辑」：只插入/删除目标行，文件内其它内容
//    （如工坊写入的 callout 高亮块）字节级保留，
//    彻底修复旧版全量重序列化导致的 callout 数据丢失隐患。
//    统一物理结构：所有闪念/短文都落在「# YYYY」顶层标题 + 「## YYYY-MM-DD 星期几」
//    日标题之下；不再使用旧的「# YYYY-MM」月标题结构（旧结构会导致闪念被插到文件底部）。
// 2) 笔记分型 kind：'flash' 灵感 | 'essay' 合成短文。
//    短文格式：首行「【短文】标题 #拼接」，正文含 [n] 角标，
//    「---」分隔线后为脚注区「[n] [[doc#^hl-id|标题]] · #主题」。
// 3) 续行解析支持空行分段（空行后仍是两空格续行则并入正文）。
// =====================================================================

export type MemoriaKind = 'flash' | 'essay'

export interface EssayRef {
  n: number         // 角标序号
  target: string    // wiki 链接目标，如 doc#^hl-xxx
  label: string     // 显示标题
  extra: string     // 目标后缀（如 · #主题）
}

export interface EssayFragment {
  text: string      // 片段正文（含 [n] 角标，对应一个高亮块）
  n: number         // 角标序号（0 表示无）
  source: string    // 来源标识行「来源：...」去掉前缀，空串表示无
}

export interface EssayParts {
  title: string     // 短文标题（首行去掉【短文】与 #tag 后）
  body: string      // 正文（含 [n] 角标，可多段）
  fragments: EssayFragment[] // 按空行分段后的各高亮块片段（含来源行）
  refs: EssayRef[]  // 底部脚注
}

export interface MemoriaNote {
  id: string        // 会话内稳定标识：date_time_startLine
  date: string      // YYYY-MM-DD
  time: string      // HH:MM
  content: string   // 完整正文（可含换行）
  kind: MemoriaKind // 灵感 / 短文
  tags: string[]    // 从正文提取的 #tag
  path: string      // 所属年份文件路径
  startLine: number // 「- HH:MM」行在文件中的 0 基索引
  endLine: number   // 末续行 0 基索引（含）
  // --- 派生标记（由正文算出，不额外存盘，改正文即自动同步）---
  hasImage: boolean // 正文含 ![[…]] / ![](…) 图片嵌入
  taskTotal: number // 正文内 - [ ] / - [x] 任务条数
  taskOpen: number  // 其中未完成条数
}

// =====================================================================
// 任务与图片：一律「以正文文本为唯一真相源」
// - 任务用 Obsidian 原生语法 - [ ] / - [x]，库里手写的也能被读到，
//   且 Dataview/Tasks 等插件同样可识别；不新增存储类型、不做迁移。
// - 图片用标准 ![[xxx.png]] 或 ![](path)，二进制走附件目录，绝不写 base64。
// =====================================================================

export interface MemoriaTask {
  index: number   // 在 content.split('\n') 中的行号
  done: boolean
  text: string    // 勾选框后的文本
  raw: string      // 原始行
}

const TASK_LINE_RE = /^(\s*)[-*]\s+\[([ xX])\]\s*(.*)$/
const IMAGE_RE = /!\[\[([^\]]+)\]\]|!\[([^\]]*)\]\(([^)]+)\)/g

export interface MemoriaImage {
  raw: string      // 原始嵌入片段
  target: string   // 链接目标（wiki 去掉 |宽高 后缀）
  alt: string
}

function taskFlags(content: string): { taskTotal: number; taskOpen: number } {
  let total = 0, open = 0
  for (const ln of content.split('\n')) {
    const m = ln.match(TASK_LINE_RE)
    if (!m) continue
    total++
    if (m[2].toLowerCase() !== 'x') open++
  }
  return { taskTotal: total, taskOpen: open }
}

function hasImageMark(content: string): boolean {
  IMAGE_RE.lastIndex = 0
  return IMAGE_RE.test(content)
}

/** 提取正文里的任务行（按出现顺序） */
export function parseTasks(content: string): MemoriaTask[] {
  const out: MemoriaTask[] = []
  content.split('\n').forEach((ln, index) => {
    const m = ln.match(TASK_LINE_RE)
    if (!m) return
    out.push({ index, done: m[2].toLowerCase() === 'x', text: m[3], raw: ln })
  })
  return out
}

/** 提取正文里的图片嵌入（按出现顺序） */
export function parseImages(content: string): MemoriaImage[] {
  const out: MemoriaImage[] = []
  IMAGE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = IMAGE_RE.exec(content)) !== null) {
    if (m[1] !== undefined) {
      const raw = m[0]
      const target = m[1].split('|')[0].trim()
      out.push({ raw, target, alt: target })
    } else {
      const raw = m[0]
      const target = decodeURIComponent((m[3] || '').trim())
      out.push({ raw, target, alt: (m[2] || '').trim() })
    }
  }
  return out
}

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const ESSAY_MARK = '【短文】'

function pad(n: number): string { return String(n).padStart(2, '0') }

export function weekdayName(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return ''
  return WEEK[d.getDay()]
}

function normTime(t: string): string {
  const m = t.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return t.trim()
  return pad(parseInt(m[1], 10)) + ':' + m[2]
}

function nowParts(): { date: string; time: string } {
  const d = new Date()
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

function extractTags(content: string): string[] {
  const tags: string[] = []
  const re = /#([^\s#,，。.!！?？\[\]]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) tags.push(m[1])
  return Array.from(new Set(tags))
}

function detectKind(content: string): MemoriaKind {
  const first = (content.split('\n')[0] || '').trim()
  if (first.startsWith(ESSAY_MARK)) return 'essay'
  const tags = extractTags(first)
  if (tags.includes('拼接') || tags.includes('短文')) return 'essay'
  // 放宽：首行「# 标题」（# 后跟空格再跟文本）视作短文标题，
  // 兼容「# 文章-日期」等拼接短文格式，避免被误判为灵感导致标题行混进正文
  if (/^#\s+/.test(first)) return 'essay'
  return 'flash'
}

/** 解析短文结构：标题 / 正文 / 脚注。对 flash 返回 null。 */
export function parseEssay(content: string): EssayParts | null {
  if (detectKind(content) !== 'essay') return null
  const lines = content.split('\n')
  let first = lines[0] || ''
  // 兼容 "- HH:MM 【短文】标题 #tag" 带时间前缀的存储格式
  const timePrefix = first.match(/^-\s*\d{1,2}:\d{2}\s+(.*)$/)
  if (timePrefix) first = timePrefix[1]
  if (first.startsWith(ESSAY_MARK)) first = first.slice(ESSAY_MARK.length)
  else if (first.startsWith('# ')) first = first.slice(2)
  const title = first.replace(/#\S+/g, '').trim()
  let sep = -1
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') { sep = i; break }
  }
  const bodyLines = sep >= 0 ? lines.slice(1, sep) : lines.slice(1)
  const refLines = sep >= 0 ? lines.slice(sep + 1) : []
  const refs: EssayRef[] = []
  // 兜底：新格式引用区可能以 "## 引用来源" 段存在（无 --- 分隔）
  if (refs.length === 0) {
    let rStart = -1
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().replace(/^#+/, '').trim() === '引用来源') { rStart = i + 1; break }
    }
    if (rStart >= 0) {
      for (let i = rStart; i < lines.length; i++) {
        const rl = lines[i].trim()
        if (rl.startsWith('#')) break
        const m = rl.match(/^\[(\d+)\]\s*(.*)$/)
        if (!m) continue
        const rest = m[2]
        const lk = rest.match(/^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]\s*(.*)$/)
        if (lk) refs.push({ n: parseInt(m[1], 10), target: lk[1], label: (lk[2] || lk[1]).trim(), extra: (lk[3] || '').trim() })
        else refs.push({ n: parseInt(m[1], 10), target: '', label: rest.trim(), extra: '' })
      }
    }
  }
  for (const rl of refLines) {
    const m = rl.trim().match(/^\[(\d+)\]\s+(.*)$/)
    if (!m) continue
    const rest = m[2]
    const lk = rest.match(/^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]\s*(.*)$/)
    if (lk) refs.push({ n: parseInt(m[1], 10), target: lk[1], label: (lk[2] || lk[1]).trim(), extra: (lk[3] || '').trim() })
    else refs.push({ n: parseInt(m[1], 10), target: '', label: rest.trim(), extra: '' })
  }
  // 去掉正文首尾空行
  while (bodyLines.length && bodyLines[0].trim() === '') bodyLines.shift()
  while (bodyLines.length && bodyLines[bodyLines.length - 1].trim() === '') bodyLines.pop()
  // 按空行分段为片段；每段末行若为「来源：」则抽出作为 source（局部贴身识别）
  const fragments: EssayFragment[] = []
  let buf: string[] = []
  const flush = () => {
    if (buf.length === 0) return
    let source = ''
    const mapped = buf.map((ln) => {
      const sm = ln.match(/^来源：(.*)$/)
      if (sm) { source = sm[1].trim(); return null }
      return ln
    }).filter((x): x is string => x !== null)
    const text = mapped.join('\n')
    const nm = text.match(/\[(\d+)\]/)
    fragments.push({ text, n: nm ? parseInt(nm[1], 10) : 0, source })
    buf = []
  }
  for (const ln of bodyLines) {
    const t = ln.trim()
    // 跳过 Obsidian 结构标题行（拼接内容 / 引用来源 等），不入正文片段
    if (t === '# 拼接内容' || t === '## 引用来源' || t === '# 引用来源') continue
    if (t === '') flush()
    else buf.push(ln)
  }
  flush()
  const cleanBody = bodyLines.filter((ln) => { const t = ln.trim(); return !(t === '# 拼接内容' || t === '## 引用来源' || t === '# 引用来源') }).join('\n')
  return { title: title || '(未命名短文)', body: cleanBody, fragments, refs }
}

/** 构造短文存储内容（供工坊「存为短文」调用） */
export function buildEssayContent(title: string, body: string, refs: { n: number; target: string; label: string; extra?: string }[]): string {
  const lines: string[] = [ESSAY_MARK + title + ' #拼接']
  const b = body.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (b) lines.push(...b.split('\n'))
  if (refs.length > 0) {
    lines.push('---')
    for (const r of refs) {
      lines.push('[' + r.n + '] ' + (r.target ? '[[' + r.target + '|' + r.label + ']]' : r.label) + (r.extra ? ' ' + r.extra : ''))
    }
  }
  return lines.join('\n')
}

function yearPath(folder: string, year: string): string {
  return normalizePath(`${folder}/${year}.md`)
}

export function memoriaTrashPath(folder: string): string {
  return normalizePath(`${folder}/_trash.md`)
}

// ---------- 解析（只读、不改文件） ----------
interface RawEntry { time: string; content: string; startLine: number; endLine: number; date: string }

function isDayHeader(line: string): string | null {
  const m = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\b/)
  return m ? m[1] : null
}

function parseEntries(lines: string[]): RawEntry[] {
  const out: RawEntry[] = []
  let curDate = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const day = isDayHeader(line)
    if (day) { curDate = day; continue }
    const itemM = line.match(/^-\s+(\d{1,2}:\d{2})\s+(.*)$/)
    if (itemM && curDate) {
      const time = normTime(itemM[1])
      let body = itemM[2]
      let endLine = i
      let j = i + 1
      while (j < lines.length) {
        const cl = lines[j]
        const t = cl.trim()
        if (cl.startsWith('  ') && t !== '' && !/^#/.test(t) && !/^-\s+\d{1,2}:\d{2}\s/.test(t) && !t.startsWith('>') && !isDayHeader(cl.trim())) {
          body += '\n' + cl.slice(2)
          endLine = j
          j++
        } else if (t === '' && j + 1 < lines.length && lines[j + 1].startsWith('  ') && lines[j + 1].trim() !== '' && !lines[j + 1].trim().startsWith('>')) {
          // 空行分段：空行后仍是续行则并入正文
          body += '\n'
          j++
        } else break
      }
      out.push({ time, content: body, startLine: i, endLine, date: curDate })
      i = endLine
    }
  }
  return out
}

function noteId(date: string, time: string, startLine: number): string {
  return `${date}_${time}_${startLine}`
}

function toNote(p: string, e: RawEntry): MemoriaNote {
  return {
    id: noteId(e.date, e.time, e.startLine),
    date: e.date,
    time: e.time,
    content: e.content,
    kind: detectKind(e.content),
    tags: extractTags(e.content),
    path: p,
    startLine: e.startLine,
    endLine: e.endLine,
    hasImage: hasImageMark(e.content),
    ...taskFlags(e.content),
  }
}

// ---------- 序列化单条 entry 为行数组 ----------
function entryToLines(time: string, content: string): string[] {
  const paras = content.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = [`- ${time} ${paras[0] ?? ''}`]
  for (let i = 1; i < paras.length; i++) {
    out.push(paras[i].trim() === '' ? '' : `  ${paras[i]}`)
  }
  // 末尾不留悬空空行（避免吞并后续内容）
  while (out.length > 1 && out[out.length - 1] === '') out.pop()
  return out
}

// ---------- 文件读写（外科手术式） ----------
async function ensureYearFile(app: App, folder: string, year: string): Promise<TFile> {
  const p = yearPath(folder, year)
  const af = app.vault.getAbstractFileByPath(p)
  if (af instanceof TFile) return af
  try { await app.vault.createFolder(normalizePath(folder)) } catch (_) {
    /* 已存在 */
    swallow('services/memoriaStore:silent', _)
  }
  await withFileWriteLock(p, async () => {
    // 锁内复查：两个入口同时首次写入时，前面那次可能已经建好文件，
    // 此时再 create 会被 Obsidian 抛 "File already exists" → 整条闪念写不进（用户看到「记录失败」）。
    const again = app.vault.getAbstractFileByPath(p)
    if (again instanceof TFile) return
    await app.vault.create(p, `# ${year}\n`)
  })
  return app.vault.getAbstractFileByPath(p) as TFile
}

// ---------- 公共 API ----------

export interface AppendInput { date: string; time: string; content: string }

/** 写入一条闪念/短文：行级插入，保留文件内其它内容（callout 等）不动 */
export async function appendMemoriaNote(app: App, folder: string, input: AppendInput): Promise<MemoriaNote> {
  const date = input.date
  const year = date.split('-')[0]
  const file = await ensureYearFile(app, folder, year)
  const time = normTime(input.time)
  const entryLines = entryToLines(time, input.content)
  let ins = -1

  // 在 process 回调内基于最新内容重做插入，避免 read→modify 之间的并发覆盖
  await withFileWriteLock(file.path, async () => {
    await app.vault.process(file, (data: string) => {
      const lines = data.split('\n')
      // 1) 找当日标题行
      let dayIdx = -1
      for (let i = 0; i < lines.length; i++) {
        if (isDayHeader(lines[i]) === date) { dayIdx = i; break }
      }
      if (dayIdx >= 0) {
        // 插到日标题后（跳过紧随的空行），即当日最上（时间倒序、最新在上）
        ins = dayIdx + 1
        while (ins < lines.length && lines[ins].trim() === '') ins++
        lines.splice(ins, 0, ...entryLines)
        // 保证标题与条目间有一个空行
        if (ins === dayIdx + 1) lines.splice(ins, 0, '')
      } else {
        const dayH = `## ${date} ${weekdayName(date)}`.trimEnd()
        // 2) 在 # YYYY 顶层标题下，按日倒序插入（最新日期在最顶）。
        //    先找顶层标题 # YYYY 的位置，新日段插到它之后第一位（维持倒序顶层）。
        let yearIdx = -1
        for (let i = 0; i < lines.length; i++) {
          if (new RegExp(`^#\\s+${year}\\s*$`).test(lines[i])) { yearIdx = i; break }
        }
        if (yearIdx >= 0) {
          ins = yearIdx + 1
          while (ins < lines.length && lines[ins].trim() === '') ins++
          lines.splice(ins, 0, dayH, '', ...entryLines, '')
        } else {
          while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
          lines.push('', dayH, '', ...entryLines, '')
        }
      }
      return lines.join('\n')
    })
  })

  // 重新解析拿回行范围
  // 关键：vault.process 此刻已经把新条目写盘。若下游 vault.read / parseEntries 抛错，
  // 绝不能让整个 Promise reject —— 否则调用方（MemoriaView/QuickCapture/FieldManor）会误显
  // "记录失败"，但文件其实已写入，造成「显示失败但过一会发现实际写入了」的诡异 bug。
  const p = yearPath(folder, year)
  try {
    const after = (await app.vault.read(file)).split('\n')
    const entries = parseEntries(after)
    const hit = entries.find((e) => e.startLine >= ins && e.date === date && e.time === time && e.content === input.content.replace(/\r\n/g, '\n'))
    if (hit) return toNote(p, hit)
  } catch (e) {
    // 文件已写入，下游解析失败不向上抛，仅记录诊断
    console.error('[appendMemoriaNote] post-write 解析失败（文件已写入，忽略）:', e)
  }
  const c = input.content
  return { id: noteId(date, time, -1), date, time, content: c, kind: detectKind(c), tags: extractTags(c), path: p, startLine: -1, endLine: -1, hasImage: hasImageMark(c), ...taskFlags(c) }
}

// ---------- 行级改写（勾选任务 / 局部编辑，不动其它字节、不挪位置） ----------
/**
 * 原地替换某条闪念的正文：只重写它所占的那几行，保留行位置不动。
 * 相比 updateMemoriaNote（删除+重插）不会让卡片跳到当天顶部。
 */
export async function patchMemoriaNoteContent(
  app: App, folder: string, note: MemoriaNote, nextContent: string
): Promise<MemoriaNote> {
  const year = note.date.split('-')[0]
  const p = yearPath(folder, year)
  const af = app.vault.getAbstractFileByPath(p)
  if (!(af instanceof TFile)) return note
  let ns = note.startLine
  let ne = note.endLine
  await withFileWriteLock(af.path, async () => {
    await app.vault.process(af, (data: string) => {
      const lines = data.split('\n')
      let s = note.startLine, e = note.endLine
      const firstLine = `- ${note.time} ${note.content.split('\n')[0] ?? ''}`
      if (s < 0 || s >= lines.length || lines[s] !== firstLine) {
        const hit = parseEntries(lines).find((x) => x.date === note.date && x.time === note.time && x.content === note.content)
        if (!hit) { ns = note.startLine; ne = note.endLine; return data }
        s = hit.startLine; e = hit.endLine
      }
      const newLines = entryToLines(note.time, nextContent)
      lines.splice(s, e - s + 1, ...newLines)
      ns = s; ne = s + newLines.length - 1
      return lines.join('\n')
    })
  })
  invalidateMemoriaCache(p)
  const c = nextContent
  return { ...note, content: c, kind: detectKind(c), tags: extractTags(c), startLine: ns, endLine: ne, hasImage: hasImageMark(c), ...taskFlags(c) }
}

/** 勾选 / 取消勾选某条闪念里的第 index 个任务（index 为正文行号） */
/**
 * HZ-16：把所有年记里的任务行镜像到「{folder}/待办.md」，让「代办到底有哪些」一眼看全。
 *
 * 刻意只做**镜像**：文件里用 ☐ / ☑ 而不是 `- [ ]`，避免用户以为它可勾选；
 * 手改会被下次同步覆盖（文件头已写明）。真正的写回入口仍是年记里的任务行 + 闪念视图的勾选框。
 */
export async function syncMemoriaTodoMirror(app: App, folder: string, notes: MemoriaNote[]): Promise<void> {
  const path = normalizePath(`${folder}/待办.md`)
  const open: string[] = []
  const done: string[] = []
  const sources: string[] = []

  for (const n of notes) {
    const tasks = parseTasks(n.content)
    if (tasks.length === 0) continue
    sources.push(`- [[${String(n.path || '').replace(/\.md$/, '')}]] · ${n.date}`)
    for (const t of tasks) {
      const text = String(t.text || '').trim()
      if (!text) continue
      ;(t.done ? done : open).push(`${t.done ? '☑' : '☐'} ${text}`)
    }
  }

  const now = memoriaNow()
  const body = [
    '# 待办汇总',
    '',
    '> 本文件由「闪念」视图自动生成，只是**镜像** —— 手改会在下次同步时被覆盖。',
    '> 勾选 / 新增请回到闪念视图：顶部「快速记录」里点「☑ 任务」直接插入任务行，勾选框在任务行左侧。',
    `> 最后同步：${now.date} ${now.time}`,
    '',
    `## 未完成（${open.length}）`,
    '',
    ...(open.length > 0 ? open : ['_（没有未完成的任务）_']),
    '',
    `## 已完成（${done.length}）`,
    '',
    ...(done.length > 0 ? done : ['_（还没有完成的任务）_']),
    '',
    '---',
    '',
    '### 任务来源',
    '',
    ...(sources.length > 0 ? Array.from(new Set(sources)) : ['_（暂无）_']),
    '',
  ].join('\n')

  try {
    const existing = app.vault.getAbstractFileByPath(path)
    if (existing instanceof TFile) {
      const cur = await app.vault.read(existing)
      if (cur === body) return
      // 2026-11-20 审计 H3：用户自己写的同名笔记不能被自动汇总整篇覆盖。
      // 只覆盖本插件生成的镜像（以标题 + 生成说明为标记）。
      const autoGenerated =
        cur.startsWith('# 待办汇总') && cur.includes('本文件由「闪念」视图自动生成')
      if (!autoGenerated) {
        new Notice(`「${path}」已存在且不是本插件生成的汇总，已跳过覆盖`, 6000)
        return
      }
      await app.vault.modify(existing, body)
      return
    }
    const dir = normalizePath(folder)
    if (!app.vault.getAbstractFileByPath(dir)) {
      await app.vault.createFolder(dir).catch(() => { /* 已存在/并发创建 */ })
    }
    await app.vault.create(path, body)
  } catch (e) {
    // 汇总文件写不出来不该影响闪念本身
    console.warn('[memoria] 同步待办镜像失败:', e)
  }
}

export async function setMemoriaTaskDone(
  app: App, folder: string, note: MemoriaNote, index: number, done: boolean
): Promise<MemoriaNote> {
  const lines = note.content.split('\n')
  if (index < 0 || index >= lines.length) return note
  if (!TASK_LINE_RE.test(lines[index])) return note
  lines[index] = lines[index].replace(/\[([ xX])\]/, done ? '[x]' : '[ ]')
  return patchMemoriaNoteContent(app, folder, note, lines.join('\n'))
}

/** 行级删除：只移除该条所占行；若当日段随之全空（无其它内容）则连日标题一并移除 */
async function deleteRawLines(app: App, folder: string, note: MemoriaNote): Promise<void> {
  const year = note.date.split('-')[0]
  const p = yearPath(folder, year)
  const af = app.vault.getAbstractFileByPath(p)
  if (!(af instanceof TFile)) return
  // 在 process 回调内基于最新内容重做删除与孤儿标题清理，避免并发覆盖
  await withFileWriteLock(af.path, async () => {
    await app.vault.process(af, (data: string) => {
      const lines = data.split('\n')
      let s = note.startLine, e = note.endLine
      const firstLine = `- ${note.time} ${note.content.split('\n')[0] ?? ''}`
      if (s < 0 || s >= lines.length || lines[s] !== firstLine) {
        const entries = parseEntries(lines)
        const hit = entries.find((x) => x.date === note.date && x.time === note.time && x.content === note.content)
        if (!hit) return data
        s = hit.startLine; e = hit.endLine
      }
      lines.splice(s, e - s + 1)
      if (s < lines.length && lines[s].trim() === '' && s > 0 && lines[s - 1].trim() === '') lines.splice(s, 1)
      let h = -1
      for (let i = Math.min(s, lines.length - 1); i >= 0; i--) {
        if (i < lines.length && isDayHeader(lines[i])) { h = i; break }
        if (i < lines.length && /^#\s/.test(lines[i])) break
      }
      if (h >= 0) {
        let end = lines.length
        for (let i = h + 1; i < lines.length; i++) {
          if (/^#{1,2}\s/.test(lines[i])) { end = i; break }
        }
        const hasContent = lines.slice(h + 1, end).some((l) => l.trim() !== '')
        if (!hasContent) {
          lines.splice(h, end - h)
          while (h < lines.length && h > 0 && lines[h]?.trim() === '' && lines[h - 1]?.trim() === '') lines.splice(h, 1)
        }
      }
      return lines.join('\n')
    })
  })
}

/** 编辑：内容/时间/日期均可改；先原位删除，再按新值插入（等价迁移） */
export async function updateMemoriaNote(app: App, folder: string, note: MemoriaNote, next: AppendInput): Promise<void> {
  await deleteRawLines(app, folder, note)
  await appendMemoriaNote(app, folder, next)
}

/** 删除：默认硬删除；若 softDelete 则先追加到 _trash.md 再移除 */
export async function deleteMemoriaNote(
  app: App, folder: string, note: MemoriaNote, softDelete: boolean
): Promise<void> {
  if (softDelete) {
    const trashP = memoriaTrashPath(folder)
    const stamp = nowParts()
    const lines = [
      `## 删除于 ${stamp.date} ${stamp.time}`,
      `- 来源：${note.path}`,
      `- 原时间：${note.date} ${note.time}`,
      `- 内容：`,
    ]
    note.content.split('\n').forEach((ln) => lines.push(`  ${ln}`))
    lines.push('')
    const af = app.vault.getAbstractFileByPath(trashP)
    if (af instanceof TFile) {
      await withFileWriteLock(af.path, async () => {
        await app.vault.process(af, (data: string) => data.replace(/\s*$/, '') + '\n' + lines.join('\n') + '\n')
      })
    } else {
      try { await app.vault.createFolder(normalizePath(folder)) } catch (_) {
        /* 已存在 */
        swallow('services/memoriaStore:silent', _)
      }
      await withFileWriteLock(trashP, async () => { await app.vault.create(trashP, lines.join('\n') + '\n') })
    }
  }
  await deleteRawLines(app, folder, note)
}

export interface ListFilter { tag?: string; search?: string; from?: string; to?: string; kind?: MemoriaKind; limit?: number }

// ---------- 解析缓存（按 mtime+size 命中，避免每次开关视图/写完都全量重解析） ----------
// 纯派生缓存：不落盘、不改物理文件，任何时刻丢掉都只是「多解析一次」。
const PARSE_CACHE = new Map<string, { mtime: number; size: number; notes: MemoriaNote[] }>()

/** 让某个年记文件（或全部）的缓存失效 */
export function invalidateMemoriaCache(path?: string): void {
  if (!path) { PARSE_CACHE.clear(); return }
  const key = normalizePath(path)
  for (const k of Array.from(PARSE_CACHE.keys())) {
    if (k.endsWith('::' + key) || k === key) PARSE_CACHE.delete(k)
  }
}

async function notesOfFile(app: App, f: TFile): Promise<MemoriaNote[]> {
  const key = f.path
  const mtime = f.stat?.mtime ?? 0
  const size = f.stat?.size ?? 0
  const hit = PARSE_CACHE.get(key)
  if (hit && hit.mtime === mtime && hit.size === size) return hit.notes.map((n) => ({ ...n }))
  const lines = (await app.vault.read(f)).split('\n')
  const notes = parseEntries(lines).map((e) => toNote(f.path, e))
  PARSE_CACHE.set(key, { mtime, size, notes })
  return notes.map((n) => ({ ...n }))
}

/** 列出全部闪念/短文（跨年份），按日期+时间倒序；支持标签/关键词/日期/类型过滤 */
export async function listMemoriaNotes(app: App, folder: string, filter: ListFilter = {}): Promise<MemoriaNote[]> {
  const files = app.vault.getMarkdownFiles().filter((f) => {
    const fp = normalizePath(f.path)
    return fp.startsWith(normalizePath(folder) + '/') && !fp.endsWith('/_trash.md') && /^\d{4}\.md$/.test(f.name)
  })
  const all: MemoriaNote[] = []
  for (const f of files) {
    for (const n of await notesOfFile(app, f)) {
      if (filter.kind && n.kind !== filter.kind) continue
      if (filter.tag && !n.tags.includes(filter.tag)) continue
      if (filter.search) {
        const q = filter.search.toLowerCase()
        if (!n.content.toLowerCase().includes(q) && !n.tags.some((t) => t.toLowerCase().includes(q))) continue
      }
      if (filter.from && n.date < filter.from) continue
      if (filter.to && n.date > filter.to) continue
      all.push(n)
    }
  }
  all.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.time < b.time ? 1 : a.time > b.time ? -1 : 0))
  return filter.limit ? all.slice(0, filter.limit) : all
}

/** 收集全部标签（去重） */
export async function listMemoriaTags(app: App, folder: string): Promise<string[]> {
  const notes = await listMemoriaNotes(app, folder)
  const set = new Set<string>()
  notes.forEach((n) => n.tags.forEach((t) => set.add(t)))
  return Array.from(set).sort()
}

export function memoriaNow(): { date: string; time: string } {
  return nowParts()
}
