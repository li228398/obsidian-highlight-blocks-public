/**
 * 按字符数（Unicode 码点）截断文本，供「展开 X 字」类 UI 复用。
 *
 * 用途：把各插件「展开全文」（一次性铺开整篇）统一改成
 * 「折叠态按字数截断预览 + 展开看完整」时，用同一套语义。
 *
 * 零依赖纯函数，三插件（高亮块 / 超级大纲 / 更好的仓库）各自放一份即可复用，
 * 无需共享仓库。用 Array.from 按码点切分，避免把代理对（emoji、部分生僻字）
 * 从中间切断导致渲染出半个字符。
 */
export const DEFAULT_EXPAND_CHARS = 500

export interface TruncatedText {
  /** 实际展示用的文本（截断时带省略号，未截断时等于原文） */
  shown: string
  /** 是否被截断（原文码点数 > max） */
  truncated: boolean
  /** 原文总字符数（按码点计） */
  total: number
}

export function truncateByChars(full: string, max: number = DEFAULT_EXPAND_CHARS): TruncatedText {
  if (!full) return { shown: "", truncated: false, total: 0 }
  const chars = Array.from(full)
  const total = chars.length
  if (total <= max) return { shown: full, truncated: false, total }
  return { shown: chars.slice(0, max).join("") + "…", truncated: true, total }
}
