/**
 * 命名空间标签根（2026-11-10）回归。
 *
 * 锁死：
 *  - 只影响展示，绝不改写原始 HighlightBlock（用户改配置后旧数据仍带旧前缀也能读）
 *  - 剥皮幂等、支持多根、不匹配原样返回、单段标签不剥
 *  - 配置清空 = 关掉剥皮，自动回退到旧的占比下沉启发式
 *  - 订阅只在值真的变化时通知，取消订阅后不再通知
 *  - 集成：标签树 / 学院专业 / 层级树的一级都是真实领域，不再是「高亮块」
 */
import { describe, it, expect, afterEach } from '@jest/globals'
import {
  DEFAULT_TAG_NAMESPACE_ROOTS,
  normalizeTagRoots,
  parseTagRootsInput,
  configureTagNamespaces,
  getTagNamespaceRoots,
  onTagNamespaceChange,
  resetTagNamespacesForTest,
  stripTagNamespace,
  stripBlockTagNamespaces,
} from '../../src/core/tagNamespace'
import { buildTagHierarchy } from '../../src/views/HealthCenterView/HealthReportView/utils/tags'
import { buildAcademyTagTree } from '../../src/views/HealthCenterView/HealthReportView/utils/academyInsights'
import { computeTopicStats } from '../../src/core/academyStats'
import { HighlightBlock } from '../../src/types'

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: '正文',
    theme: '',
    tags: [],
    filePath: 'note.md',
    fileName: 'note.md',
    lineNumber: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...partial,
  } as HighlightBlock
}

afterEach(() => resetTagNamespacesForTest())

describe('normalizeTagRoots / parseTagRootsInput', () => {
  it('逗号输入去空白、去 #、去首尾斜杠、去重、丢空项', () => {
    expect(parseTagRootsInput(' 高亮块/ , #关键词 , 文章 ,, 高亮块 ')).toEqual(['高亮块', '关键词', '文章'])
  })

  it('非数组 / 脏值回退默认，空数组是合法的「关掉」', () => {
    expect(normalizeTagRoots(undefined)).toEqual(DEFAULT_TAG_NAMESPACE_ROOTS)
    expect(normalizeTagRoots('高亮块')).toEqual(DEFAULT_TAG_NAMESPACE_ROOTS)
    expect(normalizeTagRoots([])).toEqual([])
    expect(normalizeTagRoots(['高亮块', 3, null, ''])).toEqual(['高亮块'])
  })
})

describe('stripTagNamespace', () => {
  it('剥一层前缀，幂等', () => {
    expect(stripTagNamespace('高亮块/编程/前端')).toBe('编程/前端')
    expect(stripTagNamespace(stripTagNamespace('高亮块/编程/前端'))).toBe('编程/前端')
  })

  it('不匹配原样返回，单段标签不剥', () => {
    expect(stripTagNamespace('编程/前端')).toBe('编程/前端')
    expect(stripTagNamespace('高亮块')).toBe('高亮块')
  })

  it('支持多根与空配置', () => {
    expect(stripTagNamespace('关键词/历史/近代', ['高亮块', '关键词'])).toBe('历史/近代')
    expect(stripTagNamespace('高亮块/编程', [])).toBe('高亮块/编程')
  })

  it('脏标签（多余斜杠 / 空格）顺手规整', () => {
    expect(stripTagNamespace(' 高亮块 / 编程 / 前端 ')).toBe('编程/前端')
  })
})

describe('stripBlockTagNamespaces - 绝不改写原数据', () => {
  it('返回副本，原块 tags 一字不动', () => {
    const original = mkBlock({ id: 'a', tags: ['高亮块/编程/前端', '设计'] })
    const view = stripBlockTagNamespaces([original], ['高亮块'])
    expect(view).toHaveLength(1)
    expect(view[0].tags).toEqual(['编程/前端', '设计'])
    expect(original.tags).toEqual(['高亮块/编程/前端', '设计'])
    expect(view[0]).not.toBe(original)
    // 其它字段原样引用，打开居民档案仍能拿到真实块
    expect(view[0].filePath).toBe(original.filePath)
    expect(view[0].id).toBe(original.id)
  })

  it('无变化时不复制，返回同一个数组', () => {
    const blocks = [mkBlock({ id: 'a', tags: ['编程'] })]
    expect(stripBlockTagNamespaces(blocks, ['高亮块'])).toBe(blocks)
  })

  it('配置为空时直接返回原数组', () => {
    const blocks = [mkBlock({ id: 'a', tags: ['高亮块/编程'] })]
    expect(stripBlockTagNamespaces(blocks, [])).toBe(blocks)
  })
})

describe('configureTagNamespaces / 订阅', () => {
  it('值变化才通知，取消订阅后不再通知', () => {
    let hits = 0
    const off = onTagNamespaceChange(() => { hits++ })
    configureTagNamespaces(['高亮块']) // 与默认相同 → 不通知
    expect(hits).toBe(0)
    configureTagNamespaces(['关键词'])
    expect(getTagNamespaceRoots()).toEqual(['关键词'])
    expect(hits).toBe(1)
    off()
    configureTagNamespaces(['文章'])
    expect(hits).toBe(1)
  })
})

describe('集成：一级是真实领域', () => {
  const blocks = [
    mkBlock({ id: 'a', title: '甲', tags: ['高亮块/编程/前端'] }),
    mkBlock({ id: 'b', title: '乙', tags: ['高亮块/编程/后端', '高亮块/设计'] }),
  ]

  it('buildTagHierarchy 一级是「编程 / 设计」，不是「高亮块」', () => {
    const roots = buildTagHierarchy(blocks)
    expect(roots.map(r => r.name).sort()).toEqual(['编程', '设计'])
    expect(roots.find(r => r.name === '编程')!.children.map(c => c.name).sort()).toEqual(['前端', '后端'])
  })

  it('computeTopicStats 的专业名是「编程 / 设计」', () => {
    expect(computeTopicStats(blocks).map(t => t.name).sort()).toEqual(['编程', '设计'])
  })

  it('buildAcademyTagTree 保留剥完前缀后的原始路径，深度仍正确', () => {
    const roots = buildAcademyTagTree(blocks)
    expect(roots.map(r => r.name).sort()).toEqual(['编程', '设计'])
    // 子级顺序按 count + localeCompare（中文按拼音），不写死哪个排第一
    expect(roots.find(r => r.name === '编程')!.children.map(c => c.path)).toContain('编程/前端')
  })

  it('配置清空后保留原始层级，不再剥皮', () => {
    configureTagNamespaces([])
    expect(buildAcademyTagTree(blocks).map(r => r.name)).toEqual(['高亮块'])
    expect(computeTopicStats(blocks).map(t => t.name)).toEqual(['高亮块'])
  })

  it('多根配置：两个前缀都剥', () => {
    configureTagNamespaces(['高亮块', '关键词'])
    const mixed = [
      mkBlock({ id: 'a', tags: ['高亮块/编程'] }),
      mkBlock({ id: 'b', tags: ['关键词/历史'] }),
    ]
    expect(buildAcademyTagTree(mixed).map(r => r.name).sort()).toEqual(['历史', '编程'])
  })
})
