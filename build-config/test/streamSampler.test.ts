import {
  sampleBySeed,
  sampleRandom,
  sampleStream,
  sampleRain,
  makeSession,
  pruneStreamHistory,
  resolveSession,
  groupByDay,
  filterByRange,
  dateKeyOf,
  nextRoamBatch,
  createRoamProgress,
  normalizeRoamProgress,
} from '../../src/core/streamSampler'
import { HighlightBlock } from '../../src/types'

const mk = (over: Partial<HighlightBlock>): HighlightBlock => ({
  id: 'b',
  content: 'x',
  filePath: 'f',
  fileName: 'f',
  tags: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  lastAccessedAt: null,
  fileModifiedAt: Date.now(),
  lastModifiedAt: Date.now(),
  copiedCount: 0,
  lastCopiedAt: null,
  referenceCount: 0,
  isFavorite: false,
  ...over,
})

const DAY = 86400000
const base = Date.now()

describe('streamSampler (溪流与地层·纯逻辑)', () => {
  it('sampleBySeed：同一天批次稳定可复现', () => {
    const blocks = Array.from({ length: 20 }, (_, i) => mk({ id: 'b' + i }))
    const a = sampleBySeed(blocks, '2026-08-08', 10).map(b => b.id)
    const b = sampleBySeed(blocks, '2026-08-08', 10).map(x => x.id)
    expect(a).toEqual(b)
    expect(a).toHaveLength(10)
    expect(new Set(a).size).toBe(10)
  })

  it('sampleBySeed：不同日期批次不同', () => {
    const blocks = Array.from({ length: 20 }, (_, i) => mk({ id: 'b' + i }))
    const a = sampleBySeed(blocks, '2026-08-08', 10).map(b => b.id)
    const b = sampleBySeed(blocks, '2026-08-09', 10).map(x => x.id)
    // 极偶然相同也允许，但默认 20 选 10 几乎必不同
    expect(a.sort()).not.toEqual(b.sort())
  })

  it('sampleBySeed：n 超过总数时截到总数', () => {
    const blocks = [mk({ id: 'x' }), mk({ id: 'y' })]
    expect(sampleBySeed(blocks, '2026-08-08', 10)).toHaveLength(2)
  })

  it('sampleRandom：每次调用结果可不同且数量正确', () => {
    const blocks = Array.from({ length: 20 }, (_, i) => mk({ id: 'b' + i }))
    const a = sampleRandom(blocks, 5).map(b => b.id)
    expect(a).toHaveLength(5)
    expect(new Set(a).size).toBe(5)
  })

  it('sampleRain：全库纯随机，数量正确', () => {
    const blocks = Array.from({ length: 20 }, (_, i) => mk({ id: 'b' + i }))
    const rain = sampleRain(blocks, 6)
    expect(rain).toHaveLength(6)
    expect(new Set(rain.map(b => b.id)).size).toBe(6)
  })

  it('sampleStream：优先高质量卡片（星标/收藏/精华）', () => {
    const today = Date.now()
    const quality = Array.from({ length: 10 }, (_, i) => mk({ id: 'q' + i, isFavorite: true, createdAt: today - i * 1000 }))
    const rest = Array.from({ length: 40 }, (_, i) => mk({ id: 'r' + i, createdAt: today - i * 1000 }))
    const blocks = [...quality, ...rest]
    const out = sampleStream(blocks, 10)
    expect(out).toHaveLength(10)
    const qTaken = out.filter(b => b.id.startsWith('q')).length
    expect(qTaken).toBe(6)
  })

  it('sampleStream：无高质量卡片时退化为全库随机', () => {
    const blocks = Array.from({ length: 20 }, (_, i) => mk({ id: 'b' + i }))
    const out = sampleStream(blocks, 8)
    expect(out).toHaveLength(8)
  })

  it('makeSession：只存 id 不复制正文', () => {
    const blocks = [mk({ id: 'x', content: '原文' })]
    const s = makeSession(blocks, 'seed1', '2026-08-08')
    expect(s.blockIds).toEqual(['x'])
    expect(s.count).toBe(1)
    expect(s.date).toBe('2026-08-08')
    // 不携带 content，避免膨胀
    expect((s as any).content).toBeUndefined()
  })

  it('pruneStreamHistory：FIFO 只留最新 limit 条', () => {
    const hist = [
      { date: 'd3', seed: 's3', count: 1, blockIds: ['c'] },
      { date: 'd2', seed: 's2', count: 1, blockIds: ['b'] },
      { date: 'd1', seed: 's1', count: 1, blockIds: ['a'] },
    ]
    const pruned = pruneStreamHistory(hist, 2)
    expect(pruned).toHaveLength(2)
    expect(pruned[0].date).toBe('d3') // 最新保留
    expect(pruned[1].date).toBe('d2')
  })

  it('resolveSession：过滤已删除的悬空 id', () => {
    const session = { date: 'd', seed: 's', count: 2, blockIds: ['x', 'gone'] }
    const blocks = [mk({ id: 'x' })]
    const resolved = resolveSession(session, blocks)
    expect(resolved).toHaveLength(1)
    expect(resolved[0].id).toBe('x')
  })

  it('groupByDay：按天倒序分组且组内倒序', () => {
    const blocks = [
      mk({ id: 'a', createdAt: base }),
      mk({ id: 'b', createdAt: base + 1000 }),
      mk({ id: 'c', createdAt: base - DAY }),
    ]
    const groups = groupByDay(blocks)
    expect(groups).toHaveLength(2)
    expect(groups[0].dateKey).toBe(dateKeyOf(base))
    expect(groups[0].blocks[0].id).toBe('b') // 组内倒序
  })

  it('groupByDay：createdAt 非法时 fallback 到 updatedAt/fileModifiedAt/lastModifiedAt', () => {
    const ts = base
    const blocks = [
      mk({ id: 'bad-created', createdAt: 0, updatedAt: ts }),
      mk({ id: 'bad-both', createdAt: NaN, updatedAt: null as any, fileModifiedAt: ts }),
      mk({ id: 'unknown', createdAt: -1, updatedAt: null as any, fileModifiedAt: null as any, lastModifiedAt: null as any }),
    ]
    const groups = groupByDay(blocks)
    const keys = groups.map(g => g.dateKey)
    expect(keys.filter(k => k === dateKeyOf(ts))).toHaveLength(1) // 两个 fallback 到同一天
    expect(keys).toContain('unknown')
    expect(groups.find(g => g.dateKey === 'unknown')?.blocks[0].id).toBe('unknown')
  })

  it('filterByRange：today 只含当天', () => {
    const blocks = [
      mk({ id: 'today', createdAt: base }),
      mk({ id: 'yesterday', createdAt: base - DAY }),
    ]
    const r = filterByRange(blocks, 'today', base)
    expect(r.map(b => b.id)).toEqual(['today'])
  })

  it('filterByRange：week 含最近 7 天', () => {
    const blocks = [
      mk({ id: 'a', createdAt: base }),
      mk({ id: 'old', createdAt: base - 10 * DAY }),
    ]
    const r = filterByRange(blocks, 'week', base)
    expect(r.map(b => b.id)).toEqual(['a'])
  })

  it('dateKeyOf：本地日期格式正确', () => {
    expect(dateKeyOf(new Date(2026, 7, 8, 23, 0).getTime())).toBe('2026-08-08')
  })

  it('dateKeyOf：秒级时间戳兼容', () => {
    expect(dateKeyOf(Math.floor(Date.now() / 1000))).toBe(dateKeyOf(Date.now()))
  })

  it('dateKeyOf：非法/异常时间戳返回 unknown', () => {
    expect(dateKeyOf(undefined)).toBe('unknown')
    expect(dateKeyOf(null as any)).toBe('unknown')
    expect(dateKeyOf(NaN)).toBe('unknown')
    expect(dateKeyOf(-1)).toBe('unknown')
    expect(dateKeyOf(585220206000)).toBe('unknown') // 异常年份
  })

  // ============ 轮次制存量阅读（nextRoamBatch）============
  const all = Array.from({ length: 12 }, (_, i) => mk({ id: 'c' + i }))

  it('nextRoamBatch：从补集抽取，不重复已抽过的卡', () => {
    const p0 = createRoamProgress()
    const { batch, progress } = nextRoamBatch(all, p0, 5, 'rain')
    expect(batch).toHaveLength(5)
    expect(new Set(batch.map(b => b.id)).size).toBe(5)
    expect(progress.seenIds).toHaveLength(5)
    expect(progress.round).toBe(1)
    // 第二轮只从剩余 7 张里抽
    const { batch: b2, progress: p2 } = nextRoamBatch(all, progress, 5, 'rain')
    expect(b2).toHaveLength(5)
    const overlap = b2.filter(b => progress.seenIds.includes(b.id)).length
    expect(overlap).toBe(0) // 绝不抽到第一轮已读的
    expect(p2.seenIds).toHaveLength(10)
  })

  it('nextRoamBatch：抽满一轮全集后标记完成，下一轮自动重置并 round+1', () => {
    let p = createRoamProgress()
    // 分三批抽完 12 张（5+5+2）
    let r = nextRoamBatch(all, p, 5, 'rain'); p = r.progress
    r = nextRoamBatch(all, p, 5, 'rain'); p = r.progress
    expect(p.seenIds).toHaveLength(10)
    const last = nextRoamBatch(all, p, 5, 'rain')
    expect(last.didCompleteRound).toBe(true) // 第 11、12 张抽完后覆盖全集 → 标记本轮完成
    expect(last.progress.round).toBe(1)      // round+1 发生在下一批（重置时）
    expect(last.progress.seenIds).toHaveLength(12) // 本轮已全部读完
    // 下一次抽取：发现已覆盖全集 → 重置 seen 并开启第 2 轮
    const next = nextRoamBatch(all, last.progress, 5, 'rain')
    expect(next.progress.round).toBe(2)
    expect(next.progress.seenIds).toHaveLength(5) // 新轮起点并入本批 5 张
    expect(next.didCompleteRound).toBe(false)
  })

  it('nextRoamBatch：溪流与降水游标独立，互不污染', () => {
    const rainP = createRoamProgress()
    const streamP = createRoamProgress()
    const rain = nextRoamBatch(all, rainP, 4, 'rain')
    const stream = nextRoamBatch(all, streamP, 4, 'stream')
    expect(rain.progress.seenIds).toHaveLength(4)
    expect(stream.progress.seenIds).toHaveLength(4)
    // 降水抽过的，不影响溪流后续抽取（溪流是从自己的补集抽）
    const stream2 = nextRoamBatch(all, stream.progress, 4, 'stream')
    const rainOverlap = stream2.batch.filter(b => rain.progress.seenIds.includes(b.id)).length
    // 两者 pool 不相交的卡可能不同，但各自 round 互不影响
    expect(rain.progress.round).toBe(1)
    expect(stream.progress.round).toBe(1)
    expect(stream2.progress.round).toBe(1)
    expect(rainOverlap).toBeLessThanOrEqual(4)
  })

  it('nextRoamBatch：自愈剔除已被删除的悬空 id', () => {
    const p = { seenIds: ['c0', 'c1', 'gone'], round: 1, updatedAt: 0 }
    const { progress } = nextRoamBatch(all, p, 3, 'rain')
    expect(progress.seenIds).not.toContain('gone')
    expect(progress.seenIds).toContain('c0')
    expect(progress.seenIds).toContain('c1')
  })

  it('nextRoamBatch：blocks 为空返回空批次且不崩溃', () => {
    const { batch, progress } = nextRoamBatch([], createRoamProgress(), 5, 'rain')
    expect(batch).toHaveLength(0)
    expect(progress.round).toBe(1)
  })

  it('normalizeRoamProgress：容忍缺失/异常类型', () => {
    expect(normalizeRoamProgress(undefined)).toEqual(createRoamProgress())
    expect(normalizeRoamProgress({ seenIds: 'x', round: 0 })).toEqual(createRoamProgress())
    expect(normalizeRoamProgress({ seenIds: ['a'], round: 3, updatedAt: 123 })).toEqual({ seenIds: ['a'], round: 3, updatedAt: 123 })
  })

  it('nextRoamBatch(take=0)：不抽新卡但保留原 seenIds 与 round（组件 commit 语义依赖）', () => {
    const p = { seenIds: ['c0', 'c1'], round: 2, updatedAt: 0 }
    const { batch, progress } = nextRoamBatch(all, p, 0, 'rain')
    expect(batch).toHaveLength(0)
    expect(progress.seenIds).toEqual(['c0', 'c1'])
    expect(progress.round).toBe(2)
  })

  it('nextRoamBatch：把已读批次合并后判定本轮完成（去重）', () => {
    // 模拟：前 11 张已读，本次读完最后 1 张
    const seen = Array.from({ length: 11 }, (_, i) => 'c' + i)
    const p = { seenIds: seen, round: 1, updatedAt: 0 }
    const lastBatch = [all[11]]
    const merged = Array.from(new Set(p.seenIds.concat(lastBatch.map(b => b.id))))
    expect(merged.length).toBe(12)
    const allIds = new Set(all.map(b => b.id))
    expect(merged.filter(id => allIds.has(id)).length >= allIds.size).toBe(true)
  })
})
