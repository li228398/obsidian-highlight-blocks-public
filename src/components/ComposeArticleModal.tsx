import React, { useMemo, useState } from 'react'
import { App, TFile } from 'obsidian'
import { HighlightBlock } from '../types'
import {
  buildArticleMarkdown,
  createArticleFile,
  ComposeGroupBy,
  ComposeTemplate,
  COMPOSE_TEMPLATE_LABEL,
  DEFAULT_WORKSHOP_FOLDER,
} from '../services/composeService'

interface Props {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  isMobile?: boolean
  onClose: () => void
  onDone?: (file: TFile) => void
}

const input: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid var(--background-modifier-border)',
  background: 'var(--background-primary)',
  color: 'var(--text-normal)',
  fontSize: 13,
  boxSizing: 'border-box',
}

const btn: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: 8,
  border: '1px solid var(--background-modifier-border)',
  background: 'var(--background-primary)',
  color: 'var(--text-normal)',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
}

/**
 * 阶段 3.1：一键成文
 * 选中的 N 个块 → 生成一篇新笔记（嵌入引用 + 来源溯源 + 分组 + 模板）。
 */
export function ComposeArticleModal({ app, plugin, blocks, isMobile = false, onClose, onDone }: Props) {
  const [title, setTitle] = useState('')
  const [groupBy, setGroupBy] = useState<ComposeGroupBy>('theme')
  const [template, setTemplate] = useState<ComposeTemplate>('quote')
  const [includeQuote, setIncludeQuote] = useState(true)
  const [busy, setBusy] = useState(false)

  const folder: string = plugin?.settings?.workshopFolder || DEFAULT_WORKSHOP_FOLDER

  const preview = useMemo(() => {
    const md = buildArticleMarkdown(blocks, { title: title || '未命名成文', groupBy, template, includeQuote })
    return md.length > 1200 ? md.slice(0, 1200) + '\n…（预览已截断）' : md
  }, [blocks, title, groupBy, template, includeQuote])

  const run = async () => {
    setBusy(true)
    try {
      const file = await createArticleFile(app, plugin, blocks, { title, groupBy, template, includeQuote })
      if (file) {
        onDone?.(file)
        await app.workspace.getLeaf(false).openFile(file)
      }
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 620, maxHeight: '85vh', overflowY: 'auto',
          background: 'var(--background-primary)', borderRadius: 14, padding: 20,
          boxShadow: '0 12px 48px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-normal)' }}>
            📝 一键成文（{blocks.length} 个高亮块）
          </span>
          <button onClick={onClose} style={{ ...btn, padding: '4px 10px' }}>✕</button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>标题</label>
          <input
            style={input}
            placeholder="例如：关于「联邦」主题的素材汇总"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 160, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>分组方式</label>
            <select
              style={input}
              value={groupBy}
              onChange={e => setGroupBy(e.target.value as ComposeGroupBy)}
            >
              <option value="theme">按主题分组</option>
              <option value="date">按时间分组</option>
              <option value="none">不分组</option>
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>模板</label>
            <select
              style={input}
              value={template}
              onChange={e => setTemplate(e.target.value as ComposeTemplate)}
            >
              {(Object.keys(COMPOSE_TEMPLATE_LABEL) as ComposeTemplate[]).map(k => (
                <option key={k} value={k}>{COMPOSE_TEMPLATE_LABEL[k]}</option>
              ))}
            </select>
          </div>
        </div>

        {template !== 'compact' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-normal)' }}>
            <input
              type="checkbox"
              checked={includeQuote}
              onChange={e => setIncludeQuote(e.target.checked)}
            />
            附带原文摘录
          </label>
        )}

        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          将写入：<code>{folder}/</code>（工坊目录，不会被当作高亮块扫描）
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>预览</label>
          <pre
            style={{
              margin: 0, padding: 12, borderRadius: 8,
              background: 'var(--background-secondary)',
              border: '1px solid var(--background-modifier-border)',
              fontSize: 12, lineHeight: 1.6, color: 'var(--text-normal)',
              whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              maxHeight: isMobile ? 200 : 280, overflowY: 'auto',
            }}
          >
            {preview}
          </pre>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button onClick={onClose} style={btn}>取消</button>
          <button
            onClick={() => void run()}
            disabled={busy || blocks.length === 0}
            style={{
              ...btn,
              border: 'none',
              background: 'var(--interactive-accent)',
              color: 'var(--text-on-accent)',
              opacity: busy || blocks.length === 0 ? 0.6 : 1,
            }}
          >
            {busy ? '生成中…' : '生成笔记'}
          </button>
        </div>
      </div>
    </div>
  )
}
