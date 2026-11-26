// 缓存管理器 - 核心类
import { Plugin, App, normalizePath } from 'obsidian';
import { AtomicFileWriter } from './fileUtils';
import { MemoryCacheLayer } from './memoryCache';
import { BlockStore } from './blockStore';
import { BlocksCache, DynamicData, CachedBlock, BlockMeta } from './types';
import { PluginSettings, HighlightBlock, DeletedBlockRecord, UserRating } from '../types';
import { normalizeHighlightBlock } from '../core/schemaGuards';
import { scanFileForBlocks } from '../core/storage';
import { recordDiagnostic } from '../services/diagnosticService';
import { pruneTimestampedBackups } from './bakJanitor';
import { swallow } from '../utils/swallow'

export interface ValidationIssue {
  type: 'orphan' | 'missing' | 'mismatch' | 'file-missing' | 'meta-orphan' | 'duplicate' | 'meta';
  blockId?: string;
  filePath?: string;
  expected?: string;
  actual?: string;
  description: string;
}

export interface ValidationReport {
  totalIssues: number;
  orphanBlocks: string[];
  missingBlocks: string[];
  mismatchBlocks: Array<{ id: string; field: string; expected: string; actual: string }>;
  missingFiles: string[];
  orphanMeta: string[];
  duplicateBlocks: Array<{ id: string; files: string[] }>;
  metaIssues: Array<{ id: string; issue: string }>;
  cacheBlockCount: number;
  actualBlockCount: number;
  scanDuration: number;
  issues: ValidationIssue[];
}

export const BLOCKS_CACHE_VERSION = 2;

const SHARD_AUTO_THRESHOLD_BLOCKS = 1500; // auto-enable sharding when monolith block count >= this
const DYNAMIC_DATA_VERSION = '4.0.0';

const FILE_BLOCKS_CACHE = 'blocks-cache.json';
const FILE_DYNAMIC_DATA = 'dynamic-data.json';  // 与 plugin 的 data.json 分离，避免设置/缓存冲突

// 分片模式下单体（仅作回滚基线）的惰性同步周期。
// H9（2026-10-15）：5min → 15min，并配合"内容未变则跳过"，无编辑时不再周期白写。
const MONOLITH_SYNC_INTERVAL_MS = 15 * 60 * 1000;

// lifeEvents 为无上限追加数组，写入动态缓存前裁剪，避免 dynamic-data.json 无限膨胀
const MAX_LIFE_EVENTS = 200;

// 配置项

export class CacheManager {
  private plugin: Plugin;
  private fileWriter: AtomicFileWriter;
  private memoryCache: MemoryCacheLayer;
  private blockStore: BlockStore;
  private initialized = false;

  // 是否使用分片缓存：默认 false（纯单体）。已有分片（旧版遗留）或用户主动开启时为 true。
  // 注意：已有分片时必须沿用，否则会读到冻结的单体而丢失编辑。
  private useShards = false;

  // 视图级记忆化（大库优化开关，默认关闭）：开启后 getMergedBlocks 在已记忆化时
  // 返回同一数组引用（不再每次 [...spread] 出新数组），使视图级 useMemo 在数据未变时跳过重算。
  // 仅当 enableViewMemo 为真时生效；默认 false，全局行为与旧版完全一致。
  private useViewMemo = false;

  /** 外部（主插件节流保存）判断是否处于分片模式，以选择增量单文件写回 */
  get useShardsEnabled(): boolean { return this.useShards }

  // 分片模式下单体惰性同步定时器（15min 一次 + 内容未变跳过，替代每次保存重写单体）
  private monolithSyncTimer: number | null = null;
  // 上次同步单体的内容签名（lastUpdated|块数|文件数）；一致则整周期跳过写入
  private lastMonolithSignature: string | null = null;

  // 合并块列表记忆化（静态缓存 + 动态元数据），变更时失效
  private mergedBlocksCache: HighlightBlock[] | null = null;
  
  // 批量写入缓冲
  private blocksBuffer: Map<string, CachedBlock> = new Map();
  private blocksBufferTimer: NodeJS.Timeout | null = null;
  private blocksBufferMaxTimer: NodeJS.Timeout | null = null; // 3s 强制刷盘兜底
  private readonly BLOCKS_BUFFER_DEBOUNCE = 500; // 500ms 防抖
  
  // 动态数据保存缓冲
  private dynamicDataSaveTimer: NodeJS.Timeout | null = null;

  constructor(plugin: Plugin) {
    this.plugin = plugin;
    this.fileWriter = new AtomicFileWriter(plugin);
    this.memoryCache = new MemoryCacheLayer();
    this.blockStore = new BlockStore(this.plugin, this.fileWriter);
  }

  /**
   * 初始化缓存系统
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.fileWriter.ensureDirectory(this.fileWriter.getPluginDataPath());

    await this.loadAllCaches();

    // H9（2026-10-15）：归档多余的时间戳备份（.bak-<ts>，只增不减）。
    // fire-and-forget：清理是锦上添花，绝不能拖慢启动；失败静默。
    void pruneTimestampedBackups(this.plugin, this.fileWriter);

    // 确保 blocks-cache.json 在启动时存在
    const bcPath = this.fileWriter.getCacheFilePath(FILE_BLOCKS_CACHE);
    if (!await this.fileWriter.exists(bcPath)) {
      const bc = this.getDefaultBlocksCache();
      this.memoryCache.setBlocksCache(bc);
      await this.fileWriter.writeFileImmediately(bcPath, bc);
    }
    
    // 确保 dynamic-data.json 在启动时直接写入（跳过防抖）
    const ddPath = this.fileWriter.getCacheFilePath(FILE_DYNAMIC_DATA);
    if (!await this.fileWriter.exists(ddPath)) {
      const dd = this.memoryCache.getDynamicData() || this.getDefaultDynamicData();
      this.memoryCache.setDynamicData(dd);
      await this.fileWriter.writeFileImmediately(ddPath, dd);
    }

    this.initialized = true;
  }

  /**
   * 加载所有缓存
   */
  private async loadAllCaches(): Promise<void> {
    // 加载 blocks-cache（单体，作为权威持久存储 + 回滚基准）
    const monolith = await this.loadBlocksCache();
    const shardsExist = !!(monolith && (await this.blockStore.exists()));
    const wantShards = !!(this.plugin as any).settings?.enableSharding;
    let autoShards = false
    if (!wantShards && !shardsExist && monolith) {
      const blockCount = Object.keys(monolith.blocks || {}).length
      if (blockCount >= SHARD_AUTO_THRESHOLD_BLOCKS) {
        autoShards = true
        try { (this.plugin as any).settings && ((this.plugin as any).settings.enableSharding = true) } catch (e) {
          swallow('cache/cacheManager:silent', e)
        }
      }
    }
    // 已有分片（旧版遗留）或用户开启 → 使用分片；否则纯单体。
    // 已有分片时必须沿用，否则会读到冻结的单体而丢失编辑。
    this.useShards = wantShards || shardsExist || autoShards;
    // 视图级记忆化开关（默认关闭，零风险）：仅大库用户在设置中主动开启
    this.useViewMemo = !!(this.plugin as any).settings?.enableViewMemo;
    // 分片模式启动惰性单体同步定时器（回滚基线），避免每次保存重写 13MB 单体
    if (this.useShards) this.startMonolithSync();

    // 仅当用户主动开启且无分片时才拆分（避免对全体用户强迁）
    if ((wantShards || autoShards) && !shardsExist && monolith) {
      await this.migrateMonolithToShards(monolith);
    }

    // 若使用分片且分片目录存在，优先以分片为准合并进内存。
    // 按目录列举所有分片（不依赖已冻结的单体 files 枚举，避免迁移后新增文件丢数据）
    if (this.useShards && (await this.blockStore.exists())) {
      await this.blockStore.upgradeLegacyShards(); // 旧 32 位分片升级到 64 位 hash + pathsafe
      const shards = await this.blockStore.loadAllShards();
      if (shards.length > 0) {
        const merged: BlocksCache = this.getDefaultBlocksCache();
        for (const shard of shards) {
          Object.assign(merged.blocks, shard.blocks);
          Object.assign(merged.files, shard.files);
        }
        this.memoryCache.setBlocksCache(merged);
      } else if (monolith) {
        // 分片目录空/列举失败：回退单体，避免丢全部
        this.memoryCache.setBlocksCache(monolith);
      }
    } else if (monolith) {
      this.memoryCache.setBlocksCache(monolith);
    }

    // 加载 dynamic-data
    const dynamicData = await this.loadDynamicData();
    if (dynamicData) {
      this.memoryCache.setDynamicData(dynamicData);
      // 激活 R14 删除记录 TTL：启动时清理 30 天前的 DeletedBlockRecord
      // （addDeletedBlock 已有 MAX_DELETED_BLOCKS=50 上限兜底无限增长，此处补 TTL 二次收敛）
      this.cleanOldDeletedBlocks();
    }
    // 迁移后回填：恢复因早期迁移遗漏而丢失的用户评分/日记/人生事件
    await this.recoverMetaFromOldData();
  }

