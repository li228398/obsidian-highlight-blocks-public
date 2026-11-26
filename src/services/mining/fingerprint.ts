/**
 * 段落指纹（矿脉 D1 · 纯函数，无 IO）
 *
 * 用途：
 *  1) 增量扫描：文件 mtime 未变时直接复用旧指纹，不重新读正文；
 *  2) 去重：同一段话在库里多处出现（或被小幅改写）时，靠指纹认出"这是一段"；
 *  3) 定位校验：写回时用头 40 字 + 尾 20 字在锁内重读比对，防止按旧行号写错位置。
 *
 * 设计：**容忍中间插入/删除**——只取「归一化后的长度 + 头 40 字 + 尾 20 字」，
 * 中间改动不影响指纹一致（代价：极端情况下两头相同、中间不同的两段会误判为同段，
 * 由调用方用完整相似度二次确认）。
 */

/**
 * 归一化：去标点 → 去所有空白 → 统一小写。
 * 空白也一起去掉：段落里的换行/空格差异不该影响"这是同一段"的判断。
 */
export function normalizeParagraph(text: string): string {
  return text
    .replace(/[，。！？；：、,.!?;:…—～~"'“”‘’()（）[\]【】]/g, '')
    .replace(/[\s\u00A0]+/g, '')
    .trim()
    .toLowerCase()
}

/** FNV-1a 32 位哈希（转 base36，短且稳定） */
function hash32(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/**
 * 段落指纹。空文本返回空串（调用方应据此跳过）。
 * 形如 `长度|头哈希尾哈希`。
 */
export function paragraphFingerprint(text: string): string {
  const norm = normalizeParagraph(text)
  if (norm.length === 0) return ''
  const head = norm.slice(0, 40)
  const tail = norm.slice(-20)
  return `${norm.length}|${hash32(head)}${hash32(tail)}`
}

/** 候选段最小长度：短于此的段落信息量不足（标题行、列表碎片等） */
export const MIN_CANDIDATE_CHARS = 30

/**
 * 链接字符占比：`[[双链]]` / `[文字](url)` / `![[嵌入]]` 的字符数占全文比例。
 * 用来认出"这段其实只是一串链接"（收藏页、索引页最常见）。
 */
export function linkRatio(text: string): number {
  const links = text.match(/!?\[\[[^\]]+\]\]|\[[^\]]*\]\([^)]*\)/g) || []
  if (links.length === 0) return 0
  const linkChars = links.join('').replace(/[[\]()#|*!]/g, '').length
  const total = text.replace(/\s/g, '').length
  return total > 0 ? linkChars / total : 0
}

/**
 * 是否值得作为候选（内容质量过滤）。
 *
 * 实测（2026-10-17 用户库）会混进来的五类噪音，全部在这里拦掉：
 *  1. **链接串**：`- [[a/...]] - [[b/...]]` 这种整段只有双链的列表项（收藏页/索引页）；
 *  2. **分隔线与纯符号行**：`---` / `===` / `***`；
 *  3. **元数据脚注**：`*最后更新：… · 共 9 条收藏*` 这类其它插件生成的统计行；
 *  4. **过短段落**：不足 MIN_CANDIDATE_CHARS 个有效字符；
 *  5. **引导句**（2026-10-20 新增）：`原因有三：` / `具体如下：` 这类冒号收尾的短句，
 *     摘出来只有半句话，用户点「摘成高亮块」等于摘了个钩子。
 */
export function isProseWorthy(text: string): boolean {
  const t = text.trim()
  if (t.length === 0) return false
  const norm = normalizeParagraph(t)
  if (norm.length < MIN_CANDIDATE_CHARS) return false
  // 分隔线 / 纯符号行
  if (/^-{3,}$/.test(t) || /^[-=*_~\s]+$/.test(t)) return false
  // 元数据脚注（大纲收藏页、目录页等机器生成行）
  if (/最后更新|共\s*\d+\s*条|生成时间|^\*{1,2}\s*最后/.test(t)) return false
  // 链接堆砌：链接字符占比过半即视为"这只是个链接列表"
  if (linkRatio(t) > 0.5) return false
  // 引导句：冒号收尾且不长 —— 半句话，没有独立信息量
  if (/[：:]$/.test(t) && t.length < 120) return false
  return true
}

/** 是否值得作为候选（长度过滤；code/callout 由调用方在切段时排除） */
export function isCandidateWorthy(text: string): boolean {
  return isProseWorthy(text)
}
