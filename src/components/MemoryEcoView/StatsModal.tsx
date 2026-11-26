/**
 * 统计详情弹窗 —— 2026-10-20 第 6 步（补回瞭望台里的历史信息）。
 *
 * 第 3 步删瞭望台时，有两块信息失去了入口：
 *   - 🚑「挽救回来的卡」：从黄叶/落叶/冰叶被复习救回来的历史；
 *   - 📜 最近复习流水。
 * 它们都是**回看性质**的，不该占据首屏，但也不该消失 —— 收进这个弹窗，按需打开。
 *
 * 数据全部来自 `reviewLog`（已有字段 `preCategory` 就是"救回来前是什么状态"），
 * 不新增存储、不做迁移。
 */
import * as React from 'react'
import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import type { HighlightBlock, ReviewEvent } from '../../types'
import { BLOCK_TITLE_MAX_CHARS } from './constants'

export interface StatsModalProps {
  open: boolean
  onClose: () => void
  reviewLog: ReviewEvent[]
  blocks: HighlightBlock[]
  /** 概览数字 */
  summary?: { total: number; learned: number; fruit: number; overdue: number; frozen: number }
}

const RESCUE_LABEL: Record<string, string> = {
  yellow: '🍋 从松动救回',
  litter: '🍂 从落叶堆救回',
  ice: '❄️ 从冻土解冻',
}

const KIND_LABEL: Record<string, string> = {
  new: '首学',
  review: '复习',
  learning: '学习中',
  relearning: '再学习',
}

function fmtDate(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export const StatsModal: React.FC<StatsModalProps> = ({ open, onClose, reviewLog, blocks, summary }) => {
  const titleOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of blocks) {
      m.set(b.id, b.title || (b.content || '').substring(0, BLOCK_TITLE_MAX_CHARS))
    }
    return m
  }, [blocks])

  const sorted = useMemo(
    () => [...reviewLog].sort((a, b) => b.ts - a.ts),
    [reviewLog],
  )

  const rescued = useMemo(
    () => sorted.filter(e => e.preCategory && e.preCategory !== 'other').slice(0, 12),
    [sorted],
  )

  const recent = useMemo(() => sorted.slice(0, 20), [sorted])

  if (!open) return null

  const modal = (
    <div className="hb-memory-modal-backdrop" onClick={onClose} style={{ pointerEvents: 'auto' } as React.CSSProperties}>
      <div
        className="hb-memory-modal-container hb-stats-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="hb-memory-modal-header">
          <div className="hb-memory-modal-header-content">
            <span className="hb-memory-modal-title">📊 统计详情</span>
          </div>
          <button className="hb-memory-modal-close-btn" onClick={onClose} title="关闭">✕</button>
        </div>

        <div className="hb-stats-body">
          {summary && (
            <div className="hb-stats-kpis">
              <div className="hb-stats-kpi"><span className="hb-stats-kpi-val">{summary.total}</span><span className="hb-stats-kpi-label">卡片总数</span></div>
              <div className="hb-stats-kpi"><span className="hb-stats-kpi-val">{summary.learned}</span><span className="hb-stats-kpi-label">已开始复习</span></div>
              <div className="hb-stats-kpi"><span className="hb-stats-kpi-val">{summary.fruit}</span><span className="hb-stats-kpi-label">果实</span></div>
              <div className="hb-stats-kpi"><span className="hb-stats-kpi-val" style={{ color: '#dc2626' }}>{summary.overdue}</span><span className="hb-stats-kpi-label">逾期</span></div>
              <div className="hb-stats-kpi"><span className="hb-stats-kpi-val" style={{ color: '#0ea5e9' }}>{summary.frozen}</span><span className="hb-stats-kpi-label">冻结</span></div>
            </div>
          )}

          <div className="hb-stats-section">
            <div className="hb-stats-section-title">🚑 挽救回来的卡（{rescued.length}）</div>
            {rescued.length === 0 ? (
              <div className="hb-stats-empty">还没有救回记录 —— 从落叶堆或冻土里复习回来的卡会记在这里</div>
            ) : (
              <div className="hb-stats-list">
                {rescued.map((e) => (
                  <div key={`${e.blockId}-${e.ts}`} className="hb-stats-row">
                    <span className="hb-stats-row-tag">{RESCUE_LABEL[e.preCategory || ''] || e.preCategory}</span>
                    <span className="hb-stats-row-name" title={titleOf.get(e.blockId)}>
                      {titleOf.get(e.blockId) || e.blockId}
                    </span>
                    <span className="hb-stats-row-time">{fmtDate(e.ts)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="hb-stats-section">
            <div className="hb-stats-section-title">📜 最近复习（{recent.length}）</div>
            {recent.length === 0 ? (
              <div className="hb-stats-empty">还没有复习记录</div>
            ) : (
              <div className="hb-stats-list">
                {recent.map((e) => (
                  <div key={`${e.blockId}-${e.ts}-r`} className="hb-stats-row">
                    <span className="hb-stats-row-tag">{KIND_LABEL[e.kind] || e.kind}</span>
                    <span className="hb-stats-row-name" title={titleOf.get(e.blockId)}>
                      {titleOf.get(e.blockId) || e.blockId}
                    </span>
                    <span className="hb-stats-row-time">{fmtDate(e.ts)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return createPortal(modal, document.body)
}

export default StatsModal
