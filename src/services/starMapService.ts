// 星图（Constellation）数据层：二分图模型 —— 块节点 + 标签节点。
//   - block 节点：每个高亮块（名称=标题/内容），颜色按主题分组（同主题同色 → 星团感）
//   - tag 节点：每个一级标签（小灰节点），作为「中间节点」连通同标签的块
//   - 边：block → tag（block 含该标签则连），权重=1（不造块↔块共现边，避免 n² 边爆炸与抖动）
// 力导向（v2 模型：「主题固定星系 + 标签被动定位」）：
//   - 主题中心：layoutThemeCenters 刚性碰撞预排，星域彼此最小间距、绝不重叠（改掉旧「球形护盾」的互穿）。
//   - block 节点：受「本主题中心引力(clusterForce) + 块间硬斥力 + 与标签弱边引力」，聚成清晰星团、内部有空隙。
//   - tag 节点：【不主动牵引】任何 block，位置 = 所连接 block 的加权平均，自然落在星域内部或星域间桥梁处。
// ⚠️ 绝不对单个节点施加全局中心力（会压成一坨）；主题中心间距由刚性碰撞保证。
// 深度参考 Obsidian 关系图谱范式（节点 + 边 + 力导向 + 点击高亮邻居），但不索引双链/附件。
// 纯逻辑、零 React / 零 Obsidian 依赖；布局自实现轻量力导向（不引 d3，遵循零依赖铁律）。
import { HighlightBlock } from '../types'
import { getThemeColor as sharedThemeColor } from '../utils/helpers'
import { calculateHealthMetrics } from '../core/healthCalculations'

export type StarNodeKind = 'block' | 'tag'

// 确定性伪随机：基于字符串种子，保证同一节点每次布局初值一致（消除「重算即跳动」）。
function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 无主题高亮块归入的「降级星域」名（视觉降级的灰边星域，不参与主题融合与相似度投影） */
export const UNCLASSIFIED = '未分类'

// —— 星等（Magnitude）：健康分 → 节点透明度 ——
// 天文隐喻：星等越小越亮；此处反其道用「亮度权重」，值越大越显眼（对 UI 更直观）。
// 映射区间 [MIN_MAG, 1]：低分块也保留 0.3 的可见度（不因低分而彻底隐形、丢失定位），
// 高分块达到 1（完全不透明）。0.3 的下限经权衡：低于 0.25 时深色背景上几乎不可见。
export const MAG_MIN = 0.3
/** 健康分(0~100) → 星等(0.3~1)。分段线性：40 分以下压在下限区，避免大量低分块全都糊成一片 */
export function magnitudeOf(healthScore: number): number {
  const s = Math.max(0, Math.min(100, healthScore))
  // 低于 40 分：保持下限（不隐形，但也不再更淡）；40 分以上线性升到 1
  if (s <= 40) return MAG_MIN
  return MAG_MIN + ((s - 40) / 60) * (1 - MAG_MIN)
}

export interface StarNode {
  id: string          // 块 id（block）/ 'TAG:标签名'（tag）
  label: string       // 显示名（标签为一级名）
  kind: StarNodeKind
  theme?: string      // 仅 block：所属主题（颜色分组 + 星团归属依据）
  color: string       // 填充色（主题节点用用户设置的真实颜色）
  degree: number      // 连边数（布局后填充）
  blockCount?: number // 仅主题星团：该主题下的高亮块数，用于主题核大小
  noTag?: boolean     // 仅 block：无标签（其标签全被通用/低频过滤，或本身无标签）→ 渲染为「暗星」
  isUnclassified?: boolean // 仅 block：无主题（归入「未分类」降级星域）
  healthScore?: number // 仅 block：健康分 0~100（小镇居民「心情值」的底层分），星等的数据源
  magnitude?: number   // 仅 block：星等 0~1（由 healthScore 归一化，驱动节点透明度）
  charCount?: number   // 仅 block：内容字数，用于星图节点名称后缀（信息更丰富，一眼看出块的体量）
  // 仅 tag 节点：
  parent?: string     // 父级标签（如 '阅读/方法' 的父为 '阅读'），一级标签为空
  fullPath?: string   // 完整路径（'阅读/方法/速读'）
  coverage?: number   // 覆盖率 = 使用块数 / 总块数（0~1），用于识别通用标签
  isCommon?: boolean  // 是否通用标签（覆盖率超阈值或被显式过滤）
  themesCovered?: number // 该标签连接的不同主题数（≥2 = 跨主题桥接标签，如「司法」缝合央地与联邦）
  dominantTheme?: string // 该标签使用最多的主题（作为 tag 的归属星域，避免标签漂到中央把各星域拉混）
  x: number           // 布局坐标
  y: number
  homeX?: number      // 星域圆盘内的确定性 home 位置，用于替代「半径弹簧」实现实心填充
  homeY?: number
}

export interface StarEdge {
  source: string      // 块 id
  target: string      // 'TAG:标签名'
  weight: number      // 1（每个标签归属）
}

export interface StarGraph {
  nodes: StarNode[]
  edges: StarEdge[]
  totalBlocks: number // 用于覆盖率计算的块总数
  themeLayout?: Record<string, { x: number; y: number }> // 主题中心预排坐标（按主题标签相似度 MDS 投影，单位：画布比例 -0.5~0.5）
  themeSizes?: Record<string, number> // 每个主题的恒星(块)数量，用于星域间斥力按规模推离
  themeTags?: Record<string, Set<string>> // 每个主题的标签集合（用于 computeThemeOverlap / 局部融合）
  themeCenters?: Map<string, { cx: number; cy: number }> // 【布局后】实际主题中心坐标（含融合微调），供渲染层画星域晕染
  themeRadii?: Map<string, number> // 【布局后】每个主题星域实际半径 = 中心到最远 block 距离（晕染圆与之同源，边界=真实铺开）
  tagTargets?: Map<string, { x: number; y: number }> // 【布局后】每个标签节点的"应落点"：单主题→该主题中心；桥接(≥2主题)→所连星域中心连线中点（落在星域之间，不再塌缩画布正心）
  layoutWidth?: number  // 【布局后】实际布局画布宽（含自适应放大）：节点坐标的真实值域，渲染层据此 fit 视图
  layoutHeight?: number // 【布局后】实际布局画布高
}

/** 星系核半径（单一真相源）：渲染层画核、布局层算「核禁区」必须共用同一公式，否则禁区与实际圆盘对不上。
 *  下限 16（大于最大恒星 12.5），随星域规模 sqrt 增长、封顶 42。 */
export function coreRadiusOf(count: number): number {
  return Math.min(42, Math.max(16, 9 + Math.sqrt(count) * 2.0))
}

/** 过滤选项：控制哪些标签参与成图（避免通用标签污染） */
export interface StarFilter {
  /** 隐藏覆盖率超过该比例的标签（0~1），默认 0.5（被超半数块使用的标签视为通用，默认隐藏） */
  maxCoverage?: number
  /** 隐藏使用块数少于该值的标签（默认 1，即保留所有出现过的标签） */
  minUses?: number
  /** 是否按一级标签聚合（true：'a/b/c'→'a'；false：保留每一级为独立节点）。默认 true */
  collapseLevels?: boolean
}

export const DEFAULT_STAR_FILTER: StarFilter = {
  maxCoverage: 0.5,
  minUses: 1,
  collapseLevels: true,
}

// 主题颜色：统一委托共享 getThemeColor（utils/helpers），保证全插件同一主题同色。
// 优先用户真实色（ThemeConfig.color），未在 settings 注册则稳定 hash 兜底，绝不灰显。
function themeColor(name: string, themes?: { name: string; color: string }[], tagColors?: Record<string, string>): string {
  return sharedThemeColor(name || undefined, themes, tagColors)
}
const TAG_COLOR = '#8b93a7' // 标签节点中性灰青

// 稳健性：脏数据块字段归一（遵循脏数据块字段归一铁律）
function asStrArray(v: any): string[] {
  if (Array.isArray(v)) return v.filter((x: any) => typeof x === 'string')
  if (typeof v === 'string') return [v]
  return []
}
function asStr(v: any): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}

/** 取一级标签（'a/b/c' → 'a'） */
function firstLevel(tag: string): string {
  return tag.split('/')[0]
}

/** 取块的展示名（标题优先，否则内容截断，最多 10 字超出省略号，避免名称重叠） */
function blockLabel(b: HighlightBlock): string {
  const raw = asStr(b.title).trim() || asStr(b.content).trim()
  if (!raw) return '(无题)'
  return raw.length > 10 ? raw.slice(0, 9) + '…' : raw
}

/**
 * 从全部高亮块构建二分星图：block 节点 + tag 节点 + block→tag 边。
 * 主题色按出现顺序分配；同一主题的所有块共享同一种颜色，形成视觉星团分组。
 * 支持标签层级（collapseLevels=false 时每一级都是独立节点，保留 parent/fullPath 上下文）
 * 与通用标签过滤（maxCoverage / minUses），避免「高亮块/待读」类高频标签把所有块吸成一坨。
 * 主题色优先使用用户配置的「真实颜色」（themes），脏数据/未录入才回退色板。
 * @param filter 过滤与层级配置（见 DEFAULT_STAR_FILTER）
 * @param themes 用户配置的主题列表（含真实 color），用于主题星团着色
 */
