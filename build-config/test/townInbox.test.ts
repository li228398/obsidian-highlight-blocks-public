/**
 * 小镇信箱数据归一单测（2026-11-09 S1b）
 * 覆盖：相对日期解析、三源合并后的倒序、未读计数、原始定位字段（mailIndex / thanksId）不丢。
 * 注意：这里只测纯函数，不 mock 任何 UI。
 */
import {
  buildInbox,
  countInboxUnread,
  countUnreadBySource,
  parseRelativeDay,
  type InboxMailItem,
} from '../../src/views/HealthCenterView/HealthReportView/utils/inbox'
import type { ThankYouMessage } from '../../src/views/HealthCenterView/HealthReportView/types'
import type { LogEvent } from '../../src/views/HealthCenterView/HealthReportView/generators'

const dayMs = 24 * 60 * 60 * 1000

const mail = (date: string, unread = true): InboxMailItem => ({
  from: '居民甲', subject: '主题', content: '正文', unread, date,
})

const thanks = (id: string, ts: number, read = false): ThankYouMessage => ({
  id, fromBlockId: `blk_${id}`, fromTitle: '居民乙', content: '谢谢你', timestamp: ts, read,
})

const log = (id: string, date: string, timestamp = '10:00'): LogEvent => ({
  id, type: 'system', icon: '📝', timestamp, date, content: `事件 ${id}`,
})

describe('parseRelativeDay', () => {
  it('识别今天 / 昨天 / N天前', () => {
    expect(parseRelativeDay('今天')).toBe(0)
    expect(parseRelativeDay('昨天')).toBe(1)
    expect(parseRelativeDay('3天前')).toBe(3)
    expect(parseRelativeDay('2 天前')).toBe(2)
  })

  it('绝对日期或空值返回 null', () => {
    expect(parseRelativeDay('2026-11-09')).toBeNull()
    expect(parseRelativeDay('')).toBeNull()
  })
})

describe('buildInbox', () => {
  it('三源合并后按时间倒序，同天来信保持生成顺序', () => {
    const items = buildInbox({
      mails: [mail('今天'), mail('今天'), mail('3天前')],
      thanks: [thanks('t1', Date.now() - dayMs)],
      logs: [log('l1', 'week')],
    })
    // 今天的两封在最前，且第一封（index 0）在第二封之前
    expect(items[0].key).toBe('mail_0')
    expect(items[1].key).toBe('mail_1')
    // 昨天的感谢信比「3天前」来信更新（排在更前），但仍在 '本周' 日志之前
    const order = items.map(i => i.key)
    expect(order.indexOf('thanks_t1')).toBeLessThan(order.indexOf('mail_2'))
    expect(order[order.length - 1]).toBe('log_l1')
  })

  it('保留标记已读所需的原始定位字段', () => {
    const items = buildInbox({ mails: [mail('昨天')], thanks: [thanks('abc', Date.now())] })
    const m = items.find(i => i.source === 'mail')!
    const t = items.find(i => i.source === 'thanks')!
    expect(m.mailIndex).toBe(0)
    expect(t.thanksId).toBe('abc')
    expect(t.relatedBlockId).toBe('blk_abc')
  })

  it('感谢信 read 映射为 unread，日志一律不算未读', () => {
    const items = buildInbox({
      thanks: [thanks('a', Date.now(), false), thanks('b', Date.now(), true)],
      logs: [log('l1', '2026-11-09')],
    })
    expect(items.find(i => i.key === 'thanks_a')!.unread).toBe(true)
    expect(items.find(i => i.key === 'thanks_b')!.unread).toBe(false)
    expect(items.find(i => i.key === 'log_l1')!.unread).toBe(false)
  })
})

describe('未读计数', () => {
  it('按来源与整体分别计数', () => {
    const items = buildInbox({
      mails: [mail('今天', true), mail('昨天', false)],
      thanks: [thanks('a', Date.now(), false)],
      logs: [log('l1', '2026-11-09')],
    })
    expect(countUnreadBySource(items, 'mail')).toBe(1)
    expect(countUnreadBySource(items, 'thanks')).toBe(1)
    expect(countUnreadBySource(items, 'log')).toBe(0)
    expect(countInboxUnread(items)).toBe(2)
  })
})
