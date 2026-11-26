import { scanAllReferences, scanDanglingReferences, getReferenceCounts, getBlockReferences } from '../../src/services/referenceService';
import { HighlightBlock } from '../../src/types';

// 轻量 vault mock：按文件名提供 contents，并用 [[path#^hl-id]] 链接被 metadataCache 解析。
// ⚠️ 2026-10-16：`blocks` 必须按**真实形状**给 —— Obsidian 1.4.0 起
// `CachedMetadata.blocks` 是 `Record<string, BlockCache>`（id → 块的字典），**不是数组**。
// 之前的 mock 干脆没给 blocks 字段，于是 `for (const b of cache.blocks)` 那行永远走不到，
// 测试全绿而线上每次扫描都抛 `cache.blocks is not iterable`（用户错误日志 14 条）。
function mkApp(files: { path: string; links: { link: string; line: number }[]; contents?: string; blocks?: Record<string, { id: string }> }[]) {
  const fileMap = new Map(files.map(f => [f.path, f]));
  return {
    vault: {
      getMarkdownFiles: () => files.map(f => ({ path: f.path })),
      read: async (f: any) => (fileMap.get(f.path)?.contents) ?? ''
    },
    metadataCache: {
      getFileCache: (f: any) => {
        const entry = fileMap.get(f.path);
        if (!entry) return null;
        return {
          links: entry.links.map(l => ({
            link: l.link,
            position: { start: { line: l.line } }
          })),
          // 真实形状：字典（不是数组）
          blocks: entry.blocks ?? {}
        };
      }
    }
  } as any;
}

function mkBlock(id: string, filePath: string): HighlightBlock {
  return { id, filePath, content: '', tags: [] } as HighlightBlock;
}

describe('referenceService.runScan', () => {
  it('统计有效反向引用（按块 id 聚合，按文件+行去重）', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'note.md', links: [], contents: '' },
      { path: 'ref.md', links: [{ link: 'note.md#^hl-1', line: 3 }, { link: 'note.md#^hl-1', line: 7 }], contents: '' }
    ]);
    const refs = scanAllReferences(app, blocks);
    expect(refs['hl-1']).toBeDefined();
    // 同一文件两处引用但（行号不同）→ 2 条；自引用不计入
    expect(refs['hl-1'].length).toBe(2);
  });

  it('scanAllReferences 包含自引用（去重前的全量），getReferenceCounts 排除自引用', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'note.md', links: [{ link: 'note.md#^hl-1', line: 10 }], contents: '' }
    ]);
    // scanAllReferences 保留所有引用（含同文件自引用），由上层 counts 决定取舍
    const refs = scanAllReferences(app, blocks);
    expect(refs['hl-1']).toBeDefined();
    expect(refs['hl-1'][0].filePath).toBe('note.md');
    // getReferenceCounts 排除自引用（同文件路径不计为"他人引用"）
    const counts = getReferenceCounts(app, blocks);
    expect(counts['hl-1']).toBe(0);
  });

  it('检测悬空引用（指向不存在 hl- 块的链接）', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'note.md', links: [], contents: '' },
      { path: 'ref.md', links: [{ link: 'note.md#^hl-ghost', line: 2 }], contents: '' }
    ]);
    const dangling = scanDanglingReferences(app, blocks);
    expect(dangling['ref.md']).toBeDefined();
    expect(dangling['ref.md'][0].blockId).toBe('hl-ghost');
  });

  it('普通 wikilink（非 hl-）不参与引用也不算悬空', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'ref.md', links: [{ link: 'other-note', line: 1 }], contents: '' }
    ]);
    expect(scanAllReferences(app, blocks)).toEqual({});
    expect(scanDanglingReferences(app, blocks)).toEqual({});
  });

  it('getReferenceCounts 按去重文件数统计（同文件多次引用算 1）', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'ref.md', links: [{ link: 'note.md#^hl-1', line: 1 }, { link: 'note.md#^hl-1', line: 5 }], contents: '' }
    ]);
    const counts = getReferenceCounts(app, blocks);
    expect(counts['hl-1']).toBe(1); // 同文件去重
  });

  it('getBlockReferences 返回 count 与文件列表', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      { path: 'ref.md', links: [{ link: 'note.md#^hl-1', line: 4 }], contents: '' }
    ]);
    const r = getBlockReferences(app, 'hl-1', blocks);
    expect(r.count).toBe(1);
    expect(r.files[0].filePath).toBe('ref.md');
    expect(r.files[0].lineNumber).toBe(4);
  });

  it('空块列表扫描不崩溃', () => {
    const app = mkApp([]);
    expect(scanAllReferences(app, [])).toEqual({});
    expect(scanDanglingReferences(app, [])).toEqual({});
  });

  // 2026-10-16 回归护栏（真机错误日志 14 条 `u.blocks is not iterable`）：
  // metadataCache.blocks 是字典，for...of 会抛；且抛出会让整条引用计数链路挂掉。
  it('metadataCache.blocks 是字典（Obsidian 1.4.0+）时不抛，且仍认得出 vault 里真实存在的 hl- 锚点', () => {
    const blocks = [mkBlock('hl-1', 'note.md')];
    const app = mkApp([
      // hl-2 只存在于 vault（工坊产物等），不在内存块列表里
      { path: 'workshop.md', links: [], blocks: { 'hl-2': { id: 'hl-2' } } },
      { path: 'ref.md', links: [{ link: 'workshop.md#^hl-2', line: 1 }] }
    ]);
    expect(() => scanAllReferences(app, blocks)).not.toThrow();
    // hl-2 在 vault 里真实存在 → 不算悬空引用
    expect(scanDanglingReferences(app, blocks)['ref.md']).toBeUndefined();
  });
});
