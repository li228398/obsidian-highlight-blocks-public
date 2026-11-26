import { useState, useMemo, useRef, useEffect } from 'react'
import { App } from 'obsidian'

interface TagQuickAddProps {
  /** 当前已选标签（不含 # 前缀） */
  tags: string[]
  onChange: (tags: string[]) => void
  /** 可选：显式传入全部可选标签；不传则自动从 Obsidian 元数据缓存获取 */
  allTags?: string[]
  /** 标签颜色映射，用于着色 chip */
  tagColors?: Record<string, string>
  app?: App
  isMobile?: boolean
}

/**
 * 标签快速添加组件：类似主题选择，支持搜索筛选 + 连续多选。
 * - 搜索框实时筛选全库标签（Obsidian 原生标签 + 已选标签）
 * - 点击标签即选中并保持在打开状态，可连续选择多个
 * - 已选标签以可删除 chip 展示
 */
export function TagQuickAdd({ tags, onChange, allTags, tagColors = {}, isMobile = false }: TagQuickAddProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // 打开下拉：用 input 的视口坐标做 fixed 定位（避免被模态框 overflow 裁切），
  // 并按可用空间自动向上/向下展开；移动端偏好更高（更充分利用屏高，触控更跟手）。
  const openDropdown = () => {
    const el = inputRef.current
    if (el) {
      const r = el.getBoundingClientRect()
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800
      const margin = 8
      const preferred = isMobile ? 300 : 240
      const spaceBelow = vh - r.bottom - margin
      const spaceAbove = r.top - margin
      let top: number
      let maxH: number
      if (spaceBelow >= preferred) {
        top = r.bottom + 4
        maxH = Math.min(preferred, spaceBelow)
      } else if (spaceAbove >= preferred) {
        maxH = Math.min(preferred, spaceAbove)
        top = r.top - 4 - maxH
      } else if (spaceBelow >= spaceAbove) {
        top = r.bottom + 4
        maxH = spaceBelow
      } else {
        maxH = spaceAbove
        top = r.top - 4 - maxH
      }
      setDropdownStyle({
        position: 'fixed',
        top,
        left: r.left,
        width: r.width,
        maxHeight: maxH,
        overflowY: 'auto'
      })
    }
    setOpen(true)
  }
  const fs = isMobile ? 15 : 14

  // 汇总所有可选项（已传入的全库标签 ∪ 已选标签）。
  // 说明：allTags 已来自 plugin.getAllTags()（内部含 app.vault.getAllTags()），
  // 无需再单独调 metadataCache.getTags()，避免与 getAllTags 重复拉取同一份数据。
  const availableTags = useMemo(() => {
    const set = new Set<string>(allTags || [])
    tags.forEach(t => set.add(t))
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [allTags, tags])

  const q = query.trim().toLowerCase()
  const filtered = useMemo(
    () => availableTags.filter(t => !tags.some(x => x.toLowerCase() === t.toLowerCase()) && (!q || t.toLowerCase().includes(q))),
    [availableTags, tags, q]
  )

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  // 仅在「下拉外部」滚动（如模态框滚动）时关闭面板，避免长标签列表内部滚动选标签时被误关。
  // 注意：用捕获阶段监听，但排除发生在下拉自身容器内的滚动（target 落在 ref 内则不关）。
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (ref.current && ref.current.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const clean = (t: string) => t.replace(/^#/, '').trim()

  const addTag = (raw: string) => {
    const t = clean(raw)
    if (!t) return
    if (!tags.includes(t)) onChange([...tags, t])
    setQuery('')
  }

  const removeTag = (t: string) => onChange(tags.filter(x => x !== t))

  const exactMatch = q ? availableTags.includes(q) : false

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* 已选标签 chips */}
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {tags.map(t => {
            const c = tagColors[t] || 'var(--color-accent)'
            return (
              <span
                key={t}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '4px 6px 4px 10px',
                  borderRadius: 12,
                  background: `${c}1f`,
                  color: c,
                  border: `1px solid ${c}55`,
                  fontSize: 13
                }}
              >
                #{t}
                <button
                  type="button"
                  onClick={() => removeTag(t)}
                  title="移除标签"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: c,
                    cursor: 'pointer',
                    padding: 0,
                    lineHeight: 1,
                    fontSize: 16,
                    fontWeight: 700
                  }}
                >
                  ×
                </button>
              </span>
            )
          })}
        </div>
      )}

      {/* 搜索 / 输入框 */}
      <input
        type="text"
        value={query}
        ref={inputRef}
        onChange={e => { setQuery(e.target.value); openDropdown() }}
        onFocus={() => openDropdown()}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (filtered.length > 0) addTag(filtered[0])
            else if (q && !exactMatch) addTag(q)
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
        placeholder="搜索或添加标签…（可连续选择多个）"
        style={{
          width: '100%',
          padding: '10px 12px',
          borderRadius: 8,
          border: '1px solid var(--background-modifier-border)',
          background: 'var(--background-secondary)',
          color: 'var(--text-normal)',
          fontSize: fs,
          outline: 'none',
          boxSizing: 'border-box'
        }}
      />

      {/* 下拉候选 */}
      {open && (
        <div
          style={{
            position: dropdownStyle?.position ?? 'absolute',
            top: dropdownStyle ? dropdownStyle.top : 'calc(100% + 4px)',
            left: dropdownStyle ? dropdownStyle.left : 0,
            right: dropdownStyle ? undefined : 0,
            width: dropdownStyle?.width,
            maxHeight: dropdownStyle?.maxHeight ?? 220,
            overflowY: 'auto',
            background: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)',
            borderRadius: 8,
            boxShadow: 'var(--shadow-lg)',
            zIndex: 100
          }}
        >
          {/* 新建标签行 */}
          {q && !exactMatch && (
            <button
              type="button"
              onClick={() => addTag(q)}
              style={{
                width: '100%',
                padding: '9px 12px',
                minHeight: isMobile ? 44 : 'auto',
                textAlign: 'left',
                background: 'none',
                border: 'none',
                borderBottom: '1px solid var(--background-modifier-border)',
                cursor: 'pointer',
                color: 'var(--color-accent)',
                fontSize: fs,
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              <span style={{ fontSize: 16 }}>+ </span>
              添加标签「{q}」
            </button>
          )}

          {filtered.length === 0 && (!q || exactMatch) && (
            <div style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: fs }}>
              没有更多标签，输入新名称后回车即可创建
            </div>
          )}

          {filtered.map(t => {
            const c = tagColors[t] || 'var(--text-muted)'
            return (
              <button
                key={t}
                type="button"
                onClick={() => addTag(t)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  minHeight: isMobile ? 44 : 'auto',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-normal)',
                  fontSize: fs,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    backgroundColor: c,
                    flexShrink: 0
                  }}
                />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
