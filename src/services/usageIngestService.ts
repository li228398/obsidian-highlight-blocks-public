/**
 * P4 · App 使用事件离线信封合并（2026-11-05）
 *
 * 通道（数据交付-给App方.md §7.6 §2 / §5）：
 *   App 导出 → 用户手动放回 `高亮块镜像/usage/` → 插件启动 / 命令触发扫描 →
 *   合并进私有台账 `reply-usage.json` → 写 `usage-ack/<同名>.json` →
 *   被拒事件另写 `usage-conflict/<同名>.json`。
 *
 * 铁律：
 *   · 插件是唯一写者，只写自己的台账与镜像目录下的 ack / conflict；不写 .md 正文、不改高亮块；
 *   · 不删除 usage/ 里的原文件（用户自己管理），靠「ack 同名已存在」按文件名跳过重复递交；
 *   · 幂等键 (source,draftId,cardId,mode) 由 `mergeUsageEvents` 保证，重复导出不会重复计数；
 *   · 单文件失败隔离，绝不因为一份坏信封阻断其它文件或插件启动；
 *   · 不采信 App 给的聚合值，聚合一律由插件重算后发布。
 *
 * `deletedIds` 由调用方注入（main.tsx 的 cacheManager），本文件不 import 缓存模块，便于纯 IO 单测。
 */
import { SNAPSHOT_DIR } from '../cache/snapshotContract'
import {
  isUsageFileName, parseUsageEnvelope, splitUsageByDeleted, makeUsageAck,
  appendUsageEvents, type UsageAck,
} from './replyUsageService'
import { swallow } from '../utils/swallow'

export const USAGE_IN_DIR = `${SNAPSHOT_DIR}/usage`
export const USAGE_ACK_DIR = `${SNAPSHOT_DIR}/usage-ack`
export const USAGE_CONFLICT_DIR = `${SNAPSHOT_DIR}/usage-conflict`

export interface IngestSummary {
  /** 本次扫到的信封文件总数 */
  scanned: number
  /** 成功合并的文件数 */
  applied: number
  /** 实际新增的使用事件数（幂等后） */
  accepted: number
  /** ack 已存在、按文件名跳过的文件数 */
  skipped: number
  /** 被拒 / 失效的事件条数 */
  conflicts: number
  /** 整份信封被拒的文件数 */
  rejected: number
  /** 处理异常的文件数 */
  errors: number
}

export interface IngestOptions {
  now?: number
  /** 已删除的卡片 id；命中者不静默丢弃，写 conflict 并在 ack 里计 skipped */
  deletedIds?: Set<string> | string[]
}

export function emptyIngestSummary(): IngestSummary {
  return { scanned: 0, applied: 0, accepted: 0, skipped: 0, conflicts: 0, rejected: 0, errors: 0 }
}

async function ensureDir(adapter: any, dir: string): Promise<void> {
  let cur = ''
  for (const part of dir.split('/').filter(Boolean)) {
    cur = cur ? cur + '/' + part : part
    try {
      if (!(await adapter.exists(cur))) await adapter.mkdir(cur)
    } catch (e) {
      /* 已存在或并发创建 */
      swallow('services/usageIngestService:silent', e)
    }
  }
}

async function writeJson(adapter: any, path: string, value: any): Promise<void> {
  await adapter.write(path, JSON.stringify(value, null, 2))
}

/**
 * 扫描并合并。目录不存在 / 没有信封时直接返回空汇总，不创建 `usage/` 目录
 * （那是用户投递的地方，插件不该凭空造一个空文件夹）。
 */
export async function scanAndIngestAppUsage(
  plugin: any,
  options: IngestOptions = {},
): Promise<IngestSummary> {
  const sum = emptyIngestSummary()
  const adapter = plugin?.app?.vault?.adapter
  if (!adapter || typeof adapter.exists !== 'function' || typeof adapter.list !== 'function') return sum
  const now = options.now ?? Date.now()
  const deletedIds = options.deletedIds ?? new Set<string>()

  try {
    if (!(await adapter.exists(USAGE_IN_DIR))) return sum
    const listed = await adapter.list(USAGE_IN_DIR)
    const files: string[] = Array.isArray(listed?.files) ? listed.files : []
    const names = files
      .map((p) => String(p || '').split('/').pop() || '')
      .filter((n) => isUsageFileName(n))
    if (!names.length) return sum
    sum.scanned = names.length
    await ensureDir(adapter, USAGE_ACK_DIR)

    for (const name of names) {
      const inPath = `${USAGE_IN_DIR}/${name}`
      const ackPath = `${USAGE_ACK_DIR}/${name}`
      try {
        // 口径：同一文件重复放入按文件名跳过，不重写 ack
        if (await adapter.exists(ackPath)) { sum.skipped += 1; continue }

        let raw: any = null
        try { raw = JSON.parse(await adapter.read(inPath)) } catch { raw = null }
        const parsed = parseUsageEnvelope(raw, now)
        if (!parsed.ok) {
          sum.rejected += 1
          await ensureDir(adapter, USAGE_CONFLICT_DIR)
          await writeJson(adapter, `${USAGE_CONFLICT_DIR}/${name}`, {
            file: name, appliedAt: now, reason: parsed.reason, conflicts: [],
          })
          const ack: UsageAck = makeUsageAck(name, 'rejected', now, { reason: parsed.reason })
          await writeJson(adapter, ackPath, ack)
          continue
        }

        const { accepted, conflicts } = splitUsageByDeleted(parsed.events, deletedIds)
        const result = await appendUsageEvents(plugin, accepted)
        const conflictList: any[] = [
          ...parsed.invalid.map((x) => ({ ...x, kind: 'invalid' })),
          ...conflicts.map((x) => ({ ...x, kind: 'deleted' })),
        ]
        const skippedEvents = parsed.invalid.length + conflicts.length
        const status: UsageAck['status'] = conflictList.length ? 'partial' : 'applied'
        const ack = makeUsageAck(name, status, now, {
          accepted: result.added,
          skipped: skippedEvents,
          conflicts: conflictList,
          ...(parsed.invalid.length ? { reason: `${parsed.invalid.length} 条事件字段不全` } : {}),
        })
        await writeJson(adapter, ackPath, ack)
        if (conflictList.length) {
          await ensureDir(adapter, USAGE_CONFLICT_DIR)
          await writeJson(adapter, `${USAGE_CONFLICT_DIR}/${name}`, {
            file: name, appliedAt: now, conflicts: conflictList,
          })
        }
        sum.applied += 1
        sum.accepted += result.added
        sum.conflicts += conflictList.length
      } catch (e: any) {
        // 单文件异常隔离：不写 ack，用户修好后下次还能重试
        sum.errors += 1
        try {
          await ensureDir(adapter, USAGE_CONFLICT_DIR)
          await writeJson(adapter, `${USAGE_CONFLICT_DIR}/${name}`, {
            file: name, appliedAt: now, reason: '处理异常：' + String(e?.message || e), conflicts: [],
          })
        } catch (e) {
          /* 连 conflict 都写不进去就算了，不能抛给启动流程 */
          swallow('services/usageIngestService:silent', e)
        }
      }
    }
  } catch {
    // 目录读取失败（权限 / 同步盘）：静默降级，绝不阻断插件启动
    return sum
  }
  return sum
}
