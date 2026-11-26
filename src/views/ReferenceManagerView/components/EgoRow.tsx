import React from 'react'
import { HighlightBlock } from '../../../core/types'

interface EgoRowProps {
  label: string
  color: string
  ids: string[]
  blocks: HighlightBlock[]
  onPick: (b: HighlightBlock) => void
  isMobile?: boolean
}

export function EgoRow({ label, color, ids, blocks, onPick, isMobile }: EgoRowProps) {
  return (
    <div style={{ marginBottom: '10px' }}>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ color, fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '8px', backgroundColor: 'var(--background-secondary)', color: 'var(--text-muted)' }}>{ids.length}</span>
      </div>
      {ids.length === 0 ? (
        <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>无</div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' }}>
          {ids.map((id, idx) => {
            const b = blocks.find(x => x.id === id)
            if (!b) return null
            return (
              <React.Fragment key={id}>
                {idx > 0 && <span style={{ color, fontSize: '12px' }}>─</span>}
                <span
                  onClick={() => onPick(b)}
                  style={{
                    fontSize: '11px',
                    padding: '4px 9px',
                    borderRadius: '14px',
                    cursor: 'pointer',
                    background: `${color}1a`,
                    border: `1px solid ${color}55`,
                    color: 'var(--text-normal)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: isMobile ? '120px' : '160px'
                  }}
                  title={b.title || String(b.content || '').substring(0, 40)}
                >
                  {b.title || String(b.content || '').substring(0, 12) || '无名'}
                </span>
              </React.Fragment>
            )
          })}
        </div>
      )}
    </div>
  )
}
