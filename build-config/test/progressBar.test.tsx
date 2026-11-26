/**
 * ProgressBar 回归护栏。
 * 曾因解构漏掉 title / children 却仍在 JSX 里使用，导致「每一个使用点都抛
 * ReferenceError 并整块崩掉」（记忆森林 / 知识田野批量翻阅 / 收件箱均受影响）。
 * 这里锁住 children、title、宽度计算三件事，防止回归。
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'

import { ProgressBar } from '../../src/components/gamification/ProgressBar'

describe('ProgressBar', () => {
  it('渲染轨道与填充条，children 与 title 都生效', () => {
    const { container } = render(
      <ProgressBar trackClassName="track" fillClassName="fill" value={25} max={100} title="第 1 / 4 张" ariaLabel="进度">
        <span>进度文字</span>
      </ProgressBar>
    )
    const track = container.querySelector('.track') as HTMLElement
    const fill = container.querySelector('.fill') as HTMLElement
    expect(track).toBeTruthy()
    expect(fill).toBeTruthy()
    expect(track.getAttribute('title')).toBe('第 1 / 4 张')
    expect(track.getAttribute('role')).toBe('progressbar')
    expect(screen.getByText('进度文字')).toBeTruthy()
    expect(fill.style.width).toBe('25%')
  })

  it('max 为 0 / NaN 时宽度兜底为 0%，不出现 NaN%', () => {
    const zero = render(<ProgressBar trackClassName="t" fillClassName="f" value={1} max={0} />)
    expect((zero.container.querySelector('.f') as HTMLElement).style.width).toBe('0%')

    const nan = render(<ProgressBar trackClassName="t2" fillClassName="f2" value={Number.NaN} max={100} />)
    expect((nan.container.querySelector('.f2') as HTMLElement).style.width).toBe('0%')
  })

  it('value 超过 max 时钳制到 100%', () => {
    const { container } = render(<ProgressBar trackClassName="t" fillClassName="f" value={180} max={100} />)
    expect((container.querySelector('.f') as HTMLElement).style.width).toBe('100%')
  })
})