export function buildStarGraph(
  blocks: HighlightBlock[],
  filter: StarFilter = DEFAULT_STAR_FILTER,
  themes?: { name: string; color: string }[],
): StarGraph {
  const safeBlocks = (blocks || [])
    .filter(Boolean)
    .map(b => ({
      id: asStr(b.id) || '',
      label: blockLabel(b),
      theme: asStr(b.theme) || UNCLASSIFIED,
      // 星等（健康分）计算所需原始字段：完整度/更新/肥胖/年龄 + 用户评分 + 引用数
      content: asStr(b.content),
      createdAt: typeof b.createdAt === 'number' ? b.createdAt : Date.now(),
      updateCount: typeof b.updateCount === 'number' ? b.updateCount : 0,
      userRating: (b as any).userRating ?? null,
      referenceCount: typeof b.referenceCount === 'number' ? b.referenceCount : 0,
      note: asStr(b.note),
      // 标签：按层级展开为各级路径（'a/b/c' → ['a','a/b','a/b/c']），便于下钻与父级聚合
      tags: asStrArray(b.tags)
        .map(asStr)
        .filter(Boolean)
        .flatMap(t => {
          const parts = t.split('/').map(s => s.trim()).filter(Boolean)
          const acc: { path: string; parent: string }[] = []
          let cur = ''
          for (const p of parts) {
            cur = cur ? `${cur}/${p}` : p
            acc.push({ path: cur, parent: cur.includes('/') ? cur.slice(0, cur.lastIndexOf('/')) : '' })
          }
          return acc
        }),
    }))
    .filter(b => b.id)

  const totalBlocks = safeBlocks.length

  // 主题 → 颜色（优先用户真实色，未配置才回退色板）
  const themeColorMap = new Map<string, string>()
  const colorOf = (theme: string): string => {
    let c = themeColorMap.get(theme)
    if (!c) {
      c = themeColor(theme, themes)
      themeColorMap.set(theme, c)
    }
    return c
  }

  // 一级标签聚合（collapseLevels 时把多级的子标签并入其一级父）
  const collapse = filter.collapseLevels !== false
  const tagUses = new Map<string, number>()   // 参与成图的标签路径 → 使用块数
  const tagParent = new Map<string, string>()
  const blockTags = new Map<string, Set<string>>() // blockId → 实际成图标签路径集合
  const themeTags = new Map<string, Set<string>>()  // 主题 → 标签集合（用于 MDS 星系预排）

  for (const b of safeBlocks) {
    const set = new Set<string>()
    if (!themeTags.has(b.theme)) themeTags.set(b.theme, new Set<string>())
    for (const t of b.tags) {
      const key = collapse ? t.path.split('/')[0] : t.path
      set.add(key)
      tagParent.set(key, collapse ? '' : t.parent)
      themeTags.get(b.theme)!.add(key)
    }
    blockTags.set(b.id, set)
    for (const key of set) tagUses.set(key, (tagUses.get(key) || 0) + 1)
  }

  // 过滤通用标签 / 低频标签
  // maxCov 提高至 0.85：只隐藏"几乎块块都用"的元标签（如"阅读/方法"），保留有价值的常用标签成图，
  // 避免把 125 块过滤到只剩 6 个孤立标签、连线稀疏的问题。
  const maxCov = filter.maxCoverage ?? 0.85
  const minUses = filter.minUses ?? 1
  const hiddenTags = new Set<string>()
  for (const [key, uses] of tagUses) {
    const cov = totalBlocks ? uses / totalBlocks : 0
    if (cov > maxCov || uses < minUses) hiddenTags.add(key)
  }

  const nodes: StarNode[] = []
  const edges: StarEdge[] = []
  /** 边端点索引：此前每条边两次 nodes.find，建图整体 O(E·V) */
  const nodeById = new Map<string, StarNode>()
  const seenTag = new Set<string>()
  // 每个 tag 连接的去重主题集合，用于识别「跨主题桥接标签」（如「司法」缝合央地与联邦星团）
  const tagThemes = new Map<string, Set<string>>()
  // tagId → 各主题使用计数，用于确定 tag 的归属星域（dominantTheme）
  const tagThemeCounts = new Map<string, Map<string, number>>()

  for (const b of safeBlocks) {
    // 无标签块：该块所有标签都被过滤（通用/低频）或本身无标签 → 标记为「暗星」
    const visTags = [...(blockTags.get(b.id) ?? [])].filter(k => !hiddenTags.has(k))
    // 星等：复用小镇居民「心情值」的底层健康分（calculateHealthMetrics 单一真相源，避免公式漂移）。
    // 未评分不惩罚（该函数已保证 rating=null 不计入基础分），故未评分块仍可按完整度/更新度获得合理星等。
    const hm = calculateHealthMetrics(b as unknown as HighlightBlock, b.referenceCount)
    const blockNode: StarNode = {
      id: b.id, label: b.label, kind: 'block',
      theme: b.theme, color: colorOf(b.theme), degree: 0, x: 0, y: 0,
      noTag: visTags.length === 0,
      isUnclassified: b.theme === UNCLASSIFIED,
      healthScore: hm.healthScore,
      magnitude: magnitudeOf(hm.healthScore),
      charCount: b.content.length,
    }
    nodes.push(blockNode)
    nodeById.set(b.id, blockNode)
    const tags = blockTags.get(b.id)!
    for (const key of tags) {
      if (hiddenTags.has(key)) continue // 通用/低频标签不连边、不建节点
      const tagId = `TAG:${key}`
      if (!tagThemes.has(tagId)) tagThemes.set(tagId, new Set<string>())
      tagThemes.get(tagId)!.add(b.theme)
      if (!tagThemeCounts.has(tagId)) tagThemeCounts.set(tagId, new Map<string, number>())
      const tc = tagThemeCounts.get(tagId)!
      tc.set(b.theme, (tc.get(b.theme) || 0) + 1)
      if (!seenTag.has(tagId)) {
        seenTag.add(tagId)
        const uses = tagUses.get(key) || 0
        const cov = totalBlocks ? uses / totalBlocks : 0
        const tagNode: StarNode = {
          id: tagId, label: key.split('/').pop() as string, kind: 'tag', color: TAG_COLOR,
          parent: tagParent.get(key) || undefined, fullPath: key, coverage: cov,
          isCommon: cov > maxCov, themesCovered: 1, degree: 0, x: 0, y: 0,
        }
        nodes.push(tagNode)
        nodeById.set(tagId, tagNode)
      }
      edges.push({ source: b.id, target: tagId, weight: 1 })
      const bn = nodeById.get(b.id)
      const tn = nodeById.get(tagId)
      if (bn) bn.degree++
      if (tn) tn.degree++
    }
  }
  // 回填跨主题计数 & 标签归属星域
  for (const node of nodes) {
    if (node.kind === 'tag') {
      node.themesCovered = tagThemes.get(node.id)?.size ?? 1
      const counts = tagThemeCounts.get(node.id)
      if (counts) {
        let bestTheme = ''
        let bestCount = -1
        for (const [theme, cnt] of counts) {
          if (cnt > bestCount) {
            bestCount = cnt
            bestTheme = theme
          }
        }
        node.dominantTheme = bestTheme || undefined
      }
    }
  }

  // 星系中心预排：按主题标签相似度 MDS 投影（共享标签越多，星系中心越近）
  const themeLayout = projectThemes(Object.fromEntries([...themeTags.entries()].map(([k, v]) => [k, v])))

  // 统计每个主题的恒星(块)数量，供域间斥力按规模推离，避免大星域把小星域挤没
  const themeSizes: Record<string, number> = {}
  for (const node of nodes) {
    if (node.kind === 'block') {
      const t = node.theme || '未分类'
      themeSizes[t] = (themeSizes[t] || 0) + 1
    }
  }

  return {
    nodes, edges, totalBlocks, themeLayout, themeSizes,
    themeTags: Object.fromEntries([...themeTags.entries()].map(([k, v]) => [k, v])),
  }
}

/**
 * 力导向可调参数（对齐 Obsidian 图谱 Forces 面板）。
 * 新模型（v2）：「主题固定星系 + 标签被动定位」
 *   - 主题中心：刚性碰撞布局，彼此最小间距 = 各自星域半径 + PADDING，绝不重叠（改掉旧「球形护盾」的互穿）。
 *   - 块节点：受【本主题中心引力】+【块间硬斥力】+【与标签的弱边引力】，聚成清晰星团。
 *   - 标签节点：不主动牵引任何块；位置 = 它所连接块的加权平均，自然落在所属星域内部或星域之间的桥梁处。
 */
