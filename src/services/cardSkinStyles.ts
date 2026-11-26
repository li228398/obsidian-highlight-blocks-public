// 卡片风格（Card Skin）样式注入与作用域 class 管理。
// 职责：① 把 core/cardSkins 生成的 CSS 注入 <head>；② 在 <body> 上维护作用域 class。
// 作用域相互独立：
//   - body.hb-skin-view[-N] → 视图内 React 卡片 / 侧栏卡片
//   - body.hb-skin-doc[-N]  → 文档内 Obsidian callout
// 「快速恢复默认」= 不挂 -N 后缀，基础样式里的 var(--hb-skin-x, 原生默认值) 自动回退。
import { generateSkinsCSS, generateThemeSkinCSS, generateDefaultSkinCSS, getSkinById, isDefaultSkin } from '../core/cardSkins'
import { themeNameToCalloutSuffix } from '../utils/helpers'
// CardStyleSettings 以 types.ts 为唯一定义，避免同名接口在多处漂移
import type { CardStyleSettings, ThemeConfig } from '../types'

const STYLE_ID = 'highlight-blocks-card-skins'

/** 移除 body 上同前缀的全部 skin class（含基类与 -N 变体） */
function clearBodySkinClasses(prefix: 'hb-skin-view' | 'hb-skin-doc'): void {
  const list = Array.from(document.body.classList)
  for (const c of list) {
    if (c === prefix || c.startsWith(prefix + '-')) document.body.classList.remove(c)
  }
}

function setBodySkin(prefix: 'hb-skin-view' | 'hb-skin-doc', skinId: number | null): void {
  clearBodySkinClasses(prefix)
  // 基类恒挂：主题级覆盖选择器依赖它提高特异性
  document.body.classList.add(prefix)
  if (skinId && getSkinById(skinId)) document.body.classList.add(`${prefix}-${skinId}`)
}

/**
 * 应用卡片风格：注入 CSS + 更新 body 作用域 class。
 * 幂等，可重复调用（设置变更 / 主题变更 / 插件启动时）。
 */
export function applyCardSkins(settings: { cardStyle?: CardStyleSettings | null; themes?: ThemeConfig[] }): void {
  try {
    const viewSkinId = settings.cardStyle?.viewSkinId ?? null
    const docSkinId = settings.cardStyle?.docSkinId ?? null

    // 基类恒挂（setBodySkin 内部已无条件 add），主题级覆盖选择器依赖基类提高特异性；
    // -N 变体仅当全局有值时挂，供全局作用域精确命中。
    setBodySkin('hb-skin-view', viewSkinId)
    setBodySkin('hb-skin-doc', docSkinId)

    // 全局 20 个 skin 的 CSS（静态）+ 主题级覆盖（按主题分别指定视图内 / 文档内）
    let css = generateSkinsCSS()
    for (const theme of settings.themes || []) {
      const suffix = themeNameToCalloutSuffix(theme.name)
      // 视图内：0 = 显式原生（强制，不受全局影响）；1..25 = 具体 skin；null = 跟随全局
      if (isDefaultSkin(theme.viewSkinId)) {
        css += '\n\n/* 主题级覆盖（视图内）：' + theme.name + ' → 默认（原生样式） */\n' +
          generateDefaultSkinCSS('view')
      } else {
        const viewSkin = getSkinById(theme.viewSkinId ?? undefined)
        if (viewSkin) {
          css += '\n\n/* 主题级覆盖（视图内）：' + theme.name + ' → ' + viewSkin.name + ' */\n' +
            generateThemeSkinCSS(viewSkin, 'view')
        }
      }
      // 文档内：同理，精确 callout 后缀（特异性高于全局 ^= 匹配，只命中本主题）
      if (isDefaultSkin(theme.docSkinId)) {
        if (suffix) {
          css += '\n\n/* 主题级覆盖（文档内）：' + theme.name + ' → 默认（原生样式） */\n' +
            generateDefaultSkinCSS('doc', suffix)
        }
      } else {
        const docSkin = getSkinById(theme.docSkinId ?? undefined)
        if (docSkin && suffix) {
          css += '\n\n/* 主题级覆盖（文档内）：' + theme.name + ' → ' + docSkin.name + ' */\n' +
            generateThemeSkinCSS(docSkin, 'doc', suffix)
        }
      }
    }

    let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null
    if (!el) {
      el = document.createElement('style')
      el.id = STYLE_ID
      document.head.appendChild(el)
    }
    el.textContent = css
  } catch (error) {
    console.error('[HighlightBlocks] 应用卡片风格失败: ' + String(error))
  }
}

/** 卸载（插件 unload 时调用） */
export function removeCardSkins(): void {
  const el = document.getElementById(STYLE_ID)
  if (el) el.remove()
  clearBodySkinClasses('hb-skin-view')
  clearBodySkinClasses('hb-skin-doc')
}
