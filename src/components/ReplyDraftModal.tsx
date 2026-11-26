/**
 * 回复草稿（P1 · 2026-11-04；UI 打磨 2026-11-05）
 * 工坊里的第二产线：把素材篮的卡片正文汇成一份纯文本草稿，删改后复制去论坛。
 * 与「一键成文」分开：成文产物带 ![[...#^hl-id]] 嵌入引用，草稿正文一个编号都不带。
 *
 * 2026-11-05 打磨：样式全部搬进 styles.css 的 hb-reply-* 类（主题 / 暗色 / 移动端才可覆盖）；
 * 撤销卡片改为「就地二次确认 + 段落预览」；存档条目键盘可达；草稿列表不再静默截断；
 * 操作反馈改成模态顶部常驻可见，不再沉在最底部。
 */
import React, { useCallback, useEffect, useState } from 'react'
import { Modal, Notice } from 'obsidian'
import * as ReactDOM from 'react-dom/client'
import type { HighlightBlock } from '../types'
import { loadPasture } from './field-manor/io'
import {
  createReplyDraft, findDuplicateDraft, listReplyDrafts, markDraftCompleted,
  removeCardFromDraft, copyReplyDraftText, readReplyDraft, previewCardRemoval,
  type ReplyDraftEntry,
} from '../services/replyDraftService'
import {
  loadUsageLedger, computeUsageStats, recordDraftUsage, topUsedCards,
  USAGE_CHANGED_EVENT, type UsageStats,
} from '../services/replyUsageService'
import { swallow } from '../utils/swallow'

interface Props {
  app: any
  plugin: any
  blocks: HighlightBlock[]
  cardIds: string[]
  onClose: () => void
}

