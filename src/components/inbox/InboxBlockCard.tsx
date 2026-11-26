import React, { useMemo, useState } from 'react'
import { HighlightBlock } from '../../types'
import { safeTags, safeTheme } from '../../core/schemaGuards'
import { countTextChars, formatInboxAgo, normalizeInboxTs, type InboxScope } from '../../core/inboxService'

export interface ThemeOption {
  name: string
  color: string
}

/** 主题胶囊默认展示数量：HZ-36 要求「2 个高频常驻 + 其余进更多」。
 *  排序由 InboxModal 按「当前列表里该主题被用了多少次」倒序后传入，所以前 2 个就是真高频。 */
const VISIBLE_THEME_CHIPS = 2

/** 卡片 props 收口为单对象（散 prop ≥10 铁律），调用处统一 `<InboxBlockCard fm={{...}} />` */
export interface InboxCardProps {
  block: HighlightBlock
  idx: number
  total: number
  themes: ThemeOption[]
  suggestedTags: string[]
  expanded: boolean
  doneNote?: string | null
  skipped: boolean
  scope: InboxScope
  onToggleExpand: () => void
  onAssignTheme: (theme: string) => void
  onAddTag: (tag: string) => void
  onOpenThemeManagement: () => void
  onJump: () => void
  onEdit: () => void
  onSkip: () => void
  onMoveToInbox: () => void
}

function snippet(text: string, max = 220): { shown: string; overflow: boolean } {
  if (text.length <= max) return { shown: text, overflow: false }
  let cut = text.slice(0, max)
  const lastPunc = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('\n'), cut.lastIndexOf('！'), cut.lastIndexOf('？'))
  if (lastPunc > max * 0.5) cut = cut.slice(0, lastPunc + 1)
  return { shown: cut, overflow: true }
}

