// 星图画布：深度对齐 Obsidian 关系图谱的交互范式。
// 二分图：block 节点（高亮块，颜色=主题星团）+ tag 节点（标签，灰小节点），block→tag 归属边。
// 特性：pan/zoom、可收敛的力导向物理动画、点击高亮邻居+淡出无关、悬停 tooltip、
// 节点拖拽、右侧控制面板、局部图。力导向收敛后自动停止动画，避免抖动/闪烁。
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { App } from 'obsidian'
import { HighlightBlock } from '../../types'
import {
  buildStarGraph, coreRadiusOf, DEFAULT_FORCE, DEFAULT_STAR_FILTER, forceLayout, forceLayoutSteps, forceStep, neighborsOf,
  StarGraph, StarNode, StarEdge, ForceParams,
} from '../../services/starMapService'
import { computePinchView } from './pinchView'
import { getThemeColor } from '../../utils/helpers'
import { swallow } from '../../utils/swallow'

interface Props {
  app: App
  plugin: any
  blocks: HighlightBlock[]
  isMobile?: boolean
  onClose?: () => void
}

const VW = 1000
const VH = 720

/**
 * 连线配色：按所连「跃迁点等级」分色，而不是按同域 / 跨域。
 * 理由：本类库里跨星域标签占九成（333 块只有 10 个一级标签，9 个横跨 ≥3 星域），
 * 按跨域上色等于满屏紫线、看不出主次；跟等级走则「牵到枢纽的线是暖金、牵到冷门标签的是冷蓝」，
 * 一眼能看出哪些恒星被同一个枢纽牵着。
 *
 * ⚠️ width 是**屏幕像素**，不是布局单位：连线统一加 `vector-effect="non-scaling-stroke"`。
 * 原因：布局坐标域可能有三四千宽，缩到屏幕上要把线宽乘 0.27 —— 用户实测第三档
 * （0.6 布局单位 × 0.27 ≈ 0.16px）直接糊没，看着像「这颗标签没有连线」。
 * 换成非缩放描边后，缩放到任何倍率线宽都稳定在 1px 上下，只有亮度/颜色区分层级。
 */
const EDGE_BAND = [
  // 三档按「线宽递增、亮度递减」配平：枢纽连线条数最多（本库 199 条），
  // 若又宽又亮就会糊成一片光斑（用户反馈的"一档二档太亮"）；薄而淡反而有"星云光带"的质感。
  // 最细的第三档是可见性底线（屏幕 1.0px / 0.30），不能再降，否则又会淡到看不见。
  { color: 'rgba(140,162,215,0.85)', width: 1.0, opacity: 0.30 }, // 小型跃迁点的线
  { color: 'rgba(157,131,236,0.85)', width: 1.1, opacity: 0.24 }, // 中型
  { color: 'rgba(232,155,95,0.85)', width: 1.2, opacity: 0.20 },  // 大型（枢纽）
] as const

// 布局坐标系：forceLayout 不再把大画布坐标缩回 VW×VH（那是"节点挤成一团"的根因），
// 而是输出真实布局尺寸（graph.layoutWidth/Height，随规模自适应放大）。
// 渲染层用 viewBox 自适应 fit 整图：初始视野 = 整个布局，缩放/平移交给用户。
// LW/LH 是视图变换、物理动画、拖拽边界的统一真相源。

// 节点名称渲染：对齐 Obsidian 关系图谱——纯文字置于节点正下方、无背景框。
// 可读性交给 CSS 的 paint-order:stroke 描边（随深浅主题自适应），视觉更轻盈不遮挡星域。
function NodeLabel({
  y, text, cls, fontSize = 11, opacity = 1,
}: { y: number; text: string; cls: string; fontSize?: number; opacity?: number }) {
  return (
    <text className={cls} x={0} y={y} textAnchor="middle" fontSize={fontSize} opacity={opacity} pointerEvents="none">
      {text}
    </text>
  )
}

// 时间切片信息摘要：显示当前「截至某月末」累积的星域数 / 高亮块数 / 标签数。
// 数据源直接来自已裁剪的 timedBlocks，纯派生、无副作用。
function TimelineStats({ blocks }: { blocks: HighlightBlock[] }) {
  const stats = useMemo(() => {
    const themes = new Set<string>()
    const tags = new Set<string>()
    for (const b of blocks || []) {
      if ((b as any).theme) themes.add((b as any).theme)
      const ts = (b as any).tags
      if (Array.isArray(ts)) for (const t of ts) tags.add(t)
    }
    return { domains: themes.size, blocks: blocks?.length ?? 0, tags: tags.size }
  }, [blocks])
  return (
    <div className="hb-starmap-timeline-stats">
      <span><b>{stats.domains}</b> 星域</span>
      <span><b>{stats.blocks}</b> 高亮块</span>
      <span><b>{stats.tags}</b> 标签</span>
    </div>
  )
}

