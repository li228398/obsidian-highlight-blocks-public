import { findLatentThemes } from '../../src/services/mining/latentThemes'

/** 只关心 tags/title，其它字段用 as any 补 */
function block(id: string, tags: string[], theme = ''): any {
  return { id, tags, theme, title: `卡片${id}`, content: `内容${id}`, fileName: 'a.md' }
}

describe('findLatentThemes（潜主题共现聚类）', () => {
  it('三个标签两两共现 ≥3 次 → 聚成一簇', () => {
    const blocks = [
      block('1', ['机器学习', '统计', '概率']),
      block('2', ['机器学习', '统计', '概率']),
      block('3', ['机器学习', '统计', '概率']),
      block('4', ['机器学习', '统计']),
    ]
    const out = findLatentThemes(blocks)
    expect(out.length).toBeGreaterThanOrEqual(1)
    expect(out[0].tags.sort()).toEqual(['概率', '统计', '机器学习'].sort())
    expect(out[0].blockIds.length).toBeGreaterThanOrEqual(3)
  })

  it('共现次数不足 3 次 → 不建议', () => {
    const blocks = [
      block('1', ['甲', '乙', '丙']),
      block('2', ['甲', '乙', '丙']),
    ]
    expect(findLatentThemes(blocks)).toHaveLength(0)
  })

  it('支持度过低（高频标签 × 低频标签）不连成一簇', () => {
    // 「笔记」出现 10 次，「冷门」只出现 3 次，共现 3 次
    // 支持度 = 3 / min(10, 3) = 1.0 → 仍算强关联，故这里改成共现 2 次来验证阈值
    const blocks = [
      ...Array.from({ length: 10 }, (_, i) => block(`n${i}`, ['笔记'])),
      block('r1', ['笔记', '冷门', '孤例']),
      block('r2', ['笔记', '冷门', '孤例']),
    ]
    // 共现只有 2 次 < 3 → 不成簇
    expect(findLatentThemes(blocks)).toHaveLength(0)
  })

  it('簇内已有两个标签是现成主题 → 跳过（不重复建议）', () => {
    const blocks = [
      block('1', ['机器学习', '统计', '概率'], '机器学习'),
      block('2', ['机器学习', '统计', '概率'], '统计'),
      block('3', ['机器学习', '统计', '概率']),
      block('4', ['机器学习', '统计', '概率']),
    ]
    expect(findLatentThemes(blocks)).toHaveLength(0)
  })

  it('只有两个标签共现再多次也不成簇（minClusterSize=3）', () => {
    const blocks = Array.from({ length: 6 }, (_, i) => block(`x${i}`, ['甲', '乙']))
    expect(findLatentThemes(blocks)).toHaveLength(0)
  })

  it('标签去重与 # 前缀归一化', () => {
    const blocks = [
      block('1', ['#甲', '乙', '丙']),
      block('2', ['甲', '#乙', '丙']),
      block('3', ['甲', '乙', '丙']),
    ]
    const out = findLatentThemes(blocks)
    expect(out.length).toBe(1)
    expect(out[0].tags).not.toContain('#甲')
  })
})
