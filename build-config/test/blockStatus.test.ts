/**
 * C2 卡片状态单测（2026-10-17）
 * 命名说明：类型叫 CardStatus（不与记忆森林的 BlockStatus 撞名），字段叫 cardStatus
 * （不与森林的 status 撞名）。
 */

import { safeCardStatus, normalizeHighlightBlock } from '../../src/core/schemaGuards'
import {
  resolveCardStatus,
  matchesInboxScope,
  filterInboxBlocks,
  countBlocksByStatus,
} from '../../src/core/inboxService'
import { CARD_STATUS_LIST, CARD_STATUS_META } from '../../src/types'

const base = {
  id: 'hl-1', content: 'x', filePath: 'a.md', fileName: 'a.md',
  tags: [], createdAt: 1, updatedAt: 1,
}

describe('safeCardStatus', () => {
  it('只认四个合法值', () => {
    for (const s of CARD_STATUS_LIST) expect(safeCardStatus(s)).toBe(s)
  })
  it('脏值一律未设置', () => {
    expect(safeCardStatus('done')).toBeUndefined()
    expect(safeCardStatus(3)).toBeUndefined()
    expect(safeCardStatus(null)).toBeUndefined()
    expect(safeCardStatus(undefined)).toBeUndefined()
  })
})

describe('normalizeHighlightBlock 归一 cardStatus', () => {
  it('合法值保留，脏值丢掉', () => {
    expect(normalizeHighlightBlock({ ...base, cardStatus: 'evergreen' } as any).cardStatus).toBe('evergreen')
    expect(normalizeHighlightBlock({ ...base, cardStatus: 'weird' } as any).cardStatus).toBeUndefined()
    expect(normalizeHighlightBlock(base as any).cardStatus).toBeUndefined()
  })
})

describe('resolveCardStatus（有状态用状态，没状态按主题派生）', () => {
  it('显式状态优先', () => {
    expect(resolveCardStatus({ ...base, theme: '收件箱', cardStatus: 'archived' } as any)).toBe('archived')
    expect(resolveCardStatus({ ...base, theme: '历史', cardStatus: 'inbox' } as any)).toBe('inbox')
  })
  it('无状态时按主题派生（老库行为）', () => {
    expect(resolveCardStatus({ ...base, theme: '' } as any)).toBe('inbox')       // 待分配
    expect(resolveCardStatus({ ...base, theme: '收件箱' } as any)).toBe('inbox')  // 已归入收件箱
    expect(resolveCardStatus({ ...base, theme: '历史' } as any)).toBe('digested') // 其余
    expect(resolveCardStatus({ ...base, theme: '未分类' } as any)).toBe('inbox')  // 历史遗留
  })
  it('evergreen / archived 无法派生', () => {
    expect(resolveCardStatus({ ...base, theme: '历史' } as any)).not.toBe('evergreen')
  })
})

describe('matchesInboxScope', () => {
  it('无状态时与老行为完全一致', () => {
    const unassigned = { ...base, theme: '' }
    const inbox = { ...base, theme: '收件箱' }
    const other = { ...base, theme: '历史' }
    expect(matchesInboxScope(unassigned as any, 'unassigned')).toBe(true)
    expect(matchesInboxScope(unassigned as any, 'all')).toBe(true)
    expect(matchesInboxScope(inbox as any, 'inbox')).toBe(true)
    expect(matchesInboxScope(inbox as any, 'all')).toBe(true)
    expect(matchesInboxScope(other as any, 'all')).toBe(false)
  })

  it('显式「已消化」的卡不再占收件箱（即使主题还是收件箱）', () => {
    const b = { ...base, theme: '收件箱', cardStatus: 'digested' }
    expect(matchesInboxScope(b as any, 'all')).toBe(false)
    expect(matchesInboxScope(b as any, 'inbox')).toBe(false)
  })

  it('filterInboxBlocks 对老数据零变化', () => {
    const blocks = [
      { ...base, id: 'a', theme: '' },
      { ...base, id: 'b', theme: '收件箱' },
      { ...base, id: 'c', theme: '历史' },
    ]
    expect(filterInboxBlocks(blocks as any, 'all').map(b => b.id)).toEqual(['a', 'b'])
    expect(filterInboxBlocks(blocks as any, 'unassigned').map(b => b.id)).toEqual(['a'])
  })
})

describe('countBlocksByStatus', () => {
  it('按解析后的状态计数', () => {
    const blocks = [
      { ...base, id: 'a', theme: '' },                              // 派生 inbox
      { ...base, id: 'b', theme: '历史', cardStatus: 'evergreen' }, // 显式 evergreen
      { ...base, id: 'c', theme: '历史', cardStatus: 'archived' },  // 显式 archived
      { ...base, id: 'd', theme: '历史' },                          // 派生 digested
    ]
    expect(countBlocksByStatus(blocks as any)).toEqual({ inbox: 1, digested: 1, evergreen: 1, archived: 1 })
  })

  it('脏数组防御', () => {
    expect(countBlocksByStatus(null)).toEqual({ inbox: 0, digested: 0, evergreen: 0, archived: 0 })
  })
})

describe('状态元数据', () => {
  it('四个状态都有 label/icon/desc', () => {
    for (const s of CARD_STATUS_LIST) {
      expect(CARD_STATUS_META[s].label.length).toBeGreaterThan(0)
      expect(CARD_STATUS_META[s].icon.length).toBeGreaterThan(0)
      expect(CARD_STATUS_META[s].desc.length).toBeGreaterThan(0)
    }
  })
})
