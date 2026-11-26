/**
 * 总览两张卡（T2.4）
 * ------------------------------------------------------------------
 * 为什么是两张：用户打开首页要回答的只有两件事 ——
 *   1. **现在卡在哪**（水位：河三格 + 田三格 + 放走）
 *   2. **我这套筛法管不管用**（三条通过率，永远露分母）
 * 原来的「全景七格」是"每个模块一个数字"，读完仍不知道该动哪一步，已删。
 *
 * 三条硬规矩：
 *   - 每格 / 每盏灯都要**能点**，点了落到对应状态的筛选（只显示数字不能动 = 死图）。
 *   - 通过率**必须带分母**（31/48），分母为 0 显示 `—` 而不是 0%。
 *   - 不做红绿及格线、不做趋势打分（指标会变成监工）。
 */
import React from 'react'
import { BLOCK_STATES, STATE_DEFS, STATE_COLORS, WATER_LEVEL_CELLS, ZONE_LABELS, BlockState, StateCounts, StateZone } from '../taxonomy'

export interface OverviewRateRow {
  key: string
  label: string
  percent: string
  fraction: string
  ratio: number
  empty: boolean
  /** 悬停说明：这条率怎么算的 */
  hint: string
  /** 口径：本周（近 7 天）还是存量比 —— **不许混着说**，混了就是编数字 */
  scope: 'week' | 'stock'
  /** 周口径攒得不够时用这句替代百分比（如「攒 2/4 周」）；有值就不显示 percent */
  hold?: string
}

/** 一畦：同主题的块 */
export interface FieldBed {
  theme: string
  count: number
  /** 这一畦里最久的等了几天（上色用） */
  oldestDays: number
}

/** 良田（沉淀池）概况：存量 + 最久等待 + 田畦 + 四个去向 */
export interface FieldPool {
  total: number
  oldestDays: number
  beds: FieldBed[]
  /** 去向：造（工坊）/ 换（集市引用）/ 答（问题台）/ 未定 */
  directions: { make: number; cite: number; answer: number; undecided: number }
}

export interface OverviewPanelProps {
  counts: StateCounts
  zones: Record<StateZone, number>
  uniqueTotal: number
  /** T6.1 水情：汛期/平水/枯水 + 判定理由 + 近 7 天日流量 */
  water: { state: 'flood' | 'normal' | 'dry'; weeks: number; reason: string; advice: string; daily7: number[] }
  /** 良田区块（T4.1）；池空时 total = 0，只写一句话不画空畦 */
  field: FieldPool
  /** 点某一畦 → 去复筛页按该主题筛 */
  onOpenBed: (theme: string) => void
  /** 水位自检是否平（不平要标出来，别让数字装没事） */
  waterOk: boolean
  issues: string[]
  /** 三条通过率（顺序：初筛 / 复筛 / 成文） */
  rates: OverviewRateRow[]
  /** 近 12 周进料数（index 0 = 本周），折叠区里的柱子 */
  weeks: number[]
  /** 52 周流量日历（T6.3）：days 为近 364 天日进料（index 0 = 今天），weeks 为已有数据跨度周数 */
  calendar: { days: number[]; weeks: number }
  /** 点一格 → 跳到筛选页并按该状态预筛 */
  onStateJump: (st: BlockState) => void
  /** 点「已放走」→ 去旧料 */
  onOpenBarn: () => void
  /** 点诊断 CTA */
  onFix: (what: 'backlog' | 'gate2' | 'kept') => void
  /** 积压里最久等了多少天（没有积压传 0） */
  backlogOldestDays: number
  /** 待复筛块数 */
  pendingGate2: number
}

const CARD: React.CSSProperties = {
  flex: '1 1 260px', minWidth: 0, padding: '10px 12px', borderRadius: '10px',
  border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)',
}
const HEAD: React.CSSProperties = { display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }
const TITLE: React.CSSProperties = { fontSize: '13px', fontWeight: 700 }
const MUTED: React.CSSProperties = { fontSize: '11px', opacity: 0.6 }

/** 水情用色：汛期取水色、枯水取沙色——跟"该不该收"的语义对齐，不跟红绿对齐 */
const WATER_TEXT: Record<'flood' | 'normal' | 'dry', string> = { flood: '汛期', normal: '平水', dry: '枯水' }
const WATER_TONE: Record<'flood' | 'normal' | 'dry', string> = { flood: '#4a8ab0', normal: '#7f9e8a', dry: '#c69036' }

