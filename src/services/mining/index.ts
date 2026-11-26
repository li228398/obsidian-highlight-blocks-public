export { normalizeParagraph, paragraphFingerprint, isCandidateWorthy, MIN_CANDIDATE_CHARS } from './fingerprint'
export {
  scoreParagraph,
  rankCandidates,
  rankCandidatesBoth,
  SIGNAL_WEIGHTS,
  SIGNAL_LABELS,
  DUPLICATE_SIMILARITY,
  MIN_CANDIDATE_SCORE,
  MAX_PER_FILE,
  type ParagraphRecord,
  type Candidate,
  type SignalHit,
  type SignalKey,
} from './signals'
export {
  emptyCache,
  loadMineCache,
  serializeCache,
  fileNeedsScan,
  upsertFile,
  pruneCache,
  diffFingerprints,
  MINE_CACHE_VERSION,
  type MineCache,
  type MineFileEntry,
  type CachedParagraph,
} from './mineCache'
export { splitParagraphs, maxSimilarity, collectMiningCandidates, type MiningOptions, type MiningResult } from './miningService'
export {
  rankCandidatesGraded,
  buildMineStatusText,
  buildMineEmptyText,
  DEFAULT_TARGET_COUNT,
  DEFAULT_MAX_LOW_CONFIDENCE,
  type GradedCandidates,
  type MineScanSummary,
} from './grading'
export {
  computeRichVeins,
  resolveVeinThresholds,
  quantile,
  DEFAULT_VEIN_THRESHOLDS,
  VEIN_AUTO_MIN_SAMPLES,
  type VeinFile,
  type Veins,
  type VeinThresholds,
  type VeinThresholdOverride,
} from './richVeins'
