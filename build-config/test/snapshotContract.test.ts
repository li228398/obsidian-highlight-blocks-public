import { buildSnapshot, sha256Sync, validateSnapshot, sizeTierOf, computePublishFingerprint, PUBLISH_FORMAT, MAX_DOC_TEXT_CHARS } from '../../src/cache/snapshotContract'
import { countCharacters } from '../../src/utils/helpers'

function makeBlocks() {
  return [
    {
      id: 'hl-1789513182-ydz20',
      content: '正文一 [链接](https://example.com) 与 `代码`',
      filePath: 'a/1.10诺斯替神话.md',
      fileName: '1.10诺斯替神话.md',
      createdAt: 1789513182000,
      updatedAt: 1789600000000,
      tags: ['哲学/诺斯替'],
      theme: '临时',
      context: { sectionPath: ['第二章', '2.1'], before: '前文', after: '后文', lineStart: 10, lineEnd: 14 },
    },
    {
      id: 'hl-1789513183-abc12',
      content: '正文二',
      filePath: 'a/1.10诺斯替神话.md',
      fileName: '1.10诺斯替神话.md',
      createdAt: 1789513183000,
      updatedAt: 1789600000000,
      context: null,
    },
  ]
}

function makeSnapshot(overrides: any = {}) {
  return buildSnapshot({
    pluginVersion: '2026.10.18',
    vaultName: '测试库',
    vaultId: 'vid-1',
    mode: 'shards',
    blocks: makeBlocks() as any,
    metaById: { 'hl-1789513182-ydz20': { isFavorite: true, userRating: 2 } },
    scanRecords: { 'a/1.10诺斯替神话.md': { ctime: 1752566400000, lastModified: 1752739200000 } },
    docs: [
      {
        path: 'a/1.10诺斯替神话.md',
        name: '1.10诺斯替神话.md',
        ctime: 1752566400000,
        mtime: 1752739200000,
        textLength: 8432,
        blockCount: 2,
        truncated: false,
        text: '第一行\n第二行',
      },
    ],
    now: 1792300000000,
    ...overrides,
  })
}

