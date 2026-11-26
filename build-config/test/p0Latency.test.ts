/**
 * HB-04 / HB-05 延迟链路回归（2026-11-11 P0 收口）
 *
 * 两条验收线：
 *  - HB-04：新建块后侧栏「1s 内出现」，且要能量出「事件 → 上屏」的耗时；
 *  - HB-05：视图内写回不得让卡片在 500ms 后被整树 churn（回跳 / 光标跳走）。
 */
import {
  emitHighlightChange,
  onHighlightChange,
  resetChangeBusForTest,
  mergeChanges,
  type HighlightChange,
} from '../../src/services/changeBus'
import {
  markBlockWrite,
  writeQuietRemaining,
  clearWriteWindowForTest,
  WRITE_QUIET_MS,
} from '../../src/services/writeWindow'

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0))

describe('changeBus：端到端计时所需的时间戳', () => {
  beforeEach(() => resetChangeBusForTest())
  afterEach(() => resetChangeBusForTest())

  test('emit 自动补 emittedAt，订阅方能算出延迟', async () => {
    const seen: HighlightChange[] = []
    onHighlightChange(c => seen.push(c))

    const before = Date.now()
    emitHighlightChange({ kind: 'create', blockIds: ['b1'], filePath: 'a.md' })
    await tick()

    expect(seen).toHaveLength(1)
    expect(typeof seen[0].emittedAt).toBe('number')
    expect(seen[0].emittedAt!).toBeGreaterThanOrEqual(before)
  })

  test('同微任务合并时取最早的 emittedAt（延迟从用户动作算起）', () => {
    const merged = mergeChanges([
      { kind: 'update', blockIds: ['a'], emittedAt: 300 },
      { kind: 'create', blockIds: ['b'], emittedAt: 100 },
      { kind: 'update', blockIds: ['c'], emittedAt: 200 },
    ])
    expect(merged.kind).toBe('create')
    expect(merged.emittedAt).toBe(100)
  })

  test('一条订阅者抛错不影响其它订阅者收到事件', async () => {
    const ok: string[] = []
    onHighlightChange(() => { throw new Error('boom') })
    onHighlightChange(c => ok.push(c.kind))

    emitHighlightChange({ kind: 'delete', blockIds: ['x'] })
    await tick()

    expect(ok).toEqual(['delete'])
  })
})

describe('writeWindow：写回静默窗口', () => {
  beforeEach(() => clearWriteWindowForTest())
  afterEach(() => clearWriteWindowForTest())

  test('刚写过的文件需要顺延，剩余时间随 now 递减', () => {
    const t0 = 1_000_000
    markBlockWrite('notes/a.md', t0)

    expect(writeQuietRemaining('notes/a.md', t0)).toBe(WRITE_QUIET_MS)
    expect(writeQuietRemaining('notes/a.md', t0 + 400)).toBe(WRITE_QUIET_MS - 400)
    expect(writeQuietRemaining('notes/a.md', t0 + WRITE_QUIET_MS - 1)).toBe(1)
  })

  test('窗口结束后不再顺延，并顺手清掉标记', () => {
    const t0 = 2_000_000
    markBlockWrite('notes/b.md', t0)

    expect(writeQuietRemaining('notes/b.md', t0 + WRITE_QUIET_MS)).toBe(0)
    // 已清理：换个更晚的时间也不会再返回正数
    expect(writeQuietRemaining('notes/b.md', t0 + 10)).toBe(0)
  })

  test('未标记的文件不受影响（外部编辑照旧立刻刷新）', () => {
    markBlockWrite('notes/a.md', 3_000_000)
    expect(writeQuietRemaining('notes/other.md', 3_000_000)).toBe(0)
  })

  test('空路径不登记，避免脏标记', () => {
    markBlockWrite('', 4_000_000)
    expect(writeQuietRemaining('', 4_000_000)).toBe(0)
  })

  test('重复写回同一文件会把窗口重置到最新一次', () => {
    const t0 = 5_000_000
    markBlockWrite('notes/c.md', t0)
    markBlockWrite('notes/c.md', t0 + 800)
    expect(writeQuietRemaining('notes/c.md', t0 + 800)).toBe(WRITE_QUIET_MS)
  })
})
