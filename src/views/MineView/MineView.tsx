/**
 * 矿脉视图（D2 + 分组/筛选打磨轮）
 *
 * 只推荐、不自动摘：列表里每条候选都带「为什么推它」的一句话理由与两个明确操作
 * （摘成高亮块 / 跳过）。写操作全部复用既有链路（AddBlockModal 的段落替换），
 * 不在这里新造任何写入逻辑。
 *
 * 交互能力：
 *  - 按文件分组，组头可折叠/展开（状态持久化），支持「全部展开 / 全部收起」
 *  - 筛选：只看高分 + 按信号多选；排序：分数 / 最近编辑 / 字数
 *  - 跳过记录可见可清空（撤销跳过 = 清空后重扫）
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { App, Menu, Notice, TFile, setIcon } from 'obsidian'
import { AddBlockModal } from '../../components/AddBlockModal'
import { collectMiningCandidates, splitParagraphs, paragraphFingerprint, SIGNAL_LABELS, buildMineStatusText, buildMineEmptyText, DEFAULT_VEIN_THRESHOLDS, type Candidate, type MineScanSummary, type SignalKey, type Veins, type VeinThresholdOverride } from '../../services/mining'
import { saveSettings } from '../../core/storage'
import {
  addIgnored,
  emptyIgnored,
  loadCollapsed,
  loadIgnored,
  loadCache,
  saveCache,
  saveCollapsed,
  saveIgnored,
  type MineDecision,
  type MineIgnoredItem,
} from '../../services/mining/mineStore'
import { findLatentThemes, type ThemeSuggestion } from '../../services/mining/latentThemes'
import { isMobile } from '../index'
import { swallow } from '../../utils/swallow'


/** Obsidian 内置图标：按钮图标统一走 setIcon，不各写一套 SVG。
 *  测试环境可能没 mock setIcon，所以做一次存在性判断，避免冒烟测试崩。 */
function MineIcon({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (ref.current && typeof setIcon === 'function') setIcon(ref.current, name)
  }, [name])
  return <span ref={ref} className="hb-mine-icon" aria-hidden="true" />
}

type SortBy = 'score' | 'recent' | 'length'

const SORT_LABELS: Record<SortBy, string> = {
  score: '按推荐分',
  recent: '按文件最近编辑',
  length: '按段落长短',
}

/** 筛选 chip 用短标签（完整理由放 title 里，否则筛选条会被长句撑爆） */
const SIGNAL_CHIP_LABELS: Record<SignalKey, string> = {
  'edit-hot-sparse': '最近在改',
  'backlink-dense-sparse': '常被引用',
  cluster: '周围高产',
  variant: '疑似变体',
  density: '长短适中',
  'long-dwell': '停留久',
}

/** long-dwell 尚无 per-file 停留数据、从不命中，点了一定筛成空 → 不给它 chip；
 *  variant（2026-11-10）虽不计推荐分、只作核对角标，仍要能筛出来核对。 */
const ACTIVE_SIGNALS = (Object.keys(SIGNAL_CHIP_LABELS) as SignalKey[]).filter(k => k !== 'long-dwell')

interface Props {
  app: App
  plugin: any
  onClose: () => void
}

