/**
 * 护林员日志 — 今日复习聚合面板
 * 显示在主视图顶部，标题栏下方。
 * 聚合「逾期落叶 / 今日浇水 / 即将到期」为一张"今日复习队列"，
 * 并提供「一键连续复习」打开 BatchReviewModal 连续过卡。
 *
 * §v3 瘦身（2026-10-16 真机截图）：一行只留「状态图标 + 标题 + 主题 + 到期/逾期」。
 *   删排名 #N —— 它是**全局队列位次**，本面板按分区展示，分区内 #N 并不连续，用户只会当成 bug；
 *     顺序本身就是信息，不需要编号。
 *   删「推荐 N 天 · 难度易」—— 与同一行的「逾期 N 天」时间尺度矛盾，且复习屏 4 档按钮已各显示一次。
 *   每卡那个 44px「💧 浇水」大按钮 → 每个分区一个批量按钮（逾期 311 张 = 311 个按钮墙）。
 *   「即将逾期」区不给批量浇水 —— 提前浇水会打乱排程。
 */
import React, { useMemo, useState } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import { FALLBACK_FIRST_INTERVAL_DAYS } from './constants'
import { HighlightBlock } from '../../types'
import { TIME } from '../../constants'
import { MemoryMeta, GlobalLitterData } from './types'
import { previewNextInterval, retrievability } from './hooks/useReviewActions'
import { ConceptTip } from '../ConceptTip'
import { forestMetaphors } from '../MetaphorDict'
import { EcoCardCorner } from './EcoCard'
import { STATUS_CONFIG, computeStatus, getGrowthStage } from './types'
import { buildTodayQueue } from './utils/reviewQueue'

/** 取某块的身份徽标图标（新身份口径；meta 可能还没加载，兜底 {}） */
function statusIconOf(meta: MemoryMeta | undefined, createdAt: number): string {
  return STATUS_CONFIG[computeStatus(meta ?? {}, createdAt)].icon
}

interface Props {
  blocks: HighlightBlock[]
  memoryMeta: Record<string, MemoryMeta>
  litterData: GlobalLitterData
  /** §v3：整批浇水 —— 替代原先每卡一个 44px 大按钮 */
  onBatchWater: (blockIds: string[]) => void
  onHarvest: (blockId: string) => void
  onViewAll: () => void
  onBatchReview?: () => void
  /** §14.3：逾期分档边界（= 掉落满多少天沉入冻土），与主队列/落叶堆分组同源 */
  sinkShallow?: number
}


// 单张复习卡行（逾期/今日/即将到期共用）：展示图标、标题、到期信息、推荐顺序、推荐方案、质量、浇水按钮。
const ReviewItemRow: React.FC<{
  blockId: string
  title: string
  treeName: string
  stateIcon: string
  dueText: string
  urgent?: boolean
}> = ({ blockId, title, treeName, stateIcon, dueText, urgent }) => (
  <div
    key={blockId}
    className="hb-ranger-log-item"
    style={urgent ? { borderLeft: '3px solid #ef4444', background: 'rgba(239,68,68,0.06)' } : undefined}
  >
    <span className="hb-ranger-log-state">{stateIcon}</span>
    <span className="hb-ranger-log-info">
      <span className="hb-ranger-log-name">{title}</span>
      <span className="hb-ranger-log-tree">🌳 {treeName}</span>
      <span className="hb-ranger-log-recommend">
        <span className="hb-ranger-log-due" style={urgent ? { color: '#ef4444', fontWeight: 600 } : undefined}>{dueText}</span>
      </span>
    </span>
  </div>
)

