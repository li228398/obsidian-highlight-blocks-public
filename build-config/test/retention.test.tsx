import { computeRetention, isLeech } from '../../src/components/MemoryEcoView/utils/retention'
import { appendReviewLog, getReviewLog, clearReviewLog } from '../../src/core/memory/analyticsStorage'
import { ReviewEvent } from '../../src/components/MemoryEcoView/types'

const ev = (ts: number, rating: number, kind: ReviewEvent['kind'] = 'review', lapse = false): ReviewEvent => ({
  blockId: 'b', ts, rating, kind, lapse,
})

describe('computeRetention（#5）', () => {
  const now = Date.now()
  it('空日志 → 100（未观测到遗忘）', () => {
    expect(computeRetention([], 30)).toBe(100)
  })
  it('窗口外事件被忽略', () => {
    const log = [ev(now - 40 * 86400000, 1), ev(now - 10 * 86400000, 3)]
    // 窗口 10 天：仅第二条（边界包含）计入 → 无 fail → 100
    expect(computeRetention(log, 10)).toBe(100)
  })
  it('success/(success+fail) 比例正确，Hard 算 recall 成功', () => {
    const log = [ev(now, 3), ev(now, 2), ev(now, 1)] // 2 recall + 1 fail
    expect(computeRetention(log, 30)).toBe(Math.round((2 / 3) * 100))
  })
  it('窗口内无 fail → 100', () => {
    const log = [ev(now, 3), ev(now, 4)]
    expect(computeRetention(log, 30)).toBe(100)
  })
})

describe('isLeech（#5）', () => {
  it('fsrsLapses 达到阈值 → true', () => {
    expect(isLeech({ fsrsLapses: 8 } as any, 8)).toBe(true)
    expect(isLeech({ fsrsLapses: 9 } as any, 8)).toBe(true)
  })
  it('未达阈值 / 无 meta → false', () => {
    expect(isLeech({ fsrsLapses: 7 } as any, 8)).toBe(false)
    expect(isLeech(undefined, 8)).toBe(false)
    expect(isLeech({} as any, 8)).toBe(false)
  })
})

describe('appendReviewLog 裁剪（#5）', () => {
  beforeEach(() => { clearReviewLog() })
  it('超出 MAX_REVIEW_LOG(5000) 时仅保留最近 5000 条', () => {
    for (let i = 0; i < 5001; i++) appendReviewLog(ev(Date.now(), 3))
    expect(getReviewLog().length).toBe(5000)
  })
})
