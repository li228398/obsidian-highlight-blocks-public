/**
 * Flat Diff（去换行后的字符级 LCS）+ 重复聚类回归。
 * 锁死：
 *   - 去换行/可选去空白后比对（跨段落拆分不影响判定）
 *   - similarity = 相同字符数 / max(扁平长度A, 扁平长度B)
 *   - 超大输入（n×m > 4e6）退回 Dice 估算，避免 O(n*m) 内存爆炸
 *   - 精确重复按归一化签名分组；近似重复按阈值并查集聚类
 */
import { describe, it, expect } from '@jest/globals'
import {
  normalizeForCompare,
  diceSimilarity,
  flatDiff,
  clusterDuplicates,
} from '../../src/utils/flatDiff'

describe('normalizeForCompare', () => {
  it('去掉行内字段 [key:: value]，换行压成空格', () => {
    expect(normalizeForCompare('[theme:: 联邦] 正文\n第二行')).toBe('正文 第二行')
  })

  it('ignoreWhitespace 时连所有空白一起去掉', () => {
    expect(normalizeForCompare('[theme:: 联邦] 正文\n第二行', { ignoreWhitespace: true })).toBe('正文第二行')
    expect(normalizeForCompare(' a b ', { ignoreWhitespace: true })).toBe('ab')
  })

  it('空串与纯空白返回空串（不产生 undefined）', () => {
    expect(normalizeForCompare('')).toBe('')
    expect(normalizeForCompare('   \n\t ')).toBe('')
  })
})

describe('diceSimilarity - 字符二元组 Dice 系数', () => {
  it('完全相同 → 1；毫无共同二元组 → 0', () => {
    expect(diceSimilarity('今天天气很好', '今天天气很好')).toBe(1)
    expect(diceSimilarity('abc', 'xyz')).toBe(0)
  })

  it('部分重合落在 (0,1)：各 5 个二元组、共享 3 个 → 0.6', () => {
    expect(diceSimilarity('今天天气很好', '今天天气不错')).toBeCloseTo(0.6, 5)
  })

  it('双侧都没有二元组（长度 ≤1）时退化为「原文去空白后是否相等」', () => {
    expect(diceSimilarity('', '')).toBe(1)
    expect(diceSimilarity('', 'x')).toBe(0)
    expect(diceSimilarity('a', 'a')).toBe(1)
  })
})

describe('flatDiff - 主流程', () => {
  it('完全相同：单段 equal、similarity 1、坐标覆盖全串', () => {
    const r = flatDiff('abc', 'abc')
    expect(r.similarity).toBe(1)
    expect(r.aSegs).toEqual([{ start: 0, end: 3, type: 'equal' }])
    expect(r.bSegs).toEqual([{ start: 0, end: 3, type: 'equal' }])
  })

  it('纯插入：A 侧只有 equal，B 侧多一段 ins，similarity = 3/4', () => {
    const r = flatDiff('abc', 'abXc')
    expect(r.similarity).toBe(0.75)
    const insSegs = r.bSegs.filter((s) => s.type === 'ins')
    expect(insSegs).toHaveLength(1)
    expect('abXc'.slice(insSegs[0].start, insSegs[0].end)).toBe('X')
    expect(r.aSegs.every((s) => s.type === 'equal')).toBe(true)
  })

  it('纯删除：B 侧只有 equal，A 侧多一段 del', () => {
    const r = flatDiff('abXc', 'abc')
    const delSegs = r.aSegs.filter((s) => s.type === 'del')
    expect(delSegs).toHaveLength(1)
    expect('abXc'.slice(delSegs[0].start, delSegs[0].end)).toBe('X')
    expect(r.bSegs.every((s) => s.type === 'equal')).toBe(true)
  })

  it('默认忽略换行与空白：跨段落拆分 / 空格差异仍判为完全相同', () => {
    expect(flatDiff('语义高亮 块', '语义高亮块').similarity).toBe(1)
    expect(flatDiff('第一段\n第二段', '第一段第二段').similarity).toBe(1)
    expect(flatDiff('a\r\nb', 'ab').similarity).toBe(1)
  })

  it('ignoreWhitespace=false 时空白参与比对', () => {
    const r = flatDiff('a b', 'ab', false)
    expect(r.similarity).toBeCloseTo(2 / 3, 5)
  })

  it('两侧都为空 → 空分段但 similarity 为 1（不产生 NaN）', () => {
    const r = flatDiff('', '')
    expect(r).toEqual({ aSegs: [], bSegs: [], similarity: 1 })
    expect(Number.isFinite(flatDiff('', 'abc').similarity)).toBe(true)
  })

  it('超大输入走 Dice 兜底：完全不同 → 整段 del/ins 且 similarity 0', () => {
    const a = 'x'.repeat(2100)
    const b = 'y'.repeat(2100)
    expect(a.length * b.length).toBeGreaterThan(4_000_000)
    const r = flatDiff(a, b)
    expect(r.similarity).toBe(0)
    expect(r.aSegs).toEqual([{ start: 0, end: 2100, type: 'del' }])
    expect(r.bSegs).toEqual([{ start: 0, end: 2100, type: 'ins' }])
  })

  it('超大输入但内容等价 → 整段 equal 且 similarity 1', () => {
    const a = 'x'.repeat(2100)
    const r = flatDiff(a, a)
    expect(r.similarity).toBe(1)
    expect(r.aSegs).toEqual([{ start: 0, end: 2100, type: 'equal' }])
  })
})