export interface ForceParams {
  // 所有默认值一律见下方 DEFAULT_FORCE（唯一真相源），此处不再写死数字，避免注释与代码漂移。
  charge?: number       // 节点间斥力强度（越大越分散）
  linkDistance?: number // block→tag 连线相对长度系数（以 sqrt(面积/节点数) 为基准；越大连线越舒展，但建议 ≤2.5 防止飞框）
  centerForce?: number  // ⚠️ 全局向心力：【永久锁定为 0】。一旦对单个节点施加"吸向正中"的力，所有星域都会被压成一坨泥巴。
                          //    星图舞台必须留给"各主题自己的引力井"，绝不可开启此力。
  clusterForce?: number // 块→主题中心引力强度（星团聚拢度）：越大星团越紧凑
  domainPad?: number    // 星域间最小间隙系数（画布比例）：两星域中心间距 ≥ 半径之和 + domainPad×大半径。
                          //    >0 保证星域互相分开、不重叠交合；=0 则允许相切。
  tagForce?: number     // 标签对连接块的【弱边引力】（仅维持连线可见，不主导位置）。
                          //    ⚠️ 注意：标签本身【不主动牵引】块，它只是被动浮在所连接块的加权平均位置。
  fuseForce?: number    // 【局部融合敏感度】（0=完全隔离）：两个主题共享标签越多、越可能方向重合，
                          //    对这两主题中心加一条弱引力，让高重合星域局部靠近甚至轻微交叠，暴露"主题方向高度重合"。
                          //    >0 才会触发融合；值越大靠拢越强。整体隔离由刚性碰撞下限保证，融合只是"把中心拉近些"。
  damping?: number      // 速度阻尼（每步位移衰减），越大越稳
  maxVelocity?: number  // 单步最大位移比例
  blockGap?: number     // 块↔块最小可读间距（含半径+文字标签占位）；星图面板「块间距」滑块绑定它
  }

/**
 * 主题间重合度（用于局部融合）：返回 pairwise 的重合评分。
 * overlap(A,B) = 共享标签数 / min(|标签A|, |标签B|)，∈[0,1]；=1 表示两主题标签完全互为子集。
 * 仅取 ≥0.35 的对，避免弱相关噪声触发融合。纯逻辑、零依赖。
 */
export interface ThemeOverlap {
  a: string
  b: string
  score: number
}
export function computeThemeOverlap(
  themeTags: Record<string, Set<string>>,
  threshold = 0.35,
): ThemeOverlap[] {
  const themes = Object.keys(themeTags)
  const out: ThemeOverlap[] = []
  for (let i = 0; i < themes.length; i++) {
    for (let j = i + 1; j < themes.length; j++) {
      const A = themeTags[themes[i]]
      const B = themeTags[themes[j]]
      if (A.size === 0 || B.size === 0) continue
      let inter = 0
      for (const t of A) if (B.has(t)) inter++
      const score = inter / Math.min(A.size, B.size)
      if (score >= threshold) out.push({ a: themes[i], b: themes[j], score })
    }
  }
  return out
}

/** UI 与 service 共享的默认力参数（唯一真相源，防止面板默认值和力模型默认值漂移）。 */
export const DEFAULT_FORCE: Required<ForceParams> = {
  charge: 0.95,          // 斥力基数：0.6→0.95，节点更舒展、缓解拥挤堆叠（配合硬碰撞避免贴脸）
  linkDistance: 1.25,    // 归属边更拉开，关系更清晰
  centerForce: 0,        // 永久锁定 0：绝不开启全局中心力
  clusterForce: 0.7,     // 块→主题中心引力：给斥力留空间，避免把块压成密团
  // 星域间最小间隙：中心距 ≥ 半径和 + domainPad×大半径。
  // 【2026-10-22 收紧 1.30 → 0.60】1.30 是当年为治"星系大面积重叠"加的保险，但那时半径是用
  // sqrt(cnt)*46 瞎估的；改成"两遍布局 + 实测半径"后不再需要这么大的冗余 ——
  // 实测整图从 4859×3471 压到 3380×2414（线性小 30%），星域之间仍不重叠，节点在屏幕上更大更聚气。
  domainPad: 0.60,
  tagForce: 0.08,        // 标签弱边引力（仅维持连线可见）
  fuseForce: 0.0,        // 局部融合敏感度：0=完全隔离；>0 让高重合主题星域局部靠近，暴露方向重合
  damping: 0.9,
  maxVelocity: 0.08,
  blockGap: 36,          // 块↔块最小可读间距：34→36，中文长标签更舒展（星图面板滑块可调）
}

/**
 * 力参数唯一解析入口：调用方只传「要覆盖的字段」，其余一律回落到 DEFAULT_FORCE。
 * 以前 forceStep 里对 charge / linkDistance / clusterForce 等字段各写了一套硬编码兜底，
 * 与界面默认值分叉（接口注释甚至写了第三套）；现在先在这里合并成完整的
 * Required<ForceParams>，下游只读字段、不再各自兜底。显式 undefined 视为「未覆盖」。
 */
export function resolveForceParams(params?: ForceParams): Required<ForceParams> {
  const out: Required<ForceParams> = { ...DEFAULT_FORCE }
  if (params) {
    for (const key of Object.keys(DEFAULT_FORCE) as (keyof ForceParams)[]) {
      const v = params[key]
      if (v !== undefined) Object.assign(out, { [key]: v })
    }
  }
  return out
}
/**
 * 轻量力导向布局（自实现，零依赖）。
 * 力模型：库仑斥力（所有节点间）+ 胡克引力（block→tag 归属边）+ 簇内引力（同主题 block 靠拢）+ 向心归中。
 * 二分图：block 只连 tag，边稀疏（n×k），各力方向一致 → 收敛稳定、不抖动。
 * 内部用 `forceStep` 单步推进，供 UI 一次性收敛 / 拖拽重排 / 参数实时调节。
 * 初始撒点：block 按主题分簇（星团感），tag 散布中央（作为枢纽）。
 */
export function forceLayout(
  graph: StarGraph,
  opts: { width?: number; height?: number; iterations?: number; params?: ForceParams } = {}
): StarGraph {
  const it = forceLayoutSteps(graph, opts)
  // 同步跑完：保持既有调用方行为不变（同样顺序、同样步数、同样结果）
  while (!it.next().done) { /* noop */ }
  return graph
}

/**
 * 分帧版布局：每次 next() 推进一轮迭代，并把进度（0..1）yield 出来。
 * UI 侧按时间片驱动（每帧约 12ms），避免几千节点时同步阻塞造成白屏。
 */
