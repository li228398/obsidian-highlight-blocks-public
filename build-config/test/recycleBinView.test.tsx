import React from 'react'
import { render, act, fireEvent } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'
import { makeApp, makePlugin } from './fixtures'
import {
  RecycleBinView,
  buildCandidates,
  groupCandidatesByFile,
} from '../../src/views/RecycleBinView/RecycleBinView'

/** 插件桩：视图里用到的方法若缺失，统一给个 async 空实现，避免 AttributeError 式崩溃 */
function stubPlugin(plugin: any) {
  return new Proxy(plugin, {
    get(target, key: string) {
      if (key in target) return target[key]
      return async () => undefined
    },
  })
}

async function settle(ms = 200) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

describe('buildCandidates（候选可执行化）', () => {
  it('内容过短 → 单块候选，risk safe', () => {
    const rows = buildCandidates([{ id: 'a', content: '太短了' }])
    expect(rows).toHaveLength(1)
    expect(rows[0].blockIds).toEqual(['a'])
    expect(rows[0].risk).toBe('safe')
  })

  it('同名多块 → 保留首个，只把其余放进 blockIds', () => {
    const rows = buildCandidates([
      { id: 'a', content: '一段足够长的内容用来避免被过短规则命中', title: '同一个标题' },
      { id: 'b', content: '另一段足够长的内容同样避开过短规则命中', title: '同一个标题' },
      { id: 'c', content: '第三段足够长的内容也一样避开过短规则', title: '同一个标题' },
    ])
    const row = rows.find((r) => r.reason.includes('同名'))
    expect(row?.blockIds).toEqual(['b', 'c'])
    expect(row?.risk).toBe('review')
  })

  it('近重复组 → 保留首个，其余可一键移入回收站', () => {
    const rows = buildCandidates(
      [
        { id: 'x', content: '同一段话被摘了两次内容完全一致用于测试重复' },
        { id: 'y', content: '同一段话被摘了两次内容完全一致用于测试重复' },
      ],
      [
        {
          key: 'dup:1',
          kind: 'identical',
          memberIds: ['x', 'y'],
          similarity: 1,
          containment: 1,
          preview: '同一段话被摘了两次…',
        },
      ]
    )
    const dup = rows.find((r) => r.key === 'dup:dup:1')
    expect(dup?.blockIds).toEqual(['y'])
    expect(dup?.reason).toContain('几乎相同')
  })

  it('候选带上内容摘要与跳转锚点（否则只能闭眼勾选）', () => {
    const rows = buildCandidates([
      { id: 'a', content: '太短了', filePath: '笔记/a.md' },
    ])
    expect(rows[0].preview).toBe('太短了')
    expect(rows[0].filePath).toBe('笔记/a.md')
    expect(rows[0].anchorId).toBe('a')
  })

  it('内容为空也算候选（只剩壳的块）', () => {
    const rows = buildCandidates([{ id: 'z', content: '   ', filePath: 'b.md' }])
    const row = rows.find((r) => r.key === 'empty:z')
    expect(row?.reason).toContain('内容为空')
  })

  it('零引用规则：引用数为 0 且没计划引用/收藏 → unused', () => {
    const rows = buildCandidates([{ id: 'u1', content: '一段中等长度的正文内容用于避开过短规则命中' }], [], {
      refCounts: { u1: 0 },
      meta: { u1: { favorite: false, planToCite: false } },
    })
    expect(rows.find((r) => r.kind === 'unused')?.blockIds).toEqual(['u1'])
  })

  it('有引用 / 标记了计划引用 → 不产出 unused', () => {
    const rows = buildCandidates([{ id: 'u2', content: '一段中等长度的正文内容用于避开过短规则命中' }], [], {
      refCounts: { u2: 3 },
      meta: { u2: {} },
    })
    expect(rows.some((r) => r.kind === 'unused')).toBe(false)
  })

  it('长期未读：入库超期且 reviewCount 为 0 → stale；有复习记录则不产出', () => {
    const now = 1_800_000_000_000
    const old = now - 400 * 86400000
    const rows = buildCandidates(
      [
        { id: 's1', content: '一段中等长度的正文内容用于避开过短规则命中' },
        { id: 's2', content: '另一段中等长度的正文内容用于避开过短规则命中' },
      ],
      [],
      { meta: { s1: { createdAt: old, reviewCount: 0 }, s2: { createdAt: old, reviewCount: 5 } }, now }
    )
    const stale = rows.find((r) => r.kind === 'stale')
    expect(stale?.blockIds).toEqual(['s1'])
  })

  it('单条规则有上限，避免几千条把界面淹掉', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: `n${i}`,
      content: '一段中等长度的正文内容用于避开过短规则命中',
    }))
    const refCounts = Object.fromEntries(items.map((it) => [it.id, 0]))
    const rows = buildCandidates(items as any, [], { refCounts, maxPerRule: 30 })
    expect(rows.find((r) => r.kind === 'unused')?.blockIds).toHaveLength(30)
  })

  it('展开时能看到每块的完整正文（members.content）', () => {
    const rows = buildCandidates([{ id: 'c1', content: '太短了但需要完整显示', filePath: 'x.md' }])
    expect(rows[0].members[0].content).toBe('太短了但需要完整显示')
  })

  it('related 组不产生候选（不参与删除建议）', () => {
    const rows = buildCandidates(
      [{ id: 'p', content: '一段中等长度的正文内容用于避免过短规则命中' }],
      [{ key: 'rel:1', kind: 'related', memberIds: ['p', 'q'], similarity: 0.5, containment: 0.4, preview: 'x' }]
    )
    expect(rows.some((r) => r.key.includes('rel'))).toBe(false)
  })

  it('人工标记待回收 → 单独成行、排最前、且不再叠加自动规则', () => {
    const rows = buildCandidates(
      [
        { id: 'r1', content: '被点名要回收的这一块，内容并不短所以不命中过短规则' },
        { id: 'r2', content: '另一块普通内容，什么都没标，会被零引用规则抓到' },
      ],
      [],
      { refCounts: { r1: 0, r2: 0 }, meta: { r1: { pendingRecycle: true }, r2: {} } }
    )
    expect(rows[0].kind).toBe('pending')
    expect(rows[0].blockIds).toEqual(['r1'])
    expect(rows[0].reason).toContain('待回收')
    // r1 已被人工点名，不应再出现在零引用那一行里
    const unused = rows.find((r) => r.kind === 'unused')
    expect(unused?.blockIds).toEqual(['r2'])
    expect(rows.filter((r) => r.blockIds.includes('r1'))).toHaveLength(1)
  })

  it('自动规则的 reason 用过滤后的真实条数（{n} 占位符）', () => {
    const rows = buildCandidates(
      [
        { id: 'x1', content: '一段中等长度的正文内容用于避开过短规则命中' },
        { id: 'x2', content: '另一段中等长度的正文内容用于避开过短规则命中' },
        { id: 'x3', content: '第三段中等长度的正文内容用于避开过短规则命中' },
      ],
      [],
      { refCounts: { x1: 0, x2: 0, x3: 0 }, meta: { x1: {}, x2: {}, x3: { pendingRecycle: true } } }
    )
    const unused = rows.find((r) => r.kind === 'unused')
    expect(unused?.blockIds).toHaveLength(2)
    expect(unused?.reason).toContain('2 块')
    expect(unused?.reason).not.toContain('{n}')
  })
})

