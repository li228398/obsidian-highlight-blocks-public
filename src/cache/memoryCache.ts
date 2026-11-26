// 内存磁盘双层缓存
import { BlocksCache, DynamicData, CachedBlock, BlockMeta } from './types';

export class MemoryCacheLayer {
  private blocksCache: BlocksCache | null = null;
  private dynamicData: DynamicData | null = null;

  // 块ID到数据的快速索引
  private blockMetaCache: Map<string, BlockMeta> = new Map();

  constructor() {}

  /**
   * 设置/获取 blocks-cache
   */
  setBlocksCache(cache: BlocksCache): void {
    this.blocksCache = cache;
  }

  getBlocksCache(): BlocksCache | null {
    return this.blocksCache;
  }

  getCachedBlock(id: string): CachedBlock | undefined {
    return this.blocksCache?.blocks[id];
  }

  getAllCachedBlocks(): CachedBlock[] {
    return this.blocksCache ? Object.values(this.blocksCache.blocks) : [];
  }

  /**
   * 设置/获取 dynamic-data
   */
  setDynamicData(data: DynamicData): void {
    this.dynamicData = data;
    // 更新快速索引
    this.blockMetaCache.clear();
    for (const [id, meta] of Object.entries(data.blocks)) {
      this.blockMetaCache.set(id, meta);
    }
  }

  getDynamicData(): DynamicData | null {
    return this.dynamicData;
  }

  getBlockMeta(id: string): BlockMeta | undefined {
    return this.blockMetaCache.get(id);
  }

  setBlockMeta(id: string, meta: BlockMeta): void {
    this.blockMetaCache.set(id, meta);
    if (this.dynamicData) {
      this.dynamicData.blocks[id] = meta;
    }
  }

  /**
   * 清除所有缓存
   */
  clear(): void {
    this.blocksCache = null;
    this.dynamicData = null;
    this.blockMetaCache.clear();
  }
}