export function InboxBlockCard({ fm }: { fm: InboxCardProps }) {
  const {
    block, idx, total, themes, suggestedTags, expanded,
    doneNote, skipped, scope,
    onToggleExpand, onAssignTheme, onAddTag, onOpenThemeManagement,
    onJump, onEdit, onSkip, onMoveToInbox,
  } = fm

  const [tagDraft, setTagDraft] = useState('')
  // HZ-36 残项（2026-10-28 复核补）：常用标签默认就摆出来，点一下即加 —— 原先要先聚焦输入框才显示，
  // 结果「添加标签只能手打」的观感没变。
  const showTagSuggest = suggestedTags.length > 0
  const [showAllThemes, setShowAllThemes] = useState(false)
  /** 添加标签区默认折叠（HB-22）：收件箱主操作是分配主题，标签次要 */
  const [tagOpen, setTagOpen] = useState(false)

  const content = typeof block?.content === 'string' ? block.content : String(block?.content ?? '')
  const { shown, overflow } = useMemo(() => snippet(content), [content])
  const isLong = content.length > 220

  const tags = safeTags(block)
  const theme = safeTheme(block)
  const chars = countTextChars(content)
  const ago = formatInboxAgo(normalizeInboxTs((block as any)?.createdAt))
  const fileName = block?.fileName || (typeof block?.filePath === 'string' ? block.filePath.split('/').pop() : '') || '（未知文件）'

  const submitTag = () => {
    const t = tagDraft.trim().replace(/^#/, '')
    if (!t) return
    onAddTag(t)
    setTagDraft('')
  }

  return (
    <div className={'hb-inbox-card' + (skipped ? ' hb-inbox-card--skipped' : '')}>
      <div className="hb-inbox-card__top">
        <span className="hb-inbox-card__idx">
          {idx + 1}
          <span className="hb-inbox-card__idxsep">/</span>
          {total}
        </span>
        <div className="hb-inbox-card__pills">
          <span className="hb-inbox-pill" title={block?.filePath || ''}>{fileName}</span>
          <span className="hb-inbox-pill">{ago}</span>
          <span className="hb-inbox-pill">{chars} 字</span>
          {skipped && <span className="hb-inbox-pill hb-inbox-pill--skip">⏭ 稍后</span>}
        </div>
      </div>

      <div className="hb-inbox-card__title" title={block?.title || ''}>
        {block?.title || content.slice(0, 40) || '（无标题）'}
      </div>

      <div className={'hb-inbox-card__body' + (expanded ? ' hb-inbox-card__body--expanded' : '')}>
        {expanded ? content || '（空内容）' : shown || '（空内容）'}
      </div>

      {(overflow || isLong) && (
        <button className="hb-inbox-link" onClick={onToggleExpand}>
          {expanded ? '收起 ▲' : `展开（${chars} 字）▼`}
        </button>
      )}

      {tags.length > 0 && (
        <div className="hb-inbox-card__tags">
          {tags.map((t, i) => (
            <span key={`${t}-${i}`} className="hb-inbox-tagchip">#{t}</span>
          ))}
        </div>
      )}

      {doneNote && <div className="hb-inbox-donenote">✅ {doneNote}</div>}

      {/* 分配主题：已有主题一键分配（数字键 1-9）+ 新建主题并分配 */}
      <div className="hb-inbox-section">
        <div className="hb-inbox-section__head">
          <span className="hb-inbox-section__title">分配到主题</span>
          <span className="hb-inbox-section__tip">
            {theme ? `当前：${theme || '（无主题）'}` : '当前无主题'}
          </span>
        </div>
        <div className="hb-inbox-theme-list">
          {/* HZ-36：默认只展示前 2 个（按使用频次排序后传入），其余收进「更多」。 */}
          {(showAllThemes ? themes : themes.slice(0, VISIBLE_THEME_CHIPS)).map((t, i) => (
            <button
              key={t.name}
              className={'hb-inbox-themechip' + (theme === t.name ? ' is-current' : '')}
              style={{ borderColor: t.color, color: t.color }}
              onClick={() => onAssignTheme(t.name)}
            >
              {/* 只给前 9 个标数字键；更靠后的主题仍可点击，只是没有快捷键 */}
              {i < 9 && <span className="hb-inbox-themechip__key">{i + 1}</span>}
              <span className="hb-inbox-themechip__dot" style={{ background: t.color }} />
              {t.name}
            </button>
          ))}
          {themes.length > VISIBLE_THEME_CHIPS && (
            <button
              className="hb-inbox-themechip"
              style={{ borderStyle: 'dashed', opacity: showAllThemes ? 1 : 0.85 }}
              onClick={() => setShowAllThemes((v) => !v)}
              title={showAllThemes ? '收起为前 2 个高频主题' : `展开其余 ${themes.length - VISIBLE_THEME_CHIPS} 个主题`}
            >
              {showAllThemes ? '收起 ▲' : `更多 ${themes.length - VISIBLE_THEME_CHIPS} ▼`}
            </button>
          )}
          {themes.length === 0 && <span className="hb-inbox-hint">还没有任何主题</span>}
          {/* HB-25（原「收件箱 · 模态页面优化」）：原来「没有合适的主题？去主题管理新建」独占一行
              （≈40px），和主题 chips 说的是同一件事。收进 chips 末尾当虚线 chip，主题区少一行。 */}
          <button
            className="hb-inbox-themechip"
            style={{ borderStyle: 'dashed', opacity: 0.85 }}
            onClick={onOpenThemeManagement}
            title="没有合适的主题？去主题管理新建一个，再回来分配"
          >
            ＋ 新建主题
          </button>
        </div>
      </div>

      {/* 添加标签（HB-22，2026-11-12：默认折叠。收件箱的主操作是「分配主题」，
          标签是次要动作；原来连同输入框 + 8 个常用标签常驻 ≈200px，
          把底部「上一张 / 下一张」挤出视口。折叠后标题行显示已有标签摘要，点开才占地。） */}
      <div className="hb-inbox-section">
        <button
          type="button"
          className="hb-inbox-section__head hb-inbox-section__head--btn"
          onClick={() => setTagOpen((v) => !v)}
          aria-expanded={tagOpen}
        >
          <span className="hb-inbox-section__title">{tagOpen ? '▾' : '▸'} 添加标签</span>
          <span className="hb-inbox-section__tip">
            {tags.length > 0
              ? `已有 ${tags.length} 个：${tags.slice(0, 3).map((t) => '#' + t).join(' ')}${tags.length > 3 ? ' …' : ''}`
              : '点开可加标签'}
          </span>
        </button>
        {tagOpen && (<>
        <div className="hb-inbox-inline">
          <input
            className="hb-inbox-input"
            value={tagDraft}
            placeholder="输入标签后回车，如：待读"
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitTag() } }}
          />
          <button className="hb-inbox-btn" onClick={submitTag} disabled={!tagDraft.trim()}>
            添加
          </button>
        </div>
        {showTagSuggest && suggestedTags.length > 0 && (() => {
          // 输入时按草稿过滤，空草稿时给最常用的 8 个（父组件已按使用频次排序）
          const q = tagDraft.trim().toLowerCase()
          const list = (q ? suggestedTags.filter((t) => t.toLowerCase().includes(q)) : suggestedTags).slice(0, 8)
          return list.length > 0 ? (
          <div className="hb-inbox-theme-list">
            {list.map((t) => (
              <button
                key={t}
                className="hb-inbox-tagchip hb-inbox-tagchip--btn"
                onClick={() => onAddTag(t)}
              >
                #{t}
              </button>
            ))}
          </div>
          ) : null
        })()}
        </>)}
      </div>

      <div className="hb-inbox-card__ops">
        <button className="hb-inbox-btn hb-inbox-btn--primary" onClick={onJump}>
          <span className="hb-inbox-btn__key">J</span>跳转到原文
        </button>
        <button className="hb-inbox-btn" onClick={onEdit}>
          <span className="hb-inbox-btn__key">O</span>打开编辑
        </button>
        {scope !== 'inbox' && (
          <button className="hb-inbox-btn" onClick={onMoveToInbox}>
            📥 归入收件箱
          </button>
        )}
        <button className="hb-inbox-btn hb-inbox-btn--ghost hb-inbox-btn--skip" onClick={onSkip}>
          <span className="hb-inbox-btn__key">S</span>{skipped ? '取消稍后' : '稍后处理'}
        </button>
      </div>
    </div>
  )
}
