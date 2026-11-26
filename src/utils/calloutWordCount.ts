/**
 * 高亮块卡片（callout）元信息里的字数口径。
 *
 * 为什么单独成文件：同一段逻辑此前在 `main.tsx` 与 `components/MarkdownProcessors.ts`
 * 各复制了一份（逐字相同）。改一处漏一处，就会出现「同一张卡在不同渲染路径下字数不同」。
 *
 * 2026-11-16 统一口径：**计数**交给三插件共享件 `utils/wordCountCore`（`countTextWords`），
 * 本文件只负责**预处理**——剥掉 callout 元信息（锚点行 `^hl-xxx` / `#标签` / `[元数据::]`），
 * 这些不算正文。它与 `utils/helpers.ts` 的 `countCharacters` 差别只在预处理：
 * 后者剥的是 markdown 语法（`>` / `#` / `**` / 链接 / URL / 注释），对同一段文本结果可能不同，
 * 但对「纯正文」两者完全一致。
 *
 * 三插件字数共享件（`word-count-core.ts`）是通用口径；本文件是**高亮块专用**，
 * 不放进共享件——另两个插件没有 callout 元信息这个概念。
 */
import { countTextWords } from './wordCountCore'

/**
 * 去掉 callout 里的元信息，只留正文，供字数统计使用。
 *
 * 三条规则分别对应：块锚点行、行内 #标签、`[元数据::值]` 内联字段。
 */
export function stripCalloutMeta(raw: string): string {
    return raw
        .replace(/\^hl-[a-z0-9\-]+\W*$/gm, '')
        .replace(/#[\w\u4e00-\u9fa5/]+/g, '')
        .replace(/\[[a-z]+::[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
}

/**
 * 统计一张卡片的字数：CJK 字符 + 英文词 + 数字串（计数规则见 `utils/wordCountCore`）。
 */
export function countCalloutWords(raw: string): number {
    if (!raw) return 0
    return countTextWords(stripCalloutMeta(raw))
}
