/**
 * 记忆森林 · 身份唯一性护栏（2026-10-16 重构方案 P0）
 *
 * 这组测试锁死三件事，目的是让"落叶堆里混着绿叶开花"那类 bug **结构性不可能复发**：
 *   ① 一个块在同一时刻只有一个身份（computeStatus）；
 *   ② 成长阶段是纯函数、且**不受身份/状态字段影响**；
 *   ③ 老数据里的状态值一律能被归一，不产生"未知身份"。
 * 外加一条"常量钉死"：阈值/窗口一改就是改全库行为，故逐项锁值。
 */
import {
  BlockStatus,
  LEGACY_STATUS_MAP,
  STATUS_CONFIG,
  STATUS_WEIGHT_STYLE,
  GROWTH_STAGE_CONFIG,
  computeOverdueDays,
  computeStatus,
  effectiveNextReview,
  getGrowthStage,
  getNetReps,
  normalizeLegacyStatus,
  type MemoryMeta,
} from '../../src/components/MemoryEcoView/types'
import {
  FALLBACK_FIRST_INTERVAL_DAYS,
  GLACIER_SINK_DEFAULT,
  GLACIER_SINK_RANGE,
  GROWTH_NET_REPS,
  LOOSE_WINDOW_DAYS,
  QUALITY_R_THRESHOLDS,
  UPCOMING_WINDOW_DAYS,
  resolveGlacierSinkDays,
} from '../../src/components/MemoryEcoView/constants'

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
/** 固定"今天 0 点"，让逾期判定不受运行时刻影响 */
const todayMid = (() => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
})()

const mkMeta = (over: Partial<MemoryMeta> = {}): MemoryMeta =>
  ({
    lastReview: 0,
    reviewCount: 0,
    interval: 0,
    easeFactor: 2.5,
    nextReview: 0,
    difficulty: 0,
    wateringHistory: [],
    currentState: 'bud',
    attachedTreeId: 'wild',
    fallenAt: null,
    frozenLevel: 'none',
    ...over,
  }) as MemoryMeta

// ─────────────────────────────────────────────────────────────
describe('① 一个块只有一个身份（computeStatus）', () => {
  it('优先级顺序：冻土 > 苔原 > 嫩芽 > 逾期 > 松动 > 树上三档', () => {
    const createdAt = todayMid - 100 * DAY
    // 同时满足多个条件时，只应返回最该动手的那个身份
    const meta = mkMeta({
      reviewCount: 9,
      fsrsReps: 9,
      fsrsLapses: 0,
      fsrsStability: 120,
      lastReview: todayMid - 130 * DAY,
      nextReview: todayMid - 5 * DAY, // 逾期 5 天
      frozenLevel: 'shallow', // 又在冻土里
      tundraPending: true, // 又是苔原中转
    })
    expect(computeStatus(meta, createdAt, now)).toBe<BlockStatus>('frozen')

    const thawOnly = { ...meta, frozenLevel: 'none' as const }
    expect(computeStatus(thawOnly, createdAt, now)).toBe<BlockStatus>('thaw')
  })

  it('从未复习 → 嫩芽（哪怕创建很久了：没被照料 ≠ 被遗忘）', () => {
    const createdAt = todayMid - 400 * DAY
    expect(computeStatus(mkMeta({ nextReview: 0 }), createdAt, now)).toBe<BlockStatus>('bud')
  })

  it('逾期 1 天即掉落；今天到期不算逾期', () => {
    const createdAt = todayMid - 30 * DAY
    const base = { reviewCount: 3, fsrsReps: 3, lastReview: todayMid - 3 * DAY }
    expect(computeStatus(mkMeta({ ...base, nextReview: todayMid - DAY }), createdAt, now)).toBe<BlockStatus>('fallen')
    expect(computeStatus(mkMeta({ ...base, nextReview: todayMid + 5 * 3600 * 1000 }), createdAt, now)).not.toBe<BlockStatus>('fallen')
  })

  it('树上三档由留存概率决定；精品额外要求从未遗忘', () => {
    const createdAt = todayMid - 60 * DAY
    // 固定 now，让 Δt 是整数天（否则"当天已过去几小时"会让 R 漂过阈值）
    const T = todayMid + 12 * 3600 * 1000
    const base = { reviewCount: 5, fsrsReps: 5, lastReview: T - 5 * DAY, nextReview: todayMid + 40 * DAY }
    // S=10，Δt=5 → R = 0.9^0.5 ≈ 0.949 ≥ 0.9 → 优质
    expect(computeStatus(mkMeta({ ...base, fsrsStability: 10, fsrsLapses: 0 }), createdAt, T)).toBe<BlockStatus>('excellent')
    // S=100 → R = 0.9^0.05 ≈ 0.995 ≥ 0.97 且无遗忘 → 精品
    expect(computeStatus(mkMeta({ ...base, fsrsStability: 100, fsrsLapses: 0 }), createdAt, T)).toBe<BlockStatus>('prime')
    // 同样概率但忘过 → 只能到优质（精品要"从未遗忘"）
    expect(computeStatus(mkMeta({ ...base, fsrsStability: 100, fsrsLapses: 1 }), createdAt, T)).toBe<BlockStatus>('excellent')
    // S=3 → R = 0.9^1.67 ≈ 0.835 < 0.9 → 普通
    expect(computeStatus(mkMeta({ ...base, fsrsStability: 3, fsrsLapses: 2 }), createdAt, T)).toBe<BlockStatus>('normal')
  })
})

