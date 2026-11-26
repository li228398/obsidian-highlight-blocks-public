/**
 * ThemeManagementPanel 渲染 smoke 测试（A3 单测护栏）
 * 仅渲染、不写盘，拦住漏 import / 未定义引用 / 运行时白屏。
 * 复用 views-render 的 CaptureErrorBoundary / renderWithCapture 模式。
 */
import React from 'react'
import { render, waitFor } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'

import { makeSampleBlocks } from './fixtures'
import { ThemeManagementPanel } from '../../src/components/ThemeManagementPanel'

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
  return render(<CaptureErrorBoundary>{node}</CaptureErrorBoundary>)
}

const noop = () => {}

describe('ThemeManagementPanel render smoke', () => {
  it('renders without import / undefined errors', async () => {
    renderWithCapture(
      <ThemeManagementPanel
        blocks={makeSampleBlocks()}
        tagColors={{}}
        themes={[{ name: '默认', color: '#8b5cf6' }]}
        isMobile={false}
        onCreateTheme={async () => ({ success: true, message: '' })}
        onUpdateThemeColor={noop}
        onUpdateThemeSkin={noop}
        onRenameTheme={async () => ({ success: true, message: '' })}
        onDeleteTheme={noop}
        onImportThemes={async () => {}}
        onClose={noop}
      />
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })
})
