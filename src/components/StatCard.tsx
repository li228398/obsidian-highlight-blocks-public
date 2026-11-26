import React, { useState } from 'react'

interface Props {
  icon?: string
  label: string
  value: string | number
  subtext?: string
  color?: string
  trend?: 'up' | 'down'
  variant?: 'default' | 'compact' | 'large'
  onClick?: () => void
  children?: React.ReactNode
}

export const StatCard: React.FC<Props> = React.memo(function StatCard({ icon, label, value, subtext, color, trend, variant = 'default', onClick, children }) {
  const isLarge = variant === 'large'
  const pad = isLarge ? '18px 10px' : '10px 6px'
  const [isPressed, setIsPressed] = useState(false)

  return (
    <div 
      className="hb-stat-card" 
      style={{ 
        padding: pad, 
        cursor: onClick ? 'pointer' : undefined,
        transition: 'transform 0.15s ease, box-shadow 0.15s ease',
        transform: isPressed ? 'scale(0.96)' : 'scale(1)',
        boxShadow: isPressed ? '0 2px 8px rgba(0,0,0,0.1)' : 'none'
      }}
      onClick={onClick}
      onMouseDown={() => onClick && setIsPressed(true)}
      onMouseUp={() => setIsPressed(false)}
      onMouseLeave={() => setIsPressed(false)}
      onTouchStart={() => onClick && setIsPressed(true)}
      onTouchEnd={() => setIsPressed(false)}
    >
      {children || (
        <>
          {icon && <div style={{ fontSize: isLarge ? 24 : 15, transition: 'transform 0.2s ease', transform: isPressed ? 'scale(1.1)' : 'scale(1)' }}>{icon}</div>}
          <div className="hb-stat-value" style={{
            fontSize: isLarge ? 28 : 15,
            fontWeight: 700,
            lineHeight: isLarge ? 1.1 : 1.2,
            marginTop: icon ? 3 : 0,
            color: color || 'var(--color-accent)',
            transition: 'transform 0.2s ease',
            transform: isPressed ? 'scale(1.05)' : 'scale(1)'
          }}>{value}</div>
          <div className="hb-stat-label" style={{ fontSize: isLarge ? 12 : 11 }}>{label}</div>
          {subtext && <div style={{ fontSize: 11, color: trend === 'up' ? '#10b981' : trend === 'down' ? '#ef4444' : 'var(--text-muted)', marginTop: 2 }}>{subtext}</div>}
        </>
      )}
    </div>
  )
})
