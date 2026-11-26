// Memory Forest FSRS scheduling "live config" singleton.
//
// The original implementation hardcoded FSRS-5 weights W0..W10 and requestRetention
// as module-level constants, so the user could not tune review intensity and the
// collected review logs never fed back into training.
// Here they become a runtime-mutable singleton:
//   - requestRetention: target retention (setting, default 0.9)
//   - weights: FSRS-5 weights (11-dim; official set by default, overridable after
//     optimizing with the user's review logs in Settings)
//
// Readers (useReviewActions scheduling functions) call getFsrsConfig() each schedule
// for the latest value. Writers: (1) MemoryEcoView injects plugin.settings on mount
// (index.tsx); (2) Settings page calls setFsrsConfig immediately on change.

export const FSRS5_DEFAULT_WEIGHTS: number[] = [
  0.4872,  // W0 first-review stability base
  1.4003,  // W1 first-review rating coeff
  3.7145,  // W2 post-lapse stability base
  13.8206, // W3 post-lapse difficulty exponent
  5.1618,  // W4 difficulty update coeff
  1.2298,  // W5 difficulty lower bound (clamp upper)
  0.8975,  // W6 difficulty upper bound (fixed clamp)
  0,       // W7 unused (fixed)
  1.6474,  // W8 success stability multiplier
  0.1367,  // W9 stability exponent decay
  1.0461,  // W10 rating weight in success formula
]

export const DEFAULT_REQUEST_RETENTION = 0.9

export const FSRS_WEIGHT_COUNT = 11

export interface FsrsConfig {
  requestRetention: number
  weights: number[]
}

let config: FsrsConfig = {
  requestRetention: DEFAULT_REQUEST_RETENTION,
  weights: FSRS5_DEFAULT_WEIGHTS.slice(),
}

export function getFsrsConfig(): FsrsConfig {
  return config
}

export function setFsrsConfig(partial: Partial<FsrsConfig>): void {
  if (partial.requestRetention !== undefined && typeof partial.requestRetention === 'number') {
    config = { ...config, requestRetention: partial.requestRetention }
  }
  if (
    partial.weights !== undefined && Array.isArray(partial.weights) && partial.weights.length === FSRS_WEIGHT_COUNT && partial.weights.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    config = { ...config, weights: partial.weights.slice() }
  }
}

export function resetFsrsConfig(): void {
  config = {
    requestRetention: DEFAULT_REQUEST_RETENTION,
    weights: FSRS5_DEFAULT_WEIGHTS.slice(),
  }
}
