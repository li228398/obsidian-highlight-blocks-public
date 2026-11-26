import React, { useState } from 'react'
import { EcoStatusStrip } from './MemoryEcoView/EcoStatusStrip'
import type { EcoAdvice } from './MemoryEcoView/utils/ecoAdvisor'

/**
 * 视图左侧分区（桌面左栏 / 移动端抽屉）顶部可折叠状态与建议面板。
 * 复用生态状态条 EcoStatusStrip，默认展开，点击标题可折叠。
 */
export function ViewLeftStatus({ advice, title = '状态与建议' }: { advice: EcoAdvice; title?: string }) {
  const [collapsed, setCollapsed] = useState(false)
  if (!advice || !advice.message) return null
  return (
    <div className="hb-view-left-status">
      <button
        type="button"
        className="hb-view-left-status-head"
        onClick={() => setCollapsed(c => !c)}
        aria-expanded={!collapsed}
        title={collapsed ? '展开状态与建议' : '收起状态与建议'}
      >
        <span className="hb-view-left-status-title">💡 {title}</span>
        <span className="hb-view-left-status-chevron">{collapsed ? '▸' : '▾'}</span>
      </button>
      {!collapsed && (
        <div className="hb-view-left-status-body">
          <EcoStatusStrip advice={advice} />
        </div>
      )}
    </div>
  )
}
