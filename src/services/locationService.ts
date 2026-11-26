/* eslint-disable */
// locationService.ts —— 定位链服务层（从 main.tsx 下沉，阶段3）
// 职责：纯定位/编辑器反查/锚点解析。不依赖任何 views/components，单向依赖 obsidian API + diagnosticService。
// 行为与原 main.tsx 私有方法逐字一致：所有调用方（main.tsx 薄转发壳）外部语义零变化。
import { App, Editor, MarkdownView, TFile, WorkspaceLeaf } from 'obsidian'
import { recordDiagnostic } from './diagnosticService'
import { HL_START, calloutDepth } from '../core/anchorGuard'

export interface PosDiagState {
  total: number
  mismatch: number
  mcNull: number
  mcNoBlocks: number
  mcMiss: number
  textFallback: number
  fail: number
}

export interface LocatorDiag {
  posDiag: PosDiagState
  pushError(file: string, line: number | null, text: string): void
}

/**
 * 遍历所有 leaf，返回其 view 容器 DOM 包含该 calloutEl 的文件。
 * 已知局限：跨文件 embed 嵌入时会匹配到宿主文件而非被嵌入源（低频，与旧行为同级）。
 */
export function resolveFileFromCalloutEl(app: App, calloutEl: HTMLElement): TFile | null {
  let matched: TFile | null = null
  try {
    app.workspace.iterateAllLeaves((leaf: WorkspaceLeaf) => {
      if (matched) return
      const view = leaf.view as any
      const vFile = view && view.file
      const containerEl = view && view.containerEl
      if (vFile instanceof TFile && containerEl instanceof HTMLElement && containerEl.contains(calloutEl)) {
        matched = vFile
      }
    })
  } catch (e) { console.warn('[locationService] 反查失败，退回 getActiveFile', e) }
  return matched
}

/**
 * 按文件路径找到对应的 Markdown 编辑器（兼容分屏：遍历所有 leaf，而非仅取活动编辑器），
 * 用于从实时源码反查 ^hl- 锚点。
 */
export function getEditorForPath(app: App, filePath: string): Editor | null {
  let result: Editor | null = null
  try {
    app.workspace.iterateAllLeaves((leaf: WorkspaceLeaf) => {
      if (result) return
      const view = leaf.view as any
      if (view && typeof view.getViewType === 'function' && view.getViewType() === 'markdown' && view.file && (view.file as TFile).path === filePath) {
        result = (view as MarkdownView).editor || null
      }
    })
  } catch (e) { console.warn('[locationService] 忽略异常', e) }
  return result
}

/**
 * 取「真正包含该 callout DOM 节点」的编辑器。仅按文件路径取（getEditorForPath）可能命中别的窗格
 * 的编辑器，导致 posAtDOM 返回错误行→误取首个锚点，故优先用 callout 反查的编辑器。
 */
export function getEditorForCallout(app: App, callout: HTMLElement): Editor | null {
  let result: Editor | null = null
  try {
    app.workspace.iterateAllLeaves((leaf: WorkspaceLeaf) => {
      if (result) return
      const view = leaf.view as any
      if (view && typeof view.getViewType === 'function' && view.getViewType() === 'markdown'
        && view.editor && view.editor.cm && view.editor.cm.contentDOM
        && view.editor.cm.contentDOM.contains(callout)) {
        result = (view as MarkdownView).editor || null
      }
    })
  } catch (e) { console.warn('[locationService] 忽略异常', e) }
  return result
}

/**
 * 根据源文件 callout 所在行，从 metadataCache.blocks 反查归属的 hl- 块 id。
 * 仅取覆盖 calloutLine 的锚点中跨度最小的（嵌套块取最内锚点）。
 */
export function resolveAnchorId(app: App, filePath: string, calloutLine: number | null): string | null {
  try {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) return null
    const cache = app.metadataCache.getFileCache(file)
    const blocks = (cache && (cache as any).blocks) as Record<string, any> | undefined
    if (!blocks) return null
    let best: { id: string; span: number } | null = null
    for (const id of Object.keys(blocks)) {
      const info = blocks[id]
      const start = info && info.position && info.position.start && info.position.start.line
      const end = info && info.position && info.position.end && info.position.end.line
      if (typeof start === 'number' && typeof end === 'number') {
        if (calloutLine !== null && calloutLine >= start && calloutLine <= end) {
          const span = end - start
          if (!best || span < best.span) {
            best = { id: id.startsWith('hl-') ? id : `hl-${id}`, span }
          }
        }
      }
    }
    return best ? best.id : null
  } catch (_) {
    return null
  }
}

