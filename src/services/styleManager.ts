import { ThemeConfig, ThemeCSSVariables } from '../types'
import { themeNameToCalloutSuffix } from '../utils/helpers'

// 将十六进制颜色转换为 RGB 字符串
export function hexToRgb(hex: string): string {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!result) {
    return '0, 0, 0' // 默认黑色
  }
  return `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
}

// 创建类名（安全处理特殊字符）
export function createThemeClassName(name: string): string {
  // 将特殊字符替换为连字符，并移除空格
  return `theme-${name.replace(/[^\w\u4e00-\u9fa5]/g, '-').replace(/\s+/g, '-')}`
}

// 将主题配置转换为 CSS 变量接口
export function themeConfigToCSSVariables(config: ThemeConfig): ThemeCSSVariables {
  return {
    name: config.name,
    // 与 blockToCallout 写盘、CalloutStyles 选择器共用同一变换（见 utils.themeNameToCalloutSuffix），
    // 保证磁盘 callout 类型 / CSS 选择器 / 卡片 data-theme 三者完全一致（含特殊字符的主题也能正确着色）。
    selectorName: themeNameToCalloutSuffix(config.name),
    color: config.color,
    rgb: hexToRgb(config.color),
    icon: config.icon || '',
    gradient: config.gradient,
    className: createThemeClassName(config.name)
  }
}

// 生成单个主题的 CSS 规则。
// 只输出「主题色变量」——卡片外观已统一由 Card Skin（core/cardSkins.ts）接管，
// 文档内 callout 的外观由 CalloutStyles 消费 skin 变量，
// 两者都只读这里的 --hb-theme-color，保证主题色映射不被风格覆盖。
function generateThemeCSS(vars: ThemeCSSVariables): string {
  const { name, selectorName, color, rgb, icon, className } = vars

  return `
/* 主题: ${name} - ${icon || '无图标'} */
/* CSS选择器名称: ${selectorName} */
div.${className},
div[data-theme="${selectorName}"],
.callout[data-callout="highlight-${selectorName}"] {
  --theme-color: ${color};
  --theme-color-rgb: ${rgb};
  --theme-icon: "${icon || ''}";
  --hb-theme-color: ${color};
}
`
}

// 生成所有主题的 CSS
export function generateAllThemeCSS(themes: ThemeConfig[]): string {
  const themeCSS = themes.map(config => {
    const vars = themeConfigToCSSVariables(config)
    return generateThemeCSS(vars)
  }).join('\n')

  return `
/* ========================================
   Highlight Blocks - 动态主题色变量
   自动生成，请勿手动修改
   注：callout 的外观规则统一在 CalloutStyles.ts 中维护，
   本表只提供主题色变量（--hb-theme-color 等）供其消费。
   ======================================== */

/* 基础主题变量 */
:root {
  --theme-color: #8b5cf6;
  --theme-color-rgb: 139, 92, 246;
  --theme-icon: "";
  --hb-theme-color: #8b5cf6;
}

/* 主题特定色变量 */
${themeCSS}

/* 隐藏元数据下划线 */
.callout[data-callout^="highlight-"] .dataview.inline-field,
.callout[data-callout^="highlight-"] .cm-inline-field,
.callout[data-callout^="highlight-"] .inline-field {
  text-decoration: none !important;
  border-bottom: none !important;
}

.callout[data-callout^="highlight-"] a,
.callout[data-callout^="highlight-"] .external-link,
.callout[data-callout^="highlight-"] .internal-link {
  text-decoration: none !important;
}

/* 编辑器视图样式 */
.markdown-source-view .callout[data-callout^="highlight-"] .cm-inline-field {
  text-decoration: none !important;
  border-bottom: none !important;
}
`
}

// 样式管理器类
export class StyleManager {
  private styleElement: HTMLStyleElement | null = null
  private readonly styleId = 'highlight-blocks-dynamic-styles'

  // 注入样式到页面
  injectStyles(themes: ThemeConfig[]): void {
    // 移除旧样式
    this.removeStyles()

    // 创建新样式元素
    this.styleElement = document.createElement('style')
    this.styleElement.id = this.styleId
    this.styleElement.textContent = generateAllThemeCSS(themes)

    // 插入到 head 中
    document.head.appendChild(this.styleElement)
  }

  // 移除样式
  removeStyles(): void {
    if (this.styleElement) {
      this.styleElement.remove()
      this.styleElement = null
    }

    const existing = document.getElementById(this.styleId)
    if (existing) {
      existing.remove()
    }
  }

  // 更新主题样式
  updateThemeStyles(themes: ThemeConfig[]): void {
    this.injectStyles(themes)
  }

  // 获取主题 CSS 类名
  getThemeClassName(themeName: string): string {
    return createThemeClassName(themeName)
  }

  // 检查主题是否存在
  themeExists(themes: ThemeConfig[], themeName: string): boolean {
    return themes.some(t => t.name === themeName)
  }
}

// 创建全局单例
let styleManagerInstance: StyleManager | null = null

export function getStyleManager(): StyleManager {
  if (!styleManagerInstance) {
    styleManagerInstance = new StyleManager()
  }
  return styleManagerInstance
}
