/**
 * 良田口径同源（2026-11-16 回归）
 *
 * 真问题：同一张「换出去」的卡，`isDispatched` 算它已分发（pasture.tsx:149），
 * 但良田主列表的默认筛选只排除 workshopQueue（FieldManorView.tsx:1983），
 * 于是同一张卡在「良田库存」和「已分发」里各算一次。
 *
 * 这里锁两条口径必须同源：
 *  1. isPastureDispatched —— 三个出口（工坊 / 集市待引用 / 已落地引用）任一命中即已分发；
 *  2. filterPastureReserve —— 良田主列表的默认池必须排除同一判定。
 *
 * 刻意不改语义：「换」= 挂计划引用牌、卡留良田继续加工，是 2026-10-31 定的行为。
 */
import { describe, it, expect } from '@jest/globals'
import {
  isPastureDispatched,
  filterPastureReserve,
  type DispatchSets,
} from '../../src/components/field-manor/dispatch'
import type { HighlightBlock } from '../../src/types'

const mk = (id: string) => ({ id, text: id, createdAt: 1_800_000_000_000 } as unknown as HighlightBlock)
const emptySets = (): DispatchSets => ({
  workshopQueueSet: new Set<string>(),
  pastureTradeSet: new Set<string>(),
  landedMap: new Map<string, boolean>(),
})

describe('良田口径同源：同屏双份回归', () => {
  it('「换」出去的卡算已分发，且不再留在良田主列表', () => {
    const b = mk('trade-1')
    const s = emptySets()
    s.pastureTradeSet.add(b.id)

    expect(isPastureDispatched(b, s)).toBe(true)
    expect(filterPastureReserve([b], s)).toEqual([])
  })

  it('三个出口任一命中都算已分发', () => {
    const s = emptySets()
    const workshop = mk('workshop-1')
    const trade = mk('trade-2')
    const landed = mk('landed-1')
    s.workshopQueueSet.add(workshop.id)
    s.pastureTradeSet.add(trade.id)
    s.landedMap.set(landed.id, true)

    expect(isPastureDispatched(workshop, s)).toBe(true)
    expect(isPastureDispatched(trade, s)).toBe(true)
    expect(isPastureDispatched(landed, s)).toBe(true)
    expect(filterPastureReserve([workshop, trade, landed], s)).toEqual([])
  })

  it('未分发的卡留在良田主列表', () => {
    const b = mk('fresh-1')
    expect(isPastureDispatched(b, emptySets())).toBe(false)
    expect(filterPastureReserve([b], emptySets())).toEqual([b])
  })

  it('landedMap 的 false 不算已分发', () => {
    const b = mk('landed-false')
    const s = emptySets()
    s.landedMap.set(b.id, false)
    expect(isPastureDispatched(b, s)).toBe(false)
    expect(filterPastureReserve([b], s)).toEqual([b])
  })
})
