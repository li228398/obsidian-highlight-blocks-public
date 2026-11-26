/**
 * P0 第一批（2026-11-11）回归用例
 * - HB-00：错误日志持久化 / 分级保留（用户反馈「重启后好些错误日志不见了」）
 * - HB-02/03：统一就绪判定，不再依赖 React ref 或 800ms 硬轮询
 * - HB-04/05/06：变更事件总线，同微任务合并、监听器隔离
 */
import {
  selectPersistedEntries,
  mergeLogHistory,
  MAX_PERSISTED_ERRORS,
  MAX_PERSISTED_WARNS,
  MAX_IN_MEMORY,
  resetDiagnosticStoreForTest,
} from '../../src/services/diagnosticStore'
import { waitForViewReady } from '../../src/services/viewRegistry'
import {
  mergeChanges,
  emitHighlightChange,
  onHighlightChange,
  resetChangeBusForTest,
  type HighlightChange,
} from '../../src/services/changeBus'

const entry = (t: number, level: 'error' | 'warn' | 'info', message: string) => ({
  t, level, context: 'test', message,
})

const flushMicrotasks = () => new Promise<void>(resolve => setTimeout(resolve, 0))

afterEach(() => {
  resetDiagnosticStoreForTest()
  resetChangeBusForTest()
})

describe('HB-00 诊断日志分级保留', () => {
  it('info 不落盘，error / warn 按各自上限保留', () => {
    const logs = []
    for (let i = 0; i < 250; i++) logs.push(entry(i, 'info', '启动日志 ' + i))
    for (let i = 0; i < 220; i++) logs.push(entry(1000 + i, 'error', '错误 ' + i))
    for (let i = 0; i < 100; i++) logs.push(entry(5000 + i, 'warn', '告警 ' + i))

    const kept = selectPersistedEntries(logs as any)
    expect(kept.some(e => e.level === 'info')).toBe(false)
    expect(kept.filter(e => e.level === 'error')).toHaveLength(MAX_PERSISTED_ERRORS)
    expect(kept.filter(e => e.level === 'warn')).toHaveLength(MAX_PERSISTED_WARNS)
  })

  it('只保留最新的：启动 info 再多也挤不掉 error', () => {
    const logs: any[] = []
    // 模拟「info 先大量写入，随后才出现 error」：新→旧视角下 error 是最新
    for (let i = 0; i < 400; i++) logs.push(entry(i, 'info', '启动 ' + i))
    logs.push(entry(9000, 'error', '关键错误'))
    const kept = selectPersistedEntries(logs)
    expect(kept[0].message).toBe('关键错误')
    expect(kept.every(e => e.level === 'error')).toBe(true)
  })

  it('输出按时间新→旧排序', () => {
    const kept = selectPersistedEntries([
      entry(1, 'error', 'old'), entry(3, 'error', 'new'), entry(2, 'warn', 'mid'),
    ] as any)
    expect(kept.map(e => e.t)).toEqual([3, 2, 1])
  })

  it('跨重启历史合并：去重、时间升序、不超过内存上限', () => {
    const history = [entry(1, 'error', 'a'), entry(2, 'error', 'b')] as any
    const current = [entry(2, 'error', 'b'), entry(3, 'warn', 'c')] as any
    const merged = mergeLogHistory(history, current)
    expect(merged.map(e => e.t)).toEqual([1, 2, 3])
    expect(merged).toHaveLength(3)
  })

  it('历史超量时按时间裁到 200 条', () => {
    const history = Array.from({ length: 300 }, (_, i) => entry(i, 'error', 'h' + i))
    const merged = mergeLogHistory(history as any, [] as any)
    expect(merged).toHaveLength(MAX_IN_MEMORY)
    expect(merged[0].t).toBe(100)
    expect(merged[merged.length - 1].t).toBe(299)
  })
})

