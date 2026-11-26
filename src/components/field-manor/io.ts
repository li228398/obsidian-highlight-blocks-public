import { App, Notice, normalizePath } from 'obsidian'
import type { IHighlightBlocksPlugin } from '../../types'
import { getPastureRaw, setPastureRaw, forceSave } from '../../core/memory/analyticsStorage'
import type { PastureData } from './model'
import { normalizePastureData } from '../../core/schemaGuards'
// 与记忆森林共用同一个存储键字面量（那边用它做一次性迁移，这里是活跃读写）。
import { PASTURE_STORAGE_KEY as PASTURE_KEY } from '../../core/storageKeys'
import { swallow } from '../../utils/swallow'

/**
 * workshopHistory 独立备份读写。
 * 权威文件落在插件目录下的 workshop-history.json，
 * 避免 analyticsStorage 的竞态/覆盖导致工坊记录丢失。
 * 插件目录通过 (plugin as any).manifest.id 推断（main.tsx 传入的 plugin 是真实 Plugin 实例）。
 */
async function readWorkshopHistoryFile(plugin: IHighlightBlocksPlugin): Promise<any[]> {
  try {
    const adapter = plugin.app.vault.adapter
    const manifestId = (plugin as any).manifest?.id
    if (!manifestId) return []
    const path = normalizePath(`${plugin.app.vault.configDir}/plugins/${manifestId}/workshop-history.json`)
    if (!(await adapter.exists(path))) return []
    const content = await adapter.read(path)
    const parsed = JSON.parse(content)
    return Array.isArray(parsed) ? parsed : (parsed.workshopHistory ?? [])
  } catch {
    return []
  }
}

async function writeWorkshopHistoryFile(plugin: IHighlightBlocksPlugin, history: any[]): Promise<void> {
  try {
    const adapter = plugin.app.vault.adapter
    const manifestId = (plugin as any).manifest?.id
    if (!manifestId) return
    const path = normalizePath(`${plugin.app.vault.configDir}/plugins/${manifestId}/workshop-history.json`)
    await adapter.write(path, JSON.stringify(history))
  } catch (e) {
    /* ignore */
    swallow('components/field-manor/io:silent', e)
  }
}

export async function loadPasture(plugin: IHighlightBlocksPlugin): Promise<PastureData> {
  // P2-1：牧场数据已收敛到 analytics-data.json 的 pasture 子键（由 initAnalyticsStorage 从旧 data.json 键一次性迁移）。
  // 优先读新位置；若为空（未迁移/极端场景）降级读 data.json 旧键，保证兼容。
  let pd: any = null
  const raw = getPastureRaw()
  if (raw) {
    try { pd = JSON.parse(raw) } catch { pd = null }
  }
  if (!pd) {
    const data = (await plugin.loadData()) ?? {}
    pd = data[PASTURE_KEY]
  }
  if (!pd) return { moodLog: [], achievements: [], taskDoneIds: [], workshopHistory: [], archivedIds: [], discarded: [], plannedRefs: [], ripeMarks: [], pastureIds: [], fieldPicked: [], autoRipenDays: 0, workshopQueue: [], rebornIds: [], presetDirs: [] }
  // P2-2：workshopHistory 另存独立文件作为权威备份，加载时合并补全，避免 analyticsStorage 竞态覆盖导致丢失。
  // 合并策略改为「按记录 id 取并集」：原来只比长度（backup.length > 当前.length 才采用备份），
  // 当两份内容不同但条数相同时会整体只取一份，把另一份独有的记录静默丢掉，
  // 典型症状正是「刚合成的产物在列表里看不到」。并集后再回写，使两份收敛。
  let workshopHistory = pd.workshopHistory ?? []
  try {
    const backup = await readWorkshopHistoryFile(plugin)
    const seen = new Set<string>()
    const union: any[] = []
    for (const r of [...(pd.workshopHistory ?? []), ...backup]) {
      const key = String(r?.id ?? '') || `${r?.time ?? 0}|${r?.title ?? ''}|${r?.file ?? ''}`
      if (!seen.has(key)) { seen.add(key); union.push(r) }
    }
    union.sort((a, b) => (b?.time ?? 0) - (a?.time ?? 0)) // 最新在前，保持既有展示顺序
    workshopHistory = union
    const sameAsBackup = backup.length === union.length && union.every((r, i) => r?.id === backup[i]?.id)
    if (!sameAsBackup) {
      console.log('[FieldManor] loadPasture 合并 workshopHistory：主存', (pd.workshopHistory ?? []).length,
        '+ 备份', backup.length, '→ 并集', union.length, '条')
      await writeWorkshopHistoryFile(plugin, union)
    }
  } catch (e) {
    /* ignore */
    swallow('components/field-manor/io:silent', e)
  }
  const merged = {
    moodLog: pd.moodLog ?? [],
    achievements: pd.achievements ?? [],
    taskDoneIds: pd.taskDoneIds ?? [],
    workshopHistory,
    archivedIds: pd.archivedIds ?? [],
    discarded: pd.discarded ?? [],
    plannedRefs: (pd.plannedRefs ?? []).map((r: any) => ({ blockId: r.blockId, directions: r.directions ?? (r.direction ? [r.direction] : []), docPath: r.docPath })),
    ripeMarks: pd.ripeMarks ?? [],
    pastureIds: pd.pastureIds ?? [],
    // 这两个此前漏在 merged 外，normalizePastureData 拿不到 → 每次重启后黑名单/沉淀标记都归零
    pastureExcluded: pd.pastureExcluded ?? [],
    pastureCurated: pd.pastureCurated ?? [],
    fieldPicked: pd.fieldPicked ?? [],
    autoRipenDays: pd.autoRipenDays ?? 0,
    writingStats: pd.writingStats,
    workshopQueue: pd.workshopQueue ?? [],
    rebornIds: pd.rebornIds ?? [],
    fishTank: pd.fishTank ?? [],
    releasedFish: pd.releasedFish ?? [],
    ignoredDiscoveries: pd.ignoredDiscoveries ?? [],
    synonymMap: pd.synonymMap,
    oracleDate: pd.oracleDate ?? '',
    oracleCardId: pd.oracleCardId ?? '',
    tillStreak: pd.tillStreak ?? 0,
    tillLastDate: pd.tillLastDate ?? '',
    tillCardId: pd.tillCardId ?? '',
    tillDoneDate: pd.tillDoneDate ?? '',
    presetDirs: pd.presetDirs ?? [],
    // T5.1：漏在这里的字段等于每次加载都被丢掉（save 写了、load 不读）——事件表必须透传
    events: pd.events,
    waterState: pd.waterState,
    waterChangedAt: pd.waterChangedAt,
  }
  return normalizePastureData(merged)
}

