import { Modal, App, Editor, Notice } from 'obsidian'
import { useState } from 'react'
import ReactDOM from 'react-dom/client'
import { HighlightBlock, ThemeConfig } from '../types'
import { generateBlockId, blockToCallout, countCharacters, removeTagFromContent } from '../utils/helpers'
import { TagAutocompleteTextarea } from './TagAutocompleteTextarea'
import { TagQuickAdd } from './TagQuickAdd'
import { ThemeCombobox } from './ThemeCombobox'
import { BlockPreview } from './BlockPreview'
import { TagPreview } from './TagPreview'
import { TagRelatedBlocks } from './TagRelatedBlocks'
import { saveFileBlocksToCache } from '../core/storage'
import { emitHighlightChange } from '../services/changeBus'
import { markBlockWrite } from '../services/writeWindow'
import { getMemoryService } from '../services/memoryService'
import { ErrorBoundary } from './ErrorBoundary'
import { swallow } from '../utils/swallow'

interface AddBlockModalProps {
  app: App
  editor: Editor
  /** 初始正文：选区文本 / 光标所在段落文本 / 空（由 Modal 预先计算） */
  initialContent?: string
  /** 正文来源，用于顶部提示：selection=选区 / paragraph=光标段落 / new=空白新建 */
  sourceKind?: 'selection' | 'paragraph' | 'new'
  onClose: () => void
  /** 提交。返回 Promise：Modal 关闭前会 await，失败时保持打开让用户改后重试（而不是丢内容只报一句成功） */
  onSubmit: (block: HighlightBlock) => Promise<void>
  /** 初始主题：光标所在 callout 继承 → 上次用过 → 设置里的默认主题（见 Modal.detectInitialTheme） */
  initialTheme?: string
  /** 弹窗关闭后回调（提交与取消都会调用）：多段选择据此清除起点标记，使「取消后仍可重试」 */
  onAfterClose?: () => void
  themes: ThemeConfig[]
  allTags?: string[]
  tagColors?: Record<string, string>
  onCreateTheme: (name: string, color: string, templateId?: number) => Promise<{ success: boolean; message: string }>
  onUpdateThemeColor: (name: string, color: string) => void
  onUpdateThemeTemplate: (name: string, templateId: number | null) => void
  /** 高亮块库全部块，用于「包含标签的相关块」预览 */
  blocks: HighlightBlock[]
  /** 点击相关块跳转：filePath / lineNumber / blockId */
  onNavigate: (filePath: string, lineNumber: number, blockId: string) => void
}

