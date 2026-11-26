import React, { useState } from 'react'
import { DailyReviewCounts } from '../types'

export interface DailyLimitPanelProps {
  initialNew: number
  initialReview: number
  initialBatch: number
  counts: DailyReviewCounts
  onNewChange: (n: number) => void
  onReviewChange: (n: number) => void
  onBatchChange: (n: number) => void
  /** 轻量日（0=周日 … 6=周六），2026-10-20 新增 */
  initialEasyDays?: number[]
  onEasyDaysChange?: (days: number[]) => void
  onClose: () => void
}

const DAY_LABELS = ['日', '一', '二', '三', '四', '五', '六']

export const DailyLimitPanel: React.FC<DailyLimitPanelProps> = ({
  initialNew, initialReview, initialBatch, counts, onNewChange, onReviewChange, onBatchChange,
  initialEasyDays, onEasyDaysChange, onClose
}) => {
  const [newVal, setNewVal] = useState(initialNew)
  const [reviewVal, setReviewVal] = useState(initialReview)
  const [batchVal, setBatchVal] = useState(initialBatch)
  const [easyDays, setEasyDaysState] = useState<number[]>(initialEasyDays ?? [])

  const toggleDay = (d: number) => {
    const next = easyDays.includes(d)
      ? easyDays.filter(x => x !== d)
      : [...easyDays, d].sort((a, b) => a - b)
    setEasyDaysState(next)
    onEasyDaysChange?.(next)
  }

  return (
    <div className="hb-daily-limit-panel">
      <div className="hb-daily-limit-header">
        <span>⚙️ 每日上限</span>
        <button className="hb-memory-modal-close-btn" onClick={onClose} style={{ color: 'var(--text-muted)' }}>✕</button>
      </div>

      <div className="hb-daily-limit-usage">
        今日已用 · 新卡 {counts.newCount} / 复习 {counts.reviewCount}
      </div>

      <div className="hb-daily-limit-section">
        <div className="hb-daily-limit-label">每日新卡上限</div>
        <div className="hb-daily-limit-slider">
          <input
            type="range" min={0} max={50} value={newVal}
            onChange={e => { const v = Number(e.target.value); setNewVal(v); onNewChange(v) }}
          />
          <span className="hb-daily-limit-value">{newVal === 0 ? '不限' : `${newVal} 张`}</span>
        </div>
      </div>

      <div className="hb-daily-limit-section">
        <div className="hb-daily-limit-label">每日复习上限</div>
        <div className="hb-daily-limit-slider">
          <input
            type="range" min={0} max={300} step={10} value={reviewVal}
            onChange={e => { const v = Number(e.target.value); setReviewVal(v); onReviewChange(v) }}
          />
          <span className="hb-daily-limit-value">{reviewVal === 0 ? '不限' : `${reviewVal} 张`}</span>
        </div>
      </div>

      <div className="hb-daily-limit-hint">逾期卡片不计入上限、始终复习；0 = 不设上限</div>

      <div className="hb-daily-limit-section">
        <div className="hb-daily-limit-label">批量复习数量</div>
        <div className="hb-daily-limit-slider">
          <input
            type="range" min={0} max={100} value={batchVal}
            onChange={e => { const v = Number(e.target.value); setBatchVal(v); onBatchChange(v) }}
          />
          <span className="hb-daily-limit-value">{batchVal === 0 ? '全量' : `${batchVal} 张`}</span>
        </div>
      </div>
      <div className="hb-daily-limit-hint">每次批量/随机复习抽取的数量；0 = 不限制（全部抽）</div>

      {/* ===== 轻量日（Easy days）===== */}
      <div className="hb-daily-limit-section">
        <div className="hb-daily-limit-label">轻量日 · 这些天不安排到期</div>
        <div className="hb-easy-days">
          {DAY_LABELS.map((label, d) => (
            <button
              key={d}
              className={`hb-easy-day-btn${easyDays.includes(d) ? ' is-on' : ''}`}
              onClick={() => toggleDay(d)}
              aria-pressed={easyDays.includes(d)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="hb-daily-limit-hint">
        到期日落在轻量日会顺延到下一个非轻量日（只往后、不提前）。七天全选等于关闭该功能。
      </div>
    </div>
  )
}
