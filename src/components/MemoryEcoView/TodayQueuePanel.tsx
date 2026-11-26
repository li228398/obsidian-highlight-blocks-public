/**
 * 今日队列面板 —— 2026-10-20 第 4 步新增。
 *
 * 为什么要有它：`buildTodayQueue` 早就把"今天该复习谁、为什么"算好了，但界面只露了一个数字
 * （队列里还有 N 张）。用户看得到数、看不到卡，更没法"我只做这几张" —— 队列实际上是只读的。
 *
 * 这个面板把队列摊开：按档位分组、每张卡带"为什么排这里"，前面挂复选框，
 * 选完直接送进批量复习（走 `priorityIds` 强制队列，顺序即队列顺序）。
 *
 * 交互规矩：
 *   - 默认只显示前 20 张（队列可能上百张，全渲染既慢又吓人），可一键展开；
 *   - 「复习所选」与「按顺序全做」分开：前者是你勾的，后者是队列原序；
 *   - 勾选状态不持久化 —— 每次打开重新开始，避免"上次勾的忘了"。
 */
import * as React from 'react'
import { useState, useMemo } from 'react'
import type { HighlightBlock } from '../../types'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import type { TodayQueueEntry } from './utils/reviewQueue'

interface Props {
  entries: TodayQueueEntry[]
  blocks: HighlightBlock[]
  /** 把选中的 blockId 送进批量复习（顺序 = 播放顺序） */
  onStart: (ids: string[]) => void
}

const PAGE = 20

export const TodayQueuePanel: React.FC<Props> = ({ entries, blocks, onStart }) => {
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [showAll, setShowAll] = useState(false)

  const titleOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of blocks) {
      m.set(b.id, b.title || (b.content || '').substring(0, BLOCK_TITLE_MAX_CHARS))
    }
    return m
  }, [blocks])

  const visible = showAll ? entries : entries.slice(0, PAGE)
  const allIds = useMemo(() => entries.map(e => e.blockId), [entries])

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAll = () => setSelected(new Set(allIds))
  const clearAll = () => setSelected(new Set())

  if (entries.length === 0) {
    return (
      <div className="hb-today-queue">
        <div className="hb-today-queue-empty">今天没有待复习的卡 —— 森林很安静，去种点新卡片吧</div>
      </div>
    )
  }

  return (
    <div className="hb-today-queue">
      <div className="hb-today-queue-head">
        <span className="hb-today-queue-count">共 {entries.length} 张 · 已选 {selected.size}</span>
        <div className="hb-today-queue-head-actions">
          <button
            className="hb-today-queue-btn"
            onClick={selected.size === allIds.length ? clearAll : selectAll}
          >
            {selected.size === allIds.length ? '取消全选' : '全选'}
          </button>
        </div>
      </div>

      <div className="hb-today-queue-list">
        {visible.map(e => {
          const on = selected.has(e.blockId)
          return (
            <label key={e.blockId} className={`hb-today-queue-item${on ? ' is-on' : ''}`}>
              <input
                type="checkbox"
                checked={on}
                onChange={() => toggle(e.blockId)}
              />
              <span className="hb-today-queue-tier" title={e.reason}>{e.tierLabel}</span>
              <span className="hb-today-queue-title" title={e.reason}>
                {titleOf.get(e.blockId) || e.blockId}
              </span>
            </label>
          )
        })}
      </div>

      {entries.length > PAGE && (
        <button className="hb-today-queue-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? `收起（只看前 ${PAGE} 张）` : `展开全部 ${entries.length} 张 ▾`}
        </button>
      )}

      <div className="hb-today-queue-foot">
        <button
          className="hb-today-queue-start"
          disabled={selected.size === 0}
          onClick={() => onStart([...selected])}
        >
          复习所选（{selected.size}）
        </button>
        <button
          className="hb-today-queue-btn"
          onClick={() => onStart(allIds)}
          title="按队列顺序从第一张开始，直到做完"
        >
          按顺序全做（{entries.length}）
        </button>
      </div>
    </div>
  )
}

export default TodayQueuePanel