export function* forceLayoutSteps(
  graph: StarGraph,
  opts: { width?: number; height?: number; iterations?: number; params?: ForceParams } = {}
): Generator<number, StarGraph, void> {
  const baseW = opts.width ?? 1000
  const baseH = opts.height ?? 720
  const n = graph.nodes.length
  const iterations = opts.iterations ?? Math.max(220, Math.min(800, n * 5 + 140))
  // 先把「部分覆盖」补成完整参数：下面所有读参数的地方只认 fp，不再各自 ?? 兜底。
  const fp = resolveForceParams(opts.params)

  const themeOrder: string[] = []
  const themeBlockCount = new Map<string, number>()
  for (const node of graph.nodes) {
    if (node.kind === 'block' && node.theme && !themeBlockCount.has(node.theme)) {
      themeOrder.push(node.theme)
    }
    if (node.kind === 'block' && node.theme) {
      themeBlockCount.set(node.theme, (themeBlockCount.get(node.theme) || 0) + 1)
    }
  }
  // 【画布自适应放大】星域半径随块数增长（≈ sqrt(cnt)*48）。当主题多、块多时，固定 1000×720 的
  // 画布已装不下所有星域的"领土"，刚性碰撞会被软墙钉在边界 → 星团大面积重叠。
  // 故先按各星域需求面积总量等比放大「布局画布」，布局完再把坐标整体等比缩回视口（见函数末尾）。
  // 等比缩放不破坏「互不重叠」的相对关系，渲染层 viewBox 仍为 VW×VH，无需改动。
  const padF = 1 + fp.domainPad
  let needArea = 0
  for (const c of themeBlockCount.values()) {
    const r = Math.max(64, Math.sqrt(c) * 48) * padF
    needArea += Math.PI * r * r
  }
  const canvasScale = Math.max(1, Math.min(3.6, Math.sqrt(needArea / (baseW * baseH)) * 1.15))
  const width = baseW * canvasScale
  const height = baseH * canvasScale

  // 星域理想半径（块围绕主题中心聚簇所需领土）：随 sqrt(块数) 亚线性增长 + 兜底
  // 系数 48：预估半径既要给块留呼吸空间，又不能过大导致刚性碰撞在有限画布里排不开（反而中心重叠）。
  const themeRadius = (t: string): number => {
    const cnt = themeBlockCount.get(t) ?? 1
    return Math.max(64, Math.sqrt(cnt) * 48)
  }
  // 主题间重合度（局部融合）：基于 buildStarGraph 已经算好的 themeTags 推断，哪些主题方向高度重合
  const overlaps = computeThemeOverlap(graph.themeTags ?? {}, 0.35)
  // 「未分类」降级星域：不参与 MDS 相似度投影，也不参与真实主题间的刚性碰撞与融合，
  // 单独安置在画布角落（右下），避免它把真实主题星域挤开或与之融合。
  const realThemes = themeOrder.filter(t => t !== UNCLASSIFIED)
  const hasUnclassified = themeOrder.length !== realThemes.length

  // 主题中心刚性碰撞预排：MDS 投影决定相对方位（共享标签越近），刚性碰撞保证最小间距；
  // 若开启 fuseForce，高重合主题预排更近，形成"局部贴近"而非全局散开。
  const themeSlot = layoutThemeCenters(realThemes, graph.themeLayout ?? {}, {
    width, height, radiusOf: themeRadius, pad: fp.domainPad,
    overlaps, fuseForce: fp.fuseForce,
  })
  // 给「未分类」一个固定的角落槽位（真实主题已排完，不会与之碰撞）
  if (hasUnclassified) {
    themeSlot.set(UNCLASSIFIED, { cx: width - 120, cy: height - 110 })
  }

  // 【优化 B：标签应落点 tagTargets】不再用"连接块算术平均质心"（高频共享标签会塌缩到画布正心，
  // 形成中央孤点放射、把各星域拉混）。改为：
  //  - 单主题标签（themesCovered<=1）：落在该主题中心（星域内）。
  //  - 桥接标签（themesCovered>=2）：落在其所连各星域中心的【连线中点】，真正位于星域之间。
  // 该目标点固定，forceStep 用 tagTargets 牵引标签（替代每步重算的质心）。
  // 【优化 C：blockById 索引】O(n) 构建，替代标签建目标时每边 O(节点) 的 find。
  const blockById = new Map<string, StarNode>()
  for (const node of graph.nodes) if (node.kind === 'block') blockById.set(node.id, node)
  const tagTargets = new Map<string, { x: number; y: number }>()
  for (const node of graph.nodes) {
    if (node.kind !== 'tag') continue
    const fallback = (node.dominantTheme ? [node.dominantTheme] : [])
    // 用该标签实际连接的主题集合（从边推断更准）：收集相邻 block 的 theme
    const connThemes = new Set<string>()
    for (const e of graph.edges) {
      if (e.target !== node.id) continue
      const blk = blockById.get(e.source)
      if (blk && blk.theme) connThemes.add(blk.theme)
    }
    const tset = connThemes.size ? [...connThemes] : fallback
    if (tset.length === 0) {
      tagTargets.set(node.id, { x: width / 2, y: height / 2 })
    } else if (tset.length === 1) {
      const c = themeSlot.get(tset[0])!
      tagTargets.set(node.id, { x: c.cx, y: c.cy })
    } else {
      let sx = 0, sy = 0, valid = 0
      for (const t of tset) {
        const c = themeSlot.get(t)
        if (c) { sx += c.cx; sy += c.cy; valid++ }
      }
      tagTargets.set(node.id, { x: sx / valid, y: sy / valid })
    }
  }

  // 初始撒点：块围绕本主题中心圆盘填充；标签从其归属星域中心起步（forceStep 会重定位到目标点）。
  // ⚠️ 全量确定性：此处【绝不可】用 Math.random —— 标签初值会改变整个力迭代路径，
  // 导致同一份数据每次重算得到不同布局（表现为"位置在几个结果间循环跳动"）。
  const perThemeCount = new Map<string, number>()
  for (const node of graph.nodes) {
    if (node.kind === 'tag') {
      // 以 dominantTheme 的星域中心为起点（无归属则画布中心），小幅确定性抖动
      const home = (node.dominantTheme && themeSlot.get(node.dominantTheme)) || { cx: width / 2, cy: height / 2 }
      const tr = mulberry32(hashStr(node.id))
      node.x = home.cx + (tr() - 0.5) * 40
      node.y = home.cy + (tr() - 0.5) * 40
    } else {
      const slot = themeSlot.get(node.theme || '未分类')!
      const t = node.theme || '未分类'
      const cnt = perThemeCount.get(t) || 0
      perThemeCount.set(t, cnt + 1)
      // 初始撒点改为填充星域圆盘内部：半径按 0~targetR 随机，角度也随机。
      // 避免 cnt*2.399 黄金角导致节点整齐排在圆周上。
      // 关键：用基于 id 的确定性伪随机（而非 Math.random），保证同一节点每次布局初值一致，
      // 消除「重新计算结果跳动」的观感；收敛位置仍由力模型决定，确定性只影响起点分布均匀度。
      const seed = hashStr(node.id)
      const rnd = mulberry32(seed)
      const tbCount = themeBlockCount.get(t) ?? 1
      // 星域 targetR 继续收紧（44→40），星团更紧凑、光晕半径更小，从根上缓解相邻星域色块重叠。
      const targetR = Math.max(54, Math.sqrt(tbCount) * 40) * (node.noTag ? 1.22 : 1)
      const a = rnd() * Math.PI * 2
      // 【星系核禁区】撒点从核外起步（coreR + 呼吸空隙），初始就不压在星系核上；
      // 力迭代中的核禁区推力（forceStep）负责维持这条红线。
      const coreR = coreRadiusOf(tbCount)
      const rIn = coreR + 14
      const rr = rIn + Math.sqrt(rnd()) * Math.max(10, targetR * 0.82 - rIn) + (rnd() - 0.5) * 10
      node.homeX = slot.cx + Math.cos(a) * rr
      node.homeY = slot.cy + Math.sin(a) * rr
      node.x = node.homeX
      node.y = node.homeY
    }
  }

  // —— 两遍布局，根治"星域融合" ——
  // 第一遍：粗略布局，目的是量出每个主题 REAL 铺开半径（之前刚性碰撞用 sqrt(cnt)*46 预估，
  // 严重低估实际 200~234px 的散开，导致以为隔开了、实际已渗透 → 视觉融合）。
  const measureIter = Math.max(60, Math.floor(iterations * 0.4))
  const totalIter = measureIter + iterations
  for (let it = 0; it < measureIter; it++) {
    forceStep(graph, {
      width, height, params: fp, cooling: 1 - it / measureIter,
      themeCenters: themeSlot, tagTargets,
    })
    yield totalIter ? it / totalIter : 0
  }
  const measuredRadii = new Map<string, number>()
  for (const t of themeOrder) {
    const center = themeSlot.get(t)
    if (!center) continue
    let maxD = 0
    for (const node of graph.nodes) {
      if (node.kind === 'block' && (node.theme || '未分类') === t) {
        const d = Math.hypot(node.x - center.cx, node.y - center.cy)
        if (d > maxD) maxD = d
      }
    }
    measuredRadii.set(t, maxD)
  }
  // 用「实际铺开半径」重排主题中心：刚性碰撞据此保证 中心距 ≥ (rA+rB)*(1-overlap)，
  // 彻底杜绝中心被吞进对方星域（完全融合）。overlap 由 domainPad 决定（部分重叠而非完全隔离）。
  const recentered = layoutThemeCenters(realThemes, graph.themeLayout ?? {}, {
    width, height, radiusOf: (t) => measuredRadii.get(t) ?? Math.max(64, Math.sqrt(themeBlockCount.get(t) ?? 1) * 48),
    pad: fp.domainPad,
  })
  // 把 themeSlot 槽位更新为用实际半径重排后的中心，让块围绕正确的、彼此不融合的中心重新分布
  // （「未分类」不在 recentered 中，保持其角落槽位不动）
  for (const [t, c] of recentered) {
    const slot = themeSlot.get(t)
    if (!slot) continue
    const dx = c.cx - slot.cx
    const dy = c.cy - slot.cy
    slot.cx = c.cx
    slot.cy = c.cy
    // 【关键修正：home 点必须跟着星域中心一起搬】
    // home 点是在重排之前按旧中心撒的。中心挪了 (dx,dy) 却不搬 home 点，
    // 「home 弹簧」就会把整片块往旧位置拽 —— 实测质心偏移达 50%~78% 星域半径，
    // 表现就是「星域圆圈里只有一侧挤着一坨、另一半全空」。同步平移块坐标，让第二遍从一致状态起步。
    if (!dx && !dy) continue
    for (const node of graph.nodes) {
      if (node.kind !== 'block' || (node.theme || '未分类') !== t) continue
      if (node.homeX != null) node.homeX += dx
      if (node.homeY != null) node.homeY += dy
      node.x += dx
      node.y += dy
    }
  }

  // 第二遍：正式布局（节点已围绕正确的、彼此不融合的主题中心）
  for (let it = 0; it < iterations; it++) {
    forceStep(graph, {
      width, height, params: fp, cooling: 1 - it / iterations,
      themeCenters: themeSlot, tagTargets,
    })
    yield totalIter ? (measureIter + it) / totalIter : 1
  }
  // 挂上融合后的实际主题中心，供渲染层画星域晕染（一眼看出色块分区与范围）
  graph.themeCenters = themeSlot
  // 【优化 A：星域晕染半径 = 主题中心到最远 block 的实际距离】与力模型真实铺开同源，
  // 避免旧式固定公式半径与块实际分布对不上的问题（小主题溢出 / 大主题中心挤堆、边缘空）。
  const themeRadii = new Map<string, number>()
  for (const t of themeOrder) {
    const center = themeSlot.get(t)
    if (!center) continue
    let maxD = 0
    for (const node of graph.nodes) {
      if (node.kind === 'block' && (node.theme || '未分类') === t) {
        const d = Math.hypot(node.x - center.cx, node.y - center.cy)
        if (d > maxD) maxD = d
      }
    }
    themeRadii.set(t, maxD)
  }
  graph.themeRadii = themeRadii

  // —— 标签节点（跃迁点）三圈分层锚定（确定性，覆盖力模型自由落位）——
  // 用户规范：无标签高亮块=内圈（block 暗星，自然在星域内部）；单主题标签=中圈；跨星域标签=外圈（桥）。
  // 做法：单主题标签锚到「主题中心 + 朝外方向 × 星域半径×0.62」；跨星域标签锚到「所连主题中心连线中点」。
  // 同时把锚点写回 tagTargets，使交互拖拽（若开 physics）时力模型也保持此分层。
  /** 星域圆盘（含「未分类」）：判定「标签是否压在某个星域上」的真相源，半径与光晕同口径（+8） */
  const disks: { theme: string; cx: number; cy: number; r: number }[] = []
  for (const [t, c] of themeSlot) disks.push({ theme: t, cx: c.cx, cy: c.cy, r: (themeRadii.get(t) ?? 0) + 8 })
  const tagThemes = new Map<string, Set<string>>()
  // 同上：先建索引，避免遍历边时每条边两次 find（大库会很慢）
  const gNodeById = new Map(graph.nodes.map(n => [n.id, n] as const))
  for (const e of graph.edges) {
    const tgt = gNodeById.get(e.target)
    if (tgt?.kind !== 'tag') continue
    const src = gNodeById.get(e.source)
    const th = src && src.kind === 'block' ? (src.theme || '未分类') : undefined
    if (th) {
      if (!tagThemes.has(e.target)) tagThemes.set(e.target, new Set())
      tagThemes.get(e.target)!.add(th)
    }
  }
  // 逐个锚定，顺序确定（度数大的先占位、同度数按 id），保证同一份数据每次结果一致。
  const tagNodes = graph.nodes
    .filter(n => n.kind === 'tag')
    .sort((a, b) => (b.degree - a.degree) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  /** 已安置的标签：后放的必须让位，避免两个枢纽被推到同一个「空档」上叠成一坨 */
  const placedTags: { x: number; y: number }[] = []
  for (const node of tagNodes) {
    const themes = tagThemes.get(node.id)
    const isBridge = !!themes && themes.size >= 2
    const ownTheme = node.dominantTheme || node.theme || '未分类'
    let px = node.x
    let py = node.y
    if (isBridge) {
      // 跨星域标签：外圈 —— 所连主题中心连线的中点（桥接位置自然在外）
      let sx = 0, sy = 0, cnt = 0
      for (const t of themes!) {
        const c = themeSlot.get(t)
        if (c) { sx += c.cx; sy += c.cy; cnt++ }
      }
      if (!cnt) continue
      px = sx / cnt
      py = sy / cnt
    } else {
      // 单主题标签：中圈 —— 锚到主题中心朝外固定半径处（同一主题多个标签按 id 散开不同角度）
      const c = themeSlot.get(ownTheme)
      if (!c) continue
      const rr = (themeRadii.get(ownTheme) ?? 60) * 0.62
      const ang = (hashStr(node.id) % 360) * Math.PI / 180
      px = c.cx + Math.cos(ang) * rr
      py = c.cy + Math.sin(ang) * rr
    }
    // 【防重叠 / 防压星域】逐障碍推出，迭代几轮直到稳定：
    //  · 星域盘：桥接标签对所有盘都要退到盘外（实测「方法论」连 6 个星域，均值点正好压在「央地」光晕上）；
    //    单主题标签只对本域豁免（中圈本来就该站在自己星域里）。
    //  · 已安置标签：后放的让位，否则多个大枢纽会同时撞到同一处空档（实测「摘录/方法论」距离 = 0px）。
    // 方向取"从障碍指向自己"；恰好同心时用节点 id 的确定性角度兜底，绝不随机（保证可重算）。
    const seed = hashStr(node.id)
    const seedAng = (seed % 360) * Math.PI / 180
    for (let iter = 0; iter < 8; iter++) {
      let moved = false
      for (const d of disks) {
        if (!isBridge && d.theme === ownTheme) continue
        // 桥接标签留 52px（自身外环 ≈21 + 名称占位）；单主题标签退出异域留 18px 即可
        const need = d.r + (isBridge ? 52 : 18)
        const ddx = px - d.cx
        const ddy = py - d.cy
        const dist = Math.sqrt(ddx * ddx + ddy * ddy)
        if (dist >= need) continue
        const ux = dist > 0.01 ? ddx / dist : Math.cos(seedAng)
        const uy = dist > 0.01 ? ddy / dist : Math.sin(seedAng)
        px = d.cx + ux * need
        py = d.cy + uy * need
        moved = true
      }
      for (const p of placedTags) {
        const TAG_GAP = 48 // 大号跃迁点「7 菱 + 3.0×外环 ≈ 42 直径」+ 呼吸空隙，两枚双环不会叠在一起
        const ddx = px - p.x
        const ddy = py - p.y
        const dist = Math.sqrt(ddx * ddx + ddy * ddy)
        if (dist >= TAG_GAP) continue
        const ux = dist > 0.01 ? ddx / dist : Math.cos(seedAng)
        const uy = dist > 0.01 ? ddy / dist : Math.sin(seedAng)
        px = p.x + ux * TAG_GAP
        py = p.y + uy * TAG_GAP
        moved = true
      }
      if (!moved) break
    }
    node.x = px
    node.y = py
    placedTags.push({ x: px, y: py })
    tagTargets.set(node.id, { x: px, y: py })
  }

  // 【拥挤根因修复】不再把大画布坐标等比缩回 1000×720 视口。
  // 旧行为：布局画布最高放大 3.6×，算完再整体缩回 —— 块间硬碰撞保证的 38px 间距被压缩到 ~11px，
  // 而节点视觉半径（5~12.5）不变 → 大图必然挤成一团、互相叠压。
  // 新行为：保留大坐标系原样输出，把真实布局尺寸挂到 graph 上，由渲染层用 viewBox 自适应 fit 整图
  // （SVG viewBox 平移缩放零成本，用户可自由缩放，间距与节点大小的比例在任何缩放级别都保持不变）。
  graph.layoutWidth = width
  graph.layoutHeight = height
  graph.tagTargets = tagTargets
  return graph
}

/**
 * 主题中心刚性碰撞布局：把每个主题当成一个半径为 themeRadius 的圆盘，用 MDS 投影的方向做初始方位，
 * 然后迭代求解使任意两盘中心距 ≥ r_i + r_j + pad*max(r_i,r_j)，互不重叠。
 * 这是新模型「星域不交合」的基石——旧「球形护盾」因半径超过中心距必然互穿，本函数从根上杜绝。
 */
export function layoutThemeCenters(
  themes: string[],
  themeLayout: Record<string, { x: number; y: number }>,
  opt: {
    width: number; height: number; radiusOf: (t: string) => number; pad: number
    overlaps?: ThemeOverlap[]   // 主题重合度（局部融合）：预排时让高重合对的中心更近，但刚性碰撞仍保证不重叠
    fuseForce?: number          // 融合敏感度（镜像 forceStep 的 fuseForce，仅影响初始方位）
  },
): Map<string, { cx: number; cy: number }> {
  const { width, height, radiusOf, pad, overlaps = [], fuseForce = 0 } = opt
  const n = themes.length
  const slot = new Map<string, { cx: number; cy: number }>()
  if (n === 0) return slot
  if (n === 1) {
    slot.set(themes[0], { cx: width / 2, cy: height / 2 })
    return slot
  }
  // 融合查询表：overlapScore(a,b) = 两主题重合度（无记录则 0）
  const scoreOf = new Map<string, number>()
  for (const o of overlaps) {
    const key = o.a < o.b ? `${o.a}|${o.b}` : `${o.b}|${o.a}`
    scoreOf.set(key, Math.max(scoreOf.get(key) ?? 0, o.score))
  }
  const overlapScore = (a: string, b: string) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    return scoreOf.get(key) ?? 0
  }
  // 初始方位：用 MDS 投影方向（共享标签越多的主题越近），无投影则等角圆周
  const cx0 = width / 2, cy0 = height / 2
  // spread：星域中心撒开程度。0.62 让用户反馈的"星系大面积重叠"得到显著缓解（画布中心更空、星域彼此远离）。
  const spread = Math.min(width, height) * 0.62
  for (const t of themes) {
    const pre = themeLayout[t]
    if (pre) {
      slot.set(t, { cx: cx0 + pre.x * spread * 2, cy: cy0 + pre.y * spread * 2 })
    } else {
      const idx = themes.indexOf(t)
      const ang = (idx / n) * Math.PI * 2
      slot.set(t, { cx: cx0 + Math.cos(ang) * spread, cy: cy0 + Math.sin(ang) * spread })
    }
  }
  // 刚性碰撞迭代：两盘靠太近就互相推开（沿连线方向各退一半超出量）。
  // 【局部融合】核心：高重合主题对的「最小间隙」随 fuseForce 缩小——fuseForce=0 用全 pad（完全隔离），
  // fuseForce=1 且 score=1 时间隙→0（星域恰好相接、边界融合），暴露"主题方向高度重合"。低重合对仍保持大间距。
  const minDist = (a: string, b: string) => {
    const rA = radiusOf(a), rB = radiusOf(b)
    const score = fuseForce > 0 ? overlapScore(a, b) * fuseForce : 0
    const gap = pad * (1 - Math.min(1, score)) // 融合越大，间隙越小
    return rA + rB + gap * Math.max(rA, rB)
  }
  for (let iter = 0; iter < 400; iter++) {
    let moved = false
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const A = slot.get(themes[i])!
        const B = slot.get(themes[j])!
        let dx = A.cx - B.cx, dy = A.cy - B.cy
        let dist = Math.sqrt(dx * dx + dy * dy)
        // 完全重合（MDS 投影把两主题投到同一点）时方向未定义，给一个确定性随机角推开，避免卡死在 0 距。
        if (dist < 1e-6) {
          const ang = (i * 2.399 + j * 1.7) % (Math.PI * 2)
          dx = Math.cos(ang); dy = Math.sin(ang); dist = 1
        }
        const need = minDist(themes[i], themes[j])
        if (dist < need) {
          const push = (need - dist) / 2
          const ux = dx / dist, uy = dy / dist
          A.cx += ux * push; A.cy += uy * push
          B.cx -= ux * push; B.cy -= uy * push
          moved = true
        }
      }
    }
    // 软墙：把盘完整拉回画布内（中心距边缘 ≥ 半径）。
    // ⚠️ 仅在「该轴放得下」时才夹取：当星域直径 + 余量已超过画布（大星域），夹取区间为空/极窄，
    // 会把所有大星域的中心强行钉到同一条边界线上 → 星团完全重叠（用户反馈的"星团叠在一起"根因之一）。
    // 此时宁可不夹取（允许星域部分越界），由上层放大虚拟画布 + 末尾等比缩放兜底，也要保住彼此间距。
    const margin = Math.min(width, height) * 0.04
    for (const t of themes) {
      const s = slot.get(t)!
      const r = radiusOf(t)
      if (width - 2 * (margin + r) > 0) {
        s.cx = Math.max(margin + r, Math.min(width - margin - r, s.cx))
      }
      if (height - 2 * (margin + r) > 0) {
        s.cy = Math.max(margin + r, Math.min(height - margin - r, s.cy))
      }
    }
    if (!moved) break
  }
  return slot
}

