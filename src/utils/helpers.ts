import { App, TFile } from 'obsidian';
import { HighlightBlock, SortBy, BlockReference } from '../types'
import { safeTags } from '../core/schemaGuards'
import { countTextWords } from './wordCountCore'

// 预编译的正则表达式（向后兼容）
const RE_HIGHLIGHT_THEME = /\[!highlight(?:-([^\]]+))?\]/;
// 块 ID 主体字符集（单一真相源）：与 generateBlockId() 生成的 hl-<unix秒>-<base36> 一致
// （小写字母 + 数字 + 连字符；不含大写/下划线），RE_BLOCK_ID 与 extractBlockIdFromLink 共用，
// 消除两者字符集分叉（审计 §〇.6：大写/下划线 id 会被提取却不被扫描解析到）
export const BLOCK_ID_BODY = 'a-z0-9\\-';
export const RE_BLOCK_ID = new RegExp(`^\\^hl-[${BLOCK_ID_BODY}]+$`);
const RE_TITLE = /\[title::\s*([^\]]+)\]/;
const RE_TAG = /#[^\s#]+/g;
const RE_THEME_META = /\[theme::\s*([^\]]+)\]/;

// 进程内去重集合：保证同一次运行内生成的块 ID 绝不重复。
// 采用「秒级时间戳 + 5 位 base36 随机」，跨进程碰撞概率极低；本集合仅兜底同运行内的并发/快速连续创建。
const _recentBlockIds = new Set<string>()

export function generateBlockId(): string {
  let id: string
  do {
    id = `hl-${Math.floor(Date.now() / 1000)}-${Math.random().toString(36).substring(2, 7)}`
  } while (_recentBlockIds.has(id))
  _recentBlockIds.add(id)
  if (_recentBlockIds.size > 10000) _recentBlockIds.clear()
  return id
}

/**
 * 主题名 → callout 类型片段（磁盘写盘 / CSS 选择器 / data-theme 三处共用，确保完全一致）。
 * 仅移除会破坏 CSS 引号属性选择器的字符（" 与 \）；其余特殊字符（& / ( ) # 等）原样保留——
 * 因为 CSS 属性选择器值带引号时这些字符均合法，且 Obsidian 的 data-callout 也原样保留，
 * 从而彻底消除「含特殊字符的主题样式永久失效」的 BUG（原 escapeThemeNameForCSS 会移除它们，
 * 导致 blockToCallout 写原始名、而 CSS 选择器用转义名，二者永远对不上）。
 */
