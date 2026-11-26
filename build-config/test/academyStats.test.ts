/**
 * 「专业画像」（学院隐喻）口径回归。
 * 锁死：
 *   - 一级标签 = 专业，count 按「块」去重（2026-11-10 统一口径：同一块多个同根子标签只算 1 人）
 *   - 建设等级 / 学科评估等级 / 热度 的分档边界
 *   - 共现（辅修）、子系目（subDirs）、代表人物学位阈值
 *   - 「今日新增 / 今日活跃」两个口径互斥（只改不算新增、没改不算活跃）
 */
import { describe, it, expect } from '@jest/globals'
import {
  getGradeColor,
  getBuildColor,
  getDegreeIcon,
  isTodayNew,
  isTodayActive,
  computeTopicStats,
  computeDomainCooccurrence,
  PROF_ICONS,
} from '../../src/core/academyStats'
import { HighlightBlock } from '../../src/types'

const DAY = 86400_000

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: '正文',
    theme: '',
    tags: [],
    filePath: 'note.md',
    lineNumber: 1,
    createdAt: partial.createdAt ?? Date.now(),
    updatedAt: partial.updatedAt ?? Date.now(),
    ...partial,
  } as HighlightBlock
}

describe('配色 / 图标映射', () => {
  it('学科评估等级配色覆盖 ABC 四档，未知值回退灰色', () => {
    expect(getGradeColor('A+')).toBe('#ca8a04')
    expect(getGradeColor('A')).toBe('#16a34a')
    expect(getGradeColor('A-')).toBe('#0891b2')
    expect(getGradeColor('B')).toBe('#6b7280')
    expect(getGradeColor('C')).toBe('#9ca3af')
    expect(getGradeColor('不存在的等级')).toBe('#9ca3af')
  })

  it('建设等级配色：王牌 > 重点 > 新兴', () => {
    expect(getBuildColor('王牌专业')).toBe('#ca8a04')
    expect(getBuildColor('重点专业')).toBe('#7c3aed')
    expect(getBuildColor('新兴专业')).toBe('#3b82f6')
    expect(getBuildColor('') ).toBe('#3b82f6')
  })

  it('学位图标：博士 / 硕士 / 学士', () => {
    expect(getDegreeIcon('博士')).toBe('🎓')
    expect(getDegreeIcon('硕士')).toBe('📜')
    expect(getDegreeIcon('学士')).toBe('📘')
  })
})

describe('isTodayNew / isTodayActive - 两个口径互斥', () => {
  it('今天创建 → 新增；createdAt 缺失或非今日 → 不算新增', () => {
    expect(isTodayNew(mkBlock({ id: 'a' }))).toBe(true)
    expect(isTodayNew(mkBlock({ id: 'b', createdAt: Date.now() - DAY }))).toBe(false)
    expect(isTodayNew(mkBlock({ id: 'c', createdAt: undefined as any }))).toBe(false)
    expect(isTodayNew(mkBlock({ id: 'd', createdAt: 0 }))).toBe(false)
  })

  it('今天修改且修改时间 ≠ 创建时间 → 活跃；时间相同 → 不算活跃', () => {
    const now = Date.now()
    expect(isTodayActive(mkBlock({ id: 'a', createdAt: now - DAY, lastModifiedAt: now }))).toBe(true)
    // 只创建没修改（lastModifiedAt 与 createdAt 相同）不算活跃
    expect(isTodayActive(mkBlock({ id: 'b', createdAt: now, lastModifiedAt: now }))).toBe(false)
    // 修改发生在昨天不算活跃
    expect(isTodayActive(mkBlock({ id: 'c', createdAt: now - 10 * DAY, lastModifiedAt: now - DAY }))).toBe(false)
    expect(isTodayActive(mkBlock({ id: 'd', createdAt: now }))).toBe(false)
  })
})

