import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from 'obsidian'

interface Props {
  app: App
  value: string
  onChange: (v: string) => void
  placeholder?: string
  style?: React.CSSProperties
  autoFocus?: boolean
  rows?: number
  /** 随内容自动撑高，避免框内独立小滚动（弹窗整体滚动时启用） */
  autoGrow?: boolean
}

// 匹配光标前「行首或空白 + # + 正在输入的标签片段」
const TAG_RE = /(^|\s)#([^\s#]*)$/

/**
 * 带 Obsidian 原生标签补全的文本框。
 * - 在任意位置输入 # 触发，按已输入片段过滤 app.metadataCache.getTags()
 * - 选中后插入「#标签 」(尾随空格)，继续输入下一个 # 即再次触发
 * - 弹层复用 Obsidian 自带 .suggestion-* 样式，观感与官方补全一致
 * 标签即正文文本，存储/识别交给既有管道（parseCalloutToBlock + enrichBlockTagsFromCache）
 */
export function TagAutocompleteTextarea({ app, value, onChange, placeholder, style, autoFocus, rows, autoGrow }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [items, setItems] = useState<string[]>([])
  const [active, setActive] = useState(0)
  const tagStartRef = useRef(-1)

  // 自动撑高：内容变化时把高度重算为 scrollHeight（minHeight 仍作下限），消除框内独立滚动
  useEffect(() => {
    if (!autoGrow || !ref.current) return
    const el = ref.current
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [value, autoGrow])

  const allTags = useCallback((): string[] => {
    const g = (app.metadataCache as any).getTags?.()
    return g ? Object.keys(g) : []
  }, [app])

  // 从 DOM 实时取值，避免受控组件的闭包陈旧问题
  const refresh = useCallback(() => {
    const el = ref.current
    if (!el) return
    const val = el.value
    const pos = el.selectionStart ?? val.length
    const before = val.slice(0, pos)
    const m = before.match(TAG_RE)
    if (!m) {
      setItems([])
      tagStartRef.current = -1
      return
    }
    tagStartRef.current = pos - m[2].length - 1
    const q = m[2].toLowerCase()
    const list = allTags().filter(t => t.toLowerCase().includes(q)).slice(0, 8)
    setItems(list)
    setActive(0)
  }, [allTags])

  const apply = useCallback((full: string) => {
    const el = ref.current
    if (!el || tagStartRef.current < 0) return
    const val = el.value
    const pos = el.selectionStart ?? val.length
    const before = val.slice(0, tagStartRef.current)
    const after = val.slice(pos)
    const tag = full.startsWith('#') ? full : '#' + full
    const insert = tag + ' ' // 尾随空格，便于连续输入下一个 #
    const next = before + insert + after
    onChange(next)
    const caret = before.length + insert.length
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
    })
    setItems([])
    tagStartRef.current = -1
  }, [onChange])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (items.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % items.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + items.length) % items.length) }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(items[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); setItems([]); tagStartRef.current = -1 }
  }

  return (
    <div style={{ position: 'relative' }}>
      <textarea
        ref={ref}
        value={value}
        rows={rows}
        autoFocus={autoFocus}
        placeholder={placeholder}
        spellCheck={false}
        onChange={e => { onChange(e.target.value); refresh() }}
        onKeyUp={refresh}
        onClick={refresh}
        onKeyDown={onKeyDown}
        style={style}
      />
      {items.length > 0 && (
        <div
          className="suggestion-container"
          style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, marginTop: 4 }}
        >
          <div className="suggestion" style={{ maxHeight: 240, overflowY: 'auto' }}>
            {items.map((t, i) => (
              <div
                key={t}
                className={'suggestion-item' + (i === active ? ' is-selected' : '')}
                onMouseDown={e => { e.preventDefault(); apply(t) }}
                onMouseEnter={() => setActive(i)}
              >
                {t}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
