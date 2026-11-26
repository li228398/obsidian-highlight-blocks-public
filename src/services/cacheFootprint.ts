import { swallow } from '../utils/swallow'

/**
 * 容量基座（回收站 · 阶段 A）
 * ------------------------------------------------------------------
 * 为什么单独拎一个文件：高亮块的数据真相是 **block-store 分片**（一个 markdown 一片），
 * 而 `blocks-cache.json` 单体只是回滚基线、允许滞后（见 `core/storage.ts` Step3）。
 * 要回答"我现在多挤 / 离卡顿还有多远"，必须实测这三样，而不是猜：
 *
 *   ① 分片数量 → 决定**启动 IO 次数**：连续读几百次会把主线程占满
 *      （历史实测：连读另一个插件的几百个分片，观感就是"打开视图像死机"）
 *   ② 单文件体积（data.json / analytics-data.json / mine-cache.json…）
 *      → 决定**整份 JSON.parse + 整份回写**的代价
 *   ③ .bak-<时间戳> 堆积 → 只增不减的纯浪费
 *
 * 本文件**只做只读度量**，不修改任何用户数据；回收站的预算条与清理推荐都基于它。
 *
 * 阈值锚点：2026-10-27 实测用户桌面库 = 71 分片 / 数据合计约 4.2MB / data.json 1.4MB。
 * 软阈值在这个基线之上留数倍余量，硬阈值对齐快照契约已有的 20MB 分档（`<20MB = large`）。
 */

/** 度量用到的小接口：刻意只依赖这 3 个方法，便于单测用假实现替换 */
export interface FootprintFs {
  exists(path: string): Promise<boolean>
  list(path: string): Promise<{ files: string[]; folders: string[] }>
  stat(path: string): Promise<{ size?: number } | null>
}

/** 单个文件的体积条目 */
export interface FootprintFileEntry {
  /** 文件名（不含目录） */
  name: string
  bytes: number
}

/** 度量结果（只读快照） */
export interface Footprint {
  measuredAt: number
  /** 全库高亮块总数，由调用方喂进来（cacheManager 归并后的列表长度） */
  blockCount: number
  /** block-store 下的分片文件数 —— ① 号指标 */
  shardCount: number
  shardBytes: number
  /** 顶层数据文件 + 缓存子目录合计（已排除构建产物，按体积倒序） —— ② 号指标 */
  files: FootprintFileEntry[]
  /** .bak-<时间戳> 堆积 —— ③ 号指标 */
  bakCount: number
  bakBytes: number
  /** 数据占用合计 = 分片 + 顶层数据文件 + .bak（不含 main.js 等产物） */
  dataBytes: number
  /** 度量目录（展示用） */
  dir: string
}

export type FootprintGrade = 'ample' | 'balanced' | 'tense' | 'overload'

export type FootprintAxis = 'blocks' | 'shards' | 'bytes'

export interface FootprintThresholds {
  shardSoft: number
  shardHard: number
  bytesSoft: number
  bytesHard: number
  blockSoft: number
  blockHard: number
}

/**
 * 默认阈值（后续可接设置项覆盖）。
 * 硬阈值 = 历史上已经量到会消受不起的点；软阈值 = 在其之前就该开始留意。
 */
export const DEFAULT_FOOTPRINT_THRESHOLDS: FootprintThresholds = {
  shardSoft: 300,
  shardHard: 800,
  bytesSoft: 8 * 1024 * 1024,
  bytesHard: 20 * 1024 * 1024,
  blockSoft: 8000,
  blockHard: 20000,
}

/** 度量结果 + 分档结论 */
export interface GradedFootprint extends Footprint {
  grade: FootprintGrade
  /** 最吃紧的那一轴 —— UI 要说清"卡在哪" */
  bindingAxis: FootprintAxis
  /** 相对软阈值的占用率：0.62 = 已用软阈值的 62%；>1 = 越过软阈值 */
  usage: number
  /** 余量 = 1 - usage */
  headroom: number
  /** 面向人的提示（盈余时必须明说"不用清"） */
  tips: string[]
}

/** 构建产物：不属于数据量，度量时排除 */
const BUILD_ARTIFACTS = new Set(['main.js', 'styles.css', 'manifest.json', 'versions.json'])

/** 时间戳型 .bak 会无限堆积；无时间戳的 .bak 是回滚基准，不能当垃圾 */
const BAK_PATTERN = /\.bak-\d{4,}/

/** 分片后缀：json 与 msgpack 都算 */
const SHARD_PATTERN = /\.(json|msgpack)$/

function basename(p: string): string {
  const s = p.replace(/\\/g, '/')
  const i = s.lastIndexOf('/')
  return i >= 0 ? s.slice(i + 1) : s
}

