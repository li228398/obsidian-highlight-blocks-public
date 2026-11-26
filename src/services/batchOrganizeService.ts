/**
 * 批量组织服务（阶段 2.1 批量操作 / 2.2 标签治理共用）
 *
 * 复用既有「权威写回路径」，不另起炉灶：
 * - 静态字段（正文 / 标签 / 主题）→ plugin.updateBlockInFile（改写文档 callout）
 * - 改主题专用 → plugin.retitleCalloutTheme（只改 callout 首行，锚点不变）
 * - 动态元数据（评分 / 收藏）→ plugin.handleRate / toggleFavorite（写 dynamic-data.json）
 * - 删除 → plugin.deleteBlock
 *
 * 依赖方向：services → core/types（不 import 组件/视图）。
 */
import { CardStatus, HighlightBlock, UserRating } from '../types'
import { Notice, normalizePath } from 'obsidian'
import { guardAsync } from '../utils/asyncGuard'
import { swallow } from '../utils/swallow'

export interface BatchCtx {
  /** 插件实例（提供上述权威写回方法） */
  plugin: any
  /** 取当前内存块（每次操作前取，保证拿到最新） */
  getBlocks: () => HighlightBlock[]
}

export interface BatchResult {
  ok: number
  failed: string[]
}

/**
 * 批量执行选项。
 * silent=true：仍然写撤销快照（保证能退），但不逐次弹 Notice、不弹「撤销」提示 ——
 * 用于「逐个照料」这类用户已经连续点很多次的场景，否则每点一下弹两条通知。
 */
export interface BatchOpts {
  silent?: boolean
}

function safeContent(block: HighlightBlock): string {
  return typeof block.content === 'string' ? block.content : String(block.content ?? '')
}

/** 脏数据归一：block.tags 可能是对象/字符串而非数组（铁律：不可直接 for...of / .some） */
export function normalizeTags(tags: unknown): string[] {
  if (Array.isArray(tags)) {
    return Array.from(new Set(tags.filter(x => x != null).map(x => String(x).trim()).filter(Boolean)))
  }
  if (typeof tags === 'string' && tags.trim()) return [tags.trim()]
  return []
}

