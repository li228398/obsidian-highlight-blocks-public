import React, { useState } from 'react'
import { hcSave } from '../fileRefs'
import { ConfirmDialogProps } from '../types'
import { MACARON_COLORS } from '../utils/macaron'

export const ConfirmDialog: React.FC<ConfirmDialogProps & { colors: typeof MACARON_COLORS; dc: (lightHex: string) => string }> = ({
  title, message, affectedCount, examples, onConfirm, onCancel, plugin, showDontAskAgain = false, colors, dc
}) => {
  const [dontAskAgain, setDontAskAgain] = useState(false)

  return (
    <div className="hb-modal-backdrop" onClick={onCancel}>
      <div
        style={{
          background: colors.cardBackground,
          borderRadius: '20px',
          padding: '24px',
          width: '90%',
          maxWidth: '480px',
          boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
          animation: 'scaleIn 0.2s ease',
          border: '1px solid var(--background-modifier-border)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
          <div style={{ fontSize: '28px', color: dc('#E57373') }}>⚠️</div>
          <h3 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0 }}>{title}</h3>
        </div>

        <p style={{ fontSize: '14px', color: colors.textMuted, marginBottom: '16px' }}>
          {message}
        </p>

        <div style={{
          background: dc('#FFF3E0'),
          borderRadius: '12px',
          padding: '12px',
          marginBottom: '16px'
        }}>
          <div style={{ fontSize: '13px', fontWeight: 'bold', color: dc('#E65100'), marginBottom: '8px' }}>
            此操作将影响 {affectedCount} 位居民
          </div>
          <div style={{ fontSize: '12px', color: colors.textMuted }}>
            涉及居民示例：
            <div style={{ marginTop: '4px' }}>
              {examples.slice(0, 3).map((name, index) => (
                <div key={index} style={{ marginLeft: '8px' }}>• {name}</div>
              ))}
              {examples.length > 3 && <div style={{ marginLeft: '8px' }}>• ...（还有 {examples.length - 3} 位）</div>}
            </div>
          </div>
        </div>

        {showDontAskAgain && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <input
              type="checkbox"
              checked={dontAskAgain}
              onChange={(e) => setDontAskAgain(e.target.checked)}
              style={{ cursor: 'pointer' }}
            />
            <label style={{ fontSize: '12px', color: colors.textMuted, cursor: 'pointer' }}>
              以后不再询问
            </label>
          </div>
        )}

        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
          <button
            onClick={onCancel}
            style={{
              padding: '8px 16px',
              fontSize: '13px',
              background: 'var(--hb-paper-bg, #f5efe8)',
              border: '1px solid var(--background-modifier-border)',
              borderRadius: '8px',
              color: 'var(--text-normal)',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            取消
          </button>
          <button
            onClick={() => {
              if (showDontAskAgain && dontAskAgain) {
                hcSave(plugin, 'skipConfirm', true)
              }
              onConfirm()
            }}
            style={{
              padding: '8px 16px',
              fontSize: '13px',
              background: '#E57373',
              border: 'none',
              borderRadius: '8px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            确认操作
          </button>
        </div>
      </div>
    </div>
  )
}
