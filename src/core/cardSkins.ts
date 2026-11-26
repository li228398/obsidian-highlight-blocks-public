/**
 * 高亮块卡片风格（Card Skin）系统
 *
 * 三条设计铁律：
 * 1. **风格层与主题色映射正交**：skin 只改卡片的材质 / 圆角 / 阴影 / 边框 / 文字色；
 *    顶部主题色条（视图内 `.hb-card-header`、文档内 `.callout-title`）的主题色来源恒为
 *    `--hb-theme-color`，skin 只能通过 `--hb-skin-header-tint` 调节浓淡，无法改掉色相。
 * 2. **单一数据源**：20 个 skin 的 CSS 全部由本文件的结构化描述生成，
 *    视图内（React 卡片）与文档内（Obsidian callout）共用同一套 CSS 变量。
 * 3. **可一键回退默认**：skin 只「定义变量」，基础样式用 `var(--hb-skin-x, <原生默认值>)` 消费；
 *    移除 body 上的 `hb-skin-{view|doc}-N` class 即恢复原生外观，无需清任何样式表。
 *
 * 纯逻辑模块（零 Obsidian / 零 React），只导出数据与 CSS 字符串。
 */

export type SkinFamily = 'paper' | 'glass' | 'outline' | 'dark' | 'scrapbook' | 'aurora'

export interface CardSkin {
  id: number
  name: string
  family: SkinFamily
  desc: string
  /**
   * 卡片背景图层 → --hb-skin-bg-image。
   * 必须是合法的 background-image 值，因此纯色一律写成 linear-gradient 同色形式
   * （用 background 简写会冲掉卡片原有的纸纹 noise 图层）。
   */
  bg: string
  /** 常规阴影 → --hb-skin-shadow */
  shadow: string
  /** 悬浮阴影 → --hb-skin-shadow-hover */
  shadowHover: string
  /** 圆角 → --hb-skin-radius */
  radius: string
  /** 边框 → --hb-skin-border */
  border: string
  /** 正文 / 标题主色 → --hb-skin-text */
  text: string
  /** 次要文字（日期 / 底部信息）→ --hb-skin-muted */
  muted: string
  /** 标签 chip 底色 → --hb-skin-chip */
  chip: string
  /** 顶部主题色条的混色浓度（百分比数值，越大越浓，色相恒为主题色） */
  headerTint: number
  /** 分割线颜色 → --hb-skin-divider */
  divider: string
  /** 毛玻璃模糊像素，0 = 关闭 */
  blur: number
}

/** 风格族展示顺序与中文名 */
export const SKIN_FAMILY_ORDER: SkinFamily[] = ['paper', 'glass', 'outline', 'dark', 'scrapbook', 'aurora']

export const SKIN_FAMILY_LABELS: Record<SkinFamily, string> = {
  paper: '纸感 · 克制耐读',
  glass: '玻璃 · 半透明毛玻璃',
  outline: '描边 · 极简无底',
  dark: '深色 · 夜读沉浸',
  scrapbook: '手账 · 圆润纸质',
  aurora: '渐变 · 高饱和发光'
}

