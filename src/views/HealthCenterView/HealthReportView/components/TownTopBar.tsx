import React from 'react'
import type { TownPage } from '../types'

export interface TownJumpItem {
  id: string
  label: string
}

/** 2026-11-09 S2：视图拆成五页，顶栏 chip 就是页面切换器。
 *  原来 11 个区块锚点收进 ☰ 下拉，避免和五页 chip 抢同一行。
 *  desc 给「非广场页」的页头用 —— 切换后要立刻看出自己在哪一页。 */
export const TOWN_PAGES: Array<{ id: TownPage; label: string; icon: string; desc: string }> = [
  { id: 'plaza', icon: '🏠', label: '小镇广场', desc: '今天的天气、动态和工作台' },
  { id: 'help', icon: '🤝', label: '需要帮助', desc: '谁需要照顾，以及小镇的健康告警' },
  { id: 'community', icon: '🏘', label: '社区', desc: '每个社区的样子与邻里关系' },
  { id: 'academy', icon: '🎓', label: '学院', desc: '居民的兴趣方向与学习路径' },
  { id: 'archive', icon: '📊', label: '档案', desc: '总览、足迹、优秀榜、镇志与各项数据' },
]

const townJumpItems: TownJumpItem[] = [
  { id: '__top', label: '回到顶部' },
  { id: 'tr-section-activity', label: '动态' },
  { id: 'tr-section-help', label: '需要帮助' },
  { id: 'tr-section-community', label: '社区概览' },
  { id: 'tr-section-overview', label: '总览' },
  { id: 'tr-section-footprint', label: '足迹' },
  { id: 'tr-section-excellent', label: '优秀居民' },
  { id: 'tr-section-map', label: '地图' },
  { id: 'tr-section-aid', label: '互助' },
  { id: 'tr-section-neighbor', label: '邻里' },
  { id: 'tr-section-chronicle', label: '镇志' },
  { id: 'tr-section-festival', label: '节日' },
  { id: 'tr-section-workbench', label: '工作台' },
]

export interface TownTopBarProps {
  menuOpen: boolean
  setMenuOpen: (open: boolean) => void
  /** 2026-11-09 S1c：不再传布尔 setter，直接给一个打开动作 */
  onOpenMayorSearch: () => void
  page: TownPage
  onChangePage: (page: TownPage) => void
  /** 需要帮助的人数，挂在 chip 上当徽标 */
  helpCount: number
  /** 区块级跳转（会先切到所在页再滚） */
  onJumpSection: (id: string) => void
}

const groupLabelStyle: React.CSSProperties = {
  fontSize: 10, color: 'var(--text-faint)', padding: '6px 6px 2px', letterSpacing: 0.5,
}

export const TownTopBar: React.FC<TownTopBarProps> = ({
  menuOpen, setMenuOpen, onOpenMayorSearch, page, onChangePage, helpCount, onJumpSection,
}) => {
  const jump = (id: string) => {
    if (id === '__top') {
      const c = document.querySelector('.hb-health-center') as HTMLElement | null
      if (c) c.scrollTop = 0
    } else {
      onJumpSection(id)
    }
    setMenuOpen(false)
  }

  return (
    <>
      <div className="hb-topbar">
        <div className="hb-topbar-chips" role="tablist" aria-label="小镇页面">
          {TOWN_PAGES.map(p => (
            <button
              key={p.id}
              role="tab"
              aria-selected={page === p.id}
              className={`hb-topbar-chip${page === p.id ? ' is-active' : ''}`}
              onClick={() => { onChangePage(p.id); setMenuOpen(false) }}
            >
              {p.icon} {p.label}
              {p.id === 'help' && helpCount > 0 && (
                <span style={{
                  marginLeft: 5, display: 'inline-block', minWidth: 15, padding: '0 4px',
                  borderRadius: 999, fontSize: 10, lineHeight: '14px', textAlign: 'center',
                  background: 'var(--hb-rococo-warn)', color: '#fff',
                }}>{helpCount}</span>
              )}
            </button>
          ))}
        </div>
        {/* 区块级跳转：桌面也保留入口，把原来 11 个 chip 收进下拉 */}
        <button
          className="hb-menu-btn"
          style={{ display: 'flex', alignItems: 'center', height: 'auto', minHeight: 32 }}
          aria-label="切换页面或跳到某个区块"
          title="切换页面 / 跳到区块"
          onClick={() => setMenuOpen(!menuOpen)}
        >☰</button>
        {menuOpen && (
          <div className="hb-jump-dropdown">
            <div style={groupLabelStyle}>切换页面</div>
            {TOWN_PAGES.map(p => (
              <button
                key={p.id}
                className={`hb-topbar-chip${page === p.id ? ' is-active' : ''}`}
                style={{ textAlign: 'left' }}
                onClick={() => { onChangePage(p.id); setMenuOpen(false) }}
              >{p.icon} {p.label}</button>
            ))}
            <div style={groupLabelStyle}>跳到区块</div>
            {townJumpItems.map(it => (
              <button key={it.id} className="hb-topbar-chip" style={{ textAlign: 'left' }} onClick={() => jump(it.id)}>{it.label}</button>
            ))}
          </div>
        )}
      </div>

      {/* 镇长寻人启事：跨居民 / 全文搜索入口 */}
      <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'flex-end' }}>
        <button
          onClick={onOpenMayorSearch}
          style={{
            padding: '9px 18px', fontSize: '13px', fontWeight: 'bold',
            background: 'linear-gradient(135deg, var(--hb-rococo-warn-bg), var(--hb-rococo-info-bg))',
            border: '1px solid var(--hb-rococo-matte-gold)',
            color: 'var(--hb-rococo-plum-ink)', borderRadius: '10px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s',
            boxShadow: '0 2px 6px rgba(139,115,85,0.10)',
          }}
          onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-2px)')}
          onMouseLeave={e => (e.currentTarget.style.transform = 'translateY(0)')}
        >📯 镇长寻人启事
      </button>
      </div>
    </>
  )
}
