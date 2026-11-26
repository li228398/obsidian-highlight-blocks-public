import React from 'react'

/**
 * 流转链路（HB-21，2026-11-12）。
 *
 * 用户愿景是「总览页像工厂那样可视化整体流转和工作效率」。
 * 但本页已经有 OverviewPanel（六格水位 + 三条通过率 + 52 周流量日历 + 点格下钻）、
 * 统计格、滞留项、心情面板，再叠一整套「工厂看板」只会变成第三套数字，
 * 还跟 OverviewPanel 定下的「不做红绿监工灯」冲突。
 *
 * 所以这里只补真正缺的一环：把**已经存在的**七态与三条通过率串成一条链。
 * 四站数字全部来自同一份 waterLevel.counts，四站 + 放走 = uniqueTotal，
 * 不需要新口径、不需要新指标字典，也不可能与列表对不上账。
 */

type FlowState = 'new' | 'backlog' | 'parked' | 'gate2' | 'kept' | 'used' | 'released'

export interface FlowRate {
  key: string
  label: string
  fraction: string
  percent: string
  scope: 'week' | 'stock'
  hint: string
  hold?: string
}

export interface FlowStage {
  key: string
  label: string
  icon: string
  count: number
  /** 点击该站下钻到哪个七态（复用 OverviewPanel 的 jumpToState） */
  jump: string
  note: string
}

export interface FlowChainData {
  stages: FlowStage[]
  rates: FlowRate[]
  released: number
  /** 四站 + 放走，用来和 uniqueTotal 对账 */
  counted: number
  uniqueTotal: number
  waterOk: boolean
  issues: string[]
  /** 近 7 天日进料之和（复用既有 daily7） */
  intake7: number
}

const STAGE_DEFS: Array<Omit<FlowStage, 'count'> & { states: FlowState[] }> = [
  {
    key: 'intake', label: '采集', icon: '📥', jump: 'new', states: ['new', 'backlog', 'parked'],
    note: '还没过闸：新卡 / 积压 / 暂存',
  },
  {
    key: 'gate2', label: '待复筛', icon: '🔍', jump: 'gate2', states: ['gate2'],
    note: '过了初筛，等二次筛选',
  },
  {
    key: 'kept', label: '良田', icon: '🌾', jump: 'kept', states: ['kept'],
    note: '已留下，可进工坊或挂引用',
  },
  {
    key: 'used', label: '产出', icon: '🧪', jump: 'used', states: ['used'],
    note: '已被引用成文',
  },
]

/** 纯函数：只做求和与透传，不推断任何新指标。 */
export function buildFlowChain(i: {
  counts: Record<FlowState, number>
  uniqueTotal: number
  waterOk: boolean
  issues: string[]
  intake7: number
  rates: FlowRate[]
}): FlowChainData {
  const c = i.counts || ({} as Record<FlowState, number>)
  const stages: FlowStage[] = STAGE_DEFS.map((d) => ({
    key: d.key,
    label: d.label,
    icon: d.icon,
    jump: d.jump,
    note: d.note,
    count: d.states.reduce((s, k) => s + (Number(c[k]) || 0), 0),
  }))
  const released = Number(c.released) || 0
  const counted = stages.reduce((s, st) => s + st.count, 0) + released
  return {
    stages,
    rates: i.rates || [],
    released,
    counted,
    uniqueTotal: i.uniqueTotal || 0,
    waterOk: i.waterOk,
    issues: i.issues || [],
    intake7: i.intake7 || 0,
  }
}

const muted: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' }

export function FlowChain({
  data,
  open,
  onToggle,
  onJump,
}: {
  data: FlowChainData
  open: boolean
  onToggle: () => void
  onJump: (state: string) => void
}) {
  const balanced = data.waterOk && data.counted === data.uniqueTotal
  // 收起态也必须给完整结论，不能只剩标题。
  const summary = data.stages.map((s) => `${s.label} ${s.count}`).join(' → ')
    + ` · 放走 ${data.released} · 近 7 天进料 ${data.intake7} · ${balanced ? '✓ 对账平' : '⚠ 待校准'}`

  return (
    <div style={{ margin: '10px 0', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary-alt)' }}>
      <button
        onClick={onToggle}
        aria-expanded={open}
        title="展开 / 收起流转链路"
        style={{ width: '100%', height: 'auto', minHeight: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: 0, border: 'none', background: 'transparent', color: 'var(--text-normal)', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, textAlign: 'left', cursor: 'pointer' }}
      >
        <span>🔄 流转链路 · 四站数字取自水位七态</span>
        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 500, ...muted }}>{summary}</span>
        <span>{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: 6, marginTop: 10 }}>
            {data.stages.map((st, idx) => (
              <React.Fragment key={st.key}>
                <button
                  onClick={() => onJump(st.jump)}
                  title={`${st.note} · 点这里跳到对应页并预筛`}
                  style={{ flex: '1 1 128px', minWidth: 0, height: 'auto', minHeight: 0, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', color: 'var(--text-normal)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                >
                  <div style={{ fontSize: 10, ...muted, whiteSpace: 'nowrap' }}>{st.icon} {st.label}</div>
                  <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.3 }}>{st.count}</div>
                </button>
                {idx < data.stages.length - 1 && (
                  <RateArrow rate={data.rates[idx]} />
                )}
              </React.Fragment>
            ))}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 10, ...muted }}>
            <span>七态求和 <b style={{ color: 'var(--text-normal)' }}>{data.counted}</b> / 活跃 <b style={{ color: 'var(--text-normal)' }}>{data.uniqueTotal}</b> {balanced ? '✓ 对得上' : '⚠ 对不上'}</span>
            <span>近 7 天进料 <b style={{ color: 'var(--text-normal)' }}>{data.intake7}</b></span>
            <button
              onClick={() => onJump('released')}
              title="点这里去旧料看放走的块"
              style={{ height: 'auto', minHeight: 0, padding: 0, border: 'none', background: 'transparent', color: 'var(--text-muted)', fontFamily: 'inherit', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
            >放走 {data.released}</button>
          </div>

          {!balanced && (
            <div style={{ marginTop: 6, fontSize: 11, lineHeight: 1.6, color: 'var(--text-error)' }}>
              水位校验未平：{data.issues.length ? data.issues.join(' / ') : `求和 ${data.counted} ≠ 活跃 ${data.uniqueTotal}`}
            </div>
          )}
          <div style={{ marginTop: 6, fontSize: 10, lineHeight: 1.5, ...muted }}>
            箭头上的通过率直接取自本页既有的三条通过率：周口径与存量比已分别标出，不混着说。点任意一站复用既有的状态跳转。
          </div>
        </>
      )}
    </div>
  )
}

function RateArrow({ rate }: { rate?: FlowRate }) {
  if (!rate) return <span style={{ alignSelf: 'center', fontSize: 11, color: 'var(--text-muted)' }}>→</span>
  const scope = rate.scope === 'week' ? '本周' : '存量'
  return (
    <span
      title={rate.hint}
      style={{ flex: '0 1 auto', alignSelf: 'center', display: 'inline-flex', flexDirection: 'column', alignItems: 'center', minWidth: 58, padding: '2px 4px', fontSize: 10, lineHeight: 1.35, color: 'var(--text-muted)' }}
    >
      <span style={{ whiteSpace: 'nowrap' }}>{rate.label} {rate.fraction}</span>
      <span style={{ whiteSpace: 'nowrap' }}>{rate.hold ? rate.hold : `${rate.percent} · ${scope}`}</span>
      <span aria-hidden>→</span>
    </span>
  )
}
