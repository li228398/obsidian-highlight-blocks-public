import React from 'react'
import * as ReactDOM from 'react-dom/client'
import { HighlightBlock } from '../../types'
import { getMemoryService } from '../../services/memoryService'
import { safeTags } from '../../core/schemaGuards'
import { ErrorBoundary } from '../ErrorBoundary'
let _portalRoot: ReturnType<typeof ReactDOM.createRoot> | null = null
let _portalEl: HTMLDivElement | null = null
function getPortalEl(): HTMLDivElement {
  if (_portalEl && document.body.contains(_portalEl)) return _portalEl
  _portalEl = document.createElement('div')
  _portalEl.id = 'hb-inline-review-portal'
  _portalEl.style.position = 'fixed'
  _portalEl.style.inset = '0'
  _portalEl.style.zIndex = '10000'
  _portalEl.style.pointerEvents = 'none'
  document.body.appendChild(_portalEl)
  return _portalEl
}
function renderPortal(node: React.ReactNode) {
  const el = getPortalEl()
  if (!_portalRoot) _portalRoot = ReactDOM.createRoot(el)
  _portalRoot.render(
    <ErrorBoundary fallback="复习面板加载出错">
      {node}
    </ErrorBoundary>
  )
}
function cleanupPortal() {
  if (_portalRoot) {
    _portalRoot.unmount()
    _portalRoot = null
  }
  if (_portalEl && document.body.contains(_portalEl)) {
    document.body.removeChild(_portalEl)
  }
  _portalEl = null
}
import { TIME } from '../../constants'
import { GROWTH_NET_REPS } from './constants'
import { ReviewQuality, ReviewDifficulty, MemoryMeta, BlockStatus, STATUS_CONFIG, GROWTH_STAGE_CONFIG, computeStatus, FrozenLevel, nextStageHint, getGrowthStage } from './types'
import { previewNextInterval } from './hooks/useReviewActions'
import { isLeech, computeExpectedForgetDate } from './utils/retention'
import { getLeechThreshold } from '../../core/memory/analyticsStorage'
import { EcoCardCorner } from './EcoCard'

// 复习按钮配置（rating 沿用 FSRS 量纲：1=Again 2=Hard 3=Good 4=Easy）
const REVIEW_BUTTONS: {
  quality: ReviewQuality
  difficulty: ReviewDifficulty
  rating: number
  label: string
  emoji: string
  className: string
  border: string
}[] = [
  { quality: 'mastered', difficulty: 'easy', rating: 4, label: '完美', emoji: '🌟', className: 'hb-memory-review-btn-mastered', border: '#22c55e' },
  { quality: 'review', difficulty: 'medium', rating: 3, label: '良好', emoji: '😊', className: 'hb-memory-review-btn-good', border: '#06b6d4' },
  { quality: 'hard', difficulty: 'hard', rating: 2, label: '困难', emoji: '😓', className: 'hb-memory-review-btn-hard', border: '#f59e0b' },
  { quality: 'forget', difficulty: 'hard', rating: 1, label: '忘记', emoji: '😵', className: 'hb-memory-review-btn-forget', border: '#ef4444' },
]

interface InlineReviewModalProps {
  reviewingBlock: HighlightBlock
  memoryMeta: Record<string, MemoryMeta>
  onClose: () => void
  onReview: (quality: ReviewQuality, difficulty: ReviewDifficulty) => void
  onSetFrozenLevel?: (blockId: string, level: FrozenLevel) => void  // #5：困难卡暂缓/恢复
  // 🧭 探索模式（补强好奇心）：先展示谜面提示，揭晓后再复习；不占每日配额
  exploreMode?: boolean
  exploreHint?: string      // 谜面提示语（揭晓前展示）
  exploreProgress?: string  // 进度，如 "1 / 3"
  /**
   * 本轮/今日进度备注（如「今日已评 3 张 · 队列还剩 12 张」）。
   * 单卡复习这条路没有队列，评完就关窗，不给一行字用户就不知道后面还有多少 —— 不传则不显示。
   */
  roundNote?: string
  /**
   * 「先回忆后揭晓」（设置项，**默认关**）：开启后普通复习卡也先遮住正文，点「揭晓答案」或按空格
   * 才出现评分按钮（批量复习屏本来就遮内容）。默认关 = 不打扰现在的"直接看全文"习惯。
   */
  recallFirst?: boolean
}

