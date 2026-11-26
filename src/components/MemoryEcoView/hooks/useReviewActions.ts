import { useCallback } from 'react'
import { MemoryMeta, ReviewQuality, ReviewDifficulty, LeafState, BlockStatus, ReviewEvent, computeStatus, getGrowthStage } from '../types'
import { TIME } from '../../../constants'
import { getLearningSteps, appendReviewLog, getEasyDays } from '../../../core/memory/analyticsStorage'
import { getFsrsConfig } from '../../../core/memory/fsrsConfig'
import { fuzzIntervalInt } from '../utils/fuzz'
import { avoidEasyDays } from '../utils/easyDays'

// ═══════════════════════════════════════════════
//  FSRS v5 核心算法 — 纯数学实现，零外部依赖
//  参考: open-spaced-repetition/fsrs4anki/wiki
//  参数: FSRS-5 默认集，request_retention=0.9
// ═══════════════════════════════════════════════

// Rating: 1=Again, 2=Hard, 3=Good, 4=Easy
const RATING_AGAIN = 1
const RATING_HARD  = 2
const RATING_GOOD  = 3
const RATING_EASY  = 4

const QUALITY_TO_RATING: Record<ReviewQuality, number> = {
  mastered: RATING_EASY,
  review:   RATING_GOOD,
  hard:     RATING_HARD,
  forget:   RATING_AGAIN,
}

/**
 * 质量 → FSRS rating（1–4）。
 * 导出是为了让「撤销快照」等处用**同一套映射**：两边各写一份，文案就会与真实评分错位。
 */
export function ratingOf(quality: ReviewQuality): number {
  return QUALITY_TO_RATING[quality] ?? RATING_GOOD
}

// FSRS-5 参数 w[0..10]
// live config: read FSRS-5 weights / target retention from fsrsConfig singleton (replaces hardcoded constants)
function W(): number[] { return getFsrsConfig().weights }
function requestRetention(): number { return getFsrsConfig().requestRetention }
function intervalFactor(): number { const R = requestRetention(); return 9 * (1 / R - 1) }
const FSRS_STATE_NEW = 0
const FSRS_STATE_LEARNING = 1
const FSRS_STATE_REVIEW = 2
const FSRS_STATE_RELEARNING = 3

// ═══ 辅助 ═══
function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)) }

// ═══ 可提取性 R(t) ═══
// R(t) = exp(ln(requestRetention) * t / stability)，t 为距上次复习天数。
// R 越小表示记忆越接近遗忘、越该优先复习。导出供复习队列按算法推荐排序。
export function retrievability(stability: number, elapsedDays: number): number {
  return Math.exp(Math.log(requestRetention()) * elapsedDays / stability)
}

// ═══ FSRS 核心调度 ═══
// 输入：当前 stability/difficulty/reps + 用户评分 (1-4)
// 输出：新的 stability/difficulty/state
function fsrsSchedule(
  stability: number,
  difficulty: number,
  reps: number,
  rating: number
): { stability: number; difficulty: number; state: number } {
  let D = clamp(difficulty, 0.01, 0.99)

  if (rating === RATING_AGAIN) {
    // ── 遗忘：进入再学习，稳定性大幅下降并封顶为短间隔 ──
    // 原公式 W2 * Math.pow(D, -W3) / 10 在 D<1 时产生数百万天的错误值，
    // 导致卡片被生长阶段判定误判为果实并永久移出逾期队列（"忘记"功能事实失效）。
    // 改为取当前稳定性的一小部分并封顶（≤1天），使卡片很快重现，待后续再学习步骤(#3)接管。
    const newStab = Math.max(0.1, Math.min(stability * 0.25, 1))
    const newDiff = clamp(D + 0.15, 0.01, W()[5])
    return { stability: newStab, difficulty: newDiff, state: FSRS_STATE_RELEARNING }
  }

  // ── 成功 ──
  let newStab: number
  if (reps <= 1) {
    // 首次 / 第二次复习
    newStab = W()[0] * Math.exp(W()[1] * (rating - 1))
  } else {
    // 后续复习
    const r = Math.exp(W()[10] * (rating - 3))
    newStab = stability * (1 + Math.exp(W()[8]) * (11 - D) * Math.pow(stability, -W()[9]) * (r - 1))
  }

  // difficulty 更新：评分越高，难度越低
  const deltaD = -W()[4] * 0.01 * (rating - 3)
  const newDiff = clamp(D + deltaD, 0.01, W()[5])

  return {
    stability: Math.max(0.1, newStab),
    difficulty: Math.round(newDiff * 1000) / 1000,
    state: FSRS_STATE_REVIEW,
  }
}

