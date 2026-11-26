/**
 * callout 锚点完整性审计（纯逻辑：零 Obsidian / 零 React 依赖，可直接单测）
 *
 * 高亮块的身份是源文档里那一行 `> ^hl-<id>`，写在 callout 内部最后一行。
 * 「这段 DOM 对应哪个块」的判定历史上踩了两次坑：
 *   · 古早：扫不到就回退到文档第一个锚点 → 永远选中第一个块；
 *   · 2026-10-22 修之前：向上多扫 15 行取「离起始行最近」→ 几乎总是选中上一个块
 *     （连续 callout 时，上一块的锚点只隔 2 行，而本块自己的锚点在 4~6 行之后）。
 *     更危险的是编辑写回会拿错 id 去定位 callout 范围，把内容写进**另一个块**的正文。
 *
 * 铁律（见 §59）：**只在本 callout 自己的源码连续 `>` 行区间内认锚点**，
 * 区间内没有就判定「无锚点」，绝不借用邻居的锚点。
 */

export interface CalloutAnchorIssue {
  /** 0 基行号 */
  line: number
  kind: 'no-anchor' | 'multi-anchor' | 'anchor-not-last' | 'duplicate-id'
  detail: string
}

export interface CalloutAnchorAudit {
  /** 识别到的 highlight callout 数量 */
  callouts: number
  /** 正文里 `^hl-` 锚点行数量 */
  anchors: number
  issues: CalloutAnchorIssue[]
}

/** callout 起始行：`> [!highlight...]`（支持任意嵌套 `> > [!highlight`） */
const RE_CALLOUT_START = /^\s*>\s*(?:>\s*)*\[!highlight/;
/** 严格锚点行：整行就是一个 ^hl- 锚点（容忍尾部残留标点） */
const RE_ANCHOR = /^\s*>\s*\^hl-([a-z0-9-]+)\W*$/;

/**
 * 审计单个文件的 callout 锚点完整性。
 *
 * 只做静态源码扫描，不碰 DOM、不写盘：
 *  · `no-anchor`：写了 `> [!highlight...]` callout，但块内没有 `^hl-` 锚点（对视图/缓存完全隐形）
 *  · `multi-anchor`：同一个 callout 内出现两个锚点（多为历史残留，解析必然二义）
 *  · ⚠️ 这里**不**检测「锚点不在末尾」：正文末尾的 #标签 行允许出现在锚点之前，
 *    这类布局是合法的，报出来会刷屏误警。
 */
export function auditCalloutAnchors(lines: string[]): CalloutAnchorAudit {
  const result: CalloutAnchorAudit = { callouts: 0, anchors: 0, issues: [] }
  if (!Array.isArray(lines) || lines.length === 0) return result

  let i = 0
  /** 已出现的锚点 id → 首次所在行号（1 基），用于重复 id 检测 */
  const idLines = new Map<string, number>()
  while (i < lines.length) {
    if (!RE_CALLOUT_START.test(lines[i] || '')) { i++; continue }
    result.callouts++
    const start = i
    let j = i
    while (j + 1 < lines.length && /^\s*>/.test(lines[j + 1] || '')) j++
    const end = j

    const anchorLines: number[] = []
    const ids: string[] = []
    for (let k = start; k <= end; k++) {
      const m = RE_ANCHOR.exec((lines[k] || '').trim())
      if (m) { anchorLines.push(k); ids.push(m[1]) }
    }
    result.anchors += anchorLines.length

    if (anchorLines.length === 0) {
      result.issues.push({
        line: start + 1,
        kind: 'no-anchor',
        detail: `第 ${start + 1} 行起的 highlight callout 缺少 ^hl- 锚点（对视图/缓存隐形）`,
      })
    } else if (anchorLines.length > 1) {
      result.issues.push({
        line: anchorLines[anchorLines.length - 1] + 1,
        kind: 'multi-anchor',
        detail: `第 ${start + 1} 行起的 callout 内有 ${anchorLines.length} 个锚点，解析二义`,
      })
    }

    // 重复 id：同一个锚点出现在多个 callout 里（多为复制粘贴残留）。
    // ⚠️ 只统计"整行就是锚点"的行 —— 引用链接 `[[笔记#^hl-xxx]]` 与正文里的"参见 ^hl-xxx"
    // 都不是整行锚点，天然被排除，不会误报。
    for (const id of ids) {
      const prev = idLines.get(id)
      if (prev === undefined) idLines.set(id, start + 1)
      else {
        result.issues.push({
          line: start + 1,
          kind: 'duplicate-id',
          detail: `锚点 ${id} 重复出现（第 ${prev} 行与第 ${start + 1} 行），解析必串块`,
        })
      }
    }

    i = end + 1
  }
  return result
}
