/**
 * 问题台（T7.1）：绑定规则
 * ------------------------------------------------------------------
 * 两条铁律，都是为了"别让图变成一个环、别让一个答案同时挂在两个问题上"：
 *
 *   1. **不许成环**：A 是 B 的答案、B 又是 A 的答案 → 顺着答案往上走永远走不到头，
 *      任何"溯源"、"主线"、"死胡同统计"都会死循环。自环（自己答自己）也一并拒。
 *   2. **一答案一问题**：一个块只能是一个问题的答案。想换绑必须先解绑，
 *      否则旧问题会以为自己有答案，`best` 也会落到两个地方。
 *
 * 这里只做判定、返回补丁，**不写盘**——写盘路径在视图里（T7.2），
 * 这样规则可以单测，也方便以后换存储（现在存 dynamic-data.json）。
 */
import { BranchState } from '../../types'

export interface QAEdgeSource {
  id: string
  /** 作为答案时指向的问题块 id */
  parentBlock?: string
  isQuestion?: boolean
  /** 是否是所属问题的首选答案（同一问题最多一个） */
  best?: boolean
}

export type BindResult =
  | {
    ok: true
    /** 直接合进目标块的补丁 */
    patch: { parentBlock: string; branchState: BranchState; best: boolean }
    /** 需要提醒的事（不是错误），例如"这个问题的首选答案被换掉了" */
    notice?: string
  }
  | { ok: false; reason: string }

/** 把 blocks 变成 id → parentBlock 的索引，供成环检测反复问 */
function indexParents(blocks: QAEdgeSource[]): Map<string, string | undefined> {
  const m = new Map<string, string | undefined>()
  for (const b of blocks) m.set(b.id, b.parentBlock)
  return m
}

/**
 * 检查「把 answerId 挂到 questionId 下面」是否合法。
 *
 * `opts.keepBest`：同一问题已有 best 时是否保留原 best（默认替换成新答案）。
 */
export function checkBind(
  questionId: string,
  answerId: string,
  blocks: QAEdgeSource[],
  opts: { keepBest?: boolean } = {},
): BindResult {
  if (!questionId || !answerId) return { ok: false, reason: '缺少问题或答案的 id' }
  if (questionId === answerId) return { ok: false, reason: '不能拿自己当自己的答案' }

  const parents = indexParents(blocks)

  // 成环：从 questionId 往上爬，如果爬回 answerId，说明 answerId 已经在它的上游
  let cur: string | undefined = parents.get(questionId)
  const seen = new Set<string>([questionId])
  while (cur) {
    if (cur === answerId) return { ok: false, reason: '这会连成一个环：那个问题本身就是这条答案的下游' }
    if (seen.has(cur)) break // 老数据里已经成环，别在这里死循环
    seen.add(cur)
    cur = parents.get(cur)
  }

  // 一答案一问题
  const owner = parents.get(answerId)
  if (owner && owner !== questionId) return { ok: false, reason: '这块已经是别的问题的答案了，先把那边解绑' }

  const hasBest = blocks.some((b) => b.parentBlock === questionId && b.best)
  const best = opts.keepBest ? !hasBest : true
  return {
    ok: true,
    patch: { parentBlock: questionId, branchState: hasBest && !opts.keepBest ? 'branch' : 'main', best },
    notice: hasBest && !opts.keepBest ? '这个问题的首选答案换成了这块' : undefined,
  }
}

/** 解绑：只清自己身上的三个字段，不动问题本身 */
export function unbindPatch(): { parentBlock: undefined; branchState: undefined; best: boolean } {
  return { parentBlock: undefined, branchState: undefined, best: false }
}

/** 答案侧的附加字段（排序要用） */
export interface QAAnswerLike extends QAEdgeSource {
  best?: boolean
  branchState?: BranchState
}

/** 某个问题当前挂着的答案（best 优先、主线在前） */
export function answersOf(questionId: string, blocks: QAAnswerLike[]): QAAnswerLike[] {
  return blocks
    .filter((b) => b.parentBlock === questionId)
    .sort((a, b) => Number(!!b.best) - Number(!!a.best) || Number(b.branchState === 'main') - Number(a.branchState === 'main'))
}

/** 问题的显示状态：没有答案还标了 answered / dead 的话，以"有没有答案"为准 */
export function effectiveSolveState(
  q: { solveState?: 'open' | 'answered' | 'dead' },
  answerCount: number,
): 'open' | 'answered' | 'dead' {
  if (q.solveState === 'dead') return 'dead'
  if (answerCount > 0) return 'answered'
  return 'open'
}
