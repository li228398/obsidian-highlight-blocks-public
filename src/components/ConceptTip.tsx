import React, { useState } from 'react'
import { MetaphorItem } from './MetaphorDict'

interface Props {
  item: MetaphorItem
  style?: React.CSSProperties
}

export const ConceptTip: React.FC<Props> = ({ item, style }) => {
  const [isVisible, setIsVisible] = useState(false)

  return (
    <span style={{ position: 'relative', display: 'inline-block', cursor: 'help', ...style }}>
      <span 
        onClick={() => setIsVisible(!isVisible)}
        onMouseEnter={() => setIsVisible(true)}
        onMouseLeave={() => setIsVisible(false)}
        style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '4px', opacity: 0.7, transition: 'opacity 0.2s' }}
      >
        ℹ️
      </span>
      {isVisible && (
        <div 
          style={{
            position: 'absolute',
            bottom: '100%',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)',
            borderRadius: '8px',
            padding: '12px 16px',
            maxWidth: '280px',
            zIndex: 1000,
            boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
            marginBottom: '8px',
          }}
          onClick={e => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <span style={{ fontSize: '16px' }}>💡</span>
            <strong style={{ fontSize: '13px', fontWeight: '600' }}>{item.displayName}</strong>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>= {item.realMeaning}</span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
            {item.explanation}
          </div>
          <div 
            style={{
              position: 'absolute',
              top: '100%',
              left: '50%',
              transform: 'translateX(-50%)',
              borderLeft: '6px solid transparent',
              borderRight: '6px solid transparent',
              borderTop: '6px solid var(--background-modifier-border)',
            }}
          />
        </div>
      )}
    </span>
  )
}

interface MetaphorModalProps {
  items: MetaphorItem[]
  title: string
  description: string
  onClose: () => void
}

export const MetaphorModal: React.FC<MetaphorModalProps> = ({ items, title, description, onClose }) => {
  return (
    <div 
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
      onClick={onClose}
    >
      <div 
        style={{ 
          background: 'var(--background-secondary)', 
          borderRadius: '16px', 
          padding: '24px', 
          maxWidth: '500px', 
          width: '90%',
          maxHeight: '80vh',
          overflowY: 'auto'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>{title}</h2>
          <button 
            onClick={onClose} 
            style={{ fontSize: '20px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            ✖
          </button>
        </div>
        <div style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '20px', lineHeight: '1.5' }}>
          {description}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {items.map(item => (
            <div 
              key={item.key} 
              style={{ 
                padding: '12px', 
                background: 'var(--background-primary)', 
                borderRadius: '10px',
                border: '1px solid var(--background-modifier-border)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                <span style={{ fontSize: '14px', fontWeight: '600' }}>{item.displayName}</span>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>→ {item.realMeaning}</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                {item.explanation}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