function extractTagsFromContent(content: string): string[] {
  const out: string[] = []
  const re = /#[^\s#]+/g
  let m
  while ((m = re.exec(content)) !== null) out.push(m[0].replace(/^#/, ''))
  return out
}

function AddBlockModalContent({
  app,
  editor,
  initialContent = '',
  sourceKind = 'new',
  onClose,
  onSubmit,
  initialTheme = '',
  themes = [],
  allTags,
  tagColors = {},
  onCreateTheme,
  onUpdateThemeColor,
  onUpdateThemeTemplate,
  blocks,
  onNavigate
}: AddBlockModalProps) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState(initialContent)
  const [selectedTags, setSelectedTags] = useState<string[]>(() => initialContent ? extractTagsFromContent(initialContent) : [])
  // 主题初值不再是硬编码空串：光标所在 callout 继承 → 上次用过 → 设置默认主题
  const [theme, setTheme] = useState(initialTheme)
  /** 提交中：防止重复点击产生两个块 */
  const [submitting, setSubmitting] = useState(false)
  /** 提交失败原因：非空时在按钮上方显示，弹窗保持打开 */
  const [submitError, setSubmitError] = useState('')

  // 标签变更：chip 删除某个标签时，同步把正文里的 #标签 文本也剥离，
  // 否则 finalTags = union(selectedTags, contentTags) 会把正文里的标签合并回来，导致删不掉。
  const handleTagsChange = (next: string[]) => {
    const removed = selectedTags.filter(t => !next.some(n => n.toLowerCase() === t.toLowerCase()))
    if (removed.length > 0) {
      let c = content
      for (const t of removed) c = removeTagFromContent(c, t)
      setContent(c)
    }
    setSelectedTags(next)
  }

  const handleSubmit = async () => {
    if (!content.trim() || submitting) {
      return
    }

    // 标签：与预览一致（快速添加选择的 + 正文中内联输入的，合并去重）
    const tags = finalTags

    const newBlock: HighlightBlock = {
      id: generateBlockId(),
      content: content.trim(),
      title: title.trim() || undefined,
      theme: theme.trim() || undefined,
      tags,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      filePath: '',
      fileName: '',
      lineNumber: 0,
      copiedCount: 0,
      fileModifiedAt: 0,
      lastAccessedAt: null,
      lastModifiedAt: Date.now(),
      lastCopiedAt: null,
      isFavorite: false,
      referenceCount: 0,
      references: []
    }

    setSubmitting(true)
    setSubmitError('')
    try {
      await onSubmit(newBlock)
      onClose()
    } catch (e: any) {
      // 关键修复：原实现既不 await 也不 catch，而调用方立刻 close()，
      // 写盘失败会变成未处理的 Promise 拒绝，用户却只看到「创建成功」。
      // 现在保持弹窗打开 + 显示原因，让用户改内容后重试，不丢已填内容。
      setSubmitting(false)
      setSubmitError(e?.message || String(e))
    }
  }

  // 最终将写入文档的标签：快速选择的 + 正文中内联输入的，合并去重
  const finalTags = Array.from(new Set([...selectedTags, ...extractTagsFromContent(content)]))

  const fs = 14

  return (
    <div style={{
      padding: '16px',
      width: '100%',
      maxWidth: '500px',
      maxHeight: 'calc(100vh - 80px)',
      overflowY: 'auto',
      boxSizing: 'border-box',
      margin: '0 auto'
    }}>
      <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: '600', color: 'var(--text-normal)' }}>
        创建高亮块
      </h2>

      {/* 正文来源提示：段落模式下告知会把光标所在段落转为高亮块 */}
      {sourceKind === 'paragraph' && (
        <div style={{ margin: '0 0 14px 0', padding: '8px 10px', borderRadius: '8px', background: 'rgba(139,92,246,0.10)', border: '1px solid rgba(139,92,246,0.25)', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
          📄 已自动读取<b style={{ color: '#8b5cf6' }}>光标所在段落</b>作为正文（无需预先选中）。创建后该段落将被替换为高亮块，可在下方编辑。
        </div>
      )}
      {sourceKind === 'new' && (
        <div style={{ margin: '0 0 14px 0', padding: '8px 10px', borderRadius: '8px', background: 'var(--background-modifier-hover)', fontSize: '12px', color: 'var(--text-faint)', lineHeight: 1.6 }}>
          ✍️ 将在光标处新建高亮块，请在下方输入正文。
        </div>
      )}

      {/* 标题 */}
      <div style={{ marginBottom: '16px' }}>
        <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: '500', color: 'var(--text-muted)' }}>
          标题（可选）
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="输入标题..."
          style={{
            width: '100%',
            padding: '10px 12px',
            borderRadius: '8px',
            border: '1px solid var(--background-modifier-border)',
            backgroundColor: 'var(--background-secondary)',
            color: 'var(--text-normal)',
            fontSize: '14px',
            outline: 'none',
            boxSizing: 'border-box'
          }}
        />
      </div>

      {/* 主题：组合框（可输入/可建 + 行内颜色；样式模板已移至文档内「更多操作」） */}
      <div style={{ marginBottom: '16px' }}>
        <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: '500', color: 'var(--text-muted)' }}>
          主题（可选，唯一分组）
        </label>
        <ThemeCombobox
          themes={themes}
          value={theme}
          onChange={setTheme}
          onCreateTheme={onCreateTheme}
          onUpdateColor={onUpdateThemeColor}
          onUpdateTemplate={onUpdateThemeTemplate}
          showTemplate={false}
          showColorPicker={false}
          allowCreate={false}
        />
      </div>

      {/* 标签：快速添加（多选 + 筛选） */}
      <div style={{ marginBottom: '16px' }}>
        <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: '500', color: 'var(--text-muted)' }}>
          标签（可多选，快速添加）
        </label>
        <TagQuickAdd
          app={app}
          tags={selectedTags}
          onChange={handleTagsChange}
          allTags={allTags}
          tagColors={tagColors}
          isMobile={(app as any).isMobile}
        />
        {/* 标签预览：最终写入文档的标签 */}
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 4 }}>
            标签预览（保存后将写入文档）
          </div>
          <TagPreview tags={finalTags} tagColors={tagColors} />
        </div>
      </div>

      {/* 正文内容 */}
      <div style={{ marginBottom: '16px' }}>
        <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: '500', color: 'var(--text-muted)' }}>
          正文内容
          <span style={{ marginLeft: '8px', fontSize: '12px', fontWeight: 'normal', color: 'var(--text-faint)' }}>
            {countCharacters(content)} 字
          </span>
        </label>
        <TagAutocompleteTextarea
          app={app}
          value={content}
          onChange={setContent}
          placeholder="输入正文内容…（行尾用 # 添加标签，支持补全）"
          rows={4}
          autoGrow
          style={{
            width: '100%',
            padding: '10px 12px',
            borderRadius: '8px',
            border: '1px solid var(--background-modifier-border)',
            backgroundColor: 'var(--background-secondary)',
            color: 'var(--text-normal)',
            fontSize: '14px',
            outline: 'none',
            boxSizing: 'border-box',
            resize: 'vertical',
            fontFamily: 'var(--font-mono)',
            minHeight: '120px'
          }}
        />
      </div>

      {/* 预览区域 */}
      <div style={{ marginBottom: '16px' }}>
        <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: '500', color: 'var(--text-muted)' }}>
          预览
        </label>
        <div>
          <BlockPreview
            app={app}
            title={title}
            theme={theme}
            themes={themes}
            content={content}
          />
        </div>
      </div>

      {/* 包含标签的相关高亮块预览（默认折叠，降低模态高度） */}
      <div style={{ marginBottom: '16px' }}>
        <TagRelatedBlocks
          blocks={blocks}
          tags={finalTags}
          tagColors={tagColors}
          onNavigate={onNavigate}
          defaultCollapsed
        />
      </div>

      {/* 分隔线 */}
      <div style={{
        height: '1px',
        backgroundColor: 'var(--background-modifier-border)',
        marginBottom: '16px'
      }} />

      {/* 自动生成的元数据提示 */}
      <div style={{
        padding: '12px',
        backgroundColor: 'var(--background-modifier-hover)',
        borderRadius: '8px',
        marginBottom: '20px'
      }}>
        <p style={{ margin: '0 0 8px 0', fontSize: '12px', fontWeight: '500', color: 'var(--text-muted)' }}>
          以下信息将自动生成：
        </p>
        <ul style={{ margin: '0', paddingLeft: '20px', fontSize: '12px', color: 'var(--text-faint)' }}>
          <li>编号：自动生成（时间戳+随机字符）</li>
          <li>创建时间：当前时间</li>
          <li>修改时间：当前时间</li>
          <li>来源文档：当前文件</li>
          <li>复制次数：0</li>
          <li>字数统计：自动计算</li>
        </ul>
      </div>

      {/* 提交失败原因：非空时显示，弹窗保持打开供重试 */}
      {submitError && (
        <div style={{
          marginBottom: '12px', padding: '8px 10px', borderRadius: '8px',
          background: 'var(--background-modifier-error)', border: '1px solid var(--color-red)',
          fontSize: '12px', color: 'var(--color-red)', lineHeight: 1.6, wordBreak: 'break-word'
        }}>
          ⚠ 创建失败：{submitError}
        </div>
      )}

      {/* 按钮 */}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '8px' }}>
        <button
          onClick={onClose}
          disabled={submitting}
          style={{
            padding: '8px 16px',
            borderRadius: '8px',
            border: '1px solid var(--background-modifier-border)',
            backgroundColor: 'transparent',
            color: 'var(--text-normal)',
            fontSize: '14px',
            cursor: submitting ? 'not-allowed' : 'pointer',
            flex: 1,
            minWidth: '80px',
            minHeight: '44px'
          }}
        >
          取消
        </button>
        <button
          onClick={handleSubmit}
          disabled={!content.trim() || submitting}
          style={{
            padding: '8px 16px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: content.trim() && !submitting ? 'var(--color-accent)' : 'var(--background-modifier-border)',
            color: content.trim() && !submitting ? 'white' : 'var(--text-muted)',
            fontSize: '14px',
            cursor: content.trim() && !submitting ? 'pointer' : 'not-allowed',
            flex: 1,
            minWidth: '80px',
            minHeight: '44px'
          }}
        >
          创建高亮块
        </button>
      </div>
    </div>
  )}

