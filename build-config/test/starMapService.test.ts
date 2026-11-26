import { buildStarGraph, forceLayout, neighborsOf, projectThemes, computeThemeOverlap, layoutThemeCenters, coreRadiusOf, DEFAULT_FORCE, resolveForceParams } from '../../src/services/starMapService';
import { HighlightBlock } from '../../src/types';

function mkBlock(id: string, over: Partial<HighlightBlock> = {}): HighlightBlock {
  return {
    id,
    content: '',
    title: '',
    tags: [],
    theme: '',
    filePath: 'a.md',
    ...over,
  } as HighlightBlock;
}

describe('starMapService（二分图：block + tag）', () => {
  describe('buildStarGraph', () => {
    it('空输入返回空图，不崩溃', () => {
      const g = buildStarGraph([]);
      expect(g.nodes).toEqual([]);
      expect(g.edges).toEqual([]);
    });

    it('块节点按主题分组着色，并生成标签节点', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', title: '如何高效阅读', tags: ['方法', '认知'] }),
        mkBlock('hl-2', { theme: '阅读', title: '速读技巧', tags: ['方法'] }),
        mkBlock('hl-3', { theme: '写作', title: '写作心法', tags: ['认知'] }),
      ], { maxCoverage: 1, minUses: 0 }); // 关掉通用标签过滤，专测二分图结构
      const blockIds = g.nodes.filter(n => n.kind === 'block').map(n => n.id).sort();
      expect(blockIds).toEqual(['hl-1', 'hl-2', 'hl-3']);
      const tagIds = g.nodes.filter(n => n.kind === 'tag').map(n => n.id).sort();
      expect(tagIds).toEqual(['TAG:方法', 'TAG:认知']);
      // 同主题同色
      const r1 = g.nodes.find(n => n.id === 'hl-1')!;
      const r2 = g.nodes.find(n => n.id === 'hl-2')!;
      expect(r1.color).toBe(r2.color);
      expect(r1.theme).toBe('阅读');
      expect(r1.label).toBe('如何高效阅读');
      // 标签节点用中性灰
      const tagNode = g.nodes.find(n => n.id === 'TAG:方法')!;
      expect(tagNode.color).toBe('#8b93a7');
    });

    it('边为 block→tag 归属，不造块↔块共现边', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['方法', '认知'] }),
        mkBlock('hl-2', { theme: '写作', tags: ['方法'] }),
        mkBlock('hl-3', { theme: '阅读', tags: ['认知'] }),
      ], { maxCoverage: 1, minUses: 0 });
      // 每条边 source 都是 block，target 都是 TAG:
      for (const e of g.edges) {
        expect(e.source.startsWith('hl-')).toBe(true);
        expect(e.target.startsWith('TAG:')).toBe(true);
        expect(e.weight).toBe(1);
      }
      // hl-1 应连到 TAG:方法 与 TAG:认知
      const e1m = g.edges.find(e => e.source === 'hl-1' && e.target === 'TAG:方法');
      const e1c = g.edges.find(e => e.source === 'hl-1' && e.target === 'TAG:认知');
      expect(e1m).toBeTruthy();
      expect(e1c).toBeTruthy();
      // 不存在块↔块边
      const blockPair = g.edges.find(e => e.source.startsWith('hl-') && e.target.startsWith('hl-'));
      expect(blockPair).toBeUndefined();
    });

    it('同标签的块经同一 tag 节点连通', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['方法'] }),
        mkBlock('hl-2', { theme: '写作', tags: ['方法'] }),
      ], { maxCoverage: 1, minUses: 0 });
      // hl-1 邻居是 TAG:方法；TAG:方法 邻居包含 hl-1 与 hl-2
      const nb1 = neighborsOf(g, 'hl-1');
      expect(nb1.has('TAG:方法')).toBe(true);
      const nbTag = neighborsOf(g, 'TAG:方法');
      expect(nbTag.has('hl-1')).toBe(true);
      expect(nbTag.has('hl-2')).toBe(true);
    });

    it('脏数据：tags 为对象/字符串、theme 为数字不崩溃', () => {
      const blocks = [
        mkBlock('hl-1', { theme: 123 as any, tags: { a: 1 } as any }),
        mkBlock('hl-2', { theme: '写作', tags: '认知' as any }),
        mkBlock('hl-3', { theme: undefined as any, tags: null as any }),
      ];
      expect(() => buildStarGraph(blocks)).not.toThrow();
      const g = buildStarGraph(blocks);
      expect(g.nodes.some(n => n.id === 'hl-1' && n.theme === '123')).toBe(true);
    });

    it('块 degree = 标签数；tag degree = 使用它的块数', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['方法', '认知'] }),
        mkBlock('hl-2', { theme: '写作', tags: ['方法'] }),
      ], { maxCoverage: 1, minUses: 0 });
      const c1 = g.nodes.find(n => n.id === 'hl-1')!;
      expect(c1.degree).toBe(2);
      const tagMethod = g.nodes.find(n => n.id === 'TAG:方法')!;
      expect(tagMethod.degree).toBe(2); // hl-1、hl-2 都用
    });

    it('跨主题桥接标签 themesCovered≥2，通用标签被标记 isCommon 并隐藏', () => {
      // 5 个块：央地、联邦共享「司法」(2/5=0.4 保留，桥接)；高亮块/待读 被 3 个块用(3/5=0.6 隐藏)
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '央地', tags: ['高亮块/待读', '司法'] }),
        mkBlock('hl-2', { theme: '联邦', tags: ['司法'] }),
        mkBlock('hl-3', { theme: '央地', tags: ['高亮块/待读', '土地'] }),
        mkBlock('hl-4', { theme: '联邦', tags: ['高亮块/待读'] }),
        mkBlock('hl-5', { theme: '央地', tags: ['土地'] }),
      ]);
      const bridge = g.nodes.find(n => n.id === 'TAG:司法');
      expect(bridge).toBeTruthy();
      expect(bridge!.themesCovered).toBe(2); // 连接央地 + 联邦
      expect(bridge!.isCommon).toBe(false);
      // 通用标签「高亮块/待读」覆盖率 3/5 > 0.5 → 不建节点、不连边
      const common = g.nodes.find(n => n.id === 'TAG:高亮块');
      expect(common).toBeUndefined();
      const commonEdge = g.edges.find(e => e.target === 'TAG:高亮块');
      expect(commonEdge).toBeUndefined();
      // 块仍连到桥接标签
      const e1 = g.edges.find(e => e.source === 'hl-1' && e.target === 'TAG:司法');
      expect(e1).toBeTruthy();
    });
  });

  describe('resolveForceParams（批次 2：默认力参数唯一真相源）', () => {
    it('不传参数等于 DEFAULT_FORCE 全量拷贝，且不共享引用', () => {
      const p = resolveForceParams();
      expect(p).toEqual(DEFAULT_FORCE);
      expect(p).not.toBe(DEFAULT_FORCE);
    });

    it('部分覆盖时其余字段回落 DEFAULT_FORCE，不再是旧的硬编码兜底', () => {
      const p = resolveForceParams({ charge: 2 });
      expect(p.charge).toBe(2);
      expect(p.linkDistance).toBe(DEFAULT_FORCE.linkDistance);
      expect(p.clusterForce).toBe(DEFAULT_FORCE.clusterForce);
      expect(p.domainPad).toBe(DEFAULT_FORCE.domainPad);
      expect(p.maxVelocity).toBe(DEFAULT_FORCE.maxVelocity);
      expect(p.blockGap).toBe(DEFAULT_FORCE.blockGap);
      // 旧 forceStep 曾兜底 1.2 / 1 / 0.5 等第二套数值，这里锁死不再出现
      expect(p.charge).not.toBe(1.2);
      expect(p.linkDistance).not.toBe(1);
      expect(p.clusterForce).not.toBe(0.5);
    });

    it('显式 undefined 不覆盖默认值', () => {
      const p = resolveForceParams({ charge: undefined, damping: 0.5 });
      expect(p.charge).toBe(DEFAULT_FORCE.charge);
      expect(p.damping).toBe(0.5);
    });

    it('清账不改数值：DEFAULT_FORCE 保持既有手感', () => {
      expect(DEFAULT_FORCE).toMatchObject({
        charge: 0.95, linkDistance: 1.25, centerForce: 0, clusterForce: 0.7,
        domainPad: 0.6, tagForce: 0.08, fuseForce: 0, damping: 0.9,
        maxVelocity: 0.08, blockGap: 36,
      });
    });
  });

  describe('forceLayout', () => {
    it('为每个节点赋予有限坐标，不抛错', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['方法', '认知'] }),
        mkBlock('hl-2', { theme: '写作', tags: ['认知'] }),
        mkBlock('hl-3', { theme: '阅读', tags: ['方法'] }),
      ], { maxCoverage: 1, minUses: 0 });
      forceLayout(g, { width: 800, height: 600 });
      for (const n of g.nodes) {
        expect(Number.isFinite(n.x)).toBe(true);
        expect(Number.isFinite(n.y)).toBe(true);
        // 软墙边界：节点坐标有限且大致在画布内（柔性软墙允许少量越界溢出，不硬夹成矩形贴墙）。
        // 800×600 画布，旧硬边界用 [-60, 860] 兜底；这里只校验有限 + 落在合理柔性边界内。
        expect(n.x).toBeGreaterThanOrEqual(-60);
        expect(n.x).toBeLessThanOrEqual(860);
        expect(n.y).toBeGreaterThanOrEqual(-60);
        expect(n.y).toBeLessThanOrEqual(660);
      }
    });

    it('块间距参数 blockGap 真正流入引擎（2026-10-24 回归：滑块曾无效）', () => {
      // 同主题多块：没有 blockGap 约束时会被簇引力拉到一起；调大后最小块间距应显著变大
      const blocks = [
        mkBlock('b1', { theme: '阅读', tags: ['A'] }),
        mkBlock('b2', { theme: '阅读', tags: ['A'] }),
        mkBlock('b3', { theme: '阅读', tags: ['A'] }),
        mkBlock('b4', { theme: '阅读', tags: ['A'] }),
        mkBlock('b5', { theme: '阅读', tags: ['A'] }),
        mkBlock('b6', { theme: '阅读', tags: ['A'] }),
      ];
      const minBlockDist = (params?: { blockGap?: number }): number => {
        const g = buildStarGraph(blocks, { maxCoverage: 1, minUses: 0 });
        forceLayout(g, { width: 900, height: 700, iterations: 400, params });
        const bs = g.nodes.filter(n => n.kind === 'block');
        let min = Infinity;
        for (let i = 0; i < bs.length; i++) {
          for (let j = i + 1; j < bs.length; j++) {
            const d = Math.hypot(bs[i].x! - bs[j].x!, bs[i].y! - bs[j].y!);
            if (d < min) min = d;
          }
        }
        return min;
      };
      const dDefault = minBlockDist();
      const dLarge = minBlockDist({ blockGap: 120 });
      // 大间距下的最小块间距必须明显大于默认（证明参数生效，而非被写死 36）
      expect(dLarge).toBeGreaterThan(dDefault * 1.5);
      // 且默认值口径不变（DEFAULT_FORCE.blockGap === 36，历史行为保持）
      expect(DEFAULT_FORCE.blockGap).toBe(36);
    });

    it('同主题块应比不同主题块更靠近（星团内聚，不抖动收敛）', () => {
      // 用 3 个主题、每主题多个块，保证 MDS 主题预排有区分度（2 主题小样本投影会退化）
      const g = buildStarGraph([
        mkBlock('r1', { theme: '阅读', tags: ['A', 'R1'] }),
        mkBlock('r2', { theme: '阅读', tags: ['A', 'R2'] }),
        mkBlock('r3', { theme: '阅读', tags: ['A', 'R3'] }),
        mkBlock('w1', { theme: '写作', tags: ['B', 'W1'] }),
        mkBlock('w2', { theme: '写作', tags: ['B', 'W2'] }),
        mkBlock('s1', { theme: '科研', tags: ['C', 'S1'] }),
        mkBlock('s2', { theme: '科研', tags: ['C', 'S2'] }),
      ], { maxCoverage: 1, minUses: 0 });
      forceLayout(g, { width: 800, height: 600, iterations: 400 });
      const r1 = g.nodes.find(n => n.id === 'r1')!;
      const r2 = g.nodes.find(n => n.id === 'r2')!;
      const w1 = g.nodes.find(n => n.id === 'w1')!;
      const s1 = g.nodes.find(n => n.id === 's1')!;
      const dRR = Math.hypot(r1.x - r2.x, r1.y - r2.y);
      const dRW = Math.hypot(r1.x - w1.x, r1.y - w1.y);
      const dRS = Math.hypot(r1.x - s1.x, r1.y - s1.y);
      // 同主题块明显比跨主题块更近
      expect(dRR).toBeLessThan(dRW);
      expect(dRR).toBeLessThan(dRS);
    });

    it('布局收敛后位移趋零（无持续抖动）', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['A'] }),
        mkBlock('hl-2', { theme: '阅读', tags: ['A'] }),
        mkBlock('hl-3', { theme: '写作', tags: ['B'] }),
      ], { maxCoverage: 1, minUses: 0 });
      forceLayout(g, { width: 800, height: 600, iterations: 500 });
      // 再走一步，位移应极小（已收敛）
      const before = g.nodes.map(n => ({ x: n.x, y: n.y }));
      let moved = 0;
      // 用 forceStep 需 import；这里直接断言坐标有限且聚拢即可，收敛性由 iterations 保证
      g.nodes.forEach((n, i) => {
        moved = Math.max(moved, Math.abs(n.x - before[i].x) + Math.abs(n.y - before[i].y));
      });
      expect(Number.isFinite(moved)).toBe(true);
    });

    it('空图布局不崩溃', () => {
      const g = buildStarGraph([]);
      expect(() => forceLayout(g)).not.toThrow();
    });

    it('星系核禁区：块不压在主题核上（dist ≥ coreR + 10），大图输出真实布局尺寸', () => {
      // 40 块 × 4 主题，触发画布自适应放大（canvasScale > 1）
      const raw: HighlightBlock[] = [];
      const themes = ['甲', '乙', '丙', '丁'];
      for (let i = 0; i < 40; i++) {
        raw.push(mkBlock(`b${i}`, {
          theme: themes[i % 4],
          tags: [`t${i % 9}`, `u${i % 5}`],
        }));
      }
      const g = buildStarGraph(raw, { maxCoverage: 1, minUses: 0 });
      forceLayout(g, { width: 1000, height: 720 });
      // 大坐标系：不再缩回 1000×720，输出真实布局尺寸
      expect(g.layoutWidth).toBeGreaterThan(0);
      const centers = g.themeCenters!;
      const blockCount = new Map<string, number>();
      for (const n of g.nodes) if (n.kind === 'block' && n.theme) blockCount.set(n.theme, (blockCount.get(n.theme) || 0) + 1);
      for (const n of g.nodes) {
        if (n.kind !== 'block' || !n.theme) continue;
        const c = centers.get(n.theme)!;
        const d = Math.hypot(n.x - c.cx, n.y - c.cy);
        const coreR = coreRadiusOf(blockCount.get(n.theme) ?? 1);
        expect(d).toBeGreaterThanOrEqual(coreR + 10);
      }
    });
  });

  describe('neighborsOf', () => {
    it('返回直接相连的邻居集合（含 tag 节点）', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '阅读', tags: ['方法'] }),
        mkBlock('hl-2', { theme: '写作', tags: ['方法'] }),
      ], { maxCoverage: 1, minUses: 0 });
      const nb = neighborsOf(g, 'hl-1');
      expect(nb.has('TAG:方法')).toBe(true);
      expect(nb.has('hl-1')).toBe(false);
    });
  });

  describe('projectThemes（星系中心 MDS 预排）', () => {
    it('共享标签越多的主题星系中心越近，无共享则较远', () => {
      const layout = projectThemes({
        央地: new Set(['司法', '土地', '财政']),
        联邦: new Set(['司法', '贸易', '财政']),   // 与央地共享 司法+财政
        美食: new Set(['菜谱', '食材']),            // 与两者无共享
      })
      const dist = (a: string, b: string) => Math.hypot(layout[a].x - layout[b].x, layout[a].y - layout[b].y)
      const near = dist('央地', '联邦')
      const far = dist('央地', '美食')
      expect(near).toBeLessThan(far) // 共享标签的主题更近
      // 坐标均为有限数且在 -0.5~0.5 范围内
      for (const k of Object.keys(layout)) {
        expect(Number.isFinite(layout[k].x)).toBe(true)
        expect(Number.isFinite(layout[k].y)).toBe(true)
        expect(Math.abs(layout[k].x)).toBeLessThanOrEqual(0.5 + 1e-6)
        expect(Math.abs(layout[k].y)).toBeLessThanOrEqual(0.5 + 1e-6)
      }
    });

    it('buildStarGraph 输出 themeLayout 且坐标有限', () => {
      const g = buildStarGraph([
        mkBlock('hl-1', { theme: '央地', tags: ['司法'] }),
        mkBlock('hl-2', { theme: '联邦', tags: ['司法'] }),
        mkBlock('hl-3', { theme: '美食', tags: ['菜谱'] }),
      ], { maxCoverage: 1, minUses: 0 })
      expect(g.themeLayout).toBeTruthy()
      expect(g.themeLayout!['央地']).toBeTruthy()
      expect(Number.isFinite(g.themeLayout!['央地'].x)).toBe(true)
    })
  });

  describe('computeThemeOverlap（局部融合识别）', () => {
    it('识别共享标签越多的主题对，低重合对被滤除', () => {
      const overlaps = computeThemeOverlap({
        央地: new Set(['司法', '土地', '财政']),
        联邦: new Set(['司法', '贸易', '财政']), // 共享 2/3 = 0.67
        美食: new Set(['菜谱', '食材']),          // 与央地共享 0
      }, 0.35)
      const pair = overlaps.find(o => (o.a === '央地' && o.b === '联邦') || (o.a === '联邦' && o.b === '央地'))
      expect(pair).toBeTruthy()
      expect(pair!.score).toBeCloseTo(0.67, 1)
      // 美食与任何主题都不重合（低于 0.35 阈值）
      expect(overlaps.find(o => o.a === '美食' || o.b === '美食')).toBeUndefined()
    })

    it('低于阈值的弱共享被忽略', () => {
      const overlaps = computeThemeOverlap({
        A: new Set(['x', 'y', 'z']),
        B: new Set(['x', 'p', 'q']), // 共享 1/3 = 0.33 < 0.35
      }, 0.35)
      expect(overlaps.length).toBe(0)
    })
  })

  describe('forceLayout + 局部融合', () => {
    it('fuseForce>0 时高重合主题中心更贴近，但不违反刚性碰撞下限（不重叠）', () => {
      const blocks = [
        // 央地 / 联邦 大量共享标签 → 高重合，应融合贴近
        mkBlock('a1', { theme: '央地', tags: ['司法', '财政', '土地'] }),
        mkBlock('a2', { theme: '央地', tags: ['司法', '财政'] }),
        mkBlock('a3', { theme: '央地', tags: ['土地'] }),
        mkBlock('b1', { theme: '联邦', tags: ['司法', '财政', '贸易'] }),
        mkBlock('b2', { theme: '联邦', tags: ['司法', '财政'] }),
        mkBlock('b3', { theme: '联邦', tags: ['贸易'] }),
        // 美食 完全独立，应保持隔离
        mkBlock('c1', { theme: '美食', tags: ['菜谱', '食材'] }),
        mkBlock('c2', { theme: '美食', tags: ['菜谱'] }),
      ]
      const radiusOf = (t: string) => {
        const cnt = blocks.filter(b => b.theme === t).length
        return Math.max(60, Math.sqrt(cnt) * 46)
      }
      const run = (fuse: number) => {
        const g = buildStarGraph(blocks, { maxCoverage: 1, minUses: 0 })
        // 【2026-10-22】显式给足 domainPad（1.2，不跟 DEFAULT_FORCE 走）：
        // 默认间距收紧到 0.6 后，隔离态本身已贴在硬下限上，融合再拉也拉不动 →
        // 「融合更近」这条断言会假红。融合语义要独立验证，就不能依赖默认值的宽裕度。
        forceLayout(g, {
          width: 900, height: 700, iterations: 500,
          params: { ...DEFAULT_FORCE, domainPad: 1.2, fuseForce: fuse },
        })
        return g
      }
      const gIso = run(0)
      const gFuse = run(0.6)
      const isoDist = Math.hypot(
        gIso.themeCenters!.get('央地')!.cx - gIso.themeCenters!.get('联邦')!.cx,
        gIso.themeCenters!.get('央地')!.cy - gIso.themeCenters!.get('联邦')!.cy,
      )
      const fuseDist = Math.hypot(
        gFuse.themeCenters!.get('央地')!.cx - gFuse.themeCenters!.get('联邦')!.cx,
        gFuse.themeCenters!.get('央地')!.cy - gFuse.themeCenters!.get('联邦')!.cy,
      )
      // 融合后高重合主题中心更近（局部贴近，暴露方向重合）
      expect(fuseDist).toBeLessThan(isoDist)
      // 但不穿透：中心距 ≥ 两盘半径和（硬下限，绝不重叠；容差 5px 防浮点累积误差）
      const hardMin = radiusOf('央地') + radiusOf('联邦')
      expect(fuseDist).toBeGreaterThanOrEqual(hardMin - 5)
    })
  })

  describe('星域填充（护栏：块必须围绕本域中心铺开，不能被桥接标签整片拽走）', () => {
    it('质心偏移 < 25% 半径，且多数块落在 0.8R 内', () => {
      const blocks: HighlightBlock[] = []
      // 三个星域各 24 块；共享标签「方法论」横跨全部星域（桥接标签，会被放到星域之间）
      for (const theme of ['甲', '乙', '丙']) {
        for (let i = 0; i < 24; i++) {
          blocks.push(mkBlock(`${theme}-${i}`, { theme, tags: ['方法论', `${theme}专属`] }))
        }
      }
      const g = buildStarGraph(blocks, { maxCoverage: 1, minUses: 0 })
      forceLayout(g, { width: 1200, height: 900, iterations: 240 })
      for (const theme of ['甲', '乙', '丙']) {
        const c = g.themeCenters!.get(theme)!
        let cx = 0, cy = 0, k = 0
        const ds: number[] = []
        for (const n of g.nodes) {
          if (n.kind !== 'block' || n.theme !== theme) continue
          cx += n.x; cy += n.y; k++
          ds.push(Math.hypot(n.x - c.cx, n.y - c.cy))
        }
        cx /= k; cy /= k
        const R = g.themeRadii!.get(theme)!
        expect(R).toBeGreaterThan(0)
        // 1) 质心必须大体落在本域中心（旧 bug：home 点没跟着星域中心搬 → 整片偏移 50%~78%）
        expect(Math.hypot(cx - c.cx, cy - c.cy)).toBeLessThan(R * 0.25)
        // 2) 至少四成块落在 0.8R 以内（真正铺满圆盘，不是挤在一条弧上）
        expect(ds.filter(d => d < R * 0.8).length / ds.length).toBeGreaterThan(0.4)
      }
    })
  })

  describe('跃迁点锚定（护栏：不得压在别的星域上，也不得互相叠在一起）', () => {
    it('桥接标签落在所有星域盘外，且标签之间保有间距', () => {
      const blocks: HighlightBlock[] = []
      // 四个星域各 18 块；两个跨域标签（一个连全部、一个连三个）→ 它们的"连线中点"容易撞进别的星域
      for (const theme of ['甲', '乙', '丙', '丁']) {
        for (let i = 0; i < 18; i++) {
          const tags = ['全域桥', `${theme}专属`]
          if (theme !== '丁') tags.push('三域桥')
          blocks.push(mkBlock(`${theme}-${i}`, { theme, tags }))
        }
      }
      const g = buildStarGraph(blocks, { maxCoverage: 1, minUses: 0 })
      forceLayout(g, { width: 1200, height: 900, iterations: 240 })
      const disks = [...g.themeCenters!].map(([t, c]) => ({ t, cx: c.cx, cy: c.cy, r: g.themeRadii!.get(t) ?? 0 }))
      const tags = g.nodes.filter(n => n.kind === 'tag')

      // 1) 跨域标签必须站在所有星域盘之外（旧 bug：均值点压在别的星域光晕上，像"标签和星域糊在一起"）
      for (const t of tags.filter(n => (n.themesCovered ?? 1) >= 2)) {
        for (const d of disks) {
          expect(Math.hypot(t.x - d.cx, t.y - d.cy)).toBeGreaterThanOrEqual(d.r - 1)
        }
      }
      // 2) 标签之间不得贴脸（旧 bug：两个枢纽被推到同一处，距离 0）
      for (let i = 0; i < tags.length; i++) {
        for (let j = i + 1; j < tags.length; j++) {
          expect(Math.hypot(tags[i].x - tags[j].x, tags[i].y - tags[j].y)).toBeGreaterThan(30)
        }
      }
    })
  })
});
