/**
 * 冻土 / 永冻判定唯一出口（2026-11-16）。
 *
 * 为什么要有这个文件：原先「哪些块被冻住了」只有记忆森林自己知道（`glacierData` 的六层数组，
 * 由 `migrateLitterToGlacier` 落盘），回收站候选**看不到** —— 于是你在森林里永久保留
 * （永冻 / 封存）的块，会被回收站当成「长期未读」的清理候选列出来。
 *
 * 口径唯一来源就是 `glacierData` 本身（森林展示的也是它）：**不要另按天数现算一层**，
 * 否则「森林里显示在浅冻、回收站却认为它是永冻」这类双口径迟早出现。
 *
 * 三件事：
 *   1. 层名 / 图标 / 颜色 / 是否"永久"；2. 一次算出六层数组（避免 `get()` 每次返回新数组引用）；
 *   3. blockId → 所在层的索引，供回收站过滤。
 */
import type { GlacierData, FrozenBlock, Monument } from '../components/MemoryEcoView/types'

export type FrozenLayerId = 'surface' | 'shallow' | 'mid' | 'deep' | 'bottom' | 'monument'

export interface FrozenLayerMeta {
    /** 面向用户的中文名（与 PermafrostZone 图例同一套词） */
    name: string
    icon: string
    color: string
    /** true = 不会被自动降级/清理（永冻、封存） */
    permanent: boolean
}

export const FROZEN_LAYER_META: Record<FrozenLayerId, FrozenLayerMeta> = {
    surface: { name: '手动冻结', icon: '❄️', color: '#06b6d4', permanent: false },
    shallow: { name: '浅冻', icon: '🧊', color: '#0ea5e9', permanent: false },
    mid: { name: '中冻', icon: '🐋', color: '#6366f1', permanent: false },
    deep: { name: '深冻', icon: '💎', color: '#4f46e5', permanent: false },
    bottom: { name: '永冻', icon: '🗿', color: '#312e81', permanent: true },
    monument: { name: '封存', icon: '🏛️', color: '#475569', permanent: true },
}

/** 六层各一份数组（`undefined` 字段一律当空数组，调用方不必再判空） */
export interface FrozenLayerArrays {
    surface: FrozenBlock[]
    shallow: FrozenBlock[]
    mid: FrozenBlock[]
    deep: FrozenBlock[]
    bottom: FrozenBlock[]
    monument: Monument[]
}

/**
 * 一次取出六层数组。
 *
 * 注意：返回的是**同一次调用内**的稳定引用，别再在渲染里反复调 `get()` ——
 * 老代码在同一个渲染里调了 3 次，每次都是新数组，React 里既浪费又会造成无谓重算。
 */
export function frozenLayerArrays(glacierData?: Partial<GlacierData> | null): FrozenLayerArrays {
    const g = glacierData ?? {}
    return {
        surface: g.frozenBlocks ?? [],
        shallow: g.shallow ?? [],
        mid: g.mid ?? [],
        deep: g.deep ?? [],
        bottom: g.bottom ?? [],
        monument: g.monuments ?? [],
    }
}

export interface FrozenEntry {
    layer: FrozenLayerId
    /** 已冻结天数；封存类记 0（封存不看天数） */
    daysFrozen: number
    /** 是否属于"永久"层（永冻 / 封存） */
    permanent: boolean
}

/**
 * blockId → 冻结状态索引。
 *
 * 同一块理论上只会在一个层里；若历史数据里重复出现，**取最深的那个**
 * （bottom > deep > mid > shallow > surface > monument 之外的顺序不重要），
 * 因为"更深"意味着更不该被清理。
 */
export function frozenIndex(glacierData?: Partial<GlacierData> | null): Map<string, FrozenEntry> {
    const arrays = frozenLayerArrays(glacierData)
    // 只走冰叶层：封存（monument）没有 daysFrozen，单独在下面收（类型上也要排除，否则 TS 会报字段不存在）
    const order: Array<Exclude<FrozenLayerId, 'monument'>> = ['surface', 'shallow', 'mid', 'deep', 'bottom']
    const out = new Map<string, FrozenEntry>()
    for (const layer of order) {
        for (const item of arrays[layer]) {
            if (!item?.blockId) continue
            out.set(item.blockId, {
                layer,
                daysFrozen: item.daysFrozen ?? 0,
                permanent: FROZEN_LAYER_META[layer].permanent,
            })
        }
    }
    for (const m of arrays.monument) {
        if (!m?.blockId) continue
        out.set(m.blockId, { layer: 'monument', daysFrozen: 0, permanent: true })
    }
    return out
}

/** 该块是否在任一冻结层里（含手动冻结、封存） */
export function isFrozenBlock(glacierData: Partial<GlacierData> | null | undefined, blockId: string): boolean {
    return frozenIndex(glacierData).has(blockId)
}

/** 该块是否属于"永久"层（永冻 / 封存）——回收站候选应当排除这类 */
export function isPermanentlyFrozen(glacierData: Partial<GlacierData> | null | undefined, blockId: string): boolean {
    return frozenIndex(glacierData).get(blockId)?.permanent ?? false
}

/** 「永冻层」这类人话描述，给提示文案用 */
export function frozenLayerLabel(entry?: FrozenEntry): string {
    if (!entry) return ''
    const meta = FROZEN_LAYER_META[entry.layer]
    return entry.permanent ? `${meta.name}层` : `${meta.name}（${entry.daysFrozen} 天）`
}
