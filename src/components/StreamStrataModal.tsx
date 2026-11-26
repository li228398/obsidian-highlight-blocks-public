import React, { useState, useMemo, useEffect } from 'react'
import { App } from 'obsidian'
import type { HighlightBlock } from '../types'
import { HighlightBlockCard } from './HighlightBlockCard'
import { RandomRoamModal } from './RandomRoamModal'
import {
  StreamSession, StrataRange, groupByDay, filterByRange, resolveSession, dateKeyOf, sampleStream, sampleRain, pickStrataTimestamp, StreamKind, StrataDayGroup,
  nextRoamBatch, RoamProgress,
} from '../core/streamSampler'
import { getStreamHistory, pushStreamSession, removeStreamSession, getRainProgress, saveRainProgress, getStreamProgress, saveStreamProgress } from '../core/memory/analyticsStorage'

interface StreamStrataModalProps {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  tagColors?: Record<string, string>
  themes?: { name: string; color: string; templateId?: number | null }[]
  isMobile?: boolean
  showRelativeTime?: boolean
  streamCount?: number
  onCopy: (block: HighlightBlock) => void
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string) => void
  onToggleFavorite: (id: string) => void
  onTogglePlanToCite: (id: string) => void
  onRate?: (id: string, rating: number) => void
  onEdit: (block: HighlightBlock) => void
  onSaveContent: (id: string, content: string) => void
  onOpenInFlomo: (id: string) => void
  onClose: () => void
}

