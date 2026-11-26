import React, { useState, useMemo, useCallback } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import { FALLBACK_FIRST_INTERVAL_DAYS } from './constants'
import { TreeNode, MemoryMeta, BlockStatus, STATUS_CONFIG, GROWTH_STAGE_CONFIG, computeStatus, getGrowthStage, getTreeVitality, nextStageHint, getNetReps, computeLeafQuality, QUALITY_CONFIG, LeafQuality } from './types'
import { HighlightBlock } from '../../types'
import { TIME } from '../../constants'
import { EcoCardCorner } from './EcoCard'
import { computeCardRetentionProbability, computeExpectedForgetDate } from './utils/retention'

interface BlockWithState extends HighlightBlock {
  status: BlockStatus
  quality: LeafQuality
  qualityPct: number
  forgetDate: number | null
  reviewCount: number
  daysSinceReview: number
  stageHint: string | null
}

interface Props {
  tree: TreeNode
  blocks: HighlightBlock[]
  health: number
  memoryMeta: Record<string, MemoryMeta>
  onClose: () => void
  onWater: (blockId: string) => void
  onReview: (blockId: string) => void
}

/**
 * 「树上状态」（规矩 B）：树上只挂这几档的块。
 * 松动 → 松动枝、掉落 → 落叶堆、冻结 → 冻土、苔原 → 苔原区，**一个块只出现在一个区域**。
 */
const isOnTreeStatus = (s: BlockStatus): boolean =>
  s === 'bud' || s === 'normal' || s === 'excellent' || s === 'prime'

export { isOnTreeStatus }

