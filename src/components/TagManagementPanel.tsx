import React, { useMemo, useState } from 'react'
import { App, Notice } from 'obsidian'
import { HighlightBlock } from '../types'
import { batchRemoveTags, batchRenameTag, findBlocksWithTag, normalizeTags } from '../services/batchOrganizeService'
import { saveSettings } from '../core/storage'

interface Props {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  tagColors?: Record<string, string>
  isMobile?: boolean
  onClose: () => void
}

const btn: React.CSSProperties = {
  padding: '5px 10px',
  borderRadius: 6,
  border: '1px solid var(--background-modifier-border)',
  background: 'var(--background-primary)',
  color: 'var(--text-normal)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}
const dangerBtn: React.CSSProperties = { ...btn, color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }
const input: React.CSSProperties = {
  padding: '5px 8px',
  borderRadius: 6,
  border: '1px solid var(--background-modifier-border)',
  background: 'var(--background-primary)',
  color: 'var(--text-normal)',
  fontSize: 12,
  minWidth: 120,
  flex: 1,
}

/**
 * 阶段 2.2：标签治理面板
 * - 重命名（全局替换，支持 #a/b 层级：重命名 #a 会把 #a/b → #c/b）
 * - 合并（重命名到另一个已存在标签）
 * - 删除（仅删精确标签，不动 #a/b 子级）
 * - 别名 / 同义词（写入 settings.tagAliases：别名 → 规范标签）
 */
export function TagManagementPanel({ app, plugin, blocks, tagColors = {}, isMobile = false, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [renameTo, setRenameTo] = useState('')
  const [mergeOpen, setMergeOpen] = useState<string | null>(null)
  const [mergeTarget, setMergeTarget] = useState('')
  const [aliasOpen, setAliasOpen] = useState<string | null>(null)
  const [aliasText, setAliasText] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  // 标签统计：块 tags ∪ 正文内联 #tag；再并入 getAllTags 中未出现在块里的标签
  const tagStats = useMemo(() => {
    const counts = new Map<string, number>()
    const safeBlocks = Array.isArray(blocks) ? blocks : []
    for (const b of safeBlocks) {
      const tags = new Set(normalizeTags(b.tags))
      const content = typeof b.content === 'string' ? b.content : String(b.content ?? '')
      for (const m of content.match(/#[^\s#]+/g) || []) tags.add(m.slice(1))
      for (const t of tags) counts.set(t, (counts.get(t) || 0) + 1)
    }
    let all: string[] = []
    try { all = typeof plugin?.getAllTags === 'function' ? plugin.getAllTags() : [] } catch { all = [] }
    for (const t of all) if (!counts.has(t)) counts.set(t, 0)
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [blocks, plugin, refreshKey])

  const aliases: Record<string, string> = plugin?.settings?.tagAliases || {}

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tagStats
    return tagStats.filter(([t]) => t.toLowerCase().includes(q))
  }, [tagStats, query])

  const ctx = () => ({ plugin, getBlocks: () => (plugin.blocks || []) as HighlightBlock[] })

  const persistAliases = async (next: Record<string, string>) => {
    plugin.settings.tagAliases = next
    await saveSettings(plugin, plugin.settings)
    setRefreshKey(k => k + 1)
  }

  const doRename = async (oldTag: string, newTag: string, isMerge: boolean) => {
    const target = newTag.trim().replace(/^#/, '')
    if (!target || target === oldTag) return
    const ids = findBlocksWithTag(plugin.blocks || [], oldTag)
    if (ids.length === 0) { new Notice('未找到使用该标签的块'); return }
    const verb = isMerge ? '合并到' : '重命名为'
    if (!confirm(`将把标签「${oldTag}」${verb}「${target}」，影响 ${ids.length} 个块（会修改对应文档）。继续？`)) return
    setBusy(true)
    try {
      const res = await batchRenameTag(ctx(), ids, oldTag, target)
      // 同步标签配色与别名指向
      const colors: Record<string, string> = plugin.settings.tagColors || {}
      if (colors[oldTag]) { colors[target] = colors[target] || colors[oldTag]; delete colors[oldTag] }
      const nextAliases: Record<string, string> = {}
      for (const [k, v] of Object.entries(aliases)) nextAliases[k] = v === oldTag ? target : v
      plugin.settings.tagAliases = nextAliases
      await saveSettings(plugin, plugin.settings)
      new Notice(`${isMerge ? '合并' : '重命名'}完成：成功 ${res.ok} 个${res.failed.length ? `，失败 ${res.failed.length} 个` : ''}`)
      setEditing(null); setRenameTo(''); setMergeOpen(null); setMergeTarget('')
    } catch (e) {
      new Notice(`${isMerge ? '合并' : '重命名'}失败：${String((e as Error)?.message || e)}`)
    } finally {
      setBusy(false); setRefreshKey(k => k + 1)
    }
  }

  const doDelete = async (tag: string) => {
    const ids = findBlocksWithTag(plugin.blocks || [], tag)
    if (ids.length === 0) { new Notice('未找到使用该标签的块'); return }
    if (!confirm(`将从 ${ids.length} 个块中移除标签「${tag}」（会修改对应文档；子级标签如 ${tag}/x 不受影响）。继续？`)) return
    setBusy(true)
    try {
      const res = await batchRemoveTags(ctx(), ids, [tag])
      const colors: Record<string, string> = plugin.settings.tagColors || {}
      delete colors[tag]
      const nextAliases: Record<string, string> = {}
      for (const [k, v] of Object.entries(aliases)) if (k !== tag && v !== tag) nextAliases[k] = v
      plugin.settings.tagAliases = nextAliases
      await saveSettings(plugin, plugin.settings)
      new Notice(`已移除：成功 ${res.ok} 个${res.failed.length ? `，失败 ${res.failed.length} 个` : ''}`)
    } catch (e) {
      new Notice(`移除失败：${String((e as Error)?.message || e)}`)
    } finally {
      setBusy(false); setRefreshKey(k => k + 1)
    }
  }

  const addAlias = async (canonical: string, alias: string) => {
    const a = alias.trim().replace(/^#/, '')
    if (!a) return
    if (a === canonical) { new Notice('别名不能与标签本身相同'); return }
    await persistAliases({ ...aliases, [a]: canonical })
    new Notice(`已设置别名：#${a} → #${canonical}`)
    setAliasOpen(null); setAliasText('')
  }

  const aliasOf = (tag: string): string[] =>
    Object.entries(aliases).filter(([, v]) => v === tag).map(([k]) => k)

  return (
    <div className="hb-tag-panel">
      <div className="hb-tag-panel-head">
        <span className="hb-tag-panel-title">🏷️ 标签治理</span>
        <span className="hb-tag-panel-sub">共 {tagStats.length} 个标签</span>
        <button style={btn} onClick={onClose}>✕</button>
      </div>

      <input
        className="hb-tag-search"
        placeholder="搜索标签…"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />

      <div className="hb-tag-hint">
        重命名支持层级（如把 <code>a</code> 改成 <code>parent/a</code> 即调整层级）；重命名 <code>a</code> 会把 <code>a/b</code> 变为 <code>c/b</code>。
      </div>

      <div className="hb-tag-list">
        {filtered.length === 0 && <div className="hb-tag-empty">没有匹配的标签</div>}

        {filtered.map(([tag, count]) => {
          const myAliases = aliasOf(tag)
          return (
            <div key={tag} className="hb-tag-card">
              <div className="hb-tag-card-head">
                <span className="hb-tag-name">
                  <span className="hb-tag-dot" style={{ background: tagColors[tag] || 'var(--text-muted)' }} />
                  #{tag}
                </span>
                <span className="hb-tag-count">{count} 块</span>
                <div className="hb-tag-actions">
                  {editing === tag ? (
                    <>
                      <input
                        style={input}
                        value={renameTo}
                        placeholder="新标签名（可用 a/b 表示层级）"
                        onChange={e => setRenameTo(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') void doRename(tag, renameTo, false) }}
                      />
                      <button style={btn} disabled={busy} onClick={() => void doRename(tag, renameTo, false)}>确定</button>
                      <button style={btn} onClick={() => { setEditing(null); setRenameTo('') }}>取消</button>
                    </>
                  ) : (
                    <>
                      <button style={btn} disabled={busy} onClick={() => { setEditing(tag); setRenameTo(tag); setMergeOpen(null) }}>重命名</button>
                      <button style={btn} disabled={busy} onClick={() => { setMergeOpen(mergeOpen === tag ? null : tag); setEditing(null) }}>合并到</button>
                      <button style={btn} disabled={busy} onClick={() => { setAliasOpen(aliasOpen === tag ? null : tag); setAliasText('') }}>设别名</button>
                      <button style={dangerBtn} disabled={busy} onClick={() => void doDelete(tag)}>删除</button>
                    </>
                  )}
                </div>
              </div>

              {mergeOpen === tag && (
                <div className="hb-tag-sub">
                  <select
                    className="hb-tag-select"
                    value={mergeTarget}
                    onChange={e => setMergeTarget(e.target.value)}
                  >
                    <option value="">选择目标标签…</option>
                    {tagStats.filter(([t]) => t !== tag).map(([t, c]) => (
                      <option key={t} value={t}>#{t}（{c} 块）</option>
                    ))}
                  </select>
                  <button style={btn} disabled={busy || !mergeTarget} onClick={() => void doRename(tag, mergeTarget, true)}>合并</button>
                </div>
              )}

              {aliasOpen === tag && (
                <div className="hb-tag-sub">
                  <input
                    style={input}
                    value={aliasText}
                    placeholder={`#${tag} 的同义词（不含 #）`}
                    onChange={e => setAliasText(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') void addAlias(tag, aliasText) }}
                  />
                  <button style={btn} disabled={busy} onClick={() => void addAlias(tag, aliasText)}>添加</button>
                </div>
              )}

              {myAliases.length > 0 && (
                <div className="hb-tag-alias">
                  {myAliases.map(a => (
                    <span key={a} className="hb-tag-alias-chip">
                      #{a}
                      <button
                        className="hb-tag-alias-x"
                        title="移除该别名"
                        onClick={() => {
                          const next = { ...aliases }
                          delete next[a]
                          void persistAliases(next)
                        }}
                      >✕</button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
