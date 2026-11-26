import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HighlightBlock } from '../../types'
import { ProgressBar } from '../gamification/ProgressBar'
import {
  computeInboxStats,
  computeInboxDebt,
  filterInboxBlocks,
  INBOX_SCOPE_LABELS,
  INBOX_THEME,
  type InboxScope,
} from '../../core/inboxService'
import { InboxStatsBar } from './InboxStatsBar'
import { InboxDebtPanel } from './InboxDebtPanel'
import { InboxBlockCard, type ThemeOption } from './InboxBlockCard'

export interface InboxModalProps {
  blocks: HighlightBlock[]
  themes: ThemeOption[]
  suggestedTags: string[]
  isMobile?: boolean
  onAssignTheme: (blockId: string, theme: string) => void | Promise<void>
  onOpenThemeManagement: () => void
  onAddTag: (blockId: string, tag: string) => void | Promise<void>
  onJump: (block: HighlightBlock) => void
  onEdit: (block: HighlightBlock) => void
  onCollectAll: () => void | Promise<void>
  onClose: () => void
}

const SCOPES: InboxScope[] = ['unassigned', 'inbox', 'all']

/**
 * 收件箱：把「已创建但还没想好怎么分配」的高亮块集中起来逐张处理。
 * 交互对齐「批量翻阅」：配置/沉浸两段合一 —— 顶部范围切换 + 统计，中间单张卡片，底部主题/标签操作。
 * 分配主题后该块自动出列（不再属于待分配），idx 保持不变即自然指向下一张。
 */
