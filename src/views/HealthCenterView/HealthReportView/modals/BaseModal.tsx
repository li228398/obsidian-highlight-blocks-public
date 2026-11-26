import React, { useEffect, useRef } from 'react'

interface BaseModalProps {
  children: React.ReactNode
  onClose: () => void
  title?: string
  icon?: string
  maxWidth?: number
  maxHeight?: string
  className?: string
  showCloseButton?: boolean
}

export const BaseModal: React.FC<BaseModalProps> = ({
  children,
  onClose,
  title,
  icon,
  maxWidth = 500,
  maxHeight = '85vh',
  className = '',
  showCloseButton = true
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null)

  // 批次 2：Esc 关闭 + 打开时把焦点交给对话框（键盘用户不必先 Tab 一圈）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    dialogRef.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div
        className="hb-modal-backdrop"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(30, 27, 23, 0.35)',
          backdropFilter: 'blur(4px)',
          WebkitBackdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          zIndex: 1000,
          animation: 'hbModalFadeIn 0.18s ease-out'
        }}
        onClick={onClose}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={title || '小镇弹窗'}
          tabIndex={-1}
          className={`hb-modal-content hb-rococo-modal ${className}`}
          style={{
            maxWidth,
            maxHeight,
            width: '100%',
            background: 'linear-gradient(180deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
            borderRadius: '18px',
            boxShadow: '0 12px 40px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)',
            border: '1px solid var(--background-modifier-border)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            boxSizing: 'border-box',
            minWidth: 0,
            outline: 'none',
            animation: 'hbModalPopIn 0.22s cubic-bezier(0.18, 0.89, 0.32, 1.28)'
          }}
          onClick={e => e.stopPropagation()}
        >
          {title && (
            <div
              className="hb-modal-header"
              style={{
                flexShrink: 0,
                padding: '16px 20px',
                borderBottom: '1px solid var(--background-modifier-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'var(--background-secondary)'
              }}
            >
              <div className="hb-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {icon && <span className="hb-modal-icon" style={{ fontSize: 18 }}>{icon}</span>}
                <span className="hb-modal-title-text" style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-normal)' }}>{title}</span>
              </div>
              {showCloseButton && (
                <button
                  className="hb-modal-close"
                  aria-label="关闭"
                  onClick={onClose}
                  style={{
                    border: '1px solid var(--background-modifier-border)',
                    background: 'var(--background-primary)',
                    borderRadius: '10px',
                    width: 40,
                    height: 40,
                    flexShrink: 0,
                    cursor: 'pointer',
                    fontSize: 14,
                    color: 'var(--text-muted)',
                    transition: 'background 0.15s'
                  }}
                  onMouseOver={e => (e.currentTarget.style.background = 'var(--background-modifier-hover)')}
                  onMouseOut={e => (e.currentTarget.style.background = 'var(--background-primary)')}
                >✕</button>
              )}
            </div>
          )}
          <div className="hb-modal-body" style={{ padding: '20px', overflowY: 'auto' }}>
            {children}
          </div>
        </div>
      </div>
      <style>{`
        @keyframes hbModalFadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes hbModalPopIn {
          from { opacity: 0; transform: translateY(12px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </>
  )
}
