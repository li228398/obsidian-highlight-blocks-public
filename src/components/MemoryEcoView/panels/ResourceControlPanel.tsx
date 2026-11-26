import React from 'react'
import { DailyLimitPanel } from './DailyLimitPanel'
import { NutrientPanel } from './NutrientPanel'
import { DailyReviewCounts } from '../types'
import { getDailyReviewLimits, getDailyReviewCounts, getBatchReviewSize, getEasyDays } from '../../../core/memory/analyticsStorage'

export interface ResourceControlPanelProps {
  showDailyLimit: boolean
  nutrients: number
  nutrientLog: any[]
  onDailyLimitClose: () => void
  onNewChange: (n: number) => void
  onReviewChange: (n: number) => void
  onBatchChange: (n: number) => void
  /** 轻量日变更（0=周日…6=周六），2026-10-20 新增 */
  onEasyDaysChange?: (days: number[]) => void
  /** 森林气温（第 7 步：并入养分卡内部显示） */
  temperature?: { value: number; label: string; color: string }
  children?: React.ReactNode
}

// 养分 / 每日上限区：每日上限设置面板（条件渲染）+ 养分管理卡片，归并为单一资源管控区块。
// children 居中渲染（通常为护林员日志），使该区域成为一个完整编排单元。
export const ResourceControlPanel: React.FC<ResourceControlPanelProps> = ({
  showDailyLimit, nutrients, nutrientLog, onDailyLimitClose,
  onNewChange, onReviewChange, onBatchChange, onEasyDaysChange, temperature, children
}) => {
  return (
    <>
      {/* ===== 每日上限设置面板（#4）===== */}
      {showDailyLimit && (
        <DailyLimitPanel
          initialNew={getDailyReviewLimits().newLimit}
          initialReview={getDailyReviewLimits().reviewLimit}
          initialBatch={getBatchReviewSize()}
          initialEasyDays={getEasyDays()}
          counts={getDailyReviewCounts()}
          onNewChange={onNewChange}
          onReviewChange={onReviewChange}
          onBatchChange={onBatchChange}
          onEasyDaysChange={onEasyDaysChange}
          onClose={onDailyLimitClose}
        />
      )}

      {children}

      <div id="hb-section-nutrient" className="hb-jump-anchor" />
      {/* ===== 养分卡（第 7 步：气温并入本卡内部，不再双栏并排） ===== */}
      <NutrientPanel nutrients={nutrients} nutrientLog={nutrientLog} temperature={temperature} />
    </>
  )
}