/** 标签以正文内联 #tag 落地（与单块编辑 EditBlockModal 一致：finalTags = 选中标签 ∪ 正文内联标签） */
export function appendTagsToContent(content: string, tags: string[]): string {
  const existing = new Set((content.match(/#[^\s#]+/g) || []).map(t => t.slice(1).toLowerCase()))
  const missing = tags.filter(t => !existing.has(t.toLowerCase()))
  if (missing.length === 0) return content
  const tail = missing.map(t => '#' + t).join(' ')
  return content.trim() ? content.trim() + '\n' + tail : tail
}

/**
 * 标签匹配正则（支持 #a/b 层级）：
 * - rename：#a → #c 会把 #a/b 变成 #c/b（保留子级）
 * - delete：只删精确 #a，不动 #a/b 子级，避免误伤
 */
function tagPattern(tag: string, mode: 'rename' | 'delete'): RegExp {
  const esc = tag.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const lookahead = mode === 'delete' ? '(?=[\\s#]|$)' : '(?=[\\s#/]|$)'
  return new RegExp('#' + esc + lookahead, 'g')
}

export function renameTagInContent(content: string, oldTag: string, newTag: string): string {
  if (!oldTag.trim()) return content
  return content.replace(tagPattern(oldTag, 'rename'), '#' + newTag.trim())
}

export function removeTagFromContent(content: string, tag: string): string {
  if (!tag.trim()) return content
  return content.replace(tagPattern(tag, 'delete'), '')
}

export function renameInTags(tags: string[], oldTag: string, newTag: string): string[] {
  const oldTrim = oldTag.trim()
  const lo = oldTrim.toLowerCase()
  const nt = newTag.trim()
  const out = new Set<string>()
  for (const t of tags) {
    const tl = t.toLowerCase()
    if (tl === lo) out.add(nt)
    else if (tl.startsWith(lo + '/')) out.add(nt + t.slice(oldTrim.length))
    else out.add(t)
  }
  return Array.from(out).filter(Boolean)
}

export function removeFromTags(tags: string[], tag: string): string[] {
  const lo = tag.trim().toLowerCase()
  return tags.filter(t => t.toLowerCase() !== lo)
}

async function refresh(ctx: BatchCtx): Promise<void> {
  try { await ctx.plugin?.refreshViews?.() } catch (e) {
    /* 刷新失败不影响已完成的写入 */
    swallow('services/batchOrganizeService:silent', e)
  }
}

/**
 * H2（2026-10-14）：批量操作的「失败清单 + 一键撤销快照」。
 * 批量前把每个涉及文件的原文全文快照下来（按 filePath 去重），落盘到插件数据目录
 * `batch-backup.json`；操作后弹一条带「撤销」动作的提示，点一下把涉及文件整篇还原到操作前。
 * 只保留最近一次批量操作的快照（单级撤销），下次批量会覆盖。
 * 局限：整篇还原会覆盖「快照之后、撤销之前」对同一文件的其它编辑——符合「一键回到操作前」语义。
 */
export interface BatchFileBackup {
  ts: number
  files: Record<string, string>
}

async function runBatch(
  ctx: BatchCtx,
  ids: string[],
  label: string,
  perId: (id: string) => Promise<void>,
  opts?: BatchOpts,
): Promise<BatchResult> {
  // 改前先快照，保证失败/反悔都能还原
  const backup = await captureBackup(ctx, ids)
  const result: BatchResult = { ok: 0, failed: [] }
  const loop = async () => {
    for (const id of ids) {
      try {
        await perId(id)
        result.ok++
      } catch {
        result.failed.push(id)
      }
    }
  }
  // H7（2026-10-15）：把整段循环放进 BlockService 的批量事务 ——
  // 原来每处理一块就 onBlocksChanged 一次、部分路径还 refreshViews 一次，
  // N 块 = N 次全量重渲染；现在合并为结束时的各一次（插件实例无该 API 时退回原行为）。
  const svc = ctx.plugin?.getBlockService?.() as
    | { runBatch?: <T>(fn: () => Promise<T>) => Promise<T> }
    | undefined
  if (svc?.runBatch) await svc.runBatch(loop)
  else await loop()
  await refresh(ctx)
  if (backup) {
    // silent 也要落快照（撤销能力不能丢），只是不再弹通知/撤销按钮
    if (opts?.silent) await saveBackup(ctx.plugin, backup)
    else await persistAndOfferUndo(ctx.plugin, backup, label, result)
  }
  return result
}

/** 批量前快照涉及文件的原文（按 filePath 去重，只存改变前的全文）。 */
async function captureBackup(ctx: BatchCtx, ids: string[]): Promise<BatchFileBackup | null> {
  const app = ctx.plugin?.app
  if (!app) return null
  const files: Record<string, string> = {}
  for (const id of ids) {
    const block = ctx.getBlocks().find(b => b.id === id)
    const fp = block?.filePath
    if (!fp || files[fp] !== undefined) continue
    try {
      files[fp] = await app.vault.adapter.read(normalizePath(fp))
    } catch (e) {
      /* 读不到就跳过该篇（撤销时这一篇不还原，不影响其它篇） */
      swallow('services/batchOrganizeService:silent', e)
    }
  }
  if (Object.keys(files).length === 0) return null
  return { ts: Date.now(), files }
}

/** 持久化快照并弹可撤销提示。 */
async function persistAndOfferUndo(
  plugin: any,
  backup: BatchFileBackup,
  label: string,
  result: BatchResult,
): Promise<void> {
  await saveBackup(plugin, backup)
  const failed = result.failed.length
  const msg =
    failed > 0
      ? `${label}：${result.ok} 成功 / ${failed} 失败，可撤销到操作前`
      : `${label}完成（${result.ok}），可撤销到操作前`
  const notice = new Notice(msg, 12_000)
  // Notice 没有 setAction（官方 API 里不存在，原写法等于撤销按钮永远不出现）
  // 正确做法：往 noticeEl 里塞一个按钮
  const undoBtn = notice.noticeEl.createEl('button', { text: '撤销', cls: 'mod-warning' })
  undoBtn.addEventListener('click', guardAsync('批量操作·撤销', async () => {
    const r = await restoreBackup(plugin, backup)
    new Notice(
      r.failed.length
        ? `撤销部分完成：${r.ok} 篇已还原，${r.failed.length} 篇失败`
        : `已撤销：${r.ok} 篇还原到操作前`,
    )
    await clearBackup(plugin)
  }, '撤销失败'))
}

function backupPath(plugin: any): string | null {
  const id = plugin?.manifest?.id
  if (!id || !plugin?.app) return null
  return normalizePath(`.obsidian/plugins/${id}/batch-backup.json`)
}

async function saveBackup(plugin: any, backup: BatchFileBackup): Promise<void> {
  const p = backupPath(plugin)
  if (!p) return
  try {
    await plugin.app.vault.adapter.write(p, JSON.stringify(backup))
  } catch (e) {
    /* 落盘失败不影响本次批量，只是失去撤销能力 */
    swallow('services/batchOrganizeService:silent', e)
  }
}

async function loadBackup(plugin: any): Promise<BatchFileBackup | null> {
  const p = backupPath(plugin)
  if (!p) return null
  try {
    const raw = await plugin.app.vault.adapter.read(p)
    const obj = JSON.parse(raw)
    if (obj && obj.files && typeof obj.files === 'object') return obj as BatchFileBackup
  } catch (e) {
    /* 无快照 */
    swallow('services/batchOrganizeService:silent', e)
  }
  return null
}

async function clearBackup(plugin: any): Promise<void> {
  const p = backupPath(plugin)
  if (!p) return
  try {
    await plugin.app.vault.adapter.remove(p)
  } catch (e) {
    /* 忽略 */
    swallow('services/batchOrganizeService:silent', e)
  }
}

/** 把快照里的原文写回对应文件，还原到批量操作前。 */
async function restoreBackup(plugin: any, backup: BatchFileBackup): Promise<BatchResult> {
  const result: BatchResult = { ok: 0, failed: [] }
  const app = plugin?.app
  if (!app) return result
  for (const [fp, content] of Object.entries(backup.files)) {
    try {
      await app.vault.adapter.write(normalizePath(fp), content)
      result.ok++
    } catch {
      result.failed.push(fp)
    }
  }
  try {
    await plugin.refreshViews?.()
  } catch (e) {
    /* 刷新失败不影响已写回 */
    swallow('services/batchOrganizeService:silent', e)
  }
  return result
}

/** H2：暴露给命令/入口的「撤销上次批量操作」（快照持久化，错过提示也能补撤）。 */
export async function undoLastBatch(ctx: BatchCtx): Promise<BatchResult | null> {
  const backup = await loadBackup(ctx.plugin)
  if (!backup) {
    new Notice('没有可撤销的批量操作')
    return null
  }
  const r = await restoreBackup(ctx.plugin, backup)
  await clearBackup(ctx.plugin)
  new Notice(
    r.failed.length
      ? `撤销部分完成：${r.ok} 篇已还原，${r.failed.length} 篇失败`
      : `已撤销：${r.ok} 篇还原到操作前`,
  )
  return r
}

/** 批量换主题（优先 retitleCalloutTheme：只改 callout 首行主题，锚点不变） */
export async function batchSetTheme(ctx: BatchCtx, ids: string[], theme: string, opts?: BatchOpts): Promise<BatchResult> {
  return runBatch(ctx, ids, '批量换主题', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    if (typeof ctx.plugin?.retitleCalloutTheme === 'function') {
      await ctx.plugin.retitleCalloutTheme(id, theme, !!opts?.silent)
    } else {
      await ctx.plugin.updateBlockInFile(id, safeContent(block), normalizeTags(block.tags), block.note, theme, block.title, block, opts)
    }
  }, opts)
}

/** 批量加标签（正文内联 + 标签数组同步，写回文档） */
export async function batchAddTags(ctx: BatchCtx, ids: string[], tags: string[], opts?: BatchOpts): Promise<BatchResult> {
  const add = tags.map(t => t.trim()).filter(Boolean)
  if (add.length === 0) return { ok: 0, failed: [] }
  return runBatch(ctx, ids, '批量加标签', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    const curTags = normalizeTags(block.tags)
    const finalTags = Array.from(new Set([...curTags, ...add]))
    const content = appendTagsToContent(safeContent(block), add)
    await ctx.plugin.updateBlockInFile(id, content, finalTags, block.note, block.theme, block.title, block, opts)
  }, opts)
}

/**
 * 批量设标题（写 data.json 的 highlight-blocks-data.title，随扫描回填）。
 * 用途：「逐个照料」里的「用首行命名」——把首行文字固化成用户标题，避免它一直是 titleAuto 兜底值。
 * 注意：title 会落到 highlight-blocks-data，下次扫描 titleAuto 自动变 false；此处顺带改内存块，
 * 否则当次 UI 仍按 titleAuto=true 判成「无标题」（要等重扫才消失）。
 */
export async function batchSetTitle(ctx: BatchCtx, ids: string[], title: string, opts?: BatchOpts): Promise<BatchResult> {
  const t = (title || '').trim()
  if (!t) return { ok: 0, failed: [] }
  return runBatch(ctx, ids, '批量设标题', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    await ctx.plugin.updateBlockInFile(
      id, safeContent(block), normalizeTags(block.tags), block.note, block.theme, t, block, opts,
    )
    block.title = t
    block.titleAuto = false
  }, opts)
}

