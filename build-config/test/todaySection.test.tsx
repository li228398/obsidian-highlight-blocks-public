import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TodaySection, TodaySectionData, TodaySectionHandlers } from '../../src/components/MemoryEcoView/TodaySection'

const noop = (): void => { /* 仅用于渲染断言 */ }

function render(data: Partial<TodaySectionData>): string {
  const full: TodaySectionData = {
    dueToday: 0, newCards: 0, queueCount: 0, sessionCount: 0, upcomingCount: 0, overdueCount: 0,
    maxDaysOverdue: 0, ripeCount: 0, nearFreezeCount: 0, streak: 0,
    learnedCount: 0, totalCards: 0, fruitCount: 0, frozenCount: 0, health: 0,
    todayReviews: 0, todayBlooms: 0, todayFruits: 0, recentSunkCount: 0,
    ...data,
  }
  const handlers: TodaySectionHandlers = {
    onStartReview: noop, onRescue: noop, onHarvest: noop, onPlan: noop,
  }
  return renderToStaticMarkup(React.createElement(TodaySection, { data: full, handlers }))
}

describe('今天页（首屏第 1 块 · 对标一流闪卡）', () => {
  it('首屏数字 = 本次实际会复习的张数，不再是「到期 + 新卡」的重复相加', () => {
    const html = render({ dueToday: 12, newCards: 3, queueCount: 15, sessionCount: 15 })
    expect(html).toContain('>15<')
    expect(html).toContain('到期 12 张')
    expect(html).toContain('新卡 3')
    // 旧口径会把新卡算两遍得到 30
    expect(html).not.toContain('>30<')
  })

  it('被每日上限截断时，副标题交代总数与放行量', () => {
    const html = render({ queueCount: 50, sessionCount: 10 })
    expect(html).toContain('>10<')
    expect(html).toContain('共 50 张待复习')
    expect(html).toContain('今日上限放行 10 张')
  })

  it('额度用完时不给「假开始」：说明原因并禁用按钮', () => {
    const html = render({ queueCount: 5, sessionCount: 0 })
    expect(html).toContain('今日额度已用完')
    expect(html).toContain('hb-today-start" disabled')
  })

  it('连续天数只在 > 0 时显示', () => {
    expect(render({ streak: 7 })).toContain('连续 7 天')
    expect(render({ streak: 0 })).not.toContain('连续')
  })

  it('逾期卡带 alert 样式并给出「最久 N 天」', () => {
    const html = render({ overdueCount: 5, maxDaysOverdue: 29 })
    expect(html).toContain('hb-today-card-alert')
    expect(html).toContain('逾期最久 29 天')
    expect(html).toContain('抢救')
  })

  it('果实卡带 fruit 样式（正向激励留在首屏，不藏进折叠）', () => {
    const html = render({ ripeCount: 7 })
    expect(html).toContain('hb-today-card-fruit')
    expect(html).toContain('颗果实等你摘')
  })

  it('快永冻时数字与文案一致，且不再显示「森林安好」', () => {
    const html = render({ nearFreezeCount: 2 })
    expect(html).toContain('2 块快永冻')
    expect(html).toContain('hb-today-card-alert')
    expect(html).not.toContain('今天森林安好')
  })

  it('什么都没有时才给出安好空态，且开始按钮禁用', () => {
    const html = render({})
    expect(html).toContain('今天森林安好')
    expect(html).toContain('hb-today-start" disabled')
  })

  it('有卡可复习时开始按钮可用（只断言开始按钮，小卡可各自禁用）', () => {
    const html = render({ dueToday: 1, queueCount: 1, sessionCount: 1 })
    expect(html).toContain('▶ 开始复习')
    expect(html).not.toContain('hb-today-start" disabled')
  })

  it('逾期 ≥ 20 时主按钮改成「先救最久 5 张」，数字就是本次剂量', () => {
    const html = render({ overdueCount: 25, maxDaysOverdue: 80, queueCount: 30, sessionCount: 10 })
    expect(html).toContain('>5<')
    expect(html).toContain('先救最久的 5 张')
    expect(html).toContain('每天救 5 张')
    expect(html).toContain('🛡 先救 5 张')
    expect(html).not.toContain('>30<')
  })

  it('逾期未到阈值时仍显示正常复习剂量', () => {
    const html = render({ overdueCount: 3, queueCount: 12, sessionCount: 10 })
    expect(html).toContain('本次要复习')
    expect(html).toContain('▶ 开始复习')
    expect(html).not.toContain('先救最久的')
  })

  it('逾期很多但额度已用完时，不谎报「先救 5 张」', () => {
    const html = render({ overdueCount: 25, queueCount: 30, sessionCount: 0 })
    expect(html).toContain('今日额度已用完')
    expect(html).not.toContain('先救最久的')
  })

  it('有今日活动时报「生长」，不再只报存量', () => {
    const html = render({ todayReviews: 12, todayBlooms: 2, todayFruits: 1, health: 42 })
    expect(html).toContain('今日生长')
    expect(html).toContain('浇了 <b>12</b> 次')
    expect(html).toContain('新开 <b>2</b> 朵')
    expect(html).toContain('新结 <b>1</b> 果')
    expect(html).not.toContain('已学')
  })

  it('近 24h 有沉没时给出损失播报', () => {
    const html = render({ recentSunkCount: 4 })
    expect(html).toContain('最近 24 小时有 <b>4</b> 片落叶沉入冻土')
  })
})
