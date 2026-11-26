import React from 'react'
import { ModalBackdrop } from '../../../../components/ModalBackdrop.tsx'
import { generateGrowthDiary } from '../generators'
import type { CacheData } from '../types'
import type { ColorPalette } from '../utils/macaron.ts'

interface Props {
  cache: CacheData
  colors: ColorPalette
  onClose: () => void
}

export const GrowthDiaryModal: React.FC<Props> = ({ cache, colors, onClose }) => {
  return (
    <ModalBackdrop onClose={onClose}>
      <div style={{ background: 'var(--hb-paper-border, #ebe5dc)', borderRadius: '16px', padding: '24px', maxWidth: '600px', width: '95%', maxHeight: '80vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>📖 小镇成长日记</h2>
          <button onClick={onClose} style={{ fontSize: '20px', background: 'none', border: 'none', cursor: 'pointer', color: colors.textMuted }}>✖</button>
        </div>
        <div style={{ fontSize: '13px', color: colors.textMuted, marginBottom: '16px' }}>
          记录小镇每一天的成长变化
        </div>
        {(() => {
          const growthDiary = generateGrowthDiary(cache)
          if (growthDiary.length === 0) {
            return <div style={{ textAlign: 'center', padding: '40px', color: colors.textMuted }}>暂无成长记录，继续努力吧！</div>
          }
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {growthDiary.map((record, index) => (
                <div key={index} style={{ 
                  background: 'var(--hb-paper-bg, #f5efe8)', 
                  borderRadius: '10px', 
                  padding: '14px',
                  borderLeft: `3px solid ${record.change >= 5 ? '#10b981' : record.change <= -5 ? '#ef4444' : '#6b7280'}`
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 'bold' }}>{record.date}</span>
                    <span style={{ 
                      fontSize: '13px', 
                      color: record.change >= 0 ? '#10b981' : '#ef4444',
                      fontWeight: 'bold'
                    }}>
                      {record.change >= 0 ? '+' : ''}{record.change} 分
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', color: colors.textMuted }}>心情值：{record.healthScore}分</span>
                    {record.milestone && (
                      <span style={{ fontSize: '11px', background: 'rgba(255, 217, 102, 0.15)', color: '#ca8a04', padding: '2px 8px', borderRadius: '4px' }}>
                        {record.milestone}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        })()}
      </div>
    </ModalBackdrop>
  )
}
