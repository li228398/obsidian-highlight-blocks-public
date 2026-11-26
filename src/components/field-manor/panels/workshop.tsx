import { Notice, TFile } from 'obsidian'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { btn, PanelHeader } from '../panelsShared'
import { openCardMenu } from '../../CardMoreMenu'
import { copyText } from '../../../utils/clipboard'
import { openReplyDraftModal } from '../../ReplyDraftModal'
import { loadUsageLedger, computeUsageStats, USAGE_CHANGED_EVENT, type UsageStats } from '../../../services/replyUsageService'
import { swallow } from '../../../utils/swallow'

/** 短文存储首行是「- HH:MM 【短文】标题 #拼接」：预览要跳过标题行与底部脚注 */
function previewFromEssay(content: string): string {
  const keep = content.split(/\r?\n/).filter((l) => {
    const t = l.trim()
    if (!t) return false
    if (t.includes('【短文】')) return false
    if (t === '---') return false
    if (/^\[\d+\]/.test(t)) return false
    return true
  })
  return keep.join(' ').slice(0, 200)
}

/** 普通产物文件（文章库 / 写作台文档）：跳过 frontmatter、标题行与引用脚注，取开头一段正文 */
function previewFromRaw(raw: string, title: string): string {
  let text = raw.replace(/^\uFEFF/, '')
  const fm = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)
  if (fm) text = text.slice(fm[0].length)
  const lines = text.split(/\r?\n/)
  let start = 0
  if (title) {
    const idx = lines.findIndex((l) => l.includes(title))
    if (idx >= 0) start = idx + 1
  }
  const body: string[] = []
  for (let i = start; i < lines.length; i++) {
    const t = lines[i].trim()
    if (!t) continue
    if (t === '---' || t === '## 引用来源' || t === '# 引用来源' || t === '# 拼接内容') break
    if (/^#{1,6}\s/.test(t)) continue
    if (/^\[\d+\]\s/.test(t)) break
    if (/^> \[!/.test(t)) continue
    body.push(t)
    if (body.join(' ').length > 200) break
  }
  return body.join(' ').slice(0, 200)
}

/** 短文单条全文：从含「【短文】」的那一条起，截到下一条短文 / 下一个日期段为止（避免把整个年文件塞进模态） */
function sliceOneEssay(content: string): string {
  const lines = content.split(/\r?\n/)
  let s = -1
  let e = lines.length
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('【短文】')) { s = i; break }
  }
  if (s < 0) return content.trim()
  for (let i = s + 1; i < lines.length; i++) {
    if (lines[i].includes('【短文】') || /^##\s/.test(lines[i].trim())) { e = i; break }
  }
  return lines.slice(s, e).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** 普通产物全文：跳过 frontmatter / 标题行，从该产物标题（或原料引用锚点）起，截到下一个同级标题为止 */
function bodyFromRawFull(raw: string, title: string, ids: string[] = []): string {
  let text = raw.replace(/^\uFEFF/, '')
  const fm = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)
  if (fm) text = text.slice(fm[0].length)
  const lines = text.split(/\r?\n/)
  let start = 0
  if (title) {
    const idx = lines.findIndex((l) => l.includes(title))
    if (idx >= 0) start = idx + 1
  }
  if (start === 0 && ids.length) {
    const idx = lines.findIndex((l) => ids.some((id) => l.includes('^' + id)))
    if (idx >= 0) {
      // 短文条目：从锚点行向上找最近的「【短文】」行作为起点，避免把这条短文的前半段截掉
      let up = idx
      for (let i = idx; i >= 0 && i > idx - 40; i--) { if (lines[i].includes('【短文】')) { up = i; break } }
      start = up
    }
  }
  const body: string[] = []
  for (let i = start; i < lines.length; i++) {
    const t = lines[i].trim()
    if (i > start && /^#{1,3}\s/.test(t)) break
    if (i > start && /^\[\d+\]\s/.test(t)) break
    body.push(lines[i])
  }
  return body.join('\n').replace(/\n{3,}/g, '\n\n').trim() || text.trim().slice(0, 8000)
}

export function WorkshopPanel(props: {
  plugin: any
  app: any
  blocks: any
  busy: any
  pd: any
  selected: any
  toggleSelect: any
  reorderSelected: any
  dragIdRef: any
  viewBlockFull: any
  selectedBlocks: any
  wsAtMap: any
  elapsedDays: any
  nowTick: any
  openSynthesisModal: any
  lastOutput: any
  setLastOutput: any
  onNavigate: any
  draftTitle: any
  setDraftTitle: any
  newDocGroup: any
  setNewDocGroup: any
  folderGroups: any
  draftText: any
  setDraftText: any
  createDraft: any
  draftMode: any
  setDraftMode: any
  continuePath: any
  setContinuePath: any
  workshopCandidates: any
  workshopCandidatesShown: any
  wsUsedFilter: any
  setWsUsedFilter: any
  usedBlockIds: any
  wsUsedCount: any
  workshopDocsOpen: any
  setWorkshopDocsOpen: any
  workshopDocs: any
  setDocsNonce: any
  workshopDocsSorted: any
  workshopDocSnip: any
  docCiteStat: any
  fmtRelTs: any
  openDoc: any
  openFullTextView: any
  removeHistory: any
  clearQueue: () => void
  findExactProduct: any
  findSimilarProduct: any
  flash: any
  setFlash: any
  addFlash: any
  flashList: any
  flashQuery: any
  setFlashQuery: any
  removeFlash: any
  flashTab: any
  setFlashTab: any
  essayNotes: any
}) {
  const {
    plugin,    app,    blocks,    busy,    pd,    selected,    toggleSelect,    reorderSelected,    dragIdRef,    viewBlockFull,    selectedBlocks,    wsAtMap,    elapsedDays,    nowTick,    openSynthesisModal,    lastOutput,    setLastOutput,    onNavigate,    draftTitle,    setDraftTitle,    newDocGroup,    setNewDocGroup,    folderGroups,    draftText,    setDraftText,    createDraft,    draftMode,    setDraftMode,    continuePath,    setContinuePath,    workshopCandidates,    workshopCandidatesShown,    wsUsedFilter,    setWsUsedFilter,    usedBlockIds,    wsUsedCount,    workshopDocsOpen,    setWorkshopDocsOpen,    workshopDocs,    setDocsNonce,    workshopDocsSorted,    workshopDocSnip,    docCiteStat,    fmtRelTs,    openDoc,    openFullTextView,    removeHistory,    clearQueue,    findExactProduct,    findSimilarProduct,    flash,    setFlash,    addFlash,    flashList,    flashQuery,    setFlashQuery,    removeFlash,    flashTab,    setFlashTab,    essayNotes
  } = props
  // 灵感速写板默认收起：它已从集市迁来，避免在工坊里抢占视觉空间
  const [flashOpen, setFlashOpen] = useState(false)
  // 原料区：搜索 + 分页（一次渲染上百张卡会拖慢工坊，默认只出 30 张）
  const [matQuery, setMatQuery] = useState('')
  const [matLimit, setMatLimit] = useState(30)
  // P2 使用台账：复制成稿 / 标记完成后由事件即时刷新。与「已用于合成 N 篇」是两套口径，别混
  const [replyStats, setReplyStats] = useState<UsageStats>({})
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const s = computeUsageStats((await loadUsageLedger(plugin)).events)
        if (alive) setReplyStats(s)
      } catch (e) {
        /* 台账读失败不挡原料列表 */
        swallow('components/field-manor/panels/workshop:silent', e)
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
  // 产物区：搜索 + 按产线筛选（文章库 / 闪念短文）
  const [outQuery, setOutQuery] = useState('')
  const [outKind, setOutKind] = useState<'all' | 'md' | 'essay'>('all')

  // ===== 防重复：当前已选原料 与 每个已有产物 的原料重合度 =====
  // 完全一样 → 🚫（保存会被拦下）；≥60% → ⚠ 提醒先看一眼旧稿
  const selIds: string[] = Array.from(new Set(selected ?? []))
  const selSet = new Set(selIds)
  const jaccardWith = (ids: string[]): number => {
    const r = new Set(ids ?? [])
    if (r.size === 0 || selSet.size === 0) return 0
    let inter = 0
    selSet.forEach((x) => { if (r.has(x)) inter++ })
    const union = selSet.size + r.size - inter
    return union ? inter / union : 0
  }
  const exactDup = selIds.length > 0 ? findExactProduct?.(pd.workshopHistory ?? [], selIds) : null
  const similarDup = selIds.length > 0 ? findSimilarProduct?.(pd.workshopHistory ?? [], selIds, 0.8) : null
  // 合成产物有两条产线，落盘位置不同：
  //   · 选块拼接 / 系列文章 → 工坊「文章库」(workshopFolder)
  //   · 存为短文（灵感速写）→ 「闪念」年笔记 (memoriaFolder)
  // 卡片上标出存放位置，避免"产物怎么跑到写作台文档去了"的困惑
  const memFolder = String(plugin?.settings?.memoriaFolder || '闪念')
  const isEssayOutput = (p: string) => p.startsWith(memFolder + '/')
  // 列表派生（搜索 / 产线筛选 / 分页）都在渲染前算好，避免 JSX 里塞嵌套表达式
  const matQ = matQuery.trim().toLowerCase()
  const matList: any[] = matQ
    ? workshopCandidatesShown.filter((b: any) => ((b.title ?? '') + ' ' + (b.content ?? '') + ' ' + (b.theme ?? '')).toLowerCase().includes(matQ))
    : workshopCandidatesShown
  const matShown: any[] = matList.slice(0, matLimit)
  const outQ = outQuery.trim().toLowerCase()
  // HZ-12：产物区按生成时间**倒序**排（原来沿用插入顺序，更新过的旧记录会留在中间 → 用户"看不到"）。
  const outList: any[] = [...(pd.workshopHistory ?? [])]
    .sort((a: any, b: any) => (b?.time ?? 0) - (a?.time ?? 0))
    .filter((h: any) => {
      if (outKind === 'md' && isEssayOutput(h.file)) return false
      if (outKind === 'essay' && !isEssayOutput(h.file)) return false
      if (!outQ) return true
      return ((h.title ?? '') + ' ' + (h.file ?? '')).toLowerCase().includes(outQ)
    })
  // HZ-12 第二刀：产物筛选（文章库 / 短文）会把刚生成的那条整个滤掉 ——
  // 「存为短文」后筛选停在「文章库」= 界面毫无变化，用户以为没生成。新产物一出现就回到「全部」并清搜索。
  const newestOutId: string | undefined = (pd.workshopHistory ?? [])[0]?.id
  const lastNewestOutRef = useRef<string | null>(null)
  useEffect(() => {
    if (!newestOutId) return
    if (lastNewestOutRef.current === null) { lastNewestOutRef.current = newestOutId; return }
    if (lastNewestOutRef.current !== newestOutId) {
      lastNewestOutRef.current = newestOutId
      setOutKind('all')
      setOutQuery('')
    }
  }, [newestOutId])
  // HZ-14：产物卡要显示「方向 + 绑定文章」，但 WorkshopRecord（types.ts:483）只存 id / title / time /
  // blockIds / file，没有方向与绑定文章字段 → 用 pd.plannedRefs（blockId → directions[] / docPath）按用料反查，
  // 不新增落盘字段（新增字段要过 4 道白名单 + 2 条恢复路径，成本远高于反查）。
  const refByBlock = useMemo(() => {
    const m = new Map<string, any>()
    for (const r of (pd.plannedRefs ?? [])) if (r && r.blockId) m.set(r.blockId, r)
    return m
  }, [pd.plannedRefs])
  const outMeta = (h: any) => {
    const dirs: string[] = []
    const docs: string[] = []
    for (const id of (h.blockIds ?? [])) {
      const r = refByBlock.get(id)
      if (!r) continue
      for (const d of (r.directions ?? [])) if (d && dirs.indexOf(d) < 0) dirs.push(d)
      if (r.docPath && docs.indexOf(r.docPath) < 0) docs.push(r.docPath)
    }
    return { dirs, docs }
  }
  // 产物正文预览：卡片默认展示三行正文，避免只有标题时卡片过扁。
  // 短文产物的正文就在「闪念」年文件里 → 直接与 essayNotes 按标题对齐（零读盘）；
  // 其余产物（文章库 / 写作台文档）按路径缓存读取。
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const histTop: any[] = (pd.workshopHistory ?? []).slice(0, 20)
  const histSig = histTop.map((h: any) => h.id + '|' + h.file).join('~')
  useEffect(() => {
    let alive = true
    void (async () => {
      const out: Record<string, string> = {}
      const essays: any[] = essayNotes ?? []
      for (const h of histTop) {
        const clean = String(h.title || '').replace(/（短文）$/, '').trim()
        const hit = clean.length >= 3 ? essays.find((n: any) => String(n?.content || '').includes(clean)) : undefined
        let text = hit ? previewFromEssay(String(hit.content || '')) : ''
        if (!text) {
          try {
            const f = app.vault.getAbstractFileByPath(h.file)
            if (f instanceof TFile) text = previewFromRaw(await app.vault.cachedRead(f), clean)
          } catch (e) {
            /* 读不到就留空，卡片退化为「暂无预览」 */
            swallow('components/field-manor/panels/workshop:silent', e)
          }
        }
        if (text) out[h.id] = text
      }
      if (alive) setPreviews(out)
    })()
    return () => { alive = false }
  }, [histSig, essayNotes, app])
  /**
   * 「查看全文」正文提取（范围 = 这一条产物本身）：
   * ① 短文：essayNotes 里按原料引用锚点 ^blockId 精确定位那一条（零读盘，绝不混入同文件的其他短文）；
   * ② 其余产物：读文件后按标题 / 锚点切出这一段；
   * ③ 兜底：返回文件路径以免空白。
   */
  const extractOutputBody = async (h: any): Promise<string> => {
    const clean = String(h.title || '').replace(/（短文）$/, '').trim()
    const ids: string[] = (h.blockIds ?? []).filter(Boolean)
    const essays: any[] = essayNotes ?? []
    if (essays.length) {
      const hit = essays.find((n: any) => ids.some((id: string) => String(n?.content || '').includes('^' + id)))
        || (clean.length >= 3 ? essays.find((n: any) => String(n?.content || '').includes(clean)) : undefined)
      if (hit) return sliceOneEssay(String(hit.content || ''))
    }
    try {
      const f = app.vault.getAbstractFileByPath(h.file)
      if (f instanceof TFile) {
        const cut = bodyFromRawFull(await app.vault.cachedRead(f), clean, ids)
        if (cut) return cut
      }
    } catch (e) {
      /* 读不到则走兜底 */
      swallow('components/field-manor/panels/workshop:silent', e)
    }
    return h.file
  }
  return (
      <div className="fm-section fm-section--workshop" id="fm-sec-workshop">
      <div className="fm-tabpane" data-tab="workshop">
        <PanelHeader badge="🛠" title="知识工坊 · 文章写作" subtitle="资料整理与文章创作 · 卡片二次加工" count={<>产物 {(pd.workshopHistory ?? []).length} 篇</>} />

        {/* 工坊概览：一眼看清炉子里有什么、还欠什么 */}
        <div className="fm-statbar">
          <span className="fm-staton"><b>{selected.length}</b> 🧺 待合成</span>
          <span className="fm-staton"><b>{workshopCandidates.length}</b> 🌾 可用原料</span>
          <span className="fm-staton"><b>{(pd.workshopHistory ?? []).length}</b> 📚 已产出</span>
          <span className="fm-staton"><b>{wsUsedCount}</b> ✅ 已用料</span>
        </div>
        <div className="fm-flow">
          <span className="fm-flow-step">🧺 挑原料</span>
          <span className="fm-flow-arrow">→</span>
          <span className="fm-flow-step">🧪 拼接预览</span>
          <span className="fm-flow-arrow">→</span>
          <span className="fm-flow-step">📄 文章 / 📜 短文</span>
          <span className="fm-flow-arrow">→</span>
          <span className="fm-flow-step">📚 进产物库</span>
        </div>

        {/* ══════════ ① 合成高亮块（核心，第一眼可见）══════════ */}
        <div className="fm-subhead" style={{ marginTop: '14px' }}>🧪 合成高亮块</div>
        <div className="fm-insight fm-insight--workshop"><span className="fm-insight-ico">🛠</span><span className="fm-insight-txt">{selected.length < 2 ? <>已选 <b>{selected.length}</b> 块，再选 <b>{2 - selected.length}</b> 块即可拼接成文章</> : <>已选 <b>{selected.length}</b> 块，点下方「🧪 拼接预览」润色后产出</>}{workshopCandidates.length > 0 ? <> · 可用原料 <b>{workshopCandidates.length}</b> 张</> : ''}</span></div>

        {/* 防重复预警：完全重复不给继续按钮（保存时也会再拦一次），高度重合只提醒 */}
        {exactDup && (
          <div className="fm-dupbar fm-dupbar--block">
            <span className="fm-dupbar-ico">🚫</span>
            <span className="fm-dupbar-txt">当前这批原料与已有产物《<b>{exactDup.title || '未命名产物'}</b>》<b>完全一样</b>，再合成就是重复稿。请换掉至少 1 张卡，或打开那篇继续改。</span>
            <button className="fm-btn ghost" style={{ marginLeft: 'auto', fontSize: 11, padding: '2px 9px' }} onClick={() => openDoc(exactDup.file)}>📖 打开旧稿</button>
          </div>
        )}
        {!exactDup && similarDup && (
          <div className="fm-dupbar fm-dupbar--warn">
            <span className="fm-dupbar-ico">⚠</span>
            <span className="fm-dupbar-txt">与已有产物《<b>{similarDup.rec.title || '未命名产物'}</b>》原料重合约 <b>{Math.round(similarDup.jaccard * 100)}%</b>，请先确认不是同一篇。</span>
            <button className="fm-btn ghost" style={{ marginLeft: 'auto', fontSize: 11, padding: '2px 9px' }} onClick={() => openDoc(similarDup.rec.file)}>📖 看旧稿</button>
          </div>
        )}

        {/* 拼接预览：始终可见的大号主按钮，紧跟已选数量提示 */}
        <button className="fm-btn primary" style={{ marginTop: '10px', width: '100%' }} onClick={() => openSynthesisModal()} disabled={busy || selected.length < 2 || !!exactDup} title={exactDup ? '这批原料已与已有产物完全重复，请换掉至少 1 张卡' : '把原料队列里的卡拼接成一篇新文章（可先编辑再保存）'}>{exactDup ? '🚫 原料重复，换卡后再合成' : '🧪 拼接预览（' + selected.length + '）'}</button>

        {/* 第二产线：回复草稿。与「一键成文」相反，正文一个编号 / 锚点都不带 */}
        <button className="fm-btn" style={{ marginTop: '8px', width: '100%' }}
          onClick={() => openReplyDraftModal(app, plugin, blocks, Array.from(new Set(selected ?? [])))}
          disabled={busy}
          title="把素材篮里的卡片正文汇成纯文本草稿，删改后复制去论坛">
          ✍ 回复草稿（{selected.length} 张卡 · 生成 / 存档 / 复制）
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
          正文不带编号与锚点，存在「田野牧场/回复草稿」，不会被当成高亮块扫描。
        </div>

        {lastOutput && (
          <div className="fm-out-banner" style={{ marginTop: '10px' }} onClick={() => openDoc(lastOutput.file)} title={'打开：' + lastOutput.file}>
            <span className="fm-out-ico">🎉</span>
            <span className="fm-out-txt">
              <span>刚产出：<b>{lastOutput.title}</b></span>
              <span className="fm-out-sub">{lastOutput.file} · 用料 {lastOutput.n} 张</span>
            </span>
            <button className="fm-btn primary" style={{ marginLeft: 'auto' }} onClick={(e) => { e.stopPropagation(); openDoc(lastOutput.file) }}>📖 打开产物</button>
            <button className="fm-btn ghost" onClick={(e) => { e.stopPropagation(); setLastOutput(null) }} title="收起提示">✕</button>
          </div>
        )}

        {selected.length > 0 && (<div>
            <div className="fm-sub" style={{ marginTop: '10px', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', opacity: 0.7 }}>已选原料（点卡片看全文，拖拽调整拼接顺序，序号即文中出现顺序）</span>
              <span style={{ fontSize: '11px', opacity: 0.55 }}>共 {selectedBlocks.reduce((s: number, b: any) => s + String(b?.content || b?.title || '').length, 0)} 字</span>
              <button className="fm-btn ghost" style={{ marginLeft: 'auto', fontSize: 11, padding: '2px 9px' }} onClick={() => clearQueue()} disabled={busy} title="把队列清空（块仍在「已留下」，不会被删除）">🧹 清空队列</button>
            </div>
            <div className="fm-selgrid fm-selgrid--clamp" style={{ marginTop: '8px' }}>
            {selected.map((id: any, i: any) => {
              const b = blocks.find((x: any) => x.id === id)
              if (!b) return null
              return (
                <div key={id} className="fm-selcard on" draggable
                  onClick={() => viewBlockFull(b)}
                  title="点击查看全文（拖拽可调整拼接顺序）"
                  onDragStart={(e) => { dragIdRef.current = id; e.dataTransfer.effectAllowed = 'move' }}
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                  onDrop={(e) => { e.preventDefault(); const from = selected.indexOf(dragIdRef.current ?? ''); const to = selected.indexOf(id); if (from >= 0) reorderSelected(from, to); dragIdRef.current = null }}
                >
                  <div className="fm-selcard-title"><span className="fm-ws-no" title="拼接顺序">{i + 1}</span>{b.title || '(无标题)'}</div>
                  <div className="fm-selcard-body">{b.content || '(无正文)'}</div>
                  <div style={{ display: 'flex', gap: '6px', marginTop: '4px', alignSelf: 'flex-start', flexWrap: 'wrap' }}>
                    {/* HZ-11：↑/↓/× 三颗平铺按钮收进一颗 ⋯（移动端卡面只留必要操作） */}
                    <button className="fm-btn ghost" title="更多操作（上移 / 下移 / 移除）" aria-label="更多操作"
                      onClick={(e) => {
                        e.stopPropagation()
                        openCardMenu([
                          { icon: 'arrow-up', title: '上移一位', disabled: i === 0, onClick: () => reorderSelected(i, i - 1) },
                          { icon: 'arrow-down', title: '下移一位', disabled: i === selected.length - 1, onClick: () => reorderSelected(i, i + 1) },
                          { icon: 'x', title: '移除出队列', separatorBefore: true, onClick: () => toggleSelect(id) },
                        ], { anchorEl: e.currentTarget as HTMLElement })
                      }}>⋯</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>)}

        <div className="fm-info" style={{ fontSize: '11px', opacity: 0.75, marginTop: '10px' }}>从下方「选择原料块」选 <b>至少 2 个</b> 高亮块即可拼接。两种产出：①📄 导出为文章＝写入「田野牧场/文章库」的 .md；②📜 存为短文＝纯正文（[n] 角标 + 文末链接注释）追加进 <b>闪念/年.md</b>，不另建文件。始终标注来源与引用脚注。</div>

        <div className="fm-subhead" style={{ marginTop: '14px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>选择原料块（至少 2 个才能拼接）</span>
          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>已合成 {(pd.workshopHistory ?? []).length} 篇产物</span>
          <span style={{ fontSize: '11px', fontWeight: 400, opacity: 0.7 }}>点卡片＝看原文，点卡上「＋ 加入拼接」＝进队列；✅ 角标＝该卡已写进某篇产物，可点角标直达原文</span>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
            <button className={'fm-btn' + (wsUsedFilter === 'all' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setWsUsedFilter('all')}>全部 {workshopCandidates.length}</button>
            <button className={'fm-btn' + (wsUsedFilter === 'fresh' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setWsUsedFilter('fresh')}>🆕 未用过 {workshopCandidates.filter((b: any) => !usedBlockIds.has(b.id)).length}</button>
            <button className={'fm-btn' + (wsUsedFilter === 'used' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setWsUsedFilter('used')}>✅ 已用过 {wsUsedCount}</button>
          </span>
        </div>
        {/* 原料搜索：候选可能有上百张，靠眼睛找不如搜一下 */}
        <div style={{ display: 'flex', gap: '6px', marginTop: '8px', alignItems: 'center' }}>
          <input className="fm-input" value={matQuery} onChange={(e) => { setMatQuery(e.target.value); setMatLimit(30) }} placeholder="🔍 搜索原料（标题 / 正文 / 主题）…" style={{ flex: 1, height: '30px' }} />
          {matQuery && <button className="fm-btn ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setMatQuery('')}>✕</button>}
        </div>
        <div className="fm-selgrid fm-selgrid--clamp" style={{ maxHeight: '320px', overflowY: 'auto' }}>
          {matShown.length === 0 && <div className="fm-empty">没有匹配的原料卡{wsUsedFilter !== 'all' ? '（可切回「全部」看看）' : ''}</div>}
          {matShown.map((b) => {
            const on = selected.includes(b.id)
            const used = (() => { const arr = []; for (const h of (pd.workshopHistory ?? [])) { if ((h.blockIds ?? []).includes(b.id)) arr.push({ id: h.id, title: h.title, time: h.time, file: h.file }) } return arr.length ? arr : undefined })()
            const uTip = used ? '已用于 ' + used.length + ' 篇：' + used.map((h) => h.title).join('、') : ''
            // 状态只给一个：原先「已用 N 篇」角标与加入按钮各占一行，窄屏会把卡片撑得很高
            const st = on
              ? { text: '✓ 已加入', style: { background: 'rgba(168,85,247,.18)', color: 'color-mix(in srgb, var(--interactive-accent) 78%, var(--text-normal))' }, tip: '已在拼接队列，点右侧按钮可移出' }
              : used
                ? { text: '✅ 已用 ' + used.length + ' 篇', style: { background: 'color-mix(in srgb, var(--text-warning) 18%, transparent)', color: 'var(--text-warning)' }, tip: uTip }
                : { text: '🆕 未用', style: { background: 'color-mix(in srgb, var(--text-muted) 16%, transparent)', color: 'var(--text-muted)' }, tip: '还没被任何产物用过' }
            const len = (b.content || b.title || '').length
            return (
              <div key={b.id} className={'fm-selcard' + (on ? ' on' : '') + (used ? ' fm-selcard--used' : '')} onClick={() => viewBlockFull(b)} title={(used ? uTip + '\n' : '') + '点击查看原文；加入拼接队列请点卡片下方按钮'}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                  <div className="fm-selcard-title" style={{ flex: 1, minWidth: 0 }}>
                    <span className="fm-selcard-st" style={st.style} title={st.tip}>{st.text}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title || ''}</span>
                    {replyStats[b.id]?.usageCount > 0 && (
                      <span className="fm-badge fm-badge--reply" style={{ fontSize: 9, padding: '1px 5px', borderRadius: 6, whiteSpace: 'nowrap' }} title={'回复草稿里用过 ' + replyStats[b.id].usageCount + ' 次'}>
                        ✍ {replyStats[b.id].usageCount}
                      </span>
                    )}
                    <span className="fm-selcard-len" style={{ marginLeft: 'auto' }}>{len} 字</span>
                  </div>
                  <button className={'fm-btn fm-btn-add' + (on ? ' on' : '')} onClick={(e) => { e.stopPropagation(); toggleSelect(b.id) }} title={on ? '移出拼接队列' : '加入拼接队列（满 2 张即可拼接）'} aria-label={on ? '移出拼接队列' : '加入拼接队列'}>{on ? '✓' : '＋'}</button>
                </div>
                <div className="fm-selcard-body">{b.content || b.title || ''}</div>
                {used && (
                  <div className="fm-used-tag" onClick={(e) => { e.stopPropagation(); onNavigate(used[0].file) }} title={uTip + '（点击打开最近一篇）'}>
                    <span className="fm-used-count">{used.length}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>已用 {used.length} 篇 · {used[0].title.length > 10 ? used[0].title.slice(0, 10) + '…' : used[0].title}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {matList.length > matLimit
          ? <button className="fm-btn" style={{ width: '100%', marginTop: '6px' }} onClick={() => setMatLimit((n) => n + 30)}>加载更多（还有 {matList.length - matLimit} 张）</button>
          : matList.length > 0 && <div className="fm-sub" style={{ fontSize: 11, opacity: 0.55, marginTop: '4px' }}>已显示全部 {matList.length} 张原料</div>}

        {/* ══════════ ② 写作台文章管理 ══════════ */}
        <div className="fm-subhead" style={{ marginTop: '18px' }}>📂 写作台文章管理</div>

        <div className="fm-subhead" style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>📚 合成产物 <span className="fm-count">{(pd.workshopHistory ?? []).length}</span></span>
          <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.65 }}>点卡片展开 / 收起全文</span>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
            <button className={'fm-btn' + (outKind === 'all' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setOutKind('all')}>全部</button>
            <button className={'fm-btn' + (outKind === 'md' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setOutKind('md')}>🧩 文章库</button>
            <button className={'fm-btn' + (outKind === 'essay' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setOutKind('essay')}>🧵 短文</button>
          </span>
        </div>
        {(pd.workshopHistory ?? []).length > 0 && (
          <div style={{ display: 'flex', gap: '6px', marginTop: '6px', alignItems: 'center' }}>
            <input className="fm-input" value={outQuery} onChange={(e) => setOutQuery(e.target.value)} placeholder="🔍 搜索产物（标题 / 文件名）…" style={{ flex: 1, height: '30px' }} />
            {outQuery && <button className="fm-btn ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setOutQuery('')}>✕</button>}
          </div>
        )}
        {(pd.workshopHistory ?? []).length === 0 && <div className="fm-empty"><span className="fm-empty-ico">🧪</span>还没有文章产物 —— 在下面选几张卡合成为第一篇文章。</div>}
        <div className="fm-masonry">
          {outList.length === 0 && (pd.workshopHistory ?? []).length > 0 && <div className="fm-empty">没有匹配的产物</div>}
          {outList.map((h) => {
            const jac = jaccardWith(h.blockIds ?? [])
            const isExact = jac >= 0.999 && selIds.length > 0
            // HZ-13：点卡片从「弹窗查看全文」改成「原地展开/收起」——移动端少跳一层
            // HZ-14：布局重构 —— 顶行「日期 … ⋯」→ 标题另起一行 → 正文 → 虚线分割 → 底部「方向 / 绑定文章 / 用料」
            const meta = outMeta(h)
            const dirText = meta.dirs.length > 2
              ? meta.dirs.slice(0, 2).join(' / ') + ' +' + (meta.dirs.length - 2)
              : meta.dirs.join(' / ')
            const docName = meta.docs.length ? (meta.docs[0].split('/').pop() || meta.docs[0]) : ''
            const dupPct = Math.round(jac * 100)
            return (
            <div key={h.id} className={'fm-card fm-card--output' + (isExact ? ' fm-card--dupblock' : jac >= 0.6 ? ' fm-card--dupwarn' : '')} style={{ cursor: 'pointer' }} onClick={(e) => {
              const card = e.currentTarget as HTMLElement
              const body = card.querySelector('.fm-card-outbody') as HTMLElement | null
              if (!body) return
              const open = body.dataset.open === '1'
              body.dataset.open = open ? '0' : '1'
              body.style.webkitLineClamp = open ? '3' : 'unset'
              body.style.overflow = open ? 'hidden' : 'visible'
              body.style.opacity = body.dataset.empty === '1' ? '0.35' : '1'
            }} title={'点击展开/收起全文：' + (h.title || '合成产物')}>
              {/* HZ-14 顶行：日期在左，更多菜单在右上角（原先 ⋯ 在卡底要和「打开原文」挤一行） */}
              <div className="fm-out-head">
                <span className="fm-out-date" title={'生成于 ' + new Date(h.time).toLocaleString('zh-CN')}>📅 {new Date(h.time).toLocaleDateString('zh-CN')}</span>
                {isExact && <span className="fm-out-meta" style={{ color: 'var(--text-error)' }} title="与当前已选原料完全一样，再合成会被拦下">🚫 原料重复</span>}
                {!isExact && jac >= 0.6 && <span className="fm-out-meta" style={{ color: 'var(--text-warning)' }} title={'与当前已选原料重合约 ' + dupPct + '%'}>⚠ 重合 {dupPct}%</span>}
                {/* HZ-13：卡面只留「打开原文」在底行，其余（闪念定位 / 删除）收进 ⋯ */}
                <button className="fm-btn ghost fm-out-more" title="更多操作（闪念定位 / 删除）" aria-label="更多操作"
                  onClick={(e) => {
                    e.stopPropagation()
                    openCardMenu([
                      {
                        icon: 'compass',
                        title: '💭 在闪念中定位',
                        disabled: !h.memoriaPath,
                        onClick: () => {
                          void (plugin as any)?.activateMemoriaView?.()
                          const f = app.vault.getAbstractFileByPath(h.memoriaPath as string)
                          if (f instanceof TFile) {
                            void app.workspace.getLeaf().openFile(f).then(() => {
                              try { (app.workspace.getLeaf() as any).setEphemeralState?.({ line: h.memoriaLine ?? 0 }) } catch (e) {
                                /* 旧版本忽略定位 */
                                swallow('components/field-manor/panels/workshop:silent', e)
                              }
                            })
                          }
                        },
                      },
                      {
                        icon: 'trash',
                        title: '从产物库删除（不动磁盘文件）',
                        separatorBefore: true,
                        disabled: busy,
                        onClick: () => {
                          if (window.confirm('从工坊产物库移除《' + (h.title || '未命名') + '》？\n只删这条记录，磁盘上的文件不会被删除。')) removeHistory(h.id)
                        },
                      },
                    ], { anchorEl: e.currentTarget as HTMLElement })
                  }}>⋯</button>
              </div>
              <div className="fm-card-title" style={{ marginTop: 0 }}>🧾 {h.title}</div>
              {/* 默认三行预览；点卡片原地展开（原先要弹窗） */}
              <div className="fm-card-outbody" data-open="0" data-empty={previews[h.id] ? '0' : '1'} style={{
                fontSize: '11.5px', lineHeight: '1.5', marginTop: '4px', minHeight: '44px',
                opacity: previews[h.id] ? 0.72 : 0.35, whiteSpace: 'pre-wrap',
                display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              } as React.CSSProperties}>{previews[h.id] || '（暂无正文预览）'}</div>
              {/* HZ-14 底行：方向 + 绑定文章（虚线以上是正文）；两者都从 pd.plannedRefs 反查 */}
              <div className="fm-out-foot">
                {dirText
                  ? <span className="fm-out-tag" title={'引用方向：' + meta.dirs.join('、')}>🧭 {dirText}</span>
                  : <span className="fm-out-tag" title="这张产物用的原料还没在集市定方向">🧭 未定方向</span>}
                {docName && <span className="fm-out-tag fm-out-tag--doc" title={'绑定文章：' + meta.docs[0]}>📄 {docName}</span>}
                <span className="fm-out-meta">{isEssayOutput(h.file) ? '💭 闪念' : '📁 文章库'} · 用料 {(h.blockIds ?? []).length} 张</span>
                <button className="fm-link-btn" style={{ marginTop: 0, marginLeft: 'auto' }} onClick={(e) => { e.stopPropagation(); openDoc(h.file) }} title={'打开原文：' + h.file}>📖 打开原文</button>
              </div>
            </div>
            )
          })}
        </div>

        <div className="fm-detail" style={{ marginTop: '16px' }}>
          <div className="fm-subhead" style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginTop: 0 }} onClick={() => setWorkshopDocsOpen(!workshopDocsOpen)}>
            <span>{workshopDocsOpen ? '▼' : '▶'}</span>
            <span>📂 写作区文档 ({workshopDocs.length})</span>
            <span style={{ fontSize: '10px', opacity: 0.5, marginLeft: 'auto' }}>{workshopDocs.length > 0 ? '单击打开' : '暂无文档'}</span>
            <button className="fm-btn ghost" style={{ fontSize: 11, padding: '2px 10px', marginLeft: '8px' }} onClick={(e) => { e.stopPropagation(); setDocsNonce((x: any) => x + 1) }}>🔄</button>
          </div>
          {workshopDocsOpen && workshopDocs.length > 0 && (<div style={{ marginTop: '6px', maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--background-modifier-border)', borderRadius: 10 }}>
            {workshopDocsSorted.slice(0, 20).map((pt: any) => {
              const m = workshopDocSnip[pt]
              if (!m) return null
              const cs = docCiteStat ? docCiteStat[pt] : null
              return (<div key={pt} className="fm-docrow" onClick={() => openDoc(pt)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', cursor: 'pointer', borderBottom: '1px solid var(--background-modifier-border)', fontSize: 12, transition: 'background .1s' }} onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--background-primary-alt)' }} onMouseLeave={(e) => { e.currentTarget.style.background = '' }}>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>📄 {m.name.replace(/\.md$/, '')}</span>
                {m.isSynth && (<span className="fm-badge" style={{ fontSize: 9, padding: '1px 5px', borderRadius: 6, background: 'color-mix(in srgb, var(--text-success) 15%, transparent)', color: 'var(--text-muted)' }}>合成</span>)}
                {/* 集市↔写作台联动：本文被集市的引用方向绑定，显示引用进度 */}
                {cs && (<span className="fm-badge" style={{ fontSize: 9, padding: '1px 5px', borderRadius: 6, background: 'rgba(14,165,233,.15)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }} title={'集市里有 ' + cs.dirs + ' 个引用方向绑定到本文，已实际引用 ' + cs.cited + '/' + cs.total + ' 块'}>🧭{cs.dirs} · {cs.cited}/{cs.total}</span>)}
                <span style={{ fontSize: 10, opacity: 0.45, whiteSpace: 'nowrap' }}>{m.mtime ? fmtRelTs(m.mtime) : '—'}</span>
              </div>)
            })}
          </div>)}
        </div>

        {/* 新建文章草稿 / 续写既有文章 */}
        <div className="fm-detail" style={{ marginTop: '16px' }}>
          <div className="fm-subhead" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>✍ {draftMode === 'new' ? '新建文章草稿' : '续写既有文章'}</span>
            <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
              <button className={'fm-btn' + (draftMode === 'new' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setDraftMode('new')}>✨ 新建文章</button>
              <button className={'fm-btn' + (draftMode === 'continue' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setDraftMode('continue')}>📝 续写既有文章</button>
            </span>
          </div>
          {draftMode === 'new' ? (
            <>
              <div className="fm-sub" style={{ marginTop: '6px', marginBottom: '8px' }}>从空白起头：生成「# 标题」与「## 写作构想与草稿」，创建后直接在本编辑器（Obsidian）打开续写。</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input className="fm-input" value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="文章标题…" style={{ flex: '1 1 200px', minWidth: '160px' }} />
                <button className="fm-btn primary" onClick={createDraft} disabled={busy || !draftTitle.trim()}>📝 创建并打开</button>
                <input className="fm-input" value={newDocGroup} onChange={(e) => setNewDocGroup(e.target.value)} placeholder="分组（可空=根目录）" list="fm-folder-groups" style={{ flex: '1 1 140px', minWidth: '120px' }} />
                <datalist id="fm-folder-groups">{folderGroups.map((g: any) => <option key={g} value={g} />)}</datalist>
              </div>
            </>
          ) : (
            <>
              <div className="fm-sub" style={{ marginTop: '6px', marginBottom: '8px' }}>选一篇已有文章，内容会插入它的「## 写作构想与草稿」段<b>顶部</b>（最新构想在最上）；若该文没有这个段，则在文末自动补建。<b>不会覆盖已有内容。</b></div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <select className="dropdown" value={continuePath} onChange={(e) => setContinuePath(e.target.value)} style={{ flex: '1 1 240px', minWidth: '180px' }}>
                  <option value="">选择要续写的文章…</option>
                  {workshopDocs.map((pt: any) => <option key={pt} value={pt}>{String(pt).split('/').pop()?.replace(/\.md$/, '') || pt}</option>)}
                </select>
                <button className="fm-btn primary" onClick={createDraft} disabled={busy || !continuePath || !draftText.trim()} title={!continuePath ? '先选择要续写的文章' : !draftText.trim() ? '先填写要插入的写作构想 / 草稿内容' : '插入到该文「## 写作构想与草稿」段顶部并打开'}>📝 续写并打开</button>
              </div>
              {workshopDocs.length === 0 && <div className="fm-sub" style={{ marginTop: '6px', opacity: 0.7 }}>还没有写作区文档，可先点上方「📂 写作区文档」刷新，或用「✨ 新建文章」起一篇。</div>}
            </>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: '10px' }}>
            <span style={{ fontSize: 11, opacity: 0.65 }}>✏️ 写作构想与草稿</span>
            <span style={{ fontSize: 10, opacity: 0.45 }} title="该内容会被插入到目标文档的「## 写作构想与草稿」段顶部">（将插入到目标的「写作构想与草稿」段顶部）</span>
            <span style={{ fontSize: 10, opacity: 0.45, marginLeft: 'auto', whiteSpace: 'nowrap' }}>{draftText.trim().length} 字</span>
          </div>
          <textarea className="fm-input" value={draftText} onChange={(e) => setDraftText(e.target.value)} placeholder="写作构想与草稿（一句话也行）…" style={{ minHeight: '60px', marginTop: '4px' }} />
        </div>

        {/* ══════════ ③ 灵感速写板（从知识集市迁入 · 默认收起以压缩占用）══════════ */}
        <div className="fm-detail" style={{ marginTop: '16px' }}>
          <div className="fm-subhead" style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginTop: 0 }} onClick={() => setFlashOpen(!flashOpen)}>
            <span>{flashOpen ? '▼' : '▶'}</span>
            <span>💡 灵感速写板 <span className="fm-count">{flashList.length}</span></span>
            {(essayNotes?.length ?? 0) > 0 && <span style={{ fontSize: 10, opacity: 0.55 }}>📜 短文 {essayNotes.length}</span>}
            <span style={{ fontSize: '10px', opacity: 0.5, marginLeft: 'auto' }}>{flashOpen ? '3 秒记灵感 → 存入「闪念」年文件' : '点击展开记录灵感'}</span>
          </div>
          {flashOpen && (
            <div style={{ marginTop: '8px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <textarea className="fm-input" value={flash} onChange={(e) => setFlash(e.target.value)} placeholder="一闪而过的念头，先记下来…" style={{ minHeight: '38px' }} />
                <button className="fm-btn primary" style={{ alignSelf: 'flex-end' }} onClick={addFlash} disabled={busy || !flash.trim()}>记下</button>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' }}>
                <input className="fm-input" style={{ flex: 1, minWidth: '140px' }} value={flashQuery} onChange={(e) => setFlashQuery(e.target.value)} placeholder="🔍 搜索灵感（内容 / 标签）…" />
                <span style={{ display: 'inline-flex', gap: 4 }}>
                  <button className={'fm-btn' + (flashTab === 'all' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setFlashTab('all')}>全部</button>
                  <button className={'fm-btn' + (flashTab === 'idea' ? ' primary' : ' ghost')} style={{ fontSize: 11, padding: '2px 9px' }} onClick={() => setFlashTab('idea')}>💡 灵感</button>
                </span>
                <button className="fm-btn ghost" style={{ fontSize: 11 }} onClick={() => { void (plugin as any)?.activateMemoriaView?.() }}>打开闪念视图</button>
              </div>
              {flashList.length === 0 && <div className="fm-empty" style={{ marginTop: '8px' }}>还没有灵感，随手记一条 💡</div>}
              <div className="fm-flashgrid" style={{ marginTop: '8px', maxHeight: '240px', overflowY: 'auto' }}>
                {flashList.slice(0, 12).map((n: any) => {
                  const full = n.content || ''
                  const tgs = (n.tags || []).filter((x: any) => x && x !== '闪念')
                  return (
                    <div key={n.id} className="fm-card fm-flashcard">
                      <div style={{ fontSize: '12.5px', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{full || '(空)'}</div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '6px' }}>
                        <span style={{ fontSize: '11px', opacity: 0.55 }}>{n.date} {n.time}</span>
                        {tgs.slice(0, 4).map((x: any) => <span key={x} className="fm-flashtag">#{x}</span>)}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                        <button className="fm-btn ghost" onClick={() => openFullTextView((n.content || '').slice(0, 18) || '闪念', n.content || '')}>全文</button>
                        <button className="fm-btn ghost" onClick={() => { void copyText(full, { ok: '已复制灵感内容', label: '工坊·复制灵感' }) }}>复制</button>
                        <button className="fm-btn danger" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => {
                          if (!window.confirm('删除这条灵感？\n' + (full || '').slice(0, 40) + '\n删除后不可恢复。')) return
                          void removeFlash(n)
                        }}>删</button>
                      </div>
                    </div>
                  )
                })}
              </div>
              {flashList.length > 12 && <div className="fm-sub" style={{ marginTop: '6px', fontSize: 11, opacity: 0.6 }}>仅显示最近 12 条，完整管理请点「打开闪念视图」</div>}
            </div>
          )}
        </div>
      </div>
</div>
  )
}