describe('computeTopicStats - 专业画像', () => {
  const now = Date.now()
  const yesterday = now - DAY

  function sampleBlocks(): HighlightBlock[] {
    return [
      mkBlock({ id: 'b1', title: '甲', tags: ['文科/历史'], createdAt: now }),
      mkBlock({ id: 'b2', title: '乙', tags: ['文科/哲学'], createdAt: now }),
      mkBlock({ id: 'b3', title: '丙', tags: ['文科/历史'], createdAt: now }),
      mkBlock({ id: 'b4', title: '丁', tags: ['理科'], createdAt: yesterday }),
      mkBlock({
        id: 'b5',
        title: '甲',
        tags: ['文科/历史', '理科'],
        createdAt: yesterday,
        lastModifiedAt: now,
        userRating: 5,
      }),
    ]
  }

  it('一级标签即专业，按总出现次数倒序；count 按标签路径计而非按块计', () => {
    const stats = computeTopicStats(sampleBlocks())
    expect(stats.map((t) => t.name)).toEqual(['文科', '理科'])
    // 文科：b1/b2/b3 各 1 条路径 + b5 1 条 = 4
    expect(stats[0].count).toBe(4)
    // 理科：b4 + b5 = 2
    expect(stats[1].count).toBe(2)
  })

  it('子系目按次数倒序，最多 6 个', () => {
    const wenke = computeTopicStats(sampleBlocks())[0]
    expect(wenke.subDirs).toEqual([
      { name: '历史', count: 3 },
      { name: '哲学', count: 1 },
    ])
  })

  it('今日新增 / 今日活跃分别统计：只改不算新增、只建不算活跃', () => {
    const wenke = computeTopicStats(sampleBlocks())[0]
    expect(wenke.todayNew).toBe(3) // b1 b2 b3
    expect(wenke.todayActive).toBe(1) // b5（昨天建、今天改）
    const like = computeTopicStats(sampleBlocks())[1]
    expect(like.todayNew).toBe(0)
    expect(like.todayActive).toBe(1)
  })

  it('平均评分只统计打了分的块（缺分不按 0 稀释）', () => {
    const wenke = computeTopicStats(sampleBlocks())[0]
    expect(wenke.avgRating).toBe(5) // 只有 b5 打分
  })

  it('权重公式：count + (新增+活跃)×3 + 均分×count×0.6', () => {
    const [wenke, like] = computeTopicStats(sampleBlocks())
    expect(wenke.score).toBe(28) // 4 + 4×3 + 5×4×0.6
    expect(like.score).toBe(11) // 2 + 1×3 + 5×2×0.6
  })

  it('学科评估：首位 A、末位 C；规模 ≥20 且权重大 → A+', () => {
    const [wenke, like] = computeTopicStats(sampleBlocks())
    expect(wenke.grade).toBe('A')
    expect(like.grade).toBe('C')

    const big = Array.from({ length: 20 }, (_, i) =>
      mkBlock({ id: `big${i}`, tags: ['法政'] }),
    )
    const only = computeTopicStats(big)
    expect(only).toHaveLength(1)
    expect(only[0].count).toBe(20)
    expect(only[0].grade).toBe('A+')
    expect(only[0].buildLevel).toBe('王牌专业')
  })

  it('建设等级：≥20 王牌 / ≥5 重点 / 其余新兴', () => {
    const five = computeTopicStats(
      Array.from({ length: 5 }, (_, i) => mkBlock({ id: `f${i}`, tags: ['经济'] })),
    )
    expect(five[0].buildLevel).toBe('重点专业')
    const two = computeTopicStats(
      Array.from({ length: 2 }, (_, i) => mkBlock({ id: `t${i}`, tags: ['经济'] })),
    )
    expect(two[0].buildLevel).toBe('新兴专业')
  })

  it('共现成为「辅修专业」；代表人物按块数排序，学位看出现次数', () => {
    const [wenke] = computeTopicStats(sampleBlocks())
    expect(wenke.coMajors).toEqual(['理科'])
    expect(wenke.repScholars[0]).toEqual({ title: '甲', count: 2, degree: '学士' })

    const many = computeTopicStats([
      ...Array.from({ length: 5 }, (_, i) => mkBlock({ id: `m${i}`, title: '高产', tags: ['法政'] })),
    ])
    expect(many[0].repScholars[0].degree).toBe('博士')
  })

  it('热度按最大活跃度归一化到 0~1', () => {
    const [wenke, like] = computeTopicStats(sampleBlocks())
    expect(wenke.heat).toBe(1) // (3×2+1) 为最大值
    expect(like.heat).toBeCloseTo(1 / 7, 5)
  })

  it('图标按专业顺序从图标池取，循环不越界', () => {
    expect(PROF_ICONS.length).toBeGreaterThan(3)
    const stats = computeTopicStats(sampleBlocks())
    expect(stats[0].icon).toBe(PROF_ICONS[0])
    expect(stats[1].icon).toBe(PROF_ICONS[1])
  })

  it('2026-11-10 口径统一：同一块打多个同根标签只算 1 位居民（防回归锁）', () => {
    const blocks = [
      mkBlock({ id: 'x1', title: '甲', tags: ['编程/前端', '编程/后端'] }),
      mkBlock({ id: 'x2', title: '乙', tags: ['编程/前端'] }),
    ]
    const [bianCheng] = computeTopicStats(blocks)
    expect(bianCheng.name).toBe('编程')
    // 旧口径会数出 3 条标签路径；现在按块去重 = 2 位居民
    expect(bianCheng.count).toBe(2)
    expect(bianCheng.subDirs).toEqual([
      { name: '前端', count: 2 },
      { name: '后端', count: 1 },
    ])
    // 学位也按块计，甲只有 1 块，不能因为打了两个子标签就升成「深耕 2」
    expect(bianCheng.repScholars.reduce((s, r) => s + r.count, 0)).toBe(2)
  })

  it('共现按块去重：同一块两个同根标签不产生自配对', () => {
    const blocks = [
      mkBlock({ id: 'c1', tags: ['编程/前端', '编程/后端', '设计'] }),
      mkBlock({ id: 'c2', tags: ['编程', '设计'] }),
    ]
    expect(computeDomainCooccurrence(blocks)).toEqual([{ a: '编程', b: '设计', count: 2 }])
  })

  it('空库返回空数组，不抛错', () => {
    expect(computeTopicStats([])).toEqual([])
    expect(computeDomainCooccurrence([])).toEqual([])
  })

  it('标题缺失的块记作「未命名居民」，不产生空代表人物', () => {
    const blocks = [
      mkBlock({ id: 'd1', tags: ['文科'], title: undefined }),
      mkBlock({ id: 'd2', tags: ['文科'], title: '' }),
    ]
    const stats = computeTopicStats(blocks)
    expect(stats).toHaveLength(1)
    expect(stats[0].repScholars[0].title).toBe('未命名居民')
    expect(stats[0].repScholars[0].count).toBe(2)
  })
})
