import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import * as townUtils from '../utils/town.ts'
const { groupByRole, ROLE_META } = townUtils
type ResidentRole = townUtils.ResidentRole
// 终极保险：见 MutualAidSection 同名注释
const buildAddressBook: typeof townUtils.buildAddressBook = (typeof (townUtils as any).buildAddressBook === 'function')
  ? (townUtils as any).buildAddressBook
  : (() => new Map())
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'
import { swallow } from '../../../../utils/swallow'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

interface Props {
  blocks: HighlightBlock[]
  referenceCounts?: Map<string, number>
  onViewResident: (block: HighlightBlock) => void
}

// 展示顺序（按小镇叙事：守望者→明星→孤独者→匠人→新人→待助→博学→普通）
const ORDER: ResidentRole[] = ['elder', 'star', 'lonely', 'craftsman', 'newcomer', 'needy', 'scholar', 'commoner']

export const ResidentPortraits: React.FC<Props> = ({ blocks, referenceCounts, onViewResident }) => {
  const c = colors()
  const grouped = groupByRole(blocks, referenceCounts)
  let addressBook: Map<string, any> = new Map()
  try { addressBook = buildAddressBook(blocks) || new Map() } catch (_) {
    /* 静默降级 */
    swallow('views/HealthCenterView/HealthReportView/components/ResidentPortraits:silent', _)
  }
  const active = ORDER.filter(r => grouped[r].length > 0)
  if (active.length === 0) return null

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>🎭</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>居民群像</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 按角色分型</span>
      </div>

      {/* 分型总览条：各角色人数一览 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
        {active.map(role => {
          const meta = ROLE_META[role]
          return (
            <div
              key={role}
              title={meta.blurb}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '5px',
                fontSize: '11px', padding: '3px 10px', borderRadius: '12px',
                background: `${meta.accent}1a`, border: `1px solid ${meta.accent}44`,
                color: 'var(--hb-rococo-plum-ink)',
              }}
            >
              <span>{meta.emoji}</span>
              <span>{meta.label}</span>
              <span style={{ fontWeight: 'bold', color: meta.accent }}>{grouped[role].length}</span>
            </div>
          )
        })}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {active.map(role => {
          const meta = ROLE_META[role]
          const members = grouped[role]
          return (
            <RococoCard key={role} innerFrame={false} ornament={false} style={{ padding: '14px 16px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                <span style={{ fontSize: '18px' }}>{meta.emoji}</span>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: meta.accent, fontFamily: 'Georgia, serif' }}>{meta.label}</span>
                <span style={{ fontSize: '11px', color: c.textMuted }}>{members.length}人</span>
                <span style={{ fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', marginLeft: 'auto', fontStyle: 'italic', textAlign: 'right', maxWidth: '55%' }}>{meta.blurb}</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {members.slice(0, 24).map(b => {
                  const addr = b.id ? addressBook.get(b.id) : undefined
                  return (
                    <div
                      key={b.id}
                      onClick={() => onViewResident(b)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        padding: '6px 10px 6px 8px',
                        borderRadius: '20px',
                        background: 'rgba(255,255,255,0.4)',
                        border: `1px solid ${meta.accent}55`,
                        cursor: 'pointer', fontSize: '12px', color: 'var(--hb-rococo-plum-ink)',
                        transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                        maxWidth: '180px',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 3px 10px rgba(139,115,85,0.18)' }}
                      onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
                      title={`${b.title || b.content || ''}${addr ? '｜' + addr.fullAddress : ''}`}
                    >
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: meta.accent, flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title || (b.content || '').slice(0, 16) || '无名居民'}</span>
                    </div>
                  )
                })}
                {members.length > 24 && (
                  <span style={{ fontSize: '11px', color: c.textMuted, alignSelf: 'center', padding: '0 6px' }}>+{members.length - 24} 人</span>
                )}
              </div>
            </RococoCard>
          )
        })}
      </div>
    </div>
  )
}