// ═══ 叶子状态 ═══
// 生长阶段现由 types.ts 的 getGrowthStage（双轴门控：净历练 + 记忆强度）统一决定，
// 复习/调度路径直接复用该函数，避免两套状态机不一致。

// ═══ 学习步骤推进（#3：Learning / Relearning 渐进重现）═══
// 给定"学习中"的 meta 与本次评分，返回推进后的字段片段（纯函数，便于单测）。
// - Good/Easy/Review：前进到下一步；走完所有步骤 → 转 Review（FSRS 接管，≥1天）
// - Hard：重复当前步骤（稳定性/难度不推进）
// - Again(忘记)：回到该阶段第 0 步，稳定性大幅下降（沿用 P0 止血）
export interface AdvanceLearningResult {
  fsrsState: number
  fsrsStability: number
  fsrsDifficulty: number
  learningKind: 'learning' | 'relearning' | null
  learningStepIndex: number
  learningDueAt: number | null
  nextReview: number
  interval: number
}

// FSRS 成功公式（抽自 fsrsSchedule 的成功分支，供学习步骤推进复用）
function fsrsSuccess(stability: number, difficulty: number, reps: number, rating: number): { stability: number; difficulty: number } {
  let newStab: number
  if (reps <= 1) {
    newStab = W()[0] * Math.exp(W()[1] * (rating - 1))
  } else {
    const r = Math.exp(W()[10] * (rating - 3))
    newStab = stability * (1 + Math.exp(W()[8]) * (11 - difficulty) * Math.pow(stability, -W()[9]) * (r - 1))
  }
  const deltaD = -W()[4] * 0.01 * (rating - 3)
  const newDiff = clamp(difficulty + deltaD, 0.01, W()[5])
  return { stability: Math.max(0.1, newStab), difficulty: Math.round(newDiff * 1000) / 1000 }
}

export function advanceLearning(
  meta: MemoryMeta,
  rating: number,
  learningSteps: number[],
  relearningSteps: number[],
  now: number = Date.now()
): AdvanceLearningResult {
  const isForget = rating === RATING_AGAIN
  const isHard = rating === RATING_HARD
  const steps = meta.learningKind === 'relearning' ? relearningSteps : learningSteps
  let step = meta.learningStepIndex ?? 0
  const D = clamp(meta.fsrsDifficulty ?? 0.3, 0.01, 0.99)
  const stability0 = meta.fsrsStability ?? 1

  let newStab: number
  let newDiff: number
  let newState: number

  // 学习中卡的 fsrsState 由 learningKind 决定（新卡首次进入时 fsrsState 仍为 New，需归正为 Learning/Relearning）
  const learningState = meta.learningKind === 'relearning' ? FSRS_STATE_RELEARNING : FSRS_STATE_LEARNING

  if (isForget) {
    step = 0
    newStab = Math.max(0.1, Math.min(stability0 * 0.25, 1))
    newDiff = clamp(D + 0.15, 0.01, W()[5])
    newState = FSRS_STATE_RELEARNING
  } else if (isHard) {
    // 重复当前步骤：稳定性/难度不推进
    newStab = stability0
    newDiff = D
    newState = learningState
  } else {
    step = step + 1
    const succ = fsrsSuccess(stability0, D, meta.fsrsReps ?? 0, rating)
    newStab = succ.stability
    newDiff = succ.difficulty
    newState = learningState
  }

  if (step >= steps.length) {
    // 走完所有步骤 → 转 Review（FSRS 接管）。
    // 关键修复：按真实间隔排程（now + interval 天），而非 getNextLocalMidnight（仅次日 0 点）。
    // 否则多天间隔的卡会在“次日 0 点”被判定为已逾期，造成“复习完隔天又逾期”的假象，
    // 且真实计算的 interval（如 8 天）被白白丢弃。
    const intervalDays = Math.max(1, Math.round(newStab * intervalFactor()))
    return {
      fsrsState: FSRS_STATE_REVIEW,
      fsrsStability: newStab,
      fsrsDifficulty: newDiff,
      learningKind: null,
      learningStepIndex: 0,
      learningDueAt: null,
      nextReview: now + intervalDays * TIME.MS_PER_DAY,
      interval: intervalDays,
    }
  }

  // 仍在学习中：按当前学习步骤的天数排程（≥1 天），次日才重现，当日不再弹出。
  // learningDueAt 置空：index.tsx 的“学习中优先队列”仅在 learningDueAt 有值时触发，
  // 置空后该卡按普通 nextReview（步骤天数后）处理，当日不再弹出。
  // forget 分支会把 step 重置为 0，故用 Math.max(0, step-1) 兜底，避免 steps[-1]=undefined
  // 导致再学习步骤被忽略、永远退化为 1 天（relearningSteps 配置失效）。
  const stepDays = Math.max(1, steps[Math.max(0, step - 1)] ?? 1)
  const learningDueAt = null
  return {
    fsrsState: newState,
    fsrsStability: newStab,
    fsrsDifficulty: newDiff,
    learningKind: meta.learningKind ?? null,
    learningStepIndex: step,
    learningDueAt,
    nextReview: now + stepDays * TIME.MS_PER_DAY,
    interval: stepDays,
  }
}