  /**
   * Step2 迁移器：把旧单体（blocks-cache.json）按文件拆分为各分片（block-store/f_<hash>.json），
   * 并备份原单体为 .bak。
   * - 幂等：分片目录已存在时不再调用（loadAllCaches 已用 exists() 前置判断）。
   * - .bak 仅首次创建（不覆盖），保留最初迁移的冻结快照，作为 Step5 停写单体后的回滚基准。
   * - 失败时清掉分片目录，强制下一轮启动回落以单体为准（单体从未被改写，安全）。
   */
  private async migrateMonolithToShards(monolith: BlocksCache): Promise<void> {
    const fileCount = Object.keys(monolith.files).length;
    try {
      await this.blockStore.migrateFromMonolith(monolith);
      const bcPath = this.fileWriter.getCacheFilePath(FILE_BLOCKS_CACHE);
      const bakPath = `${bcPath}.bak`;
      if (!(await this.fileWriter.exists(bakPath))) {
        await this.fileWriter.copyFile(bcPath, bakPath);
      }
      recordDiagnostic('warn', `[P2][迁移] 单体已拆分为分片：block-store/（共 ${fileCount} 个文件；已备份 blocks-cache.json.bak）`);
    } catch (e) {
      recordDiagnostic('error', `[P2][迁移] 拆分失败，回退以单体为准: ${e}`);
      try { await this.blockStore.removeDir(); } catch (e) {
        /* 忽略 */
        swallow('cache/cacheManager:silent', e)
      }
      throw e;
    }
  }

  // ==================== blocks-cache ====================

  /**
   * 加载静态块缓存
   */
  private async loadBlocksCache(): Promise<BlocksCache | null> {
    const filePath = this.fileWriter.getCacheFilePath(FILE_BLOCKS_CACHE);
    return await this.fileWriter.readJSON<BlocksCache>(filePath);
  }

  /**
   * 保存静态块缓存
   */
  /**
   * 从旧 data.json 回填迁移时遗漏的用户评分/日记/人生事件（仅补齐缺失项，幂等）。
   * 修复：历史版本评分仅存于 highlight-blocks-data，迁移到 dynamic-data.json 时漏拷导致评分丢失。
   */
  private async recoverMetaFromOldData(): Promise<void> {
    try {
      const oldData = (await this.plugin.loadData()) as any
      const oldBlockData = oldData?.['highlight-blocks-data'] || oldData?.blocks
      if (!oldBlockData || typeof oldBlockData !== 'object') return
      // 确保动态数据壳已建立：首次启动时 getDynamicData() 可能为 undefined，
      // 必须在迁移前建立，否则下方迁移会因 dd 缺失而提前 return（导致迁移不执行）。
      let dd = this.memoryCache.getDynamicData() as any
      if (!dd || !dd.blocks) {
        dd = this.getDefaultDynamicData() as any
        this.memoryCache.setDynamicData(dd)
      }
      let changed = false
      for (const id of Object.keys(oldBlockData)) {
        const ob = oldBlockData[id]
        if (!ob || typeof ob !== 'object') continue
        const rating = ob.userRating
        const diary = ob.diary
        const lifeEvents = ob.lifeEvents
        const copiedCount = ob.copiedCount
        const isFavorite = ob.isFavorite
        if (rating === undefined && !diary && !lifeEvents && copiedCount === undefined && !isFavorite) continue
        const existing = dd.blocks[id] || {}
        let updated = false
        if (rating !== undefined && existing.userRating === undefined) { existing.userRating = rating; updated = true }
        if (diary && !existing.diary) { existing.diary = diary; updated = true }
        if (lifeEvents && !existing.lifeEvents) { existing.lifeEvents = lifeEvents; updated = true }
        // BUG B 修复：复制次数（及旧版收藏标记）也要从旧 data.json 迁移到 dynamic-data.json，
        // 否则经旧路径写入的 copiedCount 重启后会归零。
        if (typeof copiedCount === 'number' && existing.copiedCount === undefined) { existing.copiedCount = copiedCount; updated = true }
        if (isFavorite && !existing.isFavorite) { existing.isFavorite = isFavorite; updated = true }
        if (updated) { dd.blocks[id] = existing; changed = true }
      }
        if (changed) {
          this.memoryCache.setDynamicData(dd)
          await this.saveDynamicData(dd)
        }
    } catch (e) {
      // 不影响启动
      swallow('cache/cacheManager:silent', e)
    }
  }

  /**
   * 回写单体 blocks-cache.json（权威持久存储 + 回滚基线）。
   * 修复：旧版本 Step5「停写单体」导致回滚基线冻结在迁移时刻，
   * 「删 block-store 回滚到单体」会丢失迁移后的全部编辑。现单体始终与内存保持一致。
   */
  private async writeMonolith(cache: BlocksCache): Promise<void> {
    const bcPath = this.fileWriter.getCacheFilePath(FILE_BLOCKS_CACHE);
    await this.fileWriter.writeFileImmediately(bcPath, cache);
  }