/**
 * postprocessor 专用：纯锚点反查该 callout 归属的 blockId，完全不依赖 this.blocks 内存索引。
 * 锚点即真相——只要源文件里该 callout（起始行 calloutStartLine 之后）存在 ^hl- 块锚点，
 * 就返回其 id。解决 Live Preview 下 ^hl- 常驻 gutter、.callout-content 文本不含锚点、
 * 而块又可能尚未进入内存索引时，dataset.blockId 永远为空、导致编辑/定位/删除全失败的问题。
 * 取起始行之后最近的 hl- 锚点（普通非嵌套块 100% 准确；嵌套块取最内锚点，边角场景可用）。
 */
export function resolveAnchorIdForPostprocessor(app: App, filePath: string, calloutStartLine: number): string | null {
  try {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) return null
    const cache = app.metadataCache.getFileCache(file)
    const blocks = (cache && (cache as any).blocks) as Record<string, any> | undefined
    if (!blocks) return null
    let best: { id: string; dist: number } | null = null
    for (const id of Object.keys(blocks)) {
      // metadataCache 的 blocks key 即锚点名，形如 hl-xxxx；只接受 hl- 块锚点
      if (!/^hl-[a-z0-9\-]+$/.test(id)) continue
      const info = blocks[id]
      const start = info && info.position && info.position.start && info.position.start.line
      if (typeof start !== 'number') continue
      // 锚点必须在 callout 起始行之后（含），即归属于本 callout；取最近的一个
      if (start >= calloutStartLine) {
        const dist = start - calloutStartLine
        if (!best || dist < best.dist) best = { id, dist }
      }
    }
    return best ? best.id : null
  } catch (_) {
    return null
  }
}

/**
 * 从 callout DOM 可靠解析其归属的 hl- 块 id（源文件=真相）。
 * Live Preview：用 CM6 posAtDOM 取 callout 源起始行，向下扫描本 callout 范围内首个严格 ^hl- 锚点行。
 * Reading 模式：Live Preview 下 Obsidian 隐藏 `> ^hl-` 锚点行、textContent 不含本块锚点，故必须走编辑器扫描；
 *   而 Reading 模式锚点保留在 textContent，直接用末尾 ^hl- 兜底（严格正则排除正文 [[#^...]] 引用）。
 * 绝不依赖 Obsidian 渲染的 [data-block-id]（会被正文块引用污染 → 点红的弹黄的）。
 */
/**
 * 在「本 callout 的源码连续 `>` 行区间」内找块锚点，返回 0 基行号（找不到 -1）。
 *
 * 抽成纯函数是为了可单测 —— 这里曾经出过严重定位 bug：
 * 旧实现向上多扫 15 行、按「离起始行最近」挑，结果**总是命中上一个块**（上一个块的锚点只隔 2 行），
 * 点击 A 块弹出 B 块，编辑还会把内容写进 B 块。
 *
 * 规则：从起始行往下读，遇到第一个不以 `>` 开头的行即视为 callout 结束；
 * 区间内取**最后一个**严格锚点行（本块锚点永远在末尾）。
 */
export function findCalloutAnchorLine(
  getLine: (i: number) => string,
  startIdx: number,
  lineCount: number
): number {
  let best = -1
  const startRaw = getLine(Math.max(0, startIdx)) ?? ''
  const baseDepth = calloutDepth(startRaw)
  for (let i = Math.max(0, startIdx); i < lineCount; i++) {
    const raw = getLine(i) ?? ''
    if (i > startIdx) {
      const d = calloutDepth(raw)
      if (d === 0) break
      if (d < baseDepth) break
      // 同层出现另一个 callout：本块已结束。两个 callout 紧邻且中间没有空行时，
      // 不能继续往下把下一块的锚点当成自己的（旧 bug：点 A 操作 B）。
      if (d === baseDepth && HL_START.test(raw.trim())) break
    }
    if (/^\s*>\s*\^hl-[a-z0-9\-]+\W*$/.test(raw)) best = i
  }
  return best
}

