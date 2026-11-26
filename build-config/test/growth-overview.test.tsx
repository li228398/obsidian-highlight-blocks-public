/**
 * 时光档案 · 概览卡默认收起契约（2026-11-25）
 *
 * 用户反馈「折叠区域偏少、上半部分很乱、下方显示空间不足」。
 * 修法：上方筛选/日历层整块收进默认折叠的概览卡，记录区拿回纵向空间。
 */
import React from 'react'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals'
import * as fs from 'fs'
import * as path from 'path'
import { makeApp, makePlugin } from './fixtures'
import { GrowthTrajectoryRoot } from '../../src/views/GrowthTrajectoryView/GrowthTrajectoryRoot'

const CSS = fs.readFileSync(path.join(__dirname, '../../src/styles.css'), 'utf8')

describe('时光档案 · 概览卡默认收起（2026-11-25）', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })
  afterEach(() => cleanup())

  it('默认收起：根节点带 is-overview-collapsed，摘要与展开按钮都在', () => {
    const { container } = render(<GrowthTrajectoryRoot plugin={makePlugin(makeApp())} />)
    const root = container.querySelector('.hb-gt-root') as HTMLElement
    expect(root).toBeTruthy()
    expect(root.classList.contains('is-overview-collapsed')).toBe(true)
    expect(container.querySelector('.hb-gt-nav-count')?.textContent).toContain('共')
    const toggle = container.querySelector('.hb-gt-overview-toggle') as HTMLButtonElement
    expect(toggle).toBeTruthy()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('展开筛选')
  })

  it('点展开后写回 localStorage，重开保持展开态', () => {
    const plugin = makePlugin(makeApp())
    const first = render(<GrowthTrajectoryRoot plugin={plugin} />)
    fireEvent.click(first.container.querySelector('.hb-gt-overview-toggle')!)
    expect(window.localStorage.getItem('hb-growth-overview-collapsed')).toBe('0')
    expect(first.container.querySelector('.hb-gt-root')!.classList.contains('is-overview-collapsed')).toBe(false)

    cleanup()
    const second = render(<GrowthTrajectoryRoot plugin={plugin} />)
    expect(second.container.querySelector('.hb-gt-root')!.classList.contains('is-overview-collapsed')).toBe(false)
    expect(second.container.querySelector('.hb-gt-overview-toggle')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('CSS：收起规则 + 通用底部安全区都在', () => {
    expect(CSS).toContain('.hb-gt-root.is-overview-collapsed .hb-gt-range')
    expect(CSS).toContain('.hb-gt-root.is-overview-collapsed .hb-gt-side')
    expect(CSS).toMatch(/\.hb-gt-tab-body\s*\{[^}]*var\(--hb-bottom-safe/)
  })
})
