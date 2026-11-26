/**
 * 设置页模块 - 从 main.tsx 拆分
 * 包含：HighlightBlocksSettingTab
 */

import { 
  App, 
  Modal,
  DropdownComponent, 
  MarkdownView, 
  Notice, 
  PluginSettingTab, 
  Setting,
  SliderComponent,
  normalizePath
} from 'obsidian'
import { PluginSettings, ViewMode, MetricThresholdOverride, SortBy } from '../types'
import { saveSettings, DEFAULT_SETTINGS } from '../core/storage'
import { parseTagRootsInput, configureTagNamespaces } from '../core/tagNamespace'
import { COMMAND_CATALOG } from '../registerCommands'
import { deleteTheme, renameTheme } from '../services/ThemeController'
import { getThemeNameIssue } from '../utils/helpers'
import { themeCleanupModal } from '../components/ThemeCleanupModal'
import { quickSelfCheck, summarizeSelfCheck } from '../services/selfCheck'
import { METRIC_REGISTRY, getMetricLevels, setMetricOverrides, MetricDef, NO_UPPER_BOUND } from '../core/metricThresholds.ts'
import { optimizeFsrsWeights } from '../components/MemoryEcoView/fsrsOptimizer'
import { GLACIER_SINK_DEFAULT, GLACIER_SINK_RANGE, GLACIER_SINK_PRESETS, GlacierSinkPresetKey, resolveGlacierSinkDays, matchGlacierSinkPreset } from '../components/MemoryEcoView/constants'
import { getReviewLog } from '../core/memory/analyticsStorage'
import { setFsrsConfig } from '../core/memory/fsrsConfig'
import { publishSnapshot } from '../cache/snapshotPublisher'
import { SNAPSHOT_DIR, SNAPSHOT_FILE, SNAPSHOT_META } from '../cache/snapshotContract'
import { swallow } from '../utils/swallow'
import { DataHealthModal } from '../components/DataHealthModal'
import { collectDataDirStats, formatDataSize } from '../services/dataHealthService'
import { FIELD_MANOR_VIEW_TYPE } from '../views'

/** 密度这类纯 CSS 设置改了要立刻见效：田野视图开着就重渲染一次，不必让用户关掉重开 */
function refreshFieldManorViews(app: App) {
  for (const leaf of app.workspace.getLeavesOfType(FIELD_MANOR_VIEW_TYPE)) {
    const view = leaf.view as unknown as { refresh?: () => void }
    if (typeof view.refresh === 'function') view.refresh()
  }
}

/**
 * 通用二次确认弹窗。
 * 原先从 'obsidian' import 了一个并不存在的 `ConfirmModal` —— esbuild 不做类型检查，
 * 构建能过，但用户点「恢复默认」时 `new undefined(...)` 直接抛 ReferenceError，功能完全不可用。
 * 这里用官方 Modal 自己实现，接口形状保持调用处不变。
 */
class ConfirmModal extends Modal {
  constructor(app: App, private opts: {
    title: string
    description?: string
    confirmText?: string
    cancelText?: string
    onConfirm: () => void | Promise<void>
  }) {
    super(app)
  }

  onOpen(): void {
    const { contentEl } = this
    this.titleEl.setText(this.opts.title)
    contentEl.empty()
    if (this.opts.description) contentEl.createEl('p', { text: this.opts.description })
    const bar = contentEl.createDiv({ cls: 'modal-button-container' })
    const cancel = bar.createEl('button', { text: this.opts.cancelText || '取消' })
    cancel.addEventListener('click', () => this.close())
    const ok = bar.createEl('button', { text: this.opts.confirmText || '确定', cls: 'mod-warning' })
    ok.addEventListener('click', async () => {
      this.close()
      await this.opts.onConfirm()
    })
  }

  onClose(): void { this.contentEl.empty() }
}

// 插件接口定义
export interface IHighlightBlocksPluginForSettings {
  settings: PluginSettings
  blocks: Array<{ filePath: string; theme?: string }>
  app: App
  toggleSidebar(): Promise<void>
  showThemeManagementPanel(): void
  showDataMaintenancePanel(): void
  switchCurrentFileTheme(oldTheme: string, newTheme: string): Promise<{ success: boolean; message: string }>
  getBlockLibraryTags(): Set<string>
  getBlockLibraryTagCounts(): Array<[string, number]>
  errorLog: Array<{ t: number; level: string; context: string; message: string }>
  showDiagnosticModal(): void
  /** 全面自检弹窗（设置页「运行全面自检」按钮） */
  showSelfCheckModal(): void
  /** 新建主题（设置页主题管理区） */
  createTheme(name: string, color: string, viewSkinId?: number | null, docSkinId?: number | null): Promise<{ success: boolean; message: string }>
  /** 应用卡片风格（Card Skin）：注入 CSS + 更新 body 作用域 class */
  applyCardSkins(): void
  /** 同步「时光档案保留天数」到 dwell / memory 服务（设置页改动后调用） */
  applyArchiveSettings?(): void
}

interface SettingsTabDef {
  id: string
  icon: string
  label: string
  desc: string
}

/** 设置项索引条目：用于跨页搜索 */
interface SettingEntry {
  tabId: string
  tabLabel: string
  heading: string
  name: string
  desc: string
}

