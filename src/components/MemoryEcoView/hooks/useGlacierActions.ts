import { useCallback } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from '../constants'
import { HighlightBlock } from '../../../types'
import { GlacierData, FrozenBlock, Monument } from '../types'

const FREEZE_THRESHOLD_DAYS = 90
const ALARM_WARNING_THRESHOLD = 0.1
const ALARM_CRITICAL_THRESHOLD = 0.2

interface UseGlacierActionsProps {
  glacierData: GlacierData
  onUpdateGlacier: (data: GlacierData) => void
  onMeltToSwamp?: (block: HighlightBlock) => void
}

export function useGlacierActions({ 
  glacierData, 
  onUpdateGlacier,
  onMeltToSwamp 
}: UseGlacierActionsProps) {
  const freezeBlock = useCallback((block: HighlightBlock) => {
    const frozenBlock: FrozenBlock = {
      blockId: block.id,
      block,
      frozenAt: Date.now(),
      daysFrozen: 0
    }

    const updatedGlacier: GlacierData = {
      ...glacierData,
      frozenBlocks: [...glacierData.frozenBlocks, frozenBlock],
      alarmLevel: calculateAlarmLevel([...glacierData.frozenBlocks, frozenBlock])
    }

    onUpdateGlacier(updatedGlacier)

    return frozenBlock
  }, [glacierData, onUpdateGlacier])

  const meltBlock = useCallback((blockId: string, toSwamp: boolean = false) => {
    const frozenBlock = glacierData.frozenBlocks.find(b => b.blockId === blockId)
    
    if (!frozenBlock) {
      return { success: false, message: '未找到冻结块' }
    }

    const updatedFrozenBlocks = glacierData.frozenBlocks.filter(b => b.blockId !== blockId)
    const updatedMonuments = [...glacierData.monuments]

    if (toSwamp && onMeltToSwamp) {
      onMeltToSwamp(frozenBlock.block)
    }

    const updatedGlacier: GlacierData = {
      ...glacierData,
      frozenBlocks: updatedFrozenBlocks,
      monuments: updatedMonuments,
      alarmLevel: calculateAlarmLevel(updatedFrozenBlocks)
    }

    onUpdateGlacier(updatedGlacier)

    return { 
      success: true, 
      message: toSwamp ? '已融化并流入沼泽' : '已融化并返回复习队列',
      block: frozenBlock.block
    }
  }, [glacierData, onUpdateGlacier, onMeltToSwamp])

  const sealBlock = useCallback((blockId: string, reason?: string) => {
    const frozenBlock = glacierData.frozenBlocks.find(b => b.blockId === blockId)
    
    if (!frozenBlock) {
      return { success: false, message: '未找到冻结块' }
    }

    const monument: Monument = {
      blockId: frozenBlock.blockId,
      title: frozenBlock.block.content.substring(0, BLOCK_TITLE_MAX_CHARS) + (frozenBlock.block.content.length > BLOCK_TITLE_MAX_CHARS ? '...' : ''),
      sealedAt: Date.now(),
      reason
    }

    const updatedFrozenBlocks = glacierData.frozenBlocks.filter(b => b.blockId !== blockId)
    const updatedMonuments = [...glacierData.monuments, monument]

    const updatedGlacier: GlacierData = {
      ...glacierData,
      frozenBlocks: updatedFrozenBlocks,
      monuments: updatedMonuments,
      alarmLevel: calculateAlarmLevel(updatedFrozenBlocks)
    }

    onUpdateGlacier(updatedGlacier)

    return { success: true, message: '已封存到冻土纪念碑', monument }
  }, [glacierData, onUpdateGlacier])

  const batchMelt = useCallback(() => {
    const meltedBlocks = glacierData.frozenBlocks.map(b => b.block)
    
    const updatedGlacier: GlacierData = {
      ...glacierData,
      frozenBlocks: [],
      alarmLevel: 'normal'
    }

    onUpdateGlacier(updatedGlacier)

    return { 
      success: true, 
      meltedCount: meltedBlocks.length,
      blocks: meltedBlocks
    }
  }, [glacierData, onUpdateGlacier])

  const drillRandom = useCallback(() => {
    if (glacierData.frozenBlocks.length === 0) {
      return null
    }

    const randomIndex = Math.floor(Math.random() * glacierData.frozenBlocks.length)
    return glacierData.frozenBlocks[randomIndex]
  }, [glacierData.frozenBlocks])

  const removeMonument = useCallback((blockId: string) => {
    const updatedMonuments = glacierData.monuments.filter(m => m.blockId !== blockId)

    const updatedGlacier: GlacierData = {
      ...glacierData,
      monuments: updatedMonuments
    }

    onUpdateGlacier(updatedGlacier)

    return { success: true, removedCount: 1 }
  }, [glacierData, onUpdateGlacier])

  return {
    freezeBlock,
    meltBlock,
    sealBlock,
    batchMelt,
    drillRandom,
    removeMonument
  }
}

function calculateAlarmLevel(frozenBlocks: FrozenBlock[]): GlacierData['alarmLevel'] {
  const totalFrozen = frozenBlocks.length
  
  if (totalFrozen === 0) {
    return 'normal'
  }

  const frozenRatio = totalFrozen / 50
  
  if (frozenRatio >= ALARM_CRITICAL_THRESHOLD) {
    return 'critical'
  }
  
  if (frozenRatio >= ALARM_WARNING_THRESHOLD) {
    return 'warning'
  }
  
  return 'normal'
}