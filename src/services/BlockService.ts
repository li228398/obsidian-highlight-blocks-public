import { App, TFile, Notice } from 'obsidian';
import { HighlightBlock, UserRating, LifeEvent, DeletedBlockRecord } from '../types';
import { blockToCallout, contentFingerprint } from '../utils/helpers';
import { getCacheManager, saveFileBlocksToCache } from '../core/storage';
import { withFileWriteLock } from '../core/fileLock';
import * as scanService from './scanService';
import { getMemoryService } from './memoryService';
import { convertRecord } from './recycleBinService';
import { recordDeletion, recycleBinPath } from './recycleBinStore';
import { deriveFallbackTitle, hasUserTitle } from '../core/blockTitle';
import { copyText } from '../utils/clipboard';
import { countStrictAnchors, countStrictAnchorsForId, calloutDepth } from '../core/anchorGuard';

/**
 * 块数据服务 — 统一封装所有块 CRUD 操作
 * 视图通过此服务操作块，而非直接访问 plugin.blocks / plugin.dataLayer
 *
 * 设计原则：
 * - 所有操作返回 Promise<void>，调用方通过传入的 onRefresh 通知刷新
 * - 不依赖 React state，可在非 React 上下文中使用（如命令、事件监听）
 */

export interface BlockServiceContext {
  app: App;
  blocks: HighlightBlock[];           // 直接引用（外部数组变动自动反映）
  onBlocksChanged: (blocks: HighlightBlock[]) => void;
  onSaveData: () => Promise<void>;
  getAllTags: () => string[];
  getAllThemes: () => { name: string; color: string }[];
  starMaxCount?: number;
  // ===== 块文件写回所需的增强依赖（从 main 下沉，统一为唯一权威实现）=====
  /** 重刷所有视图（替代 updateViews/refreshViews） */
  refreshViews: () => Promise<void>;
  /** 全局 data.json 串行写锁（鸭子类型，避免循环依赖） */
  runExclusiveData: (io: { loadData(): Promise<any>; saveData(d: any): Promise<void> }, mutator: (data: any) => any | Promise<any>) => Promise<void>;
  /** 删除记忆森林/冰川等关联数据（来自 analyticsStorage，services 禁止 import components，故注入） */
  removeBlockData: (blockId: string) => void;
  /** 生成居民遣散告别语（纯函数） */
  generateFarewellMessage: (block: HighlightBlock) => string;
}

export class BlockService {
  private ctx: BlockServiceContext;

  // ── H7（2026-10-15）：批量事务 ──
  // 批量操作（换主题 / 加标签 / 改评分 / 收藏 / 删除）原本每处理一块就 onBlocksChanged 一次，
  // 部分路径还跟着一次 refreshViews → N 块 = N 次全量重渲染。批量期间把这些通知攒起来，
  // 事务结束时各发一次。不包事务的调用点行为一字不变（这是刻意选显式事务而非全局防抖的原因）。
  private batchDepth = 0;
  private pendingBlocks: HighlightBlock[] | null = null;
  private pendingRefresh = false;

  constructor(ctx: BlockServiceContext) {
    this.ctx = ctx;
  }

