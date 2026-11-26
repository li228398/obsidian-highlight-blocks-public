/**
 * 数据健康 · 插件数据目录占用统计（3.0 数据健康条 · 2026-11-16）
 *
 * 设计结论见 插件源码整合/.codebuddy/memory/三插件任务排期-2026-11-16.md 附录：
 * 不新建视图，设置页顶部一行只读摘要 + 点「详情」开可操作 Modal。
 *
 * 原本 H9「缓存占用」里有一份一模一样的目录遍历，这里抽成共用（插件内部共用，
 * 不跨插件共享代码 —— 三插件只共享设计规范）。
 */
import { swallow } from '../utils/swallow'
export interface DataFileStat {
  name: string
  size: number
}

export interface DataDirStats {
  rows: DataFileStat[]
  total: number
}

export function formatDataSize(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** 只读遍历插件数据目录：顶层文件 + 每个顶层目录的一层文件求和。失败项记 0，不打断整体。 */
export async function collectDataDirStats(app: any, plugin: any): Promise<DataDirStats> {
  const empty: DataDirStats = { rows: [], total: 0 }
  const dir = plugin?.manifest?.dir as string | undefined
  const adapter = app?.vault?.adapter
  if (!dir || !adapter || typeof adapter.list !== 'function' || typeof adapter.stat !== 'function') return empty

  const sizeOf = async (p: string): Promise<number> => {
    try {
      const st = await adapter.stat(p)
      return st ? (st as any).size || 0 : 0
    } catch {
      return 0
    }
  }

  let listed: { files: string[]; folders: string[] }
  try {
    listed = await adapter.list(dir)
  } catch {
    return empty
  }

  const rows: DataFileStat[] = []
  for (const p of listed.files || []) {
    rows.push({ name: p.substring(p.lastIndexOf('/') + 1), size: await sizeOf(p) })
  }
  for (const f of listed.folders || []) {
    let total = 0
    try {
      const sub = await adapter.list(f)
      for (const p of sub.files || []) total += await sizeOf(p)
    } catch (e) {
      // 单个目录读不到就记 0，不让一个坏目录毁掉整份报告
      swallow('dataHealthService:listSubDir', e)
    }
    rows.push({ name: f.substring(f.lastIndexOf('/') + 1) + '/', size: total })
  }
  rows.sort((a, b) => b.size - a.size)
  return { rows, total: rows.reduce((s, r) => s + r.size, 0) }
}