// ─────────────────────────────────────────────────────────────
describe('② 成长阶段是纯函数，与身份无关', () => {
  it('阈值 1/3/6（绿叶/开花/果实），lapses 会拖慢成长', () => {
    expect(getGrowthStage({ fsrsReps: 0 })).toBe('leaf')
    expect(getGrowthStage({ fsrsReps: 1 })).toBe('leaf')
    expect(getGrowthStage({ fsrsReps: 3 })).toBe('flower')
    expect(getGrowthStage({ fsrsReps: 6 })).toBe('fruit')
    expect(getGrowthStage({ fsrsReps: 8, fsrsLapses: 5 })).toBe('flower') // 净历练 3
  })

  it('同一 meta 两次调用结果一致（纯函数）', () => {
    const meta = { fsrsReps: 4, fsrsLapses: 1 }
    expect(getGrowthStage(meta)).toBe(getGrowthStage(meta))
  })

  it('不受 currentState / frozenLevel 影响 —— 身份再糟也不改成长', () => {
    const a = { fsrsReps: 6 }
    const b = { fsrsReps: 6, currentState: 'litter' as const }
    const c = { fsrsReps: 6, currentState: 'leaf' as const }
    expect(getGrowthStage(a)).toBe('fruit')
    expect(getGrowthStage(b)).toBe('fruit')
    expect(getGrowthStage(c)).toBe('fruit')
  })

  it('身份是 fallen 的块照样可以是果实成长（两个概念可同时成立）', () => {
    const meta = mkMeta({
      reviewCount: 8,
      fsrsReps: 8,
      lastReview: todayMid - 40 * DAY,
      nextReview: todayMid - DAY,
      fsrsStability: 5,
    })
    expect(computeStatus(meta, todayMid - 60 * DAY, now)).toBe<BlockStatus>('fallen')
    expect(getGrowthStage(meta)).toBe('fruit')
  })
})

