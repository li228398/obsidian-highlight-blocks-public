import { useEffect, useMemo, useState, useRef } from 'react'
import { HighlightBlock } from '../../types'
import { computeGrowthSeries, GrowthScope, GrowthGranularity, GrowthMonth } from '../../utils/growth'

interface Props {
  blocks: HighlightBlock[]
  scope: GrowthScope
  isMobile?: boolean
}

const ACCENT = 'var(--interactive-accent)'
const CARRY = 'var(--interactive-accent)'
const ADDED = 'color-mix(in srgb, var(--interactive-accent) 26%, transparent)'
const WORDS = 'var(--hb-chart-amber)'

const fmt = (v: number): string => {
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`
  return String(v)
}

export function GrowthChart({ blocks, scope, isMobile = false }: Props) {
  // 局部年份视图：数据跨多年度时可在图内切换年份
  const [viewScope, setViewScope] = useState<GrowthScope>(scope)
  useEffect(() => { setViewScope(scope) }, [scope])
  // 粒度切换：按月 / 按旬（每旬正常10天：1-10/11-20/21-30，31天月含第4旬=31；每月最后一旬吸收剩余天数）
  const [granularity, setGranularity] = useState<GrowthGranularity>('month')

  // 旬模式内部用日粒度数据；导航按旬分段
  const isXunMode = granularity === 'xun'
  const dataGranularity = isXunMode ? 'day' : granularity
  const computeScope = isXunMode ? 'all' : viewScope

  const availableYears = useMemo(() => {
    if (blocks.length === 0) return []
    let minTime = Infinity
    for (const b of blocks) if (b.createdAt < minTime) minTime = b.createdAt
    const minYear = new Date(minTime).getFullYear()
    const cur = new Date().getFullYear()
    const years: number[] = []
    for (let y = minYear; y <= cur; y++) years.push(y)
    return years
  }, [blocks])
  const multiYear = availableYears.length > 1

  // 响应式宽度：测量容器真实像素宽度，避免固定 600 视图被等比缩到极小（移动端字号/柱体难辨认、点击命中困难）
  const chartWrapRef = useRef<HTMLDivElement>(null)
  const [containerW, setContainerW] = useState<number | null>(null)
  useEffect(() => {
    const el = chartWrapRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      // 2026-10-14 修复「统计视图闪烁」：图表宽度变 → SVG 内容高度变 → 外层滚动条
      // 出现/消失 → 容器宽度再变 → 再次 setState …… 滚动条有无之间振荡时会循环重渲。
      // 1px 以内的变化直接忽略，打断这个自激反馈环。
      setContainerW(prev => (w > 0 && Math.abs(w - (prev ?? -1)) >= 1 ? w : prev))
    }
    update()
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update)
      ro.observe(el)
    }
    return () => { ro?.disconnect() }
  }, [])

  // 全量日序列（旬模式）或全量月/旬序列
  const fullSeries = useMemo(() => computeGrowthSeries(blocks, computeScope, dataGranularity), [blocks, computeScope, dataGranularity])

  // 旬模式：从日序列中提取旬分段 [ { label, startIdx, endIdx } ]
  const xunSegments = useMemo(() => {
    if (!isXunMode || fullSeries.length === 0) return []
    const segs: { year: number; monthIndex: number; xun: number; startIdx: number; endIdx: number; label: string }[] = []
    const xunNames = ['', '上旬', '中旬', '下旬']
    let cur: typeof segs[0] | null = null
    for (let i = 0; i < fullSeries.length; i++) {
      const s = fullSeries[i]
      const xu = s.xun || 1
      if (!cur || cur.year !== s.year || cur.monthIndex !== s.monthIndex || cur.xun !== xu) {
        if (cur) { cur.endIdx = i - 1; segs.push(cur) }
        cur = { year: s.year, monthIndex: s.monthIndex, xun: xu, startIdx: i, endIdx: i, label: `${s.year}年${s.monthIndex + 1}月${xunNames[Math.min(xu, 3)]}` }
      } else {
        cur.endIdx = i
      }
    }
    if (cur) segs.push(cur)
    return segs
  }, [isXunMode, fullSeries])

  // 今天所在旬分段索引
  const todaySegIdx = useMemo(() => {
    if (!isXunMode || xunSegments.length === 0) return 0
    const now = new Date()
    const day = now.getDate()
    const dm = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const currentXun = day <= 10 ? 1 : day <= 20 ? 2 : dm === 31 && day === 31 ? 4 : 3
    const idx = xunSegments.findIndex(sg =>
      sg.year === now.getFullYear() && sg.monthIndex === now.getMonth() && sg.xun === currentXun
    )
    return idx >= 0 ? idx : xunSegments.length - 1
  }, [isXunMode, xunSegments])

  // 旬分段游标：-1=自动今天，≥0=手动指定
  const [xunSegCursor, setXunSegCursor] = useState<number>(-1)
  const activeSegIdx = xunSegCursor >= 0 ? xunSegCursor : todaySegIdx
  const activeSeg = isXunMode && xunSegments.length > 0 ? xunSegments[activeSegIdx] : null

  // 最终显示序列：旬模式=当前旬内的日数据；月/旬模式=全量
  const series = useMemo(() => {
    if (!isXunMode || !activeSeg) return fullSeries
    return fullSeries.slice(activeSeg.startIdx, activeSeg.endIdx + 1)
  }, [fullSeries, isXunMode, activeSeg])

  // 今天在显示序列中的索引（用于高亮）
  const todayDisplayIdx = useMemo(() => {
    if (!isXunMode || series.length === 0) return -1
    const now = new Date()
    const idx = series.findIndex(s =>
      s.year === now.getFullYear() && s.monthIndex === now.getMonth() && s.day === now.getDate()
    )
    return idx >= 0 ? idx : series.length - 1
  }, [isXunMode, series])

  // 旬导航
  const moveXunSeg = (delta: number) => {
    setXunSegCursor(prev => {
      const current = prev >= 0 ? prev : todaySegIdx
      return Math.max(0, Math.min(current + delta, xunSegments.length - 1))
    })
  }

  // 高亮标签
  const highlightLabel = activeSeg ? activeSeg.label : ''

  const [hovered, setHovered] = useState<number | null>(null)

  // 选中柱（移动端点击 / 桌面点击）：在顶部「当年概览」区展示时段明细；未选中则不显示
  const [selected, setSelected] = useState<number | null>(null)
  // 序列变化（切粒度 / 年份 / 旬）时清空选中，避免索引指向错误数据
  useEffect(() => { setSelected(null) }, [series])

  // 默认折叠的汇总卡：当年概览 + 当旬/本月概览（不再依赖点击下钻）
  const [yearOpen, setYearOpen] = useState(false)
  const [periodOpen, setPeriodOpen] = useState(false)
  const curYear = new Date().getFullYear()
  const curMonth = new Date().getMonth()
  const targetYear = viewScope === 'all' ? curYear : viewScope

  const summarize = (slice: GrowthMonth[]) => ({
    added: slice.reduce((a, s) => a + s.added, 0),
    words: slice.reduce((a, s) => a + s.words, 0),
    endTotal: slice.length ? slice[slice.length - 1].total : 0,
    count: slice.length
  })

  // 当年概览：按 12 个月逐月列出（独立于当前粒度，单独按月粒度计算，展开后为每月明细而非总量）
  const yearMonths = useMemo(() => computeGrowthSeries(blocks, targetYear, 'month'), [blocks, targetYear])
  const yearRows = useMemo(
    () => yearMonths.map(s => ({ label: `${s.monthIndex + 1}月`, added: s.added, total: s.total, words: s.words })),
    [yearMonths]
  )
  const yearTotal = useMemo(() => summarize(yearMonths), [yearMonths])

  // 当旬/本月概览：按日列出（旬模式=当前旬每日，与图表显示一致；月模式=当前月每日）
  // 2026-10-14 修复「下钻失效」：用户点某个月份的柱子，汇总卡却永远显示"本月概览"
  // （periodDays 硬编码读当前月，selected 只被用来画选中明细条）。现在让汇总卡
  // 消费 selected：选中哪根柱就看哪个月；未选中才回退"本月"。
  // selected 已在序列变化时自动清空（上面 useEffect on [series]），切粒度/年份即复位。
  const drill = selected !== null ? series[selected] : null
  const periodDays = useMemo(() => {
    if (isXunMode && series.length > 0) return series
    const y = drill ? drill.year : curYear
    const m = drill ? drill.monthIndex : curMonth
    const days = computeGrowthSeries(blocks, y, 'day')
    return days.filter(s => s.year === y && s.monthIndex === m)
  }, [isXunMode, series, blocks, drill, curYear, curMonth])
  const periodRows = useMemo(
    () => periodDays.map(s => ({ label: `${s.monthIndex + 1}/${s.day}`, added: s.added, total: s.total, words: s.words })),
    [periodDays]
  )
  const periodTotal = useMemo(() => summarize(periodDays), [periodDays])

  const periodLabel = isXunMode && xunSegments.length > 0
    ? `当旬概览 · ${xunSegments[Math.min(todaySegIdx, xunSegments.length - 1)].label}`
    : drill
    ? `${drill.year}年${drill.monthIndex + 1}月概览（点图表其它月份可切换，再点一次取消）`
    : `本月概览 · ${curYear}年${curMonth + 1}月（点图表任意月份可下钻）`

  const n = useMemo(() => series.length, [series])

  const W = containerW ?? (isMobile ? 360 : 600)
  const H = isMobile ? 260 : 340
  const padL = isMobile ? 6 : 38
  const padR = isMobile ? 6 : 42
  const padT = 48
  const padB = isMobile ? 30 : 40
  const chartW = W - padL - padR
  const chartH = H - padT - padB
  const baseY = padT + chartH

  const maxTotal = Math.max(...series.map(s => s.total), 1)
  const maxWords = Math.max(...series.map(s => s.words), 1)

  const slotW = n > 0 ? chartW / n : chartW
  const barW = slotW * (isMobile ? 0.72 : 0.56)

  const yTotal = (v: number) => baseY - (v / maxTotal) * chartH
  const yWords = (v: number) => baseY - (v / maxWords) * chartH

  const cx = (i: number) => padL + (i + 0.5) * slotW

  // 折线点
  const linePoints = series
    .map((s, i) => `${cx(i).toFixed(1)},${yWords(s.words).toFixed(1)}`)
    .join(' ')
  const areaPoints =
    n > 0
      ? `${padL},${baseY} ${linePoints} ${padL + chartW},${baseY}`
      : ''

  // 峰值 / 最新月份（用于折线标注）
  let peakIdx = 0
  series.forEach((s, i) => {
    if (s.words > series[peakIdx].words) peakIdx = i
  })
  const lastIdx = n - 1

  // 趋势分析：后半段（近期）相对前半段（早期）的字数与新增块变化
  const trend = useMemo(() => {
    if (series.length < 3) return null
    const half = Math.floor(series.length / 2)
    const firstHalf = series.slice(0, half)
    const secondHalf = series.slice(half)
    const avg = (arr: typeof series, key: 'words' | 'added') =>
      arr.reduce((s, m) => s + m[key], 0) / arr.length
    const wFirst = avg(firstHalf, 'words')
    const wSecond = avg(secondHalf, 'words')
    const aFirst = avg(firstHalf, 'added')
    const aSecond = avg(secondHalf, 'added')
    const wordsPct = wFirst > 0 ? ((wSecond - wFirst) / wFirst) * 100 : 0
    const addedChange = aSecond - aFirst
    return {
      wordsPct,
      wordsGrowing: wSecond >= wFirst,
      addedChange,
      addedGrowing: addedChange >= 0
    }
  }, [series])

  if (n === 0) {
    return (
      <div style={{ marginBottom: '28px' }}>
        <ChartHeader scope={viewScope} />
        <div style={{
          height: isMobile ? '200px' : '260px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--text-faint)', fontSize: '13px',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '12px', background: 'var(--background-primary)'
        }}>
          暂无高亮块数据
        </div>
      </div>
    )
  }

  const hoveredData = hovered !== null ? series[hovered] : null
  const selectedData = selected !== null ? series[selected] : null
  // 粒度相关文案：月 -> 当月；旬 -> 当天
  const periodWord = isXunMode ? '当天' : '当月'

  return (
    <div style={{ marginBottom: '28px' }}>
      <ChartHeader scope={viewScope} granularity={granularity} />

      {/* 粒度切换：月 / 旬 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
        <span style={{ fontSize: '11px', color: 'var(--text-faint)', marginRight: '2px' }}>粒度：</span>
        <YearButton active={granularity === 'month'} onClick={() => setGranularity('month')} label="月" />
        <YearButton active={granularity === 'xun'} onClick={() => setGranularity('xun')} label="旬" />
      </div>

      {/* 旬导航：按旬分段，显示该旬内每日柱子 */}      {isXunMode && xunSegments.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '4px' : '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => moveXunSeg(-1)}
            disabled={activeSegIdx <= 0}
            style={{ width:'24px',height:'24px',padding:'0',border:'1px solid var(--background-modifier-border)',background:'var(--background-primary)',color:activeSegIdx<=0?'var(--text-faint)':'var(--text-muted)',borderRadius:'999px',cursor:activeSegIdx<=0?'default':'pointer',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'10px' }}
          >◀</button>
          <span style={{ padding:'3px 12px',border:'1px solid var(--background-modifier-border)',borderRadius:'999px',fontSize:'11px',color:'var(--text-normal)',background:'var(--background-primary)',fontVariantNumeric:'tabular-nums',minWidth:'130px',textAlign:'center' }}>
            {highlightLabel}
          </span>
          <button type="button" onClick={() => moveXunSeg(1)}
            disabled={activeSegIdx >= xunSegments.length - 1}
            style={{ width:'24px',height:'24px',padding:'0',border:'1px solid var(--background-modifier-border)',background:'var(--background-primary)',color:activeSegIdx>=xunSegments.length-1?'var(--text-faint)':'var(--text-muted)',borderRadius:'999px',cursor:activeSegIdx>=xunSegments.length-1?'default':'pointer',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'10px' }}
          >▶</button>
          <button type="button" onClick={() => setXunSegCursor(-1)}
            style={{ padding:'3px 10px',border:'1px solid var(--background-modifier-border)',borderRadius:'999px',fontSize:'11px',background:xunSegCursor<0?'var(--interactive-accent)':'var(--background-primary)',color:xunSegCursor<0?'white':'var(--text-muted)',cursor:'pointer',marginLeft:'4px' }}
          >今天</button>
        </div>
      )}

      {/* 年度切换：数据跨多年度（>12 个月）时显示（旬模式下隐藏，由旬导航取代） */}
      {multiYear && granularity !== 'xun' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-faint)', marginRight: '2px' }}>年份：</span>
          <YearButton active={viewScope === 'all'} onClick={() => setViewScope('all')} label="全历史" />
          {availableYears.map((y) => (
            <YearButton key={y} active={viewScope === y} onClick={() => setViewScope(y)} label={`${y}`} />
          ))}
        </div>
      )}

      {!isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px', fontSize: '11px', color: 'var(--text-faint)' }}>
          <Legend color={CARRY} label="存量（至今保留的块）" />
          <Legend color={ADDED} label={`${periodWord}新增`} />
          <Legend color={WORDS} label="累计字数" />
        </div>
      )}
      {isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px', fontSize: '10px', color: 'var(--text-faint)', flexWrap: 'wrap' }}>
          <Legend color={CARRY} label="存量" />
          <Legend color={ADDED} label={isXunMode ? '当天新增' : '当月新增'} />
          <Legend color={WORDS} label="字数" />
        </div>
      )}

      {/* 趋势说明：后半段相对前半段 */}
      {trend && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          marginBottom: '8px', fontSize: '11px',
          color: trend.wordsGrowing ? 'var(--hb-chart-green)' : 'var(--hb-chart-red)'
        }}>
          <span>{trend.wordsGrowing ? '📈' : '📉'}</span>
          <span>
            {trend.wordsGrowing ? '增长' : '下降'}趋势：累计字数后半段较前半段
            {trend.wordsGrowing ? ' +' : ' '}{trend.wordsPct.toFixed(0)}%
            {trend.addedChange !== 0 && (
              ` · 时段均新增${trend.addedGrowing ? '上升' : '下降'} ${trend.addedGrowing ? '+' : ''}${trend.addedChange.toFixed(1)} 块`
            )}
          </span>
        </div>
      )}

      <div ref={chartWrapRef} style={{ width: '100%' }}>
      <div style={{
        border: '1px solid var(--background-modifier-border)',
        borderRadius: '12px',
        background: 'var(--background-primary)',
        padding: isMobile ? '4px' : '8px'
      }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
          <defs>

            <linearGradient id="growthWordsArea" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={WORDS} stopOpacity="0.18" />
              <stop offset="100%" stopColor={WORDS} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 水平网格线 + 双轴标签 */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const gy = padT + chartH * (1 - ratio)
            return (
              <g key={ratio}>
                <line
                  x1={padL} y1={gy} x2={padL + chartW} y2={gy}
                  stroke="var(--background-modifier-border)"
                  strokeWidth="1" strokeDasharray="4,4"
                />
                {!isMobile && (
                  <>
                    <text x={padL - 6} y={gy + 3} textAnchor="end" fontSize="9" fill="var(--text-faint)">
                      {Math.round(maxTotal * ratio)}
                    </text>
                    <text x={padL + chartW + 6} y={gy + 3} textAnchor="start" fontSize="9" fill="var(--text-faint)">
                      {fmt(Math.round(maxWords * ratio))}
                    </text>
                  </>
                )}
              </g>
            )
          })}

          {/* 堆叠柱 */}
          {series.map((s, i) => {
            const x = cx(i) - barW / 2
            const addedH = (s.added / maxTotal) * chartH
            const carryH = (s.carryover / maxTotal) * chartH
            const carryY = baseY - carryH
            const addedY = baseY - carryH - addedH
            const isHover = hovered === i
            const isHighlighted = isXunMode && i === todayDisplayIdx
            const prevYear = i > 0 ? series[i - 1].year : s.year
            const yearChanged = i === 0 || s.year !== prevYear
            return (
              <g
                key={i}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setSelected(prev => (prev === i ? null : i))}
                style={{ cursor: 'pointer' }}
              >
                <title>
                  {`${s.year}年${s.label}${s.xunStartDay ? `（${s.monthIndex + 1}/${s.xunStartDay}-${s.monthIndex + 1}/${s.xunEndDay}）` : ''}\n+${s.added} 新增 / 共 ${s.total} 块\n字数 ${fmt(s.words)}`}
                </title>

                {/* 透明点击热区：覆盖整列宽度，避免窄柱点空 */}
                <rect
                  x={x - slotW / 2 + 1} y={padT} width={slotW - 2} height={chartH}
                  fill="transparent"
                />

                {/* 跨年分隔标注 */}
                {yearChanged && (
                  <>
                    <line x1={x - slotW / 2 + 1} y1={padT} x2={x - slotW / 2 + 1} y2={baseY}
                      stroke="var(--background-modifier-border)" strokeWidth="1" />
                    <text x={cx(i)} y={padT - 16} textAnchor="middle" fontSize="10" fill="var(--text-faint)">
                      {s.year}
                    </text>
                  </>
                )}

                {/* 存量底座 */}
                <rect
                  x={x} y={carryY} width={barW} height={Math.max(carryH, 0.5)}
                  fill={CARRY}
                  rx="2"
                  style={{ pointerEvents: 'none' }}
                />
                {/* 当月新增 */}
                <rect
                  x={x} y={addedY} width={barW} height={Math.max(addedH, 0.5)}
                  fill={ADDED}
                  opacity={isHover ? 1 : 0.92}
                  rx="2"
                  style={{ pointerEvents: 'none' }}
                />
                {isHover && (
                  <rect x={x - 1} y={addedY} width={barW + 2} height={Math.max(carryH + addedH, 1)}
                    fill="none" stroke={ACCENT} strokeWidth="1.5" rx="2"
                    style={{ pointerEvents: 'none' }} />
                )}
                {/* 今天高亮（橙色虚线框 + 顶部 ▲ 标记） */}
                {isHighlighted && !isHover && (
                  <>
                    <rect x={x - 2} y={addedY - 1} width={barW + 4} height={Math.max(carryH + addedH, 1) + 2}
                      fill="none" stroke={WORDS} strokeWidth="2" strokeDasharray="3,3" rx="3"
                      style={{ pointerEvents: 'none' }} />
                    <text x={cx(i)} y={addedY - 3} textAnchor="middle" fontSize="10" fill={WORDS} fontWeight={700} style={{ pointerEvents: 'none' }}>▲</text>
                  </>
                )}

                {/* X 轴标签：月视图显示"N月"；旬视图显示日号如"7/19"；密集时移动端隔一个显示 */}
                {(n <= 6 || !isMobile || i % 2 === 0) && (
                  <text x={cx(i)} y={baseY + 16} textAnchor="middle" fontSize={isMobile ? 9 : 10} fill="var(--text-faint)">
                    {isXunMode ? `${s.monthIndex + 1}/${s.day}` : s.label}
                  </text>
                )}

                {/* 移动端内嵌数字：柱顶 +N、底部存量 */}
                {isMobile && (
                  <>
                    {s.added > 0 && (
                      <text x={cx(i)} y={addedY - 3} textAnchor="middle" fontSize="8" fill="var(--interactive-accent)">
                        +{s.added}
                      </text>
                    )}
                    <text x={cx(i)} y={baseY - 3} textAnchor="middle" fontSize="8" fill="var(--text-faint)">
                      {s.total}
                    </text>
                  </>
                )}
              </g>
            )
          })}

          {/* 字数折线 + 面积（绘制于柱状之上，避免被柱子遮挡） */}
          <polygon points={areaPoints} fill="url(#growthWordsArea)" opacity={isMobile ? 0.5 : 1} style={{ pointerEvents: 'none' }} />
          {/* 背景衬底描边：让折线在密集柱状上仍清晰可辨 */}
          <polyline
            points={linePoints}
            fill="none"
            stroke="var(--background-primary)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
            style={{ pointerEvents: 'none' }}
          />
          <polyline
            points={linePoints}
            fill="none"
            stroke={WORDS}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          />

          {/* 折线圆点 + 峰值/最新标注 */}
          {series.map((s, i) => (
            <circle
              key={`dot-${i}`}
              cx={cx(i)} cy={yWords(s.words)} r={hovered === i ? 4 : (isMobile ? 2 : 3)}
              fill={WORDS}
              stroke="var(--background-primary)" strokeWidth="1"
              style={{ pointerEvents: 'none' }}
            />
          ))}
          {/* 柱数不多时逐点标字数（hover 时隐藏避免与浮窗/高亮三角重叠） */}
          {!isMobile && hovered === null && n <= 8 && series.map((s, i) => {
            const ly = Math.max(yWords(s.words) - 8, padT + 10)
            const label = fmt(s.words)
            return (
              <text
                key={`wl-${i}`}
                x={cx(i)} y={ly}
                textAnchor="middle" fontSize="9"
                fill={WORDS} fontWeight={500}
                stroke="var(--background-primary)" strokeWidth="2.5"
                paintOrder="stroke"
                style={{ pointerEvents: 'none' }}
              >
                {label}
              </text>
            )
          })}
          {!isMobile && hovered === null && n > 8 && lastIdx >= 0 && todayDisplayIdx !== lastIdx && (
            <text x={Math.min(cx(lastIdx), padL + chartW - 2)} y={Math.max(yWords(series[lastIdx].words) - 8, padT + 10)}
              textAnchor="end" fontSize="10" fill={WORDS} fontWeight={600}>
              {fmt(series[lastIdx].words)}
            </text>
          )}
          {!isMobile && hovered === null && n > 8 && peakIdx !== lastIdx && todayDisplayIdx !== peakIdx && Math.abs(cx(peakIdx) - Math.min(cx(lastIdx), padL + chartW - 2)) > 40 && (
            <text x={cx(peakIdx)} y={Math.max(yWords(series[peakIdx].words) - 8, padT + 10)}
              textAnchor="middle" fontSize="10" fill={WORDS}>
              {fmt(series[peakIdx].words)}
            </text>
          )}

          {/* 悬停浮窗：跟随柱顶，避免与头部/年份标签重叠（仅桌面端；移动端点击只触发下钻，避免浮窗卡住遮挡） */}
          {!isMobile && hovered !== null && hoveredData && (
            <g>
              {(() => {
                const ty = Math.max(yTotal(hoveredData.total) - 56, padT + 6)
                const tx = Math.min(Math.max(cx(hovered), padL + 62), padL + chartW - 62)
                return (
                  <>
                    <rect
                      x={tx - 62} y={ty}
                      width="124" height="44" rx="6"
                      fill="var(--background-secondary)" stroke="var(--background-modifier-border)" strokeWidth="1"
                    />
                    <text x={tx} y={ty + 14}
                      textAnchor="middle" fontSize="10" fill="var(--text-normal)" fontWeight={600}>
                      {`${hoveredData.year}年${hoveredData.label}${isXunMode ? '' : hoveredData.xunStartDay ? ` (${hoveredData.monthIndex + 1}/${hoveredData.xunStartDay}-${hoveredData.monthIndex + 1}/${hoveredData.xunEndDay})` : ''}`}
                    </text>
                    <text x={tx} y={ty + 29}
                      textAnchor="middle" fontSize="10" fill="var(--interactive-accent)">
                      {`+${hoveredData.added} 新增`}
                    </text>
                    <text x={tx} y={ty + 41}
                      textAnchor="middle" fontSize="9" fill={WORDS}>
                      {`共 ${hoveredData.total} 块 · ${fmt(hoveredData.words)} 字`}
                    </text>
                  </>
                )
              })()}
            </g>
          )}
        </svg>
      </div>
      </div>

      <div style={{
        marginTop: '8px', fontSize: '11px', color: 'var(--text-faint)', lineHeight: 1.5
      }}>
        柱状底座为「存量」（至今保留的块），上部为「{periodWord}新增」；折线为该时段末累计字数。
        {isXunMode
          ? `当前为旬视图（${xunSegments.length}个旬），左右箭头跨年滑动。每柱=一天，橙色虚框=今天。点击柱子可下钻查看该日高亮块。`
          : viewScope === 'all'
          ? (multiYear ? '当前展示全历史连续月份，可切换具体年份查看。点击任意月份的柱子，下方「月概览」会切换到那个月。' : '当前展示全历史连续月份。点击任意月份的柱子，下方「月概览」会切换到那个月。')
          : `当前展示 ${viewScope} 年。点击任意月份的柱子，下方「月概览」会切换到那个月。`}
      </div>

      {/* 选中时段明细：仅在点击选中某柱时显示（移动端替代 hover 浮窗；桌面点击亦可固定），未选中不占空间 */}
      {selectedData && (
        <div style={{
          marginTop: '10px', padding: isMobile ? '10px 12px' : '10px 14px',
          borderRadius: '10px', background: 'var(--background-secondary)',
          border: '1px solid var(--interactive-accent)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: '6px 10px', fontSize: '12px'
        }}>
          <span style={{ fontWeight: 600, color: 'var(--text-normal)' }}>
            {`⭐ ${selectedData.year}年${selectedData.label}${isXunMode ? '' : selectedData.xunStartDay ? `（${selectedData.monthIndex + 1}/${selectedData.xunStartDay}-${selectedData.monthIndex + 1}/${selectedData.xunEndDay}）` : ''}`}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
            {`+${selectedData.added} 新增 / 共 ${selectedData.total} 块 · 字数 ${fmt(selectedData.words)}`}
          </span>
        </div>
      )}

      {/* 默认展示、默认折叠的汇总卡：当年概览 + 当旬/本月概览 */}
      <SummaryCard title={`📅 当年概览 · ${targetYear}年`} rows={yearRows} total={yearTotal} open={yearOpen} onToggle={() => setYearOpen(o => !o)} isMobile={isMobile} />
      <SummaryCard title={periodLabel} rows={periodRows} total={periodTotal} open={periodOpen} onToggle={() => setPeriodOpen(o => !o)} isMobile={isMobile} />
    </div>
  )
}

function SummaryCard({ title, rows, total, open, onToggle, isMobile }: {
  title: string
  rows: { label: string; added: number; total: number; words: number }[]
  total: { added: number; words: number; endTotal: number }
  open: boolean
  onToggle: () => void
  isMobile?: boolean
}) {
  return (
    <div style={{ marginTop: '8px', border: '1px solid var(--background-modifier-border)', borderRadius: '10px', background: 'var(--background-secondary)', overflow: 'hidden' }}>
      <button type="button" onClick={onToggle} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '10px 12px' : '10px 14px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-normal)' }}>
        <span style={{ fontSize: '12px', fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: '11px', color: 'var(--text-faint)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>新增 {total.added} 块</span>
          <span style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>▾</span>
        </span>
      </button>
      {open && (
        <div style={{ padding: '0 14px 12px', fontSize: '11px', color: 'var(--text-muted)' }}>
          {rows.length === 0 ? (
            <div style={{ padding: '6px 0', color: 'var(--text-faint)' }}>暂无数据</div>
          ) : (
            rows.map((r, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '5px 0',
                borderTop: i === 0 ? 'none' : '1px solid var(--background-modifier-border)'
              }}>
                <span style={{ color: 'var(--text-normal)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{r.label}</span>
                <span style={{ display: 'flex', gap: '10px', fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ color: 'var(--interactive-accent)' }}>+{r.added}</span>
                  <span>共 {r.total}</span>
                  <span style={{ color: WORDS }}>{fmt(r.words)} 字</span>
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function ChartHeader({ scope, granularity = 'month' }: { scope: GrowthScope; granularity?: GrowthGranularity }) {
  const isXun = granularity === 'xun'
  const scopeLabel = isXun ? '旬视图（每日一柱·左右滑动切换旬）' : scope === 'all' ? `全历史连续月` : `${scope} 年`
  return (
    <div style={{ marginBottom: '8px', display: 'flex', alignItems: 'baseline', gap: '8px' }}>
      <h3 style={{
        fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)',
        letterSpacing: '0.3px', margin: 0
      }}>
        📈 知识地层剖面图
      </h3>
      <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>{scopeLabel}</span>
    </div>
  )
}

function YearButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        fontSize: '11px',
        padding: '2px 10px',
        borderRadius: '10px',
        border: '1px solid var(--background-modifier-border)',
        background: active ? 'var(--interactive-accent)' : 'var(--background-primary)',
        color: active ? 'white' : 'var(--text-muted)',
        cursor: 'pointer',
        lineHeight: 1.4
      }}
    >
      {label}
    </button>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
      <span style={{
        width: '10px', height: '10px', borderRadius: '2px',
        background: color, display: 'inline-block'
      }} />
      <span>{label}</span>
    </div>
  )
}