// ═══ 新卡片 ═══
function createInitialMeta(now: number, rating: number, learningSteps: number[], relearningSteps: number[]): MemoryMeta {
  const initStab = W()[0] * Math.exp(W()[1] * (rating - 1))
  const initDiff = 0.3
  // 新卡：先建"种子" meta（New 状态、学习中），再用 advanceLearning 处理本次首次复习评分
  const seed: MemoryMeta = {
    lastReview: now, reviewCount: 1,
    interval: Math.round(initStab * intervalFactor()),
    easeFactor: 2.5,
    nextReview: now + Math.round(initStab * intervalFactor()) * TIME.MS_PER_DAY,
    difficulty: initDiff,
    wateringHistory: [now], currentState: 'bud',
    attachedTreeId: 'wild', fallenAt: null, frozenLevel: 'none',
    fsrsStability:  Math.round(initStab * 100) / 100,
    fsrsDifficulty: initDiff,
    fsrsReps: 0, fsrsLapses: 0, fsrsState: FSRS_STATE_NEW,
    learningKind: 'learning', learningStepIndex: 0,
  }
  const res = advanceLearning(seed, rating, learningSteps, relearningSteps, now)
  return {
    ...seed,
    fsrsStability:  Math.round(res.fsrsStability * 100) / 100,
    fsrsDifficulty: res.fsrsDifficulty,
    fsrsState:  res.fsrsState,
    learningKind: res.learningKind,
    learningStepIndex: res.learningStepIndex,
    learningDueAt: res.learningDueAt,
    nextReview: res.nextReview,
    interval: res.interval,
    currentState: res.learningKind ? 'bud' : seed.currentState,
  }
}

// ═══ 旧数据升级 ═══
function upgradeMeta(meta: MemoryMeta): MemoryMeta {
  let u = { ...meta }
  if (u.wateringHistory === undefined || u.currentState === undefined) {
    u = { ...u, wateringHistory: u.lastReview ? [u.lastReview] : [],
      currentState: 'normal', attachedTreeId: (u as any).attachedTreeId || 'wild',
      fallenAt: (u as any).fallenAt ?? null, frozenLevel: (u as any).frozenLevel || 'none' }
  }
  if (u.fsrsStability === undefined) {
    const ef = u.easeFactor || 2.5
    u.fsrsStability  = Math.max(0.1, (ef - 1.3) * 15)
    u.fsrsDifficulty = u.difficulty || 0.5
    u.fsrsReps       = u.reviewCount || 0
    u.fsrsLapses     = 0
    u.fsrsState      = FSRS_STATE_REVIEW
  }
  return u
}

// ═══════════════════════
//  Hook
// ═══════════════════════
// ═══ 间隔预览（#2：复习按钮显示「下次间隔预览」）═══
// 给定当前 meta 与拟选评分(rating 1-4)，返回若点击该按钮后“下次间隔”天数。
// 纯计算、不改变状态，用于复习弹窗按钮上的「Good · 3天」式预览，避免盲选。
export function previewNextInterval(
  meta: MemoryMeta | undefined,
  rating: number
): number {
  if (!meta || meta.fsrsStability === undefined) {
    // 新卡：用首次复习公式预估
    const initStab = W()[0] * Math.exp(W()[1] * (rating - 1))
    return Math.max(1, Math.round(initStab * intervalFactor()))
  }
  const { stability: newStab } = fsrsSchedule(
    meta.fsrsStability,
    meta.fsrsDifficulty ?? 0.3,
    meta.fsrsReps ?? 0,
    rating
  )
  return Math.max(1, Math.round(newStab * intervalFactor()))
}

