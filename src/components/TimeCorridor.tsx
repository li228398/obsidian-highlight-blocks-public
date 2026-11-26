import { useMemo } from 'react'
import {
  MemoryLogDecade,
  MemoryLogDay,
  MemoryLogEntry,
} from '../core/memoryLog'
import { KIND_LABEL, KIND_COLOR } from './kindMeta'

// ===== 视觉常量（与插件主题一致，使用 CSS 变量） =====
const ACCENT = 'var(--interactive-accent)'
const MUTED = 'var(--text-muted)'
const FAINT = 'var(--text-faint)'
const BORDER = 'var(--background-modifier-border)'
const SECONDARY = 'var(--background-secondary)'

function fmtKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 活跃度热力图色阶：5 级，基于交互强调色透明度（区别于 StatsView 的红蓝温标）
function heatColor(level: number): string {
  switch (level) {
    case 0: return BORDER
    case 1: return 'color-mix(in srgb, var(--interactive-accent) 24%, transparent)'
    case 2: return 'color-mix(in srgb, var(--interactive-accent) 44%, transparent)'
    case 3: return 'color-mix(in srgb, var(--interactive-accent) 64%, transparent)'
    case 4: return 'color-mix(in srgb, var(--interactive-accent) 82%, transparent)'
    case 5: return ACCENT
    default: return BORDER
  }
}
function heatLevel(count: number): number {
  if (count <= 0) return 0
  if (count <= 2) return 1
  if (count <= 5) return 2
  if (count <= 9) return 3
  if (count <= 14) return 4
  return 5
}

export const WEEKDAY_AXIS = ['日', '一', '二', '三', '四', '五', '六']