describe('clusterDuplicates - 重复聚类', () => {
  it('归一化后相同（空白/换行不同）归为 exact 组', () => {
    const groups = clusterDuplicates([
      { id: 'a', content: '同一段 内容', filePath: 'f1.md' },
      { id: 'b', content: '同一段\n内容', filePath: 'f2.md' },
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('exact')
    expect(groups[0].similarity).toBe(1)
    expect(groups[0].members.map((m) => m.id).sort()).toEqual(['a', 'b'])
    expect(groups[0].preview).toBe('同一段 内容')
  })

  it('内容各不相同且关闭近似检测 → 无分组', () => {
    const groups = clusterDuplicates(
      [
        { id: 'a', content: '完全无关的第一段文字', filePath: 'f1.md' },
        { id: 'b', content: '另一段毫不相干的内容', filePath: 'f2.md' },
      ],
      { enableSimilarity: false },
    )
    expect(groups).toEqual([])
  })

  it('近似阈值 = 0 时两段不同文本被并入 similar 组', () => {
    const groups = clusterDuplicates(
      [
        { id: 'a', content: '第一段普通文字内容甲', filePath: 'f1.md' },
        { id: 'b', content: '第二段普通文字内容乙', filePath: 'f2.md' },
      ],
      { similarityThreshold: 0 },
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('similar')
    expect(groups[0].members).toHaveLength(2)
  })

  it('近似阈值 = 1 时只有完全等价才归组（已归 exact 的不重复出现在 similar）', () => {
    const groups = clusterDuplicates(
      [
        { id: 'a', content: '同一段内容', filePath: 'f1.md' },
        { id: 'b', content: '同一段内容', filePath: 'f2.md' },
        { id: 'c', content: '很不一样的另一段内容', filePath: 'f3.md' },
      ],
      { similarityThreshold: 1 },
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('exact')
    expect(groups[0].members.map((m) => m.id).sort()).toEqual(['a', 'b'])
  })

  it('空内容 / 缺 id 的块被过滤，不产生空分组', () => {
    const groups = clusterDuplicates([
      { id: 'a', content: '   ', filePath: 'f1.md' },
      { id: '', content: '有内容但没 id', filePath: 'f2.md' },
    ])
    expect(groups).toEqual([])
  })

  it('preview 超过 60 字截断并加省略号', () => {
    const long = '字'.repeat(100)
    const groups = clusterDuplicates([
      { id: 'a', content: long, filePath: 'f1.md' },
      { id: 'b', content: long, filePath: 'f2.md' },
    ])
    expect(groups[0].preview).toHaveLength(61)
    expect(groups[0].preview.endsWith('…')).toBe(true)
  })

  it('fileName 缺失时从 filePath 末段推导', () => {
    const groups = clusterDuplicates([
      { id: 'a', content: '重复内容啊', filePath: 'a/b/c.md' },
      { id: 'b', content: '重复内容啊', filePath: 'd/e/f.md' },
    ])
    expect(groups[0].members.map((m) => m.fileName).sort()).toEqual(['c.md', 'f.md'])
  })

  it('分组按成员数倒序（大组在前）', () => {
    const groups = clusterDuplicates([
      { id: 'a', content: '甲甲甲', filePath: '1.md' },
      { id: 'b', content: '甲甲甲', filePath: '2.md' },
      { id: 'c', content: '甲甲甲', filePath: '3.md' },
      { id: 'd', content: '乙乙乙', filePath: '4.md' },
      { id: 'e', content: '乙乙乙', filePath: '5.md' },
    ])
    expect(groups.map((g) => g.members.length)).toEqual([3, 2])
  })
})
