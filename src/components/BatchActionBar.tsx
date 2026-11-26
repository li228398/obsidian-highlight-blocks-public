import React, { useState } from 'react'
import { CardStatus, CARD_STATUS_LIST, CARD_STATUS_META } from '../types'

export interface BatchActionBarProps {
  count: number
  themes?: { name: string; color: string }[]
  busy?: boolean
  isMobile?: boolean
  onSetTheme: (theme: string) => void
  onAddTags: (tags: string[]) => void
  onSetRating: (rating: 1 | 2 | 3) => void
  onSetFavorite: (on: boolean) => void
  /** C2：批量设卡片状态（传 undefined = 清除显式状态） */
  onSetStatus: (status: CardStatus | undefined) => void
  onExport: () => void
  /** 阶段 3.1：一键成文（选中块生成新笔记） */
  onCompose: () => void
  onDelete: () => void
  onSelectAll: () => void
  onClear: () => void
  onExit: () => void
}

/**
 * 阶段 2.1：批量操作条 —— 多选模式下对选中块批量
 * 换主题 / 加标签 / 改评分 / 加收藏 / 设状态 / 导出 / 删除。
 */
export function BatchActionBar({
  count, themes = [], busy = false, isMobile = false,
  onSetTheme, onAddTags, onSetRating, onSetFavorite, onSetStatus, onExport, onCompose, onDelete,
  onSelectAll, onClear, onExit,
}: BatchActionBarProps) {
  const [theme, setTheme] = useState('')
  const [tagText, setTagText] = useState('')
  const [status, setStatus] = useState<string>('')

  const btn: React.CSSProperties = {
    padding: isMobile ? '6px 10px' : '5px 10px',
    borderRadius: 6,
    border: '1px solid var(--background-modifier-border)',
    background: 'var(--background-primary)',
    color: 'var(--text-normal)',
    fontSize: 12,
    fontWeight: 600,
    cursor: busy ? 'not-allowed' : 'pointer',
    opacity: busy ? 0.6 : 1,
    whiteSpace: 'nowrap',
  }
  const disabled = busy || count === 0

  const applyTags = () => {
    const tags = tagText.split(/[\s,，]+/).map(t => t.replace(/^#/, '').trim()).filter(Boolean)
    if (tags.length === 0) return
    onAddTags(tags)
    setTagText('')
  }

  return (
    <div className="hb-batch-bar">
      <div className="hb-batch-row">
        <span className="hb-batch-count">已选 {count} 块</span>
        <button style={btn} disabled={busy} onClick={onSelectAll}>全选</button>
        <button style={btn} disabled={busy} onClick={onClear}>清空</button>
        <button style={btn} onClick={onExit}>退出多选</button>
      </div>

      <div className="hb-batch-row">
        <select
          className="hb-batch-select"
          value={theme}
          disabled={busy}
          onChange={e => setTheme(e.target.value)}
        >
          <option value="">换主题…</option>
          {themes.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
        <button style={btn} disabled={disabled || !theme} onClick={() => onSetTheme(theme)}>应用主题</button>
        <input
          className="hb-batch-input"
          placeholder="加标签（空格分隔）"
          value={tagText}
          disabled={busy}
          onChange={e => setTagText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') applyTags() }}
        />
        <button style={btn} disabled={disabled} onClick={applyTags}>加标签</button>
      </div>

      <div className="hb-batch-row">
        <span className="hb-batch-label">评分</span>
        {([1, 2, 3] as const).map(r => (
          <button key={r} style={btn} disabled={disabled} onClick={() => onSetRating(r)}>{'⭐'.repeat(r)}</button>
        ))}
        <button style={btn} disabled={disabled} onClick={() => onSetFavorite(true)}>收藏</button>
        <button style={btn} disabled={disabled} onClick={() => onSetFavorite(false)}>取消收藏</button>
        <select
          className="hb-batch-select"
          value={status}
          disabled={busy}
          onChange={e => setStatus(e.target.value)}
          title="批量设卡片状态（C2）"
        >
          <option value="">设状态…</option>
          {CARD_STATUS_LIST.map(s => (
            <option key={s} value={s}>{CARD_STATUS_META[s].icon} {CARD_STATUS_META[s].label}</option>
          ))}
          <option value="__clear__">清除状态</option>
        </select>
        <button
          style={btn}
          disabled={disabled || !status}
          onClick={() => { onSetStatus(status === '__clear__' ? undefined : (status as CardStatus)); setStatus('') }}
        >应用状态</button>
        <button style={btn} disabled={disabled} onClick={onCompose}>📝 一键成文</button>
        <button style={btn} disabled={disabled} onClick={onExport}>导出</button>
        <button
          style={{ ...btn, color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}
          disabled={disabled}
          onClick={onDelete}
        >删除</button>
      </div>
    </div>
  )
}
