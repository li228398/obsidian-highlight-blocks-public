// 高亮块插件「全面自检」：一键检测多个视图/功能/数据层，快速定位问题并生成可复制报告。
// 设计为与组件解耦的纯数据检查模块（仅依赖 obsidian + 各 storage/cache 单例），便于在设置页/命令调用。
import { App, PluginManifest, MarkdownView, TFile } from 'obsidian'
import type { HighlightBlock, ThemeConfig } from '../types'
import {
  getAnalyticsData,
  getReviewLog,
  getQualitySnapshots,
  getDailyReviewCounts,
  getDailyReviewLimits,
} from '../core/memory/analyticsStorage'
import { getCacheManager, scanDefectiveCallouts } from '../core/storage'
import { getFsrsConfig } from '../core/memory/fsrsConfig'
import { themeNameToCalloutSuffix } from '../utils/helpers'
import { auditCalloutAnchors } from '../core/calloutAnchorAudit'

export type CheckStatus = 'ok' | 'warn' | 'error'

export interface CheckResult {
  group: string
  name: string
  status: CheckStatus
  detail: string
}
// ── 自检专用最小类型（替代 any，零行为变更）──
interface ReviewEntry { rating: number; blockId: string }
interface DynamicBlockEntry { isFavorite?: boolean; userRating?: number }
interface ErrorLogEntry { type?: string; level?: string }
interface QualityMeta { fsrsStability?: number; lastReview?: number }
interface SelfCheckPlugin {
  blocks: HighlightBlock[]
  app: App
  manifest: PluginManifest
  settings: { themes: ThemeConfig[] }
  errorLog?: ErrorLogEntry[]
  calloutStyleId?: string
}


const RE_BLOCK_ID = /^hl-[a-z0-9-]+$/
const MS_PER_DAY = 86400000

function fmtDate(ts: number): string {
  try { return new Date(ts).toLocaleString() } catch { return String(ts) }
}

// 与 MemoryEcoView 一致的质量判定：R(t) = exp( ln(Rr) * Δt / S )
// 优质 R(t)≥90% / 良好 ≥75% / 普通 <75%（未复习=质量待定）
function computeQuality(meta?: QualityMeta): 'excellent' | 'good' | 'normal' | 'unreviewed' {
  const s = meta?.fsrsStability ?? 0
  const last = meta?.lastReview
  if (!(s > 0) || !last) return 'unreviewed'
  const Rr = getFsrsConfig().requestRetention || 0.9
  const elapsedDays = Math.max(0, (Date.now() - last) / MS_PER_DAY)
  const R = Math.exp(Math.log(Rr) * elapsedDays / s)
  if (R >= 0.9) return 'excellent'
  if (R >= 0.75) return 'good'
  return 'normal'
}

function statusSymbol(s: CheckStatus): string {
  return s === 'ok' ? '✅' : s === 'warn' ? '⚠️' : '❌'
}

/**
 * 运行全面自检。plugin 为 HighlightBlocksPlugin 实例（使用 any 以解耦类型）。
 */
