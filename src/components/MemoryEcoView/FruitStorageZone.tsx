import React, { useCallback, useMemo, useState } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import type { Fruit, FruitStorageData, ToolItem } from './types'
import type { HighlightBlock as HLBlock } from '../../types'
import { EcoCardCorner } from './EcoCard'
import { EcoStatusStrip } from './EcoStatusStrip'
import { adviseFruit } from './utils/ecoAdvisor'

interface WaitingFruit {
  block: HLBlock
  netReps: number
  title: string
}

interface FruitStorageZoneProps {
  storageData: FruitStorageData
  waitingFruits: WaitingFruit[]
  onUseTool: (tool: ToolItem) => void
  onRemoveFruit: (fruitId: string) => void
  onInsertNote: (fruit: Fruit) => void
  onSow: (fruit: Fruit) => void
  onPick: (blockId: string) => void
  /** §14.2 ①：果仓默认收起（只留头部四个统计当摘要），点一下展开；不传 = 永远展开 */
  collapsed?: boolean
  onToggleCollapse?: () => void
  /** §14.2 ③：分区建议条默认收进「总建议 → 明细」，由外层统一控制 */
  showAdvice?: boolean
}

type SourceFilter = 'all' | 'manual' | 'review'
type Tab = 'waiting' | 'fruits' | 'tools'

function freshnessLabel(ts: number): string {
  const days = Math.floor((Date.now() - ts) / (24 * 3600 * 1000))
  if (days <= 0) return '今天采摘'
  if (days === 1) return '昨天采摘'
  if (days < 30) return days + ' 天前采摘'
  return Math.floor(days / 30) + ' 个月前采摘'
}