  /**
   * 批量事务：事务内的「块变更通知 / 视图刷新」合并为结束时的各一次。
   * 可嵌套（只有最外层真正 flush）；抛异常也会 flush（finally），不会吞掉刷新。
   */
  async runBatch<T>(fn: () => Promise<T>): Promise<T> {
    this.batchDepth++;
    try {
      return await fn();
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0) this.flushBatch();
    }
  }

  private flushBatch(): void {
    const blocks = this.pendingBlocks;
    const needRefresh = this.pendingRefresh;
    this.pendingBlocks = null;
    this.pendingRefresh = false;
    if (blocks) this.ctx.onBlocksChanged(blocks);
    if (needRefresh) void this.ctx.refreshViews();
  }

  /** 块变更通知：批量期间只保留最后一次快照 */
  private notify(blocks: HighlightBlock[]): void {
    if (this.batchDepth > 0) { this.pendingBlocks = blocks; return; }
    // 修复（2026-10-15）：此处原为 `this.notify(blocks)` —— 自我递归，任何非批量路径
    // （收藏 / 星标 / 评分等）都会栈溢出崩溃。对齐 flushBatch 的写法，真正通知外部。
    this.ctx.onBlocksChanged(blocks);
  }

  /** 视图刷新请求：批量期间合并为一次 */
  private requestRefresh(): void {
    if (this.batchDepth > 0) { this.pendingRefresh = true; return; }
    void this.ctx.refreshViews();
  }

  /** 获取所有块 */
  getBlocks(): HighlightBlock[] { return this.ctx.blocks; }

  /** 根据 ID 查找块 */
  findById(id: string): HighlightBlock | undefined {
    return this.ctx.blocks.find(b => b.id === id);
  }

  /**
   * 更新块字段。按字段性质分流写盘，彻底消除「点一下就全量重写所有分片」的写放大：
   * - 静态字段（content/tags/title/note/theme）→ 只重写该文件 1 个分片（CachedBlock 含这些）。
   * - 动态元数据（isFavorite/copiedCount/lastCopiedAt/userRating/lastAccessedAt）→ 只写 dynamic-data.json。
   *   注意 CachedBlock 不含这些字段，全量重写分片纯属浪费 IO，且收藏/复制此前根本没持久化（重启即丢）。
   */
  async updateMeta(blockId: string, fields: Partial<HighlightBlock>): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;
    Object.assign(block, fields);

    const STATIC_KEYS = ['content', 'tags', 'title', 'note', 'theme'];
    const META_KEYS = ['isFavorite', 'isStar', 'copiedCount', 'lastCopiedAt', 'userRating', 'lastAccessedAt', 'pendingRecycle'];
    const meta: Record<string, unknown> = {};
    let hasStatic = false;
    for (const k of STATIC_KEYS) {
      if (k in fields) { hasStatic = true; break; }
    }
    for (const k of META_KEYS) {
      if (k in fields) meta[k] = (fields as Record<string, unknown>)[k];
    }
    if (Object.keys(meta).length > 0) {
      getCacheManager()?.updateBlockMeta(blockId, meta as any);
    }
    if (hasStatic) {
      await saveFileBlocksToCache(this.ctx.blocks, block.filePath);
    }
    this.notify([...this.ctx.blocks]);
  }

  /** 切换收藏（与星标互斥） */
  async toggleFavorite(blockId: string): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;
    block.isFavorite = !block.isFavorite;
    // 互斥：收藏打开时清除星标（星标与收藏只能存在一个）
    if (block.isFavorite && block.isStar) block.isStar = false;
    getCacheManager()?.updateBlockMeta(blockId, { isFavorite: block.isFavorite, isStar: block.isStar });
    this.notify([...this.ctx.blocks]);
  }

  /** 切换星标（收藏的上位；与收藏互斥；受 starMaxCount 上限约束） */
  async toggleStar(blockId: string): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;
    const max = this.ctx.starMaxCount ?? 100;
    if (!block.isStar) {
      if (this.ctx.blocks.filter(b => b.isStar).length >= max) {
        new Notice('星标已达上限（' + max + '），无法再添加');
        return;
      }
      block.isStar = true;
      block.isFavorite = false; // 互斥
      getCacheManager()?.updateBlockMeta(blockId, { isStar: true, isFavorite: false });
    } else {
      block.isStar = false;
      getCacheManager()?.updateBlockMeta(blockId, { isStar: false });
    }
    this.notify([...this.ctx.blocks]);
  }

  /** 设置评分（合法区间 [0,5]；越界值夹取到边界，避免污染统计） */
  async setRating(blockId: string, rating: number): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;
    const clamped = Math.max(0, Math.min(5, Math.round(rating)));
    block.userRating = clamped as UserRating;
    // 只写 dynamic-data.json：评分不改 markdown mtime，增量扫描会跳过导致丢失；不再全量重写分片。
    getCacheManager()?.updateBlockMeta(blockId, { userRating: clamped });
    this.notify([...this.ctx.blocks]);
  }

  /** 复制块内容到剪贴板 */
  async copyContent(blockId: string): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;
    const ok = await copyText(block.content, { label: 'BlockService·复制内容' });
    if (!ok) return; // 复制失败不计数、不提示成功
    block.copiedCount = (block.copiedCount || 0) + 1;
    block.lastCopiedAt = Date.now();
    // 仅持久化动态元数据（dynamic-data.json）。此前既全量重写分片、又漏写 dynamic-data → 复制次数重启丢失，现修复。
    getCacheManager()?.updateBlockMeta(blockId, { copiedCount: block.copiedCount, lastCopiedAt: block.lastCopiedAt });
    this.notify([...this.ctx.blocks]);
    // 记录「导出/复制」实质交互（fire-and-forget，静默降级）
    getMemoryService()?.append('export', blockId, `复制了《${block.title || block.content.slice(0, 12)}》`);
    new Notice('已复制到剪贴板');
  }

  /** 编辑块并写回文档（兼容旧入口，委托到 updateBlockInFile 权威实现） */
  async updateInFile(
    blockId: string, content: string, tags: string[],
    opts?: { note?: string; theme?: string; title?: string }
  ): Promise<void> {
    return this.updateBlockInFile(blockId, content, tags, opts?.note, opts?.theme, opts?.title);
  }

  /**
   * 更新块并写回文档（权威实现，自 main.updateBlockInFile 下沉）
   * 增强特性：callout 锚点校验 / 全库兜底定位 / 原子 vault.process 防竞态 /
   * 生命事件履历 / 补偿同步（绝不回滚源文件）。
   */
  async updateBlockInFile(
    blockId: string, content: string, tags: string[],
    note?: string, theme?: string, title?: string, existingBlock?: HighlightBlock,
    opts?: { silent?: boolean }
  ): Promise<void> {
    // existingBlock：fallback 场景（块不在 ctx.blocks 中，如 ModalControllers 传入的临时块），优先用于履历写入
    let block = existingBlock || this.findById(blockId);
    if (!block) {
      // ===== 指纹兜底（2026-10-22）=====
      // id 找不到 ≠ 块没了：可能是块被移动 / 复制导致 id 变化，或缓存与源文件短暂不一致。
      // 这时按正文指纹在内存块里找同一个块（内容一致即同一个块），找到就沿用它的真实 id，
      // 避免把编辑写进一个不存在的位置、也避免"凭空多出一个块"。
      const fp = contentFingerprint(content);
      const hit = this.ctx.blocks.find(b => (b as any).contentHash === fp || contentFingerprint(b.content) === fp);
      if (hit) {
        console.warn(`[HC] updateBlockInFile: id ${blockId} 未命中，已按正文指纹回落到 ${hit.id}`);
        new Notice(`定位漂移：已按内容匹配到原块（${hit.id}）`, 5000);
        block = hit;
        blockId = hit.id;
      } else {
        new Notice('未找到该高亮块');
        return;
      }
    }

    const file = this.ctx.app.vault.getAbstractFileByPath(block.filePath);
    if (!(file instanceof TFile)) { new Notice('无法访问源文件'); return; }

    // ===== Phase 1: 准备（只读）+ 写前校验 =====
    const finalNote = (note !== undefined && note !== null && note !== '') ? note : undefined;
    const finalTheme = (theme !== undefined && theme !== null && theme !== '') ? theme : undefined;
    const finalTitle = (title !== undefined && title !== null && title !== '') ? title : undefined;

    const updatedBlock: HighlightBlock = {
      ...block, content, tags,
      note: finalNote, theme: finalTheme, title: finalTitle,
      updatedAt: Date.now()
    };
    const callout = blockToCallout(updatedBlock);
    // 写前校验：callout 必须包含块锚点 ^<id>，否则中止写入，杜绝把畸形内容写坏源文件
    if (!callout.includes('^' + blockId)) {
      new Notice('⚠️ 块内容校验失败，已中止写入以防损坏源文件');
      console.error('[HC] updateBlockInFile: callout 缺少锚点 ^' + blockId, { callout });
      return;
    }
    // ===== Phase 2: 原子写源文件 =====
    let targetFile: TFile = file;
    let range = this.findCalloutRangeInFile((await this.ctx.app.vault.read(targetFile)).split('\n'), blockId);
    if (range.calloutStart < 0 || range.calloutEnd < 0) {
      const alt = await this.findBlockFileAnywhere(blockId);
      if (alt) { targetFile = alt.file; range = alt.range; }
    }
    if (range.calloutStart < 0 || range.calloutEnd < 0) {
      new Notice('⚠️ 无法定位高亮块，已尝试全库搜索仍失败，正在通过 ID 跳转...', 5000);
      await this.ctx.app.workspace.openLinkText(`#^${blockId}`, block.filePath);
      return;
    }
    try {
      await withFileWriteLock(targetFile.path, async () => {
        // ===== H4（2026-10-15）：写前二次校验，基于锚点上下文 =====
        // 上面的 range 是在**尚未持锁时**读出来的行号。若期间文件被外部改动（别处编辑、
        // 另一路批量整理、甚至本插件别的写入流水），行号会整体漂移，而 vault.process 仍按旧 range
        // 去替换 → 会删掉/覆盖**不相干的行**（用户的外部改动就此丢失）。
        // 因此必须在锁内以**最新内容**重新定位锚点，校验通过才允许替换。
        const latest = await this.ctx.app.vault.read(targetFile);
        const fresh = this.findCalloutRangeInFile(latest.split('\n'), blockId);
        if (fresh.calloutStart < 0 || fresh.calloutEnd < 0) {
          throw new Error('H4_STALE: 锚点已不在源文件中（可能被外部删除或改写）');
        }

        await this.ctx.app.vault.process(targetFile, (data: string) => {
          const lines = data.split('\n');
          // 再核一次：process 自己也读一遍（理论上与 latest 一致，但以它为准最保险）
          const cur = this.findCalloutRangeInFile(lines, blockId);
          const start = cur.calloutStart >= 0 ? cur.calloutStart : fresh.calloutStart;
          const end = cur.calloutEnd >= 0 ? cur.calloutEnd : fresh.calloutEnd;
          // 身份 + 边界双校验：缺口③条款——range 越界或已不属于本块，宁可不写也不覆盖
          if (start < 0 || end < start || end >= lines.length) {
            throw new Error('H4_STALE: 重算后的 range 越界，源文件已被外部改动');
          }
          // ===== 双保险：写前锚点回读校验（2026-10-22）=====
          // findCalloutRangeInFile 有一条宽松兜底（`> 正文 ^hl-xxx` 行尾即算锚点），
          // 命中"引用方文件 / 别处提到该锚点的正文"时会合成一个看似合理的 range。
          // 若照它替换，就会把正文写进**错误的 callout**。因此替换前必须回读确认：
          // ① range 起始行确实是 `> [!highlight...]`；② range 结束行整行就是本块的锚点。
          const startLine = (lines[start] || '').trim();
          const endLine = (lines[end] || '').trim();
          const strictCallout = /^>\s*(?:>\s*)*\[!highlight/.test(startLine);
          const strictAnchor = new RegExp(`^>\\s*\\^${blockId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`).test(endLine);
          if (!strictCallout || !strictAnchor) {
            throw new Error(`H4_ANCHOR: 定位结果不可信（start=${startLine.slice(0, 40)} | end=${endLine.slice(0, 40)}），已中止写入`);
          }
          // RH2（2026-11-20）：区间内只允许出现本块这一个严格锚点。
          // 若夹带别的锚点，说明定位到的是「上一块的 callout + 本块的孤儿锚点」，
          // 照此替换会把上一块正文整段覆盖掉。
          const anchorsInRange = countStrictAnchors(lines, start, end, calloutDepth(lines[start] || ''));
          if (anchorsInRange !== 1) {
            throw new Error(`H4_OWNER: 目标区间含 ${anchorsInRange} 个锚点（应为 1），疑似孤儿锚点，已中止写入`);
          }
          return [
            ...lines.slice(0, start),
            ...callout.split('\n'),
            ...lines.slice(end + 1)
          ].join('\n');
        });
      });
    } catch (e) {
      const raw = String((e as Error)?.message ?? '');
      if (raw.includes('H4_STALE')) {
        // 明确告知「没写」而非静默失败——让用户知道要重开，避免以为已保存
        new Notice('⚠️ 源文件已被外部改动，为安全起见未写入你的修改，请重新打开后编辑', 6000);
        console.warn('[HC] updateBlockInFile: 检测到外部改动，已中止写入（未损坏源文件）', raw);
      } else if (raw.includes('H4_ANCHOR')) {
        // 定位不可信（锚点不在 range 边界）→ 宁可不写。写错块 = 静默损坏另一个块的数据，比不写严重得多。
        new Notice('⚠️ 定位校验未通过，已中止写入（未损坏源文件）', 6000);
        console.error('[HC] updateBlockInFile: 锚点回读校验失败，已中止写入', raw);
      } else {
        new Notice('❌ 写入源文件失败，编辑未保存');
        console.error('[HC] updateBlockInFile: 写源文件失败', e);
      }
      return;
    }

    // ===== Phase 3: 提交（内存 + 缓存），失败则补偿同步，绝不回滚源文件 =====
    try {
      const memoryBlock = this.findById(blockId);
      if (memoryBlock) {
        memoryBlock.content = content;
        memoryBlock.tags = tags;
        memoryBlock.note = finalNote;
        memoryBlock.theme = finalTheme;
        // 与扫描合并层保持一致：用户清空标题时回落到正文首行兜底，
        // 否则编辑一次就会让卡片标题变成空（要等下次重扫才恢复）。
        memoryBlock.title = finalTitle || deriveFallbackTitle(content);
        memoryBlock.updatedAt = Date.now();
      }
      this.notify([...this.ctx.blocks]);

      // 记录「修订档案」履历事件
      const ev: LifeEvent = { ts: Date.now(), type: 'edit', label: '修订了档案正文' };
      try {
        const lifeTarget = block;
        if (lifeTarget) {
          lifeTarget.lifeEvents = [...(lifeTarget.lifeEvents || []), ev];
          getCacheManager()?.updateBlockMeta(blockId, { lifeEvents: lifeTarget.lifeEvents });
        }
      } catch (e) { console.warn('[HC] 记录修订履历失败:', e); }

      // ===== 标题 / 指纹持久化（markdown 里没有标题的标记，只能存插件数据）=====
      // ① title：写进 data.json 的 highlight-blocks-data，重扫时由 scanFileForBlocks 按 id 合并回来，
      //   否则每次自动重扫都会把用户填的标题抹掉（此前 333/333 块 title 为空即此原因之一）。
      // ② contentHash：正文指纹。万一 id 对不上（块被移动/复制），可按指纹找回同一个块。
      try {
        await this.ctx.runExclusiveData(this.ctx as any, (data: any) => {
          if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {};
          const cur = data['highlight-blocks-data'][blockId] || {};
          data['highlight-blocks-data'][blockId] = {
            ...cur,
            title: finalTitle || '',
            contentHash: contentFingerprint(content),
            lifeEvents: [...(cur.lifeEvents || []), ev],
          };
          return data;
        });
      } catch (e) { console.warn('[HC] 标题/指纹持久化失败:', e); }
      getCacheManager()?.updateBlockMeta(blockId, {
        title: finalTitle || '',
        contentHash: contentFingerprint(content),
      } as any);
      // 内存同步：标题已落 highlight-blocks-data，重扫时 storage 会算出 titleAuto=false；
      // 这里先改内存，否则当次 UI 仍按 titleAuto=true 把用户刚填的标题判成「首行兜底值」。
      if (finalTitle) {
        block.title = finalTitle;
        block.titleAuto = false;
      }

      this.requestRefresh();
      // 记录「编辑 / 打标签」实质交互（fire-and-forget，静默降级）
      const oldTags = block.tags || [];
      const tagsChanged = tags.length !== oldTags.length || tags.some((t, i) => t !== oldTags[i])
      const contentChanged = (content || '').trim() !== (block.content || '').trim()
      // block.title 可能是正文首行兜底值，比较前先归一到「用户标题」，否则每次编辑都会误记一条「修订」
      const titleChanged = (finalTitle || '') !== (hasUserTitle(block) ? (block.title || '') : '')
      if (contentChanged || titleChanged) {
        getMemoryService()?.append('edit', blockId, `修订了《${finalTitle || content.slice(0, 12)}》`)
      }
      if (tagsChanged) {
        getMemoryService()?.append('tag', blockId, `给《${finalTitle || block.title || block.content.slice(0, 12)}》打了标签`)
      }
      if (!opts?.silent) new Notice('高亮块已更新');
    } catch (e) {
      console.error('[HC] updateBlockInFile: 提交后续步骤失败，执行补偿同步', e);
      try {
        new Notice('⚠️ 编辑已写入源文件，但视图同步失败，正在重新加载…');
        this.requestRefresh();
      } catch (e2) {
        new Notice('⚠️ 编辑已保存，但内存同步失败，请手动刷新高亮块视图');
        console.error('[HC] 补偿同步也失败', e2);
      }
    }
  }

  private findCalloutRangeInFile(lines: string[], blockId: string): { calloutStart: number; calloutEnd: number } {
    return scanService.findCalloutRangeInFile(lines, blockId);
  }

  private async findBlockFileAnywhere(blockId: string): Promise<{ file: TFile; range: { calloutStart: number; calloutEnd: number } } | null> {
    return scanService.findBlockFileAnywhere(this.ctx.app, blockId);
  }

  /** 删除块并写回文档（权威实现，自 main.deleteBlock 下沉） */
  async deleteBlock(blockId: string): Promise<void> {
    const block = this.findById(blockId);
    if (!block) return;

    const initial = this.ctx.app.vault.getAbstractFileByPath(block.filePath);
    let file: TFile | null = initial instanceof TFile ? initial : null;

    // 2026-11-20 审计 H1：旧实现先从正文 splice 掉块，再写回收站，
    // 墓碑失败只 warn —— 正文已删、副本没写成，就是永久丢失。
    // 现在顺序改为「只读截材料 → 墓碑落盘成功 → 才删正文」。

    // ① 只读截墓碑材料：行号（原位恢复）+ 原始 callout 行（忠实还原格式）
    //    filePath 可能滞后（块被跨文件移动，旧缓存路径未迁移）：先全库兜底定位一次。
    if (!file) {
      const alt = await this.findBlockFileAnywhere(blockId);
      if (!alt) {
        new Notice('找不到该块所在文件，可能已被移动或删除');
        return;
      }
      file = alt.file;
    }
    const before = await this.ctx.app.vault.read(file);
    let linesBefore = before.split('\n');
    let range = this.findCalloutRangeInFile(linesBefore, blockId);
    if (range.calloutStart === -1 || range.calloutEnd === -1) {
      // 文件在、但按旧路径找不到锚点（块被挪到本文另一处或另一个文件）；再做一次全库兜底。
      const alt = await this.findBlockFileAnywhere(blockId);
      if (!alt) {
        new Notice('无法定位该块，已尝试全库搜索仍失败');
        return;
      }
      file = alt.file;
      linesBefore = (await this.ctx.app.vault.read(file)).split('\n');
      range = this.findCalloutRangeInFile(linesBefore, blockId);
    }
    if (range.calloutStart === -1 || range.calloutEnd === -1) {
      new Notice('无法定位该块，已中止删除（正文未改动）');
      return;
    }
    // 同文件重复 ID：findCalloutRangeInFile 恒命中第一处，直接删会留下第二处让块"复活"，
    // 也分不清用户要删哪一个。宁可不删，也不删错。
    const dupCount = countStrictAnchorsForId(linesBefore, blockId);
    if (dupCount > 1) {
      new Notice(`该块 ID 在文件中出现 ${dupCount} 次，已停止删除以免删错；请先修复重复 ID`, 8000);
      return;
    }
    const targetFile: TFile = file;
    const deletedAtLine = range.calloutStart;
    const deletedRawText = linesBefore.slice(range.calloutStart, range.calloutEnd + 1).join('\n');

    const record: DeletedBlockRecord = {
      id: block.id,
      filePath: targetFile.path,
      title: block.title || '',
      content: block.content || '',
      theme: block.theme || '',
      tags: block.tags || [],
      createdAt: block.createdAt,
      deletedAt: Date.now(),
      farewellMessage: this.ctx.generateFarewellMessage(block)
    };

    // ② 墓碑必须先落盘；写失败就整单取消，正文一个字都不动。
    try {
      const item = {
        ...convertRecord(record, 'user', deletedAtLine >= 0 ? deletedAtLine : undefined, deletedRawText),
        updatedAt: block.updatedAt
      };
      const evicted = await recordDeletion(this.ctx.app, recycleBinPath(this.ctx.app), item);
      const dropped = evicted.byAge + evicted.byCount + evicted.byBytes;
      if (dropped > 0) {
        new Notice(
          `回收站已达上限，淘汰了 ${dropped} 条最旧的记录（上限：500 条 / 2MB / 30 天）。` +
          `这些记录已无法恢复。`,
          6000
        );
      }
    } catch (e) {
      new Notice('回收站写入失败，已取消删除（正文未改动）', 6000);
      console.warn('[回收站] 墓碑写入失败', e);
      return;
    }
    getCacheManager()?.addDeletedBlock(record);

    // ③ 墓碑已留档，再删正文；process 内重新定位，避免期间文件被改导致删错行。
    let deleted = false;
    await withFileWriteLock(targetFile.path, async () => {
      await this.ctx.app.vault.process(targetFile, (data: string) => {
        const lines = data.split('\n');
        const r = this.findCalloutRangeInFile(lines, blockId);
        if (r.calloutStart !== -1 && r.calloutEnd !== -1) {
          lines.splice(r.calloutStart, r.calloutEnd - r.calloutStart + 1);
          deleted = true;
          return lines.join('\n');
        }
        return data;
      });
    });

    if (!deleted) {
      new Notice('正文删除未成功，回收站已留档；请确认块是否还在原文', 6000);
      return;
    }
    getCacheManager()?.deleteCachedBlock(blockId);
    this.notify(this.ctx.blocks.filter(b => b.id !== blockId));
    this.ctx.removeBlockData(blockId);
    this.requestRefresh();
  }

  /**
   * 合并孪生居民：把 b 的正文并入 a，彻底删除 b 的文件块，内存 + data.json 合并。
   * 不触发遣散告别消息（破坏性操作）。自 main.mergeTwinBlocks 下沉。
   */
  async mergeTwinBlocks(aId: string, bId: string): Promise<void> {
    const a = this.findById(aId);
    const b = this.findById(bId);
    if (!a || !b || a.id === b.id) return;

    const fileA = this.ctx.app.vault.getAbstractFileByPath(a.filePath);
    const fileB = this.ctx.app.vault.getAbstractFileByPath(b.filePath);
    if (!(fileA instanceof TFile) || !(fileB instanceof TFile)) return;

    const mergedContent = [a.content || '', b.content || '']
      .map(s => (s || '').trim()).filter(Boolean).join('\n\n');
    const ev: LifeEvent = { ts: Date.now(), type: 'merge', label: '收纳了一位孪生居民，内容已合并' };

    // 2026-11-20 审计 H2：旧实现先删 b 再并入 a，并入失败时 b 已消失且
    // 合并路径明确不写墓碑 → 静默丢内容。现在反过来：并入成功才删 b。
    let inserted = false;
    try {
      await withFileWriteLock(fileA.path, async () => {
        await this.ctx.app.vault.process(fileA, (data: string) => {
          const linesA = data.split('\n');
          const aRange = this.findCalloutRangeInFile(linesA, aId);
          if (aRange.calloutStart !== -1) {
            const insertAt = aRange.calloutEnd;
            const extraLines = (b.content || '').split('\n').map(l => l.startsWith('>') ? l : `> ${l}`);
            linesA.splice(insertAt, 0, ...extraLines);
            inserted = true;
            return linesA.join('\n');
          }
          return data;
        });
      });
    } catch (e) {
      new Notice('合并失败：孪生块已保留，原文未删', 6000);
      console.warn('[HC] 合并：并入孪生内容失败', e);
      return;
    }
    if (!inserted) {
      new Notice('没找到目标块，合并已取消', 6000);
      return;
    }

    // 2) a 已拿到内容，再删 b 的 callout；这一步失败只是重复，不丢内容。
    try {
      await withFileWriteLock(fileB.path, async () => {
        await this.ctx.app.vault.process(fileB, (data: string) => {
          const linesB = data.split('\n');
          const bRange = this.findCalloutRangeInFile(linesB, bId);
          const bStart = bRange.calloutStart, bEnd = bRange.calloutEnd;
          if (bStart !== -1 && bEnd !== -1) {
            linesB.splice(bStart, bEnd - bStart + 1);
            return linesB.join('\n');
          }
          return data;
        });
      });
    } catch (e) {
      new Notice('内容已并入，但源块删除失败，请手动确认', 6000);
      console.warn('[HC] 合并：删除孪生块文件失败', e);
    }

    // 3) 内存 + data.json
    a.content = mergedContent;
    a.lifeEvents = [...(a.lifeEvents || []), ev];
    this.notify(this.ctx.blocks.filter(x => x.id !== bId));
    getCacheManager()?.updateBlockMeta(aId, { lifeEvents: a.lifeEvents });
    try {
      await this.ctx.runExclusiveData(this.ctx as any, (data: any) => {
        if (!data['highlight-blocks-data']) data['highlight-blocks-data'] = {};
        const curA = data['highlight-blocks-data'][aId] || {};
        data['highlight-blocks-data'][aId] = {
          ...curA,
          content: mergedContent,
          lifeEvents: [...(curA.lifeEvents || []), ev]
        };
        delete data['highlight-blocks-data'][bId];
        return data;
      });
    } catch (e) { console.warn('[HC] 合并：写 data.json 失败', e); }
    this.requestRefresh();
    // 记录「合并」实质交互（fire-and-forget，静默降级）
    getMemoryService()?.append('merge', aId, `合并了块《${a.title || a.content.slice(0, 12)}》`);
  }

  /** 获取标签列表 */
  getTags(): string[] { return this.ctx.getAllTags(); }

  /** 获取主题列表 */
  getThemes(): { name: string; color: string }[] { return this.ctx.getAllThemes(); }
}
