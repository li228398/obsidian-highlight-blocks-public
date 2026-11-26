// 自动生成的 callout 样式注入（原 main.tsx updateCalloutStyles + escapeThemeNameForCSS）
// 纯 DOM/CSS 逻辑，不触碰 this.blocks 真相源。
import { getStyleManager, hexToRgb } from './styleManager'
import { recordDiagnostic } from './diagnosticService'
import { themeNameToCalloutSuffix, themeColorFallback } from '../utils/helpers'

export function updateCalloutStyles(themes: any[] = [], calloutStyleId: string, extraThemes: string[] = []) {
    const oldStyle = document.getElementById(calloutStyleId)
    if (oldStyle) oldStyle.remove()

    let css = `
      :root {
        --highlight-color: 107, 114, 128;
        --highlight-gray: 107, 114, 128;
      }
      .markdown-preview-view .callout[data-callout="highlight"],
      .markdown-rendered .callout[data-callout="highlight"],
      .cm-preview .callout[data-callout="highlight"],
      .markdown-source-view .callout[data-callout="highlight"],
      .workspace-leaf-content .callout[data-callout="highlight"],
      .markdown-source-view.mod-cm6 .callout[data-callout="highlight"],
      .markdown-preview-view .callout[data-callout^="highlight-"],
      .markdown-rendered .callout[data-callout^="highlight-"],
      .cm-preview .callout[data-callout^="highlight-"],
      .markdown-source-view .callout[data-callout^="highlight-"],
      .workspace-leaf-content .callout[data-callout^="highlight-"],
      .markdown-source-view.mod-cm6 .callout[data-callout^="highlight-"] {
        --callout-padding: 0 !important;
        --callout-title-padding: 8px 16px !important;
        --callout-content-padding: 16px !important;
        /* ===== Card Skin 变量消费层 =====
           skin 只定义变量（见 core/cardSkins.ts），这里用 var(变量, 原生默认值) 消费，
           未启用皮肤时完全等价于原生外观。 */
        border-radius: var(--hb-skin-radius, 0) !important;
        border: var(--hb-skin-border, none) !important;
        /* ★ 左侧 4px 主题色条恒保留（对应视图内卡片的 left-bar），皮肤无法覆盖，保证主题色映射 */
        border-left: 4px solid var(--hb-theme-color, rgb(var(--highlight-color))) !important;
        /* 底色先用 Obsidian 表面色打底，再叠主题色：暗色下低透明度渐变直接叠在深背景上几乎看不见。
           颜色全部来自 (主题色 + --background-secondary)，不写死 hex，随主题走。 */
        background-color: var(--background-secondary, var(--background-primary)) !important;
        background-image: var(--hb-skin-bg-image, linear-gradient(180deg, color-mix(in srgb, var(--hb-theme-color, rgb(var(--highlight-color))) 14%, transparent) 0%, color-mix(in srgb, var(--hb-theme-color, rgb(var(--highlight-color))) 7%, transparent) 100%)) !important;
        background-repeat: repeat;
        box-shadow: var(--hb-skin-shadow, none) !important;
        backdrop-filter: var(--hb-skin-blur, none);
        -webkit-backdrop-filter: var(--hb-skin-blur, none);
        margin: 12px 0;
        padding: 0 !important;
        overflow: hidden;
        cursor: pointer;
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }
      .markdown-preview-view .callout[data-callout="highlight"]:hover,
      .markdown-rendered .callout[data-callout="highlight"]:hover,
      .cm-preview .callout[data-callout="highlight"]:hover,
      .markdown-source-view .callout[data-callout="highlight"]:hover,
      .markdown-source-view.mod-cm6 .callout[data-callout="highlight"]:hover,
      .markdown-preview-view .callout[data-callout^="highlight-"]:hover,
      .markdown-rendered .callout[data-callout^="highlight-"]:hover,
      .cm-preview .callout[data-callout^="highlight-"]:hover,
      .markdown-source-view .callout[data-callout^="highlight-"]:hover,
      .markdown-source-view.mod-cm6 .callout[data-callout^="highlight-"]:hover {
        transform: translateY(-1px);
        box-shadow: var(--hb-skin-shadow-hover, 0 4px 12px rgba(0,0,0,0.12));
      }
      .markdown-preview-view .callout[data-callout="highlight"] .callout-title,
      .markdown-rendered .callout[data-callout="highlight"] .callout-title,
      .cm-preview .callout[data-callout="highlight"] .callout-title,
      .markdown-source-view .callout[data-callout="highlight"] .callout-title,
      .markdown-source-view.mod-cm6 .callout[data-callout="highlight"] .callout-title,
      .markdown-preview-view .callout[data-callout^="highlight-"] .callout-title,
      .markdown-rendered .callout[data-callout^="highlight-"] .callout-title,
      .cm-preview .callout[data-callout^="highlight-"] .callout-title,
      .markdown-source-view .callout[data-callout^="highlight-"] .callout-title,
      .markdown-source-view.mod-cm6 .callout[data-callout^="highlight-"] .callout-title {
        /* 顶部主题色条：色相恒为 --hb-theme-color，skin 只能通过 --hb-skin-header-tint 调浓淡。
           同样落到表面色上，避免暗色主题下 25% 透明主题色与深背景糊成一片。 */
        background: color-mix(in srgb, var(--hb-theme-color, rgb(var(--highlight-color))) var(--hb-skin-header-tint, 20%), var(--background-secondary, var(--background-primary))) !important;
        font-size: 16px;
        font-weight: 600;
        /* 主题色与正文色混合，暗色下保证标题可读，又不脱离主题色相 */
        color: color-mix(in srgb, var(--hb-theme-color, rgb(var(--highlight-color))) 55%, var(--text-normal)) !important;
        border-bottom: none !important;
        border-width: 0 !important;
        line-height: 1.6;
        margin: 0 !important;
        border-radius: 0 !important;
      }
      /* 去掉 callout 标题栏内所有按钮图标的白色背景*/
      .callout[data-callout^="highlight-"] .callout-title .callout-fold,
      .callout[data-callout^="highlight-"] .callout-title .callout-fold svg,
      .callout[data-callout^="highlight-"] .callout-title .callout-icon,
      .callout[data-callout^="highlight-"] .callout-title .callout-icon svg,
      .callout[data-callout^="highlight-"] .callout-title button,
      .callout[data-callout^="highlight-"] .callout-title button:hover,
      .callout[data-callout^="highlight-"] .callout-title button:active,
      .callout[data-callout^="highlight-"] .callout-title .hb-callout-more-btn {
        background: transparent !important;
        box-shadow: none !important;
        border: none !important;
        -webkit-appearance: none !important;
      }
      .callout[data-callout^="highlight-"] .callout-title {
        flex-wrap: nowrap !important;
        min-width: 0 !important;
      }
      .hb-callout-more-btn { background: transparent !important; flex-shrink: 0 !important; opacity: 0.7 !important; }
      .hb-callout-more-btn:hover { background: transparent !important; opacity: 1 !important; }
      .callout[data-callout^="highlight-"] .callout-title-inner { background: transparent !important; overflow: hidden; text-overflow: ellipsis; }
      .markdown-preview-view .callout[data-callout="highlight"] .callout-content,
      .markdown-rendered .callout[data-callout="highlight"] .callout-content,
      .cm-preview .callout[data-callout="highlight"] .callout-content,
      .markdown-source-view .callout[data-callout="highlight"] .callout-content,
      .markdown-source-view.mod-cm6 .callout[data-callout="highlight"] .callout-content,
      .markdown-preview-view .callout[data-callout^="highlight-"] .callout-content,
      .markdown-rendered .callout[data-callout^="highlight-"] .callout-content,
      .cm-preview .callout[data-callout^="highlight-"] .callout-content,
      .markdown-source-view .callout[data-callout^="highlight-"] .callout-content,
      .markdown-source-view.mod-cm6 .callout[data-callout^="highlight-"] .callout-content {
        background: transparent !important;
        padding-top: 12px !important;
        padding-bottom: 12px !important;
      }
      .callout[data-callout="highlight"] .dataview.inline-field,
      .callout[data-callout="highlight"] .cm-inline-field,
      .callout[data-callout="highlight"] .cm-inline-field-key,
      .callout[data-callout="highlight"] .inline-field,
      .callout[data-callout="highlight"] .inline-field-key,
      .callout[data-callout="highlight"] .inline-field-value,
      .callout[data-callout="highlight"] a[href^="#hl-"],
      .callout[data-callout="highlight"] a.internal-link,
      .callout[data-callout^="highlight-"] .dataview.inline-field,
      .callout[data-callout^="highlight-"] .cm-inline-field,
      .callout[data-callout^="highlight-"] .cm-inline-field-key,
      .callout[data-callout^="highlight-"] .inline-field,
      .callout[data-callout^="highlight-"] .inline-field-key,
      .callout[data-callout^="highlight-"] .inline-field-value,
      .callout[data-callout^="highlight-"] a[href^="#hl-"],
      .callout[data-callout^="highlight-"] a.internal-link {
        display: none !important;
      }
      .callout[data-callout="highlight"] .cm-hashtag,
      .callout[data-callout^="highlight-"] .cm-hashtag {
        display: inline !important;
        background: rgba(110, 118, 134, 0.15);
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 12px;
        color: var(--text-muted);
      }
      .callout[data-callout="highlight"] .callout-content .meta-hidden,
      .callout[data-callout^="highlight-"] .callout-content .meta-hidden {
        display: none !important;
      }
      .callout[data-callout="highlight"] *[class*="inline-field"],
      .callout[data-callout^="highlight-"] *[class*="inline-field"] {
        display: none !important;
      }
      .callout[data-callout="highlight"] *[class*="dataview"],
      .callout[data-callout^="highlight-"] *[class*="dataview"] {
        display: none !important;
      }
      .callout[data-callout="highlight"] p:has(a[href^="#hl-"]),
      .callout[data-callout="highlight"] p:has(a.internal-link),
      .callout[data-callout="highlight"] p:has(span[class*="inline-field"]),
      .callout[data-callout^="highlight-"] p:has(a[href^="#hl-"]),
      .callout[data-callout^="highlight-"] p:has(a.internal-link),
      .callout[data-callout^="highlight-"] p:has(span[class*="inline-field"]) {
        display: none !important;
      }
      /* 基础 Callout 容器样式（支持模板） */
      .callout[data-callout^="highlight-"] {
        position: relative;
        overflow: hidden;
      }
    `

    // 每个主题只注入「主题色变量」：
    // --highlight-color 供左侧主题色条 / 标题文字使用，
    // --hb-theme-color 供 Card Skin 的 color-mix 使用（顶部色条的色相来源）。
    // 卡片外观本身由 Card Skin（core/cardSkins.ts）统一接管，此处不再生成任何模板 CSS。
    for (const theme of themes) {
      const safeName = escapeThemeNameForCSS(theme.name)
      const rgb = hexToRgb(theme.color)
      const themeVars = `--highlight-color: ${rgb}; --hb-theme-color: ${theme.color || '#8b5cf6'};`
      css += `\n.callout[data-callout="highlight-${safeName}"] { ${themeVars} }`
      css += `\n.markdown-preview-view .callout[data-callout="highlight-${safeName}"], \n.markdown-rendered .callout[data-callout="highlight-${safeName}"], \n.cm-preview .callout[data-callout="highlight-${safeName}"], \n.markdown-source-view .callout[data-callout="highlight-${safeName}"], \n.markdown-source-view.mod-cm6 .callout[data-callout="highlight-${safeName}"] { ${themeVars} }`
    }

    // 为「块中实际出现、但未在 settings.themes 注册」的主题补色，
    // 使用与 getThemeColor 一致的稳定 hash 兜底，保证与列表/卡片渲染一致。
    const registered = new Set((themes || []).map((t: any) => t.name))
    for (const name of extraThemes) {
      if (!name || registered.has(name)) continue
      registered.add(name)
      const safeName = escapeThemeNameForCSS(name)
      const hex = themeColorFallback(name)
      const rgb = hexToRgb(hex)
      const themeVars = `--highlight-color: ${rgb}; --hb-theme-color: ${hex};`
      css += `\n.callout[data-callout="highlight-${safeName}"] { ${themeVars} }`
      css += `\n.markdown-preview-view .callout[data-callout="highlight-${safeName}"], \n.markdown-rendered .callout[data-callout="highlight-${safeName}"], \n.cm-preview .callout[data-callout="highlight-${safeName}"], \n.markdown-source-view .callout[data-callout="highlight-${safeName}"], \n.markdown-source-view.mod-cm6 .callout[data-callout="highlight-${safeName}"] { ${themeVars} }`
    }

    const styleEl = document.createElement('style')
    styleEl.id = calloutStyleId
    styleEl.textContent = css
    document.head.appendChild(styleEl)

    // 同时更新新的样式管理器（用于视图内渲染）
    try {
      const styleManager = getStyleManager()
      if (styleManager) {
        styleManager.updateThemeStyles(themes)
      }
    } catch (error) {
      recordDiagnostic('error', '[HighlightBlocks] 更新主题样式失败: ' + String(error))
    }
  }

function escapeThemeNameForCSS(name: string): string {
    // 与 blockToCallout / styleManager.selectorName 共用同一变换（见 utils.themeNameToCalloutSuffix），
    // 保证磁盘 callout 类型与 CSS 选择器完全一致。
    return themeNameToCalloutSuffix(name)
  }
