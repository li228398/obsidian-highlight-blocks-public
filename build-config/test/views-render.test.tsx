/**
 * Views 层渲染 smoke 测试（阶段8 单测护栏扩展）
 *
 * 目的：仅渲染、不写盘，拦住"漏 import / 未定义引用 / 运行时 is not defined"
 * 这类会导致部署后白屏的最痛问题（render-smoke 此前已抓到 scanAllReferences 真实 bug）。
 * CaptureErrorBoundary / renderWithCapture 本地定义，与 render-smoke.test.tsx 内一致。
 */
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'

import { makeApp, makePlugin, makeSampleBlocks } from './fixtures'

import { WritingDeskView } from '../../src/views/WritingDeskView/WritingDeskView'
import { ReferenceManagerView } from '../../src/views/ReferenceManagerView/ReferenceManagerView'
import { MemoriaView } from '../../src/views/MemoriaView/MemoriaView'
import { FlomoView } from '../../src/views/FlomoView/FlomoView'
import { FieldManorView } from '../../src/views/FieldManorView/FieldManorView'
import { ThemeSidebarView } from '../../src/views/SidebarView/ThemeSidebarView'
import { MemoriaStats } from '../../src/views/StatsView/MemoriaStats'
import { GrowthChart } from '../../src/views/StatsView/GrowthChart'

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

describe('views render smoke (no import / undefined refs)', () => {
  it('WritingDeskView renders', async () => {
    const app = makeApp()
    const plugin = makePlugin(app)
    renderWithCapture(<WritingDeskView app={app} plugin={plugin} onNavigate={noop} />)
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('ReferenceManagerView renders', async () => {
    const app = makeApp()
    renderWithCapture(
      <ReferenceManagerView
        app={app}
        blocks={makeSampleBlocks()}
        tagColors={{}}
        themes={[]}
        onCopy={noop}
        onNavigate={noop}
      />
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('MemoriaView renders', async () => {
    const app = makeApp()
    const plugin = makePlugin(app)
    renderWithCapture(<MemoriaView app={app} plugin={plugin} />)
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('FlomoView renders', async () => {
    const app = makeApp()
    renderWithCapture(
      <FlomoView app={app} blocks={makeSampleBlocks()} tagColors={{}} themes={[]} onCopy={noop} onNavigate={noop} />
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('FieldManorView renders', async () => {
    const app = makeApp()
    const plugin = makePlugin(app)
    renderWithCapture(<FieldManorView plugin={plugin} app={app} blocks={makeSampleBlocks()} onNavigate={noop} />)
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('ThemeSidebarView renders', async () => {
    const app = makeApp()
    renderWithCapture(
      <ThemeSidebarView
        app={app}
        blocks={makeSampleBlocks()}
        currentFilePath={null}
        onNavigate={noop}
        tagColors={{}}
      />
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('MemoriaStats renders', async () => {
    renderWithCapture(
      <MemoriaStats blocks={makeSampleBlocks()} isMobile={false} themes={[]} onNavigate={noop} />
    )
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('GrowthChart renders', async () => {
    renderWithCapture(<GrowthChart blocks={makeSampleBlocks()} scope="all" isMobile={false} />)
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })
})
