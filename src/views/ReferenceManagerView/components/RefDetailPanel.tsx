import React from 'react'
import { HighlightBlockCard } from '../../../components/HighlightBlockCard'
import { LinkIcon, CopyIcon, CheckIcon, StarIcon, ArrowRightIcon } from '../../../components/Icons'
import { getHeatColor } from '../utils/referenceHeat'
import { EgoRow } from './EgoRow'
import { safeTags } from '../../../core/schemaGuards'

interface RefDetailPanelProps {
  app: any
  isMobile?: boolean
  selectedBlock: any
  blockReferences: Record<string, any[]>
  blockHeat: Record<string, number>
  copiedId: string | null
  handleCopy: (id: string) => void
  onToggleFavorite?: (id: string) => void
  onEdit?: (b: any) => void
  onLocateToSidebar?: (id: string) => void
  onRate?: (id: string, rating: number) => void
  tagColors: Record<string, string>
  themes?: { name: string; color: string }[]
  showRelativeTime?: boolean
  searchText: string
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  onSelectBlock: (b: any) => void
  onClearSelection: () => void
  referenceSources: { name: string; count: number }[]
  refContexts: Record<string, string>
  refGraph: { inMap: Record<string, string[]>; out: Record<string, string[]> }
  blocks: any[]
  calculateMutationRate: (b: any) => number
  calculateGeneticSimilarity: (a: any, b?: string) => number
  getDescendants: (b: any) => any[]
  pairwiseSimilarity: (a: any, b: any) => number
  similarLoading: boolean
  similarBlocks: { block: any; score: number }[]
  onFindSimilar: () => void
}