export async function savePasture(plugin: IHighlightBlocksPlugin, pd: PastureData): Promise<void> {
  // P2-1：写入 analytics-data.json 的 pasture 子键。
  // 合成产物记录属低频关键数据，必须用 forceSave 立即落盘，
  // 不能依赖 scheduleSave 防抖（视图卸载/插件关闭时 timer 会被丢弃，导致 workshopHistory 丢失）。
  setPastureRaw(JSON.stringify(pd))
  try {
    await forceSave(plugin.app)
    await writeWorkshopHistoryFile(plugin, pd.workshopHistory ?? [])
    console.log('[FieldManor] savePasture 已立即落盘，workshopHistory 长度=', (pd.workshopHistory ?? []).length)
  } catch (e) {
    console.error('[FieldManor] savePasture forceSave 失败:', e)
    new Notice('工坊记录保存失败：' + ((e as any)?.message ?? String(e)))
  }
}

/**
 * 由闪念视图调用：把闪念聚类得到的「潜在方向」写入集市预设方向库（presetDirs）。
 * 去重；写入成功返回 true。供 2.0 闪念→田野流水线复用，不触碰已归入卡片。
 */
export async function addPresetDirToPasture(plugin: IHighlightBlocksPlugin, dir: string): Promise<boolean> {
  const d = (dir || '').trim()
  if (!d) return false
  const pd = await loadPasture(plugin)
  if ((pd.presetDirs ?? []).includes(d)) return false
  const next: PastureData = { ...pd, presetDirs: [...(pd.presetDirs ?? []), d] }
  // BUG 修复：此处原写 data.json 旧键 PASTURE_KEY（'highlight-blocks-pasture'），
  // 但牧场数据已迁移到 analytics-data.json 的 pasture 子键，旧键在迁移时已被物理删除；
  // loadPasture 优先读新位置，只有新位置为空才降级读旧键 → 写旧键等于「写了读不到」，presetDirs 必丢。
  // 统一走 savePasture（写 analytics-data.json + workshop-history.json 备份）。
  await savePasture(plugin, next)
  return true
}

/** 手动把某块加入知识农场（收件箱）（文档内 / 视图内菜单调用） */
export async function addBlockToField(plugin: IHighlightBlocksPlugin, id: string): Promise<void> {
  const pd = await loadPasture(plugin)
  if (pd.fieldPicked.includes(id)) { new Notice('🔍 已在收件箱里'); return }
  const next: PastureData = { ...pd, fieldPicked: [...pd.fieldPicked, id] }
  await savePasture(plugin, next)
  new Notice('🔍 已加入收件箱')
}
