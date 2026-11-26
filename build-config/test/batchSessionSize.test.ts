import { defaultSessionSize } from '../../src/components/MemoryEcoView/BatchReviewModal'

/**
 * 「今天的复习」默认做完全部（0 = 全部），不再被「批量数量」封顶。
 * 这条口径曾两次伤人：首屏说 50 张、进去只有 10 张；配置屏写「全部」却只抽 20 张。
 */
describe('默认会话张数口径（2026-11-05 拍板）', () => {
  it('today 默认 0 = 全部，与批量数量无关', () => {
    expect(defaultSessionSize('today', { batchSize: 10 })).toBe(0)
    expect(defaultSessionSize('today', { batchSize: 50 })).toBe(0)
  })

  it('today 上显式 sessionLimit（先救 5 张）优先', () => {
    expect(defaultSessionSize('today', { batchSize: 10, sessionLimit: 5 })).toBe(5)
  })

  it('其他模式仍沿用批量数量', () => {
    expect(defaultSessionSize('batch', { batchSize: 10 })).toBe(10)
    expect(defaultSessionSize('litter', { batchSize: 30 })).toBe(30)
  })

  it('random 用随机数量', () => {
    expect(defaultSessionSize('random', { randomCount: 7, batchSize: 10 })).toBe(7)
  })
})