export async function runSelfCheck(plugin: SelfCheckPlugin): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const blocks: HighlightBlock[] = plugin?.blocks || []
  const ids = blocks.map((b) => b.id).filter(Boolean)
  const blockIdSet = new Set(ids)

  // ── 1. 运行环境 ──
  // app.getVersion / app.isMobile 不在官方 App 类型里（运行时存在），按鸭子类型取
  const appAny = plugin?.app as unknown as { getVersion?: () => string; isMobile?: boolean } | undefined
  const obsVer = appAny?.getVersion?.() ?? '?'
  const pluginVer = plugin?.manifest?.version ?? '?'
  const isMobile = !!appAny?.isMobile
  results.push({
    group: '环境',
    name: '运行环境',
    status: 'ok',
    detail: `Obsidian ${obsVer} · 插件 v${pluginVer} · ${isMobile ? '移动端' : '桌面端'}`,
  })

  // ── 2. 高亮块索引 ──
  {
    const total = blocks.length
    const invalidIds = blocks.filter((b) => !b.id || !RE_BLOCK_ID.test(b.id)).length
    const missingFile = blocks.filter((b) => !b.filePath).length
    const dup = ids.length - blockIdSet.size
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (invalidIds > 0) { status = 'error'; issues.push(`${invalidIds} 个块 id 非法`) }
    if (dup > 0) { status = 'error'; issues.push(`${dup} 个重复 id`) }
    if (missingFile > 0) { if (status === 'ok') status = 'warn'; issues.push(`${missingFile} 个块缺文件路径`) }
    if (total === 0) issues.push('索引为空')
    results.push({
      group: '块索引',
      name: '高亮块索引',
      status,
      detail: `共 ${total} 个块` + (issues.length ? ' · ' + issues.join('；') : ' · 结构正常'),
    })
  }

  // ── 2.5 脏数据字段（tags/theme/createdAt 异常，批次3新增：高亮块健康专项）──
  {
    const badTags = blocks.filter((b) => b.tags != null && !Array.isArray(b.tags)).length
    const badTheme = blocks.filter((b) => b.theme != null && typeof b.theme !== 'string').length
    const now = Date.now()
    const badCreated = blocks.filter((b) => {
      const c = (b as any).createdAt
      if (c == null) return false
      const n = typeof c === 'number' ? c : Number(c)
      if (!Number.isFinite(n)) return true
      // 年份合理区间 2000~2100；秒级(<1e12)或毫秒级皆接受，但超 2100 年视为异常
      const ms = n < 1e12 ? n * 1000 : n
      const year = new Date(ms).getFullYear()
      return year < 2000 || year > 2100
    }).length
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (badTags > 0) { status = 'error'; issues.push(`${badTags} 个块 tags 非数组`) }
    if (badTheme > 0) { if (status === 'ok') status = 'warn'; issues.push(`${badTheme} 个块 theme 非字符串`) }
    if (badCreated > 0) { if (status === 'ok') status = 'warn'; issues.push(`${badCreated} 个块 createdAt 异常`) }
    results.push({
      group: '脏数据',
      name: '高亮块字段异常',
      status,
      detail: issues.length ? issues.join('；') : '字段类型正常（tags 数组 / theme 字符串 / createdAt 合法）',
    })
  }

  // ── 2.6 缺陷高亮块（写了 [!highlight] callout 但无 ^hl- 锚点 → 对所有视图隐形，检测准确性核心缺口）──
  try {
    const defects = await scanDefectiveCallouts(plugin.app)
    const status: CheckStatus = defects.length > 0 ? 'warn' : 'ok'
    results.push({
      group: '检测准确性',
      name: '缺陷高亮块（无锚点隐形块）',
      status,
      detail: defects.length
        ? `发现 ${defects.length} 个 highlight callout 缺少 ^hl- 锚点，对视图/缓存完全隐形；可运行「修复缺陷高亮块」命令自动补锚点`
        : '所有 highlight callout 均带有 ^hl- 锚点，无隐形块',
    })
  } catch {
    results.push({ group: '检测准确性', name: '缺陷高亮块（无锚点隐形块）', status: 'warn', detail: '扫描缺陷高亮块时出错，已跳过' })
  }

  // ── 2.7 callout 锚点完整性（定位串块的结构护栏）──
  // 只看源码，不依赖 DOM：统计「有 callout 无锚点」与「一个 callout 内多个锚点」，
  // 这两类都是解析必然出错的形状，属于可静态发现的结构缺陷。
  {
    try {
      const app = plugin?.app as any
      const allFiles: any[] = app?.vault?.getMarkdownFiles?.() || []
      // 只审计最近修改的 60 个文件，避免大库自检时全量读盘
      const files = allFiles.slice().sort((a, b) => (b.stat?.mtime || 0) - (a.stat?.mtime || 0)).slice(0, 60)
      let noAnchor = 0
      let multi = 0
      let dup = 0
      const samples: string[] = []
      for (const f of files) {
        let text = ''
        try { text = await app.vault.cachedRead(f) } catch { continue }
        const a = auditCalloutAnchors(text.split('\n'))
        for (const it of a.issues) {
          if (it.kind === 'no-anchor') noAnchor++
          else if (it.kind === 'multi-anchor') multi++
          else dup++
          if (samples.length < 3) samples.push(`${f.name}:${it.line}`)
        }
      }
      const bad = noAnchor + multi + dup
      results.push({
        group: '定位',
        name: 'callout 锚点完整性',
        status: bad > 0 ? 'warn' : 'ok',
        detail: bad
          ? `审计 ${files.length} 个文件：${noAnchor} 个无锚点 · ${multi} 个多锚点 · ${dup} 个重复 id（${samples.join('、')}）`
          : `审计 ${files.length} 个文件：锚点一一对应，无解析二义`,
      })
    } catch {
      results.push({ group: '定位', name: 'callout 锚点完整性', status: 'warn', detail: '审计锚点时出错，已跳过' })
    }
  }

  // ── 3. 当前文档渲染一致性 ──
  {
    const activeView = plugin?.app?.workspace?.getActiveViewOfType?.(MarkdownView)
    const activeFile = activeView?.file
    if (!activeView || !(activeFile instanceof TFile)) {
      results.push({ group: '渲染', name: '当前文档', status: 'ok', detail: '无活动 Markdown 编辑器，跳过渲染检查' })
    } else {
      const text = activeView.editor.getValue()
      const anchorSet = new Set((text.match(/\^hl-[a-z0-9-]+/g) || []).map((s: string) => s.replace('^', '')))
      const fileBlocks = blocks.filter((b) => b.filePath === activeFile.path)
      if (fileBlocks.length === 0) {
        results.push({ group: '渲染', name: '当前文档', status: 'ok', detail: '当前文档无本插件高亮块' })
      } else {
        const missingAnchor = fileBlocks.filter((b) => !anchorSet.has(b.id)).length
        if (missingAnchor === 0) {
          results.push({ group: '渲染', name: '当前文档', status: 'ok', detail: `${fileBlocks.length} 个本文件块均在正文找到 ^hl- 锚点` })
        } else {
          results.push({
            group: '渲染',
            name: '当前文档',
            status: 'warn',
            detail: `${fileBlocks.length} 个本文件块中有 ${missingAnchor} 个在正文找不到 ^hl- 锚点（不会被索引/记忆森林忽略）`,
          })
        }
      }
    }
  }

  // ── 4. 记忆森林元数据一致性 ──
  {
    const memoryMeta = getAnalyticsData()?.memoryMeta || {}
    const metaIds = Object.keys(memoryMeta)
    const orphan = metaIds.filter((id) => !blockIdSet.has(id))
    const reviewLog = getReviewLog()
    const reviewedIds = new Set(reviewLog.filter((e: ReviewEntry) => blockIdSet.has(e.blockId)).map((e: ReviewEntry) => e.blockId))
    const reviewedNoMeta = [...reviewedIds].filter((id) => !memoryMeta[id]).length
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (orphan.length > 0) { status = 'warn'; issues.push(`${orphan.length} 条孤儿元数据（指向已删除块）`) }
    if (reviewedNoMeta > 0) { if (status === 'ok') status = 'warn'; issues.push(`${reviewedNoMeta} 个已复习块缺 FSRS 元数据`) }
    results.push({
      group: '记忆',
      name: '记忆森林元数据',
      status,
      detail: `元数据 ${metaIds.length} 条` + (issues.length ? ' · ' + issues.join('；') : ' · 一致'),
    })
  }

  // ── 5. 复习日志完整性 ──
  {
    const log = getReviewLog()
    const invalid = log.filter((e: ReviewEntry) => !(e.rating >= 1 && e.rating <= 4)).length
    const refMissing = log.filter((e: ReviewEntry) => e.blockId && !blockIdSet.has(e.blockId)).length
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (invalid > 0) { status = 'warn'; issues.push(`${invalid} 条评价值非法`) }
    if (refMissing > 0) { if (status === 'ok') status = 'warn'; issues.push(`${refMissing} 条指向缺失块`) }
    results.push({
      group: '统计',
      name: '复习日志',
      status,
      detail: `共 ${log.length} 条` + (issues.length ? ' · ' + issues.join('；') : ' · 完整'),
    })
  }

  // ── 6. 质量快照（趋势图数据源）──
  {
    const snaps = getQualitySnapshots()
    if (snaps.length < 2) {
      results.push({
        group: '记忆',
        name: '质量快照',
        status: 'warn',
        detail: `仅 ${snaps.length} 条（需 ≥2 天数据，趋势图暂不可见；运行后自动生成）`,
      })
    } else {
      results.push({
        group: '记忆',
        name: '质量快照',
        status: 'ok',
        detail: `${snaps.length} 条 · 最新 ${snaps[snaps.length - 1].date}`,
      })
    }
  }

  // ── 7. 每日复习上限/计数一致性 ──
  {
    const counts = getDailyReviewCounts()
    const limits = getDailyReviewLimits()
    let over = 0
    for (const k of Object.keys(counts)) {
      const lim = (limits as unknown as Record<string, number | undefined>)[k] || 0
      const used = (counts as unknown as Record<string, number | undefined>)[k] || 0
      if (lim && used > lim) over++
    }
    results.push({
      group: '统计',
      name: '每日上限',
      status: over > 0 ? 'warn' : 'ok',
      detail: over > 0 ? `${over} 天复习计数超过设定上限` : '计数均未超上限',
    })
  }

  // ── 8. 质量分布（解释档位含义）──
  {
    const memoryMeta = getAnalyticsData()?.memoryMeta || {}
    const dist = { excellent: 0, good: 0, normal: 0, unreviewed: 0 }
    for (const b of blocks) dist[computeQuality(memoryMeta[b.id])]++
    results.push({
      group: '记忆',
      name: '质量分布',
      status: 'ok',
      detail: `优质 ${dist.excellent} · 良好 ${dist.good} · 普通 ${dist.normal} · 未复习 ${dist.unreviewed}（R(t)≥90%优质 / ≥75%良好 / <75%普通）`,
    })
  }

  // ── 9. 动态数据（收藏/评分）──
  {
    const cm = getCacheManager()
    const dd = cm ? cm.getDynamicDataForExport() : null
    const entries = Object.values(dd?.blocks || {}) as DynamicBlockEntry[]
    const favs = entries.filter((b) => b.isFavorite).length
    const rated = entries.filter((b) => typeof b.userRating === 'number').length
    results.push({
      group: '缓存',
      name: '收藏 / 评分',
      status: 'ok',
      detail: `收藏 ${favs} · 评分 ${rated}`,
    })
  }

  // ── 10. 块存储分片（持久化层）──
  {
    const dir: string | undefined = plugin?.manifest?.dir
    let shardCount = -1
    if (dir) {
      try {
        const listed = await plugin.app.vault.adapter.list(`${dir}/block-store`)
        shardCount = listed.files.filter((f: string) => /\.(json|msgpack)$/.test(f)).length
      } catch (e) { console.warn('[selfCheck] 目录不存在', e) }
    }
    results.push({
      group: '持久化',
      name: '块存储分片',
      status: shardCount < 0 ? 'warn' : 'ok',
      detail: shardCount < 0 ? '未找到分片目录 block-store（可能仍用旧单体 blocks.json）' : `${shardCount} 个分片文件`,
    })
  }

  // ── 11. 分层迁移状态 ──
  {
    const dir: string | undefined = plugin?.manifest?.dir
    let hasMonolith = false
    let hasBak = false
    if (dir) {
      try { hasMonolith = await plugin.app.vault.adapter.exists(`${dir}/blocks.json`) } catch (e) { console.warn('[selfCheck] 忽略异常', e) }
      try { hasBak = await plugin.app.vault.adapter.exists(`${dir}/blocks.json.bak`) } catch (e) { console.warn('[selfCheck] 忽略异常', e) }
    }
    results.push({
      group: '持久化',
      name: '迁移状态',
      status: 'ok',
      detail: `旧单体 blocks.json ${hasMonolith ? '仍存在' : '已迁出'} · 回滚备份 .bak ${hasBak ? '存在' : '无'}`,
    })
  }

  // ── 12. 运行时错误日志 ──
  {
    const errLog: ErrorLogEntry[] = plugin?.errorLog || []
    const errs = errLog.filter((e) => e.type === 'error' || e.level === 'error').length
    if (errs > 0) {
      results.push({ group: '运行时', name: '错误日志', status: 'error', detail: `本会话 ${errs} 条错误级日志（展开见原诊断弹窗）` })
    } else if (errLog.length > 0) {
      results.push({ group: '运行时', name: '错误日志', status: 'warn', detail: `本会话 ${errLog.length} 条警告级日志` })
    } else {
      results.push({ group: '运行时', name: '错误日志', status: 'ok', detail: '本会话无错误日志' })
    }
  }

  // ── 13. 主题配置完整性 ──
  {
    const themes: ThemeConfig[] = plugin?.settings?.themes || []
    const names = themes.map((t: ThemeConfig) => (t.name || '').trim()).filter(Boolean)
    const dupNames = names.length - new Set(names).size
    const noColor = themes.filter((t: ThemeConfig) => !t.color).length
    const themeNameSet = new Set(names)
    const orphanRef = blocks.filter((b) => b.theme && !themeNameSet.has(b.theme)).length
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (dupNames > 0) { status = 'error'; issues.push(`${dupNames} 个重复主题名`) }
    if (noColor > 0) { if (status === 'ok') status = 'warn'; issues.push(`${noColor} 个主题缺颜色`) }
    if (orphanRef > 0) { if (status === 'ok') status = 'warn'; issues.push(`${orphanRef} 个块引用了不存在的主题`) }
    results.push({
      group: '主题',
      name: '主题配置',
      status,
      detail: `共 ${themes.length} 个主题` + (issues.length ? ' · ' + issues.join('；') : ' · 配置正常'),
    })
  }

  // ── 14. 动态数据孤儿（指向已删除块的动态元数据）──
  {
    const dd = getCacheManager()?.getDynamicDataForExport?.()
    const dynIds = Object.keys(dd?.blocks || {})
    const orphanDyn = dynIds.filter((id: string) => !blockIdSet.has(id))
    results.push({
      group: '缓存',
      name: '动态数据孤儿',
      status: orphanDyn.length > 0 ? 'warn' : 'ok',
      detail: orphanDyn.length > 0
        ? `${orphanDyn.length} 条动态数据指向已删除块（可用「一键修复」清理）`
        : `动态数据与块索引一致`,
    })
  }

  // ── 15. CSS 注入覆盖（端到端验证主题样式是否实际生效，含特殊字符主题）──
  {
    const styleEl = plugin?.calloutStyleId ? document.getElementById(plugin.calloutStyleId) : null
    const themes: ThemeConfig[] = plugin?.settings?.themes || []
    if (!styleEl) {
      results.push({
        group: '样式',
        name: 'CSS 注入覆盖',
        status: 'warn',
        detail: '未找到样式注入元素（calloutStyleId），主题颜色/样式可能未生效',
      })
    } else {
      const css = styleEl.textContent || ''
      const missing = themes.filter((t: ThemeConfig) => {
        const sel = `highlight-${themeNameToCalloutSuffix(t.name)}`
        return !css.includes(`data-callout="${sel}"`) && !css.includes(`.callout[data-callout="${sel}"]`)
      })
      results.push({
        group: '样式',
        name: 'CSS 注入覆盖',
        status: missing.length > 0 ? 'error' : 'ok',
        detail: missing.length > 0
          ? `${missing.length} 个主题的 CSS 选择器未注入（样式将失效）：${missing.map((t: ThemeConfig) => t.name).slice(0, 3).join('、')}${missing.length > 3 ? '…' : ''}`
          : `全部 ${themes.length} 个主题的 CSS 选择器均已注入`,
      })
    }
  }

  return results
}

