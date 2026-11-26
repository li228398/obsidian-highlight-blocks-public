import React from 'react'
import { injectEcoStyles } from './injectEcoStyles'

/**
 * 记忆森林 · 生态风格装饰组件（v1.0.34 新增）。
 *
 * 与小镇视图的 RococoCard 并存、互不污染：本文件只依赖独立的 --hb-eco-* 令牌
 * （由 injectEcoStyles() 注入），不引用 --hb-rococo-*。
 * 视觉隐喻：笔记如树木、复习如落叶归根、成熟如年轮、关联如根脉。
 * 所有装饰均 pointer-events:none，不挡交互；颜色随浅/深色主题自适应。
 */

/** 生态色令牌（JS 取值），供非 EcoCard 组件引用森林调色板。 */
export const ecoColors = {
  leaf: 'var(--hb-eco-leaf)',
  leafDeep: 'var(--hb-eco-leaf-deep)',
  bark: 'var(--hb-eco-bark)',
  barkDeep: 'var(--hb-eco-bark-deep)',
  soil: 'var(--hb-eco-soil)',
  mist: 'var(--hb-eco-mist)',
  glow: 'var(--hb-eco-glow)',
  ink: 'var(--hb-eco-ink)',
  stem: 'var(--hb-eco-stem)',
  firefly: 'var(--hb-eco-firefly)',
  flower: 'var(--hb-eco-flower)',
  frost: 'var(--hb-eco-frost)',
}

export type EcoVariant = 'forest' | 'swamp' | 'leaves' | 'overdue' | 'data' | 'vine' | 'glacier' | 'fruit' | 'ranger' | 'observatory'

