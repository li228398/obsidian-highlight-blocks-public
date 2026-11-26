import { swallow } from './swallow'

/**
 * 轻量性能计时（用于「先测量、再优化」）。
 *
 * 背景：插件在大库下的瓶颈不能靠猜（全量缓存写、幽灵块清理、引用统计都可能是嫌疑点）。
 * 这里把关键路径的耗时记在内存环形缓冲里，由「🔍 查看诊断」输出聚合报告，
 * 用真实库跑一次就能看出时间到底花在哪。
 *
 * 设计约束：
 *   · 零依赖、无 IO、无定时器 —— 计时本身绝不能成为新的性能问题；
 *   · 任何异常都吞掉 —— 计时失败不允许影响主流程；
 *   · 只保留最近 300 条样本，避免长跑后内存无限增长。
 */

export interface PerfSample {
  label: string
  ms: number
  at: number
  detail?: string
}

const MAX_SAMPLES = 300
const samples: PerfSample[] = []

function now(): number {
  try {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  } catch {
    return Date.now()
  }
}

/** 记录一次耗时（毫秒）。 */
export function markPerf(label: string, ms: number, detail?: string): void {
  try {
    samples.push({ label, ms, at: Date.now(), detail })
    if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES)
  } catch (e) {
    /* 计时失败忽略 */
    swallow('utils/perf:silent', e)
  }
}

/** 同步计时。 */
export function timeSync<T>(label: string, fn: () => T, detail?: string): T {
  const t0 = now()
  try {
    return fn()
  } finally {
    markPerf(label, now() - t0, detail)
  }
}

/** 异步计时（含 await 全过程）。 */
export async function timeAsync<T>(label: string, fn: () => Promise<T>, detail?: string): Promise<T> {
  const t0 = now()
  try {
    return await fn()
  } finally {
    markPerf(label, now() - t0, detail)
  }
}

export interface PerfStat {
  label: string
  count: number
  total: number
  avg: number
  max: number
  last: number
  lastAt: number
  /** 最近一次采样的补充说明（如「重扫 12/562 文件」），排查时往往比耗时本身更关键 */
  lastDetail?: string
}

/** 按 label 聚合：次数 / 总耗时 / 均值 / 最大 / 最近一次。 */
export function getPerfStats(): PerfStat[] {
  const map = new Map<string, PerfStat>()
  for (const s of samples) {
    let st = map.get(s.label)
    if (!st) {
      st = { label: s.label, count: 0, total: 0, avg: 0, max: 0, last: 0, lastAt: 0 }
      map.set(s.label, st)
    }
    st.count += 1
    st.total += s.ms
    if (s.ms > st.max) st.max = s.ms
    st.last = s.ms
    st.lastAt = s.at
    if (s.detail) st.lastDetail = s.detail
  }
  const list = Array.from(map.values())
  for (const st of list) st.avg = st.count > 0 ? st.total / st.count : 0
  // 按总耗时降序：最值得优化的在最上面
  list.sort((a, b) => b.total - a.total)
  return list
}

export function resetPerf(): void {
  try {
    samples.length = 0
  } catch (e) {
    /* noop */
    swallow('utils/perf:silent', e)
  }
}

/** 取当前高精度时间戳（供调用方自行 markPerf）。 */
export function perfNow(): number {
  return now()
}

/**
 * 给插件实例的关键方法装计时探针（幂等）。
 * 刻意采用「运行时包一层」而不是改方法体：埋点可随时增删，不污染业务代码、不动缩进。
 */
export function installPerfProbes(host: any): void {
  try {
    if (!host || host.__perfProbesInstalled) return
    host.__perfProbesInstalled = true
    const targets: Array<{ method: string; label: string }> = [
      { method: 'quickStartupScan', label: '启动·快速扫描' },
      { method: 'runStartupFullScan', label: '启动·延迟全量' },
      { method: 'scanBlocks', label: '扫描·scanBlocks' },
      { method: 'refreshFile', label: '扫描·单文件刷新' },
      { method: 'pruneGhostBlocks', label: '维护·幽灵块清理' },
      { method: 'updateViews', label: '广播·updateViews' },
      { method: 'refreshReferenceCounts', label: '统计·引用计数' },
    ]
    for (const { method, label } of targets) {
      const orig = host[method]
      if (typeof orig !== 'function') continue
      host[method] = function (this: any, ...args: any[]) {
        const t0 = perfNow()
        const done = (extra?: string) => markPerf(label, perfNow() - t0, extra)
        try {
          const r = orig.apply(this, args)
          if (r && typeof (r as Promise<unknown>).then === 'function') {
            return (r as Promise<unknown>).then(
              (v) => {
                done()
                return v
              },
              (e) => {
                done('异常')
                throw e
              }
            )
          }
          done()
          return r
        } catch (e) {
          done('异常')
          throw e
        }
      }
    }
  } catch (e) {
    /* 探针安装失败绝不能影响启动 */
    swallow('utils/perf:silent', e)
  }
}

function fmt(ms: number): string {
  if (ms >= 1000) return (ms / 1000).toFixed(2) + 's'
  return Math.round(ms) + 'ms'
}

/** 生成可读的性能报告片段（供诊断报告拼接）。 */
export function formatPerfReport(): string {
  const stats = getPerfStats()
  if (stats.length === 0) {
    return '--- ⏱ 性能计时 ---\n（本次会话还没有采样，执行一次扫描/搜索后再看）'
  }
  const lines: string[] = []
  lines.push('--- ⏱ 性能计时（按累计耗时降序，n=采样次数）---')
  for (const s of stats) {
    const head = `  ${s.label.padEnd(22, ' ')} n=${String(s.count).padStart(3, ' ')}  累计=${fmt(s.total).padStart(8, ' ')}  均=${fmt(s.avg).padStart(8, ' ')}  最大=${fmt(s.max).padStart(8, ' ')}  最近=${fmt(s.last).padStart(8, ' ')}`
    lines.push(s.lastDetail ? `${head}  ｜ ${s.lastDetail}` : head)
  }
  return lines.join('\n')
}
