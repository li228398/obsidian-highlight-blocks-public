import React, { useMemo, useState, useEffect, useRef } from 'react'
import { App, Menu, Notice } from 'obsidian'
import { HighlightBlock, SavedSearch } from '../types'
import { SearchIndex } from '../services/searchService'
import { copyText } from '../utils/clipboard'
import { getSavedSearches, saveSavedSearch, deleteSavedSearch, toggleSavedSearchPin, renameSavedSearch } from '../services/savedSearchService'
import {
  getLighthouseKeeps,
  removeLighthouseKeep,
  saveLighthouseKeep,
  getLighthouseHistory,
  saveLighthouseHistory,
  clearLighthouseHistory,
  listQuests,
  addQuest,
  removeQuest,
  linkQuestBlock,
  unlinkQuestBlock,
  updateQuestNote,
  isQuestResolved,
  splitQuery,
  searchLighthouseRanked,
  type LighthouseHit,
  countTokenHits,
  isFilterRowActive,
  matchFilterRow,
  bumpAdoption,
  getAdoptionMap,
  FilterRow,
  FilterType,
  FilterOp,
} from '../services/lighthouseService'
import { swallow } from '../utils/swallow'

interface Props {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  onClose: () => void
  /** 侧边栏内嵌模式：不显示关闭行为、跳转后不关闭面板，布局改为窄栏适配 */
  embedded?: boolean
}

interface FilterDraft extends FilterRow {
  _tmp?: string
}

/** 聚合现有主题/标签候选，供自动补全。 */
function useSuggestions(blocks: HighlightBlock[]) {
  const themes = useMemo(() => {
    const s = new Set<string>()
    ;(blocks || []).forEach(b => {
      if (typeof b.theme === 'string' && b.theme) s.add(b.theme)
    })
    return Array.from(s).sort()
  }, [blocks])
  const tags = useMemo(() => {
    const s = new Set<string>()
    ;(blocks || []).forEach(b => {
      if (Array.isArray(b.tags)) b.tags.forEach(t => s.add(String(t)))
    })
    return Array.from(s).sort()
  }, [blocks])
  return { themes, tags }
}

/** 转义正则元字符，避免用户输入的 `.` `*` 等导致正则异常。 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 让搜索框根据内容自动增高，避免长查询被截断；最大高度 130px 防止无限增长。 */
function autoResizeTextarea(el: HTMLTextAreaElement | null, maxHeight = 130) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, maxHeight) + 'px'
}

/** 把命中的查询词包成 <mark>，让"联邦"这类命中词在结果里高亮。 */
function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  const parts = React.useMemo(() => {
    const src = typeof text === 'string' ? text : String(text ?? '')
    const valid = (tokens || []).filter(t => t && t.trim())
    if (valid.length === 0) return [src]
    try {
      const re = new RegExp('(' + valid.map(escapeRe).join('|') + ')', 'gi')
      return src.split(re)
    } catch {
      return [src]
    }
  }, [text, (tokens || []).join('|')])

  if (parts.length <= 1) return <>{parts[0]}</>
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="hb-lighthouse-hit">
            {p}
          </mark>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  )
}

/** 召回原因的中文短标签（卡片上小胶囊用）。 */
const RECALL_REASON_LABEL: Record<string, string> = {
  keyword: '关键词',
  semantic: '近义',
  tag: '标签',
  fuzzy: '模糊',
}

