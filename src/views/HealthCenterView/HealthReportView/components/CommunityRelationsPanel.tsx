import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { MutualAidSection } from './MutualAidSection'
import { NeighborNetwork } from './NeighborNetwork'
import { TwinResidents } from './TwinResidents'

export interface CommunityRelationsPanelProps {
  blocks: HighlightBlock[]
  /** 引用数索引：与 MutualAidSection 同源，是 Map 而不是 Record */
  referenceCounts?: Map<string, number>
  onViewResident: (block: HighlightBlock) => void
  onOpenSource: (block: HighlightBlock) => void
}

// 互助区 + 邻里网 + 双生居民：社区关系网络区，归并为单一编排面板。
export const CommunityRelationsPanel: React.FC<CommunityRelationsPanelProps> = ({
  blocks, referenceCounts, onViewResident, onOpenSource
}) => {
  return (
    <>
      <div id="tr-section-aid" className="hb-jump-anchor" />
      <MutualAidSection
        blocks={blocks}
        referenceCounts={referenceCounts}
        onViewResident={onViewResident}
      />
      <div id="tr-section-neighbor" className="hb-jump-anchor" />
      <NeighborNetwork
        blocks={blocks}
        onViewResident={onViewResident}
      />
      <TwinResidents
        blocks={blocks}
        onViewResident={onViewResident}
        onOpenSource={onOpenSource}
      />
    </>
  )
}
