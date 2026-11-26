import { useMemo } from 'react'
import { App } from 'obsidian'
import { ThemeConfig } from '../types'
import { getThemeColor } from '../utils/helpers'
import { getSkinById } from '../core/cardSkins'
import { MarkdownContent } from './MarkdownContent'

interface BlockPreviewProps {
  app: App
  title?: string
  theme?: string
  themes: ThemeConfig[]
  content: string
}

/**
 * 高亮块预览：与最终渲染一致地合成「卡片风格（Card Skin）+ 主题强调色」。
 * skin 只提供材质层（背景 / 圆角 / 阴影 / 边框 / 文字色），
 * 左侧 4px 竖条与顶部色条色相恒为主题色，保证主题色映射不被风格吃掉。
 */
export function BlockPreview({ app, title, theme, themes = [], content }: BlockPreviewProps) {
  const themeColor = useMemo(() => getThemeColor(theme, themes), [theme, themes])
  const config = useMemo(() => themes.find(t => t.name === theme) || null, [themes, theme])
  const skin = useMemo(() => getSkinById(config?.viewSkinId ?? undefined), [config])

  if (!content.trim()) {
    return (
      <div
        style={{
          padding: 16,
          background: 'var(--background-secondary)',
          borderRadius: 8,
          border: '1px dashed var(--background-modifier-border)',
          textAlign: 'center',
          color: 'var(--text-muted)',
          fontSize: 14
        }}
      >
        输入内容后将在此预览高亮块样式
      </div>
    )
  }

  const bg = skin?.bg || `linear-gradient(180deg, ${themeColor}20 0%, ${themeColor}10 30%, ${themeColor}08 100%)`
  // 顶部色条：色相恒为主题色，skin 只调浓淡（与 CalloutStyles / styles.css 的 color-mix 一致）
  const titleBg = skin
    ? `color-mix(in srgb, ${themeColor} ${skin.headerTint}%, transparent)`
    : `${themeColor}25`
  const titleColor = themeColor
  const titleBorder = skin?.border || `1px solid ${themeColor}20`
  const contentColor = skin?.text || 'var(--text-normal)'
  const boxShadow = skin?.shadow || `0 2px 8px ${themeColor}20`
  const borderRadius = skin?.radius || '8px'

  return (
    <div
      style={{
        borderRadius,
        overflow: 'hidden',
        boxShadow,
        background: bg,
        borderLeft: `4px solid ${themeColor}`,
        margin: '16px 0',
        position: 'relative'
      }}
    >
      {/* 头部 */}
      <div
        style={{
          padding: '8px 16px',
          background: titleBg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: titleBorder,
          position: 'relative',
          zIndex: 1
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={titleColor} strokeWidth="2">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
          {theme && (
            <span style={{ fontSize: 14, fontWeight: 600, color: titleColor }}>{theme}</span>
          )}
        </div>
      </div>

      {/* 标题 */}
      {title && (
        <div
          style={{
            padding: '8px 16px',
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--text-normal)',
            borderBottom: `1px solid ${themeColor}15`,
            position: 'relative',
            zIndex: 1
          }}
        >
          {title}
        </div>
      )}

      {/* 内容 */}
      <div
        style={{
          padding: 16,
          fontSize: 14,
          lineHeight: 1.6,
          color: contentColor,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          position: 'relative',
          zIndex: 1
        }}
      >
        <MarkdownContent app={app} content={content} sourcePath="" />
      </div>

      {/* 底部 ID 行预览 */}
      <div
        style={{
          padding: '8px 16px',
          background: `${themeColor}10`,
          fontSize: 12,
          color: 'var(--text-faint)',
          fontFamily: 'var(--font-mono)',
          position: 'relative',
          zIndex: 1
        }}
      >
        ^highlight-id
      </div>
    </div>
  )
}
