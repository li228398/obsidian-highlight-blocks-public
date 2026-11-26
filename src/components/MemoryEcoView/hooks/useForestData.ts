import { useMemo, useCallback } from 'react';
import { FALLBACK_FIRST_INTERVAL_DAYS } from '../constants'
import { HighlightBlock } from '../../../types';
import { MemoryMeta, TreeNode, ForestData, computeStatus, getGrowthStage, isWildBlock } from '../types';
import { TIME } from '../../../constants';
const DECAY_HALF_LIFE = 30;        // 遗忘半衰期
const MAX_STABILITY = 365;         // FSRS 最大稳定性（天）
export const DEFAULT_MEMORY_META: MemoryMeta = {
 lastReview: 0,
 reviewCount: 0,
 interval: 1,
 easeFactor: 2.5,
 nextReview: 0,
 difficulty: 0.5,
 wateringHistory: [],
 currentState: 'bud',
 attachedTreeId: 'wild',
 fallenAt: null,
 frozenLevel: 'none'
};

/** 基于 FSRS stability 计算记忆强度 (0-1) */
function calculateMemoryStrength(meta: MemoryMeta, blockCreatedAt: number): number {
  const now = Date.now()
  const reviewCount = meta.reviewCount || 0
  const lastReview = meta.lastReview || 0

  if (reviewCount === 0 && !lastReview) {
    const daysSinceCreated = (now - blockCreatedAt) / TIME.MS_PER_DAY
    if (daysSinceCreated <= 3) {
      return 0.85
    } else if (daysSinceCreated <= 7) {
      return 0.70
    } else if (daysSinceCreated <= 14) {
      return 0.50
    } else if (daysSinceCreated <= 30) {
      return 0.30
    } else {
      return 0.15
    }
  }

  const stability = meta.fsrsStability && meta.fsrsStability > 0
    ? meta.fsrsStability
    : Math.min(30, Math.max(0.1, (meta.easeFactor - 1.3) * 20))
  const base = Math.min(1, stability / MAX_STABILITY)
  const actualLastReview = lastReview || blockCreatedAt
  const daysSinceReview = (now - actualLastReview) / TIME.MS_PER_DAY
  const decay = Math.exp(-daysSinceReview / DECAY_HALF_LIFE)
  const rawStrength = base * decay

  if (reviewCount === 0) {
    return Math.max(0.10, rawStrength)
  }

  return Math.max(0.05, rawStrength)
}

function calculateMaturity(budCount: number, leafCount: number, flowerCount: number, fruitCount: number, yellowCount: number, litterCount: number): number {
  const total = budCount + leafCount + flowerCount + fruitCount + yellowCount + litterCount;
  if (total === 0) return 0;
  
  const weights = {
    fruit: 100,
    flower: 80,
    leaf: 60,
    bud: 40,
    yellow: 25,
    litter: 10
  };
  
  const weightedSum = 
    fruitCount * weights.fruit +
    flowerCount * weights.flower +
    leafCount * weights.leaf +
    budCount * weights.bud +
    yellowCount * weights.yellow +
    litterCount * weights.litter;
  
  return Math.round(weightedSum / total);
}