/** 各语义卡片对应的生态 SVG 内容（viewBox 0 0 48 48）。 */
const ecoSvg: Record<EcoVariant, React.ReactNode> = {
  // 🌳 森林：树干 + 左右枝 + 圆形树冠
  forest: (
    <>
      <path d="M24 44 V25" stroke="var(--hb-eco-bark)" />
      <path d="M24 32 q -8 -3 -11 -11" />
      <path d="M24 27 q 8 -3 11 -11" />
      <circle cx="24" cy="15" r="12" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.45" />
      <circle cx="24" cy="15" r="12" />
    </>
  ),
  // 🪴 野生灌木丛：弧茎 + 三丛叶
  swamp: (
    <>
      <path d="M10 42 q 14 -26 28 0" stroke="var(--hb-eco-stem)" />
      <path d="M15 33 q -5 -9 4 -12 q 5 7 -4 12" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M15 33 q -5 -9 4 -12 q 5 7 -4 12" />
      <path d="M33 33 q 5 -9 -4 -12 q -5 7 4 12" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M33 33 q 5 -9 -4 -12 q -5 7 4 12" />
      <path d="M24 22 q -4 -11 0 -18 q 4 7 0 18" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 22 q -4 -11 0 -18 q 4 7 0 18" />
    </>
  ),
  // 🌱 新叶堆：嫩茎 + 两片子叶
  leaves: (
    <>
      <path d="M24 44 V20" stroke="var(--hb-eco-bark)" />
      <path d="M24 22 q -11 -3 -13 -16 q 15 1 13 16" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 22 q -11 -3 -13 -16 q 15 1 13 16" />
      <path d="M24 22 q 11 -3 13 -16 q -15 1 -13 16" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 22 q 11 -3 13 -16 q -15 1 -13 16" />
    </>
  ),
  // 🍂 落叶堆：地面两层落叶 + 一片飘落叶
  overdue: (
    <>
      <path d="M6 40 q 9 -12 18 0 q -9 9 -18 0" fill="var(--hb-eco-leaf-deep)" stroke="none" opacity="0.4" />
      <path d="M6 40 q 9 -12 18 0 q -9 9 -18 0" />
      <path d="M22 42 q 9 -12 18 0 q -9 9 -18 0" fill="var(--hb-eco-leaf-deep)" stroke="none" opacity="0.4" />
      <path d="M22 42 q 9 -12 18 0 q -9 9 -18 0" />
      <path d="M30 14 q 8 -2 12 6 q -10 2 -12 -6" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M30 14 q 8 -2 12 6 q -10 2 -12 -6" />
    </>
  ),
  // 📊 生态数据：年轮徽章（同心环 + 中心嫩芽点）
  data: (
    <>
      <circle cx="24" cy="24" r="18" stroke="var(--hb-eco-bark)" />
      <circle cx="24" cy="24" r="13" stroke="var(--hb-eco-bark)" opacity="0.6" />
      <circle cx="24" cy="24" r="8" stroke="var(--hb-eco-bark)" opacity="0.4" />
      <circle cx="24" cy="24" r="3" fill="var(--hb-eco-leaf)" stroke="none" />
    </>
  ),
  // 🌿 通用藤蔓：弯曲茎 + 两片小叶（用于头部/通用卡）
  vine: (
    <>
      <path d="M6 42 q 18 -10 14 -28 q -3 -12 10 -16" stroke="var(--hb-eco-stem)" />
      <path d="M14 30 q -6 -6 -2 -12 q 6 4 2 12" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M14 30 q -6 -6 -2 -12 q 6 4 2 12" />
      <path d="M22 16 q 6 -6 2 -12 q -6 4 -2 12" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M22 16 q 6 -6 2 -12 q -6 4 -2 12" />
    </>
  ),
  // ❄️ 冻土区：冰晶六芒（冷调 frost）
  glacier: (
    <g>
      <path d="M24 4 V44" stroke="var(--hb-eco-frost)" />
      <path d="M7 14 L41 34" stroke="var(--hb-eco-frost)" />
      <path d="M41 14 L7 34" stroke="var(--hb-eco-frost)" />
      <path d="M24 9 l -4 4 M24 9 l 4 4" stroke="var(--hb-eco-frost)" />
      <path d="M24 39 l -4 -4 M24 39 l 4 -4" stroke="var(--hb-eco-frost)" />
      <path d="M10 17 l -1 5 M10 17 l -5 1" stroke="var(--hb-eco-frost)" />
      <path d="M38 17 l 1 5 M38 17 l 5 1" stroke="var(--hb-eco-frost)" />
      <circle cx="24" cy="24" r="3" fill="var(--hb-eco-frost)" stroke="none" />
    </g>
  ),
  // 🍎 果藏区：果实（flower 红粉身 + leaf 绿叶）
  fruit: (
    <>
      <path d="M24 16 C 14 12 8 22 14 32 C 18 40 24 38 24 30 C 24 38 30 40 34 32 C 40 22 34 12 24 16 Z" fill="var(--hb-eco-flower)" stroke="none" opacity="0.5" />
      <path d="M24 16 C 14 12 8 22 14 32 C 18 40 24 38 24 30 C 24 38 30 40 34 32 C 40 22 34 12 24 16 Z" />
      <path d="M24 16 V8" stroke="var(--hb-eco-bark)" />
      <path d="M24 12 q 6 -6 12 -2 q -6 6 -12 2" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 12 q 6 -6 12 -2 q -6 6 -12 2" />
    </>
  ),
  // 📋 护林员日志：松针徽章（年轮圈 + 层叠松塔）
  ranger: (
    <>
      <circle cx="24" cy="24" r="18" stroke="var(--hb-eco-bark)" opacity="0.45" />
      <path d="M24 40 V22" stroke="var(--hb-eco-bark)" />
      <path d="M24 22 L14 30 H34 Z" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 22 L14 30 H34 Z" />
      <path d="M24 16 L17 24 H31 Z" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 16 L17 24 H31 Z" />
      <path d="M24 10 L19 17 H29 Z" fill="var(--hb-eco-leaf)" stroke="none" opacity="0.5" />
      <path d="M24 10 L19 17 H29 Z" />
    </>
  ),
  // 🔭 森林瞭望台：山峦 + 朝阳 + 瞭望塔
  observatory: (
    <>
      <circle cx="33" cy="15" r="7" fill="var(--hb-eco-firefly)" stroke="none" opacity="0.5" />
      <circle cx="33" cy="15" r="7" />
      <path d="M4 38 L18 20 L28 32 L36 22 L44 38 Z" fill="var(--hb-eco-leaf-deep)" stroke="none" opacity="0.4" />
      <path d="M4 38 L18 20 L28 32 L36 22 L44 38 Z" />
      <path d="M40 38 V18 M36 38 L40 22 L44 38" stroke="var(--hb-eco-bark)" />
    </>
  ),
}

/**
 * 卡片角饰：按 variant 渲染不同生态 SVG，绝对定位于卡片角（默认右下），
 * 低透明、不挡交互。与现有卡片左边条（forest/swamp/leaves/overdue）呼应，
 * 形成"语义色 + 生态母题"的双重视觉锚点。
 */
