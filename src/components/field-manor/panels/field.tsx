import React from 'react'
import { HighlightBlock } from '../../types'
import { elapsedDays } from '../model'
import { SectionBody, PanelHeader, btn } from '../panelsShared'
// 收件箱元素是 { b, why } 包装（computeInbox 的产物），不是裸 block
import type { InboxItem } from '../../../services/fieldManorService'

/**
 * 田间渠道条（HB-19）：筛选 tab 原来一点「大河」味都没有，进去全是通用筛选控件。
 * 这条只做定位，不重复任何数字：说明「你现在站在闸门这一站」，前后各是哪一站，
 * 并且和导航里的总览 / 良田 / 工坊对得上。
 */
const FLOW_STOPS = [
  { key: 'river', icon: '🌊', label: '河', hint: '全库的高亮块都从河里来' },
  { key: 'gate', icon: '🚪', label: '闸', hint: '你现在在这儿：把新卡分成「留下」和「放走」' },
  { key: 'pasture', icon: '🌾', label: '良田', hint: '过了闸留下的卡进良田等复筛' },
  { key: 'workshop', icon: '🛠', label: '工坊', hint: '从良田挑几块拼成一篇' },
] as const

function FlowStrip() {
  return (
    <div
      className="fm-insight"
      style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6,
        padding: '7px 10px', marginBottom: 8, borderRadius: 10,
        border: '1px solid var(--background-modifier-border)',
        background: 'var(--background-secondary)',
      }}
    >
      <span style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 2 }}>水流到这儿：</span>
      {FLOW_STOPS.map((s, i) => (
        <React.Fragment key={s.key}>
          <span
            title={s.hint}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '2px 8px', borderRadius: 999, fontSize: 11, whiteSpace: 'nowrap',
              border: s.key === 'gate' ? '1px solid var(--interactive-accent)' : '1px solid transparent',
              background: s.key === 'gate' ? 'var(--background-modifier-hover)' : 'transparent',
              color: s.key === 'gate' ? 'var(--text-normal)' : 'var(--text-muted)',
              fontWeight: s.key === 'gate' ? 700 : 500,
            }}
          >
            <span aria-hidden>{s.icon}</span>{s.label}
            {s.key === 'gate' && <span style={{ fontSize: 10, opacity: 0.8 }}>· 你在这儿</span>}
          </span>
          {i < FLOW_STOPS.length - 1 && <span aria-hidden style={{ fontSize: 11, color: 'var(--text-muted)' }}>→</span>}
        </React.Fragment>
      ))}
    </div>
  )
}

