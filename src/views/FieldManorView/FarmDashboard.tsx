import React from 'react'

/**
 * 筛选仪表盘（HB-20，2026-11-12）。
 *
 * 立身之本：**不重算任何过滤逻辑，也不新造口径**。
 * 所有数字都直接取 FieldManorView 里已经算好、并且下方两个列表正在用的数组长度，
 * 所以「仪表盘数字」与「列表标题里的卡片数」天然是同一份事实。
 *
 * 刻意不做方案里建议的「良田四态占比环」：插件既有的待分流 / 已沉淀 / 待交易
 * 是交叉口径（一块可同时算已沉淀和待分流），强行切成互斥四态只会造出第二套数字。
 */
export interface FarmFilterState {
  fieldFilter: string
  pathFilter: string
  /** 进入途径多选（组内 OR）：与 pathFilter 的状态/质量组是 AND */
  pathTags?: string[]
  srcFilter: string
  pastureSearch: string
  activeTheme: string | null
}

export type SignalLevel = 'ok' | 'warn' | 'error'

/** 批 1「数字可点」：仪表盘每个数字对应的落地动作，由主视图实现跳转。 */
export type FarmJumpTarget =
  | 'field-all' | 'field-hit'
  | 'pasture-all' | 'pasture-hit'
  | 'pool-total' | 'pool-pending-dispatch' | 'pool-curated' | 'pool-pending-curate' | 'pool-trade'

export interface FarmSignal {
  level: SignalLevel
  text: string
}

export interface FarmDashData {
  /** 田野：全部 / 命中（下方「筛选」列表标题用的就是命中数） */
  inboxAll: number
  inboxHit: number
  /** 良田：活跃池全部 / 命中（下方「卡片 N」用的就是命中数） */
  pastureAll: number
  pastureHit: number
  /** 两个列表的首屏窗口上限，只作说明，不冒充「当前展示条数」 */
  fieldWin: number
  pastureWin: number
  /** 良田池既有计数（交叉口径，互不保证互斥） */
  poolTotal: number
  poolPendingDispatch: number
  poolCurated: number
  poolPendingCurate: number
  poolTrade: number
  activeFilters: string[]
  signal: FarmSignal
}

const FIELD_FILTER_LABEL: Record<string, string> = {
  all: '全部',
  ripe: '📋 已留下',
  raw: '未留下',
  picked: '👆 手挑',
}

/** 把当前生效的筛选条件列成人话；只列非默认项，避免「全部 / 全部 / 全部」刷屏。 */
export function collectActiveFilters(s: FarmFilterState): string[] {
  const out: string[] = []
  if (s.fieldFilter && s.fieldFilter !== 'all') {
    out.push(`田野筛选：${FIELD_FILTER_LABEL[s.fieldFilter] || s.fieldFilter}`)
  }
  if (s.pathFilter && s.pathFilter !== 'all') out.push(`良田路径：${s.pathFilter}`)
  if (s.pathTags && s.pathTags.length > 0) out.push(`进入途径：${s.pathTags.join(' / ')}`)
  if (s.srcFilter && s.srcFilter !== 'all') out.push(`来源：${s.srcFilter}`)
  const q = (s.pastureSearch || '').trim()
  if (q) out.push(`搜索：${q}`)
  if (s.activeTheme) out.push(`主题：${s.activeTheme}`)
  return out
}

/**
 * 异常信号只用「有没有数据 / 水位对不对 / 是不是被筛成 0」三种可解释的事实，
 * 不臆造「积压 > N」这类拍脑袋阈值。
 */
export function resolveFarmSignal(i: {
  hasAnyBlocks: boolean
  waterOk: boolean
  inboxAll: number
  inboxHit: number
  pastureAll: number
  pastureHit: number
}): FarmSignal {
  if (!i.hasAnyBlocks) {
    return { level: 'error', text: '全库还没有高亮块，先在正文里选中一段创建一块。' }
  }
  if (!i.waterOk) {
    return { level: 'error', text: '水位七态求和与活跃总数不等，数据待校准（首页有诊断条）。' }
  }
  const fieldTight = i.inboxAll > 0 && i.inboxHit === 0
  const pastureTight = i.pastureAll > 0 && i.pastureHit === 0
  if (fieldTight || pastureTight) {
    return { level: 'warn', text: '筛选太紧：有数据但被筛成 0，点「清除全部筛选」即可恢复。' }
  }
  return { level: 'ok', text: '正常：两个列表都能出结果，水位校准通过。' }
}

const SIGNAL_STYLE: Record<SignalLevel, { color: string; label: string }> = {
  ok: { color: 'var(--text-success, var(--interactive-accent))', label: '🟢 正常' },
  warn: { color: 'var(--text-warning, var(--text-accent))', label: '🟡 注意' },
  error: { color: 'var(--text-error)', label: '🔴 异常' },
}

const lineStyle: React.CSSProperties = { fontSize: 11, lineHeight: 1.6, color: 'var(--text-muted)' }
const noteStyle: React.CSSProperties = { fontSize: 10, lineHeight: 1.5, color: 'var(--text-muted)', opacity: 0.85, marginTop: 6 }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0, padding: '8px 10px', borderRadius: 10, border: '1px dashed var(--background-modifier-border)', background: 'var(--background-secondary)' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  )
}

const jumpNumStyle: React.CSSProperties = {
  border: 'none', background: 'transparent', padding: '0 1px', fontFamily: 'inherit',
  fontSize: 'inherit', fontWeight: 700, color: 'var(--text-accent)', cursor: 'pointer',
  textDecoration: 'underline dotted var(--background-modifier-border)', textUnderlineOffset: '2px',
}

