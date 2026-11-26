// 战线（每日模态）：每日复盘陪伴 + 自动派今日任务 + 自定义任务 + 推进/反推/失守机制。
// 复用收件箱模态的「头部 + 进度条 + 滚动区 + 底部操作」结构，并接入 ErrorBoundary（在 ModalControllers 包裹）。
import React, { useEffect, useMemo, useState } from 'react'
import { App } from 'obsidian'
import { HighlightBlock } from '../../types'
import { ProgressBar } from '../gamification/ProgressBar'
import { getMemoryService } from '../../services/memoryService'
import {
  getFrontlineService,
  getTaskProgress,
  reconcileState,
  advanceCustomTask,
  createCustomTask,
  removeCustomTask,
  noteAutoCompletion,
  type FrontlineState,
  type FrontlineTask,
} from '../../services/frontlineService'
import { getUserPersona } from '../../services/memoriaStatsService'
import { getAnalyticsData } from '../../core/memory/analyticsStorage'
import { useMemoryEvents } from '../../hooks/useMemoryEvents'
import { dateKeyOf } from '../../core/streamSampler'

const DAY = 86400000

const STATUS_LABEL: Record<FrontlineTask['status'], string> = {
  active: '进行中',
  done: '已完成',
  fallen: '已失守',
}

export interface FrontlineModalProps {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  isMobile?: boolean
  onClose: () => void
}

