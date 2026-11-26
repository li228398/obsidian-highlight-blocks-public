/**
 * 战线（每日模态任务）纯逻辑回归。
 * 锁死：
 *   - 跨天才重建自动任务；自定义任务保留
 *   - 连击（streak）只认「昨天完成」，断一天归零；同一天重复完成不重复加
 *   - 自定义任务闲置 > 2 天反推 1 点，扣到 0 即「失守」
 *   - 自动任务进度按当日同类事件计数并封顶 target（跨天事件不算）
 */
import { describe, it, expect } from '@jest/globals'
import {
  reconcileState,
  getTaskProgress,
  advanceCustomTask,
  noteAutoCompletion,
  createCustomTask,
  removeCustomTask,
  FrontlineState,
  FrontlineTask,
} from '../../src/services/frontlineService'
import { dateKeyOf } from '../../src/core/streamSampler'

const DAY = 86400_000
const TODAY = dateKeyOf(Date.now())
const YESTERDAY = dateKeyOf(Date.now() - DAY)

function emptyState(partial: Partial<FrontlineState> = {}): FrontlineState {
  return {
    dateKey: TODAY,
    lastShownDate: null,
    streak: 0,
    lastCompletedDate: null,
    tasks: [],
    ...partial,
  }
}

function customTask(partial: Partial<FrontlineTask> = {}): FrontlineTask {
  return {
    id: 'custom-1',
    title: '每天写 200 字',
    kind: 'custom',
    metric: 'manual',
    target: 2,
    progress: 0,
    lastAdvancedTs: Date.now(),
    createdTs: Date.now(),
    status: 'active',
    ...partial,
  }
}

/** 调和后自动任务排在前面，取自定义任务要按 kind 找 */
function customOf(s: FrontlineState): FrontlineTask {
  return s.tasks.find((t) => t.kind === 'custom')!
}

describe('reconcileState - 跨天调和', () => {
  it('无历史状态时生成 6 条自动任务，连击从 0 开始', () => {
    const s = reconcileState(null, TODAY)
    expect(s.dateKey).toBe(TODAY)
    expect(s.streak).toBe(0)
    expect(s.lastShownDate).toBeNull()
    expect(s.tasks).toHaveLength(6)
    expect(s.tasks.every((t) => t.kind === 'auto')).toBe(true)
    expect(s.tasks.map((t) => t.id)).toEqual([
      'auto-review',
      'auto-roam',
      'auto-tag',
      'auto-reference',
      'auto-collect',
      'auto-edit',
    ])
  })

  it('跨天且昨天没有任何完成 → 连击归零', () => {
    const prev = emptyState({ dateKey: '2026-10-20', streak: 3, lastCompletedDate: '2026-10-19' })
    expect(reconcileState(prev, '2026-10-21').streak).toBe(0)
  })

  it('跨天但上次完成日就是前一天 → 连击保留（等今天完成才 +1）', () => {
    const prev = emptyState({ dateKey: '2026-10-20', streak: 3, lastCompletedDate: '2026-10-20' })
    const s = reconcileState(prev, '2026-10-21')
    expect(s.streak).toBe(3)
    expect(s.lastCompletedDate).toBe('2026-10-20')
  })

  it('同一天重复调和不清零连击', () => {
    const prev = emptyState({ dateKey: TODAY, streak: 5, lastCompletedDate: null })
    expect(reconcileState(prev, TODAY).streak).toBe(5)
  })

  it('自定义任务跨天保留，旧的自动任务被当日新派发替换（进度归零）', () => {
    const prev = emptyState({
      tasks: [
        { ...customTask({ progress: 1 }), },
        {
          id: 'auto-review',
          title: '旧标题',
          kind: 'auto',
          metric: 'review',
          target: 3,
          progress: 3,
          lastAdvancedTs: Date.now() - DAY,
          createdTs: Date.now() - DAY,
          status: 'done',
        },
      ],
    })
    const s = reconcileState(prev, TODAY)
    const customs = s.tasks.filter((t) => t.kind === 'custom')
    expect(customs).toHaveLength(1)
    expect(customs[0].progress).toBe(1)
    const autoReview = s.tasks.find((t) => t.id === 'auto-review')!
    expect(autoReview.progress).toBe(0)
    expect(autoReview.status).toBe('active')
  })

  it('自定义任务闲置 > 2 天：每次调和反推 1 点，归零即失守', () => {
    const idle = emptyState({
      tasks: [customTask({ progress: 2, lastAdvancedTs: Date.now() - 4 * DAY })],
    })
    const first = customOf(reconcileState(idle, TODAY))
    expect(first.progress).toBe(1)
    expect(first.status).toBe('active')

    const again = emptyState({
      tasks: [customTask({ progress: 1, lastAdvancedTs: Date.now() - 4 * DAY })],
    })
    const second = customOf(reconcileState(again, TODAY))
    expect(second.progress).toBe(0)
    expect(second.status).toBe('fallen')
  })

  it('闲置恰好 2 天不反推（阈值是 > 2）', () => {
    const state = emptyState({ tasks: [customTask({ progress: 2, lastAdvancedTs: Date.now() - 2 * DAY })] })
    expect(customOf(reconcileState(state, TODAY)).progress).toBe(2)
  })

  it('已失守 / 已完成的的任务不再反推', () => {
    const fallen = emptyState({ tasks: [customTask({ status: 'fallen', progress: 0, lastAdvancedTs: Date.now() - 9 * DAY })] })
    expect(customOf(reconcileState(fallen, TODAY)).status).toBe('fallen')
    const done = emptyState({ tasks: [customTask({ status: 'done', progress: 2, lastAdvancedTs: Date.now() - 9 * DAY })] })
    expect(customOf(reconcileState(done, TODAY)).progress).toBe(2)
  })
})

