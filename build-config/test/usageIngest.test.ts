/**
 * P4 · App 使用事件离线信封合并回归（2026-11-05）
 * 口径：数据交付-给App方.md §7.6 §2 / §5；写盘形状与 App 导出的 hlb-usage-*.json 对齐。
 */
import {
  scanAndIngestAppUsage, USAGE_IN_DIR, USAGE_ACK_DIR, USAGE_CONFLICT_DIR,
} from '../../src/services/usageIngestService'
import {
  isUsageFileName, parseUsageEnvelope, splitUsageByDeleted, makeUsageAck,
  loadUsageLedger, type UsageEvent,
} from '../../src/services/replyUsageService'

const F1 = 'hlb-usage-20261105-1234abcd.json'
const F2 = 'hlb-usage-20261105-aaaaaaaa.json'
const F3 = 'hlb-usage-20261105-bbbbbbbb.json'

function envelope(events: any[], over: any = {}) {
  return JSON.stringify({ schemaVersion: 1, exportedAt: 100, source: 'app', events, ...over })
}

function mockPlugin() {
  const files = new Map<string, string>()
  const dirs = new Set<string>()
  const adapter = {
    // 有子文件就视为目录存在（贴近真实 adapter：目录不显式登记也能列内容）
    exists: async (p: string) => dirs.has(p) || files.has(p) ||
      Array.from(files.keys()).some((f) => f.startsWith(p + '/')),
    list: async (p: string) => ({
      files: Array.from(files.keys()).filter((f) => f.startsWith(p + '/')),
      folders: Array.from(dirs).filter((d) => d.startsWith(p + '/')),
    }),
    read: async (p: string) => {
      const v = files.get(p)
      if (v === undefined) throw new Error('ENOENT ' + p)
      return v
    },
    write: async (p: string, v: string) => { files.set(p, v) },
    mkdir: async (p: string) => { dirs.add(p) },
  }
  const plugin: any = {
    app: { vault: { adapter, configDir: '.obsidian' } },
    manifest: { id: 'test-plugin' },
  }
  return { plugin, files, dirs, adapter }
}

const ackOf = (files: Map<string, string>, name: string) =>
  JSON.parse(files.get(`${USAGE_ACK_DIR}/${name}`) || '{}')

describe('P4 · 信封解析纯函数', () => {
  it('只认 hlb-usage-<YYYYMMDD>-<8位hash>.json，忽略别的文件', () => {
    expect(isUsageFileName(F1)).toBe(true)
    expect(isUsageFileName('高亮块镜像/usage/' + F1)).toBe(true)
    expect(isUsageFileName('notes.md')).toBe(false)
    expect(isUsageFileName('hlb-usage-20261105-ABCD1234.json')).toBe(false)
    expect(isUsageFileName('hlb-usage-20261105-123.json')).toBe(false)
  })

  it('外层 schema 严格校验：版本 / source / events 任一不对就整份拒收', () => {
    expect(parseUsageEnvelope({ schemaVersion: 2, source: 'app', events: [] }).reason).toMatch(/schemaVersion/)
    expect(parseUsageEnvelope({ schemaVersion: 1, source: 'plugin', events: [] }).reason).toMatch(/source/)
    expect(parseUsageEnvelope({ schemaVersion: 1, source: 'app' }).reason).toMatch(/events/)
    expect(parseUsageEnvelope(null).reason).toMatch(/不是 JSON 对象/)
  })

  it('cardIds 展开成逐卡事件，去重且 mode 归一', () => {
    const r = parseUsageEnvelope({
      schemaVersion: 1, source: 'app',
      events: [{ draftId: 'app-1', cardIds: ['c2', 'c1', 'c2'], mode: 'draft', ts: 7 }],
    })
    expect(r.ok).toBe(true)
    expect(r.events.map((e) => e.cardId)).toEqual(['c2', 'c1'])
    expect(r.events[0]).toEqual({ source: 'app', draftId: 'app-1', cardId: 'c2', mode: 'draft', ts: 7 })
  })

  it('坏事件不阻断整份文件，单独挑出来写 conflict', () => {
    const r = parseUsageEnvelope({
      schemaVersion: 1, source: 'app',
      events: [{ draftId: 'app-1', cardIds: ['c1'], ts: 7 }, { draftId: '', cardIds: ['c2'] }, null],
    })
    expect(r.ok).toBe(true)
    expect(r.events).toHaveLength(1)
    expect(r.invalid).toHaveLength(2)
  })

  it('失效事件按删除集合拆开，不静默丢弃', () => {
    const events: UsageEvent[] = [
      { source: 'app', draftId: 'd', cardId: 'c1', mode: 'draft', ts: 1 },
      { source: 'app', draftId: 'd', cardId: 'gone', mode: 'draft', ts: 1 },
    ]
    const r = splitUsageByDeleted(events, new Set(['gone']))
    expect(r.accepted.map((e) => e.cardId)).toEqual(['c1'])
    expect(r.conflicts[0]).toMatchObject({ cardId: 'gone', reason: '卡片已删除' })
  })

  it('ack 形状含 file/status/appliedAt/accepted/skipped/conflicts', () => {
    const a = makeUsageAck(F1, 'partial', 100, { accepted: 1, skipped: 1, conflicts: [{ cardId: 'x' }], reason: '字段不全' })
    expect(a).toEqual({ file: F1, status: 'partial', appliedAt: 100, accepted: 1, skipped: 1, conflicts: [{ cardId: 'x' }], reason: '字段不全' })
    expect(makeUsageAck(F1, 'applied', 100)).not.toHaveProperty('reason')
  })
})

