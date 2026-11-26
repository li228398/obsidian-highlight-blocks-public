/**
 * 使用频次 Modal（3.0 批 0 · 2026-11-16）
 *
 * 按跨插件约定：不新增设置分区，改为一条命令打开。
 * 只展示入口 id + 次数 + 最近时间，不展示任何笔记内容。
 * allKeys 由调用方从 VIEW_CATALOG / COMMAND_CATALOG 传入，避免与 registerCommands 循环依赖。
 */
import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { App, Modal } from 'obsidian'
import {
  loadUsageLog, rankUsage, unusedEntries,
  type UsageLog, type UsageRank,
} from '../services/usageLogService'

function prettyDate(iso: string): string {
  const d = Date.parse(iso)
  if (!Number.isFinite(d)) return '—'
  const dt = new Date(d)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

function fmtKey(key: string): string {
  if (key.startsWith('view:')) return `视图 · ${key.slice(5)}`
  if (key.startsWith('cmd:')) return `命令 · ${key.slice(4)}`
  return key
}

function UsageLogInner({ plugin, allKeys }: { plugin: any; allKeys: string[] }) {
  const [log, setLog] = React.useState<UsageLog | null>(null)
  const [showUnused, setShowUnused] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    void loadUsageLog(plugin).then((v) => { if (alive) setLog(v) })
    return () => { alive = false }
  }, [plugin])

  const ranks: UsageRank[] = React.useMemo(() => (log ? rankUsage(log) : []), [log])
  const unused: string[] = React.useMemo(
    () => (log ? unusedEntries(log, allKeys) : []),
    [log, allKeys],
  )

  const box: React.CSSProperties = {
    padding: '8px 12px 16px', maxHeight: '70vh', overflowY: 'auto',
  }
  const h: React.CSSProperties = {
    margin: '14px 0 6px', fontSize: '12px', color: 'var(--text-muted)',
    fontWeight: 600, letterSpacing: '.03em',
  }
  const row: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '8px',
    padding: '5px 8px', borderRadius: '6px', borderBottom: '1px solid var(--background-modifier-border)',
    fontSize: '13px',
  }
  const name: React.CSSProperties = { flex: 1, minWidth: 0, overflowWrap: 'anywhere' }
  const num: React.CSSProperties = { color: 'var(--text-accent)', fontVariantNumeric: 'tabular-nums' }
  const time: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '11px', whiteSpace: 'nowrap' }
  const btn: React.CSSProperties = {
    padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--background-modifier-border)',
    background: 'var(--interactive-normal)', color: 'var(--text-normal)', cursor: 'pointer',
  }

  return (
    <div style={box}>
      <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
        近 4 周 · 只记入口 id 与时间戳，不采集任何笔记内容
      </div>

      <div style={h}>最常点的 10 个入口</div>
      {ranks.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '8px' }}>还没有记录。点几次视图和命令后再来看。</div>
      ) : (
        ranks.map((r, i) => (
          <div style={row} key={r.key}>
            <span style={{ ...time, width: '18px' }}>{i + 1}</span>
            <span style={name}>{fmtKey(r.key)}</span>
            <span style={num}>{r.count} 次</span>
            <span style={time}>{prettyDate(r.lastAt)}</span>
          </div>
        ))
      )}

      <div style={{ marginTop: '14px' }}>
        <button style={btn} onClick={() => setShowUnused((v) => !v)}>
          {showUnused ? '收起' : '展开'}从未点过的入口（{unused.length}）
        </button>
      </div>
      {showUnused && (
        <div style={{ marginTop: '8px' }}>
          {unused.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '8px' }}>全部入口都点过了。</div>
          ) : (
            unused.map((k) => (
              <div style={row} key={k}>
                <span style={name}>{fmtKey(k)}</span>
                <span style={time}>从未</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export class UsageLogModal extends Modal {
  private root: ReactDOM.Root | null = null
  private plugin: any
  private allKeys: string[]

  constructor(app: App, plugin: any, allKeys: string[]) {
    super(app)
    this.plugin = plugin
    this.allKeys = allKeys
  }

  onOpen(): void {
    this.titleEl.setText('使用频次（近 4 周）')
    this.root = ReactDOM.createRoot(this.contentEl)
    this.root.render(
      React.createElement(UsageLogInner, { plugin: this.plugin, allKeys: this.allKeys }),
    )
  }

  onClose(): void {
    this.root?.unmount()
    this.root = null
    this.contentEl.empty()
  }
}
