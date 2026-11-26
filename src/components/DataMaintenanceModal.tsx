import React, { useState, useMemo } from 'react'
import { App, Notice, TFile } from 'obsidian'
import { CacheManager, ValidationReport } from '../cache'
import {
  scanDefectiveCallouts, fixDefectiveCallouts, DefectiveCallout,
  scanBrokenBlocks, BrokenBlock,
} from '../core/storage'
import { blockToCallout, formatDateTimeShort } from '../utils/helpers'
import { deleteBrokenBlockByAnchor } from '../services/brokenBlockService'
import { DeletedBlockRecord, HighlightBlock } from '../types'
import { getAnalyticsData } from '../core/memory/analyticsStorage'
import { DuplicateCheckSection } from './DuplicateCheckSection'
import { swallow } from '../utils/swallow'
import { withFileWriteLock } from '../core/fileLock'

interface Props {
  app: App
  cacheManager: CacheManager
  /** 修复/重置后回调（触发重新扫描与视图刷新） */
  onAfterFix?: () => void
  /** 阶段 1：其他维护操作快捷入口（自检/诊断/脏数据/幽灵块/清理元数据/定位诊断） */
  onRunMaintenance?: (key: 'selfcheck' | 'diagnostics' | 'cleanDirty' | 'pruneGhosts' | 'cleanMeta' | 'posDiag') => void
  /** 当前正在编辑的笔记（由 showDataMaintenancePanel 自动从活动页传入），用于在面板顶部聚焦本篇问题与一键修复 */
  currentFile?: { path: string; name: string } | null
  /** 一键检查并修复当前文档（对应插件私有方法 checkAndFixCurrentDocument） */
  onFixCurrentFile?: () => void
  onClose: () => void
}

type CacheStatus = 'idle' | 'validating' | 'report' | 'fixing' | 'fixed'
type DefectStatus = 'idle' | 'scanning' | 'result' | 'fixing' | 'fixed'

const btn = (variant: 'primary' | 'danger' | 'ghost'): React.CSSProperties => ({
  padding: '9px 14px',
  borderRadius: 8,
  border: 'none',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 600,
  background:
    variant === 'primary' ? 'var(--interactive-accent)'
    : variant === 'danger' ? 'rgba(239,68,68,0.15)'
    : 'var(--background-modifier-hover)',
  color:
    variant === 'primary' ? 'var(--text-on-accent)'
    : variant === 'danger' ? '#ef4444'
    : 'var(--text-normal)',
})

const card: React.CSSProperties = {
  padding: 14,
  borderRadius: 10,
  background: 'var(--background-secondary)',
  border: '1px solid var(--background-modifier-border)',
}