  async saveBlocksCache(cache: BlocksCache): Promise<void> {
    this.invalidateMergedBlocks();
    this.memoryCache.setBlocksCache(cache);
    if (this.useShards) {
      // 分片模式：只写各文件分片（增量由 saveFileBlocksToCache 处理，全量兜底在此）。
      // 13MB 单体改为惰性/周期同步（startMonolithSync + shutdown），不再每次重写，
      // 以消除 OneDrive 同步盘锁冲突导致的卡顿（单体仅作回滚基线，允许滞后）。
      await this.dualWriteShards(cache);
    } else {
      // 非分片：单体即权威存储，必须即时落盘
      await this.writeMonolith(cache);
    }
  }

  /**
   * 按 filePath 构建单个文件的 partial BlocksCache（用于分片写入）
   */
  private buildShardForFile(filePath: string): BlocksCache | null {
    const cache = this.memoryCache.getBlocksCache();
    if (!cache) return null;
    const rec = cache.files[filePath];
    if (!rec) return null;
    const blocks: Record<string, CachedBlock> = {};
    for (const id of rec.blockIds) {
      const b = cache.blocks[id];
      if (b) blocks[id] = b;
    }
    return {
      version: BLOCKS_CACHE_VERSION,
      lastUpdated: Date.now(),
      files: { [filePath]: rec },
      blocks
    };
  }

  /**
   * 增量写单个文件的独立分片（改 1 块只重写该文件几 KB，替代整文件重写）
   */
  async saveShardForPath(filePath: string): Promise<void> {
    const shard = this.buildShardForFile(filePath);
    if (shard) {
      await this.blockStore.saveShard(shard);
    } else {
      await this.blockStore.removeFile(filePath);
    }
  }

  /**
   * Step3：按文件增量保存——重建内存 cache 后只写该文件的分片，跳过 13MB 旧单体整量重写。
   * 读取以分片为准（loadAllCaches 优先分片），故单体滞后不影响正确性；单体仅作回滚基线。
   */
  async writeShardForPath(cache: BlocksCache, filePath: string): Promise<void> {
    this.invalidateMergedBlocks();
    this.memoryCache.setBlocksCache(cache);
    if (this.useShards) {
      await this.saveShardForPath(filePath);
    } else {
      // 未启用分片：回退写入单体（权威存储），保证关闭/重启不丢数据
      await this.writeMonolith(cache);
    }
  }

  /**
   * Step3：只写所有分片、跳过单体整量重写（用于视图编辑回调，拿不到具体文件时）。
   * 写 N 个小分片（远小于 13MB 单体），读以分片为准。
   */
  async writeShardsOnly(cache: BlocksCache): Promise<void> {
    this.invalidateMergedBlocks();
    this.memoryCache.setBlocksCache(cache);
    if (this.useShards) {
      await this.dualWriteShards(cache);
    } else {
      // 未启用分片：回退写入单体（权威存储）
      await this.writeMonolith(cache);
    }
  }

  /**
   * 把整缓存按文件拆分双写到各分片（saveBlocksCache / flushBlocksBuffer 调用；停写旧单体前保留）。
   * H1（2026-10-14）：支持 onlyFiles —— 只重算/重写这些文件的分片，其余分片保持原状，
   * 把「改 1 块即重写全部 N 个分片」的写放大消掉（scanBlocks 全量扫描结束不再全量落盘）。
   * 不传 / 传空 = 原行为：遍历全部分片（编辑回调等拿不到具体文件时用）。
   */
  private async dualWriteShards(cache: BlocksCache, onlyFiles?: Set<string>): Promise<void> {
    for (const fp of Object.keys(cache.files)) {
      if (onlyFiles && !onlyFiles.has(fp)) continue;
      const shard = this.buildShardForFile(fp);
      if (shard) {
        await this.blockStore.saveShard(shard);
      } else {
        await this.blockStore.removeFile(fp);
      }
    }
    // 脏文件若已没有任何块，buildBlocksCache 不会给它建 files 项，上面的循环就跳过它；
    // 不在这里删旧分片，重启合并分片时删掉的块会「复活」，看起来像缓存把正文覆盖了。
    if (onlyFiles) {
      for (const fp of onlyFiles) {
        if (!cache.files[fp]) await this.blockStore.removeFile(fp);
      }
    } else {
      // 全量写盘：顺手清掉「cache.files 已没有、但盘上还留着」的孤儿分片。
      // 否则删空/移空的文件重启后旧分片又被合并回来（块"复活"）。
      await this.blockStore.removeOrphanShards(Object.keys(cache.files));
    }
  }

  /**
   * H1（2026-10-14）：只写脏分片。内存缓存整体更新后，仅将 dirtyFiles 涉及的独立分片落盘
   * （O(脏文件数)，而非 O(全部文件数)）。分片模式：只重写 dirtyFiles 的分片；
   * 非分片模式：无法增量，退回整量写单体。读取以分片为准，故单体滞后不影响正确性。
   */
  async saveBlocksCacheDirty(cache: BlocksCache, dirtyFiles: Set<string>): Promise<void> {
    this.invalidateMergedBlocks();
    this.memoryCache.setBlocksCache(cache);
    if (this.useShards) {
      await this.dualWriteShards(cache, dirtyFiles);
    } else {
      await this.writeMonolith(cache);
    }
  }

  /**
   * 分片模式下，单体仅作回滚基线：不再每次保存重写单体，
   * 改为周期惰性同步 + 退出时落盘（shutdown），消除同步盘锁冲突。
   *
   * H9（2026-10-15）两处收紧（实测桌面库单体 286KB / 331 blocks，并非 13MB）：
   * ① 周期 5min → 15min：基线本就允许滞后，少写两次就是少两次同步盘冲突机会；
   * ② 内容签名未变则整周期跳过：无编辑时不再每 15min 白写一遍 286KB。
   */
  private startMonolithSync(): void {
    if (this.monolithSyncTimer !== null) return;
    this.monolithSyncTimer = window.setInterval(() => {
      void (async () => {
        try {
          // 仅当单体已存在时才惰性刷新（作为回滚基线）；
          // 若迁移时已删除 blocks-cache.json 则不重建，避免大库每周期重写。
          const bcPath = this.fileWriter.getCacheFilePath(FILE_BLOCKS_CACHE)
          const exists = this.plugin && this.plugin.app?.vault?.adapter?.exists
            ? await this.plugin.app.vault.adapter.exists(bcPath)
            : true;
          if (!exists) return;
          const cache = this.memoryCache.getBlocksCache();
          if (!cache) return;
          // 签名 = 最后更新时间 + 块数 + 块 id 指纹；与上次一致说明这期间没有任何变更
          const sig = `${cache.lastUpdated}|${Object.keys(cache.blocks).length}|${Object.keys(cache.files).length}`;
          if (sig === this.lastMonolithSignature) return;
          await this.writeMonolith(cache);
          this.lastMonolithSignature = sig;
        } catch (e) {
          /* 同步盘锁定时静默，下个周期重试 */
          swallow('cache/cacheManager:silent', e)
        }
      })();
    }, MONOLITH_SYNC_INTERVAL_MS);
  }

