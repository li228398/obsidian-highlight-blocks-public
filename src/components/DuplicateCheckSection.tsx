import React, { useState, useMemo } from 'react'
import { App } from 'obsidian'
import { CacheManager } from '../cache'
import { clusterDuplicates, flatDiff, DiffSeg, DuplicateGroup, DuplicateMember } from '../utils/flatDiff'
import { DuplicateDiffView, anchorLineOf } from './DiffView'

interface Props {
  app: App
  cacheManager: CacheManager
  openAt: (filePath: string, line: number, id?: string) => void
}

const btn = (variant: 'primary' | 'danger' | 'ghost'): React.CSSProperties => ({
  padding: '9px 14px',
  borderRadius: 8,
  border: 'none',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 600,
  background:
    variant === 'primary' ? 'var(--interactive-accent)'
    : variant === 'danger' ? 'rgba(239,68,68,0.15)'
    : 'var(--background-modifier-hover)',
  color:
    variant === 'primary' ? 'var(--text-on-accent)'
    : variant === 'danger' ? '#ef4444'
    : 'var(--text-normal)',
})
const card: React.CSSProperties = {
  padding: 14,
  borderRadius: 10,
  background: 'var(--background-secondary)',
  border: '1px solid var(--background-modifier-border)',
}
const label: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }
const sectionTitle: React.CSSProperties = { fontSize: 15, fontWeight: 700, color: 'var(--text-normal)', marginBottom: 4 }

export const DuplicateCheckSection: React.FC<Props> = ({ app, cacheManager, openAt }) => {
  const [status, setStatus] = useState<'idle' | 'scanning' | 'result'>('idle')
  const [groups, setGroups] = useState<DuplicateGroup[]>([])
  const [ignoreWs, setIgnoreWs] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  const run = () => {
    setStatus('scanning'); setGroups([]); setExpanded(null)
    // 延迟到下一帧，确保"扫描中"先渲染
    setTimeout(() => {
      try {
        const blocks = cacheManager.getMergedBlocks() as unknown as Parameters<typeof clusterDuplicates>[0]
        const g = clusterDuplicates(blocks, { similarityThreshold: 0.45, enableSimilarity: true })
        setGroups(g)
        setStatus('result')
      } catch (e) {
        console.error('[DuplicateCheck] 检测失败', e)
        setStatus('idle')
      }
    }, 30)
  }

  const exactCount = groups.filter(g => g.type === 'exact').length
  const similarCount = groups.filter(g => g.type === 'similar').length
  const dupBlocks = groups.reduce((s, g) => s + g.members.length, 0)

  return (
    <div style={card}>
      <div style={sectionTitle}>🔁 内容重复检测</div>
      <div style={label}>
        基于「扁平化字符级 Diff（Flat Diff）」原理：去掉换行与空白后做字符级比对，
        因此<strong>内容被拆到不同段落也不影响判定</strong>。可发现精确重复与近似重复的高亮块，并逐对对比差异。
      </div>

      {status === 'idle' && (
        <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
          <button onClick={run} style={{ ...btn('primary'), flex: 1 }}>检测内容重复</button>
          <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, cursor: 'pointer' }}>
            <input type="checkbox" checked={ignoreWs} onChange={e => setIgnoreWs(e.target.checked)} />
            忽略空白
          </label>
        </div>
      )}

      {status === 'scanning' && (
        <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>正在比对全库高亮块…</div>
      )}

      {status === 'result' && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{
            padding: 10, borderRadius: 8,
            background: groups.length === 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.1)',
            color: groups.length === 0 ? '#10b981' : '#ef4444', fontWeight: 600, fontSize: 13,
          }}>
            {groups.length === 0
              ? '✅ 未发现内容重复的高亮块'
              : `⚠️ 发现 ${groups.length} 组重复（精确 ${exactCount} 组 / 近似 ${similarCount} 组），涉及 ${dupBlocks} 个高亮块`}
          </div>

          {groups.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {groups.map(g => (
                <div key={g.key} style={{
                  borderRadius: 8, background: 'var(--background-primary)',
                  border: '1px solid var(--background-modifier-border)',
                }}>
                  <div
                    onClick={() => setExpanded(expanded === g.key ? null : g.key)}
                    style={{ padding: 10, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{
                          padding: '1px 6px', borderRadius: 4, fontSize: 11,
                          background: g.type === 'exact' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.18)',
                          color: g.type === 'exact' ? '#ef4444' : '#f59e0b',
                        }}>{g.type === 'exact' ? '精确' : '近似'}</span>
                        <span>{g.members.length} 块</span>
                        {g.type === 'similar' && (
                          <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>相似度 {(g.similarity * 100).toFixed(0)}%</span>
                        )}
                      </div>
                      <div style={{ ...label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                        {g.preview}
                      </div>
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{expanded === g.key ? '▲' : '▼'}</span>
                  </div>

                  {expanded === g.key && (
                    <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {g.members.map(m => (
                          <div key={m.id} style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12,
                          }}>
                            <span style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              📄 {m.fileName} · 行 {anchorLineOf(app, m) + 1}
                            </span>
                            <button onClick={() => openAt(m.filePath, m.lineNumber, m.id)} style={{ ...btn('ghost'), padding: '3px 8px', fontSize: 12, flexShrink: 0 }}>
                              打开
                            </button>
                          </div>
                        ))}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {g.members.slice(1).map((m, idx) => (
                          <DuplicateDiffView key={m.id} base={g.members[0]} other={m} ignoreWhitespace={ignoreWs} index={idx + 1} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <button onClick={run} style={{ ...btn('ghost'), width: '100%' }}>重新检测</button>
        </div>
      )}
    </div>
  )
}
