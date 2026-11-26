/**
 * 大河田野 · 七态派生 + 水位自检（T2.1）
 * ------------------------------------------------------------------
 * 为什么单独一个文件：`taxonomy.ts` 定的是"规则"（七态、优先级、文案），
 * 这里做的是"把视图里散落的十来个集合（ripeSet / pastureSet / skippedSet …）
 * 压成每块一个状态"的翻译层。压法只有一处，首页六格、筛选页、面板都吃它，
 * 否则又回到改版前"同一件事 4 个地方各算一套"。
 *
 * 铁律（对应方案 v6 §六）：
 *   1. **一块只能进一个桶**（由 resolveBlockState 的优先级保证）。
 *   2. 上排（河）+ 下排（田）+ 放走 必须等于活跃块总数；不等就报 `[水位不平]`，
 *      **不许静默画条** —— 少算一块，用户就会以为那块卡丢了。
 *   3. 本文件不依赖 React / obsidian，可在 jest 直接测。
 *
 * 注意「两套口径」：渔场另有 `releasedFish`（渔场里略过的对），它和
 * `pd.discarded`（卡片放走）不是一回事，这里只认后者；混进来会让"放走"虚高。
 */

import {
  BlockState,
  BlockStateFlags,
  StateCounts,
  StateZone,
  ZONE_OF,
  emptyStateCounts,
  resolveBlockState,
  sumCounts,
} from './taxonomy'

/**
 * 视图侧能提供的全部生命周期信号。
 * 与 `panelsShared.tsx` 的 `CardLifecycleSets` 同形 —— 那边是给 React Context 用的，
 * 这边是给纯函数用的，故意不 import 以免纯函数拖进 React。
 */
export interface LifecycleSignalSets {
  /** 初筛点了「留下」 */
  ripeSet: Set<string>
  /** 手动加进良田（pd.pastureIds） */
  pastureSet: Set<string>
  /** 已送工坊（原料队列） */
  workshopSet: Set<string>
  /** 已有产出（workshopHistory ∪ 已落地引用） */
  usedSet: Set<string>
  /** 引用真正写进正文 */
  landedSet: Set<string>
  /** 已复习过（记忆森林果实的来源） */
  reviewedSet: Set<string>
  /** 过了复筛（沉淀） */
  curatedSet?: Set<string>
  /** 暂放（pd.skippedIds） */
  skippedSet?: Set<string>
  /** 已放走（pd.discarded 且未找回） */
  releasedSet?: Set<string>
  /** 收件箱里的新块 */
  newSet?: Set<string>
}

/** 一块命中了几路信号：≥2 说明要靠优先级裁决（信息性指标，不算错误） */
function hitCount(id: string, s: LifecycleSignalSets): number {
  let n = 0
  if (s.releasedSet?.has(id)) n++
  if (s.usedSet.has(id) || s.landedSet.has(id)) n++
  if (s.curatedSet?.has(id)) n++
  if (s.ripeSet.has(id) || s.pastureSet.has(id)) n++
  if (s.skippedSet?.has(id)) n++
  if (s.newSet?.has(id)) n++
  return n
}

/** 把一路信号翻成 `BlockStateFlags`，交给 resolveBlockState 裁决 */
export function flagsOf(id: string, s: LifecycleSignalSets): BlockStateFlags {
  return {
    released: s.releasedSet?.has(id) ?? false,
    used: s.usedSet.has(id) || s.landedSet.has(id),
    curated: s.curatedSet?.has(id) ?? false,
    ripe: s.ripeSet.has(id),
    inPool: s.pastureSet.has(id) || (s.curatedSet?.has(id) ?? false),
    parked: s.skippedSet?.has(id) ?? false,
    inInbox: s.newSet?.has(id) ?? false,
  }
}

export interface WaterLevel {
  /** 七态分布（每块只计一次） */
  counts: StateCounts
  /** 分区合计：河 / 田 / 出口 */
  zones: Record<StateZone, number>
  /** 传入的活跃块个数（含重复 id） */
  activeTotal: number
  /** 去重后的活跃块个数 —— 水位比的就是它 */
  uniqueTotal: number
  /** 七态求和 */
  counted: number
  /** 平整为 true */
  ok: boolean
  /** counted - uniqueTotal */
  diff: number
  /** 不平的具体原因（空数组 = 平）；每条都能直接给人看 */
  issues: string[]
  /** 被 ≥2 路信号命中、靠优先级裁决的块数（不算错，用于发现"标志位打架"） */
  overlaps: number
}

/**
 * 从活跃块 id 列表派生七态与水位。
 *
 * `ok` 为 false 的三种真实原因（都不是理论情况，都发生过或可能发生）：
 *   - **重复 id**：数组里同一块出现两次 → 求和会比总数多，六格数字虚高。
 *   - **放走孤儿**：`releasedSet` 里有块已经不在活跃集（比如被归档）→ "放走"少算，
 *     用户去旧料找不回来。
 *   - **求和不等**：resolveBlockState 之外的改动（新增桶、外部过滤）导致的漏算。
 */
export function deriveWaterLevel(activeIds: string[], sets: LifecycleSignalSets): WaterLevel {
  const counts = emptyStateCounts()
  const zones: Record<StateZone, number> = { river: 0, field: 0, exit: 0 }
  const seen = new Set<string>()
  let duplicates = 0
  let overlaps = 0

  for (const id of activeIds) {
    if (seen.has(id)) { duplicates++; continue }
    seen.add(id)
    if (hitCount(id, sets) >= 2) overlaps++
    const st: BlockState = resolveBlockState(flagsOf(id, sets))
    counts[st] += 1
    zones[ZONE_OF[st]] += 1
  }

  // 放走孤儿：已标记放走、但不在活跃集里 → 出口会少算
  let releasedOrphans = 0
  if (sets.releasedSet) {
    for (const id of sets.releasedSet) if (!seen.has(id)) releasedOrphans++
  }

  const counted = sumCounts(counts)
  const uniqueTotal = seen.size
  const diff = counted - uniqueTotal
  const issues: string[] = []
  if (duplicates > 0) issues.push(`活跃块里有 ${duplicates} 个重复 id`)
  if (releasedOrphans > 0) issues.push(`${releasedOrphans} 块已放走却不在活跃块里（出口会少算）`)
  if (diff !== 0) issues.push(`七态求和 ${counted} ≠ 活跃块 ${uniqueTotal}`)

  return {
    counts,
    zones,
    activeTotal: activeIds.length,
    uniqueTotal,
    counted,
    ok: issues.length === 0,
    diff,
    issues,
    overlaps,
  }
}

/** 控制台 `[水位不平]` 用的单行说明（别让日志里出现"undefined/NaN"） */
export function formatWaterLevelIssue(w: WaterLevel): string {
  return `[水位不平] ${w.issues.join('；')} · 河 ${w.zones.river} / 田 ${w.zones.field} / 出 ${w.zones.exit}（合计 ${w.counted}，活跃 ${w.uniqueTotal}）`
}
