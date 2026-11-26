import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Notice } from 'obsidian'
import { ModalBackdrop } from '../../../../components/ModalBackdrop.tsx'
import type { DistressedResident } from '../types'
import type { HighlightBlock } from '../../../../types.ts'
import { hcLoadSync, hcSave } from '../fileRefs'
import { countCharacters } from '../../../../utils/helpers.ts'
import { safeTheme } from '../../../../core/schemaGuards.ts'
import { deriveFallbackTitle, hasUserTitle } from '../../../../core/blockTitle'
import {
  batchAddTags,
  batchSetTheme,
  batchSetTitle,
  normalizeTags,
  undoLastBatch,
  type BatchCtx,
} from '../../../../services/batchOrganizeService'
import { swallow } from '../../../../utils/swallow'

/**
 * 「逐个照料」向导（2026-11-09）。
 *
 * 为什么要有它：待助列表原本只能「看」——334 位里一位也处理不了，用户得逐个点开编辑框。
 * 这里按「一人一屏 + 一条一个动作」推进：谁、缺什么、点一下补上、下一位。
 *
 * 三条硬约束（写在代码里防以后改坏）：
 * 1. 只显露**还需要动手**的项；已达标的不占行，只在底部写一句「其余 N 项已达标」。
 * 2. 每个动作写盘都走 batchOrganizeService（silent），因此**永远能撤销上一步**。
 * 3. 队列是进入时的一份快照，写盘后的重扫不会把你正在看的这张卡抽走。
 */

type ItemKey = 'tag' | 'title' | 'theme' | 'content'

interface RescueItem {
  key: ItemKey
  label: string
  hint: string
}

interface Props {
  residents: DistressedResident[]
  // 插件实例（用 any 与 batchOrganizeService 的 BatchCtx 对齐）
  plugin: any
  onBack: () => void
  onClose: () => void
  /**
   * 断点续看 key：同一筛选（如 '无家可归' / '全部'）记住看到第几位，关掉向导再开接着看。
   * 不传则不记（一次性队列）。
   */
  resumeKey?: string
}

export const CARD_MAX = 760

const btnBase: React.CSSProperties = {
  height: 'auto',
  minHeight: 40,
  padding: '6px 14px',
  fontSize: '12px',
  borderRadius: '10px',
  cursor: 'pointer',
  lineHeight: 1.3,
}

/**
 * 主按钮：金底 + 纸上墨色。
 * 不用 `mod-cta` 的主题 accent 配对 —— 部分主题把 `--interactive-accent` 与 `--text-on-accent`
 * 配成同一色系（深棕底 + 深棕字），在洛可米色底上直接糊掉看不清。
 * 金底在亮 / 暗两套主题下都偏亮，所以字固定用深墨色，不跟随 `--text-on-accent`。
 */
export const primaryBtn: React.CSSProperties = {
  ...btnBase,
  fontWeight: 600,
  background: 'var(--hb-rococo-matte-gold, #c9a86c)',
  color: '#2b1f16',
  border: '1px solid transparent',
}
export const ghostBtn: React.CSSProperties = {
  ...btnBase,
  background: 'transparent',
  border: '1px solid var(--background-modifier-border)',
  color: 'var(--text-normal)',
}
const chipBtn = (active = false): React.CSSProperties => ({
  height: 'auto',
  minHeight: 32,
  padding: '3px 10px',
  fontSize: '11px',
  borderRadius: '8px',
  cursor: 'pointer',
  background: active ? 'var(--hb-rococo-warn-bg)' : 'var(--background-secondary)',
  border: '1px solid var(--background-modifier-border)',
  color: active ? 'var(--hb-rococo-warn)' : 'var(--text-normal)',
})

