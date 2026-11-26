import type { HighlightBlock } from '../../types'

/**
 * 良田分发口径的单一真相源（2026-11-16）。
 *
 * 之前「已分发」判定写在 pasture.tsx 内联，而良田主列表的默认筛选只排除 workshopQueue，
 * 于是同一张「换」出去的卡会在「良田库存」和「已分发」里各算一次。
 *
 * 注意：这里只统一"是否已分发"的判定，不改语义——
 * 「换」= 挂计划引用牌、卡留良田继续加工，是 2026-10-31 定的行为。
 */
export interface DispatchSets {
  workshopQueueSet: Set<string>
  pastureTradeSet: Set<string>
  landedMap: Map<string, boolean>
}

/** 三个出口（工坊 / 集市待引用 / 已落地引用）任一命中即已分发。 */
export function isPastureDispatched(b: HighlightBlock, s: DispatchSets): boolean {
  return s.workshopQueueSet.has(b.id) || s.pastureTradeSet.has(b.id) || s.landedMap.get(b.id) === true
}

/** 良田主列表的默认池：排除所有已分发块，与 isPastureDispatched 同源。 */
export function filterPastureReserve(cards: HighlightBlock[], s: DispatchSets): HighlightBlock[] {
  return cards.filter((b) => !isPastureDispatched(b, s))
}