function fmtTime(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function copyPlain(text: string): Promise<void> {
  try {
    if (navigator?.clipboard?.writeText) { await navigator.clipboard.writeText(text); return }
  } catch (e) {
    /* 走降级 */
    swallow('components/ReplyDraftModal:silent', e)
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try { document.execCommand('copy') } finally { document.body.removeChild(ta) }
}

/** div[role=button] 的键盘兜底：Enter / 空格都要能触发，且空格不能把页面滚走 */
function onActivate(fn: () => void) {
  return (ev: React.KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
      ev.preventDefault()
      fn()
    }
  }
}

export function ReplyDraftModalContent({ app, plugin, blocks, cardIds, onClose }: Props) {
  const [entries, setEntries] = useState<ReplyDraftEntry[]>([])
  const [basket, setBasket] = useState<string[]>(cardIds || [])
  const [current, setCurrent] = useState<string>('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [stats, setStats] = useState<UsageStats>({})
  const [showAll, setShowAll] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<string | null>(null)
  const [pendingPreview, setPendingPreview] = useState<{ willDrop: boolean; segment: string } | null>(null)

  const refresh = useCallback(async (prefer?: string) => {
    try {
      const list = await listReplyDrafts(app, plugin)
      setEntries(list)
      setCurrent((prev) => {
        const want = prefer || prev
        return want && list.some((e) => e.file.path === want) ? want : (list[0]?.file.path ?? '')
      })
    } catch (e: any) {
      setMsg('草稿列表读取失败：' + (e?.message || e))
    }
  }, [app, plugin])

  useEffect(() => {
    void refresh()
    // 命令面板直接打开时没有带素材篮，退而从牧场数据里读加工区队列
    if (basket.length === 0) {
      void loadPasture(plugin).then((pd: any) => {
        const ids = (pd?.workshopQueue ?? []).map((x: any) => (typeof x === 'string' ? x : x?.id)).filter(Boolean)
        if (ids.length) setBasket(ids)
      }).catch(() => { /* 读不到就保持空，用户仍可从命令面板进来查看存档 */ })
    }
  }, [refresh]) // eslint-disable-line react-hooks/exhaustive-deps

  // 使用台账：复制 / 标记完成后由全局事件即时刷新（面板与工坊共用同一份）
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const s = computeUsageStats((await loadUsageLedger(plugin)).events)
        if (alive) setStats(s)
      } catch (e) {
        /* 台账读失败不挡主流程 */
        swallow('components/ReplyDraftModal:silent', e)
      }
    }
    void load()
    const onChange = () => void load()
    if (typeof window !== 'undefined') window.addEventListener?.(USAGE_CHANGED_EVENT, onChange)
    return () => {
      alive = false
      if (typeof window !== 'undefined') window.removeEventListener?.(USAGE_CHANGED_EVENT, onChange)
    }
  }, [plugin])

  // 切换草稿时收起未确认的撤销，避免确认框指向另一篇
  useEffect(() => { setPendingRemove(null); setPendingPreview(null) }, [current])

  const byId = new Map<string, HighlightBlock>((blocks || []).map((b) => [String(b.id), b]))
  const basketBlocks = basket.map((id) => byId.get(id)).filter((b): b is HighlightBlock => !!b)
  const cur = entries.find((e) => e.file.path === current) || null
  const dup = basket.length ? findDuplicateDraft(entries, basket) : null
  const visibleEntries = showAll ? entries : entries.slice(0, 20)

  const run = async (fn: () => Promise<void>, okText?: string) => {
    setBusy(true)
    setMsg('')
    try {
      await fn()
      if (okText) setMsg(okText)
    } catch (e: any) {
      setMsg('操作失败：' + (e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const generate = () => void run(async () => {
    if (!basket.length) { setMsg('素材篮是空的：先在工坊里把卡片送进加工区'); return }
    const file = await createReplyDraft(app, plugin, basketBlocks)
    if (!file) { setMsg('生成失败：没有可用的卡片正文'); return }
    await refresh(file.path)
    new Notice(`已生成回复草稿（${basketBlocks.length} 张卡）`)
  })

  const openFile = async (path: string) => {
    const f = app.vault.getAbstractFileByPath(path)
    if (f) { await app.workspace.getLeaf(false).openFile(f); onClose() }
  }

  const copy = (e: ReplyDraftEntry) => void run(async () => {
    const text = await copyReplyDraftText(app, e.file)
    await copyPlain(text)
    // 复制成稿 = 记账的唯一时机；台账是副产品，写失败也不能把「复制成功」报成失败
    let usageMsg = ''
    try {
      const r = await recordDraftUsage(plugin, e.meta, text, blocks)
      usageMsg = r.added > 0
        ? `已记下 ${r.added} 张卡的使用${r.skipped.length ? ` · ${r.skipped.length} 张疑似未用（正文里找不到原文）` : ''}`
        : '这份草稿已经记过账了，重复复制不会重复计数'
    } catch { usageMsg = '使用记录写入失败（不影响复制）' }
    await refresh(e.file.path)
    setMsg(usageMsg)
    new Notice('已复制纯文本 · 不带编号与 frontmatter')
  })

  /** 点 ✕ 不直接删：先读最新正文，预览「会不会动正文 / 动哪一段」，再让用户确认 */
  const askRemove = (e: ReplyDraftEntry, id: string) => void run(async () => {
    let body = e.body
    try {
      const latest = await readReplyDraft(app, e.file)
      if (latest) body = latest.body
    } catch (e) {
      /* 读不到就退回列表里的正文，不阻断确认 */
      swallow('components/ReplyDraftModal:silent', e)
    }
    setPendingPreview(previewCardRemoval(body, byId.get(id)?.content || ''))
    setPendingRemove(id)
  })

  const confirmRemove = (e: ReplyDraftEntry, id: string) => void run(async () => {
    setPendingRemove(null)
    setPendingPreview(null)
    const b = byId.get(id)
    const r = await removeCardFromDraft(app, e.file, id, b?.content)
    await refresh(e.file.path)
    setMsg(r.dropped
      ? '已移除这张卡，正文里那一段也摘掉了'
      : '已从编号清单移除；正文被改过或原文已变，请手动删掉对应段落')
  })

  const cancelRemove = () => { setPendingRemove(null); setPendingPreview(null) }

  return (
    <div className="hb-reply-root">
      {msg && <div className="hb-reply-msg" role="status">{msg}</div>}

      <div className="hb-reply-card">
        <div className="hb-reply-title">✍ 组织一份论坛回复</div>
        <div className="hb-reply-label">
          把挑中的卡片正文汇成草稿，在这里删改、加上自己的话，再复制出去。编号只记在文件的 frontmatter 里，<b>不会进正文，也不会进剪贴板</b>。
        </div>
        <div className="hb-reply-row">
          <button className="hb-reply-btn hb-reply-primary mod-cta" disabled={busy || !basket.length} onClick={generate}>
            ✍ 用素材篮 {basket.length} 张卡生成草稿
          </button>
          <span className="hb-reply-label">存到「田野牧场/回复草稿」，不会被扫成高亮块</span>
        </div>
        {dup && (
          <div className="hb-reply-warn">
            {dup.level === 'exact'
              ? `这批卡和《${dup.entry.meta.title}》完全一样，先想想是不是同一篇回复。`
              : `与《${dup.entry.meta.title}》重合约 ${Math.round(dup.jaccard * 100)}% 的卡片。`}
            {' '}只是提醒，不拦截生成。
          </div>
        )}
      </div>

      <div className="hb-reply-card">
        <div className="hb-reply-row">
          <span className="hb-reply-subtitle">📚 草稿存档 · {entries.length} 篇</span>
          <button className="hb-reply-btn hb-reply-push" disabled={busy} onClick={() => void refresh()}>刷新</button>
        </div>
        {!entries.length && <div className="hb-reply-label">还没有草稿。生成后会自动存档，随时可以回来继续改或复用。</div>}
        <div className="hb-reply-list">
          {visibleEntries.map((e) => (
            <div
              key={e.file.path}
              role="button"
              tabIndex={0}
              aria-label={`打开草稿 ${e.meta.title || '未命名草稿'}`}
              aria-pressed={current === e.file.path}
              className={'hb-reply-card hb-reply-item' + (current === e.file.path ? ' is-active' : '')}
              onClick={() => setCurrent(e.file.path)}
              onKeyDown={onActivate(() => setCurrent(e.file.path))}
            >
              <div className="hb-reply-item-head">
                <b className="hb-reply-item-title">{e.meta.title || '未命名草稿'}</b>
                {e.meta.status === 'completed' && <span className="hb-reply-chip">已完成</span>}
                <span className="hb-reply-label hb-reply-item-time">{fmtTime(e.meta.createdAt)}</span>
              </div>
              <div className="hb-reply-label">{e.meta.cardIds.length} 张卡 · {e.preview || '（正文为空）'}</div>
            </div>
          ))}
        </div>
        {entries.length > 20 && (
          <button className="hb-reply-btn hb-reply-more" onClick={() => setShowAll((v) => !v)}>
            {showAll ? '收起，只看最近 20 篇' : `还有 ${entries.length - 20} 篇 · 显示全部`}
          </button>
        )}
      </div>

      {cur && (
        <div className="hb-reply-card">
          <div className="hb-reply-subtitle">当前草稿 · {cur.meta.title}</div>
          <div className="hb-reply-row">
            <button className="hb-reply-btn hb-reply-primary mod-cta" disabled={busy} onClick={() => copy(cur)}>复制纯文本</button>
            <button className="hb-reply-btn" disabled={busy} onClick={() => void openFile(cur.file.path)}>打开编辑</button>
            <button className="hb-reply-btn" disabled={busy} onClick={() => void run(async () => {
              const completing = cur.meta.status !== 'completed'
              const latest = await readReplyDraft(app, cur.file)
              await markDraftCompleted(app, cur.file, completing)
              if (completing && latest) {
                try {
                  const r = await recordDraftUsage(plugin, latest.meta, latest.body, blocks)
                  setMsg(r.added > 0 ? `已记下 ${r.added} 张卡的使用` : '这份草稿已经记过账了')
                } catch { setMsg('已标记完成；使用记录写入失败（可再点一次复制补记）') }
              }
              await refresh(cur.file.path)
            })}>{cur.meta.status === 'completed' ? '标回未完成' : '标记完成'}</button>
          </div>
          <div className="hb-reply-label">来源卡（点 ✕ 先确认，再决定要不要摘掉正文那一段）</div>
          <div className="hb-reply-row">
            {!cur.meta.cardIds.length && <span className="hb-reply-label">这份草稿已经没有关联卡片</span>}
            {cur.meta.cardIds.map((id) => (
              <span key={id} className="hb-reply-chip">
                <span title={id}>{(byId.get(id)?.title || id).slice(0, 14)}{stats[id] ? ` · ${stats[id].usageCount} 次` : ''}</span>
                <button
                  className="hb-reply-btn hb-reply-chip-x"
                  disabled={busy}
                  aria-label={`撤销卡片 ${byId.get(id)?.title || id}`}
                  onClick={() => askRemove(cur, id)}
                  title="撤销这张卡（会先确认）"
                >✕</button>
              </span>
            ))}
          </div>
          {pendingRemove && (
            <div className="hb-reply-confirm" role="group" aria-label="撤销卡片确认">
              <div className="hb-reply-warn">
                {pendingPreview?.willDrop
                  ? '确认撤销这张卡？会连带删掉草稿正文里的下面这一段，删了不会自动还原：'
                  : '确认移出编号清单？正文里找不到这张卡的原文，正文一个字都不会动。'}
              </div>
              {pendingPreview?.willDrop && <pre className="hb-reply-confirm-pre">{pendingPreview.segment}</pre>}
              <div className="hb-reply-row">
                <button
                  className="hb-reply-btn hb-reply-danger"
                  disabled={busy}
                  onClick={() => confirmRemove(cur, pendingRemove)}
                >{pendingPreview?.willDrop ? '确认删正文这一段' : '确认只移编号'}</button>
                <button className="hb-reply-btn" onClick={cancelRemove}>取消</button>
              </div>
            </div>
          )}
          <pre className="hb-reply-pre">{cur.body || '（正文为空，打开编辑写入即可）'}</pre>
        </div>
      )}

      {topUsedCards(stats, 5).length > 0 && (
        <div className="hb-reply-card">
          <div className="hb-reply-subtitle">📈 常被拿来回复的卡片</div>
          <div className="hb-reply-label">顺手记下来的副产品；同一份草稿反复复制不重复计数</div>
          <div className="hb-reply-row">
            {topUsedCards(stats, 5).map((t) => {
              const title = (byId.get(t.cardId)?.title || t.cardId).slice(0, 16)
              return (
                <span key={t.cardId} className="hb-reply-chip" title={t.cardId}>
                  {title} · 用 {t.usageCount} 次 · 近 30 天 {t.recent30d}
                </span>
              )
            })}
          </div>
        </div>
      )}

      <div className="hb-reply-foot">
        <button className="hb-reply-btn" onClick={onClose}>关闭</button>
      </div>
    </div>
  )
}

/** 命令面板 / 工坊面板共用入口。缺 vault.create 的是测试桩环境，直接跳过，不弹半截窗口 */
export function openReplyDraftModal(app: any, plugin: any, blocks: HighlightBlock[], cardIds: string[] = []): void {
  if (!app?.vault?.create || typeof document === 'undefined' || !document.body) return
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    onOpen() {
      const { contentEl, modalEl } = this
      contentEl.empty()
      modalEl.style.width = 'min(760px, 92vw)'
      modalEl.style.maxHeight = '88vh'
      contentEl.style.overflowY = 'auto'
      this.root = ReactDOM.createRoot(contentEl.createDiv())
      this.root.render(
        React.createElement(ReplyDraftModalContent, {
          app, plugin, blocks, cardIds, onClose: () => this.close(),
        }),
      )
    }
    onClose() { this.root?.unmount() }
  })(app)
  modal.titleEl.setText('回复草稿 · 素材篮与存档')
  modal.open()
}
