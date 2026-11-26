import React from 'react'
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import { StreamStrataModal } from '../../src/components/StreamStrataModal'
import { makeApp, makeSampleBlocks } from './fixtures'

// 严格隔离：每个用例前清空 body，避免前一次 render 的模态实例残留（与本次改动无关，属测试健壮性）
beforeEach(() => { document.body.innerHTML = '' })
afterEach(() => cleanup())

class CaptureErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch() {}
  render() {
    if (this.state.error) {
      return <div className="test-captured-error">{this.state.error.stack || this.state.error.message}</div>
    }
    return this.props.children as React.ReactElement
  }
}

function baseProps(blocks: any[]) {
  return {
    app: makeApp(),
    plugin: { settings: { streamHistoryLimit: 20 } },
    blocks,
    tagColors: {},
    themes: [],
    isMobile: false,
    showRelativeTime: true,
    streamCount: 10,
    onCopy: () => {},
    onNavigate: () => {},
    onToggleFavorite: () => {},
    onRate: () => {},
    onEdit: () => {},
    onOpenInFlomo: () => {},
    onClose: () => {},
  }
}

describe('StreamStrataModal 渲染冒烟', () => {
  it('模式选择页渲染不抛错（溪流/降水/地层三入口）', async () => {
    render(
      <CaptureErrorBoundary>
        <StreamStrataModal {...baseProps(makeSampleBlocks())} />
      </CaptureErrorBoundary>
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull(), { timeout: 5000 })
    expect(screen.getByText('🌊 溪流 · 智能随机漫游')).toBeTruthy()
    expect(screen.getByText('🌧️ 降水 · 全库随机漫游')).toBeTruthy()
    expect(screen.getByText('🪨 地层 · 今日时间轴')).toBeTruthy()
  })

  it('进入溪流模式不抛错', async () => {
    render(
      <CaptureErrorBoundary>
        <StreamStrataModal {...baseProps(makeSampleBlocks())} />
      </CaptureErrorBoundary>
    )
    fireEvent.click(screen.getByText('🌊 溪流 · 智能随机漫游'))
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull(), { timeout: 5000 })
  })

  it('进入地层模式不抛错，且默认展示今日高亮块', async () => {
    render(
      <CaptureErrorBoundary>
        <StreamStrataModal {...baseProps(makeSampleBlocks())} />
      </CaptureErrorBoundary>
    )
    fireEvent.click(screen.getByText('🪨 地层 · 今日时间轴'))
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull(), { timeout: 5000 })
    expect(screen.getAllByText('今日高亮块').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/今日时间轴/).length).toBeGreaterThanOrEqual(1)
    // 范围切换含 15 天（地层模式默认进入今日视图，是否展开层带取决于当日是否有数据，故不强制断言「收起」）
    expect(screen.getAllByText('最近15天').length).toBeGreaterThanOrEqual(1)
  })
})