/** 上次创建时用的主题（模块级记忆，跨弹窗实例）。补全「三级回退」的第 2 级。 */
let lastUsedTheme = ''

export class AddBlockModal extends Modal {
  editor: Editor
  private root: ReturnType<typeof ReactDOM.createRoot> | null = null
  private plugin: any
  /** 提交时替换的源范围：段落模式=段落行范围；选区模式=null（用 replaceSelection）；空白新建=null（光标插入） */
  private sourceRange: { from: any; to: any } | null = null
  private initialContent = ''
  private sourceKind: 'selection' | 'paragraph' | 'new' = 'new'
  /** 由调用方指定的正文行范围（1-based，含端点）；为空则按光标/选区推断 */
  private initialRange: { startLine: number; endLine: number } | null = null
  /** 弹窗关闭后回调（多段选择据此清起点，使取消后可重试） */
  private onAfterClose?: () => void
  /** 最近一次创建的可撤销记录（模块级：弹窗已关闭，撤销入口在 Notice 上） */
  private static lastCreated: {
    plugin: any
    editor: Editor
    blockId: string
    /** 插入的 callout 文本（用于按行数回滚） */
    callout: string
    /** 插入区间的起始位置 */
    from: any
    /** 被替换掉的原文（撤销时写回） */
    original: string
  } | null = null

