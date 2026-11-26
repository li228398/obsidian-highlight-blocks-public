import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import { buildFamilies } from '../utils/town.ts'
import * as townUtils from '../utils/town.ts'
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
  onViewResident: (block: HighlightBlock) => void
}

// 给家族一个稳定的柔和色（按 id 取）
const FAMILY_COLORS = ['#8b6f47', '#6b7fb0', '#5a9e6f', '#c0623f', '#7c5fa0', '#c9a227', '#9c6b4f', '#4f8b96']
const familyColor = (id: number) => FAMILY_COLORS[id % FAMILY_COLORS.length]

// 家族命名：按成员的共享主题/共享标签/首成员标题生成可读家族名
// 之前此处漏写函数定义，导致 `familyName is not defined` ReferenceError（洛可可方案占位）
const familyName = (cl: { bond: string; members: HighlightBlock[]; id: number }): string => {
  if (cl.bond && cl.bond !== '邻里相邻' && !cl.bond.startsWith('共聊')) {
    return cl.bond
  }
  const themes = cl.members.map(m => (m.theme || '').trim()).filter(Boolean)
  if (themes.length > 0) {
    const top = themes[0]
    return top.length > 14 ? `「${top.slice(0, 12)}…」家族` : `「${top}」家族`
  }
  const titles = cl.members.map(m => m.title || (m.content || '').slice(0, 6)).filter(Boolean)
  if (titles.length > 0) return `${titles[0]}等 ${cl.members.length} 人`
  return `第 ${cl.id + 1} 号家族`
}

export const NeighborNetwork: React.FC<Props> = ({ blocks, onViewResident }) => {
  const c = colors()
  const clusters = buildFamilies(blocks)
  let addressBook: Map<string, any> = new Map()
  try { addressBook = buildAddressBook(blocks) || new Map() } catch (_) {
    /* 静默降级 */
    swallow('views/HealthCenterView/HealthReportView/components/NeighborNetwork:silent', _)
  }
  if (clusters.length === 0) return null

  const connected = clusters.filter(cl => cl.size > 1)
  const singles = clusters.length - connected.length

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>🌐</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>邻里关系网</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 共 {connected.length} 个家族 · {singles} 位独居</span>
      </div>

      {connected.length === 0 ? (
        <RococoCard innerFrame={false} ornament={false} style={{ textAlign: 'center', color: c.textMuted, fontSize: '13px', padding: '22px' }}>
          居民们还未通过标签或社区连成家族，去多打几个标签吧 🏷️
        </RococoCard>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {connected.map(cl => {
            const col = familyColor(cl.id)
            return (
              <RococoCard key={cl.id} innerFrame={false} ornament={false} style={{ padding: '14px 16px 16px', borderLeft: `4px solid ${col}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                  <span style={{ fontSize: '14px' }}>🏡</span>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: col, fontFamily: 'Georgia, serif' }}>{familyName(cl)}</span>
                  <span style={{ fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', fontStyle: 'italic' }} title={cl.bond}>· {cl.bond}</span>
                  <span style={{ fontSize: '11px', color: c.textMuted, marginLeft: 'auto' }}>{cl.size} 位成员</span>
                </div>
                {/* 关系连线可视化 */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' }}>
                  {cl.members.slice(0, 12).map((m, idx) => {
                    const addr = m.id ? addressBook.get(m.id) : undefined
                    return (
                    <React.Fragment key={m.id}>
                      <span
                        onClick={() => onViewResident(m)}
                        style={{
                          fontSize: '11px', padding: '4px 9px', borderRadius: '14px', cursor: 'pointer',
                          background: `${col}1a`, border: `1px solid ${col}55`, color: 'var(--hb-rococo-plum-ink)',
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '130px',
                        }}
                        title={`${m.title || m.content || ''}${addr ? '｜' + addr.fullAddress : ''}`}
                      >{m.title || (m.content || '').slice(0, 12) || '无名'}</span>
                      {idx < Math.min(cl.members.length, 12) - 1 && <span style={{ color: col, fontSize: '12px' }}>─</span>}
                    </React.Fragment>
                  )})}
                  {cl.members.length > 12 && (
                    <span style={{ fontSize: '11px', color: c.textMuted }}>… +{cl.members.length - 12}</span>
                  )}
                </div>
              </RococoCard>
            )
          })}
        </div>
      )}
    </div>
  )
}