/**
 * 力导向单步推进。不重置坐标，就地修改 node.x/y。cooling 接近 0 时趋稳（位移变小）。
 * 新模型（v2）：主题中心由 themeCenters 固定（刚性碰撞已保证不重叠），块围绕之聚簇，
 * 标签被动浮在连接块加权平均处。
 */
export function forceStep(
  graph: StarGraph,
  opts: {
    width: number; height: number; params?: ForceParams; cooling?: number; frozen?: Set<string>
    themeCenters?: Map<string, { cx: number; cy: number }>
    tagTargets?: Map<string, { x: number; y: number }>
  }
): void {
  const { width, height } = opts
  const cooling = opts.cooling ?? 1
  const p = resolveForceParams(opts.params)
  const n = graph.nodes.length
  const area = width * height
  // 基准长度 k：与画布面积和节点数挂钩，自动适应不同图谱规模。
  const k = Math.sqrt(area / Math.max(1, n)) * 0.8
  // 连线相对长度系数：1.0 = 基准；>1 舒展、<1 紧凑；建议 ≤2.5 防止节点飞框。
  const linkScale = Math.max(0.3, Math.min(2.5, p.linkDistance))
  // 斥力基数：标准 FR 用 k²，本模型用软化基数 k²*charge*SOFTEN 让近邻斥力与簇引力同量级。
  // SOFTEN 从 0.005 提到 0.008：配合 DEFAULT_FORCE.charge，让软斥力在 blockGap 附近有约 1px+ 的撑开力，
  // 配合硬碰撞（anchorDisp，不乘 cooling）彻底杜绝节点贴脸。clusterForce 取值同样见 DEFAULT_FORCE。
  const SOFTEN = 0.008
  const repulse = k * k * p.charge * SOFTEN
  const centerForce = p.centerForce // 永久 0：绝不开启全局中心力
  const clusterForce = p.clusterForce
  const domainPad = p.domainPad
  const frozen = opts.frozen
  const tagForce = p.tagForce
  const damping = p.damping
  const maxStep = width * p.maxVelocity * cooling

  // 节点最小视觉间距：随节点视觉尺寸自适应，避免缩放放大后文字标签重叠/挤压。
  // 块节点半径 5~12，标签半径 ~2.2~3.5；文字标签还要额外占位，故维持间距需明显大于半径和。
  // blockGap：块↔块维持的可读最小间距；tagGap：标签↔任何节点维持的最小间距；
  // minNodeDist：统一的"任何节点对"保距下限（软斥力全程生效），硬碰撞在更近时增强，杜绝堆叠。
  // 块间距：默认值见 DEFAULT_FORCE（含半径 + 文字标签占位空隙）；星图面板「块间距」滑块可覆盖。
  // 2026-10-24 修：此前写死 36，滑杆绑的 params.blockGap 与引擎不通（滑块无效且标签显示 undefined）。
  const blockGap = p.blockGap
  const tagGap = 22   // 标签节点与任何节点维持的最小间距：20→22
  const nodeDist = (a: StarNode, b: StarNode): number =>
    a.kind === 'block' && b.kind === 'block' ? blockGap : tagGap

  // 【主题中心局部融合（fuseForce）】——主动拉近高重合主题，而非仅缩小最小间距下限。
  // 对重合度高的主题对，在两中心间施加【显著】吸引（力度随画布比例，不走 maxStep 裁剪），
  // 让高重合星域局部靠近，暴露"主题方向高度重合"。约束：仅当两盘尚未相接(rA+rB)才吸引，绝不重叠穿透。
  const fuseForce = p.fuseForce
  if (fuseForce > 0 && (opts.themeCenters?.size ?? 0) > 0) {
    const tagCount = new Map<string, number>()
    for (const node of graph.nodes) {
      if (node.kind === 'block' && node.theme) tagCount.set(node.theme, (tagCount.get(node.theme) || 0) + 1)
    }
    const rOf = (t: string) => Math.max(60, Math.sqrt(tagCount.get(t) ?? 1) * 46)
    const overlaps = computeThemeOverlap(graph.themeTags ?? {}, 0.35)
    const fStep = fuseForce * Math.min(width, height) * 0.012 // 每步吸引位移（画布比例，足够强以显效）
    for (const o of overlaps) {
      const A = opts.themeCenters!.get(o.a), B = opts.themeCenters!.get(o.b)
      if (!A || !B) continue
      let dx = B.cx - A.cx, dy = B.cy - A.cy
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01
      const hardMin = rOf(o.a) + rOf(o.b) // 盘相接硬下限，绝不穿透
      if (dist <= hardMin + 1) continue // 已相接，保持隔离，不再吸引
      // 恒力吸引：远处也拉回，但每步吸引量不超过"到硬下限的剩余距离"，保证停在相接、绝不重叠穿透。
      const f = Math.min(fStep * o.score, dist - hardMin)
      const ux = dx / dist, uy = dy / dist
      A.cx += ux * f; A.cy += uy * f
      B.cx -= ux * f; B.cy -= uy * f
    }
  }

  // 主题中心（刚性碰撞布局，已保证星域不重叠，且含 fuseForce 的局部融合预排结果）。缺省时退化为中心点。
  const themeCenters = new Map<string, { cx: number; cy: number }>(opts.themeCenters ?? [])
  // 【优化 C：id→节点 索引表】O(n) 构建一次，替代边引力循环里每边的 O(节点) graph.nodes.find。
  const blockById = new Map<string, StarNode>()
  const tagById = new Map<string, StarNode>()
  for (const node of graph.nodes) {
    if (node.kind === 'block') blockById.set(node.id, node)
    else tagById.set(node.id, node)
  }
  // 同主题块数索引：用于 clusterForce 半径弹簧的 targetR（须与刚性布局的 themeRadius 口径一致，
  // 即用「同主题块数」而非「该块连接的标签数」，否则大主题（块多但每块标签少）星团被弹簧勒小、靠硬碰撞兜底撑开易抖）。
  const themeBlockCount = new Map<string, number>()
  for (const node of graph.nodes) {
    if (node.kind === 'block') {
      const t = node.theme || '未分类'
      themeBlockCount.set(t, (themeBlockCount.get(t) || 0) + 1)
    }
  }

  const disp = new Map<string, { x: number; y: number }>()
  for (const node of graph.nodes) disp.set(node.id, { x: 0, y: 0 })
  // 锚定力（clusterForce 向主题中心）单独累计，位移时不乘 cooling——它是指引星团位置的稳定锚点，
  // 若随冷却衰减，后期引力微弱、block 一旦被斥力推远就拉不回（旧模型散乱根因）。
  const anchorDisp = new Map<string, { x: number; y: number }>()
  for (const node of graph.nodes) anchorDisp.set(node.id, { x: 0, y: 0 })

  // 斥力（防重叠 / 防星域渗透 / 维持节点最小可读间距）：
  //  - 异星域 block↔block、block↔tag、tag↔tag：标准库仑斥力 repulse/dist，保持星域间空隙。
  //  - 同星域 block↔block：【不施加炸散式全局库仑斥力】——同主题本应聚成团（旧模型散乱元凶），
  //    但保留一档【弱软斥力】（系数 0.35）+【硬碰撞下限 nodeDist】，既聚团又保证团内块之间留足空隙，
  //    放大缩放下文字标签互不重叠。
  //  - 任意节点对（含 block↔tag / tag↔tag）：dist < nodeDist 即施加硬碰撞，杜绝标签被压进块里/标签互叠。
  // 关键：硬碰撞位移累加到【anchorDisp】（不乘 cooling），保证低温收敛末期仍能彻底分离重叠节点，
  // 否则纯 disp 会被 cooling 衰减到趋近于 0，块/标签卡在 <minD 的重叠态冻住（缩放后文字挤压）。
  // 【优化 C：空间网格加速】把 O(n²) 全量两两比对降为近邻 3×3 格比对（大图提速显著）。
  // 网格边长 = max(块维持间距×2, k)：硬碰撞只在 ≤22px 内生效（必在同格/邻格捕获）；库仑斥力随距离
  // 1/dist 衰减，越过一两格后已可忽略，故邻格近似对布局质量无损。
  const cell = Math.max(blockGap * 2, k)
  const cols = Math.max(1, Math.ceil(width / cell) + 1)
  const rows = Math.max(1, Math.ceil(height / cell) + 1)
  const grid: StarNode[][] = Array.from({ length: cols * rows }, () => [])
  const cellOf = (x: number, y: number) => {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(x / cell)))
    const cy = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)))
    return cy * cols + cx
  }
  for (const node of graph.nodes) grid[cellOf(node.x, node.y)].push(node)
  const applyRepulse = (a: StarNode, b: StarNode) => {
    let dx = a.x - b.x
    let dy = a.y - b.y
    let dist = Math.sqrt(dx * dx + dy * dy) || 0.01
    // 完全重合时方向未定义：用两节点 id 派生的【确定性】角度推开。
    // ⚠️ 不可用 Math.random —— 会让同一份数据每次重算走出不同路径，造成布局结果在多个状态间循环。
    if (dist < 1e-6) {
      const ang = ((hashStr(a.id + '~' + b.id) % 3600) / 3600) * Math.PI * 2
      dx = Math.cos(ang); dy = Math.sin(ang); dist = 1
    }
    const sameCluster = a.kind === 'block' && b.kind === 'block' && (a.theme || '未分类') === (b.theme || '未分类')
    const minD = nodeDist(a, b)
    const hardMin = minD + 2 // 硬碰撞判定留 2px 余量，抵消多体链式约束的残余重叠（实测单用 minD 会卡在 33px）
    const soft = sameCluster ? repulse / dist * 0.45 : repulse / dist
    const sdx = (dx / dist) * soft
    const sdy = (dy / dist) * soft
    const da = disp.get(a.id)!
    const db = disp.get(b.id)!
    da.x += sdx; da.y += sdy
    db.x -= sdx; db.y -= sdy
    if (dist < hardMin) {
      // 硬碰撞：与 charge 完全解耦，且从 maxStep 剥离（独立大步长），保证即使把斥力滑块调到最低，
      // 重叠节点也能被强力分开。力度正比于"越界深度"，anchorDisp 不乘 cooling，几帧内即可分离。
      const hf = hardMin * 2.4 * (hardMin - dist) / hardMin
      const hx = (dx / dist) * hf
      const hy = (dy / dist) * hf
      const aa = anchorDisp.get(a.id)!
      const ab = anchorDisp.get(b.id)!
      aa.x += hx; aa.y += hy
      ab.x -= hx; ab.y -= hy
    }
  }
  for (let ci = 0; ci < grid.length; ci++) {
    const cx = ci % cols, cy = Math.floor(ci / cols)
    const bucket = grid[ci]
    if (bucket.length === 0) continue
    // 只比自身格 + 右/下邻格（含对角），避免重复与遗漏
    for (let oy = 0; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (oy === 0 && ox < 0) continue
        const nx = cx + ox, ny = cy + oy
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
        const other = grid[ny * cols + nx]
        if (other.length === 0) continue
        const sameCell = ox === 0 && oy === 0
        for (let ii = 0; ii < bucket.length; ii++) {
          const a = bucket[ii]
          const startJ = sameCell ? ii + 1 : 0
          for (let jj = startJ; jj < other.length; jj++) applyRepulse(a, other[jj])
        }
      }
    }
  }

  // 【标签 = 跃迁点（虫洞），被动定位】
  // 标签节点【不主动牵引】任何 block。它的目标位置来自 forceLayout 预计算的 tagTargets（优化 B）：
  // 单主题标签落该主题中心、桥接标签落所连星域中心连线中点（真正位于星域之间，不再塌缩画布正心）。
  // 仅对标签施加一档极弱的"被标签目标点拉拢"的引力（tagForce），让标签浮在目标附近、不漂走。
  const tagTargets = opts.tagTargets ?? graph.tagTargets
  for (const node of graph.nodes) {
    if (node.kind !== 'tag') continue
    const tgt = tagTargets?.get(node.id)
    if (!tgt) continue
    let dx = tgt.x - node.x
    let dy = tgt.y - node.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 0.01
    const f = tagForce * 0.6
    const da = disp.get(node.id)!
    da.x += (dx / dist) * f
    da.y += (dy / dist) * f
  }
  // 同时给 block→tag 一条极弱的边引力（仅维持连线可见、让块大致靠近其标签便于顺藤摸瓜，不主导布局）。
  // 【优化 C：用一次性构建的 block→tags 邻接表，去掉每边 O(节点) 的 graph.nodes.find 线性查找】
  for (const e of graph.edges) {
    const a = blockById.get(e.source)
    const b = tagById.get(e.target)
    if (!a || !b) continue
    // 【关键修正：桥接标签绝不拉块】桥接标签按设计落在星域之间（离本域中心 500~1600px），
    // 一旦仍把块往它拽，整片星团会被单向拖走 —— 实测质心偏移达 28%~62% 星域半径，
    // 表现就是「星域圆圈里只有一侧挤着一小坨、另一半全空」。
    // 只有「标签就在本块所属星域内」时，这点弱引力才有意义（把块轻轻收向本域内的枢纽）。
    if ((b.dominantTheme || '未分类') !== (a.theme || '未分类')) continue
    const idealDist = k * linkScale
    let dx = a.x - b.x
    let dy = a.y - b.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 0.01
    // block→tag 边引力极弱（tagForce*0.3），且只在连线过长(>理想2倍)时才把块往 tag 拉，
    // 避免近距时把 block 从主题中心拽走（tag 初始在画布中央，会反向吸块）。
    const force = dist > idealDist * 2 ? ((dist - idealDist) / dist) * tagForce * 0.3 : 0
    const fx = dx * force
    const fy = dy * force
    const da = disp.get(a.id)!
    const db = disp.get(b.id)!
    da.x -= fx; da.y -= fy
    db.x += fx; db.y += fy
  }

  // 【主题 = 星域】block 用「home 位置弱弹簧 + 星域边界约束」聚成实心星团。
  // 关键改造：旧模型用"半径弹簧"把块拽向 targetR 环形带，导致节点整齐排在星域边界上（空心圆环）。
  // 新模型给每个块一个确定性 home 点（圆盘内均匀撒点），用弱弹簧轻轻拉回 home；
  // 同主题块间斥力把节点推开，home 点本身在圆盘内均匀 → 节点自然填满圆盘内部。
  // 仅当节点飞出 targetR 时才施加边界推力，防止星域无限扩张。
  for (let i = 0; i < n; i++) {
    const a = graph.nodes[i]
    if (a.kind !== 'block') continue
    const theme = a.theme || '未分类'
    const slot = themeCenters.get(theme)
    if (!slot) continue
    const da = anchorDisp.get(a.id)!
    const tbCount = themeBlockCount.get(theme) ?? 1
    // targetR 与刚性布局 themeRadius 同一口径；稍收紧（44）让星域更紧凑、间距更宽裕。
    const targetR = Math.max(54, Math.sqrt(tbCount) * 40) * (a.noTag ? 1.22 : 1)

    // 1) home 位置弱弹簧：把节点轻轻拉向圆盘内的 home 点，实现实心填充（不压向中心、不推到边界）
    if (a.homeX != null && a.homeY != null) {
      const hx = a.homeX - a.x
      const hy = a.homeY - a.y
      const hd = Math.sqrt(hx * hx + hy * hy) || 0.01
      // 【强度校准】旧值 clusterForce*0.045（≈0.03）远弱于标签边引力（约 0.024×距离），
      // 结果 home 点形同虚设、整片块被拽向标签 → 星域只填了一半。
      // 现在提到 0.22，让「回到圆盘内自己的 home 点」成为主导力，块才真正铺满圆盘。
      const homeK = clusterForce * 0.22
      // 限制单步 home 拉力上限（0.18R → 0.30R），避免远端块一步跨过去撞穿星团
      da.x += (hx / hd) * Math.min(hd, targetR * 0.30) * homeK
      da.y += (hy / hd) * Math.min(hd, targetR * 0.30) * homeK
    }

    // 2) 星系核禁区：块节点不得压在星系核圆盘上（视觉上核是实心大圆，节点叠上去就是"重叠到主题节点"）。
    //    距中心 < coreR + 呼吸空隙 时沿径向硬推到禁区外（走 anchorDisp，不乘 cooling——与硬碰撞同级，
    //    保证低温收敛末期仍能把压进核里的块顶出来）。
    const ax = slot.cx - a.x
    const ay = slot.cy - a.y
    const ad = Math.sqrt(ax * ax + ay * ay) || 0.01
    const coreKeepout = coreRadiusOf(tbCount) + 16
    if (ad < coreKeepout) {
      const push = (coreKeepout - ad) * 0.9
      da.x -= (ax / ad) * push // ax 指向中心，取反向即向外推
      da.y -= (ay / ad) * push
    }

    // 3) 星域边界硬约束：飞出 targetR 则沿径向推回，保证星域不无限扩张、不互相渗透
    if (ad > targetR) {
      const boundaryK = clusterForce * 0.18
      da.x += (ax / ad) * (ad - targetR) * boundaryK
      da.y += (ay / ad) * (ad - targetR) * boundaryK
    }
  }

  // 软墙（指数弱约束，仅兜底防止飞出）+ 阻尼 + 位移限制。
  // 关键：物理力（斥力/引力/tag力）整体乘 cooling 后叠加软墙力，再 clamp 几何上限。
  // 这样低温时合力快速衰减、精细收敛；若直接把 cooling 只塞进 maxStep，则合力方向仍由初期巨力主导，
  // block 会被一步炸飞出领土（旧模型散乱根因）。
  // 注意：已彻底关闭"整体吸向正中"的中心力，外框由主题中心刚性碰撞布局决定。
  const margin = Math.min(width, height) * 0.06
  const WALL = 0.06
  for (const node of graph.nodes) {
    const d = disp.get(node.id)!
    const anc = anchorDisp.get(node.id)!
    // 物理力（斥力/tag力）随冷却衰减；锚定力（clusterForce 向主题中心）不乘 cooling——全程稳定拉回星团
    d.x = d.x * damping * cooling + anc.x
    d.y = d.y * damping * cooling + anc.y
    // 软墙斥力：节点越过边界 margin 后，越深回推越强（指数式），仅做兜底（不乘 cooling）
    if (node.x < margin) {
      const over = (margin - node.x) / margin
      d.x += margin * WALL * over * over
    }
    if (node.x > width - margin) {
      const over = (node.x - (width - margin)) / margin
      d.x -= margin * WALL * over * over
    }
    if (node.y < margin) {
      const over = (margin - node.y) / margin
      d.y += margin * WALL * over * over
    }
    if (node.y > height - margin) {
      const over = (node.y - (height - margin)) / margin
      d.y -= margin * WALL * over * over
    }
    const len = Math.sqrt(d.x * d.x + d.y * d.y) || 0.01
    const step = Math.min(maxStep, len)
    const alen = Math.sqrt(anc.x * anc.x + anc.y * anc.y) || 0.01
    // 硬碰撞位移走独立大步长（maxStep 的 3 倍），不与软力竞争 maxStep 配额，确保重叠被快速推开
    const astep = Math.min(maxStep * 3, alen)
    // 被冻结（拖拽中）的节点本帧不施加物理位移，避免「拖拽落点 vs 物理推回」交替导致的闪烁/弹跳
    if (frozen && frozen.has(node.id)) continue
    node.x += (d.x / len) * step + (anc.x / alen) * astep
    node.y += (d.y / len) * step + (anc.y / alen) * astep
    node.x = Math.max(-60, Math.min(width + 60, node.x))
    node.y = Math.max(-60, Math.min(height + 60, node.y))
  }
}