export const CARD_SKINS: CardSkin[] = [
  // ─────────────── paper 纸感：无彩色、低阴影、细边框，长时间阅读不累 ───────────────
  {
    id: 1, name: '素纸', family: 'paper', desc: '纯白纸面，直角细边，零阴影',
    bg: 'linear-gradient(180deg,#fffdf9,#fffdf9)',
    shadow: 'none',
    shadowHover: '0 2px 6px rgba(0,0,0,0.06)',
    radius: '3px',
    border: '1px solid rgba(0,0,0,0.12)',
    text: '#2a1f14', muted: '#8b7355', chip: 'rgba(139,115,85,0.12)',
    headerTint: 10, divider: 'rgba(0,0,0,0.10)', blur: 0
  },
  {
    id: 2, name: '云海', family: 'paper', desc: '灰白渐变，柔和微投影',
    bg: 'linear-gradient(180deg,#f8fafc,#eef1f5)',
    shadow: '0 1px 2px rgba(0,0,0,0.05)',
    shadowHover: '0 4px 10px rgba(0,0,0,0.08)',
    radius: '10px',
    border: '1px solid rgba(0,0,0,0.06)',
    text: '#3a4653', muted: '#7b8794', chip: 'rgba(58,70,83,0.10)',
    headerTint: 12, divider: 'rgba(0,0,0,0.09)', blur: 0
  },
  {
    id: 3, name: '雪野', family: 'paper', desc: '冷白纸质，浅蓝细边',
    bg: 'linear-gradient(160deg,#fbfdff,#f1f6fa)',
    shadow: '0 1px 2px rgba(120,150,180,0.08)',
    shadowHover: '0 4px 12px rgba(120,150,180,0.16)',
    radius: '6px',
    border: '1px solid rgba(150,180,210,0.35)',
    text: '#33475b', muted: '#7b8ca0', chip: 'rgba(51,71,91,0.10)',
    headerTint: 12, divider: 'rgba(120,150,180,0.22)', blur: 0
  },
  {
    id: 4, name: '牛皮', family: 'paper', desc: '牛皮纸暖黄，硬朗直角',
    bg: 'linear-gradient(180deg,#f6efe2,#f6efe2)',
    shadow: 'inset 0 1px 0 rgba(255,255,255,0.65)',
    shadowHover: '0 3px 8px rgba(120,90,50,0.14)',
    radius: '2px',
    border: '1px solid #d9c9ae',
    text: '#4a3a24', muted: '#8a7350', chip: 'rgba(138,115,80,0.14)',
    headerTint: 14, divider: 'rgba(120,95,60,0.20)', blur: 0
  },

  // ─────────────── glass 玻璃：半透明 + 毛玻璃模糊 + 彩色光晕 ───────────────
  {
    id: 5, name: '晴空', family: 'glass', desc: '蓝系半透明，毛玻璃与蓝色光晕',
    bg: 'linear-gradient(145deg, rgba(174,214,241,0.55), rgba(236,240,241,0.45))',
    shadow: '0 6px 20px rgba(93,173,226,0.28), inset 0 1px 0 rgba(255,255,255,0.6)',
    shadowHover: '0 12px 28px rgba(93,173,226,0.40)',
    radius: '14px',
    border: '1px solid rgba(255,255,255,0.55)',
    text: '#1b3a4b', muted: '#5b7c8d', chip: 'rgba(27,58,75,0.10)',
    headerTint: 16, divider: 'rgba(27,58,75,0.14)', blur: 8
  },
  {
    id: 6, name: '湖泊', family: 'glass', desc: '青碧水色，清透毛玻璃',
    bg: 'linear-gradient(160deg, rgba(162,217,206,0.55), rgba(198,233,224,0.42))',
    shadow: '0 6px 20px rgba(0,137,123,0.24), inset 0 1px 0 rgba(255,255,255,0.6)',
    shadowHover: '0 12px 28px rgba(0,137,123,0.36)',
    radius: '14px',
    border: '1px solid rgba(255,255,255,0.55)',
    text: '#0d4a44', muted: '#4e8b83', chip: 'rgba(13,74,68,0.10)',
    headerTint: 16, divider: 'rgba(13,74,68,0.14)', blur: 6
  },
  {
    id: 7, name: '紫晶', family: 'glass', desc: '淡紫半透，紫色柔光',
    bg: 'linear-gradient(145deg, rgba(216,191,216,0.55), rgba(232,230,250,0.45))',
    shadow: '0 6px 20px rgba(150,111,214,0.24), inset 0 1px 0 rgba(255,255,255,0.6)',
    shadowHover: '0 12px 28px rgba(150,111,214,0.36)',
    radius: '14px',
    border: '1px solid rgba(255,255,255,0.55)',
    text: '#4a2f5e', muted: '#8a6fa0', chip: 'rgba(74,47,94,0.10)',
    headerTint: 16, divider: 'rgba(74,47,94,0.14)', blur: 8
  },

  // ─────────────── outline 描边：几乎无底色，靠线条立形 ───────────────
  {
    id: 8, name: '墨线', family: 'outline', desc: '中性细描边，直角硬朗',
    bg: 'linear-gradient(180deg,rgba(128,128,128,0.03),rgba(128,128,128,0.03))',
    shadow: 'none',
    shadowHover: '0 2px 8px rgba(0,0,0,0.08)',
    radius: '2px',
    border: '1.5px solid rgba(128,128,128,0.45)',
    text: 'var(--text-normal)', muted: 'var(--text-muted)', chip: 'rgba(128,128,128,0.16)',
    headerTint: 8, divider: 'rgba(128,128,128,0.30)', blur: 0
  },
  {
    id: 9, name: '霓虹', family: 'outline', desc: '主题色描边 + 外发光，主题辨识最强',
    bg: 'linear-gradient(180deg,rgba(128,128,128,0.02),rgba(128,128,128,0.02))',
    shadow: '0 0 10px -3px var(--hb-theme-color, rgba(128,128,128,0.6))',
    shadowHover: '0 0 18px -2px var(--hb-theme-color, rgba(128,128,128,0.6))',
    radius: '6px',
    border: '2px solid var(--hb-theme-color, rgba(128,128,128,0.6))',
    text: 'var(--text-normal)', muted: 'var(--text-muted)', chip: 'rgba(128,128,128,0.16)',
    headerTint: 18, divider: 'rgba(128,128,128,0.30)', blur: 0
  },
  {
    id: 10, name: '虚线', family: 'outline', desc: '虚线边框，草稿/待整理感',
    bg: 'linear-gradient(180deg,transparent,transparent)',
    shadow: 'none',
    shadowHover: '0 2px 8px rgba(0,0,0,0.06)',
    radius: '8px',
    border: '1.5px dashed rgba(128,128,128,0.55)',
    text: 'var(--text-normal)', muted: 'var(--text-muted)', chip: 'rgba(128,128,128,0.16)',
    headerTint: 8, divider: 'rgba(128,128,128,0.40)', blur: 0
  },

  // ─────────────── dark 深色：深底亮字，夜读 ───────────────
  {
    id: 11, name: '星空', family: 'dark', desc: '深蓝紫夜空，亮字',
    bg: 'linear-gradient(150deg,#1b2a49,#2b1b3a)',
    shadow: '0 6px 20px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.06)',
    shadowHover: '0 12px 28px rgba(0,0,0,0.45)',
    radius: '10px',
    border: '1px solid rgba(255,255,255,0.10)',
    text: '#e8eaf0', muted: '#9aa3bd', chip: 'rgba(255,255,255,0.12)',
    headerTint: 26, divider: 'rgba(255,255,255,0.14)', blur: 0
  },
  {
    id: 12, name: '雪夜', family: 'dark', desc: '冷冽深蓝，低饱和',
    bg: 'linear-gradient(180deg,#26374a,#141e32)',
    shadow: '0 6px 18px rgba(0,0,0,0.40)',
    shadowHover: '0 12px 26px rgba(0,0,0,0.50)',
    radius: '8px',
    border: '1px solid rgba(160,190,215,0.16)',
    text: '#dde5ee', muted: '#8fa3b8', chip: 'rgba(255,255,255,0.12)',
    headerTint: 26, divider: 'rgba(160,190,215,0.20)', blur: 0
  },
  {
    id: 13, name: '月夜', family: 'dark', desc: '紫夜氛围，淡紫亮字',
    bg: 'linear-gradient(160deg,#322850,#0f142d)',
    shadow: '0 6px 22px rgba(90,70,160,0.35)',
    shadowHover: '0 12px 30px rgba(90,70,160,0.45)',
    radius: '12px',
    border: '1px solid rgba(180,167,240,0.22)',
    text: '#ddd6f5', muted: '#9a90c4', chip: 'rgba(255,255,255,0.12)',
    headerTint: 28, divider: 'rgba(180,167,240,0.22)', blur: 0
  },
  {
    id: 14, name: '极光', family: 'dark', desc: '墨绿夜色 + 极光冷光',
    bg: 'linear-gradient(140deg,#1e2d41,#152436)',
    shadow: '0 6px 24px rgba(80,200,155,0.22), inset 0 1px 0 rgba(140,255,215,0.08)',
    shadowHover: '0 12px 30px rgba(80,200,155,0.32)',
    radius: '12px',
    border: '1px solid rgba(126,232,184,0.22)',
    text: '#c8f0d8', muted: '#79bd9d', chip: 'rgba(126,232,184,0.14)',
    headerTint: 28, divider: 'rgba(126,232,184,0.22)', blur: 0
  },

  // ─────────────── scrapbook 手账：大圆角（含不对称）+ 暖色纸质 ───────────────
  {
    id: 15, name: '樱花', family: 'scrapbook', desc: '粉白纸质，不对称大圆角',
    bg: 'linear-gradient(150deg,#fff5f9,#ffeaf2)',
    shadow: '0 4px 14px rgba(255,105,180,0.18)',
    shadowHover: '0 10px 22px rgba(255,105,180,0.28)',
    radius: '18px 6px 18px 6px',
    border: '1px solid rgba(255,150,190,0.35)',
    text: '#6b3e4f', muted: '#a8738b', chip: 'rgba(107,62,79,0.10)',
    headerTint: 18, divider: 'rgba(255,150,190,0.40)', blur: 0
  },
  {
    id: 16, name: '红枫', family: 'scrapbook', desc: '暖橙红纸，反向不对称圆角',
    bg: 'linear-gradient(150deg,#fff3ec,#ffe4d6)',
    shadow: '0 4px 14px rgba(231,76,60,0.18)',
    shadowHover: '0 10px 22px rgba(231,76,60,0.28)',
    radius: '6px 18px 6px 18px',
    border: '1px solid rgba(220,120,90,0.30)',
    text: '#6b2e1e', muted: '#a8705a', chip: 'rgba(107,46,30,0.10)',
    headerTint: 18, divider: 'rgba(220,120,90,0.35)', blur: 0
  },
  {
    id: 17, name: '麦浪', family: 'scrapbook', desc: '麦黄纸面，顶部大圆角',
    bg: 'linear-gradient(150deg,#fffaeb,#fdf0c4)',
    shadow: '0 4px 14px rgba(241,196,15,0.20)',
    shadowHover: '0 10px 22px rgba(241,196,15,0.30)',
    radius: '16px 16px 8px 8px',
    border: '1px solid rgba(220,190,80,0.35)',
    text: '#5d4a0a', muted: '#94803a', chip: 'rgba(93,74,10,0.10)',
    headerTint: 18, divider: 'rgba(220,190,80,0.40)', blur: 0
  },

  // ─────────────── aurora 渐变：高饱和强渐变 + 发光 ───────────────
  {
    id: 18, name: '黄昏', family: 'aurora', desc: '粉橙晚霞强渐变，带发光',
    bg: 'linear-gradient(135deg,#ff9a9e,#fecfef 55%,#fad0c4)',
    shadow: '0 6px 20px rgba(255,107,107,0.28), inset 0 1px 0 rgba(255,255,255,0.5)',
    shadowHover: '0 12px 30px rgba(255,107,107,0.40)',
    radius: '14px',
    border: '1px solid rgba(255,255,255,0.45)',
    text: '#5d2e1a', muted: '#a8705a', chip: 'rgba(93,46,26,0.12)',
    headerTint: 20, divider: 'rgba(93,46,26,0.18)', blur: 0
  },
  {
    id: 19, name: '晨曦', family: 'aurora', desc: '蜜桃暖橙渐变',
    bg: 'linear-gradient(135deg,#f6d365,#fda085)',
    shadow: '0 6px 20px rgba(243,156,18,0.28), inset 0 1px 0 rgba(255,255,255,0.5)',
    shadowHover: '0 12px 30px rgba(243,156,18,0.40)',
    radius: '14px',
    border: '1px solid rgba(255,255,255,0.45)',
    text: '#5d3a1a', muted: '#a08050', chip: 'rgba(93,58,26,0.12)',
    headerTint: 20, divider: 'rgba(93,58,26,0.18)', blur: 0
  },
  {
    id: 20, name: '梦幻', family: 'aurora', desc: '紫罗兰渐变 + 紫色发光',
    bg: 'linear-gradient(135deg,#c9a7eb,#f0c8e6)',
    shadow: '0 6px 20px rgba(150,111,214,0.30), inset 0 1px 0 rgba(255,255,255,0.5)',
    shadowHover: '0 12px 30px rgba(150,111,214,0.42)',
    radius: '16px',
    border: '1px solid rgba(255,255,255,0.45)',
    text: '#4a1a6b', muted: '#8a6ba8', chip: 'rgba(74,26,107,0.12)',
    headerTint: 20, divider: 'rgba(74,26,107,0.18)', blur: 0
  }
]

