import { useState, useEffect } from 'react'
import { App } from 'obsidian'
import { HighlightBlock, ThemeConfig } from '../types'
import { countCharacters, removeTagFromContent } from '../utils/helpers'
import { TagAutocompleteTextarea } from './TagAutocompleteTextarea'
import { TagQuickAdd } from './TagQuickAdd'
import { ThemeCombobox } from './ThemeCombobox'
import { BlockPreview } from './BlockPreview'
import { TagPreview } from './TagPreview'
import { TagRelatedBlocks } from './TagRelatedBlocks'
import { hasUserTitle, deriveFallbackTitle } from '../core/blockTitle'

interface Props {
  app: App
  block: HighlightBlock
  onClose: () => void
  onSave: (blockId: string, content: string, tags: string[], note?: string, theme?: string, title?: string) => void
  isMobile?: boolean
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

// 打开编辑时，把仅存于内存 block.tags、文档里还没有原生行的旧标签，
// 补成正文结尾的原生 #标签 行（既可见，也在保存时一并迁移进文档）
function seedTagsIntoContent(block: HighlightBlock): string {
  const existing = new Set(
    (block.content.match(/#[^\s#]+/g) || []).map(t => t.slice(1).toLowerCase())
  )
  const missing = (block.tags || []).filter(t => !existing.has(t.toLowerCase()))
  if (missing.length === 0) return block.content
  const tail = missing.map(t => '#' + t).join(' ')
  return block.content.trim() ? block.content.trim() + '\n' + tail : tail
}

export function EditBlockModal({ app, block, onClose, onSave, isMobile = false, themes, allTags, tagColors = {}, onCreateTheme, onUpdateThemeColor, onUpdateThemeTemplate, blocks, onNavigate }: Props) {
  const [content, setContent] = useState(() => seedTagsIntoContent(block))
  const [note, setNote] = useState(block.note || '')
  const [theme, setTheme] = useState(block.theme || '')
  // 输入框只预填「用户真正设过的标题」。block.title 可能是扫描层用正文首行兜底的派生值，
  // 预填进去会让用户随手保存就把兜底值固化成真标题（之后再也分不清有没有设过标题）。
  const [title, setTitle] = useState(() => (hasUserTitle(block) ? (block.title || '') : ''))
  const [selectedTags, setSelectedTags] = useState<string[]>(() => (block.tags || []).slice())

  useEffect(() => {
    setContent(seedTagsIntoContent(block))
    setNote(block.note || '')
    setTheme(block.theme || '')
    setTitle(hasUserTitle(block) ? (block.title || '') : '')
  }, [block])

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

  const handleSave = () => {
    // 标签：与预览一致（快速添加选择的 + 正文中内联输入的，合并去重）
    onSave(block.id, content, finalTags, note || undefined, theme || undefined, title || undefined)
    onClose()
  }

  // 最终将写入文档的标签：快速选择的 + 正文中内联输入的，合并去重
  const contentTags = (content.match(/#[^\s#]+/g) || [])
    .map(t => t.slice(1).trim())
    .filter(Boolean)
  const finalTags = Array.from(new Set([...selectedTags, ...contentTags]))

  const wordCount = countCharacters(content)
  const fs = isMobile ? 15 : 14
  const lfs = isMobile ? 14 : 13
  const pad = isMobile ? 12 : 10
  const gap = isMobile ? 12 : 10

  // ═══ 共用输入样式 ═══
  const inputBase: React.CSSProperties = {
    width: '100%', padding: `${pad}px`, borderRadius: 8,
    border: '1px solid var(--background-modifier-border)',
    background: 'var(--background-secondary)', color: 'var(--text-normal)',
    fontSize: fs, outline: 'none', boxSizing: 'border-box',
  }

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: isMobile ? 16 : 24 }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background: 'var(--background-primary)', borderRadius: isMobile ? 12 : 8, padding: isMobile ? 20 : 24, width: '100%', maxWidth: isMobile ? '100%' : 560, maxHeight: '90vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>

        {/* 标题栏 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isMobile ? 16 : 20, borderBottom: '1px solid var(--background-modifier-border)', paddingBottom: isMobile ? 12 : 16 }}>
          <h2 style={{ fontSize: isMobile ? 18 : 16, fontWeight: 600, margin: 0, color: 'var(--text-normal)' }}>编辑高亮块</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: isMobile ? 10 : 8, borderRadius: 6, color: 'var(--text-muted)', minWidth: isMobile ? 44 : 'auto', minHeight: isMobile ? 44 : 'auto' }}>
            <svg width={isMobile ? 24 : 20} height={isMobile ? 24 : 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* 主题 — 组合框（可输入/可建 + 行内颜色；样式模板已移至文档内「更多操作」） */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>主题</label>
        <div style={{ marginBottom: 16 }}>
          <ThemeCombobox
            themes={themes}
            value={theme}
            onChange={setTheme}
            onCreateTheme={onCreateTheme}
            onUpdateColor={onUpdateThemeColor}
            onUpdateTemplate={onUpdateThemeTemplate}
            isMobile={isMobile}
            showTemplate={false}
            showColorPicker={false}
            allowCreate={false}
          />
        </div>

        {/* 标签 — 快速添加（多选 + 筛选） */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>标签</label>
        <div style={{ marginBottom: 16 }}>
          <TagQuickAdd app={app} tags={selectedTags} onChange={handleTagsChange} allTags={allTags} tagColors={tagColors} isMobile={isMobile} />
          {/* 标签预览：最终写入文档的标签 */}
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 4 }}>
              标签预览（保存后将写入文档）
            </div>
            <TagPreview tags={finalTags} tagColors={tagColors} />
          </div>
        </div>

        {/* 标题 */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>标题（可选）</label>
        <input type="text" value={title} onChange={e => setTitle(e.target.value)} style={{ ...inputBase, marginBottom: 16 }} placeholder="输入标题..." />

        {/* 正文内容 — 带字数统计 */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>
          正文内容
          <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 'normal', color: 'var(--text-faint)' }}>{wordCount} 字</span>
        </label>
        <TagAutocompleteTextarea app={app} value={content} onChange={setContent}
          style={{ ...inputBase, minHeight: isMobile ? 200 : 150, resize: 'vertical', fontFamily: 'var(--font-monospace)', marginBottom: 16 }}
          placeholder="输入高亮内容…（行尾用 # 添加标签，支持补全）" autoFocus />

        {/* 实时预览 */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>预览</label>
        <div style={{ marginBottom: 16 }}>
          {/* 预览要与真实卡片一致：标题留空时，卡片会用正文首行兜底，预览也跟着显示兜底值 */}
          <BlockPreview app={app} title={title || deriveFallbackTitle(content)} theme={theme} themes={themes} content={content} />
        </div>

        {/* 包含标签的相关高亮块预览（默认折叠，降低模态高度） */}
        <div style={{ marginBottom: 16 }}>
          <TagRelatedBlocks
            blocks={blocks}
            tags={finalTags}
            excludeBlockId={block.id}
            tagColors={tagColors}
            onNavigate={onNavigate}
            defaultCollapsed
          />
        </div>

        {/* 备注（可选） */}
        <label style={{ display: 'block', fontSize: lfs, fontWeight: 600, color: 'var(--text-normal)', marginBottom: 8 }}>
          备注（可选）
          <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 'normal', color: 'var(--text-faint)' }}>仅本地可见，不会写入文档</span>
        </label>
        <textarea value={note} onChange={e => setNote(e.target.value)}
          style={{ ...inputBase, minHeight: isMobile ? 80 : 60, resize: 'vertical', marginBottom: 24 }}
          placeholder="添加备注..." />

        {/* 按钮 */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap }}>
          <button onClick={onClose}
            style={{ padding: `${pad}px 20px`, borderRadius: 8, border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)', color: 'var(--text-normal)', fontSize: fs, fontWeight: 600, cursor: 'pointer', minWidth: isMobile ? 44 : 'auto', minHeight: isMobile ? 44 : 'auto' }}>
            取消
          </button>
          <button onClick={handleSave}
            style={{ padding: `${pad}px 20px`, borderRadius: 8, border: 'none', background: 'var(--color-accent)', color: 'white', fontSize: fs, fontWeight: 600, cursor: 'pointer', minWidth: isMobile ? 44 : 'auto', minHeight: isMobile ? 44 : 'auto' }}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