  constructor(plugin: any, editor: Editor, onAfterClose?: () => void, initialRange?: { startLine: number; endLine: number }) {
    super(plugin.app)
    this.plugin = plugin
    this.editor = editor
    this.onAfterClose = onAfterClose
    // 指定行范围（矿脉「一键摘」用）：打开时直接按这段取正文，提交时替换这段，
    // 与"光标所在段落"共用同一套替换逻辑，只是范围由调用方给出而非光标推断。
    this.initialRange = initialRange ?? null
  }

  /**
   * 计算初始正文与来源：
   * 1) 有选区 → 用选区文本（提交时 replaceSelection 替换选区，保持原行为）
   * 2) 无选区 → 取光标所在「段落」（相邻非空行，遇空行/文首文末为界），记录范围，提交时整段替换
   *    （移动端选中不便，直接把光标放进段落即可创建）
   * 3) 段落为空/光标在引用或已有 callout 行（行首 >）→ 空白新建，光标处插入
   */
  /**
   * 边界保护：把不该被 callout 化的选区拦下来。
   *
   * 原实现对选区不做任何校验，三种情况会产出畸形文档：
   *   · 选区落在 frontmatter 内 → 产出 `> ---\n> key: val` 这种坏 callout；
   *   · 选区落在代码块（``` 围栏）内 → 代码被 callout 化，代码块失效；
   *   · 选区里已经含 `> [!highlight-x]` → 把已有高亮块整个吃掉。
   * 命中即拒绝并说明原因，而不是静默写坏数据。
   */
  private validateSelection(): string {
    const ed = this.editor
    const sel = ed.getSelection()
    const from = ed.getCursor('from')

    // ① 代码块围栏（``` / ~~~）：数文首到选区起点的围栏数量，奇数说明在块内
    const upto = ed.getRange({ line: 0, ch: 0 }, from)
    const fences = (upto.match(/^\s*(?:```|~~~)/gm) || []).length
    if (fences % 2 === 1) {
      return '选区在代码块内。请先把代码块排除在外，或把光标移到普通段落再创建。'
    }

    // ② frontmatter：文首 --- 到下一个 --- 之间
    if (ed.getLine(0).trim() === '---') {
      let close = -1
      for (let i = 1; i < ed.lineCount(); i++) {
        if (ed.getLine(i).trim() === '---') { close = i; break }
      }
      if (close > 0 && from.line <= close) {
        return '选区在 frontmatter（属性区）内，无法转为高亮块。'
      }
    }

    // ③ 选区已含 callout 头：会把已有高亮块整个吃掉
    if (sel && /^\s*>\s*\[!highlight/m.test(sel)) {
      return '选区里已经含有高亮块（> [!highlight]），继续会把它整体覆盖。请改选普通文本。'
    }
    return ''
  }

  /**
   * 主题三级回退：光标/选区所在 callout 继承 → 上次用过 → 设置里的默认主题。
   *
   * 原实现 `useState('')` 恒为空，用户每次创建都得从头选主题；而 settings.defaultTheme
   * 虽在 types / storage 里声明并落盘，却全仓无任何读取处（僵尸配置），两处默认值还互相矛盾。
   */
  private detectInitialTheme(): string {
    const ed = this.editor
    const cur = ed.getCursor('from')
    // 向上找最近的高亮块 callout 头（最多回溯 80 行）
    for (let i = cur.line; i >= 0 && i >= cur.line - 80; i--) {
      const m = /^\s*>\s*\[!highlight(?:-([^\]]+))?\]/.exec(ed.getLine(i))
      if (m) {
        const th = (m[1] || '').trim()
        if (th) return th
      }
    }
    if (lastUsedTheme) return lastUsedTheme
    return (this.plugin.settings?.defaultTheme || '').trim()
  }

  /**
   * 最近一次是否真的创建了高亮块（供调用方判断"用户是提交了还是取消了"）。
   * 矿脉的「已摘不再推」依赖它：只有真的落了块，才把该段标记为已摘。
   */
  static wasCreated(): boolean {
    return Boolean(AddBlockModal.lastCreated?.blockId)
  }

  private computeSource() {
    if (this.initialRange) {
      this.computeSourceFromRange()
      return
    }
    const editor = this.editor
    const selection = editor.getSelection()
    if (selection) {
      this.initialContent = selection
      this.sourceKind = 'selection'
      this.sourceRange = null
      return
    }
    const cursor = editor.getCursor()
    const curLineText = editor.getLine(cursor.line)
    // 光标在引用/callout 行（行首 >）时不吃段落，避免破坏已有高亮块，退回空白新建
    if (curLineText.trimStart().startsWith('>') || curLineText.trim() === '') {
      this.initialContent = ''
      this.sourceKind = 'new'
      this.sourceRange = null
      return
    }
    // 向上/向下扩展到空行或引用行为界
    const lineCount = editor.lineCount()
    let startLine = cursor.line
    let endLine = cursor.line
    const isBoundary = (t: string) => t.trim() === '' || t.trimStart().startsWith('>')
    while (startLine > 0 && !isBoundary(editor.getLine(startLine - 1))) startLine--
    while (endLine < lineCount - 1 && !isBoundary(editor.getLine(endLine + 1))) endLine++
    const lines: string[] = []
    for (let i = startLine; i <= endLine; i++) lines.push(editor.getLine(i))
    const paragraph = lines.join('\n').trim()
    if (paragraph) {
      this.initialContent = paragraph
      this.sourceKind = 'paragraph'
      this.sourceRange = {
        from: { line: startLine, ch: 0 },
        to: { line: endLine, ch: editor.getLine(endLine).length }
      }
    } else {
      this.initialContent = ''
      this.sourceKind = 'new'
      this.sourceRange = null
    }
  }

  /** 按调用方指定的行范围取正文（矿脉一键摘）：同样只吃普通正文，不碰引用/代码/frontmatter */
  private computeSourceFromRange() {
    const editor = this.editor
    const lineCount = editor.lineCount()
    const start = Math.max(0, Math.min(lineCount - 1, this.initialRange!.startLine - 1))
    const end = Math.max(0, Math.min(lineCount - 1, this.initialRange!.endLine - 1))
    const lines: string[] = []
    for (let i = start; i <= end; i++) lines.push(editor.getLine(i))
    const text = lines.join('\n').trim()
    // 引用行 / 空内容一律退回空白新建，避免把已有高亮块或空行吃掉
    if (!text || lines.some(l => l.trimStart().startsWith('>'))) {
      this.initialContent = ''
      this.sourceKind = 'new'
      this.sourceRange = null
      return
    }
    this.initialContent = text
    this.sourceKind = 'paragraph'
    this.sourceRange = {
      from: { line: start, ch: 0 },
      to: { line: end, ch: editor.getLine(end).length },
    }
  }

  /** 指定行范围的边界校验（对应 validateSelection，只是对象从选区换成行范围） */
  private validateRange(): string {
    const ed = this.editor
    const start = Math.max(0, this.initialRange!.startLine - 1)
    if (ed.getLine(0)?.trim() === '---') {
      let close = -1
      for (let i = 1; i < ed.lineCount(); i++) {
        if (ed.getLine(i).trim() === '---') { close = i; break }
      }
      if (close > 0 && start <= close) return '所选范围在 frontmatter（属性区）内，无法转为高亮块。'
    }
    const upto = ed.getRange({ line: 0, ch: 0 }, { line: start, ch: 0 })
    const fences = (upto.match(/^\s*(?:```|~~~)/gm) || []).length
    if (fences % 2 === 1) return '所选范围在代码块内，无法转为高亮块。'
    return ''
  }

