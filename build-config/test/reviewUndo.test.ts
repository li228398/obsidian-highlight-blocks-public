/**
 * 复习评分撤销（2026-11-16，闪卡第三缺口）
 *
 * 三条验收线：
 *  1. **只撤卡片自己的曲线**：今日已评 / 养分 / 连续天数 / 复习日志一律不动，且提示必须写明；
 *  2. **新卡首次复习撤销要整条删 meta**（写成 `{}` 会跳过新卡初始化，卡片卡在"半张新卡"）；
 *  3. **只能撤最近一次且限时**：超窗口 / 时间倒退 / 没快照都不能撤，避免拿旧快照盖新状态。
 */
import { describe, it, expect } from '@jest/globals'
import {
  buildReviewSnapshot,
  canUndo,
  planUndo,
  ratingLabel,
  undoButtonText,
  undoResultText,
  UNDO_WINDOW_MS,
} from '../../src/components/MemoryEcoView/utils/reviewUndo'
import { ratingOf } from '../../src/components/MemoryEcoView/hooks/useReviewActions'

const T0 = 1_800_000_000_000
const meta = { reviewCount: 3, fsrsStability: 12.5, fsrsDifficulty: 0.4, nextReview: T0 + 86400000 } as any

describe('buildReviewSnapshot', () => {
  it('有旧 meta → 浅拷贝存下（之后改原对象不会污染快照）', () => {
    const live = { ...meta }
    const snap = buildReviewSnapshot('b1', live, 4, '标题', T0)
    live.fsrsStability = 999
    expect(snap.prevMeta?.fsrsStability).toBe(12.5)
    expect(snap).toMatchObject({ blockId: 'b1', rating: 4, title: '标题', at: T0 })
  })

  it('新卡（复习前没有 meta）→ prevMeta 必须是 null，而不是 {}', () => {
    expect(buildReviewSnapshot('b1', undefined, 3, undefined, T0).prevMeta).toBeNull()
    expect(buildReviewSnapshot('b1', null, 3, undefined, T0).prevMeta).toBeNull()
  })
})

describe('canUndo（限时窗口）', () => {
  const snap = buildReviewSnapshot('b1', meta, 4, 'a', T0)

  it('窗口内可撤，窗口边界之外不可撤', () => {
    expect(canUndo(snap, T0)).toBe(true)
    expect(canUndo(snap, T0 + UNDO_WINDOW_MS)).toBe(true)
    expect(canUndo(snap, T0 + UNDO_WINDOW_MS + 1)).toBe(false)
  })

  it('没快照 / 时间倒退 / 脏时间都不可撤', () => {
    expect(canUndo(null, T0)).toBe(false)
    expect(canUndo(undefined, T0)).toBe(false)
    expect(canUndo(snap, T0 - 1)).toBe(false) // 改了系统时间也不能拿旧快照盖新状态
    expect(canUndo({ ...snap, at: NaN }, T0)).toBe(false)
  })
})

describe('planUndo（撤销动作）', () => {
  it('复习前有 meta → restore 回旧曲线', () => {
    const snap = buildReviewSnapshot('b1', meta, 4, 'a', T0)
    expect(planUndo(snap, T0)).toMatchObject({ kind: 'restore', blockId: 'b1', autoHarvested: false })
  })

  it('新卡首次复习 → delete 整条删（不是写空对象）', () => {
    const snap = buildReviewSnapshot('b1', null, 3, 'a', T0)
    expect(planUndo(snap, T0)).toMatchObject({ kind: 'delete', blockId: 'b1' })
  })

  it('催熟入过果仓的要带回 autoHarvested，撤销时好摘果', () => {
    const snap = buildReviewSnapshot('b1', meta, 4, 'a', T0)
    snap.autoHarvested = true
    expect(planUndo(snap, T0)?.autoHarvested).toBe(true)
  })

  it('超窗口 → null（不给出任何动作）', () => {
    const snap = buildReviewSnapshot('b1', meta, 4, 'a', T0)
    expect(planUndo(snap, T0 + UNDO_WINDOW_MS + 1)).toBeNull()
  })
})

describe('文案（必须讲清"撤了什么 / 没撤什么"）', () => {
  it('撤销提示点名卡与评分，并写明计数/养分不回滚', () => {
    const snap = buildReviewSnapshot('b1', meta, 4, 'AI 法案', T0)
    const text = undoResultText(snap)
    expect(text).toContain('AI 法案')
    expect(text).toContain('完美')
    expect(text).toContain('今日已评')
    expect(text).toContain('养分')
    expect(text).toContain('不回滚') // 必须显式否定，不能让人以为连计数一起退了
  })

  it('缺省快照也能出话，不抛', () => {
    expect(undoResultText(null)).toContain('上一张卡')
    expect(undoButtonText(null)).toBe('撤销上一次评分')
    expect(undoButtonText(buildReviewSnapshot('b1', meta, 3, 'X', T0))).toContain('X')
  })

  it('评分文案与 FSRS rating 同源（1–4 不错位）', () => {
    expect([ratingOf('forget'), ratingOf('hard'), ratingOf('review'), ratingOf('mastered')]).toEqual([1, 2, 3, 4])
    expect(ratingLabel(1)).toBe('忘记')
    expect(ratingLabel(4)).toBe('完美')
  })
})
