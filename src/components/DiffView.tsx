import { App, TFile } from 'obsidian'
import React, { useMemo } from 'react'
import { DuplicateMember, flatDiff, DiffSeg } from '../utils/flatDiff'
import { HighlightBlock } from '../types'

const label: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }

// 渲染某一侧的差异分段（equal=绿/相同，del|ins=红/差异）
function renderSegs(content: string, segs: DiffSeg[]): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let pos = 0
  segs.forEach((s, i) => {
    if (s.start > pos) out.push(<span key={`t${i}`}>{content.slice(pos, s.start)}</span>)
    const cls = s.type === 'equal' ? 'hb-dup-equal' : s.type === 'del' ? 'hb-dup-del' : 'hb-dup-ins'
    out.push(<span key={`s${i}`} className={cls}>{content.slice(s.start, s.end)}</span>)
    pos = s.end
  })
  if (pos < content.length) out.push(<span key="tail">{content.slice(pos)}</span>)
  return out
}

/** 取高亮块锚点 ^hl-<id> 的真实行号；查不到（如文件尚未索引）则回退扫描快照 lineNumber */
export function anchorLineOf(app: App, m: DuplicateMember): number {
  const f = app.vault.getAbstractFileByPath(m.filePath)
  if (f instanceof TFile) {
    const blockId = m.id.startsWith('^') ? m.id.slice(1) : m.id
    const bc = app.metadataCache.getFileCache(f)?.blocks?.[blockId]
    if (bc) return bc.position.start.line
  }
  return m.lineNumber
}

// HighlightBlock → DuplicateMember（供 clusterDuplicates / flatDiff 复用）
export function toMember(b: HighlightBlock): DuplicateMember {
  return {
    id: b.id,
    content: b.content || '',
    filePath: b.filePath,
    fileName: b.filePath.split('/').pop() || b.filePath,
    lineNumber: b.lineNumber || 0,
    title: b.title || ''
  }
}

// 两块内容字符级 diff 对比视图（设置页 / 引用视图 / 孪生居民共用，减少重复开发）
export function DuplicateDiffView({
  base,
  other,
  ignoreWhitespace,
  index,
  similarityOverride
}: {
  base: DuplicateMember
  other: DuplicateMember
  ignoreWhitespace: boolean
  index: number
  /** 外部权威相似度（如孪生算法 Jaccard），传入则作为标题百分比，着色仍由 flatDiff 字符级驱动 */
  similarityOverride?: number
}) {
  const result = useMemo(
    () => flatDiff(base.content, other.content, ignoreWhitespace),
    [base.content, other.content, ignoreWhitespace]
  )
  // 标题百分比：优先用外部权威值（如孪生算法），否则用 flatDiff 字符级值
  const displaySim = similarityOverride ?? result.similarity
  return (
    <div style={{ borderTop: '1px solid var(--background-modifier-border)', paddingTop: 8 }}>
      <div style={{ ...label, marginBottom: 4 }}>
        <strong style={{ color: 'var(--text-normal)' }}>{(displaySim * 100).toFixed(0)}%</strong>
        {similarityOverride !== undefined && (
          <span style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: 4 }}>孪生相似度</span>
        )}
        {' · '}
        <span style={{ color: 'rgba(34,197,94,0.95)' }}>绿=相同</span> /{' '}
        <span style={{ color: 'rgba(239,68,68,0.95)' }}>红=差异</span>
      </div>
      <div className="hb-dup-diff">
        <div className="hb-dup-diff-col">
          <div style={{ ...label, marginBottom: 2 }}>基准</div>
          <div className="hb-dup-text" style={{ whiteSpace: 'pre-wrap' }}>
            {renderSegs(base.content, result.aSegs)}
          </div>
        </div>
        <div className="hb-dup-diff-col">
          <div style={{ ...label, marginBottom: 2 }}>对比块</div>
          <div className="hb-dup-text" style={{ whiteSpace: 'pre-wrap' }}>
            {renderSegs(other.content, result.bSegs)}
          </div>
        </div>
      </div>
    </div>
  )
}
