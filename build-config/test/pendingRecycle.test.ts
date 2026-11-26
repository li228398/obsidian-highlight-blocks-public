import { describe, it, expect } from '@jest/globals'
import { normalizeHighlightBlock } from '../../src/core/schemaGuards'

/**
 * 「待回收」标记只有一处写盘（dynamic-data.json），但**恢复路径有两道白名单**：
 * 1) cacheManager.getMergedBlocks 把 meta 搬到 block 上；
 * 2) normalizeHighlightBlock 逐字段重建 block。
 * 任何一道漏字段，表现都一模一样：打标当下正常，重启 Obsidian 后悄悄消失。
 * 这条测试守的就是第 2 道（第 1 道由 getMergedBlocks 的显式赋值覆盖）。
 */
describe('待回收标记的持久化恢复', () => {
  it('normalizeHighlightBlock 保留 pendingRecycle', () => {
    expect(normalizeHighlightBlock({ id: 'a', pendingRecycle: true } as any).pendingRecycle).toBe(true)
  })

  it('没打过标的块归一为 false，不产生 undefined 噪音', () => {
    expect(normalizeHighlightBlock({ id: 'b' } as any).pendingRecycle).toBe(false)
  })
})
