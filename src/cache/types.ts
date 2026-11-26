import { CardStatus, DeletedBlockRecord, DiaryEntry, LifeEvent } from '../types'

// 缓存系统类型定义

// 静态块内容缓存
export interface BlocksCache {
  version: number;
  lastUpdated: number;
  files: Record<string, {
    mtime: number;
    blockIds: string[];
  }>;
  blocks: Record<string, CachedBlock>;
}

export interface CachedBlock {
  id: string;
  content: string;
  title?: string;
  /** title 是否为首行兜底的派生值（见 HighlightBlock.titleAuto）。必须随缓存往返，
   *  否则启动快路径读出的块会被误判成「用户设过标题」，治理/筛选统计失真。 */
  titleAuto?: boolean;
  tags: string[];
  theme?: string;
  filePath: string;
  fileName: string;
  lineNumber?: number;
  createdAt: number;
  updatedAt: number;
  note?: string;
  fileModifiedAt?: number;
}

// 动态数据（原 data.json 中的动态部分）
export interface DynamicData {
  version: string;
  blocks: Record<string, BlockMeta>;
  deletedBlocks: DeletedBlockRecord[];
  stats: {
    totalViews: number;
    lastOpened: number;
  };
}

export interface BlockMeta {
  copiedCount: number;
  lastCopiedAt: number | null;
  isFavorite: boolean;
  isStar?: boolean;
  lastAccessedAt: number | null;
  // 用户评分（1-3星）。纳入动态元数据，使启动快路径(getMergedBlocks)与扫描都能恢复，
  // 不再依赖 data.json highlight-blocks-data（评分只改 data.json、不改 markdown mtime，
  // 增量扫描会跳过未变文件导致评分丢失）。
  userRating?: number;
  // 卡片状态（C2）：显式设置的生命周期；未设置时由 core/inboxService 派生（老库零迁移）
  cardStatus?: CardStatus;
  // 计划引用（轻量级标记，用于随机漫游/卡片一键标记）
  planToCite?: boolean;
  // 待回收：人工排定的「未来可能删掉」标记（视图内块菜单打标，回收站「清理候选」里集中审）
  pendingRecycle?: boolean;
  // ===== 问题台（T7）：只存 dynamic-data，不写 markdown =====
  isQuestion?: boolean;
  solveState?: 'open' | 'answered' | 'dead';
  parentBlock?: string;
  branchState?: 'main' | 'branch';
  best?: boolean;
  signpost?: string;
  signpostViews?: number;
  /** 跨问题路标：指向另一个问题块的 id（2026-11-01） */
  signpostTo?: string;
  // 最后修改时间（与 BlockDynamicData 兼容）
  lastModifiedAt?: number;
  // 居民日记/履历：纳入动态元数据，使启动快路径与扫描都能恢复（同 userRating 思路），
  // 不再依赖 data.json highlight-blocks-data 且不受 markdown mtime 影响。
  // 注意：lifeEvents 为无上限数组，写入时由调用方裁剪（保留最近 MAX_LIFE_EVENTS 条）。
  diary?: DiaryEntry[];
  lifeEvents?: LifeEvent[];
}
