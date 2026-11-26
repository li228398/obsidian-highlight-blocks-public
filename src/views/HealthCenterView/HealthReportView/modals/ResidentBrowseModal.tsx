import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ModalBackdrop } from '../../../../components/ModalBackdrop.tsx'
import type { HighlightBlock } from '../../../../types.ts'
import type { HealthMetrics } from '../types'
import { getResidentMessage } from '../messageUtils'
import { hasCompletenessDefect } from '../generators'
import { safeTheme } from '../../../../core/schemaGuards'
import { deriveFallbackTitle, hasUserTitle } from '../../../../core/blockTitle'
import { hcLoadSync, hcSave } from '../fileRefs'
import { CARD_MAX, primaryBtn, ghostBtn } from './RescueQueueModal'
import { swallow } from '../../../../utils/swallow'

/**
 * 「逐个看看」漫游（2026-11-09，#5 的 browse 部分）。
 *
 * rescue 向导是「待助居民、补缺失项」；browse 是「正常 / 优秀居民，逐条预览 + 顺手照料」。
 * 两者共享同一套「一人一屏 + 断点续看 + 键盘翻位」的骨架，但 browse 不内嵌第二个档案 Modal ——
 * 「看档案」直接复用名册的 onVisit（先关名册再开居民详情，天然不叠 Modal，和 rescue 的取舍一致）。
 *
 * 硬约束同 rescue：队列是进入时的快照，写盘重扫不会把正在看的卡抽走。
 */

interface Props {
  residents: HighlightBlock[]
  plugin: any
  getMetrics: (b: HighlightBlock) => HealthMetrics
  referenceCounts: Map<string, number>
  /** 看档案：关名册 + 开居民详情（index 的 onVisit 已这么干） */
  onVisit: (b: HighlightBlock) => void
  /** 去照料：直接开编辑器 */
  onEdit: (id: string) => void
  onClose: () => void
  /** 断点续看 key（按排序维度，如 'browse:overall'） */
  resumeKey?: string
}

function moodEmoji(score: number): string {
  if (score >= 85) return '😊'
  if (score >= 70) return '🙂'
  if (score >= 50) return '😐'
  if (score >= 30) return '😔'
  return '😢'
}