  private stopMonolithSync(): void {
    if (this.monolithSyncTimer !== null) {
      window.clearInterval(this.monolithSyncTimer);
      this.monolithSyncTimer = null;
    }
  }

  /**
   * 获取默认 blocks-cache
   */
  getDefaultBlocksCache(): BlocksCache {
    return {
      version: BLOCKS_CACHE_VERSION,
      lastUpdated: Date.now(),
      files: {},
      blocks: {}
    };
  }

  /**
   * 更新单个块（使用 LRU + 缓冲）
   */
  async updateCachedBlock(block: CachedBlock): Promise<void> {
    this.invalidateMergedBlocks();

    // 添加到写入缓冲
    this.blocksBuffer.set(block.id, block);
    this.scheduleBlocksFlush();
  }

  /**
   * 批量更新块（使用 LRU + 缓冲）
   */
  async updateCachedBlocks(blocks: CachedBlock[]): Promise<void> {
    this.invalidateMergedBlocks();

    for (const block of blocks) {
      this.blocksBuffer.set(block.id, block);
    }
    
    this.scheduleBlocksFlush();
  }

  /**
   * 从内存缓存获取块（blockLRU 冗余层已移除，统一走 memoryCache）
   */
  getCachedBlock(blockId: string): CachedBlock | undefined {
    return this.memoryCache.getCachedBlock(blockId);
  }

  /**
   * 检查块是否存在（统一走 memoryCache）
   */
  hasCachedBlock(blockId: string): boolean {
    return this.memoryCache.getCachedBlock(blockId) !== undefined;
  }

  /**
   * 安排缓冲刷新（最大 3 秒强制刷盘，防止高频更新时永不写入）
   */
  private scheduleBlocksFlush(): void {
    if (this.blocksBufferTimer) return; // 已有定时器则累积，不重置
    this.blocksBufferTimer = setTimeout(async () => {
      this.blocksBufferTimer = null;
      await this.flushBlocksBuffer();
    }, this.BLOCKS_BUFFER_DEBOUNCE);
    // 安全兜底：3 秒后无论如何都要刷盘
    if (!this.blocksBufferMaxTimer) {
      this.blocksBufferMaxTimer = setTimeout(async () => {
        this.blocksBufferMaxTimer = null;
        if (this.blocksBufferTimer) { clearTimeout(this.blocksBufferTimer); this.blocksBufferTimer = null; }
        await this.flushBlocksBuffer();
      }, 3000);
    }
  }

  /**
   * 刷新块缓冲到磁盘（直接写入，跳过 writeFile 的二次防抖）
   */
  private async flushBlocksBuffer(): Promise<void> {
    if (this.blocksBuffer.size === 0) return;
    
    const blocksToFlush = new Map(this.blocksBuffer);
    this.blocksBuffer.clear();
    
    let cache = this.memoryCache.getBlocksCache();
    if (!cache) {
      cache = this.getDefaultBlocksCache();
    }

    const touchedFiles = new Set<string>();
    for (const block of blocksToFlush.values()) {
      cache.blocks[block.id] = block;

      // 块被移动/复制后，旧文件的 files 记录里还挂着这个 id；不摘掉会同时写进两个分片，
      // 重启合并时分片顺序不确定 → 同一 id 指向哪个文件随机。空记录直接删，旧分片才会被清掉。
      for (const [fp, rec] of Object.entries(cache.files)) {
        if (fp === block.filePath) continue;
        const idx = rec.blockIds.indexOf(block.id);
        if (idx < 0) continue;
        rec.blockIds.splice(idx, 1);
        touchedFiles.add(fp);
        if (rec.blockIds.length === 0) delete cache.files[fp];
      }

      touchedFiles.add(block.filePath);

      if (!cache.files[block.filePath]) {
        cache.files[block.filePath] = {
          mtime: block.updatedAt,
          blockIds: []
        };
      }
      if (!cache.files[block.filePath].blockIds.includes(block.id)) {
        cache.files[block.filePath].blockIds.push(block.id);
      }
    }
    
    cache.lastUpdated = Date.now();

    this.memoryCache.setBlocksCache(cache);
    // 只写本次缓冲涉及的文件的独立分片（O(改动文件数)），不再全量重写所有分片。
    // 原 dualWriteShards(cache) 遍历每个文件逐一写盘——编辑 1 块即重写全部 N 个分片，
    // 是文件众多库里的真实性能瓶颈；此处只重算 touchedFiles，其余分片保持上次状态（内存它们也没变）。
    for (const fp of touchedFiles) {
      const shard = this.buildShardForFile(fp);
      if (shard) await this.blockStore.saveShard(shard);
      else await this.blockStore.removeFile(fp);
    }
  }

  /**
   * 强制刷新所有缓冲
   */
  async flushAllBuffers(): Promise<void> {
    if (this.blocksBufferTimer) { clearTimeout(this.blocksBufferTimer); this.blocksBufferTimer = null; }
    if (this.blocksBufferMaxTimer) { clearTimeout(this.blocksBufferMaxTimer); this.blocksBufferMaxTimer = null; }
    if (this.dynamicDataSaveTimer) { clearTimeout(this.dynamicDataSaveTimer); this.dynamicDataSaveTimer = null; }
    await this.flushBlocksBuffer();
    const data = this.memoryCache.getDynamicData();
    if (data) {
      await this.saveDynamicData(data);
    }
  }

  /**
   * 获取缓冲中的待写入数量
   */
  getPendingWriteCount(): number {
    return this.blocksBuffer.size;
  }

  /**
   * 安排动态数据保存（防抖）
   */
  private scheduleDynamicDataSave(): void {
    if (this.dynamicDataSaveTimer) {
      clearTimeout(this.dynamicDataSaveTimer);
    }
    this.dynamicDataSaveTimer = setTimeout(async () => {
      this.dynamicDataSaveTimer = null;
      const data = this.memoryCache.getDynamicData();
      if (data) {
        await this.saveDynamicData(data);
      }
    }, 1000);
  }

  /**
   * 删除块（清除 LRU 缓存）
   */
  async deleteCachedBlock(blockId: string): Promise<void> {
    this.invalidateMergedBlocks();

    const cache = this.memoryCache.getBlocksCache();
    if (!cache) return;

    const block = cache.blocks[blockId];
    if (block) {
      // 从文件记录中移除
      const fileRecord = cache.files[block.filePath];
      if (fileRecord) {
        fileRecord.blockIds = fileRecord.blockIds.filter(id => id !== blockId);
        if (fileRecord.blockIds.length === 0) {
          delete cache.files[block.filePath];
        }
      }

      // 删除块
      delete cache.blocks[blockId];
      cache.lastUpdated = Date.now();
      // 只重写该文件分片（blockIds 为空时自动移除分片），消除全量重写所有分片的开销
      await this.saveShardForPath(block.filePath);

      // 清理该块的动态数据（日记/履历/评分），避免动态缓存无限膨胀与隐私残留
      const dynamicData = this.memoryCache.getDynamicData();
      if (dynamicData && dynamicData.blocks[blockId]) {
        delete dynamicData.blocks[blockId];
        await this.saveDynamicData(dynamicData);
      }
    }
  }