  async onOpen() {
    const { contentEl } = this
    contentEl.empty()

    // 边界校验先于一切：命中就拒绝打开，别让用户填完表单才发现选区不能用
    const invalid = this.initialRange ? this.validateRange() : this.validateSelection()
    if (invalid) {
      new Notice(invalid, 6000)
      this.close()
      return
    }

    this.computeSource()
    const initialTheme = this.detectInitialTheme()

    const themes = await this.buildThemes()
    const allTags = this.plugin.getEditorAvailableTags ? this.plugin.getEditorAvailableTags() : []
    const tagColors = this.plugin.settings?.tagColors || {}

    this.root = ReactDOM.createRoot(contentEl)
    this.root.render(
      <ErrorBoundary fallback="新建高亮块面板加载出错">
        <AddBlockModalContent
          app={this.app}
          editor={this.editor}
          initialContent={this.initialContent}
          sourceKind={this.sourceKind}
          initialTheme={initialTheme}
          onClose={() => this.close()}
          onSubmit={(block) => this.handleSubmit(block)}
          onAfterClose={() => this.onAfterClose?.()}
          themes={themes}
          allTags={allTags}
          tagColors={tagColors}
          blocks={this.plugin.blocks}
          onNavigate={(filePath, lineNumber, blockId) => this.plugin.openFileAtLine(filePath, lineNumber, blockId)}
          onCreateTheme={(name, color, templateId) => this.plugin.createTheme(name, color, templateId)}
          onUpdateThemeColor={(name, color) => this.plugin.updateThemeColor(name, color)}
          onUpdateThemeTemplate={(name, templateId) => this.plugin.updateThemeSkin(name, 'doc', templateId)}
        />
      </ErrorBoundary>
    )
  }