/** 批量移除标签（阶段 2.2「删除标签」复用） */
export async function batchRemoveTags(ctx: BatchCtx, ids: string[], tags: string[]): Promise<BatchResult> {
  const del = tags.map(t => t.trim()).filter(Boolean)
  return runBatch(ctx, ids, '批量移除标签', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    let content = safeContent(block)
    let curTags = normalizeTags(block.tags)
    for (const t of del) {
      content = removeTagFromContent(content, t)
      curTags = removeFromTags(curTags, t)
    }
    await ctx.plugin.updateBlockInFile(id, content, curTags, block.note, block.theme, block.title, block)
  })
}

/** 批量重命名标签（old → new；支持层级：#a/b → #c/b） */
export async function batchRenameTag(ctx: BatchCtx, ids: string[], oldTag: string, newTag: string): Promise<BatchResult> {
  if (!oldTag.trim() || !newTag.trim()) return { ok: 0, failed: [] }
  return runBatch(ctx, ids, '批量重命名标签', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    const content = renameTagInContent(safeContent(block), oldTag, newTag)
    const tags = renameInTags(normalizeTags(block.tags), oldTag, newTag)
    await ctx.plugin.updateBlockInFile(id, content, tags, block.note, block.theme, block.title, block)
  })
}

/** 批量设评分（1-3 星，写 dynamic-data.json） */
export async function batchSetRating(ctx: BatchCtx, ids: string[], rating: UserRating): Promise<BatchResult> {
  return runBatch(ctx, ids, '批量设评分', async (id) => {
    await ctx.plugin.handleRate(id, rating)
  })
}

