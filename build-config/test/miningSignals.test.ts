/**
 * 矿脉 D1 单测（2026-10-17）
 * 运行：cd build-config && npx jest mining
 */

import {
  normalizeParagraph,
  paragraphFingerprint,
  isCandidateWorthy,
  MIN_CANDIDATE_CHARS,
} from '../../src/services/mining/fingerprint'
import {
  scoreParagraph,
  rankCandidates,
  rankCandidatesBoth,
  DUPLICATE_SIMILARITY,
  MIN_CANDIDATE_SCORE,
  SIGNAL_WEIGHTS,
  MAX_PER_FILE,
  type ParagraphRecord,
} from '../../src/services/mining/signals'

function rec(over: Partial<ParagraphRecord> = {}): ParagraphRecord {
  return {
    filePath: 'a.md',
    startLine: 1,
    endLine: 3,
    text: 'x'.repeat(80),
    fingerprint: 'fp',
    fileBlockCount: 0,
    minutesSinceEdit: 1e9,
    maxBlockSimilarity: 0,
    fileBacklinks: 0,
    ...over,
  }
}

describe('段落指纹', () => {
  it('归一化会压缩空白、去标点', () => {
    expect(normalizeParagraph('  你好，  世界！ ')).toBe('你好世界')
  })

  it('同样内容指纹一致（空白/标点差异不影响）', () => {
    const a = paragraphFingerprint('这是第一段话，用来测试指纹稳定性。')
    const b = paragraphFingerprint('这是第一段话  用来测试指纹稳定性')
    expect(a).toBe(b)
    expect(a).not.toBe('')
  })

  it('中间插入内容不影响指纹（头尾未变）', () => {
    const base = '开头'.padEnd(60, '甲') + '中间'.padEnd(40, '乙') + '结尾'.padEnd(30, '丙')
    const edited = '开头'.padEnd(60, '甲') + '插入一段完全不同的内容'.padEnd(40, '丁') + '结尾'.padEnd(30, '丙')
    expect(paragraphFingerprint(edited)).toBe(paragraphFingerprint(base))
  })

  it('头或尾变了 → 指纹变', () => {
    const a = paragraphFingerprint('开头不同'.padEnd(60, '甲') + '结尾'.padEnd(30, '丙'))
    const b = paragraphFingerprint('开头'.padEnd(60, '甲') + '结尾也改了'.padEnd(30, '丙'))
    expect(a).not.toBe(b)
  })

  it('冒号收尾的引导句不算候选（摘出来只有半句话）', () => {
    expect(isCandidateWorthy('分权改革后的影响主要有三个方面：')).toBe(false)
    expect(isCandidateWorthy(
      '分权改革后的影响主要有三个方面：中央与地方的事权划分发生根本变化，地方自治权限显著扩张，中央对地方的强制性干预明显减少。',
    )).toBe(true)
  })

  it('空文本返回空串；长度不足不作为候选', () => {
    expect(paragraphFingerprint('   ')).toBe('')
    expect(isCandidateWorthy('短')).toBe(false)
    expect(isCandidateWorthy('x'.repeat(MIN_CANDIDATE_CHARS))).toBe(true)
  })
})

describe('信号打分', () => {
  it('最近编辑 + 高亮少 → 命中 edit-hot-sparse', () => {
    const hits = scoreParagraph(rec({ minutesSinceEdit: 30, fileBlockCount: 1 }))
    expect(hits.map(h => h.key)).toContain('edit-hot-sparse')
  })

  it('反链密集 + 高亮少 → 命中 backlink-dense-sparse', () => {
    const hits = scoreParagraph(rec({ fileBacklinks: 5, fileBlockCount: 1 }))
    expect(hits.map(h => h.key)).toContain('backlink-dense-sparse')
  })

  it('高产文件 → 命中 cluster', () => {
    expect(scoreParagraph(rec({ fileBlockCount: 4 })).map(h => h.key)).toContain('cluster')
  })

  it('像但不是 → 命中 variant；≥0.9 视为重复不进候选', () => {
    expect(scoreParagraph(rec({ maxBlockSimilarity: 0.5 })).map(h => h.key)).toContain('variant')
    expect(rankCandidates([rec({ maxBlockSimilarity: DUPLICATE_SIMILARITY })])).toHaveLength(0)
  })

  it('低于推荐线不推', () => {
    const list = rankCandidates([rec({ minutesSinceEdit: 1e9, fileBlockCount: 0 })])
    expect(list).toHaveLength(0)
  })

  it('弱信号不再过线：变体 0.4 不算、长度不计分时总分低于推荐线', () => {
    // 0.4 的重合度在中文里只是同主题词面重合，不该提示"变体"
    expect(scoreParagraph(rec({ maxBlockSimilarity: 0.4 })).map(h => h.key)).not.toContain('variant')
    // 只有长度信号（10 分）时不够 30 分的推荐线
    expect(rankCandidates([rec({ text: 'x'.repeat(120) })])).toHaveLength(0)
  })

  it('单文件最多推 MAX_PER_FILE 条，避免一个文件刷屏', () => {
    const many = Array.from({ length: MAX_PER_FILE + 4 }, (_, i) =>
      rec({ filePath: 'same.md', startLine: i * 10 + 1, minutesSinceEdit: 30, fileBlockCount: 1 }))
    const list = rankCandidates(many)
    expect(list).toHaveLength(MAX_PER_FILE)
    expect(list.every(c => c.record.filePath === 'same.md')).toBe(true)
  })

  it('分数高的排前面，且总分封顶 100', () => {
    const list = rankCandidates([
      rec({ filePath: 'low.md', minutesSinceEdit: 30, fileBlockCount: 1 }),
      rec({
        filePath: 'high.md',
        minutesSinceEdit: 10,
        fileBlockCount: 1,
        fileBacklinks: 5,
        maxBlockSimilarity: 0.5,
      }),
    ])
    expect(list.length).toBeGreaterThan(0)
    expect(list[0].record.filePath).toBe('high.md')
    expect(Math.max(...list.map(c => c.total))).toBeLessThanOrEqual(100)
    expect(list.every(c => c.total >= MIN_CANDIDATE_SCORE)).toBe(true)
  })
})

