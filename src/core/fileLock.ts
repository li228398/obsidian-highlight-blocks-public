// 文件写锁：串行化同一文件的「读-改-写」操作，避免并发 vault.modify 互相覆盖
// （例如扫描重写块、用户编辑、主题切换、元数据清理同时进行时，后写覆盖先写导致数据丢失）。
// 复用 timeLetterService 的串行锁思路，抽为共享工具，供全插件统一使用。
// 注意：Obsidian 的 vault.process 本质也是 read-modify-write，并不能单独解决本插件内部的并发覆盖，
// 因此这里用「按文件路径串行化」从根源消除交错。
const locks = new Map<string, Promise<void>>()

export function withFileWriteLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(filePath) ?? Promise.resolve()
  let release: () => void
  const next = new Promise<void>((res) => { release = res })
  const run = prev.then(fn, fn).finally(() => release!())
  // 队列推进，但不持有上一个 promise 的结果，避免链过长
  locks.set(filePath, next.then(() => {}, () => {}))
  return run
}