// ─────────────────────────────────────────────────────────────
describe('③ 老数据一律能被归一，不产生未知身份', () => {
  it('三个有映射的老 key', () => {
    expect(normalizeLegacyStatus('yellow')).toBe('loose')
    expect(normalizeLegacyStatus('litter')).toBe('fallen')
    expect(normalizeLegacyStatus('tundra')).toBe('thaw')
    expect(normalizeLegacyStatus('bud')).toBe('bud')
  })

  it('成长类老值没有映射（它们本就不该是身份）→ 返回 null，调用方应改走重算', () => {
    expect(normalizeLegacyStatus('leaf')).toBeNull()
    expect(normalizeLegacyStatus('flower')).toBeNull()
    expect(normalizeLegacyStatus('fruit')).toBeNull()
    expect(LEGACY_STATUS_MAP.leaf).toBeUndefined()
    expect(LEGACY_STATUS_MAP.flower).toBeUndefined()
    expect(LEGACY_STATUS_MAP.fruit).toBeUndefined()
  })

  it('未知值 / 非字符串 → null（不得猜一个身份出来）', () => {
    expect(normalizeLegacyStatus('banana')).toBeNull()
    expect(normalizeLegacyStatus(undefined)).toBeNull()
    expect(normalizeLegacyStatus(42)).toBeNull()
    expect(normalizeLegacyStatus(null)).toBeNull()
  })

  it('成长类老值走重算后一定能落到合法身份', () => {
    const createdAt = todayMid - 30 * DAY
    const meta = mkMeta({ reviewCount: 2, fsrsReps: 2, lastReview: todayMid - 2 * DAY, nextReview: todayMid + 30 * DAY })
    expect(computeStatus(meta, createdAt, now)).toBe<BlockStatus>('normal')
  })
})

// ─────────────────────────────────────────────────────────────
describe('④ 逾期天数：唯一实现，口径与旧版一致', () => {
  it('今天到期 = 0；昨天到期 = 1；按本地日期 0 点为界', () => {
    const createdAt = todayMid - 30 * DAY
    expect(computeOverdueDays({ nextReview: todayMid + 3600 * 1000 }, createdAt, now)).toBe(0)
    expect(computeOverdueDays({ nextReview: todayMid - 1 }, createdAt, now)).toBe(1)
    expect(computeOverdueDays({ nextReview: todayMid - 5 * DAY }, createdAt, now)).toBe(5)
  })

  it('nextReview 缺失/早于创建时间 → 兜底"创建 + 2 天"', () => {
    const createdAt = todayMid - 30 * DAY
    expect(computeOverdueDays({}, createdAt, now)).toBe(28) // 30 - 2
    expect(effectiveNextReview({}, createdAt)).toBe(createdAt + FALLBACK_FIRST_INTERVAL_DAYS * DAY)
    expect(effectiveNextReview({ nextReview: createdAt - DAY }, createdAt)).toBe(
      createdAt + FALLBACK_FIRST_INTERVAL_DAYS * DAY,
    )
  })

  it('与落叶堆原先的 daysDiff 口径一致（grouping 不会漂移）', () => {
    // createdAt 要足够早：nextReview 必须**严格大于** createdAt，否则走"创建 + 2 天"兜底
    const createdAt = todayMid - 1000 * DAY
    for (const offset of [-1, -2, -7, -30, -400]) {
      const next = todayMid + offset * DAY
      const legacyDaysDiff = Math.floor((next - todayMid) / DAY)
      const legacyOverdue = legacyDaysDiff < 0 ? Math.abs(legacyDaysDiff) : 0
      expect(computeOverdueDays({ nextReview: next }, createdAt, now)).toBe(legacyOverdue)
    }
  })
})