interface UseReviewActionsProps {
  memoryMeta: Record<string, MemoryMeta>
  onUpdateMeta: (blockId: string, meta: MemoryMeta) => void
  /** 复习把卡片"新成熟为果实"时回调（此前不是果实），供上层自动入库为 review 果实 */
  onMaturedToFruit?: (blockId: string) => void
}

export function useReviewActions({ memoryMeta, onUpdateMeta, onMaturedToFruit }: UseReviewActionsProps) {
  const performReview = useCallback((
    blockId: string, quality: ReviewQuality,
    _difficulty: ReviewDifficulty, blockCreatedAt: number
  ) => {
    const now = Date.now()
    const rating = ratingOf(quality)
    const { learningSteps, relearningSteps } = getLearningSteps()

    // 首次复习（新卡）→ 进入 Learning
    if (!memoryMeta[blockId]) {
      const meta = createInitialMeta(now, rating, learningSteps, relearningSteps)
      onUpdateMeta(blockId, meta)
      // #5：记录逐次复习事件（新卡首次非 lapse）
      appendReviewLog({ blockId, ts: now, rating, kind: 'new', lapse: false, preState: 'bud', intervalAfterDays: meta.learningKind ? undefined : meta.interval })
      return { updatedMeta: meta, strengthChange: 0.1 }
    }

    const m = upgradeMeta(memoryMeta[blockId])
    const isLearning = !!m.learningKind

    let fsrsStability: number
    let fsrsDifficulty: number
    let fsrsState: number
    let learningKind: 'learning' | 'relearning' | null
    let learningStepIndex: number
    let learningDueAt: number | null
    let nextReview: number
    let interval: number

    if (isLearning) {
      // 学习中：用 advanceLearning 推进（Learning / Relearning 通用）
      const res = advanceLearning(m, rating, learningSteps, relearningSteps, now)
      fsrsStability = res.fsrsStability
      fsrsDifficulty = res.fsrsDifficulty
      fsrsState = res.fsrsState
      learningKind = res.learningKind
      learningStepIndex = res.learningStepIndex
      learningDueAt = res.learningDueAt
      nextReview = res.nextReview
      interval = res.interval
    } else if (rating === RATING_AGAIN) {
      // 普通 Review 卡点"忘记" → 进入 Relearning，再走一步
      const seed: MemoryMeta = { ...m, learningKind: 'relearning', learningStepIndex: 0, fsrsState: FSRS_STATE_RELEARNING }
      const res = advanceLearning(seed, rating, learningSteps, relearningSteps, now)
      fsrsStability = res.fsrsStability
      fsrsDifficulty = res.fsrsDifficulty
      fsrsState = res.fsrsState
      learningKind = res.learningKind
      learningStepIndex = res.learningStepIndex
      learningDueAt = res.learningDueAt
      nextReview = res.nextReview
      interval = res.interval
    } else {
      // 普通成功路径（FSRS，不变）
      const r = fsrsSchedule(m.fsrsStability || 1, m.fsrsDifficulty || 0.3, m.fsrsReps || 0, rating)
      fsrsStability = r.stability
      fsrsDifficulty = r.difficulty
      fsrsState = r.state
      learningKind = null
      learningStepIndex = 0
      learningDueAt = null
      // 间隔抖动：FSRS 输出是确定性的，不抖的话同期学的卡会永远落在同一天（雪崩日）。
      // 种子用 blockId + 间隔，保证同一张卡重算得到同一个日期，不会漂移。
      interval = fuzzIntervalInt(Math.max(1, Math.round(fsrsStability * intervalFactor())), blockId)
      // Easy days：算出来的到期日若落在轻量日，顺延到下一个非轻量日（只往后，不提前）。
      const rawNext = now + interval * TIME.MS_PER_DAY
      nextReview = avoidEasyDays(rawNext, getEasyDays())
      // 顺延会拉长间隔，interval 要跟着走，否则显示的"X 天后"和真实到期日对不上
      interval = Math.max(1, Math.round((nextReview - now) / TIME.MS_PER_DAY))
    }

    // 浇水历史
    let wateringHistory = [...(m.wateringHistory || [])]
    wateringHistory.push(now)
    wateringHistory = wateringHistory.filter(t => now - t < 90 * TIME.MS_PER_DAY)

    // lapse：仅 Review → Again 真遗忘时 +1（学习中/再学习中的 Again 不计，避免 leech 误判）
    const lapses = (rating === RATING_AGAIN && !isLearning && m.fsrsState === FSRS_STATE_REVIEW)
      ? (m.fsrsLapses || 0) + 1
      : (m.fsrsLapses || 0)

    // 身份（唯一）：学习中 → 嫩芽；否则按 computeStatus 重落档
    // （不再把"果实"当身份 —— 果实用 getGrowthStage 判，见下面 fruitProtected）
    // fsrsReps 在老数据里可能是 undefined：直接 +1 会得 NaN 并写进 meta，之后整套 FSRS 计算全变 NaN
    const effMeta = { ...m, fsrsStability, fsrsReps: (m.fsrsReps || 0) + 1, fsrsLapses: lapses, nextReview, tundraPending: false }
    const status: BlockStatus = learningKind ? 'bud' : computeStatus(effMeta, blockCreatedAt)

    const updatedMeta: MemoryMeta = {
      ...m,
      lastReview: now, reviewCount: m.reviewCount + 1,
      interval, easeFactor: m.easeFactor,
      nextReview, difficulty: fsrsDifficulty, wateringHistory,
      currentState: status,
      fsrsStability:  Math.round(fsrsStability * 100) / 100,
      fsrsDifficulty: fsrsDifficulty,
      fsrsReps:   (m.fsrsReps || 0) + 1,
      fsrsLapses: lapses,
      fsrsState:  fsrsState,
      learningKind,
      learningStepIndex,
      learningDueAt,
      tundraPending: false,  // 苔原卡复习一次即回归正常成长阶段
      // 果实保护看**成长阶段**（净历练派生），与身份解耦：身份可能因逾期变成掉落，成长仍是果实
      fruitProtected: getGrowthStage(effMeta) === 'fruit' ? true : (m.fruitProtected ?? false),
    }

    // #5：记录逐次复习事件（kind/lapse 用于留存率与 leech 统计）
    const reviewKind: ReviewEvent['kind'] = isLearning
      ? (m.learningKind === 'relearning' ? 'relearning' : 'learning')
      : 'review'
    const reviewLapse = rating === RATING_AGAIN && !isLearning && m.fsrsState === FSRS_STATE_REVIEW
    const preState: BlockStatus = computeStatus(m, blockCreatedAt)
    // 被挽救前的预警类别：优先用解冻/抢救时捕获的 pendingRescuePre（冰叶/落叶），否则按冻结层级判定冰叶。
    // 原先还有一支 `preState === 'yellow' | 'litter'` —— 但 currentState 自 2026-10-16 起改用 BlockStatus
    // （无 yellow/litter 取值），该分支永远不成立，属历史遗留死代码，已删。
    let preCategory: ReviewEvent['preCategory'] = 'other'
    if (m.pendingRescuePre) preCategory = m.pendingRescuePre
    else if (m.frozenLevel && m.frozenLevel !== 'none') preCategory = 'ice'
    appendReviewLog({
      blockId, ts: now, rating, kind: reviewKind, lapse: reviewLapse, preState, preCategory,
      intervalAfterDays: updatedMeta.learningKind ? undefined : (updatedMeta.interval || undefined),
    })
    // 清除一次性标记，避免影响该卡后续非抢救复习
    if (m.pendingRescuePre) {
      updatedMeta.pendingRescuePre = undefined
    }

    // 复习使卡片"新成熟为果实"时通知上层自动入库（此前不是果实才触发，避免重复）
    const wasFruit = getGrowthStage(m) === 'fruit' || !!m.fruitProtected
    // 是否新成熟为果实看**成长阶段**（净历练派生），与身份解耦
    const isFruitNow = getGrowthStage(effMeta) === 'fruit'
    if (isFruitNow && !wasFruit && onMaturedToFruit) {
      onMaturedToFruit(blockId)
    }

    onUpdateMeta(blockId, updatedMeta)
    return { updatedMeta, strengthChange: rating >= RATING_GOOD ? 0.5 : rating === RATING_HARD ? 0.1 : -0.1 }
  }, [memoryMeta, onUpdateMeta, onMaturedToFruit])

  const quickReview = useCallback((blockId: string, blockCreatedAt: number) => {
    return performReview(blockId, 'review', 'medium', blockCreatedAt)
  }, [performReview])

  return { performReview, quickReview }
}
