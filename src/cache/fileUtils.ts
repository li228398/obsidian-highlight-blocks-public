import { Plugin } from 'obsidian';
import { encode, decode } from '@msgpack/msgpack';
import { swallow } from '../utils/swallow'

interface PendingWrite {
  data: any;
  timer: NodeJS.Timeout;
}

export type FileFormat = 'json' | 'msgpack';

export class AtomicFileWriter {
  private plugin: Plugin;
  private debounceTimers: Map<string, PendingWrite> = new Map();
  /** 同一 filePath 的写入串行队列：见 enqueue() 说明 */
  private writeQueues: Map<string, Promise<void>> = new Map();
  private readonly DEFAULT_DEBOUNCE_MS = 500;
  /** 内部读写默认格式；setDefaultFormat 已删（0 调用），恒定 json */
  private defaultFormat: FileFormat = 'json';

  constructor(plugin: Plugin) {
    this.plugin = plugin;
  }

  /**
   * 同一 filePath 的写入串行化（BUG：并发互踩）。
   * doAtomicWrite 共用固定名 `${filePath}.tmp`，若两个写入并发进行：
   *   写A 写 tmp ← 数据A   写B 写 tmp ← 数据B   写A rename tmp→目标（落盘的是数据B，数据A 静默丢失）
   * 更糟的是 rename 竞争会抛 EEXIST/ENOENT，触发重试甚至写失败。
   * 典型触发源：记忆森林每次复习都调 forceSave（未 await）→ 批量复习时 N 个并发写 analytics-data.json。
   * 这里按 filePath 建 Promise 链，保证同一文件的写入严格串行、且后写的一定覆盖先写的（LAST-WRITE-WINS 语义正确）。
   */
  private enqueue(filePath: string, task: () => Promise<void>): Promise<void> {
    const prev = this.writeQueues.get(filePath) ?? Promise.resolve();
    // prev 无论成功失败都要继续下一个任务，否则一次失败会永久堵死该文件后续所有写入
    const next = prev.then(task, task);
    const guard = next.then(
      () => undefined,
      () => undefined
    );
    this.writeQueues.set(filePath, guard);
    void guard.then(() => {
      // 队列排空后清理，避免 Map 随写入次数无限增长
      if (this.writeQueues.get(filePath) === guard) this.writeQueues.delete(filePath);
    });
    return next;
  }

  /** 直接写入（无防抖），供内部刷盘路径使用 */
  async writeFileImmediately(filePath: string, data: any, format?: FileFormat): Promise<void> {
    const pending = this.debounceTimers.get(filePath);
    if (pending?.timer) { clearTimeout(pending.timer); this.debounceTimers.delete(filePath); }
    return this.enqueue(filePath, () => this.doAtomicWrite(filePath, data, format));
  }

  async writeFile(filePath: string, data: any, debounceMs = this.DEFAULT_DEBOUNCE_MS, format?: FileFormat): Promise<void> {
    const pending = this.debounceTimers.get(filePath);
    if (pending?.timer) {
      clearTimeout(pending.timer);
    }

    const timer = setTimeout(async () => {
      // 走 enqueue 串行：防抖只合并「同一文件的连续调用」，
      // 但 writeFileImmediately / flushAll 会绕过防抖，仍可能与之并发。
      // 只删「自己那份」pending：等待期间若有新 writeFile 排队，不能把新 timer 一起抹掉。
      const mine = this.debounceTimers.get(filePath);
      await this.enqueue(filePath, () => this.doAtomicWrite(filePath, data, format));
      if (this.debounceTimers.get(filePath) === mine) this.debounceTimers.delete(filePath);
    }, debounceMs);

    this.debounceTimers.set(filePath, {
      data,
      timer
    });
  }