  /**
   * 批量删除指定文件的所有块缓存（文件被删除时调用）
   */
  async removeBlocksByFile(filePath: string): Promise<number> {
    const cache = this.memoryCache.getBlocksCache();
    if (!cache) return 0;

    const fileRecord = cache.files[filePath];
    if (!fileRecord) return 0;

    const removedIds: string[] = [];
    for (const blockId of fileRecord.blockIds) {
      // 清除缓存数据
      delete cache.blocks[blockId];
      removedIds.push(blockId);
    }

    delete cache.files[filePath];
    cache.lastUpdated = Date.now();
    // Step4：仅删该文件分片，跳过 13MB 旧单体整量重写（内存已就地更新；其余分片不受影响）
    await this.blockStore.removeFile(filePath);

    // 清理动态数据
    const dynamicData = this.memoryCache.getDynamicData();
    if (dynamicData) {
      for (const id of removedIds) {
        delete dynamicData.blocks[id];
      }
      await this.saveDynamicData(dynamicData);
    }

    return removedIds.length;
  }

  /**
   * 更新所有块的文件路径（文件重命名时调用）
   */
  async updateBlockFilePath(oldPath: string, newPath: string): Promise<number> {
    const cache = this.memoryCache.getBlocksCache();
    if (!cache) return 0;

    const fileRecord = cache.files[oldPath];
    if (!fileRecord) return 0;

    // 更新 filePath 字段
    let updated = 0;
    const newName = newPath.split('/').pop() || newPath;
    for (const blockId of fileRecord.blockIds) {
      const block = cache.blocks[blockId];
      if (block) {
        block.filePath = newPath;
        // BUG 修复：原实现只改 filePath 却漏改 fileName，导致文件重命名后
        // 卡片/列表上显示的「来源文件名」仍是旧名，与 filePath 自相矛盾，
        // 按文件名排序、按文件分组、搜索命中都会跟着错。
        block.fileName = newName;
        this.invalidateMergedBlocks();
        updated++;
      }
    }

    // 更新 files 索引
    cache.files[newPath] = fileRecord;
    delete cache.files[oldPath];
    // Step4：真·O(1) 改名——只写新文件分片 + 删旧分片，跳过 13MB 旧单体整量重写
    await this.blockStore.removeFile(oldPath);
    cache.lastUpdated = Date.now();
    await this.saveShardForPath(newPath);

    return updated;
  }

  // ==================== dynamic-data ====================

  /**
   * 加载动态数据
   */
  private async loadDynamicData(): Promise<DynamicData | null> {
    const filePath = this.fileWriter.getCacheFilePath(FILE_DYNAMIC_DATA);
    const data = await this.fileWriter.readJSON<DynamicData>(filePath);
    if (data) {
      if (!data.deletedBlocks) {
        data.deletedBlocks = [];
      }
      return data;
    }

    // 向后兼容：从旧格式迁移
    return this.migrateDynamicDataFromOld();
  }

  /**
   * 保存动态数据（兼容旧方式）
   */
  async saveDynamicData(data: DynamicData): Promise<void> {
    const filePath = this.fileWriter.getCacheFilePath(FILE_DYNAMIC_DATA);
    this.memoryCache.setDynamicData(data);
    await this.fileWriter.writeFile(filePath, data);
  }

  /**
   * 读取动态数据快照（导出/备份用）。内存无则回默认结构，绝不返回 null。
   */
  getDynamicDataForExport(): DynamicData {
    return this.memoryCache.getDynamicData() || this.getDefaultDynamicData();
  }

  /**
   * 获取默认动态数据
   */
  getDefaultDynamicData(): DynamicData {
    return {
      version: DYNAMIC_DATA_VERSION,
      blocks: {},
      deletedBlocks: [],
      stats: {
        totalViews: 0,
        lastOpened: Date.now()
      }
    };
  }

  /**
   * 更新块元数据
   */
  async updateBlockMeta(blockId: string, meta: Partial<BlockMeta>): Promise<void> {
    this.invalidateMergedBlocks();

    // 分片机制已移除，统一走「内存缓存 + dynamic-data.json」路径
    let data = this.memoryCache.getDynamicData();
    if (!data) {
      data = this.getDefaultDynamicData();
    }

    const existingMeta = data.blocks[blockId] || {
      copiedCount: 0,
      lastCopiedAt: null,
      isFavorite: false,
      isStar: false,
      planToCite: false,
      lastAccessedAt: null
    };

    const merged: BlockMeta = { ...existingMeta, ...meta };
    // lifeEvents 为高频率追加数组，写入动态缓存前裁剪，避免 dynamic-data.json 无限膨胀
    if (merged.lifeEvents && merged.lifeEvents.length > MAX_LIFE_EVENTS) {
      merged.lifeEvents = merged.lifeEvents.slice(-MAX_LIFE_EVENTS);
    }
    data.blocks[blockId] = merged;
    this.memoryCache.setBlockMeta(blockId, merged);

    await this.saveDynamicData(data);
  }

  /**
   * 获取块元数据
   */
  getBlockMeta(blockId: string): BlockMeta {
    const meta = this.memoryCache.getBlockMeta(blockId);
    if (meta) return meta;

    return {
      copiedCount: 0,
      lastCopiedAt: null,
      isFavorite: false,
      isStar: false,
      planToCite: false,
      lastAccessedAt: null,
      userRating: undefined
    };
  }

  /**
   * 获取「静态缓存 + 动态元数据」合并后的块列表（记忆化）。
   * 仅在底层 blocks / meta 发生变更时重建，避免每次调用全量 O(N) 聚合。
   *
   * ⚠️ 关于 useViewMemo 分支的取舍（原注释「返回记忆化副本，不会污染缓存」与代码行为矛盾）：
   *  - 未开启时返回**浅拷贝**：调用方就地 sort/filter 不会污染缓存（安全，但每次新数组会触发下游 useMemo 重算）。
   *  - 开启时返回**缓存数组本身**（共享引用）：这是「稳定引用、跳过下游重算」的必要条件，
   *    代价是调用方若就地 sort/filter 会**永久污染共享缓存**（失效只在块变更时触发）。
   * 调用方取用本方法时：开启视图记忆化后**禁止就地修改**返回数组，需先自行 [...copy]。
   */
  getMergedBlocks(): HighlightBlock[] {
    if (this.mergedBlocksCache) {
      // 大库优化：开启视图记忆化时返回稳定引用，避免每次调用产生新数组触发下游 useMemo 重算
      if (this.useViewMemo) return this.mergedBlocksCache
      return [...this.mergedBlocksCache];
    }

    const cachedBlocks = this.memoryCache.getAllCachedBlocks();
    const blocks: HighlightBlock[] = [];
    for (const cached of cachedBlocks) {
      const meta = this.getBlockMeta(cached.id);
      blocks.push(normalizeHighlightBlock({
        ...cached,
        note: cached.note || '',
        referenceCount: 0,
        copiedCount: meta.copiedCount,
        lastCopiedAt: meta.lastCopiedAt,
        isFavorite: meta.isFavorite,
        isStar: meta.isStar,
        lastAccessedAt: meta.lastAccessedAt,
        userRating: meta.userRating as UserRating | undefined,
        cardStatus: meta.cardStatus,
        planToCite: meta.planToCite,
        pendingRecycle: meta.pendingRecycle,
        diary: meta.diary,
        lifeEvents: meta.lifeEvents,
        fileModifiedAt: cached.fileModifiedAt || Date.now()
      }));
    }

    this.mergedBlocksCache = blocks;
    return [...this.mergedBlocksCache];
  }