export function resolveCalloutBlockId(
  app: App,
  callout: HTMLElement,
  context: any,
  diag?: LocatorDiag
): { id: string | null; calloutLine: number | null } {
  const fp = (context && context.sourcePath)
    || resolveFileFromCalloutEl(app, callout)?.path
    || app.workspace.getActiveFile()?.path
    || null
  // 关键：必须用「真正包含该 callout 节点的编辑器」。仅按路径取可能命中别的窗格的编辑器，
  // 导致 posAtDOM 在错误编辑器上返回文档起始行→误取首个锚点（所有 callout 都解析成第一个块）。
  // 优先从 callout 反查真实编辑器；fallback 按路径取时，必须再校验它确实包含该 callout 节点，
  // 否则（如 Reading 模式 / 别的窗格）posAtDOM 会返回错误行→误命中别的锚点（"定位到错误位置"）。
  let ed = getEditorForCallout(app, callout)
  if (!ed && fp) {
    const fpEd = getEditorForPath(app, fp)
    if (fpEd && (fpEd as any).cm && (fpEd as any).cm.contentDOM && (fpEd as any).cm.contentDOM.contains(callout)) {
      ed = fpEd
    }
  }
  if (ed) {
    let calloutLine: number | null = null
    try {
      const cm = (ed as any).cm
      if (cm && typeof cm.posAtDOM === 'function' && cm.contentDOM && cm.contentDOM.contains(callout)) {
        // posAtDOM 取 callout 位置（块控件 from = "> [!highlight]" 行）：向下扫首个严格 ^hl- 锚点行。
        const pos = cm.posAtDOM(callout, 0)
        calloutLine = cm.state.doc.lineAt(pos).number
      }
    } catch (_) { calloutLine = null }
    if (calloutLine !== null && calloutLine >= 0) {
      // 【定位血案修复 2026-10-22】按**源码**取本 callout 的连续 `>` 行区间，在区间内找锚点。
      //
      // 旧实现往**上**多扫 15 行，再按「离 callout 起始行最近」挑：上一个 callout 的锚点通常只隔
      // 2 行（上一块锚点 + 1 空行），而本块自己的锚点在 4~6 行之后 → **几乎总命中上一个块**。
      // 表现：点 A 块弹出 B 块；更危险的是编辑按错 id 定位 callout 范围，会写进别的块正文。
      //
      // 也不能只依赖 posAtDOM 的 endLine：callout 折叠时渲染范围可能只覆盖标题行，
      // 于是区间里找不到锚点 → 又会退化成"借用邻居"。改为从起始行**逐行向下读源码**，
      // 直到出现不以 `>` 开头的行（callout 结束），区间长度与是否折叠无关。
      // doc.line().number 是 1 基，getLine 是 0 基
      const bestLine = findCalloutAnchorLine(i => ed.getLine(i), Math.max(0, calloutLine - 1), ed.lineCount())
      if (bestLine >= 0) {
        const m = ed.getLine(bestLine).match(/^\s*>?\s*\^hl-([a-z0-9\-]+)\W*$/)
        if (m) {
          const resolvedId = 'hl-' + m[1]
          // [DIAG-P0] 评估 metadataCache.blocks 替代 posAtDOM（生产 drop:console，走 recordDiagnostic）
          try {
            const diagFile = resolveFileFromCalloutEl(app, callout)
              || (context && context.sourcePath ? app.vault.getAbstractFileByPath(context.sourcePath) : null)
            if (diagFile instanceof TFile && diag) {
              diag.posDiag.total++
              const fc = app.metadataCache.getFileCache(diagFile)
              if (!fc) {
                diag.posDiag.mcNull++
                recordDiagnostic('warn', `[DIAG-P0] getFileCache 返回 null（缓存未就绪）id=${resolvedId} file=${diagFile.path}`)
              } else {
                const blocks = (fc as any).blocks
                if (!blocks) {
                  diag.posDiag.mcNoBlocks++
                  recordDiagnostic('warn', `[DIAG-P0] file cache 无 blocks（该文件未注册任何块锚点？）id=${resolvedId} file=${diagFile.path}`)
                } else {
                  // [FIX] metadataCache.blocks 的 key 通常含 '^'（'^hl-xxx'），而 resolvedId 为 'hl-xxx' 不含 '^'
                  const mcEntry = blocks[resolvedId] || blocks['^' + resolvedId]
                  if (mcEntry) {
                    const delta = mcEntry.start.line - bestLine
                    if (delta !== 0) {
                      diag.posDiag.mismatch++
                      recordDiagnostic('warn', `[DIAG-P0] 锚点行不一致 posAtDOM=${bestLine} metadataCache=${mcEntry.start.line} delta=${delta} id=${resolvedId} file=${diagFile.path}`)
                    }
                  } else {
                    diag.posDiag.mcMiss++
                    const keys = Object.keys(blocks)
                    recordDiagnostic('warn', `[DIAG-P0] 解析id=${resolvedId} 不在 metadataCache.blocks（共${keys.length}个锚点，样例:${keys.slice(0, 8).join(',')}）file=${diagFile.path}`)
                  }
                }
              }
            }
          } catch (e) { console.warn('[locationService] 操作失败', e) }
          return { id: resolvedId, calloutLine }
        }
      }
    }
  }
  // Reading 模式 / 编辑器扫描落空：textContent 末尾 ^hl- 兜底（排除 [[#^ 引用）。
  // 锚点行在 callout 末尾，取末尾 400 字符最后一个 ^hl-（其前为空白/行首/>，被 [[#^ 引用因前缀 # 排除）。
  const t = callout.textContent || ''
  const tail = t.slice(-400)
  const all = tail.match(/(?:^|[>\s])\^hl-([a-z0-9\-]+)/g) || []
  const last = all.length ? all[all.length - 1].match(/\^hl-([a-z0-9\-]+)/) : null
  if (last) {
    // [DIAG-P0] posAtDOM 完全失败，落到 textContent 400字符兜底 —— 方案担心的脆弱路径
    try {
      const diagFile = resolveFileFromCalloutEl(app, callout)
        || (context && context.sourcePath ? app.vault.getAbstractFileByPath(context.sourcePath) : null)
      if (diagFile instanceof TFile && diag) {
        diag.posDiag.textFallback++
        recordDiagnostic('warn', `[DIAG-P0] posAtDOM估算失败，改用textContent(末尾400字符)兜底 id=hl-${last[1]} file=${diagFile.path}`)
      }
    } catch (e) { console.warn('[locationService] 操作失败', e) }
  }
  if (!last) {
    // [FIX-DIAG] posAtDOM 窗口 + textContent 均无线索：解析失败（大库"id缺失"根因）
    try {
      const diagFile = resolveFileFromCalloutEl(app, callout)
        || (context && context.sourcePath ? app.vault.getAbstractFileByPath(context.sourcePath) : null)
      if (diagFile instanceof TFile && diag) {
        diag.posDiag.fail++
        // [ERR-BLOCK] 记录无法解析的 callout，供面板查看/定位
        let diagLine: number | null = null
        try {
          if (ed && (ed as any).cm && typeof (ed as any).cm.posAtDOM === 'function' && (ed as any).cm.contentDOM?.contains(callout)) {
            const cmx = (ed as any).cm
            diagLine = cmx.state.doc.lineAt(cmx.posAtDOM(callout, 0)).number
          }
        } catch (e) { console.warn('[locationService] 操作失败', e) }
        const snippet = (callout.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80)
        diag.pushError(diagFile.path, diagLine, snippet)
        recordDiagnostic('warn', `[DIAG-P0] 解析失败：posAtDOM窗口与textContent均无锚点 id=null file=${diagFile.path} line=${diagLine} calloutTextLen=${(callout.textContent || '').length}`)
      }
    } catch (e) { console.warn('[locationService] 操作失败', e) }
  }
  return { id: last ? 'hl-' + last[1] : null, calloutLine: null }
}

