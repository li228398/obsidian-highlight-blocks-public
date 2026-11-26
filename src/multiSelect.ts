import {
  MarkdownView, Notice, TFile, EditorPosition
} from 'obsidian'
import { AddBlockModal } from './components/AddBlockModal'
import type HighlightBlocksPlugin from './main'

/**
 * 跨段落「标记起点 → 完成选择」创建高亮块。
 *
 * 痛点：移动端手指滑动跨段落选文本极难（选择柄乱跳）。改用「打点」两步引导：
 *   1) 标记起点：记录当前光标 anchor + 当前文件，并在编辑器内渲染可见的「📍起点」标记
 *   2) 用户把光标移到目标末端（点击/拖动选择柄，滚动不改变光标）
 *   3) 完成选择：组合 anchor 与终点 cursor 成选区，复用 AddBlockModal 读 getSelection() 生成跨段落 callout
 *
 * 状态存模块级（非 main.tsx，符合「避免动 main.tsx」铁律），插件生命周期内常驻。
 *
 * 起点标记渲染：obsidian 不导出 StateField/StateEffect/Decoration/WidgetType 等 CM6 内部类，
 * 故不用编辑器装饰，而用 EditorView.coordsAtPos()（运行时方法）+ DOM 覆盖层实现可见标记，
 * 完全不依赖任何未导出的 CM6 API。
 */

let markStartPos: EditorPosition | null = null
let markFile: TFile | null = null
let markerEl: HTMLElement | null = null

function getCMView(plugin: HighlightBlocksPlugin): any | null {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView)
  if (!view || !view.editor) return null
  return (view.editor as any).cm as any
}

/** 在编辑器内当前起点位置渲染「📍起点」覆盖标记（DOM 覆盖层，随滚动移动） */
function showStartMarker(plugin: HighlightBlocksPlugin) {
  removeStartMarker()
  const cm = getCMView(plugin)
  if (!cm || !markStartPos) return
  const maxLine = cm.state.doc.lines
  const lineNo = Math.min(markStartPos.line + 1, maxLine)
  const line = cm.state.doc.line(lineNo)
  const pos = line.from + Math.min(markStartPos.ch, line.length)
  const coords = cm.coordsAtPos(pos)
  if (!coords) return
  const scroller = cm.scrollDOM as HTMLElement
  const rect = scroller.getBoundingClientRect()
  const el = document.createElement('div')
  el.className = 'hb-mark-start-overlay'
  el.textContent = '📍起点'
  el.style.position = 'absolute'
  el.style.left = (coords.left - rect.left + scroller.scrollLeft) + 'px'
  el.style.top = (coords.top - rect.top + scroller.scrollTop) + 'px'
  scroller.appendChild(el)
  markerEl = el
}

/** 移除起点标记覆盖层 */
function removeStartMarker() {
  if (markerEl && markerEl.parentElement) {
    markerEl.parentElement.removeChild(markerEl)
  }
  markerEl = null
}

function resetMark(plugin: HighlightBlocksPlugin) {
  markStartPos = null
  markFile = null
  removeStartMarker()
}

/** 步骤1：标记多段选择起点（或：若已有起点则视为「完成」——智能切换） */
export function markSelectionStart(plugin: HighlightBlocksPlugin) {
  // 智能切换：已有起点 → 直接走完成流程
  if (markStartPos && markFile) {
    completeMultiSelect(plugin)
    return
  }

  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView)
  if (!view || !view.editor) {
    new Notice('请先打开一个 Markdown 文件')
    return
  }
  const pos = view.editor.getCursor()
  markStartPos = pos
  markFile = view.file
  showStartMarker(plugin)
  new Notice(`📍 已标记起点（第 ${pos.line + 1} 行）。移动到终点后，再次点击「标记多段选择起点」或「完成多段选择」即可。`)
}

/** 步骤2：完成选择并创建（复用现有 AddBlockModal，跨段落 \n 天然支持） */
export function completeMultiSelect(plugin: HighlightBlocksPlugin) {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView)
  if (!view || !view.editor || !markStartPos || !markFile) {
    resetMark(plugin)
    new Notice('起点未标记或已失效，请重新标记')
    return
  }
  // 切文件则起点作废（脏锚点）
  if (view.file !== markFile) {
    resetMark(plugin)
    new Notice('已切换文件，起点失效，请重新标记')
    return
  }

  let endPos = view.editor.getCursor()
  let startPos = markStartPos
  // 起点与终点相同（没移动光标）→ 提示并保留标记，不误创建
  if (startPos.line === endPos.line && startPos.ch === endPos.ch) {
    new Notice('起点与终点相同：请先把光标移到目标段落末尾，再点「完成多段选择」')
    return
  }
  // 确保 start 在前、end 在后
  if (startPos.line > endPos.line || (startPos.line === endPos.line && startPos.ch > endPos.ch)) {
    const tmp = startPos
    startPos = endPos
    endPos = tmp
  }

  // 精准选中跨段落内容
  view.editor.setSelection(startPos, endPos)
  // 复用现有「选中内容创建」逻辑（AddBlockModal 内部读 editor.getSelection()）。
  // 起点标记改为「弹窗关闭时」清除（在 onAfterClose 里），而不是 open() 之后立刻清——
  // 原实现点「取消」时起点已被清掉，这次多段选择无法重试，只能重新打点。
  new AddBlockModal(plugin, view.editor, () => resetMark(plugin)).open()

  new Notice('📝 已选中跨段落内容，确认后创建（点「取消」可保留起点重试）')
}

/** 切换文件/视图时自动清除标记，避免脏锚点误用 */
export function installMultiSelectAutoReset(plugin: HighlightBlocksPlugin) {
  plugin.registerEvent(
    plugin.app.workspace.on('active-leaf-change', () => resetMark(plugin))
  )
}
