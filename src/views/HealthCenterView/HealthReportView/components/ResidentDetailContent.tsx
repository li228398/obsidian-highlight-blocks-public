import React, { useState, useEffect, useMemo } from 'react'
import { HighlightBlock } from '../../../../types.ts'
import { countCharacters, getThemeColor } from '../../../../utils/helpers.ts'
import { calculateHealthMetrics } from '../../../../core/healthCalculations'
import { generateResidentMessage, ResidentMessageContext } from '../utils/residentMessages.ts'
import { generateGrowthRecommendations } from '../utils/activityMessages.ts'
import { getHealthLabelGlobal, getMoodInfo } from '../utils/calculations.ts'
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'
import { RococoCard, injectRococoStyles, RococoScroll } from './RococoCard'
import { generateDoorPlate } from '../utils/doorplate.ts'
import { readCareHistory, BlockCareHistory, MoodPoint } from '../utils/careHistory'
import { buildBlockChronicle, describeChronicleCounts, describeChronicleStatus, chronicleTimeAgo } from '../utils/blockChronicle'

const isDarkMode = (): boolean => {
  if (typeof document === 'undefined') return false
  return document.body.classList.contains('theme-dark')
}

const getThemeColors = () => isDarkMode() ? DARK_MACARON_COLORS : MACARON_COLORS

/** 心情曲线：用照料动作留下的时间点连成线（<2 个点画不成线，返回 null） */
function MoodCurve({ points }: { points: MoodPoint[] }) {
  if (points.length < 2) return null
  const W = 280, H = 72, pad = 8
  const scores = points.map(p => p.s)
  const min = Math.min(...scores, 0)
  const max = Math.max(...scores, 100)
  const span = max - min || 1
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (points.length - 1)
  const y = (s: number) => H - pad - ((s - min) / span) * (H - 2 * pad)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.s).toFixed(1)}`).join(' ')
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - pad} L${x(0).toFixed(1)},${H - pad} Z`
  const last = points[points.length - 1]
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block' }} role="img" aria-label="心情曲线">
      <path d={area} fill="rgba(201,168,108,0.16)" />
      <path d={line} fill="none" stroke="var(--hb-rococo-matte-gold)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(points.length - 1)} cy={y(last.s)} r={3} fill="var(--hb-rococo-matte-gold)" />
    </svg>
  )
}

interface ResidentDetailContentProps {
  resident: HighlightBlock | null | undefined
  blocks: HighlightBlock[] | null | undefined
  referenceCounts: Map<string, number> | null | undefined
  referenceFiles: Map<string, string[]> | null | undefined
  onClose: () => void
  onBack: () => void
  onVisitResident: (resident: HighlightBlock) => void
  onViewResidentDetail: (block: HighlightBlock) => void
  onUpdateRating: (score: number) => void
  onSaveTags: () => void
  onEditBlock: (id: string) => void
  app: any
  residentRating: number | null
  tempTags: string[] | null | undefined
  setTempTags: React.Dispatch<React.SetStateAction<string[]>>
  setResidentRating: React.Dispatch<React.SetStateAction<number | null>>
  setEditingTags: React.Dispatch<React.SetStateAction<boolean>>
  editingTags: boolean
  onSaveDiary: (text: string) => void
  isMobile?: boolean
  /** v4 新功能 #4：读照料记录用。传 plugin 而非 app，因为持久化走 plugin.loadData。 */
  plugin?: any
  /** 每次照料后自增，用来让档案内的曲线/日志立即刷新（回执弹出的同一刻） */
  careTick?: number
}