function Stat({ label, value, onClick }: { label: string; value: number; onClick?: () => void }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'baseline', marginRight: 10, fontSize: 11, color: 'var(--text-muted)' }}>
      {label} <button type="button" disabled={!onClick} onClick={onClick} title={onClick ? `点「${label} ${value}」直达对应列表` : undefined} style={jumpNumStyle}>{value}</button>
    </span>
  )
}

function Funnel({ label, all, hit, onAll, onHit }: { label: string; all: number; hit: number; onAll?: () => void; onHit?: () => void }) {
  const pct = all > 0 ? Math.min(100, Math.round((hit / all) * 100)) : 0
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ ...lineStyle, color: 'var(--text-normal)' }}>
        {label} 全部 <button type="button" disabled={!onAll} onClick={onAll} title={onAll ? `点「全部 ${all}」清筛选并看完整列表` : undefined} style={jumpNumStyle}>{all}</button>
        {' → '}命中 <button type="button" disabled={!onHit} onClick={onHit} title={onHit ? `点「命中 ${hit}」直达命中列表` : undefined} style={jumpNumStyle}>{hit}</button>
        {' · '}筛掉 <b>{Math.max(0, all - hit)}</b>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: 'var(--background-modifier-border)', overflow: 'hidden', marginTop: 5 }}>
        <div style={{ width: pct + '%', height: '100%', background: 'var(--interactive-accent)' }} />
      </div>
    </div>
  )
}

export function FarmDashboard({
  data,
  open,
  onToggle,
  onClear,
  onJump,
}: {
  data: FarmDashData
  open: boolean
  onToggle: () => void
  onClear: () => void
  onJump?: (target: FarmJumpTarget) => void
}) {
  const sig = SIGNAL_STYLE[data.signal.level]
  // 收起态也要能一眼读完关键结论，不能只剩一个标题。
  const summary = `田野 ${data.inboxHit}/${data.inboxAll} · 良田 ${data.pastureHit}/${data.pastureAll} · 在池 ${data.poolTotal} · ${sig.label}`

  return (
    <div style={{ margin: '10px 0', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary-alt)' }}>
      <button
        onClick={onToggle}
        aria-expanded={open}
        title="展开 / 收起筛选仪表盘"
        style={{ width: '100%', height: 'auto', minHeight: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: 0, border: 'none', background: 'transparent', color: 'var(--text-normal)', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, textAlign: 'left', cursor: 'pointer' }}
      >
        <span>🎛 筛选仪表盘 · 数字取自下方两个列表</span>
        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>{summary}</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10, marginTop: 10 }}>
          <Section title="筛选漏斗 · 与列表标题同一个数">
            <Funnel label="田野" all={data.inboxAll} hit={data.inboxHit} onAll={() => onJump?.('field-all')} onHit={() => onJump?.('field-hit')} />
            <Funnel label="良田" all={data.pastureAll} hit={data.pastureHit} onAll={() => onJump?.('pasture-all')} onHit={() => onJump?.('pasture-hit')} />
            <div style={noteStyle}>
              下方列表标题的「卡片数」＝ 命中数。虚拟 / 可折叠布局下首屏最多显示田野 {data.fieldWin} 块、良田 {data.pastureWin} 块，其余点列表底部「显示更多」。
            </div>
          </Section>

          <Section title="被筛掉去哪了 · 当前生效的条件">
            {data.activeFilters.length === 0 ? (
              <div style={lineStyle}>未设筛选，两个列表都在显示全部。</div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                {data.activeFilters.map((f) => (
                  <span key={f} className="fm-count" style={{ fontSize: 10, fontWeight: 500, opacity: 1 }}>{f}</span>
                ))}
              </div>
            )}
            <div style={noteStyle}>只列条件，不按维度分摊条数 —— 分摊需要重跑一遍过滤，必然和列表对不上账。</div>
            {data.activeFilters.length > 0 && (
              <button
                className="fm-chip"
                onClick={onClear}
                style={{ height: 'auto', minHeight: 0, marginTop: 6, padding: '3px 10px', fontSize: 11, border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary)', color: 'var(--text-normal)', cursor: 'pointer' }}
              >清除全部筛选</button>
            )}
          </Section>

          <Section title="资源池 · 良田（同一份数据）">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 0' }}>
              <Stat label="在池" value={data.poolTotal} onClick={() => onJump?.('pool-total')} />
              <Stat label="待分流" value={data.poolPendingDispatch} onClick={() => onJump?.('pool-pending-dispatch')} />
              <Stat label="已沉淀" value={data.poolCurated} onClick={() => onJump?.('pool-curated')} />
              <Stat label="待沉淀" value={data.poolPendingCurate} onClick={() => onJump?.('pool-pending-curate')} />
              <Stat label="待交易" value={data.poolTrade} onClick={() => onJump?.('pool-trade')} />
            </div>
            <div style={noteStyle}>这些是插件既有计数的交叉视角，互不保证互斥，所以刻意不做占比环；全部取自下方良田列表同一份数据。</div>
          </Section>

          <Section title="异常信号">
            <div style={{ fontSize: 13, fontWeight: 700, color: sig.color, marginBottom: 4 }}>{sig.label}</div>
            <div style={lineStyle}>{data.signal.text}</div>
            <div style={noteStyle}>红 = 无数据 / 水位校准失败；黄 = 有数据却被筛成 0；绿 = 其余。没有拍脑袋的「积压 &gt; N」阈值。</div>
          </Section>
        </div>
      )}
    </div>
  )
}
