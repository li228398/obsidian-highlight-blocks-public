// Memory Forest FSRS optimizer (Phase 2).
//
// Pure-function maximum-likelihood estimation (MLE) that feeds the user's
// collected review logs back into FSRS-5 weights. Runs entirely in the main
// thread with finite-difference gradients + Adam. Ships with a hard safety
// fallback: if data is insufficient or optimization does not improve the
// cross-entropy loss (or produces an illegal first interval), the official
// FSRS-5 weights are kept unchanged.

import { ReviewEvent } from './types'
import { FSRS5_DEFAULT_WEIGHTS, FSRS_WEIGHT_COUNT } from '../../core/memory/fsrsConfig'

const DAY = 86400000
const EPS = 1e-6
const MIN_DELTA_DAYS = 0.1
const MIN_SAMPLES = 150
const MIN_CARDS = 20
const MIN_REVIEW_EVENTS = 300

const W_BOUNDS: Array<[number, number]> = [
  [-2, 2],
  [-2, 2],
  [-2, 2],
  [0, 20],
  [0, 10],
  [0, 5],
  [0, 5],
  [-2, 2],
  [0, 5],
  [-2, 2],
  [-2, 2],
]

function clampWeights(w: number[]): number[] {
  return w.map((v, i) => Math.max(W_BOUNDS[i][0], Math.min(W_BOUNDS[i][1], v)))
}

function fsrsStep(
  W: number[], s: number, d: number, reps: number, rating: number
): { s: number; d: number } {
  const D = Math.max(0.01, Math.min(d, 0.99))
  if (rating === 1) {
    const newS = Math.max(0.1, Math.min(s * 0.25, 1))
    const newD = Math.max(0.01, Math.min(D + 0.15, W[5]))
    return { s: newS, d: newD }
  }
  let newS: number
  if (reps <= 1) {
    newS = W[0] * Math.exp(W[1] * (rating - 1))
  } else {
    const r = Math.exp(W[10] * (rating - 3))
    newS = s * (1 + Math.exp(W[8]) * (11 - D) * Math.pow(s, -W[9]) * (r - 1))
  }
  const deltaD = -W[4] * 0.01 * (rating - 3)
  const newD = Math.max(0.01, Math.min(D + deltaD, W[5]))
  return { s: Math.max(0.1, newS), d: Math.round(newD * 1000) / 1000 }
}

interface CardSeq { blockId: string; events: ReviewEvent[] }

function buildCardSequences(log: ReviewEvent[]): CardSeq[] {
  const map = new Map<string, ReviewEvent[]>()
  for (const e of log) {
    if (e.kind !== 'review') continue
    let arr = map.get(e.blockId)
    if (!arr) {
      arr = []
      map.set(e.blockId, arr)
    }
    arr.push(e)
  }
  const out: CardSeq[] = []
  for (const [blockId, events] of map) {
    events.sort((a, b) => a.ts - b.ts)
    if (events.length >= 2) out.push({ blockId, events })
  }
  return out
}

function computeLoss(seqs: CardSeq[], W: number[], requestRetention: number): number {
  const Rr = requestRetention
  let total = 0
  let n = 0
  for (const { events } of seqs) {
    let s = 1
    let d = 0.3
    let reps = 0
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]
      const rating = ev.rating
      if (i > 0) {
        const dtDays = Math.max(MIN_DELTA_DAYS, (ev.ts - events[i - 1].ts) / DAY)
        const R = Math.exp(Math.log(Rr) * dtDays / s)
        const y = rating === 1 ? 0 : 1
        const Rc = Math.max(EPS, Math.min(1 - EPS, R))
        total += -(y * Math.log(Rc) + (1 - y) * Math.log(1 - Rc))
        n++
      }
      const step = fsrsStep(W, s, d, reps, rating)
      s = step.s
      d = step.d
      reps++
    }
  }
  if (n === 0) return Infinity
  return total / n
}

function validateIntervals(W: number[], requestRetention: number): boolean {
  const factor = 9 * (1 / requestRetention - 1)
  const initStab = W[0] * Math.exp(W[1] * (3 - 1))
  const interval = initStab * factor
  return Number.isFinite(interval) && interval >= 1 && interval <= 365
}

export interface OptimizeResult {
  weights: number[]
  loss: number
  defaultLoss: number
  improved: boolean
  sampleCount: number
  cardCount: number
  reviewEventCount: number
  reason?: string
}

export function optimizeFsrsWeights(
  reviewLog: ReviewEvent[],
  requestRetention: number
): OptimizeResult {
  const reviewEventCount = reviewLog.filter((e) => e.kind === 'review').length
  const seqs = buildCardSequences(reviewLog)
  const base: OptimizeResult = {
    weights: FSRS5_DEFAULT_WEIGHTS.slice(),
    loss: Infinity,
    defaultLoss: Infinity,
    improved: false,
    sampleCount: 0,
    cardCount: seqs.length,
    reviewEventCount,
  }
  if (reviewEventCount < MIN_REVIEW_EVENTS) {
    return { ...base, reason: `Review log too small: need at least ${MIN_REVIEW_EVENTS} review events, got ${reviewEventCount}` }
  }
  if (seqs.length < MIN_CARDS) {
    return { ...base, reason: `Not enough cards: need at least ${MIN_CARDS} cards with >=2 reviews, got ${seqs.length}` }
  }
  let totalEvents = 0
  for (const s of seqs) totalEvents += s.events.length
  if (totalEvents < MIN_SAMPLES) {
    return { ...base, reason: `Not enough samples: need at least ${MIN_SAMPLES} interval observations, got ${totalEvents}` }
  }

  const defaultLoss = computeLoss(seqs, FSRS5_DEFAULT_WEIGHTS, requestRetention)

  let w = FSRS5_DEFAULT_WEIGHTS.slice()
  const lr = 0.02
  const b1 = 0.9, b2 = 0.999, eps = 1e-8
  const m = new Array(FSRS_WEIGHT_COUNT).fill(0)
  const v = new Array(FSRS_WEIGHT_COUNT).fill(0)
  const ITER = 300
  const h = 1e-4
  for (let it = 1; it <= ITER; it++) {
    const g = new Array(FSRS_WEIGHT_COUNT).fill(0)
    for (let k = 0; k < FSRS_WEIGHT_COUNT; k++) {
      const wp = w.slice(); wp[k] += h
      const wm = w.slice(); wm[k] -= h
      const lp = computeLoss(seqs, clampWeights(wp), requestRetention)
      const lm = computeLoss(seqs, clampWeights(wm), requestRetention)
      g[k] = (lp - lm) / (2 * h)
    }
    for (let k = 0; k < FSRS_WEIGHT_COUNT; k++) {
      m[k] = b1 * m[k] + (1 - b1) * g[k]
      v[k] = b2 * v[k] + (1 - b2) * g[k] * g[k]
      const mh = m[k] / (1 - Math.pow(b1, it))
      const vh = v[k] / (1 - Math.pow(b2, it))
      w[k] = w[k] - lr * mh / (Math.sqrt(vh) + eps)
    }
    w = clampWeights(w)
  }

  const loss = computeLoss(seqs, w, requestRetention)
  const intervalsValid = validateIntervals(w, requestRetention)
  const improved = loss < defaultLoss - 1e-3 && intervalsValid
  return {
    weights: improved ? w : FSRS5_DEFAULT_WEIGHTS.slice(),
    loss,
    defaultLoss,
    improved,
    sampleCount: totalEvents,
    cardCount: seqs.length,
    reviewEventCount,
    reason: improved ? undefined : 'Optimization did not improve loss or produced an illegal interval; keeping official weights',
  }
}