/** 取某节点的邻居节点 id（含直接相连的边） */
export function neighborsOf(graph: StarGraph, nodeId: string): Set<string> {
  const s = new Set<string>()
  for (const e of graph.edges) {
    if (e.source === nodeId) s.add(e.target)
    else if (e.target === nodeId) s.add(e.source)
  }
  return s
}

/**
 * 主题星系中心预排（经典 MDS + 幂迭代取前两主成分，零依赖、确定性强）。
 * 距离 = 1 - Jaccard(主题A标签集, 主题B标签集)：共享标签越多两星系越近。
 * 输出坐标为画布比例（-0.5~0.5），供 forceLayout 初始化主题槽位中心使用，
 * 让「央地」「联邦」这类共享标签的主题星系自然相邻，而非随机圆周。
 */
export function projectThemes(
  themeTags: Record<string, Set<string>>,
): Record<string, { x: number; y: number }> {
  const themes = Object.keys(themeTags)
  const out: Record<string, { x: number; y: number }> = {}
  const n = themes.length
  if (n === 0) return out
  if (n === 1) {
    out[themes[0]] = { x: 0, y: 0 }
    return out
  }
  // 距离矩阵 D（欧氏距离）：1 - Jaccard
  const D: number[][] = []
  for (let i = 0; i < n; i++) {
    D[i] = []
    for (let j = 0; j < n; j++) {
      if (i === j) { D[i][j] = 0; continue }
      const a = themeTags[themes[i]]
      const b = themeTags[themes[j]]
      let inter = 0
      for (const t of a) if (b.has(t)) inter++
      const uni = a.size + b.size - inter
      const jac = uni ? inter / uni : 0
      D[i][j] = 1 - jac
    }
  }
  // 双中心化 B = -0.5 * H * D^2 * H，H = I - J/n
  // （原此处有一个恒等桩函数 `const J = (v) => v` + `void J`，是当初预留却从未用上的占位代码，已删除）
  const B: number[][] = []
  for (let i = 0; i < n; i++) {
    B[i] = []
    for (let j = 0; j < n; j++) {
      const d2 = D[i][j] * D[i][j]
      B[i][j] = -0.5 * d2
    }
  }
  const meanRow: number[] = []
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = 0; j < n; j++) s += B[i][j]
    meanRow[i] = s / n
  }
  let meanAll = 0
  for (let i = 0; i < n; i++) meanAll += meanRow[i]
  meanAll /= n
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      B[i][j] += meanAll - meanRow[i] - meanRow[j]
    }
  }
  // 取前两主成分：幂迭代求最大特征向量 v1，正交化后求 v2
  const matVec = (M: number[][], v: number[]): number[] => {
    const r = new Array(n).fill(0)
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let j = 0; j < n; j++) s += M[i][j] * v[j]
      r[i] = s
    }
    return r
  }
  const norm = (v: number[]): number => Math.sqrt(v.reduce((a, c) => a + c * c, 0)) || 1
  const power = (M: number[][], iters = 60): number[] => {
    let v = new Array(n).fill(0).map((_, i) => Math.sin(i * 1.7) + 0.3)
    for (let k = 0; k < iters; k++) {
      v = matVec(M, v)
      const len = norm(v)
      v = v.map(x => x / len)
    }
    return v
  }
  const v1 = power(B)
  const v1n = norm(v1)
  const v1u = v1.map(x => x / v1n)
  // 求次主成分 v2：初始向量先与 v1 正交，再幂迭代（收敛到第二主成分）
  let v2init = new Array(n).fill(0).map((_, i) => Math.cos(i * 2.3) + 0.1)
  let c1 = 0
  for (let i = 0; i < n; i++) c1 += v2init[i] * v1u[i]
  v2init = v2init.map((x, i) => x - c1 * v1u[i])
  for (let k = 0; k < 60; k++) {
    v2init = matVec(B, v2init)
    const len = norm(v2init)
    v2init = v2init.map(x => x / len)
  }
  const v2 = v2init
  // 用特征向量（已是单位向量）作主成分坐标；再做最大范数归一化，保证落在 -0.5~0.5
  let maxAbs = 1e-9
  for (let i = 0; i < n; i++) {
    const ax = Math.abs(v1[i])
    const ay = Math.abs(v2[i])
    if (ax > maxAbs) maxAbs = ax
    if (ay > maxAbs) maxAbs = ay
  }
  const normScale = 0.5 / maxAbs
  for (let i = 0; i < n; i++) {
    out[themes[i]] = {
      x: v1[i] * normScale,
      y: v2[i] * normScale,
    }
  }
  return out
}