export function MineView({ app, plugin, onClose }: Props) {
  const [candidates, setCandidates] = useState<Candidate[]>([])
  /** 低置信候选（未过 30 分线、按分数自动补足的那部分）：用于打角标与「收起低置信」 */
  const [nearMiss, setNearMiss] = useState<Candidate[]>([])
  /** 收起低置信：默认展示，勾上后只看过推荐线的 */
  const [hideLow, setHideLow] = useState(false)
  /** 从「富矿体检」点「看候选」跳过来时，只看该文件 */
  const [fileOnly, setFileOnly] = useState<string | null>(null)
  /**
   * HZ-34「回升探索」：把以前「跳过」掉的段重新放回候选池再探一遍。
   * 不改任何数据、不改推荐算法，只是扫描后不再按跳过记录过滤；「已摘」的仍然滤掉（避免重复摘同一段）。
   */
  const [resurface, setResurface] = useState(false)
  const resurfaceRef = useRef(false)
  /** 当前这批候选里哪些是「回升」回来的（渲染时打标，便于和正常候选区分） */
  const [resurfacedFps, setResurfacedFps] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState<(MineScanSummary & { at: number }) | null>(null)
  const [busy, setBusy] = useState(true)
  /** 扫描进度（done/total）：跑起来后每 120ms 至少刷新一次，避免几百次重渲染 */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [highOnly, setHighOnly] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [signals, setSignals] = useState<Set<SignalKey>>(new Set())
  const [sortBy, setSortBy] = useState<SortBy>('score')
  const [ignoredCount, setIgnoredCount] = useState(0)
  const [capturedCount, setCapturedCount] = useState(0)
  /** 'none' 看候选；'skipped' / 'captured' 看对应处理记录（可逐条恢复） */
  const [showProcessed, setShowProcessed] = useState<'none' | MineDecision>('none')
  /** 页签：候选段 / 富矿体检（整篇排行）/ 潜主题（共现聚类，2026-10-20 并入，不单开视图） */
  const [tab, setTab] = useState<'candidates' | 'veins' | 'themes'>('candidates')
  /** 潜主题建议（标签共现聚类） */
  const [themes, setThemes] = useState<ThemeSuggestion[]>([])
  /** 移动端筛选区默认收起：首屏只留「筛选 ▾ / 只看高分 / 排序」一行，展开才铺开六个信号 */
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [veins, setVeins] = useState<Veins>({
    longUntouched: [],
    activeSparse: [],
    distribution: { rich: 0, medium: 0, harvested: 0, sparse: 0, total: 0 },
    thresholds: DEFAULT_VEIN_THRESHOLDS,
    thresholdSource: 'auto',
  })
  /** 富矿体检阈值面板是否展开（默认收起，标题行直接显示实际生效值） */
  const [veinCfgOpen, setVeinCfgOpen] = useState(false)
  /** 阈值输入草稿（空字符串 = 跟随自适应，不落盘） */
  const [veinDraft, setVeinDraft] = useState<Record<'longWords' | 'activeMinWords' | 'activeDays' | 'activeMaxBlocks', string>>(() => {
    const cur = (plugin.settings?.veinThresholds ?? {}) as VeinThresholdOverride
    const str = (v?: number) => (typeof v === 'number' && v > 0 ? String(v) : '')
    return {
      longWords: str(cur.longWords),
      activeMinWords: str(cur.activeMinWords),
      activeDays: str(cur.activeDays),
      activeMaxBlocks: str(cur.activeMaxBlocks),
    }
  })
  const [processedItems, setProcessedItems] = useState<MineIgnoredItem[]>([])
  /**
   * 处理记录面板的正文回显：fingerprint → 正文。
   *
   * v4 起缓存不再存正文（11MB → 约 1MB），所以这里不再启动时全量拷贝一份，
   * 而是等用户真打开处理面板时**按需回读**：读涉及的几个文件，用段落指纹反查正文。
   */
  const [processedTexts, setProcessedTexts] = useState<Record<string, string>>({})
  /** 批量逐条摘：队列与剩余条数（0 = 未启动）。逐条弹确认框，用户取消即跳到下一条 */
  const batchRef = useRef<{ queue: Candidate[]; index: number } | null>(null)
  const [batchRemain, setBatchRemain] = useState(0)
  const ignoredRef = useRef<Set<string>>(new Set())
  const mobile = isMobile()

  const keyOf = (c: Candidate) => `${c.record.filePath}:${c.record.startLine}`

  /** 按需给处理记录补正文：每文件只读一次，靠段落指纹匹配（文件变了就显示提示） */
  const hydrateProcessedTexts = useCallback(async (items: MineIgnoredItem[]) => {
    const byFile = new Map<string, Set<string>>()
    for (const it of items) {
      const set = byFile.get(it.filePath) ?? new Set<string>()
      set.add(it.fingerprint)
      byFile.set(it.filePath, set)
    }
    const found: Record<string, string> = {}
    for (const [path, fps] of byFile) {
      try {
        const file = app.vault.getAbstractFileByPath(path)
        if (!(file instanceof TFile)) continue
        const lines = (await app.vault.cachedRead(file)).split('\n')
        for (const para of splitParagraphs(lines.join('\n'))) {
          const fp = paragraphFingerprint(para.text)
          if (fp && fps.has(fp)) found[fp] = lines.slice(para.startLine - 1, para.endLine).join('\n')
        }
      } catch (e) {
        // 读不了就跳过：面板会显示「可能文件已改动」的兜底文案
        swallow('views/MineView/MineView:silent', e)
      }
    }
    setProcessedTexts(found)
  }, [app])

  /**
   * 推荐线档位（HB-12 阶段二，2026-11-12）：替代已消失的「放宽推荐线」布尔开关。
   * 严格 = 只留过 30 分线的段（找不到就承认找不到）；均衡 = 默认补到 12 条；宽松 = 补到 30 条。
   * 档位存设置，跨会话保持；切换只需重排（缓存命中，不重新读盘）。
   */
  const mineStrictness = ((plugin.settings?.mineStrictness ?? 'balanced') as 'strict' | 'balanced' | 'loose')

  const run = useCallback(async () => {
    setBusy(true)
    try {
      const ignored = await loadIgnored(app, plugin.manifest.id)
      const skippedFps = new Set(ignored.items.filter(i => (i.kind ?? 'skipped') === 'skipped').map(i => i.fingerprint))
      // 回升模式：跳过记录不再参与过滤（它们要重新出现在候选里）；「已摘」始终过滤
      ignoredRef.current = new Set(
        ignored.items
          .filter(i => !(resurfaceRef.current && (i.kind ?? 'skipped') === 'skipped'))
          .map(i => i.fingerprint)
      )
      setResurfacedFps(resurfaceRef.current ? skippedFps : new Set<string>())
      setIgnoredCount(ignored.items.filter(i => (i.kind ?? 'skipped') === 'skipped').length)
      setCapturedCount(ignored.items.filter(i => i.kind === 'captured').length)
      const savedCollapsed = await loadCollapsed(app, plugin.manifest.id)
      setCollapsed(new Set(savedCollapsed))
      const cache = await loadCache(app, plugin.manifest.id)
      // 几百个文件逐个读盘，不能只给一个「扫描中…」没反馈；进度条由这里驱动
      let lastTick = 0
      const res = await collectMiningCandidates({
        app,
        blocks: plugin.blocks ?? [],
        cache,
        // 传 dataVersion 才能命中 shingles 缓存：块数据没变就不重算 400 块的 shingle 集合
        dataVersion: (plugin as unknown as { dataVersion?: number }).dataVersion ?? 0,
        // 富矿体检阈值：设置里有正数就覆盖，留空则按本次字数分布自适应
        vein: (plugin.settings?.veinThresholds ?? {}) as VeinThresholdOverride,
        // 推荐线档位：严格档不补低置信，宽松档补到 30 条
        grade: mineStrictness === 'strict'
          ? { maxLowConfidence: 0 }
          : mineStrictness === 'loose'
            ? { targetCount: 30, maxLowConfidence: 40 }
            : undefined,
        onProgress: (done, total) => {
          const now = Date.now()
          // 节流：300 个文件不该触发 300 次重渲染
          if (done >= total || now - lastTick > 120) {
            lastTick = now
            setProgress({ done, total })
          }
        },
      })
      setVeins(res.veins)
      // 潜主题：用当前库里的块现算（标签共现聚类），不落盘、不改数据
      setThemes(findLatentThemes(plugin.blocks ?? []))
      await saveCache(app, plugin.manifest.id, res.cache)
      const notIgnored = (c: Candidate) => !ignoredRef.current.has(c.record.fingerprint)
      const visible = res.candidates.filter(notIgnored)
      const lowVisible = res.lowConfidence.filter(notIgnored)
      setCandidates(visible)
      setNearMiss(lowVisible)
      setStatus({
        total: res.total,
        covered: res.covered,
        scanned: res.scanned,
        skipped: res.skipped,
        paragraphs: res.paragraphs,
        shown: visible.length,
        recommended: Math.max(0, visible.length - lowVisible.length),
        aboveLineCount: res.aboveLineCount,
        effectiveLine: res.effectiveLine,
        at: Date.now(),
      })
    } catch (e) {
      new Notice('矿脉扫描失败：' + String(e), 6000)
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }, [app, plugin, mineStrictness])

  useEffect(() => { void run() }, [run])

  /** 切换推荐线档位：先落盘再重排，保证下次打开保持一致 */
  const changeStrictness = async (v: 'strict' | 'balanced' | 'loose') => {
    if (v === mineStrictness) return
    plugin.settings.mineStrictness = v
    try {
      await saveSettings(plugin, plugin.settings)
    } catch (e) {
      new Notice('档位保存失败：' + String(e), 5000)
      return
    }
    new Notice(v === 'strict' ? '推荐线：严格（只显示过 30 分线的段落）' : v === 'loose' ? '推荐线：宽松（最多补到 30 条）' : '推荐线：均衡（默认 12 条）')
    await run()
  }

  /**
   * 保存富矿体检阈值并重扫。
   * 空 / 0 / 非数字 = 跟随自适应（不写进设置），所以清空输入再保存就能回到自适应。
   */
  const saveVeinCfg = async () => {
    const posInt = (v: string): number | undefined => {
      const n = Number(v.trim())
      return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined
    }
    const next: VeinThresholdOverride = {}
    const longWords = posInt(veinDraft.longWords)
    const activeMinWords = posInt(veinDraft.activeMinWords)
    const activeDays = posInt(veinDraft.activeDays)
    const activeMaxBlocks = posInt(veinDraft.activeMaxBlocks)
    if (longWords !== undefined) next.longWords = longWords
    if (activeMinWords !== undefined) next.activeMinWords = activeMinWords
    if (activeDays !== undefined) next.activeDays = activeDays
    if (activeMaxBlocks !== undefined) next.activeMaxBlocks = activeMaxBlocks

    plugin.settings.veinThresholds = next
    try {
      await saveSettings(plugin, plugin.settings)
    } catch (e) {
      new Notice('阈值保存失败：' + String(e), 5000)
      return
    }
    const manualCount = Object.keys(next).length
    new Notice(manualCount > 0 ? `已保存 ${manualCount} 项自定义阈值，重新扫描…` : '已恢复「按本库分布自适应」，重新扫描…')
    setVeinCfgOpen(false)
    await run()
  }

  const jump = async (filePath: string, line: number) => {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) {
      new Notice('找不到文件：' + filePath)
      return
    }
    const leaf = app.workspace.getLeaf(false)
    await leaf.openFile(file, { eState: { line: Math.max(0, line - 1) } })
  }

  /** 摘成高亮块：先打开文件定位到那段，再弹出既有创建框（正文预填 + 指定行范围，提交时替换原文） */
  const capture = async (c: Candidate, fromBatch = false) => {
    const file = app.vault.getAbstractFileByPath(c.record.filePath)
    if (!(file instanceof TFile)) {
      new Notice('找不到文件：' + c.record.filePath)
      return
    }
    const leaf = app.workspace.getLeaf(false)
    await leaf.openFile(file, { eState: { line: Math.max(0, c.record.startLine - 1) } })
    const editor = (leaf.view as any)?.editor
    if (!editor) {
      new Notice('没能打开编辑器，无法创建高亮块')
      return
    }
    new AddBlockModal(plugin, editor, () => {
      // 只有真的落了块才算"已摘"（取消/关掉都不记），否则用户反手又被推同一段
      if (AddBlockModal.wasCreated()) {
        void (async () => {
          const data = await loadIgnored(app, plugin.manifest.id)
          const next = addIgnored(data, {
            fingerprint: c.record.fingerprint,
            filePath: c.record.filePath,
            skippedAt: Date.now(),
            kind: 'captured',
          })
          await saveIgnored(app, plugin.manifest.id, next)
          setCapturedCount(next.items.filter(i => i.kind === 'captured').length)
        })()
      }
      void run()
      // 批量模式：这条处理完（创建或取消）自动推进到下一条
      if (fromBatch) advanceBatch()
    }, {
      startLine: c.record.startLine,
      endLine: c.record.endLine,
    }).open()
  }

  /** C·批量逐条摘：一次点击按顺序打开每个候选的创建框，用户连续确认即可；随时可停 */
  const startBatch = (items: Candidate[]) => {
    if (items.length === 0) { new Notice('本组没有过推荐线的段落'); return }
    batchRef.current = { queue: items.slice(), index: 0 }
    setBatchRemain(items.length)
    void capture(items[0], true)
  }

  const advanceBatch = () => {
    const b = batchRef.current
    if (!b) return
    b.index += 1
    if (b.index >= b.queue.length) {
      batchRef.current = null
      setBatchRemain(0)
      new Notice(`批量摘取结束（共 ${b.queue.length} 段）`)
      return
    }
    setBatchRemain(b.queue.length - b.index)
    // 等当前 Modal 完全卸载再开下一个，避免两个 Modal 抢焦点
    setTimeout(() => { if (batchRef.current === b) void capture(b.queue[b.index], true) }, 60)
  }

  const stopBatch = () => {
    batchRef.current = null
    setBatchRemain(0)
    new Notice('已停止批量摘取')
  }

  /** D·在段落行范围内定位选中文字，得到精确 from/to（支持跨行）；找不到返回 null */
  const findSelectionRange = (editor: any, fromLine: number, toLine: number, needle: string) => {
    const last = Math.min(editor.lineCount() - 1, toLine)
    const lines: string[] = []
    for (let i = fromLine; i <= last; i++) lines.push(editor.getLine(i))
    const joined = lines.join('\n')
    const idx = joined.indexOf(needle)
    if (idx < 0) return null
    const before = joined.slice(0, idx)
    const startLineOffset = before.split('\n').length - 1
    const startCh = before.length - (before.lastIndexOf('\n') + 1)
    const endParts = (before + needle).split('\n')
    return {
      start: { line: fromLine + startLineOffset, ch: startCh },
      end: { line: fromLine + endParts.length - 1, ch: endParts[endParts.length - 1].length },
    }
  }

  /** D·半段摘取：只把选中的文字换成高亮块，其余正文保留（复用 AddBlockModal 的选区模式） */
  const captureSelection = async (c: Candidate) => {
    const selText = (window.getSelection()?.toString() ?? '').trim()
    if (!selText) { new Notice('先在这段文字里选中要摘的部分，再点「摘选中」'); return }
    if (selText.length >= c.record.text.trim().length) { void capture(c); return }
    const file = app.vault.getAbstractFileByPath(c.record.filePath)
    if (!(file instanceof TFile)) { new Notice('找不到文件：' + c.record.filePath); return }
    const leaf = app.workspace.getLeaf(false)
    await leaf.openFile(file, { eState: { line: Math.max(0, c.record.startLine - 1) } })
    const editor = (leaf.view as any)?.editor
    if (!editor) { new Notice('没能打开编辑器，无法创建高亮块'); return }
    const range = findSelectionRange(editor, c.record.startLine - 1, Math.max(c.record.startLine - 1, c.record.endLine - 1), selText)
    if (!range) { new Notice('没定位到选中文字（可能原文已改动），改按整段摘取'); void capture(c); return }
    editor.setSelection(range.start, range.end)
    new AddBlockModal(plugin, editor, () => {
      if (AddBlockModal.wasCreated()) {
        void (async () => {
          const data = await loadIgnored(app, plugin.manifest.id)
          const next = addIgnored(data, {
            fingerprint: c.record.fingerprint,
            filePath: c.record.filePath,
            skippedAt: Date.now(),
            kind: 'captured',
          })
          await saveIgnored(app, plugin.manifest.id, next)
          setCapturedCount(next.items.filter(i => i.kind === 'captured').length)
        })()
      }
      void run()
    }).open()
  }

  const skip = async (c: Candidate) => {
    ignoredRef.current.add(c.record.fingerprint)
    setCandidates(prev => prev.filter(x => x.record.fingerprint !== c.record.fingerprint))
    const data = await loadIgnored(app, plugin.manifest.id)
    const next = addIgnored(data, {
      fingerprint: c.record.fingerprint,
      filePath: c.record.filePath,
      skippedAt: Date.now(),
    })
    await saveIgnored(app, plugin.manifest.id, next)
    setIgnoredCount(next.items.length)
  }

  /** 整组跳过：忽略该文件当前全部候选（不只是过滤后可见的那些） */
  const skipGroup = async (filePath: string) => {
    const inFile = candidates.filter(c => c.record.filePath === filePath)
    for (const c of inFile) ignoredRef.current.add(c.record.fingerprint)
    setCandidates(prev => prev.filter(c => c.record.filePath !== filePath))
    const data = await loadIgnored(app, plugin.manifest.id)
    let next = data
    for (const c of inFile) {
      next = addIgnored(next, { fingerprint: c.record.fingerprint, filePath, skippedAt: Date.now() })
    }
    await saveIgnored(app, plugin.manifest.id, next)
    setIgnoredCount(next.items.length)
  }

  /** 清空处理记录（撤销所有跳过与已摘标记）并重扫 */
  const clearIgnored = async () => {
    await saveIgnored(app, plugin.manifest.id, emptyIgnored())
    ignoredRef.current = new Set()
    setIgnoredCount(0)
    setCapturedCount(0)
    setProcessedItems([])
    setShowProcessed('none')
    new Notice('已清空跳过/已摘记录，重新扫描')
    await run()
  }

  /** 打开处理记录面板（跳过 / 已摘二选一） */
  const openProcessed = async (kind: MineDecision) => {
    const data = await loadIgnored(app, plugin.manifest.id)
    const items = data.items.filter(i => (i.kind ?? 'skipped') === kind)
    setProcessedItems(items)
    setShowProcessed(kind)
    // 正文按需回读（v4 起缓存不存正文）：只读这批记录涉及的几个文件
    void hydrateProcessedTexts(items)
  }

  /** 恢复某一条：从处理记录里移除，重新参与推荐 */
  const restoreOne = async (fingerprint: string) => {
    const data = await loadIgnored(app, plugin.manifest.id)
    const next = { version: 2, items: data.items.filter(i => i.fingerprint !== fingerprint) }
    await saveIgnored(app, plugin.manifest.id, next)
    ignoredRef.current = new Set(next.items.map(i => i.fingerprint))
    setIgnoredCount(next.items.filter(i => (i.kind ?? 'skipped') === 'skipped').length)
    setCapturedCount(next.items.filter(i => i.kind === 'captured').length)
    setProcessedItems(prev => prev.filter(i => i.fingerprint !== fingerprint))
    new Notice('已恢复，该段会重新参与推荐')
    await run()
  }

  const toggleExpand = (key: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleGroup = async (filePath: string) => {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(filePath)) next.delete(filePath)
      else next.add(filePath)
      void saveCollapsed(app, plugin.manifest.id, [...next])
      return next
    })
  }

  const toggleSignal = (key: SignalKey) => {
    setSignals(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  /** HZ-34：开/关「回升探索」——只切过滤口径，随后重扫一次（扫描有缓存，通常很快） */
  const toggleResurface = () => {
    const next = !resurface
    setResurface(next)
    resurfaceRef.current = next
    if (!next) setResurfacedFps(new Set())
    void run()
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      new Notice('已复制这段正文')
    } catch {
      new Notice('复制失败，可手动选中预览文字复制')
    }
  }

  /** 低置信条目的 key 集合（用 fingerprint 之外的 文件:行 定位，与 keyOf 同口径） */
  const lowKeys = useMemo(
    () => new Set(nearMiss.map(c => `${c.record.filePath}:${c.record.startLine}`)),
    [nearMiss],
  )

  /** 筛选 + 排序后的列表 */
  const shown = useMemo(() => {
    let list = candidates
    if (hideLow) list = list.filter(c => !lowKeys.has(`${c.record.filePath}:${c.record.startLine}`))
    if (fileOnly) list = list.filter(c => c.record.filePath === fileOnly)
    if (highOnly) list = list.filter(c => c.total >= 50)
    if (signals.size > 0) list = list.filter(c => c.hits.some(h => signals.has(h.key)))
    const sorted = list.slice()
    if (sortBy === 'score') sorted.sort((a, b) => b.total - a.total)
    else if (sortBy === 'length') sorted.sort((a, b) => b.record.text.length - a.record.text.length)
    // 「按文件最近编辑」：minutesSinceEdit 越小越新（原实现退化成按路径字母序，是错的）
    else sorted.sort((a, b) => a.record.minutesSinceEdit - b.record.minutesSinceEdit)
    return sorted
  }, [candidates, hideLow, lowKeys, fileOnly, highOnly, signals, sortBy])

  /** 按文件分组：组内按当前排序，组间按组内最高分降序 */
  const groups = useMemo(() => {
    const map = new Map<string, Candidate[]>()
    for (const c of shown) {
      const arr = map.get(c.record.filePath) ?? []
      arr.push(c)
      map.set(c.record.filePath, arr)
    }
    return [...map.entries()]
      .map(([filePath, items]) => ({
        filePath,
        name: filePath.split('/').pop() || filePath,
        items,
        top: Math.max(...items.map(i => i.total)),
      }))
      .sort((a, b) => b.top - a.top)
  }, [shown])

  const allCollapsed = groups.length > 0 && groups.every(g => collapsed.has(g.filePath))

  const toggleAllGroups = async () => {
    const next = allCollapsed ? new Set<string>() : new Set(groups.map(g => g.filePath))
    setCollapsed(next)
    await saveCollapsed(app, plugin.manifest.id, [...next])
  }

  /**
   * 只跑一次：上次退出时若点过「全部收起」，再进来就只剩一排空壳组头。
   * 移动端自动把最有矿（最高分）那组展开，且**不写回存储** —— 用户主动收起的状态仍然保留。
   */
  const autoOpenedRef = useRef(false)
  useEffect(() => {
    if (autoOpenedRef.current || !mobile || groups.length === 0) return
    autoOpenedRef.current = true
    const first = groups[0].filePath
    if (groups.every(g => collapsed.has(g.filePath))) {
      setCollapsed(prev => {
        const next = new Set(prev)
        next.delete(first)
        return next
      })
    }
  }, [groups, collapsed, mobile])

  /** 移动端首屏只留「↻ 重扫」：全部展开 / 处理记录 / 清空全收进这里 */
  const openMoreMenu = useCallback((e: React.MouseEvent) => {
    const menu = new Menu()
    menu.addItem(i => i
      .setTitle(allCollapsed ? '▾ 全部展开' : '▸ 全部收起')
      .onClick(() => void toggleAllGroups()))
    menu.addSeparator()
    menu.addItem(i => i.setTitle(`已跳过 ${ignoredCount} 条（可恢复）`).onClick(() => void openProcessed('skipped')))
    menu.addItem(i => i.setTitle(`已摘 ${capturedCount} 条（可恢复）`).onClick(() => void openProcessed('captured')))
    if (ignoredCount + capturedCount > 0) {
      menu.addSeparator()
      menu.addItem(i => i.setTitle('清空跳过 / 已摘记录').onClick(() => void clearIgnored()))
    }
    menu.showAtPosition({ x: e.clientX, y: e.clientY })
  }, [allCollapsed, ignoredCount, capturedCount])

  /** 筛选按钮上的角标：只看高分 + 已选信号数 */
  const filterCount = signals.size + (highOnly ? 1 : 0)

  /** 状态行：扫描中优先显示进度；其余交给 grading 的统一口径（状态行 / 三个统计块 / 空态共用一份） */
  const statusView = status
    ? { ...buildMineStatusText(status, mobile), at: status.at }
    : null
  const statusText = busy && progress
    ? `扫描中 ${progress.done} / ${progress.total} 个文件…`
    : statusView
    ? `${statusView.text} · ${formatAgo(statusView.at)}`
    : '正在扫描…'

  /** 详情（移动端状态行装不下，放 title 里） */
  const statusDetail = statusView?.detail

  return (
    <div className={`hb-mine-view ${mobile ? 'is-mobile' : ''}`}>
      <div className="hb-mine-head">
        <span className="hb-mine-title">⛏️ 矿脉</span>
        <span className="hb-mine-spacer" />
        <button className="hb-mine-btn" onClick={() => void run()} disabled={busy}>{busy ? '扫描中…' : '↻ 重扫'}</button>
        <button
          className="hb-mine-btn hb-mine-more"
          onClick={openMoreMenu}
          title="更多：全部展开 / 处理记录 / 清空"
          aria-label="更多"
        >⋯</button>
      </div>

      {/* HB-12 阶段一（2026-11-12）：定位条。
          用户原话「不知道这个视图是干什么的，似乎猜你喜欢」—— 三个 tab 并排，却没人说明
          这是一条漏斗：富矿体检定「矿在哪」（整篇），候选段定「采哪一段」（逐段）。
          一句话定位 + 当前库三个数，先让人知道能在这干什么。 */}
      <div className="hb-mine-claim">
        <span className="hb-mine-claim__line">
          <b>全库待开采清单</b>：先看「富矿体检」找哪篇还有矿，再回「候选段」逐段摘下。
        </span>
        <span className="hb-mine-claim__stats">
          待采 {veins.distribution.rich + veins.distribution.medium} 篇 · 可采段 {candidates.length} · 已摘 {capturedCount}
        </span>
      </div>

      {busy && (
        <div
          className="hb-mine-progress"
          role="progressbar"
          aria-label="扫描进度"
          aria-valuemin={0}
          aria-valuemax={progress?.total ?? 100}
          aria-valuenow={progress?.done ?? 0}
        >
          <span
            className="hb-mine-progressFill"
            style={{ width: `${progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 6}%` }}
          />
        </div>
      )}

      <div className="hb-mine-status">
        <span className="hb-mine-statusText" title={statusDetail}>{statusText}</span>
        <span className="hb-mine-spacer" />
        {/* HZ-34「回升探索」：这个按钮只为「跳过过、但可能还有价值」的段存在 */}
        {ignoredCount > 0 && (
          <button
            className={`hb-mine-tool hb-mine-resurge ${resurface ? 'is-on' : ''}`}
            onClick={toggleResurface}
            aria-pressed={resurface}
            title="回升探索：把以前跳过的段重新放回候选池再探一遍（不改任何数据，「已摘」的不会回来）"
          >🔄 回升{resurface ? '中' : ` ${ignoredCount}`}</button>
        )}
        {ignoredCount + capturedCount > 0 && (
          <button
            className="hb-mine-tool"
            onClick={() => (showProcessed === 'none' ? void openProcessed('skipped') : setShowProcessed('none'))}
            title="查看已跳过 / 已摘（更多里可清空）"
          >最近跳过 {ignoredCount} · 撤销</button>
        )}
      </div>

      {showProcessed === 'none' && (
        <div className="hb-mine-tabs">
          <button
            className={`hb-mine-tab ${tab === 'candidates' ? 'is-on' : ''}`}
            onClick={() => setTab('candidates')}
          >候选段 {candidates.length}</button>
          <button
            className={`hb-mine-tab ${tab === 'veins' ? 'is-on' : ''}`}
            onClick={() => setTab('veins')}
          >富矿体检 {veins.longUntouched.length + veins.activeSparse.length}</button>
          <button
            className={`hb-mine-tab ${tab === 'themes' ? 'is-on' : ''}`}
            onClick={() => setTab('themes')}
            title="潜主题：几个标签老是一起出现，或许该合成一个主题"
          >潜主题 {themes.length}</button>
        </div>
      )}

      {/* 当前 tab 的一句话说明（HB-12 阶段一）：不占 tab 高度，只解释「这个页签在干什么」 */}
      {showProcessed === 'none' && (
        <div className="hb-mine-tabHint">
          {tab === 'candidates'
            ? '候选段 · 可开采的段落：命中「最近在改 / 常被引用 / 周围高产 / 长度合适」的段落，点「摘下」生成高亮块。'
            : tab === 'veins'
              ? '富矿体检 · 哪里还有矿：整篇维度看字数与已摘块数，点文件名直接打开原文。'
              : '潜主题 · 反复一起出现的标签：考虑合成一个新主题，减少主题碎片。'}
        </div>
      )}

      {showProcessed === 'none' && tab === 'candidates' && (
      <div className="hb-mine-filters">
        {/* 推荐线档位（HB-12 阶段二）：三档分段控件，替代原来的「放宽推荐线」单按钮 */}
        <span className="hb-mine-strict" role="group" aria-label="推荐线档位">
          {(['strict', 'balanced', 'loose'] as const).map(k => (
            <button
              key={k}
              className={`hb-mine-chip hb-mine-strict__btn ${mineStrictness === k ? 'is-on' : ''}`}
              onClick={() => void changeStrictness(k)}
              aria-pressed={mineStrictness === k}
              title={
                k === 'strict'
                  ? '严格：只显示过 30 分推荐线的段落（宁缺毋滥）'
                  : k === 'loose'
                    ? '宽松：过线不足时最多补到 30 条低置信'
                    : '均衡：过线不足时补到 12 条低置信（默认）'
              }
            >{k === 'strict' ? '严格' : k === 'balanced' ? '均衡' : '宽松'}</button>
          ))}
        </span>
        <button
          className={`hb-mine-chip hb-mine-filterToggle ${filtersOpen ? 'is-on' : ''}`}
          onClick={() => setFiltersOpen(v => !v)}
          aria-expanded={filtersOpen}
          title="筛选：只看高分 + 六类信号"
        >筛选{filterCount > 0 ? ` · ${filterCount}` : ''} {filtersOpen ? '▴' : '▾'}</button>
        {filtersOpen && (
          <>
            <button className={`hb-mine-chip ${highOnly ? 'is-on' : ''}`} onClick={() => setHighOnly(v => !v)}>只看高分</button>
            {ACTIVE_SIGNALS.map(k => (
              <button
                key={k}
                className={`hb-mine-chip ${signals.has(k) ? 'is-on' : ''}`}
                onClick={() => toggleSignal(k)}
                title={SIGNAL_LABELS[k]}
              >{SIGNAL_CHIP_LABELS[k]}</button>
            ))}
          </>
        )}
        {fileOnly && (
          <button
            className="hb-mine-chip is-on"
            onClick={() => setFileOnly(null)}
            title="清除文件筛选，回到全库候选"
          >仅看 {fileOnly.split('/').pop()} ×</button>
        )}
        {nearMiss.length > 0 && (
          <button
            className={`hb-mine-chip ${hideLow ? 'is-on' : ''}`}
            onClick={() => setHideLow(v => !v)}
            title="低置信 = 未过 30 分推荐线、按分数自动补足的段落；默认展示"
          >{hideLow ? `显示低置信 ${nearMiss.length}` : `收起低置信 ${nearMiss.length}`}</button>
        )}
        <span className="hb-mine-spacer" />
        <select
          className="hb-mine-sort"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortBy)}
          aria-label="排序方式"
        >
          {(Object.keys(SORT_LABELS) as SortBy[]).map(k => (
            <option key={k} value={k}>{SORT_LABELS[k]}</option>
          ))}
        </select>
      </div>
      )}

      {showProcessed !== 'none' && (
        <div className="hb-mine-list hb-mine-processed">
          <div className="hb-mine-processedHead">
            <button className="hb-mine-tool" onClick={() => setShowProcessed('none')}>← 返回候选</button>
            <span className="hb-mine-processedTitle">
              {showProcessed === 'skipped' ? '已跳过的段子' : '已摘成高亮块的段子'}
            </span>
            <span className="hb-mine-spacer" />
            <span className="hb-mine-len">{processedItems.length} 条</span>
          </div>
          {processedItems.length === 0 && (
            <div className="hb-mine-empty">
              {showProcessed === 'skipped' ? '还没有跳过任何段子。' : '还没有通过矿脉摘过高亮块。'}
            </div>
          )}
          {processedItems.map(item => {
            const para = processedTexts[item.fingerprint]
            return (
              <div className="hb-mine-row" key={item.fingerprint}>
                <div className="hb-mine-rowTop">
                  <span className="hb-mine-file" title={item.filePath}>{item.filePath}</span>
                  <span className="hb-mine-spacer" />
                  <span className="hb-mine-len">{formatAgo(item.skippedAt)}</span>
                </div>
                <div className="hb-mine-text">
                  {para ?? '（缓存不再保存正文，且未在文件里找到这段，可能已被改动；仍可恢复推荐）'}
                </div>
                <div className="hb-mine-tools">
                  <button className="hb-mine-tool" onClick={() => void restoreOne(item.fingerprint)}>恢复推荐</button>
                  <button className="hb-mine-tool" onClick={() => void jump(item.filePath, 1)}>打开文件</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {showProcessed === 'none' && tab === 'veins' && (
        <div className="hb-mine-list">
          <div className="hb-mine-veinIntro">
            整篇层面的排行：一组是「一块都没摘的长文」，一组是「最近还在写但摘得少」。
            阈值{veins.thresholdSource === 'manual' ? '（已自定义）' : '（按本库字数分布自适应）'}：
            ≥ {veins.thresholds.longWords} 字算长文 · 最近 {veins.thresholds.activeDays} 天 ·
            ≤ {veins.thresholds.activeMaxBlocks} 块 · ≥ {veins.thresholds.activeMinWords} 字。
          </div>

          {/* 阈值面板：默认收起，只露一行「⚙ 阈值」。空着 = 跟随自适应，清空再保存即可回到自动 */}
          <div className="hb-mine-veinCfgWrap">
            <button
              className="hb-mine-tool"
              onClick={() => setVeinCfgOpen(o => !o)}
              aria-expanded={veinCfgOpen}
              title="调整「富矿体检」的判定门槛；留空 = 按本库字数分布自动定"
            >
              ⚙ 阈值{veinCfgOpen ? ' ▴' : ' ▾'}
            </button>
            <span className="hb-mine-veinCfgHint">
              {veins.thresholdSource === 'manual' ? '部分门槛已被你手填覆盖' : '自动取本库 P90 / P75，小库退回 800 / 400'}
            </span>
          </div>

          {veinCfgOpen && (
            <div className="hb-mine-veinCfg">
              <label className="hb-mine-veinCfgField">
                <span>长文字数门槛</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(DEFAULT_VEIN_THRESHOLDS.longWords)}
                  value={veinDraft.longWords}
                  onChange={e => setVeinDraft(d => ({ ...d, longWords: e.target.value }))}
                />
              </label>
              <label className="hb-mine-veinCfgField">
                <span>近期字数门槛</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(DEFAULT_VEIN_THRESHOLDS.activeMinWords)}
                  value={veinDraft.activeMinWords}
                  onChange={e => setVeinDraft(d => ({ ...d, activeMinWords: e.target.value }))}
                />
              </label>
              <label className="hb-mine-veinCfgField">
                <span>近期天数</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(DEFAULT_VEIN_THRESHOLDS.activeDays)}
                  value={veinDraft.activeDays}
                  onChange={e => setVeinDraft(d => ({ ...d, activeDays: e.target.value }))}
                />
              </label>
              <label className="hb-mine-veinCfgField">
                <span>近期块数上限</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(DEFAULT_VEIN_THRESHOLDS.activeMaxBlocks)}
                  value={veinDraft.activeMaxBlocks}
                  onChange={e => setVeinDraft(d => ({ ...d, activeMaxBlocks: e.target.value }))}
                />
              </label>
              <div className="hb-mine-veinCfgActions">
                <button className="hb-mine-tool is-on" onClick={() => void saveVeinCfg()} disabled={busy}>
                  {busy ? '扫描中…' : '保存并重扫'}
                </button>
                <button
                  className="hb-mine-tool"
                  onClick={() => setVeinDraft({ longWords: '', activeMinWords: '', activeDays: '', activeMaxBlocks: '' })}
                >全部清空</button>
              </div>
            </div>
          )}

          {/* S1 矿床剖面：四层各一条、带占比（替换原单条 8px 堆叠条）。
              配色沿用既有语义令牌，只借参考图的结构，不搬外部 hex。 */}
          {(() => {
            const d = veins.distribution
            const segs = [
              { key: 'rich', label: '🌾 富矿', v: d.rich },
              { key: 'medium', label: '🪨 有矿', v: d.medium },
              { key: 'harvested', label: '⛏️ 已开采', v: d.harvested },
              { key: 'sparse', label: '🏜️ 荒地', v: d.sparse },
            ]
            const pct = (v: number) => (d.total > 0 ? Math.round((v / d.total) * 100) : 0)
            return (
              <>
                <div
                  className="hb-mine-strata"
                  role="img"
                  aria-label={`${segs.map(s => `${s.label} ${s.v} 篇（${pct(s.v)}%）`).join('，')}，共 ${d.total} 篇`}
                >
                  {segs.map(s => (
                    <div className="hb-mine-strataRow" key={s.key} title={`${s.label} ${s.v} 篇（${pct(s.v)}%）`}>
                      <span className="hb-mine-strataLabel">{s.label}</span>
                      <span className="hb-mine-strataTrack">
                        {d.total > 0 && s.v > 0 && (
                          <span className={`hb-mine-strataFill is-${s.key}`} style={{ width: `${pct(s.v)}%` }} />
                        )}
                      </span>
                      <span className="hb-mine-strataPct">{pct(s.v)}%</span>
                    </div>
                  ))}
                </div>
                <div className="hb-mine-density" title={`按字数与已摘块数分布整库：富矿=0 块且 ≥ ${veins.thresholds.longWords} 字，有矿=0 块且 ≥ ${veins.thresholds.activeMinWords} 字，已开采=至少 1 块，荒地=0 块的短文`}>
                  <span className="hb-mine-densityItem">共 <b>{d.total}</b> 篇</span>
                  <span className="hb-mine-densityItem hb-mine-strataHint">按篇数占比分层，条越长该层越多</span>
                </div>
              </>
            )
          })()}

          <div className="hb-mine-veinGroup">
            <div className="hb-mine-subHead">📚 零摘录的长文（≥ {veins.thresholds.longWords} 字，一块都没有）</div>
            {veins.longUntouched.length === 0 && <div className="hb-mine-empty">没有符合条件的长文。</div>}
            {veins.longUntouched.slice(0, 30).map(v => (
              <div className="hb-mine-row hb-mine-veinRow" key={v.path}>
                <div className="hb-mine-rowTop">
                  <span className="hb-mine-file" title={v.path}>{v.path.split('/').pop() || v.path}</span>
                  <span className="hb-mine-spacer" />
                  <span className="hb-mine-len">{v.words} 字</span>
                  <button className="hb-mine-jump" onClick={() => void jump(v.path, 1)}>打开</button>
                  <button
                    className="hb-mine-jump"
                    onClick={() => { setFileOnly(v.path); setTab('candidates'); setHideLow(false) }}
                    title="在候选段里只看这个文件的段落"
                  >看候选</button>
                </div>
              </div>
            ))}
          </div>

          <div className="hb-mine-veinGroup">
            <div className="hb-mine-subHead">✍️ 最近 {veins.thresholds.activeDays} 天在写，但摘得少（≤ {veins.thresholds.activeMaxBlocks} 块，≥ {veins.thresholds.activeMinWords} 字）</div>
            {veins.activeSparse.length === 0 && <div className="hb-mine-empty">最近没有符合条件的新写文件。</div>}
            {veins.activeSparse.slice(0, 30).map(v => (
              <div className="hb-mine-row hb-mine-veinRow" key={v.path}>
                <div className="hb-mine-rowTop">
                  <span className="hb-mine-file" title={v.path}>{v.path.split('/').pop() || v.path}</span>
                  <span className="hb-mine-spacer" />
                  <span className="hb-mine-len">{v.words} 字 · {v.blockCount} 块 · {formatAgo(v.mtime)}</span>
                  <button className="hb-mine-jump" onClick={() => void jump(v.path, 1)}>打开</button>
                  <button
                    className="hb-mine-jump"
                    onClick={() => { setFileOnly(v.path); setTab('candidates'); setHideLow(false) }}
                    title="在候选段里只看这个文件的段落"
                  >看候选</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showProcessed === 'none' && tab === 'themes' && (
        <div className="hb-mine-list hb-mine-specimenList">
          <div className="hb-mine-veinIntro">
            这些标签老是在同一批卡片里一起出现 —— 机器猜它们其实是一个主题。
            只是建议：建不建、叫什么，你自己定（这里不会自动改任何卡片）。
          </div>
          {themes.length === 0 && (
            <div className="hb-mine-empty">
              <div>暂时没发现成组的标签。</div>
              <div className="hb-mine-emptySub">
                需要「一对标签共现 ≥3 次」且支持度 ≥50% 才会聚成一簇；多摘一些带 2 个以上标签的卡片会更准。
              </div>
            </div>
          )}
          {themes.map((t, i) => (
            <details className="hb-mine-specimen" key={t.tags.join('|')}>
              <summary>
                <span className={`hb-mine-specimenChip is-${i % 3}`} aria-hidden="true" />
                <span className="hb-mine-specimenTags">
                  {t.tags.slice(0, 6).map(tag => (
                    <span className="hb-mine-themeTag" key={tag}>{tag}</span>
                  ))}
                  {t.tags.length > 6 && <span className="hb-mine-themeTag">+{t.tags.length - 6}</span>}
                </span>
                <span className="hb-mine-specimenCount">{t.blockIds.length} 块</span>
                <span className="hb-mine-specimenCaret" aria-hidden="true">▸</span>
              </summary>
              <div className="hb-mine-specimenBody">
                共现 {t.pairCount} 次 · 关联度 {Math.round(t.support * 100)}% · 涉及 {t.blockIds.length} 块
                {t.sampleTitle ? ` · 例如「${t.sampleTitle}」` : ''}
              </div>
            </details>
          ))}
        </div>
      )}

      {showProcessed === 'none' && tab === 'candidates' && (
      <div className="hb-mine-list">
        {shown.length === 0 && !busy && (
          <div className="hb-mine-empty">
            {candidates.length === 0
              ? (() => {
                // 空态也必须说清「为什么空 + 下一步」，口径与状态行同源（HB-01 / 主线 C）
                const empty = buildMineEmptyText(status)
                return (
                  <>
                    <div>{empty.title}</div>
                    <div className="hb-mine-emptySub">{empty.sub}</div>
                    {/* 严格档下空是「预期结果」，必须给出切档出口，否则用户只会以为坏了 */}
                    {mineStrictness === 'strict' && (
                      <div className="hb-mine-emptySub">
                        当前是「严格」档：只显示过 30 分推荐线的段落。想多看几条低置信，
                        <button className="hb-mine-linkBtn" onClick={() => void changeStrictness('balanced')}>切到「均衡」</button>
                        。
                      </div>
                    )}
                    <button
                      className="hb-mine-btn hb-mine-emptyAction"
                      onClick={() => setTab('veins')}
                    >
                      去看「富矿体检」整篇排行
                    </button>
                  </>
                )
              })()
              : '当前筛选下没有候选，放宽「只看高分」或取消几个信号筛选试试。'}
          </div>
        )}

        {groups.map(g => {
          const isCollapsed = collapsed.has(g.filePath)
          const grade = veinGrade(g.top)
          return (
            <div className={`hb-mine-group is-${grade.key} ${isCollapsed ? 'is-collapsed' : ''}`} key={g.filePath}>
              <button
                className="hb-mine-groupHead"
                onClick={() => void toggleGroup(g.filePath)}
                aria-expanded={!isCollapsed}
                title={`${g.filePath}\n最高推荐分 ${g.top}`}
              >
                <span className="hb-mine-caret">{isCollapsed ? '▸' : '▾'}</span>
                <span className="hb-mine-groupIcon">{grade.key === 'rich' ? '💎' : '📄'}</span>
                <span className="hb-mine-groupName">{g.name}</span>
                <span className="hb-mine-groupCount" title={`这条矿脉里有 ${g.items.length} 块矿石（候选段）`}>
                  <span className="hb-mine-dots" aria-hidden="true">
                    {Array.from({ length: Math.min(g.items.length, 5) }).map((_, i) => <i key={i} />)}
                  </span>
                  <span className="hb-mine-countNum">{g.items.length} 块</span>
                </span>
                <span className={`hb-mine-vein is-${grade.key}`} title={`矿脉品位 ${grade.label}：最高推荐分 ${g.top}`}>
                  <span className="hb-mine-veinTrack">
                    <span className="hb-mine-veinFill" style={{ width: `${Math.max(8, Math.min(100, g.top))}%` }} />
                  </span>
                  <span className="hb-mine-veinLabel">{grade.label}</span>
                </span>
              </button>
              <div className="hb-mine-groupTools">
                {(() => {
                  const line = status?.effectiveLine ?? 30
                  const above = g.items.filter(c => c.total >= line)
                  return (
                    <button
                      className="hb-mine-tool"
                      disabled={above.length === 0 || batchRemain > 0}
                      title={above.length === 0 ? '本组没有过推荐线的段落' : `按顺序逐个打开创建框（${above.length} 段），你只需连续确认`}
                      onClick={() => startBatch(above)}
                    >逐条摘 {above.length}</button>
                  )
                })()}
                {batchRemain > 0 && (
                  <button className="hb-mine-tool is-on" onClick={stopBatch}>停止（剩 {batchRemain}）</button>
                )}
                <button className="hb-mine-tool" onClick={() => void skipGroup(g.filePath)}>跳过本组</button>
              </div>

              {!isCollapsed && g.items.map(c => {
                const key = keyOf(c)
                const isOpen = expanded.has(key)
                return (
                  <div
                    className={`hb-mine-row ${isOpen ? 'is-open' : ''}`}
                    key={key}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        void jump(c.record.filePath, c.record.startLine)
                      }
                    }}
                  >
                    <div className="hb-mine-rowTop">
                      <span
                        className={`hb-mine-score is-${veinGrade(c.total).key}`}
                        title={`${veinGrade(c.total).label} · 推荐分 ${c.total}（各条理由权重之和，仅用于排序）`}
                      >
                        <i className="hb-mine-ore" aria-hidden="true" />
                        {c.total}
                      </span>
                      <span className="hb-mine-file">
                        第 {c.record.startLine}
                        {c.record.endLine > c.record.startLine ? `–${c.record.endLine}` : ''} 行
                      </span>
                      {resurfacedFps.has(c.record.fingerprint) && (
                        <span className="hb-mine-resurged" title="之前跳过的段，由「回升探索」重新捞回">回升</span>
                      )}
                      <span className="hb-mine-spacer" />
                      {/* 2026-11-26：跳转 / 复制收成右上角图标，正文下方整行让给主操作 */}
                      <button
                        className="hb-mine-iconbtn"
                        title="跳转到原文"
                        aria-label="跳转到原文"
                        onClick={() => void jump(c.record.filePath, c.record.startLine)}
                      >
                        <MineIcon name="arrow-up-right" />
                      </button>
                      <button
                        className="hb-mine-iconbtn"
                        title="复制正文"
                        aria-label="复制正文"
                        onClick={() => void copyText(c.record.text)}
                      >
                        <MineIcon name="copy" />
                      </button>
                    </div>

                    <div className={`hb-mine-text ${isOpen ? 'is-expanded' : ''}`}>{c.record.text}</div>

                    <div className="hb-mine-reasons">
                      {c.hits.map(h => (
                        <span className="hb-mine-reason" key={h.key}>{h.reason}</span>
                      ))}
                      {c.record.maxBlockSimilarity >= 0.85 && (
                        <span className="hb-mine-reason is-dupe" title="库里已有一段内容高度相似（≥85%），摘之前建议先对比，避免重复">
                          已有相似块 {Math.round(c.record.maxBlockSimilarity * 100)}%
                        </span>
                      )}
                    </div>

                    {/* 2026-11-26：展开 / 跳过 / 摘成高亮块 收进右下角同一行，卡片少一行、列表多显示几条。
                        跳过用中性文字按钮，不用任何强调色（用户明确不喜欢红色按钮）。 */}
                    <div className="hb-mine-foot">
                      <button className="hb-mine-tool hb-mine-expand" onClick={() => toggleExpand(key)}>
                        {isOpen ? '收起 ▴' : `展开（${c.record.text.trim().length} 字）▾`}
                      </button>
                      {isOpen && (
                        <button
                          className="hb-mine-tool hb-mine-captureSel"
                          title="先在正文里选中要摘的文字，再点这里只摘选中部分"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void captureSelection(c)}
                        >摘选中</button>
                      )}
                      <span className="hb-mine-spacer" />
                      <button className="hb-mine-act is-quiet" onClick={() => void skip(c)}>跳过</button>
                      <button className="hb-mine-act is-primary" onClick={() => void capture(c)}>✂️ 摘成高亮块</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      )}
    </div>
  )
}

/** 矿脉品位三档（组头视觉分级，不影响推荐逻辑）：与 signals 的 100 分上限对齐 */
function veinGrade(top: number): { key: 'rich' | 'mid' | 'poor'; label: string } {
  if (top >= 70) return { key: 'rich', label: '富矿' }
  if (top >= 45) return { key: 'mid', label: '中矿' }
  return { key: 'poor', label: '贫矿' }
}

function formatAgo(ts: number): string {
  const secs = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (secs < 60) return '刚刚'
  if (secs < 3600) return `${Math.round(secs / 60)} 分钟前`
  return `${Math.round(secs / 3600)} 小时前`
}