describe('P4 · 目录扫描与合并（内存 adapter）', () => {
  it('usage/ 不存在时什么都不做，也不凭空建目录', async () => {
    const { plugin, dirs } = mockPlugin()
    const s = await scanAndIngestAppUsage(plugin)
    expect(s.scanned).toBe(0)
    expect(dirs.size).toBe(0)
  })

  it('合法信封 → 合并台账 + 写 applied ack', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F1}`, envelope([
      { draftId: 'app-1', cardIds: ['c1', 'c2'], mode: 'draft', ts: 100 },
    ]))
    const s = await scanAndIngestAppUsage(plugin, { now: 200 })
    expect(s).toMatchObject({ scanned: 1, applied: 1, accepted: 2, skipped: 0, conflicts: 0, rejected: 0, errors: 0 })
    expect(ackOf(files, F1)).toMatchObject({ file: F1, status: 'applied', appliedAt: 200, accepted: 2, skipped: 0 })
    expect((await loadUsageLedger(plugin)).events).toHaveLength(2)
  })

  it('同一文件重放按文件名跳过，不重复计数（幂等）', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F1}`, envelope([
      { draftId: 'app-1', cardIds: ['c1', 'c2'], mode: 'draft', ts: 100 },
    ]))
    await scanAndIngestAppUsage(plugin, { now: 200 })
    const s2 = await scanAndIngestAppUsage(plugin, { now: 300 })
    expect(s2).toMatchObject({ scanned: 1, applied: 0, accepted: 0, skipped: 1 })
    expect((await loadUsageLedger(plugin)).events).toHaveLength(2)
  })

  it('schema 不对 → rejected ack + conflict，且不影响同目录里的好文件', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F2}`, JSON.stringify({ schemaVersion: 2, source: 'app', events: [] }))
    files.set(`${USAGE_IN_DIR}/${F1}`, envelope([
      { draftId: 'app-1', cardIds: ['c1'], mode: 'draft', ts: 100 },
    ]))
    const s = await scanAndIngestAppUsage(plugin, { now: 200 })
    expect(s).toMatchObject({ scanned: 2, applied: 1, accepted: 1, rejected: 1, errors: 0 })
    expect(ackOf(files, F2)).toMatchObject({ status: 'rejected' })
    expect(ackOf(files, F2).reason).toMatch(/schemaVersion/)
    expect(files.has(`${USAGE_CONFLICT_DIR}/${F2}`)).toBe(true)
  })

  it('卡片已删除 → partial ack + conflict，accepted 只算有效事件', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F3}`, envelope([
      { draftId: 'app-2', cardIds: ['c3', 'gone'], mode: 'draft', ts: 100 },
    ]))
    const s = await scanAndIngestAppUsage(plugin, { now: 200, deletedIds: new Set(['gone']) })
    expect(s).toMatchObject({ scanned: 1, applied: 1, accepted: 1, conflicts: 1 })
    const ack = ackOf(files, F3)
    expect(ack.status).toBe('partial')
    expect(ack.skipped).toBe(1)
    expect(ack.conflicts[0]).toMatchObject({ cardId: 'gone', kind: 'deleted' })
    expect(files.has(`${USAGE_CONFLICT_DIR}/${F3}`)).toBe(true)
  })

  it('部分事件字段不全 → ack 记 skipped，冲突件带 kind=invalid', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F1}`, envelope([
      { draftId: 'app-1', cardIds: ['c1'], mode: 'draft', ts: 100 },
      { draftId: '', cardIds: ['c2'] },
    ]))
    const s = await scanAndIngestAppUsage(plugin, { now: 200 })
    expect(s).toMatchObject({ applied: 1, accepted: 1, conflicts: 1 })
    const ack = ackOf(files, F1)
    expect(ack.status).toBe('partial')
    expect(ack.skipped).toBe(1)
    expect(ack.conflicts[0].kind).toBe('invalid')
  })

  it('文件名不合规的文件被忽略', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/readme.md`, envelope([{ draftId: 'x', cardIds: ['c1'] }]))
    const s = await scanAndIngestAppUsage(plugin)
    expect(s.scanned).toBe(0)
    expect((await loadUsageLedger(plugin)).events).toHaveLength(0)
  })

  it('坏 JSON 不抛给启动流程，写 rejected ack 后可继续处理其它文件', async () => {
    const { plugin, files } = mockPlugin()
    files.set(`${USAGE_IN_DIR}/${F2}`, '{ 坏掉的 json')
    files.set(`${USAGE_IN_DIR}/${F1}`, envelope([
      { draftId: 'app-1', cardIds: ['c1'], mode: 'draft', ts: 100 },
    ]))
    const s = await scanAndIngestAppUsage(plugin, { now: 200 })
    expect(s).toMatchObject({ scanned: 2, applied: 1, rejected: 1, errors: 0 })
    expect(ackOf(files, F2).status).toBe('rejected')
  })
})
