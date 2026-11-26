/**
 * 回复草稿 P2 使用台账 + P3 快照索引回归（2026-11-05）
 * 口径源：数据交付-给App方.md §7.6 / docs/回复草稿-方案定稿-2026-11-04.md
 */
import {
  usageEventKey, mergeUsageEvents, computeUsageStats, topUsedCards,
  buildUsageEventsForDraft, normalizeAppUsagePayload, normalizeLedger,
  type UsageEvent,
} from '../../src/services/replyUsageService'
import {
  cardSetFingerprint, draftsDigest, computePublishFingerprint, sha256Sync,
  PUBLISH_FORMAT, type SnapshotDraft,
} from '../../src/cache/snapshotContract'
import type { ReplyDraftMeta } from '../../src/services/replyDraftService'

const ev = (over: Partial<UsageEvent> = {}): UsageEvent => ({
  source: 'plugin', draftId: 'd1', cardId: 'c1', mode: 'draft', ts: 1000, ...over,
})
const meta = (cardIds: string[]): ReplyDraftMeta => ({
  draftId: 'd1', cardIds, createdAt: 1000, updatedAt: 1000,
  source: 'plugin', status: 'draft', title: '回复草稿',
})

describe('P2 · 使用事件幂等与聚合', () => {
  it('幂等键 = (source, draftId, cardId, mode)', () => {
    expect(usageEventKey(ev())).toBe('plugin|d1|c1|draft')
    expect(usageEventKey(ev({ source: 'app' }))).not.toBe(usageEventKey(ev()))
    expect(usageEventKey(ev({ mode: 'quote' }))).not.toBe(usageEventKey(ev()))
  })

  it('同一草稿同一张卡只记一次；改了再复制 / 再标记完成不重复', () => {
    const a = ev({ ts: 1000 })
    expect(mergeUsageEvents([a], [a, ev({ ts: 2000 })])).toHaveLength(1)
    expect(mergeUsageEvents([a], [ev({ draftId: 'd2' })])).toHaveLength(2)
    expect(mergeUsageEvents([a], [ev({ cardId: 'c2' })])).toHaveLength(2)
  })

  it('normalizeLedger 丢弃缺字段事件并按键去重', () => {
    const l = normalizeLedger({ events: [ev(), ev({ ts: 9 }), { draftId: 'x' }, null, 3] })
    expect(l.events).toHaveLength(1)
    expect(l.version).toBe(1)
  })

  it('usageCount 是事件条数，lastUsedAt 取最新 ts，recent30d 只数 30 天内', () => {
    const now = 2_000_000_000_000
    const events = [
      ev({ ts: now - 1000 }),
      ev({ draftId: 'd2', ts: now - 10 * 86400000 }),
      ev({ draftId: 'd3', ts: now - 40 * 86400000 }),
    ]
    const stats = computeUsageStats(events, now)
    expect(stats.c1).toEqual({ usageCount: 3, lastUsedAt: now - 1000, recent30d: 2 })
  })

  it('高频素材按次数降序，次数相同按最近使用', () => {
    const stats = computeUsageStats([
      ev({ cardId: 'a' }), ev({ cardId: 'b', ts: 2000 }), ev({ cardId: 'b', draftId: 'd2', ts: 3000 }),
    ])
    expect(topUsedCards(stats, 2).map((x) => x.cardId)).toEqual(['b', 'a'])
  })
})

describe('P2 · 定稿轻量核对（不做 diff / 哈希）', () => {
  const blocks = [
    { id: 'c1', content: '第一段原文' },
    { id: 'c2', content: '第二段原文' },
    { id: 'c3', content: '短' },
  ] as any

  it('原文还在 → 计入；被改掉 → 标疑似未用', () => {
    const r = buildUsageEventsForDraft(meta(['c1', 'c2']), '第一段原文\n\n我改写过的第二段\n', blocks, 5000)
    expect(r.events.map((e) => e.cardId)).toEqual(['c1'])
    expect(r.skippedIds).toEqual(['c2'])
  })

  it('cardIds 去重，不因重复勾选重复计数', () => {
    const r = buildUsageEventsForDraft(meta(['c1', 'c1']), '第一段原文', blocks, 5000)
    expect(r.events).toHaveLength(1)
  })

  it('短文本无法可靠判定 → 按已用计，不误标', () => {
    const r = buildUsageEventsForDraft(meta(['c3']), '完全改写了', blocks, 5000)
    expect(r.events).toHaveLength(1)
    expect(r.skippedIds).toEqual([])
  })

  it('事件不带正文、不带聚合值', () => {
    const r = buildUsageEventsForDraft(meta(['c1']), '第一段原文', blocks, 5000)
    expect(JSON.stringify(r.events)).not.toMatch(/第一段|usageCount|"text"/)
  })
})

