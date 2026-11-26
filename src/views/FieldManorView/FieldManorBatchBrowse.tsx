import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { HighlightBlock } from '../../types'
import { Notice } from 'obsidian'
import { ProgressBar } from '../../components/gamification/ProgressBar'

export interface BatchBrowsePill { text: string; tone?: 'fresh' | 'ripe' | 'picked' | 'neutral' }
export interface BatchBrowseOp {
  label: string
  onClick: () => void
  primary?: boolean
  danger?: boolean
  ghost?: boolean
  autoNext?: boolean
}

interface Props {
  // market = 集市「引用素材池」批量翻阅（两池制：⚡已标记计划引用 / 📋 待选去处）
  mode: 'field' | 'pasture' | 'market'
  blocks: HighlightBlock[]
  getPills: (b: HighlightBlock) => BatchBrowsePill[]
  getOps: (b: HighlightBlock) => BatchBrowseOp[]
  // 兼容旧调用处：filterFn(b) 或 filterFn(b, key)；配合 filterOptions 显示筛选下拉
  filterFn: (b: HighlightBlock, k?: string) => boolean
  filterOptions?: { key: string; label: string }[]
  directions?: string[]
  activeDir?: string | null
  onAssignDirection: (blockId: string, dir: string) => void
  onClose: () => void
  skippedIds?: string[]
  onToggleSkip?: (id: string) => void | Promise<void>
}

const PRESETS = [10, 20, 50, 100]

// 各模式展示名：market = 集市引用素材池
const MODE_LABEL: Record<'field' | 'pasture' | 'market', string> = {
  field: '田野（收件箱）',
  pasture: '复筛（良田）',
  market: '引用素材池（集市）',
}
const MODE_TAG: Record<'field' | 'pasture' | 'market', string> = {
  field: '🌱 田野',
  pasture: '📋 良田',
  market: '🛒 集市',
}

// 智能截断：保留语义段落，超长显示滚动
function snippet(text: string, max = 220): { shown: string; overflow: boolean } {
  if (text.length <= max) return { shown: text, overflow: false }
  // 尝试在句子边界截断
  let cut = text.slice(0, max)
  const lastPunc = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('\n'), cut.lastIndexOf('！'), cut.lastIndexOf('？'))
  if (lastPunc > max * 0.5) cut = cut.slice(0, lastPunc + 1)
  return { shown: cut, overflow: true }
}

function BlockCard({
  block,
  idx,
  total,
  pills,
  ops,
  expanded,
  onToggleExpand,
  doneNote,
  skipped,
  onSkip,
  onOpClick,
}: {
  block: HighlightBlock
  idx: number
  total: number
  pills: BatchBrowsePill[]
  ops: BatchBrowseOp[]
  expanded: boolean
  onToggleExpand: () => void
  doneNote: string | null
  skipped: boolean
  onSkip: () => void
  onOpClick: (op: BatchBrowseOp) => void
}) {
  const { shown, overflow } = useMemo(() => snippet(block.content || ''), [block.content])
  const isLong = (block.content || '').length > 220
  return (
    <div className={'bb-card' + (skipped ? ' bb-card--skipped' : '')}>
      <div className='bb-card__top'>
        <span className='bb-card__idx'>{idx + 1}<span className='bb-card__idxsep'>/</span>{total}</span>
        <div className='bb-card__pills'>
          {pills.map((p, i) => (
            <span key={i} className={'bb-pill bb-pill--' + (p.tone || 'neutral')}>{p.text}</span>
          ))}
          {skipped && <span className='bb-pill bb-pill--skip'>⏭ 稍后</span>}
        </div>
      </div>

      <div className='bb-card__title' title={block.title || block.content?.slice(0, 40) || '（无标题）'}>
        {block.title || block.content?.slice(0, 40) || '（无标题）'}
      </div>

      <div className={'bb-card__body' + (expanded ? ' bb-card__body--expanded' : '')}>
        {expanded ? (block.content || '（空内容）') : shown}
      </div>
      {(overflow || isLong) && (
        <button className='bb-link' onClick={onToggleExpand}>{expanded ? '收起 ▲' : `展开（${(block.content || '').length} 字）▼`}</button>
      )}

      {doneNote && <div className='bb-donenote'>✅ {doneNote}</div>}

      <div className='bb-card__ops'>
        {ops.map((op, i) => (
          <button
            key={i}
            className={
              'bb-btn' +
              (op.primary ? ' bb-btn--primary' : '') +
              (op.danger ? ' bb-btn--danger' : '') +
              (op.ghost ? ' bb-btn--ghost' : '')
            }
            onClick={() => onOpClick(op)}
          >
            <span className='bb-btn__key'>{i + 1}</span>
            {op.label}
          </button>
        ))}
        <button className='bb-btn bb-btn--ghost bb-btn--skip' onClick={onSkip}>
          <span className='bb-btn__key'>S</span>{skipped ? '取消稍后' : '稍后'}
        </button>
      </div>
    </div>
  )
}

