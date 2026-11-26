import { swallow } from '../utils/swallow'

/**
 * 高亮块变更事件总线（HB-04 / HB-05 / HB-06，2026-11-11）
 * ------------------------------------------------------------------
 * 旧刷新链路：`updateViews()` 只刷 isViewVisible() 为 true 的视图，
 * 不可见的记入 pendingViewRefresh，靠 `active-leaf-change` 交互补刷 ——
 * 这正是「再建一个块很久不出现，似乎需要某个交互触发刷新」的根因。
 * 同时 vault.modify / metadataCache.changed 双触发 + 500ms debounce +
 * 1500ms 扫描节流 + 2000ms 引用计数节流，层层叠加出 5~8s 体感延迟。
 *
 * 本模块只做一件事：把「块数据变了」这一事实广播出去，同一微任务内的
 * 多次变更合并成一次，订阅方（main.tsx）据此无条件刷新当前文档相关的
 * 轻量视图，不再依赖任何交互或定时器。
 *
 * 刻意保持极小：不扫全库、不写盘、不触碰 blocks，纯内存、可单测。
 */

export type ChangeKind = 'create' | 'update' | 'delete' | 'rename' | 'refresh'

export interface HighlightChange {
  kind: ChangeKind
  blockIds: string[]
  filePath?: string
  source?: string
  /**
   * 事件产生时刻（Date.now）。订阅方据此量「变更事件 → 卡片上屏」的端到端耗时，
   * 写进诊断面板的性能分区 —— HB-04 的验收要求就是这个数字，不是 updateViews 自身耗时。
   */
  emittedAt?: number
}

type Listener = (change: HighlightChange) => void

const listeners = new Set<Listener>()
let pending: HighlightChange[] = []
let scheduled = false

/** 订阅变更，返回取消订阅函数（可直接交给 plugin.register）。 */
export function onHighlightChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 纯函数：一批变更合成一条，create 优先于 delete 优先于 rename 优先于 update。 */
export function mergeChanges(batch: HighlightChange[]): HighlightChange {
  const kinds = new Set(batch.map(c => c.kind))
  const kind: ChangeKind = kinds.has('create') ? 'create'
    : kinds.has('delete') ? 'delete'
      : kinds.has('rename') ? 'rename'
        : kinds.has('update') ? 'update'
          : 'refresh'
  const blockIds = [...new Set(batch.flatMap(c => c.blockIds ?? []))]
  const filePaths = [...new Set(batch.map(c => c.filePath).filter((p): p is string => !!p))]
  // 取最早一次的时间戳：端到端延迟应从用户动作发生的那一刻算起
  const emittedAt = batch.reduce<number | undefined>(
    (min, c) => (typeof c.emittedAt === 'number' && (min === undefined || c.emittedAt < min) ? c.emittedAt : min),
    undefined,
  )
  return {
    kind,
    blockIds,
    filePath: filePaths[0],
    source: batch[batch.length - 1]?.source,
    emittedAt,
  }
}

/** 发出变更。同一微任务内连发的多次变更只通知一次，监听器异常互相隔离。 */
export function emitHighlightChange(change: HighlightChange): void {
  // 没显式给时间戳时补一个：让订阅方能算出「用户动作 → 视图上屏」的真实延迟
  pending.push({ ...change, emittedAt: change.emittedAt ?? Date.now() })
  if (scheduled) return
  scheduled = true
  Promise.resolve().then(() => {
    scheduled = false
    if (pending.length === 0) return
    const merged = mergeChanges(pending)
    pending = []
    for (const listener of [...listeners]) {
      try { listener(merged) } catch (e) {
        /* 单个订阅者失败不影响其它视图 */
        swallow('services/changeBus:silent', e)
      }
    }
  })
}

/** 仅测试用：复位模块级状态。 */
export function resetChangeBusForTest(): void {
  listeners.clear()
  pending = []
  scheduled = false
}
