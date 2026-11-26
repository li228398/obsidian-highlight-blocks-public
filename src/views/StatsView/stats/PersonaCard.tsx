import React, { useState } from 'react'
import { HighlightBlock } from '../../../types'
import { UserPersona } from '../../../services/memoriaStatsService'
import { PersonaModal } from './PersonaModal'

export interface PersonaCardProps {
  blocks: HighlightBlock[]
  persona: UserPersona
  /** 手机端：内距与两列间距收一档（HZ-39 之前这张卡完全没有移动端分支） */
  isMobile?: boolean
}

// 信纸质感背景：跟随 Obsidian 主题（深浅自动适配），加细微横纹与左侧装订线
const letterStyle: React.CSSProperties = {
  position: 'relative',
  background: 'var(--background-primary)',
  backgroundImage: 'repeating-linear-gradient(0deg, rgba(128,128,128,0.05) 0px, rgba(128,128,128,0.05) 1px, transparent 1px, transparent 26px)',
  borderRadius: '10px',
  padding: '20px 22px 18px',
  border: '1px solid var(--background-modifier-border)',
  boxShadow: '0 1px 2px rgba(0,0,0,0.04), 0 3px 10px rgba(0,0,0,0.03)',
}

// 概览卡（信封面）：信纸质感 + 火漆印 + 称呼 + 一句摘要 + 点开读信
export const PersonaCard: React.FC<PersonaCardProps> = ({ blocks, persona, isMobile = false }) => {
  const [open, setOpen] = useState(false)
  const empty = !blocks || blocks.length === 0
  const cardStyle: React.CSSProperties = isMobile ? { ...letterStyle, padding: '16px 16px 14px' } : letterStyle

  return (
    <div className="ms-card persona-card" style={cardStyle}>
      {/* 左侧装订线 */}
      <div style={{ position: 'absolute', left: '8px', top: '14px', bottom: '14px', width: '1px', background: 'var(--background-modifier-border)' }} />

      {/* 信头：火漆印 + 标题 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
        <span style={{ fontSize: '12px', letterSpacing: '2px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>A Letter About You</span>
        <span
          style={{
            fontSize: '22px',
            width: '40px',
            height: '40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '50%',
            background: 'var(--interactive-accent, #7c6cf0)',
            boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.35)',
          }}
          title="封缄"
        >
          {empty ? '✉️' : persona.archetypeIcon}
        </span>
      </div>

      {/* 称呼 */}
      <div style={{ fontSize: '15px', fontWeight: 'bold', marginBottom: '8px', color: 'var(--text-normal)' }}>
        亲爱的你：
      </div>

      {/* 摘要正文：用 text-normal 保证暗色可读 */}
      <p style={{ fontSize: '13px', color: 'var(--text-normal)', margin: '0 0 12px', lineHeight: 1.75 }}>
        {empty
          ? '我还没有读过你的故事。当你开始记录高亮，我会为你写下一封信。'
          : persona.headline}
      </p>

      {/* HZ-39：关键数字由「只显示前 4 项」改成两列全量 —— 之前 9 项里 5 项只有点进信里才看得到 */}
      {!empty && persona.highlights.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: isMobile ? '5px 10px' : '6px 16px',
            marginBottom: '12px',
          }}
        >
          {persona.highlights.map(h => (
            <span
              key={h.label}
              title={`${h.label}：${h.value}`}
              style={{ fontSize: '11.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {h.label} <b style={{ color: 'var(--text-normal)', fontWeight: '600' }}>{h.value}</b>
            </span>
          ))}
        </div>
      )}

      {/* HZ-39：5 个维度原来只在信里，卡片上补一排（图标 + 维度名 + 首个指标，悬停看全部指标） */}
      {!empty && persona.dimensions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 8px', marginBottom: '12px' }}>
          {persona.dimensions.map(d => (
            <span
              key={d.key}
              title={`${d.title}\n${d.metrics.map(m => `${m.label} ${m.value}`).join('\n')}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                maxWidth: '100%',
                fontSize: '11px',
                lineHeight: 1.5,
                padding: '2px 8px',
                borderRadius: '999px',
                color: 'var(--text-muted)',
                background: 'color-mix(in srgb, var(--interactive-accent) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--interactive-accent) 20%, var(--background-modifier-border))',
                whiteSpace: 'nowrap',
              }}
            >
              <span aria-hidden="true">{d.icon}</span>
              <span>{d.title}</span>
              {d.metrics[0] && (
                <b style={{ color: 'var(--text-normal)', fontWeight: 600 }}>{d.metrics[0].value}</b>
              )}
            </span>
          ))}
        </div>
      )}

      {/* 标签贴：首个是主标签（实色），其余降为描边 —— 一排同样重的实心块只是噪音 */}
      {!empty && persona.badges.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
          {persona.badges.map((b, i) => (
            <span
              key={b}
              style={{
                fontSize: '11px',
                padding: '3px 9px',
                borderRadius: '3px',
                fontWeight: '600',
                ...(i === 0
                  ? {
                      background: 'var(--interactive-accent, #7c6cf0)',
                      color: '#fff',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.15)',
                    }
                  : {
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--background-modifier-border)',
                    }),
              }}
            >
              {b}
            </span>
          ))}
        </div>
      )}

      {/* 展开读信 */}
      <button
        onClick={() => setOpen(true)}
        disabled={empty}
        style={{
          width: '100%',
          padding: '10px',
          borderRadius: '8px',
          border: 'none',
          cursor: empty ? 'not-allowed' : 'pointer',
          background: empty ? 'var(--background-modifier-border)' : 'var(--interactive-accent, #7c6cf0)',
          color: empty ? 'var(--text-muted)' : '#fff',
          fontSize: '13px',
          fontWeight: '600',
          letterSpacing: '1px',
        }}
      >
        {empty ? '开始记录后收到这封信' : '展开读信 →'}
      </button>

      {open && <PersonaModal persona={persona} onClose={() => setOpen(false)} />}
    </div>
  )
}
