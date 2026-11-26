/**
 * 引用差异计算 — 纯函数，零 Obsidian API / 零 React 依赖。
 * 从 components/field-manor/model.ts 下沉至 core/（2026-08-07，写作辅助模块化重构）：
 * 该逻辑跨「牧场(计划引用)」与「写作台(正文实际引用)」两个视图，属共享纯数据层，
 * 放 core/ 边界更干净，且任何视图以后都能复用，避免散落到各视图主文件。
 * 仅依赖 core/types（allowed 层）。
 */
import type { PlannedRef } from '../types'

export interface RefDiff {
  /** 牧场决定引用、但正文还没写 ![[...]] 的块（写作辅助核心亮点：待嵌入） */
  pending: string[]
  /** 既在计划、正文也已引用 */
  landed: string[]
  /** 正文引用了、却不在牧场计划里的块（提示用户计划外引用） */
  extra: string[]
}

/** 牧场→写作台「引用差异」：把牧场计划引用(plannedRefs)与正文实际引用(actualIds)做并置对比。
 * 纯函数、零依赖、不抛异常，便于单测与写作台详情页直接复用。 */
export function diffPlannedVsActual(
  plannedRefs: { blockId: string }[] | null | undefined,
  actualIds: Set<string> | null | undefined
): RefDiff {
  const planned = (plannedRefs ?? []).map((r) => r.blockId).filter(Boolean)
  const actual = actualIds ?? new Set<string>()
  const pending: string[] = []
  const landed: string[] = []
  for (const id of planned) {
    if (actual.has(id)) landed.push(id)
    else pending.push(id)
  }
  const extra: string[] = []
  for (const id of actual) {
    if (!planned.includes(id)) extra.push(id)
  }
  return { pending, landed, extra }
}

/** 便捷：从 PlannedRef[]（带方向/文档等富信息）直接取 blockId 列表 */
export function plannedRefIds(refs: PlannedRef[] | null | undefined): string[] {
  return (refs ?? []).map((r) => r.blockId).filter(Boolean)
}

/**
 * 牧场侧落地判定：把「决定引用(plannedRefs，含 docPath 目标文档)」与「实际回链(citeMap)」对比。
 * citeMap 来自 field-manor/panelsShared 的 scanBacklinks(app, ids)：
 *   返回 { [blockId]: 实际以 [[..#^hl-id]] 回链了该块的文档路径数组 }。
 * 「已落地」= 该块决定的目标文档 docPath 出现在它的实际回链文档里（精准闭环，不误把别的文档引用算作落地）。
 * 返回 blockId → 是否已落地；无 docPath 的计划引用视为「悬空(待嵌入)」。
 * 纯函数、零依赖、不抛异常。
 */
export function landedByPlannedRef(
  plannedRefs: PlannedRef[] | null | undefined,
  citeMap: Record<string, { back: string[]; out: string[] }> | null | undefined
): Map<string, boolean> {
  const refs = plannedRefs ?? []
  const map = citeMap ?? {}
  const res = new Map<string, boolean>()
  for (const r of refs) {
    const id = r.blockId
    if (!id) continue
    const back = map[id]?.back ?? []
    // 有绑定目标文档 → 仅当该文档出现在回链里才算落地；无绑定 → 视悬空
    res.set(id, !!r.docPath && back.indexOf(r.docPath) >= 0)
  }
  return res
}

/** 汇总：已落地 / 悬空(待嵌入) / 总数（牧场↔写作台双向闭环概览） */
export function summarizeLanded(
  plannedRefs: PlannedRef[] | null | undefined,
  landedMap: Map<string, boolean> | null | undefined
): { landed: number; pending: number; total: number } {
  const ids = plannedRefIds(plannedRefs)
  let landed = 0
  for (const id of ids) if (landedMap?.get(id)) landed++
  return { landed, pending: ids.length - landed, total: ids.length }
}
