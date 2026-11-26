import React, { useState } from 'react'
import { BLOCK_TITLE_MAX_CHARS } from './constants'
import { GlacierData, TreeNode, FrozenBlock, TundraItem } from './types'
import EcoCardRow from './EcoCardRow'
import { HighlightBlock } from '../../types'
import { EcoCardCorner } from './EcoCard'
import { EcoStatusStrip } from './EcoStatusStrip'
import { adviseGlacier } from './utils/ecoAdvisor'
import { GlacierSinkDays, resolveGlacierSinkDays } from './constants'

interface Props {
  glacierData: GlacierData
  nutrients: number
  onMelt: (blockId: string) => void
  onSeal: (blockId: string) => void
  onBatchMelt: () => void
  onDrill: () => void
  onOpenMonument: () => void
  onThaw: (blockId: string, cost?: number) => void
  tundraItems: TundraItem[]
  onReviewTundra: (blockId: string) => void
  /** 卡片第三行「强度」文案（开花·培育 N 次），由外层按 memoryMeta 计算后传入 */
  strengthOf?: (blockId: string) => string
  onUpdateNutrients: (delta: number, source: string) => void
  /** 冻土四层阈值（天），来自设置；缺省走默认 30/60/120/180 */
  sinkDays?: GlacierSinkDays
  /** §14.2 ③：分区建议条默认收进「总建议 → 明细」，由外层统一控制 */
  showAdvice?: boolean
}

interface PermafrostLayer {
  id: string
  name: string
  icon: string
  description: string
  color: string
  count: number
}

// 各冻土层的配置：数据源 + 提示文案 + 抢救模式（melt=手动融化无成本 / thaw=消耗养分）
// hint 是函数：层线可在设置里改，文案必须跟着走，否则用户改了阈值会看到自相矛盾的说明。
const FROZEN_LAYER_CONFIG: Record<string, {
  get: (g: GlacierData) => FrozenBlock[]
  hint: (s: GlacierSinkDays) => string
  mode: 'melt' | 'thaw'
  blockClass: string
}> = {
  surface: {
    get: g => g.frozenBlocks,
    hint: () => '⭐ 手动冻结的卡片 · 🔥融化=复习后回到树上',
    mode: 'melt',
    blockClass: ''
  },
  shallow: {
    get: g => g.shallow,
    hint: s => `🕐 落叶逾期 ${s.shallow}-${s.mid} 天进入 · 💧解冻(-5/10 养分)→苔原·复习一次回归树上`,
    mode: 'thaw',
    blockClass: 'thawable'
  },
  mid: {
    get: g => g.mid,
    hint: s => `❄️ 落叶逾期 ${s.mid}-${s.deep} 天进入 · 💧解冻(-20 养分)→苔原·复习一次回归树上`,
    mode: 'thaw',
    blockClass: 'thawable'
  },
  deep: {
    get: g => g.deep,
    hint: s => `💎 落叶逾期 ${s.deep}-${s.bottom} 天进入 · 极冻·💧解冻(-35 养分)仍可抢救`,
    mode: 'thaw',
    blockClass: 'permanent'
  },
  bottom: {
    get: g => g.bottom,
    hint: s => `🪨 落叶逾期 >${s.bottom} 天进入 · 永冻·💧解冻(-50 养分)高代价抢救`,
    mode: 'thaw',
    blockClass: 'permanent'
  }
}

// 苔原卡来源冻土层信息：解冻前所在层 → 名称/图标/颜色
/**
 * 冻土层名（方案 §四 · 名词收敛）：**与下面 `layers` 的 `name` 用同一套词**。
 *
 * 原先这里叫「浅层冰叶 / 中层冰叶 / …」，而层内深度档又叫「浅冻 / 中冻 / 极冻 / 永冻」——
 * **两套划分叠在一起**（层的 description 里甚至写着「浅冻/中冻」，一个层含两个档），
 * 用户要先搞清"层"和"档"的区别才能读懂。现在层名直接用档名，层与档合为一套，
 * 并把**解冻成本**写进描述 —— 那才是用户真正要拿来决策的信息。
 */
const TUNDRA_SOURCE_INFO: Record<string, { name: string; icon: string; color: string }> = {
  surface: { name: '手动冻结', icon: '❄️', color: '#06b6d4' },
  shallow: { name: '浅冻', icon: '🧊', color: '#0ea5e9' },
  mid:     { name: '中冻', icon: '🌨️', color: '#6366f1' },
  deep:    { name: '深冻', icon: '💎', color: '#4f46e5' },
  bottom:  { name: '永冻', icon: '🪨', color: '#312e81' },
}

