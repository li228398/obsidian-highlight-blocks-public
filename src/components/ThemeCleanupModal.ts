import { App, Modal, Notice } from 'obsidian'
import { getThemeNameIssue } from '../utils/helpers'
import { renameTheme } from '../services/ThemeController'
import { guardAsync } from '../utils/asyncGuard'

type Row = {
  /** 可疑主题名 */
  name: string
  /** 该主题下的高亮块数 */
  count: number
  /** 命中的问题说明 */
  issue: string
  /** 用户选择的目标主题；空串表示不处理 */
  target: string
}

/**
 * 可疑主题清理器。
 *
 * 背景：主题是用户手填的开放字符串，实际使用中会把文件名、目录路径直接当主题填进去
 * （例如把「1.8古代地圈说和世界观.md」设成主题）。这类值会让主题分组越用越碎——
 * 一个本该聚成一组的知识被拆成好几个"主题"，统计与筛选都失去意义。
 *
 * 为什么需要这个工具：`createTheme` / `renameTheme` 的入口校验只能拦住**新增**，
 * 历史遗留的脏数据已经散在全库 callout 里，必须靠一次性合并来清理。
 *
 * 迁移直接复用 `renameTheme`：它会把 settings.themes 的名字、全库 callout 类型标记、
 * 内联 `theme::` 字段、内存中的 blocks 一起改掉，不必另写一套重写逻辑。
 */
export function themeCleanupModal(app: App, plugin: any): void {
  new (class extends Modal {
    onOpen() {
      const { contentEl } = this
      contentEl.empty()

      // ── 扫描：settings.themes 与 blocks 里出现过的所有主题名 ──
      const counts = new Map<string, number>()
      for (const b of (plugin.blocks || []) as any[]) {
        const t = (b?.theme || '').trim()
        if (!t) continue
        counts.set(t, (counts.get(t) || 0) + 1)
      }
      for (const t of (plugin.settings?.themes || []) as any[]) {
        const name = (t?.name || '').trim()
        if (name && !counts.has(name)) counts.set(name, 0)
      }

      const rows: Row[] = []
      for (const [name, count] of counts) {
        const issue = getThemeNameIssue(name)
        if (issue) rows.push({ name, count, issue, target: '' })
      }
      rows.sort((a, b) => b.count - a.count)

      const titleEl = contentEl.createEl('div', { text: '🔍 清理可疑主题' })
      titleEl.style.cssText =
        'font-size:15px;font-weight:700;line-height:1.5;margin-bottom:6px;color:var(--text-normal)'

      if (rows.length === 0) {
        const ok = contentEl.createEl('div', { text: '✅ 没有发现可疑主题。所有主题名都是正常的分类名。' })
        ok.style.cssText =
          'font-size:13px;line-height:1.7;color:var(--text-muted);padding:12px 0;word-break:break-word'
        return
      }

      const hintEl = contentEl.createEl('div')
      hintEl.style.cssText =
        'font-size:12px;line-height:1.7;opacity:.8;margin-bottom:14px;color:var(--text-muted);word-break:break-word'
      hintEl.createEl('div', {
        text: `发现 ${rows.length} 个可疑主题：名称含文档扩展名、含路径分隔符，或明显过长。`,
      })
      const tip = hintEl.createEl('div', { text: '为每个可疑主题选一个要合并到的目标主题，然后点「执行合并」。' })
      tip.style.marginTop = '4px'
      const warn = hintEl.createEl('div', { text: '⚠ 合并会重写全库 callout 的主题标记，执行前建议先备份 vault。' })
      warn.style.color = 'var(--color-red)'

      // 目标候选 = 全部主题名 − 可疑主题名（不能合并到另一个可疑值上）
      const badNames = new Set(rows.map(r => r.name))
      const targets = [...counts.keys()].filter(n => !badNames.has(n)).sort((a, b) => a.localeCompare(b))

      const listWrap = contentEl.createDiv()
      listWrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:16px'

      for (const row of rows) {
        const item = listWrap.createDiv()
        item.style.cssText =
          'display:flex;align-items:center;gap:10px;flex-wrap:wrap;' +
          'padding:10px 12px;border-radius:8px;border:1px solid var(--background-modifier-border)'

        const info = item.createDiv()
        info.style.cssText = 'flex:1;min-width:180px'

        const nameEl = info.createDiv({ text: row.name })
        nameEl.style.cssText =
          'font-size:13px;font-weight:600;color:var(--text-normal);word-break:break-all'

        const metaEl = info.createDiv({ text: row.count + ' 块 · ' + row.issue })
        metaEl.style.cssText = 'font-size:11px;line-height:1.6;color:var(--text-muted);margin-top:2px'

        if (targets.length === 0) {
          const noT = item.createDiv({ text: '无正常主题可合并' })
          noT.style.cssText = 'font-size:11px;color:var(--color-red)'
          continue
        }

        const sel = item.createEl('select')
        // font-size 16px：避免 iOS 聚焦时整页缩放
        sel.style.cssText =
          'flex:0 0 auto;max-width:100%;padding:8px 10px;border-radius:6px;font-size:16px;min-height:40px;' +
          'border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal)'
        sel.createEl('option', { value: '', text: '不处理' })
        for (const t of targets) sel.createEl('option', { value: t, text: t })
        sel.addEventListener('change', () => { row.target = sel.value })
      }

      const bar = contentEl.createDiv()
      bar.style.cssText = 'display:flex;justify-content:flex-end;gap:8px'

      const cancelBtn = bar.createEl('button', { text: '关闭' })
      cancelBtn.style.cssText =
        'padding:8px 16px;border-radius:6px;cursor:pointer;font-size:14px;' +
        'border:1px solid var(--background-modifier-border);background:transparent;color:var(--text-muted)'
      cancelBtn.addEventListener('click', () => this.close())

      const okBtn = bar.createEl('button', { text: '执行合并' })
      okBtn.style.cssText =
        'padding:8px 16px;border-radius:6px;cursor:pointer;font-size:14px;font-weight:600;' +
        'border:none;background:var(--interactive-accent);color:var(--text-on-accent)'
      // 异步点击回调必须收口：裸 async 监听器 reject 会变成全局「未处理的 Promise 拒绝」
      okBtn.addEventListener('click', guardAsync('主题清理·执行合并', async () => {
        const plan = rows.filter(r => r.target)
        if (plan.length === 0) { new Notice('没有选择任何要合并的主题'); return }
        okBtn.setText('合并中…')
        ;(okBtn as any).setDisabled(true)
        try {
          let done = 0
          const failed: string[] = []
          for (const r of plan) {
            const res = await renameTheme(plugin, r.name, r.target)
            if (res.success) done++
            else failed.push(r.name + ' → ' + r.target + '：' + res.message)
          }
          if (failed.length === 0) {
            new Notice('已合并 ' + done + ' 个主题')
            this.close()
            return
          }
          new Notice('成功 ' + done + ' 个，失败 ' + failed.length + ' 个：' + failed[0], 8000)
        } finally {
          // 抛错也要还原按钮，否则弹窗会永远卡在「合并中…」
          okBtn.setText('执行合并')
          ;(okBtn as any).setDisabled(false)
        }
      }, '合并失败'))
    }
  })(app)
}