  /** 使合并块列表记忆化失效（任意 blocks/meta 变更后调用） */
  private invalidateMergedBlocks(): void {
    this.mergedBlocksCache = null;
  }

  // ==================== 视图缓存 ====================



  /**
   * 暴露底层原子写实例，供 analyticsStorage 复用同一把 writer，
   * 使 analytics-data.json 在 shutdown() 时随 flushAll() 一起刷盘。
   */
  getFileWriter(): AtomicFileWriter {
    return this.fileWriter;
  }



  // ==================== 增量扫描 ====================



  // ==================== 归档功能 ====================

  // ==================== 孤儿数据清理 ====================

  /**
   * 清理孤儿动态数据
   */
  async cleanupOrphanData(): Promise<{ removed: number; viewsCleaned: number }> {
    const blocksCache = this.memoryCache.getBlocksCache();
    if (!blocksCache) return { removed: 0, viewsCleaned: 0 };

    const existingIds = new Set(Object.keys(blocksCache.blocks));
    let removedCount = 0;
    let viewsCleaned = 0;

    const dynamicData = this.memoryCache.getDynamicData();
    if (!dynamicData) return { removed: 0, viewsCleaned: 0 };

    for (const id of Object.keys(dynamicData.blocks)) {
      if (!existingIds.has(id)) {
        delete dynamicData.blocks[id];
        removedCount++;
      }
    }

    if (removedCount > 0) {
      await this.saveDynamicData(dynamicData);
      this.invalidateMergedBlocks();
    }



    return { removed: removedCount, viewsCleaned };
  }



  // ==================== 迁移相关 ====================

  /**
   * 执行完整的迁移流程（从旧 plugin data.json 迁移到独立缓存文件）
   * 注意：不再 rename 旧 data.json，因为其中可能包含 storage.ts 的 settings 数据
   */
  async migrateFromOldPlugin(app: App): Promise<boolean> {
    if (!await this.needsMigration()) {
      return false;
    }

    try {
      const oldData = await this.plugin.loadData();
      if (!oldData) return false;

      // 不再 rename 旧 data.json — 它包含 settings/scanRecords 等重要数据
      const oldBlockData = oldData['highlight-blocks-data'] || oldData.blocks || {};
      const newData: DynamicData = {
        version: DYNAMIC_DATA_VERSION,
        blocks: {},
        deletedBlocks: [],
        stats: {
          totalViews: oldData['totalViews'] || 0,
          lastOpened: Date.now()
        }
      };

      for (const [id, block] of Object.entries(oldBlockData as Record<string, any>)) {
        newData.blocks[id] = {
          copiedCount: block.copiedCount || 0,
          lastCopiedAt: block.lastCopiedAt || null,
          isFavorite: block.isFavorite || false,
          lastAccessedAt: block.lastAccessedAt || null,
          userRating: block.userRating,
          diary: block.diary,
          lifeEvents: block.lifeEvents
        };
      }

      // 写入新的独立缓存文件 (dynamic-data.json)
      await this.saveDynamicData(newData);

      return true;
    } catch (error) {
      console.error('[Cache] 迁移失败:', error);
      return false;
    }
  }

  /**
   * 从旧 data.json 迁移动态数据（向后兼容读取）
   */
  private async migrateDynamicDataFromOld(): Promise<DynamicData | null> {
    try {
      const oldData = await this.plugin.loadData();
      if (!oldData) return null;

      const oldBlockData = oldData['highlight-blocks-data'];
      if (!oldBlockData) return null;

      const newData: DynamicData = {
        version: DYNAMIC_DATA_VERSION,
        blocks: {},
        deletedBlocks: [],
        stats: {
          totalViews: oldData['totalViews'] || 0,
          lastOpened: Date.now()
        }
      };

      for (const [id, block] of Object.entries(oldBlockData as Record<string, any>)) {
        newData.blocks[id] = {
          copiedCount: block.copiedCount || 0,
          lastCopiedAt: block.lastCopiedAt || null,
          isFavorite: block.isFavorite || false,
          lastAccessedAt: block.lastAccessedAt || null,
          userRating: block.userRating,
          diary: block.diary,
          lifeEvents: block.lifeEvents
        };
      }

      // 迁移完成后持久化到新文件
      await this.saveDynamicData(newData);
      return newData;
    } catch (error) {
      console.error('[Cache] 迁移旧数据失败:', error);
      return null;
    }
  }

  /**
   * 检查是否需要迁移：dynamic-data.json 不存在且旧 data.json 有块数据
   */
  async needsMigration(): Promise<boolean> {
    const newDataPath = this.fileWriter.getCacheFilePath(FILE_DYNAMIC_DATA);
    if (await this.fileWriter.exists(newDataPath)) return false;
    return await this.hasOldFormatData();
  }

  /**
   * 检测是否存在旧格式数据（plugin data.json 中的块动态数据）
   */
  private async hasOldFormatData(): Promise<boolean> {
    const oldData = await this.plugin.loadData();
    if (!oldData) return false;

    return !!(
      oldData['highlight-blocks-settings'] ||
      oldData['highlight-blocks-index'] ||
      oldData['highlight-blocks-scan-records'] ||
      oldData['highlight-blocks-data']
    );
  }

  // ==================== 其他 ====================

  /**
   * 获取内存缓存
   */
  getMemoryCache(): MemoryCacheLayer {
    return this.memoryCache;
  }

  /**
   * 刷新所有待写入
   */
  async flush(): Promise<void> {
    await this.fileWriter.flushAll();
  }

  /**
   * 关闭缓存系统
   */
  async shutdown(): Promise<void> {
    if (this.blocksBufferTimer) { clearTimeout(this.blocksBufferTimer); this.blocksBufferTimer = null; }
    if (this.blocksBufferMaxTimer) { clearTimeout(this.blocksBufferMaxTimer); this.blocksBufferMaxTimer = null; }
    if (this.dynamicDataSaveTimer) { clearTimeout(this.dynamicDataSaveTimer); this.dynamicDataSaveTimer = null; }
    this.stopMonolithSync();
    // 冲刷所有缓冲（含未落盘的块编辑，避免退出时丢最近改动）
    await this.flushAllBuffers();
    // 使用分片时，退出前把单体同步为当前快照，保证回滚基线有效
    if (this.useShards) {
      const cache = this.memoryCache.getBlocksCache();
      if (cache) await this.writeMonolith(cache);
    }
    await this.flush();
    this.memoryCache.clear();
  }

