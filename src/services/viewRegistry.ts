/**
 * 统一视图就绪判定（HB-02 / HB-03，2026-11-11）
 * ------------------------------------------------------------------
 * 旧实现有三处各自为政的 800ms 轮询，且判据不一致：
 * - 侧栏判 `viewRef.current`（React 18 首帧异步挂载，常开视图也会返回 false）；
 * - flomo 右键菜单判的是 `plugin.view`（主视图），而它激活的是 `flomoView`，
 *   对象都错了，必然报「Flomo 视图尚未就绪」；
 * - 两处都信任插件的缓存字段，leaf 重建后缓存仍指向已 detach 的旧实例。
 *
 * 这里只提供一个纯函数：等「视图实例出现」即可，不要求 React 子视图挂载。
 * 各视图的 focusBlock 内部本来就有 scrollToBlock 轮询兜底，足以覆盖首帧竞态。
 * 调用方负责每次从 workspace 实时取 view，不再用缓存引用。
 */

export interface WaitOptions {
  timeoutMs?: number
  intervalMs?: number
  /** 可注入以便单测，默认 setTimeout */
  sleep?: (ms: number) => Promise<void>
  /** 可注入以便单测，默认 Date.now */
  now?: () => number
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * 轮询等待视图实例就绪。
 * @param resolve 每次重试时重新取实例（务必实时从 workspace 取）
 * @param isReady 默认「实例存在即就绪」；可收紧，但不要拿 React ref 当硬门槛
 * @returns 就绪的实例，超时返回 null
 */
export async function waitForViewReady<T>(
  resolve: () => T | null,
  isReady: (view: T) => boolean = () => true,
  options: WaitOptions = {}
): Promise<T | null> {
  const timeoutMs = options.timeoutMs ?? 3000
  const intervalMs = Math.max(1, options.intervalMs ?? 40)
  const sleep = options.sleep ?? defaultSleep
  const now = options.now ?? Date.now
  const started = now()

  for (;;) {
    const view = resolve()
    if (view && isReady(view)) return view
    if (now() - started >= timeoutMs) return null
    await sleep(intervalMs)
  }
}
