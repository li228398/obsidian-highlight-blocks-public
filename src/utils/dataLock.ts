/**
 * 全局 data.json 写入锁
 *
 * Obsidian 插件所有持久化数据都写在同一个 data.json 里。若多个模块各自
 * `loadData() → 修改 → saveData()`，在并发时会发生经典的 read-modify-write
 * 竞态：后写者用较早的快照覆盖先写者的结果，导致数据（如记忆森林的复习记录
 * memoryMeta）被悄悄丢失。
 *
 * 本模块提供一把「全局唯一」的串行锁，所有写 data.json 的路径都必须经由此处，
 * 保证任意时刻只有一个 read-modify-write 序列在执行，彻底消除相互覆盖。
 *
 * 采用鸭子类型接口（loadData/saveData），可同时兼容 Obsidian 的 Plugin 实例
 * 与自定义 DataStore，避免引入额外依赖或循环引用。
 */

export interface DataIO {
  loadData(): Promise<any>
  saveData(data: any): Promise<void>
}

// 进程内唯一的锁链：每次写入都挂在上一次之后串行执行
// data.json read cache: avoid re-reading + re-parsing the (possibly multi-MB)
// data.json on every call. Both reads (loadBlockData/loadScanRecords) and the
// read-modify-write inside runExclusiveData hit loadData repeatedly. Cache the
// parsed object per IO instance; keep it fresh by reusing the just-written
// `next` after every successful save (no extra disk read needed).
const _dataCache = new WeakMap<object, any>()

export async function loadDataCached(io: DataIO): Promise<any> {
  if (_dataCache.has(io)) return _dataCache.get(io)
  const data = await io.loadData()
  _dataCache.set(io, data)
  return data
}

let lock: Promise<void> = Promise.resolve()

/**
 * 在全局串行锁内对 data.json 执行一次 read-modify-write。
 *
 * @param io      具备 loadData/saveData 的对象（Plugin 或 DataStore）
 * @param mutator 接收当前 data，原地修改或返回新的 data。返回 undefined 时使用原对象。
 */
export function runExclusiveData(
  io: DataIO,
  mutator: (data: any) => any | Promise<any>
): Promise<void> {
  const run = lock.then(async () => {
    const data = (await loadDataCached(io)) ?? {}

    // mutator 失败时不再静默回写旧的 data（旧实现 saveData(next ?? data)
    // 在 mutator 抛错后仍可能因 next 为 undefined 而落盘陈旧快照）；此处
    // 显式区分「mutator 失败」与「写入失败」，二者都向上抛出、绝不静默吞掉。
    let next: any
    try {
      next = await mutator(data)
    } catch (err) {
      console.error('[dataLock] mutator 执行失败，已放弃写入 data.json:', err)
      throw err
    }

    try {
      await io.saveData(next ?? data)
      _dataCache.set(io, next ?? data) // cache freshly written data, skip re-parse
    } catch (err) {
      console.error('[dataLock] 写入 data.json 失败:', err)
      throw err
    }
  })
  // 锁链永不因单次失败而断裂（否则后续所有写入会永久卡住），
  // 但错误已通过 console.error 暴露、并经 `run` 向上抛给调用方。
  lock = run.then(() => {}, () => {})
  return run
}

/**
 * 便捷方法：在锁内设置 data.json 的单个顶层 key。
 */
export function savePluginDataKey(io: DataIO, key: string, value: any): Promise<void> {
  return runExclusiveData(io, (data) => {
    data[key] = value
    return data
  })
}