  /**
   * 运行时切换分片开关（设置页调用）。
   * 开启且无分片时把现有单体迁移为分片；已有的分片始终沿用（保证不丢数据）。
   */
  /**
   * 运行时切换视图级记忆化开关（设置页调用，默认关闭）。
   * 开启后 getMergedBlocks 在缓存有效时返回同一引用，减少大库视图级重算。
   */
  setViewMemoEnabled(value: boolean): void {
    this.useViewMemo = !!value
    this.invalidateMergedBlocks()
  }

  async setShardingEnabled(value: boolean): Promise<void> {
    const monolith = this.memoryCache.getBlocksCache();
    const shardsExist = await this.blockStore.exists();
    if (value && !shardsExist && monolith) {
      await this.migrateMonolithToShards(monolith);
    }
    // 已有分片时沿用，避免读到冻结单体丢数据
    this.useShards = value || shardsExist;
    // 分片开关变化：启动/停止惰性单体同步定时器
    if (this.useShards) this.startMonolithSync(); else this.stopMonolithSync();
    // 立即同步一次，使切换后的落盘目标正确
    const cache = this.memoryCache.getBlocksCache();
    if (cache) await this.saveBlocksCache(cache);
  }

  // ==================== 缓存校对 ====================

  /**
   * 校对缓存与实际数据
   */
  async validateCache(app: App, memoryMeta?: Record<string, any>): Promise<ValidationReport> {
    const startTime = Date.now();
    
    const report: ValidationReport = {
      totalIssues: 0,
      orphanBlocks: [],
      missingBlocks: [],
      mismatchBlocks: [],
      missingFiles: [],
      orphanMeta: [],
      duplicateBlocks: [],
      metaIssues: [],
      cacheBlockCount: 0,
      actualBlockCount: 0,
      scanDuration: 0,
      issues: []
    };

    const cache = this.memoryCache.getBlocksCache();
    if (!cache) {
      report.issues.push({
        type: 'mismatch',
        description: '缓存文件不存在或无法读取'
      });
      report.totalIssues = 1;
      return report;
    }

    report.cacheBlockCount = Object.keys(cache.blocks).length;

    const cacheBlockIds = new Set(Object.keys(cache.blocks));
    const cacheFilePaths = new Set(Object.keys(cache.files));

    const actualBlocks: HighlightBlock[] = [];
    const files = app.vault.getMarkdownFiles();

    const idFiles: Record<string, string[]> = {}
    for (const file of files) {
      const blocks = await scanFileForBlocks(app, file, {});
      for (const b of blocks) {
        actualBlocks.push(b);
        const p = file.path.replace(/\\/g, '/');
        (idFiles[b.id] = idFiles[b.id] || []).push(p);
      }
    }

    report.actualBlockCount = actualBlocks.length;
    const actualBlockIds = new Set(actualBlocks.map(b => b.id));
    const actualFilePaths = new Set(files.map(f => f.path.replace(/\\/g, '/')));

    for (const blockId of cacheBlockIds) {
      if (!actualBlockIds.has(blockId)) {
        report.orphanBlocks.push(blockId);
        const block = cache.blocks[blockId];
        report.issues.push({
          type: 'orphan',
          blockId,
          filePath: block?.filePath,
          description: `缓存中存在但实际不存在的块: ${blockId}`
        });
      } else {
        const cacheBlock = cache.blocks[blockId];
        const actualBlock = actualBlocks.find(b => b.id === blockId);
        if (actualBlock && cacheBlock) {
          if (cacheBlock.content !== actualBlock.content) {
            report.mismatchBlocks.push({
              id: blockId,
              field: 'content',
              expected: actualBlock.content.substring(0, 50),
              actual: cacheBlock.content.substring(0, 50)
            });
            report.issues.push({
              type: 'mismatch',
              blockId,
              description: `块内容不匹配: ${blockId}`
            });
          }
          if (cacheBlock.title !== actualBlock.title) {
            report.mismatchBlocks.push({
              id: blockId,
              field: 'title',
              expected: actualBlock.title || '',
              actual: cacheBlock.title || ''
            });
            report.issues.push({
              type: 'mismatch',
              blockId,
              description: `块标题不匹配: ${blockId}`
            });
          }
          if (JSON.stringify(cacheBlock.tags) !== JSON.stringify(actualBlock.tags)) {
            report.mismatchBlocks.push({
              id: blockId,
              field: 'tags',
              expected: JSON.stringify(actualBlock.tags),
              actual: JSON.stringify(cacheBlock.tags)
            });
            report.issues.push({
              type: 'mismatch',
              blockId,
              description: `块标签不匹配: ${blockId}`
            });
          }
        }
      }
    }

    for (const blockId of actualBlockIds) {
      if (!cacheBlockIds.has(blockId)) {
        const block = actualBlocks.find(b => b.id === blockId);
        report.missingBlocks.push(blockId);
        report.issues.push({
          type: 'missing',
          blockId,
          filePath: block?.filePath,
          description: `实际存在但缓存中缺失的块: ${blockId}`
        });
      }
    }

    for (const filePath of cacheFilePaths) {
      if (!actualFilePaths.has(filePath)) {
        report.missingFiles.push(filePath);
        report.issues.push({
          type: 'file-missing',
          filePath,
          description: `缓存中引用的文件不存在: ${filePath}`
        });
      }
    }

    const dynamicData = this.memoryCache.getDynamicData();
    if (dynamicData) {
      for (const metaId of Object.keys(dynamicData.blocks)) {
        if (!cacheBlockIds.has(metaId)) {
          report.orphanMeta.push(metaId);
          report.issues.push({
            type: 'meta-orphan',
            blockId: metaId,
            description: `动态元数据中存在但缓存中缺失的块: ${metaId}`
          });
        }
      }
    }

    // ===== 重复 ID 检测（同一 id 出现在多个文件，缓存会静默互相覆盖）=====
    for (const id of Object.keys(idFiles)) {
      if (idFiles[id].length > 1) {
        report.duplicateBlocks.push({ id, files: idFiles[id] });
        report.issues.push({
          type: 'duplicate',
          blockId: id,
          description: `检测到重复 ID「${id}」，出现在 ${idFiles[id].length} 个文件：${idFiles[id].join('、')}`
        });
      }
    }

    // ===== 元数据一致性校验（复习排程字段）=====
    if (memoryMeta) {
      for (const id of Object.keys(memoryMeta)) {
        const m = memoryMeta[id] as any;
        if (!m || typeof m !== 'object') {
          report.metaIssues.push({ id, issue: '元数据缺失/格式错误' });
          report.issues.push({ type: 'meta', blockId: id, description: `元数据缺失/格式错误: ${id}` });
          continue;
        }
        const pushMeta = (issue: string) => {
          report.metaIssues.push({ id, issue });
          report.issues.push({ type: 'meta', blockId: id, description: `元数据异常(${issue}): ${id}` });
        };
        if (typeof m.reviewCount !== 'number' || isNaN(m.reviewCount) || m.reviewCount < 0) pushMeta('reviewCount 非法');
        if ('nextReview' in m && (typeof m.nextReview !== 'number' || isNaN(m.nextReview) || m.nextReview <= 0)) pushMeta('nextReview 非法');
        if ('fsrsStability' in m && m.fsrsStability !== undefined && (typeof m.fsrsStability !== 'number' || isNaN(m.fsrsStability) || m.fsrsStability <= 0)) pushMeta('fsrsStability 非法(须>0)');
        if ('fsrsDifficulty' in m && m.fsrsDifficulty !== undefined && (typeof m.fsrsDifficulty !== 'number' || isNaN(m.fsrsDifficulty) || m.fsrsDifficulty < 0 || m.fsrsDifficulty > 1)) pushMeta('fsrsDifficulty 超出[0,1]');
        if (typeof m.lastReview === 'number' && typeof m.nextReview === 'number' && !isNaN(m.lastReview) && !isNaN(m.nextReview) && m.nextReview <= m.lastReview) pushMeta('排程倒置(nextReview≤lastReview)');
      }
    }

    report.totalIssues = report.issues.length;
    report.scanDuration = Date.now() - startTime;

    return report;
  }

