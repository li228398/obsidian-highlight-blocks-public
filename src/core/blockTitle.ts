/**
 * 高亮块「标题 / 正文首行」去重（纯逻辑：零 Obsidian、零 React 依赖，可直接单测）
 *
 * 背景：高亮块的 title 常由正文首行自动派生（或用户把正文首行当标题填写），
 * 卡片同时渲染「标题区」与「正文区」时，同一句话会出现两次。
 *
 * 作用域：**仅渲染层**。禁止把结果回写 block.content——那会真的从数据里删掉一行。
 * 字数统计、复制、编辑等一律继续用原始 block.content。
 */

/** 归一单行文本：去引用符 / ATX 标题符 / 整行强调符，再 trim */
export function normalizeTitleLine(raw: unknown): string {
  if (raw == null) return ''
  return String(raw)
    .replace(/^[\s>]+/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^__(.+)__$/, '$1')
    .trim()
}

export interface TitleDedupeResult {
  /** 去重后的正文；未命中重复时原样返回 */
  content: string
  /** 是否发生了去重 */
  deduped: boolean
}

const NOT_DUPED = (raw: string): TitleDedupeResult => ({ content: raw, deduped: false })

/**
 * 当「正文第一个非空行」与标题完全相同时，把该行从正文中剥除，让标题只出现一次。
 *
 * 只认整行相等，不认前缀包含——否则标题「1」会把正文「123…」误当成重复而吃掉数字。
 */
export function dedupeTitleFromContent(title: unknown, content: unknown): TitleDedupeResult {
  const t = normalizeTitleLine(title)
  const raw = content == null ? '' : String(content)
  if (!t) return NOT_DUPED(raw)

  const lines = raw.split(/\r?\n/)
  let i = 0
  while (i < lines.length && lines[i].trim() === '') i++
  if (i >= lines.length) return NOT_DUPED(raw)
  if (normalizeTitleLine(lines[i]) !== t) return NOT_DUPED(raw)

  // 剥掉该行及其后紧跟的空行，避免正文开头留白
  const rest = lines.slice(i + 1)
  while (rest.length > 0 && rest[0].trim() === '') rest.shift()
  const next = rest.join('\n')
  // 剥离后正文为空 → 保留原文（宁可重复显示，也不能让卡片正文变空）
  if (!next.trim()) return NOT_DUPED(raw)
  return { content: next, deduped: true }
}

export interface CardTextParts {
  /** 卡片标题区要显示的文字（可能来自 title，也可能来自正文首行） */
  title: string
  /** 卡片正文区要显示的文字（已去掉重复标题行与末尾纯标签行） */
  body: string
  /** 标题是否来自正文首行（用于区分"用户填的标题"与"首行兜底"） */
  titleFromContent: boolean
}

/**
 * 首行 → 「标题 + 剩余」的切分（HZ-23 · Q3-B 的核心）。
 *
 * 用户在 2026-10-28 拍板：**用正文首行当标题**，不再新增独立的标题字段
 * （独立字段历史上加过但总出问题）。要做到「每块都有名称」，就不能像旧规则那样
 * 「首行超过 24 字就放弃当标题」，而是**把首行切开**：
 *  - 短首行（≤ maxLen）→ 整行进标题，正文从下一行起；
 *  - 长首行 → 取到最近的句读（。！？；，、）为止作标题（最多 maxLen + 6 字），
 *    后半句留在正文。这样既保证有名称，又不会让一句话在卡片里出现两遍。
 *
 * 纯函数：不回写任何数据。
 */
export function splitFirstLineAsTitle(firstLine: string, maxLen = 24): { title: string; rest: string } {
  const line = normalizeTitleLine(firstLine)
  if (!line) return { title: '', rest: '' }
  if (line.length <= maxLen) return { title: line, rest: '' }

  const window = line.slice(0, maxLen + 6)
  const punct = window.search(/[。！？!?；;，,、]/)
  const cut = punct >= 6 ? punct : maxLen
  const title = line.slice(0, cut).trim() || line.slice(0, maxLen)
  const rest = line.slice(cut).replace(/^[。！？!?；;，,、\s]+/, '').trim()
  // 无句读可依时是「硬截」——末字多半断在词中间，加省略号告诉用户后面还有话；
  // 按句读截断的不加（句读本身就是自然收尾，再加省略号反而显得没说完）。
  return { title: punct >= 6 ? title : `${title}…`, rest }
}

/**
 * 从正文首行兜底出标题（纯函数）。
 *
 * 规则（与 `splitCardTitleAndBody` 完全一致，抽出来供扫描合并层复用）：
 *  - 取第一个非空行；
 *  - 不是「纯标签行」（整行只有 #tag）；
 *  - 超长则按 `splitFirstLineAsTitle` 截到句读为止 —— **不再返回空**。
 *
 * 为什么扫描层也要用它（2026-10-22）：标题只存插件数据、markdown 里没有，
 * 若合并层不兜底，`block.title` 永远是空 —— 于是「只看无标题」筛子恒真、
 * 按标题搜索恒不中、`noTitleCount` 统计恒等于全量、镜像快照 `title` 全空、
 * ResidentCard 永远提示「设置标题」。兜底下沉一层，这五处同时恢复。
 *
 * 2026-10-28 变化：旧版对「首行 > maxLen」返回空字符串，导致长段落块永远没有名称
 * （小镇里就是一堆「未命名居民」）。现在改为截断兜底，做到块块有名。
 */
