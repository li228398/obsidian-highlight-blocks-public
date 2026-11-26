import {
  rankCandidates,
  MIN_CANDIDATE_SCORE,
  MIN_SCORE_WITH_STRONG,
  type ParagraphRecord,
} from '../../src/services/mining/signals'

/** 造一段：默认「很旧的文件、0 块、无反链、不相似」—— 只命中 density */
function rec(over: Partial<ParagraphRecord> = {}): ParagraphRecord {
  return {
    filePath: 'a.md',
    startLine: 1,
    endLine: 3,
    // 60 个字符：落在 density 的 50–300 区间
    text: '这是一段长度适中的正文，用来验证推荐线是否把合格的段落留下来，而不是一律过滤掉。'.repeat(2).slice(0, 60),
    fingerprint: 'fp',
    fileBlockCount: 0,
    minutesSinceEdit: 10000, // 很久没编辑 → 不命中 edit-hot
    maxBlockSimilarity: 0,
    fileBacklinks: 0,
    ...over,
  }
}

describe('矿脉推荐线（2026-10-20 召回归零修复）', () => {
  it('只有 density 的段落不入选（10 分 < 任何一条线）', () => {
    const out = rankCandidates([rec()])
    expect(out).toHaveLength(0)
  })

  it('density 10 + variant 0 = 10 分，没有强信号 → 仍不入选（variant 归 0 后更该拦掉）', () => {
    const out = rankCandidates([rec({ maxBlockSimilarity: 0.6 })])
    expect(out).toHaveLength(0)
  })

  it('cluster + density = 25 分，含强信号 → 入选（这正是原来被 30 分线误杀的）', () => {
    const out = rankCandidates([rec({ fileBlockCount: 3 })])
    expect(out).toHaveLength(1)
    expect(out[0].total).toBeGreaterThanOrEqual(MIN_SCORE_WITH_STRONG)
    expect(out[0].total).toBeLessThan(MIN_CANDIDATE_SCORE)
  })

  it('edit-hot 单信号 30 分 → 入选', () => {
    const out = rankCandidates([rec({ minutesSinceEdit: 30 })])
    expect(out).toHaveLength(1)
  })

  it('与已有块 ≥0.9 相似 → 直接排除（重复内容）', () => {
    const out = rankCandidates([rec({ minutesSinceEdit: 30, maxBlockSimilarity: 0.95 })])
    expect(out).toHaveLength(0)
  })

  it('minScore 覆盖：放宽到 10 时弱信号段落也能拿到（空态兜底用）', () => {
    const out = rankCandidates([rec({ maxBlockSimilarity: 0.6 })], { minScore: 10 })
    expect(out).toHaveLength(1)
  })

  it('单文件上限仍然生效', () => {
    const many = Array.from({ length: 10 }, (_, i) => rec({ startLine: i + 1, fileBlockCount: 3 }))
    const out = rankCandidates(many)
    expect(out.length).toBeLessThanOrEqual(6)
  })
})