export const EcoCardCorner: React.FC<{
  variant: EcoVariant
  corner?: 'tl' | 'tr' | 'bl' | 'br'
  size?: number
  opacity?: number
}> = ({ variant, corner = 'br', size = 44, opacity = 0.5 }) => {
  injectEcoStyles()
  const pos: React.CSSProperties =
    corner === 'tl' ? { top: 8, left: 8 } :
    corner === 'tr' ? { top: 8, right: 8 } :
    corner === 'bl' ? { bottom: 8, left: 8 } :
    { bottom: 8, right: 8 }
  return (
    <div className="hb-eco-card-corner" style={{ position: 'absolute', ...pos, color: 'var(--hb-eco-leaf)', opacity, pointerEvents: 'none', lineHeight: 0 }}>
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true">
        {ecoSvg[variant]}
      </svg>
    </div>
  )
}

/** 状态树（可传 health 0-100 控制树冠大小/色深），用于树详情或空态强调。 */
export const EcoTree: React.FC<{ health?: number; size?: number; style?: React.CSSProperties }> = ({ health = 60, size = 48, style }) => {
  injectEcoStyles()
  const r = 8 + (Math.max(0, Math.min(100, health)) / 100) * 8
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true" style={{ color: 'var(--hb-eco-leaf)', ...style }}>
      <path d="M24 44 V22" stroke="var(--hb-eco-bark)" />
      <path d="M24 30 q -8 -3 -11 -10" />
      <path d="M24 25 q 8 -3 11 -10" />
      <circle cx="24" cy="15" r={r} fill="var(--hb-eco-leaf)" stroke="none" opacity="0.45" />
      <circle cx="24" cy="15" r={r} />
    </svg>
  )
}

/** 单叶徽标（飘叶），可旋转，用于列表项/标签点缀。 */
export const EcoLeaf: React.FC<{ size?: number; rotate?: number; color?: string; style?: React.CSSProperties }> = ({ size = 20, rotate = 0, color = 'var(--hb-eco-leaf)', style }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true" style={{ color, transform: `rotate(${rotate}deg)`, ...style }}>
    <path d="M10 38 q 6 -28 28 -28 q 0 22 -28 28" fill={color} stroke="none" opacity="0.5" />
    <path d="M10 38 q 6 -28 28 -28 q 0 22 -28 28" />
    <path d="M14 34 q 8 -10 20 -18" opacity="0.7" />
  </svg>
)

/** 年轮徽章（conic 环，可选进度），统一生态数据视觉。 */
export const EcoMedallion: React.FC<{ size?: number; progress?: number; style?: React.CSSProperties }> = ({ size = 40, progress, style }) => {
  injectEcoStyles()
  const ring = progress != null ? `conic-gradient(var(--hb-eco-leaf) ${Math.max(0, Math.min(100, progress)) * 3.6}deg, rgba(107,79,52,0.18) 0deg)` : undefined
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0, ...style }}>
      {ring && <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: ring }} />}
      <div style={{ position: 'absolute', inset: progress != null ? 4 : 0, borderRadius: '50%', background: 'var(--background-primary)', border: '2px solid var(--hb-eco-bark)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <EcoTree health={progress ?? 60} size={size * 0.6} />
      </div>
    </div>
  )
}

/** 根脉分隔线（替代普通 <hr>）：中间年轮点 + 两侧根脉曲线，用于区块细分隔。 */
export const EcoDivider: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <div className="hb-eco-card-corner" style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '12px 0', color: 'var(--hb-eco-stem)', opacity: 0.55, ...style }}>
    <svg width={32} height={10} viewBox="0 0 32 10" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden="true" style={{ flex: 1 }}>
      <path d="M2 5 C 9 2 20 8 30 5" opacity={0.7} />
      <path d="M2 7 C 9 5 20 9 30 7" opacity={0.4} />
    </svg>
    <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: 'currentColor', flexShrink: 0 }} />
    <svg width={32} height={10} viewBox="0 0 32 10" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden="true" style={{ flex: 1, transform: 'scaleX(-1)' }}>
      <path d="M2 5 C 9 2 20 8 30 5" opacity={0.7} />
      <path d="M2 7 C 9 5 20 9 30 7" opacity={0.4} />
    </svg>
  </div>
)