export function FieldPanel(props: {
  showFieldPick: boolean
  setShowFieldPick: (v: boolean) => void
  busy: boolean
  ripeMarks: { id: string; at: number }[]
  inbox: InboxItem[]
  ripeCount: number
  fieldPickedInInbox: number
  fieldFilter: string
  setFieldFilter: (k: any) => void
  smartBatch: boolean
  setSmartBatch: (v: boolean) => void
  kbMode: boolean
  setKbMode: (v: boolean) => void
  fieldSort: string
  setFieldSort: (v: any) => void
  fieldCandidates: HighlightBlock[]
  fieldPicked: string[]
  pickToField: (id: string) => void
  enterPasture: (id: string) => void
  filteredInbox: InboxItem[]
  fieldLayout: 'full' | 'collapsible'
  fieldWin: number
  setFieldWin: (n: number) => void
  fieldCollapsed: boolean
  setFieldCollapsed: (b: boolean) => void
  inboxGroups: { theme: string; items: InboxItem[] }[]
  collapsedBatches: Set<string>
  setCollapsedBatches: (fn: (s: Set<string>) => Set<string>) => void
  autoDaysInput: string
  setAutoDaysInput: (v: string) => void
  defaultRipenDays: number
  saveAutoDays: () => void
  capture: string
  setCapture: (v: string) => void
  doCapture: () => void
  autoRoute: boolean
  setAutoRoute: (v: boolean) => void
  routeTheme: string
  pd: any
  blocks: HighlightBlock[]
  nowTick: number
  flatInbox: InboxItem[]
  moveRipeToPasture: () => void
  setBatch: (b: { open: boolean; mode: 'field' | 'pasture' | 'market' }) => void
  ripeGroup: (ids: string[]) => void
  elapsedDays: (at: number, now: number) => string
  renderFocusCard: (item: any, i: number) => React.ReactNode
  // 泛型：收件箱元素是 InboxItem、牧场元素是 HighlightBlock，排序工具两边共用
  sortCmp: <T>(arr: T[], k: string) => T[]
}) {
  const {
    showFieldPick, setShowFieldPick, busy, ripeMarks, inbox, ripeCount, fieldPickedInInbox,
    fieldFilter, setFieldFilter, smartBatch, setSmartBatch, kbMode, setKbMode, fieldSort, setFieldSort,
    fieldCandidates, fieldPicked, pickToField, enterPasture, filteredInbox, fieldLayout, fieldWin,
    setFieldWin, fieldCollapsed, setFieldCollapsed, inboxGroups, collapsedBatches, setCollapsedBatches,
    autoDaysInput, setAutoDaysInput, defaultRipenDays, saveAutoDays, capture, setCapture, doCapture,
    autoRoute, setAutoRoute, routeTheme, pd, blocks, nowTick, flatInbox, moveRipeToPasture, setBatch,
    ripeGroup, elapsedDays, renderFocusCard, sortCmp,
  } = props
  // 自动入牧场阈值（0 = 用默认）。把「已成熟 N 天」补成「还有 N 天入牧场」——
  // 之前只显示成熟了多久，用户看不出到底要等到什么时候，长时间没动静就像卡住了。
  const effRipenDays = (pd.autoRipenDays && pd.autoRipenDays > 0) ? pd.autoRipenDays : defaultRipenDays
  const remainDays = (at: number, now: number) =>
    Math.max(0, effRipenDays - Math.floor((now - at) / 86400000))
  return (
      <div className="fm-section fm-section--field" id="fm-sec-field">
      <div className="fm-tabpane" data-tab="field">
        <PanelHeader
          badge="🚪"
          title="初筛 · 留下还是放走"
          subtitle="7 天内新进来的都在这儿排队，超过 7 天算积压"
          actions={<>
            <button className="fm-btn" onClick={() => setShowFieldPick(!showFieldPick)}>👆 手挑</button>
            <button className="fm-btn primary" onClick={moveRipeToPasture} disabled={busy || ripeMarks.length === 0}>📋 留下这 {ripeMarks.length} 块</button>
          </>}
          more={[{ title: '📖 批量翻阅', onClick: () => setBatch({ open: true, mode: 'field' }) }]}
        />
        <FlowStrip />
        <div className="fm-insight fm-insight--field"><span className="fm-insight-ico">🌱</span><span className="fm-insight-txt">{inbox.length === 0 ? '收件箱空了' : '收件箱还有 ' + inbox.length + ' 块待处理，其中 ' + ripeMarks.length + ' 块已留下'}{ripeMarks.length > 0 ? ' · 点「留下这 N 块」可批量送去定去向' : ''}</span></div>
        <div className="fm-info" style={{ fontSize: '12px', opacity: 0.7, marginBottom: '8px' }}>
          待处理 {inbox.length} 块（🆕 新建 / 👆 手挑，📋 已留下 {ripeCount}）· 留下后可定时/批量去复筛，或单卡直接去复筛
        </div>
        {ripeMarks.length > 0 && (
          <div className="fm-buffer" style={{ background: 'color-mix(in srgb, var(--text-warning) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--text-warning) 30%, transparent)', borderRadius: '10px', padding: '8px', marginBottom: '8px' }}>
            <div className="fm-subhead" style={{ marginTop: 0 }}>📋 已留下 · 待定去处（{ripeMarks.length}）</div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {ripeMarks.map((rm) => {
                const b = blocks.find((x) => x.id === rm.id)
                // 查不到块也必须显示这条记录：此前 `if (!b) return null` 会让缓冲区「有计数却没内容」，
                // 看起来就像点了成熟后没进等待区。名字按 title → content → id 依次兜底。
                const name = b
                  ? (b.title || (b.content || '').replace(/\s+/g, ' ').trim() || rm.id)
                  : rm.id + '（不在当前库中）'
                return (
                  <div key={rm.id} className="fm-buffer-chip" title={b ? undefined : '该卡不在当前库中，可能已被删除或移出'} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '8px', padding: '4px 6px', maxWidth: '280px' }}>
                    <span style={{ fontSize: '13px', flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                    <span
                      style={{ fontSize: '11px', opacity: 0.65, whiteSpace: 'nowrap', flex: '0 0 auto' }}
                      title={effRipenDays > 0 ? `留下满 ${effRipenDays} 天自动进复筛` : '未开启自动进复筛'}
                    >
                      已留下 {elapsedDays(rm.at, nowTick)}
                      {effRipenDays > 0 && (remainDays(rm.at, nowTick) > 0 ? ` · 还有 ${remainDays(rm.at, nowTick)} 天进复筛` : ' · 即将进复筛')}
                    </span>
                    <button className="fm-btn primary" style={{ ...btn, padding: '2px 6px', fontSize: '11px', flex: '0 0 auto', whiteSpace: 'nowrap' }} onClick={() => { if (b) enterPasture(b.id) }} disabled={busy || !b}>去复筛</button>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '2px 0 8px' }}>
          {([['all', '全部 ' + inbox.length], ['ripe', '📋 已留下 ' + ripeCount], ['raw', '未留下 ' + (inbox.length - ripeCount)], ['picked', '👆 手挑 ' + fieldPickedInInbox]] as [string, string][]).map(([k, label]) => (
            <button key={k} className="fm-chip" style={{ ...btn, background: fieldFilter === k ? 'var(--interactive-accent)' : 'var(--interactive-normal)', color: fieldFilter === k ? 'var(--text-on-accent)' : 'var(--text-normal)' }} onClick={() => setFieldFilter(k as 'all' | 'ripe' | 'raw' | 'picked')}>{label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '2px 0 8px' }}>
          {/* HZ-05（2026-10-28 定案）：原来叫「智能分批」「键盘流」，靠猜才知道干什么 → 改成直白名，
              tooltip 保留细节说明（手机上悬停不到，所以名字本身要能读懂）。 */}
          <button
            className="fm-chip"
            title="把收件箱按主题分组展示，每组可一键「整组留下」"
            aria-pressed={smartBatch}
            style={{ ...btn, background: smartBatch ? 'var(--interactive-accent)' : 'var(--interactive-normal)', color: smartBatch ? 'var(--text-on-accent)' : 'var(--text-normal)' }}
            onClick={() => setSmartBatch(!smartBatch)}
          >🗂 按主题分组</button>
          <button
            className="fm-chip fm-kbdonly"
            title="开启后用键盘操作卡片：↑/↓ 或 j/k 移动 · Enter/r 留下 · e 编辑 · a 去复筛 · x 放走（手机没有键盘，这里隐藏）"
            aria-pressed={kbMode}
            style={{ ...btn, background: kbMode ? 'var(--interactive-accent)' : 'var(--interactive-normal)', color: kbMode ? 'var(--text-on-accent)' : 'var(--text-normal)' }}
            onClick={() => setKbMode(!kbMode)}
          >⌨ 键盘操作</button>
          {kbMode && <span style={{ fontSize: '11px', opacity: 0.7, alignSelf: 'center' }}>↑/↓ · j/k 移动 · Enter/r 留下 · e 编辑 · a 去复筛 · x 放走</span>}
        </div>
        <div className="fm-sortbar">
          <span style={{ fontSize: '11px', opacity: 0.6 }}>排序</span>
          <select className="fm-select" value={fieldSort} onChange={(e) => setFieldSort(e.target.value as any)}>
            <option value="created">最新采集</option>
            <option value="rating">用户评分</option>
            <option value="len">内容长度</option>
            <option value="updated">最近更新</option>
          </select>
        </div>
        {showFieldPick && (
          <div className="fm-selgrid" style={{ maxHeight: '320px', overflowY: 'auto', marginBottom: '8px' }}>
            {fieldCandidates.map((b) => {
              const on = fieldPicked.includes(b.id)
              return (
                <div key={b.id} className={'fm-selcard' + (on ? ' on' : '')} onClick={() => pickToField(b.id)} title="加入/移出收件箱">
                  <div className="fm-selcard-title">{b.title || '(无标题)'}</div>
                  <div className="fm-selcard-body">{b.content || '(无正文)'}</div>
                </div>
              )
            })}
          </div>
        )}
        {filteredInbox.length === 0 && <div className="fm-empty" style={{ fontSize: '12px', opacity: 0.6 }}>{inbox.length === 0 ? '这里空了。去收件箱看看有没有新东西' : '该筛选下没有块'}</div>}
        <SectionBody mode={fieldLayout} itemsLen={filteredInbox.length} win={fieldWin} setWin={setFieldWin} collapsed={fieldCollapsed} setCollapsed={setFieldCollapsed}>
          {!smartBatch ? (
            <div className="fm-masonry">
              {sortCmp([...filteredInbox], fieldSort).map((item, i) => renderFocusCard(item, i))}
            </div>
          ) : (
            inboxGroups.map((g) => (
              <div key={g.theme} style={{ marginBottom: 10 }}>
                <div className="fm-subhead" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 0 }}>
                  <button className="fm-btn ghost" style={{ ...btn, padding: '2px 6px', fontSize: 11 }} onClick={() => setCollapsedBatches((s) => { const n = new Set(s); if (n.has(g.theme)) n.delete(g.theme); else n.add(g.theme); return n })}>{collapsedBatches.has(g.theme) ? '▸' : '▾'}</button>
                  <span>🗂 {g.theme}</span>
                  <span className="fm-count">{g.items.length}</span>
                  <button className="fm-btn primary" style={{ ...btn, padding: '2px 6px', fontSize: 11, marginLeft: 'auto' }} onClick={() => ripeGroup(g.items.map((x) => x.b.id))} disabled={busy}>整组留下</button>
                </div>
                {!collapsedBatches.has(g.theme) && (
                  <div className="fm-masonry" style={{ marginTop: 6 }}>
                    {g.items.map((item, i) => renderFocusCard(item, flatInbox.indexOf(item)))}
                  </div>
                )}
              </div>
            ))
          )}
        </SectionBody>
        <div className="fm-moodline" style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span>⏱ 自动进复筛：留下满</span>
          <input className="fm-input" value={autoDaysInput} onChange={(e) => setAutoDaysInput(e.target.value)} placeholder={String(defaultRipenDays)} style={{ minHeight: 'unset', height: '26px', width: '52px', flex: '0 0 auto', textAlign: 'center' }} />
          <span>天自动进复筛（留空 = 默认 {defaultRipenDays} 天，当前：{(pd.autoRipenDays && pd.autoRipenDays > 0) ? pd.autoRipenDays + ' 天（自定义）' : defaultRipenDays + ' 天（默认）'}）</span>
          <button className="fm-btn" onClick={saveAutoDays} disabled={busy}>保存</button>
        </div>
        <div className="fm-subhead" style={{ marginTop: '14px' }}>⚡ 快速采集</div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <textarea
            className="fm-input"
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
            onKeyDown={(e) => {
              // Enter 提交；Shift+Enter 换行；输入法组合中(isComposing)不拦截，避免上屏即提交
              if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as any).isComposing) {
                e.preventDefault()
                doCapture()
              }
            }}
            placeholder="随手记一条灵感 / 临时卡片…（Enter 采集，Shift+Enter 换行）"
            style={{ flex: 1, minHeight: '48px', resize: 'vertical', background: 'var(--background-primary)', color: 'var(--text-normal)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)' }}
          />
          <button className="fm-btn primary" style={{ alignSelf: 'flex-end' }} onClick={doCapture} disabled={busy}>采集</button>
        </div>
        <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--text-muted)' }}>
          <span>🧭 语义路由：{routeTheme ? '#' + routeTheme : '（输入 #主题 或匹配已有主题自动归类）'}</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
            <input type="checkbox" checked={autoRoute} onChange={(e) => setAutoRoute(e.target.checked)} /> 采集时自动带上方向
          </label>
        </div>
      </div>

      </div>
  )
}
