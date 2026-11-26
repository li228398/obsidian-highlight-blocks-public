/**
 * 一键成文服务（阶段 3.1）
 *
 * 选中 N 块 → 生成新笔记：按主题 / 时间分组，自动插入**嵌入引用** `![[文件#^hl-id]]` 与来源溯源，支持模板。
 * 产物写入工坊目录（默认「田野牧场/文章库」）：该目录会被引用扫描与块索引排除，
 * 避免成文产物被误当作高亮块（与知识田野「合成」保持一致）。
 */
import { App, TFile, Notice } from 'obsidian'
import { HighlightBlock } from '../types'
import { normalizeTags } from './batchOrganizeService'
import { swallow } from '../utils/swallow'

export type ComposeGroupBy = 'none' | 'theme' | 'date'
export type ComposeTemplate = 'compact' | 'quote' | 'research'

export interface ComposeOptions {
  title: string
  groupBy: ComposeGroupBy
  template: ComposeTemplate
  /** 是否附带原文摘录（compact 模板恒不附带） */
  includeQuote: boolean
}

export const COMPOSE_TEMPLATE_LABEL: Record<ComposeTemplate, string> = {
  compact: '简洁（嵌入引用 + 来源）',
  quote: '摘录（嵌入引用 + 原文 + 来源）',
  research: '研究（嵌入引用 + 原文 + 备注区）',
}

export const DEFAULT_WORKSHOP_FOLDER = '田野牧场/文章库'

function safeContent(block: HighlightBlock): string {
  return typeof block.content === 'string' ? block.content : String(block.content ?? '')
}

/** 主题可能非字符串（铁律：不可直接 .trim()） */
function safeThemeName(block: HighlightBlock): string {
  const t = block.theme
  return typeof t === 'string' && t.trim() ? t.trim() : ''
}

/** 时间戳防御（铁律）：秒级兼容 + 年份合理 + 非法兜底 'unknown' */
function safeDate(ts: unknown): string {
  const n = typeof ts === 'number' ? ts : Number(ts)
  if (!Number.isFinite(n) || n <= 0) return 'unknown'
  const ms = n < 1e12 ? n * 1000 : n
  const d = new Date(ms)
  const y = d.getFullYear()
  if (!Number.isFinite(y) || y < 2000 || y > 2100) return 'unknown'
  const p = (x: number) => String(x).padStart(2, '0')
  return `${y}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function toBlockQuote(text: string): string {
  return text.split('\n').map(l => '> ' + l).join('\n')
}

export function groupLabel(block: HighlightBlock, groupBy: ComposeGroupBy): string {
  if (groupBy === 'theme') return safeThemeName(block) || '未分类'
  if (groupBy === 'date') return safeDate(block.createdAt)
  return ''
}

export interface ComposeGroup {
  label: string
  blocks: HighlightBlock[]
}

export function groupBlocks(blocks: HighlightBlock[], groupBy: ComposeGroupBy): ComposeGroup[] {
  const safe = Array.isArray(blocks) ? blocks.filter(b => b && b.id && b.filePath) : []
  if (safe.length === 0) return []
  if (groupBy === 'none') return [{ label: '', blocks: safe }]
  const map = new Map<string, HighlightBlock[]>()
  for (const b of safe) {
    const k = groupLabel(b, groupBy)
    const arr = map.get(k)
    if (arr) arr.push(b)
    else map.set(k, [b])
  }
  // 日期分组按倒序（最近在前）更符合直觉；主题分组按名称
  const keys = Array.from(map.keys()).sort((a, b) =>
    groupBy === 'date' ? b.localeCompare(a) : a.localeCompare(b))
  return keys.map(k => ({ label: k, blocks: map.get(k) || [] }))
}

/** 纯函数：把块渲染成成文 Markdown（便于单测与预览复用） */
export function buildArticleMarkdown(blocks: HighlightBlock[], opts: ComposeOptions): string {
  const title = (opts.title || '').trim() || '未命名成文'
  const safe = Array.isArray(blocks) ? blocks.filter(b => b && b.id && b.filePath) : []
  const lines: string[] = []
  lines.push(`# ${title}`, '')
  lines.push(`> 由 ${safe.length} 个高亮块一键成文 · ${safeDate(Math.floor(Date.now() / 1000))}`, '')
  lines.push('---', '')

  for (const g of groupBlocks(safe, opts.groupBy)) {
    if (g.label) lines.push(`## ${g.label}`, '')
    for (const b of g.blocks) {
      const fileName = (b.filePath || '').split('/').pop() || b.filePath
      // 嵌入引用：点击即跳转原文对应高亮块
      lines.push(`![[${b.filePath}#^${b.id}]]`, '')

      if (opts.template !== 'compact' && opts.includeQuote) {
        const content = safeContent(b).trim()
        if (content) lines.push(toBlockQuote(content), '')
      }

      const tags = normalizeTags(b.tags)
      const meta: string[] = [`[[${b.filePath}|${fileName}]]`]
      const th = safeThemeName(b)
      if (th) meta.push(`主题：${th}`)
      meta.push(`创建于 ${safeDate(b.createdAt)}`)
      if (tags.length) meta.push(tags.map(t => `#${t}`).join(' '))
      lines.push(`— 来源：${meta.join(' · ')}`, '')

      if (opts.template === 'research') {
        lines.push('**备注：**', '')
        lines.push('- ', '')
      }
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/** 落盘：写入工坊目录并自动重名去重 */
export async function createArticleFile(
  app: App,
  plugin: any,
  blocks: HighlightBlock[],
  opts: ComposeOptions
): Promise<TFile | null> {
  const folder: string = plugin?.settings?.workshopFolder || DEFAULT_WORKSHOP_FOLDER
  try {
    if (!app.vault.getAbstractFileByPath(folder)) {
      await app.vault.createFolder(folder)
    }
  } catch (e) {
    /* 目录已存在时忽略 */
    swallow('services/composeService:silent', e)
  }

  const base = ((opts.title || '').trim() || '未命名成文').replace(/[\\/:*?"<>|]/g, '_')
  let path = `${folder}/${base}.md`
  let i = 2
  while (app.vault.getAbstractFileByPath(path)) {
    path = `${folder}/${base} (${i}).md`
    i++
  }

  const file = await app.vault.create(path, buildArticleMarkdown(blocks, opts))
  new Notice(`已生成《${file.basename}》（${blocks.length} 个高亮块）`)
  return file
}