export function RefDetailPanel(props: RefDetailPanelProps) {
  const {
    app, isMobile, selectedBlock, blockReferences, blockHeat, copiedId, handleCopy,
    onToggleFavorite, onEdit, onRate, onLocateToSidebar, tagColors, themes, showRelativeTime,
    searchText, onNavigate, onSelectBlock, onClearSelection, referenceSources, refContexts,
    refGraph, blocks, calculateMutationRate, calculateGeneticSimilarity, getDescendants,
    pairwiseSimilarity, similarLoading, similarBlocks, onFindSimilar
  } = props

  /**
   * HB-17（2026-11-12）：把「引用关系图 / 知识谱系」两处数据先算出来，空就只留一行说明。
   *
   * 用户看到的「几乎全是 0」不是死编码，而是**两个口径不同**：
   *  - 上面「引用位置」= 任意笔记（含普通正文）里引用这个块 → 常有大数字；
   *  - 这里的入链 / 出链 = **只算高亮块正文里互相 [[hl-xxx]] 引用** → 大多数块确实是 0。
   * 以前不管有没有数据都画一整张卡（两行「0 / 无」），既占地方又像坏了，所以改成：
   * 有数据才画图，没数据就给「为什么是 0 + 怎么连起来」。
   */
  const inIds = refGraph.inMap[selectedBlock.id] || []
  const outIds = refGraph.out[selectedBlock.id] || []
  const egoTotal = inIds.length + outIds.length
  const descendants = getDescendants(selectedBlock)
  const updateCount = Number(selectedBlock.updateCount ?? 0)

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      backgroundColor: 'var(--background-secondary)',
      minWidth: isMobile ? '100%' : '320px',
      maxWidth: isMobile ? '100%' : '500px',
      flex: 1,
      borderLeft: !isMobile ? '1px solid var(--background-modifier-border)' : 'none',
      borderRadius: isMobile ? '0 0 16px 16px' : '0 16px 16px 0'
    }}>
      {/* 头部 */}
      <div style={{
        padding: isMobile ? '12px 16px' : '10px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: 'var(--background-primary)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '10px', backgroundColor: '#5fa88a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LinkIcon size={16} style={{ color: 'white' }} />
          </div>
          <div>
            <span style={{ fontSize: isMobile ? '15px' : '14px', fontWeight: 600, color: 'var(--text-normal)' }}>引用详情</span>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {blockReferences[selectedBlock.id]?.length || 0} 次引用 · 🔥 热度 <span style={{ color: getHeatColor(blockHeat[selectedBlock.id] || 0), fontWeight: 600 }}>{blockHeat[selectedBlock.id] || 0}</span>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button onClick={() => handleCopy(selectedBlock.id)} title="复制块ID" style={{ padding: '8px', borderRadius: '8px', backgroundColor: 'var(--background-modifier-hover)', border: 'none', cursor: 'pointer', color: copiedId === selectedBlock.id ? '#5fa88a' : 'var(--text-muted)' }}>
            {copiedId === selectedBlock.id ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
          </button>
          {onToggleFavorite && (
            <button onClick={() => onToggleFavorite(selectedBlock.id)} title={selectedBlock.isFavorite ? '取消收藏' : '收藏'} style={{ padding: '8px', borderRadius: '8px', backgroundColor: selectedBlock.isFavorite ? 'rgba(199,154,58,0.12)' : 'var(--background-modifier-hover)', border: 'none', cursor: 'pointer', color: selectedBlock.isFavorite ? '#c79a3a' : 'var(--text-muted)' }}>
              <StarIcon size={16} />
            </button>
          )}
          {onEdit && (
            <button onClick={() => onEdit(selectedBlock)} title="编辑" style={{ padding: '8px', borderRadius: '8px', backgroundColor: 'var(--background-modifier-hover)', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
            </button>
          )}
          {onLocateToSidebar && (
            <button onClick={() => onLocateToSidebar(selectedBlock.id)} title="定位到侧栏" style={{ padding: '8px', borderRadius: '8px', backgroundColor: 'var(--background-modifier-hover)', border: 'none', cursor: 'pointer', color: 'var(--color-accent)' }}>📍</button>
          )}
        </div>
      </div>

      {/* 内容区域 */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isMobile ? '16px' : '14px' }}>
        <HighlightBlockCard
          app={app}
          block={selectedBlock}
          onCopy={() => handleCopy(selectedBlock.id)}
          onNavigate={() => onNavigate(selectedBlock.filePath, selectedBlock.lineNumber || 0, selectedBlock.id)}
          onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(selectedBlock.id) : undefined}
          onEdit={onEdit ? () => onEdit(selectedBlock) : undefined}
          onRate={onRate ? (r) => onRate(selectedBlock.id, r) : undefined}
          tagColors={tagColors}
          themes={themes}
          isMobile={isMobile}
          showRelativeTime={showRelativeTime}
          highlightSearchTerm={searchText}
        />

        {/* 引用列表 */}
        <div style={{ marginTop: '16px' }}>
          <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-muted)', marginBottom: '12px', fontWeight: 500 }}>引用位置</div>
          {referenceSources.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
              {referenceSources.map(s => (
                <span key={s.name} style={{ fontSize: '11px', color: 'var(--text-muted)', backgroundColor: 'var(--background-modifier-hover)', padding: '2px 8px', borderRadius: '8px' }}>📂 {s.name} ×{s.count}</span>
              ))}
            </div>
          )}
          {blockReferences[selectedBlock.id]?.length && blockReferences[selectedBlock.id]!.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {blockReferences[selectedBlock.id]!.map((ref, index) => {
                // HB-07：条目原本三行，而 Obsidian 给所有 button 写死 height:30px，
                // 第三行路径溢出压到下一个条目上（用户截图：条目①路径与条目②标题叠字）。
                // 修法：改两行结构 + title 兜底完整来源（HB-16），并在 CSS 里显式放开高度。
                const ctxText = refContexts[`${ref.filePath}:${ref.lineNumber}`]
                const fullTitle = `${ref.filePath} · 第 ${ref.lineNumber} 行${ctxText ? '\n' + ctxText : ''}`
                return (
                  <button
                    key={`${ref.filePath}-${ref.lineNumber}-${index}`}
                    className="hb-ref-source-item"
                    title={fullTitle}
                    aria-label={fullTitle}
                    onClick={() => { onNavigate(ref.filePath, ref.lineNumber, undefined, selectedBlock!.id); if (isMobile) onClearSelection() }}
                    style={{ width: '100%', display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px', backgroundColor: 'var(--background-primary)', border: 'none', borderRadius: '8px', cursor: 'pointer', textAlign: 'left', boxShadow: '0 2px 6px rgba(0,0,0,0.03)' }}
                  >
                    <div style={{ width: '28px', height: '28px', flexShrink: 0, borderRadius: '8px', backgroundColor: '#5fa88a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: '12px', fontWeight: 600 }}>{index + 1}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-normal)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ref.filePath.split('/').pop()}</div>
                      {/* HB-16（2026-11-12）：第二行原来放「第 N 行」，等于把一行的宽度花在行号上；
                          改成引用处的原文摘录（单行省略），行号挪到右侧小字。
                          路径不进列表（完整路径 + 行号 + 上下文都在 title 里，长按/悬停可查）。 */}
                      <div
                        style={{
                          fontSize: 12,
                          color: ctxText ? 'var(--text-muted)' : 'var(--text-faint)',
                          marginTop: 2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontStyle: ctxText ? 'normal' : 'italic',
                        }}
                      >{ctxText || '（没读到该行内容，点开看原文）'}</div>
                    </div>
                    <span style={{ fontSize: 10, color: 'var(--text-faint)', flexShrink: 0, marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>L{ref.lineNumber}</span>
                    <ArrowRightIcon size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  </button>
                )
              })}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '30px', backgroundColor: 'var(--background-primary)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)' }}>
              <div style={{ fontSize: '24px', marginBottom: '8px' }}>🔗</div>
              <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>暂无引用</div>
            </div>
          )}
        </div>

        {/* 出链 */}
        <div style={{ marginTop: '16px' }}>
          <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-muted)', marginBottom: '12px', fontWeight: 500 }}>本块引用了谁</div>
          {(() => {
            const outIds = refGraph.out[selectedBlock.id] || []
            if (outIds.length === 0) return <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>本块暂未引用其他高亮块</div>
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {outIds.map(id => {
                  const b = blocks.find(x => x.id === id)
                  if (!b) return null
                  return (
                    <div key={id} onClick={() => onSelectBlock(b)} style={{ cursor: 'pointer', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(b.title ?? '') || String(b.content || '').substring(0, 24) || '未命名'}{String(b.content || '').length > 24 && '…'}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '1px' }}><span style={{ color: getHeatColor(blockHeat[b.id] || 0), fontWeight: 600 }}>🔥 {blockHeat[b.id] || 0}</span> · {(b.tags || []).length > 0 ? '#' + (b.tags || []).slice(0, 2).join(' #') : '无标签'}</div>
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>

        {/* ego 图（HB-17：只算块 ↔ 块的互引，空时不画大卡片） */}
        <div style={{ marginTop: '16px' }}>
          <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-muted)', marginBottom: '6px', fontWeight: 500 }}>引用关系图</div>
          <div style={{ fontSize: '11px', color: 'var(--text-faint)', marginBottom: '10px', lineHeight: 1.5 }}>
            只算「高亮块 ↔ 高亮块」的互相引用；笔记正文里引用它（见上面「引用位置」）不算在内。
          </div>
          {egoTotal === 0 ? (
            <div className="hb-ref-empty-line">
              <div>还没有高亮块互相引用它（入 0 / 出 0）。</div>
              <div className="hb-ref-empty-sub">
                想连起来：把另一块的块 ID 粘进本块正文，或把本块 ID 粘到别的块里。
              </div>
              <button className="hb-ref-empty-action" onClick={() => handleCopy(selectedBlock.id)}>📋 复制本块 ID</button>
            </div>
          ) : (
            <div style={{ padding: '14px', backgroundColor: 'var(--background-primary)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '12px', padding: '6px 14px', borderRadius: '14px', background: '#5fa88a', color: 'white', fontWeight: 600, maxWidth: '90%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={String(selectedBlock.title ?? '') || String(selectedBlock.content || '').substring(0, 40)}>
                  {String(selectedBlock.title ?? '') || String(selectedBlock.content || '').substring(0, 20) || '未命名'}{String(selectedBlock.content || '').length > 20 && '…'}
                </span>
              </div>
              <EgoRow label="← 被引用" color="#7aa0d4" ids={inIds} blocks={blocks} onPick={onSelectBlock} isMobile={isMobile} />
              <EgoRow label="引用 →" color="#c79a3a" ids={outIds} blocks={blocks} onPick={onSelectBlock} isMobile={isMobile} />
            </div>
          )}
        </div>

        {/* 知识谱系（HB-17：无后代时不画「0% 相似度 + 空列表」，改为说明它是怎么算的） */}
        <div style={{ marginTop: '16px' }}>
          <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-muted)', marginBottom: '6px', fontWeight: 500 }}>知识谱系</div>
          <div style={{ fontSize: '11px', color: 'var(--text-faint)', marginBottom: '10px', lineHeight: 1.5 }}>
            看这个块「活得怎么样」：改得多不多、存在多久、有没有块引用它。
          </div>
          <div style={{ padding: '14px', backgroundColor: 'var(--background-primary)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>变异率</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: calculateMutationRate(selectedBlock) > 0.5 ? '#d98c8c' : '#5fa88a' }}>{Math.round(calculateMutationRate(selectedBlock) * 100)}%</div>
              </div>
              {descendants.length > 0 && (
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>后代相似度</div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#7aa0d4' }}>{Math.round(calculateGeneticSimilarity(selectedBlock) * 100)}%</div>
                </div>
              )}
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>存在天数</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-normal)' }}>{Math.round((Date.now() - new Date(selectedBlock.createdAt).getTime()) / (1000 * 60 * 60 * 24))}</div>
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', paddingTop: '8px', borderTop: '1px solid var(--background-modifier-border)', lineHeight: 1.6 }}>
              {updateCount === 0
                ? <span>尚未记录到修改 —— 编辑过这个块之后，这里才开始统计「改得多不多」。</span>
                : calculateMutationRate(selectedBlock) > 0.5
                  ? <span style={{ color: '#d98c8c' }}>⚠️ 高变异率：改过 {updateCount} 次，内容一直在变</span>
                  : <span>✓ 稳定：改过 {updateCount} 次，改动频率不高</span>}
            </div>
            <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--background-modifier-border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>后代（被引用）</span>
                <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '8px', backgroundColor: 'var(--background-secondary)', color: 'var(--text-muted)' }}>{descendants.length}</span>
              </div>
              {descendants.length === 0 ? (
                <div style={{ fontSize: '11px', color: 'var(--text-faint)', lineHeight: 1.6 }}>
                  还没有高亮块引用它。和上面「引用位置」是两回事：那里算任何笔记的引用，这里只算高亮块之间的引用。
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {descendants.map(d => (
                    <div key={d.id} onClick={() => onSelectBlock(d)} style={{ cursor: 'pointer', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '2px' }}>{String(d.title ?? '') || String(d.content || '').substring(0, 24) || '未命名'}{String(d.content || '').length > 24 && '…'}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', gap: '8px' }}>
                        <span>相似度 {(Math.round(calculateGeneticSimilarity(selectedBlock, d.id) * 100))}%</span>
                        {(d.tags || []).length > 0 && <span>#{(d.tags || []).slice(0, 2).join(' #')}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 孪生/相似块 */}
        <div style={{ marginTop: '16px' }}>
          <div style={{ fontSize: isMobile ? '14px' : '13px', color: 'var(--text-muted)', marginBottom: '12px', fontWeight: 500, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>孪生 / 相似块</span>
            <button onClick={onFindSimilar} style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '8px', border: '1px solid var(--background-modifier-border)', backgroundColor: 'var(--background-modifier-hover)', color: 'var(--text-normal)', cursor: 'pointer' }}>
              {similarLoading ? '计算中…' : (similarBlocks.length ? '重新查找' : '查找相似块')}
            </button>
          </div>
          {similarBlocks.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>{similarLoading ? '正在比对…' : '点击「查找相似块」发现内容或标签相近的块'}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {similarBlocks.map(({ block, score }) => (
                <div key={block.id} onClick={() => onSelectBlock(block)} style={{ cursor: 'pointer', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>{String(block.title ?? '') || String(block.content || '').substring(0, 24) || '未命名'}{String(block.content || '').length > 24 && '…'}</div>
                    <span style={{ fontSize: '11px', color: '#c79a3a', marginLeft: '8px', whiteSpace: 'nowrap' }}>相似 {Math.round(score * 100)}%</span>
                  </div>
                  {safeTags(block).length > 0 && <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>#{safeTags(block).slice(0, 3).join(' #')}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
