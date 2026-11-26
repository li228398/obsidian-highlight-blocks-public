/**
 * 富矿体检单测（D4，2026-10-17）
 */

import { computeRichVeins, resolveVeinThresholds, quantile, DEFAULT_VEIN_THRESHOLDS, VEIN_AUTO_MIN_SAMPLES, type VeinFile } from '../../src/services/mining/richVeins'

const NOW = 1_700_000_000_000
const DAY = 86400000

function file(over: Partial<VeinFile>): VeinFile {
  return { path: 'a.md', words: 0, blockCount: 0, mtime: NOW - 30 * DAY, backlinks: 0, ...over }
}

describe('富矿体检', () => {
  it('零摘录的长文：块数为 0 且字数达标，按字数降序', () => {
    const v = computeRichVeins([
      file({ path: 'short.md', words: 799 }),
      file({ path: 'big.md', words: 3000 }),
      file({ path: 'bigger.md', words: 5000 }),
      file({ path: 'hasBlocks.md', words: 9000, blockCount: 1 }),
    ], NOW)
    expect(v.longUntouched.map(f => f.path)).toEqual(['bigger.md', 'big.md'])
  })

  it('最近在写但摘得少：时间窗内 + 块数 ≤ 2 + 字数达标，按最近编辑降序', () => {
    const v = computeRichVeins([
      file({ path: 'today.md', words: 500, mtime: NOW - 2 * 3600_000 }),
      file({ path: 'lastWeek.md', words: 500, mtime: NOW - 6 * DAY }),
      file({ path: 'old.md', words: 500, mtime: NOW - 30 * DAY }),
      file({ path: 'tooManyBlocks.md', words: 500, mtime: NOW - DAY, blockCount: 3 }),
      file({ path: 'tooShort.md', words: 100, mtime: NOW - DAY }),
    ], NOW)
    expect(v.activeSparse.map(f => f.path)).toEqual(['today.md', 'lastWeek.md'])
  })

  it('边界值：正好等于门槛算达标（≥ / ≤）', () => {
    const v = computeRichVeins([
      file({ path: 'exact.md', words: DEFAULT_VEIN_THRESHOLDS.longWords, blockCount: 0 }),
      file({ path: 'exactActive.md', words: DEFAULT_VEIN_THRESHOLDS.activeMinWords, blockCount: DEFAULT_VEIN_THRESHOLDS.activeMaxBlocks, mtime: NOW - DEFAULT_VEIN_THRESHOLDS.activeDays * DAY }),
    ], NOW)
    expect(v.longUntouched.map(f => f.path)).toEqual(['exact.md'])
    expect(v.activeSparse.map(f => f.path)).toEqual(['exactActive.md'])
  })

  it('阈值可覆盖（改一个数就改全页）', () => {
    const v = computeRichVeins(
      [file({ path: 'x.md', words: 300 })],
      NOW,
      { ...DEFAULT_VEIN_THRESHOLDS, longWords: 200 },
    )
    expect(v.longUntouched.map(f => f.path)).toEqual(['x.md'])
  })
})

describe('富矿体检阈值自适应（HB-10）', () => {
  /** 21 个文件，字数 1000…21000 递增：P90 = 19000，P75 = 16000（无插值） */
  const bigVault = (): VeinFile[] =>
    Array.from({ length: 21 }, (_, i) => file({ path: `f${i}.md`, words: (i + 1) * 1000 }))

  it('样本足够时按字数分布取 P90 / P75，且不低于默认 800 / 400', () => {
    expect(VEIN_AUTO_MIN_SAMPLES).toBe(20)
    const { thresholds, source } = resolveVeinThresholds(bigVault())
    expect(thresholds.longWords).toBe(19000)
    expect(thresholds.activeMinWords).toBe(16000)
    expect(thresholds.activeDays).toBe(DEFAULT_VEIN_THRESHOLDS.activeDays)
    expect(thresholds.activeMaxBlocks).toBe(DEFAULT_VEIN_THRESHOLDS.activeMaxBlocks)
    expect(source).toBe('auto')
  })

  it('小库（样本不足）退回默认值，不让分位数乱跳', () => {
    const tiny = Array.from({ length: VEIN_AUTO_MIN_SAMPLES - 1 }, (_, i) =>
      file({ path: `t${i}.md`, words: 50000 + i }))
    const { thresholds, source } = resolveVeinThresholds(tiny)
    expect(thresholds.longWords).toBe(DEFAULT_VEIN_THRESHOLDS.longWords)
    expect(thresholds.activeMinWords).toBe(DEFAULT_VEIN_THRESHOLDS.activeMinWords)
    expect(source).toBe('auto')
  })

  it('设置里的正数覆盖自适应，其余字段仍走自适应', () => {
    const { thresholds, source } = resolveVeinThresholds(bigVault(), { longWords: 5000, activeDays: 3 })
    expect(thresholds.longWords).toBe(5000)
    expect(thresholds.activeDays).toBe(3)
    expect(thresholds.activeMinWords).toBe(16000)
    expect(source).toBe('manual')
  })

  it('0 / 负数 / 非数字视为「跟随自适应」', () => {
    const { thresholds, source } = resolveVeinThresholds(bigVault(), {
      longWords: 0,
      activeMinWords: -1,
      activeDays: Number.NaN,
      activeMaxBlocks: 0,
    })
    expect(thresholds.longWords).toBe(19000)
    expect(thresholds.activeMinWords).toBe(16000)
    expect(thresholds.activeDays).toBe(DEFAULT_VEIN_THRESHOLDS.activeDays)
    expect(thresholds.activeMaxBlocks).toBe(DEFAULT_VEIN_THRESHOLDS.activeMaxBlocks)
    expect(source).toBe('auto')
  })

  it('quantile 线性插值与边界', () => {
    expect(quantile([], 0.9)).toBe(0)
    expect(quantile([7], 0.5)).toBe(7)
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3)
    expect(quantile([10, 20], 0.5)).toBe(15)
  })

  it('computeRichVeins 把生效阈值与来源回传给 UI', () => {
    const { thresholds, source } = resolveVeinThresholds(bigVault(), { longWords: 5000 })
    const v = computeRichVeins(bigVault(), NOW, thresholds, source)
    expect(v.thresholds.longWords).toBe(5000)
    expect(v.thresholdSource).toBe('manual')
    // 5000 字门槛下：5000…21000 共 17 篇 0 块长文，按字数降序
    expect(v.longUntouched).toHaveLength(17)
    expect(v.longUntouched[0].path).toBe('f20.md')
    expect(v.distribution.rich).toBe(17)
    // 门槛被抬高后，1000…4000 这 4 篇落到「荒地」，不再算富矿
    expect(v.distribution.medium).toBe(0) // activeMinWords=16000 高于 longWords=5000，中段为空
    expect(v.distribution.sparse).toBe(4)
    // 手填阈值交叉（activeMinWords > longWords）也不能重复计数
    const d = v.distribution
    expect(d.rich + d.medium + d.harvested + d.sparse).toBe(d.total)
  })
})