export function useForestData(blocks: HighlightBlock[], memoryMeta: Record<string, MemoryMeta>, nowKey: string = '') {
 const forestData = useMemo((): ForestData => {
 const themeMap = new Map<string, HighlightBlock[]>();
  blocks.forEach(block => {
    // 无主题卡片归入野生灌木丛，不进入主题树（去除「未分类」节点）
    if (isWildBlock(block)) return
    const theme = block.theme as string
    if (!themeMap.has(theme)) {
      themeMap.set(theme, []);
    }
    themeMap.get(theme)!.push(block);
  });
 const trees: TreeNode[] = [];
 let totalMaturity = 0;
 let totalBlocks = 0;
 let totalFruit = 0;
 let totalLitter = 0;
 themeMap.forEach((themeBlocks, themeName) => {
 const blockIds = themeBlocks.map(b => b.id);
 const now = Date.now();
        let budCount = 0;
        let leafCount = 0;
        let flowerCount = 0;
        let fruitCount = 0;
        let yellowCount = 0;
        let litterCount = 0;
        let frozenCount = 0;
        let thawCount = 0;

        themeBlocks.forEach(block => {
          const meta = memoryMeta[block.id] || { ...DEFAULT_MEMORY_META, lastReview: block.createdAt, nextReview: block.createdAt + FALLBACK_FIRST_INTERVAL_DAYS * TIME.MS_PER_DAY };
          const reviewCount = meta.reviewCount || 0;

          // 身份先判：冻土 / 苔原 与"复习过几次"无关（**手动冻结**的块也可能 reviewCount === 0），
          // 所以这两个 case 必须排在"未复习新卡"快捷分支**前面**，否则会被误算成嫩芽/绿叶。
          const st = computeStatus(meta, block.createdAt, now);
          if (st === 'frozen') { frozenCount++; return; }
          if (st === 'thaw') { thawCount++; return; }

          // 未复习的新卡：按创建时间归为嫩芽/绿叶，不计入开花/结果/落叶（未排程不应算逾期）
          if (reviewCount === 0) {
            const daysSinceCreated = (now - block.createdAt) / TIME.MS_PER_DAY;
            if (daysSinceCreated <= 3) budCount++;
            else leafCount++;
            return;
          }

          // 已复习卡：口径统一到**新身份**（computeStatus）—— 一块只归一类，
          // 冻土块不再同时算进落叶（旧口径下 frozenLevel!=='none' 且 nextReview 过期的卡会重复计）。
          // 树上三档（嫩芽 / 普通 / 优质 / 精品）再按**成长阶段**分，身份只回答"出不出去"。
          switch (st) {
            case 'bud': budCount++; break;
            case 'loose': yellowCount++; break;      // 松动（原"黄叶"）
            case 'fallen': litterCount++; break;     // 掉落（原"落叶"）
            default: {
              const g = getGrowthStage(meta);
              if (g === 'fruit') fruitCount++;
              else if (g === 'flower') flowerCount++;
              else leafCount++;
            }
          }
        });

        const maturity = calculateMaturity(budCount, leafCount, flowerCount, fruitCount, yellowCount, litterCount);

 let status: TreeNode['status'] = 'seed';
 const blockCount = themeBlocks.length;
 if (blockCount === 0) {
 status = 'seed';
 }
 else if (blockCount < 5) {
 status = 'seedling';
 }
 // 先检查 oldTree（更限定），再检查 tree（更宽松），修复 oldTree 永远不可达的 if-else 顺序 bug
 else if (blockCount >= 20 && maturity >= 70) {
 status = 'oldTree';
 }
 else if (blockCount >= 5 && maturity >= 50) {
 status = 'tree';
 }
 else {
 const lastActivity = Math.max(...themeBlocks.map(b => b.updatedAt || b.createdAt));
 const daysSinceActivity = (Date.now() - lastActivity) / TIME.MS_PER_DAY;
 status = daysSinceActivity > 90 ? 'deadWood' : 'tree';
 }
 const tree: TreeNode = {
 id: themeName,
 name: themeName,
 blockIds,
 health: maturity,
 fruitCount,
 leafCount,
 litterCount,
 budCount,
 flowerCount,
 yellowCount,
 frozenCount,
 thawCount,
 status
 };
 trees.push(tree);
 totalMaturity += maturity * blockCount;
 totalBlocks += blockCount;
 totalFruit += fruitCount;
 totalLitter += litterCount;
 });
 trees.sort((a, b) => b.health - a.health);
 const overallMaturity = totalBlocks > 0 ? Math.round(totalMaturity / totalBlocks) : 0;
 return {
 trees,
 health: overallMaturity,
 totalBlocks,
 fruitCount: totalFruit,
 litterCount: totalLitter
 };
 }, [blocks, memoryMeta, nowKey]);
 const getMemoryStrength = useCallback((meta: MemoryMeta, blockCreatedAt: number) => {
 return calculateMemoryStrength(meta, blockCreatedAt);
 }, []);
 return {
 getMemoryStrength,
 forestData
 };
}