  /**
   * 修复缓存问题
   */
  async fixCache(app: App, report: ValidationReport): Promise<{ fixed: number; errors: string[] }> {
    const errors: string[] = [];
    let fixed = 0;

    try {
      const cache = this.memoryCache.getBlocksCache();
      if (!cache) {
        errors.push('无法获取缓存数据');
        return { fixed: 0, errors };
      }

      for (const orphanId of report.orphanBlocks) {
        try {
          await this.deleteCachedBlock(orphanId);
          fixed++;
        } catch (e) {
          errors.push(`删除孤儿块失败: ${orphanId}`);
        }
      }

      for (const missingId of report.missingBlocks) {
        try {
          const files = app.vault.getMarkdownFiles();
          for (const file of files) {
            const blocks = await scanFileForBlocks(app, file, {});
            const block = blocks.find(b => b.id === missingId);
            if (block) {
              await this.updateCachedBlock({
                id: block.id,
                content: block.content,
                title: block.title,
                titleAuto: block.titleAuto,
                tags: block.tags,
                theme: block.theme,
                filePath: block.filePath,
                fileName: block.fileName,
                lineNumber: block.lineNumber,
                createdAt: block.createdAt,
                updatedAt: block.updatedAt,
                fileModifiedAt: block.fileModifiedAt,
                note: block.note
              });
              fixed++;
              break;
            }
          }
        } catch (e) {
          errors.push(`添加缺失块失败: ${missingId}`);
        }
      }

      for (const mismatch of report.mismatchBlocks) {
        try {
          const files = app.vault.getMarkdownFiles();
          for (const file of files) {
            const blocks = await scanFileForBlocks(app, file, {});
            const block = blocks.find(b => b.id === mismatch.id);
            if (block) {
              await this.updateCachedBlock({
                id: block.id,
                content: block.content,
                title: block.title,
                titleAuto: block.titleAuto,
                tags: block.tags,
                theme: block.theme,
                filePath: block.filePath,
                fileName: block.fileName,
                lineNumber: block.lineNumber,
                createdAt: block.createdAt,
                updatedAt: block.updatedAt,
                fileModifiedAt: block.fileModifiedAt,
                note: block.note
              });
              fixed++;
              break;
            }
          }
        } catch (e) {
          errors.push(`修复不匹配块失败: ${mismatch.id}`);
        }
      }

      for (const filePath of report.missingFiles) {
        try {
          await this.removeBlocksByFile(filePath);
          fixed++;
        } catch (e) {
          errors.push(`清理缺失文件缓存失败: ${filePath}`);
        }
      }

      await this.cleanupOrphanData();

      await this.flushAllBuffers();

    } catch (e) {
      errors.push(`修复过程出错: ${e}`);
    }

    return { fixed, errors };
  }

  /**
   * 重置整个缓存（重新扫描所有文件）
   */
  addDeletedBlock(record: DeletedBlockRecord): void {
    const data = this.memoryCache.getDynamicData() || this.getDefaultDynamicData();
    if (!data.deletedBlocks) {
      data.deletedBlocks = [];
    }
    
    data.deletedBlocks.unshift(record);
    
    const MAX_DELETED_BLOCKS = 50;
    if (data.deletedBlocks.length > MAX_DELETED_BLOCKS) {
      data.deletedBlocks = data.deletedBlocks.slice(0, MAX_DELETED_BLOCKS);
    }
    
    this.memoryCache.setDynamicData(data);
    this.scheduleDynamicDataSave();
  }

  getDeletedBlocks(): DeletedBlockRecord[] {
    const data = this.memoryCache.getDynamicData();
    return data?.deletedBlocks || [];
  }

  cleanOldDeletedBlocks(maxAgeDays: number = 30): number {
    const data = this.memoryCache.getDynamicData();
    if (!data?.deletedBlocks || data.deletedBlocks.length === 0) {
      return 0;
    }
    
    const maxAge = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    const beforeCount = data.deletedBlocks.length;
    data.deletedBlocks = data.deletedBlocks.filter(r => r.deletedAt > maxAge);
    const cleaned = beforeCount - data.deletedBlocks.length;
    
    if (cleaned > 0) {
      this.memoryCache.setDynamicData(data);
      this.scheduleDynamicDataSave();
    }
    
    return cleaned;
  }

  async resetCache(app: App): Promise<{ rebuilt: number; errors: string[] }> {
    const errors: string[] = [];
    
    try {
      await this.shutdown();
      
      const newCache = this.getDefaultBlocksCache();
      const newDynamicData = this.getDefaultDynamicData();

      const files = app.vault.getMarkdownFiles();
      let rebuilt = 0;

      for (const file of files) {
        try {
          const blocks = await scanFileForBlocks(app, file, {});
          
          for (const block of blocks) {
            newCache.blocks[block.id] = {
              id: block.id,
              content: block.content,
              title: block.title,
              titleAuto: block.titleAuto,
              tags: block.tags,
              theme: block.theme,
              filePath: block.filePath,
              fileName: block.fileName,
              lineNumber: block.lineNumber,
              createdAt: block.createdAt,
              updatedAt: block.updatedAt,
              fileModifiedAt: block.fileModifiedAt,
              note: block.note
            };

            const normalizedPath = normalizePath(file.path);
            if (!newCache.files[normalizedPath]) {
              newCache.files[normalizedPath] = {
                mtime: file.stat.mtime,
                blockIds: []
              };
            }
            if (!newCache.files[normalizedPath].blockIds.includes(block.id)) {
              newCache.files[normalizedPath].blockIds.push(block.id);
            }

            rebuilt++;
          }
        } catch (e) {
          errors.push(`扫描文件失败: ${file.path}`);
        }
      }

      newCache.lastUpdated = Date.now();
      await this.saveBlocksCache(newCache);
      await this.saveDynamicData(newDynamicData);

      await this.initialize();

      return { rebuilt, errors };
    } catch (e) {
      errors.push(`重置缓存失败: ${e}`);
      return { rebuilt: 0, errors };
    }
  }
}
