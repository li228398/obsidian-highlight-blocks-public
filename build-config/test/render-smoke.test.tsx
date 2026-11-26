import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { ThemeSidebarView } from '../../src/views/SidebarView/ThemeSidebarView'
import { HealthReportView } from '../../src/views/HealthCenterView/HealthReportView'
import { makeApp, makePlugin, makeSampleBlocks } from './fixtures'

/**
 * 捕获子树中任意渲染/副作用抛出的错误，避免在 jsdom 中仅打印到 console.error。
 * 测试结束后断言没有捕获到任何错误。
 */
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

function renderWithCapture(node: React.ReactElement) {
  const utils = render(<CaptureErrorBoundary>{node}</CaptureErrorBoundary>)
  return utils
}

describe('侧边栏视图（ThemeSidebarView）', () => {
  it('挂载并虚拟化渲染列表，不抛错', async () => {
    const app = makeApp()
    const blocks = makeSampleBlocks()
    const targetPath = blocks[0].filePath

    renderWithCapture(
      <ThemeSidebarView
        app={app}
        blocks={blocks}
        currentFilePath={targetPath}
        onNavigate={() => {}}
        tagColors={{}}
      />
    )

    // ResizeObserver → listHeight>0 → react-window List 真正渲染可见行
    await waitFor(
      () => {
        expect(document.querySelector('.hb-sidebar-card')).toBeTruthy()
      },
      { timeout: 8000 }
    )

    // 点击统计卡不应崩溃
    const statCards = document.querySelectorAll('.hb-sidebar-card')
    expect(statCards.length).toBeGreaterThan(0)

    const err = document.querySelector('.test-captured-error')
    expect(err).toBeNull()
  })

  it('未打开文件时显示空状态，不抛错', async () => {
    const app = makeApp()
    renderWithCapture(
      <ThemeSidebarView app={app} blocks={makeSampleBlocks()} currentFilePath={null} onNavigate={() => {}} tagColors={{}} />
    )
    await waitFor(() => expect(screen.queryByText('未打开文件')).toBeInTheDocument(), { timeout: 5000 })
    expect(document.querySelector('.test-captured-error')).toBeNull()
  })
})

describe('小镇居民视图（HealthReportView）', () => {
  it('加载完成后渲染完整内容，不抛错', async () => {
    const app = makeApp()
    const plugin = makePlugin(app)
    const blocks = makeSampleBlocks()

    renderWithCapture(<HealthReportView app={app} plugin={plugin} blocks={blocks} />)

    // 初始为“正在加载心情数据...”，等待引用计数 + 缓存生成完成后退出 loading
    await waitFor(
      () => {
        expect(screen.queryByText('正在加载心情数据')).not.toBeInTheDocument()
      },
      { timeout: 15000 }
    )

    // 退出 loading 后应有实际内容（小镇中心容器）
    expect(document.querySelector('.hb-health-center')).toBeTruthy()

    const err = document.querySelector('.test-captured-error')
    expect(err).toBeNull()
  })
})