export const InlineReviewModal: React.FC<InlineReviewModalProps> = ({
  reviewingBlock,
  memoryMeta,
  onClose,
  onReview,
  onSetFrozenLevel,
  exploreMode = false,
  exploreHint,
  exploreProgress,
  roundNote,
  recallFirst = false,
}) => {
  // 探索模式 / 「先回忆后揭晓」：默认遮挡内容（谜面态），点击揭晓后显示；切换卡片时自动重置
  const maskByDefault = exploreMode || recallFirst
  const [revealed, setRevealed] = React.useState(!maskByDefault)
  React.useEffect(() => { setRevealed(!(exploreMode || recallFirst)) }, [reviewingBlock.id, exploreMode, recallFirst])
  // 关闭时清理 portal
  React.useEffect(() => { return () => { cleanupPortal() } }, [])
  /** §v3：卡片细节默认收起 —— 7 行仪表数据常驻是"仪表盘型"而不是"闪卡型"，
   *  一流闪卡的复习界面是零干扰的。收起而非卸载：里面没有副作用，但保持挂载最安全。 */
  const [infoOpen, setInfoOpen] = React.useState(false)
  // §v3 快捷键（对标 Anki）：1/2/3/4 = 忘记/困难/良好/完美；探索模式下空格 = 揭晓。
  // 输入框内不拦截，避免影响 Obsidian 自己的输入。
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      // 遮住答案时**只认揭晓键**：1–4 不生效，否则等于"没看答案就评分"，把主动回忆做成了摆设
      if (maskByDefault && !revealed) {
        if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setRevealed(true) }
        return
      }
      const idx = ['1', '2', '3', '4'].indexOf(e.key)
      if (idx < 0) return
      const btn = REVIEW_BUTTONS.find(b => b.rating === idx + 1)
      if (!btn) return
      e.preventDefault()
      onReview(btn.quality, btn.difficulty)
      getMemoryService()?.append('review', reviewingBlock.id, `复习了《${reviewingBlock.title || reviewingBlock.content.slice(0, 12)}》`)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [maskByDefault, revealed, reviewingBlock.id, onReview])

  const blockMeta = memoryMeta[reviewingBlock.id]
  // 身份（唯一）：逾期/冻结/苔原/树上三档；成长阶段另走 getGrowthStage
  const status: BlockStatus = blockMeta
    ? computeStatus(blockMeta, reviewingBlock.createdAt)
    : 'bud'
  const treeId = blockMeta?.attachedTreeId || ''
  const sc = STATUS_CONFIG[status] || STATUS_CONFIG.bud

  const sourceLabel = treeId && treeId !== 'wild'
    ? `🌳 ${treeId}`
    : '🌿 野生灌木丛'

  const reviewCount = blockMeta?.reviewCount || 0
  const lastReview = blockMeta?.lastReview || 0
  const interval = blockMeta?.interval || 0
  const daysAgo = lastReview
    ? Math.floor((Date.now() - lastReview) / TIME.MS_PER_DAY)
    : null

  // 来源、字数、记忆强度、成长进度（与批量复习卡对齐：优化复习卡片）
  const sourceName = reviewingBlock.fileName
    || (reviewingBlock.filePath ? reviewingBlock.filePath.replace(/\\/g, '/').split('/').pop() : '')
    || '未知来源'
  const wordCount = (reviewingBlock.content || '').replace(/\s/g, '').length
  const stability = blockMeta?.fsrsStability ?? 0
  const netReps = (blockMeta?.fsrsReps ?? reviewCount) - (blockMeta?.fsrsLapses ?? 0)
  const hint = nextStageHint(netReps)
  const stageProgress = hint.next
    ? `距${GROWTH_STAGE_CONFIG[hint.next].label}还需${hint.needReviews > 0 ? ` 培育${hint.needReviews}次` : ''}`.trim()
    : '已长成果实 · 长期记忆'
  // 成长阶段进度（生态感）：本阶段起点 → 下一阶段阈值之间的完成比例，阈值与 getGrowthStage 同源
  const stageStart = netReps >= GROWTH_NET_REPS.fruit ? GROWTH_NET_REPS.fruit
    : netReps >= GROWTH_NET_REPS.flower ? GROWTH_NET_REPS.flower
      : netReps >= GROWTH_NET_REPS.leaf ? GROWTH_NET_REPS.leaf : 0
  const stageEnd = hint.next ? GROWTH_NET_REPS[hint.next] : GROWTH_NET_REPS.fruit
  const stagePct = stageEnd > stageStart
    ? Math.max(0, Math.min(100, Math.round(((netReps - stageStart) / (stageEnd - stageStart)) * 100)))
    : 100
  const forgetDate = computeExpectedForgetDate(blockMeta)

  // 将弹窗 portal 到 document.body，彻底避开 Obsidian 视图层叠上下文的 clip/transform 裁剪
  const modalJsx = React.useMemo(() => (
    <div className="hb-memory-modal-backdrop" onClick={onClose} style={{ pointerEvents: 'auto' } as React.CSSProperties}>
      <div className={`hb-memory-modal-container hb-eco-card-tint${blockMeta?.tundraPending ? ' hb-tundra-review' : ''}`} onClick={(e) => e.stopPropagation()}>
        <EcoCardCorner variant="vine" />
        <div
          className="hb-memory-modal-header"
          style={{
            background: 'var(--background-secondary)',
          }}
        >
          <div className="hb-memory-modal-header-content">
            <div className="hb-memory-modal-header-left">
              <span className="hb-memory-modal-state-icon">{sc.icon}</span>
              <div className="hb-memory-modal-header-info">
                {/* 分类标签：以「落叶/新叶/果实…」表达卡片归属，替代原顶部颜色线 */}
                <span className="hb-memory-review-category" style={{ color: sc.color }}>
                  {sc.icon} {sc.label}
                </span>
                <span className="hb-memory-modal-source">{sourceLabel}</span>
                {/* §v3：成长阶段改头部小角标 —— 正向激励要看得见，但不该占一整行 */}
                <span className="hb-memory-review-stage-chip" title={`${stageProgress} · 本阶段进度 ${stagePct}%`}>
                  {GROWTH_STAGE_CONFIG[getGrowthStage(blockMeta ?? {})].icon} {netReps > 0 ? `培育 ${netReps} 次` : '未培育'}
                  <span className="hb-memory-review-stage-bar" aria-hidden>
                    <span style={{ width: stagePct + '%' }} />
                  </span>
                </span>
                {blockMeta?.tundraPending && (
                  <span className="hb-memory-review-tundra-badge">🏔️ 苔原 · 复习一次回归正常</span>
                )}
                {blockMeta && isLeech(blockMeta, getLeechThreshold()) && (
                  <span className="hb-memory-review-leech">
                    🐌 困难卡
                  </span>
                )}
              </div>
            </div>
            <button
              className="hb-memory-modal-close-btn"
              onClick={onClose}
              style={{ color: sc.color }}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="hb-memory-modal-body">
          {/* 🧭 探索横幅：低压提示（不占每日配额） */}
          {exploreMode && (
            <div className="hb-memory-explore-banner">
              <span className="hb-memory-explore-badge">🧭 自由探索 · 不占每日配额</span>
              {exploreProgress && <span className="hb-memory-explore-progress">{exploreProgress}</span>}
            </div>
          )}

          <div className="hb-memory-review-card">
            {exploreMode && !revealed ? (
              /* 谜面态：只给提示与来源，遮挡内容，激发好奇 */
              <div className="hb-memory-explore-riddle" onClick={() => setRevealed(true)} role="button" tabIndex={0} title="点击或按空格揭晓">
                <div className="hb-memory-explore-riddle-icon">🧭</div>
                {exploreHint && <div className="hb-memory-explore-prompt">{exploreHint}</div>}
                <div className="hb-memory-explore-riddle-origin">
                  <span className="hb-memory-review-origin-item">{sourceLabel}</span>
                  {safeTags(reviewingBlock).length > 0 && (
                    <span className="hb-memory-review-origin-item" title={safeTags(reviewingBlock).join(', ')}>
                      🏷️ {safeTags(reviewingBlock).slice(0, 2).join(' · ')}{safeTags(reviewingBlock).length > 2 ? ` +${safeTags(reviewingBlock).length - 2}` : ''}
                    </span>
                  )}
                  <span className="hb-memory-review-origin-item">✍️ {wordCount} 字</span>
                </div>
                <button className="hb-memory-explore-reveal-btn" onClick={() => setRevealed(true)}>
                  👀 揭晓
                </button>
              </div>
            ) : recallFirst && !revealed ? (
              /* 「先回忆后揭晓」遮面态：只露标题 / 来源 / 字数，正文遮住 —— 先回想，再验答案。
                 评分按钮在这期间整块不渲染（不是置灰）：看见了就会去点，主动回忆就白做了。 */
              <div
                className="hb-memory-recall-mask"
                onClick={() => setRevealed(true)}
                role="button"
                tabIndex={0}
                title="点击或按空格揭晓答案"
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRevealed(true) } }}
              >
                <div className="hb-memory-recall-mask-icon">🌱</div>
                {reviewingBlock.title && <div className="hb-memory-recall-mask-title">{reviewingBlock.title}</div>}
                <div className="hb-memory-recall-mask-hint">先在心里回想这块讲了什么，再看答案</div>
                <div className="hb-memory-review-origin">
                  <span className="hb-memory-review-origin-item" title={reviewingBlock.filePath || sourceName}>📄 {sourceName}</span>
                  <span className="hb-memory-review-origin-item">✍️ {wordCount} 字</span>
                  {safeTags(reviewingBlock).length > 0 && (
                    <span className="hb-memory-review-origin-item" title={safeTags(reviewingBlock).join(', ')}>
                      🏷️ {safeTags(reviewingBlock).slice(0, 2).join(' · ')}{safeTags(reviewingBlock).length > 2 ? ` +${safeTags(reviewingBlock).length - 2}` : ''}
                    </span>
                  )}
                </div>
                <button className="hb-memory-recall-reveal" onClick={(e) => { e.stopPropagation(); setRevealed(true) }}>
                  👀 揭晓答案
                </button>
              </div>
            ) : (
              <>
                {reviewingBlock.title && (
                  <div className="hb-memory-review-title">{reviewingBlock.title}</div>
                )}
                <div className="hb-memory-review-content">{reviewingBlock.content}</div>

                {/* 来源 + 字数（高亮块出处信息，与批量复习卡对齐） */}
                <div className="hb-memory-review-origin">
                  <span className="hb-memory-review-origin-item" title={reviewingBlock.filePath || sourceName}>
                    📄 {sourceName}
                  </span>
                  <span className="hb-memory-review-origin-item">✍️ {wordCount} 字</span>
                  {safeTags(reviewingBlock).length > 0 && (
                    <span className="hb-memory-review-origin-item" title={safeTags(reviewingBlock).join(', ')}>
                      🏷️ {safeTags(reviewingBlock).slice(0, 2).join(' · ')}{safeTags(reviewingBlock).length > 2 ? ` +${safeTags(reviewingBlock).length - 2}` : ''}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          {/* 本轮进度：单卡复习没有队列，评完就关窗 —— 给一行字说明今天评了几张、后面还剩多少 */}
          {roundNote && (
            <div className="hb-memory-review-round">{roundNote}</div>
          )}

          {!(maskByDefault && !revealed) && (
          <div className="hb-memory-review-meta-wrap">
            <button
              className="hb-memory-review-info-toggle"
              onClick={() => setInfoOpen(!infoOpen)}
              aria-expanded={infoOpen}
              title="卡片细节（复习次数 / 间隔 / 记忆强度 / 成长进度）"
            >
              ⓘ {infoOpen ? '收起细节' : '卡片细节'}
            </button>
          <div className="hb-memory-review-meta" style={infoOpen ? undefined : { display: 'none' }}>
            {reviewCount > 0 && (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">复习次数</span>
                <span className="hb-memory-review-meta-value">{reviewCount} 次</span>
              </div>
            )}
            {daysAgo !== null && (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">上次复习</span>
                <span className="hb-memory-review-meta-value">
                  {daysAgo === 0 ? '今天' : `${daysAgo} 天前`}
                </span>
              </div>
            )}
            {blockMeta?.learningKind && blockMeta?.learningDueAt ? (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">下次重现</span>
                <span className="hb-memory-review-meta-value">
                  {Math.max(1, Math.ceil((blockMeta.learningDueAt - Date.now()) / 60000))} 分钟后
                </span>
              </div>
            ) : interval > 0 ? (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">复习间隔</span>
                <span className="hb-memory-review-meta-value">{interval} 天</span>
              </div>
            ) : null}
            <div className="hb-memory-review-meta-row">
              <span className="hb-memory-review-meta-label">记忆强度</span>
              <span className="hb-memory-review-meta-value" title="FSRS 稳定性天数（复习产出）">
                {blockMeta?.learningKind
                  ? '学习中 · 暂未稳定'
                  : stability >= 1
                  ? `${Math.round(stability)} 天`
                  : stability > 0
                    ? '<1 天'
                    : (reviewCount > 0 ? '— 复习后未建立' : '— 待建立（复习后建立）')}
              </span>
            </div>
            {reviewCount > 0 && forgetDate && (
              <div className="hb-memory-review-meta-row">
                <span className="hb-memory-review-meta-label">📉 预计遗忘</span>
                <span className="hb-memory-review-meta-value">{new Date(forgetDate).toLocaleDateString('zh-CN')}</span>
              </div>
            )}
            {/* 成长进度（正向激励：培育感 / 成就感） */}
            <div className="hb-memory-review-meta-row hb-memory-review-growth">
              <span className="hb-memory-review-meta-label">🌱 成长进度</span>
              <span className="hb-memory-review-meta-value">{stageProgress}</span>
            </div>
          </div>
          </div>
          )}
        </div>

        {!(maskByDefault && !revealed) && (
        <div className="hb-memory-modal-footer">
          {blockMeta && isLeech(blockMeta, getLeechThreshold()) && (
            <div className="hb-memory-review-leech-control" style={{ marginBottom: '12px', textAlign: 'center' }}>
              <button
                className="hb-memory-review-leech-btn"
                onClick={() => onSetFrozenLevel?.(reviewingBlock.id, blockMeta.frozenLevel === 'leech-suspended' ? 'none' : 'leech-suspended')}
              >
                {blockMeta.frozenLevel === 'leech-suspended' ? '🔄 恢复复习' : '⏸ 暂缓困难卡'}
              </button>
            </div>
          )}
          <div className="hb-memory-review-section">
            <span className="hb-memory-review-label">掌握程度</span>
            <div className="hb-memory-review-buttons">
              {REVIEW_BUTTONS.map((b) => {
                const nextDays = previewNextInterval(blockMeta, b.rating)
                return (
                  <button
                    key={b.quality}
                    className={`hb-memory-review-btn ${b.className}`}
                    onClick={() => {
                      onReview(b.quality, b.difficulty)
                      getMemoryService()?.append('review', reviewingBlock.id, `复习了《${reviewingBlock.title || reviewingBlock.content.slice(0, 12)}》`)
                    }}
                    style={{ borderColor: b.border }}
                  >
                    <span className="hb-memory-review-emoji">{b.emoji}</span>
                    <span>{b.label}</span>
                    <span className="hb-memory-review-interval-preview">{blockMeta?.learningKind ? '学习中' : `${nextDays}天`}</span>
                    <span className="hb-memory-review-key">{b.rating}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  ), [reviewingBlock.id, revealed, exploreMode, exploreHint, exploreProgress, roundNote, recallFirst, memoryMeta, onClose, onReview, onSetFrozenLevel, infoOpen, netReps, stageProgress])

  // 每次 modalJsx 变化（依赖变化）时，重新 render 到 portal
  React.useEffect(() => {
    renderPortal(modalJsx)
  }, [modalJsx])

  return null
}
