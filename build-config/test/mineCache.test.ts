/**
 * 矿脉缓存：rev 脏检查机制（2026-10-22）
 * 背景：旧 saveCache 无条件全量写盘，每次打开视图都把 11MB 缓存重新序列化+写一遍。
 * 现在靠 rev 判断「本次有没有真变过」，没变就跳过写盘。
 */
import { describe, it, expect } from '@jest/globals'
import {
  emptyCache,
  loadMineCache,
  upsertFile,
  pruneCache,
  fileNeedsScan,
  type CachedParagraph,
} from '../../src/services/mining/mineCache'

function para(over: Partial<CachedParagraph> = {}): CachedParagraph {
  return { fingerprint: 'fp1', startLine: 1, endLine: 3, textLength: 2, similarity: 0, ...over }
}

describe('mineCache rev（写盘脏检查）', () => {
  it('空缓存 rev 为 0（视为脏，首次保存必写）', () => {
    expect(emptyCache().rev ?? 0).toBe(0)
  })

  it('upsertFile 会抬 rev；连续 upsert 同一个文件也照样抬', () => {
    const c = emptyCache()
    upsertFile(c, 'a.md', { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [para()] })
    expect(c.rev).toBe(1)
    upsertFile(c, 'a.md', { mtime: 2, size: 3, blockCount: 1, words: 5, paragraphs: [para()] })
    expect(c.rev).toBe(2)
  })

  it('pruneCache 只在真删了记录时才抬 rev', () => {
    const c = emptyCache()
    upsertFile(c, 'a.md', { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [] })
    const before = c.rev ?? 0
    // 文件都还在 → 不删 → 不抬
    pruneCache(c, new Set(['a.md']))
    expect(c.rev).toBe(before)
    // 真删了 → 抬
    pruneCache(c, new Set<string>([]))
    expect(c.rev).toBe(before + 1)
    expect(Object.keys(c.files)).toHaveLength(0)
  })

  it('序列化会带上 rev（重启后脏检查不失效）', () => {
    const c = emptyCache()
    upsertFile(c, 'a.md', { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [para()] })
    expect(JSON.parse(JSON.stringify(c)).rev).toBe(1)
  })

  it('fileNeedsScan 语义不变：mtime 或 size 变才算变', () => {
    expect(fileNeedsScan(undefined, 1, 1)).toBe(true)
    expect(fileNeedsScan({ mtime: 1, size: 1, blockCount: 0, words: 0, paragraphs: [] }, 1, 1)).toBe(false)
    expect(fileNeedsScan({ mtime: 1, size: 1, blockCount: 0, words: 0, paragraphs: [] }, 2, 1)).toBe(true)
    expect(fileNeedsScan({ mtime: 1, size: 1, blockCount: 0, words: 0, paragraphs: [] }, 1, 9)).toBe(true)
  })

  it('v4：缓存里不再有 text，只有 textLength（防缓存又把整个库的正文复制一遍）', () => {
    const c = emptyCache()
    upsertFile(c, 'a.md', { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [para()] })
    const serialized = JSON.stringify(c)
    expect(serialized).not.toContain('"text"')
    expect(serialized).toContain('"textLength"')
    // 反序列化回来后字段齐整
    const back = loadMineCache(serialized)
    expect(back.files['a.md'].paragraphs[0]).toEqual({
      fingerprint: 'fp1', startLine: 1, endLine: 3, textLength: 2, similarity: 0,
    })
  })

  it('版本不符 → 空缓存（v3 的 11MB 旧缓存会被安全丢弃，下次全量重扫一次）', () => {
    const legacy = JSON.stringify({
      version: 3,
      files: { 'a.md': { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [{ fingerprint: 'x', startLine: 1, endLine: 2, text: '旧正文', similarity: 0 }] } },
    })
    expect(Object.keys(loadMineCache(legacy).files)).toEqual([])
  })

  it('结构迁移：版本号被写成 4 但段落还是 v3 形状 → 自动补 textLength', () => {
    const handEdited = JSON.stringify({
      version: 4,
      files: { 'a.md': { mtime: 1, size: 2, blockCount: 0, words: 4, paragraphs: [{ fingerprint: 'x', startLine: 1, endLine: 2, text: '  旧正文  ', similarity: 0 }] } },
    })
    const back = loadMineCache(handEdited)
    expect(back.files['a.md'].paragraphs[0].textLength).toBe(3) // '旧正文' trim 后 3 字
    expect((back.files['a.md'].paragraphs[0] as unknown as { text?: string }).text).toBeUndefined()
  })
})