/**
 * 旧版样式模板 id（1-25，缺 21）→ 新版 Card Skin id（1-20）的一次性迁移映射。
 * 旧模板只有 24 个且多数只是换配色，本表按「视觉语义最接近」收敛到新体系；
 * 无法对应的（森林 / 雨 / 海角 / 仙境 / 黄昏时 / 萤火等）并入同色系替代项。
 * ⚠️ 仅在数据迁移时使用（main.tsx migrateLegacyTemplateIds），运行时不得再映射，
 *    否则用户新选的 skin id 会被误当成旧 id 二次转换。
 */
export const LEGACY_TEMPLATE_MAP: Record<number, number> = {
  1: 5,   // 晴空 → 晴空
  2: 18,  // 黄昏 → 黄昏
  3: 11,  // 星空 → 星空
  4: 15,  // 樱花 → 樱花
  5: 6,   // 森林 → 湖泊（绿系并入青碧）
  6: 6,   // 湖泊 → 湖泊
  7: 2,   // 云海 → 云海
  8: 5,   // 雨   → 晴空（蓝系并入）
  9: 3,   // 雪野 → 雪野
  10: 18, // 烟火 → 黄昏（暖色渐变）
  11: 16, // 红枫 → 红枫
  12: 17, // 麦浪 → 麦浪
  13: 6,  // 海角 → 湖泊（青蓝并入）
  14: 7,  // 紫阳 → 紫晶
  15: 4,  // 仙境 → 牛皮（米棕纸质）
  16: 18, // 黄昏时 → 黄昏
  17: 19, // 晨曦 → 晨曦
  18: 20, // 梦幻 → 梦幻
  19: 14, // 深林 → 极光（暗绿并入）
  20: 12, // 雪夜 → 雪夜
  22: 13, // 月夜 → 月夜
  23: 14, // 极光 → 极光
  24: 11, // 萤火 → 星空（暗底亮字）
  25: 1   // 新拟态 → 素纸（无装饰）
}

