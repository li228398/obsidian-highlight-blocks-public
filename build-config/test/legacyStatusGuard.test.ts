/**
 * 老数据状态兼容护栏（M3 批次补的洞）
 *
 * 背景：`MemoryMeta.currentState` 过去装的是旧七态值（'litter' / 'yellow' / 'leaf' …），
 * 2026-10-16 起改存新身份名（'fallen' / 'loose' / …）。`computeStatus` 是**纯计算**、
 * 根本不读这个字段，所以老数据不影响身份判定 —— 但**只要有任何一处代码拿存储的
 * `currentState` 与新身份名做字符串比较，老数据就会漏判**。
 *
 * 本轮修掉的那处：`wasOverdueCard` 原来写 `meta.currentState === 'fallen'`，
 * 老逾期卡的字段里存的是 'litter'，永远不等 → 复习后拿不到"分解落叶"的养分奖励。
 *
 * 这里钉两条：
 *   ① computeStatus 对旧值残留在字段里也不受影响（它是纯函数，字段是死数据）；
 *   ② 源码级护栏：不许再出现「currentState === 某个新身份名」的写法。
 */
import * as fs from 'fs'
import * as path from 'path'
import { computeStatus } from '../../src/components/MemoryEcoView/types'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()

/** 一张"逾期的老卡"：40 天前复习过、5 天前就到期了 */
function overdueMeta(): Record<string, unknown> {
  return {
    reviewCount: 10,
    lastReview: NOW - 40 * DAY,
    nextReview: NOW - 5 * DAY,
    fsrsStability: 10,
    fsrsLapses: 0,
  }
}

/** 旧七态残值 + 各种脏值：这些过去会被写进 currentState */
const LEGACY_VALUES = ['litter', 'yellow', 'leaf', 'flower', 'fruit', 'learning', 'relearning', 123, null, undefined]

describe('老数据状态兼容护栏', () => {
  it('computeStatus 是纯计算：currentState 里残留旧七态值不影响身份判定', () => {
    const baseline = computeStatus(overdueMeta() as any, NOW - 200 * DAY, NOW)
    for (const v of LEGACY_VALUES) {
      const m = { ...overdueMeta(), currentState: v }
      expect(computeStatus(m as any, NOW - 200 * DAY, NOW)).toBe(baseline)
    }
  })

  it('逾期老卡（哪怕字段里是旧值 litter）必须判为 fallen —— 养分奖励就靠这一条', () => {
    expect(computeStatus({ ...overdueMeta(), currentState: 'litter' } as any, NOW - 200 * DAY, NOW)).toBe('fallen')
  })

  it('源码护栏：不许再拿存储的 currentState 与身份名做字符串比较', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', 'src', 'components', 'MemoryEcoView', 'index.tsx'),
      'utf8'
    )
    // 读写这个字段本身是允许的（调度器要写入、要比较前后状态）；禁的是「=== 身份名」这种
    // 对老数据必然漏判的判定。命中了就说明有人把刚修的洞又写回去了。
    expect(src).not.toMatch(/currentState\s*===?\s*['"](fallen|litter|yellow|frozen|thaw|loose|prime|excellent|normal|bud)['"]/)
  })
})
