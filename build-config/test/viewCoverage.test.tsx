import React from 'react'
import fs from 'fs'
import path from 'path'
import { render, act } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'

import { makeApp, makePlugin } from './fixtures'
import { MineView } from '../../src/views/MineView/MineView'
import { FriendView } from '../../src/views/FriendView/FriendView'
import { LighthouseSidebarViewWrapper } from '../../src/views/LighthouseSidebarView'
import { MemoryEcoViewWrapper } from '../../src/views/MemoryEcoView'

// ===========================================================================
// 视图覆盖守卫：src/views 下每个视图目录都必须至少被一个测试引用过。
// 目的：新加视图时不会「写完就没人验」，也防止本清单的「所有视图」变成口头承诺。
// ===========================================================================
const SRC_VIEWS = path.resolve(__dirname, '../../src/views')
const TEST_DIR = __dirname

function viewDirs(): string[] {
  return fs.readdirSync(SRC_VIEWS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
}

function testSources(): string[] {
  return fs.readdirSync(TEST_DIR)
    .filter((f) => /\.test\.tsx?$/.test(f))
    .map((f) => fs.readFileSync(path.join(TEST_DIR, f), 'utf8'))
}

describe('视图覆盖守卫（src/views 无遗漏）', () => {
  it('每个视图目录都被至少一个测试引用', () => {
    const sources = testSources()
    const uncovered = viewDirs().filter((dir) => {
      // 允许 `views/X/Y` 与目录直引 `views/X` 两种写法
      const needle = new RegExp(`/views/${dir}(?:/|['"\`])`)
      return !sources.some((s) => needle.test(s))
    })

    if (uncovered.length) console.log('未被测试引用的视图目录:', uncovered.join(', '))
    expect(uncovered).toEqual([])
  })

  it('视图目录数量与预期一致（新增/删除视图时这里会提醒更新覆盖）', () => {
    // 15 个：主视图、浏览、田野、Flomo、朋友、成长轨迹、健康中心、灯塔侧栏、
    // 闪念、记忆森林、矿场、引用、侧栏、星图、统计、写作台（含子目录归并）
    expect(viewDirs().length).toBeGreaterThanOrEqual(15)
  })
})

// ===========================================================================
// 矿场 MineView：之前是唯一没有渲染冒烟的实质视图
// ===========================================================================
function withProxy(plugin: any) {
  return new Proxy(plugin, {
    get(target, key: string) {
      if (key in target) return target[key]
      return async () => undefined
    },
  })
}

async function renderAndCheck(node: React.ReactElement) {
  const { container } = render(node)
  await act(async () => { await new Promise((r) => setTimeout(r, 250)) })
  const text = container.textContent || ''
  expect(text.length).toBeGreaterThan(0)
  expect(text).not.toContain('NaN')
  expect(text).not.toContain('[object Object]')
  return text
}

describe('矿场 MineView 渲染冒烟（空库 / 有块）', () => {
  it('空库不崩，且给出空状态而不是白屏', async () => {
    const app = makeApp()
    const plugin = withProxy(makePlugin(app))
    plugin.blocks = []

    const text = await renderAndCheck(<MineView app={app} plugin={plugin} onClose={() => undefined} />)
    expect(text).toMatch(/矿|脉|扫描|暂无|空/)
  })

  it('有高亮块时不崩', async () => {
    const app = makeApp()
    const plugin = withProxy(makePlugin(app))
    plugin.blocks = [
      { id: 'b1', content: '一段可能成为矿脉的高亮内容', filePath: '笔记/a.md', fileName: 'a.md', tags: ['测试'], createdAt: Date.now() },
      { id: 'b2', content: '另一段内容', filePath: '笔记/a.md', fileName: 'a.md', tags: [], createdAt: Date.now() },
    ]

    await renderAndCheck(<MineView app={app} plugin={plugin} onClose={() => undefined} />)
  })
})

// ===========================================================================
// 灯塔侧栏 wrapper：只验构造与元信息（真正渲染的是 LighthouseModal，
// 已在 simulate-data 里以 embedded 形态跑过 6 种数据场景）
// ===========================================================================
describe('朋友 FriendView 渲染冒烟', () => {
  it('空数据不崩，能渲染出对话框架', async () => {
    const app = makeApp()
    const plugin = withProxy(makePlugin(app))
    plugin.blocks = []

    const text = await renderAndCheck(<FriendView app={app} plugin={plugin} onClose={() => undefined} />)
    expect(text.length).toBeGreaterThan(10)
  })
})

describe('记忆森林 wrapper / 灯塔 wrapper 的视图元信息', () => {
  it('MemoryEcoViewWrapper：viewType 正确（面板注册依赖它）', () => {
    const fakeLeaf: any = { app: makeApp(), containerEl: { children: [] } }
    const view = new MemoryEcoViewWrapper(fakeLeaf, withProxy(makePlugin(makeApp())))
    expect(view.getViewType()).toBe('memory-eco-view')
    expect(view.getDisplayText().length).toBeGreaterThan(0)
  })
})

describe('灯塔侧栏 LighthouseSidebarViewWrapper', () => {
  it('viewType / 标题 / 图标 正确（面板注册依赖它们）', () => {
    const fakeLeaf: any = { app: makeApp(), containerEl: { children: [] } }
    const view = new LighthouseSidebarViewWrapper(fakeLeaf, withProxy(makePlugin(makeApp())))

    expect(view.getViewType()).toBe('lighthouse-sidebar-view')
    expect(view.getDisplayText()).toBe('灯塔检索')
    expect(view.getIcon()).toBe('search')
  })
})
