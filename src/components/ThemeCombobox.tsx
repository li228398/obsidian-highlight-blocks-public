import { useState, useMemo, useRef, useEffect } from 'react'
import { ThemeConfig } from '../types'
import { CARD_SKINS, SKIN_FAMILY_ORDER, SKIN_FAMILY_LABELS, getSkinById, type SkinFamily } from '../core/cardSkins'
import { getThemeNameIssue } from '../utils/helpers'

interface ThemeComboboxProps {
  /** 完整主题配置列表（含颜色、模板） */
  themes: ThemeConfig[]
  /** 当前选中的主题名 */
  value: string
  onChange: (name: string) => void
  onCreateTheme: (name: string, color: string, templateId?: number) => Promise<{ success: boolean; message: string }>
  onUpdateColor: (name: string, color: string) => void
  onUpdateTemplate: (name: string, templateId: number | null) => void
  isMobile?: boolean
  /** 是否显示样式模板选择区（默认 true）；创建/编辑弹窗设为 false 只保留主题+颜色 */
  showTemplate?: boolean
  /** 是否显示外观设置（颜色/预设色），默认 true；弹窗内可设为 false */
  showColorPicker?: boolean
  /** 是否允许输入新主题名直接创建（默认 true）；创建/编辑高亮块弹窗设为 false 强制从已有主题中选择，防止主题混乱 */
  allowCreate?: boolean
}

const PRESET_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16',
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef',
  '#ec4899', '#f43f5e', '#6b7280', '#9ca3af', '#d1d5db'
]

/**
 * 主题组合框：可输入筛选、可创建新主题，并内联颜色与样式模板选择。
 * 解决了原下拉「无主题时点击无反应卡住」「无法输入新主题名」的问题。
 */
