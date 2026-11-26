/**
 * HB-01 / HB-07-09 回归单测（2026-11-11 P0 第二批）
 *
 * 重点是「默认候选恒 0」这个用户可见故障：
 * 2026-11-10 把 variant 权重归零后，普通段落只剩 density 10 分，
 * 30 分刚性线会把一整库段落全部筛掉 —— 必须靠低置信兜底才能默认有内容。
 */
import {
  rankCandidatesGraded,
  buildMineStatusText,
  buildMineEmptyText,
  DEFAULT_TARGET_COUNT,
} from '../../src/services/mining/grading'
import { MIN_CANDIDATE_SCORE, type ParagraphRecord } from '../../src/services/mining/signals'

function rec(over: Partial<ParagraphRecord> = {}): ParagraphRecord {
  return {
    filePath: 'notes/a.md',
    startLine: 1,
    endLine: 2,
    text: 'x'.repeat(100), // 50–300 字 → 命中 density（10 分）
    textLength: 100,
    fingerprint: 'fp-a',
    fileBlockCount: 0,
    minutesSinceEdit: 10000, // 远超 120 分钟，不命中 edit-hot-sparse
    maxBlockSimilarity: 0,
    fileBacklinks: 0,
    ...over,
  }
}

describe('rankCandidatesGraded：默认必须有内容', () => {
  test('只有 density 10 分的段落过不了推荐线，但会作为低置信补足', () => {
    const records = Array.from({ length: 8 }, (_, i) => rec({
      filePath: `notes/f${i}.md`,
      fingerprint: `fp-${i}`,
      startLine: i + 1,
    }))
    const r = rankCandidatesGraded(records)
    expect(r.recommended).toHaveLength(0)
    expect(r.lowConfidence.length).toBeGreaterThan(0)
    expect(r.lowConfidence.length).toBe(Math.min(8, DEFAULT_TARGET_COUNT))
    expect(r.effectiveLine).toBe(10)
  })

  test('过线候选优先，且低置信不与推荐重复', () => {
    const strong = rec({
      filePath: 'notes/hot.md',
      fingerprint: 'fp-strong',
      fileBlockCount: 3, // cluster 15 + density 10 = 25 ≥ 强信号线 20
      maxBlockSimilarity: 0.1,
    })
    const weak = rec({ filePath: 'notes/weak.md', fingerprint: 'fp-weak' })
    const r = rankCandidatesGraded([strong, weak])

    expect(r.recommended).toHaveLength(1)
    expect(r.recommended[0].record.fingerprint).toBe('fp-strong')
    expect(r.lowConfidence.map(c => c.record.fingerprint)).not.toContain('fp-strong')
    expect(r.aboveLineCount).toBe(1)
  })

  test('过线数已达目标时不再补低置信', () => {
    const records = Array.from({ length: DEFAULT_TARGET_COUNT + 2 }, (_, i) => rec({
      filePath: `notes/s${i}.md`,
      fingerprint: `fp-s${i}`,
      fileBlockCount: 3, // 每条都 25 分，过强信号线
    }))
    const r = rankCandidatesGraded(records)
    expect(r.recommended.length).toBeGreaterThanOrEqual(DEFAULT_TARGET_COUNT)
    expect(r.lowConfidence).toHaveLength(0)
    expect(r.effectiveLine).toBe(MIN_CANDIDATE_SCORE)
  })

  test('与已有高亮块重复（≥0.9）的段落两组都不进', () => {
    const dup = rec({ fingerprint: 'fp-dup', maxBlockSimilarity: 0.95 })
    const r = rankCandidatesGraded([dup])
    expect(r.recommended).toHaveLength(0)
    expect(r.lowConfidence).toHaveLength(0)
    expect(r.scoredCount).toBe(0)
  })

  test('零信号段落（长度不在 50–300）不占低置信额度', () => {
    const tooShort = rec({ fingerprint: 'fp-short', text: 'x'.repeat(10), textLength: 10 })
    const ok = rec({ fingerprint: 'fp-ok', filePath: 'notes/ok.md' })
    const r = rankCandidatesGraded([tooShort, ok])
    const fps = r.lowConfidence.map(c => c.record.fingerprint)
    expect(fps).toContain('fp-ok')
    expect(fps).not.toContain('fp-short')
  })

  test('同一文件不超过 perFileLimit 条', () => {
    const records = Array.from({ length: 10 }, (_, i) => rec({
      filePath: 'notes/same.md',
      fingerprint: `fp-same-${i}`,
      startLine: i + 1,
    }))
    const r = rankCandidatesGraded(records, { perFileLimit: 2 })
    expect(r.recommended.length + r.lowConfidence.length).toBeLessThanOrEqual(2)
  })
})

