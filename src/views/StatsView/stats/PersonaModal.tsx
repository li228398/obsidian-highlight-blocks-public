import React from 'react'
import { ModalBackdrop } from '../../../components/ModalBackdrop.tsx'
import { UserPersona } from '../../../services/memoriaStatsService'

interface Props {
  persona: UserPersona
  onClose: () => void
}

const DIM_COLOR: Record<string, string> = {
  habit: '#f0a868',
  preference: '#7c6cf0',
  growth: '#4a90d9',
  review: '#3aa675',
  mood: '#e08fb0',
}

// 把每个维度压成「彩色小标题 + 散文 insight + 关键指标」，供分维度段落渲染
const dimToBlocks = (persona: UserPersona) => {
  return persona.dimensions.map(dim => ({
    key: dim.key,
    color: DIM_COLOR[dim.key] || '#7c6cf0',
    icon: dim.icon,
    title: dim.title,
    insight: dim.insight,
    metrics: dim.metrics,
  }))
}

// 详情模态（信正文）：信纸质感 + 称呼 + 段落化陪伴叙述 + 落款
export const PersonaModal: React.FC<Props> = ({ persona, onClose }) => {
  const dimBlocks = dimToBlocks(persona)
  const moodDim = persona.dimensions.find(d => d.key === 'mood')

  return (
    <ModalBackdrop onClose={onClose} maxWidth={620}>
      <div
        style={{
          position: 'relative',
          background: 'var(--background-primary)',
          backgroundImage: 'repeating-linear-gradient(0deg, rgba(128,128,128,0.05) 0px, rgba(128,128,128,0.05) 1px, transparent 1px, transparent 28px)',
          borderRadius: '6px',
          padding: '0',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* 信头 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px 6px' }}>
          <span style={{ fontSize: '12px', letterSpacing: '2px', color: 'var(--text-faint)', textTransform: 'uppercase' }}>A Letter About You</span>
          <span style={{ fontSize: '24px' }}>{persona.archetypeIcon}</span>
        </div>

        <div style={{ padding: '0 24px 22px' }}>
          {/* 称呼 */}
          <div style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '10px', color: 'var(--text-normal)' }}>
            亲爱的你：
          </div>

          {/* 开篇 */}
          <p style={{ fontSize: '13.5px', color: 'var(--text-normal)', margin: '0 0 14px', lineHeight: 1.85, textIndent: '2em' }}>
            {persona.headline}
          </p>

          {/* 主体段落：按维度分小段，彩色小标题 + 全部关键指标 */}
          <div style={{ margin: '0 0 16px' }}>
            {dimBlocks.map(d => (
              <div key={d.key} style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <span style={{ fontSize: '14px' }}>{d.icon}</span>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: d.color }}>{d.title}</span>
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-normal)', margin: '0 0 5px', lineHeight: 1.85, textIndent: '2em' }}>
                  {d.insight}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 10px', paddingLeft: '2em' }}>
                  {d.metrics.map(m => (
                    <span key={m.label} style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                      {m.label} <b style={{ color: 'var(--text-normal)', fontWeight: '600' }}>{m.value}</b>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 情绪附言（若有） */}
          {moodDim && (
            <p style={{ fontSize: '13.5px', color: 'var(--text-normal)', margin: '0 0 18px', lineHeight: 1.9, textIndent: '2em', fontStyle: 'italic' }}>
              {moodDim.insight}
            </p>
          )}

          {/* 标签贴（徽章行）作为信末附注 */}
          {persona.badges.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '20px', paddingTop: '12px', borderTop: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginRight: '4px', alignSelf: 'center' }}>署名前缀 ·</span>
              {persona.badges.map(b => (
                <span
                  key={b}
                  style={{
                    fontSize: '11px',
                    padding: '3px 10px',
                    borderRadius: '3px',
                    background: 'var(--interactive-accent, #7c6cf0)',
                    color: '#fff',
                    fontWeight: '600',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.15)',
                  }}
                >
                  {b}
                </span>
              ))}
            </div>
          )}

          {/* 落款 */}
          <div style={{ textAlign: 'right', fontSize: '13px', color: 'var(--text-faint)', lineHeight: 1.7 }}>
            <div>—— 一直陪着你的</div>
            <div style={{ fontWeight: 'bold', color: 'var(--interactive-accent, #7c6cf0)' }}>高亮块小记 ✍️</div>
          </div>

          <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '16px', textAlign: 'center' }}>
            此信基于你的高亮块与心情记录实时生成，仅供参考与陪伴
          </p>
        </div>
      </div>
    </ModalBackdrop>
  )
}
