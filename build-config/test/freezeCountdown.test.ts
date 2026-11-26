/**
 * 「距冻结 X 天」是用户判断"要不要现在抢救"的唯一依据，所以：
 * ① 算式只能有一份（`utils/freezeCountdown.ts`）；② 取整方式必须是 ceil。
 *
 * 锁这几条是因为 ceil/floor 差一天时，顶部预警计数与行内倒计时徽章会**互相矛盾**
 * （徽标说还剩 3 天、预警说还剩 4 天），而用户会照着其中一个做决定。
 */
import { daysUntilFreeze } from '../../src/components/MemoryEcoView/utils/freezeCountdown'

const DAY = 24 * 60 * 60 * 1000
const NOW = 1_800_000_000_000      // 固定 now，测试不依赖真实时钟
const SHALLOW = 30                  // 与默认冻土节奏一致

describe('daysUntilFreeze', () => {
  it('刚掉落的卡 = 整个冻结线（还有 30 天才冻上）', () => {
    expect(daysUntilFreeze(NOW, SHALLOW, NOW)).toBe(SHALLOW)
  })

  it('用 ceil：剩 1 天就是 1 天，绝不提前报 0（否则用户以为已经冻上了）', () => {
    // 29.2 天前掉落 → 实际还剩 0.8 天 → ceil = 1
    expect(daysUntilFreeze(NOW - Math.floor(29.2 * DAY), SHALLOW, NOW)).toBe(1)
    // 正好 29 天前掉落 → 还剩 1 天
    expect(daysUntilFreeze(NOW - 29 * DAY, SHALLOW, NOW)).toBe(1)
  })

  it('到线当天返回 0、过期返回负数（调用方据此隐藏徽标）', () => {
    expect(daysUntilFreeze(NOW - SHALLOW * DAY, SHALLOW, NOW)).toBe(0)
    expect(daysUntilFreeze(NOW - (SHALLOW + 5) * DAY, SHALLOW, NOW)).toBe(-5)
  })

  it('掉落时间未知时返回 0 而不是 Infinity / NaN', () => {
    expect(daysUntilFreeze(undefined, SHALLOW, NOW)).toBe(0)
    expect(daysUntilFreeze(null, SHALLOW, NOW)).toBe(0)
  })

  it('跟设置里的冻土节奏联动：改成 7 天，7 天前掉落就是 0', () => {
    expect(daysUntilFreeze(NOW - 7 * DAY, 7, NOW)).toBe(0)
    expect(daysUntilFreeze(NOW - 3 * DAY, 7, NOW)).toBe(4)
  })
})