export const ResidentBrowseModal: React.FC<Props> = ({
  residents, plugin, getMetrics, referenceCounts, onVisit, onEdit, onClose, resumeKey,
}) => {
  const [queue] = useState<HighlightBlock[]>(() => residents.filter(b => b && b.id))
  const initialIdx = Math.min(
    Math.max(
      (() => {
        if (!resumeKey) return 0
        const saved = hcLoadSync(plugin, 'walkerResume')
        const v = (saved as Record<string, number> | null)?.[resumeKey]
        return typeof v === 'number' ? v : 0
      })(),
      0,
    ),
    Math.max(queue.length - 1, 0),
  )
  const resumedAt = useRef(initialIdx)
  const [idx, setIdx] = useState(initialIdx)
  const [busy, setBusy] = useState(false)

  const total = queue.length
  const block = queue[Math.min(idx, Math.max(total - 1, 0))]
  const metrics = block ? getMetrics(block) : null
  const refCount = block?.id ? (referenceCounts.get(block.id) || 0) : 0
  const message = block && metrics ? getResidentMessage(block, metrics) : ''
  const hasDefect = block ? hasCompletenessDefect(block) : false

  const persistResume = useCallback((i: number) => {
    if (!resumeKey) return
    const all = (hcLoadSync(plugin, 'walkerResume') as Record<string, number>) || {}
    if (i >= total - 1) delete all[resumeKey]
    else all[resumeKey] = i
    void hcSave(plugin, 'walkerResume', all)
  }, [plugin, resumeKey, total])

  const go = useCallback((d: number) => {
    setIdx(i => {
      const ni = Math.min(Math.max(i + d, 0), Math.max(total - 1, 0))
      persistResume(ni)
      return ni
    })
  }, [total, persistResume])

  const restart = useCallback(() => {
    setIdx(0)
    if (resumeKey) {
      const all = (hcLoadSync(plugin, 'walkerResume') as Record<string, number>) || {}
      delete all[resumeKey]
      void hcSave(plugin, 'walkerResume', all)
    }
  }, [plugin, resumeKey])

  const openInDoc = () => {
    if (!block) return
    try { void plugin?.openFileAtLine?.(block.filePath, block.lineNumber, block.id) } catch (e) {
      /* 打开失败就留在漫游里 */
      swallow('views/HealthCenterView/HealthReportView/modals/ResidentBrowseModal:silent', e)
    }
    onClose()
  }
  const careHere = () => {
    if (!block?.id) return
    onEdit(block.id)
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const k = e.key
      if (k === 'j' || k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); go(1) }
      else if (k === 'k' || k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); go(-1) }
      else if (k === 's') { e.preventDefault(); go(1) }
      else if (k === 'Enter') { e.preventDefault(); go(1) }
      else if (k === 'Escape') { e.preventDefault(); onClose() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!block) {
    return (
      <ModalBackdrop onClose={onClose} maxWidth={CARD_MAX}>
        <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <div style={{ fontSize: '15px', color: 'var(--text-normal)', marginBottom: '8px' }}>这批居民都看过了</div>
          <div style={{ marginBottom: '16px' }}>没有可继续浏览的对象，回列表看看别的排序。</div>
          <button className='hb-rococo-primary' style={primaryBtn} onClick={onClose}>← 回列表</button>
        </div>
      </ModalBackdrop>
    )
  }

  const theme = safeTheme(block).trim()
  const title = block.title || deriveFallbackTitle(block.content || '') || '（未命名居民）'
  const pct = total > 0 ? Math.round(((idx + 1) / total) * 100) : 0
  const tags = (block.tags || []).filter(Boolean)

  return (
    <ModalBackdrop onClose={onClose} maxWidth={CARD_MAX}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

        {/* 头部：进度 + 关闭 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            第 {idx + 1} 位 / 共 {total} 位
          </span>
          <div style={{ flex: '1 1 120px', height: '4px', borderRadius: '2px', background: 'var(--background-modifier-border)', overflow: 'hidden' }}>
            <div style={{ width: pct + '%', height: '100%', background: 'var(--hb-rococo-warn, var(--interactive-accent))', transition: 'width .18s' }} />
          </div>
          <button
            aria-label='关闭'
            onClick={onClose}
            style={{ width: 36, height: 36, background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '9px', cursor: 'pointer', color: 'var(--text-muted)' }}
          >✖</button>
        </div>

        {/* 断点续看提示 */}
        {resumedAt.current > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span>↺ 续看：上次停在第 {resumedAt.current + 1} 位</span>
            <button style={{ ...ghostBtn, minHeight: 28, padding: '2px 10px', fontSize: '11px' }} onClick={restart}>从头开始</button>
          </div>
        )}

        {/* 卡体：内联预览（不叠档案 Modal） */}
        <div
          style={{
            border: '1px solid var(--background-modifier-border)',
            borderLeft: '3px solid var(--hb-rococo-ok, var(--interactive-accent))',
            borderRadius: '12px',
            background: 'var(--background-primary)',
            padding: '14px 16px',
            display: 'flex', flexDirection: 'column', gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
            <div
              style={{
                width: 34, height: 34, minWidth: 34, borderRadius: '50%',
                background: 'var(--background-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '15px', color: 'var(--text-muted)',
              }}
            >{moodEmoji(metrics ? metrics.healthScore : 0)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-normal)' }} title={title}>{title}</span>
                {!hasUserTitle(block) && (
                  <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '6px', background: 'var(--hb-rococo-warn-bg)', color: 'var(--hb-rococo-warn)' }}>临时名</span>
                )}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                {theme ? '📍 ' + theme : '未归社区'}
                {' · '}{block.fileName || ''}
                {' · '}❤️ {metrics ? metrics.healthScore : '-'} · 📋 {metrics ? metrics.completenessScore : '-'}% · 🔗 {refCount}
              </div>
            </div>
          </div>

          {message && (
            <div style={{
              fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic', lineHeight: 1.6,
              borderLeft: '2px solid var(--background-modifier-border)', paddingLeft: '10px',
            }}>「{message}」</div>
          )}

          {tags.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {tags.slice(0, 8).map((t, i) => (
                <span key={i} style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '8px', background: 'var(--background-secondary)', color: 'var(--text-muted)' }}>#{t}</span>
              ))}
            </div>
          )}

          {hasDefect && (
            <div style={{ fontSize: '11px', color: 'var(--hb-rococo-warn)' }}>元数据不齐（缺 createdAt 等），档案/心情算分会打折。</div>
          )}
        </div>

        {/* 底部：主动作 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            className='hb-rococo-primary'
            style={{ ...primaryBtn, minHeight: 42, padding: '8px 18px' }}
            onClick={() => onVisit(block)}
          >📖 看档案</button>

          <button style={{ ...ghostBtn, minHeight: 42, padding: '8px 16px' }} disabled={busy} onClick={careHere}>✏️ 去照料</button>
          <button style={{ ...ghostBtn, minHeight: 42, padding: '8px 16px' }} onClick={openInDoc}>📄 在正文看</button>

          <button
            className='hb-rococo-primary'
            style={{ ...primaryBtn, minHeight: 42, padding: '8px 18px' }}
            onClick={() => go(1)}
            disabled={idx >= total - 1}
          >{idx >= total - 1 ? '这是最后一位' : '下一位 →'}</button>

          <span style={{ fontSize: '11px', color: 'var(--text-muted)', flex: '1 1 100px' }}>
            已看 {Math.min(idx + 1, total)} / {total} 位
          </span>
        </div>

        <div style={{ fontSize: '10px', color: 'var(--text-faint)' }}>
          快捷键：j / k 翻位 · s 跳过 · Enter 下一位 · Esc 退出
        </div>
      </div>
    </ModalBackdrop>
  )
}

export default ResidentBrowseModal