export function StreamStrataModal(props: StreamStrataModalProps) {
  const {
    app, plugin, blocks, tagColors = {}, themes = [], isMobile = false, showRelativeTime = true,
    streamCount = 10, onCopy, onNavigate, onToggleFavorite, onTogglePlanToCite, onRate = () => {}, onEdit, onSaveContent, onOpenInFlomo, onClose,
  } = props

  const [mode, setMode] = useState<'select' | 'stream' | 'strata'>('select')

  // 高亮块缓存可能加载较慢：blocks 为空时轮询 plugin.blocks，期间显示「加载中」，
  // 加载完自动出数据；加载完仍空才显示空态。避免缓存慢导致直接空白。
  const [liveBlocks, setLiveBlocks] = useState<HighlightBlock[]>(blocks)
  const [loading, setLoading] = useState<boolean>(blocks.length === 0)
  useEffect(() => {
    if (blocks.length > 0) { setLiveBlocks(blocks); setLoading(false); return }
    let timer: any = null
    let elapsed = 0
    const poll = () => {
      const fresh = (plugin?.blocks as HighlightBlock[] | undefined) ?? []
      if (fresh.length > 0) {
        setLiveBlocks(fresh); setLoading(false)
        if (timer) clearInterval(timer)
        return
      }
      elapsed += 300
      if (elapsed >= 8000) { setLoading(false); if (timer) clearInterval(timer) }
    }
    poll()
    timer = setInterval(poll, 300)
    return () => { if (timer) clearInterval(timer) }
  }, [blocks, plugin])

  const [streamKind, setStreamKind] = useState<StreamKind>('stream')
  const [streamTick, setStreamTick] = useState(0)
  const [showSea, setShowSea] = useState(false)
  const [seaTick, setSeaTick] = useState(0)
  const [replayBlocks, setReplayBlocks] = useState<HighlightBlock[] | undefined>(undefined)

  // 溪流/降水：轮次制存量阅读——从「本轮尚未抽过」的补集抽取，抽满一轮自动重置。
  const [streamBatch, setStreamBatch] = useState<HighlightBlock[]>([])
  const [roamRound, setRoamRound] = useState<number>(1)
  const [roamSeen, setRoamSeen] = useState<number>(0)
  const [roamJustCompleted, setRoamJustCompleted] = useState<boolean>(false)

  // 进入漫游 / 重新漫游时，按当前 kind 取独立游标的补集批次（只读不写：本批不算已读）
  const drawRoamBatch = () => {
    if (liveBlocks.length === 0) { setStreamBatch([]); return }
    const n = Math.max(1, Math.min(streamCount, 50))
    const progress: RoamProgress = streamKind === 'rain' ? getRainProgress() : getStreamProgress()
    const { batch } = nextRoamBatch(liveBlocks, progress, n, streamKind)
    setStreamBatch(batch)
    // 进度条显示「已读 X」= 持久化的 seen（不含本批，本批是即将读的）
    setRoamRound(progress.round)
    setRoamSeen(progress.seenIds.length)
    setRoamJustCompleted(false)
  }

  // 进入漫游 / 重新漫游 / 切换 kind 时，按当前 kind 取独立游标的补集批次
  useEffect(() => { drawRoamBatch() }, [streamTick, streamKind, liveBlocks, streamCount]) // eslint-disable-line react-hooks/exhaustive-deps

  const streamSeed = useMemo(() => `rnd-${streamTick}-${Date.now()}`, [streamTick])

  // 读完（走到最后一张/点完成）才把本批并入轮次进度并落盘——打开即计入已读的问题在此修掉
  const commitRoamBatch = (sessionBlocks: HighlightBlock[]) => {
    const blockIds = sessionBlocks.map(b => b.id)
    const progress: RoamProgress = streamKind === 'rain' ? getRainProgress() : getStreamProgress()
    const merged: RoamProgress = {
      seenIds: Array.from(new Set(progress.seenIds.concat(blockIds))),
      round: progress.round,
      updatedAt: Date.now(),
    }
    // 并入后若覆盖全集 → 标记本轮完成（下一轮将在下次抽取时重置并 round+1）
    const allIds = new Set(blocks.map(b => b.id))
    const completed = merged.seenIds.filter(id => allIds.has(id)).length >= allIds.size
    if (streamKind === 'rain') saveRainProgress(merged); else saveStreamProgress(merged)
    setRoamRound(merged.round)
    setRoamSeen(merged.seenIds.length)
    setRoamJustCompleted(completed)
    return completed
  }

  const handleStreamFinished = (sessionBlocks: HighlightBlock[]) => {
    pushStreamSession({
      date: dateKeyOf(Date.now()),
      seed: streamSeed,
      count: sessionBlocks.length,
      blockIds: sessionBlocks.map(b => b.id),
      kind: streamKind,
    }, plugin?.settings?.streamHistoryLimit ?? 20)
    // 回看（replay）不计轮次；正常漫游才把本批并入已读
    if (!replayBlocks) commitRoamBatch(sessionBlocks)
    setSeaTick(t => t + 1)
  }

  const sea = useMemo<StreamSession[]>(() => {
    return getStreamHistory()
  }, [seaTick])

  const reopenSession = (session: StreamSession) => {
    const resolved = resolveSession(session, blocks)
    setReplayBlocks(resolved.length > 0 ? resolved : undefined)
    setShowSea(false)
  }

  const onRemoveSession = (date: string) => {
    removeStreamSession(date)
    setSeaTick(t => t + 1)
  }

  // 地层：范围过滤 + 按天分组（按时间倒序，最新一天在上）
  // 默认展示「今日高亮块」；7/15/30 天切换不同范围的层。
  // 按天折叠：默认仅展开最新一天（今日），其余天折叠成层带，点击展开当天时间线——避免全展开高度爆炸。
  const [range, setRange] = useState<StrataRange>('today')
  const [expandedDay, setExpandedDay] = useState<string | null>(null)

  const strataGroups = useMemo(() => {
    const filtered = filterByRange(liveBlocks, range)
    return groupByDay(filtered)
  }, [liveBlocks, range])

  // 默认选中最新一天（今日/范围第一天）
  useEffect(() => {
    if (strataGroups.length > 0 && !expandedDay) {
      setExpandedDay(strataGroups[0].dateKey)
    }
  }, [strataGroups, expandedDay])

  // 地层头部文案：与 strataGroups 联动，必须在所有 early return 之前调用
  const header = useMemo(() => buildStrataHeader(strataGroups, range), [strataGroups, range])

  if (mode === 'select') {
    return (
      <div className="hb-stream-strata-modal" style={{ padding: isMobile ? '14px' : '22px 28px', maxWidth: 560, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-normal)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>🌊</span>
            <span>溪流与地层</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => plugin?.showTimeArchiveModal()}
              style={{ border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13, padding: '4px 10px', borderRadius: 6 }}
            >
              📖 时光档案
            </button>
            <button
              onClick={onClose}
              style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13, padding: '4px 8px' }}
            >
              退出 (Esc)
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            onClick={() => { setStreamKind('stream'); setMode('stream') }}
            className="hb-stream-strata-select-card stream"
          >
            <div className="hb-stream-strata-card-title">🌊 溪流 · 智能随机漫游</div>
            <div className="hb-stream-strata-card-desc">
              从「星标 / 收藏 / 精华」的高质量卡片里优先抽取约 60%，再从全库随机补足至 {streamCount} 粒。适合温习最有价值的记录。
            </div>
            <div className="hb-stream-strata-card-tags">
              <span className="hb-stream-strata-tag">高质量优先</span>
              <span className="hb-stream-strata-tag">每次 {streamCount} 粒</span>
              <span className="hb-stream-strata-tag">可评分 / 收藏 / 计划引用</span>
            </div>
          </button>

          <button
            onClick={() => { setStreamKind('rain'); setMode('stream') }}
            className="hb-stream-strata-select-card rain"
          >
            <div className="hb-stream-strata-card-title">🌧️ 降水 · 全库随机漫游</div>
            <div className="hb-stream-strata-card-desc">
              从全库完全随机抽 {streamCount} 粒，不设任何筛选。像雨天偶遇，适合发现意料之外的知识碎片。
            </div>
            <div className="hb-stream-strata-card-tags">
              <span className="hb-stream-strata-tag">全库随机</span>
              <span className="hb-stream-strata-tag">每次 {streamCount} 粒</span>
              <span className="hb-stream-strata-tag">不设筛选</span>
            </div>
          </button>

          <button
            onClick={() => setMode('strata')}
            className="hb-stream-strata-select-card strata"
          >
            <div className="hb-stream-strata-card-title">🪨 地层 · 今日时间轴</div>
            <div className="hb-stream-strata-card-desc">
              按天铺成地质层理，厚度随块数阶梯增长。默认展示今日高亮块，可切 7 / 15 / 30 天，像剖开岩层阅读当天采集痕迹。
            </div>
            <div className="hb-stream-strata-card-tags">
              <span className="hb-stream-strata-tag">今日默认</span>
              <span className="hb-stream-strata-tag">7 / 15 / 30 天</span>
              <span className="hb-stream-strata-tag">垂直时间线</span>
            </div>
          </button>
        </div>
      </div>
    )
  }

  // ================= 溪流模式 =================
  if (mode === 'stream') {
    if (showSea) {
      return (
        <div className="hb-sea-page hb-stream-strata-modal" data-mobile={isMobile}>
          <div className="hb-sea-header">
            <div className="hb-sea-title">🌊 大海 · 汇入的漫游</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => { setShowSea(false); setReplayBlocks(undefined) }}
                style={{ border: 'none', background: 'transparent', color: 'var(--interactive-accent)', cursor: 'pointer', fontSize: 13, padding: '4px 8px' }}
              >
                返回
              </button>
              <button
                onClick={onClose}
                style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13, padding: '4px 8px' }}
              >
                退出
              </button>
            </div>
          </div>

          {sea.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>还没有汇入的漫游。去「溪流」或「降水」漫游一轮吧～</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {sea.map((s, i) => (
                <div key={i} className={`hb-sea-item ${s.kind === 'rain' ? 'is-rain' : 'is-stream'}`}>
                  <button className="hb-sea-item-body" onClick={() => reopenSession(s)}>
                    <div className="hb-sea-item-meta">
                      <span className="hb-sea-item-kind">{s.kind === 'rain' ? '🌧️ 降水' : '🌊 溪流'}</span>
                      <span className="hb-sea-item-dot" />
                      <span>{s.date}</span>
                      <span className="hb-sea-item-dot" />
                      <span>{s.count} 粒</span>
                    </div>
                    <div className="hb-sea-item-hint">点击回看这批漫游</div>
                  </button>
                  <button
                    className="hb-sea-item-remove"
                    title="从大海移除这条记录"
                    onClick={(e) => { e.stopPropagation(); onRemoveSession(s.date) }}
                  >
                    🗑
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )
    }

    return (
      <RandomRoamModal
        app={app}
        blocks={blocks}
        tagColors={tagColors}
        themes={themes}
        isMobile={isMobile}
        showRelativeTime={showRelativeTime}
        batchSize={streamBatch.length || streamCount}
        customBlocks={replayBlocks && replayBlocks.length ? replayBlocks : (streamBatch.length ? streamBatch : undefined)}
        reshuffle={!replayBlocks}
        roundInfo={{ seen: roamSeen, total: blocks.length, round: roamRound, didCompleteRound: roamJustCompleted }}
        kind={streamKind}
        onCopy={(id: string) => {
          const b = blocks.find(x => x.id === id)
          if (b) onCopy(b)
        }}
        onNavigate={onNavigate}
        onToggleFavorite={onToggleFavorite}
        onTogglePlanToCite={onTogglePlanToCite}
        onRate={onRate}
        onEdit={onEdit}
        onSaveContent={onSaveContent}
        onOpenInFlomo={onOpenInFlomo}
        onClose={onClose}
        onOpenSea={() => { setReplayBlocks(undefined); setShowSea(true) }}
        onReshuffle={() => { setReplayBlocks(undefined); setStreamTick(t => t + 1) }}
        onSwitchKind={(k: any) => { setReplayBlocks(undefined); setStreamKind(k); setStreamTick(t => t + 1) }}
        onStreamFinished={(sessionBlocks) => handleStreamFinished(sessionBlocks)}
      />
    )
  }

  // ================= 地层模式 =================
  const rangeLabel: Record<StrataRange, string> = { today: '今日高亮块', week: '最近7天', fifteen: '最近15天', month: '最近30天', custom: '自定义' }

  return (
    <div className="hb-strata-page hb-stream-strata-modal" data-mobile={isMobile}>
    <style>{`
    @keyframes hb-strata-in {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    .hb-strata-anim { animation: hb-strata-in 0.28s cubic-bezier(0.22, 0.61, 0.36, 1); }
    .hb-strata-row { transition: background-color 0.15s ease; }
    .hb-strata-row:hover { background-color: var(--background-modifier-hover); }
    `}</style>

      {/* 顶部：大日期 + 周次 + 退出 */}
      <div className="hb-strata-header">
        <div>
          <div style={{ fontSize: isMobile ? 20 : 24, fontWeight: 700, color: 'var(--text-normal)', letterSpacing: '-0.01em' }}>
            {header.title}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
            {header.subtitle} · 今日时间轴
          </div>
        </div>
        <button onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13, padding: '4px 8px' }}>退出 (Esc)</button>
      </div>

      {/* 范围切换 */}
      <div className="hb-strata-filters">
        {(['today', 'week', 'fifteen', 'month'] as StrataRange[]).map(r => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`hb-strata-filter-btn ${range === r ? 'active' : ''}`}>
            {rangeLabel[r]}
          </button>
        ))}
      </div>

      {/* 情绪小标 */}
      {strataGroups.length > 0 && (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 18, padding: '10px 14px', borderRadius: 10, background: 'var(--background-secondary)' }}>
          {header.mood}
        </div>
      )}

      {/* 地层带：按天分层的垂直堆叠，厚度 = 当天块数（保留地层感）；
          每层内是垂直的连续时间线：左侧 HH:mm 徽章 + 右侧高亮块卡片。
          默认仅展开最新一天（今日），其余天折叠成层带，点击展开——避免全展开高度爆炸。 */}
      {loading ? (
        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 40, fontSize: 14 }}>
          正在加载高亮块缓存…
        </div>
      ) : strataGroups.length === 0 ? (
        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 40, fontSize: 14 }}>
          今日还没有高亮块沉积。<br />去「溪流」或「降水」漫游几粒，再回来看今日时间轴吧。
        </div>
      ) : (
        <div key={range} className="hb-strata-anim hb-strata-stack">
          {strataGroups.map((g, gi) => {
            const thicknessPx = strataBandHeight(g.count)
            const isExpanded = g.dateKey === expandedDay
            const dayBlocks = g.blocks.slice().sort((a, b) => pickStrataTimestamp(a) - pickStrataTimestamp(b))
            const isLastDay = gi === strataGroups.length - 1
            return (
              <div
                key={g.dateKey}
                className="hb-strata-layer"
                style={{ '--hb-strata-thickness': `${thicknessPx}px` } as React.CSSProperties}
              >
                {/* 层带头部：日期 + 厚度条（地层感），可点击展开/收起 */}
                <button
                  onClick={() => setExpandedDay(isExpanded ? null : g.dateKey)}
                  className="hb-strata-layer-header"
                >
                  <span>{formatDateLabel(g.dateKey)}</span>
                  <span className="hb-strata-layer-count">{g.count} 粒</span>
                  <span className="hb-strata-layer-toggle">{isExpanded ? '收起 ▲' : '展开 ▼'}</span>
                  <div className="hb-strata-thickness-bar" style={{ height: `${thicknessPx}px` }} />
                </button>

                {/* 展开：当天连续垂直时间线，左 HH:mm 徽章，右卡片 */}
                {isExpanded && (
                  <div className="hb-strata-content">
                    {dayBlocks.map((b, i, arr) => (
                      <div key={b.id} className={`hb-strata-timeline-item ${i === arr.length - 1 ? 'is-last' : ''} ${isLastDay && i === arr.length - 1 ? 'is-last-day' : ''}`}>
                        <div className="hb-strata-track">
                          <span className="hb-strata-time-pill">{formatTime(b.createdAt)}</span>
                          <span className="hb-strata-track-line" />
                        </div>
                        <StrataTimelineItem
                          app={app}
                          block={b}
                          tagColors={tagColors}
                          themes={themes}
                          isMobile={isMobile}
                          showRelativeTime={showRelativeTime}
                          onCopy={onCopy}
                          onNavigate={onNavigate}
                          onToggleFavorite={onToggleFavorite}
                          onTogglePlanToCite={onTogglePlanToCite}
                          onEdit={onEdit}
                          onRate={onRate}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 单天地层时间轴：左侧 HH:mm 胶囊 + 垂直线 + 右侧轻盈内容 */
function StrataTimelineItem({
  app, block, tagColors, themes, isMobile, showRelativeTime,
  onCopy, onNavigate, onToggleFavorite, onTogglePlanToCite, onEdit, onRate,
}: {
  app: App
  block: HighlightBlock
  tagColors: Record<string, string>
  themes: { name: string; color: string; templateId?: number | null }[]
  isMobile: boolean
  showRelativeTime: boolean
  onCopy: (block: HighlightBlock) => void
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string, refToBlockId?: string) => void
  onToggleFavorite: (id: string) => void
  onTogglePlanToCite: (id: string) => void
  onEdit: (block: HighlightBlock) => void
  onRate?: (id: string, rating: number) => void
}) {
  return (
    <HighlightBlockCard
      app={app}
      block={block}
      tagColors={tagColors}
      themes={themes}
      isMobile={isMobile}
      showRelativeTime={showRelativeTime}
      minimal
      onCopy={() => onCopy(block)}
      onNavigate={() => onNavigate(block.filePath, block.lineNumber || 0, block.id)}
      onToggleFavorite={() => onToggleFavorite(block.id)}
      onTogglePlanToCite={() => onTogglePlanToCite(block.id)}
      onEdit={onEdit}
      onRate={onRate ? (r) => onRate(block.id, r) : undefined}
    />
  )
}

function formatTime(ts?: number | string): string {
  if (ts == null) return '--:--'
  let n = typeof ts === 'string' ? parseInt(ts, 10) : ts
  if (!Number.isFinite(n) || n <= 0) return '--:--'
  if (n < 1_000_000_000_000) n *= 1000
  const d = new Date(n)
  const y = d.getFullYear()
  if (y < 2000 || y > 2100) return '--:--'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatDateLabel(dateKey: string): string {
  if (dateKey === 'unknown' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey
  const today = dateKeyOf(Date.now())
  if (dateKey === today) return '今天'
  const yesterday = dateKeyOf(Date.now() - 86400000)
  if (dateKey === yesterday) return '昨天'
  const d = new Date(dateKey + 'T00:00:00')
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const month = d.getMonth() + 1
  const day = d.getDate()
  return `${month}月${day}日 · ${weekdays[d.getDay()]}`
}

function buildStrataHeader(groups: StrataDayGroup[], range: StrataRange): { title: string; subtitle: string; mood: string } {
  const total = groups.reduce((s, g) => s + g.count, 0)
  const now = new Date()
  const weekNum = getWeekNumber(now)

  if (range === 'today') {
    const todayStr = dateKeyOf(Date.now())
    const g = groups.find(x => x.dateKey === todayStr)
    return {
      title: '今日高亮块',
      subtitle: `${todayStr} · Week ${weekNum}`,
      mood: g ? `今日沉积了 ${g.count} 粒高亮块。${g.count >= 3 ? '很丰富的一天。' : '哪怕一粒，也是知识在生长。'}` : '今日还没有高亮块沉积。',
    }
  }

  if (range === 'week') {
    return {
      title: '最近一周',
      subtitle: `${groups.length} 天 · 共 ${total} 粒 · Week ${weekNum}`,
      mood: total > 0 ? `这周你在一层一层地沉积，累计 ${total} 粒。` : '这一周还没有新的沉积。',
    }
  }

  if (range === 'fifteen') {
    return {
      title: '最近15天',
      subtitle: `${groups.length} 天 · 共 ${total} 粒`,
      mood: total > 0 ? `过去 15 天，你沉淀了 ${total} 粒知识。` : '近 15 天还没有新的沉积。',
    }
  }

  return {
    title: '最近30天',
    subtitle: `${groups.length} 天 · 共 ${total} 粒`,
    mood: total > 0 ? `过去 30 天，你沉淀了 ${total} 粒知识。` : '近 30 天还没有新的沉积。',
  }
}

/** 地层带厚度：阶梯式增长，避免严格比例；块数越多越厚，但超过阈值后转为间距 */
function strataBandHeight(count: number): number {
  if (count <= 2) return 28
  if (count <= 5) return 44
  if (count <= 10) return 64
  return 80
}

function getWeekNumber(d: Date): number {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
}