export function InboxModal({
  blocks,
  themes,
  suggestedTags,
  isMobile = false,
  onAssignTheme,
  onOpenThemeManagement,
  onAddTag,
  onJump,
  onEdit,
  onCollectAll,
  onClose,
}: InboxModalProps) {
  const [scope, setScope] = useState<InboxScope>('unassigned')
  const [idx, setIdx] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [doneNotes, setDoneNotes] = useState<Record<string, string>>({})
  const [statsOpen, setStatsOpen] = useState(!isMobile)
  const [debtOpen, setDebtOpen] = useState(false)

  const list = useMemo(() => filterInboxBlocks(blocks, scope), [blocks, scope])
  const stats = useMemo(() => computeInboxStats(blocks, scope), [blocks, scope])
  const fullStats = useMemo(() => computeInboxStats(blocks, 'all'), [blocks])
  // 知识债务：随范围实时计算（O(n) 轻量，不落盘）
  const debt = useMemo(() => computeInboxDebt(blocks, scope), [blocks, scope])

  const jumpById = useCallback(
    (id: string) => {
      const b = blocks.find((x) => x.id === id)
      if (b) onJump(b)
    },
    [blocks, onJump],
  )

  // 分配/出列后列表变短，钳制当前下标，避免停在越界位置
  const curIdx = Math.min(idx, Math.max(list.length - 1, 0))
  const cur = list[curIdx]

  // 记录本次会话处理过的数量（含已出列的块）
  const handledRef = useRef(0)

  const go = useCallback((d: number) => {
    setIdx((i) => Math.min(Math.max(i + d, 0), Math.max(list.length - 1, 0)))
    setExpanded(false)
  }, [list.length])

  const markDone = useCallback((blockId: string, note: string, autoNext = true) => {
    setDoneNotes((m) => ({ ...m, [blockId]: note }))
    handledRef.current += 1
    if (autoNext) setTimeout(() => go(1), 180)
  }, [go])

  const handleAssignTheme = useCallback(
    (blockId: string, theme: string) => {
      void Promise.resolve(onAssignTheme(blockId, theme)).then(() => {
        markDone(blockId, `已分配到「${theme}」`)
      })
    },
    [onAssignTheme, markDone],
  )


  const handleAddTag = useCallback(
    (blockId: string, tag: string) => {
      void Promise.resolve(onAddTag(blockId, tag)).then(() => {
        setDoneNotes((m) => ({ ...m, [blockId]: `已添加标签 #${tag}` }))
      })
    },
    [onAddTag],
  )

  const toggleSkip = useCallback(
    (blockId: string) => {
      let added = false
      setSkipped((s) => {
        const n = new Set(s)
        if (n.has(blockId)) n.delete(blockId)
        else { n.add(blockId); added = true }
        return n
      })
      if (added) setTimeout(() => go(1), 180)
    },
    [go],
  )

  // HZ-36：主题胶囊按「当前列表里的使用频次」倒序 —— 只按 settings.themes 定义顺序取前 2，
  // 高频主题会永远藏在「更多」里。数字快捷键 1–9 也跟这个顺序走，与屏幕显示一致。
  // 必须定义在下面的键盘 effect 之前：effect 的依赖数组在渲染期就会读到它（否则 TDZ）。
  const themesByUsage = useMemo(() => {
    const counts = new Map<string, number>()
    for (const b of blocks) {
      const t = (b as any)?.theme
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    return [...themes].sort((a, b) => (counts.get(b.name) ?? 0) - (counts.get(a.name) ?? 0))
  }, [blocks, themes])

  // 键盘：← → 翻页 / 1-9 分配主题 / E 展开 / O 编辑 / J 跳转 / S 稍后
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (!cur) return
      switch (e.key) {
        case 'ArrowLeft': e.preventDefault(); go(-1); break
        case 'ArrowRight': e.preventDefault(); go(1); break
        case 'e': case 'E': e.preventDefault(); setExpanded((v) => !v); break
        case 'o': case 'O': e.preventDefault(); onEdit(cur); break
        case 'j': case 'J': e.preventDefault(); onJump(cur); break
        case 's': case 'S': e.preventDefault(); toggleSkip(cur.id); break
        default:
          if (/^[1-9]$/.test(e.key)) {
            const t = themesByUsage[Number(e.key) - 1]
            if (t) { e.preventDefault(); handleAssignTheme(cur.id, t.name) }
          }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cur, go, onEdit, onJump, toggleSkip, themesByUsage, handleAssignTheme])

  const progress = list.length ? ((curIdx + 1) / list.length) * 100 : 0

  return (
    <div className="hb-inbox">
      <div className="hb-inbox__head">
        <div className="hb-inbox__title">
          <div className="hb-inbox__title-text">
            <span className="hb-inbox__title-main">📥 收件箱</span>
            <span className="hb-inbox__title-sub">还没想好怎么分配的高亮块</span>
          </div>
          <button
            className="hb-inbox-debt-badge"
            data-level={debt.level}
            onClick={() => setDebtOpen((v) => !v)}
            title="知识债务：积压卡缺主题/标签/标题/评分的量。点开看明细与优先处理项"
          >
            📉 知识债务 {debt.total}
          </button>
        </div>
        <div className="hb-inbox__scopes">
          {SCOPES.map((s) => {
            const n =
              s === 'unassigned' ? fullStats.unassigned : s === 'inbox' ? fullStats.inbox : fullStats.allCount
            return (
              <button
                key={s}
                className={'hb-inbox__scope' + (scope === s ? ' is-active' : '')}
                onClick={() => { setScope(s); setIdx(0); setExpanded(false) }}
              >
                {INBOX_SCOPE_LABELS[s]} <em>{n}</em>
              </button>
            )
          })}
        </div>
      </div>

      <div className="hb-inbox__statsbar">
        <button className="hb-inbox-link" onClick={() => setStatsOpen((v) => !v)}>
          {statsOpen ? '收起统计 ▲' : '展开统计 ▼'}
        </button>
        <span className="hb-inbox__statsum">
          本次已处理 <b>{handledRef.current}</b> · 稍后 <b>{skipped.size}</b>
        </span>
      </div>
      {statsOpen && <InboxStatsBar stats={stats} compact={isMobile} />}
      {debtOpen && <InboxDebtPanel debt={debt} onJumpId={jumpById} />}

      <ProgressBar
        trackClassName="hb-inbox__progress"
        fillClassName="hb-inbox__progress-fill"
        value={progress}
        max={100}
        ariaLabel={'收件箱进度 第 ' + (curIdx + 1) + ' / ' + list.length + ' 张'}
        title={'第 ' + (curIdx + 1) + ' / ' + list.length + ' 张'}
      >
        <span className="hb-inbox__progress-txt">
          {list.length ? `${curIdx + 1} / ${list.length}` : '0 / 0'}
        </span>
      </ProgressBar>

      <div className="hb-inbox__scroll">
        {cur ? (
          <InboxBlockCard
            fm={{
              block: cur,
              idx: curIdx,
              total: list.length,
              themes: themesByUsage,
              suggestedTags,
              expanded,
              doneNote: doneNotes[cur.id] || null,
              skipped: skipped.has(cur.id),
              scope,
              onToggleExpand: () => setExpanded((v) => !v),
              onAssignTheme: (t) => handleAssignTheme(cur.id, t),
              onOpenThemeManagement,
              onAddTag: (t) => handleAddTag(cur.id, t),
              onJump: () => onJump(cur),
              onEdit: () => onEdit(cur),
              onSkip: () => toggleSkip(cur.id),
              onMoveToInbox: () => handleAssignTheme(cur.id, INBOX_THEME),
            }}
          />
        ) : (
          <div className="hb-inbox__empty">
            <div className="hb-inbox__empty-title">🎉 收件箱已清空</div>
            <div className="hb-inbox__empty-sub">
              {scope === 'unassigned'
                ? '没有待分配的高亮块了，所有块都已归入主题。'
                : '当前范围内没有需要处理的高亮块。'}
            </div>
          </div>
        )}
      </div>

      <div className="hb-inbox__foot">
        <button
          className="hb-inbox-btn hb-inbox-btn--ghost"
          onClick={() => void Promise.resolve(onCollectAll())}
          disabled={fullStats.unassigned === 0}
          title="把 md 里无主题后缀（> [!highlight]）的块全部标记为「收件箱」主题"
        >
          📥 一键归入收件箱（{fullStats.unassigned}）
        </button>
        <div className="hb-inbox__foot-right">
          <button className="hb-inbox-btn hb-inbox-btn--ghost" onClick={() => go(-1)} disabled={curIdx <= 0}>
            ← 上一张
          </button>
          <button
            className="hb-inbox-btn hb-inbox-btn--ghost"
            onClick={() => go(1)}
            disabled={curIdx >= list.length - 1}
          >
            下一张 →
          </button>
          <button className="hb-inbox-btn hb-inbox-btn--primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>

      <div className="hb-inbox__hint">← → 翻页 · 1-9 分配主题 · E 展开 · O 编辑 · J 跳转 · S 稍后</div>
    </div>
  )
}
