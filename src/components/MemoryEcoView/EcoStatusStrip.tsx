import React from 'react'
import type { EcoAdvice } from './utils/ecoAdvisor'

/**
 * 生态状态提醒条：展示 ecoAdvisor 生成的区域状态与建议。
 * 样式见 injectEcoStyles.ts 的 .hb-eco-status-strip（深色主题友好，遵守配色铁律）。
 */
export function EcoStatusStrip({ advice }: { advice: EcoAdvice }) {
  return (
    <div className={`hb-eco-status-strip tone-${advice.tone}`}>
      <span className="hb-eco-status-icon">{advice.icon}</span>
      <span className="hb-eco-status-msg">{advice.message}</span>
      {advice.suggestion && (
        <span className="hb-eco-status-suggest">💡 {advice.suggestion}</span>
      )}
    </div>
  )
}