// ─────────────────────────────────────────────────────────────
describe('⑤ 常量与派生量：等于现网行为，改这里 = 改全库', () => {
  it('constants 的取值必须等于现网行为（改这里 = 改全库，故逐项钉住）', () => {
    expect(LOOSE_WINDOW_DAYS).toBe(3)
    expect(UPCOMING_WINDOW_DAYS).toEqual({ normal: 7, other: 3 })
    expect(GLACIER_SINK_DEFAULT).toEqual({ shallow: 30, mid: 60, deep: 120, bottom: 180 })
    // 默认必须复现原硬编码的四层线，否则"可配"会悄悄改了全库行为
    expect(resolveGlacierSinkDays()).toEqual({ shallow: 30, mid: 60, deep: 120, bottom: 180 })
    expect(GROWTH_NET_REPS).toEqual({ leaf: 1, flower: 3, fruit: 6 })
    expect(QUALITY_R_THRESHOLDS).toEqual({ excellent: 0.9, good: 0.75 })
  })

  it('冻土节奏：四层可配，且永远严格递增；脏数据/越界回落默认', () => {
    // 可配：四层各给一个数，就是各层真实生效的天数
    expect(resolveGlacierSinkDays({ shallow: 14, mid: 29, deep: 44, bottom: 59 }))
      .toEqual({ shallow: 14, mid: 29, deep: 44, bottom: 59 })

    // 越界钳制到区间端点（不是丢弃整份配置）
    const { min, max } = GLACIER_SINK_RANGE
    expect(resolveGlacierSinkDays({ bottom: 99999 })).toEqual({ shallow: 30, mid: 60, deep: 120, bottom: max })

    // 用户把后面的层拖到前面（mid < shallow）：自动顶开成严格递增，绝不出现"中层比浅层早"
    expect(resolveGlacierSinkDays({ shallow: 100, mid: 30, deep: 40, bottom: 50 }))
      .toEqual({ shallow: 100, mid: 101, deep: 102, bottom: 103 })
    // 全部压到下限：钳到 min 之后再逐层 +1
    expect(resolveGlacierSinkDays({ shallow: 1, mid: 1, deep: 1, bottom: 1 }))
      .toEqual({ shallow: min, mid: min + 1, deep: min + 2, bottom: min + 3 })

    // 脏数据：缺字段 / 非数字 / null / undefined → 默认 30/60/120/180
    const def = { shallow: 30, mid: 60, deep: 120, bottom: 180 }
    expect(resolveGlacierSinkDays(undefined)).toEqual(def)
    expect(resolveGlacierSinkDays(null)).toEqual(def)
    expect(resolveGlacierSinkDays({} as never)).toEqual(def)
    expect(resolveGlacierSinkDays({ shallow: NaN, mid: Number('x'), deep: null, bottom: undefined } as never)).toEqual(def)

    // 单调性：任意组合都满足 shallow < mid < deep < bottom
    for (const shallow of [7, 30, 300, 720]) {
      for (const mid of [7, 60, 200, 720]) {
        for (const bottom of [7, 180, 720]) {
          const s = resolveGlacierSinkDays({ shallow, mid, bottom })
          expect(s.shallow).toBeLessThan(s.mid)
          expect(s.mid).toBeLessThan(s.deep)
          expect(s.deep).toBeLessThan(s.bottom)
        }
      }
    }
  })

  it('净历练 = 成功复习 − 遗忘（下限 0）', () => {
    expect(getNetReps({ fsrsReps: 5 })).toBe(5)
    expect(getNetReps({ fsrsReps: 5, fsrsLapses: 2 })).toBe(3)
    expect(getNetReps({ reviewCount: 4 })).toBe(4)
    expect(getNetReps({ fsrsReps: 1, fsrsLapses: 9 })).toBe(0)
  })
})

