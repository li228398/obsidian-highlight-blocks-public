import React, { useState } from 'react'
import { Platform } from 'obsidian'
import { HighlightBlock } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import { buildTwins } from '../utils/twins.ts'
import * as townUtils from '../utils/town.ts'
import { DuplicateDiffView, toMember } from '../../../../components/DiffView.tsx'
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
  onOpenSource?: (block: HighlightBlock) => void
}

/** 相似度 → 徽章色与文案 */
const simMeta = (sim: number): { color: string; label: string } => {
  if (sim >= 0.9) return { color: '#c0623f', label: '几乎一致' }
  if (sim >= 0.78) return { color: '#c9822f', label: '高度相似' }
  return { color: '#c9a227', label: '疑似雷同' }
}

const nameOf = (b: HighlightBlock) => b.title || (b.content || '').slice(0, 14) || '无名居民'
const previewOf = (b: HighlightBlock) => (b.content || '').replace(/\s+/g, ' ').trim().slice(0, 40)

export const TwinResidents: React.FC<Props> = ({ blocks, onViewResident, onOpenSource }) => {
  const c = colors()
  // HZ-24：手机上整卡留白太重（卡片 14/16 + 两栏 10/12 + 上下各 10 的间距叠加），按真机压缩一档
  const mobile = Platform.isMobile
  const pairs = buildTwins(blocks)
  // 折叠态：默认只展示前 5 对，避免雷同对过多时挤占下方其它模块（可点击展开全部）
  const [expanded, setExpanded] = useState(false)
  // 逐对展开「对比差异」的状态（用配对索引区分，互不干扰）
  const [diffPairs, setDiffPairs] = useState<Set<number>>(new Set())
  const toggleDiff = (i: number) => setDiffPairs(s => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n })
  // 无孪生对时不占位，仅在检测到雷同内容时才提示
  if (pairs.length === 0) return null
  const INITIAL_VISIBLE = 5
  const visiblePairs = expanded ? pairs : pairs.slice(0, INITIAL_VISIBLE)

  let addressBook: Map<string, any> = new Map()
  try { addressBook = buildAddressBook(blocks) || new Map() } catch (_) {
    /* 静默降级 */
    swallow('views/HealthCenterView/HealthReportView/components/TwinResidents:silent', _)
  }

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>👯</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>孪生居民</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 内容雷同 · {pairs.length} 对</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {visiblePairs.map((p, i) => {
          const meta = simMeta(p.similarity)
          const addrA = p.a.id ? addressBook.get(p.a.id) : undefined
          const addrB = p.b.id ? addressBook.get(p.b.id) : undefined
          return (
            <RococoCard key={`${p.a.id}-${p.b.id}-${i}`} innerFrame={false} ornament={false} style={{ padding: mobile ? '10px 12px 12px' : '14px 16px 16px', borderLeft: `4px solid ${meta.color}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: mobile ? '8px' : '10px' }}>
                <span style={{ fontSize: '14px' }}>🪞</span>
                <span style={{ fontSize: '13px', fontWeight: 'bold', color: meta.color, fontFamily: 'Georgia, serif' }}>{meta.label}</span>
                <span style={{
                  marginLeft: 'auto', fontSize: '11px', fontWeight: 'bold', color: '#fff',
                  background: meta.color, padding: '2px 9px', borderRadius: '10px',
                }}>{Math.round(p.similarity * 100)}%</span>
              </div>

              {/* HZ-24：原来 alignItems:'stretch' 会强制两栏等高 —— 一侧只有标题、另一侧有地址+预览时，短的那栏就是整片纯底色空白 */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: mobile ? '6px' : '10px' }}>
                {[{ block: p.a, addr: addrA }, { block: p.b, addr: addrB }].map((item, idx) => (
                  <React.Fragment key={item.block.id || idx}>
                    <div
                      onClick={() => onViewResident(item.block)}
                      style={{
                        flex: 1, minWidth: 0, padding: mobile ? '8px 9px' : '10px 12px', borderRadius: mobile ? '10px' : '12px', cursor: 'pointer',
                        background: `${meta.color}12`, border: `1px solid ${meta.color}40`,
                        transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 3px 10px rgba(139,115,85,0.18)' }}
                      onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
                    >
                      <div style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {nameOf(item.block)}
                      </div>
                      {item.addr && (
                        <div style={{ fontSize: '10px', color: c.textMuted, marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📍 {item.addr.fullAddress}</div>
                      )}
                      <div style={{ fontSize: '10px', color: c.textMuted, marginTop: mobile ? '4px' : '5px', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {previewOf(item.block) || '（无内容）'}
                      </div>
                    </div>
                    {idx === 0 && <span style={{ alignSelf: 'flex-start', marginTop: mobile ? '14px' : '16px', fontSize: mobile ? '12px' : '16px', color: meta.color, flexShrink: 0 }}>⇔</span>}
                  </React.Fragment>
                ))}
              </div>

              <div style={{ marginTop: mobile ? '8px' : '10px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: mobile ? '6px' : '8px' }}>
                <button
                  onClick={() => toggleDiff(i)}
                  style={{
                    padding: mobile ? '4px 9px' : '5px 12px', fontSize: '12px', fontWeight: 'bold', flexShrink: 0,
                    background: 'var(--background-modifier-hover)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)',
                    borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s',
                  }}
                >🔍 对比差异</button>
                <button
                  onClick={() => onOpenSource?.(p.a)}
                  title="打开 A 的原文档"
                  style={{ padding: mobile ? '4px 8px' : '5px 10px', fontSize: '12px', flexShrink: 0, background: 'var(--background-modifier-hover)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', borderRadius: '8px', cursor: 'pointer' }}
                >📄 {mobile ? 'A' : '原文档 A'}</button>
                <button
                  onClick={() => onOpenSource?.(p.b)}
                  title="打开 B 的原文档"
                  style={{ padding: mobile ? '4px 8px' : '5px 10px', fontSize: '12px', flexShrink: 0, background: 'var(--background-modifier-hover)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', borderRadius: '8px', cursor: 'pointer' }}
                >📄 {mobile ? 'B' : '原文档 B'}</button>
                {/* HZ-24：这句建议在窄屏会把整行折成 3–4 行、把卡片撑高一大截；手机上收进 💡 的 title */}
                {mobile ? (
                  <span
                    title="两位居民内容高度雷同，建议对比差异后跳转回原文档，手动保留其一"
                    style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--hb-rococo-matte-gold)' }}
                  >💡</span>
                ) : (
                  <div style={{ flex: 1, fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', fontStyle: 'italic', display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
                    <span>💡</span>
                    <span style={{ lineHeight: 1.5 }}>两位居民内容高度雷同，建议对比差异后跳转回原文档，手动保留其一（删除重复块）。</span>
                  </div>
                )}
              </div>
              {diffPairs.has(i) && (
                <div style={{ marginTop: '10px' }}>
                  <DuplicateDiffView base={toMember(p.a)} other={toMember(p.b)} ignoreWhitespace={true} index={1} similarityOverride={p.similarity} />
                </div>
              )}
            </RococoCard>
          )
        })}
      </div>

      {pairs.length > INITIAL_VISIBLE && (
        <div style={{ textAlign: 'center', marginTop: '2px' }}>
          <button
            onClick={() => setExpanded(v => !v)}
            style={{
              padding: '6px 16px', fontSize: '12px', fontWeight: 'bold',
              background: 'var(--background-modifier-hover)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)',
              borderRadius: '20px', cursor: 'pointer', transition: 'all 0.2s',
            }}
          >
            {expanded ? '▴ 收起' : `▾ 展开全部 ${pairs.length} 对`}
          </button>
        </div>
      )}
    </div>
  )
}
