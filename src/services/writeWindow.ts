/**
 * 写回静默窗口（HB-05，2026-11-11）
 * ------------------------------------------------------------------
 * 链路：视图内改块 → 写回文档 → vault.modify / metadataCache.changed
 *      → debounceRefresh(500ms) → refreshFile → updateViews。
 *
 * 这一圈本身是必要的（外部编辑也得走），问题在于它紧跟着**本插件自己**的写回：
 * 用户刚在侧栏点完保存、卡片正在眼前，500ms 后又被整树 churn 一次，
 * 表现为「光标跳走 / 卡片回跳」（HB-05 明确要求不出现回跳或覆盖）。
 *
 * 修法不是丢弃事件（那会漏掉外部编辑），而是**顺延**：
 * 本插件刚写过的文件，把该文件的防抖刷新推迟到静默窗口结束之后。
 * 窗口设 900ms：足够覆盖「写回 → vault 事件 → 500ms 防抖」这一圈，
 * 又不会让真正的外部编辑明显变慢。
 *
 * 纯内存、无定时器、可单测。
 */

/** 写回后多久内认为「这次文件变动是自己造成的」 */
export const WRITE_QUIET_MS = 900

/** 上限，防止长期运行累积（路径变动频繁的库也不至于无限增长） */
const MAX_MARKS = 200

const marks = new Map<string, number>()

/** 记录一次「本插件刚写过这个文件」。at 可注入，便于单测。 */
export function markBlockWrite(filePath: string, at: number = Date.now()): void {
  if (!filePath) return
  marks.set(filePath, at)
  if (marks.size <= MAX_MARKS) return
  // 先清过期，仍然超限就丢掉最老的一批
  for (const [k, t] of marks) {
    if (at - t > WRITE_QUIET_MS) marks.delete(k)
  }
  if (marks.size > MAX_MARKS) {
    const oldest = [...marks.entries()].sort((a, b) => a[1] - b[1]).slice(0, marks.size - MAX_MARKS)
    for (const [k] of oldest) marks.delete(k)
  }
}

/** 距离静默窗口结束还需等多久（0 = 无需顺延）。查询即顺带清理过期项。 */
export function writeQuietRemaining(filePath: string, now: number = Date.now()): number {
  const at = marks.get(filePath)
  if (at === undefined) return 0
  const left = WRITE_QUIET_MS - (now - at)
  if (left <= 0) {
    marks.delete(filePath)
    return 0
  }
  return left
}

/** 仅测试用：清空全部标记。 */
export function clearWriteWindowForTest(): void {
  marks.clear()
}
