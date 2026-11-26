import { describe, it, expect } from '@jest/globals'
import {
  scanDuplicateGroups,
  minhashSignature,
  containment,
  classify,
  DEFAULT_DUP_OPTIONS,
  type DuplicateItem,
} from '../../src/services/duplicateScanService'

const OPT = DEFAULT_DUP_OPTIONS

const item = (id: string, content: string): DuplicateItem => ({ id, content })

describe('scanDuplicateGroups', () => {
  it('完全相同 → identical 一组，similarity = 1', () => {
    const r = scanDuplicateGroups([item('a', '人工智能法案第三条关于高风险系统的定义'), item('b', '人工智能法案第三条关于高风险系统的定义')])
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0].kind).toBe('identical')
    expect(r.groups[0].similarity).toBe(1)
    expect(r.groups[0].memberIds.sort()).toEqual(['a', 'b'])
  })

  it('大段包含小段：Jaccard 天然低，但**包含度**要把它抓出来（这是高亮块最常见的重复）', () => {
    const long = '欧盟人工智能法案第五章规定了高风险人工智能系统提供者的义务包括风险管理数据治理技术文档记录保存透明度和人工监督等要求这些义务构成合规基线'
    const short = '高风险人工智能系统提供者的义务包括风险管理数据治理技术文档'
    const r = scanDuplicateGroups([item('long', long), item('short', short)])
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0].containment).toBeGreaterThan(0.85)
    expect(r.groups[0].similarity).toBeLessThan(0.7) // 佐证：单看 Jaccard 会漏判
  })

  it('略有改写 → 落到 near 而不是消失（不是 identical，相似度确实降下来了）', () => {
    const r = scanDuplicateGroups([
      item('x', '数据跨境流动需要合法性基础安全评估和标准合同三条路径'),
      item('y', '数据跨境流动需要合法性基础安全评估与标准合同三条路径'),
    ])
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0].kind).toBe('near')
  })

  it('弱相关 → 单独成对标 related，且**不并入**任何组（防链式假大组）', () => {
    // 抬高 near / identical 门槛，让这一对**稳定**落在 related 档 —— 测的是「related 不连锁」这条机制，
    // 而不是跟 LSH 的召回率打架（related 档本身是**尽力而为**，见模块头注明的召回局限）
    const r = scanDuplicateGroups(
      [
        item('p', '数据跨境流动需要合法性基础安全评估和标准合同三条路径'),
        item('q', '数据跨境流动需要合法性基础安全评估与标准合同三条路径'),
        item('same', '今天中午吃的牛肉面味道确实非常不错值得再去一次那家小店'),
      ],
      // rowsPerBand=1 → 候选召回拉满，保证这一对一定会被检查（绕开召回率波动，只测「不连锁」机制）
      { bands: 64, rowsPerBand: 1, nearThreshold: 0.98, identicalThreshold: 0.99, nearContainment: 0.99, relatedThreshold: 0.2 }
    )
    const relGroups = r.groups.filter((g) => g.kind === 'related')
    expect(relGroups.length).toBeGreaterThan(0)
    // related 组必须只有两个成员，绝不因为传递性把第三人拉进来
    for (const g of relGroups) expect(g.memberIds).toHaveLength(2)
  })

  it('完全无关 → 不产出任何组', () => {
    const r = scanDuplicateGroups([
      item('m', '今天中午吃了牛肉面味道还不错下次还想去那家店'),
      item('n', '量子计算中的退相干问题是目前工程化的主要障碍之一'),
    ])
    expect(r.groups).toHaveLength(0)
  })

  it('同一批数据跑两次结果完全一致（哈希不用随机种子）', () => {
    const input = [
      item('a', '这是一段用于验证可复现性的测试文本内容一'),
      item('b', '这是一段用于验证可复现性的测试文本内容二'),
      item('c', '完全不同的另一句话放在这里用来做对照实验'),
      item('d', '这是另外一段无关的文字内容用于测试'),
    ]
    const one = scanDuplicateGroups(input)
    const two = scanDuplicateGroups(input)
    expect(JSON.stringify(one.groups)).toBe(JSON.stringify(two.groups))
  })

  it('大库不降级：2000 块仍产出结果，且精确计算量远小于 O(n²)', () => {
    const items: DuplicateItem[] = []
    for (let i = 0; i < 2000; i++) {
      items.push(item(`id-${i}`, `这是第 ${i} 块互不相同的内容用于规模验证 ${Math.random().toString(36).slice(2, 8)}`))
    }
    // 塞一对真重复进来，确保能被找到
    items.push(item('dup-a', '这是被特意重复了一遍的内容用于确认大库也能抓到'))
    items.push(item('dup-b', '这是被特意重复了一遍的内容用于确认大库也能抓到'))

    const r = scanDuplicateGroups(items)
    expect(r.stats.items).toBe(2002)
    // 关键：不是 0 —— 旧实现在这里会因为 >1500 直接跳过近似检测
    expect(r.groups.some((g) => g.memberIds.includes('dup-a') && g.memberIds.includes('dup-b'))).toBe(true)
    // 精确比较次数应远小于 n² = 4,000,000
    expect(r.stats.examined).toBeLessThan(4000000)
  })

  it('公共字词构成的超大桶会被跳过（宁可少报，不假报）', () => {
    const items: DuplicateItem[] = []
    for (let i = 0; i < 300; i++) items.push(item(`s-${i}`, '作者认为这是一个重要的观点值得记录'))
    const r = scanDuplicateGroups(items, { maxBucket: 5 })
    expect(r.stats.skippedBuckets).toBeGreaterThan(0)
  })
})

describe('辅助函数', () => {
  it('containment 用较小集合做分母（长度悬殊也不失真）', () => {
    const big = new Set(['a', 'b', 'c', 'd', 'e'])
    const small = new Set(['a', 'b'])
    expect(containment(big, small)).toBe(1)
    expect(containment(small, big)).toBe(1)
  })

  it('minhashSignature 长度正确且值非零', () => {
    const sig = minhashSignature(new Set(['abc', 'bcd', 'cde']), 8)
    expect(sig).toHaveLength(8)
    expect(sig.every((v) => v > 0)).toBe(true)
  })

  it('classify 三档边界（含包含度兜底）', () => {
    expect(classify(0.95, 0.1, OPT)).toBe('identical')
    expect(classify(0.3, 0.96, OPT)).toBe('identical') // 包含度达标也算
    expect(classify(0.72, 0.2, OPT)).toBe('near')
    expect(classify(0.2, 0.86, OPT)).toBe('near') // 包含度 0.85 兜底
    expect(classify(0.5, 0.2, OPT)).toBe('related')
    expect(classify(0.1, 0.1, OPT)).toBeNull()
  })
})