export const DataMaintenanceModal: React.FC<Props> = ({ app, cacheManager, onAfterFix, onRunMaintenance, currentFile, onFixCurrentFile, onClose }) => {
  // ===== 缓存校对 =====
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>('idle')
  const [report, setReport] = useState<ValidationReport | null>(null)
  const [cacheFix, setCacheFix] = useState<{ fixed: number; errors: string[] } | null>(null)

  const runValidate = async () => {
    setCacheStatus('validating'); setReport(null); setCacheFix(null)
    try {
      const r = await cacheManager.validateCache(app, getAnalyticsData()?.memoryMeta)
      setReport(r); setCacheStatus('report')
    } catch (e) { console.error('[DataMaintenance] 校对失败', e); setCacheStatus('idle') }
  }
  const runFix = async () => {
    if (!report) return
    setCacheStatus('fixing')
    try {
      const r = await cacheManager.fixCache(app, report)
      setCacheFix(r); setCacheStatus('fixed'); onAfterFix?.()
    } catch (e) { console.error('[DataMaintenance] 修复失败', e); setCacheStatus('report') }
  }
  const runReset = async () => {
    if (!confirm('确定要重置整个缓存吗？将删除所有缓存并重新扫描全部文件（大仓库耗时较长）。')) return
    setCacheStatus('fixing')
    try {
      const r = await cacheManager.resetCache(app)
      setCacheFix({ fixed: r.rebuilt, errors: r.errors }); setCacheStatus('fixed'); onAfterFix?.()
    } catch (e) { console.error('[DataMaintenance] 重置失败', e); setCacheStatus('idle') }
  }

  // 把缓存校对发现的问题块汇总成可浏览列表（不只看数量）
  const blockPathById = useMemo(() => {
    const m: Record<string, string> = {}
    try {
      cacheManager.getMergedBlocks().forEach(b => { if (b.id) m[b.id] = b.filePath })
    } catch (e) {
      /* ignore */
      swallow('components/DataMaintenanceModal:silent', e)
    }
    return m
  }, [cacheManager, report])

  const problemItems = useMemo<{ key: string; badge: string; title: string; reason: string; filePath?: string }[]>(() => {
    if (!report) return []
    const arr: { key: string; badge: string; title: string; reason: string; filePath?: string }[] = []
    const push = (key: string, badge: string, title: string, reason: string, id?: string, filePath?: string) =>
      arr.push({ key, badge, title, reason, filePath: filePath ?? (id ? blockPathById[id] : undefined) })
    report.orphanBlocks.forEach(id => push('o-' + id, '🗑️ 孤儿块', id, '缓存存在但实际不存在', id))
    report.missingBlocks.forEach(id => push('m-' + id, '🔍 缺失块', id, '实际存在但缓存缺失', id))
    report.mismatchBlocks.forEach(x => push('x-' + x.id + x.field, '⚠️ 不一致', x.id, `${x.field} 不符`, x.id))
    report.missingFiles.forEach(p => push('f-' + p, '📄 缺失文件', p.split('/').pop() || p, p, undefined, p))
    report.orphanMeta.forEach(id => push('om-' + id, '📊 孤儿元数据', id, '元数据无对应缓存块', id))
    report.duplicateBlocks.forEach(d => push('d-' + d.id, '⚠️ 重复ID', d.id, `${d.files.length} 处：${d.files.map(f => f.split('/').pop()).join('、')}`, d.id, d.files[0]))
    report.metaIssues.forEach(x => push('mi-' + x.id + x.issue, '📊 元数据异常', x.id, x.issue, x.id))
    return arr
  }, [report, blockPathById])

  // ===== 缺陷高亮块 =====
  const [defectStatus, setDefectStatus] = useState<DefectStatus>('idle')
  const [defects, setDefects] = useState<DefectiveCallout[]>([])
  const [defectFix, setDefectFix] = useState<{ fixed: number; errors: string[] } | null>(null)

  const runScanDefects = async () => {
    setDefectStatus('scanning'); setDefects([]); setDefectFix(null)
    try {
      const d = await scanDefectiveCallouts(app)
      setDefects(d); setDefectStatus('result')
    } catch (e) { console.error('[DataMaintenance] 缺陷扫描失败', e); setDefectStatus('idle') }
  }
  const runFixDefects = async () => {
    if (defects.length === 0) return
    if (!confirm(`将为 ${defects.length} 个缺陷高亮块补写 ^hl- 锚点（会修改对应文档）。继续？`)) return
    setDefectStatus('fixing')
    try {
      const r = await fixDefectiveCallouts(app)
      setDefectFix(r); setDefectStatus('fixed'); onAfterFix?.()
    } catch (e) { console.error('[DataMaintenance] 补锚点失败', e); setDefectStatus('result') }
  }

  // ===== 破损内容块 =====
  const [brokenStatus, setBrokenStatus] = useState<DefectStatus>('idle')
  const [broken, setBroken] = useState<BrokenBlock[]>([])

  const runScanBroken = async () => {
    setBrokenStatus('scanning'); setBroken([])
    try {
      const b = await scanBrokenBlocks(app)
      setBroken(b); setBrokenStatus('result')
    } catch (e) { console.error('[DataMaintenance] 破损扫描失败', e); setBrokenStatus('idle') }
  }

  const openAt = async (filePath: string, line: number, id?: string) => {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!(file instanceof TFile)) { new Notice('文件不存在'); return }
    const leaf = app.workspace.getLeaf(false)
    await leaf.openFile(file)
    setTimeout(() => {
      const ed = (leaf.view as any)?.editor
      if (!ed) return
      let targetLine = line
      // 优先用 ^hl-<id> 锚点真实行号：不随块前方增删行而偏移（锚点=真相）
      if (id) {
        const blockId = id.startsWith('^') ? id.slice(1) : id
        const blockCache = app.metadataCache.getFileCache(file)?.blocks?.[blockId]
        if (blockCache) targetLine = blockCache.position.start.line
      }
      ed.setCursor({ line: targetLine, ch: 0 })
      ed.scrollIntoView({ from: { line: targetLine, ch: 0 }, to: { line: targetLine, ch: 0 } }, true)
    }, 60)
  }

  // ============================================================
  // 删除破损块（v2026.11.03 加固）
  //
  // 旧实现直接拿「扫描时的行号」splice 掉 N 行正文：用户在别的 App / Obsidian 里
  // 改过同一篇之后，行号早就漂了 → **静默删掉与该块无关的正文**，且不可从回收站找回。
  //
  // 现在实际删除逻辑在 services/brokenBlockService.ts（可单测），
  // 四道闸：锁内锚点重定位 · 边界复核 · 内容复核 · 写入时再定位。
  // 任何一项不通过 → 中止并明确告知，**绝不"删了再说"**。
  // ============================================================
  const deleteBroken = async (b: BrokenBlock) => {
    if (!b.blockId) {
      new Notice('⚠️ 该破损块缺少锚点 id，无法安全定位，已中止（未删除任何内容）', 6000)
      return
    }
    if (!confirm(
      `删除该破损高亮块（${b.fileName}）？\n\n` +
      `将按锚点 ^${b.blockId} 重新定位后再删除整段（不会使用扫描时的旧行号）。\n` +
      `若文件已被改动导致定位不到，或该块内容已被补全，会自动中止，不会误删你的正文。`
    )) return
    const res = await deleteBrokenBlockByAnchor(app, b)
    if (!res.ok) {
      if (res.message) new Notice(res.message, 6000)
      return
    }
    setBroken(prev => prev.filter(x => x !== b))
    new Notice('已删除破损块')
    onAfterFix?.()
  }

  // ===== 最近删除 =====
  const deletedBlocks: DeletedBlockRecord[] = cacheManager.getDeletedBlocks()

  const restoreDeleted = async (rec: DeletedBlockRecord) => {
    if (!rec.filePath) { new Notice('该记录缺少原文件路径，无法自动恢复'); return }
    const file = app.vault.getAbstractFileByPath(rec.filePath)
    if (!(file instanceof TFile)) { new Notice('原文件已不存在，无法恢复'); return }
    if (cacheManager.getMergedBlocks().some(b => b.id === rec.id)) { new Notice('该高亮块 id 仍存在，可能已恢复'); return }
    if (!confirm(`将把「${rec.title || '无标题'}」恢复到文档《${rec.filePath.split('/').pop()}》末尾。继续？`)) return
    try {
      const text = blockToCallout(rec as unknown as HighlightBlock)
      // 写锁（阶段 0.3）：恢复是把 callout 追加到文档末尾，属于读-改-写；
      // 用户此刻很可能正在这篇文档里编辑，不串行就会互相覆盖
      await withFileWriteLock(file.path, () =>
        app.vault.process(file, (data: string) => data.replace(/\s*$/, '') + '\n\n' + text + '\n')
      )
      new Notice('已恢复到原文档末尾')
      onAfterFix?.()
    } catch { new Notice('恢复失败') }
  }

  const copyDeleted = async (rec: DeletedBlockRecord) => {
    try {
      await navigator.clipboard.writeText(rec.content || '')
      new Notice('已复制内容到剪贴板')
    } catch { new Notice('复制失败') }
  }

  const label: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }
  const sectionTitle: React.CSSProperties = { fontSize: 15, fontWeight: 700, color: 'var(--text-normal)', marginBottom: 4 }

  // 当前笔记统计：本篇高亮块数 + 疑似空/过短（破损）数（来自缓存，无需全库扫描）
  const currentStats = useMemo<{ total: number; broken: number } | null>(() => {
    if (!currentFile) return null
    try {
      const blocks = cacheManager.getMergedBlocks() as Array<{ filePath?: string; content?: string }>
      const mine = blocks.filter(b => b.filePath === currentFile.path)
      const broken = mine.filter(b => {
        const c = b.content
        return c == null || String(c).trim().length < 4
      })
      return { total: mine.length, broken: broken.length }
    } catch { return { total: 0, broken: 0 } }
  }, [cacheManager, currentFile])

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
          width: '100%', maxWidth: 580, maxHeight: '85vh', overflowY: 'auto',
          background: 'var(--background-primary)', borderRadius: 14, padding: 20,
          boxShadow: '0 12px 48px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-normal)' }}>🧹 数据维护</span>
          <button onClick={onClose} style={{ ...btn('ghost'), padding: '4px 10px' }}>✕</button>
        </div>

        {/* ============ 当前笔记聚焦 ============ */}
        {currentFile && (
          <div style={{ ...card, borderColor: 'var(--interactive-accent)' }}>
            <div style={sectionTitle}>📄 当前笔记</div>
            <div style={label}>
              正在编辑《{currentFile.name}》。可一键修复本篇（补全 <code>{'^hl-'}</code> 锚点 / 修复脏数据 / 整理结构），
              或从下方「内容重复检测」定位本篇的重复块。
            </div>
            <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
              <button onClick={() => onFixCurrentFile?.()} style={{ ...btn('primary'), flex: 1 }}>
                🔧 检查并修复当前文档
              </button>
              {currentStats && (
                <div style={{ ...label, flexShrink: 0, textAlign: 'right' }}>
                  本篇高亮块 <strong style={{ color: 'var(--text-normal)' }}>{currentStats.total}</strong>
                  {currentStats.broken > 0 && (
                    <> · 疑似空/过短 <strong style={{ color: '#ef4444' }}>{currentStats.broken}</strong></>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============ 缓存校对与修复 ============ */}
        <div style={card}>
          <div style={sectionTitle}>🔍 缓存一致性校对</div>
          <div style={label}>
            对比缓存数据与实际高亮块，找出孤儿块、缺失块、内容不一致、缺失文件、孤儿元数据等问题并修复。
          </div>

          {cacheStatus === 'idle' && (
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button onClick={runValidate} style={{ ...btn('primary'), flex: 1 }}>开始校对</button>
              <button onClick={runReset} style={btn('ghost')}>🔄 重置缓存</button>
            </div>
          )}

          {(cacheStatus === 'validating' || cacheStatus === 'fixing') && (
            <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>
              {cacheStatus === 'validating' ? '正在扫描并校对…' : '正在处理…'}
            </div>
          )}

          {cacheStatus === 'report' && report && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1, textAlign: 'center', padding: 8, borderRadius: 8, background: 'var(--background-primary)' }}>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{report.cacheBlockCount}</div>
                  <div style={label}>缓存块</div>
                </div>
                <div style={{ flex: 1, textAlign: 'center', padding: 8, borderRadius: 8, background: 'var(--background-primary)' }}>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{report.actualBlockCount}</div>
                  <div style={label}>实际块</div>
                </div>
              </div>
              <div style={{
                padding: 10, borderRadius: 8,
                background: report.totalIssues === 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.1)',
                color: report.totalIssues === 0 ? '#10b981' : '#ef4444', fontWeight: 600, fontSize: 13,
              }}>
                {report.totalIssues === 0 ? '✅ 缓存状态良好' : `⚠️ 发现 ${report.totalIssues} 个问题`}
                <span style={{ ...label, marginLeft: 8 }}>耗时 {report.scanDuration}ms</span>
              </div>
              {report.totalIssues > 0 && (
                <div style={{ ...label, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {report.orphanBlocks.length > 0 && <span>🗑️ 孤儿块 {report.orphanBlocks.length}</span>}
                  {report.missingBlocks.length > 0 && <span>🔍 缺失块 {report.missingBlocks.length}</span>}
                  {report.mismatchBlocks.length > 0 && <span>⚠️ 不一致 {report.mismatchBlocks.length}</span>}
                  {report.missingFiles.length > 0 && <span>📄 缺失文件 {report.missingFiles.length}</span>}
                  {report.orphanMeta.length > 0 && <span>📊 孤儿元数据 {report.orphanMeta.length}</span>}
                  {report.duplicateBlocks.length > 0 && <span>⚠️ 重复ID {report.duplicateBlocks.length}</span>}
                  {report.metaIssues.length > 0 && <span>📊 元数据异常 {report.metaIssues.length}</span>}
                </div>
              )}
              {problemItems.length > 0 && (
                <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ ...label, marginBottom: 2 }}>问题高亮块（点击「打开」定位）：</div>
                  {problemItems.slice(0, 100).map(it => (
                    <div key={it.key} style={{ padding: 8, borderRadius: 6, background: 'var(--background-primary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600 }}>
                          {it.badge} <span style={{ fontFamily: 'var(--font-monospace)', fontWeight: 400 }}>{it.title}</span>
                        </div>
                        {it.filePath && (
                          <button onClick={() => openAt(it.filePath!, 0)} style={{ ...btn('ghost'), padding: '3px 8px', fontSize: 12, flexShrink: 0 }}>打开</button>
                        )}
                      </div>
                      <div style={{ ...label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.reason}</div>
                    </div>
                  ))}
                  {problemItems.length > 100 && <div style={label}>…还有 {problemItems.length - 100} 个</div>}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setCacheStatus('idle')} style={{ ...btn('ghost'), flex: 1 }}>返回</button>
                {report.totalIssues > 0 && <button onClick={runFix} style={{ ...btn('danger'), flex: 1 }}>🔧 修复问题</button>}
              </div>
            </div>
          )}

          {cacheStatus === 'fixed' && cacheFix && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-normal)' }}>
                {cacheFix.errors.length === 0 ? '✅ ' : '⚠️ '}处理完成，成功 {cacheFix.fixed} 项
                {cacheFix.errors.length > 0 ? `，失败 ${cacheFix.errors.length} 项` : ''}
              </div>
              <button onClick={() => setCacheStatus('idle')} style={btn('primary')}>完成</button>
            </div>
          )}
        </div>

        {/* ============ 缺陷高亮块检测 ============ */}
        <div style={card}>
          <div style={sectionTitle}>⚠️ 缺陷高亮块检测</div>
          <div style={label}>
            检测文档中写了 <code>{'> [!highlight]'}</code> 但缺少 <code>^hl-</code> 锚点的 callout。
            这类块对所有视图与缓存完全隐形，可一键补锚点使其正常显示。
          </div>

          {defectStatus === 'idle' && (
            <div style={{ marginTop: 12 }}>
              <button onClick={runScanDefects} style={{ ...btn('primary'), width: '100%' }}>检测缺陷高亮块</button>
            </div>
          )}

          {defectStatus === 'scanning' && (
            <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>正在扫描全库…</div>
          )}

          {(defectStatus === 'result' || defectStatus === 'fixing') && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{
                padding: 10, borderRadius: 8,
                background: defects.length === 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.1)',
                color: defects.length === 0 ? '#10b981' : '#ef4444', fontWeight: 600, fontSize: 13,
              }}>
                {defects.length === 0 ? '✅ 未发现缺陷高亮块' : `⚠️ 发现 ${defects.length} 个缺陷高亮块`}
              </div>
              {defects.length > 0 && (
                <div style={{ maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {defects.slice(0, 50).map((d, i) => (
                    <div key={`${d.filePath}-${d.startLine}-${i}`} style={{ padding: 8, borderRadius: 6, background: 'var(--background-primary)' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600 }}>
                        📄 {d.fileName} · 第 {d.startLine + 1} 行
                      </div>
                      <div style={{ ...label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.preview}</div>
                    </div>
                  ))}
                  {defects.length > 50 && <div style={label}>…还有 {defects.length - 50} 个</div>}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setDefectStatus('idle')} style={{ ...btn('ghost'), flex: 1 }}>返回</button>
                {defects.length > 0 && (
                  <button onClick={runFixDefects} disabled={defectStatus === 'fixing'} style={{ ...btn('danger'), flex: 1 }}>
                    {defectStatus === 'fixing' ? '补锚点中…' : '🔧 一键补锚点'}
                  </button>
                )}
              </div>
            </div>
          )}

          {defectStatus === 'fixed' && defectFix && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-normal)' }}>
                {defectFix.errors.length === 0 ? '✅ ' : '⚠️ '}已补锚点 {defectFix.fixed} 个
                {defectFix.errors.length > 0 ? `，失败 ${defectFix.errors.length} 个` : ''}
              </div>
              {defectFix.errors.length > 0 && (
                <div style={{ ...label, maxHeight: 100, overflowY: 'auto' }}>
                  {defectFix.errors.slice(0, 10).map((e, i) => <div key={i}>{e}</div>)}
                </div>
              )}
              <button onClick={() => setDefectStatus('idle')} style={btn('primary')}>完成</button>
            </div>
          )}
        </div>

        {/* ============ 破损内容块检测 ============ */}
        <div style={card}>
          <div style={sectionTitle}>🩹 破损内容块检测</div>
          <div style={label}>
            检测有 <code>^hl-</code> 锚点、被正常解析为块，但<strong>正文为空或极短</strong>的高亮块
            （编辑截断 / 嵌套错乱 / 外部工具破坏所致）。这类块会出现在各视图却无内容。
          </div>

          {brokenStatus === 'idle' && (
            <div style={{ marginTop: 12 }}>
              <button onClick={runScanBroken} style={{ ...btn('primary'), width: '100%' }}>检测破损内容块</button>
            </div>
          )}

          {brokenStatus === 'scanning' && (
            <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>正在扫描全库…</div>
          )}

          {(brokenStatus === 'result' || brokenStatus === 'fixing') && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{
                padding: 10, borderRadius: 8,
                background: broken.length === 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.1)',
                color: broken.length === 0 ? '#10b981' : '#ef4444', fontWeight: 600, fontSize: 13,
              }}>
                {broken.length === 0 ? '✅ 未发现破损内容块' : `⚠️ 发现 ${broken.length} 个破损内容块`}
              </div>
              {broken.length > 0 && (
                <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {broken.slice(0, 50).map((b, i) => (
                    <div key={`${b.filePath}-${b.startLine}-${i}`} style={{ padding: 8, borderRadius: 6, background: 'var(--background-primary)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600 }}>
                          📄 {b.fileName} · 第 {b.startLine + 1} 行
                          <span style={{ marginLeft: 6, fontSize: 11, color: b.reason === 'empty' ? '#ef4444' : '#f59e0b' }}>
                            {b.reason === 'empty' ? '空块' : '过短'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button onClick={() => openAt(b.filePath, b.startLine)} style={{ ...btn('ghost'), padding: '3px 8px', fontSize: 12 }}>打开</button>
                          <button onClick={() => deleteBroken(b)} style={{ ...btn('danger'), padding: '3px 8px', fontSize: 12 }}>删除</button>
                        </div>
                      </div>
                      <div style={{ ...label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.preview}</div>
                    </div>
                  ))}
                  {broken.length > 50 && <div style={label}>…还有 {broken.length - 50} 个</div>}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setBrokenStatus('idle')} style={{ ...btn('ghost'), flex: 1 }}>返回</button>
                {broken.length > 0 && (
                  <button onClick={runScanBroken} disabled={brokenStatus === 'fixing'} style={{ ...btn('primary'), flex: 1 }}>
                    {brokenStatus === 'fixing' ? '刷新中…' : '重新检测'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ============ 内容重复检测（Flat Diff） ============ */}
        <DuplicateCheckSection app={app} cacheManager={cacheManager} openAt={openAt} />

        {/* ============ 最近删除 ============ */}
        <div style={card}>
          <div style={sectionTitle}>🗑️ 最近删除的高亮块</div>
          <div style={label}>
            缓存保留的最近删除记录（最多 50 条，30 天前自动清理）。可查看、复制到剪贴板，或恢复到原文档末尾。
          </div>

          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {deletedBlocks.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>暂无删除记录</div>
            ) : (
              <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {deletedBlocks.slice(0, 50).map((rec, i) => (
                  <div key={`${rec.id}-${i}`} style={{ padding: 8, borderRadius: 6, background: 'var(--background-primary)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-normal)', fontWeight: 600 }}>
                        {rec.title || '（无标题）'}
                        <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                          {formatDateTimeShort(rec.deletedAt)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button onClick={() => copyDeleted(rec)} style={{ ...btn('ghost'), padding: '3px 8px', fontSize: 12 }}>复制</button>
                        <button onClick={() => restoreDeleted(rec)} disabled={!rec.filePath} style={{ ...btn('primary'), padding: '3px 8px', fontSize: 12 }}>
                          恢复
                        </button>
                      </div>
                    </div>
                    <div style={{ ...label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{rec.content || '（无内容）'}</div>
                  </div>
                ))}
                {deletedBlocks.length > 50 && <div style={label}>…还有 {deletedBlocks.length - 50} 个</div>}
              </div>
            )}
          </div>
        </div>

        {/* ============ 其他维护操作（阶段 1 聚合入口） ============ */}
        <div style={card}>
          <div style={sectionTitle}>🔧 其他维护操作</div>
          <div style={label}>以下操作也可在命令面板直接运行；此处提供面板内快捷入口（自检 / 诊断 / 脏数据 / 幽灵块 / 清理动态元数据 / 定位诊断）。</div>
          <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button onClick={() => onRunMaintenance?.('selfcheck')} style={{ ...btn('ghost'), width: '100%' }}>🩺 全面自检</button>
            <button onClick={() => onRunMaintenance?.('diagnostics')} style={{ ...btn('ghost'), width: '100%' }}>🔍 诊断日志</button>
            <button onClick={() => onRunMaintenance?.('cleanDirty')} style={{ ...btn('ghost'), width: '100%' }}>🧹 修复脏数据</button>
            <button onClick={() => onRunMaintenance?.('pruneGhosts')} style={{ ...btn('ghost'), width: '100%' }}>👻 清理幽灵块</button>
            <button onClick={() => onRunMaintenance?.('cleanMeta')} style={{ ...btn('ghost'), width: '100%' }}>🧹 清理旧动态元数据</button>
            <button onClick={() => onRunMaintenance?.('posDiag')} style={{ ...btn('ghost'), width: '100%' }}>📊 定位诊断统计</button>
          </div>
        </div>
      </div>
    </div>
  )
}