describe('snapshotContract', () => {
  it('sha256Sync 与标准向量一致（单路径、无降级）', () => {
    expect(sha256Sync('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Sync('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256Sync('高亮块')).toHaveLength(64)
  })

  it('同一输入两次构建产出完全相同的 sha256（内容幂等的前提）', () => {
    const a = makeSnapshot()
    const b = makeSnapshot()
    expect(a.sha256).toBe(b.sha256)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('wordCount 与插件 countCharacters 同源（含链接/代码/URL 剥离）', () => {
    const s = makeSnapshot()
    const file = s.files[0]
    const expectWords = makeBlocks().reduce((n, b) => n + countCharacters(b.content), 0)
    expect(file.wordCount).toBe(expectWords)
    // 裸字符数必然更大：证明口径不是"非空白字符数"
    const rawChars = makeBlocks().reduce((n, b) => n + b.content.replace(/\s/g, '').length, 0)
    expect(rawChars).toBeGreaterThan(expectWords)
  })

  it('正常快照校验通过，tier 为 normal', () => {
    const s = makeSnapshot()
    const r = validateSnapshot(s)
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
    expect(sizeTierOf(s)).toBe('normal')
  })

  it('blockCount 不符 / 哈希不是 64 位 / 版本过高 → 拦截', () => {
    const s = makeSnapshot()
    const r1 = validateSnapshot({ ...s, blockCount: 99 })
    expect(r1.ok).toBe(false)
    expect(r1.errors.some((e) => e.includes('blockCount'))).toBe(true)

    const r2 = validateSnapshot({ ...s, sha256: 'c72e6ac6' })
    expect(r2.ok).toBe(false)
    expect(r2.errors.some((e) => e.includes('64 位'))).toBe(true)

    const r3 = validateSnapshot(s, 0)
    expect(r3.ok).toBe(false)
    expect(r3.errors.some((e) => e.includes('高于支持版本'))).toBe(true)
  })

  it('没有 docs 属于合法降级（tier=no-docs），不算错误', () => {
    const s = makeSnapshot({ docs: [] })
    const r = validateSnapshot(s)
    expect(r.ok).toBe(true)
    expect(r.tier).toBe('no-docs')
  })

  it('context 行号异常只报 warning，不拦下整份快照', () => {
    const blocks = makeBlocks()
    blocks[0].context = { sectionPath: [], before: '', after: '', lineStart: 30, lineEnd: 20 } as any
    const s = makeSnapshot({ blocks: blocks as any })
    const r = validateSnapshot(s)
    expect(r.ok).toBe(true)
    expect(r.warnings.some((w) => w.includes('区间颠倒'))).toBe(true)
  })

  it('插件 warnings 会被校验结果透传（消费端必须显示）', () => {
    const s = makeSnapshot({ warnings: ['3 个文档读取失败'] })
    const r = validateSnapshot(s)
    expect(r.warnings.some((w) => w.includes('3 个文档读取失败'))).toBe(true)
  })

  it('文档被截断时给出提示，且上限常量可用', () => {
    expect(MAX_DOC_TEXT_CHARS).toBe(200000)
    const s = makeSnapshot()
    s.docs[0].truncated = true
    const r = validateSnapshot(s)
    expect(r.warnings.some((w) => w.includes('已截断'))).toBe(true)
  })
})

describe('computePublishFingerprint（写盘判据，口径比 sha256 更全）', () => {
  // sha256 只覆盖「块 id + 块正文」，改备注/评分/导出参数时它不变 → 会被误判为「无变化」。
  // 指纹把这些也纳入，专门修这个陈旧问题。
  const fp = (s: any, over: any = {}) => computePublishFingerprint({
    blocks: s.blocks,
    docs: s.docs,
    includeDocs: true,
    contextLines: 10,
    ...over,
  })

  it('内容完全不变时指纹稳定（幂等的前提）', () => {
    expect(fp(makeSnapshot())).toBe(fp(makeSnapshot()))
  })

  it('改备注 → 指纹变，但 sha256 不变（正是要修的陈旧问题）', () => {
    const a = makeSnapshot()
    const blocks = makeBlocks()
    blocks[0].note = '新备注'
    const b = makeSnapshot({ blocks: blocks as any })
    expect(b.sha256).toBe(a.sha256) // 契约口径未变，App 去重不受影响
    expect(fp(b)).not.toBe(fp(a))
  })

  it('改动态元数据（收藏 / 评分）→ 指纹变，sha256 不变', () => {
    const a = makeSnapshot()
    const b = makeSnapshot({ metaById: { 'hl-1789513182-ydz20': { isFavorite: false, userRating: 3 } } })
    expect(b.sha256).toBe(a.sha256)
    expect(fp(b)).not.toBe(fp(a))
  })

  it('只改标题 → 指纹变，sha256 不变（App 侧 11 号核查单 B2 的待修项）', () => {
    const a = makeSnapshot()
    const b = makeSnapshot()
    b.blocks[0].title = '换个标题'
    expect(b.sha256).toBe(a.sha256)          // 契约口径不变，App 去重不受影响
    expect(fp(b)).not.toBe(fp(a))             // 指纹变 → 镜像会重写，App 能拿到新标题
  })

  it('改导出参数（上下文行数 / 是否带文档）→ 指纹变', () => {
    const a = makeSnapshot()
    expect(fp(a, { contextLines: 30 })).not.toBe(fp(a))
    expect(fp(a, { includeDocs: false })).not.toBe(fp(a))
  })

  it('文档正文长度变化 → 指纹变（上下文该跟着更新）', () => {
    const a = makeSnapshot()
    const b = makeSnapshot()
    b.docs[0].textLength = 9999
    expect(fp(b)).not.toBe(fp(a))
  })

  it('结构版本递增 → 指纹变（保证新字段能落盘，不被幂等跳过）', () => {
    const a = makeSnapshot()
    expect(fp(a, { format: PUBLISH_FORMAT + 1 })).not.toBe(fp(a))
  })
})

describe('snapshot.stats（状态条直接读，免得遍历 docs）', () => {
  it('excerptChars / sourceChars 为 docs 求和，omittedRatio 是 0~1 小数', () => {
    const s = makeSnapshot()
    expect(s.stats.excerptChars).toBe(s.docs.reduce((n, d) => n + (d.excerptChars || 0), 0))
    expect(s.stats.sourceChars).toBe(s.docs.reduce((n, d) => n + (d.textLength || 0), 0))
    expect(s.stats.omittedRatio).toBeGreaterThan(0)
    expect(s.stats.omittedRatio).toBeLessThanOrEqual(1)
    // 保留比例 + 精简比例 ≈ 1（样例：保留 21.8% → 精简 78.2%）
    const kept = s.stats.excerptChars / s.stats.sourceChars
    expect(kept + s.stats.omittedRatio).toBeCloseTo(1, 10)
  })

  it('levelCounts 原样透传', () => {
    const s = makeSnapshot({ levelCounts: { L0: 68, L1: 1, L3: 1 } })
    expect(s.stats.levelCounts).toEqual({ L0: 68, L1: 1, L3: 1 })
  })

  it('没有 docs（超大降级 / 关闭文档）→ stats 归零且不出现 NaN', () => {
    const s = makeSnapshot({ docs: [] })
    expect(s.stats.excerptChars).toBe(0)
    expect(s.stats.sourceChars).toBe(0)
    expect(s.stats.omittedRatio).toBe(0)
  })
})