export function FrontlineModal({ plugin, blocks, isMobile = false, onClose }: FrontlineModalProps) {
  const memoryEvents = useMemoryEvents()
  const todayKey = dateKeyOf(Date.now())

  const [state, setState] = useState<FrontlineState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [customTitle, setCustomTitle] = useState('')
  const [customTarget, setCustomTarget] = useState(1)

  // 载入并跨天调和（重新派发自动任务、反推沉寂的自定义任务、处理连击失守）
  useEffect(() => {
    let alive = true
    const svc = getFrontlineService()
    if (!svc) {
      setLoaded(true)
      return
    }
    svc
      .loadState()
      .then((s) => {
        if (!alive) return
        const next = reconcileState(s, todayKey)
        void svc.saveState(next)
        setState(next)
        setLoaded(true)
      })
      .catch(() => {
        if (alive) setLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [todayKey])

  // 自动任务当日达成 → 累加战线连击（每日一次）
  const anyAutoDone = useMemo(() => {
    if (!state) return false
    return state.tasks.some((t) => {
      if (t.kind !== 'auto') return false
      return getTaskProgress(t, memoryEvents, todayKey).status === 'done'
    })
  }, [state, memoryEvents, todayKey])

  useEffect(() => {
    if (!state || !anyAutoDone) return
    if (state.lastCompletedDate === todayKey) return
    const next = noteAutoCompletion(state)
    setState(next)
    void getFrontlineService()?.saveState(next)
  }, [anyAutoDone, state, todayKey])

  // 复盘陪伴：用户画像（含 memoryLog 互动时间戳）
  const persona = useMemo(
    () => getUserPersona(blocks, (getAnalyticsData().dailyMood ?? {}) as any, memoryEvents),
    [blocks, memoryEvents],
  )

  const todayNew = useMemo(
    () => blocks.filter((b) => dateKeyOf(b.createdAt) === todayKey).length,
    [blocks, todayKey],
  )
  const todayInteractions = useMemo(
    () => memoryEvents.filter((e) => dateKeyOf(e.ts) === todayKey).length,
    [memoryEvents, todayKey],
  )
  const dueCount = useMemo(() => {
    const meta = (getAnalyticsData() as any).memoryMeta
    if (!meta) return 0
    const endToday = new Date(todayKey + 'T23:59:59').getTime()
    let n = 0
    for (const b of blocks) {
      const m = meta[b.id]
      if (m && m.fsrsStability > 0 && m.nextReview && m.nextReview <= endToday && m.nextReview > b.createdAt) n++
    }
    return n
  }, [blocks, todayKey])

  const summaryText = useMemo(() => {
    const parts: string[] = []
    if (todayNew > 0) parts.push(`今天新增 ${todayNew} 个块`)
    if (todayInteractions > 0) parts.push(`互动 ${todayInteractions} 次`)
    if (parts.length === 0) parts.push('今天还没动静')
    const streakLine = state && state.streak > 0 ? `战线连击 ${state.streak} 天` : '战线连击还没点燃'
    return parts.join('，') + '。' + streakLine + '。'
  }, [todayNew, todayInteractions, state])

  const displayTasks = useMemo(() => {
    if (!state) return []
    return state.tasks.map((t) => {
      const p = getTaskProgress(t, memoryEvents, todayKey)
      return { task: t, progress: p.progress, status: p.status }
    })
  }, [state, memoryEvents, todayKey])

  const handleAddCustom = () => {
    if (!customTitle.trim() || !state) return
    const next = createCustomTask(state, customTitle, customTarget)
    setState(next)
    void getFrontlineService()?.saveState(next)
    setCustomTitle('')
    setCustomTarget(1)
  }
  const handleAdvance = (id: string) => {
    if (!state) return
    const next = advanceCustomTask(state, id)
    setState(next)
    void getFrontlineService()?.saveState(next)
  }
  const handleRemove = (id: string) => {
    if (!state) return
    const next = removeCustomTask(state, id)
    setState(next)
    void getFrontlineService()?.saveState(next)
  }

  const quickAction = (fn: (() => void) | undefined) => {
    if (typeof fn === 'function') fn()
    onClose()
  }

  if (!loaded) {
    return <div className="hb-frontline hb-frontline--loading">正在集结今日战线…</div>
  }

  return (
    <div className="hb-frontline">
      <div className="hb-frontline__head">
        <div className="hb-frontline__title">
          <span className="hb-frontline__title-main">🛡️ 今日战线</span>
          <span className="hb-frontline__title-sub">{todayKey} · 你的知识守护前哨</span>
        </div>
        <div className={'hb-frontline__streak' + (state && state.streak > 0 ? ' is-lit' : '')}>
          <span className="hb-frontline__streak-num">{state?.streak ?? 0}</span>
          <span className="hb-frontline__streak-label">连击</span>
        </div>
      </div>

      {/* 复盘陪伴 */}
      <div className="hb-frontline__summary">
        <p className="hb-frontline__summary-text">{summaryText}</p>
        <div className="hb-frontline__chips">
          <span className="hb-frontline__chip">🆕 今日新增 <b>{todayNew}</b></span>
          <span className="hb-frontline__chip">🔁 今日互动 <b>{todayInteractions}</b></span>
          <span className="hb-frontline__chip">📚 待复习 <b>{dueCount}</b></span>
          <span className="hb-frontline__chip">🧬 人格 <b>{persona.archetype}</b></span>
        </div>
        <div className="hb-frontline__actions">
          <button className="hb-frontline-btn" onClick={() => quickAction(plugin?.activateFlomoView)}>✍️ 写闪念</button>
          <button className="hb-frontline-btn" onClick={() => quickAction(plugin?.showRandomRoamModal)}>🎲 随机漫游</button>
          <button className="hb-frontline-btn" onClick={() => quickAction(plugin?.showInboxModal)}>📥 收件箱</button>
          <button className="hb-frontline-btn" onClick={() => quickAction(plugin?.showTopographyModal)}>🧬 我的用户画像</button>
        </div>
      </div>

      {/* 今日任务列表 */}
      <div className="hb-frontline__scroll">
        {displayTasks.length === 0 ? (
          <div className="hb-frontline__empty">暂时没有战线任务，去写一条闪念或漫游一下吧。</div>
        ) : (
          displayTasks.map(({ task, progress, status }) => {
            const idleDays = task.kind === 'custom' && status === 'active'
              ? Math.floor((Date.now() - task.lastAdvancedTs) / DAY)
              : 0
            return (
              <div key={task.id} className={'hb-frontline-task hb-frontline-task--' + status}>
                <div className="hb-frontline-task__main">
                  <span className="hb-frontline-task__title">{task.title}</span>
                  <span className={'hb-frontline-task__badge hb-frontline-task__badge--' + status}>
                    {STATUS_LABEL[status]}
                  </span>
                </div>
                <ProgressBar
                  trackClassName="hb-frontline-task__track"
                  fillClassName="hb-frontline-task__fill"
                  value={progress}
                  max={task.target}
                  ariaLabel={task.title}
                />
                <div className="hb-frontline-task__meta">
                  <span>
                    {task.kind === 'auto' ? '自动 · 当日实时' : '自定义'}
                    {' · '}{progress}/{task.target}
                    {idleDays > 0 ? ` · 已沉寂 ${idleDays} 天` : ''}
                  </span>
                  {task.kind === 'custom' && (
                    <span className="hb-frontline-task__ops">
                      {status !== 'fallen' && (
                        <button className="hb-frontline-mini" onClick={() => handleAdvance(task.id)}>推进 +1</button>
                      )}
                      <button className="hb-frontline-mini hb-frontline-mini--danger" onClick={() => handleRemove(task.id)}>
                        {status === 'fallen' ? '移除' : '删除'}
                      </button>
                    </span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* 自定义任务 */}
      <div className="hb-frontline__add">
        <input
          className="hb-frontline-input"
          placeholder="自定义一个今日目标，比如「精读 1 篇旧笔记」"
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleAddCustom() }}
        />
        <input
          className="hb-frontline-input hb-frontline-input--num"
          type="number"
          min={1}
          value={customTarget}
          onChange={(e) => setCustomTarget(Math.max(1, Number(e.target.value) || 1))}
        />
        <button className="hb-frontline-btn hb-frontline-btn--primary" onClick={handleAddCustom}>添加</button>
      </div>

      <div className="hb-frontline__foot">
        <span className="hb-frontline__hint">主动做事推进战线 · 长期沉寂会被反推，归零即失守</span>
        <button className="hb-frontline-btn hb-frontline-btn--primary" onClick={onClose}>完成</button>
      </div>
    </div>
  )
}