export function ThemeCombobox({
  themes = [],
  value,
  onChange,
  onCreateTheme,
  onUpdateColor,
  onUpdateTemplate,
  isMobile = false,
  showTemplate = true,
  showColorPicker = true,
  allowCreate = true
}: ThemeComboboxProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [pendingColor, setPendingColor] = useState('#6366f1')
  const [pendingTemplateId, setPendingTemplateId] = useState<number | null>(null)
  const [templateCategory, setTemplateCategory] = useState<SkinFamily | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const fs = isMobile ? 15 : 14

  // 本地副本：新建/改色后立即反映，无需父级重新传参
  const [localThemes, setLocalThemes] = useState<ThemeConfig[]>(themes)
  useEffect(() => { setLocalThemes(themes) }, [themes])

  const current = useMemo(
    () => localThemes.find(t => t.name === value) || null,
    [localThemes, value]
  )
  const isExisting = !!current

  // 选中主题变化时，同步草稿颜色/模板（仅供 UI 展示与新主题创建）
  useEffect(() => {
    if (current) {
      setPendingColor(current.color)
      setPendingTemplateId(current.docSkinId ?? null)
    }
    // 仅当 value 变化时重置草稿，避免输入过程被覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const q = query.trim().toLowerCase()
  const filtered = useMemo(
    () => localThemes.filter(t => !q || t.name.toLowerCase().includes(q)),
    [localThemes, q]
  )

  const exactMatch = q ? localThemes.some(t => t.name.toLowerCase() === q) : false
  const canCreate = q.trim().length > 0 && !exactMatch

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const handleSelectExisting = (name: string) => {
    onChange(name)
    setQuery('')
    setOpen(false)
  }

  const handleCreate = async () => {
    const name = query.trim()
    if (!name) return
    const result = await onCreateTheme(name, pendingColor, pendingTemplateId || undefined)
    if (result.success) {
      const newConfig: ThemeConfig = { name, color: pendingColor, templateId: pendingTemplateId || undefined }
      setLocalThemes(prev => [...prev, newConfig])
      onChange(name)
      setQuery('')
      setOpen(false)
    } else {
      alert(result.message)
    }
  }

  const handlePickColor = (color: string) => {
    setPendingColor(color)
    if (isExisting && value) onUpdateColor(value, color)
  }

  const handlePickTemplate = (id: number | null) => {
    setPendingTemplateId(id)
    if (isExisting && value) onUpdateTemplate(value, id)
  }

  const inputValue = open ? query : value
  // 输入时即时提示「这看着不像主题名」，但不阻断（见 getThemeNameIssue 注释）
  const nameIssue = getThemeNameIssue(inputValue)

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* 组合框输入 */}
      <div style={{ position: 'relative', display: 'flex', gap: 8 }}>
        <input
          type="text"
          value={inputValue}
          placeholder="搜索或输入主题名…"
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => { setQuery(value); setOpen(true) }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (filtered.length > 0) handleSelectExisting(filtered[0].name)
              else if (canCreate && allowCreate) handleCreate()
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            padding: '10px 12px',
            borderRadius: 8,
            border: nameIssue ? '1px solid var(--color-red)' : '1px solid var(--background-modifier-border)',
            background: 'var(--background-secondary)',
            color: value ? 'var(--text-normal)' : 'var(--text-muted)',
            fontSize: fs,
            outline: 'none',
            boxSizing: 'border-box'
          }}
          title={nameIssue || undefined}
        />
        {nameIssue && (
          <div style={{
            position: 'absolute', left: 0, right: 0, top: '100%',
            marginTop: 2, fontSize: 11, lineHeight: 1.4, color: 'var(--color-red)',
            pointerEvents: 'none'
          }}>⚠ {nameIssue}</div>
        )}
        {value && (
          <button
            type="button"
            onClick={() => { onChange(''); setPendingColor('#6366f1'); setPendingTemplateId(null) }}
            title="清除主题"
            style={{
              padding: '0 12px',
              borderRadius: 8,
              border: '1px solid var(--background-modifier-border)',
              background: 'var(--background-secondary)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: 13
            }}
          >
            清除
          </button>
        )}
      </div>

      {/* 下拉候选 */}
      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            maxHeight: 240,
            overflowY: 'auto',
            background: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)',
            borderRadius: 8,
            boxShadow: 'var(--shadow-lg)',
            zIndex: 100
          }}
        >
          {canCreate && allowCreate && (
            <button
              type="button"
              onClick={handleCreate}
              style={{
                width: '100%',
                padding: '10px 12px',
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
              创建主题「{query.trim()}」
            </button>
          )}

          {filtered.length === 0 && !(canCreate && allowCreate) && (
            <div style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: fs }}>
              {!allowCreate
                ? (localThemes.length === 0
                    ? '无主题可用，请先在「主题管理」中创建'
                    : '暂无匹配主题')
                : '暂无匹配主题，输入新名称即可创建'}
            </div>
          )}

          {filtered.map(t => {
            const c = t.color
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => handleSelectExisting(t.name)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  textAlign: 'left',
                  background: value === t.name ? `${c}20` : 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-normal)',
                  fontSize: fs,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: c, flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{t.name}</span>
                {t.docSkinId ? (
                  <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                    {getSkinById(t.docSkinId)?.name || ''}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      )}

      {/* 行内外观面板：颜色 + 模板（仅在需要显示颜色或模板时渲染容器） */}
      {value && (showColorPicker || showTemplate) && (
        <div
          style={{
            marginTop: 10,
            padding: 12,
            borderRadius: 8,
            background: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)'
          }}
        >
          {showColorPicker && (
          <>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            外观设置{isExisting ? '' : '（创建后生效）'}
          </div>

          {/* 颜色选择 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, alignItems: 'center' }}>
            {PRESET_COLORS.map(color => (
              <button
                key={color}
                type="button"
                onClick={() => handlePickColor(color)}
                title={color}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 6,
                  backgroundColor: color,
                  border: color === pendingColor ? '2px solid var(--text-normal)' : 'none',
                  cursor: 'pointer'
                }}
              />
            ))}
            <input
              type="color"
              value={pendingColor}
              onChange={e => handlePickColor(e.target.value)}
              style={{ width: 26, height: 26, borderRadius: 6, border: 'none', cursor: 'pointer', padding: 0 }}
            />
          </div>
          </>
          )}

          {showTemplate && (
          <>
          {/* 模板分类筛选 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            <button
              type="button"
              onClick={() => handlePickTemplate(null)}
              style={{
                padding: '4px 10px',
                borderRadius: 4,
                backgroundColor: pendingTemplateId === null ? 'var(--color-accent)' : 'var(--background-primary)',
                color: pendingTemplateId === null ? 'white' : 'var(--text-muted)',
                border: 'none',
                cursor: 'pointer',
                fontSize: 12
              }}
            >
              跟随全局
            </button>
            {SKIN_FAMILY_ORDER.map(family => (
              <button
                key={family}
                type="button"
                onClick={() => setTemplateCategory(family)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 4,
                  backgroundColor: templateCategory === family ? 'var(--color-accent)' : 'var(--background-primary)',
                  color: templateCategory === family ? 'white' : 'var(--text-muted)',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12
                }}
              >
                {SKIN_FAMILY_LABELS[family].split(' · ')[0]}
              </button>
            ))}
          </div>

          {/* 卡片风格网格：直接以皮肤真实外观做预览 */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)',
              gap: 6,
              maxHeight: 200,
              overflowY: 'auto'
            }}
          >
            {CARD_SKINS.filter(s => templateCategory === null || s.family === templateCategory).map(skin => {
              const isSel = pendingTemplateId === skin.id
              return (
                <button
                  key={skin.id}
                  type="button"
                  onClick={() => handlePickTemplate(skin.id)}
                  title={skin.desc}
                  style={{
                    padding: 8,
                    borderRadius: 8,
                    background: skin.bg,
                    boxShadow: isSel ? skin.shadow : 'none',
                    border: `2px solid ${isSel ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
                    cursor: 'pointer',
                    textAlign: 'left',
                    overflow: 'hidden'
                  }}
                >
                  <div style={{ fontWeight: 500, fontSize: 12, color: skin.text, marginBottom: 2 }}>
                    {skin.name}
                  </div>
                  <div style={{ fontSize: 10, color: skin.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {skin.desc}
                  </div>
                </button>
              )
            })}
          </div>
          </>
          )}
        </div>
      )}
    </div>
  )
}
