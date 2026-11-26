/**
 * 问题台绑定规则（T7.1）：成环必须被拒，一答案一问题必须被守住。
 * 这两条一旦漏，视图里会出现"顺着答案往上走永远走不到头"的死循环。
 */
import { answersOf, checkBind, effectiveSolveState, unbindPatch } from '../../src/components/field-manor/questions'

const b = (id: string, extra: any = {}) => ({ id, ...extra })

describe('成环拒绝', () => {
  it('自环：拿自己当答案', () => {
    const r = checkBind('a', 'a', [b('a')])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('自己')
  })

  it('直接环：B 已是 A 的答案，反手把 A 挂到 B 下', () => {
    const blocks = [b('A', { isQuestion: true }), b('B', { parentBlock: 'A' })]
    const r = checkBind('B', 'A', blocks)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('环')
  })

  it('间接环：C→B→A，把祖辈 A 挂到孙辈 C 下', () => {
    const blocks = [b('A', { isQuestion: true }), b('B', { parentBlock: 'A' }), b('C', { parentBlock: 'B' })]
    const r = checkBind('C', 'A', blocks)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('环')
  })

  it('老数据已经成环时不死循环，直接放行判定（宁可放过也不卡死界面）', () => {
    const blocks = [b('A', { parentBlock: 'B' }), b('B', { parentBlock: 'A' })]
    const r = checkBind('A', 'X', blocks)
    expect(r.ok).toBe(true)
  })
})

describe('一答案一问题', () => {
  it('已被别的问题占用 → 拒绝并提示先解绑', () => {
    const blocks = [b('Q1', { isQuestion: true }), b('Q2', { isQuestion: true }), b('X', { parentBlock: 'Q1' })]
    const r = checkBind('Q2', 'X', blocks)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('解绑')
  })

  it('重复绑同一个问题 → 允许（幂等）', () => {
    const blocks = [b('Q1', { isQuestion: true }), b('X', { parentBlock: 'Q1' })]
    const r = checkBind('Q1', 'X', blocks)
    expect(r.ok).toBe(true)
  })

  it('正常绑定：拿到 parentBlock 补丁，且默认成为 best、主线', () => {
    const r = checkBind('Q1', 'X', [b('Q1', { isQuestion: true }), b('X')])
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.patch).toEqual({ parentBlock: 'Q1', branchState: 'main', best: true })
      expect(r.notice).toBeUndefined()
    }
  })
})

describe('best 唯一性', () => {
  it('已有 best 时，新答案默认接管 best 并降为 branch 之前的态，同时给一句提醒', () => {
    const blocks = [b('Q1', { isQuestion: true }), b('X', { parentBlock: 'Q1', best: true }), b('Y')]
    const r = checkBind('Q1', 'Y', blocks)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.patch.best).toBe(true)
      expect(r.patch.branchState).toBe('branch')
      expect(r.notice).toContain('首选')
    }
  })

  it('keepBest：保留原 best，新答案只作分支', () => {
    const blocks = [b('Q1', { isQuestion: true }), b('X', { parentBlock: 'Q1', best: true }), b('Y')]
    const r = checkBind('Q1', 'Y', blocks, { keepBest: true })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.patch.best).toBe(false)
  })
})

describe('解绑与状态', () => {
  it('解绑补丁清掉三件套', () => {
    expect(unbindPatch()).toEqual({ parentBlock: undefined, branchState: undefined, best: false })
  })

  it('有答案就是 answered；标了 dead 就一直是 dead', () => {
    expect(effectiveSolveState({}, 0)).toBe('open')
    expect(effectiveSolveState({}, 2)).toBe('answered')
    expect(effectiveSolveState({ solveState: 'dead' }, 3)).toBe('dead')
  })

  it('answersOf 按 best → 主线排序', () => {
    const blocks = [
      b('a1', { parentBlock: 'Q1', branchState: 'branch' }),
      b('a2', { parentBlock: 'Q1', best: true }),
      b('a3', { parentBlock: 'Q1', branchState: 'main' }),
    ]
    expect(answersOf('Q1', blocks as any).map((x) => x.id)).toEqual(['a2', 'a3', 'a1'])
  })
})