/** 按 id 取 skin；null / 0 / 不存在一律返回 undefined（= 用原生默认样式） */
/**
 * 「默认（原生样式）」的显式 skin id = 0。
 * 与 null 语义严格区分：
 * - null / undefined = 未指定，跟随全局 cardStyle（全局改了它跟着变）
 * - 0（DEFAULT_SKIN_ID）= 显式强制原生外观，即使全局设了某种风格，该主题仍保持原生
 * - 1..25 = 强制使用某个具体 skin
 */
export const DEFAULT_SKIN_ID = 0

/** 判断某个值是否为「显式默认（原生）」 */
export function isDefaultSkin(id: number | null | undefined): boolean {
  return id === DEFAULT_SKIN_ID
}

export function getSkinById(id: number | null | undefined): CardSkin | undefined {
  if (!id) return undefined
  return CARD_SKINS.find(s => s.id === id)
}

/** 生成 skin 的 CSS 变量声明块 */
function skinVarBlock(s: CardSkin, indent = '  '): string {
  const lines = [
  `--hb-skin-bg-image: ${s.bg};`,
    `--hb-skin-shadow: ${s.shadow};`,
    `--hb-skin-shadow-hover: ${s.shadowHover};`,
    `--hb-skin-radius: ${s.radius};`,
    `--hb-skin-border: ${s.border};`,
    `--hb-skin-text: ${s.text};`,
    `--hb-skin-muted: ${s.muted};`,
    `--hb-skin-chip: ${s.chip};`,
    `--hb-skin-header-tint: ${s.headerTint}%;`,
    `--hb-skin-divider: ${s.divider};`,
    `--hb-skin-blur: ${s.blur > 0 ? `blur(${s.blur}px)` : 'none'};`
  ]
  return lines.map(l => indent + l).join('\n')
}