export const TreeDetailDrawer: React.FC<Props> = ({
  tree,
  blocks,
  health,
  memoryMeta,
  onClose,
  onWater,
  onReview
}) => {
  // 默认只显示**树上状态**的块：规矩 B —— 掉出去/冻住的块不该在这里和下方区域里各出现一次。
  // 其余状态仍留在 tab 上，点进去是"按主题清点"视角，并写明它们的常驻区域在哪。
  const [activeState, setActiveState] = useState<BlockStatus | 'tree'>('tree')
  const [selectedBlock, setSelectedBlock] = useState<BlockWithState | null>(null)
  // 2026-11-05 批 2：9 个身份 tab 对"看树"是纯噪音（prime/excellent/normal/bud 全是树上的子集）。
  // 首排只留 树上 / 掉落 / 冻结，其余两个真实独立身份收进「更多身份」。
  const [showAllStates, setShowAllStates] = useState(false)

  const blocksWithState = useMemo((): BlockWithState[] => {
    const now = Date.now()
    return blocks.map(block => {
      const meta = memoryMeta[block.id] || { reviewCount: 0, lastReview: block.createdAt }
      const daysSinceCreated = (now - block.createdAt) / TIME.MS_PER_DAY
      const lastReview = meta.lastReview || block.createdAt
      const daysSinceReview = (now - lastReview) / TIME.MS_PER_DAY
      const reviewCount = meta.reviewCount || 0
      
      const nextReview = (meta.nextReview && meta.nextReview > block.createdAt) 
        ? meta.nextReview 
        : block.createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
      const daysUntilNextReview = (nextReview - now) / TIME.MS_PER_DAY

      // 身份（唯一）：树上健康档由成长阶段管图标，逾期/冻结/苔原由身份管徽标
      const status = computeStatus(meta, block.createdAt)
      // 质量评价：由真实留存概率决定，独立于成长阶段（优质/良好/普通）
      const quality = computeLeafQuality(meta, Date.now())
      const qualityPct = computeCardRetentionProbability(meta)
      const forgetDate = computeExpectedForgetDate(meta)

      // 距下一阶段提示：仅对正常成长中的卡片（嫩芽/绿叶/开花）展示；
      // 成长阶段由净历练(netReps)单一驱动，故只需算「还差几次复习」。
      // 逾期落叶/黄叶/已果实不显示成长进度（它们有各自的紧迫/完成语义）。
      let stageHint: string | null = null
      // 成长进度只在"树上且还没长成果实"时展示；出事的块有更紧迫的身份徽标
      const onTree = status === 'bud' || status === 'normal' || status === 'excellent' || status === 'prime'
      if (onTree && getGrowthStage(meta) !== 'fruit') {
        const hint = nextStageHint(getNetReps(meta))
        if (hint.next) {
          stageHint = hint.needReviews > 0
            ? `距${GROWTH_STAGE_CONFIG[hint.next].label}：再培育 ${hint.needReviews} 次`
            : `距${GROWTH_STAGE_CONFIG[hint.next].label}：即将达成`
        } else {
          stageHint = `已长成果实 ${GROWTH_STAGE_CONFIG.fruit.icon}`
        }
      }

      return {
        ...block,
        status,
        quality,
        qualityPct,
        forgetDate,
        reviewCount,
        daysSinceReview,
        stageHint
      }
    })
  }, [blocks, memoryMeta])

  const filteredBlocks = useMemo(() => {
    const list = activeState === 'tree'
      ? blocksWithState.filter(b => isOnTreeStatus(b.status))
      : blocksWithState.filter(b => b.status === activeState)
    // 「看树」要先看到值得骄傲的：果实 → 开花 → 其他，同级按复习次数
    const stageRank = (b: BlockWithState) => {
      const g = getGrowthStage(memoryMeta[b.id] ?? {})
      return g === 'fruit' ? 0 : g === 'flower' ? 1 : 2
    }
    return [...list].sort((a, b) => stageRank(a) - stageRank(b) || b.reviewCount - a.reviewCount)
  }, [blocksWithState, activeState, memoryMeta])

  const stateCounts = useMemo(() => {
    const counts: Record<BlockStatus, number> = {
      frozen: 0, thaw: 0, fallen: 0, loose: 0, prime: 0, excellent: 0, normal: 0, bud: 0
    }
    blocksWithState.forEach(b => {
      counts[b.status]++
    })
    return counts
  }, [blocksWithState])

  const handleBlockClick = useCallback((block: BlockWithState) => {
    setSelectedBlock(block)
  }, [])

  const handleCloseDetail = useCallback(() => {
    setSelectedBlock(null)
  }, [])

  const vitality = useMemo(() => getTreeVitality(tree), [tree])

  /** 树上块数（嫩芽 + 普通 + 优质 + 精品）—— tab 与空态都用它 */
  const onTreeCount = useMemo(
    () => blocksWithState.filter(b => isOnTreeStatus(b.status)).length,
    [blocksWithState],
  )

  /** 首排只留三种「处境」，其余身份进「更多身份」（2026-11-05 批 2） */
  const primaryStates: (BlockStatus | 'tree')[] = ['tree', 'fallen', 'frozen']
  const extraStates: BlockStatus[] = ['loose', 'thaw']
  const extraCount = extraStates.reduce((n, s) => n + stateCounts[s], 0)

  const renderStateTab = (state: BlockStatus | 'tree') => {
    const config = state === 'tree'
      ? { icon: '🌳', label: '树上', count: onTreeCount }
      : { icon: STATUS_CONFIG[state].icon, label: STATUS_CONFIG[state].label, count: stateCounts[state] }

    return (
      <button
        key={state}
        className={`hb-tree-drawer-state-tab ${activeState === state ? 'active' : ''}`}
        onClick={() => setActiveState(state)}
      >
        <span className="hb-tree-drawer-state-icon">{config.icon}</span>
        <span className="hb-tree-drawer-state-label">{config.label}</span>
        <span className="hb-tree-drawer-state-count">{config.count}</span>
      </button>
    )
  }

  return (
    <div className="hb-tree-drawer-backdrop" onClick={onClose}>
      <div className="hb-tree-drawer hb-eco-card-tint" onClick={(e) => e.stopPropagation()}>
        <EcoCardCorner variant="ranger" />
        <div className="hb-tree-drawer-header">
          <button className="hb-tree-drawer-back-btn" onClick={onClose}>
            ← 返回
          </button>
          <div className="hb-tree-drawer-title">
            <span className="hb-tree-drawer-icon">🌳</span>
            <span className="hb-tree-drawer-name">{tree.name}</span>
          </div>
          <div className="hb-tree-drawer-health">健康度{health}%</div>
          <div 
            style={{ display: 'inline-block', marginLeft: '8px', padding: '2px 8px', fontSize: '12px', borderRadius: '10px', border: '1px solid', color: vitality.color, borderColor: vitality.color, background: 'rgba(255,255,255,0.04)' }}
            title="由开花/绿叶占比派生的生机状态"
          >
            {vitality.icon} {vitality.label}
          </div>
        </div>

        <div className="hb-tree-drawer-state-tabs">
          {primaryStates.map(renderStateTab)}
          {(extraCount > 0 || extraStates.includes(activeState as BlockStatus)) && (
            <button
              className="hb-tree-drawer-state-tab"
              onClick={() => setShowAllStates(v => !v)}
              title="松动 / 苔原（按主题清点用）"
            >
              <span className="hb-tree-drawer-state-icon">⋯</span>
              <span className="hb-tree-drawer-state-label">更多身份</span>
              <span className="hb-tree-drawer-state-count">{extraCount}</span>
            </button>
          )}
        </div>
        {(showAllStates || extraStates.includes(activeState as BlockStatus)) && extraStates.some(s => stateCounts[s] > 0 || activeState === s) && (
          <div className="hb-tree-drawer-state-tabs">
            {extraStates.map(renderStateTab)}
          </div>
        )}
        {activeState !== 'tree' && (
          <div style={{ padding: '6px 12px 0', fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic', lineHeight: 1.5 }}>
            这里只是按主题清点；掉落 → 落叶堆、冻结 → 冻土、松动 → 松动枝、苔原 → 苔原区。
          </div>
        )}

        <div className="hb-tree-drawer-content">
          {filteredBlocks.length > 0 ? (
            <div className="hb-tree-drawer-block-list">
              {filteredBlocks.map((block) => (
                <div 
                  key={block.id} 
                  className="hb-tree-drawer-block-item"
                  onClick={() => handleBlockClick(block)}
                >
                  <span className="hb-tree-drawer-block-icon">{STATUS_CONFIG[block.status].icon}</span>
                  <div className="hb-tree-drawer-block-info">
                    <div className="hb-tree-drawer-block-title" title={block.title || block.content.substring(0, 50)}>
                      {block.title || block.content.substring(0, BLOCK_TITLE_MAX_CHARS) + '...'}
                    </div>
                    <div className="hb-tree-drawer-block-meta">
                      <span>复习 {block.reviewCount} 次</span>
                      {block.forgetDate && (
                        <span className="hb-tree-drawer-block-overdue">
                          预计遗忘 {new Date(block.forgetDate).toLocaleDateString('zh-CN')}
                        </span>
                      )}
                      {block.daysSinceReview > 7 && (
                        <span className="hb-tree-drawer-block-overdue">
                          已 {Math.floor(block.daysSinceReview)} 天未复习
                        </span>
                      )}
                      {block.stageHint && (
                        <span className="hb-tree-drawer-block-stage">🌱 {block.stageHint}</span>
                      )}
                    </div>
                  </div>
                  <div className="hb-tree-drawer-block-actions">
                    <button 
                      className="hb-tree-drawer-action-mini"
                      onClick={(e) => { e.stopPropagation(); onWater(block.id) }}
                      title="浇水"
                    >
                      🌱
                    </button>
                    <button 
                      className="hb-tree-drawer-action-mini"
                      onClick={(e) => { e.stopPropagation(); onReview(block.id) }}
                      title="培育 / 照看（复习）"
                    >
                      📖
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="hb-tree-drawer-empty">
              <span className="hb-tree-drawer-empty-icon">🌱</span>
              <span className="hb-tree-drawer-empty-text">暂无{activeState === 'tree' ? '树上' : STATUS_CONFIG[activeState]?.label || ''}身份的卡片</span>
            </div>
          )}
        </div>

        {selectedBlock && (
          <div className="hb-tree-drawer-detail-modal" onClick={handleCloseDetail}>
            <div className="hb-tree-drawer-detail" onClick={(e) => e.stopPropagation()}>
              <div className="hb-tree-drawer-detail-header">
                <span className="hb-tree-drawer-detail-icon">{STATUS_CONFIG[selectedBlock.status].icon}</span>
                <span className="hb-tree-drawer-detail-title">{STATUS_CONFIG[selectedBlock.status].label}</span>
                <button className="hb-tree-drawer-detail-close" onClick={handleCloseDetail}>×</button>
              </div>
              <div className="hb-tree-drawer-detail-body">
                <div className="hb-tree-drawer-detail-content">
                  {selectedBlock.title && (
                    <div className="hb-tree-drawer-detail-title-text">{selectedBlock.title}</div>
                  )}
                  <div className="hb-tree-drawer-detail-content-text">{selectedBlock.content}</div>
                </div>
                <div className="hb-tree-drawer-detail-meta">
                  <div className="hb-tree-drawer-detail-meta-item">
                    <span className="hb-tree-drawer-detail-meta-label">文件</span>
                    <span className="hb-tree-drawer-detail-meta-value">{selectedBlock.fileName}</span>
                  </div>
                  <div className="hb-tree-drawer-detail-meta-item">
                    <span className="hb-tree-drawer-detail-meta-label">复习次数</span>
                    <span className="hb-tree-drawer-detail-meta-value">{selectedBlock.reviewCount} 次</span>
                  </div>
                  <div className="hb-tree-drawer-detail-meta-item">
                    <span className="hb-tree-drawer-detail-meta-label">上次复习</span>
                    <span className="hb-tree-drawer-detail-meta-value">
                      {selectedBlock.daysSinceReview < 1 ? '今天' : 
                       selectedBlock.daysSinceReview < 7 ? `${Math.floor(selectedBlock.daysSinceReview)} 天前` :
                       `${Math.floor(selectedBlock.daysSinceReview)} 天前`}
                    </span>
                  </div>
                </div>
              </div>
              <div className="hb-tree-drawer-detail-footer">
                <button 
                  className="hb-tree-drawer-detail-btn"
                  onClick={(e) => { e.stopPropagation(); onWater(selectedBlock.id); handleCloseDetail(); }}
                >
                  🌱 浇水
                </button>
                <button 
                  className="hb-tree-drawer-detail-btn hb-tree-drawer-detail-btn-primary"
                  onClick={(e) => { e.stopPropagation(); onReview(selectedBlock.id); handleCloseDetail(); }}
                >
                  📖 培育 / 照看
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