export const PermafrostZone: React.FC<Props> = ({
  glacierData,
  nutrients,
  onMelt,
  onSeal,
  onBatchMelt,
  onDrill,
  onOpenMonument,
  onThaw,
  tundraItems,
  onReviewTundra,
  strengthOf,
  onUpdateNutrients,
  sinkDays: sinkDaysProp,
  showAdvice = true,
}) => {
  const sinkDays = sinkDaysProp ?? resolveGlacierSinkDays()
  const [expandedLayers, setExpandedLayers] = useState<Set<string>>(() => new Set(['surface', 'shallow', 'mid', 'deep', 'bottom', 'tundra']))
  const [showAttachMenu, setShowAttachMenu] = useState<string | null>(null)
  const [showAllLayers, setShowAllLayers] = useState<Record<string, boolean>>({})
  const [meltingId, setMeltingId] = useState<string | null>(null)

  const toggleShowAll = (layerId: string) => {
    setShowAllLayers(prev => ({ ...prev, [layerId]: !prev[layerId] }))
  }

  const getVisibleItems = <T,>(layerId: string, items: T[]): T[] => {
    return showAllLayers[layerId] ? items : items.slice(0, 5)
  }

  // 冻土深度分档：在层内按冻结天数进一步细分，复用现有 daysFrozen 字段，无需新增存储字段。
  // 五档边界**全部**由四层线派生（默认 30/60/120/180 → 45/60/120/180，与原硬编码完全一致）。
  // ⚠️ 顺序不能改：层说明里的解冻成本直接取这里的 cost，改一处即层文案与真实扣费同时变
  //    （2026-11-05 修：此前层说明写「中冻 10 / 深冻 20」，实际按天数扣 20 / 35）。
  const FROST_BANDS = [
    { key: 'shallow', label: '浅冻', color: '#0ea5e9', dashed: true, cost: 5 },
    { key: 'mid', label: '中冻', color: '#2563eb', dashed: false, cost: 10 },
    { key: 'deep', label: '深冻', color: '#6366f1', dashed: false, cost: 20 },
    { key: 'extreme', label: '极冻', color: '#4f46e5', dashed: false, cost: 35 },
    { key: 'permanent', label: '永冻', color: '#312e81', dashed: false, cost: 50 },
  ]
  const bandOf = (days: number): number => {
    if (days < (sinkDays.shallow + sinkDays.mid) / 2) return 0
    if (days < sinkDays.mid) return 1
    if (days < sinkDays.deep) return 2
    if (days < sinkDays.bottom) return 3
    return 4
  }
  const getFrostDepth = (days: number) => FROST_BANDS[bandOf(days)]

  // 解冻养分成本：随冻结深度递增（表层手动冻结走🔥融化，不耗养分）
  const getThawCost = (days: number): number => FROST_BANDS[bandOf(days)].cost

  const layers: PermafrostLayer[] = [
    {
      id: 'surface',
      name: '手动冻结',
      icon: '❄️',
      description: '你手动冻上的（🔥融化回树）',
      color: '#06b6d4',
      count: glacierData.frozenBlocks.length
    },
    {
      id: 'shallow',
      name: '浅冻',
      icon: '🧊',
      description: `逾期 ${sinkDays.shallow}-${sinkDays.mid} 天 · 💧解冻 ${FROST_BANDS[0].cost}~${FROST_BANDS[1].cost} 养分`,
      color: '#0ea5e9',
      count: glacierData.shallow.length
    },
    {
      id: 'mid',
      name: '中冻',
      icon: '🌨️',
      description: `逾期 ${sinkDays.mid}-${sinkDays.deep} 天 · 💧解冻 ${FROST_BANDS[2].cost} 养分`,
      color: '#6366f1',
      count: glacierData.mid.length
    },
    {
      id: 'deep',
      name: '深冻',
      icon: '💎',
      description: `逾期 ${sinkDays.deep}-${sinkDays.bottom} 天 · 💧解冻 ${FROST_BANDS[3].cost} 养分`,
      color: '#4f46e5',
      count: glacierData.deep.length
    },
    {
      id: 'bottom',
      name: '永冻',
      icon: '🪨',
      description: `逾期 >${sinkDays.bottom} 天 · 💧解冻 ${FROST_BANDS[4].cost} 养分`,
      color: '#312e81',
      count: glacierData.bottom.length
    },
    {
      id: 'monument',
      name: '冻土纪念碑',
      icon: '🗿',
      description: '永久封存的珍贵记忆',
      color: '#64748b',
      count: glacierData.monuments.length
    }
  ]

  const getAlarmClass = () => {
    switch (glacierData.alarmLevel) {
      case 'critical':
        return 'critical'
      case 'warning':
        return 'warning'
      default:
        return ''
    }
  }

  // 冻土区总卡片数（五层之和）
  const totalFrozen = glacierData.frozenBlocks.length + glacierData.shallow.length +
    glacierData.mid.length + glacierData.deep.length + glacierData.bottom.length

  // 解冻：先播放融化动画，再真正扣养分 + 移除。cost 由冻结天数决定。
  const handleThawWithCost = (blockId: string, daysFrozen: number) => {
    const cost = getThawCost(daysFrozen)
    if (nutrients < cost || meltingId === blockId) return
    setMeltingId(blockId)
    window.setTimeout(() => {
      onUpdateNutrients(-cost, '解冻冻结卡')
      onThaw(blockId, cost)
      setMeltingId(null)
    }, 420)
  }

  const handleMeltAndReview = (blockId: string) => {
    onMelt(blockId)
  }


  return (
    <div className={`hb-permafrost-container hb-eco-corner-host hb-eco-card-tint ${getAlarmClass()}`}>
      <EcoCardCorner variant="glacier" />
      <div className="hb-permafrost-header">
        <div className="hb-permafrost-title-container">
          <span className="hb-permafrost-icon">🧊</span>
          <div>
            <div className="hb-permafrost-title">冻土区</div>
            <div className="hb-permafrost-subtitle">长期逾期·冰封·循环再生</div>
          </div>
          {glacierData.alarmLevel !== 'normal' && (
            <span className="hb-permafrost-alarm">⚠️ 积压警告</span>
          )}
        </div>
        <div className="hb-permafrost-stats-row">
          <span className="hb-permafrost-stat" title="复习落叶攒下来的养分，用来把冻住的卡解冻">
            🫧 养分: {nutrients}
          </span>
          <span className="hb-permafrost-stat" title="冻土区卡片总数">
            ❄️ 冻住: {totalFrozen}
          </span>
          {/* 帮助文案与下面 `layers` 用**同一套层名**（浅冻/中冻/深冻/永冻），且每层只给一个解冻成本 ——
              旧版这里写「浅层 … 解冻(5/10 养分)」，一个层塞两个成本，是因为它混用了"层"与"层内深度档"两套划分。 */}
          <button className="hb-permafrost-stat-info" title={`❄️ 手动冻结=你手动冻上的卡片，🔥融化=复习后回到树上
🧊 浅冻=逾期${sinkDays.shallow}-${sinkDays.mid}天，💧解冻 ${FROST_BANDS[0].cost}~${FROST_BANDS[1].cost} 养分
🌨️ 中冻=逾期${sinkDays.mid}-${sinkDays.deep}天，💧解冻 ${FROST_BANDS[2].cost} 养分
💎 深冻=逾期${sinkDays.deep}-${sinkDays.bottom}天，💧解冻 ${FROST_BANDS[3].cost} 养分
🪨 永冻=逾期>${sinkDays.bottom}天，💧解冻 ${FROST_BANDS[4].cost} 养分
💧解冻后卡片先回到待复习，复习一次就回归正常
🗿 封存=移入纪念碑永久保存
（冻上的时间线可在「设置 → ❄️ 冻土节奏」里调整）`}>📖 帮助</button>
        </div>
        <div className="hb-permafrost-actions">
          <button className="hb-permafrost-action-btn" onClick={onBatchMelt}>
            🌊 批量解冻
          </button>
          <button className="hb-permafrost-action-btn" onClick={onDrill}>
            ✨ 随机钻探
          </button>
        </div>
      </div>

      {showAdvice && <EcoStatusStrip advice={adviseGlacier({
        totalFrozen,
        bottomCount: glacierData.bottom.length,
        tundraCount: tundraItems.length,
        nutrients,
        alarmLevel: glacierData.alarmLevel,
      })} />}

      <div className="hb-permafrost-layers">
                {/* 🏔️ 苔原区域：冻土解冻后的中间态，每张卡显示来源冻土层 */}
        <div className="hb-permafrost-layer-section hb-tundra-section">
          <div
            className="hb-permafrost-layer-header"
            style={{ borderLeftColor: '#38bdf8' }}
            onClick={() => setExpandedLayers((prev) => { const n = new Set(prev); if (n.has('tundra')) n.delete('tundra'); else n.add('tundra'); return n })}
          >
            <div className="hb-permafrost-layer-title">
              <span className="hb-permafrost-layer-icon">🏔️</span>
              <span className="hb-permafrost-layer-name">苔原</span>
              <span className="hb-permafrost-layer-desc">中转站 · 解冻后的缓冲带，点卡片复习一次才回树上</span>
              <span className="hb-permafrost-layer-count">({tundraItems.length})</span>
            </div>
            <span className="hb-permafrost-expand-icon">{expandedLayers.has('tundra') ? '▼' : '▶'}</span>
          </div>

          {expandedLayers.has('tundra') && (
            <div className="hb-permafrost-layer-content">
              {tundraItems.length === 0 ? (
                <div className="hb-permafrost-empty">
                  <span className="hb-tundra-empty-icon">🏔️</span>
                  <span>暂无中转卡片 — 在冻土区点「解冻」后卡片会先进这里，你点卡片复习一次才回树上</span>
                </div>
              ) : (
                <div className="hb-permafrost-blocks">
                  <div className="hb-permafrost-layer-hint">🏔️ 中转站：从冻土解冻出来的卡先停在这里（不再自动弹复习框）· 点卡片复习一次即回归树上</div>
                  <div className="hb-eco-row-list">
                  {tundraItems.map((t) => {
                    const info = TUNDRA_SOURCE_INFO[t.fromLevel] || TUNDRA_SOURCE_INFO.surface
                    return (
                      <EcoCardRow
                        key={t.blockId}
                        badge={{ text: `来自${info.name}`, color: info.color, background: 'rgba(56,189,248,0.10)' }}
                        meta={t.block.theme || '未分类'}
                        title={t.block.title || t.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)}
                        fullText={t.block.content}
                        strength={strengthOf ? strengthOf(t.blockId) : undefined}
                        onOpen={() => onReviewTundra(t.blockId)}
                        hintVisible
                        openHint="点击打开复习卡片（选「记得/模糊」后才真正判定）"
                        accent="#38bdf8"
                      />
                    )
                  })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="hb-permafrost-zone-divider" />
        {layers.map((layer) => {
          const frozenCfg = FROZEN_LAYER_CONFIG[layer.id]
          const isMonument = layer.id === 'monument'
          const arrayForLayer: any[] = frozenCfg
            ? frozenCfg.get(glacierData)
            : glacierData.monuments
          const isEmpty = arrayForLayer.length === 0

          return (
            <div key={layer.id} className="hb-permafrost-layer-section">
              <div
                className="hb-permafrost-layer-header"
                style={{ borderLeftColor: layer.color }}
                onClick={() => setExpandedLayers((prev) => { const n = new Set(prev); if (n.has(layer.id)) n.delete(layer.id); else n.add(layer.id); return n })}
              >
                <div className="hb-permafrost-layer-title">
                  <span className="hb-permafrost-layer-icon">{layer.icon}</span>
                  <span className="hb-permafrost-layer-name">{layer.name}</span>
                  <span className="hb-permafrost-layer-desc">{layer.description}</span>
                  <span className="hb-permafrost-layer-count">({layer.count})</span>
                </div>
                <span className="hb-permafrost-expand-icon">{expandedLayers.has(layer.id) ? '▼' : '▶'}</span>
              </div>

              {expandedLayers.has(layer.id) && (
                <div className="hb-permafrost-layer-content">
                  {frozenCfg && !isEmpty && (
                    <div className="hb-permafrost-blocks">
                      <div className="hb-permafrost-layer-hint">{frozenCfg.hint(sinkDays)}</div>
                      <div className="hb-eco-row-list">
                      {getVisibleItems(layer.id, frozenCfg.get(glacierData)).map((frozen: FrozenBlock) => {
                        const depth = getFrostDepth(frozen.daysFrozen)
                        const toPermanent = sinkDays.bottom - frozen.daysFrozen
                        const nearFreeze = toPermanent <= 14
                        const thawCost = getThawCost(frozen.daysFrozen)
                        const title = frozen.block.title || frozen.block.content.substring(0, BLOCK_TITLE_MAX_CHARS)
                        if (frozenCfg.mode === 'melt') {
                          return (
                            <div key={frozen.blockId} data-block-id={frozen.blockId}>
                              {/* HZ-01②：冻土卡不再「点一下整卡就融化」。手机上标题提示不可见，
                                  用户以为是"点开看看"，结果卡直接离开冻土层（像被判定已复习）。
                                  动作只走右上 ⋯ 的文字项，且把提示常显出来。 */}
                              <EcoCardRow
                                badge={{ text: `冻结 ${frozen.daysFrozen} 天`, color: depth.color, background: 'rgba(148,163,184,0.12)' }}
                                meta={layer.name}
                                title={title}
                                fullText={frozen.block.content}
                                strength={strengthOf ? strengthOf(frozen.blockId) : undefined}
                                actions={[
                                  { label: '融化（回到复习队列）', onClick: () => onMelt(frozen.blockId) },
                                  { label: '封存为纪念碑', onClick: () => onSeal(frozen.blockId) },
                                ]}
                                hintVisible
                                openHint="点右上 ⋯ 选择「融化 / 封存」"
                                accent={depth.color}
                              />
                            </div>
                          )
                        }
                        return (
                          <div
                            key={frozen.blockId}
                            data-block-id={frozen.blockId}
                            className={meltingId === frozen.blockId ? 'hb-permafrost-melting' : ''}
                          >
                            {/* HZ-01②：解冻要扣养分，属于不可撤销操作 → 取消整卡点击，只留 ⋯ 里的文字按钮 */}
                            <EcoCardRow
                              badge={{
                                text: `冻结 ${frozen.daysFrozen} 天`,
                                color: nearFreeze ? '#ef4444' : depth.color,
                                background: nearFreeze ? 'rgba(239,68,68,0.12)' : 'rgba(56,189,248,0.10)',
                              }}
                              meta={layer.name}
                              title={title}
                              fullText={frozen.block.content}
                              strength={strengthOf ? strengthOf(frozen.blockId) : undefined}
                              risk={{
                                text: nearFreeze ? `距永冻仅剩 ${toPermanent} 天` : `距永冻 ${toPermanent} 天`,
                                color: nearFreeze ? '#ef4444' : '#94a3b8',
                                hint: `底层线 ${sinkDays.bottom} 天，满后成为永冻纪念碑（可在设置里改）`,
                              }}
                              actions={[
                                {
                                  label: `解冻（-${thawCost} 养分）`,
                                  disabled: nutrients < thawCost || meltingId === frozen.blockId,
                                  onClick: () => handleThawWithCost(frozen.blockId, frozen.daysFrozen),
                                },
                              ]}
                              hintVisible
                              openHint={nutrients >= thawCost ? `点右上 ⋯ → 解冻（-${thawCost} 养分）` : `养分不足（需 ${thawCost}），攒养分后再来`}
                              accent={depth.color}
                            />
                          </div>
                        )
                      })}
                      </div>
                      {frozenCfg.get(glacierData).length > 5 && (
                        <button className="hb-permafrost-show-more-btn" onClick={() => toggleShowAll(layer.id)}>
                          {showAllLayers[layer.id] ? '▲ 收起' : `▼ 查看全部 (${frozenCfg.get(glacierData).length})`}
                        </button>
                      )}
                    </div>
                  )}

                  {isMonument && !isEmpty && (
                    <div className="hb-permafrost-monuments">
                      {getVisibleItems('monument', glacierData.monuments).map((monument) => (
                        <div key={monument.blockId} className="hb-permafrost-monument">
                          <span className="hb-permafrost-monument-icon">🗿</span>
                          <span className="hb-permafrost-monument-title">{monument.title}</span>
                        </div>
                      ))}
                      {glacierData.monuments.length > 5 ? (
                        <button className="hb-permafrost-show-more-btn" onClick={() => toggleShowAll('monument')}>
                          {showAllLayers['monument'] ? '▲ 收起' : `▼ 查看全部 (${glacierData.monuments.length})`}
                        </button>
                      ) : (
                        <button className="hb-permafrost-view-all" onClick={onOpenMonument}>
                          查看全部纪念碑 →
                        </button>
                      )}
                    </div>
                  )}

                  {isEmpty && (
                    <div className="hb-permafrost-empty">
                      <span className="hb-permafrost-empty-icon">
                        {layer.id === 'surface' ? '❄️' : layer.id === 'shallow' ? '🧊' : layer.id === 'mid' ? '🌨️' : layer.id === 'deep' ? '💎' : layer.id === 'bottom' ? '🪨' : '🗿'}
                      </span>
                      <span>
                        {layer.id === 'surface' ? '暂无手动冻结的卡片 — 在落叶堆点击 ❄️ 冻结' : ''}
                        {layer.id === 'shallow' ? `暂无 — 落叶逾期${sinkDays.shallow}天后会自动冻上` : ''}
                        {layer.id === 'mid' ? `暂无 — 落叶逾期${sinkDays.mid}天后会自动冻上` : ''}
                        {layer.id === 'deep' ? `暂无 — 落叶逾期${sinkDays.deep}天后会自动冻上` : ''}
                        {layer.id === 'bottom' ? `暂无 — 落叶逾期${sinkDays.bottom}天后会自动冻上` : ''}
                        {layer.id === 'monument' ? '暂无纪念碑 — 点击 🗿封存 将卡片永久保存于此' : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}      </div>
    </div>
  )
}
