/**
 * 文本相似度·统一实现层（CJK 安全，全仓唯一内容相似度来源）。
 *
 * 采用「字符 n-gram（默认 3-gram）Jaccard」：中文无空格也能正确分词，
 * 与词级 Jaccard / 余弦（按空白分词，中文恒为 0）不同，能在中文下给出合理相似度。
 *
 * 复用方：
 *  - `HealthReportView/utils/twins.ts`（孪生检测，复用 normalizeText/charShingles/jaccardSets）
 *  - `ReferenceManagerView.tsx`（相关块 / 遗传相似度，调用 textSimilarity）
 *  - `HealthReportView/messageUtils.ts`（社区消息相似分组，调用 textSimilarity）
 *
 * 消除原报告 §〇.2「相似度 4 套口径」的双源分叉。
 */

/** 去除 markdown 记号 / 空白 / 标点，仅保留中英数字并转小写。 */
export function normalizeText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\s\r\n\t]+/g, '')
    .replace(/[#*_>`~\-=+[\]()（）【】「」《》、，。！？；：""''…·,.!?;:'"/\\|@$%^&]/g, '')
}

/** 字符 k-gram（shingle）集合；文本过短时退化为整串。 */
export function charShingles(norm: string, k = 3): Set<string> {
  const set = new Set<string>()
  if (norm.length < k) {
    if (norm.length > 0) set.add(norm)
    return set
  }
  for (let i = 0; i + k <= norm.length; i++) set.add(norm.slice(i, i + k))
  return set
}

/** 两集合 Jaccard 相似度，0~1；任一侧为空则为 0。 */
export function jaccardSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let inter = 0
  for (const s of small) if (large.has(s)) inter++
  const union = a.size + b.size - inter
  return union === 0 ? 0 : inter / union
}

/** 两文本字符 n-gram Jaccard 相似度，0~1。任一侧无有效 n-gram 时为 0。 */
export function textSimilarity(text1: string, text2: string, k = 3): number {
  return jaccardSets(charShingles(normalizeText(text1), k), charShingles(normalizeText(text2), k))
}
