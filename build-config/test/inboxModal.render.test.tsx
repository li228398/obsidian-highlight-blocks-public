/**
 * 收件箱 InboxModal 渲染 + 交互 smoke 测试
 * 仅渲染 / 触发回调，不写盘：拦住漏 import、未定义引用、运行时白屏，
 * 并锁住「点主题 chip 即分配」这条核心链路。
 */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, jest } from '@jest/globals'

import { InboxModal } from '../../src/components/inbox/InboxModal'
import { INBOX_THEME } from '../../src/core/inboxService'
import type { HighlightBlock } from '../../src/types'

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

function mk(over: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    content: '',
    theme: '',
    tags: [],
    filePath: '笔记/示例.md',
    fileName: '示例.md',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...over,
  } as HighlightBlock
}

const blocks: HighlightBlock[] = [
  mk({ id: 'blk-none', theme: '', content: '还没有分配主题的高亮块内容' }),
  mk({ id: 'blk-legacy', theme: '未分类', content: '历史遗留未分类内容' }),
  mk({ id: 'blk-inbox', theme: INBOX_THEME, content: '已经归入收件箱的内容' }),
  mk({ id: 'blk-done', theme: '联邦', content: '已经分配过主题不该出现' }),
]

const themes = [
  { name: '联邦', color: '#8b5cf6' },
  { name: '欧盟', color: '#10b981' },
]

const noop = () => {}

function setup(overrides: Partial<React.ComponentProps<typeof InboxModal>> = {}) {
  const handlers = {
    onAssignTheme: jest.fn(noop),
    onCreateThemeAndAssign: jest.fn(async () => {}),
    onAddTag: jest.fn(noop),
    onJump: jest.fn(noop),
    onEdit: jest.fn(noop),
    onCollectAll: jest.fn(noop),
    onClose: jest.fn(noop),
  }
  const utils = render(
    <CaptureErrorBoundary>
      <InboxModal
        blocks={blocks}
        themes={themes}
        suggestedTags={['待读', '写作']}
        isMobile={false}
        {...handlers}
        {...overrides}
      />
    </CaptureErrorBoundary>,
  )
  return { ...utils, handlers }
}

describe('InboxModal render smoke', () => {
  it('renders without import / undefined errors', async () => {
    setup()
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
  })

  it('默认「待分配」范围：只显示无主题与历史未分类的块', () => {
    setup()
    expect(screen.getByText('📥 收件箱')).toBeTruthy()
    // 无标题时卡片标题与正文会显示同一段文本，故用 All 变体
    expect(screen.getAllByText(/还没有分配主题的高亮块内容/).length).toBeGreaterThan(0)
    // 已归入收件箱的不在「待分配」范围
    expect(screen.queryByText(/已经归入收件箱的内容/)).toBeNull()
  })

  it('点击主题 chip 即触发分配回调', () => {
    const { handlers } = setup()
    fireEvent.click(screen.getByRole('button', { name: /联邦/ }))
    expect(handlers.onAssignTheme).toHaveBeenCalledWith('blk-none', '联邦')
  })

  it('跳转到原文 / 打开编辑 / 稍后处理 回调可用', () => {
    const { handlers } = setup()
    fireEvent.click(screen.getByRole('button', { name: /跳转到原文/ }))
    expect(handlers.onJump).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /打开编辑/ }))
    expect(handlers.onEdit).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /稍后处理/ }))
  })

  it('一键归入收件箱按钮带待分配数量', () => {
    setup()
    expect(screen.getByRole('button', { name: /一键归入收件箱（2）/ })).toBeTruthy()
  })

  it('切到「收件箱」范围后显示已归入的块', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /收件箱\s*1/ }))
    expect(screen.getAllByText(/已经归入收件箱的内容/).length).toBeGreaterThan(0)
  })

  it('全部处理完显示清空态而不是白屏', async () => {
    setup({ blocks: [mk({ id: 'blk-done', theme: '联邦', content: '已分配' })] })
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
    expect(screen.getByText(/收件箱已清空/)).toBeTruthy()
  })

  it('空 blocks / 空主题列表也不崩', async () => {
    setup({ blocks: [], themes: [] })
    await waitFor(() => expect(document.querySelector('.test-captured-error')).toBeNull())
    expect(screen.getByText(/收件箱已清空/)).toBeTruthy()
  })
})