describe('getTaskProgress - 自动任务当日进度', () => {
  const task: FrontlineTask = {
    id: 'auto-review',
    title: '复习 3 个块',
    kind: 'auto',
    metric: 'review',
    target: 3,
    progress: 0,
    lastAdvancedTs: 0,
    createdTs: 0,
    status: 'active',
  }

  const ev = (kind: string, ts: number) => ({ kind, ts } as any)

  it('按当日同类事件计数，达到 target 即完成', () => {
    const events = [ev('review', Date.now()), ev('review', Date.now()), ev('review', Date.now())]
    expect(getTaskProgress(task, events, TODAY)).toEqual({ progress: 3, status: 'done' })
  })

  it('超过 target 封顶（不显示 5/3）', () => {
    const events = Array.from({ length: 5 }, () => ev('review', Date.now()))
    expect(getTaskProgress(task, events, TODAY).progress).toBe(3)
  })

  it('跨天事件、其它类型事件都不计入', () => {
    const events = [ev('review', Date.now() - DAY), ev('roam', Date.now())]
    expect(getTaskProgress(task, events, TODAY)).toEqual({ progress: 0, status: 'active' })
  })

  it('自定义任务直接回传自身进度；manual 指标恒为 0', () => {
    expect(getTaskProgress(customTask({ progress: 1 }), [], TODAY)).toEqual({ progress: 1, status: 'active' })
    expect(getTaskProgress({ ...task, metric: 'manual' }, [], TODAY)).toEqual({ progress: 0, status: 'active' })
    expect(getTaskProgress({ ...task, metric: undefined }, [], TODAY)).toEqual({ progress: 0, status: 'active' })
  })
})

describe('advanceCustomTask / noteAutoCompletion - 连击', () => {
  it('推进 +1；达到目标变 done 并开始连击', () => {
    const s1 = advanceCustomTask(emptyState({ tasks: [customTask()] }), 'custom-1')
    expect(s1.tasks[0].progress).toBe(1)
    expect(s1.tasks[0].status).toBe('active')
    expect(s1.streak).toBe(0)

    const s2 = advanceCustomTask(s1, 'custom-1')
    expect(s2.tasks[0].progress).toBe(2)
    expect(s2.tasks[0].status).toBe('done')
    expect(s2.streak).toBe(1)
    expect(s2.lastCompletedDate).toBe(TODAY)
  })

  it('昨天完成过 → 今天完成连击 +1；今天已完成过 → 不再重复加', () => {
    const prevDay = emptyState({
      tasks: [customTask()],
      streak: 3,
      lastCompletedDate: YESTERDAY,
    })
    const s = advanceCustomTask(advanceCustomTask(prevDay, 'custom-1'), 'custom-1')
    expect(s.streak).toBe(4)

    const sameDay = emptyState({
      tasks: [customTask({ progress: 1 }), customTask({ id: 'custom-2' })],
      streak: 3,
      lastCompletedDate: TODAY,
    })
    const after = advanceCustomTask(sameDay, 'custom-2')
    expect(after.streak).toBe(3)
  })

  it('自动任务、已失守任务、不存在的 id 都不受影响', () => {
    const auto = { ...customTask(), id: 'auto-review', kind: 'auto' as const }
    const fallen = customTask({ id: 'custom-f', status: 'fallen', progress: 1 })
    const state = emptyState({ tasks: [auto, fallen] })
    const s = advanceCustomTask(state, 'auto-review')
    expect(s.tasks[0].progress).toBe(0)
    expect(advanceCustomTask(state, 'custom-f').tasks[1].progress).toBe(1)
    expect(advanceCustomTask(state, 'nope')).toEqual(state)
  })

  it('noteAutoCompletion：同日幂等，隔日 +1，无记录从 1 开始', () => {
    const first = noteAutoCompletion(emptyState())
    expect(first.streak).toBe(1)
    expect(first.lastCompletedDate).toBe(TODAY)

    expect(noteAutoCompletion(first).streak).toBe(1)

    const yesterday = emptyState({ streak: 2, lastCompletedDate: YESTERDAY })
    expect(noteAutoCompletion(yesterday).streak).toBe(3)
  })
})

describe('createCustomTask / removeCustomTask', () => {
  it('目标向下取整、至少 1；标题去首尾空白；id 以 custom- 开头', () => {
    const s = createCustomTask(emptyState(), '  写周报  ', 2.7)
    const t = s.tasks[0]
    expect(t.title).toBe('写周报')
    expect(t.target).toBe(2)
    expect(t.id.startsWith('custom-')).toBe(true)
    expect(t.kind).toBe('custom')
    expect(t.metric).toBe('manual')
    expect(t.status).toBe('active')

    const zero = createCustomTask(emptyState(), 'x', 0).tasks[0]
    expect(zero.target).toBe(1)
    const nan = createCustomTask(emptyState(), 'x', NaN).tasks[0]
    expect(nan.target).toBe(1)
  })

  it('多次创建互不覆盖；删除只移除指定 id', () => {
    const s1 = createCustomTask(emptyState(), 'A', 1)
    const s2 = createCustomTask(s1, 'B', 1)
    expect(s2.tasks).toHaveLength(2)
    const s3 = removeCustomTask(s2, s2.tasks[0].id)
    expect(s3.tasks).toHaveLength(1)
    expect(s3.tasks[0].title).toBe('B')
    // 不存在的 id 不改变任务列表
    expect(removeCustomTask(s3, 'nope').tasks).toHaveLength(1)
  })
})
