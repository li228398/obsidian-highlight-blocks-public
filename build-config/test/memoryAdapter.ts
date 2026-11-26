/**
 * 内存版 Obsidian DataAdapter + 可重启的 FakePlugin。
 *
 * 用途：让持久化逻辑（CacheManager / AtomicFileWriter / HighlightBlockData）在 Jest 里
 * 真正"写盘→读回"，从而暴露"写入路径 ≠ 读取合并路径"类 bug。
 * 之前纯函数单测用 mock 从不碰磁盘，故收藏/评分/copiedCount 重启丢失类 bug 一直没被发现。
 *
 * 关键设计：
 * - `files` 用 Map<string, string | ArrayBuffer> 模拟文件系统，两个 CacheManager 实例
 *   共享同一份 `files`（即"同一个插件目录"），从而模拟"重启后从同一磁盘读回"。
 * - `data` 模拟 plugin.loadData() 的 data.json，FakePlugin 的 loadData/saveData 深克隆它，
 *   模拟真实"内存副本 vs 磁盘副本"分离。
 * - `faultOnRename` 故障注入：rename 抛错，模拟"AtomicFileWriter 在 remove→rename 之间崩溃"，
 *   目标文件被删、只剩 .tmp —— 用于暴露原子性 bug。
 */

export class InMemoryAdapter {
  files: Map<string, string | ArrayBuffer> = new Map()
  /** 故障注入：rename 抛错，模拟 remove→rename 之间崩溃 */
  faultOnRename = false

  async write(path: string, content: string): Promise<void> {
    this.files.set(path, content)
  }

  async writeBinary(path: string, content: ArrayBuffer): Promise<void> {
    this.files.set(path, content)
  }

  async read(path: string): Promise<string> {
    const v = this.files.get(path)
    if (v === undefined || typeof v !== 'string') {
      const e: any = new Error(`ENOENT: no such file: ${path}`)
      e.code = 'ENOENT'
      throw e
    }
    return v
  }

  async readBinary(path: string): Promise<ArrayBuffer> {
    const v = this.files.get(path)
    if (v === undefined) {
      const e: any = new Error(`ENOENT: no such file: ${path}`)
      e.code = 'ENOENT'
      throw e
    }
    return (typeof v === 'string' ? new TextEncoder().encode(v).buffer : v) as ArrayBuffer
  }

  async remove(path: string): Promise<void> {
    if (!this.files.has(path)) {
      const e: any = new Error(`ENOENT: no such file: ${path}`)
      e.code = 'ENOENT'
      throw e
    }
    this.files.delete(path)
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    if (this.faultOnRename) {
      const e: any = new Error('injected crash during rename (simulating remove→rename failure)')
      e.code = 'CRASH'
      throw e
    }
    const v = this.files.get(oldPath)
    if (v === undefined) {
      const e: any = new Error(`ENOENT: no such file: ${oldPath}`)
      e.code = 'ENOENT'
      throw e
    }
    this.files.delete(oldPath)
    this.files.set(newPath, v)
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path)
  }

  async mkdir(_path: string): Promise<void> {
    // 内存实现：目录隐式存在，no-op
  }

  async copy(srcPath: string, dstPath: string): Promise<void> {
    const v = this.files.get(srcPath)
    if (v === undefined) {
      const e: any = new Error(`ENOENT: no such file: ${srcPath}`)
      e.code = 'ENOENT'
      throw e
    }
    this.files.set(dstPath, v)
  }
}

export interface VaultState {
  adapter: InMemoryAdapter
  /** 模拟 Obsidian 的 data.json（plugin.loadData() 持久化的对象） */
  data: any
}

export function createVaultState(faultOnRename = false): VaultState {
  const adapter = new InMemoryAdapter()
  adapter.faultOnRename = faultOnRename
  return { adapter, data: {} }
}

/**
 * 构造一个假冒 Plugin，回填同一个 VaultState，模拟"重启后从同一目录重新加载"。
 * - app.vault.adapter 指向共享的 InMemoryAdapter（磁盘同一份）
 * - loadData/saveData 深克隆共享 data（模拟内存副本与磁盘副本分离）
 */
export function makePlugin(state: VaultState, manifestDir = '/.obsidian/plugins/hb'): any {
  const app = { vault: { adapter: state.adapter, configDir: '/.obsidian' } }
  const manifest = { dir: manifestDir, id: 'hb', version: '1.0.9' }
  return {
    app,
    manifest,
    async loadData() {
      return JSON.parse(JSON.stringify(state.data || {}))
    },
    async saveData(data: any) {
      state.data = JSON.parse(JSON.stringify(data))
    },
  }
}

/** 计算 dynamic-data.json / blocks-cache.json 真实路径（与 CacheManager.getPluginDataPath 一致） */
export function cacheFilePath(manifestDir: string, filename: string): string {
  return `${manifestDir}/${filename}`
}
