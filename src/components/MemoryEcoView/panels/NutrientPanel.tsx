import React from 'react'
import { ProgressBar } from '../../gamification/ProgressBar'

const NUTRIENT_CAP = 1000 // 养分余额上限（与 analyticsStorage 钳制一致）

export interface NutrientPanelProps {
  nutrients: number
  nutrientLog: any[]
  /**
   * 森林气温（2026-10-20 第 7 步并入本卡）。
   * 之前它自己占一张卡、与养分并排双栏 —— 养分卡内容很长、气温卡很矮，右边大片留白很怪。
   * 现在作为养分卡内部的一条，视觉上不再"半空"。
   */
  temperature?: { value: number; label: string; color: string }
}

// 养分管理卡片：展示余额 + 获取/消耗途径，让"养分"这一循环货币可被理解与管理。
export const NutrientPanel: React.FC<NutrientPanelProps> = ({ nutrients, nutrientLog, temperature }) => {
  // 进度条按上限归一化为百分比（修复旧逻辑直接把余额当宽度%导致 1000 满值时溢出 1000%）
  const pct = Math.max(0, Math.min(100, (nutrients / NUTRIENT_CAP) * 100))
  const color = nutrients >= 40 ? '#22c55e' : nutrients >= 15 ? '#f59e0b' : '#ef4444'
  return (
    <div className="hb-memory-primary-card">
      <div className="hb-obs-header">
        <span className="hb-obs-title">🌱 养分管理</span>
        <span className="hb-obs-subtitle">复习产出 · 解冻/抢救消耗</span>
      </div>
      <div className="hb-nutrient-board">
        <div className="hb-nutrient-big" style={{ color }}>{nutrients}</div>
        <div className="hb-nutrient-bar-wrap">
          {/* 复用跨系统共享的 ProgressBar：传入原 class 名 → DOM/CSS 不变（零视觉变化），
              百分比钳制与 NaN 兜底由它统一做，不再每个进度条各写一遍 Math.min/max。 */}
          <ProgressBar
            trackClassName="hb-nutrient-bar"
            fillClassName="hb-nutrient-fill"
            value={pct}
            max={100}
            color={color}
            ariaLabel="养分余额"
          />
          <div className="hb-nutrient-bar-label">余额 0–1000（满 1000 封顶）</div>
        </div>
      </div>
      {/* 森林气温（第 7 步并入）：一条紧凑进度，不再单独占卡 */}
      {temperature && (
        <div className="hb-nutrient-temp">
          <div className="hb-nutrient-temp-head">
            <span className="hb-nutrient-temp-title">🌡️ 森林气温</span>
            <span className="hb-nutrient-temp-val" style={{ color: temperature.color }}>
              {temperature.value}° · {temperature.label}
            </span>
          </div>
          <ProgressBar
            trackClassName="hb-nutrient-bar"
            fillClassName="hb-nutrient-fill"
            value={temperature.value}
            max={100}
            color={temperature.color}
            ariaLabel="森林气温"
          />
          <div className="hb-nutrient-temp-hint">今天复习得越多越热，太久不复习会转冷</div>
        </div>
      )}
      <div className="hb-nutrient-flows">
        <div className="hb-nutrient-flow hb-nutrient-in">
          <div className="hb-nutrient-flow-title">⬆️ 获取途径</div>
          <div className="hb-nutrient-flow-item">复习正常卡片 <b>+5</b></div>
          <div className="hb-nutrient-flow-item">分解逾期落叶 <b>+8</b></div>
        </div>
        <div className="hb-nutrient-flow hb-nutrient-out">
          <div className="hb-nutrient-flow-title">⬇️ 消耗途径</div>
          <div className="hb-nutrient-flow-item">解冻冻结卡（返还花费 50%）</div>
          <div className="hb-nutrient-flow-item">抢救即将冻结落叶 <b>-5</b></div>
        </div>
      </div>
      <div className="hb-obs-text" style={{ color: '#888' }}>
        养分是记忆森林的循环货币：复习产出、融化冻土与抢救落叶消耗，闭环维持森林健康。
      </div>
      {nutrientLog && nutrientLog.length > 0 && (
        <div className="hb-nutrient-log" style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--background-modifier-border)' }}>
          <div className="hb-nutrient-log-title" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>📋 最近明细 <span style={{ fontSize: 10, fontWeight: 400 }}>({nutrientLog.length}条 · 超过20条自动仅保留最近1天)</span></div>
          <div className="hb-nutrient-log-list">
            {[...nutrientLog].reverse().slice(0, 8).map((e, i) => {
              const time = new Date(e.ts)
              const hh = String(time.getHours()).padStart(2, '0')
              const mm = String(time.getMinutes()).padStart(2, '0')
              const sign = e.delta > 0 ? '+' : ''
              const color = e.delta > 0 ? '#22c55e' : '#ef4444'
              return (
                <div key={i} className="hb-nutrient-log-item" style={{ display: 'flex', alignItems: 'center', fontSize: 11, padding: '2px 0' }}>
                  <span style={{ color: 'var(--text-muted)', minWidth: 36 }}>{hh}:{mm}</span>
                  <span style={{ color, fontWeight: 600, minWidth: 30, textAlign: 'right' }}>{sign}{e.delta}</span>
                  <span style={{ flex: 1, marginLeft: 8, color: 'var(--text-normal)' }}>{e.source}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