// ─────────────────────────────────────────────────────────────
describe('⑥ 新身份的展示配置（STATUS_CONFIG）', () => {
  const ALL: BlockStatus[] = ['frozen', 'thaw', 'fallen', 'loose', 'prime', 'excellent', 'normal', 'bud']

  it('八个身份一个不少，且都有图标/文案/颜色/提示', () => {
    expect(Object.keys(STATUS_CONFIG).sort()).toEqual([...ALL].sort())
    for (const k of ALL) {
      const c = STATUS_CONFIG[k]
      expect(typeof c.label).toBe('string')
      expect(c.label.length).toBeGreaterThan(0)
      expect(typeof c.color).toBe('string')
      expect(c.color.startsWith('#')).toBe(true)
      expect(typeof c.hint).toBe('string')
      expect(c.hint.length).toBeGreaterThan(0)
      // 除"普通"外都要有图标（普通刻意留空：不给健康块加噪音）
      if (k !== 'normal') expect(c.icon.length).toBeGreaterThan(0)
    }
  })

  it('文案用新名字：松动 / 掉落 / 冻结 / 苔原中转 / 精品，不许回退成黄叶/落叶/冰叶', () => {
    const labels = ALL.map((k) => STATUS_CONFIG[k].label)
    expect(labels).toEqual(['冻结', '苔原中转', '掉落', '松动', '精品', '优质', '普通', '嫩芽'])
    for (const old of ['黄叶', '落叶', '冰叶']) {
      expect(labels.includes(old)).toBe(false)
    }
  })

  it('显示比重（规矩 A）：出事的身份徽标更重，树上三档最轻', () => {
    expect(STATUS_CONFIG.fallen.weight).toBe('alert')
    expect(STATUS_CONFIG.loose.weight).toBe('alert')
    expect(STATUS_CONFIG.frozen.weight).toBe('strong')
    expect(STATUS_CONFIG.thaw.weight).toBe('strong')
    expect(STATUS_CONFIG.prime.weight).toBe('soft')
    expect(STATUS_CONFIG.normal.weight).toBe('soft')
    // alert 的字号/字重必须 ≥ soft，否则"放大徽标"是空话
    expect(STATUS_WEIGHT_STYLE.alert.fontSize).toBeGreaterThan(STATUS_WEIGHT_STYLE.soft.fontSize)
    expect(STATUS_WEIGHT_STYLE.alert.fontWeight).toBeGreaterThanOrEqual(STATUS_WEIGHT_STYLE.soft.fontWeight)
  })

  it('颜色互不重复（同一屏里靠颜色区分身份）', () => {
    const colors = ALL.map((k) => STATUS_CONFIG[k].color)
    expect(new Set(colors).size).toBe(ALL.length)
  })

  it('成长阶段有独立配置，且文案不随身份改名而变（绿叶/开花/果实）', () => {
    expect(Object.keys(GROWTH_STAGE_CONFIG).sort()).toEqual(['flower', 'fruit', 'leaf'])
    expect(GROWTH_STAGE_CONFIG.leaf.label).toBe('绿叶')
    expect(GROWTH_STAGE_CONFIG.flower.label).toBe('开花')
    expect(GROWTH_STAGE_CONFIG.fruit.label).toBe('果实')
    // 身份配置里不该出现成长档位（两套语汇彻底分开）
    for (const k of ALL) expect(['绿叶', '开花', '果实'].includes(STATUS_CONFIG[k].label)).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────
describe('⑦ 老数据自愈与身份合法性（P1 收官）', () => {
  it('7 个旧 LeafState 值都能落到合法身份（有映射的映射，成长值靠重算）', () => {
    expect(normalizeLegacyStatus('yellow')).toBe('loose')
    expect(normalizeLegacyStatus('litter')).toBe('fallen')
    expect(normalizeLegacyStatus('tundra')).toBe('thaw')
    expect(normalizeLegacyStatus('bud')).toBe('bud')
    // 成长值没有映射 —— 它们本就不该是身份，遇到必须重算
    for (const g of ['leaf', 'flower', 'fruit']) expect(normalizeLegacyStatus(g)).toBeNull()
  })

  it('被误写成成长值的老数据，重算后回到真实身份（自愈）', () => {
    const createdAt = todayMid - 60 * DAY
    const stale = mkMeta({
      reviewCount: 4,
      fsrsReps: 4,
      lastReview: todayMid - 40 * DAY,
      nextReview: todayMid - 5 * DAY,
      currentState: 'leaf', // 老数据：逾期块被写成了成长值
    })
    expect(computeStatus(stale, createdAt, now)).toBe<BlockStatus>('fallen')
  })

  it('computeStatus 的返回值永远在 BlockStatus 枚举内（135 种组合抽样）', () => {
    const createdAt = todayMid - 200 * DAY
    const legal: BlockStatus[] = ['frozen', 'thaw', 'fallen', 'loose', 'prime', 'excellent', 'normal', 'bud']
    let n = 0
    for (const frozen of ['none', 'shallow', 'bottom'] as const)
      for (const rc of [0, 1, 9])
        for (const off of [-100, -1, 0, 5, 60])
          for (const stab of [0, 3, 50]) {
            const st = computeStatus(
              mkMeta({
                frozenLevel: frozen,
                reviewCount: rc,
                fsrsReps: rc,
                fsrsLapses: rc > 3 ? 1 : 0,
                fsrsStability: stab,
                lastReview: todayMid - 10 * DAY,
                nextReview: todayMid + off * DAY,
                tundraPending: off === 60,
              }),
              createdAt,
              now,
            )
            expect(legal.includes(st)).toBe(true)
            n++
          }
    expect(n).toBe(135)
  })
})
