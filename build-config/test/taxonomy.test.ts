/**
 * 大河田野七态解析（T0.1）
 * 重点不是"能跑"，而是**优先级不能乱**——乱了水位条求和必然不等于总数。
 */
import {
  BLOCK_STATES,
  STATE_DEFS,
  WATER_LEVEL_CELLS,
  ZONE_OF,
  resolveBlockState,
  countStates,
  sumCounts,
  checkWaterLevel,
  formatRate,
  pickSources,
  sourceKeysFromReasons,
  RATE_DEFS,
} from '../../src/components/field-manor/taxonomy'

describe('七态定义', () => {
  it('七态齐备且每个都有文案', () => {
    expect(BLOCK_STATES).toHaveLength(7)
    for (const k of BLOCK_STATES) {
      expect(STATE_DEFS[k].label).toBeTruthy()
      expect(STATE_DEFS[k].icon).toBeTruthy()
      expect(STATE_DEFS[k].hint).toBeTruthy()
      expect(STATE_DEFS[k].next).toBeTruthy()
    }
  })

  it('首页六格只取河三格 + 田三格，不含"已放走"', () => {
    expect(WATER_LEVEL_CELLS).toEqual(['new', 'backlog', 'parked', 'gate2', 'kept', 'used'])
    expect(WATER_LEVEL_CELLS).not.toContain('released')
    expect(WATER_LEVEL_CELLS.every((k) => ZONE_OF[k] !== 'exit')).toBe(true)
  })
})

describe('状态解析优先级', () => {
  it('放走最优先：即使曾经产出过，也归"已放走"', () => {
    expect(resolveBlockState({ released: true, used: true, curated: true })).toBe('released')
  })

  it('有产出就是"已用"，不再算库存', () => {
    expect(resolveBlockState({ used: true, curated: true, inPool: true })).toBe('used')
  })

  it('过了二筛 → 已留下（良田），不再算待复筛', () => {
    expect(resolveBlockState({ curated: true, inPool: true, ripe: true })).toBe('kept')
  })

  it('在池子里但没过二筛 → 待复筛', () => {
    expect(resolveBlockState({ inPool: true })).toBe('gate2')
  })

  it('点了"留"但还没进池 → 待复筛（不能凭空消失）', () => {
    expect(resolveBlockState({ ripe: true, inInbox: true })).toBe('gate2')
  })

  it('暂放是用户显式决定，不能被"新进来"覆盖', () => {
    expect(resolveBlockState({ parked: true, inInbox: true })).toBe('parked')
  })

  it('超过 7 天且未被认领 → 积压（这是原实现会漏掉的一段）', () => {
    expect(resolveBlockState({ inInbox: false })).toBe('backlog')
  })

  it('收件箱内 → 新进来', () => {
    expect(resolveBlockState({ inInbox: true })).toBe('new')
  })

  it('空对象兜底为积压，不抛错', () => {
    expect(resolveBlockState({})).toBe('backlog')
  })
})

describe('计数与水位自检', () => {
  it('一块只计一次，求和等于条数', () => {
    const list = [
      { released: true, used: true },
      { used: true },
      { curated: true },
      { inPool: true },
      { ripe: true },
      { parked: true },
      { inInbox: true },
      {},
    ]
    const c = countStates(list)
    expect(sumCounts(c)).toBe(list.length)
    expect(c.released).toBe(1)
    expect(c.used).toBe(1)
    expect(c.kept).toBe(1)
    expect(c.gate2).toBe(2) // inPool + ripe
    expect(c.parked).toBe(1)
    expect(c.new).toBe(1)
    expect(c.backlog).toBe(1)
  })

  it('水位不平能被检出（diff 为负说明有块没被认领）', () => {
    const c = countStates([{ inInbox: true }])
    const r = checkWaterLevel(c, 3)
    expect(r.ok).toBe(false)
    expect(r.counted).toBe(1)
    expect(r.diff).toBe(-2)
  })

  it('水位相等时通过', () => {
    const c = countStates([{ inInbox: true }, { parked: true }])
    expect(checkWaterLevel(c, 2).ok).toBe(true)
  })
})

describe('通过率：必须带分母', () => {
  it('31/48 → 65%，分数文案保留分母', () => {
    const r = formatRate(31, 48)
    expect(r.percent).toBe('65%')
    expect(r.fraction).toBe('31/48')
    expect(r.empty).toBe(false)
  })

  it('分母为 0 显示 — 而不是 0%，避免"看起来全死了"', () => {
    const r = formatRate(0, 0)
    expect(r.percent).toBe('—')
    expect(r.fraction).toBe('0/0')
    expect(r.empty).toBe(true)
    expect(r.ratio).toBe(0)
  })

  it('异常输入不产生 NaN', () => {
    const r = formatRate(NaN, -3)
    expect(r.percent).toBe('—')
    expect(Number.isNaN(r.ratio)).toBe(false)
  })

  it('三个率都有"存量口径"的旧名字，事件表上线前不许叫通过率', () => {
    expect(RATE_DEFS.gate1.stockLabel).toBe('初筛留存比')
    expect(RATE_DEFS.gate2.stockLabel).toBe('复筛留存比')
    expect(RATE_DEFS.produced.stockLabel).toBe('产出比')
  })
})

describe('来源标签', () => {
  it('最多显示 2 个，其余收成 more 且可用 rest 逐条列出', () => {
    const p = pickSources(['fieldKeep', 'autoGate', 'highRef', 'plan'])
    expect(p.shown.map((s) => s.label)).toEqual(['初筛直留', '自动过闸'])
    expect(p.more).toBe(2)
    expect(p.rest.map((s) => s.label)).toEqual(['高引用', '计划引用'])
  })

  it('把旧入池原因字符串翻成来源键（服务层改名前靠它兼容）', () => {
    expect(sourceKeysFromReasons(['🌾 初筛直留'])).toEqual(['fieldKeep'])
    expect(sourceKeysFromReasons(['⭐3', '📌 计划引用', '🍎 已用'])).toEqual(['highRating', 'plan', 'used'])
    expect(sourceKeysFromReasons(['💯 >85分'])).toEqual(['health'])
    expect(sourceKeysFromReasons(['认不出的原因'])).toEqual([])
    expect(sourceKeysFromReasons(['❤ 收藏', '❤ 收藏'])).toEqual(['favorite'])
  })

  it('去重后不重复计数', () => {
    const p = pickSources(['favorite', 'favorite'])
    expect(p.shown).toHaveLength(1)
    expect(p.more).toBe(0)
  })
})
