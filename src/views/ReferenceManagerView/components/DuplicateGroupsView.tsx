import React, { useState } from 'react'
import { App } from 'obsidian'
import { DuplicateGroup } from '../../../utils/flatDiff'
import { DuplicateDiffView, anchorLineOf } from '../../../components/DiffView'

// 引用视图「重复块」：按重复组展示，组内可展开字符级 diff 对比，每块可「打开」跳原文档
export function DuplicateGroupsView({ app, groups, onNavigate, isMobile }: {
  app: App
  groups: DuplicateGroup[]
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  isMobile?: boolean
}) {
  const [diffIdx, setDiffIdx] = useState<number | null>(null)
  const [ignoreWs, setIgnoreWs] = useState(true)
  const diffOpenBtn: React.CSSProperties = {
    padding: '3px 8px', fontSize: 12, borderRadius: 6,
    border: '1px solid var(--background-modifier-border)',
    background: 'var(--background-modifier-hover)', color: 'var(--text-normal)', cursor: 'pointer'
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: isMobile ? '80px' : '0' }}>
      {groups.map((g, gi) => {
        const open = diffIdx === gi
        return (
          <div key={g.key} style={{ borderRadius: 8, background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', overflow: 'hidden' }}>
            <div
              onClick={() => setDiffIdx(open ? null : gi)}
              style={{ padding: 10, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{
                    padding: '1px 6px', borderRadius: 4, fontSize: 11,
                    background: g.type === 'exact' ? 'rgba(217,140,140,0.15)' : 'rgba(199,154,58,0.18)',
                    color: g.type === 'exact' ? '#d98c8c' : '#c79a3a',
                  }}>{g.type === 'exact' ? '精确' : '近似'}</span>
                  <span>{g.members.length} 块</span>
                  {g.type === 'similar' && (
                    <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>相似度 {(g.similarity * 100).toFixed(0)}%</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                  {g.preview}
                </div>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{open ? '▲' : '▼'}</span>
            </div>

            {open && (
              <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {g.members.map(m => (
                    <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
                      <span style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        📄 {m.fileName} · 行 {anchorLineOf(app, m) + 1}
                      </span>
                      <button onClick={() => onNavigate(m.filePath, m.lineNumber, m.id)} style={{ ...diffOpenBtn, flexShrink: 0 }}>
                        打开
                      </button>
                    </div>
                  ))}
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={ignoreWs} onChange={e => setIgnoreWs(e.target.checked)} />
                  忽略空白与标点差异
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {g.members.slice(1).map((m, idx) => (
                    <DuplicateDiffView key={m.id} base={g.members[0]} other={m} ignoreWhitespace={ignoreWs} index={idx + 1} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