/**
 * 当 postprocessor 未能从 DOM 取到 blockId（Live Preview 下 ^hl- 锚点常驻 gutter，
 * dataset.blockId 为空）的最末兜底：读源文件反查 callout 归属的 blockId。
 * 针对 callout 内 `> ^hl-xxx` 锚点 metadataCache 不收录、Reading 模式下编辑器不可用、
 * 导致 dataset.blockId 永远为空、创建时间不显示、编辑报"块数据丢失"的问题。
 * 与"锚点=真相"一致：直接读源文件（cachedRead 走 Obsidian 内存缓存，对任意规模 vault 成立且快），
 * 从 callout 起始行向下 range 行内找首个 `^hl-` 锚点。不依赖 this.blocks / metadataCache。
 */
export async function resolveAnchorIdByReadingFile(app: App, filePath: string, calloutLine: number | null, range = 80): Promise<string | null> {
  try {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) return null
    const content = await app.vault.cachedRead(file)
    const lines = content.split('\n')
    const start = calloutLine !== null && calloutLine >= 0 ? calloutLine : 0
    const end = Math.min(lines.length, start + range)
    for (let i = start; i < end; i++) {
      const m = lines[i].match(/^\s*>?\s*\^hl-([a-z0-9\-]+)\W*$/)
      if (m) return 'hl-' + m[1]
    }
    return null
  } catch (_) {
    return null
  }
}
