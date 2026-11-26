/**
 * HB-20 田作仪表盘：只锁纯函数口径。
 * 仪表盘本身不重算过滤，所以这里不测「筛掉多少」，只测条件归因与异常信号的判定顺序。
 */
import { describe, it, expect } from '@jest/globals'
import {
  collectActiveFilters,
  resolveFarmSignal,
  FarmFilterState,
} from '../../src/views/FieldManorView/FarmDashboard'

const DEFAULT: FarmFilterState = {
  fieldFilter: 'all',
  pathFilter: 'all',
  srcFilter: 'all',
  pastureSearch: '',
  activeTheme: null,
}

describe('collectActiveFilters - 当前生效的筛选条件', () => {
  it('全是默认值时返回空，不会刷出「全部 / 全部」', () => {
    expect(collectActiveFilters(DEFAULT)).toEqual([])
  })

  it('田野筛选翻成中文标签，未知值原样保留', () => {
    expect(collectActiveFilters({ ...DEFAULT, fieldFilter: 'ripe' })).toEqual(['田野筛选：📋 已留下'])
    expect(collectActiveFilters({ ...DEFAULT, fieldFilter: 'picked' })).toEqual(['田野筛选：👆 手挑'])
    expect(collectActiveFilters({ ...DEFAULT, fieldFilter: 'weird' })).toEqual(['田野筛选：weird'])
  })

  it('五个维度按固定顺序列出，搜索词去首尾空格', () => {
    const s: FarmFilterState = {
      fieldFilter: 'raw',
      pathFilter: 'treasure',
      srcFilter: 'auto',
      pastureSearch: '  联邦  ',
      activeTheme: '历史',
    }
    expect(collectActiveFilters(s)).toEqual([
      '田野筛选：未留下',
      '良田路径：treasure',
      '来源：auto',
      '搜索：联邦',
      '主题：历史',
    ])
  })

  // 2026-11-21：途径从「与状态共用一个单值」拆成独立多选，摘要要能看出组内是 OR
  it('进入途径多选时用 / 连接，位置紧跟良田路径', () => {
    const s: FarmFilterState = {
      ...DEFAULT,
      pathFilter: 'curate',
      pathTags: ['field', 'market'],
      srcFilter: 'auto',
    }
    expect(collectActiveFilters(s)).toEqual([
      '良田路径：curate',
      '进入途径：field / market',
      '来源：auto',
    ])
  })

  it('进入途径为空数组时不占一行（避免「进入途径：」空标签）', () => {
    expect(collectActiveFilters({ ...DEFAULT, pathTags: [] })).toEqual([])
  })
})

describe('resolveFarmSignal - 红黄绿的判定顺序', () => {
  const base = {
    hasAnyBlocks: true,
    waterOk: true,
    inboxAll: 12,
    inboxHit: 8,
    pastureAll: 30,
    pastureHit: 14,
  }

  it('正常态是绿', () => {
    expect(resolveFarmSignal(base).level).toBe('ok')
  })

  it('全库没有块优先报红，且不会被「筛成 0」抢走', () => {
    const r = resolveFarmSignal({ ...base, hasAnyBlocks: false, inboxHit: 0 })
    expect(r.level).toBe('error')
    expect(r.text).toContain('还没有高亮块')
  })

  it('水位校准失败报红，优先级高于筛选过紧', () => {
    const r = resolveFarmSignal({ ...base, waterOk: false, pastureHit: 0 })
    expect(r.level).toBe('error')
    expect(r.text).toContain('水位')
  })

  it('有数据但任一列表被筛成 0 报黄，并给出恢复动作', () => {
    const a = resolveFarmSignal({ ...base, inboxHit: 0 })
    const b = resolveFarmSignal({ ...base, pastureHit: 0 })
    expect(a.level).toBe('warn')
    expect(b.level).toBe('warn')
    expect(a.text).toContain('清除全部筛选')
  })

  it('列表本来就是空的（全部=0）不算「筛太紧」，仍是绿', () => {
    expect(resolveFarmSignal({ ...base, inboxAll: 0, inboxHit: 0, pastureAll: 0, pastureHit: 0 }).level).toBe('ok')
  })
})