/** 视图内 React 卡片 / 侧栏卡片的选择器集合 */
const VIEW_TARGETS = '.highlight-block-card, .hb-sidebar-card'
/** 文档内 Obsidian callout 的选择器 */
const DOC_TARGET = '.callout[data-callout^="highlight-"]'

/**
 * 生成全部 20 个 skin 的 CSS（作用域分离：视图内 / 文档内各一套 body class）。
 * 只声明变量，不写任何具体属性 —— 具体属性由 styles.css / CalloutStyles 用 var() 消费。
 */
export function generateSkinsCSS(): string {
  const chunks: string[] = []
  for (const s of CARD_SKINS) {
    chunks.push(
      `/* skin ${s.id} · ${s.name}（${SKIN_FAMILY_LABELS[s.family]}） */\n` +
      `body.hb-skin-view-${s.id} ${VIEW_TARGETS.replace(/,\s*/g, `,\nbody.hb-skin-view-${s.id} `)} {\n` +
      `${skinVarBlock(s)}\n}\n\n` +
      `body.hb-skin-doc-${s.id} ${DOC_TARGET} {\n${skinVarBlock(s)}\n}`
    )
  }
  return chunks.join('\n\n')
}

/**
 * 主题级 skin 覆盖：个别主题可在主题管理里分别指定「视图内」与「文档内」skin，优先级高于全局设置。
 * - scope='view'：视图内卡片走 `.highlight-block-card.hb-theme-skin-N` / `.hb-sidebar-card.hb-theme-skin-N`
 * - scope='doc' ：文档内 callout 走 `.callout.hb-theme-skin-N[data-callout]` 精确后缀（特异性高于全局 ^= 匹配）
 * 两路 class 选择器不同，确保主题的视图内风格与文档内风格可各自独立。
 */
