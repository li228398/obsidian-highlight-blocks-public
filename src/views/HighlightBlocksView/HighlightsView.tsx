import React, { forwardRef, Ref, useImperativeHandle } from 'react'
import { App, Plugin } from 'obsidian'
import { ShellHeader } from '../../components/ShellHeader'
import { TodayWorkbench } from '../../components/TodayWorkbench'

interface Props {
  app: App
  // 组件内只把 plugin 当「携带 pendingBrowseFocus 的宿主对象」用（见下方 as any），
  // 传进来的是 IHighlightBlocksPlugin 而非 obsidian 的 Plugin 实例
  plugin: any
  blocks: any[]
  tagColors: Record<string, string>
  themes?: any[]
  isMobile?: boolean
  /** 全局默认卡片风格（未单独指定风格的主题均跟随此默认） */
  cardStyle?: any
  onCreateTheme?: (name: string, color: string, templateId?: number) => Promise<{ success: boolean; message: string }>
  onUpdateThemeColor?: (name: string, color: string) => void
  /** 主题级卡片风格：scope='view' 视图内 / 'doc' 文档内 */
  onUpdateThemeSkin?: (name: string, scope: 'view' | 'doc', skinId: number | null) => void
  onUpdateGlobalSkin?: (scope: 'view' | 'doc', skinId: number | null) => void
  onRenameTheme?: (oldName: string, newName: string) => Promise<{ success: boolean; message: string }>
  onDeleteTheme?: (name: string) => void
  /** 导航壳：点击模块卡片激活对应独立视图（wrapper 映射为 activateXxxView） */
  onOpenModule?: (m: string) => void
}

export interface HighlightsViewRef {
  focusBlock: (blockId: string) => void
  openFlomoMode: () => void
  openReferenceMode: () => void
  focusBlockInReference: (blockId: string) => void
}

export const HighlightsView = forwardRef(function HighlightsView(
  { plugin, isMobile = false }: Props,
  ref: Ref<HighlightsViewRef>,
) {
  // 外部定位：原主视图内嵌列表定位，改为激活独立浏览视图并置 pending。
  // 导航壳头部已抽到 ShellHeader，这里只保留必要命令桥接。
  useImperativeHandle(ref, () => ({
    focusBlock: (blockId: string) => {
      ;(plugin as any).pendingBrowseFocus = blockId
      ;(plugin as any).activateBrowseView?.()
    },
    openFlomoMode: () => (plugin as any).activateFlomoView?.(),
    openReferenceMode: () => (plugin as any).activateReferenceManagerView?.(),
    focusBlockInReference: (blockId: string) => {
      ;(plugin as any).pendingReferenceFocus = { blockId, nonce: Date.now() }
      ;(plugin as any).activateReferenceManagerView?.()
    },
  }))

  return (
    <div className="hb-highlights-view hb-nav-shell">
      <ShellHeader plugin={plugin} />
      <TodayWorkbench plugin={plugin} />
    </div>
  )
})
