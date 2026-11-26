/**
 * 森林年轮档案 — 数据备份与恢复工具
 * 用于记忆森林数据的导出/导入/自动备份
 */
import { App, normalizePath } from 'obsidian'
import { withFileWriteLock } from '../../../core/fileLock'

const BACKUP_FOLDER = 'ForestBackups'
const BACKUP_PREFIX = 'memory-forest-backup'
const MAX_BACKUP_FILES = 30

export interface ForestBackupData {
  version: string
  timestamp: number
  date: string
  data: any
}

/**
 * 创建内存数据快照
 */
// achievements 既可能是数组（旧格式）也可能是 { id: {unlocked,...} } 映射（当前格式），故收口为 any
export function createSnapshot(memoryMeta: Record<string, any>, forestData: any, glacierData: any, achievements: any, dynamicData?: any): ForestBackupData {
  return {
    version: '2.0',
    timestamp: Date.now(),
    date: new Date().toISOString(),
    data: {
      memoryMeta,
      forestData,
      glacierData,
      achievements,
      dynamicData,
    }
  }
}

/**
 * 导出备份文件到本地
 */
export function exportBackupFile(snapshot: ForestBackupData): void {
  const jsonStr = JSON.stringify(snapshot, null, 2)
  const blob = new Blob([jsonStr], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0]
  const filename = `${BACKUP_PREFIX}-${dateStr}.json`
  
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  
  URL.revokeObjectURL(url)
}

/**
 * 保存备份到仓库文件夹
 */
export async function saveBackupToVault(app: App, snapshot: ForestBackupData): Promise<void> {
  const folderPath = normalizePath(BACKUP_FOLDER)
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0]
  const filename = `${BACKUP_PREFIX}-${dateStr}.json`
  const filePath = normalizePath(`${folderPath}/${filename}`)
  
  try {
    // 确保文件夹存在
    const folder = app.vault.getAbstractFileByPath(folderPath)
    if (!folder) {
      await app.vault.createFolder(folderPath)
    }
    
    const jsonStr = JSON.stringify(snapshot, null, 2)
    const existing = app.vault.getAbstractFileByPath(filePath)
    
    if (existing) {
      await withFileWriteLock(filePath, async () => {
        await app.vault.modify(existing as any, jsonStr)
      })
    } else {
      await app.vault.create(filePath, jsonStr)
    }
    
    // 清理旧备份
    await cleanupOldBackups(app)
  } catch (e) {
    console.error('[ForestBackup] 保存备份失败:', e)
    throw e
  }
}

/**
 * 获取最近的备份文件列表
 */
export async function getBackupList(app: App): Promise<{ name: string; path: string; date: string; size: number }[]> {
  const folderPath = normalizePath(BACKUP_FOLDER)
  const folder = app.vault.getAbstractFileByPath(folderPath)
  
  if (!folder) return []
  
  const children = (folder as any).children || []
  const backups = children
    .filter((f: any) => f.name.startsWith(BACKUP_PREFIX) && f.name.endsWith('.json'))
    .sort((a: any, b: any) => (b.stat?.mtime || 0) - (a.stat?.mtime || 0))
    .slice(0, 3)
    .map((f: any) => ({
      name: f.name,
      path: f.path,
      date: new Date(f.stat?.mtime || 0).toLocaleDateString('zh-CN'),
      size: f.stat?.size || 0,
    }))
  
  return backups
}

/**
 * 读取并恢复备份文件
 */
export async function restoreFromBackup(app: App, filePath: string): Promise<ForestBackupData | null> {
  try {
    const file = app.vault.getAbstractFileByPath(filePath)
    if (!file) return null
    
    const content = await app.vault.read(file as any)
    const data = JSON.parse(content) as ForestBackupData
    
    if (!data.version || !data.data) {
      throw new Error('备份文件格式无效')
    }
    
    return data
  } catch (e) {
    console.error('[ForestBackup] 恢复备份失败:', e)
    throw e
  }
}

/**
 * 清理超过 MAX_BACKUP_FILES 的旧备份
 */
export async function cleanupOldBackups(app: App): Promise<void> {
  const folderPath = normalizePath(BACKUP_FOLDER)
  const folder = app.vault.getAbstractFileByPath(folderPath)
  if (!folder) return
  
  const children = (folder as any).children || []
  const backups = children
    .filter((f: any) => f.name.startsWith(BACKUP_PREFIX) && f.name.endsWith('.json'))
    .sort((a: any, b: any) => (a.stat?.mtime || 0) - (b.stat?.mtime || 0))
  
  if (backups.length > MAX_BACKUP_FILES) {
    const toDelete = backups.slice(0, backups.length - MAX_BACKUP_FILES)
    for (const f of toDelete) {
      await app.vault.delete(f)
    }
  }
}

/**
 * 确认是否恢复数据（二次确认文本）
 */
export function getRestoreConfirmText(backupName: string): string {
  return `确定要将记忆森林数据恢复到 "${backupName}" 的备份状态吗？\n\n当前数据将被覆盖，此操作不可撤销。`
}

/**
 * 格式化文件大小
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