export function generateThemeSkinCSS(skin: CardSkin, scope: 'view' | 'doc', calloutSuffix?: string): string {
  if (scope === 'doc') {
    const sel = calloutSuffix
      ? `body.hb-skin-doc .callout[data-callout="highlight-${calloutSuffix}"]`
      : `body.hb-skin-doc .callout.hb-theme-skin-${skin.id}[data-callout]`
    return (
      `/* [theme-skin ${skin.id}] ${skin.name} 主题级覆盖（文档内 callout）*/\n` +
      `${sel} {\n${skinVarBlock(skin)}\n}`
    )
  }
  return (
    `/* [theme-skin ${skin.id}] ${skin.name} 主题级覆盖（视图内卡片）*/\n` +
    `body.hb-skin-view .highlight-block-card.hb-theme-skin-${skin.id},\n` +
    `body.hb-skin-view .hb-sidebar-card.hb-theme-skin-${skin.id} {\n${skinVarBlock(skin)}\n}`
  )
}

/** skin 变量全清单（用于生成「重置为原生」块） */
const SKIN_VAR_NAMES = [
  '--hb-skin-bg-image',
  '--hb-skin-shadow',
  '--hb-skin-shadow-hover',
  '--hb-skin-radius',
  '--hb-skin-border',
  '--hb-skin-text',
  '--hb-skin-muted',
  '--hb-skin-chip',
  '--hb-skin-header-tint',
  '--hb-skin-divider',
  '--hb-skin-blur'
]

/**
 * 「重置为原生」变量块：把每个 skin 变量设为 initial。
 * 消费层一律写成 var(--hb-skin-x, <原生默认值>)，变量为 initial 时 var() 会走 fallback →
 * 即回到原生默认外观，无需清样式表，也不受全局 skin 影响。
 */
function nativeVarBlock(indent = '  '): string {
  return SKIN_VAR_NAMES.map(n => `${indent}${n}: initial;`).join('\n')
}

/**
 * 生成「显式默认（原生样式）」的覆盖 CSS（skin id = 0）。
 * 与 generateThemeSkinCSS 相同的作用域拆分：
 * - scope='view'：视图内卡片 `.highlight-block-card.hb-theme-skin-0`
 * - scope='doc' ：文档内 callout 精确后缀
 * 用途：即使全局设了某种 skin，某个主题仍可强制保持原生外观。
 */
export function generateDefaultSkinCSS(scope: 'view' | 'doc', calloutSuffix?: string): string {
  if (scope === 'doc') {
    const sel = calloutSuffix
      ? `body.hb-skin-doc .callout[data-callout="highlight-${calloutSuffix}"]`
      : `body.hb-skin-doc .callout.hb-theme-skin-0[data-callout]`
    return `/* [theme-skin 0] 默认（原生样式）覆盖（文档内 callout）*/\n${sel} {\n${nativeVarBlock()}\n}`
  }
  return (
    `/* [theme-skin 0] 默认（原生样式）覆盖（视图内卡片）*/\n` +
    `body.hb-skin-view .highlight-block-card.hb-theme-skin-0,\n` +
    `body.hb-skin-view .hb-sidebar-card.hb-theme-skin-0 {\n${nativeVarBlock()}\n}`
  )
}
