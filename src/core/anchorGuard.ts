/**
 * 高亮块 · 锚点归属校验（2026-11-20 第二轮 RH1 / RH2 / RH4）
 * ------------------------------------------------------------------
 * 背景（用户核心担心）：
 *   "文档和视图双向同步造成的错位或者幽灵块，例如污染文档或者视图内数据错误"
 *
 * 旧判据：只要文件里还能找到 `^hl-xxx` 这一行，就认为块还活着。
 * 但 `^hl-xxx` 只是 callout 的最后一行；用户完全可能删掉 callout 头
 * （`> [!highlight-a]`）却留下锚点行：
 *
 *   > [!highlight-a]
 *   > A
 *   > ^a
 *
 *   > ^b                      ← b 的 callout 头没了，锚点还在
 *
 * 此时 b 仍会留在视图里（幽灵块）；一旦编辑 b，向上回溯会找到 **a 的
 * callout 头**当范围起点，把 a 的正文整段替换掉 —— 这就是"污染文档"。
 *
 * 本模块把"存活"定义为 **有主锚点**：
 *   ① 锚点行本身是严格形式（`> ^id`）；
 *   ② 向上能找到同层级的 `[!highlight` 作为父 callout；
 *   ③ 父 callout 与锚点之间不存在**别的**严格锚点。
 * 三处共用：增量扫描判删（storage.ts）、幽灵块清理（main.tsx）、
 * 写回闸门（BlockService.ts）、范围定位（scanService.ts）。
 */

/** callout 起始行：支持任意嵌套层级 `> > [!highlight` 与无空格写法 `>[!highlight`。 */
export const HL_START = /^>\s*(?:>\s*)*\[!highlight/i

/**
 * 任意锚点行（支持嵌套深度、也支持历史无引用前缀的宽松格式）：
 * 仅用于"区间内是否夹带别的锚点"的统计，不用于判定块存活。
 */
const ANY_STRICT_ANCHOR = /^(?:>\s*)*\^[A-Za-z0-9_-]+\s*$/

/** 行首 `>` 的层数（引用深度）。非引用行返回 0。 */
export function calloutDepth(line: string): number {
	const m = /^(\s*>\s*)+/.exec(line || "")
	return m ? (m[0].match(/>/g) || []).length : 0
}

/** 某一 id 的严格锚点正则（整行只有引用前缀 + `^id`，支持嵌套 `> > ^id`）。 */
export function strictAnchorRe(id: string): RegExp {
	const safe = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
	return new RegExp(`^(?:>\\s*)+\\^${safe}\\s*$`)
}

export interface AnchorOwnership {
	/** 是否是"有主"的锚点（可以安全地认为块还在） */
	ok: boolean
	/** 归属的 callout 起始行；-1 = 未找到 */
	calloutStart: number
	/** 失败原因，便于日志与自检文案 */
	reason: "ok" | "out-of-range" | "not-anchor" | "no-callout" | "anchor-deeper-than-callout" | "foreign-anchor-between"
}

/**
 * 判断 `lines[anchorLine]` 处的 `^id` 是否归属于一个真实 callout。
 *
 * 深度规则：callout 头与锚点**同层**（markdown 里 callout 正文行都带同一个 `>`）。
 * 向上遇到更深的 `[!highlight`（嵌套子块）跳过；遇到更浅的说明锚点在 callout 之外。
 */
export function anchorOwnership(lines: string[], anchorLine: number, id: string): AnchorOwnership {
	if (anchorLine < 0 || anchorLine >= lines.length) return { ok: false, calloutStart: -1, reason: "out-of-range" }
	const anchorText = (lines[anchorLine] || "").trim()
	if (!strictAnchorRe(id).test(anchorText)) return { ok: false, calloutStart: -1, reason: "not-anchor" }

	const depth = calloutDepth(lines[anchorLine] || "")
	for (let i = anchorLine - 1; i >= 0; i--) {
		const text = (lines[i] || "").trim()
		if (!text) continue
		if (!HL_START.test(text)) continue

		const d = calloutDepth(lines[i] || "")
		if (d > depth) continue // 嵌套子块，不可能是父 callout
		if (d < depth) return { ok: false, calloutStart: -1, reason: "anchor-deeper-than-callout" }

		// 同层 callout：中间若还有**同层**的别的锚点，说明本锚点属于更上面的块（B-1 幽灵块）。
		// 嵌套子块的锚点（更深层）不算——它们本来就该出现在父 callout 区间里。
		for (let j = i + 1; j < anchorLine; j++) {
			const between = (lines[j] || "").trim()
			if (!ANY_STRICT_ANCHOR.test(between)) continue
			if (strictAnchorRe(id).test(between)) continue
			const d2 = calloutDepth(lines[j] || "")
			if (d2 !== 0 && d2 !== depth) continue
			return { ok: false, calloutStart: i, reason: "foreign-anchor-between" }
		}
		return { ok: true, calloutStart: i, reason: "ok" }
	}
	return { ok: false, calloutStart: -1, reason: "no-callout" }
}

/** 找到该 id 第一处"有主"锚点的行号；没有返回 -1。 */
export function findOwnedAnchor(lines: string[], id: string): number {
	const re = strictAnchorRe(id)
	for (let i = 0; i < lines.length; i++) {
		if (!re.test((lines[i] || "").trim())) continue
		if (anchorOwnership(lines, i, id).ok) return i
	}
	return -1
}

/** 块是否存活（有主锚点）。扫描判删 / 幽灵清理共用这一个口径。 */
export function hasOwnedAnchor(lines: string[], id: string): boolean {
	return findOwnedAnchor(lines, id) >= 0
}

/**
 * 区间内严格锚点数量（写回闸门用：正常应恰好 1 个）。
 * 传 depth 时只统计与该层同级的锚点，避免把嵌套子块误算成"夹带".
 */
export function countStrictAnchors(lines: string[], start: number, end: number, depth = -1): number {
	let n = 0
	const from = Math.max(0, start)
	const to = Math.min(lines.length - 1, end)
	for (let i = from; i <= to; i++) {
		const text = (lines[i] || "").trim()
		if (!ANY_STRICT_ANCHOR.test(text)) continue
		// 无引用前缀的历史锚点视为同层，避免把老格式误判成"夹带"
		if (depth >= 0) {
			const d = calloutDepth(lines[i] || "")
			if (d !== 0 && d !== depth) continue
		}
		n++
	}
	return n
}

/** 全文件内某 id 的严格锚点出现次数（重复 ID 检测用；正文行尾的宽松格式不计）。 */
export function countStrictAnchorsForId(lines: string[], id: string): number {
	const re = strictAnchorRe(id)
	let n = 0
	for (const line of lines) {
		if (re.test((line || "").trim())) n++
	}
	return n
}
