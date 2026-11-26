export interface BlockDynamicData {
  copiedCount: number;
  lastModifiedAt: number;
  lastCopiedAt?: number;
  isFavorite?: boolean;
  userRating?: number;
  planToCite?: boolean;
  /** 待回收（人工排定，不写进 markdown） */
  pendingRecycle?: boolean;
  /** 问题台（T7）：问题 / 答案 / 死胡同 / 主线分支 / 路标 */
  isQuestion?: boolean;
  solveState?: 'open' | 'answered' | 'dead';
  parentBlock?: string;
  branchState?: 'main' | 'branch';
  best?: boolean;
  signpost?: string;
  signpostViews?: number;
}

export interface PluginData {
  version: string;
  blocks: {
    [blockId: string]: BlockDynamicData;
  };
}

export interface DataStore {
  loadData(): Promise<unknown>;
  saveData(data: unknown): Promise<void>;
}
