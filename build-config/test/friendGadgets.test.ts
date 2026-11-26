import { GADGET_CATALOG, gadgetFor } from '../../src/services/friend/persona'
import { buildChores } from '../../src/services/friend/session'
import type { FriendContext } from '../../src/services/friend/types'

const baseCtx: FriendContext = {
  totalBlocks: 10, overdueCount: 0, maxDaysOverdue: 0, reviewedToday: 0,
  daysSinceLastReview: 1, hardCards: [], longUntouched: [],
  stage: 'new', hour: 10,
}

describe('阿序口袋道具（批次 3 第二批 · P0）', () => {
  it('目录锁在 5 件，不膨胀成按钮墙', () => {
    expect(GADGET_CATALOG).toHaveLength(5)
    expect(new Set(GADGET_CATALOG.map(g => g.key)).size).toBe(5)
    expect(new Set(GADGET_CATALOG.map(g => g.glyph)).size).toBe(5)
    for (const g of GADGET_CATALOG) expect(g.desc.length).toBeGreaterThan(0)
  })

  it('chore key 前缀都能映射到道具', () => {
    expect(gadgetFor('overdue')?.name).toBe('捞卡器')
    expect(gadgetFor('hard:block-1')?.name).toBe('复读机')
    expect(gadgetFor('mine:notes/a.md')?.name).toBe('采矿镐')
    expect(gadgetFor('unknown')).toBeUndefined()
  })

  it('buildChores 的每个 key 都有道具，且出口语义不变', () => {
    const ctx: FriendContext = {
      ...baseCtx,
      overdueCount: 3,
      hardCards: [{ blockId: 'b1', title: '卡一', lapses: 3 }],
      longUntouched: [{ path: 'a.md', name: '长文', words: 2000 }],
    }
    const chores = buildChores(ctx)
    expect(chores.length).toBeGreaterThan(0)
    for (const c of chores) expect(gadgetFor(c.key)).toBeDefined()
    expect(chores[0].exit).toEqual({ kind: 'review' })
  })
})