describe('P2 · App 写回载荷（P4 预留）', () => {
  it('一条带 cardIds 的事件摊平成逐卡事件，source 固定 app', () => {
    const out = normalizeAppUsagePayload({
      schemaVersion: 1, source: 'app', events: [
        { draftId: 'app-1', cardIds: ['c2', 'c1', 'c1'], mode: 'draft', ts: 7 },
      ],
    })
    expect(out.map((e) => e.cardId)).toEqual(['c2', 'c1'])
    expect(out[0]).toEqual({ source: 'app', draftId: 'app-1', cardId: 'c2', mode: 'draft', ts: 7 })
  })

  it('版本错 / source 错 / 无 events 一律忽略；聚合值不采信', () => {
    expect(normalizeAppUsagePayload({ schemaVersion: 2, source: 'app', events: [{}] })).toEqual([])
    expect(normalizeAppUsagePayload({ schemaVersion: 1, source: 'plugin', events: [{}] })).toEqual([])
    expect(normalizeAppUsagePayload({ schemaVersion: 1, source: 'app' })).toEqual([])
    const out = normalizeAppUsagePayload({ schemaVersion: 1, source: 'app', events: [
      { draftId: 'x', cardIds: ['c1'], usageCount: 99 },
    ] })
    expect(JSON.stringify(out)).not.toMatch(/usageCount/)
  })
})

/* 样例来自 WorkBuddy产出/.../app/sample/snapshot.plugin.json（App 侧同款口径） */
const sampleDrafts: SnapshotDraft[] = [
  {
    draftId: 'plugin-sample-0001',
    cardIds: ['hl-1749615436-vgw', 'hl-1754248517-w6p8e'],
    createdAt: 1762214400000, source: 'plugin', status: 'completed',
    title: '示例回复草稿 · 论坛讨论', cardSetFp: '84e6bdc09673d38c',
  },
  {
    draftId: 'plugin-sample-0002',
    cardIds: ['hl-1749615436-vgw', 'hl-1755231436-fmv'],
    createdAt: 1762300800000, source: 'plugin', status: 'draft',
    title: '示例回复草稿 · 知乎回答', cardSetFp: '9ea84e9c9e006f05',
  },
]

describe('P3 · 快照 drafts 索引跨端口径', () => {
  it('cardSetFingerprint 与样例一致，且忽略顺序', () => {
    expect(cardSetFingerprint(sampleDrafts[0].cardIds)).toBe('84e6bdc09673d38c')
    expect(cardSetFingerprint([...sampleDrafts[0].cardIds].reverse()))
      .toBe(cardSetFingerprint(sampleDrafts[0].cardIds))
  })

  it('draftsDigest 与样例 draftsHash 完全一致', () => {
    expect(draftsDigest(sampleDrafts))
      .toBe('aa64e2607a729172d47ac3d4f637c59309d9fe22ad939572216fffcf6f9480e8')
  })

  it('draftsHash 只算不可变字段：title/status 变化不影响', () => {
    const changed = sampleDrafts.map((d) => ({ ...d, title: '改名', status: d.status === 'draft' ? 'completed' as const : 'draft' as const }))
    expect(draftsDigest(changed)).toBe(draftsDigest(sampleDrafts))
  })

  it('draftsHash 对 cardIds 与顺序之外的变化敏感', () => {
    const changed = sampleDrafts.map((d, i) => i === 0 ? { ...d, cardIds: ['hl-x'] } : d)
    expect(draftsDigest(changed)).not.toBe(draftsDigest(sampleDrafts))
  })

  it('空索引也有确定哈希，且与 sha256Sync("") 一致', () => {
    expect(draftsDigest([])).toBe(sha256Sync(''))
  })

  it('结构新增后 PUBLISH_FORMAT 已递增，保证旧镜像会被重写一次', () => {
    expect(PUBLISH_FORMAT).toBe(3)
  })

  it('发布指纹纳入 draftsHash：只新建草稿也会触发重写', () => {
    const base = { blocks: [], docs: [], includeDocs: true, contextLines: 3 }
    expect(computePublishFingerprint({ ...base, draftsHash: 'a' }))
      .not.toBe(computePublishFingerprint({ ...base, draftsHash: 'b' }))
    expect(computePublishFingerprint({ ...base, draftsHash: '' }))
      .toBe(computePublishFingerprint(base))
  })
})
