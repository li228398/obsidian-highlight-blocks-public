import React from 'react'
import type { ColorPalette } from '../utils/macaron.ts'

interface Props {
  event: any
  colors: ColorPalette
  onClose: () => void
}

export const EventDetailModal: React.FC<Props> = ({ event, colors, onClose }) => {
  return (
    <div className="hb-modal-backdrop" onClick={onClose}>
      <div className="hb-modal-content hb-event-detail-modal" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 'bold' }}>📅 事件详情</h2>
          <button onClick={onClose} style={{ fontSize: '20px', background: 'none', border: 'none', cursor: 'pointer' }}>✖</button>
        </div>
        <div style={{ textAlign: 'center', marginBottom: '16px' }}>
          <div style={{ fontSize: '48px', marginBottom: '8px' }}>{event.icon}</div>
          <div style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '4px' }}>{event.title}</div>
          <div style={{ fontSize: '12px', color: colors.textMuted }}>{event.date}</div>
        </div>
        <div style={{ padding: '12px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: '8px', marginBottom: '16px' }}>
          <p style={{ fontSize: '13px', lineHeight: '1.6' }}>{event.description}</p>
        </div>
        {/* 批次 2：删掉没有 onClick 的「点赞 / 分享」假按钮，只留一个真动作 */}
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button onClick={onClose} style={{ height: 'auto', minHeight: 40, padding: '6px 18px', fontSize: '12px', background: colors.info.bg, border: 'none', borderRadius: '10px', color: colors.info.text, cursor: 'pointer' }}>知道了，回到小镇</button>
        </div>
      </div>
    </div>
  )
}