function ellipsis(text: string, max: number): string {
  const t = (text || '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max) + '…' : t
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 把命中的关键词包进 <mark class="hb-set-hit">，其余转义，避免 XSS / 破坏布局 */
function highlightHTML(text: string, kw: string): string {
  const q = (kw || '').trim()
  if (!q) return escapeHtml(text)
  const lower = text.toLowerCase()
  const k = q.toLowerCase()
  let out = ''
  let i = 0
  while (i < text.length) {
    const idx = lower.indexOf(k, i)
    if (idx < 0) {
      out += escapeHtml(text.slice(i))
      break
    }
    out += escapeHtml(text.slice(i, idx))
    out += `<mark class="hb-set-hit">${escapeHtml(text.slice(idx, idx + q.length))}</mark>`
    i = idx + q.length
  }
  return out
}

/** 设置页分类：按「用户要干什么」分组，避免一页千行 */
const SETTINGS_TABS: SettingsTabDef[] = [
  { id: 'general', icon: '🏠', label: '常规与性能', desc: '显示偏好、扫描缓存与数据维护入口。' },
  { id: 'field', icon: '🌾', label: '筛选与去向', desc: '大河田野布局、闪念笔记、复筛自动进闸规则与归属方向。' },
  { id: 'search', icon: '🔦', label: '检索与复习', desc: '灯塔搜索权重、FSRS 复习算法与每日回顾。' },
  { id: 'look', icon: '🎨', label: '标签与主题', desc: '标签来源、归属方向与主题色管理。' },
  { id: 'data', icon: '📊', label: '数据与备份', desc: '指标分级阈值与森林年轮档案的导出恢复。' },
  { id: 'diagnose', icon: '🩺', label: '诊断与命令', desc: '健康检查、自检修复与命令面板可见性。' },
]

/**
 * 高亮块插件设置页
 */
export class HighlightBlocksSettingTab extends PluginSettingTab {
  plugin: IHighlightBlocksPluginForSettings
  /** 当前分类页（切换后重绘，刷新时保持所在页） */
  private activeTab = 'general'
  private contentEl: HTMLElement | null = null
  private searchInputEl: HTMLInputElement | null = null
  private searchQuery = ''
  /** 设置项索引（进入搜索时惰性构建，退出搜索清空） */
  private settingIndex: SettingEntry[] = []
  /** 跳转后要高亮的设置项名称 */
  private pendingFocus: string | null = null
  /** 「⚙️ 高级」分组是否展开（跨重渲染保留：改滑块后会 this.display() 重绘） */
  private memoryAdvancedOpen = false
  private memoryAdvancedArrowEl: HTMLElement | null = null

  /** 展开 / 收起「⚙️ 高级」分组（只切 class，不重绘，滑块手感不受影响） */
  private setMemoryAdvanced(open: boolean): void {
    this.memoryAdvancedOpen = open
    this.contentEl?.toggleClass('hb-settings-advanced-open', open)
    if (this.memoryAdvancedArrowEl) this.memoryAdvancedArrowEl.setText(open ? '▾' : '▸')
  }

  constructor(app: App, plugin: IHighlightBlocksPluginForSettings) {
    // PluginSettingTab 的形参类型是 Plugin；这里传的是结构化子集接口，运行时就是插件实例
    super(app, plugin as any)
    this.plugin = plugin
  }
  
  private renderCurrentFileThemeStats(container: HTMLElement): void {
    container.innerHTML = ''
    
    const activeView = this.plugin.app.workspace.getActiveViewOfType(MarkdownView)
    
    if (!activeView || !activeView.file) {
      container.createEl('p', { 
        text: '请先打开一个 Markdown 文件',
        attr: { style: 'margin: 0; color: var(--text-muted);' }
      })
      return
    }
    
    const filePath = activeView.file.path
    const fileName = activeView.file.name
    
    const blocksInFile = this.plugin.blocks.filter(b => b.filePath === filePath)
    
    container.createEl('p', { 
      text: `当前文件: ${fileName}`,
      attr: { style: 'margin: 0 0 8px 0; font-weight: 600;' }
    })
    
    if (blocksInFile.length === 0) {
      container.createEl('p', { 
        text: '当前文件中没有高亮块',
        attr: { style: 'margin: 0; color: var(--text-muted);' }
      })
      return
    }
    
    const themeCounts = new Map<string, number>()
    blocksInFile.forEach(block => {
      const theme = block.theme || '未分类'
      themeCounts.set(theme, (themeCounts.get(theme) || 0) + 1)
    })
    
    const statsEl = container.createEl('div')
    statsEl.style.display = 'flex'
    statsEl.style.flexWrap = 'wrap'
    statsEl.style.gap = '8px'
    
    themeCounts.forEach((count, themeName) => {
      const themeConfig = this.plugin.settings.themes.find(t => t.name === themeName)
      const color = themeConfig?.color || '#6b7280'
      
      const badge = statsEl.createEl('span')
      badge.style.display = 'inline-flex'
      badge.style.alignItems = 'center'
      badge.style.gap = '6px'
      badge.style.padding = '4px 10px'
      badge.style.borderRadius = '12px'
      badge.style.backgroundColor = color + '20'
      badge.style.color = color
      badge.style.fontSize = '13px'
      badge.style.border = `1px solid ${color}40`
      
      const colorDot = badge.createEl('span')
      colorDot.style.width = '8px'
      colorDot.style.height = '8px'
      colorDot.style.borderRadius = '50%'
      colorDot.style.backgroundColor = color
      
      const textNode = document.createTextNode(themeName)
      badge.appendChild(textNode)
      badge.createEl('span', { 
        text: count.toString(),
        attr: { style: 'font-weight: 600; margin-left: 2px;' }
      })
    })
  }
  
  /**
   * 三句话上手（2026-11-21 · 三插件统一格式）：① 它帮你做什么 ② 第一步点哪 ③ 三个词什么意思。
   * 刻意不做分步教程——教程用一次就烦；这里只放「读完就能动手」的三行。
   */
  private renderGettingStarted(containerEl: HTMLElement): void {
    const box = containerEl.createDiv({ cls: 'hb-gs' })
    box.createEl('div', { cls: 'hb-gs-title', text: '🚀 三句话上手' })
    const rows: Array<[string, string]> = [
      ['① 它帮你做什么', '把笔记里的重要片段圈成「高亮块」，按主题归拢、按记忆曲线复习，最后攒成能用的产出。'],
      ['② 第一步点哪', '选中一段文字 → 命令面板搜「创建高亮块」；手上还没内容，就先打开左侧的高亮块列表。'],
      ['③ 三个词什么意思', '良田 = 已沉淀、准备被引用的块；复筛 = 决定这块要不要用；畦 = 同一主题的一组块。'],
    ]
    for (const [k, v] of rows) {
      const row = box.createDiv({ cls: 'hb-gs-row' })
      row.createEl('span', { cls: 'hb-gs-k', text: k })
      row.createEl('span', { cls: 'hb-gs-v', text: v })
    }
  }

  display(): void {
    const { containerEl } = this
    containerEl.empty()
    containerEl.addClass('hb-settings-root')

    containerEl.createEl('h2', { text: 'Highlight Blocks 设置' })

    // 三句话上手（2026-11-21 · 三插件统一）：位置固定在设置页最顶部，任何分类都能看到。
    // 目的不是教程，只回答「它干什么 / 第一步点哪 / 这三个词什么意思」。
    this.renderGettingStarted(containerEl)

    // 数据健康条（跨插件约定 · 2026-11-16）：顶部一行只读摘要 + 「详情」Modal。
    // 不新增设置分区、不加设置项；统计只覆盖插件数据目录，不读笔记正文。
    {
      const healthLine = new Setting(containerEl)
        .setName('📊 数据占用：检查中…')
        .setDesc('统计插件数据目录。点「详情」查看每个文件并执行重建 / 清理 / 备份。')
        .addButton(btn => btn.setButtonText('详情').onClick(() => {
          try { new DataHealthModal(this.app, this.plugin).open() }
          catch (e) { new Notice('打开失败：' + (e as Error).message) }
        }))
      void collectDataDirStats(this.app, this.plugin).then(({ rows, total }) => {
        healthLine.setName(`📊 数据占用 ${formatDataSize(total)} · 检查于 ${new Date().toISOString().slice(0, 10)}`)
        healthLine.setDesc(`共 ${rows.length} 个数据文件 / 目录。点「详情」查看明细与可执行动作。`)
      }).catch((e: any) => {
        healthLine.setName('📊 数据占用：统计失败')
        swallow('SettingTab:dataHealth', e)
      })
    }

    // 全局「恢复默认设置」：一键回到出厂配置（高亮块内容不受影响），二次确认防误触
    new Setting(containerEl)
      .setName('恢复默认设置')
      .setDesc('把所有设置项恢复为出厂默认。做什么：清空你改过的所有选项，回到初始状态。何时用：配置乱了、想从头开始时。注意：你的高亮块内容不会被删除，但主题色等偏好会一并重置。')
      .addButton(btn => btn
        .setButtonText('恢复默认')
        .setWarning()
        .onClick(() => {
          new ConfirmModal(this.app, {
            title: '恢复默认设置',
            description: '将把所有设置项重置为出厂默认，此操作不可撤销。你的高亮块内容不受影响。',
            confirmText: '恢复默认',
            cancelText: '取消',
            onConfirm: async () => {
              this.plugin.settings = structuredClone(DEFAULT_SETTINGS)
              await saveSettings(this.plugin as any, this.plugin.settings)
              new Notice('已恢复默认设置')
              this.display()
            }
          }).open()
        }))

    // 分类导航 + 设置项搜索（只建一次，避免输入时失焦）
    this.renderTabNav(containerEl)

    this.contentEl = containerEl.createDiv({ cls: 'hb-settings-content' })
    this.renderContent()
  }

  /** 顶部栏：分类标签 + 跨页搜索框 */
  private renderTabNav(containerEl: HTMLElement): void {
    const bar = containerEl.createDiv({ cls: 'hb-settings-bar' })

    const nav = bar.createDiv({ cls: 'hb-settings-nav' })
    for (const tab of SETTINGS_TABS) {
      const btn = nav.createEl('button', {
        cls: `hb-settings-tab${tab.id === this.activeTab ? ' is-active' : ''}`,
        text: `${tab.icon} ${tab.label}`
      })
      btn.type = 'button'
      btn.setAttribute('aria-label', tab.label)
      btn.onClickEvent(() => {
        this.activeTab = tab.id
        this.clearSearch()
        const scroller = this.findScrollParent(nav)
        if (scroller) scroller.scrollTop = 0
        this.renderContent()
      })
    }

    const searchWrap = bar.createDiv({ cls: 'hb-settings-search' })
    const input = searchWrap.createEl('input', {
      type: 'search',
      attr: { placeholder: '搜索设置项（跨分类）…', spellcheck: 'false' }
    })
    input.value = this.searchQuery
    this.searchInputEl = input
    input.addEventListener('input', () => {
      this.searchQuery = input.value
      this.renderContent()
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = ''
        this.searchQuery = ''
        this.renderContent()
      }
    })

    const clearBtn = searchWrap.createEl('button', { cls: 'hb-settings-search-clear', text: '✕' })
    clearBtn.type = 'button'
    clearBtn.setAttribute('aria-label', '清除搜索')
    clearBtn.onClickEvent(() => {
      input.value = ''
      this.searchQuery = ''
      input.focus()
      this.renderContent()
    })
  }

  /** 渲染内容区（搜索结果 / 当前分类页），导航栏保持不动 */
  private renderContent(): void {
    const content = this.contentEl
    if (!content) return
    content.empty()

    const q = this.searchQuery.trim()
    if (q) {
      this.renderSearchResults(content, q)
      return
    }

    // 退出搜索时丢弃索引缓存，下次搜索重建，保证与最新设置一致
    this.settingIndex = []

    const page = SETTINGS_TABS.find(t => t.id === this.activeTab) || SETTINGS_TABS[0]
    content.createEl('p', { text: page.desc, cls: 'hb-settings-page-desc' })
    this.renderTabPage(content, page.id)

    if (this.pendingFocus) {
      const name = this.pendingFocus
      this.pendingFocus = null
      window.setTimeout(() => this.focusSetting(name), 30)
    }
  }

  private renderTabPage(content: HTMLElement, tabId: string): void {
    switch (tabId) {
      case 'field': this.renderField(content); break
      case 'search': this.renderSearch(content); break
      case 'look': this.renderLook(content); break
      case 'data': this.renderData(content); break
      case 'diagnose': this.renderDiagnose(content); break
      default: this.renderGeneral(content)
    }
  }

  private clearSearch(): void {
    this.searchQuery = ''
    if (this.searchInputEl) this.searchInputEl.value = ''
  }

  /** 惰性构建设置项索引：把各分类页渲染到离屏容器，抽取 setting-item 的名称/说明 */
  private ensureSettingIndex(): void {
    if (this.settingIndex.length > 0) return
    const host = document.createElement('div')
    const entries: SettingEntry[] = []
    for (const tab of SETTINGS_TABS) {
      const page = host.createDiv()
      this.renderTabPage(page, tab.id)
      let heading = tab.label
      Array.from(page.children).forEach((child) => {
        const el = child as HTMLElement
        const tag = el.tagName
        if (tag === 'H2' || tag === 'H3') {
          heading = (el.textContent || '').trim() || heading
          return
        }
        if (!el.classList || !el.classList.contains('setting-item')) return
        const name = el.querySelector('.setting-item-name')?.textContent?.trim() || ''
        const desc = el.querySelector('.setting-item-description')?.textContent?.trim() || ''
        if (name) entries.push({ tabId: tab.id, tabLabel: `${tab.icon} ${tab.label}`, heading, name, desc })
      })
    }
    this.settingIndex = entries
  }

  /** 跨页搜索结果列表 */
  private renderSearchResults(content: HTMLElement, keyword: string): void {
    this.ensureSettingIndex()
    const kw = keyword.toLowerCase()
    const hits = this.settingIndex.filter(e =>
      e.name.toLowerCase().includes(kw) ||
      e.desc.toLowerCase().includes(kw) ||
      e.heading.toLowerCase().includes(kw)
    )

    if (hits.length === 0) {
      content.createEl('div', {
        cls: 'hb-settings-empty',
        text: `没有匹配「${keyword}」的设置项，换个更短的词试试。`
      })
      return
    }

    content.createEl('p', {
      cls: 'hb-settings-page-desc',
      text: `「${keyword}」匹配到 ${hits.length} 项，点击直接跳到该设置所在分类。`
    })

    const list = content.createDiv({ cls: 'hb-settings-hits' })
    hits.slice(0, 80).forEach(h => {
      const item = list.createEl('button', { cls: 'hb-settings-hit' })
      item.type = 'button'
      const crumb = item.createEl('span', { cls: 'hb-settings-hit-crumb' })
      crumb.innerHTML = highlightHTML(`${h.tabLabel} › ${h.heading}`, keyword)
      const nameEl = item.createEl('div', { cls: 'hb-settings-hit-name' })
      nameEl.innerHTML = highlightHTML(h.name, keyword)
      if (h.desc) {
        const dEl = item.createEl('div', { cls: 'hb-settings-hit-desc' })
        dEl.innerHTML = highlightHTML(ellipsis(h.desc, 96), keyword)
      }
      item.onClickEvent(() => {
        this.clearSearch()
        this.activeTab = h.tabId
        this.pendingFocus = h.name
        const scroller = this.findScrollParent(content)
        if (scroller) scroller.scrollTop = 0
        this.renderContent()
      })
    })
  }

  /** 定位到指定设置项并短暂高亮 */
  private focusSetting(name: string): void {
    const content = this.contentEl
    if (!content) return
    const items = Array.from(content.querySelectorAll('.setting-item')) as HTMLElement[]
    const hit = items.find(el => (el.querySelector('.setting-item-name')?.textContent || '').trim() === name)
      || items.find(el => (el.querySelector('.setting-item-name')?.textContent || '').trim().includes(name))
    if (!hit) return
    // 命中项在收起的「⚙️ 高级」里 —— 先展开再滚，否则 scrollIntoView 滚到的是隐藏元素
    if (hit.hasClass('hb-settings-advanced-item') && !this.memoryAdvancedOpen) this.setMemoryAdvanced(true)
    hit.scrollIntoView({ block: 'center' })
    hit.addClass('hb-settings-item-hit')
    window.setTimeout(() => hit.removeClass('hb-settings-item-hit'), 2400)
  }

  /** 切页时把滚动条带回顶部，避免停在上一页的位置 */
  private findScrollParent(el: HTMLElement): HTMLElement | null {
    let p = el.parentElement
    while (p) {
      if (p.scrollHeight > p.clientHeight + 4) return p
      p = p.parentElement
    }
    return null
  }

  private renderGeneral(containerEl: HTMLElement): void {
    // ===== 显示与交互 =====
    containerEl.createEl('h2', { text: '显示与交互' })

    new Setting(containerEl)
      .setName('显示侧边栏')
      .setDesc('在侧边栏显示高亮块')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.showSidebar)
        .onChange(async (value) => {
          this.plugin.settings.showSidebar = value
          await saveSettings(this.plugin as any, this.plugin.settings)
          await this.plugin.toggleSidebar()
        }))
    
    new Setting(containerEl)
      .setName('默认视图模式')
      .setDesc('选择默认的视图模式')
      .addDropdown(dropdown => dropdown
        .addOption('browse', '按文档浏览')
        .addOption('flomo', 'Flomo 卡片')
        .addOption('cardReview', '记忆森林')
        .addOption('report', '统计报告')
        .addOption('health', '小镇居民')
        .addOption('referenceManager', '引用管理')
        .setValue((this.plugin.settings.viewMode as string) === 'unified' ? 'browse' : this.plugin.settings.viewMode)
        .onChange(async (value) => {
          this.plugin.settings.viewMode = value as ViewMode
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('显示相对时间')
      .setDesc('高亮块卡片的时间以「几分钟前 / 昨天」等相对形式显示；关闭则显示具体日期')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.showRelativeTime)
        .onChange(async (value) => {
          this.plugin.settings.showRelativeTime = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('默认排序')
      .setDesc('打开视图时高亮块的默认排序方式（可在视图内临时切换）')
      .addDropdown(dropdown => dropdown
        .addOption('createdAt', '创建时间')
        .addOption('updatedAt', '更新时间')
        .addOption('copiedCount', '复制次数')
        .addOption('fileName', '文件名')
        .setValue(this.plugin.settings.defaultSort)
        .onChange(async (value) => {
          this.plugin.settings.defaultSort = value as SortBy
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('启动 Obsidian 时自动弹出「今日战线」')
      .setDesc('默认关闭。关闭时，打开 Obsidian 不会弹出任何窗口，「今日战线」需从左侧图标 🛡️ 或命令面板手动打开。')
      .addToggle(toggle => toggle
        .setValue(!!this.plugin.settings.frontlineAutoOpen)
        .onChange(async (value) => {
          this.plugin.settings.frontlineAutoOpen = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    // ===== 回收站 · 半自动清理（2026-11-16）=====
    containerEl.createEl('h2', { text: '🗑️ 回收站 · 清理门槛' })
    new Setting(containerEl)
      .setName('可清理门槛')
      .setDesc('在回收站里待满这么多天的记录，会在「最近删除」顶部出现一个「🧹 选中 …」按钮，一键替你勾上。**它只勾选、不删除** —— 核对后仍要你亲手点「彻底删除」再确认（彻底删除不进 Obsidian 回收站，不可恢复）。默认「关闭」：不点按钮永远不会删任何东西。')
      .addDropdown(dd => {
        dd.addOption('0', '关闭（默认）')
        for (const d of [30, 60, 90, 180, 365]) dd.addOption(String(d), `${d} 天`)
        dd.setValue(String(this.plugin.settings.recycleCleanupDays ?? 0))
        dd.onChange(async (v) => {
          this.plugin.settings.recycleCleanupDays = Number(v) || 0
          await saveSettings(this.plugin as any, this.plugin.settings)
          ;(this.plugin as any).updateViews?.()
        })
      })

    // ===== 扫描与性能（大库优化）===== —— 性能/缓存类开关聚到一起并上移，方便大库用户一键配置
    containerEl.createEl('h2', { text: '🚀 扫描与性能' })

    new Setting(containerEl)
      .setName('增量扫描')
      .setDesc('只扫描修改过的文件以提高性能')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.enableIncrementalScan)
        .onChange(async (value) => {
          this.plugin.settings.enableIncrementalScan = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))
    
    new Setting(containerEl)
      .setName('扫描间隔')
      .setDesc('自动扫描的时间间隔（毫秒）')
      .addText(text => text
        .setValue(String(this.plugin.settings.scanInterval))
        .onChange(async (value) => {
          const num = parseInt(value)
          if (!isNaN(num) && num >= 1000) {
            this.plugin.settings.scanInterval = num
            await saveSettings(this.plugin as any, this.plugin.settings)
          }
        }))

    new Setting(containerEl)
      .setName('扫描记录上限')
      .setDesc('仅保留最近扫描过的 N 个文件（默认 2000）。库内文件超过此数，最旧的文件每次启动会重扫。已改名/删除的僵尸路径会自动清理，不占配额。')
      .addText(text => text
        .setValue(String(this.plugin.settings.scanRecordsLimit ?? 2000))
        .onChange(async (value) => {
          const num = parseInt(value)
          if (!isNaN(num) && num >= 100) {
            this.plugin.settings.scanRecordsLimit = num
            await saveSettings(this.plugin as any, this.plugin.settings)
            new Notice('扫描记录上限已设为 ' + num)
          }
        }))

    new Setting(containerEl)
      .setName('分片缓存（实验）')
      .setDesc('将块缓存按文件拆分为独立分片，大库编辑时只重写改动文件（更快）。默认关闭；开启后会把现有缓存迁移为分片。建议块数量很大的库开启。')
      .addToggle(toggle => toggle
        .setValue(!!this.plugin.settings.enableSharding)
        .onChange(async (value) => {
          this.plugin.settings.enableSharding = value
          await saveSettings(this.plugin as any, this.plugin.settings)
          const { getCacheManager } = await import('../core/storage')
          const cm = getCacheManager() as any
          if (cm && typeof cm.setShardingEnabled === 'function') {
            await cm.setShardingEnabled(value)
          }
        }))

    new Setting(containerEl)
      .setName('视图级记忆化（大库优化）')
      // ⚠️ 描述已修正：此开关目前是「空转」的。视图（统计/侧边栏/Flomo 等）都是
      // `blocks={this.plugin.blocks}` 直接取 plugin 字段，**从不调用 getMergedBlocks()**，
      // 所以开启与否都不会带来描述里承诺的收益。原描述会误导用户以为开了就能提速。
      // 保留开关，待后续视图统一改为从 CacheManager 取数后再真正启用。
      .setDesc('⚠️ 当前暂未生效：各视图直接读取插件的块列表，不经过本开关控制的缓存合并接口，因此开启后暂无实际收益。保留供后续视图统一取数后启用；默认关闭。')
      .addToggle(toggle => toggle
        .setValue(!!this.plugin.settings.enableViewMemo)
        .onChange(async (value) => {
          this.plugin.settings.enableViewMemo = value
          await saveSettings(this.plugin as any, this.plugin.settings)
          const { getCacheManager } = await import('../core/storage')
          const cm = getCacheManager() as any
          if (cm && typeof cm.setViewMemoEnabled === 'function') {
            await cm.setViewMemoEnabled(value)
          }
        }))

    new Setting(containerEl)
      .setName('🔒 计划引用锁定')
      .setDesc('默认关闭。开启后，集市中的「取消计划引用 / 解散方向 / 解除决定引用 / 清除单块决定引用」等破坏性操作被禁止（需先关闭本开关），防止误触丢失引用关系。')
      .addToggle(toggle => toggle
        .setValue(!!this.plugin.settings.plannedRefsLock)
        .onChange(async (value) => {
          this.plugin.settings.plannedRefsLock = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))
    
    // ===== 主动缓存修复（大库）=====
    new Setting(containerEl)
      .setName('🔄 主动缓存修复（大库）')
      .setDesc('大库下若文档内高亮块不显示创建时间、或编辑报"块数据丢失（未找到 id）"，可主动重建缓存。重新扫描所有文件会完整重建索引；修复当前打开文件仅重扫正在编辑的笔记，更快。')
      .addButton(btn => btn
        .setButtonText('重新扫描所有文件')
        .setCta()
        .onClick(async () => {
          await (this.plugin as any).rescanAllFiles()
        }))
      .addButton(btn => btn
        .setButtonText('🔧 校验与修复当前文档')
        .setCta()
        .onClick(async () => {
          const file = this.app.workspace.getActiveFile()
          if (!file) { new Notice('当前没有打开的笔记'); return }
          await (this.plugin as any).refreshFile(file)
          new Notice('已校验与修复当前文档高亮块')
        }))

    // ===== 数据维护 =====
    new Setting(containerEl)
      .setName('🧹 数据维护')
      .setDesc('缓存一致性校对与修复、检测并修复缺陷高亮块（缺 ^hl- 锚点的隐形块）')
      .addButton(btn => btn
        .setButtonText('打开数据维护')
        .setCta()
        .onClick(() => {
          this.plugin.showDataMaintenancePanel()
        }))

  }

  private renderField(containerEl: HTMLElement): void {
    // ===== 田野牧场布局 =====
    containerEl.createEl('h2', { text: '🏡 大河田野 · 布局与折叠' })

    new Setting(containerEl)
      .setName('隐藏高级模块（偶遇 / 旧料）')
      .setDesc('开启后，大河田野仅保留「筛选 / 工坊 / 集市 / 问题台」主路径，偶遇与旧料不显示，页面更聚焦。关闭则显示全部六处。')
      .addToggle(tb => tb
        .setValue(this.plugin.settings.fieldManorHideAdvancedModules ?? false)
        .onChange(async (value) => {
          this.plugin.settings.fieldManorHideAdvancedModules = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('卡片密度')
      .setDesc('大河田野里卡片与卡间距的松紧。紧凑一屏能看更多卡（适合小屏 / 卡多）；宽容一点更好读。只影响这一页，不改其他视图。')
      .addDropdown(drop => drop
        .addOption('compact', '紧凑')
        .addOption('cozy', '标准')
        .addOption('comfortable', '宽松')
        .setValue(this.plugin.settings.fieldManorCardDensity ?? 'cozy')
        .onChange(async (value) => {
          this.plugin.settings.fieldManorCardDensity = value as any
          await saveSettings(this.plugin as any, this.plugin.settings)
          refreshFieldManorViews(this.plugin.app)
        }))

    new Setting(containerEl)
      .setName('长高亮块默认折叠')
      .setDesc('开启后，内容过长的高亮块卡片在初筛区/复筛区默认折叠（点底部的「▼ 展开 N 字」查看完整正文）；关闭则始终完全展示。')
      .addDropdown(drop => drop
        .addOption('expand', '完全展示（不折叠）')
        .addOption('collapse-long', '超长默认折叠')
        .setValue(this.plugin.settings.fieldManorLongCardMode ?? 'expand')
        .onChange(async (value) => {
          this.plugin.settings.fieldManorLongCardMode = value as any
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('初筛区布局')
      .setDesc('「完全展开」= 全部渲染；「可折叠」= 区块可一键收起；「虚拟滚动」= 区块限高内滚动 + 渐进加载，避免卡片过多挤占页面。')
      .addDropdown(drop => drop
        .addOption('full', '完全展开')
        .addOption('collapsible', '可折叠')
        .addOption('virtual', '虚拟滚动')
        .setValue(this.plugin.settings.fieldManorFieldLayout ?? 'full')
        .onChange(async (value) => {
          this.plugin.settings.fieldManorFieldLayout = value as any
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('复筛区布局')
      .setDesc('同「初筛区布局」，作用于复筛区（良田卡 + 计划引用分组）。')
      .addDropdown(drop => drop
        .addOption('full', '完全展开')
        .addOption('collapsible', '可折叠')
        .addOption('virtual', '虚拟滚动')
        .setValue(this.plugin.settings.fieldManorPastureLayout ?? 'full')
        .onChange(async (value) => {
          this.plugin.settings.fieldManorPastureLayout = value as any
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('留下后多少天自动进复筛')
      .setDesc('「留下满 N 天自动进复筛」定时未在复筛界面单独设置时使用的默认天数。0 = 关闭定时。')
      .addDropdown(drop => drop
        .addOption('0', '关闭（0 天）')
        .addOption('3', '3 天')
        .addOption('5', '5 天')
        .addOption('7', '7 天（默认）')
        .addOption('14', '14 天')
        .addOption('30', '30 天')
        .setValue(String(this.plugin.settings.fieldManorDefaultRipenDays ?? 7))
        .onChange(async (value) => {
          this.plugin.settings.fieldManorDefaultRipenDays = Number(value)
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('加工区/写作台文档文件夹')
      .setDesc('工坊文章产物与写作台管理的文档所在文件夹；留空则用默认「田野牧场/文章库」。')
      .addText(tb => tb
        .setPlaceholder('田野牧场/文章库')
          .setValue(this.plugin.settings.workshopFolder ?? '田野牧场/文章库')
        .onChange(async (value) => {
          this.plugin.settings.workshopFolder = value.trim() || '田野牧场/文章库'
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    // ===== 闪念/灵感笔记（纯文本） =====
    containerEl.createEl('h2', { text: '✨ 闪念 · 灵感笔记（纯文本）' })

    new Setting(containerEl)
      .setName('闪念/灵感笔记文件夹')
      .setDesc('闪念/灵感纯文本笔记的存放文件夹；笔记按年份存为 YYYY.md，默认「闪念」。')
      .addText(tb => tb
        .setPlaceholder('闪念')
        .setValue(this.plugin.settings.memoriaFolder || '闪念')
        .onChange(async (value) => {
          this.plugin.settings.memoriaFolder = value.trim() || '闪念'
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('闪念软删除（回收站）')
      .setDesc('开启后，删除闪念会追加到 _trash.md 而非直接移除，支持误删恢复。')
      .addToggle(t => t
        .setValue(this.plugin.settings.memoriaSoftDelete !== false)
        .onChange(async (value) => {
          this.plugin.settings.memoriaSoftDelete = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    // ===== 牧场区入池规则 =====
    containerEl.createEl('h2', { text: '⚖ 复筛 · 自动进闸规则（什么算「优」）' })

    const addRule = (name: string, desc: string, getv: () => boolean | undefined, setv: (v: boolean) => void) => {
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle(toggle => toggle
          .setValue(getv() ?? true)
          .onChange(async (value) => { setv(value); await saveSettings(this.plugin as any, this.plugin.settings) }))
    }
    addRule('评分达阈值', '高亮块评分达到设定阈值即自动进复筛（默认 3★）。', () => this.plugin.settings.pastureRuleRating, (v) => { this.plugin.settings.pastureRuleRating = v })
    addRule('已收藏', '被用户收藏的高亮块自动进复筛。', () => this.plugin.settings.pastureRuleFavorite, (v) => { this.plugin.settings.pastureRuleFavorite = v })
    addRule('被引用达阈值', '被其它笔记引用达到设定次数即自动进复筛（默认 ≥2）。', () => this.plugin.settings.pastureRuleRef, (v) => { this.plugin.settings.pastureRuleRef = v })
    addRule('已用块', '记忆森林里已用的块（果实）自动进复筛。', () => this.plugin.settings.pastureRuleFruit, (v) => { this.plugin.settings.pastureRuleFruit = v })
    addRule('健康分达阈值', '健康分达到设定阈值即自动进复筛（默认 >85）。', () => this.plugin.settings.pastureRuleHealth, (v) => { this.plugin.settings.pastureRuleHealth = v })
    addRule('已星标', '被用户星标的高亮块自动进复筛（星标与收藏互斥，上限见「星标上限」）。', () => this.plugin.settings.pastureRuleStar, (v) => { this.plugin.settings.pastureRuleStar = v })

    const addTh = (name: string, desc: string, getv: () => number | undefined, setv: (n: number) => void, dft: number) => {
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText(tb => tb
          .setPlaceholder(String(dft))
          .setValue(String(getv() ?? dft))
          .onChange(async (value) => { const n = Number(value); if (!isNaN(n)) { setv(n); await saveSettings(this.plugin as any, this.plugin.settings) } }))
    }
    addTh('评分阈值', '评分达到该值（含）算「优」，默认 3。', () => this.plugin.settings.pastureRatingThreshold, (n) => { this.plugin.settings.pastureRatingThreshold = n }, 3)
    addTh('被引用阈值', '被引用达到该次数（含）算「优」，默认 2。', () => this.plugin.settings.pastureRefThreshold, (n) => { this.plugin.settings.pastureRefThreshold = n }, 2)
    addTh('健康分阈值', '健康分大于该值算「优」，默认 85。', () => this.plugin.settings.pastureHealthThreshold, (n) => { this.plugin.settings.pastureHealthThreshold = n }, 85)
    addTh('星标上限', '星标总数上限（默认 100），超过后无法再加星标，确保稀缺性。', () => this.plugin.settings.starMaxCount, (n) => { this.plugin.settings.starMaxCount = n }, 100)

  }

  private renderSearch(containerEl: HTMLElement): void {
    // ===== 灯塔（Lighthouse）高级搜索 =====
    containerEl.createEl('h2', { text: '🔦 灯塔 · 高级搜索' })
    const lw = this.plugin.settings.lighthouseWeights ?? { keyword: 1.0, semantic: 0.6, recency: 0.3, title: 0.8 }
    new Setting(containerEl)
      .setName('关键词命中权重')
      .setDesc('SearchIndex 直接命中的强度')
      .addSlider(s => s.setLimits(0, 1.5, 0.1).setValue(lw.keyword).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.lighthouseWeights = { ...lw, keyword: v }; await saveSettings(this.plugin as any, this.plugin.settings) }))
    new Setting(containerEl)
      .setName('近义语义权重')
      .setDesc('与查询的相似度（中文安全），用于近义召回')
      .addSlider(s => s.setLimits(0, 1.5, 0.1).setValue(lw.semantic).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.lighthouseWeights = { ...lw, semantic: v }; await saveSettings(this.plugin as any, this.plugin.settings) }))
    new Setting(containerEl)
      .setName('时间新鲜权重')
      .setDesc('越靠近现在分越高')
      .addSlider(s => s.setLimits(0, 1.5, 0.1).setValue(lw.recency).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.lighthouseWeights = { ...lw, recency: v }; await saveSettings(this.plugin as any, this.plugin.settings) }))
    new Setting(containerEl)
      .setName('标题命中权重')
      .setDesc('标题含关键词的加成')
      .addSlider(s => s.setLimits(0, 1.5, 0.1).setValue(lw.title).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.lighthouseWeights = { ...lw, title: v }; await saveSettings(this.plugin as any, this.plugin.settings) }))
    new Setting(containerEl)
      .setName('结果集上限')
      .setDesc('灯塔单次返回的最多结果数（大库友好，默认 50）')
      .addSlider(s => s.setLimits(10, 200, 10).setValue(this.plugin.settings.lighthouseTopN ?? 50).setDynamicTooltip()
        .onChange(async v => { this.plugin.settings.lighthouseTopN = v; await saveSettings(this.plugin as any, this.plugin.settings) }))
    new Setting(containerEl)
      .setName('语义时间轴维度')
      .setDesc('灯塔分档按「创建时间」还是「编辑时间」')
      .addDropdown(d => d.addOption('created', '按创建').addOption('edited', '按编辑')
        .setValue(this.plugin.settings.lighthouseDimension ?? 'created')
        .onChange(async v => { this.plugin.settings.lighthouseDimension = v as 'created' | 'edited'; await saveSettings(this.plugin as any, this.plugin.settings) }))

    // ===== 记忆森林 · 冻土节奏（日常只需选一档）=====
    const curSink = resolveGlacierSinkDays(this.plugin.settings.glacierSink)
    const curPreset = matchGlacierSinkPreset(curSink)
    new Setting(containerEl)
      .setName('❄️ 冻土节奏')
      .setDesc('落叶躺满多少天会沉进冻土（浅 → 中 → 深 → 底）。日常只选一档就够；想自己调这四层具体数字，展开下面的「高级」。')
      .addDropdown(dd => {
        dd.addOption('slow', GLACIER_SINK_PRESETS.slow.label)
        dd.addOption('normal', GLACIER_SINK_PRESETS.normal.label)
        dd.addOption('fast', GLACIER_SINK_PRESETS.fast.label)
        if (curPreset === 'custom') dd.addOption('custom', `自定义 · ${curSink.shallow}/${curSink.mid}/${curSink.deep}/${curSink.bottom} 天`)
        dd.setValue(curPreset)
        dd.onChange(async v => {
          if (v === 'custom') return
          const preset = GLACIER_SINK_PRESETS[v as GlacierSinkPresetKey]
          if (!preset) return
          this.plugin.settings.glacierSink = { ...preset.days }
          await saveSettings(this.plugin as any, this.plugin.settings)
          ;(this.plugin as any).updateViews?.()
          this.display()
        })
      })

    // ===== 记忆森林 · 复习卡「先回忆后揭晓」（2026-11-16）=====
    new Setting(containerEl)
      .setName('🌱 复习卡先回忆后揭晓')
      .setDesc('开着时普通复习卡也先遮住正文（只露标题 / 来源 / 字数），点「揭晓答案」或按空格才出现评分按钮 —— 像 Anki 那样先回想再验答案。批量复习屏本来就遮内容。默认关：不改现在的"直接看全文"习惯。')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.reviewRecallFirst === true)
        .onChange(async (value) => {
          this.plugin.settings.reviewRecallFirst = value
          await saveSettings(this.plugin as any, this.plugin.settings)
          ;(this.plugin as any).updateViews?.()
        }))

    // ===== 高级：复习算法 (FSRS) + 冻土四层微调（日常收起）=====
    // 说明：这里**不套一层 wrapper div**，而是给每项打 `hb-settings-advanced-item` 后靠 CSS 收起 ——
    // 因为 `ensureSettingIndex()` 只扫页面的**直接子元素**，套壳会让这些设置从搜索里消失。
    this.memoryAdvancedArrowEl = null
    const advHead = containerEl.createDiv({ cls: 'hb-settings-advanced-head' })
    this.memoryAdvancedArrowEl = advHead.createSpan({ cls: 'hb-settings-advanced-arrow', text: this.memoryAdvancedOpen ? '▾' : '▸' })
    advHead.createSpan({ cls: 'hb-settings-advanced-title', text: '⚙️ 高级 · 复习算法与冻土微调' })
    advHead.createSpan({ cls: 'hb-settings-advanced-hint', text: '日常不用动' })
    advHead.tabIndex = 0
    advHead.setAttr('role', 'button')
    advHead.addEventListener('click', () => this.setMemoryAdvanced(!this.memoryAdvancedOpen))
    advHead.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.setMemoryAdvanced(!this.memoryAdvancedOpen) }
    })

    /** 建一条「高级」设置：与上面那条开关联动（收起时靠 CSS 隐藏） */
    const advSetting = () => {
      const s = new Setting(containerEl)
      s.settingEl.addClass('hb-settings-advanced-item')
      return s
    }

    containerEl.createEl('h2', { text: '复习算法 (FSRS)', cls: 'hb-settings-advanced-item' })
    advSetting()
      .setName('期望留存率')
      .setDesc('目标记忆留存率，越高复习越频繁 (0.70 - 0.95)')
      .addSlider(slider => slider
        .setLimits(0.70, 0.95, 0.01)
        .setValue(this.plugin.settings.fsrsRequestRetention)
        .setDynamicTooltip()
        .onChange(async (value) => {
          this.plugin.settings.fsrsRequestRetention = value
          setFsrsConfig({ requestRetention: value })
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))
    advSetting()
      .setName('用复习日志优化参数')
      .setDesc('基于复习记录反哺 FSRS-5 权重（需足够数据，否则保留官方权重）')
      .addButton(btn => btn.setButtonText('优化参数').onClick(async () => {
        const result = optimizeFsrsWeights(getReviewLog(), this.plugin.settings.fsrsRequestRetention)
        if (result.improved) {
          this.plugin.settings.fsrsWeights = result.weights
          setFsrsConfig({ weights: result.weights })
          await saveSettings(this.plugin as any, this.plugin.settings)
          new Notice('FSRS 参数已优化 (损失 ' + result.defaultLoss.toFixed(4) + ' -> ' + result.loss.toFixed(4) + ', 卡片 ' + result.cardCount + ')')
        } else {
          new Notice('未优化：' + (result.reason || '数据不足或无明显改善'))
        }
        this.display()
      }))
    advSetting()
      .setName('恢复默认权重')
      .setDesc('清除自定义权重，使用官方默认 FSRS-5 权重')
      .addButton(btn => btn.setButtonText('恢复默认').onClick(async () => {
        this.plugin.settings.fsrsWeights = []
        setFsrsConfig({ weights: [] })
        await saveSettings(this.plugin as any, this.plugin.settings)
        new Notice('已恢复 FSRS 官方默认权重')
        this.display()
      }))
    
    // ===== 记忆森林 · 冻土节奏 =====
    containerEl.createEl('h2', { text: '记忆森林 · 冻土节奏（四层微调）', cls: 'hb-settings-advanced-item' })
    containerEl.createEl('p', {
      text: '落叶躺久了会一层层沉进冻土（浅 → 中 → 深 → 底，底层是永冻）。日常只需在上面的「❄️ 冻土节奏」里选一档；这里可以自己定四个数。四层必须依次递增，所以往上拖某一层时，它后面的层会跟着被顶上去（不会自动降回来）。已经冻上的卡片不会因此解冻，改动在下一次自动检查时生效。',
      cls: 'setting-item-description hb-settings-advanced-item',
    })

    const d = GLACIER_SINK_RANGE
    const sinkSliders: Record<keyof typeof GLACIER_SINK_DEFAULT, SliderComponent | null> = {
      shallow: null, mid: null, deep: null, bottom: null,
    }
    const sinkPreviewEl = containerEl.createDiv({ cls: 'setting-item-description hb-settings-advanced-item' })
    const renderSinkPreview = () => {
      const s = resolveGlacierSinkDays(this.plugin.settings.glacierSink)
      sinkPreviewEl.setText(
        `当前：掉落满 ${s.shallow} 天 → 浅层 · ${s.mid} 天 → 中层 · ${s.deep} 天 → 深层 · ${s.bottom} 天 → 底层（永冻）`
      )
    }

    /** 写回时**存规范化后的值**：既保证单调，也让"被顶上去"的新值立刻反映到滑块上 */
    const writeSink = async (key: keyof typeof GLACIER_SINK_DEFAULT, value: number) => {
      const cur = resolveGlacierSinkDays(this.plugin.settings.glacierSink)
      const next = resolveGlacierSinkDays({ ...cur, [key]: value })
      this.plugin.settings.glacierSink = next
      await saveSettings(this.plugin as any, this.plugin.settings)
      // 同步其它滑块显示（跳过正在拖的那个，避免和手感打架）
      for (const k of Object.keys(next) as (keyof typeof GLACIER_SINK_DEFAULT)[]) {
        if (k !== key) sinkSliders[k]?.setValue(next[k])
      }
      renderSinkPreview()
      // 让记忆森林视图立刻按新阈值重算落叶堆 / 冻土层
      ;(this.plugin as any).updateViews?.()
    }

    renderSinkPreview()

    const sinkRows: Array<{ key: keyof typeof GLACIER_SINK_DEFAULT; name: string; desc: string }> = [
      { key: 'shallow', name: '浅层冰叶 · 掉落满多少天', desc: `默认 ${GLACIER_SINK_DEFAULT.shallow} 天。这一档之后仍可解冻（成本低）。` },
      { key: 'mid', name: '中层冰叶 · 掉落满多少天', desc: `默认 ${GLACIER_SINK_DEFAULT.mid} 天。` },
      { key: 'deep', name: '深层冰叶 · 掉落满多少天', desc: `默认 ${GLACIER_SINK_DEFAULT.deep} 天。解冻成本高。` },
      { key: 'bottom', name: '底层冰叶（永冻）· 掉落满多少天', desc: `默认 ${GLACIER_SINK_DEFAULT.bottom} 天。沉到这里基本等于封存。` },
    ]
    for (const row of sinkRows) {
      advSetting()
        .setName(row.name)
        .setDesc(`${row.desc}（可设 ${d.min} – ${d.max} 天，必须比上一层大）`)
        .addSlider(slider => {
          sinkSliders[row.key] = slider
          slider
            .setLimits(d.min, d.max, d.step)
            .setValue(resolveGlacierSinkDays(this.plugin.settings.glacierSink)[row.key])
            .setDynamicTooltip()
            .onChange(async (value) => { await writeSink(row.key, value) })
        })
    }

    advSetting()
      .setName('恢复默认冻土节奏')
      .setDesc(`${GLACIER_SINK_DEFAULT.shallow} / ${GLACIER_SINK_DEFAULT.mid} / ${GLACIER_SINK_DEFAULT.deep} / ${GLACIER_SINK_DEFAULT.bottom} 天（浅 / 中 / 深 / 底）`)
      .addButton(btn => btn.setButtonText('恢复默认').onClick(async () => {
        this.plugin.settings.glacierSink = { ...GLACIER_SINK_DEFAULT }
        await saveSettings(this.plugin as any, this.plugin.settings)
        ;(this.plugin as any).updateViews?.()
        new Notice('已恢复默认冻土节奏')
        this.display()
      }))

    // ===== 每日回顾（F 功能）=====
    containerEl.createEl('h2', { text: '每日回顾' })

    new Setting(containerEl)
      .setName('每日回顾推送')
      .setDesc('每天首次打开 Flomo 视图时，推送一条提醒查看值得重温的旧块')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.enableDailyReview)
        .onChange(async (value) => {
          this.plugin.settings.enableDailyReview = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    new Setting(containerEl)
      .setName('每日回顾数量')
      .setDesc('横幅与推送展示的旧块条数（1-10）')
      .addText(text => text
        .setValue(String(this.plugin.settings.dailyReviewCount))
        .onChange(async (value) => {
          const num = parseInt(value)
          if (!isNaN(num) && num >= 1 && num <= 10) {
            this.plugin.settings.dailyReviewCount = num
            await saveSettings(this.plugin as any, this.plugin.settings)
          }
        }))

  }

  private renderLook(containerEl: HTMLElement): void {
    // ===== 标签设置 =====
    containerEl.createEl('h2', { text: '标签' })
    const libraryCount = Array.from(this.plugin.getBlockLibraryTags()).length
    // 命名空间标签根（2026-11-10）：把「高亮块/xxx」这类公共前缀从标签树一级剥掉
    new Setting(containerEl)
      .setName('命名空间标签根')
      .setDesc(
        '整库标签若都挂在同一个前缀下（如 高亮块/编程/前端），标签树、学院专业、领域统计的一级会塌缩成单一「高亮块」。' +
        '这里填要从一级剥掉的前缀，多个用逗号分隔，留空则保留原始层级。' +
        '只影响展示，不会改写已有标签数据；改完即时生效。'
      )
      .addText(text => {
        text.setPlaceholder('高亮块')
          .setValue((this.plugin.settings.tagNamespaceRoots || []).join(', '))
          .onChange((value) => {
            this.plugin.settings.tagNamespaceRoots = parseTagRootsInput(value)
            configureTagNamespaces(this.plugin.settings.tagNamespaceRoots)
          })
        text.inputEl.addEventListener('blur', () => {
          void saveSettings(this.plugin as any, this.plugin.settings)
        })
      })

    new Setting(containerEl)
      .setName('使用库内所有标签')
      .setDesc(
        `默认使用高亮块内所有标签（当前共 ${libraryCount} 个，任一高亮块用过都算，不含 Obsidian 全库其它笔记标签）。` +
        `开启后，创建/编辑高亮块可使用 Obsidian 仓库的全库标签（含其它笔记的标签）。`
      )
        .addToggle(toggle => toggle
        .setValue(this.plugin.settings.useVaultAllTags)
        .onChange(async (value) => {
          this.plugin.settings.useVaultAllTags = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))

    // 默认主题（2026-10-03 复活）：此前 defaultTheme 只在类型与落盘里声明、却无任何读取处，
    // 是僵尸配置，且两处默认值矛盾（'' vs 'default'）。现接入创建流程作为第 3 级回退。
    const themeChoices = (this.plugin.settings.themes || []).map((t: any) => t.name).filter(Boolean)
    new Setting(containerEl)
      .setName('新建高亮块的默认主题')
      .setDesc(
        '创建高亮块时主题栏的初始值。回退顺序：光标所在高亮块的主题 → 上次用过的主题 → 此处默认。' +
        '留空表示不预选（仍会继承光标处与上次的主题）。' +
        (themeChoices.length ? '' : '（当前没有已登记主题，请先在「主题管理」里新建主题）')
      )
      .addDropdown(dropdown => {
        dropdown.addOption('', '不预选（跟随继承 / 上次）')
        for (const name of themeChoices) dropdown.addOption(name, name)
        dropdown.setValue(this.plugin.settings.defaultTheme || '')
        dropdown.onChange(async (value) => {
          this.plugin.settings.defaultTheme = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        })
      })

    // 高亮块标签分布（查看「共有情况」：并集标签 + 各标签引用块数）
    const tagList = this.plugin.getBlockLibraryTagCounts()
    new Setting(containerEl)
      .setName('高亮块标签分布')
      .setDesc(
        `当前高亮块库使用的全部标签（共 ${tagList.length} 个，任一高亮块用过都算，即标签「共有情况」）。` +
        `标签后括号数字 = 引用该标签的高亮块数量；颜色取自标签配色。`
      )
    const chipsBox = containerEl.createDiv({ cls: 'setting-item' })
    chipsBox.style.display = 'block'
    if (tagList.length === 0) {
      chipsBox.createEl('div', {
        text: '（暂无高亮块，标签库为空）',
        attr: { style: 'color: var(--text-muted); font-size: 13px; padding: 2px 0 6px;' }
      })
    } else {
      const flex = chipsBox.createDiv({
        attr: { style: 'display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 0 8px;' }
      })
      // tagColors 的 key 约定为「原始大小写、可能不带 #」（如 DEFAULT_TAG_COLORS 的「重要」），
      // 而 tagList 的 tag 是小写且可能带 #，故归一化（去 # + 小写）后查表，避免全部落空回退成棕色。
      const normColorMap = new Map<string, string>()
      Object.entries(this.plugin.settings.tagColors).forEach(([k, v]) => {
        normColorMap.set(k.replace(/^#/, '').toLowerCase(), v)
      })
      tagList.forEach(([tag, count]) => {
        const rawColor = normColorMap.get(tag.replace(/^#/, '').toLowerCase())
        const color = rawColor && rawColor.startsWith('#') ? rawColor : '#8b7355'
        const bg = color + '1a'
        flex.createEl('span', {
          text: `${tag.startsWith('#') ? tag : '#' + tag} (${count})`,
          attr: {
            style: `font-size: 12px; padding: 3px 10px; border-radius: 10px; background: ${bg}; color: ${color}; border: 1px solid ${color}55; cursor: default;`
          }
        })
      })
    }


    // ===== 归属方向标签（知识田野 · 集市快速归入）=====
    containerEl.createEl('h2', { text: '归属方向（快速归入）' })
    new Setting(containerEl)
      .setName('自定义归属方向')
      .setDesc('集市「快速归入 / 归入方向」按钮的可选项。留空则集市不展示任何预设方向，仅可在弹层内新建。改动即时生效，无需重启。')
    {
      const dirContainer = containerEl.createDiv({ cls: 'setting-item' })
      dirContainer.style.display = 'block'
      const renderDirs = () => {
        dirContainer.innerHTML = ''
        const dirs = (this.plugin.settings.directionTags && this.plugin.settings.directionTags.length)
          ? this.plugin.settings.directionTags
          : []
        const flex = dirContainer.createDiv({ attr: { style: 'display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px;' } })
        dirs.forEach((d, i) => {
          const chip = flex.createEl('span', {
            text: d + ' ✕',
            attr: {
              style: 'font-size: 12px; padding: 3px 10px; border-radius: 10px; background: var(--background-modifier-border); color: var(--text-normal); border: 1px solid var(--background-modifier-border); cursor: pointer;'
            }
          })
          chip.onClickEvent(() => {
            const cur = this.plugin.settings.directionTags || []
            cur.splice(i, 1)
            this.plugin.settings.directionTags = cur
            void saveSettings(this.plugin as any, this.plugin.settings)
            renderDirs()
          })
        })
        const addRow = dirContainer.createDiv({ attr: { style: 'display: flex; gap: 6px; margin-top: 4px;' } })
        const input = addRow.createEl('input', { attr: { type: 'text', placeholder: '新增方向，回车添加', style: 'flex: 1;' } })
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            const v = input.value.trim()
            if (!v) return
            const cur = this.plugin.settings.directionTags || []
            if (cur.includes(v)) { new Notice('方向已存在'); return }
            cur.push(v)
            this.plugin.settings.directionTags = cur
            void saveSettings(this.plugin as any, this.plugin.settings)
            input.value = ''
            renderDirs()
          }
        })
      }
      renderDirs()
    }
    new Setting(containerEl)
      .setName('清空归属方向')
      .setDesc('清空全部归属方向，恢复为空白（由你在上方自行添加）。')
      .addButton(btn => btn.setButtonText('清空').onClick(async () => {
        this.plugin.settings.directionTags = []
        await saveSettings(this.plugin as any, this.plugin.settings)
        new Notice('已清空归属方向')
        this.display()
      }))

    // ============ 主题管理（含卡片风格入口）============
    // 卡片风格（全局默认 + 每个主题分别指定视图内/文档内）统一在主题管理面板设置，
    // 这里只放入口与「一键恢复默认」，避免两处重复维护。
    containerEl.createEl('h2', { text: '🎨 主题管理' })
    
    new Setting(containerEl)
      .setName('高级主题管理')
      .setDesc('打开完整的主题管理面板，支持搜索、统计和更多功能')
      .addButton(btn => btn
        .setButtonText('打开主题管理')
        .onClick(() => {
          this.plugin.showThemeManagementPanel()
        }))

    // 历史脏数据清理：入口校验只拦新增，库里已存在的可疑主题（文件名/路径误填）需一次性合并
    new Setting(containerEl)
      .setName('清理可疑主题')
      .setDesc('扫描把文件名或路径误填成主题的值（如「xx.md」），合并到正常主题')
      .addButton(btn => btn
        .setButtonText('扫描')
        .onClick(() => {
          themeCleanupModal(this.app, this.plugin)
        }))

    new Setting(containerEl)
      .setName('卡片风格')
      .setDesc('设置卡片外观：全局默认风格（视图内 / 文档内），以及每个主题分别指定的风格。默认（原生样式）也是一种可选样式。')
      .addButton(btn => btn
        .setButtonText('设置卡片风格')
        .setCta()
        .onClick(() => {
          this.plugin.showThemeManagementPanel()
        }))

    new Setting(containerEl)
      .setName('恢复默认卡片样式')
      .setDesc('视图内与文档内同时回到原生外观；主题颜色映射（顶部色条 / 左侧竖条）始终保留')
      .addButton(btn => btn
        .setButtonText('恢复默认')
        .onClick(async () => {
          this.plugin.settings.cardStyle = { viewSkinId: null, docSkinId: null }
          await saveSettings(this.plugin as any, this.plugin.settings)
          this.plugin.applyCardSkins()
          new Notice('已恢复默认卡片样式')
          this.display()
        }))
    
    // 显示当前文件的主题统计
    const themeStatsEl = containerEl.createEl('div', { 
      attr: { style: 'margin-bottom: 12px; padding: 10px; background: var(--background-secondary); border-radius: 6px;' } 
    })
    this.renderCurrentFileThemeStats(themeStatsEl)
    
    // 主题切换控件
    const oldThemeSelect = document.createElement('select')
    oldThemeSelect.style.marginRight = '8px'
    oldThemeSelect.style.padding = '6px 10px'
    oldThemeSelect.style.borderRadius = '4px'
    oldThemeSelect.style.backgroundColor = 'var(--background-secondary)'
    oldThemeSelect.style.color = 'var(--text-normal)'
    oldThemeSelect.style.border = '1px solid var(--background-modifier-border)'
    
    const newThemeSelect = document.createElement('select')
    newThemeSelect.style.marginRight = '8px'
    newThemeSelect.style.padding = '6px 10px'
    newThemeSelect.style.borderRadius = '4px'
    newThemeSelect.style.backgroundColor = 'var(--background-secondary)'
    newThemeSelect.style.color = 'var(--text-normal)'
    newThemeSelect.style.border = '1px solid var(--background-modifier-border)'
    
    // 填充主题选项
    const updateThemeSelects = () => {
      oldThemeSelect.innerHTML = ''
      newThemeSelect.innerHTML = ''
      
      const oldOption = document.createElement('option')
      oldOption.value = ''
      oldOption.textContent = '选择要替换的主题'
      oldThemeSelect.appendChild(oldOption)
      
      const newOption = document.createElement('option')
      newOption.value = ''
      newOption.textContent = '选择目标主题'
      newThemeSelect.appendChild(newOption)
      
      this.plugin.settings.themes.forEach(theme => {
        const option1 = document.createElement('option')
        option1.value = theme.name
        option1.textContent = theme.name
        option1.style.backgroundColor = theme.color + '20'
        option1.style.color = theme.color
        oldThemeSelect.appendChild(option1)
        
        const option2 = document.createElement('option')
        option2.value = theme.name
        option2.textContent = theme.name
        option2.style.backgroundColor = theme.color + '20'
        option2.style.color = theme.color
        newThemeSelect.appendChild(option2)
      })
    }
    updateThemeSelects()
    
    const switchSetting = new Setting(containerEl)
    switchSetting.setName('切换主题')
    switchSetting.setDesc('将当前文件中所有指定主题的高亮块切换到新主题')
    
    switchSetting.controlEl.appendChild(oldThemeSelect)
    switchSetting.controlEl.appendChild(newThemeSelect)
    
    switchSetting.addButton(btn => btn
      .setButtonText('切换')
      .onClick(async () => {
        const oldTheme = oldThemeSelect.value
        const newTheme = newThemeSelect.value
        
        if (!oldTheme) {
          new Notice('请选择要替换的主题')
          return
        }
        
        if (!newTheme) {
          new Notice('请选择目标主题')
          return
        }
        
        const result = await this.plugin.switchCurrentFileTheme(oldTheme, newTheme)
        new Notice(result.message)
        
        if (result.success) {
          this.renderCurrentFileThemeStats(themeStatsEl)
        }
      }))
    
    containerEl.createEl('p', { text: '快速编辑：' })
    
    this.plugin.settings.themes.forEach((theme, index) => {
      const themeSetting = new Setting(containerEl)
      
      const nameInput = document.createElement('input')
      nameInput.type = 'text'
      nameInput.value = theme.name
      nameInput.style.width = '120px'
      nameInput.style.padding = '4px 8px'
      nameInput.style.border = '1px solid var(--background-modifier-border)'
      nameInput.style.borderRadius = '4px'
      nameInput.style.backgroundColor = 'var(--background-secondary)'
      nameInput.style.color = 'var(--text-normal)'
      nameInput.style.fontSize = '14px'
      
      themeSetting.addButton(btn => btn
        .setButtonText('删除')
        .onClick(async () => {
          // 委托 ThemeController.deleteTheme：删除主题的同时重写所有源文件中的 callout 类型，
          // 并将相关块迁移到其它主题，避免「只删设置不重写源文件」导致的孤儿块与样式断裂。
          const res = await deleteTheme(this.plugin, theme.name)
          new Notice(res.message)
          if (res.success) this.display()
        }))
      
      themeSetting.nameEl.appendChild(nameInput)
      
      themeSetting.addColorPicker(colorPicker => colorPicker
        .setValue(theme.color)
        .onChange(async (value) => {
          this.plugin.settings.themes[index].color = value
          await saveSettings(this.plugin as any, this.plugin.settings)
        }))
      
      // 输入时即时标红：改名成 xxx.md / 带路径分隔符的主题会污染全库分组
      const applyNameIssue = () => {
        const issue = getThemeNameIssue(nameInput.value)
        nameInput.style.border = issue ? '1px solid var(--color-red)' : '1px solid var(--background-modifier-border)'
        nameInput.style.color = issue ? 'var(--color-red)' : 'var(--text-normal)'
        nameInput.title = issue || ''
      }
      nameInput.addEventListener('input', applyNameIssue)
      applyNameIssue()

      nameInput.addEventListener('change', async (e) => {
        const target = e.target as HTMLInputElement
        if (target.value.trim() === theme.name) return
        // 委托 ThemeController.renameTheme：重命名主题的同时重写所有源文件中的 callout 类型与内联 theme:: 字段，
        // 避免「只改设置名不重写源文件」导致旧 callout 永久失效。
        const res = await renameTheme(this.plugin, theme.name, target.value)
        new Notice(res.message)
        if (res.success) this.display()
      })
    })
    
    // 设置页「+ 添加」：当场填名称 + 选颜色，走统一 createTheme（校验/刷新与主题管理面板一致）。
    // 不再只能自动命名「主题N」：名称用文本输入框（预填 主题N 便于快速改），颜色用原生取色器，
    // 点击按钮即与主题管理面板同一创建流程（createTheme 内部做空名/重名/健康度校验 + updateCalloutStyles）。
    const addPalette = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899']
    let draftThemeName = `主题${this.plugin.settings.themes.length + 1}`
    let draftThemeColor = addPalette[this.plugin.settings.themes.length % addPalette.length]
    new Setting(containerEl)
      .setName('添加主题')
      .setDesc('输入主题名称并选择颜色，点击「+ 添加」即与主题管理面板走同一创建流程（含重名 / 健康度校验与样式刷新）。')
      .addText(text => text
        .setPlaceholder('主题名称')
        .setValue(draftThemeName)
        .onChange(v => { draftThemeName = v }))
      .addText(text => {
        text.inputEl.type = 'color'
        text.setValue(draftThemeColor)
        text.onChange(v => { draftThemeColor = v })
      })
      .addButton(btn => btn
        .setButtonText('+ 添加')
        .onClick(async () => {
          const name = (draftThemeName || '').trim()
          const res = await this.plugin.createTheme(name, draftThemeColor)
          new Notice(res.message)
          if (res.success) this.display()
        }))
    
  }

  private renderData(containerEl: HTMLElement): void {
    containerEl.createEl('h2', { text: '📊 数据分级阈值' })
    containerEl.createEl('p', {
      text: '配置各视图指标的「数值范围」断点。颜色保持各视图默认，修改即时生效。',
      attr: { style: 'color: var(--text-muted); font-size: 13px; margin-bottom: 12px;' }
    })

    const renderMetric = (def: MetricDef) => {
      containerEl.createEl('h3', { text: def.label })
      if (def.kind === 'lower-bound') {
        containerEl.createEl('p', {
          text: '说明：每日块数 = 0 记为「不活跃」（0 级），以下为各级别起始阈值。',
          attr: { style: 'color: var(--text-faint); font-size: 12px; margin: 0 0 8px 0;' }
        })
      }
      const current = getMetricLevels(def.id)
      def.levels.forEach((lv, i) => {
        const isNoUpper = lv.bound >= NO_UPPER_BOUND
        const cur = current[i] ?? lv
        new Setting(containerEl)
          .setName(`${lv.label}（${def.unit}）`)
          .setDesc(isNoUpper
            ? '最高级别，无上限（不可调）'
            : (def.kind === 'lower-bound'
              ? `每日块数 ≥ ${cur.bound} ${def.unit} 归入本级`
              : `数值 < ${cur.bound} ${def.unit} 归入本级`))
          .addText(text => text
            .setDisabled(isNoUpper)
            .setValue(isNoUpper ? '∞' : String(cur.bound))
            .onChange(async (value) => {
              const num = parseFloat(value)
              if (isNaN(num) || num <= 0) return
              const overrides: Record<string, MetricThresholdOverride> = { ...(this.plugin.settings.metricThresholds || {}) }
              const baseLevels = getMetricLevels(def.id)
              const newLevels = baseLevels.map((l, j) => ({
                label: l.label,
                bound: j === i ? num : l.bound,
              }))
              overrides[def.id] = { levels: newLevels }
              this.plugin.settings.metricThresholds = overrides
              setMetricOverrides(overrides)
              await saveSettings(this.plugin as any, this.plugin.settings)
            }))
      })
    }

    for (const def of METRIC_REGISTRY) {
      renderMetric(def)
    }

    // ===== 热力图颜色预览 =====
    (() => {
      const heatLevels = getMetricLevels('flomo-heatmap')
      const labels: string[] = ['0 块']
      for (const hl of heatLevels) {
        labels.push(`≤ ${hl.bound} 块`)
      }
      if (heatLevels.length > 0) {
        labels.push(`> ${heatLevels[heatLevels.length - 1].bound} 块`)
      }
      const palette = ['rgba(79, 195, 247, 0.8)', 'rgba(129, 199, 132, 0.8)', 'rgba(255, 183, 77, 0.8)', 'rgba(239, 83, 80, 0.8)', 'rgba(183, 28, 28, 0.8)']
      const colors: string[] = labels.map((_, i) => i === 0 ? 'var(--background-modifier-border)' : palette[Math.min(i - 1, palette.length - 1)])

      containerEl.createEl('hr')
      const header = containerEl.createEl('h3', { text: '🎨 热力图颜色预览', attr: { style: 'margin-bottom: 8px;' } })
      
      const strip = containerEl.createEl('div', {
        attr: { style: 'display: flex; align-items: center; gap: 4px; margin-bottom: 6px; flex-wrap: wrap;' }
      })
      for (let i = 0; i < labels.length; i++) {
        const swatch = strip.createEl('div', {
          attr: {
            style: `width: 28px; height: 20px; border-radius: 3px; background: ${colors[i]}; flex-shrink: 0;`
          }
        })
        const label = strip.createEl('span', {
          text: labels[i] || '',
          attr: { style: 'font-size: 11px; color: var(--text-muted); white-space: nowrap;' }
        })
        if (i < colors.length - 1) {
          strip.createEl('span', { text: '→', attr: { style: 'font-size: 10px; color: var(--text-faint); margin: 0 2px;' } })
        }
      }
      containerEl.createEl('p', {
        text: '蓝→绿→橙→红→深红：冷色到暖色，从低活跃到高活跃（统一 0.8 透明度）。上方「flomo-heatmap」的阈值边界控制各级切换点。',
        attr: { style: 'color: var(--text-muted); font-size: 12px; margin-top: 4px;' }
      })
    })()

    // ===== 森林年轮档案（备份/恢复） =====
    containerEl.createEl('h2', { text: '🪵 森林年轮档案' })
    containerEl.createEl('p', { 
      text: '年轮记录森林的成长历史，定期备份防止数据丢失。备份文件保存在仓库内，可被 Obsidian 同步。',
      attr: { style: 'color: var(--text-muted); font-size: 13px; margin-bottom: 12px;' }
    })
    
    // 手动导出
    new Setting(containerEl)
      .setName('📤 导出年轮')
      .setDesc('将记忆森林数据打包为 JSON 文件，保存到本地')
      .addButton(btn => btn
        .setButtonText('导出备份')
        .onClick(async () => {
          try {
            const { getAnalyticsData } = await import('../core/memory/analyticsStorage')
            const { exportBackupFile, createSnapshot } = await import('../components/MemoryEcoView/utils/forestBackup')
            const { getCacheManager } = await import('../core/storage')
            const data = getAnalyticsData()
            const dynamicData = getCacheManager()?.getDynamicDataForExport()
            const snapshot = createSnapshot(
              data.memoryMeta || {},
              data.forestData || {},
              data.glacierData || {},
              data.achievements || {},
              dynamicData
            )
            exportBackupFile(snapshot)
            new Notice('✅ 森林年轮已导出（含收藏 / 复制 / 评分）')
          } catch (e) {
            new Notice('❌ 导出失败：' + (e as Error).message)
          }
        }))
    
    // 恢复备份
    const restoreContainer = containerEl.createDiv({ attr: { style: 'margin-bottom: 16px;' } })
    const restoreSetting = new Setting(restoreContainer)
      .setName('📥 恢复年轮')
      .setDesc('选择之前备份的 JSON 文件导入，覆盖当前数据')
    
    const fileInput = restoreContainer.createEl('input', {
      type: 'file',
      attr: { accept: '.json', style: 'display: none;' }
    })
    
    restoreSetting.addButton(btn => btn
      .setButtonText('选择备份文件')
      .onClick(() => fileInput.click()))
    
    fileInput.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      
      try {
        const text = await file.text()
        const backup = JSON.parse(text)
        
        if (!backup.version || !backup.data) {
          new Notice('❌ 备份文件格式无效')
          return
        }
        
        // 二次确认
        const confirmed = confirm(
          `确定要将记忆森林数据恢复到 "${backup.date || '未知日期'}" 的备份状态吗？\n\n当前数据将被覆盖，此操作不可撤销。`
        )
        
        if (!confirmed) {
          new Notice('已取消恢复')
          return
        }
        
        const { getAnalyticsData, restoreAnalyticsData, forceSave } = await import('../core/memory/analyticsStorage')
        const { saveBackupToVault, createSnapshot } = await import('../components/MemoryEcoView/utils/forestBackup')
        const { getCacheManager } = await import('../core/storage')

        // 1) 恢复前自动预备份（安全网，写入 vault ForestBackups/）
        try {
          const cur = getAnalyticsData()
          const curDynamic = getCacheManager()?.getDynamicDataForExport()
          const preSnap = createSnapshot(cur.memoryMeta || {}, cur.forestData || {}, cur.glacierData || {}, cur.achievements || {}, curDynamic)
          await saveBackupToVault(this.app, preSnap)
          new Notice('🛡️ 已生成恢复前快照到 ForestBackups/')
        } catch (preErr) {
          new Notice('⚠️ 预备份失败，仍继续恢复：' + (preErr as Error).message)
        }

        // 2) 恢复记忆森林数据（memoryMeta / forestData / glacierData / achievements）
        restoreAnalyticsData(backup.data)

        // 3) 恢复动态数据（收藏 / 复制 / 评分），合并进内存 blocks 立即生效
        const cm = getCacheManager()
        if (cm && backup.data.dynamicData) {
          const dd = backup.data.dynamicData
          const safeDynamic = { ...cm.getDefaultDynamicData(), ...dd, blocks: dd.blocks || {} }
          await cm.saveDynamicData(safeDynamic)
          const dyn = safeDynamic.blocks || {}
          const blocks = this.plugin.blocks as any[]
          for (const b of blocks) {
            const d = dyn[b.id]
            if (d) {
              if (d.isFavorite !== undefined) b.isFavorite = d.isFavorite
              if (d.copiedCount !== undefined) b.copiedCount = d.copiedCount
              if (d.userRating !== undefined) b.userRating = d.userRating
              if (d.lastCopiedAt !== undefined) b.lastCopiedAt = d.lastCopiedAt
              if (d.lastAccessedAt !== undefined) b.lastAccessedAt = d.lastAccessedAt
            }
          }
          ;(this.plugin as any).updateViews()
        } else if (!backup.data.dynamicData) {
          new Notice('ℹ️ 该备份不含收藏 / 复制数据（旧版本备份），仅恢复了记忆森林状态')
        }

        // 4) 强制落盘，确保本会话退出前数据已写入磁盘
        await forceSave(this.app)

        new Notice('✅ 数据已恢复（含收藏 / 复制 / 评分），视图已刷新')
      } catch (e) {
        new Notice('❌ 恢复失败：' + (e as Error).message)
      }
      
      fileInput.value = ''
    })
    
    // 打开备份文件夹
    new Setting(containerEl)
      .setName('📂 备份管理')
      .setDesc('打开仓库内的备份文件夹')
      .addButton(btn => btn
        .setButtonText('打开备份文件夹')
        .onClick(async () => {
          const folderPath = 'ForestBackups'
          const folder = this.app.vault.getAbstractFileByPath(folderPath)
          if (folder) {
            // 在文件浏览器中定位到该文件夹
            const { Platform } = await import('obsidian')
            // 使用 Obsidian 的文件浏览器打开
            const fileExplorer = (this.app as any).internalPlugins?.plugins?.['file-explorer']?.instance
            if (fileExplorer) {
              try {
                // 展开文件夹
                await fileExplorer.revealInFolder?.(folder)
              } catch (_) {
                // fallback: 显示提示
                new Notice(`备份文件夹位于：${folderPath}`)
              }
            } else {
              new Notice(`备份文件夹位于：${folderPath}`)
            }
          } else {
            new Notice('暂无备份文件夹，请先导出一份备份')
          }
        }))
    
    // 清理旧备份
    new Setting(containerEl)
      .setName('🧹 清理旧备份')
      .setDesc('只保留最近30个备份文件，删除更早的备份')
      .addButton(btn => btn
        .setButtonText('清理旧备份')
        .onClick(async () => {
          try {
            const { cleanupOldBackups } = await import('../components/MemoryEcoView/utils/forestBackup')
            await cleanupOldBackups(this.app)
            new Notice('✅ 已清理旧备份文件')
          } catch (e) {
            new Notice('❌ 清理失败：' + (e as Error).message)
          }
        }))

    // === 时光档案 · 阅读/停留 ===
    containerEl.createEl('h2', { text: '📖 时光档案 · 阅读/停留' })
    containerEl.createEl('p', {
      text: '各视图的停留时长只做本地聚合（view-dwell），供统计报告视图的「停留」卡与时光档案停留区使用；2026-11-10 起不再写入时光档案事件流，避免同一行为双写。日文件按下方保留天数自动裁剪。',
      cls: 'setting-item-description',
    })
    new Setting(containerEl)
      .setName('时光档案保留天数')
      .setDesc('事件日志（memory-logs）与视图停留（view-dwell）超期日文件统一自动裁剪，防止无限膨胀。默认 180 天。')
      .addText((t) =>
        t.setValue(String(this.plugin.settings.archiveRetentionDays ?? 180)).onChange(async (v) => {
          const n = Number(v)
          this.plugin.settings.archiveRetentionDays = Number.isFinite(n) && n > 0 ? Math.floor(n) : 180
          await saveSettings(this.plugin as any, this.plugin.settings)
          try { this.plugin.applyArchiveSettings?.() } catch (e) {
            /* ignore */
            swallow('settings/SettingTab:silent', e)
          }
        }),
      )

    // ===== 高亮块镜像（离线阅读包） =====
    containerEl.createEl('hr')
    containerEl.createEl('h3', { text: '🗂️ 高亮块镜像（离线阅读包）' })
    containerEl.createEl('p', {
      text: '库根「高亮块镜像/snapshot.json」是给外部阅读 App 的离线数据，本机与手机均可读取。以下为最近一次导出的情况。',
      attr: { style: 'color: var(--text-muted); font-size: 12px; margin: 4px 0 10px 0;' },
    })

    const fmtBytes = (n: number): string =>
      n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`
    const fmtChars = (n: number): string =>
      n >= 10000 ? `${(n / 10000).toFixed(1)} 万字` : `${n} 字`

    const infoSetting = new Setting(containerEl)
      .setName('📦 镜像状态')
      .setDesc('读取中…')

    const refreshMirrorInfo = async (): Promise<void> => {
      try {
        const adapter = this.app.vault.adapter
        const metaPath = normalizePath(`${SNAPSHOT_DIR}/${SNAPSHOT_META}`)
        const snapPath = normalizePath(`${SNAPSHOT_DIR}/${SNAPSHOT_FILE}`)
        const [metaExists, snapExists] = await Promise.all([adapter.exists(metaPath), adapter.exists(snapPath)])
        if (!snapExists) {
          infoSetting.setDesc('尚未导出离线包。点击下方「立即导出」生成。')
          return
        }
        let bytes = 0
        try {
          const st = await adapter.stat(snapPath)
          if (st) bytes = st.size
        } catch (e) {
          /* ignore */
          swallow('settings/SettingTab:silent', e)
        }
        let line = `体积 ${fmtBytes(bytes)}`
        if (metaExists) {
          try {
            const m = JSON.parse(await adapter.read(metaPath))
            const when = m.generatedAt ? new Date(m.generatedAt).toLocaleString('zh-CN') : '未知'
            line += ` · ${m.blockCount || 0} 块 / ${m.docCount || 0} 篇 / ${m.fileCount || 0} 文件`
            if (m.includeDocs) line += ` · 精简 ${fmtChars(m.excerptChars || 0)}`
            line += ` · 生成于 ${when}`
            if (m.tier === 'large') line += '（大体积：文档正文按需渲染）'
          } catch (e) {
            /* meta 损坏不阻断 */
            swallow('settings/SettingTab:silent', e)
          }
        } else {
          line += ' · 元数据缺失（重新导出一次即可补全）'
        }
        infoSetting.setDesc(line)
      } catch (e) {
        infoSetting.setDesc('读取镜像信息失败：' + (e as Error).message)
      }
    }

    infoSetting.addButton(btn => btn
      .setButtonText('立即导出')
      .onClick(async () => {
        const includeDocs = (this.plugin as any).settings?.snapshotIncludeDocs !== false
        const r = await publishSnapshot(this.plugin as any, { includeDocs })
        if (!r.ok) { new Notice('离线包导出失败：' + (r.error || '未知原因')); return }
        if (r.noData) {
          new Notice('当前没有可用的高亮块数据（插件可能仍在扫描），已保留上一份快照')
          await refreshMirrorInfo()
          return
        }
        new Notice(
          r.skipped
            ? `离线包无变化（${r.blockCount} 块 / ${r.docCount} 篇）`
            : `已导出：${r.blockCount} 块 / ${r.docCount} 篇 / ${(r.bytes / 1048576).toFixed(2)}MB`,
        )
        await refreshMirrorInfo()
      }))

    void refreshMirrorInfo()

  }

  private renderDiagnose(containerEl: HTMLElement): void {
    // === 诊断与自检 ===
    containerEl.createEl('h2', { text: '🔍 诊断与自检' })
    new Setting(containerEl)
      .setName('🔍 诊断 / 错误日志')
      .setDesc(`查看插件运行期收集到的错误（已收集 ${this.plugin.errorLog?.length ?? 0} 条）。排查「菜单打开失败」等被吞掉的错误时，复制报告发给我即可。`)
      .addButton(btn => btn.setButtonText('查看日志').onClick(() => {
        try { this.plugin.showDiagnosticModal() } catch (e) { new Notice('打开失败：' + (e as Error).message) }
      }))
      .addButton(btn => btn.setButtonText('清空').onClick(() => {
        try { this.plugin.errorLog = []; new Notice('已清空错误日志'); this.display() } catch (e) { new Notice('清空失败：' + (e as Error).message) }
      }))

    // === H9（2026-10-15）缓存占用：点一下就知道各数据文件多大，增长不再靠猜 ===
    {
      const storageSetting = new Setting(containerEl)
        .setName('💾 缓存占用')
        .setDesc('统计插件数据目录里各数据文件的大小（点「统计」刷新）。用来观察缓存是否在无限增长。')
      storageSetting.addButton(btn => btn
        .setButtonText('统计')
        .onClick(async () => {
          btn.setButtonText('统计中…')
          try {
            const { rows, total } = await collectDataDirStats(this.app, this.plugin)
            const top = rows.slice(0, 8).map(r => `${r.name} ${formatDataSize(r.size)}`).join(' · ')
            storageSetting.setDesc(`共 ${formatDataSize(total)}（前 8 项）：${top}`)
          } catch (e) {
            storageSetting.setDesc('统计失败：' + (e as Error).message)
          }
          btn.setButtonText('统计')
        }))
    }

    // === 健康状态徽标（轻量快速自检，打开设置页即时显示）===
    {
      const healthSetting = new Setting(containerEl)
        .setName('🟢 健康状态：检测中…')
        .setDesc('打开设置页时自动运行轻量自检（块索引 / 主题配置 / 动态数据 / 运行时错误），不读取仓库，开销极低。')
      const nameEl = healthSetting.nameEl as HTMLElement
      nameEl.style.fontWeight = '600'
      try {
        const res = quickSelfCheck(this.plugin as any)
        const sum = summarizeSelfCheck(res)
        const label = sum.status === 'ok' ? '🟢 健康状态：正常' : sum.status === 'warn' ? '🟡 健康状态：需注意' : '🔴 健康状态：异常'
        const extra = sum.warn || sum.error ? `（${sum.error} 错误 / ${sum.warn} 警告）` : ''
        healthSetting.setName(label + extra)
        nameEl.style.color = sum.status === 'ok'
          ? 'var(--text-success, #2e9e5b)'
          : sum.status === 'warn'
            ? 'var(--text-warning, #b9851f)'
            : 'var(--text-error, #c0392b)'
      } catch {
        healthSetting.setName('⚪ 健康状态：检测失败')
      }
    }

    // === 全面自检 ===
    new Setting(containerEl)
      .setName('🩺 全面自检')
      .setDesc('一键检测多个视图与功能（环境、块索引、当前文档渲染、记忆元数据、复习日志、质量快照、每日上限、质量分布、收藏评分、块存储分片、迁移状态、运行时错误），快速定位问题，支持一键复制报告。')
      .addButton(btn => btn.setButtonText('运行全面自检').onClick(() => {
        try { this.plugin.showSelfCheckModal() } catch (e) { new Notice('打开失败：' + (e as Error).message) }
      }))
      .addButton(btn => btn.setButtonText('一键修复').setWarning().onClick(async () => {
        const n = new Notice('正在全面修复…（重新扫描+重建缓存+清理孤儿数据）', 8000)
        try {
          await (this.plugin as any).rescanAllFiles()
          // 清理 orphan 记忆元数据（指向已删除块的元数据）
          const { getAnalyticsData, removeBlockData } = await import('../core/memory/analyticsStorage')
          const data = getAnalyticsData()
          if (data?.memoryMeta) {
            const blockIds = new Set(((this.plugin as any).blocks || []).map((b: any) => b.id).filter(Boolean))
            let removed = 0
            for (const id of Object.keys(data.memoryMeta)) {
              if (!blockIds.has(id)) { removeBlockData(id); removed++ }
            }
            if (removed > 0) new Notice(`清理了 ${removed} 条孤儿记忆元数据`)
          }
          n.hide()
          new Notice(`修复完成！已重建块索引${(this.plugin as any).blocks?.length ? '（共 ' + (this.plugin as any).blocks.length + ' 个块）' : ''}`)
        } catch (e) {
          n.hide()
          new Notice('修复失败：' + (e as Error).message)
        }
      }))

    // === 命令可见性（阶段 7 质量收紧）===
    containerEl.createEl('h2', { text: '⌨️ 命令可见性' })
    containerEl.createEl('p', {
      text: '按模块分组管理命令面板中的命令。取消勾选可隐藏该命令；隐藏后立即从命令面板移除，重新勾选需重启 Obsidian 后恢复。',
      attr: { style: 'color: var(--text-muted); margin: 0 0 8px;' }
    })
    this.renderCommandVisibility(containerEl)
  }

  private renderCommandVisibility(container: HTMLElement): void {
    const settings = this.plugin.settings
    if (!settings.hiddenCommands) settings.hiddenCommands = []
    const groups = ['采集', '组织', '复习', '检索', '维护']
    for (const group of groups) {
      const items = COMMAND_CATALOG.filter(c => c.group === group)
      if (items.length === 0) continue
      container.createEl('h3', { text: group, attr: { style: 'margin: 14px 0 4px; font-size: 14px;' } })
      for (const cmd of items) {
        const hidden = settings.hiddenCommands.includes(cmd.id)
        new Setting(container)
          .setName(cmd.name)
          .setDesc(cmd.id)
          .addToggle(t => t.setValue(!hidden).onChange(async (val) => {
            const cur = settings.hiddenCommands || []
            if (val) {
              settings.hiddenCommands = cur.filter(id => id !== cmd.id)
            } else {
              settings.hiddenCommands = cur.includes(cmd.id) ? cur : [...cur, cmd.id]
              try { (this.plugin.app as any).commands.removeCommand(cmd.id) } catch (e) {
                /* 忽略 */
                swallow('settings/SettingTab:silent', e)
              }
            }
            await saveSettings(this.plugin as any, settings)
          }))
      }
    }
  }
}