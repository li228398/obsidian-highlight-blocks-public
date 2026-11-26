/**
 * 写作台·引用差异逻辑层（hook）
 * 收口：把「牧场计划引用(reqRefs)」与「正文实际引用(actualIds)」交给 core/refDiff 纯函数对比，
 * 并封装「复制全部待嵌入」副作用。UI 面板(RefDiffCard)只负责渲染，不碰计算/剪贴板逻辑。
 *
 * 这是写作台新功能接入的范本：
 *   逻辑 → 优先下沉 core/(纯数据)/services(业务)；视图专属胶水 → components/<view>/useXxx.ts；
 *   UI   → components/<view>/XxxCard.tsx 独立面板，主视图只挂载 + 传 props。
 */
import { useMemo, useCallback } from 'react'
import { Notice } from 'obsidian'
import { diffPlannedVsActual } from '../../core/refDiff'
import { guardAsync, reportAsyncError } from '../../utils/asyncGuard'

export interface RefDiffBlock {
  id: string
  filePath: string
  lineNumber: number
  title?: string
  content?: string
}

export interface RefDiffInput {
  /** 牧场决定引用的高亮块（带方向/文档等富信息），blockId 用于对比 */
  reqRefs: { block: RefDiffBlock; directions?: string[]; docPath?: string }[]
  /** 正文实际引用 id 集合（来自 extractRefIds） */
  actualIds: Set<string>
}

export function useRefDiff({ reqRefs, actualIds }: RefDiffInput) {
  const diff = useMemo(
    // reqRefs 是富对象（{ block, directions, docPath }），对比只认 blockId
    () => diffPlannedVsActual(reqRefs.map((r) => ({ blockId: r.block.id })), actualIds),
    [reqRefs, actualIds]
  )

  /** id → 块对象，供 UI 渲染标题/跳转 */
  const byId = useMemo(() => {
    const m = new Map<string, RefDiffBlock>()
    for (const r of reqRefs) if (r && r.block) m.set(r.block.id, r.block)
    return m
  }, [reqRefs])

  /** 复制全部待嵌入引用（拼成 ![[笔记#^hl-id]]，粘贴即落地） */
  const copyPending = useCallback(guardAsync('写作台·复制待嵌入引用', async () => {
    const lines: string[] = []
    for (const id of diff.pending) {
      const b = byId.get(id)
      if (b) {
        const note = (String(b.filePath || '').split('/').pop() ?? '').replace(/\.md$/, '')
        // 锚点为 '#^' + 完整 id（id 自带 hl- 前缀）；写成 '#^hl-${id}' 会得到 #^hl-hl-…，回链扫不到
        lines.push(`![[${note}#^${id}]]`)
      }
    }
    if (lines.length === 0) {
      new Notice('没有待嵌入的引用')
      return
    }
    // 剪贴板在非安全上下文/无权限时必 reject：以前是无 catch 的裸 Promise（即「未处理的 Promise 拒绝」），
    // 且无论成败都提示「已复制」，失败时是假成功。
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      new Notice(`已复制 ${lines.length} 条待嵌入引用`)
    } catch (e) {
      reportAsyncError('写作台·复制待嵌入引用', e, '复制失败：剪贴板不可用（可能非安全上下文或无权限）')
    }
  }, '复制失败'), [diff.pending, byId])

  const total = diff.pending.length + diff.landed.length
  return { diff, byId, copyPending, total }
}
