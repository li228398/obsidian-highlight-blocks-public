/**
 * 星图视图交互护栏（2026-10-21 手势重写 / bug 修复）
 *
 * 只锁三件最容易改回去的事：
 *  1. 时间切片滑块方向：往右 = 更新（旧实现降序，往右其实在回退）
 *  2. 空数据时是覆盖式空态，不再和 SVG 各占一半
 *  3. 双指缩放不会把 viewBox 算成 NaN / Infinity / 负数（旧实现用闭包 view 反复乘，指数漂移）
 */
import React from 'react'
import { render, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, beforeAll } from '@jest/globals'
import { StarMapCanvas } from '../../src/views/StarMapView/StarMapCanvas'
import { computePinchView } from '../../src/views/StarMapView/pinchView'
import { makeApp, makePlugin } from './fixtures'
import type { HighlightBlock } from '../../src/types'

const DAY = 86400000

function blk(id: string, daysAgo: number, over: Partial<HighlightBlock> = {}): HighlightBlock {
  const t = Date.now() - daysAgo * DAY
  return {
    id,
    content: '一段内容',
    title: id,
    filePath: `笔记/${id}.md`,
    fileName: `${id}.md`,
    createdAt: t,
    updatedAt: t,
    lastAccessedAt: null,
    fileModifiedAt: t,
    lastModifiedAt: t,
    copiedCount: 0,
    lastCopiedAt: null,
    referenceCount: 0,
    isFavorite: false,
    tags: ['共同标签'],
    theme: '阅读',
    lineNumber: 3,
    updateCount: 0,
    ...over,
  } as HighlightBlock
}

function mkView(blocks: HighlightBlock[]) {
  const app = makeApp()
  const plugin = makePlugin(app)
  plugin.openFileAtLine = jest.fn()
  const utils = render(<StarMapCanvas app={app} plugin={plugin} blocks={blocks} />)
  return { ...utils, app, plugin }
}

// jsdom 没有布局：fitView 会读 clientWidth/clientHeight，默认 0 会把 view 算成 Infinity
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 700 })
})

describe('星图画布交互护栏', () => {
  it('空数据时显示空态提示（覆盖层，而不是半屏空白画布）', async () => {
    const { container } = mkView([])
    // 布局已改为分帧异步（rAF）：要等进度到 100% 才显示空态，否则会先闪一下「暂无」
    await waitFor(() => expect(container.querySelector('.hb-starmap-empty')).toBeTruthy())
    expect(container.querySelector('.hb-starmap-empty-title')?.textContent).toContain('暂无')
  })

  it('时间切片：滑块拉到最右 = 最新月份（往右 = 更新）', async () => {
    const blocks = [blk('旧块', 400), blk('新块', 10)]
    const { container } = mkView(blocks)
    const range = container.querySelector('input.hb-starmap-timeline-range') as HTMLInputElement
    expect(range).toBeTruthy()
    expect(Number(range.max)).toBeGreaterThan(0)

    // 拉到最右
    fireEvent.change(range, { target: { value: range.max } })
    const d = new Date(blocks[1].createdAt)
    const newestKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

    await waitFor(() => {
      const label = container.querySelector('.hb-starmap-timeline-label')?.textContent || ''
      // 升序实现：最右 = 最新月；降序实现会显示最早月，这里会红
      expect(label).toContain(newestKey)
    })
  })

  it('双指缩放：基于基准视图一次算出，宽度正确、中点不漂移、退化输入不出 NaN', () => {
    const base: [number, number, number, number] = [100, 80, 400, 300]
    const rect = { left: 0, top: 0, width: 1000, height: 700 }
    const baseMidX = (500 - rect.left) * (base[2] / rect.width) + base[0]
    const baseMidY = (300 - rect.top) * (base[3] / rect.height) + base[1]

    // 连续多帧都从同一个 base 算：结果只取决于当前比例，绝不累积漂移
    for (const dist of [200, 250, 320, 400]) {
      const out = computePinchView({
        base, baseDist: 200, baseCx: 500, baseCy: 300, dist, cx: 500, cy: 300, rect, maxViewW: 4000,
      })
      expect(out.every((n) => Number.isFinite(n))).toBe(true)
      expect(out[2]).toBeCloseTo(Math.max(160, 400 * (200 / dist)), 5)
      // 手指中点映射回图坐标后，应始终等于基准中点（旧实现这里会一路漂走）
      const midX = (500 - rect.left) * (out[2] / rect.width) + out[0]
      const midY = (300 - rect.top) * (out[3] / rect.height) + out[1]
      expect(midX).toBeCloseTo(baseMidX, 5)
      expect(midY).toBeCloseTo(baseMidY, 5)
    }

    // 退化输入（距离 0 / 视图宽度 0）不能产出 NaN、负数或无穷
    const bad = computePinchView({
      base: [0, 0, 0, 0], baseDist: 0, baseCx: 0, baseCy: 0, dist: 0, cx: 0, cy: 0, rect, maxViewW: 4000,
    })
    expect(bad.every((n) => Number.isFinite(n))).toBe(true)
    expect(bad[2]).toBeGreaterThan(0)
  })
})