  onClose() {
    if (this.root) {
      this.root.unmount()
      this.root = null
    }
    // 关闭回调（提交与取消都会走到）：多段选择据此清除起点标记，
    // 使「在弹窗里点取消」之后仍可重新完成这次多段选择，而不是起点已被清掉。
    this.onAfterClose?.()
  }

  /** 主题候选 = settings.themes（唯一权威源）。
   *  库内 callout 实际用过的「野主题」由启动时 reconcileOrphanThemes 一次性并入设置，
   *  此处不再扫描文档动态发现，确保所有界面只从已登记主题中选择。 */
  private async buildThemes(): Promise<ThemeConfig[]> {
    return ((this.plugin.settings?.themes || []) as ThemeConfig[]).slice()
  }

  private async handleSubmit(block: HighlightBlock) {
    const file = this.app.workspace.getActiveFile()

    if (file) {
      block.filePath = file.path
      block.fileName = file.name
    }

    const now = Date.now()

    const newBlock: HighlightBlock = {
      ...block,
      createdAt: now,
      updatedAt: now,
      copiedCount: 0,
      isFavorite: false,
      referenceCount: 0,
      lastCopiedAt: null,
      lastAccessedAt: null,
      fileModifiedAt: now
    }

    const callout = blockToCallout(newBlock)
    // 记录原文与插入起点，供撤销写回
    const original = this.sourceRange
      ? this.editor.getRange(this.sourceRange.from, this.sourceRange.to)
      : this.editor.getSelection()

    if (this.sourceRange) {
      // 段落模式：把光标所在段落整体替换为高亮块 callout
      this.editor.replaceRange(callout, this.sourceRange.from, this.sourceRange.to)
    } else {
      // 选区模式（替换选区）或空白新建（光标处插入）
      this.editor.replaceSelection(callout)
    }

    // 主题记忆：下次创建时作为第 2 级回退（省掉重复选择）
    if (newBlock.theme) lastUsedTheme = newBlock.theme

    // 选中新块：原实现 replaceSelection 后不定位，用户失去「我刚创建了什么」的视觉锚点。
    // 这里把选区落到刚插入的 callout 首行，视线自然跟过去。
    try {
      const firstLine = this.editor.getCursor('from')
      const headLine = this.editor.getLine(firstLine.line)
      if (headLine.includes('[!highlight')) {
        const lastLine = firstLine.line + callout.split('\n').length - 1
        this.editor.setSelection(
          { line: firstLine.line, ch: 0 },
          { line: lastLine, ch: this.editor.getLine(lastLine).length }
        )
      }
    } catch (e) {
      /* 选区失败不影响创建结果 */
      swallow('components/AddBlockModal:silent', e)
    }

    // 记录可撤销信息（静态：弹窗即将关闭，撤销入口在 Notice 上）
    AddBlockModal.lastCreated = {
      plugin: this.plugin,
      editor: this.editor,
      blockId: newBlock.id,
      callout,
      from: this.sourceRange ? this.sourceRange.from : null,
      original: original || ''
    }

    // 乐观地把新块立即加入内存索引，消除「刚创建时 showCalloutMenu 因 this.blocks 尚未含该块而报无法定位」的时序间隙。
    // 注意：此处【不能】同步调用 refreshViews()（= scanBlocks 全量扫描，此刻编辑器改动尚未落盘、磁盘读不到新块，
    // 反而会把刚 push 的块冲掉，反而拉长定位失效窗口）。文件落盘后 vault 的 modify 事件（debounceRefresh ~600ms）
    // 会自动增量重扫该文件并再次持久化，无需在此全量重扫。
    this.plugin.blocks = [...this.plugin.blocks, newBlock]
    // 只写该文件分片，立即持久化新块（避免全量重写所有分片；亦防 modify 事件罕见丢失）
    try { await saveFileBlocksToCache(this.plugin.blocks, newBlock.filePath) } catch (e) {
      /* 忽略，600ms 重扫会兜底 */
      swallow('components/AddBlockModal:silent', e)
    }
    // 广播变更：订阅方（main）统一刷视图，不触发全量扫描（HB-04/06）。
    // 旧实现直接调 updateViews，不可见视图会被跳过且只记 pending，需交互才补刷。
    // 同时标记写回窗口：紧随其后的 vault.modify 是我们自己造成的，别在 500ms 后整树 churn 一次。
    try { markBlockWrite(newBlock.filePath) } catch (_) {
      /* 忽略 */
      swallow('components/AddBlockModal:silent', _)
    }
    try {
      emitHighlightChange({ kind: 'create', blockIds: [newBlock.id], filePath: newBlock.filePath, source: 'AddBlockModal' })
    } catch (_) {
      /* 广播失败仍保留乐观更新结果 */
      swallow('components/AddBlockModal:silent', _)
    }

    // 记录「新建」实质交互（fire-and-forget，静默降级）
    getMemoryService()?.append('collect', newBlock.id, `新建了《${newBlock.title || newBlock.content.slice(0, 12)}》`)

    // 成功提示 + 5 秒撤销入口（对齐收件箱采集的撤销能力）
    const notice = new Notice('高亮块创建成功！')
    const undoBtn = notice.noticeEl.createEl('button', { text: '撤销' })
    undoBtn.style.cssText =
      'margin-left:8px;cursor:pointer;font-size:12px;' +
      'padding:2px 8px;border-radius:4px;border:1px solid var(--background-modifier-border);' +
      'background:transparent;color:var(--text-normal)'
    let undone = false
    undoBtn.addEventListener('click', () => {
      if (undone) return
      undone = true
      try { this.undoLastCreate() } catch (e) {
        /* 撤销失败只提示，不抛 */
        swallow('components/AddBlockModal:silent', e)
      }
      notice.hide()
    })
  }