export const ResidentDetailContent: React.FC<ResidentDetailContentProps> = ({
  resident,
  blocks = [],
  referenceCounts = new Map(),
  referenceFiles = new Map(),
  onClose,
  onBack,
  onVisitResident,
  onViewResidentDetail,
  onUpdateRating,
  onSaveTags,
  onEditBlock,
  app,
  residentRating,
  tempTags = [],
  setTempTags,
  setResidentRating,
  setEditingTags,
  editingTags,
  onSaveDiary,
  isMobile = false,
  plugin,
  careTick = 0,
}) => {
  // 这几个 prop 的类型都允许显式传 null（解构默认值只兜 undefined）。统一归一成本地非空值，
  // 否则 referenceCounts.get / tempTags.map / blocks[...] 会直接抛（已有 try 兜底，但会整块降级成错误态）。
  const refCounts = referenceCounts ?? new Map<string, number>()
  const refFiles = referenceFiles ?? new Map<string, string[]>()
  const tagList = tempTags ?? []
  const blockList = blocks ?? []
  const colors = getThemeColors()
  const [expanded, setExpanded] = useState(false)
  const [diaryText, setDiaryText] = useState('')
  useEffect(() => { setExpanded(false); setDiaryText('') }, [resident?.id])

  // v4 #4：照料记录 + 心情曲线（careTick 让照料后立刻刷新，不用重开弹窗）
  const [careHistory, setCareHistory] = useState<BlockCareHistory | null>(null)
  useEffect(() => {
    if (!plugin || !resident?.id) { setCareHistory(null); return }
    let alive = true
    // 等一拍，确保 recordCareEvent 的异步落盘已写完再读
    const id = window.setTimeout(async () => {
      const all = await readCareHistory(plugin)
      if (alive) setCareHistory(all[resident.id] ?? null)
    }, 140)
    return () => { alive = false; window.clearTimeout(id) }
  }, [plugin, resident?.id, careTick])

  // 块小传（2026-11-21）：与上面同一份 careHistory + 块自带时间戳，零新增写盘。
  const chronicle = useMemo(() => (resident ? buildBlockChronicle(resident, careHistory?.care) : []), [resident, careHistory])
  const chronicleCounts = useMemo(() => describeChronicleCounts(chronicle), [chronicle])
  const statusLine = useMemo(
    () => (resident
      ? describeChronicleStatus({
          theme: resident.theme,
          userRating: resident.userRating,
          referenceCount: resident.referenceCount,
          isStar: resident.isStar,
          isFavorite: resident.isFavorite,
          planToCite: resident.planToCite,
        })
      : ''),
    [resident],
  )

  // 洛可可：注入设计令牌（幂等）
  injectRococoStyles()
  // 移动端常量：水平内边距 / 字号缩放
  const padX: number = isMobile ? 14 : 32
  const fontScale = isMobile ? 0.92 : 1
  const gridCols = isMobile ? '1fr' : '1fr 1fr'
  const avatarSize = isMobile ? 60 : 80

  if (!resident) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', background: 'var(--background-primary)' }}>
        <div style={{ fontSize: '32px', marginBottom: '16px' }}>⚠️</div>
        <div style={{ fontSize: '15px', color: colors.danger.text, marginBottom: '8px', fontWeight: 'bold' }}>居民数据为空</div>
        <button onClick={onClose} style={{ marginTop: '8px', padding: '10px 20px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-muted)' }}>关闭</button>
      </div>
    )
  }

  try {
    const refCount = resident.id ? (refCounts.get(resident.id) || 0) : 0
    const metrics = calculateHealthMetrics(resident, refCount)
    const ageDays = Math.floor((Date.now() - (resident.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
    const moodInfo = getMoodInfo(metrics.healthScore, resident.userRating, ageDays)
    const themeColor = getThemeColor(resident.theme, [], {}) || colors.honeyYellow.text

    const describeResident = () => {
      const parts: string[] = []
      if (ageDays < 7) parts.push('刚搬来小镇的新居民')
      else if (ageDays < 30) parts.push('充满活力的年轻居民')
      else if (ageDays < 90) parts.push('正值壮年的活跃居民')
      else if (ageDays < 365) parts.push('经验丰富的中年居民')
      else parts.push('德高望重的资深居民')

      const wordLen = (resident.content || '').length
      if (wordLen < 20) parts.push('言简意赅')
      else if (wordLen < 50) parts.push('简洁明了')
      else if (wordLen < 100) parts.push('内容充实')
      else if (wordLen < 200) parts.push('详略得当')
      else if (wordLen < 500) parts.push('知识渊博')
      else parts.push('博学多才')

      if ((resident.tags || []).length === 0) parts.push('正在寻找自己的方向')
      else parts.push(`拥有${(resident.tags || []).length}个兴趣标签`)

      return parts.join('，')
    }

    const calculateResidentRelationships = (block: HighlightBlock, allBlocks: HighlightBlock[]) => {
      if (!allBlocks || !Array.isArray(allBlocks)) return []
      const relationships: Array<{ block: HighlightBlock; relationshipType: 'commonTag' | 'sameCommunity'; similarity: number }> = []
      const ownTags = new Set(block.tags || [])
      const ownTheme = block.theme

      allBlocks.forEach(other => {
        if (!other || !other.id || other.id === block.id) return

        let relationshipType: 'commonTag' | 'sameCommunity' | null = null
        let commonCount = 0

        if (ownTheme && other.theme === ownTheme) {
          relationshipType = 'sameCommunity'
        }

        if (ownTags.size > 0) {
          const otherTags = new Set(other.tags || [])
          ownTags.forEach(tag => {
            if (otherTags.has(tag)) commonCount++
          })
          if (commonCount > 0) {
            relationshipType = 'commonTag'
          }
        }

        if (relationshipType) {
          const maxTags = Math.max(ownTags.size, (other.tags || []).length)
          const similarity = maxTags > 0 ? Math.round((commonCount / maxTags) * 100) : 0
          relationships.push({ block: other, relationshipType, similarity })
        }
      })

      return relationships.sort((a, b) => b.similarity - a.similarity).slice(0, 5)
    }

    // 复用 calculateResidentRelationships，避免与居民关系计算逻辑重复，#Phase4
    const getSimilarNeighbors = (block: HighlightBlock) => {
      return calculateResidentRelationships(block, blockList).map(rel => ({ neighbor: rel.block, similarity: rel.similarity }))
    }

    const buildMessageContext = (block: HighlightBlock, metrics: ReturnType<typeof calculateHealthMetrics>, refCount: number): ResidentMessageContext => {
      const ageDays = Math.floor((Date.now() - (block.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
      const tags = block.tags || []
      return {
        ageDays,
        wordCount: (block.content || '').length,
        tagCount: tags.length,
        updateCount: block.updateCount || 0,
        healthScore: metrics.healthScore,
        completenessScore: metrics.completenessScore,
        referenceCount: refCount,
        ratingScore: metrics.ratingScore,
        tags,
        hasTheme: !!block.theme,
        isNew: ageDays < 7,
        isAging: ageDays > 90,
        isOverdue: false,
        isFat: metrics.obesityScore < 40,
        isThin: metrics.obesityScore > 80,
        isIncomplete: metrics.completenessScore < 50,
        isLonely: refCount === 0 && ageDays > 30,
        isPopular: refCount >= 3,
        isExcellent: metrics.healthScore >= 90
      }
    }

    const getNeighborMessage = (
      neighbor: HighlightBlock,
      neighborMetrics: ReturnType<typeof calculateHealthMetrics>,
      commonTags: string[],
      neighborRefCount: number
    ) => {
      const context = buildMessageContext(neighbor, neighborMetrics, neighborRefCount)
      return generateResidentMessage(context)
    }

    const getResidentMessage = (block: HighlightBlock, blockMetrics: ReturnType<typeof calculateHealthMetrics>) => {
      const context = buildMessageContext(block, blockMetrics, refCount)
      return generateResidentMessage(context)
    }

    return (
      <div style={{ padding: isMobile ? '16px 14px' : '32px 36px', background: 'var(--background-primary)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
          <span className="hb-stamp" style={{ '--theme-color': themeColor }}>
            {resident.theme || '日常'}
          </span>
          <span className="hb-postmark">#{resident.id?.slice(-4) || '0000'}</span>
        </div>

        <div style={{ height: '3px', background: 'var(--hb-rococo-matte-gold)', marginBottom: '8px', boxShadow: '0 1px 2px rgba(139,115,85,0.3)' }}></div>
        <div style={{ height: '1px', background: 'var(--hb-rococo-matte-gold)', opacity: '0.4' }}></div>

          {isMobile ? (
            /* 移动端：纵向堆叠，避免标题/胸像/按钮三块挤在窄行 */
            <div style={{ marginTop: '16px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--text-normal)', fontFamily: 'serif', letterSpacing: '2px', marginBottom: '2px' }}>居民档案</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'serif', letterSpacing: '1px' }}>TOWN RESIDENT FILE</div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                  <button onClick={onBack} style={{ fontSize: '12px', color: 'var(--text-muted)', cursor: 'pointer', padding: '5px 10px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>← 返回</button>
                  <button onClick={onClose} style={{ fontSize: '15px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', cursor: 'pointer', color: 'var(--text-muted)', padding: '5px' }}>✕</button>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{ width: avatarSize, height: avatarSize, flexShrink: 0, borderRadius: '50%', background: `linear-gradient(135deg, ${themeColor}40 0%, ${themeColor}20 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '30px', border: '3px solid var(--hb-rococo-matte-gold)', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', position: 'relative' }}>
                  {moodInfo.emoji}
                  <div style={{ position: 'absolute', inset: '-3px', borderRadius: '50%', border: '1px dashed rgba(139,115,85,0.3)' }}></div>
                </div>
                <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '4px', color: 'var(--text-normal)', fontFamily: 'serif', letterSpacing: '1px', overflowWrap: 'anywhere' }}>{resident.title || (resident.content || '').slice(0, 25) + '...'}</h2>
                  <div style={{ fontSize: '13px', color: themeColor, fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}><span>🏠</span><span>{resident.theme || '无家可归'}社区</span></div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}><span>📅</span><span>登记日期：{new Date(resident.createdAt || Date.now()).toLocaleDateString('zh-CN')}</span></div>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: '24px', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '22px', fontWeight: 'bold', color: 'var(--text-normal)', fontFamily: 'serif', letterSpacing: '2px', marginBottom: '4px' }}>居民档案</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'serif', letterSpacing: '1px' }}>TOWN RESIDENT FILE</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flex: '1 1 auto', minWidth: 0 }}>
                <div style={{ width: avatarSize, height: avatarSize, flexShrink: 0, borderRadius: '50%', background: `linear-gradient(135deg, ${themeColor}40 0%, ${themeColor}20 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '40px', border: '3px solid var(--hb-rococo-matte-gold)', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', position: 'relative' }}>
                  {moodInfo.emoji}
                  <div style={{ position: 'absolute', inset: '-3px', borderRadius: '50%', border: '1px dashed rgba(139,115,85,0.3)' }}></div>
                </div>
                <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <h2 style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '6px', color: 'var(--text-normal)', fontFamily: 'serif', letterSpacing: '1px', overflowWrap: 'anywhere' }}>{resident.title || (resident.content || '').slice(0, 25) + '...'}</h2>
                  <div style={{ fontSize: '14px', color: themeColor, fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}><span>🏠</span><span>{resident.theme || '无家可归'}社区</span></div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}><span>📅</span><span>登记日期：{new Date(resident.createdAt || Date.now()).toLocaleDateString('zh-CN')}</span></div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '20px', justifyContent: 'flex-end' }}>
                <button onClick={onBack} style={{ fontSize: '12px', color: 'var(--text-muted)', cursor: 'pointer', padding: '6px 14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)', transition: 'all 0.2s' }}>← 返回</button>
                <button onClick={onClose} style={{ fontSize: '16px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', cursor: 'pointer', color: 'var(--text-muted)', padding: '6px', transition: 'color 0.2s' }}>✕</button>
              </div>
            </div>
          )}

        {/* 门牌编址：把居民映射为沙龙地址式的户籍门牌（洛可可风格试点） */}
        <div style={{ margin: `0 ${padX}px 24px` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
            <span style={{ fontSize: '14px' }}>🏛️</span>
            <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>门牌编址</h3>
          </div>
          {(() => {
            const plate = generateDoorPlate(resident, blockList)
            return (
              <RococoCard>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '2px', color: 'var(--hb-rococo-matte-gold)', textTransform: 'uppercase', marginBottom: '8px' }}>
                    ADRESSE · 本镇户籍地址
                  </div>
                  <div style={{ fontSize: '23px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', letterSpacing: '1.5px', fontFamily: 'Georgia, "Times New Roman", serif', lineHeight: 1.4 }}>
                    {plate.district}区
                  </div>
                  <div style={{ fontSize: '14px', color: 'var(--hb-rococo-plum-ink)', letterSpacing: '1px', marginTop: '4px', fontStyle: 'italic' }}>
                    第 {plate.lane} 巷 · {plate.number} 号
                  </div>
                  <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--hb-rococo-border)', fontSize: '11px', color: 'var(--hb-rococo-matte-gold)' }}>
                    隶属「{plate.community}」社区 · 社区第 {plate.number} 位居民
                  </div>
                </div>
              </RococoCard>
            )
          })()}
        </div>

        {/* 居民籍贯：由高亮块所在文件的 vault 路径派生（书源/出处归属），纯风味、零存储 */}
        <div style={{ margin: `0 ${padX}px 24px` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
            <span style={{ fontSize: '14px' }}>🏡</span>
            <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>居民籍贯</h3>
          </div>
          {(() => {
            const pathParts = (resident.filePath || '').split('/').filter(Boolean)
            const homeName = (pathParts[pathParts.length - 1] || '未知出处').replace(/\.md$/i, '')
            const provinces = pathParts.slice(0, -1)
            return (
              <RococoCard>
                <div style={{ fontSize: '11px', color: 'var(--hb-rococo-matte-gold)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '10px' }}>
                  ORIGINE · 这位居民来自
                </div>
                <div style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, "Times New Roman", serif', marginBottom: '6px' }}>
                  📖 「{homeName}」
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
                  州县（所在目录）：{provinces.length ? provinces.join(' › ') : '本镇直辖（库根）'}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', paddingTop: '8px', borderTop: '1px solid var(--hb-rococo-border)' }}>
                  原文最近修缮：{resident.fileModifiedAt ? new Date(resident.fileModifiedAt).toLocaleDateString('zh-CN') : '未知'}
                </div>
              </RococoCard>
            )
          })()}
        </div>

        <div style={{ padding: `0 ${padX}px ${padX}px`, position: 'relative', background: 'var(--background-primary)' }}>
          <div style={{ height: '1px', background: 'var(--background-modifier-border)', marginBottom: '24px' }}></div>
          <div style={{ height: '1px', background: 'var(--background-modifier-border)', marginBottom: '24px', marginTop: '4px' }}></div>

          {(resident as any).userRating === 3 && (
            <div style={{ padding: '14px 20px', background: colors.honeyYellow.bg, borderRadius: '12px', border: `1px solid var(--hb-rococo-matte-gold)`, marginBottom: '24px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', boxShadow: '0 2px 8px rgba(139,115,85,0.2)' }}>
              <span style={{ fontSize: '20px' }}>👑</span>
              <span style={{ fontSize: '15px', fontWeight: 'bold', color: 'var(--hb-rococo-matte-gold)' }}>优质居民认证</span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>(3星评分)</span>
            </div>
          )}

        {/* 批次3：4 组导航（点得到，不是装饰） */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px', padding: '8px', background: 'var(--background-secondary)', borderRadius: '12px' }}>
          {[['① 是谁', 'rd-g1'], ['② 状态', 'rd-g2'], ['③ 关系与履历', 'rd-g3'], ['④ 我能做什么', 'rd-g4']].map(([label, id]) => (
            <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} style={{ height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px', borderRadius: '10px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}>{label}</button>
          ))}
        </div>
        <div id='rd-g1' className='hb-jump-anchor' />
          <div style={{ marginBottom: '28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px', paddingBottom: '8px', borderBottom: '2px solid var(--hb-rococo-matte-gold)' }}>
              <span style={{ fontSize: '16px' }}>📋</span>
              <h3 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)', fontFamily: 'serif', letterSpacing: '1px' }}>基本信息</h3>
            </div>
              <div style={{ padding: isMobile ? '14px' : '20px', background: 'var(--background-secondary)', borderRadius: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)' }}>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: isMobile ? '12px' : '16px', lineHeight: '1.8', padding: '12px 16px', background: 'var(--background-primary)', borderRadius: '4px', borderLeft: '3px solid var(--hb-rococo-matte-gold)', fontStyle: 'italic' }}>
                {describeResident()}。{moodInfo.description}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: gridCols, gap: '0', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ display: 'flex', flexDirection: 'column', padding: isMobile ? '12px' : '14px', background: 'var(--background-primary)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px', fontWeight: '500' }}>👤 年龄阶段</span>
                  <span style={{ fontSize: '15px', fontWeight: 'bold', color: getHealthLabelGlobal(metrics.ageScore).color }}>{metrics.ageStage}</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>已居住 {ageDays} 天</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', padding: isMobile ? '12px' : '14px', background: 'var(--background-primary)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px', fontWeight: '500' }}>😊 心情状态</span>
                  <span style={{ fontSize: '15px', fontWeight: 'bold', color: getHealthLabelGlobal(metrics.healthScore).color }}>{moodInfo.emoji} {moodInfo.mood}</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>心情值 {metrics.healthScore}分</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', padding: isMobile ? '12px' : '14px', background: 'var(--background-primary)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px', fontWeight: '500' }}>📝 内容字数</span>
                  <span style={{ fontSize: '15px', fontWeight: 'bold', color: getHealthLabelGlobal(metrics.obesityScore).color }}>{(resident.content || '').length} 字</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{metrics.obesityLabel}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', padding: isMobile ? '12px' : '14px', background: 'var(--background-primary)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px', fontWeight: '500' }}>📋 档案完整度</span>
                  <span style={{ fontSize: '15px', fontWeight: 'bold', color: getHealthLabelGlobal(metrics.completenessScore).color }}>{metrics.completenessScore}%</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{metrics.completenessLabel}</span>
                </div>
              </div>
            </div>
          </div>

        <div id='rd-g2' className='hb-jump-anchor' />
          <div style={{ marginBottom: '28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', paddingBottom: '6px', borderBottom: '1px solid var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>🔍</span>
              <h3 style={{ fontSize: '15px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)', fontFamily: 'serif' }}>档案详情</h3>
            </div>
            <div style={{ padding: isMobile ? '14px' : '16px', background: 'var(--background-secondary)', borderRadius: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: gridCols, gap: '12px', fontSize: `${13 * fontScale}px` }}>
                <div>
                  <span style={{ color: colors.textMuted }}>更新次数：</span>
                  <span style={{ color: getHealthLabelGlobal(metrics.updateScore).color }}>{resident.updateCount || 0}次</span>
                </div>
                <div>
                  <span style={{ color: colors.textMuted }}>用户评分：</span>
                  <span style={{ color: metrics.ratingScore === 100 ? colors.healthy.text : metrics.ratingScore === 50 ? colors.info.text : metrics.ratingScore === 0 ? colors.danger.text : colors.textMuted }}>
                    {metrics.ratingScore === null ? '未评分' : `${metrics.ratingScore === 100 ? '3' : metrics.ratingScore === 50 ? '2' : '1'}分`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ marginBottom: '28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', paddingBottom: '6px', borderBottom: '1px solid var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>📖</span>
              <h3 style={{ fontSize: '15px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)', fontFamily: 'serif' }}>居民小传</h3>
            </div>
            <div style={{ padding: isMobile ? '14px' : '20px', background: 'var(--background-secondary)', borderRadius: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)', fontSize: '14px', lineHeight: '1.8', color: 'var(--text-normal)', position: 'relative' }}>
              <div style={{ position: 'absolute', top: '-8px', left: '16px', background: 'var(--background-secondary)', padding: '0 8px', fontSize: '11px', color: 'var(--text-muted)' }}>PERSONAL BIOGRAPHY</div>
              {(() => {
                const biography = []
                biography.push(`这位居民于 ${new Date(resident.createdAt || Date.now()).toLocaleDateString('zh-CN')} 加入小镇，至今已居住 ${ageDays} 天。`)

                if (ageDays === 0) biography.push('今天是他来到小镇的第一天，一切都是新的开始。')
                else if (ageDays === 1) biography.push('昨天刚搬来，正在熟悉小镇的环境。')
                else if (ageDays < 7) biography.push('还是个新来的小家伙，对这里充满好奇。')
                else if (ageDays < 30) biography.push('已经适应了小镇的生活节奏。')
                else if (ageDays < 90) biography.push('在小镇里交了不少朋友，生活丰富多彩。')
                else if (ageDays < 365) biography.push('已是小镇的中坚力量，见证了许多变化。')
                else biography.push('作为小镇的元老级居民，见证了小镇的成长与变迁。')

                if (refCount === 0) biography.push('目前还没有被其他文档引用，期待更多的交流。')
                else if (refCount === 1) biography.push('已有一篇文档引用了他的观点。')
                else if (refCount < 5) biography.push(`已有 ${refCount} 篇文档引用了他的观点，小有名气。`)
                else if (refCount < 10) biography.push(`被 ${refCount} 篇文档引用，是小镇里的明星居民。`)
                else biography.push(`被 ${refCount} 篇文档引用，是小镇公认的知识领袖。`)

                if ((resident.tags || []).length > 0) {
                  biography.push(`他的兴趣领域包括：${(resident.tags || []).slice(0, 3).join('、')}${(resident.tags || []).length > 3 ? '等' : ''}。`)
                }

                if (resident.updateCount && resident.updateCount > 0) {
                  biography.push(`他已经更新了 ${resident.updateCount} 次，保持着持续的学习和成长。`)
                }

                return biography.join(' ')
              })()}
            </div>
          </div>

        <div id='rd-g3' className='hb-jump-anchor' />
        <details className='hb-resident-more' style={{ marginBottom: '20px' }}>
          <summary style={{ minHeight: 40, display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '8px 12px', background: 'var(--background-secondary)', borderRadius: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>⋯ 关系与履历（点开看全部）</summary>
          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>👥</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>居民关系</h3>
            </div>
            <div style={{ padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              {(() => {
                const relationships = calculateResidentRelationships(resident, blockList)
                if (relationships.length === 0) {
                  return <div style={{ fontSize: '13px', color: colors.textMuted, textAlign: 'center', padding: '16px' }}>
                    暂无关联居民，快去认识新朋友吧！
                  </div>
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {relationships.map((rel, index) => (
                      <div
                        key={index}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '10px',
                          background: 'var(--background-primary)',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
                        }}
                        onClick={() => {
                          onViewResidentDetail(rel.block)
                        }}
                      >
                        <span style={{ fontSize: '18px' }}>
                          {rel.relationshipType === 'commonTag' ? '🏷️' : '🏡'}
                        </span>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: '500' }}>
                            {rel.block.title || rel.block.content?.slice(0, 20) || '无名居民'}
                          </div>
                          <div style={{ fontSize: '11px', color: colors.textMuted }}>
                            {rel.relationshipType === 'commonTag' ? '共同标签' : '同一社区'} · 相似度 {rel.similarity}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>📜</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>居民履历</h3>
            </div>
            <div style={{ padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)' }}>
              {(() => {
                const timeline: Array<{ ts: number; icon: string; title: string; detail?: string }> = []
                const bornTs = resident.createdAt || 0
                timeline.push({ ts: bornTs, icon: '🌱', title: '诞生于小镇' })
                if (resident.theme) timeline.push({ ts: bornTs, icon: '🏡', title: `迁入「${resident.theme}」社区` })
                if (resident.lastAccessedAt) timeline.push({ ts: resident.lastAccessedAt, icon: '👣', title: '最近一次到访' })
                if (resident.fileModifiedAt && resident.fileModifiedAt > bornTs + 60000) timeline.push({ ts: resident.fileModifiedAt, icon: '📜', title: '原文被作者修缮' })
                if (refCount > 0) timeline.push({ ts: bornTs, icon: '🔗', title: `第一次被 ${refCount} 篇文档引用` })
                if (resident.userRating === 3) timeline.push({ ts: resident.updatedAt || bornTs, icon: '⭐', title: '获得 3 星评分' })
                if (metrics.healthScore > 80) timeline.push({ ts: resident.updatedAt || bornTs, icon: '🏆', title: '进入优秀居民榜' })
                ;(resident.lifeEvents || []).forEach(ev => {
                  const iconMap: Record<string, string> = { born: '🌱', tag: '🏷️', rating: '⭐', diary: '📝', edit: '✏️', merge: '🔗', visit: '👣', source: '📍' }
                  timeline.push({ ts: ev.ts, icon: iconMap[ev.type] || '•', title: ev.label })
                })
                ;(resident.diary || []).forEach(d => {
                  timeline.push({ ts: d.createdAt, icon: '📝', title: '写下日记', detail: d.text.length > 28 ? d.text.slice(0, 28) + '…' : d.text })
                })
                timeline.sort((a, b) => b.ts - a.ts)

                if (timeline.length === 0) {
                  return <div style={{ fontSize: '13px', color: colors.textMuted, textAlign: 'center', padding: '12px' }}>暂无履历记录</div>
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {timeline.map((item, index) => (
                      <div key={index} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '13px' }}>
                        <span style={{ fontSize: '14px', flexShrink: 0 }}>{item.icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: 'var(--text-normal)' }}>{item.title}</div>
                          {item.detail && <div style={{ fontSize: '11px', color: colors.textMuted, marginTop: '2px', fontStyle: 'italic', overflowWrap: 'anywhere' }}>{item.detail}</div>}
                        </div>
                        <span style={{ color: colors.textMuted, fontSize: '11px', flexShrink: 0, whiteSpace: 'nowrap' }}>{item.ts ? new Date(item.ts).toLocaleDateString('zh-CN') : ''}</span>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '14px' }}>📄</span>
                <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>高亮块内容</h3>
              </div>
              {(() => {
                const content = resident.content || ''
                const lines = content.split('\n')
                const isLong = lines.length > 5 || countCharacters(content) > 200
                if (!isLong) return null
                return (
                  <button
                    onClick={() => setExpanded(v => !v)}
                    style={{ fontSize: '12px', color: colors.info.text, cursor: 'pointer', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', padding: '4px 8px' }}
                  >
                    {localStorage.getItem(`expanded_${resident.id}`) === 'true' ? '收起 ▴' : '展开 ▾'}
                  </button>
                )
              })()}
            </div>
            <div style={{ padding: '12px', background: 'var(--background-secondary)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)' }}>
              {(() => {
                const content = resident.content || ''
                const maxLines = 5
                const isExpanded = expanded
                const lines = content.split('\n')
                const isLong = lines.length > maxLines || countCharacters(content) > 200

                if (!isLong || isExpanded) {
                  return <p style={{ fontSize: '13px', color: 'var(--text-normal)', lineHeight: '1.6', whiteSpace: 'pre-wrap', margin: 0 }}>{content}</p>
                }

                return (
                  <p style={{
                    fontSize: '13px',
                    color: 'var(--text-normal)',
                    lineHeight: '1.6',
                    whiteSpace: 'pre-wrap',
                    display: '-webkit-box',
                    WebkitLineClamp: maxLines,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    margin: 0
                  }}>
                    {content}
                  </p>
                )
              })()}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '14px' }}>🏷️</span>
                <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>标签（{tagList.length}个）</h3>
              </div>
              {!editingTags ? (
                <button onClick={() => setEditingTags(true)} style={{ padding: '4px 10px', fontSize: '11px', background: colors.honeyYellow.bg, border: 'none', borderRadius: '6px', color: colors.honeyYellow.text, cursor: 'pointer' }}>[✏️ 编辑]</button>
              ) : (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={onSaveTags} style={{ padding: '4px 10px', fontSize: '11px', background: colors.healthy.bg, border: 'none', borderRadius: '6px', color: colors.healthy.text, cursor: 'pointer' }}>[保存]</button>
                  <button onClick={() => { setEditingTags(false); setTempTags(resident.tags || []) }} style={{ padding: '4px 10px', fontSize: '11px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer' }}>[取消]</button>
                </div>
              )}
            </div>
            <div style={{ padding: '12px', background: 'var(--background-secondary)', borderRadius: '8px' }}>
              {editingTags ? (
                <div>
                  <input
                    type="text"
                    placeholder="输入标签，按回车添加"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                        setTempTags([...tagList, e.currentTarget.value.trim()])
                        e.currentTarget.value = ''
                      }
                    }}
                    style={{ width: '100%', padding: '8px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '6px', color: 'var(--text-normal)', marginBottom: '8px' }}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {tagList.map((tag, index) => (
                      <span key={index} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px', background: colors.info.bg, borderRadius: '4px', fontSize: '12px', color: colors.info.text }}>
                        #{tag}
                        <button onClick={() => setTempTags(tagList.filter((_, i) => i !== index))} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '12px' }}>×</button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {tagList.length > 0 ? (
                    tagList.map((tag, index) => (
                      <span key={index} style={{ padding: '4px 8px', background: colors.info.bg, borderRadius: '4px', fontSize: '12px', color: colors.info.text }}>#{tag}</span>
                    ))
                  ) : (
                    <span style={{ color: colors.textMuted, fontSize: '13px' }}>暂无标签</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 成长路径推荐 */}
          {(() => {
            const residentTags = resident.tags || []
            if (residentTags.length === 0) return null
            
            const allTagsMap = new Map<string, { tag: string; count: number; parentTag?: string }>()
            blockList.forEach(b => {
              (b.tags || []).forEach(tag => {
                const existing = allTagsMap.get(tag)
                if (existing) {
                  existing.count++
                } else {
                  allTagsMap.set(tag, { tag, count: 1, parentTag: tag.split('/')[0] })
                }
              })
            })
            
            const recommendations = generateGrowthRecommendations({
              residentTags,
              allTags: Array.from(allTagsMap.values()),
              communityName: resident.theme
            })
            
            if (recommendations.length === 0) return null
            
            return (
              <div style={{ marginBottom: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
                  <span style={{ fontSize: '14px' }}>💡</span>
                  <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>成长路径推荐</h3>
                </div>
                <div style={{ padding: '14px', background: colors.info.bg, borderRadius: '8px', border: `1px solid ${colors.info.border}` }}>
                  <div style={{ fontSize: '11px', color: colors.info.text, marginBottom: '10px', fontStyle: 'italic' }}>
                    基于你的标签方向，社区中还有这些热门领域可以探索：
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {recommendations.map((rec, i) => (
                      <div key={i} style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'space-between',
                        padding: '8px 12px', 
                        background: 'var(--background-secondary)', 
                        borderRadius: '6px', 
                        border: `1px solid ${colors.info.border}`,
                        transition: 'all 0.2s'
                      }}
                      onMouseOver={(e) => { e.currentTarget.style.borderColor = colors.info.text }}
                      onMouseOut={(e) => { e.currentTarget.style.borderColor = colors.info.border }}
                      >
                        <div style={{ flex: 1 }}>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: colors.info.text }}>#{rec.tag}</span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '8px' }}>{rec.reason}</span>
                        </div>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0 }}>{rec.count}人在学</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )
          })()}

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>👥</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>兴趣相近的邻居</h3>
            </div>
            <div style={{ padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              {(() => {
                const neighbors = getSimilarNeighbors(resident)
                if (neighbors.length === 0) {
                  return <span style={{ color: colors.textMuted, fontSize: '13px' }}>暂无相似邻居</span>
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {neighbors.map((item, index) => {
                      const neighborRefCount = item.neighbor.id ? (refCounts.get(item.neighbor.id) || 0) : 0
                      const neighborMetrics = calculateHealthMetrics(item.neighbor, neighborRefCount)
                      const commonTags = (item.neighbor.tags || []).filter(t => (resident.tags || []).includes(t))
                      const hasCommonRef = !!(resident.id && item.neighbor.id &&
                        (refFiles.get(resident.id) || []).some((f: string) => (refFiles.get(item.neighbor.id) || []).includes(f)))
                      const slimmedDown = neighborMetrics.obesityLabel === '匀称最佳' || neighborMetrics.obesityLabel === '匀称偏瘦'
                      const healthImprovedRecently = neighborMetrics.healthScore >= 80 && neighborMetrics.ageScore >= 70
                      const neighborMsg = getNeighborMessage(item.neighbor, neighborMetrics, commonTags, neighborRefCount)
                      return (
                        <div key={index} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px', background: colors.cardBackground, borderRadius: '6px' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '13px', fontWeight: 'bold' }}>{item.neighbor.title || (item.neighbor.content || '').slice(0, 30) + '...'}</span>
                              <span style={{ fontSize: '11px', color: colors.info.text, background: colors.info.bg, padding: '1px 6px', borderRadius: '4px' }}>
                                相似度 {item.similarity}%
                              </span>
                              {neighborMetrics.ratingScore === 100 && <span style={{ fontSize: '10px' }}>👑</span>}
                            </div>
                            <div style={{ fontSize: '11px', color: colors.textMuted, marginTop: '2px', fontStyle: 'italic' }}>
                              "{neighborMsg}"
                            </div>
                          </div>
                          <button onClick={() => onViewResidentDetail(item.neighbor)} style={{ padding: '4px 10px', fontSize: '11px', background: colors.honeyYellow.bg, border: 'none', borderRadius: '6px', color: colors.honeyYellow.text, cursor: 'pointer', flexShrink: 0 }}>[🤝 介绍]</button>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>📎</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>被文档引用列表</h3>
            </div>
            <div style={{ padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              {(() => {
                const refFileList = resident.id ? (refFiles.get(resident.id) || []) : []
                if (refCount === 0) {
                  return <span style={{ fontSize: '13px', color: colors.textMuted }}>暂无文档引用此居民</span>
                }
                return (
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 'bold', marginBottom: '8px', color: colors.info.text }}>
                      🔗 被 {refCount} 篇文档引用
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '120px', overflowY: 'auto' }}>
                      {refFileList.map((filePath: string, i: number) => (
                        <div key={filePath} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px', background: colors.info.bg, borderRadius: '4px', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text-normal)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            📄 {filePath.split('/').pop() || filePath}
                          </span>
                          <button
                            onClick={() => {
                              if (resident.id) {
                                app.workspace.openLinkText(`#^${resident.id}`, filePath)
                              }
                            }}
                            style={{ padding: '2px 8px', fontSize: '10px', background: colors.honeyYellow.bg, border: 'none', borderRadius: '4px', color: colors.honeyYellow.text, cursor: 'pointer', flexShrink: 0, marginLeft: '8px' }}
                          >
                            [跳转]
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>💬</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>居民心声</h3>
            </div>
            <div style={{
              background: colors.honeyYellow.bg,
              borderRadius: '4px',
              border: `1px solid ${colors.honeyYellow.text}`,
              padding: '18px 16px 16px',
              position: 'relative',
              boxShadow: '2px 4px 12px rgba(139,115,85,0.2)'
            }}>
              <div style={{
                position: 'absolute',
                top: '0',
                right: '0',
                width: '0',
                height: '0',
                borderTop: `24px solid ${colors.honeyYellow.text}`,
                borderLeft: '24px solid transparent',
                boxShadow: '-1px 1px 4px rgba(0,0,0,0.1)'
              }}></div>
              <div style={{
                position: 'absolute',
                top: '-1px',
                right: '-1px',
                width: '16px',
                height: '16px',
                background: colors.honeyYellow.bg,
                borderRadius: '50%',
                border: `1px solid ${colors.honeyYellow.text}`
              }}></div>
              <div style={{ fontSize: '11px', color: colors.honeyYellow.text, fontWeight: 'bold', marginBottom: '8px', fontFamily: 'serif' }}>📝 便签</div>
              <p style={{ fontSize: '14px', color: 'var(--text-normal)', fontStyle: 'italic', lineHeight: 1.6, margin: 0, fontFamily: 'cursive, serif' }}>
                "{getResidentMessage(resident, metrics)}"
              </p>
            </div>
          </div>
        </details>

        <div id='rd-g4' className='hb-jump-anchor' />
          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>📔</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>居民日记</h3>
            </div>
            <div style={{ padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              <textarea
                value={diaryText}
                onChange={(e) => setDiaryText(e.target.value)}
                placeholder="为这位居民写几句心里话，或记录你与他的故事…"
                style={{ width: '100%', minHeight: isMobile ? 64 : 56, resize: 'vertical', padding: '8px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '6px', color: 'var(--text-normal)', fontSize: '13px', boxSizing: 'border-box', marginBottom: '8px' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
                <button
                  onClick={() => { onSaveDiary(diaryText); setDiaryText('') }}
                  disabled={!diaryText.trim()}
                  style={{ padding: '5px 14px', fontSize: '12px', background: diaryText.trim() ? colors.honeyYellow.bg : 'var(--background-secondary)', border: 'none', borderRadius: '6px', color: diaryText.trim() ? colors.honeyYellow.text : 'var(--text-faint)', cursor: diaryText.trim() ? 'pointer' : 'not-allowed' }}
                >[📝 写下日记]</button>
              </div>
              {(() => {
                const entries = [...(resident.diary || [])].sort((a, b) => b.createdAt - a.createdAt)
                if (entries.length === 0) {
                  return <div style={{ fontSize: '13px', color: colors.textMuted, fontStyle: 'italic' }}>这位居民还没有收到你的日记，写下第一篇吧。</div>
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {entries.map((d) => (
                      <div key={d.id} style={{ padding: '8px 10px', background: 'var(--background-primary)', borderRadius: '6px', borderLeft: '3px solid var(--hb-rococo-matte-gold)' }}>
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '4px' }}>{new Date(d.createdAt).toLocaleDateString('zh-CN')} {new Date(d.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
                        <div style={{ fontSize: '13px', color: 'var(--text-normal)', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{d.text}</div>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </div>
          </div>

        <div id='rd-rating' className='hb-jump-anchor' />
          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>⭐</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>修改评分</h3>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: isMobile ? '8px' : '12px', padding: isMobile ? '10px' : '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              {[1, 2, 3].map((score) => (
                <button
                  key={score}
                  onClick={() => {
                    setResidentRating(score)
                    onUpdateRating(score)
                  }}
                  style={{
                    padding: isMobile ? '6px 10px' : '8px 16px',
                    fontSize: isMobile ? '12px' : '14px',
                    background: residentRating === score ? colors.honeyYellow.bg : 'var(--background-primary)',
                    border: residentRating === score ? `2px solid ${colors.honeyYellow.text}` : '1px solid var(--background-modifier-border)',
                    borderRadius: '8px',
                    color: residentRating === score ? colors.honeyYellow.text : 'var(--text-normal)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                    flexShrink: 0,
                    letterSpacing: isMobile ? 0 : 'normal',
                  }}
                >
                  {'⭐'.repeat(score)} {score}分{score === 3 ? (isMobile ? '⭐' : '（优质）') : ''}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '4px', borderBottom: '1px dashed var(--background-modifier-border)' }}>
              <span style={{ fontSize: '14px' }}>⚙️</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--text-normal)' }}>操作</h3>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', padding: '14px', background: 'var(--background-secondary)', borderRadius: '4px', border: '1px solid var(--background-modifier-border)' }}>
              <button onClick={() => {
                if (resident.id) {
                  onEditBlock(resident.id)
                }
              }} style={{ padding: '6px 14px', fontSize: '12px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 0.2s' }}>✏️ 编辑高亮块</button>
              <button onClick={() => onVisitResident(resident)} style={{ padding: '6px 14px', fontSize: '12px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 0.2s' }}>📄 跳转文件</button>
              <button onClick={() => setEditingTags(true)} style={{ padding: '6px 14px', fontSize: '12px', background: 'var(--background-primary)', border: '1px solid var(--background-modifier-border)', borderRadius: '4px', color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 0.2s' }}>🏷️ 补标签</button>
            </div>
          </div>

          <div style={{ marginTop: '32px', paddingTop: '20px', borderTop: '2px solid var(--hb-rococo-matte-gold)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'serif' }}>
              <div>此档案由小镇管理委员会签发</div>
              <div style={{ marginTop: '2px' }}>Town Management Committee</div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'serif', textAlign: 'right' }}>
              <div>档案编号：#{resident.id || 'N/A'}</div>
              <div style={{ marginTop: '2px' }}>{new Date().toLocaleDateString('zh-CN')}</div>
            </div>
          </div>
          <div style={{ marginTop: '8px', height: '1px', background: 'var(--background-modifier-border)' }}></div>
          <div style={{ marginTop: '4px', height: '1px', background: 'var(--background-modifier-border)' }}></div>
        {/* 块小传（2026-11-21）：与「心情曲线」同源（同一份 careHistory + 块自带时间戳），
            不新增写盘字段；把原来的「照料日志」升级成整块一生的倒序时间轴。 */}
        <div style={{ marginTop: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--hb-rococo-plum-ink)' }}>📜 块小传</div>
            <div style={{ fontSize: '11px', color: 'var(--hb-rococo-info)' }}>{chronicleCounts}</div>
          </div>

          {/* 此刻：一行说清这块现在的身份（不猜状态文案，只列有值的项） */}
          <div style={{ display: 'flex', gap: '8px', fontSize: '12px', color: 'var(--hb-rococo-plum-ink)', background: 'var(--hb-rococo-info-bg)', border: '1px solid var(--hb-rococo-border-fine)', borderRadius: '12px', padding: '10px 12px' }}>
            <span style={{ flex: '0 0 auto', fontWeight: 600 }}>此刻</span>
            <span style={{ flex: '1 1 auto', color: 'var(--hb-rococo-info)' }}>{statusLine || '还没有可说的状态'}</span>
          </div>

          {careHistory?.history?.length && careHistory.history.length >= 2 ? (
            <div style={{ marginTop: '8px', background: 'var(--hb-rococo-info-bg)', border: '1px solid var(--hb-rococo-border-fine)', borderRadius: '12px', padding: '10px 12px' }}>
              <MoodCurve points={careHistory.history} />
            </div>
          ) : null}

          {chronicle.length ? (
            <div style={{ marginTop: '8px' }}>
              {chronicle.map((e, i) => (
                <div key={`${e.kind}-${e.t}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--hb-rococo-plum-ink)', padding: '6px 2px', borderBottom: i === chronicle.length - 1 ? 'none' : '1px solid var(--hb-rococo-border-fine)' }}>
                  <span style={{ flex: '0 0 auto' }}>{e.icon}</span>
                  <span style={{ flex: '1 1 auto', minWidth: 0 }}>{e.text}</span>
                  <span style={{ flex: '0 0 auto', color: 'var(--hb-rococo-info)', fontVariantNumeric: 'tabular-nums' }} title={new Date(e.t).toLocaleString('zh-CN')}>{chronicleTimeAgo(e.t)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--hb-rococo-info)', background: 'var(--hb-rococo-info-bg)', border: '1px solid var(--hb-rococo-border-fine)', borderRadius: '12px', padding: '12px' }}>
              还没有事件 —— 给 ta 补个标签或打个分，这里就会出现第一条。
            </div>
          )}
        </div>

        {/* 批次3：底部固定操作条，动作都在手边 */}
        <div className='hb-resident-action-bar' style={{ position: 'sticky', bottom: 0, zIndex: 5, display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '10px', marginTop: '16px', background: 'var(--background-primary)', borderTop: '1px solid var(--background-modifier-border)', borderRadius: '12px' }}>
          <button onClick={() => document.getElementById('rd-g4')?.scrollIntoView({ behavior: 'smooth', block: 'center' })} style={{ height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}>📝 写日记</button>
          <button onClick={() => document.getElementById('rd-rating')?.scrollIntoView({ behavior: 'smooth', block: 'center' })} style={{ height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}>⭐ 评分</button>
          <button onClick={() => onEditBlock(resident.id)} style={{ height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}>✏️ 编辑</button>
          <button onClick={() => onClose()} style={{ height: 'auto', minHeight: 40, padding: '6px 12px', fontSize: '11px', borderRadius: '10px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)', cursor: 'pointer' }}>← 返回</button>
        </div>
        </div>
      </div>
    )
  } catch (error) {
    const err = error as Error
    console.error('居民档案渲染错误:', err.message)
    console.error('居民档案渲染错误堆栈:', err.stack)
    return (
      <div style={{ padding: '24px', textAlign: 'center', background: 'var(--background-primary)' }}>
        <div style={{ fontSize: '32px', marginBottom: '16px' }}>⚠️</div>
        <div style={{ fontSize: '15px', color: colors.danger.text, marginBottom: '8px', fontWeight: 'bold' }}>档案加载失败</div>
        <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', wordBreak: 'break-all' }}>错误信息: {err.message}</div>
        <button onClick={onClose} style={{ marginTop: '8px', padding: '10px 20px', background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-muted)' }}>关闭</button>
      </div>
    )
  }
}
