import React, { useState, useRef, useEffect } from 'react'
import * as ReactDOM from 'react-dom/client'
import { App, Modal, Notice } from 'obsidian'
import { ErrorBoundary } from './ErrorBoundary'
import { captureBlock, appendFlashNote } from '../components/field-manor/panelsShared'

export type QuickCaptureTarget = 'inbox' | 'memoria'

function QuickCaptureInner(props: {
  app: App
  target: QuickCaptureTarget
  memoriaFolder: string
  onClose: () => void
}) {
  const { app, target, memoriaFolder, onClose } = props
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    // 自动聚焦，打开即可输入（人体工学：随手记不绕路）
    const t = setTimeout(() => ref.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [])

  const submit = async () => {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      if (target === 'memoria') {
        await appendFlashNote(app, memoriaFolder, t)
        new Notice('闪念已记入「闪念」年文件')
      } else {
        await captureBlock(app, t)
        new Notice('已采集到 田野牧场/收件箱.md')
      }
      setText('')
      onClose()
    } catch (e: any) {
      new Notice('记录失败：' + (e?.message ?? String(e)))
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 提交；Shift+Enter 换行；输入法组合中(composition)不拦截
    if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as any).isComposing) {
      e.preventDefault()
      void submit()
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  const placeholder = target === 'memoria' ? '记一条闪念…（Enter 保存，Shift+Enter 换行，Esc 关闭）' : '随手记一条灵感 / 临时卡片…（Enter 保存，Shift+Enter 换行，Esc 关闭）'
  const title = target === 'memoria' ? '✍️ 快速记闪念' : '⚡ 快速采集'

  return (
    <div style={{ padding: '4px 2px' }}>
      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-normal)', marginBottom: '8px' }}>{title}</div>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        style={{ width: '100%', minHeight: '120px', resize: 'vertical', background: 'var(--background-primary)', color: 'var(--text-normal)', borderRadius: '8px', border: '1px solid var(--background-modifier-border)', padding: '10px', fontSize: '14px', lineHeight: 1.5 }}
      />
      <div style={{ marginTop: '8px', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <button className="mod-cta" onClick={onClose} disabled={busy}>取消</button>
        <button className="mod-cta" onClick={() => void submit()} disabled={busy || !text.trim()}>
          {busy ? '保存中…' : '保存'}
        </button>
      </div>
    </div>
  )
}

export class QuickCaptureModal extends Modal {
  // 不要声明 private app：Modal 基类已有 app，改成私有会 TS2415（子类不能收窄可见性）
  private target: QuickCaptureTarget
  private memoriaFolder: string
  private root: ReactDOM.Root | null = null

  constructor(app: App, target: QuickCaptureTarget, memoriaFolder: string) {
    super(app)
    this.target = target
    this.memoriaFolder = memoriaFolder
  }

  onOpen() {
    const { contentEl } = this
    contentEl.style.padding = '16px'
    // 原代码用 contentEl.appendChild(React.createElement(...))，React element 不是 DOM Node，
    // appendChild 必抛 TypeError → modal 打开但 contentEl 只剩 padding → "空的方块"。
    // 改用 React 18 createRoot 挂载。
    this.root = ReactDOM.createRoot(contentEl)
    this.root.render(
      React.createElement(ErrorBoundary, {
        children: React.createElement(QuickCaptureInner, {
          app: this.app,
          target: this.target,
          memoriaFolder: this.memoriaFolder,
          onClose: () => this.close(),
        }),
      })
    )
  }

  onClose() {
    this.root?.unmount()
    this.root = null
    const { contentEl } = this
    contentEl.empty()
  }
}
