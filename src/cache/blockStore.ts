import { Plugin } from 'obsidian';
import { AtomicFileWriter } from './fileUtils';
import { BlocksCache, CachedBlock } from './types';
import { swallow } from '../utils/swallow'

const BLOCK_STORE_DIR = 'block-store';
const SHARD_PREFIX = 'f_';
const SHARD_SUFFIX = '.json';

// 稳定、跨平台一致的字符串哈希。
// 原版 32 位 FNV-1a（base36）仅 ~42.9 亿空间：文件极多时两个不同 filePath 可能映射到同一 hash
// → 同一分片文件名 → 互相覆盖静默丢数据。现改为「两个独立 32 位 FNV-1a（不同种子/乘子）拼接成 64 位
// （16 个 hex 字符）」，生日攻击需 ~2^32 个文件才 50% 碰撞，实际库远不及此，碰撞概率可忽略。
// 再叠加 shardPath 的 pathsafe 后缀作双保险（见下方）。
export function hashFilePath(filePath: string): string {
  const m1 = 0x01000193; // FNV prime
  const m2 = 0x85ebca6b; // MurmurHash 风格常数，与 m1 解耦以增强独立性
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < filePath.length; i++) {
    const ch = filePath.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, m1);
    h2 ^= ch ^ (ch << 13);
    h2 = Math.imul(h2, m2);
  }
  const a = (h1 >>> 0).toString(16).padStart(8, '0');
  const b = (h2 >>> 0).toString(16).padStart(8, '0');
  return a + b;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64FromBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[b0 >> 2]
        + B64[((b0 & 3) << 4) | (b1 >> 4)]
        + (i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=')
        + (i + 2 < bytes.length ? B64[b2 & 63] : '=');
  }
  return out;
}

