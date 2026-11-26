/**
 * 照料记录 + 心情曲线数据源（v4 新功能 #4，2026-11-09）
 *
 * 设计取舍（为什么这么存）：
 *  - 不扫描全库 1700+ 块做每日快照 —— 那样 data.json 会无限膨胀、首屏扫描也重。
 *  - 只在「真实照料动作」（补标签 / 评分 / 写日记）发生时，给该块追加一个时间点。
 *    一条曲线 = 这条居民被你照顾过多少次的心情轨迹；没被照顾过的居民自然没有曲线，
 *    这反而诚实（"还没有照料记录，给 ta 补个标签就有第一条了"）。
 *  - 持久化走 `hcSave`（healthCenter.careHistory，Obsidian Sync 友好、无 5MB 限制），
 *    与 cache 隔离，不污染缓存、不被 trimHealthCache 削。
 *
 * 上限：每块的曲线点 90 个、照料日志 20 条（够了，超了 FIFO）。
 */
import type { IHighlightBlocksPlugin } from '../../../index.tsx'
import { hcLoad, hcSave } from '../fileRefs'

const HC_KEY = 'careHistory'
const MAX_POINTS = 90
const MAX_CARE = 20

export interface MoodPoint {
  /** 时间戳（ms） */
  t: number
  /** 当时心情分（0–100） */
  s: number
}
export interface CareEvent {
  t: number
  /** '补标签' | '评分' | '写日记' */
  action: string
  before: number
  after: number
}
export interface BlockCareHistory {
  history: MoodPoint[]
  care: CareEvent[]
}

/** 读全量（异步，读 data.json 当前落盘态） */
export async function readCareHistory(plugin: IHighlightBlocksPlugin): Promise<Record<string, BlockCareHistory>> {
  try {
    const data = await hcLoad(plugin, HC_KEY)
    return (data as Record<string, BlockCareHistory>) ?? {}
  } catch {
    return {}
  }
}

/** 照料动作后调用：追加一条心境点 + 一条照料日志 */
export async function recordCareEvent(
  plugin: IHighlightBlocksPlugin,
  blockId: string | undefined,
  action: string,
  before: number,
  after: number,
): Promise<void> {
  if (!blockId || !isFinite(before) || !isFinite(after) || Math.abs(after - before) < 1) return
  const all = await readCareHistory(plugin)
  const cur = all[blockId] ?? { history: [], care: [] }
  const now = Date.now()
  const b = Math.round(before)
  const a = Math.round(after)
  cur.history.push({ t: now, s: a })
  cur.care.push({ t: now, action, before: b, after: a })
  cur.history = cur.history.slice(-MAX_POINTS)
  cur.care = cur.care.slice(-MAX_CARE)
  all[blockId] = cur
  try {
    await hcSave(plugin, HC_KEY, all)
  } catch (e) {
    console.warn('[HC] 照料记录保存失败:', e)
  }
}