/** 一格：数字 + 名字，整格可点 */
function Cell(p: { st: BlockState; n: number; onJump: (st: BlockState) => void }) {
  const def = STATE_DEFS[p.st]
  const color = STATE_COLORS[p.st]
  return (
    <button
      onClick={() => p.onJump(p.st)}
      title={`${def.label}：${def.hint}　下一步：${def.next}`}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px',
        padding: '6px 8px', borderRadius: '8px', cursor: 'pointer', textAlign: 'left',
        border: '1px solid ' + color + '44', background: color + '14', color: 'var(--text-normal)',
        minWidth: 0,
        // Obsidian 给所有 button 写死 height: var(--input-height)=30px，两行内容会被裁掉标签。
        // 实测过：不写 auto 的话格子里只剩数字，名字整个不见。
        height: 'auto', minHeight: '0',
      }}
    >
      <span style={{ fontSize: '17px', fontWeight: 700, lineHeight: 1.1, color }}>{p.n}</span>
      <span style={{ fontSize: '11px', opacity: 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{def.icon} {def.label}</span>
    </button>
  )
}

export function OverviewPanel(p: OverviewPanelProps) {
  const { counts, zones, uniqueTotal, rates } = p
  const released = counts.released
  const total = Math.max(1, uniqueTotal)
  const riverPct = Math.round((zones.river / total) * 100)
  const fieldPct = Math.round((zones.field / total) * 100)
  const exitPct = Math.max(0, 100 - riverPct - fieldPct)

  // 畦：颜色按「最久等待」上色（蓝 → 沙 → 琥珀），**不按主题色**——一片五颜六色就看不出哪畦该收了
  const bedTone = (d: number) => (d >= 7 ? '#c69036' : d >= 3 ? '#b89868' : '#5a9fd8')
  const MAX_BEDS = 4
  const shownBeds = p.field.beds.slice(0, MAX_BEDS)
  const restBeds = Math.max(0, p.field.beds.length - shownBeds.length)
  /** 去向四段各占良田存量的百分比（分母是良田，不是全部活跃块） */
  const zonePct = (n: number) => Math.round((n / Math.max(1, p.field.total)) * 100)

  // 诊断：只挑一条最该动的，别一次给三颗按钮
  let diag: { ico: string; text: string; cta?: string; fix?: 'backlog' | 'gate2' | 'kept' } = {
    ico: '🌊', text: '河很顺，今天不用清闸',
  }
  if (counts.backlog > 0) {
    diag = {
      ico: '⏳',
      text: `积压 ${counts.backlog} 块${p.backlogOldestDays > 0 ? `，最久的等了 ${p.backlogOldestDays} 天` : ''}`,
      cta: '先清积压', fix: 'backlog',
    }
  } else if (p.pendingGate2 > 0) {
    diag = { ico: '⚖', text: `${p.pendingGate2} 块等着你判值不值得用`, cta: '去复筛', fix: 'gate2' }
  } else if (counts.kept > 0) {
    diag = { ico: '📋', text: `${counts.kept} 块已留下，还没被用`, cta: '去挑 3 块起一篇', fix: 'kept' }
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '10px' }}>
      {/* 水情带（T6.1/T6.3）：三段胶囊 + 今日位置 + 近 7 天日流量。样本不足 4 周只说"未定"，不画刻度 */}
      <div style={{ flex: '1 1 100%', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>🌊 水情 · {WATER_TEXT[p.water.state]}</span>
        <span style={{ display: 'flex', gap: '2px' }}>
          {(['dry', 'normal', 'flood'] as const).map((k) => {
            const on = k === p.water.state
            return (
              <span
                key={k}
                style={{
                  fontSize: '10px', padding: '1px 7px', borderRadius: '8px',
                  background: on ? WATER_TONE[k] + '33' : 'transparent',
                  border: '1px solid ' + (on ? WATER_TONE[k] : 'var(--background-modifier-border)'),
                  color: on ? 'var(--text-normal)' : 'var(--text-muted)',
                  fontWeight: on ? 700 : 400,
                }}
              >{WATER_TEXT[k]}</span>
            )
          })}
        </span>
        {/* 近 7 天日流量：今天在最右（左→右 = 旧→新，读起来像一条河往前流） */}
        <span style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '16px' }}>
          {p.water.daily7.slice(0, 7).reverse().map((n, i, arr) => {
            const max = Math.max(1, ...arr)
            const h = Math.max(2, Math.round((n / max) * 14))
            const today = i === arr.length - 1
            return (
              <span
                key={i}
                title={today ? `今天 ${n} 块` : `${arr.length - i} 天前 ${n} 块`}
                style={{ width: '4px', height: h + 'px', borderRadius: '1px', background: today ? WATER_TONE[p.water.state] : 'var(--background-modifier-border)' }}
              />
            )
          })}
        </span>
        <span style={{ ...MUTED, flex: '1 1 120px', minWidth: 0 }}>
          {p.water.weeks < 4 ? `水情未定 · 还差 ${4 - p.water.weeks} 周（先按兜底阈值）` : p.water.reason}
        </span>
      </div>

      {/* 卡 A：水位 */}
      <div style={CARD}>
        <div style={HEAD}>
          <span style={TITLE}>⚖ 水位</span>
          <span style={MUTED}>河 {zones.river} · 田 {zones.field} · 出 {zones.exit}</span>
          {!p.waterOk && (
            <span style={{ ...MUTED, color: 'var(--text-error)' }} title={p.issues.join('；')}>· 数据待校准</span>
          )}
        </div>

        {/* 六格：河三 + 田三，固定 3 列 2 行（320px 也放得下） */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
          {WATER_LEVEL_CELLS.map((st) => (
            <Cell key={st} st={st} n={counts[st]} onJump={p.onStateJump} />
          ))}
        </div>

        {/* 已放走单独一行：它不在六格里，但也是水位的一部分 */}
        <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={p.onOpenBarn}
            title="你放走的块都在旧料里，7 天内能找回"
            style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-muted)', fontSize: '11px', textDecoration: 'underline' }}
          >
            🗄 已放走 {released}（在旧料，7 天内可找回）
          </button>
        </div>

        {/* 分流条：河 → 田 → 出 */}
        <div
          style={{ display: 'flex', height: '6px', borderRadius: '3px', overflow: 'hidden', marginTop: '8px', background: 'var(--background-modifier-border)' }}
          title={`河 ${riverPct}% · 田 ${fieldPct}% · 出 ${exitPct}%`}
        >
          <span style={{ width: riverPct + '%', background: STATE_COLORS.new }} />
          <span style={{ width: fieldPct + '%', background: STATE_COLORS.gate2 }} />
          <span style={{ width: exitPct + '%', background: STATE_COLORS.released }} />
        </div>
        <div style={{ ...MUTED, marginTop: '3px' }}>
          {ZONE_LABELS.river} {riverPct}% · {ZONE_LABELS.field} {fieldPct}% · {ZONE_LABELS.exit} {exitPct}%
        </div>

        {/* 诊断：只给一条 + 一颗按钮 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
          <span style={{ fontSize: '12px', flex: '1 1 auto', minWidth: 0 }}>{diag.ico} {diag.text}</span>
          {diag.cta && diag.fix && (
            <button
              className="fm-btn primary"
              onClick={() => p.onFix(diag.fix as 'backlog' | 'gate2' | 'kept')}
              style={{ padding: '3px 10px', fontSize: '11px', flex: '0 0 auto' }}
            >
              {diag.cta}
            </button>
          )}
        </div>
      </div>

      {/* 卡 B：三条通过率 */}
      <div style={CARD}>
        <div style={HEAD}>
          <span style={TITLE}>📊 通过率</span>
          <span style={MUTED}>永远带分母 · 每条都标口径</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
          {rates.map((r) => (
            <div key={r.key} title={r.hint} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', width: '38px', flex: '0 0 auto' }}>{r.label}</span>
              <span style={{ flex: '0 0 54px', height: '6px', borderRadius: '3px', background: 'var(--background-modifier-border)', overflow: 'hidden' }}>
                <span style={{ display: 'block', width: (r.hold ? 0 : Math.round(r.ratio * 100)) + '%', height: '100%', background: 'var(--interactive-accent)' }} />
              </span>
              <span style={{ fontSize: '12px', fontWeight: 700, flex: '0 0 46px', textAlign: 'right' }}>{r.hold ?? r.percent}</span>
              <span style={{ ...MUTED, flex: '0 0 auto' }}>{r.fraction}</span>
              <span style={{ ...MUTED, flex: '0 0 auto', opacity: 0.5 }}>{r.scope === 'week' ? '本周' : '存量'}</span>
            </div>
          ))}
        </div>
        <div style={{ ...MUTED, marginTop: '8px', lineHeight: 1.5 }}>
          分子分母都露出来，你自己能核对。周口径攒够 4 周才显示百分比，之前只报「攒 X/4 周」。
        </div>
      </div>

      {/* 卡 C：近 12 周进料（首屏第二块：一眼看"这阵子进得多还是少"） */}
      <div style={{ ...CARD, flex: '1 1 100%' }}>
        <div style={{ ...HEAD, marginBottom: '6px' }}>
          <span style={TITLE}>📈 近 12 周进料</span>
          <span style={MUTED}>本周在最右 · 深色 = 本周</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '40px' }}>
          {(() => {
            const arr = p.weeks.slice(0, 12).reverse()
            const max = Math.max(1, ...arr)
            return arr.map((n, i) => {
              const h = Math.max(3, Math.round((n / max) * 36))
              const isNow = i === arr.length - 1
              return (
                <span
                  key={i}
                  title={isNow ? `本周 ${n} 块` : `${arr.length - i} 周前 ${n} 块`}
                  style={{
                    flex: '1 1 0', height: h + 'px', borderRadius: '2px',
                    background: isNow ? 'var(--interactive-accent)' : 'var(--background-modifier-border)',
                  }}
                />
              )
            })
          })()}
        </div>
      </div>

      {/* 看更多：首屏只留"现在卡在哪 / 我这套筛法管不管用 / 这阵子进料多少"三件事，
          田畦分流、七态存量、近一年日历都收进来 —— 首屏能同时读进去的图不超过 3 张。 */}
      <details style={{ flex: '1 1 100%' }}>
        <summary style={{ cursor: 'pointer', fontSize: '12px', opacity: 0.75 }}>📈 看更多（田畦与分流 · 七态存量 · 近一年日历）</summary>

      {/* 卡 D：田 · 沉淀与分流（良田存量 + 田畦 + 去向） */}
      <div style={{ ...CARD, flex: '1 1 100%', marginTop: '6px' }}>
        <div style={HEAD}>
          <span style={TITLE}>🌾 田 · 沉淀与分流</span>
          {p.field.total > 0 && (
            <span style={MUTED}>良田 {p.field.total} 块 · 最久 {p.field.oldestDays} 天</span>
          )}
        </div>
        {p.field.total === 0 ? (
          // 空池不画空畦：只留一句话，别让用户对着四五个 0 猜
          <div style={{ fontSize: '12px', opacity: 0.75 }}>良田空着。去复筛过几块。</div>
        ) : (<>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))', gap: '6px' }}>
            {shownBeds.map((bed) => (
              <button
                key={bed.theme}
                onClick={() => p.onOpenBed(bed.theme)}
                title={`${bed.theme}：${bed.count} 块，最久 ${bed.oldestDays} 天 · 点了去复筛筛这一畦`}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px',
                  padding: '6px 8px', borderRadius: '8px', cursor: 'pointer', minWidth: 0,
                  border: '1px solid ' + bedTone(bed.oldestDays) + '55',
                  background: bedTone(bed.oldestDays) + '12',
                  color: 'var(--text-normal)', textAlign: 'left',
                  // 同上：不写 auto 会被 30px 基线裁掉畦名与"最久 N 天"
                  height: 'auto', minHeight: '0',
                }}
              >
                <span style={{ fontSize: '11px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bed.theme}</span>
                <span style={{ fontSize: '16px', fontWeight: 700, lineHeight: 1.1, color: bedTone(bed.oldestDays) }}>{bed.count}<span style={{ fontSize: '10px', fontWeight: 400, opacity: 0.7 }}> 块</span></span>
                <span style={{ fontSize: '10px', opacity: 0.6 }}>最久 {bed.oldestDays} 天</span>
              </button>
            ))}
            {restBeds > 0 && (
              <button
                onClick={() => p.onOpenBed('')}
                title={`还有 ${restBeds} 畦：点开复筛页看全部`}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1px',
                  padding: '6px 8px', borderRadius: '8px', cursor: 'pointer',
                  border: '1px dashed var(--background-modifier-border)', background: 'transparent',
                  color: 'var(--text-muted)', textAlign: 'center',
                  height: 'auto', minHeight: '0',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 700 }}>+{restBeds}</span>
                <span style={{ fontSize: '10px' }}>畦</span>
              </button>
            )}
          </div>

          {/* 去向分流：造 / 换 / 答 / 未定（未定排最后，它是唯一要你动手的一段） */}
          <div
            style={{ display: 'flex', height: '6px', borderRadius: '3px', overflow: 'hidden', marginTop: '8px', background: 'var(--background-modifier-border)' }}
            title={`造 ${p.field.directions.make} · 换 ${p.field.directions.cite} · 答 ${p.field.directions.answer} · 未定 ${p.field.directions.undecided}`}
          >
            <span style={{ width: zonePct(p.field.directions.make) + '%', background: '#4a8ab0' }} />
            <span style={{ width: zonePct(p.field.directions.cite) + '%', background: '#5aa88c' }} />
            <span style={{ width: zonePct(p.field.directions.answer) + '%', background: '#8f6fd0' }} />
            <span style={{ width: zonePct(p.field.directions.undecided) + '%', background: '#b89868' }} />
          </div>
          <div style={{ ...MUTED, marginTop: '3px' }}>
            去处：造 {p.field.directions.make} · 换 {p.field.directions.cite} · 答 {p.field.directions.answer} · <span style={{ color: '#b89868' }}>未定 {p.field.directions.undecided}</span>
          </div>
        </>)}
      </div>

      {/* 存量与日历（在「看更多」里）：七态比例条 + 近一年日历 */}
      <div style={{ ...CARD, marginTop: '6px' }}>
          <div style={{ ...MUTED, marginBottom: '4px' }}>七态存量比例</div>
          <div style={{ display: 'flex', height: '8px', borderRadius: '4px', overflow: 'hidden', background: 'var(--background-modifier-border)' }}>
            {BLOCK_STATES.map((st) => counts[st] > 0 ? (
              <span key={st} title={`${STATE_DEFS[st].label} ${counts[st]} 块`} style={{ width: Math.round((counts[st] / Math.max(1, p.uniqueTotal)) * 100) + '%', background: STATE_COLORS[st] }} />
            ) : null)}
          </div>
          <div style={{ ...MUTED, marginTop: '4px' }}>
            {BLOCK_STATES.filter((st) => counts[st] > 0).map((st) => `${STATE_DEFS[st].label} ${counts[st]}`).join(' · ') || '还没有块'}
          </div>

          {/* 52 周流量日历（T6.3）：不足 8 周不画，只报还差几周 —— 空白格子会被读成"那阵子很闲" */}
          <div style={{ ...MUTED, marginTop: '12px', marginBottom: '4px' }}>
            近一年每天进料{p.calendar.weeks >= 8 ? '' : `（数据只有 ${p.calendar.weeks} 周）`}
          </div>
          {p.calendar.weeks < 8 ? (
            <div style={{ fontSize: '12px', opacity: 0.7 }}>
              还差 {8 - p.calendar.weeks} 周才画日历 —— 格子空着会被当成「那阵子没做事」，不如不画。
            </div>
          ) : (
            (() => {
              const max = Math.max(1, ...p.calendar.days)
              // 按周分列：每列 7 天（从今天往回推，最新在右）
              const cols: number[][] = []
              for (let w = 0; w < 52; w++) {
                const col: number[] = []
                for (let d = 0; d < 7; d++) col.push(p.calendar.days[w * 7 + d] ?? 0)
                cols.push(col)
              }
              cols.reverse()
              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(52, minmax(0, 1fr))', gap: '2px' }}>
                  {cols.map((col, ci) => (
                    <div key={ci} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {col.map((n, di) => {
                        const ratio = n / max
                        const bg = n === 0
                          ? 'var(--background-modifier-border)'
                          : ratio > 0.66 ? 'var(--interactive-accent)'
                            : ratio > 0.33 ? 'var(--interactive-accent-hover, var(--interactive-accent))'
                              : 'color-mix(in srgb, var(--interactive-accent) 45%, transparent)'
                        return <span key={di} title={`${n} 块`} style={{ height: '5px', borderRadius: '1px', background: bg, opacity: n === 0 ? 0.5 : 1 }} />
                      })}
                    </div>
                  ))}
                </div>
              )
            })()
          )}
        </div>
      </details>
    </div>
  )
}