  /** 撤销最近一次创建：把 callout 换回原文，并从内存索引移除该块 */
  private undoLastCreate() {
    const rec = AddBlockModal.lastCreated
    if (!rec) {
      new Notice('没有可撤销的创建记录')
      return
    }
    const ed = rec.editor
    if (rec.from) {
      // 段落模式：按行数整段替换回原文
      const start = rec.from
      const calloutLines = rec.callout.split('\n').length
      const endLine = Math.min(start.line + calloutLines - 1, ed.lineCount() - 1)
      ed.replaceRange(
        rec.original,
        { line: start.line, ch: 0 },
        { line: endLine, ch: ed.getLine(endLine).length }
      )
    } else {
      // 选区/新建模式：光标此刻停在插入内容末尾，往回数 callout 行数定位起点
      const cur = ed.getCursor('from')
      const calloutLines = rec.callout.split('\n').length
      const startLine = Math.max(0, cur.line - (calloutLines - 1))
      ed.replaceRange(
        rec.original,
        { line: startLine, ch: 0 },
        { line: cur.line, ch: ed.getLine(cur.line).length }
      )
    }
    // 从内存索引移除（磁盘会在 debounce 重扫时对齐）
    if (rec.plugin?.blocks) {
      rec.plugin.blocks = rec.plugin.blocks.filter((b: HighlightBlock) => b.id !== rec.blockId)
    }
    try {
      emitHighlightChange({ kind: 'delete', blockIds: [rec.blockId], source: 'AddBlockModal.undo' })
    } catch (_) {
      /* 忽略 */
      swallow('components/AddBlockModal:silent', _)
    }
    AddBlockModal.lastCreated = null
    new Notice('已撤销创建')
  }
}