export function StarMapCanvas({ app, plugin, blocks, isMobile, onClose }: Props): JSX.Element {
  // 视图状态（控制面板）
  const [showLabels, setShowLabels] = useState(true)
  const [showArrows, setShowArrows] = useState(false)
  const [physics, setPhysics] = useState(false)
  const [params, setParams] = useState<ForceParams>(DEFAULT_FORCE)
  const resetParams = () => setParams(DEFAULT_FORCE)
  const [selected, setSelected] = useState<string | null>(null)
  const [themeFocus, setThemeFocus] = useState<string | null>(null) // 星系聚焦（点击星系核 → 只看该主题星域）
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState<{ node: StarNode; x: number; y: number } | null>(null)
  const [panelOpen, setPanelOpen] = useState(!isMobile)
  // HZ-30：时间切片 + 搜索 + 统计三块在手机上常驻 3 行，把画布挤得只剩一半。
  // 默认折叠成一颗按钮，点开才展开（桌面端默认展开，行为不变）。
  const [topToolsOpen, setTopToolsOpen] = useState(!isMobile)
  const [showDetail, setShowDetail] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ node: StarNode; x: number; y: number } | null>(null)

  const openContextMenu = (e: React.MouseEvent, node: StarNode) => {
    // 先记原始坐标，渲染后再按实际菜单尺寸夹取（菜单项数不固定，写死高度会算歪）
    const rect = svgRef.current?.getBoundingClientRect()
    const mx = rect ? e.clientX - rect.left : e.clientX
    const my = rect ? e.clientY - rect.top : e.clientY
    setCtxMenu({ node, x: mx, y: my })
  }

  // 菜单四边夹取：贴右/贴底右键时不再被 overflow:hidden 切掉
  const ctxRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!ctxMenu || !ctxRef.current) return
    const host = svgRef.current?.getBoundingClientRect()
    if (!host) return
    const r = ctxRef.current.getBoundingClientRect()
    let { x, y } = ctxMenu
    if (x + r.width > host.width - 8) x = Math.max(8, host.width - r.width - 8)
    if (y + r.height > host.height - 8) y = Math.max(8, host.height - r.height - 8)
    if (x !== ctxMenu.x || y !== ctxMenu.y) setCtxMenu({ ...ctxMenu, x, y })
  }, [ctxMenu])

  // 点菜单外面任意处关闭（手菜单挂在容器内，不点就关不掉）
  useEffect(() => {
    if (!ctxMenu) return
    const onDown = (e: PointerEvent) => {
      const el = ctxRef.current
      if (el && e.target instanceof Node && el.contains(e.target)) return
      setCtxMenu(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [ctxMenu])

  // 视图变换（pan/zoom）：viewBox = [vx, vy, vw, vh]
  const [view, setView] = useState<[number, number, number, number]>([0, 0, VW, VH])
  const svgRef = useRef<SVGSVGElement | null>(null)
  const frozen = useRef<Set<string>>(new Set()) // 被拖拽固定的节点
  /** 长按弹出菜单后，抬手补发的那次 click 要吞掉（否则菜单刚出就被 onClick 关掉）。 */
  const suppressClickRef = useRef(false)
  // 移动端长按 → 上下文菜单（桌面右键已有，触摸端没有右键键位）
  const longPressRef = useRef<number | null>(null)
  const clearLongPress = () => {
    if (longPressRef.current != null) { window.clearTimeout(longPressRef.current); longPressRef.current = null }
  }

  // —— 时间切片（历史地图）：按月份「累积」查看星图演变 ——
  // 语义：选择月份 M = 查看「M 月末及以前」已存在的全部高亮块（不是仅 M 月新增的）。
  // 类似历史地图逐年扩张：越往后拉，星域越多、越丰满；往前拉，退回早期的稀疏星空。
  // 用索引驱动（monthIdx 指向 monthOptions）：-1 = 全部；其余为选中月份在「升序」列表中的位置。
  // 升序是为了让滑块「往右 = 更新」——降序时往右拖其实在往回退，与「越右越新」的提示相反。
  const monthOptions = useMemo(() => {
    const set = new Set<string>()
    for (const b of blocks || []) {
      const t = (b as any).createdAt
      if (typeof t !== 'number' || !isFinite(t)) continue
      const d = new Date(t)
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      set.add(`${y}-${m}`)
    }
    return [...set].sort() // 升序：最早月份在前（滑块往右 = 更新）
  }, [blocks])

  const [monthIdx, setMonthIdx] = useState<number>(-1) // -1 = 全部（不限时间）
  /** 切片模式：cumulative = 该月末及以前（历史地图）；only = 仅该月新增 */
  const [monthMode, setMonthMode] = useState<'cumulative' | 'only'>('cumulative')
  /** 逐月播放：每 500ms 前进一个月，看星域如何生长 */
  const [playing, setPlaying] = useState(false)
  // 重新扫描后月份数量可能变化：越界时回到「全部」，避免滑块停在一个已不存在的刻度上
  useEffect(() => {
    if (monthIdx >= monthOptions.length) setMonthIdx(-1)
  }, [monthIdx, monthOptions.length])
  const monthCut = monthIdx >= 0 && monthIdx < monthOptions.length ? monthOptions[monthIdx] : ''

  // 按月份裁剪后的块
  const timedBlocks = useMemo(() => {
    if (!monthCut) return blocks
    const [y, m] = monthCut.split('-').map(Number)
    const end = new Date(y, m, 1).getTime() // 下月 1 日 0 点 = 本月末截止
    const start = new Date(y, m - 1, 1).getTime() // 本月 1 日 0 点
    return (blocks || []).filter(b => {
      const t = (b as any).createdAt
      if (typeof t !== 'number' || !isFinite(t)) return false // 无有效时间的块在切片模式下不显示
      return monthMode === 'only' ? t >= start && t < end : t < end
    })
  }, [blocks, monthCut, monthMode])

  // 逐月播放：从「全部」开始会自动落到第一个月；到最后一个月的月末停止
  useEffect(() => {
    if (!playing) return
    if (!monthOptions.length) { setPlaying(false); return }
    const timer = window.setInterval(() => {
      setMonthIdx(i => {
        const next = i + 1
        if (next >= monthOptions.length) { setPlaying(false); return i }
        return next
      })
    }, 500)
    return () => window.clearInterval(timer)
  }, [playing, monthOptions.length])

  // 【内容指纹】只有块的 id/主题/标签集合真正变化时才重算布局。
  // 关键：plugin.blocks 每次扫描/更新都会换新数组引用，若直接用引用做依赖，
  // 会导致 forceLayout 被反复重算（表现为节点位置在几个结果间循环、持续重绘）。
  const blocksKey = useMemo(() => {
    let s = ''
    for (const b of timedBlocks) {
      s += b.id + '|' + ((b as any).theme || '') + '|'
      const ts = (b as any).tags
      s += Array.isArray(ts) ? ts.join(',') : ''
      s += ';'
    }
    return s
  }, [timedBlocks])
  const timedBlocksRef = useRef(timedBlocks)
  timedBlocksRef.current = timedBlocks

  // 构建图（二分图：block + tag + block→tag 边）+ 分帧收敛布局。
  // 几千节点同步布局会白屏数秒，这里按 12ms 时间片推进并回报进度，界面不假死。
  const [graph, setGraph] = useState<StarGraph>(() => ({
    nodes: [], edges: [], themeCenters: new Map(), themeRadii: new Map(),
    themeLayout: {}, themeTags: {}, layoutWidth: VW, layoutHeight: VH,
  } as unknown as StarGraph))
  const [layoutProgress, setLayoutProgress] = useState(0)
  useEffect(() => {
    const g = buildStarGraph(timedBlocksRef.current, DEFAULT_STAR_FILTER, (plugin as any)?.settings?.themes)
    const it = forceLayoutSteps(g, { width: VW, height: VH, params })
    setLayoutProgress(0)
    let raf = 0
    let lastPct = -1
    const step = () => {
      const t0 = performance.now()
      while (performance.now() - t0 < 12) {
        const r = it.next()
        if (r.done) {
          setGraph(g)
          setLayoutProgress(1)
          return
        }
        const pct = Math.round((r.value ?? 0) * 100)
        // 每 2% 更新一次，避免 setState 本身成为负担
        if (pct !== lastPct && pct % 2 === 0) {
          lastPct = pct
          setLayoutProgress(r.value ?? 0)
        }
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // fuseForce 影响主题中心位置（结构性），必须重布局；其余力参数靠物理动画实时调参，不重算 graph。
  }, [blocksKey, params.fuseForce]) // eslint-disable-line react-hooks/exhaustive-deps

  // 布局真实尺寸（大坐标系）：随数据规模自适应，视图变换/物理动画/拖拽边界统一用它。
  const LW = graph.layoutWidth ?? VW
  const LH = graph.layoutHeight ?? VH
  const dimsRef = useRef<[number, number]>([LW, LH])
  dimsRef.current = [LW, LH]

  // 视图自适应 fit：把整个布局（含星域光晕外沿）收进视口并居中。
  // graph 引用变化 = 布局真正重算（内容指纹/融合参数变化），此时才重置视野；
  // 平移缩放、拖拽、物理动画都不换 graph 引用，不会打断用户当前视角。
  const fitView = () => {
    // 分帧布局期间 graph 为空：直接回到初始视口，避免用 Infinity 算出 NaN
    if (!graph.nodes.length) { setView([0, 0, VW, VH]); return }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const n of graph.nodes) {
      if (n.x < x1) x1 = n.x
      if (n.y < y1) y1 = n.y
      if (n.x > x2) x2 = n.x
      if (n.y > y2) y2 = n.y
    }
    if (!isFinite(x1)) { setView([0, 0, VW, VH]); return }
    // 包络扩 12%：给星域光晕/标签留呼吸空间
    const padX = Math.max(60, (x2 - x1) * 0.12)
    const padY = Math.max(60, (y2 - y1) * 0.12)
    const w = Math.max(200, (x2 - x1) + padX * 2)
    const h = Math.max(200, (y2 - y1) + padY * 2)
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2
    // 保持视口纵横比与渲染容器一致：宽高按同一比例放大到覆盖容器
    const svg = svgRef.current
    // 容器尚未布局时 clientWidth/Height 为 0：直接相除会得到 Infinity，把整个 viewBox 算成无效值
    const ar = svg && svg.clientWidth > 0 && svg.clientHeight > 0
      ? svg.clientWidth / svg.clientHeight
      : VW / VH
    let vw = w, vh = w / ar
    if (vh < h) { vh = h; vw = h * ar }
    setView([cx - vw / 2, cy - vh / 2, vw, vh])
  }
  useLayoutEffect(() => {
    fitView()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph])

  // 星域晕染（光源）：从布局后的主题中心聚合每个主题的色块分区信息，供渲染层画低透明度径向渐变圆。
  // 纯视觉层，不参与力计算。随时跟着 graph 更新（融合导致中心移动也会反映到晕染位置）。
  // 【优化 A：晕染半径与力模型同源】优先用 graph.themeRadii（主题中心到最远 block 的实际距离），
  // 边界 = 真实铺开，不再用固定公式导致小主题溢出 / 大主题中心空。加 16px 留白让块舒适落在光晕内。
  const themeHalos = useMemo(() => {
    const centers = graph.themeCenters
    if (!centers) return []
    const info = new Map<string, { color: string; count: number }>()
    for (const node of graph.nodes) {
      if (node.kind !== 'block' || !node.theme) continue
      const prev = info.get(node.theme)
      if (!prev) info.set(node.theme, { color: node.color, count: 1 })
      else prev.count += 1
    }
    const out: { cx: number; cy: number; r: number; color: string; theme: string; count: number }[] = []
    for (const [theme, c] of centers) {
      const meta = info.get(theme)
      // 实际铺开距离（同源力模型）；缺省时回退旧公式
      const actual = graph.themeRadii?.get(theme)
      const r = actual != null ? actual : Math.max(60, Math.sqrt(meta?.count ?? 1) * 46)
      out.push({ cx: c.cx, cy: c.cy, r: r + 8, color: meta?.color ?? '#888', theme, count: meta?.count ?? 0 })
    }
    return out
  }, [graph])

  // 星系导航·跃迁点（标签）列表：与主题星域并列展示，点击可聚焦该跃迁点及其牵起的恒星。
  // 排序：跨星域「虫洞」优先 → 牵起恒星数多的优先 → 名称稳定兜底（避免每次重排顺序跳动）。
  const tagList = useMemo(() => {
    const out: {
      id: string; label: string; themesCovered: number; degree: number
      isBridge: boolean; isCommon: boolean
    }[] = []
    for (const n of graph.nodes) {
      if (n.kind !== 'tag') continue
      const covered = n.themesCovered ?? 1
      out.push({
        id: n.id, label: n.label, themesCovered: covered, degree: n.degree,
        isBridge: covered >= 2, isCommon: !!n.isCommon,
      })
    }
    out.sort((a, b) =>
      (b.themesCovered - a.themesCovered) ||
      (b.degree - a.degree) ||
      a.label.localeCompare(b.label)
    )
    return out
  }, [graph])

  // 局部图：选中后只看选中节点 + 邻居；或星系聚焦后只看该主题星域
  const localGraph = useMemo<StarGraph>(() => {
    if (themeFocus) {
      // 星系聚焦：只看该主题的恒星 + 其跃迁点虫洞（含跨星域桥接）+ 星域内连接
      const blockIds = new Set<string>()
      for (const n of graph.nodes) if (n.kind === 'block' && n.theme === themeFocus) blockIds.add(n.id)
      const keep = new Set<string>(blockIds)
      for (const e of graph.edges) if (blockIds.has(e.source)) keep.add(e.target)
      const nodes = graph.nodes.filter(n => keep.has(n.id))
      const k2 = new Set(nodes.map(n => n.id))
      const edges = graph.edges.filter(e => k2.has(e.source) && k2.has(e.target))
      // totalBlocks 是 StarGraph 必填（覆盖率分母），局部图沿用原值
      return { nodes, edges, totalBlocks: graph.totalBlocks }
    }
    if (!selected) return graph
    const nb = neighborsOf(graph, selected)
    nb.add(selected)
    const nodes = graph.nodes.filter(n => nb.has(n.id))
    const keep = new Set(nodes.map(n => n.id))
    const edges = graph.edges.filter(e => keep.has(e.source) && keep.has(e.target))
    return { nodes, edges, totalBlocks: graph.totalBlocks }
  }, [graph, selected, themeFocus])

  const neighborSet = useMemo(
    () => (selected ? neighborsOf(graph, selected) : null),
    [graph, selected]
  )

  // 局部查看时（选中节点 / 星系聚焦）压暗无关星域：光晕/轨道/边界/星系核同步淡化，
  // 让「进入局部」有整体视觉反馈，而不是只有节点被过滤。
  const localThemes = useMemo(() => {
    const s = new Set<string>()
    for (const n of localGraph.nodes) if (n.kind === 'block' && n.theme) s.add(n.theme)
    return s
  }, [localGraph])
  const themeHidden = (theme: string) =>
    themeFocus ? theme !== themeFocus : (selected ? !localThemes.has(theme) : false)

  // 物理动画：始终作用在【总图 graph】上（坐标唯一真相），局部图只负责"显示过滤"。
  // 这是消除拖拽重影/抖动的关键——布局坐标只有一份，不会在总图与局部图副本间来回复制。
  const graphRef = useRef(graph)
  graphRef.current = graph
  const paramsRef = useRef(params)
  paramsRef.current = params
  const physicsRef = useRef(physics)
  physicsRef.current = physics
  const frozenRef = useRef(frozen.current)
  frozenRef.current = frozen.current
  const [, setTick] = useState(0)
  const [animKey, setAnimKey] = useState(0) // 拖拽/重布局后重启动画
  const [tagScale, setTagScale] = useState(1) // 跃迁点整体大小（0.7–1.5），随视图保存在会话内
  const coolingRef = useRef(1)
  const draggingRef = useRef(false) // 拖拽中：物理动画继续跑但被拖节点由 frozen 跳过，邻居跟手重排

  useEffect(() => {
    if (!physics) return
    coolingRef.current = 1 // 重新布局/参数变化时复位冷却
    let raf = 0
    let stopped = false
    const tick = () => {
      if (stopped) return
      const g = graphRef.current
      if (!physicsRef.current || g.nodes.length === 0 || coolingRef.current <= 0.02) {
        return
      }
      // 只记录【未被固定】节点的坐标：frozen 节点本来就不会动，拿它算动能恒为 0。
      // 旧实现正好写反了 → avgMove 永远 0 → 首帧就 return，所以「物理动画」从来没动过。
      const before = new Map<string, { x: number; y: number }>()
      for (const n of g.nodes) {
        if (!frozenRef.current.has(n.id)) before.set(n.id, { x: n.x, y: n.y })
      }
      // 把冻结集合传给 forceStep：被拖/固定的节点本帧不施加位移，消除拖拽闪烁与弹跳
      // 注意用布局真实尺寸（大坐标系），软墙若仍用 VW×VH 会把大图整体压塌回视口内
      forceStep(g, { width: dimsRef.current[0], height: dimsRef.current[1], params: paramsRef.current, cooling: coolingRef.current, frozen: frozenRef.current })
      // 计算非冻结节点的平均移动距离，作为动能指标
      let moved = 0
      let cnt = 0
      for (const n of g.nodes) {
        const b = before.get(n.id)
        if (!b) continue
        moved += Math.hypot(n.x - b.x, n.y - b.y)
        cnt++
      }
      const avgMove = cnt ? moved / cnt : 0
      // 动能趋零 → 先渲染最后一帧再停（否则最后一段位移永远看不到）
      if (avgMove < 1.0) {
        setTick(t => t + 1)
        return
      }
      // 拖拽中不把冷却降太低，保证邻居持续跟手重排；松手后恢复快速收敛
      coolingRef.current = draggingRef.current ? Math.max(0.28, coolingRef.current) : coolingRef.current * 0.96
      setTick(t => t + 1)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { stopped = true; cancelAnimationFrame(raf) }
  }, [physics, graph, params, animKey])

  /**
   * 跃迁点（标签）分级：大 / 中 / 小 —— 只按「图内排名配额」，保证任何数据规模下都是金字塔。
   *
   * 【旧版坑】曾用「绝对度数阈值 + 跨 ≥3 星域强制大型」。在真实库里彻底失效：
   * 333 块只有 10 个一级标签，其中 9 个都横跨 ≥3 星域 → 90% 标签撞进最高档，
   * 分级形同虚设（用户实测："标签节点百分之 90 都是最高等级的"）。
   * 现在：
   *  · 大型：按连接块数排名前 15%（下限 1 个），且至少连 3 块
   *  · 中型：排名 15%–45%，且至少连 2 块
   *  · 其余小型（只被 1 块提到的一律小型，不靠颜色撑场面）
   * 跨星域不再单独提级——它由连线本身表达，是布局信息，不是等级。
   */
  const tagTierMap = useMemo(() => {
    const map = new Map<string, 0 | 1 | 2>()
    const tags = localGraph.nodes.filter(n => n.kind === 'tag')
    if (!tags.length) return map
    const ranked = [...tags].sort(
      (a, b) => (b.degree ?? 0) - (a.degree ?? 0) || String(a.id).localeCompare(String(b.id)),
    )
    const n = ranked.length
    const bigN = Math.max(1, Math.round(n * 0.15))
    const midN = Math.max(bigN + 1, Math.round(n * 0.45))
    ranked.forEach((t, i) => {
      const d = t.degree ?? 0
      let tier: 0 | 1 | 2 = 0
      if (d >= 3 && i < bigN) tier = 2
      else if (d >= 2 && i < midN) tier = 1
      map.set(t.id, tier)
    })
    return map
  }, [localGraph])
  const tagTierOf = (n: StarNode): 0 | 1 | 2 => tagTierMap.get(n.id) ?? 0
  const TAG_TIER_STYLE = [
    { color: '#7dd3fc', stroke: 'rgba(125,211,252,0.85)', ring1: 0, ring2: 0 }, // 小：青蓝，无环
    { color: '#a78bfa', stroke: '#c4b5fd', ring1: 1.0, ring2: 0 },              // 中：紫，单环
    { color: '#fb923c', stroke: '#fdba74', ring1: 1.6, ring2: 0.7 },            // 大：橙金，双环
  ] as const

  // 节点大小按「连线数量（degree）」分五档：0 / 1 / 2 / 5 / 10。
  // 高亮块节点（恒星）清晰体现「连接越多越大」；标签节点（跃迁点）按分级不膨胀。
  const radiusOf = (n: StarNode) => {
    const d = n.degree
    let base: number
    if (d <= 0) base = 4
    else if (d <= 1) base = 5
    else if (d <= 2) base = 6.5
    else if (d <= 5)  base = 8.5
    else if (d <= 10) base = 10.5
    else base = 12.5
    // 标签节点（跃迁点）：三档尺寸只差 1px（7/6/5），层级主要靠颜色与外圈表达，
    // 避免「大档大得离谱、小档看不清」；整体再乘用户可调的 tagScale。
    if (n.kind === 'tag') {
      const tier = tagTierOf(n)
      return (tier === 2 ? 7 : tier === 1 ? 6 : 5) * tagScale
    }
    return base
  }
  // 连线宽度已改由 EDGE_BAND 按「所连跃迁点等级」决定（屏幕像素，见文件顶部注释），
  // 原来的 widthOf(weight) 分档废弃：所有边 weight 恒为 1，分档形同虚设。
  // 按缩放级别显示标签（借鉴 Obsidian：全览只显重点，放大才显全部名称）
  // view[2] 为视口宽，越小=放得越大。VW=1000 为初始全览。
  const zoom = view[2]
  /**
   * 连线亮度随缩放渐隐：**全览淡、放大才亮**。
   *
   * 理由：全览时几百条线在同一个像素附近叠加，每条再淡也会被"加"成一片光带，
   * 把星域自身的主题色盖住（用户反馈"星域颜色被部分遮挡"）。
   * 继续硬压每条线的透明度治不了叠加问题 —— 只有在全览时整体降一个档才对。
   *
   * ratio = 当前视口宽 / 整图宽，=1 即全览；越放大越小。
   * 1.0 → 0.45 倍（全览）、0.5 → 1.0 倍（半图，能看清具体连线）、更放大恒定 1.0。
   */
  const edgeFade = Math.min(1, Math.max(0.4, 1.55 - 1.1 * (zoom / Math.max(1, LW))))
  // 【字体屏幕恒定】对齐 Obsidian 关系图谱：SVG 文字活在 viewBox 坐标系里，
  // 放大时会被等比放大成"巨字"。这里让字号反比于缩放（全览基准 ×1，放大按比例缩小），
  // 使文字在屏幕上始终约 11px，放大只放大"空间与节点"，不再放大字号。
  // ⚠️ 不要再给字号加「绝对值下限」（原来 blockFs 卡在 3.4 user）：放大到 view[2] < 320 后字号顶着不降，
  // 屏幕字号会随缩放线性膨胀 → 标签比节点间距还宽 → 碰撞避让把大半名称隐藏（「放大到最大还有一堆不显示」就是这个）。
  // 只给 labelScale 留一个极小的防零下限，保证屏幕字号真正恒定。
  const labelScale = Math.min(1, Math.max(0.06, zoom / VW))
  // 放大后字号略微变大（完全恒定会显得标签比节点小太多）：屏幕字号 ∝ sqrt(缩放)，上限 1.8 倍
  const screenBump = Math.min(1.8, Math.max(1, Math.sqrt(VW / Math.max(1, zoom))))
  // HZ-41：屏幕基准字号各提 1px（11→12 / 10→11 / 13→14），手机上才看得清；
  // 上限与反比逻辑不变，避免"放大后巨字/互相挤掉"的老问题。
  const blockFs = 12 * labelScale * Math.min(1.5, screenBump)
  const tagFs = 11 * labelScale * screenBump
  const coreFs = 14 * labelScale * Math.min(1.35, screenBump)
  // 名称文本：恒星带字数（信息更丰富），跃迁点保留 X/Y 后缀
  const labelTextOf = (n: StarNode): string =>
    n.kind === 'tag'
      ? `${n.label} ${n.themesCovered ?? 1}/${n.degree}`
      : `${n.label} (${n.charCount ?? 0}字)`
  const labelFsOf = (n: StarNode): number => (n.kind === 'tag' ? tagFs : blockFs)
  // 名称基线 y：紧贴节点下缘（字号缩小时同步收窄，避免名称离节点太远）
  const labelYOf = (n: StarNode): number => radiusOf(n) + 3 + labelFsOf(n) * 1.15
  // 名称包围盒：供碰撞避让使用（宽度按中英混排经验系数 0.7 估算）
  const labelBoxOf = (n: StarNode) => {
    const text = labelTextOf(n)
    const fs = labelFsOf(n)
    const w = text.length * fs * 0.7 + 6
    const h = fs + 4
    const y = n.y + labelYOf(n)
    return { x1: n.x - w / 2, y1: y - h, x2: n.x + w / 2, y2: y + 2 }
  }
  /**
   * 名称显隐：对齐 Obsidian 原生关系图谱——**全览只显示枢纽，放大后逐级放开**。
   * （此前一版按「节点数 >120」降级，把整屏名字清零，是因为阈值判断本身太粗，不是这条策略的问题。）
   * zoom = 视口宽度，越小=放得越大。
   */
  const shouldShowLabel = (n: StarNode): boolean => {
    if (!showLabels) return false
    const active = selected === n.id || hover?.node.id === n.id
    if (active) return true
    // 标签节点少、且是导航锚点：中等缩放下就全部显示
    if (n.kind === 'tag') return zoom < 900 || n.degree >= 3
    if (isMobile) {
      if (zoom < 380) return true
      if (zoom < 620) return n.degree >= 2
      return n.degree >= 3
    }
    if (zoom < 300) return true      // 放得很大：全显
    if (zoom < 520) return n.degree >= 2
    if (zoom < 760) return n.degree >= 3
    return n.degree >= 4             // 全览：只留枢纽
  }

  /** 主题核名称的占位矩形（几何与下方 hb-starmap-cores 的渲染保持一致） */
  const themeLabelBoxes = useMemo(() => {
    const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>()
    for (const h of themeHalos) {
      const coreR = coreRadiusOf(h.count)
      const text = `${h.theme} · ${h.count}颗`
      const w = Math.max(coreFs, text.length * coreFs * 0.68)
      const baseline = h.cy + coreR + 4 + coreFs * 1.3
      boxes.set(h.theme, {
        x1: h.cx - w / 2, x2: h.cx + w / 2,
        y1: baseline - coreFs * 0.9, y2: baseline + coreFs * 0.25,
      })
    }
    return boxes
  }, [themeHalos, coreFs])

  /**
   * 主题核名称之间也要避让。
   * 此前避让只作用于「节点名」，主题名是独立绘制的、零避让——星域一靠近，
   * 「欧盟 · 6颗 / 历史 · 5颗 / 共和 · 4颗」就会互相压在一起（截图里的那团糊字）。
   * 规则：按星域规模优先占位，压字的后来者隐名；聚焦/悬停的主题仍强制显名。
   */
  const hiddenThemeLabels = useMemo(() => {
    const hidden = new Set<string>()
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = []
    const ov = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) =>
      !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2)
    for (const h of [...themeHalos].sort((a, b) => b.count - a.count)) {
      const box = themeLabelBoxes.get(h.theme)
      if (!box) continue
      if (placed.some((p) => ov(p, box))) hidden.add(h.theme)
      else placed.push(box)
    }
    return hidden
  }, [themeHalos, themeLabelBoxes])

  // 标签碰撞避让：在应显名的节点中按优先级排序，矩形相交的隐藏，避免缩放时标题挤在一起。
  const hiddenLabelIds = useMemo(() => {
    if (!showLabels) return new Set<string>()
    const visible = localGraph.nodes.filter(n => shouldShowLabel(n))
    visible.sort((a, b) => {
      const pa = a.id === selected || a.id === hover?.node.id ? 3 : a.kind === 'tag' ? 2 : a.degree >= 4 ? 1 : 0
      const pb = b.id === selected || b.id === hover?.node.id ? 3 : b.kind === 'tag' ? 2 : b.degree >= 4 ? 1 : 0
      return pb - pa || b.degree - a.degree || a.label.localeCompare(b.label)
    })
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = []
    // 主题核名称优先级最高（数量少、是导航锚点）：先占位，节点名再避让，
    // 否则块名会压在主题名上，整屏看起来仍是「挤成一团」。
    for (const h of themeHalos) {
      if (hiddenThemeLabels.has(h.theme)) continue
      const box = themeLabelBoxes.get(h.theme)
      if (box) placed.push(box)
    }
    const hidden = new Set<string>()
    const labelBox = (n: StarNode) => labelBoxOf(n)
    const overlap = (a: typeof placed[0], b: typeof placed[0]) =>
      !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2)
    for (const n of visible) {
      const box = labelBox(n)
      if (placed.some(p => overlap(p, box))) hidden.add(n.id)
      else placed.push(box)
    }
    return hidden
    // 依赖 zoom（= view[2]）而不是整个 view：平移不该触发全量避让重算（原来拖一下就全屏标签重排）
  }, [localGraph, showLabels, selected, hover, zoom, isMobile, themeHalos, themeLabelBoxes, hiddenThemeLabels])

  /** 边渲染查端点用 O(1) 索引（替代每条边两次 find） */
  const nodeById = useMemo(() => {
    const m = new Map<string, StarNode>()
    for (const n of localGraph.nodes) m.set(n.id, n)
    return m
  }, [localGraph])

  /**
   * 大库降级：连线超过 1200 条时只画权重最高的前 1200 条。
   * 二分图里绝大多数是「弱标签」的细线，砍掉后视觉几乎无损，但能避免一开就掉帧。
   */
  const MAX_RENDER_EDGES = 1200
  const renderEdges = useMemo(() => {
    if (localGraph.edges.length <= MAX_RENDER_EDGES) return localGraph.edges
    // 【旧坑】所有边 weight 恒为 1，按 weight 排序等于没排 → slice 会随机砍掉整片弱星的连线，
    // 看起来就像「有些块压根不连线」。改为先保高等级跃迁点的边，被砍的只会是小型标签的细线。
    return [...localGraph.edges]
      .sort((a, b) => {
        const ta = tagTierMap.get(a.target) ?? 0
        const tb = tagTierMap.get(b.target) ?? 0
        return tb - ta || b.weight - a.weight
      })
      .slice(0, MAX_RENDER_EDGES)
  }, [localGraph, tagTierMap])

  // 坐标换算：客户端 → 视图坐标
  // 用 viewRef 读最新值：旧实现读渲染闭包 view，缩放中途会落后一帧，误差逐次累积。
  const viewRef = useRef(view)
  viewRef.current = view
  const toView = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current
    if (!svg) return [0, 0]
    const v = viewRef.current
    const rect = svg.getBoundingClientRect()
    const sx = v[2] / Math.max(1, rect.width)
    const sy = v[3] / Math.max(1, rect.height)
    return [(clientX - rect.left) * sx + v[0], (clientY - rect.top) * sy + v[1]]
  }

  /**
   * 手势状态机（移动端重写）
   *
   * 旧实现的三处问题：
   *  1. pinch 用渲染闭包里的 view + 固定的 baseVw 反复乘，误差指数累积 → 「拖一下就飞走」；
   *  2. pointer pan 与 touch pinch 两条通道同时改 view，互相拉扯；
   *  3. onPointerLeave 被当成松手，手指滑出画布就断 → 「有时候拖动无效」。
   *
   * 现在：单指 pan/node，任一时刻第二指按下 → 立即切 pinch（先清掉 pan/node）；
   * pinch 只用「按下瞬间的基准视图 + 起始双指距离」一次算出目标，全程不做增量累乘；
   * 结束手势统一在 window 的 pointerup/pointercancel 上收口，不再依赖 pointerleave。
   */
  const gesture = useRef({
    mode: 'idle' as 'idle' | 'pan' | 'node' | 'pinch',
    id: undefined as string | undefined,
    lastX: 0,
    lastY: 0,
    moved: false,
    pointers: new Map<number, { x: number; y: number }>(),
    baseView: [0, 0, VW, VH] as [number, number, number, number],
    baseDist: 0,
    baseCx: 0,
    baseCy: 0,
  })

  const enterPinch = (): boolean => {
    const g = gesture.current
    const pts = [...g.pointers.values()]
    if (pts.length < 2) return false
    const [a, b] = pts
    g.mode = 'pinch'
    g.id = undefined
    g.moved = true
    g.baseView = viewRef.current
    g.baseDist = Math.hypot(a.x - b.x, a.y - b.y) || 1
    g.baseCx = (a.x + b.x) / 2
    g.baseCy = (a.y + b.y) / 2
    draggingRef.current = false
    clearLongPress()
    return true
  }

  const beginPointer = (e: React.PointerEvent) => {
    gesture.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId) } catch (e) {
      /* 某些 WebView 不支持 */
      swallow('views/StarMapView/StarMapCanvas:silent', e)
    }
    if (gesture.current.pointers.size >= 2) enterPinch()
  }

  const onPointerDownNode = (e: React.PointerEvent, node: StarNode) => {
    e.stopPropagation()
    beginPointer(e)
    const g = gesture.current
    if (g.mode === 'pinch') return // 双指期间禁止拖节点
    g.mode = 'node'
    g.id = node.id
    g.lastX = e.clientX
    g.lastY = e.clientY
    g.moved = false
    draggingRef.current = true
    // 移动端长按 550ms = 上下文菜单（等价桌面右键）；一旦移动超阈值或松手即取消
    clearLongPress()
    if (isMobile) {
      longPressRef.current = window.setTimeout(() => {
        longPressRef.current = null
        g.mode = 'idle'
        g.id = undefined
        draggingRef.current = false
        // 长按后浏览器仍会补发一次 click，这里打个标记让 onClick 吞掉它，
        // 否则菜单刚弹出就被 onClick 的 setCtxMenu(null) 关掉（移动端长按等于没用）。
        suppressClickRef.current = true
        const rect = svgRef.current?.getBoundingClientRect()
        setCtxMenu({
          node,
          x: rect ? e.clientX - rect.left : e.clientX,
          y: rect ? e.clientY - rect.top : e.clientY,
        })
      }, 550)
    }
  }
  const onPointerDownBg = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return // 右键不触发平移
    beginPointer(e)
    const g = gesture.current
    if (g.mode === 'pinch') return
    g.mode = 'pan'
    g.id = undefined
    g.lastX = e.clientX
    g.lastY = e.clientY
    g.moved = false
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g.pointers.has(e.pointerId)) g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (g.mode === 'pinch') {
      const pts = [...g.pointers.values()]
      const rect = svgRef.current?.getBoundingClientRect()
      if (pts.length < 2 || !rect) return
      const [a, b] = pts
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const cx = (a.x + b.x) / 2
      const cy = (a.y + b.y) / 2
      // 纯函数里有单测（pinchView.test），约束「基于基准视图一次算出 + 不漂移 + 不出 NaN」
      setView(computePinchView({
        base: g.baseView,
        baseDist: g.baseDist,
        baseCx: g.baseCx,
        baseCy: g.baseCy,
        dist,
        cx,
        cy,
        rect,
        maxViewW,
      }))
      return
    }

    if (g.mode === 'idle') return
    const dx = e.clientX - g.lastX
    const dy = e.clientY - g.lastY
    if (Math.abs(dx) + Math.abs(dy) > 3) { g.moved = true; clearLongPress() }
    g.lastX = e.clientX
    g.lastY = e.clientY
    if (g.mode === 'pan') {
      const rect = svgRef.current?.getBoundingClientRect()
      if (!rect) return
      const v = viewRef.current
      const sx = v[2] / Math.max(1, rect.width)
      const sy = v[3] / Math.max(1, rect.height)
      setView([v[0] - dx * sx, v[1] - dy * sy, v[2], v[3]])
    } else if (g.mode === 'node' && g.id) {
      // 关键：拖拽直接改【总图 graph】节点坐标（局部图是其引用子集，显示自动同步），
      // 杜绝"局部图副本坐标 vs 总图坐标"双源导致的重影/抖动。
      // frozen 标记使 forceStep 本帧跳过该节点位移 → 不再出现"拖拽落点 vs 物理推回"交替闪烁。
      const node = graph.nodes.find(n => n.id === g.id)
      if (node) {
        const [vx, vy] = toView(e.clientX, e.clientY)
        node.x = Math.max(2, Math.min(LW - 2, vx))
        node.y = Math.max(2, Math.min(LH - 2, vy))
        // 位移超过阈值才固定：轻点一下不该把节点钉死（旧实现按下即固定）
        if (g.moved && Math.hypot(dx, dy) > 3) frozen.current.add(g.id)
        setTick(t => t + 1) // 即时渲染拖拽落点
      }
    }
  }
  /** 收口手势：window 的 pointerup/pointercancel 调用，手指滑出画布也能正常结束。 */
  const endGesture = (pointerId?: number) => {
    const g = gesture.current
    if (pointerId != null) g.pointers.delete(pointerId)
    clearLongPress()
    if (g.mode === 'pinch') {
      if (g.pointers.size < 2) { g.mode = 'idle'; draggingRef.current = false }
      return
    }
    if (g.mode === 'pan' && !g.moved) {
      // 轻点空白：清空选择（与原行为一致）
      setSelected(null)
      setThemeFocus(null)
      setShowDetail(false)
      setCtxMenu(null)
      setHover(null)
    }
    if (g.mode === 'node' && g.moved) {
      draggingRef.current = false
      coolingRef.current = 1 // 松手重启完整冷却，邻居重新收敛到拖放位置
      setAnimKey(k => k + 1)
    }
    draggingRef.current = false
    g.mode = 'idle'
    g.id = undefined
    g.moved = false
  }
  const endGestureRef = useRef(endGesture)
  endGestureRef.current = endGesture
  useEffect(() => {
    const onUp = (e: PointerEvent) => endGestureRef.current(e.pointerId)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [])

  // 缩放上限跟随布局真实尺寸：大坐标系下必须能缩小到看全整图（旧 VW*3 上限会把大图卡在半放大态）
  const maxViewW = Math.max(VW * 3, LW * 1.4, LH * 1.4)
  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setView(v => {
      const rect = svgRef.current?.getBoundingClientRect()
      // 全部用回调里的 v 计算，避免读到旧闭包（与 pinch 同一条原则）
      const vx = cx != null && cy != null && rect
        ? (cx - rect.left) * (v[2] / Math.max(1, rect.width)) + v[0]
        : v[0] + v[2] / 2
      const vy = cx != null && cy != null && rect
        ? (cy - rect.top) * (v[3] / Math.max(1, rect.height)) + v[1]
        : v[1] + v[3] / 2
      const nw = Math.max(160, Math.min(maxViewW, v[2] * factor))
      const nh = nw * (v[3] / v[2])
      const nx = vx - (vx - v[0]) * (nw / v[2])
      const ny = vy - (vy - v[1]) * (nh / v[3])
      return [nx, ny, nw, nh]
    })
  }
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    zoomAt(e.deltaY > 0 ? 1.1 : 0.9, e.clientX, e.clientY)
  }

  const isDimmed = (id: string) => {
    if (!selected) return false
    return id !== selected && !(neighborSet && neighborSet.has(id))
  }
  const edgeDimmed = (e: StarEdge) => {
    if (!selected) return false
    return !(e.source === selected || e.target === selected)
  }

  // 选中节点关联数据：
  //  - 选中 block → 它的跃迁点(tag) 列表 + 经这些跃迁点连接的其它恒星(block) 列表
  //  - 选中 tag   → 连接该跃迁点的所有恒星(block) 列表
  //  - 星系聚焦 → 该主题星域的全部恒星列表
  const relatedData = useMemo(() => {
    if (themeFocus) {
      const themeBlocks = (blocks || []).filter(b => b.theme === themeFocus)
      return {
        kind: 'theme' as const,
        node: { id: `theme:${themeFocus}`, label: themeFocus, color: themeHalos.find(h => h.theme === themeFocus)?.color ?? '#8b93a7' },
        connectedBlocks: themeBlocks.slice(0, 160),
      }
    }
    if (!selected) return null
    const sel = graph.nodes.find(n => n.id === selected)
    if (!sel) return null
    if (sel.kind === 'tag') {
      const blockIds = new Set<string>()
      for (const e of graph.edges) if (e.target === selected) blockIds.add(e.source)
      return {
        kind: 'tag' as const,
        node: sel,
        connectedBlocks: (blocks || []).filter(b => blockIds.has(b.id)).slice(0, 80),
      }
    }
    // 选中 block：找相连的 tag，再找共享这些 tag 的其它 block
    const tagIds = new Set<string>()
    for (const e of graph.edges) if (e.source === selected) tagIds.add(e.target)
    const connectedTagNodes = graph.nodes.filter(n => n.kind === 'tag' && tagIds.has(n.id))
    const blockIds = new Set<string>()
    for (const e of graph.edges) {
      if (tagIds.has(e.target) && e.source !== selected) blockIds.add(e.source)
    }
    return {
      kind: 'block' as const,
      node: sel,
      connectedTags: connectedTagNodes,
      connectedBlocks: (blocks || []).filter(b => blockIds.has(b.id)).slice(0, 80),
    }
  }, [selected, graph, blocks, themeFocus, themeHalos])

  const selectedNode = selected ? graph.nodes.find(n => n.id === selected) : null
  const hlTheme = themeFocus || (selectedNode?.kind === 'block' ? (selectedNode.theme || '未分类') : null)

  // 聚焦主题中心（点击星系核 / 面板主题导航 / 搜索结果）
  const focusTheme = (theme: string) => {
    setThemeFocus(theme)
    setSelected(null)
  }
  // 聚焦某个节点（搜索结果：跳到该节点并把它移到视口中心）
  const focusNode = (nodeId: string) => {
    setSelected(nodeId)
    setThemeFocus(null)
    const n = graph.nodes.find(x => x.id === nodeId)
    if (n) {
      const nw = Math.min(LW, Math.max(420, LW * 0.35))
      const nh = nw * (view[3] / view[2])
      setView([n.x - nw / 2, n.y - nh / 2, nw, nh])
    }
  }

  // 搜索：匹配恒星标题 / 跃迁点名称 / 主题星域
  const [searchIdx, setSearchIdx] = useState(0)
  useEffect(() => { setSearchIdx(0) }, [query])
  const runSearchItem = (r?: { kind: 'block' | 'tag' | 'theme'; id: string; theme?: string }) => {
    if (!r) return
    setQuery('')
    if (r.kind === 'theme' && r.theme) focusTheme(r.theme)
    else focusNode(r.id)
  }
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const out: { id: string; label: string; kind: 'block' | 'tag' | 'theme'; theme?: string; color: string }[] = []
    for (const n of graph.nodes) {
      if (!n.label.toLowerCase().includes(q)) continue
      out.push({ id: n.id, label: n.label, kind: n.kind, theme: n.theme, color: n.color || '#8b93a7' })
    }
    for (const h of themeHalos) {
      if (h.theme.toLowerCase().includes(q)) {
        out.push({ id: `theme:${h.theme}`, label: h.theme, kind: 'theme', theme: h.theme, color: h.color })
      }
    }
    return out.slice(0, 12)
  }, [query, graph, themeHalos])

  // 深空背景星点：固定随机（确定性生成，不参与力导），铺满布局真实坐标域（大坐标系下 VW×VH 只会盖住角落）
  const bgStars = useMemo(() => {
    const stars: { x: number; y: number; r: number; o: number }[] = []
    let seed = 20260819
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    const count = Math.min(520, Math.round(140 * (LW * LH) / (VW * VH)))
    for (let i = 0; i < count; i++) {
      stars.push({ x: rnd() * LW, y: rnd() * LH, r: 0.5 + rnd() * 1.6, o: 0.08 + rnd() * 0.22 })
    }
    return stars
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [LW, LH])

  return (
    <div className="hb-starmap">
      {/* 顶部栏 */}
      <div className="hb-starmap-topbar">
        <span className="hb-starmap-title">🌌 星图</span>
        {/* 时间切片（历史地图）：拖动滑块 = 查看「该月末及以前」累积的全部高亮块 */}
        {monthOptions.length > 0 && (
          <div className="hb-starmap-timeline" style={topToolsOpen ? undefined : { display: 'none' }} title="历史地图：拖动滑块 = 查看「该月末及以前」累积的全部高亮块（越右越新、越丰满）">
            <div className="hb-starmap-timeline-head">
              <span className="hb-starmap-month-icon">🕓</span>
              <span className="hb-starmap-timeline-label">
                {monthCut ? `${monthCut} ${monthMode === 'only' ? '当月新增' : '及以前'}` : '全部时间'}
              </span>
              <button
                type="button"
                className={'hb-starmap-tl-btn' + (playing ? ' is-on' : '')}
                onClick={() => {
                  // 已经停在最后一个月时，再点播放从头开始（否则 animation 立刻结束）
                  if (!playing && monthIdx >= monthOptions.length - 1) setMonthIdx(-1)
                  setPlaying(p => !p)
                }}
                title={playing ? '暂停' : '逐月播放：看星域如何长出来'}
                aria-label="逐月播放"
              >{playing ? '⏸' : '▶'}</button>
              <button
                type="button"
                className={'hb-starmap-tl-btn' + (monthMode === 'only' ? ' is-on' : '')}
                onClick={() => setMonthMode(m => (m === 'cumulative' ? 'only' : 'cumulative'))}
                title={monthMode === 'cumulative' ? '当前：累积（该月末及以前）— 点击切换为仅当月新增' : '当前：仅当月新增 — 点击切换回累积'}
              >{monthMode === 'cumulative' ? '累积' : '当月'}</button>
            </div>
            <div className="hb-starmap-timeline-track">
              <input
                type="range"
                className="hb-starmap-timeline-range"
                min={-1}
                max={monthOptions.length - 1}
                step={1}
                value={monthIdx}
                onChange={e => setMonthIdx(Number(e.target.value))}
                style={{ '--ticks': monthOptions.length } as React.CSSProperties}
              />
              {/* 刻度：仅在年份变化的月份标注年份，避免拥挤 */}
              <div className="hb-starmap-timeline-scale">
                {monthOptions.map((m, i) => {
                  const year = m.slice(0, 4)
                  const showYear = i === monthOptions.length - 1 || monthOptions[i + 1]?.slice(0, 4) !== year
                  return (
                    <span
                      key={m}
                      className={'hb-starmap-tick' + (i === monthIdx ? ' active' : '')}
                      style={{ left: `${((i + 1) / monthOptions.length) * 100}%` }}
                    >
                      {showYear ? year : ''}
                    </span>
                  )
                })}
                <span className="hb-starmap-tick" style={{ left: '0%' }}>∞</span>
              </div>
            </div>
            {/* 当前切片信息摘要 */}
            <TimelineStats blocks={timedBlocks} />
          </div>
        )}
        <div className="hb-starmap-search-wrap" style={topToolsOpen ? undefined : { display: 'none' }}>
          <span className="hb-starmap-search-icon">⌕</span>
          <input
            className="hb-starmap-search"
            placeholder="搜索恒星 / 跃迁点 / 星域…（↑↓ 选择，Enter 跳转）"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSearchIdx(i => Math.min(i + 1, Math.max(0, searchResults.length - 1)))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSearchIdx(i => Math.max(i - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                runSearchItem(searchResults[searchIdx])
              } else if (e.key === 'Escape') {
                setQuery('')
              }
            }}
          />
          {query.trim() && (
            <div className="hb-starmap-search-results">
              {searchResults.length === 0 && <div className="hb-starmap-search-empty">无匹配结果</div>}
              {searchResults.map((r, i) => (
                <div key={`${r.kind}-${r.id}`}
                  className={'hb-starmap-search-item' + (i === searchIdx ? ' is-active' : '')}
                  onMouseEnter={() => setSearchIdx(i)}
                  onClick={() => runSearchItem(r)}>
                  <span className="hb-starmap-search-dot" style={{ background: r.color }} />
                  <span className="hb-starmap-search-name">{r.label}</span>
                  <span className="hb-starmap-search-kind">{r.kind === 'theme' ? '星域' : r.kind === 'tag' ? '跃迁点' : '恒星'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <span className="hb-starmap-meta" style={topToolsOpen ? undefined : { display: 'none' }}>
          {localGraph.nodes.filter(n => n.kind === 'block').length} 块 ·{' '}
          {localGraph.nodes.filter(n => n.kind === 'tag').length} 标签 · {localGraph.edges.length} 连接
          {renderEdges.length < localGraph.edges.length ? `（仅绘前 ${renderEdges.length} 条）` : ''}
          {selected ? ` · 局部图(${neighborSet?.size ?? 0} 邻居)` : themeFocus ? ` · 星系「${themeFocus}」` : ''}
        </span>
        <button className="hb-starmap-btn" onClick={() => setTopToolsOpen(o => !o)}
          title={topToolsOpen ? '收起时间切片与搜索，放大绘图区' : '展开时间切片与搜索'}>
          {topToolsOpen ? '🕓 收起' : '🕓 时间/搜索'}
        </button>
        <button className="hb-starmap-btn" onClick={() => setPanelOpen(o => !o)}>⚙ 面板</button>
        {(selected || themeFocus) && (
          <button className="hb-starmap-btn secondary" onClick={() => { setSelected(null); setThemeFocus(null) }}>
            退出局部图
          </button>
        )}
      </div>

      <div className="hb-starmap-body">
        {/* 控制面板（右侧，可折叠） */}
        {panelOpen && (
          <aside className="hb-starmap-panel">
            <div className="hb-starmap-panel-close" onClick={() => setPanelOpen(false)} title="收起面板">×</div>
            <div className="hb-starmap-panel-sec">
              <div className="hb-starmap-panel-h">星系导航</div>
              {themeHalos.length === 0 && <div className="hb-starmap-panel-hint">暂无主题星域</div>}
              {themeHalos.map(h => (
                <div
                  key={`nav-${h.theme}`}
                  className={`hb-starmap-theme-nav${themeFocus === h.theme ? ' active' : ''}`}
                  onClick={() => themeFocus === h.theme ? setThemeFocus(null) : focusTheme(h.theme)}
                >
                  <span className="hb-starmap-theme-nav-dot" style={{ background: h.color }} />
                  <span className="hb-starmap-theme-nav-name">{h.theme}</span>
                  <span className="hb-starmap-theme-nav-count">{h.count} 颗恒星</span>
                </div>
              ))}
            </div>

            {/* 跃迁点导航：与星域并列，点击聚焦该跃迁点及其牵起的恒星 */}
            <div className="hb-starmap-panel-sec">
              <div className="hb-starmap-panel-h">跃迁点导航</div>
              {tagList.length === 0 && <div className="hb-starmap-panel-hint">暂无标签跃迁点</div>}
              <div className="hb-starmap-tag-nav-list">
                {tagList.map(t => (
                  <div
                    key={`tagnav-${t.id}`}
                    className={`hb-starmap-theme-nav hb-starmap-tag-nav${selected === t.id ? ' active' : ''}`}
                    title={t.isBridge ? `🌀 跨星域虫洞：缝合 ${t.themesCovered} 个星域` : '单星域跃迁点'}
                    onClick={() => { focusNode(t.id); setShowDetail(true) }}
                  >
                    <span className="hb-starmap-theme-nav-dot"
                      style={{ background: t.isBridge ? '#8b7fd6' : '#8b93a7', borderRadius: 1, transform: 'rotate(45deg)' }} />
                    <span className="hb-starmap-theme-nav-name">{t.label}</span>
                    <span className="hb-starmap-theme-nav-count">{t.themesCovered}/{t.degree}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="hb-starmap-panel-sec">
              <div className="hb-starmap-panel-h">力导向（Forces）</div>
              <label className="hb-starmap-row col">
                <span>斥力/间距：{params.charge?.toFixed(2)}</span>
                <input type="range" min={0.3} max={3} step={0.1} value={params.charge ?? DEFAULT_FORCE.charge}
                  onChange={e => setParams(p => ({ ...p, charge: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>块间距：{params.blockGap ?? DEFAULT_FORCE.blockGap}</span>
                <input type="range" min={24} max={120} step={4} value={params.blockGap ?? DEFAULT_FORCE.blockGap}
                  onChange={e => setParams(p => ({ ...p, blockGap: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>连线长度：{params.linkDistance?.toFixed(1)}</span>
                <input type="range" min={0.3} max={2.5} step={0.1} value={params.linkDistance ?? DEFAULT_FORCE.linkDistance}
                  onChange={e => setParams(p => ({ ...p, linkDistance: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>星域聚拢：{params.clusterForce?.toFixed(3)}</span>
                <input type="range" min={0} max={1.2} step={0.01} value={params.clusterForce ?? DEFAULT_FORCE.clusterForce}
                  onChange={e => setParams(p => ({ ...p, clusterForce: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>星域间距：{params.domainPad?.toFixed(2)}</span>
                <input type="range" min={0} max={1.5} step={0.05} value={params.domainPad ?? DEFAULT_FORCE.domainPad}
                  onChange={e => setParams(p => ({ ...p, domainPad: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>跃迁点牵引：{params.tagForce?.toFixed(2)}</span>
                <input type="range" min={0} max={0.5} step={0.02} value={params.tagForce ?? DEFAULT_FORCE.tagForce}
                  onChange={e => setParams(p => ({ ...p, tagForce: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row col">
                <span>星域融合：{params.fuseForce?.toFixed(2)}</span>
                <input type="range" min={0} max={1} step={0.02} value={params.fuseForce ?? DEFAULT_FORCE.fuseForce}
                  onChange={e => setParams(p => ({ ...p, fuseForce: Number(e.target.value) }))} />
              </label>
              <label className="hb-starmap-row">
                <input type="checkbox" checked={physics} onChange={e => setPhysics(e.target.checked)} />
                物理动画
              </label>
              <div className="hb-starmap-panel-btns">
                <button className="hb-starmap-btn" onClick={() => {
                  frozen.current.clear()
                  forceLayout(graphRef.current, { width: graphRef.current.layoutWidth ?? VW, height: graphRef.current.layoutHeight ?? VH, params })
                  setTick(t => t + 1)
                  setAnimKey(k => k + 1)
                }}>重新布局</button>
                <button className="hb-starmap-btn ghost" onClick={resetParams}>恢复默认</button>
              </div>
            </div>

            <div className="hb-starmap-panel-sec">
              <div className="hb-starmap-panel-h">显示</div>
              <label className="hb-starmap-row">
                <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} />
                显示标签
              </label>
              <label className="hb-starmap-row">
                <input type="checkbox" checked={showArrows} onChange={e => setShowArrows(e.target.checked)} />
                边箭头
              </label>
              <label className="hb-starmap-row">
                跃迁点大小
                <input
                  type="range" min={0.7} max={1.5} step={0.1}
                  value={tagScale}
                  onChange={e => setTagScale(Number(e.target.value))}
                />
                <span className="hb-starmap-legend-note">{tagScale.toFixed(1)}×</span>
              </label>
              <div className="hb-starmap-legend">
                <span><i className="dot" style={{ background: 'hsl(0,62%,54%)' }} /> 恒星（有标签高亮块 · 按主题着色 · 白核=已连入标签网）</span>
                <span><i className="dot" style={{ background: 'hsl(0,62%,54%)', opacity: 0.32, border: '1px dashed rgba(180,186,200,0.7)' }} /> 暗星（无标签高亮块 · 块本身没标签所以没有连线，不是漏画 · 浮在星域外缘）</span>
                <span><i className="dot" style={{ background: '#7dd3fc' }} /> 小型跃迁点（连接数排在图内 45% 之后 · 青蓝菱、无环）</span>
                <span><i className="dot" style={{ background: '#a78bfa', boxShadow: '0 0 0 1px rgba(167,139,250,.7)' }} /> 中型跃迁点（连接数排 15%–45% · 紫菱 + 单环）</span>
                <span><i className="dot" style={{ background: '#fb923c', boxShadow: '0 0 0 2px rgba(251,146,60,.5)' }} /> 大型跃迁点（连接数排前 15% · 橙金菱 + 实线环 + 虚线外环）</span>
                <span><i className="dot" style={{ background: 'rgba(126,150,210,0.6)' }} /> 连线按所连跃迁点分级上色（小型冷蓝 · 中型紫 · 枢纽暖金 · 选中琥珀）</span>
                <span>
                  <i className="dot" style={{ background: 'radial-gradient(circle, rgba(224,90,79,0.4), rgba(224,90,79,0) 70%)' }} /> 星域光晕（单圆径向渐变：中心 20% → 边缘 0）
                </span>
                <span><i className="dot" style={{ background: 'rgba(255,255,255,0.35)', border: '1px dashed rgba(180,180,210,0.5)' }} /> 星域外缘边界（虚线 · 主题恒星分布范围）</span>
                <span><i className="dot" style={{ background: 'transparent', border: '1px solid rgba(200,205,225,0.75)' }} /> 星域内轨道（细圈 · 跃迁点所在轨道带）</span>
                <span className="hb-starmap-legend-note">名称按缩放分级：全览只显示枢纽，放大逐级放开；淡显 = 非选中态，悬停即清晰</span>
                <span className="hb-starmap-legend-note">跃迁点等级按「连接块数在图内排名」划分（前 15% / 15–45% / 其余），与是否跨星域无关——跨域只体现在连线走向</span>
                <span className="hb-starmap-legend-note">连线亮度随缩放：全览更淡（避免几百条线叠成光带盖住星域底色），放大后逐级变亮</span>
                <span className="hb-starmap-legend-note">恒星名称后跟内容字数；星系核名称显示该星域恒星数</span>
                <span className="hb-starmap-legend-note">点击跃迁点 = 进入局部查看（聚焦该标签牵起的全部恒星），无关星域自动压暗</span>
                <span className="hb-starmap-legend-note">星等：健康分越高，恒星越不透明（40分以下同为最低 30%，避免隐形丢失）；悬停看具体分数</span>
                <span className="hb-starmap-legend-note">时间切片：选择月份 = 查看「该月末及以前」累积的全部高亮块（历史地图式演变，非仅该月）</span>
              </div>
            </div>

            <div className="hb-starmap-panel-hint">
              滚轮缩放 · 拖空白平移 · 拖恒星固定 · 点击星系核或跃迁点进入局部查看 · 点击恒星看邻居
            </div>
          </aside>
        )}

        {/* 分帧布局进度：覆盖在画布上，避免几千节点时白屏无反馈 */}
        {layoutProgress < 1 && (
          <div className="hb-starmap-layout" aria-live="polite">
            <div className="hb-starmap-layout-bar"><i style={{ width: `${Math.round(layoutProgress * 100)}%` }} /></div>
            <div className="hb-starmap-layout-text">正在布局 {Math.round(layoutProgress * 100)}%</div>
          </div>
        )}
        {/* 空数据提示（等布局完成后才显示，否则会先闪一下「暂无」） */}
        {layoutProgress >= 1 && localGraph.nodes.length === 0 && (
          <div className="hb-starmap-empty">
            <div className="hb-starmap-empty-title">🌌 暂无高亮块数据</div>
            <div className="hb-starmap-empty-sub">
              星图需要从已扫描的高亮块构建（块节点=高亮块，标签节点=一级标签，连线=块含该标签）。
              <br />当前未检测到任何高亮块，请先执行扫描或在主面板确认高亮块数量。
            </div>
          </div>
        )}

        {/* 画布 */}
        <svg
          ref={svgRef}
          className="hb-starmap-svg"
          viewBox={`${view[0]} ${view[1]} ${view[2]} ${view[3]}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={onPointerDownBg}
          onPointerMove={onPointerMove}
          onWheel={onWheel}
          style={{ touchAction: 'none' }}
        >
          {/* 深空背景星点：静态微小亮点，仰望银河的质感 */}
          <g className="hb-starmap-bgstars">
            {bgStars.map((s, i) => (
              <circle key={`bg-${i}`} cx={s.x} cy={s.y} r={s.r} fill="#cdd6ff" opacity={s.o} />
            ))}
          </g>
          {/* 星域光晕：三层同心圈层，每档透明度恒定、由内向外递减（内 0.22 / 中 0.16 / 外 0.10），
              中心最浓、向外渐隐——更贴合「星系核发光」的自然观感。
              【防踩坑】最浓处仅 0.22（在最内圈、星系核正下方），仍属低透明度：
              节点实心核 opacity 0.88、白炽核、名称 text-shadow 都远强于它，且文字绘制在光晕之上，绝不会遮挡信息。
              最外再补一圈极淡「外逸尘埃」(0.06) 让星域边界自然消散。
              环用 stroke 画（半径取中线、线宽=环宽），保证同一档内透明度恒定而非渐变；
              仅给极轻 blur 柔化台阶边，三档差异仍清晰可辨。 */}
          <defs>
            {/* 每个星域一条径向渐变：单圆填充替代「三层描边环」。
                旧的阶梯透明度在亮底上会叠成脏黄块、环之间还有可见台阶；
                渐变本身柔和，也不再需要 blur（少一层 GPU 光栅化）。 */}
            {themeHalos.map((h, i) => (
              <radialGradient key={`hg-${h.theme}`} id={`hb-halo-${i}`}>
                <stop offset="0%" stopColor={h.color} stopOpacity={0.20} />
                <stop offset="55%" stopColor={h.color} stopOpacity={0.08} />
                <stop offset="100%" stopColor={h.color} stopOpacity={0} />
              </radialGradient>
            ))}
          </defs>
          <g className="hb-starmap-halos">
            {themeHalos.map((h, i) => {
              // k：聚焦该星域时提亮；局部查看时无关星域压到几乎不可见
              const k = h.theme === hlTheme ? 1 : (themeHidden(h.theme) ? 0.18 : 1)
              return (
                <circle
                  key={`halo-${h.theme}`}
                  cx={h.cx}
                  cy={h.cy}
                  r={h.r * 0.95}
                  fill={`url(#hb-halo-${i})`}
                  opacity={k}
                />
              )
            })}
          </g>
          {/* 星域内轨道（实线细圈）：标记跃迁点所在轨道带（= 标签锚定半径 0.62r），
              与外缘虚线边界区分开层次——内实线=轨道，外虚线=星域外缘尘埃带。 */}
          <g className="hb-starmap-orbits">
            {themeHalos.map((h) => {
              const active = hlTheme === h.theme
              const hidden = themeHidden(h.theme)
              return (
                <circle
                  key={`orbit-${h.theme}`}
                  cx={h.cx}
                  cy={h.cy}
                  r={Math.max(12, h.r * 0.62)}
                  fill="none"
                  stroke={h.color}
                  strokeWidth={active ? 1.2 : (hidden ? 0.5 : 1.0)}
                  strokeOpacity={hidden ? 0.03 : (active ? 0.32 : 0.24)}
                />
              )
            })}
          </g>
          {/* 星域边界（星云边缘尘埃带）：半透明描边圆，让「星域」边界可辨；聚焦主题时清晰可见。 */}
          <g className="hb-starmap-domains">
            {themeHalos.map((h) => {
              const hidden = themeHidden(h.theme)
              return (
                <circle
                  key={`domain-${h.theme}`}
                  cx={h.cx}
                  cy={h.cy}
                  r={h.r + 6}
                  fill="none"
                  stroke={h.color}
                  strokeWidth={h.theme === hlTheme ? 1.6 : (hidden ? 0.7 : 1.1)}
                  strokeDasharray="4 8"
                  strokeOpacity={hidden ? 0.05 : (h.theme === hlTheme ? 0.42 : 0.22)}
                />
              )
            })}
          </g>
          <g className="hb-starmap-edges">
            {renderEdges.map((e, i) => {
              // 用 Map 查端点：原来每条边两次 find 是 O(E·V)，每次 hover/平移都重跑
              const s = nodeById.get(e.source)
              const t = nodeById.get(e.target)
              if (!s || !t) return null
              const active = selected && (e.source === selected || e.target === selected)
              const dim = edgeDimmed(e)
              // 线色跟「所连跃迁点的等级」走：枢纽暖金 / 中级紫 / 小型冷蓝（见 EDGE_BAND）。
              // 旧版按同域/跨域上色，而跨域标签占九成 → 满屏紫线、主次不分（用户反馈的"紫色星"）。
              const tagNode = t.kind === 'tag' ? t : (s.kind === 'tag' ? s : null)
              const band = EDGE_BAND[tagNode ? tagTierOf(tagNode) : 0]
              const bandColor = active ? '#fbbf24' : band.color
              // 线宽是屏幕像素（见 EDGE_BAND 注释），选中时在同档基础上加粗 1px
              const bandWidth = active ? band.width + 1 : band.width
              // 全览时整体再乘 edgeFade（约 0.45），放大后回到 1；选中态不受影响，永远最亮
              const bandOpacity = dim ? 0.04 : (active ? 0.95 : band.opacity * edgeFade)
              return (
                <line
                  key={i}
                  x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                  stroke={bandColor}
                  strokeWidth={bandWidth}
                  strokeOpacity={bandOpacity}
                  strokeLinecap="round"
                  // 关键：线宽不随 viewBox 缩放，否则布局域三四千宽时线宽被乘 0.27，细到看不见
                  vectorEffect="non-scaling-stroke"
                  markerEnd={showArrows ? 'url(#hb-arrow)' : undefined}
                  className="hb-starmap-band"
                />
              )
            })}
          </g>
          <defs>
            <marker id="hb-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto" markerUnits="strokeWidth">
              <path d="M0,0 L7,3 L0,6 Z" fill="rgba(200,200,210,0.7)" />
            </marker>
          </defs>
          {/* 星系核（主题中心）：发光核心+名称，一眼定位每个星域。点击聚焦该星系。 */}
          <g className="hb-starmap-cores">
            {themeHalos.map((h) => {
              // 星系核半径：保证任何主题都明显大于「最大高亮块恒星（base 12.5 + 光晕 1.8×）」，
              // 拉开层级——下限 16（恒星最大仅 12.5），随星域规模 sqrt 增长、封顶 42 防过度。
              const coreR = coreRadiusOf(h.count)
              const active = hlTheme === h.theme
              const hidden = themeHidden(h.theme)
              // 聚焦/悬停的主题强制显名；其余在互相压字时让位（见 hiddenThemeLabels）
              const focused = active || themeFocus === h.theme
              // 星域名默认常驻（不再按缩放级别隐藏）；拥挤由 hiddenThemeLabels 的碰撞避让处理
              const showName = focused || !hiddenThemeLabels.has(h.theme)
              return (
                <g
                  key={`core-${h.theme}`}
                  transform={`translate(${h.cx},${h.cy})`}
                  style={{ cursor: 'pointer', opacity: hidden ? 0.14 : 1 }}
                  onClick={(e) => { e.stopPropagation(); focusTheme(h.theme) }}
                >
                  {/* 星域光晕（柔和大范围） */}
                  <circle r={coreR * 2.8} fill={h.color} opacity={active ? 0.28 : 0.12} style={{ filter: 'blur(9px)' }} />
                  {/* 发光核心 */}
                  <circle
                    r={coreR}
                    fill={h.color}
                    opacity={active ? 1 : 0.88}
                    stroke={active ? '#fff' : 'rgba(255,255,255,0.45)'}
                    strokeWidth={active ? 2 : 1.1}
                  />
                  {/* 星系核名称 + 该星域恒星数（全览显名；聚焦时放大也显名） */}
                  {showName && (
                    <text
                      className="hb-starmap-core-label"
                      y={coreR + 4 + coreFs * 1.3}
                      textAnchor="middle"
                      fontSize={coreFs}
                    >
                      {h.theme} · {h.count}颗
                    </text>
                  )}
                </g>
              )
            })}
          </g>
          <g className="hb-starmap-nodes">
            {localGraph.nodes.map(node => {
              const dim = isDimmed(node.id)
              const isTag = node.kind === 'tag'
              const tier = isTag ? tagTierOf(node) : 0
              const tagStyle = TAG_TIER_STYLE[tier]
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x},${node.y})`}
                  opacity={dim ? 0.12 : 1}
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => onPointerDownNode(e, node)}
                  onClick={(e) => {
                    e.stopPropagation()
                    // 长按弹出菜单后，浏览器会补发一次 click；这里吞掉它，
                    // 否则菜单刚出现就被下面的 setCtxMenu(null) 关掉（移动端长按失效的根因）。
                    if (suppressClickRef.current) { suppressClickRef.current = false; return }
                    // 跃迁点（标签）：像星系核一样进入局部查看——选中 + 视图聚焦到该标签牵起的恒星群
                    if (node.kind === 'tag') focusNode(node.id)
                    else { setSelected(node.id); setThemeFocus(null) }
                    setShowDetail(true)
                    setCtxMenu(null)
                    setHover(null)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    if (node.kind === 'block') {
                      const b = blocks.find((x) => x.id === node.id)
                      if (b) plugin.openFileAtLine(b.filePath || b.file, b.lineNumber, node.id)
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    openContextMenu(e, node)
                  }}
                  onPointerEnter={(e) => {
                    const r = (e.currentTarget as SVGGraphicsElement).getBoundingClientRect()
                    setHover({ node, x: r.left + r.width / 2, y: r.top })
                  }}
                  onPointerLeave={() => setHover(null)}
                >
                  {isTag ? (
                    <>
                      {/* 分级外圈：中=单环；大=双环（内实线 + 外虚线圈）—— 层级一眼可辨 */}
                      {tier > 0 && (
                        <circle
                          r={radiusOf(node) * 2.0}
                          fill="none"
                          stroke={tagStyle.stroke}
                          strokeWidth={tagStyle.ring1}
                          opacity={selected === node.id || hover?.node.id === node.id ? 0.95 : (tier === 2 ? 0.8 : 0.5)}
                        />
                      )}
                      {tier === 2 && (
                        <circle
                          r={radiusOf(node) * 3.0}
                          fill="none"
                          stroke={tagStyle.stroke}
                          strokeWidth={tagStyle.ring2}
                          strokeDasharray="3 5"
                          opacity={selected === node.id || hover?.node.id === node.id ? 0.75 : 0.38}
                        />
                      )}
                      {/* 跃迁点：菱形；小=青蓝 / 中=紫 / 大=橙金 */}
                      <polygon
                        points={(() => {
                          const r = radiusOf(node)
                          return `0,-${r} ${r},0 0,${r} -${r},0`
                        })()}
                        fill={node.isCommon ? '#5b6172' : tagStyle.color}
                        stroke={selected === node.id || hover?.node.id === node.id ? '#fff' : tagStyle.stroke}
                        strokeWidth={tier === 2 ? 2 : (selected === node.id ? 1.8 : 1)}
                        opacity={hover?.node.id === node.id || selected === node.id ? 1 : 0.9}
                      />
                      {shouldShowLabel(node) && !hiddenLabelIds.has(node.id) && (
                        <NodeLabel
                          y={labelYOf(node)}
                          text={labelTextOf(node)}
                          cls="hb-starmap-tag-label"
                          fontSize={tagFs}
                          opacity={hover?.node.id === node.id || selected === node.id ? 1 : 0.85}
                        />
                      )}
                    </>
                  ) : (
                    <>
                      {/* 恒星：亮度=重要性（degree 越高越亮越热），带柔和光晕 */}
                      <circle
                        r={radiusOf(node) * 1.8}
                        fill={node.color}
                        /* 光晕：随星等(健康分)增强；暗星（无标签）再大幅压低，视觉上"未被标签点亮" */
                        opacity={(() => {
                          const mag = node.magnitude ?? 1
                          const base = (node.noTag ? 0.04 : 0.08) + Math.min(0.18, node.degree * 0.018)
                          return base * (node.noTag ? 0.5 : 1) * (0.45 + mag * 0.55)
                        })()}
                        style={{ filter: 'blur(3px)' }}
                      />
                      {/* 白炽核：中心亮度随重要性提升（核心星接近炽白） */}
                      <circle
                        r={radiusOf(node)}
                        fill={node.color}
                        /* 星等 = 透明度：健康分越高越不透明（用户明确要求调透明度而非亮度）。
                           暗星（无标签）在此基础上再打 0.55 折 —— 两个语义独立、可叠加。 */
                        fillOpacity={(() => {
                          const mag = node.magnitude ?? 1
                          return node.noTag ? mag * 0.55 : mag
                        })()}
                        stroke={selected === node.id ? '#fff' : (frozen.current.has(node.id) ? '#fbbf24' : (node.noTag ? 'rgba(180,186,200,0.5)' : 'rgba(255,255,255,0.4)'))}
                        strokeWidth={selected === node.id ? 2.2 : (node.noTag ? 0.9 : 1.1)}
                        strokeDasharray={node.noTag ? '2 2' : undefined}
                      />
                      {/* 白炽核心：仅【有标签】的恒星才有——暗星无核，一眼区分「已连入标签网」与「孤立」 */}
                      {!node.noTag && (
                        <circle
                          r={Math.max(1.4, radiusOf(node) * 0.45)}
                          fill="#fff"
                          opacity={0.35 + Math.min(0.5, node.degree * 0.04)}
                        />
                      )}
                      {shouldShowLabel(node) && !hiddenLabelIds.has(node.id) && (
                        <NodeLabel
                          y={labelYOf(node)}
                          text={labelTextOf(node)}
                          cls="hb-starmap-label"
                          fontSize={blockFs}
                          opacity={hover?.node.id === node.id || selected === node.id ? 1 : 0.85}
                        />
                      )}
                    </>
                  )}
                </g>
              )
            })}
          </g>
        </svg>

        {/* 缩放控制（右下角悬浮）：移动端没有滚轮，桌面也免去双手离开图区；⛶ 一键适配整图 */}
        <div className="hb-starmap-zoomctl">
          <button onClick={() => zoomAt(0.8)} title="放大" aria-label="放大">＋</button>
          <button onClick={() => zoomAt(1.25)} title="缩小" aria-label="缩小">－</button>
          <button onClick={fitView} title="适配整图" aria-label="适配整图">⛶</button>
          <button
            onClick={() => {
              // 一键回到初始：解除手动固定 + 取消选中/聚焦 + 收起面板 + 适配整图
              frozen.current.clear()
              setSelected(null)
              setThemeFocus(null)
              setShowDetail(false)
              setCtxMenu(null)
              fitView()
            }}
            title="重置视图（取消固定 / 选中 / 聚焦）"
            aria-label="重置视图"
          >↺</button>
        </div>

        {hover && (
          <div className="hb-starmap-tip" style={{ left: Math.min(hover.x + 12, window.innerWidth - 190), top: hover.y + 12 }}>
            <div className="hb-starmap-tip-title">
              <span className="dot theme" style={{ background: hover.node.color }} /> {hover.node.label}
            </div>
            {hover.node.kind === 'block' ? (
              <>
                <div className="hb-starmap-tip-row">所属星域：{hover.node.theme}</div>
                <div className="hb-starmap-tip-row">内容 {hover.node.charCount ?? 0} 字</div>
                {hover.node.noTag ? (
                  <div className="hb-starmap-tip-row" style={{ color: '#8b93a7' }}>暗星 · 无标签（未被任何跃迁点点亮，浮在星域外缘）</div>
                ) : (
                  <div className="hb-starmap-tip-row">连接 {hover.node.degree} 个跃迁点（虫洞）</div>
                )}
                {hover.node.isUnclassified && (
                  <div className="hb-starmap-tip-row" style={{ color: '#8b93a7' }}>无主题 · 归入「未分类」降级星域</div>
                )}
                {(() => {
                  const hs = hover.node.healthScore
                  if (hs == null) return null
                  const lv = hs >= 80 ? '优秀' : hs >= 60 ? '良好' : hs >= 40 ? '关注' : '危险'
                  return (
                    <div className="hb-starmap-tip-row">
                      星等 {hs} 分（{lv}）· 透明度 {Math.round((hover.node.magnitude ?? 1) * 100)}%
                    </div>
                  )
                })()}
                <div className="hb-starmap-tip-hint">点击看经同跃迁点连接的块</div>
              </>
            ) : (
              <>
                <div className="hb-starmap-tip-row">跃迁点（标签 · 虫洞通道）</div>
                <div className="hb-starmap-tip-row">名称 {hover.node.label} · {hover.node.themesCovered ?? 1}/{hover.node.degree}</div>
                <div className="hb-starmap-tip-row">桥接 {hover.node.themesCovered ?? 1} 个星域 · 牵起 {hover.node.degree} 颗恒星（高亮块）</div>
                {hover.node.themesCovered && hover.node.themesCovered >= 2
                  ? <div className="hb-starmap-tip-row" style={{ color: '#a99ff0' }}>🌀 跨星域虫洞（缝合 {hover.node.themesCovered} 个主题星域）</div>
                  : null}
                {hover.node.isCommon
                  ? <div className="hb-starmap-tip-row" style={{ color: '#8b93a7' }}>通用跃迁点（仅做连接，不主导布局）</div>
                  : null}
                <div className="hb-starmap-tip-hint">点击看所有经此虫洞连接的块</div>
              </>
            )}
          </div>
        )}

        {showDetail && (selectedNode || themeFocus) && relatedData && (
          <aside className="hb-starmap-detail">
            <div className="hb-starmap-side-head">
              <span className="dot theme" style={{ background: relatedData.node.color }} />
              <span className="hb-starmap-side-title">{relatedData.node.label}</span>
              {isMobile && relatedData.kind === 'block' && relatedData.node.theme && (
                <button
                  className="hb-starmap-side-focus"
                  onClick={() => {
                    // 聚焦星系时清掉选中：两者同时为真会导致「图按主题过滤、面板还描述旧块」
                    setThemeFocus(relatedData.node.theme || null)
                    setSelected(null)
                  }}
                  aria-label="聚焦所属星系"
                  title={`聚焦星系：${relatedData.node.theme}`}
                >🌌</button>
              )}
              {/* 打开原文：此前只有桌面双击/右键能跳原文，移动端无路径；详情面板内补一条通用入口 */}
              {relatedData.kind === 'block' && (
                <button
                  className="hb-starmap-side-focus"
                  onClick={() => {
                    const b = blocks.find(x => x.id === relatedData.node.id)
                    if (b) { plugin.openFileAtLine(b.filePath || (b as any).file, b.lineNumber, relatedData.node.id); onClose?.() }
                  }}
                  aria-label="打开高亮块原文"
                  title="打开高亮块原文"
                >🔭</button>
              )}
              <button
                className="hb-starmap-side-close"
                onClick={() => { setShowDetail(false) }}
                title="收起面板（保留当前聚焦；要退出局部图请点上方「退出局部图」）"
                aria-label="收起详情"
              >×</button>
              <span className="hb-starmap-side-sub">
                {relatedData.kind === 'theme'
                  ? `星系（主题星域）· ${relatedData.connectedBlocks.length} 颗恒星`
                  : relatedData.kind === 'block'
                    ? `所属星域：${selectedNode?.theme} · ${relatedData.connectedTags?.length ?? 0} 个跃迁点 · 经虫洞连接 ${relatedData.connectedBlocks.length} 颗恒星`
                    : `跃迁点（虫洞）· 连接 ${relatedData.connectedBlocks.length} 颗恒星`}
              </span>
            </div>
            <div className="hb-starmap-side-list">
              {relatedData.kind === 'block' && relatedData.connectedTags && relatedData.connectedTags.length > 0 && (
                <div className="hb-starmap-side-group">
                  <div className="hb-starmap-side-group-title">该恒星的跃迁点（虫洞）</div>
                  {relatedData.connectedTags.map(tag => (
                    <div key={tag.id} className="hb-starmap-side-tag" onClick={() => { setSelected(tag.id); setThemeFocus(null) }}>
                      <span className="dot" style={{ background: tag.themesCovered && tag.themesCovered >= 2 ? '#8b7fd6' : (tag.isCommon ? '#5b6172' : tag.color) }} />
                      <span className="hb-starmap-side-tag-name">{tag.label}</span>
                      <span className="hb-starmap-side-tag-meta">
                        {tag.themesCovered && tag.themesCovered >= 2
                          ? `🌀跨星域 ${tag.themesCovered}/${tag.degree}`
                          : `${tag.themesCovered ?? 1}/${tag.degree}颗`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="hb-starmap-side-group">
                <div className="hb-starmap-side-group-title">
                  {relatedData.kind === 'theme'
                    ? `该星系的恒星（${relatedData.connectedBlocks.length}）`
                    : relatedData.kind === 'block'
                      ? '经虫洞连接的其它恒星'
                      : '经此虫洞连接的恒星'}
                </div>
                {relatedData.connectedBlocks.length === 0 && <div className="hb-starmap-side-empty">无关联高亮块</div>}
                {relatedData.connectedBlocks.map(b => (
                  <div key={b.id} className="hb-starmap-side-item"
                    onClick={() => {
                      // 统一按 filePath + 行号打开（旧实现把 fileName 当路径传，且丢掉行号 → 大概率打不开）
                      plugin.openFileAtLine(b.filePath || (b as any).file, b.lineNumber, b.id)
                      onClose?.()
                    }}>
                    <div className="hb-starmap-side-item-head">
                      {/* 高亮块本身没有 color 字段（颜色由主题决定），取主题色 */}
                      <span className="hb-starmap-side-item-dot" style={{ background: getThemeColor(b.theme, (plugin as any)?.settings?.themes) || '#8b93a7' }} />
                      <span className="hb-starmap-side-item-title">{(b.title || b.content || '').slice(0, 44) || '(无题)'}</span>
                    </div>
                    <div className="hb-starmap-side-item-meta">📄 {b.fileName?.split('/').pop() || b.fileName}</div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        )}

        {ctxMenu && (
          <div
            ref={ctxRef}
            className="hb-starmap-ctxmenu"
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {ctxMenu.node.kind === 'block' && (
              <button
                className="hb-starmap-ctx-item"
                onClick={() => {
                  const b = blocks.find((x) => x.id === ctxMenu.node.id)
                  if (b) plugin.openFileAtLine(b.filePath || b.file, b.lineNumber, ctxMenu.node.id)
                  setCtxMenu(null)
                }}
              >🔭 打开高亮块原文</button>
            )}
            <button
              className="hb-starmap-ctx-item"
              onClick={() => { setSelected(ctxMenu.node.id); setThemeFocus(null); setShowDetail(true); setCtxMenu(null) }}
            >📍 聚焦此星及其邻居</button>
            {ctxMenu.node.kind === 'block' && ctxMenu.node.theme && (
              <button
                className="hb-starmap-ctx-item"
                onClick={() => { setThemeFocus(ctxMenu.node.theme || null); setSelected(null); setCtxMenu(null) }}
              >🌌 聚焦所属星系（{ctxMenu.node.theme}）</button>
            )}
            <button
              className="hb-starmap-ctx-item"
              onClick={() => { setSelected(null); setThemeFocus(null); setShowDetail(false); setCtxMenu(null) }}
            >✖ 清除选择</button>
          </div>
        )}
      </div>
    </div>
  )
}
