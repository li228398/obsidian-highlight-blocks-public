import React from 'react'
import { InboxStats } from '../../core/inboxService'

interface Props {
  stats: InboxStats
  /** 收起状态：只显示首行核心数字（移动端默认收起） */
  compact?: boolean
}

function Metric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="hb-inbox-metric" title={hint || label}>
      <div className="hb-inbox-metric__val">{value}</div>
      <div className="hb-inbox-metric__label">{label}</div>
    </div>
  )
}

/**
 * 收件箱数据统计条：给「到底积压了多少、从哪来、多久了」一个一眼可见的概览。
 * 全部使用 Obsidian 原生 CSS 变量，暗色模式不塌陷。
 */
export function InboxStatsBar({ stats, compact = false }: Props) {
  if (compact) {
    return (
      <div className="hb-inbox-stats hb-inbox-stats--compact">
        <Metric label="待处理" value={stats.total} hint="当前筛选范围内的高亮块数" />
        <Metric label="待分配" value={stats.unassigned} hint="md 里为 > [!highlight]（无主题后缀）的块" />
        <Metric label="收件箱" value={stats.inbox} hint="已归入「收件箱」主题的块" />
        <Metric label="今日新增" value={stats.todayCount} />
      </div>
    )
  }

  return (
    <div className="hb-inbox-stats">
      <div className="hb-inbox-stats__row">
        <Metric label="待处理" value={stats.total} hint="当前筛选范围内的高亮块数" />
        <Metric label="待分配" value={stats.unassigned} hint="md 里为 > [!highlight]（无主题后缀）的块" />
        <Metric label="收件箱" value={stats.inbox} hint="已归入「收件箱」主题的块" />
        <Metric label="涉及文件" value={stats.fileCount} />
        <Metric label="今日新增" value={stats.todayCount} />
        <Metric label="近 7 日" value={stats.weekCount} />
        <Metric label="平均字数" value={stats.avgChars} />
      </div>

      {stats.topTags.length > 0 && (
        <div className="hb-inbox-stats__sub">
          <span className="hb-inbox-stats__sublabel">高频标签</span>
          {stats.topTags.map((t) => (
            <span key={t.tag} className="hb-inbox-tagchip">
              #{t.tag}
              <em>{t.count}</em>
            </span>
          ))}
        </div>
      )}

      {stats.topFiles.length > 0 && (
        <div className="hb-inbox-stats__sub">
          <span className="hb-inbox-stats__sublabel">主要来源</span>
          {stats.topFiles.map((f) => (
            <span key={f.file} className="hb-inbox-filechip" title={f.file}>
              {f.file}
              <em>{f.count}</em>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
