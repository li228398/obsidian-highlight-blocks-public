import { useState } from 'react'
import { App, Modal } from 'obsidian'
import ReactDOM from 'react-dom/client'
import { ThemeConfig } from '../types'
import { ThemeCombobox } from './ThemeCombobox'
import { ErrorBoundary } from './ErrorBoundary'

interface PickerCallbacks {
  app: App
  currentTheme?: string
  themes: ThemeConfig[]
  onCreateTheme: (name: string, color: string, templateId?: number) => Promise<{ success: boolean; message: string }>
  onUpdateThemeColor: (name: string, color: string) => void
  onUpdateThemeTemplate: (name: string, templateId: number | null) => void
  /** 重新设置当前高亮块所属主题（重写 callout 类型行） */
  onApplyTheme: (themeName: string) => void
}

interface PickerCallbacksExt extends PickerCallbacks {
  onClose?: () => void
}

function PickerContent(props: PickerCallbacksExt) {
  const [theme, setTheme] = useState(props.currentTheme || '')

  return (
    <div style={{ padding: 20, maxWidth: 520 }}>
      <h2 style={{ marginTop: 0, fontSize: 16, fontWeight: 600, color: 'var(--text-normal)' }}>
        设置主题模板
      </h2>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -8, marginBottom: 16 }}>
        为当前高亮块选择主题，并设置该主题的卡片风格与颜色
      </p>

      <ThemeCombobox
        themes={props.themes}
        value={theme}
        onChange={(name: string) => {
          setTheme(name)
          props.onApplyTheme(name)
        }}
        onCreateTheme={props.onCreateTheme}
        onUpdateColor={props.onUpdateThemeColor}
        onUpdateTemplate={props.onUpdateThemeTemplate}
        allowCreate={false}
      />

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
        <button
          onClick={() => props.onClose?.()}
          style={{
            padding: '8px 20px',
            borderRadius: 8,
            border: 'none',
            background: 'var(--color-accent)',
            color: 'white',
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          完成
        </button>
      </div>
    </div>
  )
}

/**
 * 文档内高亮块「更多操作 → 设置主题模板」弹窗。
 * 复用 ThemeCombobox，支持：切换当前块所属主题（改写 callout 类型行）、
 * 设置主题颜色与样式模板（写入插件设置）。
 */
export class ThemeTemplatePickerModal extends Modal {
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private cb: PickerCallbacksExt

  constructor(app: App, cb: PickerCallbacksExt) {
    super(app)
    this.cb = cb
  }

  onOpen() {
    const { contentEl } = this
    contentEl.empty()
    this.root = ReactDOM.createRoot(contentEl)
    this.root.render(
      <ErrorBoundary fallback="主题模板面板加载出错">
        <PickerContent {...this.cb} onClose={() => this.close()} />
      </ErrorBoundary>
    )
  }

  onClose() {
    this.root?.unmount()
    this.contentEl.empty()
  }
}