describe('候选按来源文件分组', () => {
  const row = (key: string, kind: string, filePath: string, bytes: number) =>
    ({
      key,
      kind,
      blockIds: [key],
      reason: '',
      bytes,
      risk: 'safe',
      preview: '',
      filePath,
      anchorId: key,
      members: [],
    }) as any

  it('同一文件的候选归一组，组名取文件名、字节累加', () => {
    const gs = groupCandidatesByFile([
      row('a', 'thin', '01 项目/笔记A.md', 100),
      row('b', 'unused', '01 项目/笔记A.md', 200),
      row('c', 'unused', '02 领域/笔记B.md', 50),
    ])
    expect(gs).toHaveLength(2)
    expect(gs[0].fileName).toBe('笔记A.md')
    expect(gs[0].rows).toHaveLength(2)
    expect(gs[0].bytes).toBe(300)
  })

  it('含待回收的组排最前，组内待回收也排最前', () => {
    const gs = groupCandidatesByFile([
      row('a', 'unused', 'A.md', 10),
      row('b', 'unused', 'A.md', 10),
      row('p', 'pending', 'B.md', 10),
      row('c', 'thin', 'B.md', 10),
    ])
    expect(gs[0].fileName).toBe('B.md')
    expect(gs[0].rows[0].kind).toBe('pending')
  })

  it('空来源归到「未知文件」组而不是丢掉', () => {
    const gs = groupCandidatesByFile([row('x', 'thin', '', 10)])
    expect(gs).toHaveLength(1)
    expect(gs[0].fileName).toBe('（未知文件）')
  })
})

describe('回收站视图渲染冒烟', () => {
  it('空库不崩，且给出空状态而不是白屏', async () => {
    const app = makeApp()
    const plugin = stubPlugin(makePlugin(app))
    plugin.blocks = []

    const { container } = render(<RecycleBinView app={app} plugin={plugin} />)
    await settle()

    const text = container.textContent || ''
    expect(text).toContain('回收站')
    expect(text.length).toBeGreaterThan(20)
    expect(text).not.toContain('NaN')
    expect(text).not.toContain('[object Object]')
  })

  it('三个分页可切换，且预算卡常驻', async () => {
    const app = makeApp()
    const plugin = stubPlugin(makePlugin(app))
    plugin.blocks = [
      { id: 'b1', content: '这是一段足够长的高亮内容用于测试渲染不会塌掉', filePath: 'a.md', fileName: 'a.md', tags: [], createdAt: 1 },
    ]

    const { container, getByText } = render(<RecycleBinView app={app} plugin={plugin} />)
    await settle()

    fireEvent.click(getByText('近重复'))
    await settle(50)
    expect(container.textContent).toContain('开始扫描')

    fireEvent.click(getByText('清理候选'))
    await settle(50)
    expect(container.textContent).toContain('候选')

    expect(container.textContent).toContain('精简与清算')
  })

  it('点「开始扫描」后能出结果（同一段话摘两次 → 至少一组）', async () => {
    const app = makeApp()
    const plugin = stubPlugin(makePlugin(app))
    const same = '欧盟人工智能法案规定了高风险系统提供者的合规义务清单'
    plugin.blocks = [
      { id: 'd1', content: same, filePath: 'a.md', fileName: 'a.md', tags: [], createdAt: 1 },
      { id: 'd2', content: same, filePath: 'b.md', fileName: 'b.md', tags: [], createdAt: 2 },
    ]

    const { container, getByText } = render(<RecycleBinView app={app} plugin={plugin} />)
    await settle()

    fireEvent.click(getByText('近重复'))
    await settle(50)
    fireEvent.click(getByText('开始扫描'))
    await settle(300)

    const text = container.textContent || ''
    expect(text).toMatch(/几乎相同|疑似重复/)
  })
})