/** 批量设收藏（仅在状态不符时切换，避免二次反转） */
export async function batchSetFavorite(ctx: BatchCtx, ids: string[], on: boolean): Promise<BatchResult> {
  return runBatch(ctx, ids, '批量设收藏', async (id) => {
    const block = ctx.getBlocks().find(b => b.id === id)
    if (!block) throw new Error('block not found')
    if (!!block.isFavorite === on) return // 已符合，记成功不翻转
    await ctx.plugin.toggleFavorite(id)
  })
}

/** 批量设卡片状态（C2：写 dynamic-data.json，不碰 markdown；
 *  撤销快照只还原文档内容、不还原动态元数据——与评分/收藏一致） */
export async function batchSetCardStatus(ctx: BatchCtx, ids: string[], status: CardStatus | undefined): Promise<BatchResult> {
  return runBatch(ctx, ids, '批量设状态', async (id) => {
    await ctx.plugin.setCardStatus(id, status)
  })
}

/** 批量删除（逐块走权威删除：写回文档 + 清理关联数据） */
export async function batchDelete(ctx: BatchCtx, ids: string[]): Promise<BatchResult> {
  return runBatch(ctx, ids, '批量删除', async (id) => {
    await ctx.plugin.deleteBlock(id)
  })
}

/** 找出所有含（或正文内联）指定标签的块 id —— 阶段 2.2 标签治理用 */
export function findBlocksWithTag(blocks: HighlightBlock[], tag: string): string[] {
  const lo = tag.trim().toLowerCase()
  if (!lo) return []
  const safeBlocks = Array.isArray(blocks) ? blocks : []
  return safeBlocks.filter(b => {
    if (normalizeTags(b.tags).some(t => t.toLowerCase() === lo || t.toLowerCase().startsWith(lo + '/'))) return true
    const content = safeContent(b)
    return new RegExp('#' + lo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s#/]|$)', 'i').test(content)
  }).map(b => b.id)
}
