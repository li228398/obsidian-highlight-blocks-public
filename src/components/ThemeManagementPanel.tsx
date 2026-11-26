import { useState, useMemo, useCallback } from 'react'
import { Notice } from 'obsidian'
import { HighlightBlock, ThemeConfig, CardStyleSettings } from '../types'
import { ThemeDetailPanel } from './ThemeManagementPanel/components/ThemeDetailPanel'
import { ThemeListPanel } from './ThemeManagementPanel/components/ThemeListPanel'
import { SkinPickerSection } from './ThemeManagementPanel/components/SkinPickerSection'
import { type SkinFamily, DEFAULT_SKIN_ID } from '../core/cardSkins'

interface Props {
  blocks: HighlightBlock[]
  tagColors: Record<string, string>
  themes: ThemeConfig[]
  isMobile?: boolean
  cardStyle: CardStyleSettings | null
  onUpdateGlobalSkin: (scope: 'view' | 'doc', skinId: number | null) => void
  onCreateTheme: (themeName: string, color: string, docSkinId?: number) => Promise<{ success: boolean; message: string }>
  onUpdateThemeColor: (themeName: string, color: string) => void
  onUpdateThemeSkin: (themeName: string, scope: 'view' | 'doc', skinId: number | null) => void
  onRenameTheme: (oldName: string, newName: string) => Promise<{ success: boolean; message: string }>
  onDeleteTheme: (themeName: string) => void
  onImportThemes?: (themes: ThemeConfig[]) => Promise<void>
  onClose: () => void
}