  private async doAtomicWrite(filePath: string, data: any, format?: FileFormat): Promise<void> {
    let retries = 0;
    const maxRetries = 3;
    while (true) {
      try {
        const fileFormat = format || this.defaultFormat;
        const tmpPath = `${filePath}.tmp`;

        // 确保父目录存在：原子写入前必须先保证目录已建立，否则 adapter.write(tmpPath)
        // 会 ENOENT 并一路冒泡成 Plugin failure。调用方（saveShard/迁移器）虽也会 ensureDir，
        // 但此处兜底可彻底消除「目录尚未建立就写入」整类问题（如调试时删过 block-store 触发重迁移）。
        const sep = filePath.lastIndexOf('/');
        const dir = sep >= 0 ? filePath.slice(0, sep) : '';
        if (dir) await this.ensureDirectory(dir);

        if (fileFormat === 'msgpack') {
          const buffer = encode(data);
          await this.plugin.app.vault.adapter.writeBinary(tmpPath, buffer.buffer as ArrayBuffer);
        } else {
          const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
          await this.plugin.app.vault.adapter.write(tmpPath, content);
        }

        // 原子写修复（BUG A）：直接 rename 覆盖目标。POSIX/Electron 下 rename 已存在目标是
        // 原子操作，去掉 remove 可消除「remove 之后、rename 之前崩溃导致目标文件凭空消失」的窗口。
        // 兼容 Windows/OneDrive：rename 目标已存在(EEXIST/already exists)→先 remove 再 rename；
        // rename 源 tmp 被 OneDrive/杀软实时同步删掉(ENOENT/no such file)→退化为直接覆盖写目标
        // （不依赖临时文件），尽量把缓存落盘，避免「缓存写不进磁盘→每次重启全量重扫 30+ 秒」。
        const ff = format || this.defaultFormat;
        const writeDirect = async () => {
          if (ff === 'msgpack') {
            const buffer = encode(data);
            await this.plugin.app.vault.adapter.writeBinary(filePath, buffer.buffer as ArrayBuffer);
          } else {
            const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
            await this.plugin.app.vault.adapter.write(filePath, content);
          }
        };
        try {
          await this.plugin.app.vault.adapter.rename(tmpPath, filePath);
        } catch (renameErr: any) {
          const code = String(renameErr?.code ?? '');
          const msg = String(renameErr?.message ?? '');
          if (code.includes('EEXIST') || /already exists/i.test(msg)) {
            try { await this.plugin.app.vault.adapter.remove(filePath); } catch (e) {
              /* 可能不存在 */
              swallow('cache/fileUtils:silent', e)
            }
            try {
              await this.plugin.app.vault.adapter.rename(tmpPath, filePath);
            } catch (renameErr2: any) {
              const c2 = String(renameErr2?.code ?? '');
              const m2 = String(renameErr2?.message ?? '');
              // 二次 rename 仍失败：tmp 被删(ENOENT)或目标被锁(already exists)都直接覆盖写目标兜底，
              // 保住缓存落盘，避免「缓存写不进盘→每次重启全量重扫几十秒」。
              // （Windows/第三方文件锁下 rename 覆盖已存在目标会被拒，必须绕开 rename 直接写目标）
              if (c2.includes('ENOENT') || /no such file/i.test(m2) || /already exists/i.test(m2)) {
                await writeDirect();
              } else {
                throw renameErr2;
              }
            }
          } else if (code.includes('ENOENT') || /no such file/i.test(msg)) {
            await writeDirect();
          } else {
            throw renameErr;
          }
        }
        return;
      } catch (error) {
        if (++retries >= maxRetries) {
          console.error('[Cache] 原子写入失败 (重试已达上限):', filePath, error);
          throw error;
        }
        console.warn(`[Cache] 原子写入重试 ${retries}/${maxRetries}:`, filePath);
        await new Promise(r => setTimeout(r, 100 * retries));
      }
    }
  }

  async readJSON<T = any>(filePath: string, format?: FileFormat): Promise<T | null> {
    const attempt = async (): Promise<T | null> => {
      try {
        const fileFormat = format || this.defaultFormat;

        if (fileFormat === 'msgpack') {
          const buffer = await this.plugin.app.vault.adapter.readBinary(filePath);
          return decode(buffer) as T;
        }

        // 原子写恢复（BUG A 修复）：目标文件缺失但有 .tmp 残留时，
        // 先校验 .tmp 完整再 rename 回目标；若 .tmp 损坏则清理孤儿，绝不覆盖正常目标。
        if (!(await this.plugin.app.vault.adapter.exists(filePath))) {
          const tmpPath = `${filePath}.tmp`;
          if (await this.plugin.app.vault.adapter.exists(tmpPath)) {
            try {
              const tmpRaw = await this.plugin.app.vault.adapter.read(tmpPath);
              JSON.parse(tmpRaw);
              await this.plugin.app.vault.adapter.rename(tmpPath, filePath).catch(() => {});
            } catch {
              await this.plugin.app.vault.adapter.remove(tmpPath).catch(() => {});
            }
          }
          if (!(await this.plugin.app.vault.adapter.exists(filePath))) return null;
        }

        const content = await this.plugin.app.vault.adapter.read(filePath);
        if (!content) return null;

        return JSON.parse(content);
      } catch (error: any) {
        // OneDrive/杀软实时同步下，目标文件偶发被锁或截断，read/JSON.parse 会瞬时失败。
        // 这里不直接报错，交外层重试一次以区分「瞬时冲突」与「真正损坏」。
        if (error.code === 'ENOENT' || error.message?.includes('no such file or directory')) {
          return null;
        }
        return null;
      }
    };

    const first = await attempt();
    if (first !== null) return first;
    // OneDrive 实时同步可能正写入目标文件，短暂延迟后重试一次，
    // 避免误判为「无缓存」→ 启动回退全量重扫（大库几十秒）。
    await new Promise(r => setTimeout(r, 200));
    return await attempt();
  }