export const RangerLog: React.FC<Props> = ({
  blocks,
  memoryMeta,
  litterData,
  onBatchWater,
  onHarvest,
  onViewAll,
  onBatchReview,
  sinkShallow,
}) => {
  // 视图模式：due=按到期日期（默认）；algorithmic=按 FSRS 记忆留存率推荐
  const [mode, setMode] = useState<'due' | 'algorithmic'>('due')

  // 今日待复习（含新卡：新卡也直接进入主复习队列，不再孤立在「新卡待学」）
  const todayItems = useMemo(() => {
    return litterData.today
      .slice(0, 8)
      .map(item => {
        const meta = memoryMeta[item.blockId]
        const isNew = item.status === 'new'
        return {
          ...item,
          isNew,
          stateIcon: isNew ? '🌱' : statusIconOf(meta, item.block.createdAt || Date.now()),
          treeName: item.block.theme || '野生灌木丛',
          title: item.block.title || item.block.content.substring(0, BLOCK_TITLE_MAX_CHARS),
        }
      })
  }, [litterData.today, memoryMeta])

  // 🧠 算法推荐：跨所有已排程卡（reviewCount>0 且有 fsrsStability），按 FSRS 可提取性 R 升序
  // （R 越小=记忆越接近遗忘、越该优先复习）。这是 FSRS 的核心排序维度，以往队列只用日期。
  const algorithmicItems = useMemo(() => {
    const now = Date.now()
    return blocks
      .map(b => {
        const m = memoryMeta[b.id]
        const stab = m?.fsrsStability ?? 0
        const reps = m?.reviewCount ?? 0
        if (reps <= 0 || stab <= 0) return null
        const elapsed = Math.max(0, (now - (m!.lastReview || now)) / TIME.MS_PER_DAY)
        const R = retrievability(stab, elapsed)
        return {
          blockId: b.id,
          block: b,
          stateIcon: '🧠',
          treeName: b.theme || '野生灌木丛',
          title: b.title || b.content.substring(0, BLOCK_TITLE_MAX_CHARS),
          R,
          nextReview: m!.nextReview || 0,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.R - b.R)
      .slice(0, 20)
  }, [blocks, memoryMeta])

  // 逾期落叶（最紧急，必须复习，优先于今日/即将到期）
  const overdueItems = useMemo(() => {
    return litterData.overdue.slice(0, 8).map(item => {
      const meta = memoryMeta[item.blockId]
      return {
        ...item,
        stateIcon: statusIconOf(meta, item.block.createdAt || Date.now()),
        treeName: item.block.theme || '野生灌木丛',
        title: item.block.title || item.block.content.substring(0, BLOCK_TITLE_MAX_CHARS),
      }
    })
  }, [litterData.overdue, memoryMeta])

  // 即将逾期（明后天）
  const upcomingItems = useMemo(() => {
    return litterData.upcoming.slice(0, 3).map(item => {
      const meta = memoryMeta[item.blockId]
      const nextReview = meta?.nextReview && meta.nextReview > item.block.createdAt && meta.nextReview > 0
        ? meta.nextReview
        : item.block.createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY
      const daysLeft = Math.ceil((nextReview - Date.now()) / TIME.MS_PER_DAY)
      return {
        ...item,
        daysLeft,
        treeName: item.block.theme || '野生灌木丛',
        title: item.block.title || item.block.content.substring(0, BLOCK_TITLE_MAX_CHARS),
      }
    })
  }, [litterData.upcoming, memoryMeta])

  // 可采摘果实（状态为果实且未被采摘）
  const harvestableFruits = useMemo(() => {
    return blocks
      .filter(b => {
        const meta = memoryMeta[b.id]
        if (!meta) return false
        // "是否果实"是**成长阶段**（净历练派生），与身份（逾期/冻结）无关
        return getGrowthStage(meta) === 'fruit' || !!meta.fruitProtected
      })
      .slice(0, 3)
      .map(b => ({
        block: b,
        title: b.title || b.content.substring(0, BLOCK_TITLE_MAX_CHARS),
      }))
  }, [blocks, memoryMeta])

  const totalPending = mode === 'algorithmic'
    ? overdueItems.length + algorithmicItems.length
    : overdueItems.length + todayItems.length + upcomingItems.length

  return (
    <div className="hb-ranger-log hb-memory-primary-card hb-eco-corner-host hb-eco-card-tint">
      <EcoCardCorner variant="ranger" />
      <div className="hb-ranger-log-header">
        <span className="hb-ranger-log-title">📋 {mode === 'algorithmic' ? '算法推荐复习' : '今日复习'}<ConceptTip item={forestMetaphors.items.find(item => item.key === 'ranger')!} /></span>
        <span className="hb-ranger-log-badge">{totalPending} 待办</span>
        <span className="hb-ranger-log-mode">
          <button
            className={mode === 'due' ? 'hb-ranger-log-mode-btn active' : 'hb-ranger-log-mode-btn'}
            onClick={() => setMode('due')}
            title="按到期日期排序（逾期→今日→即将）"
          >📅 按到期</button>
          <button
            className={mode === 'algorithmic' ? 'hb-ranger-log-mode-btn active' : 'hb-ranger-log-mode-btn'}
            onClick={() => setMode('algorithmic')}
            title="按 FSRS 记忆留存率排序：越接近遗忘越靠前"
          >🧠 按算法</button>
        </span>
        {onBatchReview && totalPending > 0 && (
          <button
            className="hb-ranger-log-batch"
            onClick={onBatchReview}
            title="按推荐顺序连续复习整张待复习队列"
          >
            ⚡ 一键连续复习
          </button>
        )}
        <button className="hb-ranger-log-viewall" onClick={onViewAll}>
          查看全部 →
        </button>
      </div>

      <div className="hb-ranger-log-body">
        {/* 逾期落叶（最紧急，必须复习 · 损失厌恶：红色紧迫样式，温和不闪烁） */}
        {overdueItems.length > 0 && (
          <div className="hb-ranger-log-section">
            <div className="hb-ranger-log-section-title" style={{ color: '#ef4444' }}>⚠️ 逾期落叶（记忆正在流失）</div>
            <div className="hb-ranger-log-list">
              {overdueItems.map(item => (
                <ReviewItemRow
                  blockId={item.blockId}
                  title={item.title}
                  treeName={item.treeName}
                  stateIcon={item.stateIcon}
                  dueText={`逾期${item.daysOverdue}天`}
                  urgent
                />
              ))}
            </div>
            <button className="hb-ranger-log-batchwater" onClick={() => onBatchWater(overdueItems.map(i => i.blockId))}>
              💧 浇水这 {overdueItems.length} 张
            </button>
          </div>
        )}

        {/* 今日浇水（仅「按到期」模式） */}
        {mode === 'due' && (
          <div className="hb-ranger-log-section">
            <div className="hb-ranger-log-section-title">💧 今日浇水<ConceptTip item={forestMetaphors.items.find(item => item.key === 'water')!} /></div>
            {todayItems.length > 0 ? (
              <div className="hb-ranger-log-list">
                {todayItems.map(item => (
                  <ReviewItemRow
                    blockId={item.blockId}
                    title={item.title}
                    treeName={item.treeName}
                    stateIcon={item.stateIcon}
                    dueText={item.isNew ? '待首次学习' : '今天到期'}
                  />
                ))}
                {todayItems.length > 0 && (
                  <button className="hb-ranger-log-batchwater" onClick={() => onBatchWater(todayItems.map(i => i.blockId))}>
                    💧 浇水这 {todayItems.length} 张
                  </button>
                )}
              </div>
            ) : (
              <div className="hb-ranger-log-empty">🎉 今天没有按日期待复习的卡片</div>
            )}
            {todayItems.some(i => i.isNew) && (
              <div className="hb-ranger-log-hint">🌱 带「待首次学习」的为新卡，已并入今日复习队列，首次复习后即进入正常排程。</div>
            )}
          </div>
        )}

        {/* 🧠 算法推荐（仅「按算法」模式）：按 FSRS 记忆留存率 R 升序 */}
        {mode === 'algorithmic' && algorithmicItems.length > 0 && (
          <div className="hb-ranger-log-section">
            <div className="hb-ranger-log-section-title">🧠 算法推荐（按记忆留存率，越该复习越靠前）</div>
            <div className="hb-ranger-log-list">
              {algorithmicItems.map(item => (
                <ReviewItemRow
                  blockId={item.blockId}
                  title={item.title}
                  treeName={item.treeName}
                  stateIcon={item.stateIcon}
                  dueText={`留存 ${Math.round(item.R * 100)}%`}
                  urgent={item.R < 0.9}
                />
              ))}
            </div>
            <button className="hb-ranger-log-batchwater" onClick={() => onBatchWater(algorithmicItems.map(i => i.blockId))}>
              💧 浇水这 {algorithmicItems.length} 张
            </button>
          </div>
        )}

        {/* 即将逾期（仅「按到期」模式） */}
        {mode === 'due' && upcomingItems.length > 0 && (
          <div className="hb-ranger-log-section">
            <div className="hb-ranger-log-section-title">⏰ 即将逾期</div>
            <div className="hb-ranger-log-list">
              {upcomingItems.map(item => (
                <ReviewItemRow
                  blockId={item.blockId}
                  title={item.title}
                  treeName={item.treeName}
                  stateIcon="⏰"
                  dueText={item.daysLeft > 0 ? `${item.daysLeft}天后到期` : `${Math.abs(item.daysLeft)}天前已到期`}
                />
              ))}
            </div>
          </div>
        )}

        {/* 可采摘果实 */}
        {harvestableFruits.length > 0 && (
          <div className="hb-ranger-log-section">
            <div className="hb-ranger-log-section-title">🍎 可采摘果实</div>
            <div className="hb-ranger-log-list">
              {harvestableFruits.map(fruit => (
                <div key={fruit.block.id} className="hb-ranger-log-item">
                  <span className="hb-ranger-log-state">🍎</span>
                  <span className="hb-ranger-log-info">
                    <span className="hb-ranger-log-name">{fruit.title}</span>
                    <span className="hb-ranger-log-tree">已成熟</span>
                  </span>
                  <button className="hb-ranger-log-btn hb-ranger-log-btn-harvest" onClick={() => onHarvest(fruit.block.id)}>
                    🧺 采摘
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {totalPending === 0 && harvestableFruits.length === 0 && (
          <div className="hb-ranger-log-empty-full">
            🌲 今日复习全部完成，森林安好。
          </div>
        )}
      </div>
    </div>
  )
}
