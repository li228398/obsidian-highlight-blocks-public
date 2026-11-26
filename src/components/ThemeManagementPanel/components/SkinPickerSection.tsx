import React from 'react'
import { CARD_SKINS, SKIN_FAMILY_ORDER, SKIN_FAMILY_LABELS, getSkinById, DEFAULT_SKIN_ID, type SkinFamily } from '../../../core/cardSkins'

/** 单个 skin 选择区（文档内 / 视图内 / 全局默认复用），含分类筛选 + 跟随全局选项。 */
export function SkinPickerSection({ label, hint, value, setValue, isMobile, category, setCategory, showFollowGlobal = true }: {
  label: string
  hint: string
  value: number | null | undefined
  setValue: (v: number | null) => void
  isMobile: boolean
  category: SkinFamily | null
  setCategory: (c: SkinFamily | null) => void
  /** 是否显示「跟随全局」项。全局默认区本身没有更上层，传 false 隐藏该项。 */
  showFollowGlobal?: boolean
}) {
  return (
    <div>
      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '4px' }}>
        {label}
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '10px' }}>
        {hint}
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <button onClick={() => setCategory(null)} style={{
          padding: '4px 10px', borderRadius: '4px',
          backgroundColor: category === null ? 'var(--color-accent)' : 'var(--background-primary)',
          color: category === null ? 'white' : 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: '12px'
        }}>全部</button>
        {SKIN_FAMILY_ORDER.map(family => (
          <button key={family} onClick={() => setCategory(family)} style={{
            padding: '4px 10px', borderRadius: '4px',
            backgroundColor: category === family ? 'var(--color-accent)' : 'var(--background-primary)',
            color: category === family ? 'white' : 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: '12px'
          }}>{SKIN_FAMILY_LABELS[family].split(' · ')[0]}</button>
        ))}
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)',
        gap: '8px', maxHeight: '200px', overflowY: 'auto'
      }}>
        {/* 跟随全局：未指定，全局改成什么它跟着变（全局默认区不显示此项） */}
        {showFollowGlobal && (
        <button onClick={() => setValue(null)} style={{
          padding: '10px', borderRadius: '8px',
          backgroundColor: value == null ? 'var(--background-modifier-hover)' : 'var(--background-primary)',
          border: `2px solid ${value == null ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
          cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s ease'
        }}>
          <div style={{ fontWeight: 500, fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px' }}>跟随全局</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>未指定，随全局设置变化</div>
        </button>
        )}
        {/* 默认（原生样式）：显式强制原生，不受全局设置影响 */}
        <button onClick={() => setValue(DEFAULT_SKIN_ID)} style={{
          padding: '10px', borderRadius: '8px',
          backgroundColor: value === DEFAULT_SKIN_ID ? 'var(--background-modifier-hover)' : 'var(--background-primary)',
          border: `2px solid ${value === DEFAULT_SKIN_ID ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
          cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s ease'
        }}>
          <div style={{ fontWeight: 500, fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px' }}>默认（原生）</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>强制原生外观，不受全局影响</div>
        </button>
        {CARD_SKINS.filter(s => category === null || s.family === category).map(skin => {
          const isSelected = value === skin.id
          return (
            <button key={skin.id} title={skin.desc} onClick={() => setValue(skin.id)} style={{
              padding: '10px', borderRadius: '8px', background: skin.bg,
              boxShadow: isSelected ? skin.shadow : 'none',
              border: `2px solid ${isSelected ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
              cursor: 'pointer', textAlign: 'left', overflow: 'hidden', transition: 'all 0.2s ease'
            }}>
              <div style={{ fontWeight: 500, fontSize: '13px', color: skin.text, marginBottom: '2px' }}>{skin.name}</div>
              <div style={{ fontSize: '11px', color: skin.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{skin.desc}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
