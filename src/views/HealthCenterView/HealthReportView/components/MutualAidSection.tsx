import React, { useState } from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import * as townUtils from '../utils/town.ts'
const { buildMutualAid, buildThemeClusters, ROLE_META } = townUtils
// 终极保险：若 esbuild minify 顺序导致 buildAddressBook 在命名导入时拿到 undefined，
// 改为运行时从模块命名空间属性读取，保证函数体存在
const buildAddressBook: typeof townUtils.buildAddressBook = (typeof (townUtils as any).buildAddressBook === 'function')
  ? (townUtils as any).buildAddressBook
  : (() => new Map())
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'
import { swallow } from '../../../../utils/swallow'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

// 折叠展示的「展开全部」按钮统一样式
const BTN_STYLE: React.CSSProperties = {
  padding: '6px 16px', fontSize: '12px', fontWeight: 'bold',
  background: 'var(--background-modifier-hover)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)',
  borderRadius: '20px', cursor: 'pointer', transition: 'all 0.2s',
}

interface Props {
  blocks: HighlightBlock[]
  referenceCounts?: Map<string, number>
  onViewResident: (block: HighlightBlock) => void
}

export const MutualAidSection: React.FC<Props> = ({ blocks, referenceCounts, onViewResident }) => {
  const c = colors()
  const pairs = buildMutualAid(blocks, referenceCounts)
  // 折叠态：默认只展示前 5 组，避免待助组过多时挤占下方其它模块（可点击展开全部）
  const [expanded, setExpanded] = useState(false)
  // 同主题聚合：默认只展示前 5 个社区
  const [expandedClusters, setExpandedClusters] = useState(false)
  // try/catch 降级：buildAddressBook 若因模块顺序问题报 undefined，该组件也不至于让整页白屏
  let addressBook: Map<string, any> = new Map()
  try { addressBook = buildAddressBook(blocks) || new Map() } catch (_) {
    /* 静默降级 */
    swallow('views/HealthCenterView/HealthReportView/components/MutualAidSection:silent', _)
  }
  const INITIAL_VISIBLE = 5
  const visiblePairs = expanded ? pairs : pairs.slice(0, INITIAL_VISIBLE)
  const themeClusters = buildThemeClusters(blocks)
  const INITIAL_CLUSTERS = 5
  const visibleClusters = expandedClusters ? themeClusters : themeClusters.slice(0, INITIAL_CLUSTERS)
  if (pairs.length === 0 && themeClusters.length === 0) {
    return (
      <div style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <span style={{ fontSize: '16px' }}>🤝</span>
          <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>互助沙龙</h3>
        </div>
        <RococoCard innerFrame={false} ornament={false} style={{ textAlign: 'center', color: c.textMuted, fontSize: '13px', padding: '22px' }}>
          当前没有待助或孤独的居民，也没有同主题的邻里，小镇一片祥和 🌿
        </RococoCard>
      </div>
    )
  }

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>🤝</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>互助沙龙</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 互助配对 {pairs.length} 组 · 同主题 {themeClusters.length} 个</span>
      </div>

      {pairs.length > 0 && (
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '12px', color: c.textMuted, marginBottom: '8px', fontStyle: 'italic' }}>🤝 待助 ↔ 能帮</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {visiblePairs.map((p, i) => {
              const meta = ROLE_META[p.needyRole]
              const addr = p.needy.id ? addressBook.get(p.needy.id) : undefined
              const needyName = p.needy.title || (p.needy.content || '').slice(0, 14) || '无名居民'
              const helperNames = p.helpers.map(h => h.block.title || (h.block.content || '').slice(0, 10) || '一位居民').join('、')
              const invite = `邀「${needyName}」入沙龙，与 ${helperNames} 一聚，${p.helpers[0]?.reason || '互相照应'}。`
              return (
                <RococoCard key={p.needy.id || i} innerFrame={false} ornament={false} style={{ padding: '14px 16px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', minWidth: 0 }}>
                    <span style={{ fontSize: '16px', flexShrink: 0 }}>{meta.emoji}</span>
                    <span
                      onClick={() => onViewResident(p.needy)}
                      style={{ fontSize: '13px', fontWeight: 'bold', color: meta.accent, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: '1 1 auto' }}
                    >{p.needy.title || (p.needy.content || '').slice(0, 18) || '无名居民'}</span>
                    <span style={{ fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', fontStyle: 'italic', flexShrink: 0 }}>正在求助 · {meta.label}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', minWidth: 0 }}>
                    <div style={{ flex: '1 1 120px', minWidth: 0, padding: '10px 12px', borderRadius: '12px', background: `${meta.accent}14`, border: `1px solid ${meta.accent}44`, overflow: 'hidden' }}>
                      <div style={{ fontSize: '10px', letterSpacing: '1px', color: meta.accent, textTransform: 'uppercase' }}>需求方</div>
                      <div style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.needy.title || (p.needy.content || '').slice(0, 14) || '无名居民'}
                      </div>
                      {addr && (
                        <div style={{ fontSize: '10px', color: c.textMuted, marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📍 {addr.fullAddress}</div>
                      )}
                    </div>

                    <span style={{ fontSize: '18px', color: 'var(--hb-rococo-matte-gold)', flexShrink: 0 }}>➜</span>

                    <div style={{ flex: '2 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {p.helpers.map(h => (
                        <div
                          key={h.block.id}
                          onClick={() => onViewResident(h.block)}
                          style={{
                            display: 'flex', alignItems: 'center', gap: '8px',
                            padding: '7px 10px', borderRadius: '10px', cursor: 'pointer',
                            background: 'rgba(255,255,255,0.4)',
                            border: '1px solid var(--hb-rococo-border)',
                            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                            minWidth: 0,
                          }}
                          onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 3px 10px rgba(139,115,85,0.18)' }}
                          onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
                        >
                          <span style={{ fontSize: '15px', flexShrink: 0 }}>🌟</span>
                          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                            <div style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {h.block.title || (h.block.content || '').slice(0, 14) || '无名居民'}
                            </div>
                            <div style={{ fontSize: '10px', color: c.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.reason}</div>
                          </div>
                          <span style={{ fontSize: '10px', color: '#22c55e', flexShrink: 0 }}>心情{h.health}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ marginTop: '10px', fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', fontStyle: 'italic', display: 'flex', alignItems: 'flex-start', gap: '5px', wordBreak: 'break-word', overflowWrap: 'break-word' }}>
                    <span style={{ flexShrink: 0 }}>💌</span>
                    <span style={{ lineHeight: 1.5, minWidth: 0 }}>{invite}</span>
                  </div>
                </RococoCard>
              )
            })}
          </div>

          {pairs.length > INITIAL_VISIBLE && (
            <div style={{ textAlign: 'center', marginTop: '2px' }}>
              <button onClick={() => setExpanded(v => !v)} style={BTN_STYLE}>
                {expanded ? '▴ 收起' : `▾ 展开全部 ${pairs.length} 组`}
              </button>
            </div>
          )}
        </div>
      )}

      {themeClusters.length > 0 && (
        <div>
          <div style={{ fontSize: '12px', color: c.textMuted, marginBottom: '8px', fontStyle: 'italic' }}>🏘️ 同主题聚合</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {visibleClusters.map((cl, i) => (
              <RococoCard key={cl.theme + i} innerFrame={false} ornament={false} style={{ padding: '14px 16px 16px', borderLeft: `4px solid ${ROLE_META.commoner.accent}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontSize: '15px' }}>🏘️</span>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif' }}>{cl.theme}</span>
                  <span style={{ marginLeft: 'auto', fontSize: '11px', color: c.textMuted }}>{cl.count} 位居民同处此社区</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginBottom: '8px' }}>
                  {cl.members.slice(0, 3).map(m => (
                    <div
                      key={m.id}
                      onClick={() => onViewResident(m)}
                      style={{ fontSize: '12px', color: 'var(--hb-rococo-plum-ink)', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      · {m.title || (m.content || '').slice(0, 16) || '无名居民'}
                    </div>
                  ))}
                  {cl.count > 3 && (
                    <div style={{ fontSize: '11px', color: c.textMuted }}>…还有 {cl.count - 3} 位</div>
                  )}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', fontStyle: 'italic', display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
                  <span>💡</span>
                  <span style={{ lineHeight: 1.5 }}>主题相同，可互相引用串联知识，或合并其中重复的内容。</span>
                </div>
              </RococoCard>
            ))}
          </div>

          {themeClusters.length > INITIAL_CLUSTERS && (
            <div style={{ textAlign: 'center', marginTop: '2px' }}>
              <button onClick={() => setExpandedClusters(v => !v)} style={BTN_STYLE}>
                {expandedClusters ? '▴ 收起' : `▾ 展开全部 ${themeClusters.length} 个主题`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