/** 生成纯文本报告（用于一键复制） */
export function buildSelfCheckReport(results: CheckResult[], plugin: SelfCheckPlugin): string {
  const ok = results.filter((r) => r.status === 'ok').length
  const warn = results.filter((r) => r.status === 'warn').length
  const err = results.filter((r) => r.status === 'error').length
  const lines: string[] = []
  lines.push('=== 高亮块插件全面自检报告 ===')
  lines.push(`自检时间：${new Date().toLocaleString()}`)
  lines.push(`插件版本：${plugin?.manifest?.version ?? '?'}`)
  lines.push(`结果汇总：${statusSymbol('ok')} ${ok} 通过   ${statusSymbol('warn')} ${warn} 警告   ${statusSymbol('error')} ${err} 错误`)
  lines.push('')
  const groups = [...new Set(results.map((r) => r.group))]
  for (const g of groups) {
    lines.push(`【${g}】`)
    for (const r of results.filter((x) => x.group === g)) {
      lines.push(`  ${statusSymbol(r.status)} ${r.name}：${r.detail}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** 汇总自检结果，给出整体健康状态（error 优先于 warn 优先于 ok） */
export interface SelfCheckSummary {
  ok: number
  warn: number
  error: number
  status: CheckStatus
}

export function summarizeSelfCheck(results: CheckResult[]): SelfCheckSummary {
  const ok = results.filter((r) => r.status === 'ok').length
  const warn = results.filter((r) => r.status === 'warn').length
  const error = results.filter((r) => r.status === 'error').length
  const status: CheckStatus = error > 0 ? 'error' : warn > 0 ? 'warn' : 'ok'
  return { ok, warn, error, status }
}

/**
 * 轻量「快速自检」：仅做内存内检查（不读磁盘/不遍历仓库），用于在设置页即时展示健康徽标。
 * 与 runSelfCheck 的廉价子集一致，但同步执行、开销极低。
 */
export function quickSelfCheck(plugin: SelfCheckPlugin): CheckResult[] {
  const results: CheckResult[] = []
  const blocks: HighlightBlock[] = plugin?.blocks || []
  const ids = blocks.map((b) => b.id).filter(Boolean)
  const blockIdSet = new Set(ids)

  // 块索引
  {
    const invalidIds = blocks.filter((b) => !b.id || !RE_BLOCK_ID.test(b.id)).length
    const dup = ids.length - blockIdSet.size
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (invalidIds > 0) { status = 'error'; issues.push(`${invalidIds} 个非法 id`) }
    if (dup > 0) { status = 'error'; issues.push(`${dup} 个重复 id`) }
    results.push({
      group: '健康',
      name: '块索引',
      status,
      detail: `${blocks.length} 个块` + (issues.length ? ' · ' + issues.join('；') : ' · 正常'),
    })
  }

  // 主题配置
  {
    const themes: ThemeConfig[] = plugin?.settings?.themes || []
    const names = themes.map((t: ThemeConfig) => (t.name || '').trim()).filter(Boolean)
    const dupNames = names.length - new Set(names).size
    const noColor = themes.filter((t: ThemeConfig) => !t.color).length
    const themeNameSet = new Set(names)
    const orphanRef = blocks.filter((b) => b.theme && !themeNameSet.has(b.theme)).length
    const issues: string[] = []
    let status: CheckStatus = 'ok'
    if (dupNames > 0) { status = 'error'; issues.push(`${dupNames} 个重复主题名`) }
    if (noColor > 0) { if (status === 'ok') status = 'warn'; issues.push(`${noColor} 个缺色`) }
    if (orphanRef > 0) { if (status === 'ok') status = 'warn'; issues.push(`${orphanRef} 个块引用不存在主题`) }
    results.push({
      group: '健康',
      name: '主题配置',
      status,
      detail: `${themes.length} 个主题` + (issues.length ? ' · ' + issues.join('；') : ' · 正常'),
    })
  }

  // 动态数据孤儿
  {
    try {
      const dd = getCacheManager()?.getDynamicDataForExport?.()
      const dynIds = Object.keys(dd?.blocks || {})
      const orphanDyn = dynIds.filter((id: string) => !blockIdSet.has(id))
      results.push({
        group: '健康',
        name: '动态数据',
        status: orphanDyn.length > 0 ? 'warn' : 'ok',
        detail: orphanDyn.length > 0 ? `${orphanDyn.length} 条孤儿动态数据` : '与块索引一致',
      })
    } catch {
      results.push({ group: '健康', name: '动态数据', status: 'ok', detail: '（跳过）' })
    }
  }

  // 运行时错误
  {
    const errLog: ErrorLogEntry[] = plugin?.errorLog || []
    const errs = errLog.filter((e: ErrorLogEntry) => e?.type === 'error' || e?.level === 'error').length
    results.push({
      group: '健康',
      name: '运行时',
      status: errs > 0 ? 'error' : 'ok',
      detail: errs > 0 ? `本会话 ${errs} 条错误级日志` : '无错误日志',
    })
  }

  return results
}