/** 用传入的 fs 度量插件数据目录；读不到一律降级为 0，不打断调用方 */
export async function measureFootprint(
  fs: FootprintFs,
  dir: string,
  blockCount: number
): Promise<Footprint> {
  const files: FootprintFileEntry[] = []
  let bakCount = 0
  let bakBytes = 0
  let shardCount = 0
  let shardBytes = 0

  const statSize = async (p: string): Promise<number> => {
    try {
      const st = await fs.stat(p)
      return typeof st?.size === 'number' ? st.size : 0
    } catch {
      return 0
    }
  }

  // ② ③ 顶层：逐个文件量体积，顺手把时间戳型 .bak 单列
  try {
    if (await fs.exists(dir)) {
      const listed = await fs.list(dir)
      for (const p of listed.files) {
        const name = basename(p)
        if (BUILD_ARTIFACTS.has(name)) continue
        const bytes = await statSize(p)
        if (BAK_PATTERN.test(name)) {
          bakCount += 1
          bakBytes += bytes
          continue
        }
        files.push({ name, bytes })
      }
    }
  } catch (e) {
    /* 目录读不到按空处理 */
    swallow('services/cacheFootprint:silent', e)
  }

  // ① 分片目录：这才是块数据的真相
  const shardDir = `${dir}/block-store`
  try {
    if (await fs.exists(shardDir)) {
      const listed = await fs.list(shardDir)
      for (const p of listed.files) {
        if (!SHARD_PATTERN.test(p)) continue
        shardCount += 1
        shardBytes += await statSize(p)
      }
    }
  } catch (e) {
    /* 同上 */
    swallow('services/cacheFootprint:silent', e)
  }

  // ④ 缓存子目录：memory-logs / view-dwell 是逐日聚合，顶层 list() 看不见。
  //    2026-11-10 补：旧版漏算会让容量分档偏小，清理提示也不覆盖这两块。
  for (const sub of ['data/memory-logs', 'data/view-dwell']) {
    const subDir = `${dir}/${sub}`
    try {
      if (!(await fs.exists(subDir))) continue
      const listed = await fs.list(subDir)
      let bytes = 0
      for (const p of listed.files) bytes += await statSize(p)
      if (bytes > 0) files.push({ name: `${sub}/`, bytes })
    } catch (e) {
      /* 子目录读不到按空处理，不打断整体度量 */
      swallow('services/cacheFootprint:silent', e)
    }
  }

  const fileBytes = files.reduce((s, f) => s + f.bytes, 0)
  return {
    measuredAt: Date.now(),
    blockCount,
    shardCount,
    shardBytes,
    files: files.sort((a, b) => b.bytes - a.bytes),
    bakCount,
    bakBytes,
    dataBytes: shardBytes + fileBytes + bakBytes,
    dir,
  }
}

/** 把 Obsidian 的 vault adapter 适配成本文件需要的 FootprintFs */
export function adapterToFootprintFs(app: { vault: { adapter: unknown } }): FootprintFs {
  const adapter = app.vault.adapter as FootprintFs
  return {
    exists: (p) => adapter.exists(p),
    list: (p) => adapter.list(p),
    stat: (p) => adapter.stat(p),
  }
}

const AXIS_LABEL: Record<FootprintAxis, string> = {
  shards: '分片数量',
  bytes: '数据体积',
  blocks: '块总数',
}

/**
 * 分档：**取三轴中最吃紧的一轴**，不搞加权平均——平均会把"单轴已到红线"抹平。
 * · usage < 0.6        → ample（盈余）
 * · usage < 1          → balanced
 * · ≥ 软阈值但未过硬阈值 → tense
 * · ≥ 硬阈值            → overload
 */
export function gradeFootprint(
  fp: Footprint,
  t: FootprintThresholds = DEFAULT_FOOTPRINT_THRESHOLDS
): GradedFootprint {
  const ratio = (v: number, soft: number): number => (soft > 0 ? v / soft : 0)

  const axes: Array<{ axis: FootprintAxis; now: number; soft: number; hard: number; usage: number }> =
    [
      { axis: 'shards', now: fp.shardCount, soft: t.shardSoft, hard: t.shardHard, usage: ratio(fp.shardCount, t.shardSoft) },
      { axis: 'bytes', now: fp.dataBytes, soft: t.bytesSoft, hard: t.bytesHard, usage: ratio(fp.dataBytes, t.bytesSoft) },
      { axis: 'blocks', now: fp.blockCount, soft: t.blockSoft, hard: t.blockHard, usage: ratio(fp.blockCount, t.blockSoft) },
    ]

  const binding = axes.reduce((a, b) => (b.usage > a.usage ? b : a))
  const usage = binding.usage

  let grade: FootprintGrade
  if (binding.now >= binding.hard) grade = 'overload'
  else if (usage >= 1) grade = 'tense'
  else if (usage >= 0.6) grade = 'balanced'
  else grade = 'ample'

  const tips: string[] = []
  if (grade === 'ample') {
    tips.push(`现在有余量（${AXIS_LABEL[binding.axis]}只占软阈值 ${Math.round(usage * 100)}%），攒着不用清。`)
  } else if (grade === 'balanced') {
    tips.push(`${AXIS_LABEL[binding.axis]}已用到软阈值 ${Math.round(usage * 100)}%，规模健康，只需处理近重复。`)
  } else if (grade === 'tense') {
    tips.push(`最吃紧的是${AXIS_LABEL[binding.axis]}（已越软阈值 ${Math.round(usage * 100)}%），建议清理低价值块回到软阈值以内。`)
  } else {
    tips.push(`${AXIS_LABEL[binding.axis]}已达硬阈值（${binding.now} / ${binding.hard}），已会影响检索与复习响应，建议立即精简。`)
  }
  if (fp.bakBytes > 0) tips.push(`另有 ${fp.bakCount} 份时间戳备份占 ${formatBytes(fp.bakBytes)}，属纯堆积，可安全回收。`)

  return { ...fp, grade, bindingAxis: binding.axis, usage, headroom: 1 - usage, tips }
}

/** 体积格式化：270KB / 1.4MB，与仓库内其它展示口径一致（1024 进制） */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
