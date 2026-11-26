import React from 'react'
import { TownChronicle } from './TownChronicle'
import { FestivalCalendar } from './FestivalCalendar'

export interface ChroniclePanelProps {
  healthSnapshots: any[]
  deletedBlocks: any[]
  blocks: any[]
  excellentCount: number
  /** 2026-11-09 S1：原「往期日报」弹窗的两个动作并到这里 */
  onExportSnapshots?: () => void
  onClearSnapshots?: () => void
}

// 编年史 + 节庆日历：城镇时间线区，归并为单一编排面板。
export const ChroniclePanel: React.FC<ChroniclePanelProps> = ({
  healthSnapshots, deletedBlocks, blocks, excellentCount, onExportSnapshots, onClearSnapshots
}) => {
  return (
    <>
      <div id="tr-section-chronicle" className="hb-jump-anchor" />
      <TownChronicle
        healthSnapshots={healthSnapshots}
        deletedBlocks={deletedBlocks}
        blocks={blocks}
        population={blocks.length}
        excellentCount={excellentCount}
        onExportSnapshots={onExportSnapshots}
        onClearSnapshots={onClearSnapshots}
      />
      <div id="tr-section-festival" className="hb-jump-anchor" />
      <FestivalCalendar
        blocks={blocks}
        excellentCount={excellentCount}
        population={blocks.length}
      />
    </>
  )
}