export function themeNameToCalloutSuffix(name: string): string {
  // 额外移除 [ ] 与换行：它们破坏的是 callout 语法本身（[!highlight-a]b] 会被截断成 highlight-a），
  // 与 & ( ) # 等不同——后者在 CSS 引号属性选择器里本就合法，保留才能保证写盘与选择器一致。
  return (name || '').replace(/["\\\[\]\r\n]/g, '').trim()
}

/**
 * 主题名健康度判定。
 *
 * 主题是用户手填的开放字符串，实际使用中会把文件名、目录路径直接当主题填进去
 * （例如把「1.8古代地圈说和世界观.md」设成主题）。这类值会让主题分组越用越碎：
 * 一个本该聚成一组的知识被拆成好几个"主题"，统计与筛选都失去意义。
 *
 * 这里只做只读提示，不阻断输入——用户可能确实想用带点的名字。
 */
export function getThemeNameIssue(name: string): string | null {
  const t = (name || '').trim()
  if (!t) return null
  if (/\.(md|txt|canvas|json)$/i.test(t)) return '看起来像文件名（含文档扩展名），主题建议用简短分类名'
  if (/[\\/]/.test(t)) return '看起来像路径（含目录分隔符），主题建议只填分类名'
  if (t.length > 28) return '主题名过长（' + t.length + ' 字），建议控制在 12 字以内'
  return null
}

export function getMondayOfWeek(date: Date): Date {
  const result = new Date(date)
  const day = result.getDay()
  // 周日 (0) -> 星期六，周一到周六 -> 减去(day-1)天
  const diff = day === 0 ? 6 : day - 1
  result.setDate(result.getDate() - diff)
  result.setHours(0, 0, 0, 0)
  return result
}


export function formatDate(timestamp: number | string): string {
  const date = new Date(typeof timestamp === 'string' ? timestamp : timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`
}

export function formatDateWithWeekday(timestamp: number | string): string {
  const date = new Date(typeof timestamp === 'string' ? timestamp : timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const weekDay = weekDays[date.getDay()]
  return `${year}-${month}-${day} ${weekDay} ${hours}:${minutes}:${seconds}`
}

export function formatRelativeTimeAgo(timestamp: number): string {
  if (!timestamp || typeof timestamp !== 'number' || isNaN(timestamp)) {
    return '-'
  }
  
  const now = Date.now()
  const diff = now - timestamp
  
  if (diff < 0) {
    return '刚刚'
  }
  
  const minutes = Math.floor(diff / (1000 * 60))
  const hours = Math.floor(diff / (1000 * 60 * 60))
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes}分钟前`
  if (hours < 24) return `${hours}小时前`
  if (days < 7) return `${days}天前`
  
  const date = new Date(timestamp)
  const month = date.getMonth() + 1
  const day = date.getDate()
  return `${month}月${day}日`
}

export function formatRelativeTime(timestamp: number): string {
  if (!timestamp || typeof timestamp !== 'number' || isNaN(timestamp)) {
    return '-'
  }
  
  const now = Date.now()
  const diff = now - timestamp
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  
  const date = new Date(timestamp)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  
  const blockDate = new Date(timestamp)
  blockDate.setHours(0, 0, 0, 0)
  
  const hoursStr = String(date.getHours()).padStart(2, '0')
  const minutesStr = String(date.getMinutes()).padStart(2, '0')
  const secondsStr = String(date.getSeconds()).padStart(2, '0')
  
  // 如果是今天 - 显示完整时间（时:分:秒）
  if (blockDate.getTime() === today.getTime()) {
    return `${hoursStr}:${minutesStr}:${secondsStr}`
  }
  
  // 如果是昨天
  if (blockDate.getTime() === yesterday.getTime()) {
    return `昨天 ${hoursStr}:${minutesStr}:${secondsStr}`
  }
  
  // 如果是本周内（不含今天和昨天）
  const weekStart = getMondayOfWeek(today).getTime()
  if (blockDate.getTime() >= weekStart) {
    const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
    const dayName = weekDays[date.getDay()]
    return `${dayName} ${hoursStr}:${minutesStr}:${secondsStr}`
  }
  
  // 如果是今年内 - 显示月日和时间
  const yearStart = new Date(new Date().getFullYear(), 0, 1).setHours(0, 0, 0, 0)
  if (blockDate.getTime() >= yearStart) {
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${month}-${day} ${hoursStr}:${minutesStr}:${secondsStr}`
  }
  
  // 更早的日期 - 显示完整年月日和时间
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day} ${hoursStr}:${minutesStr}:${secondsStr}`
}

/**
 * 统计文本字数：中文字符每个算1字，英文单词每个算1词，数字序列每个算1词，标点和空白不计入
 * 预处理去除 markdown 语法、URL、多余空白
 *
 * 2026-11-16：计数口径委托给三插件共享件 `utils/wordCountCore`（与超级大纲 / 更好的仓库一致），
 * 本函数只保留「高亮块正文」的 markdown 预处理。口径随之有两处细节变化：
 *   - 扩展 CJK(`\u3400-\u4dbf`) 与韩文(`\uac00-\ud7af`) 不再计入（共享件只认 `\u4e00-\u9fa5`）；
 *   - 字母数字粘连（`abc123` / `foo_bar`）由「2」变为「1」词（共享件用 `\b\w+\b`）。
 * 标点、空白、URL、行内代码的剥离规则一条未动，故绝大多数卡片数字不变。
 */
export function countCharacters(str: string): number {
  if (!str || typeof str !== 'string') {
    return 0
  }
  const cleaned = str
    .replace(/^>\s?/gm, '')
    .replace(/^#+\s?/gm, '')
    .replace(/^[-*+]\s/gm, '')
    .replace(/^\d+\.\s/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`{1,3}[^`]*`{1,3}/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/!\[.*?\]\([^)]+\)/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  return countTextWords(cleaned)
}

// 旧 `formatWordCount`（千字/万字两档）已删除：全仓零引用，且与共享件同名不同实现。
// 需要格式化字数请直接用 `utils/wordCountCore` 的 `formatWordCount`。



import { BLOCK_LINK_REGEX } from '../constants'
export { BLOCK_LINK_REGEX }

/**
 * 从链接文本中提取高亮块 ID。兼容所有引用写法：
 *  - [[笔记名#^hl-xxx]] / [[#^hl-xxx]]（Obsidian 块引用，main.tsx「复制块引用链接」生成的标准写法）
 *  - ((hl-xxx))（块嵌入）
 *  - [[hl-xxx]] / [[hl-xxx|别名]]（裸块链接 / 带别名）
 * 返回 hl-xxx，提取失败返回 null。
 */
export function extractBlockIdFromLink(raw: string): string | null {
  if (!raw) return null
  let s = raw.trim()
  // 去除块嵌入包裹 (( ... ))
  const emb = s.match(/\(\(\s*([^)]+?)\s*\)\)/)
  if (emb) s = emb[1]
  // 去除别名（| 之后）与尾部 ]
  s = s.split('|')[0].replace(/\]$/, '').trim()
  // 块锚点 #^hl-xxx 或 #hl-xxx（字符集与 RE_BLOCK_ID 共用 BLOCK_ID_BODY）
  const anchor = s.match(new RegExp(`#\\^?(hl-[${BLOCK_ID_BODY}]+)`))
  if (anchor) return anchor[1]
  // 裸 hl-xxx
  const bare = s.match(new RegExp(`^(hl-[${BLOCK_ID_BODY}]+)$`))
  if (bare) return bare[1]
  return null
}

/**
 * 统一的高亮块展示名：标题优先，其次正文首行（截断），兜底「(无内容)」。
 * 写作台/集市/引用卡等多处原先直接 `b.title || '(无标题)'`，
 * 而用户库中大量块无 title（正文即标题）→ 一律显示「(无标题)」等于没信息。
 * 全仓统一用本函数兜底，避免重复造轮子。
 */
export function displayBlockName(b: { title?: string; content?: string } | null | undefined): string {
  if (!b) return '(无内容)'
  const t = (b.title || '').trim()
  if (t) return t
  const c = (b.content || '').replace(/[#>*_~=\-|]/g, ' ').replace(/\s+/g, ' ').trim()
  if (c) return c.length > 30 ? c.slice(0, 30) + '…' : c
  return '(无内容)'
}



export function sortBlocks(blocks: HighlightBlock[], sortBy: SortBy | 'wordCount' | 'themeGroup', order: 'asc' | 'desc' = 'desc'): HighlightBlock[] {
  if (!blocks || !Array.isArray(blocks)) {
    return []
  }
  return [...blocks].sort((a, b) => {
    let comparison: number
    switch (sortBy) {
      case 'createdAt':
        comparison = a.createdAt - b.createdAt
        break
      case 'updatedAt':
        comparison = a.updatedAt - b.updatedAt
        break
      case 'copiedCount':
        comparison = a.copiedCount - b.copiedCount
        break
      case 'fileName':
        comparison = a.fileName.localeCompare(b.fileName)
        break
      case 'wordCount':
        comparison = countCharacters(a.content || '') - countCharacters(b.content || '')
        break
      case 'themeGroup':
        const themeA = a.theme || ''
        const themeB = b.theme || ''
        comparison = themeA.localeCompare(themeB)
        break
      default:
        comparison = a.createdAt - b.createdAt
    }
    return order === 'desc' ? -comparison : comparison
  })
}





export function groupByTimeRange(blocks: HighlightBlock[]): Record<string, HighlightBlock[]> {
  if (!blocks || !Array.isArray(blocks)) {
    return {}
  }
  
  const groups: Record<string, HighlightBlock[]> = {
    '今天': [],
    '昨天': [],
    '本周': [],
    '上周': [],
    '本月': [],
    '上个月': [],
    '今年': [],
    '更早': []
  }

  const now = Date.now()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  
  const weekStart = getMondayOfWeek(today).getTime()
  const lastWeekStart = weekStart - 7 * 86400000
  
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime()
  const lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1).getTime()
  
  const yearStart = new Date(today.getFullYear(), 0, 1).getTime()

  blocks.forEach(block => {
    if (block && typeof block.createdAt === 'number' && !isNaN(block.createdAt)) {
      const created = block.createdAt
      if (created >= today.getTime()) groups['今天'].push(block)
      else if (created >= yesterday.getTime() && created < today.getTime()) groups['昨天'].push(block)
      else if (created >= weekStart && created < yesterday.getTime()) groups['本周'].push(block)
      else if (created >= lastWeekStart && created < weekStart) groups['上周'].push(block)
      else if (created >= monthStart && created < lastWeekStart) groups['本月'].push(block)
      else if (created >= lastMonthStart && created < monthStart) groups['上个月'].push(block)
      else if (created >= yearStart && created < lastMonthStart) groups['今年'].push(block)
      else groups['更早'].push(block)
    }
  })

  Object.keys(groups).forEach(key => {
    if (groups[key].length === 0) {
      delete groups[key]
    }
  })

  return groups
}



/**
 * 基于主题名稳定 hash 的兜底颜色：保证「有主题但未在 settings 注册」时
 * 仍有一个确定且明显的颜色（而非灰色），且不同主题区分明显。
 * 同一主题名每次都得到同一颜色，使列表/卡片与 md callout 渲染一致。
 */
export function themeColorFallback(theme: string): string {
  let h = 0
  for (let i = 0; i < theme.length; i++) {
    h = (h * 31 + theme.charCodeAt(i)) >>> 0
  }
  const hue = h % 360
  // HSL→RGB（饱和度/亮度固定，保证足够鲜艳且不灰）
  const s = 0.62, l = 0.58
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0, g = 0, b = 0
  if (hue < 60) { r = c; g = x; b = 0 }
  else if (hue < 120) { r = x; g = c; b = 0 }
  else if (hue < 180) { r = 0; g = c; b = x }
  else if (hue < 240) { r = 0; g = x; b = c }
  else if (hue < 300) { r = x; g = 0; b = c }
  else { r = c; g = 0; b = x }
  const to = (v: number) => Math.round((v + m) * 255)
  return `#${[to(r), to(g), to(b)].map(n => n.toString(16).padStart(2, '0')).join('')}`
}

export function getThemeColor(
  theme?: string, 
  themes?: { name: string; color: string }[], 
  tagColors?: Record<string, string>
): string {
  if (theme) {
    if (themes) {
      const themeConfig = themes.find(t => t.name === theme)
      if (themeConfig) {
        return themeConfig.color
      }
    }
    
    if (tagColors && tagColors[theme]) {
      return tagColors[theme]
    }
    // 有主题名但未在 settings/themes/tagColors 中注册：用稳定 hash 兜底，避免灰显
    return themeColorFallback(theme)
  }
  
  return '#6b7280'
}

export function parseCalloutToBlock(
  calloutText: string,
  filePath: string,
  lineNumber?: number
): HighlightBlock | null {
  const lines = calloutText.split('\n').map(l => l.replace(/^> ?/, ''));
  if (lines.length === 0) return null;

  const firstLine = lines[0];
  let theme = '';

  // 使用预编译的正则表达式
  const typeMatch = firstLine.match(RE_HIGHLIGHT_THEME);
  if (typeMatch && typeMatch[1]) {
    // BUG 修复（读写不对称）：写盘侧 blockToCallout 会先过 themeNameToCalloutSuffix
    // （strip " \ [ ] 与换行 + trim），而解析侧此前**原样**取 typeMatch[1]。
    // 结果：主题名只要含这些字符或首尾空格，写盘后回读永远 ≠ settings 里的名字，
    // `t.name === theme` 失配 → 该主题配色退化成 hash 兜底、主题筛选里也找不到。
    // 现在解析侧用同一个函数归一化，保证「写盘 → 回读 → 比对」闭环一致。
    //
    // 另外 `|` 是 callout 的「折叠标记 / 自定义标题」分隔符（如 `> [!highlight-联邦|自定义标题]`），
    // 主题名只取 `|` 之前的一段，避免把标题/折叠标记当成主题名的一部分。
    theme = themeNameToCalloutSuffix(typeMatch[1]).split('|')[0];
  }

  const result: Partial<HighlightBlock> = {
    id: '',
    title: '',
    theme,  // 先用解析到的主题
    tags: [],
    note: '',
    createdAt: 0,  // 先置0，后续从ID提取时间戳；若仍为0则最终用Date.now()兜底
    updatedAt: Date.now(),
    copiedCount: 0,
    lastCopiedAt: null,
    isFavorite: false,
    referenceCount: 0,
    filePath,
    fileName: filePath.split('/').pop() || '',
    lineNumber: lineNumber || 0,
    content: '',
  };

  const contentLines: string[] = [];
  let foundContent = false;
  let inComment = false;
  let commentBuffer = '';

  for (let i = 1; i < lines.length; i++) {
    let originalLine = lines[i];
    let line = originalLine.trim();

    // ID 行：必须是纯锚点 ^hl-xxxxx，防止误匹配 [[...#^hl-xxxxx]] 等块链接。
    // 容忍锚点行尾部残留的标点（如误输入的句号「。」）：id 主体严格 [a-z0-9\-]，
    // 其后允许空白/非单词字符（\W），但不纳入 id，避免「。」等脏字符使整块不可见。
    // 锚点行：必须是纯锚点。**id 后面不许跟任何文字** —— Obsidian 只把「行尾的 ^hl-xxx」
    // 注册成块引用，尾随 `[title:: …]` 会让整块不被 metadataCache 识别，
    // 扫描因此退化成读不到内容（历史遗留 bug，已废弃该写法；标题改为独占一行的内联字段）。
    const rawIdMatch = line.match(/^\^hl-([a-z0-9\-]+)\W*$/);
    if (rawIdMatch) {
      result.id = 'hl-' + rawIdMatch[1]; // 去掉 ^ 前缀并归一化尾部标点

      // 提取标题（如果同一行有 [title:: xxx]）
      const titleMatch = line.match(RE_TITLE);
      if (titleMatch) {
        result.title = titleMatch[1].trim();
      }

      break;
    }

    // 独占一行的内联元数据（`[title:: 测试]` 等）：属于元数据，不进正文。
    // 这是标题的持久化位置（写盘侧紧跟 callout 头写一行）。历史块把标题写在正文首行时
    // 这里读不到 title，交由显示层「首行当标题」兜底。
    if (/^\[[A-Za-z]+::[^\]]*\]$/.test(line)) {
      applyFields(result, parseInlineFields(line))
      continue
    }

    // 处理注释包裹的情况 %% ... %%（旧格式兼容）
    if (line.startsWith('%%')) {
      if (line.endsWith('%%')) {
        const commentContent = line.slice(2, -2).trim();
        if (commentContent) {
          const fields = parseInlineFields(commentContent);
          applyFields(result, fields);
        }
      } else {
        inComment = true;
        commentBuffer = line.slice(2).trim();
      }
    } else {
      // 不再「猜」标题（2026-10-03）：写入侧 blockToCallout 只在 block.title 非空时才写标题行，
      // 因此无标题的块在回读时也不该有标题。原实现在此把 i===1 且短于 50 字符的首行
      // 同时当作 title 与正文首行 → 用户选中一段文字建块后，静默一次重扫（约 600ms）里
      // 首行既成了标题、又在正文中保留，表现为「正文首行重复」。
      // 显示层不依赖此推断：helpers.displayBlockName 已做「标题 → 正文首行 30 字 → (无内容)」兜底。
      contentLines.push(lines[i].replace(/^> ?/, ''));
    }
  }

  // 备用方案：如果从第一行没解析出主题，检查元数据里是否有 [theme:: ...]
  if (!result.theme) {
    // 在所有行中寻找 theme 元数据
    for (const line of lines) {
      if (line.includes('[theme::')) {
        const themeMatch = line.match(RE_THEME_META);
        if (themeMatch && themeMatch[1]) {
          result.theme = themeMatch[1].trim();
          break;
        }
      }
    }
  }

  // 设置正文内容（不再从正文中正则提取 #标签，标签统一由 metadataCache 提供）
  result.content = contentLines.join('\n').trim();

  // 没有可靠锚点时，先尝试从正文兜底解析 [id:: hl-xxx]
  if (!result.id) {
    for (const ln of lines) {
      const idMatch = ln.match(/\[id::\s*(hl-[a-z0-9\-]+)\]/i)
      if (idMatch) {
        result.id = idMatch[1]
        break
      }
    }
  }

  // 仍然没有 ID（如用户编辑导致 callout 与锚点彻底脱节）：
  // 直接返回 null，禁止凭空 mint 随机 id —— 否则会产生幽灵块/重复块，
  // 且 openLinkText('#^随机id') 必然跳转失败。
  if (!result.id) {
    return null
  }

  // 新格式：从ID解析创建时间（如果没有从注释中解析到）
  if (!result.createdAt && result.id && result.id.startsWith('hl-')) {
    const timestamp = parseInt(result.id.split('-')[1]);
    if (!isNaN(timestamp)) {
      result.createdAt = timestamp * 1000; // 转换为毫秒
    }
  }

  if (!result.content && result.id.startsWith('hl-')) {
    console.warn(`[parseCalloutToBlock] Empty content for block ${result.id} in ${filePath}`);
  }

  // 运行时验证：确保所有必需字段都存在
  if (!result.id || !result.filePath) {
    console.warn('[parseCalloutToBlock] Missing required fields (id or filePath), returning null')
    return null
  }

  return {
    id: result.id,
    title: result.title || '',
    theme: result.theme || '',
    tags: result.tags || [],
    content: result.content || '',
    note: result.note || '',
    filePath: result.filePath,
    fileName: result.fileName || '',
    lineNumber: result.lineNumber || 0,
    createdAt: result.createdAt || Date.now(),
    updatedAt: result.updatedAt || Date.now(),
    copiedCount: result.copiedCount || 0,
    lastCopiedAt: result.lastCopiedAt ?? null,
    isFavorite: result.isFavorite || false,
    referenceCount: result.referenceCount || 0,
    // 三个时间戳解析层通常拿不到（由调用方按文件 mtime 补），这里给安全默认值
    lastAccessedAt: null,
    fileModifiedAt: result.updatedAt || Date.now(),
    lastModifiedAt: result.updatedAt || Date.now(),
  } satisfies HighlightBlock;
}

/**
 * 使用 Obsidian metadataCache 增强块的标签数据
 * 以 metadataCache 即 Obsidian 官方解析的标签为准，合并用户 [tags:: ...] 指定的标签
 * （如果 metadataCache 无数据，保留原来 [tags:: ...] 中提取的标签作为降级方案） */
export function enrichBlockTagsFromCache(block: HighlightBlock, app: App): void {
  try {
    const file = app.vault.getAbstractFileByPath(block.filePath);
    if (!file) return;
    
    // getAbstractFileByPath 返回 TAbstractFile（可能是文件夹），getFileCache 只接受 TFile
    const fileCache = file instanceof TFile ? app.metadataCache.getFileCache(file) : null;
    if (!fileCache?.tags) return;
    
    const officialTags = fileCache.tags.map(t => {
      const tagName = t.tag.startsWith('#') ? t.tag.slice(1) : t.tag;
      return { name: tagName, line: t.position?.start?.line ?? -1 };
    });
    
    const blockLine = block.lineNumber || 0;
    const blockEndLine = blockLine + (block.content?.split('\n').length || 1) + 1;
    // frontmatter 区的行号：`tags:` 写在文档头部时，Obsidian 也会算进 fileCache.tags。
    // 那是「这篇 md 的标签」，不是这个高亮块的标签 —— 不排除就会混进星图的标签节点。
    const fmEndLine = fileCache.frontmatterPosition?.end?.line ?? -1;

    const blockTags = officialTags
      .filter(t => t.line > fmEndLine)
      .filter(t => t.line >= blockLine && t.line <= blockEndLine)
      .map(t => t.name);
    
    if (blockTags.length > 0) {
      const contentTags = block.content.match(/#[^\s#]+/g)?.map(t => t.slice(1)) || [];
      const validTags = blockTags.filter(tag => contentTags.includes(tag));
      if (validTags.length > 0) {
        block.tags = [...new Set([...validTags, ...(block.tags || [])])];
      }
    }
  } catch (e) {
    console.debug('[enrichBlockTagsFromCache] 无法使用 metadataCache:', e);
  }
}

interface InlineFields {
  id?: string;
  title?: string;
  note?: string;
  createdAt?: number;
  theme?: string;
  tags?: string[];
}

function parseInlineFields(line: string): InlineFields {
  const fields: InlineFields = {};
  
  const simpleRegex = /\[(\w+)::\s*([^\]]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = simpleRegex.exec(line)) !== null) {
    const key = match[1];
    const value = match[2].trim();
    switch (key) {
      case 'id':
        fields.id = value;
        break;
      case 'title':
        fields.title = value;
        break;
      case 'note':
        fields.note = value;
        break;
      case 'created':
        fields.createdAt = new Date(value).getTime();
        break;
      case 'theme':
        fields.theme = value;
        break;
    }
  }
  
  if (Object.keys(fields).length === 0) {
    const altRegex = /(\w+)::\s*([^\s\]]+)/g;
    while ((match = altRegex.exec(line)) !== null) {
      const key = match[1];
      const value = match[2].trim();
      switch (key) {
        case 'id':
          fields.id = value;
          break;
        case 'title':
          fields.title = value;
          break;
        case 'note':
          fields.note = value;
          break;
        case 'created':
          fields.createdAt = new Date(value).getTime();
          break;
        case 'theme':
          fields.theme = value;
          break;
        case 'tags':
          fields.tags = value.split(',').map(t => t.trim()).filter(t => t);
          break;
      }
    }
  }
  
  return fields;
}

function applyFields(result: Partial<HighlightBlock>, fields: InlineFields) {
  if (fields.id !== undefined) result.id = fields.id;
  if (fields.title !== undefined) result.title = fields.title;
  if (fields.note !== undefined) result.note = fields.note;
  if (fields.createdAt !== undefined) result.createdAt = fields.createdAt;
  if (fields.theme !== undefined) result.theme = fields.theme;
  if (fields.tags && fields.tags.length > 0) {
    result.tags = [...new Set([...(result.tags || []), ...fields.tags])];
  }
}

/**
 * 块正文指纹：抗「id 对不上 / 块被移动复制」的兜底钥匙。
 * 只取内容本身（忽略空白差异与大小写以外的任何修饰），短哈希便于存进动态数据与肉眼比对。
 * 用途：重扫后某个 id 找不到时，可用指纹在内存块里找回同一个块（内容一致即同一个块）。
 */
export function contentFingerprint(content: unknown): string {
  const norm = String(content ?? '').replace(/\s+/g, '').toLowerCase()
  // 不用 crypto（Obsidian 移动端 WebView 也能跑），FNV-1a 32 位两次哈希拼成 8 位十六进制足够区分
  let h = 0x811c9dc5
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i)
    h = (h * 0x01000193) >>> 0
  }
  const h2 = (h ^ (norm.length * 2654435761)) >>> 0
  return (h.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0'))
}

export function blockToCallout(block: HighlightBlock): string {
  const suffix = block.theme ? themeNameToCalloutSuffix(block.theme) : ''
  const calloutType = suffix ? `highlight-${suffix}` : 'highlight';

  const lines: string[] = [`> [!${calloutType}]`];

  // ⚠️ 标题**不写进 markdown**（三种写法都被证伪，别再试）：
  //  · 正文首行 `> 测试` → 回读时无法与正文区分，标题必然丢（实测 333/333 块 title 为空）；
  //  · 挂 id 行尾 `^hl-xxx [title:: 测试]` → Obsidian 只认「行尾的 ^hl-xxx」为块锚点，
  //    该块不被 metadataCache 注册，扫描读不到内容（遗留 bug，用户明确否决）；
  //  · 独占一行 `> [title:: 测试]` → Obsidian 会把相邻 callout 行合并进同一段落，
  //    而渲染后处理器按「含元数据字样就隐藏」处理，于是**整段正文被一起隐藏**（实测）。
  // 现在标题只存插件数据（blocks-cache / data.json）：重扫时由 storage 按 id 合并保留（title/note）。

  // 正文（多行）
  lines.push(...block.content.split('\n').map(l => `> ${l}`));

  // 标签：写成正文结尾原生 #标签 行（Obsidian 标签面板识别 + 解析管道回读）。
  // 仅补正文里尚未内联出现的标签，避免重复写入。
  if (block.tags && block.tags.length > 0) {
    const inline = new Set<string>()
    const re = /#([^\s#]+)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(block.content)) !== null) {
      inline.add(m[1])
    }
    const missing = safeTags(block).filter(t => !inline.has(t))
    if (missing.length > 0) {
      lines.push('> ' + missing.map(t => `#${t}`).join(' '))
    }
  }

  // ID 作为 callout 最后一行（带 > 前缀），留在 callout 内部。
  // 不再放在 callout 外部独立行——Live Preview 下 Obsidian 会把外部锚点完全吞掉，
  // 导致 post-processor 无法把 DOM callout 与 blockId 关联（删除/定位菜单失灵）。
  // ⚠️ id 必须是**整行最后一个 token**，后面不许再跟任何文字（见上方标题注释）。
  lines.push(`> ^${block.id}`);

  return lines.join('\n');
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 从正文中剥离某个内联标签（#标签），仅匹配独立标签词（前导行首/空白、后续空白/行尾/#），
 * 不破坏其它正文。用于「在标签 chip 上删除已有标签时」同步从正文移除对应 #标签 文本，
 * 否则 finalTags = union(selectedTags, contentTags) 会再次把正文里的标签合并回来，导致删不掉。
 */
export function removeTagFromContent(content: string, tag: string): string {
  const escaped = escapeRegex(tag)
  const re = new RegExp(`(^|\\s)#${escaped}(\\s|$|#)`, 'g')
  return content.replace(re, (_m, p1: string, p2: string) => p1 + p2)
}

export function formatDateTimeShort(timestamp: number): string {
  const date = new Date(timestamp)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const blockDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  
  const hoursStr = String(date.getHours()).padStart(2, '0')
  const minutesStr = String(date.getMinutes()).padStart(2, '0')
  
  if (blockDate.getTime() === today.getTime()) {
    return `今天 ${hoursStr}:${minutesStr}`
  } else if (blockDate.getTime() === yesterday.getTime()) {
    return `昨天 ${hoursStr}:${minutesStr}`
  } else {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${hoursStr}:${minutesStr}`
  }
}

export function formatRelativeDate(date: Date): string {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const blockDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())

  const diffDays = Math.floor(
    (today.getTime() - blockDate.getTime()) / (1000 * 60 * 60 * 24)
  )

  if (diffDays === 0) return '今天'
  if (diffDays === 1) return '昨天'
  if (diffDays < 7) return `${diffDays}天前`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}周前`
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}个月前`
  return `${Math.floor(diffDays / 365)}年前`
}

// ==================== 新增分析功能工具函数 ====================



export interface WeeklyActivity {
  weekNumber: number
  startDate: Date
  endDate: Date
  count: number
}

export function getWeekNumber(date: Date): number {
  const startOfYear = new Date(date.getFullYear(), 0, 1)
  const diff = date.getTime() - startOfYear.getTime()
  const oneWeek = 1000 * 60 * 60 * 24 * 7
  return Math.ceil(diff / oneWeek)
}

export function getWeekRange(weekNumber: number, year: number): { start: Date; end: Date } {
  const startOfYear = new Date(year, 0, 1)
  const dayOfWeek = startOfYear.getDay()
  const mondayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1
  const firstMonday = new Date(startOfYear)
  firstMonday.setDate(startOfYear.getDate() - mondayOffset)
  
  const startDate = new Date(firstMonday)
  startDate.setDate(firstMonday.getDate() + (weekNumber - 1) * 7)
  
  const endDate = new Date(startDate)
  endDate.setDate(startDate.getDate() + 6)
  
  return { start: startDate, end: endDate }
}