function ResultCard({
  block,
  tokens,
  isKept,
  adoptedCount = 0,
  match,
  reasons,
  onJump,
  onToggleKeep,
  onAdopt,
  onLink,
  linkLabel,
}: {
  block: HighlightBlock
  tokens: string[]
  isKept: boolean
  adoptedCount?: number
  /** 0~1 匹配度（相对本轮最高分）；缺失则不显示。 */
  match?: number
  /** 召回原因（关键词/近义/标签/模糊）。 */
  reasons?: string[]
  onJump: () => void
  onToggleKeep: () => void
  onAdopt?: () => void
  onLink?: () => void
  linkLabel?: string
}) {
  const fmtTime = (ts?: number) => {
    if (!ts) return '未知时间'
    try {
      const d = new Date(ts)
      if (d.getFullYear() < 2000 || d.getFullYear() > 2100 || isNaN(d.getTime())) return '未知时间'
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    } catch {
      return '未知时间'
    }
  }
  const content = typeof block.content === 'string' ? block.content : String(block.content ?? '')
  const hitCount = countTokenHits(content, tokens)
  const themeText = typeof block.theme === 'string' ? block.theme : ''
  const tags = Array.isArray(block.tags) ? block.tags.map(t => String(t)) : []
  const [expanded, setExpanded] = React.useState(false)
  // HZ-33：只有"真的要折叠"（有展开按钮）时才加 collapsed。
  // 旧写法 `expanded ? '' : ' collapsed'` 对所有卡片都折叠 —— 短卡片没有展开按钮，
  // 被 line-clamp 裁掉半行后既看不全、也无从展开。
  const canExpand = content.length > 80

  return (
    <div className="hb-lighthouse-card">
      <div className="hb-lighthouse-cardTheme" />
      <div className="hb-lighthouse-cardBody">
        <div className="hb-lighthouse-cardHead">
          {themeText && (
            <span className="hb-lighthouse-cardThemeName">
              <Highlight text={themeText} tokens={tokens} />
            </span>
          )}
          {typeof match === 'number' && match > 0 && (
            <span
              className="hb-lighthouse-match"
              title="相关度（相对本轮最高分）：词频 + 词稀有度 + 长度归一化 + 标题加权，越高的越可能是你要找的"
            >
              匹配 {Math.round(match * 100)}%
            </span>
          )}
          {reasons && reasons.length > 0 && (
            <span className="hb-lighthouse-reasons" title="为什么被召回">
              {reasons.map((r, i) => (
                <span key={'r' + i} className={'hb-lighthouse-reason hb-lighthouse-reason--' + r}>
                  {RECALL_REASON_LABEL[r] || r}
                </span>
              ))}
            </span>
          )}
          {hitCount > 0 && <span className="hb-lighthouse-hitCount">命中 {hitCount} 次</span>}
        </div>
        <div className={'hb-lighthouse-cardContent' + (!expanded && canExpand ? ' collapsed' : '')}>
          <Highlight text={content} tokens={tokens} />
        </div>
        <div className="hb-lighthouse-cardMeta">
          <span title="来源文件">📄 <Highlight text={block.fileName || block.filePath || '未知'} tokens={tokens} /></span>
          <span title="创建时间">🕑 {fmtTime(block.createdAt)}</span>
          <span title="字数">🔢 {content.length} 字</span>
          {isKept && <span className="hb-lighthouse-mk">🏠 灯塔</span>}
          {block.isStar && <span className="hb-lighthouse-mk">⭐ 星标</span>}
          {block.isFavorite && <span className="hb-lighthouse-mk">🔖 收藏</span>}
          {block.planToCite && <span className="hb-lighthouse-mk">🔖 计划引用</span>}
          {typeof block.userRating === 'number' && (
            <span className="hb-lighthouse-mk">{'★'.repeat(block.userRating)}</span>
          )}
        </div>
        {tags.length > 0 && (
          <div className="hb-lighthouse-cardTags">
            {tags.slice(0, 8).map((t, i) => (
              <span key={'t' + i} className="hb-lighthouse-tag">
                #<Highlight text={t} tokens={tokens} />
              </span>
            ))}
          </div>
        )}
        {/* HZ-32：按位置重排 —— 展开全文在底部左下；跳转/留存收进右下 ⋯；「有用」紧挨 ⋯ 左边。
            卡面按钮从 4 颗降到 1~3 颗，常用主操作（跳转）进菜单而不是消失。 */}
        <div className="hb-lighthouse-cardActions" style={{ justifyContent: 'space-between', gap: '6px' }}>
          <div style={{ display: 'flex', gap: '6px', minWidth: 0 }}>
            {canExpand && (
              <button
                className="hb-lighthouse-linkBtn"
                onClick={() => setExpanded(e => !e)}
                title={expanded ? '收起全文' : `展开（${content.length} 字）`}
              >
                {expanded ? '收起 ▲' : `展开（${content.length} 字）▼`}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto', flexShrink: 0 }}>
            {onAdopt && (
              <button
                className={'hb-lighthouse-linkBtn' + (adoptedCount > 0 ? ' adopted' : '')}
                onClick={onAdopt}
                title="标记这条结果有用，后续搜索会排得更靠前"
              >
                👍 {adoptedCount > 0 ? `有用 ${adoptedCount}` : '有用'}
              </button>
            )}
            {onLink && linkLabel && (
              <button className="hb-lighthouse-linkBtn primary" onClick={onLink}>
                {linkLabel}
              </button>
            )}
            <button
              className="hb-lighthouse-linkBtn"
              title="更多操作（跳转 / 留存）"
              aria-label="更多操作"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                const menu = new Menu()
                menu.addItem((i) => i.setTitle('↗ 跳转到原文').setIcon('arrow-up-right').onClick(onJump))
                menu.addItem((i) => i.setTitle(isKept ? '🏠 取消留存' : '🏠 加入留存').setIcon('home').onClick(onToggleKeep))
                menu.showAtPosition({ x: r.left, y: r.bottom + 4 })
              }}
            >⋯</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 三个桶可添加的条件类型（主题/标签走下拉选择，不需要手输）。 */
/**
 * 灯塔索引缓存（HB-23，2026-11-12）：原来每次打开弹窗都 `new SearchIndex().buildIndex(全库)`。
 * 按 blocks 数组引用命中：插件刷新会换新数组，那时才重建。
 */
let lighthouseIndexCache: { blocks: HighlightBlock[]; idx: SearchIndex } | null = null

/**
 * 条件类型（HB-24）：service 的 matchFilterRow 早已支持文件/文件夹/计划引用/灯塔标记，
 * 但下拉只暴露了 6 种，等于能力写好了却点不到。时间范围走 ranges 的三个范围行，
 * 这里不放 createdWithin —— 条件行的单值输入塞不下「起止日期」两个值。
 */
const CONDITION_TYPES: Array<{ key: FilterType; label: string }> = [
  { key: 'theme', label: '主题' },
  { key: 'tag', label: '标签' },
  { key: 'file', label: '文件' },
  { key: 'folder', label: '文件夹' },
  { key: 'text', label: '搜索词' },
  { key: 'star', label: '星标' },
  { key: 'rating', label: '评分' },
  { key: 'favorite', label: '收藏' },
  { key: 'planToCite', label: '计划引用' },
  { key: 'lighthouse', label: '灯塔标记' },
]

const TYPE_LABEL: Partial<Record<FilterType, string>> = {
  theme: '主题',
  tag: '标签',
  star: '星标',
  rating: '评分',
  favorite: '收藏',
  text: '搜索词',
  file: '文件',
  folder: '文件夹',
  planToCite: '计划引用',
  lighthouse: '灯塔',
}

export interface RangeState {
  createdStart: string
  createdEnd: string
  editedWithin: number
  wcMin: string
  wcMax: string
}

export const EMPTY_RANGES: RangeState = {
  createdStart: '',
  createdEnd: '',
  editedWithin: 0,
  wcMin: '',
  wcMax: '',
}

function ConditionRow({
  row,
  suggestions,
  onChange,
  onRemove,
}: {
  row: FilterDraft
  suggestions: { themes: string[]; tags: string[] }
  onChange: (patch: Partial<FilterDraft>) => void
  onRemove: () => void
}) {
  return (
    <div className="hb-lighthouse-condRow">
      {/* 第一行：条件类型 + 删除；第二行：值输入独占整行（窄栏下输入框才不会被挤到无法输入） */}
      <div className="hb-lighthouse-condRowTop">
        <select
          className="hb-lighthouse-condType"
          value={row.type}
          onChange={e => onChange({ type: e.target.value as FilterType, value: '' })}
        >
          {CONDITION_TYPES.map(t => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <button className="hb-lighthouse-rowDel" onClick={onRemove} title="删除该条件">
          ×
        </button>
      </div>

      <div className="hb-lighthouse-condRowVal">
      {row.type === 'theme' ? (
        <select className="hb-lighthouse-condVal" value={row.value} onChange={e => onChange({ value: e.target.value })}>
          <option value="">{suggestions.themes.length ? '选择主题…' : '（暂无主题 · 块索引未就绪）'}</option>
          {suggestions.themes.map(t => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      ) : row.type === 'tag' ? (
        <select className="hb-lighthouse-condVal" value={row.value} onChange={e => onChange({ value: e.target.value })}>
          <option value="">{suggestions.tags.length ? '选择标签…' : '（暂无标签 · 块索引未就绪）'}</option>
          {suggestions.tags.map(t => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      ) : row.type === 'rating' ? (
        <select className="hb-lighthouse-condVal" value={row.value} onChange={e => onChange({ value: e.target.value })}>
          <option value="">选择评分…</option>
          <option value="1">★ 1 星</option>
          <option value="2">★★ 2 星</option>
          <option value="3">★★★ 3 星</option>
        </select>
      ) : row.type === 'file' || row.type === 'folder' ? (
        <input
          className="hb-lighthouse-condVal"
          placeholder={row.type === 'file' ? '输入文件名片段（包含即命中）' : '输入路径片段（写文件夹名即可）'}
          title="按文件名 / 路径片段筛选，不区分大小写"
          value={row.value}
          onChange={e => onChange({ value: e.target.value })}
        />
      ) : row.type === 'text' ? (
        <input
          className="hb-lighthouse-condVal"
          placeholder="输入搜索词（多词用空格分隔=全部命中；引号“…”包裹的短语不拆分）"
          title="多词用空格分隔，要求全部命中（AND）；用引号包裹可当作整体短语"
          value={row.value}
          onChange={e => onChange({ value: e.target.value })}
        />
      ) : (
        <span className="hb-lighthouse-boolHint">符合条件即命中</span>
      )}
      </div>
    </div>
  )
}

function Bucket({
  op,
  title,
  hint,
  rows,
  suggestions,
  onAdd,
  onUpdate,
  onRemove,
}: {
  op: FilterOp
  title: string
  hint: string
  rows: FilterDraft[]
  suggestions: { themes: string[]; tags: string[] }
  onAdd: () => void
  onUpdate: (id: string, patch: Partial<FilterDraft>) => void
  onRemove: (id: string) => void
}) {
  return (
    <div className={'hb-lighthouse-bucket ' + op.toLowerCase()}>
      <div className="hb-lighthouse-bucketHead">
        <span className={'hb-lighthouse-bucketTag ' + op.toLowerCase()}>{op}</span>
        <span className="hb-lighthouse-bucketTitle">{title}</span>
        <button className="hb-lighthouse-addCond" onClick={onAdd}>
          ＋ 添加条件
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="hb-lighthouse-bucketEmpty">{hint}</div>
      ) : (
        rows.map(r => (
          <ConditionRow
            key={r.id}
            row={r}
            suggestions={suggestions}
            onChange={patch => onUpdate(r.id, patch)}
            onRemove={() => onRemove(r.id)}
          />
        ))
      )}
    </div>
  )
}

/** 把当前查询 + 条件 + 范围拼成可读的搜索表达式（供底部预览与复制）。 */
export function buildSearchPreview(
  tokens: string[],
  rows: FilterDraft[],
  ranges: RangeState
): string {
  const condText = (r: FilterDraft): string => {
    const label = TYPE_LABEL[r.type] || r.type
    if (r.type === 'star' || r.type === 'favorite') return label
    return `${label}:${r.value || '…'}`
  }
  const parts: string[] = []
  tokens.forEach(t => parts.push(`(${t})`))
  rows.filter(r => r.op === 'AND').forEach(r => parts.push('(' + condText(r) + ')'))
  const orRows = rows.filter(r => r.op === 'OR')
  if (orRows.length > 0) parts.push('(' + orRows.map(condText).join(' OR ') + ')')
  rows.filter(r => r.op === 'NOT').forEach(r => parts.push('-(' + condText(r) + ')'))

  if (ranges.createdStart || ranges.createdEnd) {
    parts.push(`(创建:${ranges.createdStart || '不限'}~${ranges.createdEnd || '不限'})`)
  }
  if (ranges.editedWithin > 0) parts.push(`(编辑:近${ranges.editedWithin}天)`)
  if (ranges.wcMin || ranges.wcMax) parts.push(`(字数:${ranges.wcMin || '0'}~${ranges.wcMax || '∞'})`)

  return parts.length > 0 ? parts.join(' ') : '（未设置条件，将匹配全部高亮块）'
}

function FilterPanel({
  rows,
  setRows,
  ranges,
  setRanges,
  suggestions,
  tokens,
}: {
  rows: FilterDraft[]
  setRows: (r: FilterDraft[]) => void
  ranges: RangeState
  setRanges: (r: RangeState) => void
  suggestions: { themes: string[]; tags: string[] }
  tokens: string[]
}) {
  const addRow = (op: FilterOp) =>
    setRows([
      ...rows,
      { id: 'f' + Math.random().toString(36).slice(2, 7), op, type: 'text', value: '', withinDays: 0 },
    ])
  const update = (id: string, patch: Partial<FilterDraft>) =>
    setRows(rows.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const remove = (id: string) => setRows(rows.filter(r => r.id !== id))

  const preview = buildSearchPreview(tokens, rows, ranges)
  const activeCount =
    rows.length +
    (ranges.createdStart || ranges.createdEnd ? 1 : 0) +
    (ranges.editedWithin > 0 ? 1 : 0) +
    (ranges.wcMin || ranges.wcMax ? 1 : 0)

  const copyPreview = () => {
    // 原 try/catch 抓不到异步 reject（writeText 返回 Promise），是假同步保护
    void copyText(preview, { ok: '搜索表达式已复制', label: '灯塔·复制搜索表达式' })
  }

  return (
    <div className="hb-lighthouse-filterPanel">
      <Bucket
        op="AND"
        title="必须包含"
        hint="添加后，结果必须全部满足这些条件"
        rows={rows.filter(r => r.op === 'AND')}
        suggestions={suggestions}
        onAdd={() => addRow('AND')}
        onUpdate={update}
        onRemove={remove}
      />
      <Bucket
        op="OR"
        title="可以包含"
        hint="添加后，结果满足其中任意一个即可"
        rows={rows.filter(r => r.op === 'OR')}
        suggestions={suggestions}
        onAdd={() => addRow('OR')}
        onUpdate={update}
        onRemove={remove}
      />
      <Bucket
        op="NOT"
        title="排除"
        hint="添加后，命中这些条件的结果会被剔除"
        rows={rows.filter(r => r.op === 'NOT')}
        suggestions={suggestions}
        onAdd={() => addRow('NOT')}
        onUpdate={update}
        onRemove={remove}
      />

      <div className="hb-lighthouse-filterHint">
        三个桶都可添加「搜索词」：AND 内多词用空格分隔 = 全部命中；OR = 满足其一即可；NOT = 命中即剔除。
        引号 <code>"…"</code> 包裹的短语不拆分。筛选与上方搜索框的关键词是「同时满足」的关系。
      </div>

      <div className="hb-lighthouse-rangeRows">
        <div className="hb-lighthouse-rangeRow">
          <span className="hb-lighthouse-rangeLabel">创建时间</span>
          <input
            className="hb-lighthouse-date"
            type="date"
            value={ranges.createdStart}
            onChange={e => setRanges({ ...ranges, createdStart: e.target.value })}
          />
          <span className="hb-lighthouse-rangeSep">~</span>
          <input
            className="hb-lighthouse-date"
            type="date"
            value={ranges.createdEnd}
            onChange={e => setRanges({ ...ranges, createdEnd: e.target.value })}
          />
        </div>
        <div className="hb-lighthouse-rangeRow">
          <span className="hb-lighthouse-rangeLabel">编辑时间</span>
          <select
            className="hb-lighthouse-condVal"
            value={ranges.editedWithin}
            onChange={e => setRanges({ ...ranges, editedWithin: parseInt(e.target.value, 10) || 0 })}
          >
            <option value={0}>不限</option>
            <option value={7}>近 7 天</option>
            <option value={30}>近 30 天</option>
            <option value={90}>近 90 天</option>
            <option value={180}>近 180 天</option>
            <option value={365}>近 1 年</option>
          </select>
        </div>
        <div className="hb-lighthouse-rangeRow">
          <span className="hb-lighthouse-rangeLabel">字数范围</span>
          <input
            className="hb-lighthouse-num"
            type="number"
            placeholder="最少"
            value={ranges.wcMin}
            onChange={e => setRanges({ ...ranges, wcMin: e.target.value })}
          />
          <span className="hb-lighthouse-rangeSep">~</span>
          <input
            className="hb-lighthouse-num"
            type="number"
            placeholder="最多"
            value={ranges.wcMax}
            onChange={e => setRanges({ ...ranges, wcMax: e.target.value })}
          />
        </div>
      </div>

      <div className="hb-lighthouse-preview">
        <span className="hb-lighthouse-previewLabel">搜索预览</span>
        <code className="hb-lighthouse-previewText">{preview}</code>
        <button className="hb-lighthouse-copyBtn" onClick={copyPreview} title="复制搜索表达式">
          复制
        </button>
      </div>
      {activeCount > 0 && (
        <button
          className="hb-lighthouse-clearAll"
          onClick={() => {
            setRows([])
            setRanges({ ...EMPTY_RANGES })
          }}
        >
          清空全部条件（{activeCount}）
        </button>
      )}
    </div>
  )
}

/** 条件的中文说明（用于「说明搜索含义」面板）。 */
function describeRow(row: FilterDraft): { label: string; text: string } {
  switch (row.type) {
    case 'theme':
      return { label: '匹配主题', text: row.value }
    case 'tag':
      return { label: '匹配标签', text: row.value }
    case 'rating':
      return { label: '匹配评分', text: `${row.value} 星` }
    case 'text':
      return { label: '匹配文本', text: row.value }
    case 'star':
      return { label: '匹配状态', text: '已星标' }
    case 'favorite':
      return { label: '匹配状态', text: '已收藏' }
    case 'planToCite':
      return { label: '匹配状态', text: '计划引用' }
    case 'lighthouse':
      return { label: '匹配状态', text: '已标记留存' }
    case 'file':
      return { label: '匹配文件', text: row.value }
    case 'folder':
      return { label: '匹配文件夹', text: row.value }
    case 'createdWithin':
      return {
        label: '匹配创建时间',
        text: row.withinDays ? `近 ${row.withinDays} 天` : `${row.value || '不限'} ~ ${row.value2 || '不限'}`,
      }
    case 'editedWithin':
      return { label: '匹配编辑时间', text: row.withinDays ? `近 ${row.withinDays} 天` : '不限' }
    case 'wordCount':
      return { label: '匹配字数', text: `${row.value || 0} ~ ${row.value2 || '∞'}` }
    default:
      return { label: '匹配条件', text: row.value || row.type }
  }
}

/**
 * 「说明搜索含义」面板：对齐 Obsidian 搜索的解释区块。
 * 逐条列出当前生效的查询词/条件/范围，并显示各自的独立命中数，
 * 每条可一键移除或转为排除。
 */
function ExplainPanel({
  tokens,
  filters,
  ranges,
  allBlocks,
  resultsCount,
  onRemoveToken,
  onExcludeToken,
  onRemoveRow,
  onExcludeRow,
  onClearRange,
}: {
  tokens: string[]
  filters: FilterDraft[]
  ranges: RangeState
  allBlocks: HighlightBlock[]
  resultsCount: number
  onRemoveToken: (t: string) => void
  onExcludeToken: (t: string) => void
  onRemoveRow: (id: string) => void
  onExcludeRow: (id: string) => void
  onClearRange: (key: keyof RangeState) => void
}) {
  const [open, setOpen] = useState(false)
  const safeBlocks = allBlocks || []

  const countToken = (t: string) =>
    safeBlocks.filter(b => {
      const hay = [
        typeof b.content === 'string' ? b.content : '',
        typeof b.title === 'string' ? b.title : '',
        typeof b.theme === 'string' ? b.theme : '',
        Array.isArray(b.tags) ? b.tags.join(' ') : '',
        typeof b.fileName === 'string' ? b.fileName : '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(t)
    }).length

  const countRow = (row: FilterDraft) => safeBlocks.filter(b => matchFilterRow(b, row)).length

  const andRows = filters.filter(r => r.op === 'AND' && isFilterRowActive(r))
  const orRows = filters.filter(r => r.op === 'OR' && isFilterRowActive(r))
  const notRows = filters.filter(r => r.op === 'NOT' && isFilterRowActive(r))
  const rangeRows = [
    ranges.createdStart || ranges.createdEnd
      ? { key: 'createdStart' as keyof RangeState, label: '匹配创建时间', text: `${ranges.createdStart || '不限'} ~ ${ranges.createdEnd || '不限'}`, count: countRow({ id: 'x', op: 'AND', type: 'createdWithin', value: ranges.createdStart, value2: ranges.createdEnd }) }
      : null,
    ranges.editedWithin > 0
      ? { key: 'editedWithin' as keyof RangeState, label: '匹配编辑时间', text: `近 ${ranges.editedWithin} 天`, count: countRow({ id: 'x', op: 'AND', type: 'editedWithin', value: '', withinDays: ranges.editedWithin }) }
      : null,
    ranges.wcMin || ranges.wcMax
      ? { key: 'wcMin' as keyof RangeState, label: '匹配字数', text: `${ranges.wcMin || 0} ~ ${ranges.wcMax || '∞'}`, count: countRow({ id: 'x', op: 'AND', type: 'wordCount', value: ranges.wcMin, value2: ranges.wcMax }) }
      : null,
  ].filter(Boolean) as Array<{ key: keyof RangeState; label: string; text: string; count: number }>

  const total = tokens.length + andRows.length + orRows.length + notRows.length + rangeRows.length
  if (total === 0) return null

  return (
    <div className="hb-lighthouse-explain">
      <div className="hb-lighthouse-explainHead" onClick={() => setOpen(o => !o)}>
        <span className="hb-lighthouse-explainToggle">{open ? '▾' : '▸'}</span>
        <span>说明搜索含义</span>
        <span className="hb-lighthouse-explainCount">{resultsCount} 项结果</span>
      </div>
      {open && (
        <div className="hb-lighthouse-explainBody">
          {tokens.length > 0 && (
            <div className="hb-lighthouse-explainGroup">
              <div className="hb-lighthouse-explainGroupTitle">匹配所有</div>
              {tokens.map((t, i) => (
                <div className="hb-lighthouse-explainItem" key={'t' + i}>
                  <span className="hb-lighthouse-explainLabel">匹配文本</span>
                  <code className="hb-lighthouse-explainText">"{t}"</code>
                  <span className="hb-lighthouse-explainNum">{countToken(t)}</span>
                  <button
                    className="hb-lighthouse-explainBtn"
                    title="排除该词"
                    onClick={() => onExcludeToken(t)}
                  >
                    −
                  </button>
                  <button
                    className="hb-lighthouse-explainBtn"
                    title="移除该词"
                    onClick={() => onRemoveToken(t)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {andRows.length > 0 && (
            <div className="hb-lighthouse-explainGroup">
              <div className="hb-lighthouse-explainGroupTitle">必须包含</div>
              {andRows.map(r => {
                const d = describeRow(r)
                return (
                  <div className="hb-lighthouse-explainItem" key={r.id}>
                    <span className="hb-lighthouse-explainLabel">{d.label}</span>
                    <code className="hb-lighthouse-explainText">{d.text}</code>
                    <span className="hb-lighthouse-explainNum">{countRow(r)}</span>
                    <button
                      className="hb-lighthouse-explainBtn"
                      title="改为排除"
                      onClick={() => onExcludeRow(r.id)}
                    >
                      −
                    </button>
                    <button
                      className="hb-lighthouse-explainBtn"
                      title="移除条件"
                      onClick={() => onRemoveRow(r.id)}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {orRows.length > 0 && (
            <div className="hb-lighthouse-explainGroup">
              <div className="hb-lighthouse-explainGroupTitle">匹配任一</div>
              {orRows.map(r => {
                const d = describeRow(r)
                return (
                  <div className="hb-lighthouse-explainItem" key={r.id}>
                    <span className="hb-lighthouse-explainLabel">{d.label}</span>
                    <code className="hb-lighthouse-explainText">{d.text}</code>
                    <span className="hb-lighthouse-explainNum">{countRow(r)}</span>
                    <button
                      className="hb-lighthouse-explainBtn"
                      title="移除条件"
                      onClick={() => onRemoveRow(r.id)}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {notRows.length > 0 && (
            <div className="hb-lighthouse-explainGroup">
              <div className="hb-lighthouse-explainGroupTitle">不包括</div>
              {notRows.map(r => {
                const d = describeRow(r)
                return (
                  <div className="hb-lighthouse-explainItem" key={r.id}>
                    <span className="hb-lighthouse-explainLabel">{d.label}</span>
                    <code className="hb-lighthouse-explainText">{d.text}</code>
                    <span className="hb-lighthouse-explainNum">{countRow(r)}</span>
                    <button
                      className="hb-lighthouse-explainBtn"
                      title="移除条件"
                      onClick={() => onRemoveRow(r.id)}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {rangeRows.length > 0 && (
            <div className="hb-lighthouse-explainGroup">
              <div className="hb-lighthouse-explainGroupTitle">范围</div>
              {rangeRows.map(r => (
                <div className="hb-lighthouse-explainItem" key={r.key}>
                  <span className="hb-lighthouse-explainLabel">{r.label}</span>
                  <code className="hb-lighthouse-explainText">{r.text}</code>
                  <span className="hb-lighthouse-explainNum">{r.count}</span>
                  <button
                    className="hb-lighthouse-explainBtn"
                    title="清除该范围"
                    onClick={() => onClearRange(r.key)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function LighthouseModal({ app, plugin, blocks, onClose, embedded }: Props) {
  const [tab, setTab] = useState<'search' | 'keep' | 'quest'>('search')
  const [query, setQuery] = useState('')
  const [smart, setSmart] = useState(false)
  const [history, setHistory] = useState<string[]>(getLighthouseHistory())
  const [historyOpen, setHistoryOpen] = useState(false)
  const [keeps, setKeeps] = useState(() => getLighthouseKeeps())
  const [filterOpen, setFilterOpen] = useState(false)
  const [filters, setFilters] = useState<FilterDraft[]>([])
  const [ranges, setRanges] = useState<RangeState>({ ...EMPTY_RANGES })
  /** 采纳计数（隐式反馈）：用户点「👍 有用」后该块后续排序会上浮。 */
  const [adoptionMap, setAdoptionMap] = useState<Record<string, number>>(() => getAdoptionMap())
  const [quests, setQuests] = useState<ReturnType<typeof listQuests>>([])
  const [activeQuestId, setActiveQuestId] = useState<string | null>(null)
  const [newQuest, setNewQuest] = useState('')
  // 阶段 2.3：保存的搜索（智能文件夹）
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() => getSavedSearches(plugin))
  /** HB-24：语法速查折叠、结果分组维度、手动收起的组名 */
  const [syntaxOpen, setSyntaxOpen] = useState(false)
  const [groupBy, setGroupBy] = useState<'none' | 'theme' | 'file'>('none')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const searchRef = useRef<HTMLTextAreaElement>(null)
  const filterOpenRef = useRef(false)
  filterOpenRef.current = filterOpen

  const suggestions = useSuggestions(blocks)
  const keptIds = useMemo(() => new Set((keeps || []).map(k => k.blockId)), [keeps])

  // ===== 阶段 2.3：保存的搜索（智能文件夹）=====
  const saveCurrentSearch = () => {
    const name = (prompt('给这个筛选组合起个名字：') || '').trim()
    if (!name) return
    void saveSavedSearch(plugin, {
      name,
      query,
      filters: filters as unknown as SavedSearch['filters'],
      ranges: { ...ranges },
    }).then(list => {
      setSavedSearches(list)
      new Notice(`已保存搜索「${name}」`)
    })
  }

  const loadSavedSearch = (s: SavedSearch) => {
    setQuery(s.query || '')
    setFilters((s.filters || []) as unknown as FilterDraft[])
    setRanges({ ...EMPTY_RANGES, ...(s.ranges || {}) })
    new Notice(`已载入「${s.name}」`)
  }

  const togglePin = (s: SavedSearch) => {
    void toggleSavedSearchPin(plugin, s.id).then(setSavedSearches)
  }

  const renameSaved = (s: SavedSearch) => {
    const name = (prompt('重命名：', s.name) || '').trim()
    if (!name) return
    void renameSavedSearch(plugin, s.id, name).then(setSavedSearches)
  }

  const removeSaved = (s: SavedSearch) => {
    if (!confirm(`删除保存的搜索「${s.name}」？`)) return
    void deleteSavedSearch(plugin, s.id).then(setSavedSearches)
  }

  /**
   * 防抖后的查询词（HB-23，2026-11-12）。
   * 原先 textarea 每次 onChange 直接改 query，而 results 的 useMemo 依赖 query ——
   * 等于每敲一个字符就跑一次全库 searchLighthouse（还要全量 normalizeBlock 克隆）。
   * 现在输入照旧即时回显，真正检索走 180ms 防抖值；回车（runSearch）仍立即生效。
   */
  const [queryDebounced, setQueryDebounced] = useState('')
  useEffect(() => {
    if (query === queryDebounced) return
    const t = setTimeout(() => setQueryDebounced(query), 180)
    return () => clearTimeout(t)
  }, [query, queryDebounced])

  /** 查询词拆分（HB-24）：正向词用于高亮与「说明搜索含义」，排除词只负责剔除结果。 */
  const queryParts = useMemo(() => splitQuery(queryDebounced), [queryDebounced])
  const tokens = useMemo(() => queryParts.positive, [queryParts])

  /**
   * 索引复用（HB-23）：原来每次打开灯塔都重新 buildIndex 全库。
   * 用模块级缓存按 blocks 引用命中 —— 插件刷新会换新数组引用，此时才重建。
   */
  const index = useMemo(() => {
    const arr = blocks || []
    if (lighthouseIndexCache && lighthouseIndexCache.blocks === arr) return lighthouseIndexCache.idx
    const idx = new SearchIndex()
    try {
      idx.buildIndex(arr)
    } catch (e) {
      /* ignore */
      swallow('components/LighthouseModal:silent', e)
    }
    lighthouseIndexCache = { blocks: arr, idx }
    return idx
  }, [blocks])

  /** 只保留"已填完整"的条件行，避免刚点「＋」还没选值就把全部结果显示出来。 */
  const activeConditions = useMemo(
    () => (filters as FilterRow[]).filter(isFilterRowActive),
    [filters]
  )

  /** 三个范围行转成 AND 条件，与桶内条件合并后统一生效。 */
  const effectiveFilters = useMemo(() => {
    const list: FilterRow[] = [...activeConditions]
    if (ranges.createdStart || ranges.createdEnd) {
      list.push({ id: 'r-created', op: 'AND', type: 'createdWithin', value: ranges.createdStart, value2: ranges.createdEnd })
    }
    if (ranges.editedWithin > 0) {
      list.push({ id: 'r-edited', op: 'AND', type: 'editedWithin', value: '', withinDays: ranges.editedWithin })
    }
    if (ranges.wcMin || ranges.wcMax) {
      list.push({ id: 'r-wordcount', op: 'AND', type: 'wordCount', value: ranges.wcMin, value2: ranges.wcMax })
    }
    return list
  }, [activeConditions, ranges])

  const rankedHits = useMemo<LighthouseHit[]>(() => {
    return searchLighthouseRanked(blocks, index, queryDebounced, { smart, filters: effectiveFilters })
  }, [queryDebounced, smart, effectiveFilters, blocks, index, adoptionMap])
  /** 结果块数组（下游分组/分批仍是 block 列表）。 */
  const results = useMemo(() => rankedHits.map(h => h.block), [rankedHits])
  /** 块 id → 相关度/召回原因（展示「匹配度」与"为何命中"用）。 */
  const hitMeta = useMemo(() => {
    const m = new Map<string, LighthouseHit>()
    for (const h of rankedHits) if (h.block.id) m.set(h.block.id, h)
    return m
  }, [rankedHits])

  /** 结果分批渲染（HB-23）：200 条一次性全量挂 DOM，滚动时才卡 */
  const [shownCount, setShownCount] = useState(120)
  useEffect(() => {
    setShownCount(120)
  }, [queryDebounced, smart, effectiveFilters])

  useEffect(() => {
    setKeeps(getLighthouseKeeps())
    setQuests(listQuests())
  }, [])

  const runSearch = () => {
    const q = query.trim()
    if (!q) {
      setHistory(getLighthouseHistory())
      return
    }
    saveLighthouseHistory(q)
    setHistory(getLighthouseHistory())
  }

  const jumpTo = (blockId?: string) => {
    if (!blockId || !plugin) return
    const focus = () => {
      if (plugin.sidebarView && plugin.sidebarView.isViewReady && plugin.sidebarView.isViewReady()) {
        plugin.sidebarView.focusBlock(blockId)
        return true
      }
      return false
    }
    if (!focus()) {
      plugin.openSidebar?.()
      let waited = 0
      const t = setInterval(() => {
        if (focus() || waited >= 1200) clearInterval(t)
        waited += 60
      }, 60)
    }
    // 侧边栏内嵌模式：跳到块后面板保持打开，方便继续检索下一个结果
    if (!embedded) onClose()
  }

  const toggleKeep = (blockId: string) => {
    if (keptIds.has(blockId)) {
      setKeeps(removeLighthouseKeep(blockId))
    } else {
      setKeeps(saveLighthouseKeep(blockId))
    }
  }

  /** 隐式反馈：标记「这条结果有用」→ 该块后续搜索排序上浮。 */
  const doAdopt = (blockId: string) => {
    if (!blockId) return
    bumpAdoption(blockId)
    setAdoptionMap(getAdoptionMap())
    new Notice('已标记为有用，该高亮块后续搜索会排得更靠前')
  }

  /** 「说明搜索含义」里的操作：移除某个条件行。 */
  const removeCondition = (id: string) => {
    setFilters(prev => prev.filter(r => r.id !== id))
  }
  /** 「说明搜索含义」里的操作：移除某个查询词（HB-24：保留排除词与短语引号，别把其余条件炸掉）。 */
  const removeToken = (t: string) => {
    const parts = splitQuery(query)
    const quote = (x: string) => (x.includes(' ') ? `"${x}"` : x)
    const kept = parts.positive.filter(x => x !== t).map(quote)
    const negatives = parts.negative.map(n => '-' + n)
    setQuery([...kept, ...negatives].join(' '))
  }
  /** 「说明搜索含义」里的操作：把某个查询词转为排除条件。 */
  const excludeToken = (t: string) => {
    setFilters(prev => [
      ...prev,
      { id: 'f' + Math.random().toString(36).slice(2, 7), op: 'NOT', type: 'text', value: t, withinDays: 0 },
    ])
  }
  /** 「说明搜索含义」里的操作：把某个条件改为排除。 */
  const excludeRow = (id: string) => {
    setFilters(prev => prev.map(r => (r.id === id ? { ...r, op: 'NOT' as FilterOp } : r)))
  }
  /** 「说明搜索含义」里的操作：清除某个范围条件。 */
  const clearRange = (key: keyof RangeState) => {
    setRanges(prev => {
      const next = { ...prev }
      if (key === 'createdStart' || key === 'createdEnd') {
        next.createdStart = ''
        next.createdEnd = ''
      } else if (key === 'editedWithin') {
        next.editedWithin = 0
      } else {
        next.wcMin = ''
        next.wcMax = ''
      }
      return next
    })
  }

  const doAddQuest = () => {
    const q = newQuest.trim()
    if (!q) return
    setQuests(addQuest(q))
    setNewQuest('')
  }
  const doSelectQuest = (id: string) => {
    setActiveQuestId(id)
    setTab('quest')
    setTimeout(() => searchRef.current?.focus(), 0)
  }
  const doLink = (blockId: string) => {
    if (!activeQuestId) return
    setQuests(linkQuestBlock(activeQuestId, blockId))
    bumpAdoption(blockId)
  }
  const doUnlink = (blockId: string) => {
    if (!activeQuestId) return
    setQuests(unlinkQuestBlock(activeQuestId, blockId))
  }
  const activeQuest = quests.find(q => q.id === activeQuestId) || null
  const activeLinked = activeQuest ? new Set(activeQuest.linkedBlockIds || []) : new Set<string>()

  /** 折叠某个分组（HB-24），键带维度前缀，避免切维度后串状态。 */
  const toggleGroup = (gid: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev)
      if (next.has(gid)) next.delete(gid)
      else next.add(gid)
      return next
    })
  }

  /** 空结果不再只给一句「没有匹配」（HB-24）：说清原因 + 给能点的放宽动作。 */
  const renderEmptyHelp = () => {
    const parts = splitQuery(query)
    const hasNeg = parts.negative.length > 0
    const hasFilters = effectiveFilters.length > 0
    const canTrim = parts.positive.length > 1
    return (
      <div className="hb-lighthouse-emptyHelp">
        <div>没有匹配的结果。常见原因：多个关键词默认要求全部命中，或高级筛选叠加太紧。</div>
        <div className="hb-lighthouse-emptyActions">
          {!smart && parts.positive.length > 0 && (
            <button className="hb-lighthouse-emptyBtn" onClick={() => setSmart(true)}>试试智能搜索（近义召回）</button>
          )}
          {hasNeg && (
            <button className="hb-lighthouse-emptyBtn" onClick={() => setQuery(parts.cleanQuery)}>去掉排除词</button>
          )}
          {canTrim && (
            <button
              className="hb-lighthouse-emptyBtn"
              onClick={() => {
                const first = parts.positive[0] || ''
                setQuery(first.includes(' ') ? `"${first}"` : first)
              }}
            >只留第一个词</button>
          )}
          {hasFilters && (
            <button className="hb-lighthouse-emptyBtn" onClick={() => { setFilters([]); setRanges({ ...EMPTY_RANGES }) }}>清空筛选条件</button>
          )}
          {smart && (
            <button className="hb-lighthouse-emptyBtn" onClick={() => setSmart(false)}>关掉智能搜索</button>
          )}
        </div>
        {!hasNeg && !hasFilters && !canTrim && (
          <div className="hb-lighthouse-emptyHint">可以换个更短的词，或点右上角「⚲ 筛选」按主题 / 标签找。</div>
        )}
      </div>
    )
  }

  const renderResults = (opts?: { linkMode?: boolean }) => {
    const linkMode = opts?.linkMode
    if (queryDebounced.trim() === '' && effectiveFilters.length === 0) {
      return <div className="hb-lighthouse-empty">输入关键词或添加筛选条件开始检索。</div>
    }
    if (results.length === 0) return renderEmptyHelp()

    const visible = results.length > shownCount ? results.slice(0, shownCount) : results
    const makeCard = (b: HighlightBlock, i: number) => (
      <ResultCard
        key={b.id || i}
        block={b}
        tokens={tokens}
        isKept={keptIds.has(b.id)}
        adoptedCount={adoptionMap[b.id] || 0}
        match={hitMeta.get(b.id)?.match}
        reasons={hitMeta.get(b.id)?.recallReason}
        onJump={() => jumpTo(b.id)}
        onToggleKeep={() => toggleKeep(b.id)}
        onAdopt={() => doAdopt(b.id)}
        onLink={linkMode && activeQuest ? (activeLinked.has(b.id) ? () => doUnlink(b.id) : () => doLink(b.id)) : undefined}
        linkLabel={linkMode && activeQuest ? (activeLinked.has(b.id) ? '✓ 已关联·取消' : '🔗 关联到当前问题') : undefined}
      />
    )

    /** 只对当前已显示的这批结果建组：全量建组会把分批加载的意义抵消掉。 */
    const renderVisible = () => {
      if (groupBy === 'none' || linkMode) return visible.map(makeCard)
      const groups = new Map<string, HighlightBlock[]>()
      visible.forEach(b => {
        const key = groupBy === 'theme'
          ? (typeof b.theme === 'string' && b.theme.trim() ? b.theme.trim() : '未设主题')
          : (b.fileName || b.filePath || '未知文件')
        const list = groups.get(key) || []
        list.push(b)
        groups.set(key, list)
      })
      return Array.from(groups.entries()).map(([name, list]) => {
        const gid = groupBy + '::' + name
        const collapsed = collapsedGroups.has(gid)
        return (
          <div key={gid} className="hb-lighthouse-group">
            <button
              className="hb-lighthouse-groupHead"
              onClick={() => toggleGroup(gid)}
              title="点击折叠 / 展开该组（数字为当前已显示的结果数）"
            >
              <span className="hb-lighthouse-groupName">{groupBy === 'theme' ? '🏷 ' : '📄 '}{name}</span>
              <span className="hb-lighthouse-groupCount">{list.length} 块</span>
              <span>{collapsed ? '▸' : '▾'}</span>
            </button>
            {!collapsed && <div className="hb-lighthouse-groupBody">{list.map(makeCard)}</div>}
          </div>
        )
      })
    }

    return (
      <>
        {renderVisible()}
        {results.length > visible.length && (
          <button
            className="hb-lighthouse-more"
            onClick={() => setShownCount(n => n + 120)}
          >
            还有 {results.length - visible.length} 条 · 显示更多 ▾
          </button>
        )}
      </>
    )
  }

  /** 顶部搜索信息条：结果数 + 命中词数（无关键词则只报筛选结果数）。 */
  const renderSearchInfo = () => {
    // 必须与 results 同读防抖值，否则防抖的 180ms 里数字会和列表对不上账。
    if (queryDebounced.trim() === '' && effectiveFilters.length === 0) return null
    return (
      <div className="hb-lighthouse-info">
        {tokens.length > 0 ? (
          <span>
            共 <b>{results.length}</b> 个高亮块 · 命中词 <b>{tokens.length}</b> 个
            {smart && <span className="hb-lighthouse-infoTag">智能搜索</span>}
          </span>
        ) : (
          <span>
            筛选后共 <b>{results.length}</b> 个高亮块
          </span>
        )}
        {queryParts.negative.length > 0 && (
          <span className="hb-lighthouse-infoTag">已排除 {queryParts.negative.length} 词</span>
        )}
        {tab === 'search' && results.length > 0 && (
          <select
            className="hb-lighthouse-groupBy"
            value={groupBy}
            onChange={e => setGroupBy(e.target.value as 'none' | 'theme' | 'file')}
            title="按主题或文件把结果分组，可逐组折叠"
          >
            <option value="none">不分组</option>
            <option value="theme">按主题分组</option>
            <option value="file">按文件分组</option>
          </select>
        )}
      </div>
    )
  }

  return (
    <div className={`hb-lighthouse${embedded ? ' hb-lighthouse--sidebar' : ''}`}>
      <div className="hb-lighthouse-tabs">
        <button className={tab === 'search' ? 'hb-lighthouse-tab active' : 'hb-lighthouse-tab'} onClick={() => setTab('search')}>
          🔍 搜索
        </button>
        <button className={tab === 'keep' ? 'hb-lighthouse-tab active' : 'hb-lighthouse-tab'} onClick={() => setTab('keep')}>
          📚 我的留存（{keeps.length}）
        </button>
        <button className={tab === 'quest' ? 'hb-lighthouse-tab active' : 'hb-lighthouse-tab'} onClick={() => setTab('quest')}>
          ❓ 待解问题（{quests.filter(q => !isQuestResolved(q)).length}）
        </button>
        {tab === 'search' && (
          <button
            className={'hb-lighthouse-funnel hb-lighthouse-funnel--tab' + (effectiveFilters.length ? ' has' : '')}
            onClick={() => setFilterOpen(o => !o)}
            title="高级筛选"
          >
            ⚲ 筛选{effectiveFilters.length ? ' ' + effectiveFilters.length : ''}
          </button>
        )}
      </div>

      {/* ============ 搜索 ============ */}
      {tab === 'search' && (
        <div className="hb-lighthouse-panel">
          <div className="hb-lighthouse-searchTop">
            <textarea
              ref={searchRef}
              className="hb-lighthouse-textarea"
              placeholder="输入关键词 / 空格或逗号分隔=同时命中 / 短语用英文双引号包住 / -词 = 排除"
              value={query}
              onChange={e => {
                setQuery(e.target.value)
                const el = e.target
                requestAnimationFrame(() => autoResizeTextarea(el))
              }}
              onKeyDown={e => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') runSearch()
              }}
              rows={1}
            />
          </div>
          <div className="hb-lighthouse-searchBar">
            <button className="hb-lighthouse-searchBtn" onClick={runSearch}>
              搜索
            </button>
            <label className="hb-lighthouse-smart">
              <input
                type="checkbox"
                checked={smart}
                onChange={e => setSmart(e.target.checked)}
              />
              智能搜索（近义召回）
            </label>
            <button
              className={'hb-lighthouse-syntaxBtn' + (syntaxOpen ? ' active' : '')}
              onClick={() => setSyntaxOpen(o => !o)}
              title="展开搜索语法速查"
            >{syntaxOpen ? '收起语法' : '? 语法'}</button>
          </div>
          {syntaxOpen && (
            <div className="hb-lighthouse-filterHint hb-lighthouse-syntax">
              <div>空格 / 逗号分隔 = 同时命中（AND）；<code>-词</code> = 排除含该词的块</div>
              <div>用英文双引号包住短语可整体匹配，例如 <code>"知识管理"</code></div>
              <div>智能搜索 = 近义召回，结果按相关度与时间重排；关闭则只做字面匹配</div>
              <div><code>Ctrl / ⌘ + Enter</code> 把当前查询记入「最近搜索」</div>
            </div>
          )}

          {/* 阶段 2.3：保存的搜索 —— 一键保存 / 复用 / 置顶 / 重命名 / 删除 */}
          <div className="hb-lighthouse-saved">
            <button className="hb-lighthouse-saveBtn" onClick={saveCurrentSearch} title="把当前关键词 + 筛选条件存为命名搜索">
              💾 保存当前搜索
            </button>
            {savedSearches.map(s => (
              <span key={s.id} className={'hb-lighthouse-savedChip' + (s.pinned ? ' pinned' : '')}>
                <span className="hb-lighthouse-savedName" onClick={() => loadSavedSearch(s)} title="点击复用该筛选组合">
                  {s.pinned ? '📌 ' : ''}{s.name}
                </span>
                <button onClick={() => togglePin(s)} title={s.pinned ? '取消置顶' : '置顶'}>⭐</button>
                <button onClick={() => renameSaved(s)} title="重命名">✏️</button>
                <button onClick={() => removeSaved(s)} title="删除">🗑</button>
              </span>
            ))}
          </div>

          {filterOpen && (
            <FilterPanel
              rows={filters}
              setRows={setFilters}
              ranges={ranges}
              setRanges={setRanges}
              suggestions={suggestions}
              tokens={tokens}
            />
          )}

          <ExplainPanel
            tokens={tokens}
            filters={filters}
            ranges={ranges}
            allBlocks={blocks}
            resultsCount={results.length}
            onRemoveToken={removeToken}
            onExcludeToken={excludeToken}
            onRemoveRow={removeCondition}
            onExcludeRow={excludeRow}
            onClearRange={clearRange}
          />

          {renderSearchInfo()}

          <div className="hb-lighthouse-history">
            <div className="hb-lighthouse-historyHead" onClick={() => setHistoryOpen(o => !o)}>
              <span>最近搜索 {history.length > 0 ? `（${history.length}）` : ''}</span>
              <span className="hb-lighthouse-historyToggle">{historyOpen ? '▾' : '▸'}</span>
              {historyOpen && history.length > 0 && (
                <button
                  className="hb-lighthouse-clear"
                  onClick={e => {
                    e.stopPropagation()
                    setHistory(clearLighthouseHistory())
                  }}
                >
                  🗑️ 清空
                </button>
              )}
            </div>
          </div>

          <div className="hb-lighthouse-results">{renderResults()}</div>
        </div>
      )}

      {/* ============ 我的留存 ============ */}
      {tab === 'keep' && (
        <div className="hb-lighthouse-panel">
          <input
            className="hb-lighthouse-filter"
            placeholder="过滤已标记的留存块…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <div className="hb-lighthouse-results">
            {keeps.length === 0 ? (
              <div className="hb-lighthouse-empty">
                还没有留存标记。在搜索结果卡片上「🏠 点亮灯塔」即可留存。
              </div>
            ) : (
              (blocks || [])
                .filter(b => keptIds.has(b.id))
                .filter(b => {
                  const t = query.trim().toLowerCase()
                  if (!t) return true
                  const hay = [
                    typeof b.content === 'string' ? b.content : '',
                    typeof b.theme === 'string' ? b.theme : '',
                    Array.isArray(b.tags) ? b.tags.join(' ') : '',
                  ]
                    .join(' ')
                    .toLowerCase()
                  return hay.includes(t)
                })
                .map((b, i) => (
                  <ResultCard
                    key={b.id || i}
                    block={b}
                    tokens={tokens}
                    isKept={true}
                    adoptedCount={adoptionMap[b.id] || 0}
                    onJump={() => jumpTo(b.id)}
                    onToggleKeep={() => toggleKeep(b.id)}
                    onAdopt={() => doAdopt(b.id)}
                  />
                ))
            )}
          </div>
        </div>
      )}

      {/* ============ 待解问题 ============ */}
      {tab === 'quest' && (
        <div className="hb-lighthouse-panel">
          <div className="hb-lighthouse-questAdd">
            <input
              className="hb-lighthouse-filter"
              placeholder="新增待解决问题（如：之前记过关于…的内容？）"
              value={newQuest}
              onChange={e => setNewQuest(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') doAddQuest()
              }}
            />
            <button className="hb-lighthouse-searchBtn" onClick={doAddQuest}>
              添加问题
            </button>
          </div>

          <div className="hb-lighthouse-questList">
            {quests.length === 0 ? (
              <div className="hb-lighthouse-empty">
                还没有待解决问题。带着明确目标去寻找并绑定对应高亮块。
              </div>
            ) : (
              quests.map(q => {
                const linked = (q.linkedBlockIds || [])
                  .map(id => blocks.find(b => b.id === id))
                  .filter(Boolean) as HighlightBlock[]
                return (
                  <div
                    key={q.id}
                    className={
                      'hb-lighthouse-quest' +
                      (activeQuestId === q.id ? ' active' : '') +
                      (isQuestResolved(q) ? ' done' : '')
                    }
                    onClick={() => doSelectQuest(q.id)}
                  >
                    <div className="hb-lighthouse-questQuestion">
                      {isQuestResolved(q) ? '✅' : '🧭'} {q.question}
                      <span className="hb-lighthouse-questCount">
                        {isQuestResolved(q) ? `已关联 ${q.linkedBlockIds.length}` : '待寻'}
                      </span>
                    </div>
                    {activeQuestId === q.id && (
                      <div className="hb-lighthouse-questDetail">
                        <textarea
                          className="hb-lighthouse-note"
                          placeholder="备注（为什么找 / 找到后的感想）"
                          defaultValue={q.note || ''}
                          onBlur={e => updateQuestNote(q.id, e.target.value)}
                        />
                        {linked.length > 0 && (
                          <div className="hb-lighthouse-linked">
                            <div className="hb-lighthouse-linkedHead">已关联高亮块：</div>
                            {linked.map(b => (
                              <div key={b.id} className="hb-lighthouse-linkedItem">
                                <span className="hb-lighthouse-linkedText">
                                  {typeof b.content === 'string' ? b.content.slice(0, 60) : ''}
                                </span>
                                <button onClick={() => jumpTo(b.id)}>↗ 跳转</button>
                                <button onClick={() => doUnlink(b.id)}>✕ 取消关联</button>
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          className="hb-lighthouse-del"
                          onClick={e => {
                            e.stopPropagation()
                            removeQuest(q.id)
                            setActiveQuestId(null)
                          }}
                        >
                          删除问题
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>

          <div className="hb-lighthouse-searchArea">
            <textarea
              className="hb-lighthouse-textarea"
              placeholder={
                activeQuest ? `为「${activeQuest.question}」搜索答案…` : '选中一个问题后，在此搜索所有高亮块'
              }
              value={query}
              onChange={e => {
                setQuery(e.target.value)
                const el = e.target
                requestAnimationFrame(() => autoResizeTextarea(el))
              }}
              rows={1}
            />
            <div className="hb-lighthouse-searchBar">
              <button className="hb-lighthouse-searchBtn" onClick={runSearch}>
                搜索
              </button>
              <label className="hb-lighthouse-smart">
                <input
                  type="checkbox"
                  checked={smart}
                  onChange={e => setSmart(e.target.checked)}
                />
                智能搜索
              </label>
              <button
                className={'hb-lighthouse-funnel' + (effectiveFilters.length ? ' has' : '')}
                onClick={() => setFilterOpen(o => !o)}
                title="高级筛选"
              >
                ⚲ 筛选{effectiveFilters.length ? ' ' + effectiveFilters.length : ''}
              </button>
            </div>
            {filterOpen && (
              <FilterPanel
                rows={filters}
                setRows={setFilters}
                ranges={ranges}
                setRanges={setRanges}
                suggestions={suggestions}
                tokens={tokens}
              />
            )}
            <ExplainPanel
              tokens={tokens}
              filters={filters}
              ranges={ranges}
              allBlocks={blocks}
              resultsCount={results.length}
              onRemoveToken={removeToken}
              onExcludeToken={excludeToken}
              onRemoveRow={removeCondition}
              onExcludeRow={excludeRow}
              onClearRange={clearRange}
            />
            {renderSearchInfo()}
            <div className="hb-lighthouse-results">{renderResults({ linkMode: true })}</div>
          </div>
        </div>
      )}
    </div>
  )
}