const summary = {
  total: 608,
  covered: 608,
  scanned: 2,
  skipped: 606,
  paragraphs: 11616,
  shown: 12,
  recommended: 0,
  aboveLineCount: 0,
  effectiveLine: 10,
}

describe('buildMineStatusText：三处统计口径一致', () => {
  test('全库覆盖时说「全库」，并说明缓存段落同样参与打分', () => {
    const { text, detail } = buildMineStatusText(summary, false)
    expect(text).toContain('全库 608 个文件')
    expect(text).toContain('读盘 2 / 复用缓存 606')
    expect(text).toContain('候选 12 条')
    expect(text).toContain('低置信 12')
    expect(detail).toContain('缓存段落同样参与打分')
  })

  test('未覆盖全库时如实显示覆盖比', () => {
    const { text } = buildMineStatusText({ ...summary, covered: 300 }, false)
    expect(text).toContain('覆盖 300/608 个文件')
    expect(text).not.toContain('只覆盖最近编辑的')
  })

  test('移动端压成一行但仍带低置信数', () => {
    const { text } = buildMineStatusText(summary, true)
    expect(text).toBe('608/608 篇 · 候选 12 条（低置信 12）')
  })

  test('没有低置信时在详情里标明刚性推荐线', () => {
    const { detail } = buildMineStatusText({
      ...summary, shown: 3, recommended: 3, aboveLineCount: 3, effectiveLine: MIN_CANDIDATE_SCORE,
    }, false)
    expect(detail).toContain(`推荐线 ${MIN_CANDIDATE_SCORE} 分`)
  })
})

describe('buildMineEmptyText：说清为什么空 + 下一步', () => {
  test('未扫描时给等待文案', () => {
    expect(buildMineEmptyText(null).title).toContain('正在准备扫描')
  })

  test('扫描后给出识别段数、过线数与下一步', () => {
    const { title, sub } = buildMineEmptyText({ ...summary, shown: 0, recommended: 0 })
    expect(title).toContain('没有可推荐')
    expect(sub).toContain('覆盖 608/608 个文件')
    expect(sub).toContain('识别 11616 段')
    expect(sub).toContain('富矿体检')
  })
})

describe('推荐线三档（HB-12 阶段二）', () => {
  /** 8 段只有 density 10 分的普通段落：过不了 30 分线，只能靠低置信补 */
  const weak = () => Array.from({ length: 8 }, (_, i) => rec({
    filePath: `notes/w${i}.md`,
    fingerprint: `fp-w${i}`,
    startLine: i + 1,
  }))

  test('严格档（maxLowConfidence=0）不补低置信：空列表是预期结果', () => {
    const r = rankCandidatesGraded(weak(), { maxLowConfidence: 0 })
    expect(r.recommended).toHaveLength(0)
    expect(r.lowConfidence).toHaveLength(0)
    // 没补低置信时展示线回到刚性推荐线，状态行才能说「推荐线 30 分」
    expect(r.effectiveLine).toBe(MIN_CANDIDATE_SCORE)
  })

  test('严格档下过线候选照常显示', () => {
    const strong = rec({ filePath: 'notes/hot.md', fingerprint: 'fp-strong', fileBlockCount: 3, maxBlockSimilarity: 0.1 })
    const r = rankCandidatesGraded([strong, ...weak()], { maxLowConfidence: 0 })
    expect(r.recommended).toHaveLength(1)
    expect(r.lowConfidence).toHaveLength(0)
  })

  test('宽松档（targetCount 30 / maxLow 40）把 8 条全补出来', () => {
    const r = rankCandidatesGraded(weak(), { targetCount: 30, maxLowConfidence: 40 })
    expect(r.lowConfidence).toHaveLength(8)
  })

  test('均衡档（默认）只补到 12 条以内', () => {
    const r = rankCandidatesGraded(weak())
    expect(r.lowConfidence).toHaveLength(8) // 只有 8 条可补，未触上限
    const many = Array.from({ length: 30 }, (_, i) => rec({ filePath: `notes/m${i}.md`, fingerprint: `fp-m${i}`, startLine: i + 1 }))
    expect(rankCandidatesGraded(many).lowConfidence).toHaveLength(DEFAULT_TARGET_COUNT)
  })
})