export default function FieldManorBatchBrowse({
  mode,
  blocks,
  getPills,
  getOps,
  filterFn,
  filterOptions,
  directions,
  activeDir,
  onAssignDirection,
  onClose,
  skippedIds = [],
  onToggleSkip,
}: Props) {
  const [stage, setStage] = useState<'config' | 'review'>('config')
  const [count, setCount] = useState(20)
  // C：「稍后」回看开关 —— 打开后只看本轮标了「稍后」的卡
  const [onlySkipped, setOnlySkipped] = useState(false)
  const [selKey, setSelKey] = useState<string>(filterOptions && filterOptions.length > 0 ? filterOptions[0].key : 'all')
  const allFiltered = useMemo(
    () => blocks.filter((b) => filterFn(b, filterOptions ? selKey : undefined)),
    [blocks, filterFn, filterOptions, selKey]
  )
  const [idx, setIdx] = useState(0)
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set())
  const [skipped, setSkipped] = useState<Set<string>>(new Set(skippedIds))
  // C：只看稍后 → 候选过滤为「本轮标了稍后」的卡（必须在 skipped 声明之后，避免 TDZ）
  const baseList = useMemo(
    () => (onlySkipped ? allFiltered.filter((b) => skipped.has(b.id)) : allFiltered),
    [allFiltered, onlySkipped, skipped]
  )
  const list = useMemo(() => baseList.slice(0, count), [baseList, count])
  const [doneOps, setDoneOps] = useState<Map<string, string>>(new Map())
  const [dirInput, setDirInput] = useState('')
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // 移动端检测：全屏 + 手势翻页
  const isMobileRef = useRef(
    typeof window !== 'undefined' && window.matchMedia('(max-width:600px)').matches
  )
  const touchRef = useRef<{ x: number; y: number; t: number; active: boolean }>({ x: 0, y: 0, t: 0, active: false })
  const [isSwiping, setIsSwiping] = useState(false)

  // 缓存当前块 ops 以便键盘快捷触发（必须置于所有 useEffect/useCallback 之前，避免闭包 TDZ）
  const opsCache = useRef<Record<string, BatchBrowseOp[]>>({})

  useEffect(() => {
    if (stage === 'review' && scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [idx, stage])

  const go = useCallback((d: number) => {
    setIdx((i) => {
      const n = Math.min(Math.max(i + d, 0), list.length - 1)
      return n
    })
  }, [list.length])

  // 执行操作后记录回执并自动下一张
  const wrapOp = useCallback((op: BatchBrowseOp) => {
    op.onClick()
    const b = list[idx]
    if (b) {
      setDoneOps((m) => { const n = new Map(m); n.set(b.id, op.label.replace(/^[↩🌾🧺🗄🗑✏ ]+/, '').trim()); return n })
      if (op.autoNext !== false) {
        setTimeout(() => go(1), 180)
      }
    }
  }, [list, idx, go])

  // 触控滑动翻页：水平滑动超过阈值且非纵向滚动时切换；避免误触按钮
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (!isMobileRef.current) return
    const t = e.touches[0]
    touchRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), active: true }
  }, [])

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isMobileRef.current || !touchRef.current.active) return
    const t = e.touches[0]
    const dx = t.clientX - touchRef.current.x
    const dy = t.clientY - touchRef.current.y
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
      if (!isSwiping) setIsSwiping(true)
    }
  }, [isSwiping])

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!isMobileRef.current || !touchRef.current.active) return
    const ch = e.changedTouches[0]
    const dx = ch.clientX - touchRef.current.x
    const dy = ch.clientY - touchRef.current.y
    const dt = Date.now() - touchRef.current.t
    touchRef.current.active = false
    if (isSwiping) setIsSwiping(false)
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 800) {
      go(dx < 0 ? 1 : -1)
    }
  }, [go, isSwiping])

  const toggleExpand = useCallback((id: string) => {
    setExpandedSet((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }, [])

  const toggleSkip = useCallback((id: string) => {
    let added = false
    setSkipped((s) => {
      const n = new Set(s)
      if (n.has(id)) { n.delete(id) } else { n.add(id); added = true }
      return n
    })
    void onToggleSkip?.(id)
    if (added) setTimeout(() => go(1), 180)
  }, [go, onToggleSkip])

  const assignDir = useCallback((id: string, dir: string) => {
    onAssignDirection(id, dir)
    const b = list[idx]
    if (b && b.id === id) {
      setDoneOps((m) => { const n = new Map(m); n.set(b.id, '标记方向「' + dir + '」'); return n })
      setTimeout(() => go(1), 180)
    }
  }, [list, idx, onAssignDirection, go])

  useEffect(() => {
    if (stage !== 'review') return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      const b = list[idx]
      if (!b) return
      switch (e.key) {
        case 'ArrowLeft': e.preventDefault(); go(-1); break
        case 'ArrowRight':
        case ' ':
        case 'j': e.preventDefault(); go(1); break
        case 'k': e.preventDefault(); go(-1); break
        case 'e': case 'E': e.preventDefault(); toggleExpand(b.id); break
        case 's': case 'S': e.preventDefault(); toggleSkip(b.id); break
        default:
          if (/^[1-9]$/.test(e.key)) {
            const op = opsCache.current[b.id]?.[Number(e.key) - 1]
            if (op) { e.preventDefault(); wrapOp(op) }
          }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stage, list, idx, go, toggleExpand, toggleSkip, wrapOp])

  useEffect(() => {
    const m: Record<string, BatchBrowseOp[]> = {}
    for (const b of list) m[b.id] = getOps(b)
    opsCache.current = m
  }, [list, getOps])

  const progress = list.length ? ((idx + 1) / list.length) * 100 : 0
  const cur = list[idx]

  if (stage === 'config') {
    const preview = allFiltered.slice(0, 3)
    return (
      <div className='bb'>
        <div className='bb__config'>
          <div className='bb__config-head'>
            <h3>批量翻阅 · {MODE_LABEL[mode]}</h3>
            <button className='bb-x' onClick={onClose} aria-label='关闭'>✕</button>
          </div>
          <p className='bb__config-sub'>从 {allFiltered.length} 个候选中挑选本次要过的数量，沉浸式逐张处理。</p>

          {filterOptions && filterOptions.length > 0 && (
            <div className='bb__filter'>
              <span className='bb__filter-label'>筛选</span>
              <div className='bb__filter-list'>
                {filterOptions.map((o) => (
                  <button
                    key={o.key}
                    className={'bb__filter-chip' + (selKey === o.key ? ' is-active' : '')}
                    onClick={() => { setSelKey(o.key); setIdx(0) }}
                  >{o.label}</button>
                ))}
              </div>
            </div>
          )}
          {skipped.size > 0 && (
            <div className='bb__filter'>
              <span className='bb__filter-label'>稍后</span>
              <div className='bb__filter-list'>
                <button
                  className={'bb__filter-chip' + (onlySkipped ? ' is-active' : '')}
                  onClick={() => { setOnlySkipped(!onlySkipped); setIdx(0) }}
                  title='只看本轮标了「稍后」的卡，便于回头处理'
                >⏭ 只看稍后（{skipped.size}）</button>
                {onlySkipped && (
                  <button className='bb__filter-chip' onClick={() => { setOnlySkipped(false); setIdx(0) }}>← 返回全部</button>
                )}
              </div>
            </div>
          )}
          <div className='bb__presets'>
            {PRESETS.map((n) => (
              <button
                key={n}
                className={'bb__preset' + (count === n ? ' is-active' : '') + (n > allFiltered.length ? ' is-disabled' : '')}
                disabled={n > allFiltered.length}
                onClick={() => setCount(n)}
              >{n}</button>
            ))}
            <button
              className={'bb__preset' + (count === allFiltered.length ? ' is-active' : '')}
              onClick={() => setCount(allFiltered.length)}
            >全部 {allFiltered.length}</button>
          </div>

          {preview.length > 0 && (
            <div className='bb__preview'>
              <div className='bb__preview-title'>预览（前 {preview.length} 张）</div>
              {preview.map((b, i) => (
                <div key={b.id || i} className='bb__preview-card'>
                  <div className='bb__preview-idx'>{i + 1}</div>
                  <div className='bb__preview-body'>
                    <div className='bb__preview-t'>{b.title || b.content?.slice(0, 30) || '（无标题）'}</div>
                    <div className='bb__preview-c'>{(b.content || '').slice(0, 70)}…</div>
                  </div>
                </div>
              ))}
              {allFiltered.length > 3 && <div className='bb__preview-more'>…还有 {allFiltered.length - 3} 张</div>}
            </div>
          )}

          <div className='bb__config-foot'>
            <button className='bb-btn bb-btn--ghost' onClick={onClose}>取消</button>
            <button
              className='bb-btn bb-btn--primary'
              disabled={allFiltered.length === 0}
              onClick={() => { setIdx(0); setStage('review') }}
            >开始翻阅（{Math.min(count, allFiltered.length)} 张）</button>
          </div>
        </div>
      </div>
    )
  }

  // review 阶段
  // 三个入口统一标「引用方向」（都用 directionTags + handleAssignDirection），
  // 避免农场原本显示「主题方向」却写入引用方向造成歧义
  const dirTitle = '标记引用方向'
  return (
    <div className='bb'>
      <div className={'bb__review' + (isSwiping ? ' is-swiping' : '')}>
        <div className='bb__bar'>
          <button className='bb-bar-btn' onClick={() => setStage('config')} title='返回配置'>‹ 配置</button>
          <ProgressBar
            trackClassName='bb__progress'
            fillClassName='bb__progress-fill'
            value={progress}
            max={100}
            title={'第 ' + (idx + 1) + ' / ' + list.length + ' 张'}
            ariaLabel={'第 ' + (idx + 1) + ' / ' + list.length + ' 张'}
          >
            <span className='bb__progress-txt'>{idx + 1} / {list.length}</span>
          </ProgressBar>
          <button className='bb-x' onClick={onClose} aria-label='关闭'>✕</button>
        </div>

        <div className='bb__meta'>
          <span className='bb__mode'>{MODE_TAG[mode]} · 已处理 {doneOps.size} · 稍后 {skipped.size}{onlySkipped ? ' · 只看稍后' : ''}</span>
          <span className='bb__hint'>← → / 空格 翻页 · E 展开 · 1-9 操作 · S 稍后</span>
        </div>

        <div
          className='bb__scroll'
          ref={scrollRef}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          {cur ? (
            <BlockCard
              block={cur}
              idx={idx}
              total={list.length}
              pills={getPills(cur)}
              ops={getOps(cur)}
              expanded={expandedSet.has(cur.id)}
              onToggleExpand={() => toggleExpand(cur.id)}
              doneNote={doneOps.get(cur.id) || null}
              skipped={skipped.has(cur.id)}
              onSkip={() => toggleSkip(cur.id)}
              onOpClick={(op) => wrapOp(op)}
            />
          ) : (
            <div className='bb-empty'>没有符合筛选条件的块。</div>
          )}
        </div>

        {directions && directions.length > 0 && (
        <div className='bb__dir'>
          <div className='bb__dir-head'>
            <span className='bb__dir-title'>{dirTitle}</span>
            <span className='bb__dir-tip'>点击方向名即可标记当前块 · 当前：{activeDir || '无'}</span>
          </div>
          <div className='bb__dir-list'>
            {directions.map((d) => (
              <button
                key={d}
                className={'bb__dir-chip' + (activeDir === d ? ' is-active' : '')}
                onClick={() => cur && assignDir(cur.id, d)}
              >{d}</button>
            ))}
          </div>
          <div className='bb__dir-add'>
            <input
              className='bb__dir-input'
              value={dirInput}
              placeholder='新建方向后回车标记当前块'
              onChange={(e) => setDirInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && dirInput.trim() && cur) {
                  assignDir(cur.id, dirInput.trim())
                  setDirInput('')
                }
              }}
            />
          </div>
        </div>
        )}

        {list.length > 0 && idx === list.length - 1 && (
          <div className='bb__summary'>
            <div className='bb__summary-txt'>🎉 本轮结束 · 共 {list.length} 张 · 已处理 {doneOps.size} · 稍后 {skipped.size}</div>
            <div className='bb__summary-ops'>
              {skipped.size > 0 && (
                <button className='bb-btn bb-btn--primary' onClick={() => { setOnlySkipped(true); setIdx(0) }}>⏭ 继续处理稍后（{skipped.size}）</button>
              )}
              <button className='bb-btn bb-btn--ghost' onClick={onClose}>结束</button>
            </div>
          </div>
        )}
        <div className='bb__swipehint'>← 左右滑动翻页 · 轻点按钮操作 →</div>
      </div>
    </div>
  )
}
