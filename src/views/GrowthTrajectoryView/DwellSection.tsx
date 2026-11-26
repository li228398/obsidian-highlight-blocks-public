import React, { useEffect, useState } from 'react'
import { DEFAULT_RETENTION_DAYS, getDwellService } from '../../core/dwell'
import { SectionTitle } from '../../components/TimeCorridor'
import { swallow } from '../../utils/swallow'

/**
 * 「时间 · 停留」区块：各视图的实际停留时长（使用画像）。
 *
 * 数据来自 core/dwell.ts（本机聚合，data/view-dwell/<date>.json），本区块**只读不写**。
 * 2026-10-15：原先这张卡长在「统计视图」（StatsView/stats/DwellCard.tsx），但它的定位是
 * 「看插件使用情况」——与「时光档案」一致，故迁回此处（统计视图不再重复展示同一数据）。
 */

/** 视图类型 → 展示名 / 图标 / 配色（配色沿用原 DwellCard 的中性强调色，背景一律走原生变量） */
const VIEW_META: Record<string, { label: string; icon: string; color: string }> = {
  'highlight-blocks-view': { label: '今日工作台', icon: '📚', color: '#3b82f6' },
  'highlight-blocks-sidebar-view': { label: '侧边栏', icon: '📑', color: '#60a5fa' },
  'memory-eco-view': { label: '记忆森林', icon: '🌳', color: '#22c55e' },
  'field-manor-view': { label: '大河田野', icon: '🌾', color: '#7c3aed' },
  'writing-desk-view': { label: '写作台', icon: '✍️', color: '#db2777' },
  'memoria-view': { label: '回忆之境', icon: '💭', color: '#f59e0b' },
  'flomo-view': { label: '闪念', icon: '💡', color: '#0ea5e9' },
  'reference-manager-view': { label: '引用管理', icon: '🔗', color: '#6366f1' },
  'browse-view': { label: '浏览', icon: '🧭', color: '#14b8a6' },
  'health-center-view': { label: '健康小镇', icon: '🏘️', color: '#0891b2' },
  'stats-view': { label: '统计视图', icon: '📊', color: '#64748b' },
}

/** 时间范围 → 回看天数（'all' 对齐 dwell 的 180 天保留窗口，不再打 3650 次空 IO） */
const RANGE_DAYS: Record<string, number> = {
  '7d': 7,
  '30d': 30,
  year: 365,
  all: DEFAULT_RETENTION_DAYS,
}

function fmt(secs: number): string {
  if (secs < 60) return `${secs}秒`
  const m = Math.floor(secs / 60)
  const s = secs % 60
  if (m < 60) return s ? `${m}分${s}秒` : `${m}分`
  const h = Math.floor(m / 60)
  const mm = m % 60
  return mm ? `${h}时${mm}分` : `${h}时`
}

function MiniCard({ icon, title, value }: { icon: string; title: string; value: string }) {
  return (
    <div className="hb-gt-card">
      <div className="hb-gt-card-title">
        <span aria-hidden="true">{icon}</span>
        <span>{title}</span>
      </div>
      <div className="hb-gt-card-value">{value}</div>
    </div>
  )
}

export function DwellSection({ plugin, range }: { plugin: any; range: string }) {
  const days = RANGE_DAYS[range] ?? 30
  const [totals, setTotals] = useState<Record<string, number>>({})
  const [today, setToday] = useState<Record<string, number>>({})
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let alive = true
    setLoaded(false)
    ;(async () => {
      const svc = getDwellService()
      if (!svc) {
        if (alive) setLoaded(true)
        return
      }
      try {
        const [t, r] = await Promise.all([svc.getDayTotals(), svc.getRangeTotals(days)])
        if (!alive) return
        setToday(t)
        setTotals(r)
      } catch {
        /* 读取失败按空态处理（停留统计失败不该影响主视图） */
        if (alive) setTotals({})
      } finally {
        if (alive) setLoaded(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [days])

  /** 点一行直接跳到那个视图（原先只能看数字，去不了现场） */
  const openView = (vt: string) => {
    try {
      const ws = plugin?.app?.workspace
      if (!ws) return
      ws.getLeaf('tab').setViewState({ type: vt, active: true })
    } catch (e) {
      /* 视图未注册等场景：静默忽略，不打断阅读 */
      swallow('views/GrowthTrajectoryView/DwellSection:silent', e)
    }
  }

  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1])
  const total = entries.reduce((s, [, v]) => s + v, 0)
  const todayTotal = Object.values(today).reduce((a, b) => a + b, 0)
  const topLabel = entries[0] ? VIEW_META[entries[0][0]]?.label ?? entries[0][0] : '—'

  return (
    <div className="hb-gt-dwell">
      <SectionTitle
        icon="⏱️"
        text="停留"
        sub="各视图的实际停留时长——看你在哪儿花的时间最多（仅统计本插件视图；窗口失焦 / 标签页隐藏时暂停，短于 3 秒的误点不计）。"
      />
      {!loaded ? (
        <div className="hb-gt-dwell-empty">正在读取停留统计…</div>
      ) : entries.length === 0 ? (
        <div className="hb-gt-dwell-empty">
          还没有停留记录。在各视图里各待上几秒，这里就会开始积累你的时间分布。
        </div>
      ) : (
        <>
          <div className="hb-gt-statgrid">
            <MiniCard icon="⏱️" title="累计停留" value={fmt(total)} />
            <MiniCard icon="📅" title="今日停留" value={fmt(todayTotal)} />
            <MiniCard icon="🔝" title="待得最久" value={topLabel} />
          </div>
          <div className="hb-gt-dwell-list">
            {entries.map(([vt, secs]) => {
              const meta = VIEW_META[vt] ?? { label: vt, icon: '📄', color: '#888' }
              const pct = total > 0 ? (secs / total) * 100 : 0
              const tSecs = today[vt] ?? 0
              return (
                <button
                  key={vt}
                  type="button"
                  className="hb-gt-dwell-row"
                  onClick={() => openView(vt)}
                  title={`打开「${meta.label}」视图 · 本区间停留 ${fmt(secs)}（占 ${pct.toFixed(0)}%）`}
                >
                  <span className="hb-gt-dwell-name">
                    <span aria-hidden="true">{meta.icon}</span> {meta.label}
                  </span>
                  <span className="hb-gt-dwell-bar">
                    <span
                      className="hb-gt-dwell-fill"
                      style={{ width: `${Math.max(pct, 1.5)}%`, background: meta.color }}
                    />
                  </span>
                  <span className="hb-gt-dwell-val">
                    {fmt(secs)}
                    {tSecs > 0 && <span className="hb-gt-dwell-today"> · 今日{fmt(tSecs)}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