export const FruitStorageZone: React.FC<FruitStorageZoneProps> = ({
  storageData,
  waitingFruits,
  onUseTool,
  onRemoveFruit,
  onInsertNote,
  onSow,
  onPick,
  collapsed = false,
  onToggleCollapse,
  showAdvice = true,
}) => {
  const getHarvestIcon = (h?: 'manual' | 'review') => (h === 'review' ? '🌿' : '🖐️')
  const getHarvestLabel = (h?: 'manual' | 'review') => (h === 'review' ? '自然成熟' : '手动采摘')

  const handleDragStart = useCallback((e: React.DragEvent, fruit: Fruit) => {
    e.dataTransfer.setData('text/plain', '[[' + (fruit.block.title || fruit.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)) + ']]')
    e.dataTransfer.effectAllowed = 'copy'
  }, [])

  const [activeTab, setActiveTab] = useState<Tab>(waitingFruits.length > 0 ? 'waiting' : 'fruits')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [showAll, setShowAll] = useState(false)

  // 按来源筛选（手动/自然成熟）+ 按采摘时间倒序（最新在前）
  const visibleFruits = useMemo(() => {
    const list = sourceFilter === 'all'
      ? storageData.fruits
      : storageData.fruits.filter(ff => (ff.harvestedBy ?? 'manual') === sourceFilter)
    return [...list].sort((a, b) => b.harvestedAt - a.harvestedAt)
  }, [storageData.fruits, sourceFilter])

  const displayedFruits = showAll ? visibleFruits : visibleFruits.slice(0, 8)

  // 头部四个统计本身就是最好的"收起摘要"，所以折叠时只留头部 + 一行提示。
  const header = (
    <div className="hb-fruit-header">
      <span className="hb-fruit-icon">🍎</span>
      <div
        className="hb-collapsible-title"
        onClick={onToggleCollapse}
        style={onToggleCollapse ? { cursor: 'pointer' } : undefined}
        title={onToggleCollapse ? (collapsed ? '展开果仓' : '收起果仓') : undefined}
      >
        <div className="hb-fruit-title">{onToggleCollapse ? (collapsed ? '▸' : '▾') : ''} 果藏区</div>
        <div className="hb-fruit-subtitle">知识资产储备库</div>
      </div>
      <div className="hb-fruit-stats">
        <div className="hb-fruit-stat-item">
          <div className="hb-fruit-stat-value">{storageData.totalCount}</div>
          <div className="hb-fruit-stat-label">总果实</div>
        </div>
        <div className="hb-fruit-stat-item waiting">
          <div className="hb-fruit-stat-value">{waitingFruits.length}</div>
          <div className="hb-fruit-stat-label">🍏待采摘</div>
        </div>
        <div className="hb-fruit-stat-item">
          <div className="hb-fruit-stat-value manual">{storageData.manualFruits}</div>
          <div className="hb-fruit-stat-label">🖐️手动</div>
        </div>
        <div className="hb-fruit-stat-item">
          <div className="hb-fruit-stat-value review">{storageData.reviewFruits}</div>
          <div className="hb-fruit-stat-label">🌿自然</div>
        </div>
      </div>
    </div>
  )

  if (collapsed) {
    return (
      <div className="hb-fruit-container hb-eco-corner-host hb-eco-card-tint">
        <EcoCardCorner variant="fruit" />
        {header}
        <div
          className="hb-zone-collapsed-hint"
          onClick={onToggleCollapse}
          title="展开果仓"
        >
          {storageData.totalCount} 颗果实 · 待采摘 {waitingFruits.length} · 工具 {storageData.tools.length}　▸ 点这里展开
        </div>
      </div>
    )
  }

  return (
    <div className="hb-fruit-container hb-eco-corner-host hb-eco-card-tint">
      <EcoCardCorner variant="fruit" />
      {header}

      {showAdvice && <EcoStatusStrip advice={adviseFruit({
        total: storageData.totalCount,
        manual: storageData.manualFruits,
        review: storageData.reviewFruits,
        tools: storageData.tools.length,
        waiting: waitingFruits.length,
      })} />}

      <div className="hb-fruit-tabs">
        <button
          className={'hb-fruit-tab-btn ' + (activeTab === 'waiting' ? 'active' : '')}
          onClick={() => setActiveTab('waiting')}
        >
          🍏 等待采摘{waitingFruits.length > 0 && <span className="hb-fruit-tab-count">{waitingFruits.length}</span>}
        </button>
        <button
          className={'hb-fruit-tab-btn ' + (activeTab === 'fruits' ? 'active' : '')}
          onClick={() => setActiveTab('fruits')}
        >
          🍎 果实库{storageData.totalCount > 0 && <span className="hb-fruit-tab-count">{storageData.totalCount}</span>}
        </button>
        <button
          className={'hb-fruit-tab-btn ' + (activeTab === 'tools' ? 'active' : '')}
          onClick={() => setActiveTab('tools')}
        >
          📦 工具库{storageData.tools.length > 0 && <span className="hb-fruit-tab-count">{storageData.tools.length}</span>}
        </button>
      </div>

      {activeTab === 'waiting' && (
        <div className="hb-fruit-section">
          <div className="hb-fruit-section-title">
            <span>🍏 等待采摘</span>
            <span className="hb-fruit-section-hint">森林里已成熟、尚未存入果仓的果实</span>
          </div>
          {waitingFruits.length > 0 ? (
            <div className="hb-fruit-grid">
              {waitingFruits.map((w) => (
                <div
                  key={w.block.id}
                  className="hb-fruit-waiting-card"
                  title={w.title + '\n历练 ' + w.netReps + ' 次 · 拖拽可创建引用'}
                >
                  <span className="hb-fruit-source-icon">🍏</span>
                  <div className="hb-fruit-content">{w.block.content}</div>
                  <div className="hb-fruit-meta">
                    <span>历练 {w.netReps} 次</span>
                    <span>·</span>
                    <span>{w.title}</span>
                  </div>
                  <div className="hb-fruit-actions">
                    <button
                      className="hb-fruit-pick-btn"
                      onClick={(e) => { e.stopPropagation(); onPick(w.block.id) }}
                      title="采摘入库"
                    >
                      🧺 采摘
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="hb-fruit-empty">
              <span className="hb-fruit-empty-icon">🌳</span>
              <div>森林里暂时没有成熟的果实待采摘</div>
              <div className="hb-fruit-empty-hint">卡片历练满 6 次（netReps≥6）会自动成熟，可在此一键采摘</div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'fruits' && (
        <div className="hb-fruit-section">
          <div className="hb-fruit-section-title">
            <span>🍎 果实仓库</span>
            <div className="hb-fruit-filter">
              {(['all', 'manual', 'review'] as SourceFilter[]).map((fl) => (
                <button
                  key={fl}
                  className={'hb-fruit-filter-btn ' + (sourceFilter === fl ? 'active' : '')}
                  onClick={() => { setSourceFilter(fl); setShowAll(false) }}
                >
                  {fl === 'all' ? '全部' : fl === 'manual' ? '🖐️手动' : '🌿自然'}
                </button>
              ))}
            </div>
          </div>
          {visibleFruits.length > 0 ? (
            <div className="hb-fruit-grid">
              {displayedFruits.map((fruit) => (
                <div
                  key={fruit.id}
                  className="hb-fruit-card"
                  draggable
                  onDragStart={(e) => handleDragStart(e, fruit)}
                  title={getHarvestLabel(fruit.harvestedBy) + ': ' + fruit.block.content + '\n拖拽可创建引用'}
                >
                  <span className="hb-fruit-source-icon">{getHarvestIcon(fruit.harvestedBy)}</span>
                  <span className={'hb-fruit-badge ' + (fruit.harvestedBy === 'review' ? 'review' : 'manual')}>{getHarvestLabel(fruit.harvestedBy)}</span>
                  <div className="hb-fruit-content">{fruit.block.content}</div>
                  <div className="hb-fruit-meta">
                    <span>{getHarvestLabel(fruit.harvestedBy)}</span>
                    <span>·</span>
                    <span className="hb-fruit-freshness">{freshnessLabel(fruit.harvestedAt)}</span>
                  </div>
                  <div className="hb-fruit-actions">
                    <button
                      className="hb-fruit-action-btn"
                      onClick={(e) => { e.stopPropagation(); onInsertNote(fruit) }}
                      title="插入到笔记"
                    >
                      📋
                    </button>
                    <button
                      className="hb-fruit-action-btn"
                      onClick={(e) => { e.stopPropagation(); onSow(fruit) }}
                      title="播种为新主题树"
                    >
                      🌱
                    </button>
                    <button
                      className="hb-fruit-action-btn"
                      onClick={(e) => { e.stopPropagation(); onRemoveFruit(fruit.id) }}
                      title="删除果实"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="hb-fruit-empty">
              <span className="hb-fruit-empty-icon">📭</span>
              <div>果藏空空如也</div>
              <div className="hb-fruit-empty-hint">
                {sourceFilter === 'all' ? '将已掌握的知识采摘存入果藏' : '该来源暂无果实'}
              </div>
            </div>
          )}
          {visibleFruits.length > 8 && (
            <button className="hb-fruit-show-more-btn" onClick={() => setShowAll((v) => !v)}>
              {showAll ? '▲ 收起' : '▼ 查看全部 (' + visibleFruits.length + ')'}
            </button>
          )}
        </div>
      )}

      {activeTab === 'tools' && (
        <div className="hb-fruit-section">
          <div className="hb-fruit-section-title">📦 工具库</div>
          <div className="hb-fruit-tool-info">
            💡 工具库收藏常用的「思维模型」。点「使用」会把模型文字插入当前笔记，并记录使用次数；内置的 8 个模型已预装，也可在复习中积累你自己的框架。
          </div>
          {storageData.tools.length > 0 ? (
            <div className="hb-fruit-tool-list">
              {storageData.tools.map((tool) => (
                <div
                  key={tool.id}
                  className="hb-fruit-tool-item"
                  title={tool.description}
                >
                  <span className="hb-fruit-tool-name">{tool.name}</span>
                  <span className="hb-fruit-usage-badge">使用 {tool.usageCount} 次</span>
                  <button
                    className="hb-fruit-tool-use-btn"
                    onClick={(e) => { e.stopPropagation(); onUseTool(tool) }}
                    title="插入此思维模型到笔记"
                  >
                    使用
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="hb-fruit-empty">
              <span className="hb-fruit-empty-icon">🔧</span>
              <div>暂无工具</div>
              <div className="hb-fruit-empty-hint">常用的思维模型会自动收录到这里</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