export const RescueQueueModal: React.FC<Props> = ({ residents, plugin, onBack, onClose, resumeKey }) => {
  // 队列快照：写盘 → 重扫 → residents 变化，也不该把正在看的卡抽走
  const [queue] = useState<DistressedResident[]>(() => residents.filter(r => !!r.block?.id))
  // 断点续看：从「同一筛选」上次停下的位置接着看（关掉向导再开不丢进度）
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
  // blockId -> (itemKey -> 结果文案：'已补 #政治' / '不改' …)
  const [marks, setMarks] = useState<Record<string, Record<string, string>>>({})
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  // 展开「更多候选」的项：'tag' | 'theme' | null
  const [moreFor, setMoreFor] = useState<ItemKey | null>(null)
  const [customTag, setCustomTag] = useState('')
  const [customTheme, setCustomTheme] = useState('')

  const ctx = useMemo<BatchCtx>(
    () => ({ plugin, getBlocks: () => ((plugin?.blocks || []) as HighlightBlock[]) }),
    [plugin],
  )

  // 社区 / 标签候选：全库统计一次，进入向导后不再重算（库很大时别每次点击都扫一遍）
  const stats = useMemo(() => {
    const all = ((plugin?.blocks || []) as HighlightBlock[]).filter(b => b && b.id)
    const themeCount = new Map<string, number>()
    const tagCount = new Map<string, number>()
    const tagByTheme = new Map<string, Map<string, number>>()
    for (const b of all) {
      const th = safeTheme(b).trim()
      if (th) themeCount.set(th, (themeCount.get(th) || 0) + 1)
      const tags = normalizeTags(b.tags)
      for (const t of tags) {
        tagCount.set(t, (tagCount.get(t) || 0) + 1)
        if (th) {
          if (!tagByTheme.has(th)) tagByTheme.set(th, new Map())
          const m = tagByTheme.get(th)!
          m.set(t, (m.get(t) || 0) + 1)
        }
      }
    }
    const top = (m: Map<string, number>, n: number) =>
      Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n)
    return {
      themes: top(themeCount, 16),
      tags: top(tagCount, 12),
      tagByTheme,
      themeCount,
    }
  }, [plugin])

  const total = queue.length
  const current = queue[Math.min(idx, total - 1)]
  const block = current?.block

  const items: RescueItem[] = useMemo(() => {
    if (!block) return []
    const out: RescueItem[] = []
    const tagN = normalizeTags(block.tags).length
    if (tagN === 0) out.push({ key: 'tag', label: '缺标签', hint: '没有标签，之后按标签找它找不到' })
    if (!hasUserTitle(block)) out.push({ key: 'title', label: '缺标题', hint: '名字是按正文首行临时兜的' })
    if (!safeTheme(block).trim()) out.push({ key: 'theme', label: '没有社区', hint: '没归入任何主题，会散在「无家可归」' })
    const len = countCharacters(block.content || '')
    if (len < 20) out.push({ key: 'content', label: len === 0 ? '正文是空的' : `正文只有 ${len} 字`, hint: '太短了，只能去正文里补几句' })
    return out
  }, [block])

  const curMarks = block ? (marks[block.id] || {}) : {}
  const remain = items.filter(i => !curMarks[i.key]).length
  const passedCount = 4 - items.length

  const caredCount = useMemo(
    () => Object.entries(marks).filter(([, m]) => Object.values(m).some(v => v !== '不改')).length,
    [marks],
  )

  const tagSuggest = useMemo(() => {
    if (!block) return [] as Array<[string, number]>
    const owned = new Set(normalizeTags(block.tags).map(t => t.toLowerCase()))
    const th = safeTheme(block).trim()
    const local = th ? stats.tagByTheme.get(th) : undefined
    const src = local && local.size >= 3 ? local : new Map(stats.tags)
    return Array.from(src.entries())
      .filter(([t]) => !owned.has(t.toLowerCase()))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
  }, [block, stats])

  const themeSuggest = useMemo(() => {
    const th = safeTheme(block || ({} as HighlightBlock)).trim()
    return stats.themes.filter(([name]) => name !== th)
  }, [block, stats])

  // 断点续看：把当前位写回（走到最后一位则清掉，下次从头开始）
  const persistResume = useCallback((i: number) => {
    if (!resumeKey) return
    const all = (hcLoadSync(plugin, 'walkerResume') as Record<string, number>) || {}
    if (i >= total - 1) delete all[resumeKey]
    else all[resumeKey] = i
    void hcSave(plugin, 'walkerResume', all)
  }, [plugin, resumeKey, total])

  const go = useCallback((d: number) => {
    setMoreFor(null)
    setCustomTag('')
    setCustomTheme('')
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

  const mark = useCallback((blockId: string, key: string, text: string) => {
    setMarks(prev => ({ ...prev, [blockId]: { ...(prev[blockId] || {}), [key]: text } }))
  }, [])

  const doAct = useCallback(async (key: ItemKey, text: string, fn: () => Promise<void>) => {
    if (busy || !block) return
    setBusy(true)
    try {
      await fn()
      mark(block.id, key, text)
      setMoreFor(null)
      setCustomTag('')
      setCustomTheme('')
    } catch (e) {
      new Notice('操作失败：' + String(e))
    } finally {
      setBusy(false)
    }
  }, [busy, block, mark])

  const onAddTag = (tag: string) => {
    if (!block) return
    const id = block.id
    void doAct('tag', `已补 #${tag}`, async () => {
      await batchAddTags(ctx, [id], [tag], { silent: true })
    })
  }

  const onSetTheme = (theme: string) => {
    if (!block) return
    const id = block.id
    void doAct('theme', `已归入「${theme}」`, async () => {
      // 手输的新社区名必须先注册主题，否则 retitleCalloutTheme 会写出一个「野主题」
      // （callout 首行是 highlight-新名，但主题表里没有，颜色与候选都认不出来）
      if (!stats.themeCount.has(theme) && typeof plugin?.createTheme === 'function') {
        try { await plugin.createTheme(theme, '#8b7355') } catch (e) {
          /* 已存在等失败不阻塞归入 */
          swallow('views/HealthCenterView/HealthReportView/modals/RescueQueueModal:silent', e)
        }
      }
      await batchSetTheme(ctx, [id], theme, { silent: true })
    })
  }

  const onUseFirstLine = () => {
    if (!block) return
    const id = block.id
    const t = deriveFallbackTitle(block.content || '', 30) || ''
    if (!t) {
      new Notice('这位没有可用的首行（首行只有标签或是空的），去正文里写吧')
      return
    }
    void doAct('title', `已命名「${t}」`, async () => {
      await batchSetTitle(ctx, [id], t, { silent: true })
    })
  }

  const onUndo = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await undoLastBatch(ctx)
      if (r) {
        // 把最后一位的痕迹抹掉（快照是一次性的，退一步就把这一位的改动整体还原了）
        const lastId = Object.keys(marks).reverse().find(k => Object.keys(marks[k]).length > 0)
        if (lastId) {
          setMarks(prev => {
            const next = { ...prev }
            delete next[lastId]
            return next
          })
        }
      }
    } catch (e) {
      new Notice('撤销失败：' + String(e))
    } finally {
      setBusy(false)
    }
  }

  const onSkip = () => {
    if (!block) return
    setSkipped(prev => new Set(prev).add(block.id))
    go(1)
  }

  /**
   * 跳到正文：这里**刻意不再开第二个 Modal**（编辑框 / 居民档案都是 ModalBackdrop，
   * 叠在一起时 Esc 与遮罩点击会互相打架），需要改内容的场景一律回正文处理。
   */
  const openInDoc = () => {
    if (!block) return
    try {
      void plugin?.openFileAtLine?.(block.filePath, block.lineNumber, block.id)
    } catch (e) {
      /* 打开失败就留在向导里 */
      swallow('views/HealthCenterView/HealthReportView/modals/RescueQueueModal:silent', e)
    }
    onClose()
  }

  // 键盘：j/k 翻、s 跳过、u 撤销、Enter 下一位、Esc 返回列表
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const k = e.key
      if (k === 'j' || k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); go(1) }
      else if (k === 'k' || k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); go(-1) }
      else if (k === 's') { e.preventDefault(); onSkip() }
      else if (k === 'u') { e.preventDefault(); void onUndo() }
      else if (k === 'Enter') { e.preventDefault(); go(1) }
      else if (k === 'Escape') { e.preventDefault(); onBack() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!block) {
    return (
      <ModalBackdrop onClose={onClose} maxWidth={CARD_MAX}>
        <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <div style={{ fontSize: '15px', color: 'var(--text-normal)', marginBottom: '8px' }}>这批居民都不需要照料了</div>
          <div style={{ marginBottom: '16px' }}>没有可逐位处理的对象，回列表看看别的筛选。</div>
          <button className='hb-rococo-primary' style={primaryBtn} onClick={onBack}>← 回列表</button>
        </div>
      </ModalBackdrop>
    )
  }

  const theme = safeTheme(block).trim()
  const title = block.title || deriveFallbackTitle(block.content || '') || '（未命名居民）'
  const pct = total > 0 ? Math.round(((idx + 1) / total) * 100) : 0
  const isSkipped = skipped.has(block.id)

  return (
    <ModalBackdrop onClose={onClose} maxWidth={CARD_MAX}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

        {/* 头部：进度 + 跳过 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            第 {idx + 1} 位 / 共 {total} 位
          </span>
          <div style={{ flex: '1 1 120px', height: '4px', borderRadius: '2px', background: 'var(--background-modifier-border)', overflow: 'hidden' }}>
            <div style={{ width: pct + '%', height: '100%', background: 'var(--hb-rococo-warn, var(--interactive-accent))', transition: 'width .18s' }} />
          </div>
          <button style={{ ...ghostBtn, minHeight: 36, padding: '4px 12px', fontSize: '11px' }} onClick={onSkip}>
            {isSkipped ? '已标稍后 · 继续' : '跳过这位'}
          </button>
          <button
            aria-label='关闭'
            onClick={onClose}
            style={{ width: 36, height: 36, background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)', borderRadius: '9px', cursor: 'pointer', color: 'var(--text-muted)' }}
          >✖</button>
        </div>

        {/* 断点续看提示：从「同一筛选」上次停下的位置接着看 */}
        {resumedAt.current > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span>↺ 续看：上次停在第 {resumedAt.current + 1} 位</span>
            <button style={{ ...ghostBtn, minHeight: 28, padding: '2px 10px', fontSize: '11px' }} onClick={restart}>从头开始</button>
          </div>
        )}

        {/* 卡体 */}
        <div
          style={{
            border: '1px solid var(--background-modifier-border)',
            borderLeft: '3px solid ' + (current.isCritical ? 'var(--hb-rococo-danger, var(--text-error))' : 'var(--hb-rococo-warn, var(--interactive-accent))'),
            borderRadius: '12px',
            background: 'var(--background-primary)',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {/* 身份 */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
            <div
              style={{
                width: 34, height: 34, minWidth: 34, borderRadius: '50%',
                background: 'var(--background-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '15px', color: 'var(--text-muted)',
              }}
            >{current.isCritical ? '急' : '居'}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-normal)' }} title={title}>{title}</span>
                {current.isCritical && (
                  <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '6px', background: 'var(--hb-rococo-danger-bg, var(--background-modifier-error))', color: 'var(--hb-rococo-danger, var(--text-error))' }}>需要关注</span>
                )}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                {theme ? '📍 ' + theme : '未归社区'}
                {' · '}{block.fileName || ''}
                {' · '}❤️ {current.metrics.healthScore} · 📋 {current.metrics.completenessScore}%
              </div>
            </div>
          </div>

          {/* 心声 */}
          {current.message && (
            <div style={{
              fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic', lineHeight: 1.6,
              borderLeft: '2px solid var(--background-modifier-border)', paddingLeft: '10px',
            }}>「{current.message}」</div>
          )}

          {/* 待办项 */}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {items.map((it, i) => {
              const doneText = curMarks[it.key]
              const dim = !!doneText && doneText === '不改'
              return (
                <div
                  key={it.key}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
                    padding: '10px 0',
                    borderTop: i === 0 ? '1px solid var(--background-modifier-border)' : '1px solid var(--background-modifier-border)',
                    opacity: doneText ? 0.62 : 1,
                  }}
                >
                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--text-normal)' }}>
                      <span aria-hidden style={{ color: doneText ? 'var(--text-faint)' : 'var(--hb-rococo-warn, var(--interactive-accent))' }}>
                        {doneText ? '✓' : '○'}
                      </span>
                      <span>{it.label}</span>
                      {doneText && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>· {doneText}</span>}
                    </div>
                    {!doneText && <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '17px', marginTop: '2px' }}>{it.hint}</div>}
                    {dim && <div style={{ fontSize: '11px', color: 'var(--text-faint)', marginLeft: '17px' }}>按你的意思保持原样</div>}
                  </div>

                  {!doneText && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {it.key === 'tag' && (tagSuggest.length > 0 ? (
                        <>
                          <button
                            className='hb-rococo-primary'
                            style={primaryBtn}
                            disabled={busy}
                            onClick={() => onAddTag(tagSuggest[0][0])}
                          >补上 #{tagSuggest[0][0]}</button>
                          <button style={{ ...ghostBtn, minWidth: 0, padding: '6px 10px' }} onClick={() => setMoreFor(moreFor === 'tag' ? null : 'tag')} title='更多候选标签'>▾</button>
                        </>
                      ) : (
                        <button className='hb-rococo-primary' style={primaryBtn} disabled={busy} onClick={() => setMoreFor(moreFor === 'tag' ? null : 'tag')}>自己填标签</button>
                      ))}

                      {it.key === 'title' && (
                        <>
                          <button className='hb-rococo-primary' style={primaryBtn} disabled={busy} onClick={onUseFirstLine}>用首行命名</button>
                          <button style={ghostBtn} onClick={() => mark(block.id, 'title', '不改')}>不改</button>
                        </>
                      )}

                      {it.key === 'theme' && (themeSuggest.length > 0 ? (
                        <>
                          <button className='hb-rococo-primary' style={primaryBtn} disabled={busy} onClick={() => onSetTheme(themeSuggest[0][0])}>
                            归入「{themeSuggest[0][0]}」
                          </button>
                          <button style={{ ...ghostBtn, minWidth: 0, padding: '6px 10px' }} onClick={() => setMoreFor(moreFor === 'theme' ? null : 'theme')} title='更多社区候选'>▾</button>
                        </>
                      ) : (
                        <button className='hb-rococo-primary' style={primaryBtn} onClick={() => setMoreFor(moreFor === 'theme' ? null : 'theme')}>新建社区</button>
                      ))}

                      {it.key === 'content' && (
                        <>
                          <button className='hb-rococo-primary' style={primaryBtn} onClick={openInDoc}>去正文里写</button>
                          <button style={ghostBtn} onClick={() => mark(block.id, 'content', '不改')}>先不管</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* 候选展开区 */}
          {moreFor === 'tag' && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', padding: '8px 10px', background: 'var(--background-secondary)', borderRadius: '8px' }}>
              {tagSuggest.slice(1).map(([t, n]) => (
                <button key={t} style={chipBtn()} disabled={busy} onClick={() => onAddTag(t)}>#{t} <span style={{ opacity: 0.6 }}>{n}</span></button>
              ))}
              <input
                value={customTag}
                onChange={e => setCustomTag(e.target.value)}
                placeholder='自定义标签'
                style={{ minHeight: 32, fontSize: '16px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary)', color: 'var(--text-normal)', width: '120px' }}
              />
              <button
                style={chipBtn(true)}
                disabled={busy || !customTag.trim()}
                onClick={() => onAddTag(customTag.trim().replace(/^#/, ''))}
              >加上</button>
            </div>
          )}

          {moreFor === 'theme' && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', padding: '8px 10px', background: 'var(--background-secondary)', borderRadius: '8px', maxHeight: '132px', overflowY: 'auto' }}>
              {themeSuggest.slice(1).map(([name, n]) => (
                <button key={name} style={chipBtn()} disabled={busy} onClick={() => onSetTheme(name)}>{name} <span style={{ opacity: 0.6 }}>{n}</span></button>
              ))}
              <input
                value={customTheme}
                onChange={e => setCustomTheme(e.target.value)}
                placeholder='新社区名'
                style={{ minHeight: 32, fontSize: '16px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--background-modifier-border)', background: 'var(--background-primary)', color: 'var(--text-normal)', width: '120px' }}
              />
              <button
                style={chipBtn(true)}
                disabled={busy || !customTheme.trim()}
                onClick={() => onSetTheme(customTheme.trim())}
              >归入</button>
            </div>
          )}

          {items.length === 0 && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '6px 0', borderTop: '1px solid var(--background-modifier-border)' }}>
              这位居民的档案是齐的 —— 可能是很久没更新，去正文里照料一下吧。
            </div>
          )}
        </div>

        {/* 底部：主动作 + 计数 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            className='hb-rococo-primary'
            style={{ ...primaryBtn, minHeight: 42, padding: '8px 18px' }}
            onClick={() => go(1)}
            disabled={idx >= total - 1}
          >{idx >= total - 1 ? '这是最后一位' : '完成，下一位 →'}</button>

          <span style={{ fontSize: '11px', color: 'var(--text-muted)', flex: '1 1 120px' }}>
            {remain > 0 ? `还剩 ${remain} 项` : '这位已清空'}
            {' · '}已照料 {caredCount} 位
            {passedCount > 0 ? ` · 其余 ${passedCount} 项已达标` : ''}
          </span>

          <button style={{ ...ghostBtn, minHeight: 36, padding: '4px 12px', fontSize: '11px' }} disabled={busy} onClick={() => void onUndo()}>↩ 撤销上一步</button>
          <button style={{ ...ghostBtn, minHeight: 36, padding: '4px 12px', fontSize: '11px' }} onClick={openInDoc}>在正文里看 ↗</button>
          <button style={{ ...ghostBtn, minHeight: 36, padding: '4px 12px', fontSize: '11px' }} onClick={onBack}>← 回列表</button>
        </div>

        <div style={{ fontSize: '10px', color: 'var(--text-faint)' }}>
          快捷键：j / k 翻位 · s 跳过 · u 撤销 · Enter 下一位 · Esc 回列表
        </div>
      </div>
    </ModalBackdrop>
  )
}

export default RescueQueueModal