describe('rankCandidatesBoth（一遍算分拿两组，替代旧两次 rankCandidates）', () => {
  const key = (c: { record: ParagraphRecord }) => `${c.record.filePath}|${c.record.startLine}`

  it('与旧的两次调用结果完全一致', () => {
    const records = [
      rec({ filePath: 'a.md', startLine: 1, minutesSinceEdit: 30, fileBlockCount: 1 }),
      rec({ filePath: 'a.md', startLine: 20, minutesSinceEdit: 30, fileBlockCount: 1 }),
      rec({ filePath: 'b.md', startLine: 5, text: 'x'.repeat(120) }),          // 只有长度信号：过低
      rec({ filePath: 'c.md', startLine: 7, minutesSinceEdit: 1e9, fileBlockCount: 0 }), // 全弱
      rec({ filePath: 'd.md', startLine: 9, maxBlockSimilarity: DUPLICATE_SIMILARITY }), // 重复
      rec({ filePath: 'e.md', startLine: 11, minutesSinceEdit: 10, fileBacklinks: 5, fileBlockCount: 1, maxBlockSimilarity: 0.5 }),
    ]
    const both = rankCandidatesBoth(records)

    // 旧实现：两遍 rankCandidates + picked 集合事后过滤
    const oldMain = rankCandidates(records)
    const oldRelaxed = rankCandidates(records, { minScore: 10 })
    const picked = new Set(oldMain.map(key))
    const oldNear = oldRelaxed.filter(c => !picked.has(key(c))).slice(0, 20)

    expect(both.candidates.map(key)).toEqual(oldMain.map(key))
    expect(both.nearMiss.map(key)).toEqual(oldNear.map(key))
  })

  it('nearMiss 不含已入选项，且默认最多 20 条', () => {
    const records = Array.from({ length: 40 }, (_, i) =>
      rec({ filePath: `f${i}.md`, startLine: i + 1, text: 'x'.repeat(120) })) // 只有长度信号 → 过低但 ≥10
    const both = rankCandidatesBoth(records)
    expect(both.candidates).toHaveLength(0)
    expect(both.nearMiss.length).toBeLessThanOrEqual(20)
    expect(both.nearMiss.every(c => c.total >= 10)).toBe(true)
  })

  it('单文件上限对两组同时生效', () => {
    const many = Array.from({ length: MAX_PER_FILE + 4 }, (_, i) =>
      rec({ filePath: 'same.md', startLine: i * 10 + 1, minutesSinceEdit: 30, fileBlockCount: 1 }))
    const both = rankCandidatesBoth(many)
    expect(both.candidates).toHaveLength(MAX_PER_FILE)
    const perFile = new Map<string, number>()
    for (const c of both.candidates) perFile.set(c.record.filePath, (perFile.get(c.record.filePath) ?? 0) + 1)
    expect(perFile.get('same.md')).toBe(MAX_PER_FILE)
  })
})

describe('textLength（v4 起缓存不存正文，打分改用字符数）', () => {
  it('只有 textLength、没有 text 时，打分与带正文完全一致', () => {
    const withText = scoreParagraph(rec({ text: 'x'.repeat(120) }))
    const lenOnly = scoreParagraph(rec({ text: '', textLength: 120 }))
    expect(lenOnly).toEqual(withText)
    expect(lenOnly.map(h => h.key)).toContain('density')
  })

  it('text 与 textLength 冲突时以 text 现算为准（存疑时正文更可信）', () => {
    const hits = scoreParagraph(rec({ text: 'x'.repeat(60), textLength: 999 }))
    expect(hits.find(h => h.key === 'density')?.reason).toContain('60 字')
  })

  it('textLength 缺省时退回 text 现算（老调用方不受影响）', () => {
    expect(scoreParagraph(rec({ text: 'x'.repeat(120) }))).toEqual(scoreParagraph(rec({ text: 'x'.repeat(120), textLength: 120 })))
  })
})

describe('T4 · variant 只作核对角标（2026-11-10）', () => {
  it('命中 variant 但不计推荐分', () => {
    const hits = scoreParagraph(rec({ maxBlockSimilarity: 0.6 }))
    const v = hits.find(h => h.key === 'variant')
    expect(v).toBeDefined()
    expect(v!.score).toBe(0)
    expect(SIGNAL_WEIGHTS.variant).toBe(0)
    expect(hits.reduce((s, h) => s + h.score, 0)).toBe(10)
  })
})
