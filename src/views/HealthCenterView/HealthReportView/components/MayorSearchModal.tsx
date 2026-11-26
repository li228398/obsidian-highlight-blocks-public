import React, { useState, useMemo, useEffect, useRef } from 'react'
import { ModalBackdrop } from '../../../../components/ModalBackdrop.tsx'
import { SearchIndex } from '../../../../services/searchService.ts'
import { HighlightBlock } from '../../../../types.ts'
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

interface Props {
  blocks: HighlightBlock[]
  onViewResident: (block: HighlightBlock) => void
  onClose: () => void
}

const nameOf = (b: HighlightBlock) => b.title || (b.content || '').slice(0, 16) || '无名居民'
const previewOf = (b: HighlightBlock) => (b.content || '').replace(/\s+/g, ' ').trim().slice(0, 64)
const homeOf = (b: HighlightBlock) => (b.filePath || '').split('/').filter(Boolean).pop()?.replace(/\.md$/i, '') || '未知出处'

/**
 * 镇长寻人启事：跨居民 / 全文搜索弹窗。
 * 复用成熟 SearchIndex（content/title/tags/theme/fileName 中文分词 + 评分排序），
 * 实时检索小镇全体居民，命中即张榜，点击进居民档案。
 */
export const MayorSearchModal: React.FC<Props> = ({ blocks, onViewResident, onClose }) => {
  const c = colors()
  const searchIndex = useMemo(() => new SearchIndex(), [])
  useEffect(() => {
    if (blocks && blocks.length > 0) searchIndex.buildIndex(blocks)
  }, [blocks, searchIndex])

  const [query, setQuery] = useState('')
  const [matchMode, setMatchMode] = useState<'union' | 'intersection'>('union')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  const results = useMemo(
    () => query.trim() ? searchIndex.search(query, matchMode) : [],
    [query, searchIndex, matchMode]
  )

  return (
    <ModalBackdrop onClose={onClose}>
      <div
        className="hb-modal-content hb-rococo-modal"
        onClick={e => e.stopPropagation()}
        style={{ position: 'relative', maxWidth: '600px', width: '95%', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
      >
        <div style={{ position: 'absolute', top: '4px', left: '4px', right: '4px', bottom: '4px', border: '1px solid var(--hb-rococo-border-fine)', pointerEvents: 'none' }}></div>

        <div style={{ padding: '22px 24px 12px', position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia,"Times New Roman",serif', letterSpacing: '1px' }}>📯 镇长寻人启事</div>
              <div style={{ fontSize: '11px', color: 'var(--hb-rococo-info)', marginTop: '2px' }}>全文检索小镇全体居民 · 共 {blocks.length} 人</div>
            </div>
            <button
              onClick={onClose}
              style={{ fontSize: '18px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--hb-rococo-info)', padding: '4px', transition: 'color 0.2s' }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--hb-rococo-matte-gold)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--hb-rococo-info)')}
            >✖</button>
          </div>
        </div>
        <div style={{ height: '3px', background: 'linear-gradient(90deg, var(--hb-rococo-border-fine) 0%, var(--hb-rococo-matte-gold) 50%, var(--hb-rococo-border-fine) 100%)' }}></div>

        <div style={{ padding: '16px 24px', overflowY: 'auto' }}>
          <input
            ref={inputRef}
            type="text"
            placeholder="🔍 输入关键词寻人（正文 / 标题 / 标签 / 出处…）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') onClose() }}
            style={{
              width: '100%', padding: '10px 14px', borderRadius: '8px',
              border: '1px solid var(--hb-rococo-border-fine)',
              background: 'var(--hb-rococo-info-bg)', color: 'var(--hb-rococo-plum-ink)',
              fontSize: '14px', boxSizing: 'border-box',             outline: 'none',
            }}
          />

          {query.trim().split(/\s+/).filter(Boolean).length > 1 && (
            <div style={{ display: 'flex', gap: '2px', margin: '8px 2px 0' }}>
              {([
                { m: 'union', label: '并集 OR' },
                { m: 'intersection', label: '交集 AND' },
              ] as const).map(opt => (
                <button
                  key={opt.m}
                  onClick={() => setMatchMode(opt.m)}
                  style={{
                    fontSize: '11px', fontWeight: 600, cursor: 'pointer', padding: '3px 10px', borderRadius: '7px',
                    border: '1px solid var(--hb-rococo-border-fine)',
                    backgroundColor: matchMode === opt.m ? 'var(--hb-rococo-matte-gold)' : 'transparent',
                    color: matchMode === opt.m ? '#fff' : 'var(--hb-rococo-info)',
                  }}
                >{opt.label}</button>
              ))}
            </div>
          )}

          {query.trim().split(/\s+/).filter(Boolean).length > 1 && (
            <div style={{ display: 'flex', gap: '6px', margin: '10px 2px 0' }}>
              <span style={{ fontSize: '11px', color: 'var(--hb-rococo-info)', alignSelf: 'center' }}>多词匹配</span>
              <button
                onClick={() => setMatchMode('union')}
                style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '8px', cursor: 'pointer', border: '1px solid var(--hb-rococo-border-fine)', background: matchMode === 'union' ? 'var(--hb-rococo-matte-gold)' : 'transparent', color: matchMode === 'union' ? '#fff' : 'var(--hb-rococo-info)' }}
              >并集 OR</button>
              <button
                onClick={() => setMatchMode('intersection')}
                style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '8px', cursor: 'pointer', border: '1px solid var(--hb-rococo-border-fine)', background: matchMode === 'intersection' ? 'var(--hb-rococo-matte-gold)' : 'transparent', color: matchMode === 'intersection' ? '#fff' : 'var(--hb-rococo-info)' }}
              >交集 AND</button>
            </div>
          )}

          <div style={{ fontSize: '11px', color: 'var(--hb-rococo-info)', margin: '10px 2px' }}>
            {query.trim() ? `寻得 ${results.length} 位居民应榜` : '输入关键词，镇长即刻为你张榜寻人'}
          </div>

          {query.trim() && results.length === 0 && (
            <div style={{ color: c.textMuted, padding: '30px', textAlign: 'center', fontSize: '13px' }}>无人应榜，换个词试试？</div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {results.map(b => (
              <div
                key={b.id}
                onClick={() => { onViewResident(b); onClose() }}
                style={{
                  padding: '12px 14px', borderRadius: '12px', cursor: 'pointer',
                  background: 'var(--hb-rococo-info-bg)', border: '1px solid var(--hb-rococo-border-fine)',
                  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                }}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 3px 10px rgba(139,115,85,0.18)' }}
                onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
              >
                <div style={{ fontSize: '14px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {nameOf(b)}
                </div>
                <div style={{ fontSize: '10px', color: c.textMuted, marginTop: '3px' }}>📍 出自《{homeOf(b)}》</div>
                <div style={{
                  fontSize: '12px', color: 'var(--hb-rococo-plum-ink)', marginTop: '6px', lineHeight: 1.5,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {previewOf(b) || '（无正文）'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  )
}