  async exists(filePath: string): Promise<boolean> {
    return await this.plugin.app.vault.adapter.exists(filePath);
  }

  async deleteFile(filePath: string): Promise<void> {
    // 先取消该路径尚未落盘的防抖写：否则删完后 500ms 的旧写会把文件重新创建，
    // 表现就是「分片删了又复活」（与 writeFileImmediately 的处理保持一致）。
    const pending = this.debounceTimers.get(filePath);
    if (pending) {
      clearTimeout(pending.timer);
      this.debounceTimers.delete(filePath);
    }
    try {
      await this.plugin.app.vault.adapter.remove(filePath);
    } catch (error) {
      console.warn('[Cache] 删除文件失败:', filePath, error);
    }
  }

  async flushAll(): Promise<void> {
    const promises: Promise<void>[] = [];
    const entries = Array.from(this.debounceTimers.entries());
    
    for (const [filePath, pending] of entries) {
      clearTimeout(pending.timer);
      // 只移除本次冲刷的条目：flush 期间新进来的 writeFile 必须保留，
      // 否则统一 clear() 会把新 timer 抹掉，数据静默丢失。
      if (this.debounceTimers.get(filePath) === pending) this.debounceTimers.delete(filePath);
      promises.push(this.enqueue(filePath, () => this.doAtomicWrite(filePath, pending.data)));
    }
    
    await Promise.all(promises);
  }

  private _dataDir: string | null = null;

  getPluginDataPath(): string {
    if (this._dataDir) return this._dataDir;
    // manifest.dir = Obsidian 官方属性，返回插件真实安装目录（与 plugin.loadData() 同目录）
    this._dataDir = this.plugin.manifest.dir || 
                    this.plugin.app.vault.configDir + '/plugins/' + this.plugin.manifest.id;
    return this._dataDir;
  }

  getCacheFilePath(filename: string): string {
    return `${this.getPluginDataPath()}/${filename}`;
  }

  /**
   * 确保目录存在。
   * ⚠️ 不能用 adapter.exists() 先判断再建——Obsidian 的 adapter.exists() 在目录被外部删除后
   * 会缓存误报「已存在」（实测复现：删过 block-store/ 后迁移仍报 ENOENT，因 exists 跳过建目录）。
   * 故直接 mkdir()，已存在则吞 EEXIST；其余错误用写占位文件兜底（adapter.write 会建中间目录）。
   */
  async ensureDirectory(dirPath: string): Promise<void> {
    try {
      await this.plugin.app.vault.adapter.mkdir(dirPath);
    } catch (error: any) {
      const handled =
        error?.code === 'EEXIST' ||
        error?.code === 'EISDIR' ||
        (error?.message && /already exists/i.test(error.message));
      if (!handled) {
        // mkdir 失败（如父目录缺失）：用写占位文件方式强制创建，adapter.write 会建中间目录
        try {
          const tmpFile = `${dirPath}/.keep`;
          await this.plugin.app.vault.adapter.write(tmpFile, '');
          await this.plugin.app.vault.adapter.remove(tmpFile);
        } catch (e) {
          // 目录可能已存在，忽略
          swallow('cache/fileUtils:silent', e)
        }
      }
    }
  }

  async renameFile(oldPath: string, newPath: string): Promise<void> {
    try {
      await this.plugin.app.vault.adapter.rename(oldPath, newPath);
    } catch (error) {
      console.error('[Cache] 文件重命名失败:', oldPath, '->', newPath, error);
      throw error;
    }
  }

  /** 复制文件（迁移备份 .bak 用；Obsidian DataAdapter.copy 跨平台原子拷贝） */
  async copyFile(srcPath: string, dstPath: string): Promise<void> {
    try {
      await this.plugin.app.vault.adapter.copy(srcPath, dstPath);
    } catch (error) {
      console.error('[Cache] 文件复制失败:', srcPath, '->', dstPath, error);
      throw error;
    }
  }
}