/**
 * 持久化往返（round-trip）测试：针对"写入路径 ≠ 读取合并路径"类 bug 的回归护栏。
 *
 * 这些用例在【修复后】应全部 GREEN；在修复前（旧逻辑）会 RED，因此本文件同时证明
 * 修复确实生效、并防止该类 bug 回归。
 * 运行（只跑本文件）： cd build-config && npx jest persistence
 *
 * 覆盖：
 *  - 正向对照：updateBlockMeta 写 dynamic-data.json，重启后 isFavorite 保留
 *  - BUG A（原子性）：doAtomicWrite 崩溃（remove→rename 之间）后数据不丢；首写崩溃可从 .tmp 恢复
 *  - BUG B（copiedCount 丢失）：旧 data.json 的 copiedCount 在重启时被迁移进 dynamic-data.json
 */

import { CacheManager } from '../../src/cache/cacheManager'
import {
  createVaultState,
  makePlugin,
  cacheFilePath,
} from './memoryAdapter'

const BLOCK_ID = 'hl-test-abc123'
const MANIFEST_DIR = '/.obsidian/plugins/hb'
const FILE_PATH = 'notes/test.md'

function makeCachedBlock(id: string) {
  return {
    id,
    content: '测试内容',
    filePath: FILE_PATH,
    fileName: 'test.md',
    tags: [] as string[],
    theme: '默认',
    title: '测试块',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

/** 把一个静态块写入 blocks-cache（monolith），保证 getMergedBlocks 能返回该块 */
async function persistStaticBlock(cm: CacheManager, id: string) {
  const cache = cm.getDefaultBlocksCache()
  cache.blocks[id] = makeCachedBlock(id)
  cache.files[FILE_PATH] = { mtime: Date.now(), blockIds: [id] }
  await cm.saveBlocksCache(cache)
}

function findMerged(cm: CacheManager, id: string): any {
  return cm.getMergedBlocks().find((b: any) => b.id === id)
}

describe('持久化往返测试（磁盘模拟）', () => {
  // ── 正向对照：正确路径应往返成功（GREEN） ──────────────────────────
  it('正向对照：updateBlockMeta 写 dynamic-data.json，重启后 isFavorite 保留', async () => {
    const state = createVaultState(false)
    const cm = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm.initialize()
    await persistStaticBlock(cm, BLOCK_ID)
    await cm.updateBlockMeta(BLOCK_ID, { isFavorite: true })
    await cm.flush()

    const cm2 = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm2.initialize()
    const merged = findMerged(cm2, BLOCK_ID)
    expect(merged).toBeDefined()
    expect(merged.isFavorite).toBe(true)
  })

  // ── BUG A：第二次写入时崩溃，旧目标文件应保留（不丢） ───────────────
  it('BUG A：写入中崩溃，已落盘数据不丢（目标文件保留）', async () => {
    const state = createVaultState(false)
    const cm = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm.initialize()
    await persistStaticBlock(cm, BLOCK_ID)
    await cm.updateBlockMeta(BLOCK_ID, { isFavorite: true })
    await cm.flush() // 第一次正常落盘

    // 第二次写入时注入 rename 崩溃（模拟 remove→rename 之间进程被强杀）
    state.adapter.faultOnRename = true
    try { await cm.getFileWriter().flushAll() } catch { /* 预期崩溃 */ }
    state.adapter.faultOnRename = false

    const cm2 = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm2.initialize()
    // 修复后：目标文件（旧内容）仍在，绝不会凭空消失
    expect(findMerged(cm2, BLOCK_ID).isFavorite).toBe(true)
  })

  // ── BUG A：首次写入即崩溃，重启应能从未损坏的 .tmp 恢复 ───────────
  it('BUG A：首次写崩溃可从 .tmp 恢复（原子写兜底）', async () => {
    const state = createVaultState(false)
    const cm = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm.initialize()
    await persistStaticBlock(cm, BLOCK_ID)

    // 模拟“目标文件从未成功提交”：删除 initialize 写入的空 dynamic-data.json，
    // 这样崩溃后只剩 .tmp，readJSON 的 A2 恢复路径才会被触发（目标存在时会保留已提交目标）。
    const ddPath = cacheFilePath(MANIFEST_DIR, 'dynamic-data.json')
    state.adapter.files.delete(ddPath)

    state.adapter.faultOnRename = true
    try {
      await cm.updateBlockMeta(BLOCK_ID, { isFavorite: true })
      await cm.getFileWriter().flushAll()
    } catch { /* 预期崩溃 */ }
    state.adapter.faultOnRename = false

    // 崩溃后只应残留 .tmp，目标文件缺失
    const ddTmp = ddPath + '.tmp'
    expect(state.adapter.files.has(ddTmp)).toBe(true)

    const cm2 = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm2.initialize()
    // readJSON 应自动把完整 .tmp 恢复为动态数据
    expect(findMerged(cm2, BLOCK_ID).isFavorite).toBe(true)
  })

  // ── BUG B：旧 data.json 的 copiedCount 应在重启时迁移进 dynamic-data.json ──
  it('BUG B：旧 data.json 的 copiedCount 重启后迁移保留', async () => {
    const state = createVaultState(false)
    // 预置旧格式数据：随机漫游复制只写 data.json.blocks[id].copiedCount
    state.data = { version: '1.0', blocks: { [BLOCK_ID]: { copiedCount: 7, content: 'x' } } }

    const cm = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm.initialize()
    await persistStaticBlock(cm, BLOCK_ID)

    // 重启：recoverMetaFromOldData 在 dynamic-data 缺失时运行，应迁移 copiedCount
    const cm2 = new CacheManager(makePlugin(state, MANIFEST_DIR))
    await cm2.initialize()
    expect(findMerged(cm2, BLOCK_ID).copiedCount).toBe(7)
  })
})
