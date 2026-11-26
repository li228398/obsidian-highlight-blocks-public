import React from 'react'
import { ViewLeftStatus } from '../../../components/ViewLeftStatus'

interface RefLeftPanelProps {
  refAdvice: any
  viewMode: 'byBlock' | 'byDoc'
  onViewMode: (m: 'byBlock' | 'byDoc') => void
  stats: { totalBlocks: number; totalReferences: number }
  onlyDangling: boolean
  onOnlyDangling: (v: boolean) => void
  docList: any[]
  danglingDocCount: number
  navItems: { id: string; label: string }[]
  selectedNav: string
  navCounts: Record<string, number | null>
  onSelectNav: (id: string) => void
  onSelectBlock: () => void
  onCloseDrawer: () => void
  isMobile?: boolean
}

export function RefLeftPanel({
  refAdvice, viewMode, onViewMode, stats, onlyDangling, onOnlyDangling,
  docList, danglingDocCount, navItems, selectedNav, navCounts, onSelectNav,
  onSelectBlock, onCloseDrawer, isMobile
}: RefLeftPanelProps) {
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      backgroundColor: 'var(--background-secondary)',
      borderRight: !isMobile ? '1px solid var(--background-modifier-border)' : 'none',
      minWidth: isMobile ? '100%' : '240px',
      maxWidth: isMobile ? '100%' : '280px',
      borderRadius: isMobile ? '16px 16px 0 0' : '16px 0 0 16px'
    }}>
      <ViewLeftStatus advice={refAdvice} />
      {/* 视图模式切换：按高亮块 / 按文档 */}
      <div style={{ display: 'flex', gap: '6px', padding: isMobile ? '16px 16px 0' : '12px 12px 0' }}>
        {([['byBlock', '🔖 按高亮块'], ['byDoc', '📄 按文档']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => { onViewMode(key); onSelectBlock() }}
            style={{
              flex: 1, padding: '8px', fontSize: '12px', fontWeight: viewMode === key ? 600 : 400,
              border: 'none', borderRadius: '8px', cursor: 'pointer',
              background: viewMode === key ? 'var(--color-accent)' : 'var(--background-modifier-hover)',
              color: viewMode === key ? 'white' : 'var(--text-normal)'
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {/* 统计卡片 */}
      <div style={{
        padding: isMobile ? '16px' : '14px',
        display: 'flex',
        gap: isMobile ? '12px' : '10px'
      }}>
        <div className="hb-ref-stat-card">
          <div className="hb-overview-stat-value" style={{ color: 'var(--color-accent)', fontSize: '26px' }}>{stats.totalBlocks}</div>
          <div className="hb-flomo-stat-label">总高亮块</div>
        </div>
        <div className="hb-ref-stat-card">
          <div className="hb-overview-stat-value" style={{ color: '#5fa88a', fontSize: '26px' }}>{stats.totalReferences}</div>
          <div className="hb-flomo-stat-label">被引用次数</div>
        </div>
      </div>

      {/* 导航标题 */}
      <div style={{
        padding: isMobile ? '10px 16px' : '8px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        borderBottom: '1px solid var(--background-modifier-border)'
      }}>
        <span style={{
          fontSize: isMobile ? '14px' : '13px',
          fontWeight: 600,
          color: 'var(--text-normal)'
        }}>
          {viewMode === 'byDoc' ? '引用文档' : '筛选条件'}
        </span>
      </div>

      {/* 导航菜单 */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isMobile ? '8px' : '6px' }}>
        {viewMode === 'byDoc' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <button
              onClick={() => { onOnlyDangling(false); if (isMobile) onCloseDrawer() }}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: isMobile ? '14px 16px' : '12px 14px',
                backgroundColor: !onlyDangling ? 'var(--color-accent-dim)' : 'transparent',
                border: 'none', borderRadius: isMobile ? '12px' : '10px', cursor: 'pointer', textAlign: 'left'
              }}
            >
              <span style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-normal)', fontWeight: !onlyDangling ? 600 : 400 }}>📄 全部引用文档</span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>{docList.length}</span>
            </button>
            <button
              onClick={() => { onOnlyDangling(true); if (isMobile) onCloseDrawer() }}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: isMobile ? '14px 16px' : '12px 14px',
                backgroundColor: onlyDangling ? 'var(--color-accent-dim)' : 'transparent',
                border: 'none', borderRadius: isMobile ? '12px' : '10px', cursor: 'pointer', textAlign: 'left'
              }}
            >
              <span style={{ fontSize: isMobile ? '14px' : '13px', color: onlyDangling ? '#d98c8c' : 'var(--text-normal)', fontWeight: onlyDangling ? 600 : 400 }}>⚠ 仅含失效引用</span>
              <span style={{ fontSize: '11px', color: '#d98c8c', fontWeight: 600 }}>{danglingDocCount}</span>
            </button>
          </div>
        ) : navItems.map(item => {
          const isSelected = selectedNav === item.id
          const count = navCounts[item.id]
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectNav(item.id)
                onSelectBlock()
                if (isMobile) onCloseDrawer()
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: isMobile ? '14px 16px' : '12px 14px',
                backgroundColor: isSelected ? 'var(--color-accent-dim)' : 'transparent',
                border: 'none',
                borderRadius: isMobile ? '12px' : '10px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                textAlign: 'left',
                ':hover': {
                  backgroundColor: isSelected ? 'var(--color-accent-dim)' : 'var(--background-modifier-hover)'
                }
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: isSelected ? 'var(--color-accent)' : 'var(--text-muted)',
                  boxShadow: isSelected ? '0 0 6px var(--color-accent)' : 'none'
                }}></div>
                <span style={{
                  fontSize: isMobile ? '14px' : '13px',
                  color: isSelected ? 'var(--text-normal)' : 'var(--text-muted)',
                  fontWeight: isSelected ? 600 : 400
                }}>
                  {item.label}
                </span>
              </div>
              {count !== null && count > 0 && (
                <span style={{
                  fontSize: isMobile ? '12px' : '11px',
                  color: isSelected ? 'var(--color-accent)' : 'var(--text-muted)',
                  fontWeight: 600,
                  minWidth: '28px',
                  textAlign: 'right',
                  backgroundColor: isSelected ? 'rgba(var(--color-accent-rgb), 0.1)' : 'transparent',
                  padding: '2px 8px',
                  borderRadius: '8px'
                }}>
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