// ===== 热力图：GitHub 风格周列网格（活跃度） =====
export function CorridorHeatmap({
  weeks,
  onNavigate,
}: {
  weeks: { date: Date; dateKey: string; count: number; firstBlockId?: string }[][]
  onNavigate: (blockId?: string) => void
}) {
  return (
    <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
      <div style={{ display: 'inline-block', minWidth: '100%' }}>
        {/* 月份标签行 */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${weeks.length}, 13px)`,
            gap: 3,
            marginLeft: 20,
          }}
        >
          {weeks.map((w, i) => {
            const label = w[0].date.getDate() <= 7 ? `${w[0].date.getMonth() + 1}月` : ''
            return (
              <div key={i} style={{ fontSize: 9, color: FAINT, height: 12, lineHeight: '12px' }}>
                {label}
              </div>
            )
          })}
        </div>
        <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
          {/* 星期轴 */}
          <div
            style={{
              display: 'grid',
              gridTemplateRows: 'repeat(7, 13px)',
              gap: 3,
              fontSize: 9,
              color: FAINT,
            }}
          >
            {WEEKDAY_AXIS.map((d) => (
              <div key={d} style={{ height: 13, lineHeight: '13px' }}>
                {d}
              </div>
            ))}
          </div>
          {/* 周列网格（列优先填充：每列 7 天 = 一周） */}
          <div
            style={{
              display: 'grid',
              gridAutoFlow: 'column',
              gridTemplateRows: 'repeat(7, 13px)',
              gap: 3,
            }}
          >
            {weeks.flat().map((cell) => (
              <div
                key={cell.dateKey}
                title={
                  cell.count > 0
                    ? `${cell.dateKey} · ${cell.count} 次互动${cell.firstBlockId ? '（点击回到当天）' : ''}`
                    : `${cell.dateKey} · 无记录`
                }
                onClick={() => cell.firstBlockId && onNavigate(cell.firstBlockId)}
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: 3,
                  background: heatColor(heatLevel(cell.count)),
                  cursor: cell.count > 0 ? 'pointer' : 'default',
                }}
              />
            ))}
          </div>
        </div>
      </div>
      {/* 图例 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8, fontSize: 11, color: FAINT }}>
        <span>少</span>
        {[0, 1, 2, 3, 4, 5].map((l) => (
          <span key={l} style={{ width: 11, height: 11, borderRadius: 3, background: heatColor(l) }} />
        ))}
        <span>多</span>
      </div>
    </div>
  )
}

// ===== 成长轨迹曲线：累计采集 / 累计互动 =====
export function CorridorGrowth({
  series,
}: {
  series: { dateKey: string; cumCollect: number; cumAll: number }[]
}) {
  if (series.length === 0) return null
  const W = 600
  const H = 220
  const padL = 40
  const padR = 14
  const padT = 18
  const padB = 28
  const cw = W - padL - padR
  const ch = H - padT - padB
  const baseY = padT + ch
  const maxCum = Math.max(...series.map((s) => s.cumAll), 1)
  const n = series.length
  const x = (i: number) => (n === 1 ? padL + cw / 2 : padL + (i / (n - 1)) * cw)
  const y = (v: number) => padT + ch - (v / maxCum) * ch

  const lineCollect = series.map((s, i) => `${x(i).toFixed(1)},${y(s.cumCollect).toFixed(1)}`).join(' ')
  const lineAll = series.map((s, i) => `${x(i).toFixed(1)},${y(s.cumAll).toFixed(1)}`).join(' ')
  const area = `${padL},${baseY} ${lineCollect} ${padL + cw},${baseY}`

  const last = series[n - 1]
  const firstDate = series[0].dateKey.slice(5)
  const lastDate = last.dateKey.slice(5)

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id="tcGrowthArea" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={ACCENT} stopOpacity="0.22" />
            <stop offset="100%" stopColor={ACCENT} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => {
          const gy = padT + ch * (1 - ratio)
          return (
            <g key={ratio}>
              <line x1={padL} y1={gy} x2={padL + cw} y2={gy} stroke={BORDER} strokeWidth={1} strokeDasharray="4,4" />
              <text x={padL - 6} y={gy + 3} textAnchor="end" fontSize="9" fill={FAINT}>
                {Math.round(maxCum * ratio)}
              </text>
            </g>
          )
        })}
        <polygon points={area} fill="url(#tcGrowthArea)" style={{ pointerEvents: 'none' }} />
        <polyline points={lineAll} fill="none" stroke={MUTED} strokeWidth={1.5} strokeDasharray="3,3" style={{ pointerEvents: 'none' }} />
        <polyline
          points={lineCollect}
          fill="none"
          stroke={ACCENT}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'none' }}
        />
        {series.map((s, i) => (
          <circle key={i} cx={x(i)} cy={y(s.cumCollect)} r={i === n - 1 ? 3.5 : 2} fill={ACCENT} stroke="var(--background-primary)" strokeWidth={1} style={{ pointerEvents: 'none' }} />
        ))}
        <text x={padL} y={baseY + 18} fontSize="10" fill={FAINT}>
          {firstDate}
        </text>
        <text x={padL + cw} y={baseY + 18} fontSize="10" fill={FAINT} textAnchor="end">
          {lastDate}
        </text>
      </svg>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 4, fontSize: 11, color: FAINT }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: ACCENT, display: 'inline-block' }} />
          累计采集 {last.cumCollect}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 0, borderTop: `2px dashed ${MUTED}`, display: 'inline-block' }} />
          累计互动 {last.cumAll}
        </span>
      </div>
    </div>
  )
}

// 竖向柱状组（周几 / 时段）
export function HabitBars({
  data,
  labels,
  unit,
}: {
  data: number[]
  labels: string[]
  unit: string
}) {
  const max = Math.max(...data, 1)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 96, padding: '0 2px' }}>
      {data.map((v, i) => (
        <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', minWidth: 0 }}>
          <span style={{ fontSize: 9, color: v > 0 ? MUTED : FAINT, fontVariantNumeric: 'tabular-nums', marginBottom: 2 }}>
            {v > 0 ? v : ''}
          </span>
          <div
            title={`${labels[i]} · ${v} ${unit}`}
            style={{
              width: '100%',
              height: `${Math.max((v / max) * 64, v > 0 ? 3 : 0)}px`,
              borderRadius: '3px 3px 0 0',
              background: v > 0 ? ACCENT : BORDER,
              transition: 'height .15s',
            }}
          />
          <span style={{ fontSize: 9, color: FAINT, marginTop: 3, whiteSpace: 'nowrap' }}>{labels[i]}</span>
        </div>
      ))}
    </div>
  )
}

// 类型构成（横向条）
export function HabitKindBars({ rows }: { rows: { kind: string; count: number }[] }) {
  const max = Math.max(...rows.map((r) => r.count), 1)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {rows.map((r) => (
        <div key={r.kind} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
          <span style={{ width: 52, color: MUTED, flexShrink: 0, textAlign: 'right' }}>{KIND_LABEL[r.kind] || r.kind}</span>
          <div style={{ flex: 1, height: 12, background: BORDER, borderRadius: 6, overflow: 'hidden' }}>
            <div
              title={`${KIND_LABEL[r.kind] || r.kind} · ${r.count} 次`}
              style={{ width: `${(r.count / max) * 100}%`, height: '100%', background: KIND_COLOR[r.kind] || '#888', borderRadius: 6 }}
            />
          </div>
          <span style={{ width: 28, color: FAINT, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{r.count}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * 分区标题（时光档案三分区 + 子区块共用 7 处）。
 * 原先 emoji 与标题混排成一行、13px 且用 --text-muted（比正文还淡），层次是倒的；
 * 现在改成「徽标块 + 标题 + 副标题」：徽标给容器感，标题升到 14px/700，副标题给到 11.5px。
 */
export function SectionTitle({ icon, text, sub }: { icon: string; text: string; sub?: string }) {
  return (
    <div className="hb-gt-head">
      <span className="hb-gt-head-badge" aria-hidden="true">
        {icon}
      </span>
      <div className="hb-gt-head-main">
        <h3 className="hb-gt-head-title">{text}</h3>
        {sub && <div className="hb-gt-head-sub">{sub}</div>}
      </div>
    </div>
  )
}

export function StatChip({ value, label }: { value: string | number; label: string }) {
  return (
    <div style={{ flex: 1, minWidth: 84, background: SECONDARY, border: `1px solid ${BORDER}`, borderRadius: 10, padding: '10px 12px' }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-normal)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>{label}</div>
    </div>
  )
}

export function TimeCorridor({
  decades,
  onNavigate,
}: {
  decades: MemoryLogDecade[]
  onNavigate: (blockId?: string) => void
}) {
  // 展平并按日期排序的全部天
  const allDays = useMemo(() => {
    const days: MemoryLogDay[] = []
    for (const dec of decades) for (const d of dec.days) days.push(d)
    days.sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    return days
  }, [decades])

  const dayMap = useMemo(() => {
    const m = new Map<string, MemoryLogDay>()
    for (const d of allDays) m.set(d.dateKey, d)
    return m
  }, [allDays])

  // 全量事件（按时间排序）
  const entries = useMemo(() => {
    const es: MemoryLogEntry[] = []
    for (const d of allDays) for (const e of d.entries) es.push(e)
    es.sort((a, b) => a.ts - b.ts)
    return es
  }, [allDays])

  const totalEvents = entries.length
  const activeDays = allDays.length

  // ===== 热力图周列 =====
  const weeks = useMemo(() => {
    if (allDays.length === 0) return []
    const min = new Date(allDays[0].dateKey + 'T00:00:00')
    const max = new Date(allDays[allDays.length - 1].dateKey + 'T00:00:00')
    const start = new Date(min)
    start.setDate(start.getDate() - start.getDay()) // 回退到周日
    const cols: { date: Date; dateKey: string; count: number; firstBlockId?: string }[][] = []
    const cur = new Date(start)
    while (cur <= max) {
      const week: { date: Date; dateKey: string; count: number; firstBlockId?: string }[] = []
      for (let wd = 0; wd < 7; wd++) {
        const dk = fmtKey(cur)
        const day = dayMap.get(dk)
        week.push({
          date: new Date(cur),
          dateKey: dk,
          count: day ? day.entries.length : 0,
          firstBlockId: day?.entries.find((e) => e.blockId)?.blockId,
        })
        cur.setDate(cur.getDate() + 1)
      }
      cols.push(week)
    }
    return cols
  }, [allDays, dayMap])

  // ===== 成长轨迹序列 =====
  const growth = useMemo(() => {
    let cumCollect = 0
    let cumAll = 0
    return allDays.map((d) => {
      for (const e of d.entries) {
        cumAll++
        if (e.kind === 'collect') cumCollect++
      }
      return { dateKey: d.dateKey, cumCollect, cumAll }
    })
  }, [allDays])

  // ===== 习惯：周几 / 时段 / 类型 =====
  const weekday = useMemo(() => {
    const arr = [0, 0, 0, 0, 0, 0, 0]
    for (const e of entries) arr[new Date(e.ts).getDay()]++
    return arr
  }, [entries])

  const hour = useMemo(() => {
    const arr = new Array(24).fill(0)
    for (const e of entries) arr[new Date(e.ts).getHours()]++
    return arr
  }, [entries])

  const kindRows = useMemo(() => {
    const cnt = new Map<string, number>()
    for (const e of entries) cnt.set(e.kind, (cnt.get(e.kind) || 0) + 1)
    return Array.from(cnt.entries())
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
  }, [entries])

  // ===== 连续记录 streak =====
  const { longestStreak, currentStreak } = useMemo(() => {
    if (allDays.length === 0) return { longestStreak: 0, currentStreak: 0 }
    const set = new Set(allDays.map((d) => d.dateKey))
    const min = new Date(allDays[0].dateKey + 'T00:00:00')
    const max = new Date(allDays[allDays.length - 1].dateKey + 'T00:00:00')
    let best = 0
    let run = 0
    const cur = new Date(min)
    while (cur <= max) {
      if (set.has(fmtKey(cur))) {
        run++
        best = Math.max(best, run)
      } else run = 0
      cur.setDate(cur.getDate() + 1)
    }
    // 当前连续：从 max 往回数
    let cur2 = new Date(max)
    let cs = 0
    while (set.has(fmtKey(cur2))) {
      cs++
      cur2.setDate(cur2.getDate() - 1)
    }
    return { longestStreak: best, currentStreak: cs }
  }, [allDays])

  // ===== 里程碑 =====
  const milestones = useMemo(() => {
    const out: { icon: string; label: string; dateKey: string }[] = []
    if (entries.length === 0) return out
    const seenKind = new Set<string>()
    let collectN = 0
    const collectMarks = new Set([1, 10, 50, 100, 200, 500])
    const milestoneKind: Record<string, { icon: string; label: string }> = {
      roam: { icon: '🤝', label: '首次漫游重逢' },
      mood: { icon: '💌', label: '首次居民日记' },
      workshop: { icon: '🛠️', label: '首次工坊合成' },
      theme: { icon: '🎨', label: '首次主题管理' },
      review: { icon: '🔁', label: '首次复习' },
    }
    for (const e of entries) {
      const dk = fmtKey(new Date(e.ts))
      if (e.kind === 'collect') {
        collectN++
        if (collectMarks.has(collectN)) {
          out.push({ icon: '🌱', label: `第 ${collectN} 次采集`, dateKey: dk })
        }
      }
      if (milestoneKind[e.kind] && !seenKind.has(e.kind)) {
        seenKind.add(e.kind)
        out.push({ icon: milestoneKind[e.kind].icon, label: milestoneKind[e.kind].label, dateKey: dk })
      }
    }
    out.sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    return out.slice(0, 10)
  }, [entries])

  if (allDays.length === 0) {
    return (
      <div className="hb-ta-empty-inline">
        还没有记录。当你采集、修订、引用、漫游重逢高亮块，<br />
        或在大河田野里创新主题、用良田的块合成文章、给居民写日记时，<br />
        这里会自动留下「你与它们的日记」——且不占用你的文档区。
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* 动力概览 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <StatChip value={activeDays} label="活跃天数（保留期）" />
        <StatChip value={totalEvents} label="总互动次数" />
        <StatChip value={longestStreak} label="最长连续记录" />
        <StatChip value={currentStreak} label="当前连续" />
      </div>

      {/* 活跃度热力图 */}
      <div>
        <SectionTitle icon="🔥" text="活跃度时光毯" sub="颜色越深，当天与高亮块的互动越密集；点击有记录的格子可回到当天。" />
        <CorridorHeatmap weeks={weeks} onNavigate={onNavigate} />
      </div>

      {/* 成长轨迹 */}
      <div>
        <SectionTitle icon="📈" text="成长轨迹" sub="沿时间看你的高亮库如何积累——累计采集（实线）与累计互动（虚线）。" />
        <CorridorGrowth series={growth} />
      </div>

      {/* 习惯演化三图 */}
      <div>
        <SectionTitle icon="🧭" text="习惯演化" sub="从周几、时段、类型三个角度，看清你与高亮块相处的节奏。" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>一周里哪几天最活跃</div>
            <HabitBars data={weekday} labels={WEEKDAY_AXIS} unit="次" />
          </div>
          <div>
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>一天里哪个时段最爱操作</div>
            <HabitBars data={hour} labels={Array.from({ length: 24 }, (_, h) => `${h}`)} unit="次" />
          </div>
          <div>
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>你最常做哪类动作</div>
            <HabitKindBars rows={kindRows} />
          </div>
        </div>
      </div>

      {/* 里程碑 */}
      <div>
        <SectionTitle icon="🏅" text="时光里程碑" sub="你与高亮块关系里的关键第一次与节点。" />
        {milestones.length === 0 ? (
          <div style={{ fontSize: 12, color: FAINT }}>继续积累，里程碑会在这里出现。</div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {milestones.map((m, i) => (
              <div
                key={i}
                title={m.dateKey}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: SECONDARY,
                  border: `1px solid ${BORDER}`,
                  borderRadius: 999,
                  padding: '5px 12px',
                  fontSize: 11,
                  color: 'var(--text-normal)',
                }}
              >
                <span>{m.icon}</span>
                <span>{m.label}</span>
                <span style={{ color: FAINT, fontVariantNumeric: 'tabular-nums' }}>{m.dateKey.slice(5)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
