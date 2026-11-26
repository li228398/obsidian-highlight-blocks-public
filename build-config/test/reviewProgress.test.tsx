/**
 * 复习屏「本轮进度」+「先回忆后揭晓」（2026-11-16）
 *
 * 两条验收线：
 *  1. 进度文案：批量屏别再只写 `3/20`（看不出还剩几张），单卡屏别再一个字都没有；
 *     且「已评 + 还剩 = 共」必须自洽，脏值（NaN / 负数 / 越界）不能写到界面上。
 *  2. 翻面：设置开启时普通复习卡先遮住正文，**评分按钮整块不渲染**（不是置灰 ——
 *     看得见就会去点，主动回忆就白做了）；揭晓后才出评分区。默认关 = 行为不变。
 */
import React from 'react'
import { render, act, fireEvent, cleanup } from '@testing-library/react'
import { describe, it, expect, afterEach } from '@jest/globals'
import { formatRoundProgress, formatRoundNote } from '../../src/components/MemoryEcoView/utils/reviewProgress'
import { InlineReviewModal } from '../../src/components/MemoryEcoView/InlineReviewModal'

const block = {
  id: 'b1',
  content: '欧盟人工智能法案规定了高风险系统提供者的合规义务清单',
  title: 'AI 法案',
  filePath: '笔记/a.md',
  fileName: 'a.md',
  tags: [],
  createdAt: 1,
} as any

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

afterEach(() => {
  cleanup()
})

describe('formatRoundProgress（批量屏：已评 / 还剩 / 共）', () => {
  it('当前这张还没评分 → 不计入已评；已评 + 还剩 = 共', () => {
    const p = formatRoundProgress(0, 20)
    expect(p).toMatchObject({ rated: 0, remaining: 20, total: 20 })
    expect(p.text).toBe('已评 0 · 还剩 20 · 共 20')
    expect(formatRoundProgress(2, 20).text).toBe('已评 2 · 还剩 18 · 共 20')
    expect(formatRoundProgress(19, 20).text).toBe('已评 19 · 还剩 1 · 共 20')
  })

  it('空队列给一句人话，不写 0/0', () => {
    const p = formatRoundProgress(0, 0)
    expect(p).toMatchObject({ rated: 0, remaining: 0, total: 0 })
    expect(p.text).toBe('本轮没有卡片')
  })

  it('脏值夹到合法区间（NaN / 负数 / index 越界）', () => {
    expect(formatRoundProgress(NaN, NaN).text).toBe('本轮没有卡片')
    expect(formatRoundProgress(-3, 5).text).toBe('已评 0 · 还剩 5 · 共 5')
    expect(formatRoundProgress(99, 5).text).toBe('已评 4 · 还剩 1 · 共 5')
  })
})

describe('formatRoundNote（单卡屏：今日已评 + 队列余量）', () => {
  it('队列还有卡 / 已清空 两种话术', () => {
    expect(formatRoundNote(3, 12)).toBe('今日已评 3 张 · 队列还剩 12 张')
    expect(formatRoundNote(3, 0)).toBe('今日已评 3 张 · 队列已清空')
  })

  it('脏值不产生负数', () => {
    expect(formatRoundNote(-2, -5)).toBe('今日已评 0 张 · 队列已清空')
  })
})

describe('InlineReviewModal · 先回忆后揭晓', () => {
  it('默认关：正文直接铺开，评分区立刻可用', async () => {
    render(
      <InlineReviewModal
        reviewingBlock={block}
        memoryMeta={{}}
        onClose={() => undefined}
        onReview={() => undefined}
        roundNote={formatRoundNote(2, 8)}
      />
    )
    await settle()
    const text = document.body.textContent || ''
    expect(text).toContain('掌握程度')
    expect(text).not.toContain('先在心里回想')
    // 本轮进度那行要出现（不然单卡复习仍然"评完就关窗、不知道还剩多少"）
    expect(text).toContain('今日已评 2 张 · 队列还剩 8 张')
  })

  it('开启后：正文与评分按钮都不给，揭晓后才出现', async () => {
    render(
      <InlineReviewModal
        reviewingBlock={block}
        memoryMeta={{}}
        onClose={() => undefined}
        onReview={() => undefined}
        recallFirst
      />
    )
    await settle()
    const masked = document.body.textContent || ''
    expect(masked).toContain('先在心里回想')
    expect(masked).toContain('AI 法案') // 标题仍要露：否则不知道在回忆哪一块
    expect(masked).not.toContain('欧盟人工智能法案规定了高风险') // 正文遮住
    expect(masked).not.toContain('掌握程度') // 评分区整块不渲染

    const revealBtn = Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent || '').includes('揭晓答案'))
    expect(revealBtn).toBeTruthy()
    await act(async () => {
      fireEvent.click(revealBtn!)
    })
    await settle()

    const revealed = document.body.textContent || ''
    expect(revealed).toContain('欧盟人工智能法案规定了高风险')
    expect(revealed).toContain('掌握程度')
  })

  it('遮住时按 1–4 不应评分（没看答案就评分＝主动回忆白做）', async () => {
    let rated = 0
    render(
      <InlineReviewModal
        reviewingBlock={block}
        memoryMeta={{}}
        onClose={() => undefined}
        onReview={() => { rated++ }}
        recallFirst
      />
    )
    await settle()
    await act(async () => {
      fireEvent.keyDown(window, { key: '3' })
    })
    expect(rated).toBe(0)
  })
})
