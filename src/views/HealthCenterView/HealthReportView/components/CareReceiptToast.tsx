import React from 'react'
import { injectRococoStyles } from './RococoCard'

/**
 * 照料回执（v4 方案新功能 #2，2026-11-09）
 *
 * 只在「动作真的改动了心情分」时出现，一句话交代结果：
 *   💚 《城市观察家》 45 → 62（+17）
 *   他好像松了口气
 *
 * 三条防骚扰规则：
 *  1. 浏览 / 打开弹窗不触发，只有补标签、评分、写日记这类真实动作才触发；
 *  2. 分数没变（|Δ| < 1）不弹 —— 弹一个「45 → 45」是噪音；
 *  3. 同一时间只显示一条，连续操作直接被后一条覆盖（不堆队列）。
 */
export interface CareReceipt {
  title: string
  before: number
  after: number
}

/** 拟人短句：按分差挑一句，不做心理学表演 */
function moodLine(delta: number): string {
  if (delta >= 15) return '他好像松了口气'
  if (delta >= 5) return '气色好了一点'
  if (delta > 0) return '状态稳住了'
  if (delta <= -10) return '好像更累了…'
  return '有一点落差'
}

export const CareReceiptToast: React.FC<{ receipt: CareReceipt | null }> = ({ receipt }) => {
  injectRococoStyles()
  if (!receipt) return null

  const delta = receipt.after - receipt.before
  const up = delta > 0
  const color = up ? 'var(--hb-rococo-ok)' : 'var(--hb-rococo-danger)'

  return (
    <div className="hb-care-receipt" role="status" aria-live="polite">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 14 }}>{up ? '💚' : '💙'}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--hb-rococo-plum-ink)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          《{receipt.title}》
        </span>
        <span style={{ fontSize: 12, color: 'var(--hb-rococo-info)', fontVariantNumeric: 'tabular-nums' }}>
          {receipt.before} → <b style={{ color, fontSize: 14 }}>{receipt.after}</b>
          <span style={{ marginLeft: 4, fontSize: 11, color }}>{up ? `+${delta}` : `${delta}`}</span>
        </span>
      </div>
      <div style={{ fontSize: 11, color: 'var(--hb-rococo-info)', fontStyle: 'italic', marginTop: 4 }}>
        {moodLine(delta)}
      </div>
    </div>
  )
}