export function deriveFallbackTitle(content: unknown, maxLen = 24): string {
  const raw = content == null ? '' : String(content)
  const arr = raw.split(/\r?\n/)
  const idx = arr.findIndex(l => l.trim().length > 0)
  if (idx < 0) return ''
  const first = normalizeTitleLine(arr[idx])
  if (!first) return ''
  if (/^(#[^\s#]+\s*)+$/.test(first)) return ''
  return splitFirstLineAsTitle(first, maxLen).title
}

/**
 * 「用户是否真的给这块设了标题」的唯一判断入口。
 *
 * 为什么不能直接 `!!block.title`：扫描合并层会为首行兜底出一个 title，
 * 于是 title 几乎恒非空 —— 直接判断会让「只看无标题」筛选恒空、noTitleCount 恒为 0、
 * 健康报告的「建议设置标题」永不出现。所有治理 / 筛选类判断都必须走这里。
 *
 * 判定优先级：
 *  1. titleAuto 明确为 true / false → 直接采信（扫描层写入，随块缓存往返）；
 *  2. titleAuto 缺失（老缓存、外部构造的块）→ 退化为「标题是否等于正文首行兜底值」推断。
 */
export function hasUserTitle(block: { title?: string; content?: string; titleAuto?: boolean } | null | undefined): boolean {
  if (!block) return false
  const t = block.title == null ? '' : String(block.title).trim()
  if (!t) return false
  if (block.titleAuto === true) return false
  if (block.titleAuto === false) return true
  return t !== deriveFallbackTitle(block.content)
}

/**
 * 卡片渲染前的「标题 / 正文」拆分（**仅渲染层**，不回写数据、不改笔记原文）。
 *
 * 规则：
 *  1. 先剥掉正文末尾「整行只有标签、且标签都属于本块」的行 —— 那是写盘侧补的 #标签 行，
 *     和下方可点的标签胶囊是同一份信息，两边都渲染就等于标签显示两次。
 *  2. `title` 有值 → 用它当标题，并从正文里去掉同名的首行（复用 dedupeTitleFromContent）。
 *  3. `title` 为空 → **正文首行当标题**（长度 ≤ maxTitleLen 且不是纯标签行），
 *     同时把该行从正文里去掉。真实库里 333/333 块 title 为空、用户习惯首行写概括，
 *     旧卡片只认 block.title → 标题层根本不存在，首行只能以正文字号显示。
 *  4. 首行过长（> maxTitleLen，通常是一整句正文）→ 不提升，避免把正文句子变成标题。
 */
export function splitCardTitleAndBody(
  block: { title?: string; content?: string; tags?: string[] } | null | undefined,
  opts: { maxTitleLen?: number } = {},
): CardTextParts {
  const maxTitleLen = opts.maxTitleLen ?? 24
  const rawContent = block?.content == null ? '' : String(block.content)
  const rawTitle = normalizeTitleLine(block?.title)

  // —— 1. 首尾的「纯标签行」（写盘侧补的元数据行，标签仍由下方胶囊展示） ——
  const tagSet = new Set((block?.tags || []).map(t => String(t).replace(/^#/, '')))
  const isMetaTagLine = (line: string): boolean => {
    const s = line.trim()
    if (!s) return false
    const tags = s.match(/#[^\s#]+/g) || []
    if (tags.length === 0) return false
    const rest = s.replace(/#[^\s#]+/g, '').replace(/[\s,，、;；]/g, '')
    return rest === '' && tags.every(t => tagSet.has(t.slice(1)))
  }
  const lines = rawContent.split(/\r?\n/)
  // 末尾：连空行一起吃掉
  while (lines.length > 0) {
    if (lines[lines.length - 1].trim() === '') { lines.pop(); continue }
    if (isMetaTagLine(lines[lines.length - 1])) { lines.pop(); continue }
    break
  }
  const content = lines.join('\n')

  // —— 2. 有标题 ——
  if (rawTitle) {
    return { title: rawTitle, body: dedupeTitleFromContent(rawTitle, content).content, titleFromContent: false }
  }

  // —— 3. 首行兜底（规则与 deriveFallbackTitle 一致） ——
  const arr = content.split('\n')
  const idx = arr.findIndex(l => l.trim().length > 0)
  if (idx < 0) return { title: '', body: content, titleFromContent: false }
  const first = normalizeTitleLine(arr[idx])
  const onlyTags = /^(#[^\s#]+\s*)+$/.test(first)
  if (onlyTags) return { title: '', body: content, titleFromContent: false }

  // 长首行不再放弃：切到句读为止当标题，剩下的半句留在正文（避免标题与正文重复）
  const { title, rest } = splitFirstLineAsTitle(first, maxTitleLen)
  if (!title) return { title: '', body: content, titleFromContent: false }

  const tail = arr.slice(idx + 1).join('\n').replace(/^\s*\n/, '')
  const body = rest ? (tail ? `${rest}\n${tail}` : rest) : tail
  return { title, body, titleFromContent: true }
}
