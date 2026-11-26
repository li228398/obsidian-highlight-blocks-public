import React from 'react'
import { HighlightBlockCard } from '../../../components/HighlightBlockCard'
import { FileIcon } from '../../../components/Icons'
import { HighlightBlock, BlockReference } from '../../../core/types'
import { DanglingRef } from '../../../services/referenceService'

interface RefDocDetailPanelProps {
  app: any
  isMobile?: boolean
  selectedDoc: string | null
  docRefBlockIds: Record<string, Set<string>>
  blockById: Map<string, HighlightBlock>
  refScan: { dangling: Record<string, DanglingRef[]> }
  blockReferences: Record<string, BlockReference[]>
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  handleCopy: (id: string) => void
  onToggleFavorite?: (id: string) => void
  onEdit?: (b: any) => void
  onRate?: (id: string, rating: number) => void
  tagColors: Record<string, string>
  themes?: { name: string; color: string }[]
  showRelativeTime?: boolean
  searchText: string
}

export function RefDocDetailPanel({
  app, isMobile, selectedDoc, docRefBlockIds, blockById, refScan, blockReferences,
  onNavigate, handleCopy, onToggleFavorite, onEdit, onRate, tagColors, themes,
  showRelativeTime, searchText
}: RefDocDetailPanelProps) {
  const docDetailBlocks: HighlightBlock[] = selectedDoc
    ? Array.from(docRefBlockIds[selectedDoc] || []).map(id => blockById.get(id)).filter((b): b is HighlightBlock => !!b)
    : []
  const docDangling: DanglingRef[] = selectedDoc ? (refScan.dangling[selectedDoc] || []) : []
  if (!selectedDoc) return null
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100%',
      backgroundColor: 'var(--background-secondary)',
      minWidth: isMobile ? '100%' : '320px', maxWidth: isMobile ? '100%' : '500px',
      flex: 1, borderLeft: !isMobile ? '1px solid var(--background-modifier-border)' : 'none',
      borderRadius: isMobile ? '0 0 16px 16px' : '0 16px 16px 0'
    }}>
      {/* 头部 */}
      <div style={{
        padding: isMobile ? '12px 16px' : '10px 14px', display: 'flex', alignItems: 'center', gap: '10px',
        backgroundColor: 'var(--background-primary)', boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
      }}>
        <div style={{ width: '32px', height: '32px', borderRadius: '10px', backgroundColor: '#5fa88a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <FileIcon size={16} style={{ color: 'white' }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: isMobile ? '15px' : '14px', fontWeight: 600, color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {selectedDoc.split('/').pop()}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            引用 {docDetailBlocks.length} 块{docDangling.length > 0 ? ` · ⚠ ${docDangling.length} 失效` : ''}
          </div>
        </div>
      </div>
      {/* 内容 */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isMobile ? '16px' : '14px', paddingBottom: isMobile ? '80px' : '14px' }}>
        {docDangling.map((d, i) => (
          <div key={`dangling-${d.blockId}-${i}`}
            onClick={() => onNavigate(selectedDoc, d.lineNumber, undefined, d.blockId)}
            style={{ border: '1px dashed #d98c8c', borderRadius: '8px', padding: '12px', marginBottom: '12px', background: 'rgba(239,68,68,0.06)', cursor: 'pointer' }}
            title="点击跳转到本文档中该失效引用所在行">
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#d98c8c', marginBottom: '4px' }}>⚠ 失效引用（目标块已删除）</div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{d.link}</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>第 {d.lineNumber + 1} 行 · 缺失块 {d.blockId}</div>
          </div>
        ))}
        {docDetailBlocks.length === 0 && docDangling.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px 0', fontSize: '13px' }}>该文档无有效引用</div>
        )}
        {docDetailBlocks.map(b => {
          const refInB = blockReferences[b.id]?.find(r => r.filePath === selectedDoc)
          return (
            <React.Fragment key={b.id}>
              <div
                onClick={() => onNavigate(b.filePath, b.lineNumber || 0, b.id)}
                title="点击跳转到被引用的源文档"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  fontSize: '12px', color: 'var(--color-accent)',
                  cursor: 'pointer', padding: '4px 8px', marginBottom: '6px',
                  borderRadius: '6px', background: 'var(--background-modifier-hover)'
                }}
              >
                📂 源文档：{String(b.filePath || '').split('/').pop()}
              </div>
              {refInB && (
                <div
                  onClick={() => onNavigate(selectedDoc, refInB.lineNumber, undefined, b.id)}
                  title={`打开 ${(selectedDoc || '').split('/').pop()} 并定位到引用行（打开时实时校正行号，编辑后不再错位）`}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    fontSize: '12px', color: '#5b9bd5',
                    cursor: 'pointer', padding: '4px 8px', marginBottom: '6px',
                    borderRadius: '6px', background: 'var(--background-modifier-hover)'
                  }}
                >
                  📍 打开 {(selectedDoc || '').split('/').pop()} · 定位到引用行 {refInB.lineNumber + 1}
                </div>
              )}
              <HighlightBlockCard
                app={app}
                block={b}
                onCopy={() => handleCopy(b.id)}
                onNavigate={() => onNavigate(b.filePath, b.lineNumber || 0, b.id)}
                onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(b.id) : undefined}
                onEdit={onEdit ? () => onEdit(b) : undefined}
                onRate={onRate ? (r) => onRate(b.id, r) : undefined}
                onSelect={() => onNavigate(b.filePath, b.lineNumber || 0, b.id)}
                tagColors={tagColors}
                themes={themes}
                isMobile={isMobile}
                showRelativeTime={showRelativeTime}
                highlightSearchTerm={searchText}
              />
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}