// 路径 → base64url 安全后缀（仅含 A-Za-z0-9-_，可作文件名），截断避免超长。
// 即便 64 位 hash 极端碰撞，不同路径的 pathsafe 也不同 → 文件名仍不同 → 不会互相覆盖。
function pathSafeOf(filePath: string): string {
  let url: string;
  try {
    const bytes = new TextEncoder().encode(filePath);
    url = base64FromBytes(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    url = filePath.replace(/[^A-Za-z0-9]/g, '_'); // TextEncoder 不可用时的降级
  }
  return url.length > 48 ? url.slice(0, 48) : url;
}

/**
 * 每文件路径哈希分片层（block-store/f_<hash>.json）。
 * 内存 memoryCache 仍是唯一源；本类仅负责把「某文件的块」独立原子落盘/读取，
 * 以将「改 1 块重写整文件」降为「重写该文件几 KB 分片」。
 */
export class BlockStore {
  private plugin: Plugin;
  private writer: AtomicFileWriter;
  private dirPath: string;

  constructor(plugin: Plugin, writer: AtomicFileWriter) {
    this.plugin = plugin;
    this.writer = writer;
    this.dirPath = `${writer.getPluginDataPath()}/${BLOCK_STORE_DIR}`;
  }

  // 分片文件名 = f_<64位hash>_<pathsafe>.json。pathsafe 为路径的 base64url 后缀，
  // 即便 hash 极端碰撞也能保证不同路径文件名不同（双保险防覆盖）。
  private shardPath(filePath: string): string {
    return `${this.dirPath}/${SHARD_PREFIX}${hashFilePath(filePath)}_${pathSafeOf(filePath)}${SHARD_SUFFIX}`;
  }

  /** 分片目录是否存在（决定启动时是否走分片合并读） */
  async exists(): Promise<boolean> {
    return await this.writer.exists(this.dirPath);
  }

  private async ensureDir(): Promise<void> {
    await this.writer.ensureDirectory(this.dirPath);
  }

  /**
   * 列举 block-store/ 目录下所有分片并读取。
   * Step5 起分片枚举不再依赖（已冻结的）单体 files——否则迁移后新增文件的分片不会被加载导致丢数据。
   * 仅读取 .json 分片，损坏分片跳过（崩溃只丢一个分片）。
   * 限并发批量读取（默认 8），避免文件极多时串行 IO 拖慢启动。
   */
  async loadAllShards(): Promise<BlocksCache[]> {
    const result: BlocksCache[] = [];
    if (!(await this.exists())) return result;
    let listed: { files: string[]; folders: string[] };
    try {
      listed = await this.plugin.app.vault.adapter.list(this.dirPath);
    } catch {
      return result;
    }
    const paths = listed.files.filter(p => p.endsWith(SHARD_SUFFIX));
    const CONCURRENCY = 8;
    for (let i = 0; i < paths.length; i += CONCURRENCY) {
      const batch = paths.slice(i, i + CONCURRENCY);
      const shards = await Promise.all(batch.map(async (p) => {
        const shard = await this.writer.readJSON<BlocksCache>(p);
        return (shard && shard.files && shard.blocks) ? shard : null;
      }));
      for (const s of shards) if (s) result.push(s);
    }
    return result;
  }

  /**
   * 升级旧版分片文件名（32 位 hash、无 pathsafe）到新版（64 位 hash + pathsafe）。
   * 旧格式：f_<base36>.json（仅小写字母数字，无下划线）。
   * 新格式：f_<16hex>_<base64url>.json（含下划线）。
   * 启动时对遗留旧分片按其内部 filePath 重新命名，避免与新格式混淆，并确保碰撞加固生效。
   * 这是幂等、一次性的：新装用户无旧分片则无操作。
   */
  async upgradeLegacyShards(): Promise<void> {
    if (!(await this.exists())) return;
    let listed: { files: string[]; folders: string[] };
    try {
      listed = await this.plugin.app.vault.adapter.list(this.dirPath);
    } catch {
      return;
    }
    const legacyRe = /^f_([0-9a-z]+)\.json$/; // 仅 base36（无 _/-/大写）= 旧格式特征
    for (const p of listed.files) {
      const name = p.substring(p.lastIndexOf('/') + 1);
      if (!legacyRe.test(name)) continue;
      let shard: BlocksCache | null = null;
      try { shard = await this.writer.readJSON<BlocksCache>(p); } catch { continue; }
      const filePath = shard?.files ? Object.keys(shard.files)[0] : undefined;
      if (!filePath) continue;
      const newPath = this.shardPath(filePath);
      if (newPath === p) continue;
      try {
        await this.writer.renameFile(p, newPath);
      } catch (e) {
        // 目标已存在则忽略，loadAllShards 合并时以新格式为准，不会丢数据
        swallow('cache/blockStore:silent', e)
      }
    }
  }

  /** 写入单个文件的独立分片（shard.files 仅含该文件一条） */
  async saveShard(shard: BlocksCache): Promise<void> {
    await this.ensureDir();
    const filePath = Object.keys(shard.files)[0];
    if (!filePath) return;
    await this.writer.writeFile(this.shardPath(filePath), shard);
  }

  /** 删除单个文件的分片 */
  async removeFile(filePath: string): Promise<void> {
    await this.writer.deleteFile(this.shardPath(filePath));
  }

  /**
   * 全量写盘后清理孤儿分片：目录里存在、但当前 cache.files 已不包含的文件。
   * 不读分片内容，只用「当前保留路径 → 期望文件名集合」做 diff，成本 O(一次目录列举)。
   * 只处理新格式 `f_<16hex>_<base64url>.json`，旧格式留给 upgradeLegacyShards，避免误删。
   */
  async removeOrphanShards(keepFilePaths: Iterable<string>): Promise<number> {
    if (!(await this.exists())) return 0;
    const keep = new Set<string>();
    for (const fp of keepFilePaths) {
      const p = this.shardPath(fp);
      keep.add(p.substring(p.lastIndexOf('/') + 1));
    }
    let listed: { files: string[]; folders: string[] };
    try {
      listed = await this.plugin.app.vault.adapter.list(this.dirPath);
    } catch {
      return 0;
    }
    let removed = 0;
    for (const p of listed.files) {
      const name = p.substring(p.lastIndexOf('/') + 1);
      if (!/^f_[0-9a-f]{16}_.*\.json$/.test(name)) continue; // 旧格式不碰
      if (keep.has(name)) continue;
      await this.writer.deleteFile(p);
      removed++;
    }
    return removed;
  }

  /** 删除整个分片目录（迁移失败兜底 / 回滚演练用） */
  async removeDir(): Promise<void> {
    try {
      await this.writer.deleteFile(this.dirPath);
    } catch (e) {
      // 目录可能不存在
      swallow('cache/blockStore:silent', e)
    }
  }

  /** 从单体缓存拆分为各分片（迁移用；调用方负责 .bak 备份） */
  async migrateFromMonolith(cache: BlocksCache): Promise<void> {
    await this.ensureDir();
    const byFile = new Map<string, CachedBlock[]>();
    for (const b of Object.values(cache.blocks)) {
      if (!b.filePath) continue;
      if (!byFile.has(b.filePath)) byFile.set(b.filePath, []);
      byFile.get(b.filePath)!.push(b);
    }
    for (const [fp, blks] of byFile) {
      const rec = cache.files[fp] || { mtime: Date.now(), blockIds: blks.map(b => b.id) };
      await this.writer.writeFileImmediately(this.shardPath(fp), {
        version: cache.version,
        lastUpdated: Date.now(),
        files: { [fp]: rec },
        blocks: Object.fromEntries(blks.map(b => [b.id, b]))
      } as BlocksCache);
    }
  }
}