describe('HB-02/03 统一就绪判定', () => {
  it('实例已存在时立即返回，不等任何定时器', async () => {
    const view = { focusBlock: jest.fn() }
    const result = await waitForViewReady(() => view, () => true, { timeoutMs: 10 })
    expect(result).toBe(view)
  })

  it('视图稍后才挂载时，重试直到可用', async () => {
    let view: any = null
    let clock = 0
    const sleep = async (ms: number) => { clock += ms; if (clock >= 80) view = { focusBlock: jest.fn() } }
    const result = await waitForViewReady(
      () => view,
      () => true,
      { timeoutMs: 500, intervalMs: 40, sleep, now: () => clock }
    )
    expect(result).toBe(view)
    expect(clock).toBe(80)
  })

  it('超时返回 null，而不是抛「视图未就绪」错误', async () => {
    let clock = 0
    const sleep = async (ms: number) => { clock += ms }
    const result = await waitForViewReady(
      () => null,
      () => true,
      { timeoutMs: 120, intervalMs: 40, sleep, now: () => clock }
    )
    expect(result).toBeNull()
    expect(clock).toBeGreaterThanOrEqual(120)
  })

  it('isReady 收紧时可继续等待（React ref 尚未挂载不误判为永久失败）', async () => {
    let clock = 0
    let ready = false
    let calls = 0
    const sleep = async (ms: number) => { clock += ms; calls++; if (calls >= 2) ready = true }
    const view = { focusBlock: jest.fn() }
    const result = await waitForViewReady(
      () => view,
      () => ready,
      { timeoutMs: 500, intervalMs: 40, sleep, now: () => clock }
    )
    expect(result).toBe(view)
    expect(calls).toBe(2)
  })
})

describe('HB-04/05/06 变更事件总线', () => {
  it('同一微任务内连发的变更只通知一次，并合并 blockIds', async () => {
    const received: HighlightChange[] = []
    onHighlightChange(c => received.push(c))
    emitHighlightChange({ kind: 'create', blockIds: ['a'], source: 'AddBlockModal' })
    emitHighlightChange({ kind: 'update', blockIds: ['b'], source: 'refreshFile' })
    emitHighlightChange({ kind: 'delete', blockIds: ['a'], source: 'vault.delete' })
    await flushMicrotasks()
    expect(received).toHaveLength(1)
    expect(received[0].kind).toBe('create')
    expect(received[0].blockIds).toEqual(['a', 'b'])
    expect(received[0].source).toBe('vault.delete')
  })

  it('mergeChanges 优先级：create > delete > rename > update > refresh', () => {
    const mk = (kind: HighlightChange['kind']): HighlightChange => ({ kind, blockIds: [] })
    expect(mergeChanges([mk('refresh'), mk('create')]).kind).toBe('create')
    expect(mergeChanges([mk('update'), mk('delete')]).kind).toBe('delete')
    expect(mergeChanges([mk('update'), mk('rename')]).kind).toBe('rename')
    expect(mergeChanges([mk('refresh'), mk('update')]).kind).toBe('update')
    expect(mergeChanges([mk('refresh')]).kind).toBe('refresh')
  })

  it('取消订阅后不再收到通知', async () => {
    const listener = jest.fn()
    const off = onHighlightChange(listener)
    off()
    emitHighlightChange({ kind: 'create', blockIds: ['x'] })
    await flushMicrotasks()
    expect(listener).not.toHaveBeenCalled()
  })

  it('单个监听器抛错不影响其它监听器', async () => {
    const good = jest.fn()
    onHighlightChange(() => { throw new Error('某个视图刷挂了') })
    onHighlightChange(good)
    expect(() => emitHighlightChange({ kind: 'create', blockIds: ['x'] })).not.toThrow()
    await flushMicrotasks()
    expect(good).toHaveBeenCalledTimes(1)
  })

  it('不同微任务批次分别通知（新建多个块不会只刷第一次）', async () => {
    const listener = jest.fn()
    onHighlightChange(listener)
    emitHighlightChange({ kind: 'create', blockIds: ['a'] })
    await flushMicrotasks()
    emitHighlightChange({ kind: 'create', blockIds: ['b'] })
    await flushMicrotasks()
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
