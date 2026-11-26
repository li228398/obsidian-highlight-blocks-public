// 桩掉 core/storage，避免 jest 环境触碰 Obsidian 全局
jest.mock('../../src/core/storage', () => ({
  getCacheManager: () => undefined,
  initBlockStorage: jest.fn(),
  loadDataCached: jest.fn(),
  savePluginDataKey: jest.fn()
}));

import { BlockService } from '../../src/services/BlockService';
import { HighlightBlock } from '../../src/types';

function mkBlock(id: string, over: Partial<HighlightBlock> = {}): HighlightBlock {
  return {
    id,
    content: 'c',
    filePath: 'a.md',
    tags: [],
    isStar: false,
    isFavorite: false,
    ...over
  } as HighlightBlock;
}

// 最小 ctx mock：仅提供 BlockService 内存逻辑所需字段
function mkCtx(blocks: HighlightBlock[]) {
  const ctx: any = {
    app: { vault: {} },
    blocks: [...blocks],
    starMaxCount: 100,
    onBlocksChanged: (b: HighlightBlock[]) => { ctx.blocks = [...b]; },
    refreshViews: async () => {},
    runExclusiveData: async (_c: any, fn: (d: any) => any) => fn({})
  };
  return ctx;
}

let ctx: any;

describe('BlockService 内存互斥逻辑（不触发持久化）', () => {
  beforeEach(() => {
    ctx = mkCtx([mkBlock('hl-1'), mkBlock('hl-2')]);
  });

  it('toggleStar 在 false/true 间切换', async () => {
    const svc = new BlockService(ctx);
    const b = ctx.blocks[0];
    expect(b.isStar).toBe(false);
    await svc.toggleStar('hl-1');
    expect(ctx.blocks[0].isStar).toBe(true);
    await svc.toggleStar('hl-1');
    expect(ctx.blocks[0].isStar).toBe(false);
  });

  it('toggleFavorite 在 false/true 间切换', async () => {
    const svc = new BlockService(ctx);
    await svc.toggleFavorite('hl-2');
    expect(ctx.blocks[1].isFavorite).toBe(true);
    await svc.toggleFavorite('hl-2');
    expect(ctx.blocks[1].isFavorite).toBe(false);
  });

  it('star 与 favorite 互斥：开 star 清 favorite，开 favorite 清 star', async () => {
    const svc = new BlockService(ctx);
    await svc.toggleFavorite('hl-1');
    expect(ctx.blocks[0].isFavorite).toBe(true);
    expect(ctx.blocks[0].isStar).toBe(false);
    await svc.toggleStar('hl-1'); // 开 star 应清 favorite
    expect(ctx.blocks[0].isStar).toBe(true);
    expect(ctx.blocks[0].isFavorite).toBe(false);
    await svc.toggleFavorite('hl-1'); // 开 favorite 应清 star
    expect(ctx.blocks[0].isFavorite).toBe(true);
    expect(ctx.blocks[0].isStar).toBe(false);
  });

  it('setRating 设值，合法区间内直接生效', async () => {
    const svc = new BlockService(ctx);
    await svc.setRating('hl-1', 4);
    expect(ctx.blocks[0].userRating).toBe(4);
    await svc.setRating('hl-1', 0);
    expect(ctx.blocks[0].userRating).toBe(0);
    await svc.setRating('hl-1', 5);
    expect(ctx.blocks[0].userRating).toBe(5);
  });

  it('setRating 越界值被夹到 [0,5]（修复越界污染统计）', async () => {
    const svc = new BlockService(ctx);
    await svc.setRating('hl-1', 99);
    expect(ctx.blocks[0].userRating).toBe(5);
    await svc.setRating('hl-1', -3);
    expect(ctx.blocks[0].userRating).toBe(0);
    await svc.setRating('hl-1', 3.6);
    expect(ctx.blocks[0].userRating).toBe(4); // 四舍五入
  });

  it('对不存在的块调用不崩溃', async () => {
    const svc = new BlockService(ctx);
    await expect(svc.toggleStar('hl-nope')).resolves.toBeUndefined();
    await expect(svc.setRating('hl-nope', 3)).resolves.toBeUndefined();
  });
});
