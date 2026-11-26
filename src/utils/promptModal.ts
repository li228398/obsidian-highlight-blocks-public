import { App, Modal } from 'obsidian'

export type PromptOptions = {
  /** 弹窗标题 */
  title: string
  /** 标题下的一行说明（写清楚会发生什么，如将建于哪个目录） */
  hint?: string
  placeholder?: string
  /** 预填值（默认全选，便于直接覆盖输入） */
  value?: string
  okLabel?: string
  cancelLabel?: string
  /** 输入框为空时是否直接禁用确认（默认 false：空值仅聚焦不提交） */
  requireValue?: boolean
}

/**
 * 统一的文本输入弹窗 —— 必须用它替代 `window.prompt`。
 *
 * Obsidian 基于 Electron，`window.prompt` 被原生禁用：调用会直接返回 `null`，
 * 控制台只留 "prompt() is and will not be supported."，用户侧表现是
 * 「点了按钮什么都没发生」。本函数用 Obsidian Modal 提供等价能力，
 * 并保证 Esc / 取消（resolve null）与 Enter 提交（resolve 文本）。
 */
export function promptTextModal(app: App, opts: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (v: string | null) => {
      if (!settled) { settled = true; resolve(v) }
    }
    const modal = new (class extends Modal {
      onOpen() {
        const { contentEl } = this
        contentEl.empty()

        const titleEl = contentEl.createEl('div', { text: opts.title })
        titleEl.style.cssText =
          'font-size:15px;font-weight:700;line-height:1.5;margin-bottom:6px;color:var(--text-normal);word-break:break-word'

        if (opts.hint) {
          const hintEl = contentEl.createEl('div', { text: opts.hint })
          hintEl.style.cssText =
            'font-size:12px;line-height:1.6;opacity:.75;margin-bottom:12px;color:var(--text-muted);word-break:break-word'
        }

        const input = contentEl.createEl('input', { type: 'text' })
        input.value = opts.value ?? ''
        input.placeholder = opts.placeholder ?? ''
        // font-size 16px：避免 iOS 聚焦时整页缩放
        input.style.cssText =
          'width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;' +
          'border:1px solid var(--background-modifier-border);background:var(--background-primary);' +
          'color:var(--text-normal);font-size:16px;min-height:42px'

        const bar = contentEl.createDiv()
        bar.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap'

        const cancelBtn = bar.createEl('button', { text: opts.cancelLabel || '取消' })
        cancelBtn.style.cssText = 'min-height:40px;padding:6px 16px'
        const okBtn = bar.createEl('button', { text: opts.okLabel || '确定', cls: 'mod-cta' })
        okBtn.style.cssText = 'min-height:40px;padding:6px 16px'
        if (opts.requireValue) {
          const sync = () => { okBtn.disabled = !input.value.trim() }
          input.addEventListener('input', sync)
          sync()
        }

        const submit = () => {
          const v = input.value.trim()
          if (!v) { input.focus(); return }
          finish(v)
          this.close()
        }
        okBtn.onclick = submit
        cancelBtn.onclick = () => { finish(null); this.close() }
        input.onkeydown = (e: KeyboardEvent) => {
          // 输入法组合中不拦截，避免中文上屏即提交
          if (e.key === 'Enter' && !(e as any).isComposing) { e.preventDefault(); submit() }
        }

        window.setTimeout(() => { input.focus(); input.select() }, 30)
      }
      onClose() {
        this.contentEl.empty()
        finish(null)
      }
    })(app)
    modal.open()
  })
}
