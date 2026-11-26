/**
 * 数据健康 · 详情 Modal（3.0 数据健康条 · 2026-11-16）
 *
 * 设置页顶部一行只读摘要，点「详情」到这里：列出数据文件 + 大小 + 动作按钮。
 * 必须是可操作的，不是只读图表 —— 82MB 明文缓存躺 3 周的教训。
 * 原生 Modal（与 SettingTab 里的 ConfirmModal 同风格），不引入 React 栈。
 */
import { App, Modal, Notice } from 'obsidian'
import { collectDataDirStats, DataDirStats, formatDataSize } from '../services/dataHealthService'
import { swallow } from '../utils/swallow'

interface ActionDef {
  label: string
  hint: string
  run: (p: any) => void | Promise<void>
}

/** 动作只调插件已经存在的方法，不在这里新造清理逻辑。 */
const ACTIONS: ActionDef[] = [
  { label: '重建缓存', hint: '重新扫描所有文件并重建块索引', run: (p) => p.rescanAllFiles?.() },
  { label: '数据维护', hint: '打开数据维护面板（恢复删除 / 清理孤儿数据）', run: (p) => p.showDataMaintenancePanel?.() },
  { label: '备份导出', hint: '导出当前数据快照', run: (p) => p.showExportModal?.() },
  { label: '查看错误日志', hint: '打开诊断 / 错误日志', run: (p) => p.showDiagnosticModal?.() },
]

export class DataHealthModal extends Modal {
  private stats: DataDirStats | null = null

  constructor(app: App, private plugin: any) {
    super(app)
  }

  onOpen(): void {
    this.titleEl.setText('数据健康 · 详情')
    this.render()
    void this.load()
  }

  private render(): void {
    const { contentEl } = this
    contentEl.empty()

    const head = contentEl.createDiv({ cls: 'hb-data-health-head' })
    head.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:10px'
    const title = head.createEl('span', {
      text: this.stats
        ? `占用 ${formatDataSize(this.stats.total)} · 检查于 ${new Date().toISOString().slice(0, 10)}`
        : '统计中…',
    })
    title.style.cssText = 'flex:1;color:var(--text-normal);font-weight:600'
    const refresh = head.createEl('button', { text: '刷新' })
    refresh.addEventListener('click', () => void this.load())

    const hint = contentEl.createEl('div', {
      text: '只统计插件数据目录（不读笔记正文）。动作按钮调用插件已有能力，不会自动改动数据。',
    })
    hint.style.cssText = 'color:var(--text-muted);font-size:11px;margin-bottom:8px'

    const list = contentEl.createDiv({ cls: 'hb-data-health-list' })
    if (this.stats) {
      if (this.stats.rows.length === 0) {
        list.createEl('div', { text: '未找到数据文件或目录统计失败。' })
      } else {
        for (const r of this.stats.rows) {
          const row = list.createDiv()
          row.style.cssText = 'display:flex;gap:10px;padding:4px 2px;border-bottom:1px solid var(--background-modifier-border);font-size:12px'
          const name = row.createEl('span', { text: r.name })
          name.style.cssText = 'flex:1;min-width:0;overflow-wrap:anywhere'
          const size = row.createEl('span', { text: formatDataSize(r.size) })
          size.style.cssText = 'color:var(--text-muted);font-variant-numeric:tabular-nums;white-space:nowrap'
        }
      }
    }

    const actions = contentEl.createDiv({ cls: 'hb-data-health-actions' })
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:14px'
    for (const a of ACTIONS) {
      const btn = actions.createEl('button', { text: a.label, attr: { title: a.hint } })
      btn.addEventListener('click', () => {
        void Promise.resolve()
          .then(() => a.run(this.plugin))
          .then(() => { new Notice(`已执行「${a.label}」`); this.close() })
          .catch((e: any) => new Notice(`${a.label}失败：${e?.message || e}`))
      })
    }
  }

  private async load(): Promise<void> {
    try {
      this.stats = await collectDataDirStats(this.app, this.plugin)
      this.render()
    } catch (e) {
      swallow('DataHealthModal:load', e)
      new Notice('数据占用统计失败')
    }
  }

  onClose(): void {
    this.contentEl.empty()
  }
}