export function ThemeManagementPanel({ 
  blocks, 
  themes,
  cardStyle,
  onUpdateGlobalSkin,
  isMobile = false, 
  onCreateTheme,
  onUpdateThemeColor, 
  onUpdateThemeSkin,
  onRenameTheme, 
  onDeleteTheme,
  onImportThemes,
  onClose 
}: Props) {
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newThemeName, setNewThemeName] = useState('')
  const [newThemeColor, setNewThemeColor] = useState('#6366f1')
  // 新建主题：文档内默认「新拟态」(25)，视图内默认跟随全局（null，多为默认原生）
  const [newThemeDocSkin, setNewThemeDocSkin] = useState<number | null>(25)
  const [newThemeViewSkin, setNewThemeViewSkin] = useState<number | null>(null)
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null)
  const [createStep, setCreateStep] = useState(1) // 1: 名称, 2: 颜色, 3: 模板
  const [createError, setCreateError] = useState('')

  const themeStats = useMemo(() => {
    const stats: Record<string, { count: number; blocks: string[] }> = {}
    blocks.forEach(block => {
      const theme = block.theme || '未分类'
      if (!stats[theme]) {
        stats[theme] = { count: 0, blocks: [] }
      }
      stats[theme].count++
      if (!stats[theme].blocks.includes(block.fileName)) {
        stats[theme].blocks.push(block.fileName)
      }
    })
    return stats
  }, [blocks])

  const handleCreate = async () => {
    if (newThemeName.trim()) {
      // 新建主题：文档内 skin 作为 docSkinId，视图内默认跟随全局（createTheme 仅接收 docSkinId）
      let result: { success: boolean; message: string }
      try {
        result = await onCreateTheme(newThemeName.trim(), newThemeColor, newThemeDocSkin || undefined)
      } catch (e) {
        // 不 catch 的话 reject 会中断后续状态重置：表单停在原地且无任何提示，看起来就是「卡住」
        new Notice('创建主题失败：' + String((e as Error)?.message || e))
        return
      }
      if (result?.success) {
        setNewThemeName('')
        setNewThemeColor('#6366f1')
        setNewThemeDocSkin(25)
        setNewThemeViewSkin(null)
        setShowCreateForm(false)
        setCreateStep(1)
        // 若视图内也指定了非默认 skin，创建后再补设（createTheme 仅传 docSkinId）
        if (newThemeViewSkin != null) {
          onUpdateThemeSkin(newThemeName.trim(), 'view', newThemeViewSkin)
        }
      } else {
        // 用 Notice 而非 alert：alert 在 Obsidian 里容易被忽略/静默，
        // 用户只看到表单不动，误以为「创建主题卡住了」
        new Notice(result.message || '创建主题失败')
      }
    }
  }

  const handleDelete = (theme: string) => {
    if (theme === '未分类') {
      alert('不能删除"未分类"主题')
      return
    }
    if (confirm(`确定要删除主题 "${theme}" 吗？所有使用此主题的高亮块将变为"未分类"。`)) {
      onDeleteTheme(theme)
    }
  }

  const handleSelectTheme = useCallback((theme: string) => {
    setSelectedTheme(theme)
  }, [])

  const [globalSkinCategory, setGlobalSkinCategory] = useState<SkinFamily | null>(null)

  // 详情视图 / 列表视图 拆为独立面板组件。
  // 只有主题真实存在于 themes 时才进详情：否则选中幽灵主题会渲染空白页，
  // 表现为「点了没反应、卡在详情页出不来」。
  if (selectedTheme && themes.some((t) => t.name === selectedTheme)) {
    return (
      <ThemeDetailPanel
        selectedTheme={selectedTheme}
        themes={themes}
        themeStats={themeStats}
        blocks={blocks}
        isMobile={isMobile}
        onUpdateThemeColor={onUpdateThemeColor}
        onUpdateThemeSkin={onUpdateThemeSkin}
        onRenameTheme={onRenameTheme}
        onDeleteTheme={onDeleteTheme}
        onClose={() => setSelectedTheme('')}
        onBack={() => setSelectedTheme('')}
      />
    )
  }

  const globalStyle = cardStyle ?? { viewSkinId: null, docSkinId: null }

  return (
    <div>
      {/* 全局默认卡片风格：所有未单独指定风格的主题，视图内/文档内均跟随此默认 */}
      <div style={{
        marginBottom: '20px', padding: '16px', borderRadius: '12px',
        backgroundColor: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)'
      }}>
        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '2px' }}>
          全局默认卡片风格
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '14px' }}>
          作用域作用：当某个主题未单独指定风格时，视图内 / 文档内高亮块均应用这里的默认。可一键恢复原生样式。
        </div>
        <SkinPickerSection
          label="视图内（默认）"
          hint="高亮块视图 / 侧栏 / 弹窗中的卡片外观"
          value={globalStyle.viewSkinId}
          setValue={(id) => onUpdateGlobalSkin('view', id)}
          isMobile={isMobile}
          category={globalSkinCategory}
          setCategory={setGlobalSkinCategory}
          showFollowGlobal={false}
        />
        <div style={{ height: 14 }} />
        <SkinPickerSection
          label="文档内（默认）"
          hint="笔记正文中 callout 卡片的外观"
          value={globalStyle.docSkinId}
          setValue={(id) => onUpdateGlobalSkin('doc', id)}
          isMobile={isMobile}
          category={globalSkinCategory}
          setCategory={setGlobalSkinCategory}
          showFollowGlobal={false}
        />
        <div style={{ marginTop: 12 }}>
          <button
            onClick={() => { onUpdateGlobalSkin('view', DEFAULT_SKIN_ID); onUpdateGlobalSkin('doc', DEFAULT_SKIN_ID) }}
            style={{
              padding: '6px 12px', borderRadius: '4px', backgroundColor: 'var(--background-modifier-hover)',
              border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '12px'
            }}
          >
            恢复默认（原生样式）
          </button>
        </div>
      </div>

      <ThemeListPanel
        themes={themes}
        themeStats={themeStats}
        blocks={blocks}
        isMobile={isMobile}
        createStep={createStep}
        setCreateStep={setCreateStep}
        showCreateForm={showCreateForm}
        setShowCreateForm={setShowCreateForm}
        newThemeName={newThemeName}
        setNewThemeName={setNewThemeName}
        newThemeColor={newThemeColor}
        setNewThemeColor={setNewThemeColor}
        newThemeDocSkin={newThemeDocSkin}
        setNewThemeDocSkin={setNewThemeDocSkin}
        newThemeViewSkin={newThemeViewSkin}
        setNewThemeViewSkin={setNewThemeViewSkin}
        createError={createError}
        setCreateError={setCreateError}
        onSelectTheme={(name) => {
          if (name === '') {
            onClose()
          } else {
            setSelectedTheme(name)
          }
        }}
        onCreate={handleCreate}
        onDelete={handleDelete}
        onRefreshStats={() => {}}
      />
    </div>
  )
}
