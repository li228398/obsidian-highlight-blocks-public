import React from 'react'
import { HighlightBlock } from '../../../../types.ts'
import type { CommunityData } from '../types'
import { TownMapSection } from './TownMapSection'
import { ResidentPortraits } from './ResidentPortraits'

export interface PlazaMapPanelProps {
  communities: CommunityData[]
  blocks: HighlightBlock[]
  /** 引用数索引：与 ResidentPortraits 同源，是 Map 而不是 Record */
  referenceCounts?: Map<string, number>
  onOpenCommunity: (community: CommunityData) => void
  onViewResident: (block: HighlightBlock) => void
}

// 地图区：城镇地图（社区分布）+ 居民群像，归并为单一地图展示区块。
// props 形状必须与两个叶子组件（TownMapSection / ResidentPortraits）一致：
// 社区传完整 CommunityData、引用数是 Map、回调传 block 对象而不是 id。
export const PlazaMapPanel: React.FC<PlazaMapPanelProps> = ({
  communities, blocks, referenceCounts, onOpenCommunity, onViewResident
}) => {
  return (
    <>
      <div id="tr-section-map" className="hb-jump-anchor" />
      <TownMapSection
        communities={communities}
        blocks={blocks}
        onOpenCommunity={onOpenCommunity}
      />
      <ResidentPortraits
        blocks={blocks}
        referenceCounts={referenceCounts}
        onViewResident={onViewResident}
      />
    </>
  )
}
