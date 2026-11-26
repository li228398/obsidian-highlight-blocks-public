import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import { buildFestivals, getAgeDays } from '../utils/festivals.ts'
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

interface Props {
  blocks: HighlightBlock[]
  excellentCount: number
  population: number
}

const cadenceLabel: Record<string, string> = { weekly: '每周', monthly: '每月', quarterly: '每季度', yearly: '每年' }

/** 节庆日历（第二阶段备选 ⑧）：纯规则派生周期性小镇活动，纯展示。 */
export const FestivalCalendar: React.FC<Props> = ({ blocks, excellentCount, population }) => {
  const c = colors()
  const newResidentCount = (blocks || []).filter(b => getAgeDays(b) < 7).length
  const events = buildFestivals({ newResidentCount, excellentCount, population })

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>📅</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>节庆日历</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 小镇周期活动</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {events.map(ev => (
          <RococoCard key={ev.id} innerFrame={false} ornament={false} style={{ padding: '12px 14px', borderLeft: `4px solid ${ev.accent}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '20px', flexShrink: 0 }}>{ev.emoji}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif' }}>{ev.title}</span>
                  <span style={{ fontSize: '10px', color: '#fff', background: ev.accent, padding: '1px 8px', borderRadius: '9px' }}>{cadenceLabel[ev.cadence]}</span>
                </div>
                <div style={{ fontSize: '11px', color: c.textMuted, marginTop: '3px', lineHeight: 1.45 }}>{ev.desc}</div>
                {ev.note && (
                  <div style={{ fontSize: '10px', color: 'var(--hb-rococo-matte-gold)', marginTop: '4px', fontStyle: 'italic' }}>· {ev.note}</div>
                )}
              </div>
              <div style={{ flexShrink: 0, textAlign: 'right', minWidth: '52px' }}>
                <div style={{ fontSize: '15px', fontWeight: 'bold', color: ev.accent }}>{ev.daysUntil === 0 ? '今天' : `${ev.daysUntil}天`}</div>
                <div style={{ fontSize: '9px', color: c.textMuted }}>后举办</div>
              </div>
            </div>
          </RococoCard>
        ))}
      </div>
    </div>
  )
}
