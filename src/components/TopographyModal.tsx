// 我的用户画像页（Topography，命令 id 仍为 highlight-blocks-open-topography）。
// 结构：首屏画像（画像头 + 维度卡）→ 可折叠的「我的兴趣版图」（标签 / 主题 / 演化 / 篇幅）→ 页脚快捷跳转。
// 依赖：computeTopicStats / innerRingColor / getMemoryService / renameTheme，不新增 services 层。
import React, { useMemo, useState } from 'react'
import { App, Notice } from 'obsidian'
import { computeTopicStats, TopicStat } from '../core/academyStats'
import { innerRingColor, getTopTags, getThemeStats, buildTagTree, getLifecycleGrid, LIFECYCLE_STAGES, getUserPersona, getLengthBuckets } from '../services/memoriaStatsService'
import { getMemoryService } from '../services/memoryService'
import { getAnalyticsData } from '../core/memory/analyticsStorage'
import { renameTheme } from '../services/ThemeController'
import { useMemoryEvents } from '../hooks/useMemoryEvents'
import { getTagEarthquakeStats, getMagnitudeLabel, getMagnitudeColor } from '../core/earthquake'
import type { PersonaDimension } from '../services/memoriaStatsService'
import type { HighlightBlock } from '../types'
// 注意：本页样式只在 src/styles.css 的 .hb-topo-* 里（原 TopographyModal.css 已删除：
// esbuild 的 css loader 为 empty，那份从未参与打包，2026-10-17 核对后 111 个选择器里仅 4 个独有，
// 且都是本轮改造已移除的旧类名）。

interface Props {
  app: App
  plugin: any
  onClose?: () => void
}

/** app.commands 不在 obsidian 公开类型里（内部 API），这里给一个窄类型，避免 any 裸奔 */
type AppWithCommands = App & { commands: { executeCommandById: (id: string) => boolean } }

function topicColor(index: number): string {
  return innerRingColor(index)
}

function safeDate(ts: number): string {
  if (!ts || typeof ts !== 'number') return '--'
  const ms = ts < 1e12 ? ts * 1000 : ts
  const d = new Date(ms)
  const y = d.getFullYear()
  if (y < 2000 || y > 2100) return '--'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function blockTitle(b: HighlightBlock): string {
  return (b.title || b.content || '').trim().slice(0, 42) || '(无题)'
}

/** 画像头数字栅格要剔除的非数字项（「人格画像」的值是文字，放进来会破坏栅格） */
const NON_NUMERIC_HIGHLIGHT = '人格画像'

/** 每个维度卡只露 2–3 个「这里才有、画像头没有」的指标（服务端给的 4–7 个全铺开会重新变挤） */
const DIM_METRIC_PICKS: Record<string, string[]> = {
  habit: ['周末占比', '活跃天数'],
  preference: ['高频标签', '长度偏好'],
  growth: ['环比变化', '累计总量'],
  review: ['总复制次数', '块修订次数'],
  revisit: ['复习次数', '最近互动'],
}

function pickDimMetrics(dim: PersonaDimension): { label: string; value: string }[] {
  const wanted = DIM_METRIC_PICKS[dim.key]
  if (!wanted) return dim.metrics.slice(0, 2)
  const picked = wanted
    .map(label => dim.metrics.find(m => m.label === label))
    .filter((m): m is { label: string; value: string } => Boolean(m))
  return picked.length > 0 ? picked : dim.metrics.slice(0, 2)
}

// 标签层级深度统计：只遍历 buildTagTree 产出的树（不重复扫 blocks）
function tagDepthStats(tree: Record<string, any>): { maxDepth: number; dist: { depth: number; count: number }[] } {
  let maxDepth = 0
  const counts: Record<number, number> = {}
  const walk = (node: any, depth: number) => {
    maxDepth = Math.max(maxDepth, depth)
    counts[depth] = (counts[depth] || 0) + 1
    Object.values(node.children || {}).forEach((c: any) => walk(c, depth + 1))
  }
  Object.values(tree).forEach((n: any) => walk(n, 1))
  const dist = Object.keys(counts).map(Number).sort((a, b) => a - b)
    .map(depth => ({ depth, count: counts[depth] }))
  return { maxDepth, dist }
}

export function TopographyModal({ app, plugin, onClose }: Props): JSX.Element {
  const blocks = (plugin.blocks ?? []) as HighlightBlock[]
  const [pinned, setPinned] = useState<string[]>(plugin.settings.topoPinned ?? [])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameVal, setRenameVal] = useState('')
  const [decades, setDecades] = useState<any[] | null>(null)
  const [activeTopic, setActiveTopic] = useState<string | null>(null)
  // 兴趣版图默认收起：首屏只回答"我是谁"，统计要点开才看
  const [boardOpen, setBoardOpen] = useState(false)

  const topics = useMemo<TopicStat[]>(() => computeTopicStats(blocks), [blocks])
  // 真正的用户画像头（信件风，复用 memoriaStatsService.getUserPersona；mood 来自 analytics-data.json；互动时间戳来自 memoryLog）
  const memoryEvents = useMemoryEvents()
  const persona = useMemo(() => getUserPersona(blocks, (getAnalyticsData().dailyMood ?? {}) as any, memoryEvents), [blocks, memoryEvents])
  // 画像头去重：headline 开头的「你是「X」——」与上方人格名重复，去掉；徽章里与人格名/headline 重复的也去掉
  const personaHeadline = useMemo(
    () => String(persona.headline ?? '').replace(/^你是[「【][^」】]+[」】]\s*[—–-]+\s*/, ''),
    [persona],
  )
  const personaBadges = useMemo(
    () => (persona.badges ?? []).filter(b => b !== persona.archetype && !personaHeadline.includes(b)),
    [persona, personaHeadline],
  )
  // 数字栅格只收数字项（「人格画像」的值是文字，塞进来会破坏对齐）
  const personaStats = useMemo(
    () => (persona.highlights ?? []).filter(h => h.label !== NON_NUMERIC_HIGHLIGHT),
    [persona],
  )
  // 内容篇幅画像：平均字数 + 最常用区间
  const lengthData = useMemo(() => getLengthBuckets(blocks), [blocks])

  // 原 climate / streakHighlight 只服务已删除的「概览帽子」，一并移除（数字已在画像头）
  const topTenTags = useMemo(() => getTopTags(blocks), [blocks])
  const tagTree = useMemo(() => buildTagTree(blocks), [blocks])
  const depth = useMemo(() => tagDepthStats(tagTree), [tagTree])
  const themeAgg = useMemo(() => {
    const m: Record<string, { count: number; tagCount: number }> = {}
    getThemeStats(blocks).forEach(s => { m[s.theme] = { count: s.count, tagCount: s.tagCount } })
    return m
  }, [blocks])

  // 标签地震：近期标签突发活跃（复用 earthquake 纯函数，零额外依赖）
  const tagQuake = useMemo(() => getTagEarthquakeStats(blocks), [blocks])
  // 主题生命周期格子：按最后活跃 + 近30天新增分 5 阶段
  const lifecycle = useMemo(() => getLifecycleGrid(blocks), [blocks])
  const lifecycleByStage = useMemo(() => {
    const groups: Record<string, typeof lifecycle> = {}
    for (const it of lifecycle) {
      if (!groups[it.stage]) groups[it.stage] = []
      groups[it.stage].push(it)
    }
    return groups
  }, [lifecycle])

  const ordered = useMemo<TopicStat[]>(() => {
    const pinSet = new Set(pinned)
    const pinnedList = topics.filter(t => pinSet.has(t.name))
    const rest = topics.filter(t => !pinSet.has(t.name))
    rest.sort((a, b) => b.count - a.count)
    return [...pinnedList, ...rest]
  }, [topics, pinned])

  const totalCount = topics.reduce((s, t) => s + t.count, 0) || 1

  const forecast = useMemo<{ base: TopicStat; majors: string[] } | null>(() => {
    if (topics.length === 0) return null
    const base = [...topics].sort((a, b) => (b.heat + b.todayActive) - (a.heat + a.todayActive))[0]
    if (!base.coMajors || base.coMajors.length === 0) return null
    return { base, majors: base.coMajors }
  }, [topics])

  const dormant = useMemo<TopicStat[]>(
    () => topics.filter(t => t.heat < 0.15 && t.todayActive === 0 && t.todayNew === 0).slice(0, 5),
    [topics]
  )

  React.useEffect(() => {
    let alive = true
    const svc = getMemoryService()
    if (!svc) { setDecades([]); return }
    svc.loadDecades().then((ds: any[]) => { if (alive) setDecades(ds) }).catch(() => { if (alive) setDecades([]) })
    return () => { alive = false }
  }, [])

  function togglePin(name: string) {
    const next = pinned.includes(name) ? pinned.filter(n => n !== name) : [...pinned, name]
    setPinned(next)
    plugin.settings.topoPinned = next
    plugin.saveSettings?.()
  }

  async function doRename(oldName: string) {
    const newName = renameVal.trim()
    if (!newName || newName === oldName) { setRenaming(null); return }
    const res = await renameTheme(plugin, oldName, newName)
    if (res.success) {
      new Notice(`已重命名主题「${oldName}」→「${newName}」`)
      setRenaming(null)
      if (pinned.includes(oldName)) {
        const next = pinned.map(n => (n === oldName ? newName : n))
        setPinned(next)
        plugin.settings.topoPinned = next
        plugin.saveSettings?.()
      }
      if (activeTopic === oldName) setActiveTopic(newName)
      plugin.updateViews?.()
    } else {
      new Notice(`重命名失败：${res.message}`)
    }
  }

  function topicBlocks(name: string): HighlightBlock[] {
    return blocks.filter(b => b.theme === name)
  }

  function jump(cmd: string) {
    // 先关闭总览 Modal，否则它作为 overlay 盖住新激活的视图，表现为"点了没反应"。
    onClose?.()
    ;(app as AppWithCommands).commands.executeCommandById(commandIdFor(cmd))
  }

  // 选中并滚动到主题浓度区对应卡片，让"兴趣"卡片里的主题按钮有可见反馈（消除占位感）
  function focusTopic(name: string) {
    setActiveTopic(name)
    requestAnimationFrame(() => {
      const el = document.getElementById(`hb-topo-topic-${cssEscape(name)}`)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  return (
    <div className="hb-topo-root">
      <header className="hb-topo-header">
        <div>
          <div className="hb-topo-title">🧬 我的用户画像</div>
          <div className="hb-topo-subtitle">你的摘录长成的自画像</div>
        </div>
        <button className="hb-topo-closeBtn" onClick={() => plugin.closeModal?.()}>✕</button>
      </header>

      {/* 首屏 · 我的用户画像：画像头 + 六维度卡（headline 只在画像头出现一次） */}
      <section className="hb-topo-zone hb-topo-zone--hero">
        <div className="hb-topo-persona">
          <div className="hb-topo-personaTop">
            <span className="hb-topo-personaIcon">{persona.archetypeIcon}</span>
            <span className="hb-topo-personaName">{persona.archetype}</span>
            {personaBadges.length > 0 && (
              <div className="hb-topo-personaBadges">
                {personaBadges.map((b, i) => (
                  <span key={i} className="hb-topo-personaBadge">{b}</span>
                ))}
              </div>
            )}
          </div>
          {personaHeadline && <div className="hb-topo-personaHeadline">{personaHeadline}</div>}
          {personaStats.length > 0 && (
            <div className="hb-topo-personaStats">
              {personaStats.map((h, i) => (
                <div key={i} className="hb-topo-personaStat">
                  <span className="hb-topo-personaHlVal">{h.value}</span>
                  <span className="hb-topo-personaHlLabel">{h.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        {persona.dimensions.length > 0 && (
          <div className="hb-topo-dims">
            {persona.dimensions.map(dim => {
              const picked = pickDimMetrics(dim)
              return (
                <div key={dim.key} className="hb-topo-dimCard">
                  <div className="hb-topo-dimHead">
                    <span className="hb-topo-dimIcon">{dim.icon}</span>
                    <span className="hb-topo-dimTitle">{dim.title}</span>
                  </div>
                  {picked.length > 0 && (
                    <div className="hb-topo-dimMetrics">
                      {picked.map(m => (
                        <div key={m.label} className="hb-topo-dimMetric">
                          <span className="hb-topo-dimMetricLabel">{m.label}</span>
                          <span className="hb-topo-dimMetricVal">{m.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {dim.insight && <div className="hb-topo-dimInsight">{dim.insight}</div>}
                </div>
              )
            })}
          </div>
        )}
        {blocks.length === 0 && (
          <div className="hb-topo-emptyGuide">
            <div className="hb-topo-emptyGuideTitle">还没有高亮块</div>
            <div className="hb-topo-emptyGuideText">选中一段正文，用命令「添加高亮块」摘第一条；这里会长出你的画像。</div>
          </div>
        )}
      </section>

      {/* 兴趣版图：默认折叠。四组统计全在下面，功能一个不少 */}
      <button
        className="hb-topo-boardToggle"
        onClick={() => setBoardOpen(v => !v)}
        aria-expanded={boardOpen}
      >
        <span className="hb-topo-boardToggleIcon">📚</span>
        <span className="hb-topo-boardToggleText">我的兴趣版图</span>
        <span className="hb-topo-boardToggleHint">{boardOpen ? '收起' : '主题 · 标签 · 演化 · 篇幅'}</span>
        <span className="hb-topo-boardToggleCaret">{boardOpen ? '▴' : '▾'}</span>
      </button>

      {boardOpen && (<>
      {/* 组 1 · 标签版图（原概览帽子的 6 个 KPI 已并入画像头，这里只留标签） */}
      <section className="hb-topo-zone">
        <div className="hb-topo-subHead">标签版图</div>
        <div className="hb-topo-overviewCards">
          <div className="hb-topo-card hb-topo-card--small hb-topo-overviewCard">
            <div className="hb-topo-cardHead"><span className="hb-topo-cardIcon">🏷️</span><span>标签层级分布</span></div>
            <div className="hb-topo-hint">最大深度 {depth.maxDepth} 层</div>
            <div className="hb-topo-depthRow">
              {depth.dist.map(d => (
                <div key={d.depth} className="hb-topo-depthItem">
                  <div className="hb-topo-depthBarWrap">
                    <div className="hb-topo-depthBar" style={{ height: `${Math.min(100, d.count * 6)}%` }} />
                  </div>
                  <div className="hb-topo-depthMeta">
                    <span className="hb-topo-depthNum">{d.count}</span>
                    <span className="hb-topo-depthLv">L{d.depth}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="hb-topo-card hb-topo-card--small hb-topo-overviewCard">
            <div className="hb-topo-cardHead"><span className="hb-topo-cardIcon">🔥</span><span>最热 10 标签</span></div>
            <div className="hb-topo-tagCloud">
              {topTenTags.map(([tag, count], i) => (
                <span
                  key={tag}
                  className="hb-topo-tagItem"
                  style={{
                    fontSize: `${11 + Math.min(8, count)}px`,
                    borderColor: innerRingColor(i),
                  }}
                  title={`${tag} · ${count} 次`}
                >
                  {tag}
                  <span className="hb-topo-tagCount">{count}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 组 2 · 主题版图（兴趣光谱并到顶部成一条带，兴趣预测降为底部注脚） */}
      <section className="hb-topo-zone">
        <div className="hb-topo-subHead">主题版图</div>
        {topics.length > 0 && (
          <div className="hb-topo-spectrumStrip">
            <div className="hb-topo-spectrumStripHead">
              <span className="hb-topo-spectrumStripIcon">🌈</span>
              <span>兴趣光谱</span>
              <span className="hb-topo-spectrumStripType">{persona.focusType}</span>
            </div>
            <div className="hb-topo-spectrum">
              {topics.slice(0, 3).map(t => {
                const pct = Math.round((t.count / totalCount) * 100)
                return (
                  <button key={t.name} className="hb-topo-spectrumRow" onClick={() => focusTopic(t.name)} title="点击在主题版图展开">
                    <span className="hb-topo-spectrumName">{t.name}</span>
                    <span className="hb-topo-spectrumBarWrap">
                      <span className="hb-topo-spectrumBar" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="hb-topo-spectrumPct">{pct}%</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
          <div className="hb-topo-card hb-topo-card--flush">
            <div className="hb-topo-cardHead">
              <span className="hb-topo-cardIcon">🌈</span>
              <span>主题浓度（块数 · 标签数）</span>
            </div>
            <div className="hb-topo-topicGrid">
              {ordered.map((t, i) => {
                const pct = Math.round((t.count / totalCount) * 100)
                const isPinned = pinned.includes(t.name)
                const isOpen = activeTopic === t.name
                return (
                  <div key={t.name} id={`hb-topo-topic-${cssEscape(t.name)}`} className={`hb-topo-topicCard${isOpen ? ' hb-topo-topicCard--open' : ''}`}>
                    <div className="hb-topo-topicStripe" style={{ background: topicColor(i) }} />
                    <div className="hb-topo-topicBody">
                      <div className="hb-topo-topicTop">
                        <div className="hb-topo-topicName" title={t.name}>
                          {isPinned ? '📌 ' : ''}{t.name}
                        </div>
                        <div className="hb-topo-topicStats">
                          <span className="hb-topo-topicCount">{t.count}</span>
                          <span className="hb-topo-topicPct">{pct}%</span>
                          <span className="hb-topo-topicTags">🏷{themeAgg[t.name]?.tagCount ?? 0}</span>
                          <span className="hb-topo-heat" style={{ opacity: 0.5 + t.heat }}>🔥{Math.round(t.heat * 100)}</span>
                        </div>
                      </div>
                      <div className="hb-topo-barTrack">
                        <div className="hb-topo-barFill" style={{ width: `${pct}%`, background: topicColor(i) }} />
                      </div>
                      <div className="hb-topo-topicActions">
                        <button className="hb-topo-miniBtn" onClick={() => setActiveTopic(isOpen ? null : t.name)}>
                          {isOpen ? '收起' : '查看'}
                        </button>
                        <button className="hb-topo-miniBtn" onClick={() => togglePin(t.name)}>
                          {isPinned ? '取消置顶' : '置顶'}
                        </button>
                        <button className="hb-topo-miniBtn" onClick={() => { setRenaming(t.name); setRenameVal(t.name) }}>
                          改名
                        </button>
                      </div>
                      {renaming === t.name && (
                        <div className="hb-topo-renameBox">
                          <input
                            className="hb-topo-input"
                            value={renameVal}
                            onChange={e => setRenameVal(e.target.value)}
                            placeholder="新主题名"
                          />
                          <button className="hb-topo-miniBtn" onClick={() => doRename(t.name)}>确定</button>
                          <button className="hb-topo-miniBtn" onClick={() => setRenaming(null)}>取消</button>
                        </div>
                      )}
                      {isOpen && <TopicDetailPanel blocks={topicBlocks(t.name)} onJump={jump} />}
                    </div>
                  </div>
                )
              })}
              {ordered.length === 0 && <div className="hb-topo-empty">还没有主题数据，先去标注高亮块标签吧。</div>}
            </div>
          </div>
        {forecast && (
          <div className="hb-topo-predictNote">
            <span className="hb-topo-predictIcon">🔮</span>
            近期你在「{forecast.base.name}」较活跃，常与它共现的
            {forecast.majors.map(m => (
              <button key={m} className="hb-topo-linkBtn" onClick={() => focusTopic(m)}>「{m}」</button>
            ))}
            也可能值得关注（仅供参考，非确定外推）。
          </div>
        )}
      </section>

      {/* 组 3 · 兴趣演化：标签地震 / 生命周期 / 沉默唤醒 / 演化轨迹 */}
      <section className="hb-topo-zone">
        <div className="hb-topo-subHead">兴趣演化</div>
          <div className="hb-topo-stack">
            {/* 标签地震 */}
            <div className="hb-topo-card hb-topo-card--small">
              <div className="hb-topo-cardHead">
                <span className="hb-topo-cardIcon">🌋</span>
                <span>标签地震</span>
                <button className="hb-topo-jumpChip" onClick={() => jump('open-stats')}>统计视图 ›</button>
              </div>
              <div className="hb-topo-cardDesc">最近几天里突然被大量使用的标签——像地震一样集中爆发，通常意味着某个话题正在被你密集关注。</div>
              {tagQuake.events.length === 0 ? (
                <div className="hb-topo-hint">近 {tagQuake.windowDays} 天标签活动平稳，无显著地震。</div>
              ) : (
                <div className="hb-topo-quakeList">
                  {tagQuake.events.map(e => {
                    const color = getMagnitudeColor(e.magnitude)
                    return (
                      <div key={e.id} className="hb-topo-quakeItem" title={`${e.tag} · 强度 ${e.magnitude} · ${e.affectedBlocks.length} 个块`}>
                        <span className="hb-topo-quakeDot" style={{ background: color }} />
                        <span className="hb-topo-quakeTag">#{e.tag}</span>
                        <span className="hb-topo-quakeMag" style={{ color }}>{e.magnitude}</span>
                        <span className="hb-topo-quakeLabel">{getMagnitudeLabel(e.magnitude)}</span>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="hb-topo-cardFoot">最强 {tagQuake.strongest.toFixed(2)} · 近 {tagQuake.windowDays} 天窗口</div>
            </div>

            {/* 主题生命周期格子 */}
            <div className="hb-topo-card hb-topo-card--small">
              <div className="hb-topo-cardHead">
                <span className="hb-topo-cardIcon">🔄</span>
                <span>主题生命周期</span>
                <button className="hb-topo-jumpChip" onClick={() => jump('open-stats')}>统计视图 ›</button>
              </div>
              <div className="hb-topo-cardDesc">按最近活跃程度，把每个主题归到「新生 / 成长 / 活跃 / 成熟 / 沉睡」五个阶段。点击主题名可在上方主题版图里展开查看。</div>
              <div className="hb-topo-lifeGrid">
                {LIFECYCLE_STAGES.map(s => {
                  const items = lifecycleByStage[s.stage] || []
                  return (
                    <div key={s.stage} className="hb-topo-lifeStage">
                      <div className="hb-topo-lifeStageHead">
                        <span className="hb-topo-lifeIcon">{s.icon}</span>
                        <span className="hb-topo-lifeLabel">{s.label}</span>
                        <span className="hb-topo-lifeCount">{items.length}</span>
                      </div>
                      <div className="hb-topo-lifeCells">
                        {items.slice(0, 12).map(it => (
                          <button
                            key={it.theme}
                            className="hb-topo-lifeCell"
                            title={`${it.theme} · ${it.count} 块 · 近30天 +${it.recentNew} · ${it.lastActiveDays} 天前活跃 · 点击在主题版图展开`}
                            onClick={() => focusTopic(it.theme)}
                          >
                            {it.theme}
                          </button>
                        ))}
                        {items.length === 0 && <span className="hb-topo-lifeEmpty">—</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </section>
      {/* 兴趣演化（续）：沉默唤醒 + 演化轨迹，与上面的地震/生命周期同属一组 */}
      <section className="hb-topo-zone hb-topo-zone--slim">
        <div className="hb-topo-metrics">

          {/* 沉默唤醒 */}
          {dormant.length > 0 && (
            <div className="hb-topo-card hb-topo-card--small">
              <div className="hb-topo-cardHead"><span className="hb-topo-cardIcon">🌙</span><span>沉默唤醒</span></div>
              <div className="hb-topo-cardDesc">曾经活跃、但最近很久没新增内容的主题。点击可回到上方主题版图回顾，提醒你别让它彻底冷掉。</div>
              <div className="hb-topo-dormantRow">
                {dormant.map(t => (
                  <button key={t.name} className="hb-topo-dormantChip" onClick={() => focusTopic(t.name)}>
                    {t.name}
                    <span className="hb-topo-dormantHint">沉睡</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 演化轨迹 */}
          <div className="hb-topo-card hb-topo-card--small">
            <div className="hb-topo-cardHead"><span className="hb-topo-cardIcon">📈</span><span>演化轨迹</span></div>
            <div className="hb-topo-cardDesc">近几个月你新增高亮块的数量走势——柱子越高说明那个月记录得越多，能看出你的兴趣是否在增长。</div>
            {decades === null ? (
              <div className="hb-topo-hint">加载中…</div>
            ) : decades.length === 0 ? (
              <div className="hb-topo-hint">暂无行为时间轴数据。</div>
            ) : (
              <div className="hb-topo-driftRow">
                {decades.slice(-6).map(d => (
                  <div key={d.label} className="hb-topo-driftCell" title={d.label}>
                    <div className="hb-topo-driftBar" style={{ height: `${Math.min(100, d.total)}%` }} />
                    <div className="hb-topo-driftLabel">{d.label.slice(2)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      </section>

      {/* 组 4 · 内容篇幅 */}
      <section className="hb-topo-zone">
        <div className="hb-topo-subHead">内容篇幅</div>
        <div className="hb-topo-cardDesc">
          你高亮时倾向「随手一句」还是「长篇摘录」？下方是你的块字数分布，绿色条为最常出现的区间。
        </div>
        <div className="hb-topo-lengthStats">
          <div className="hb-topo-lengthStat">
            <div className="hb-topo-lengthStatVal">{lengthData.avgWords}</div>
            <div className="hb-topo-lengthStatLabel">平均字数/块</div>
          </div>
          <div className="hb-topo-lengthStat">
            <div className="hb-topo-lengthStatVal">{lengthData.mostCommonLabel}</div>
            <div className="hb-topo-lengthStatLabel">最常用区间(字)</div>
          </div>
          <div className="hb-topo-lengthStat">
            <div className="hb-topo-lengthStatVal">{lengthData.mostCommonCount}</div>
            <div className="hb-topo-lengthStatLabel">该区间块数</div>
          </div>
        </div>
        <div className="hb-topo-lengthBars">
          {lengthData.buckets.map(b => {
            const max = Math.max(1, ...lengthData.buckets.map(x => x.count))
            const pct = Math.round((b.count / max) * 100)
            const isCommon = b.label === lengthData.mostCommonLabel
            return (
              <div key={b.label} className="hb-topo-lengthBarItem">
                <div className="hb-topo-lengthBarWrap">
                  <div
                    className={`hb-topo-lengthBar${isCommon ? ' hb-topo-lengthBar--common' : ''}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <div className="hb-topo-lengthBarLabel">{b.label}</div>
                <div className="hb-topo-lengthBarCount">{b.count}</div>
              </div>
            )
          })}
        </div>
      </section>
      </>)}

      {/* 页脚 · 快捷跳转（导航不是内容，不进折叠区） */}
      <section className="hb-topo-zone">
        <div className="hb-topo-zoneHead">快捷跳转</div>
        <div className="hb-topo-card hb-topo-card--small hb-topo-card--flush">
          <div className="hb-topo-jumpRow">
            <button className="hb-topo-jumpBtn" onClick={() => jump('open-health-center')}>专业画像</button>
            <button className="hb-topo-jumpBtn" onClick={() => jump('open-time-archive')}>时光档案</button>
            <button className="hb-topo-jumpBtn" onClick={() => jump('open-stream-strata')}>溪流地层</button>
            <button className="hb-topo-jumpBtn" onClick={() => jump('open-stats')}>统计总览</button>
          </div>
        </div>
      </section>
    </div>
  )
}

function TopicDetailPanel({ blocks, onJump }: { blocks: HighlightBlock[]; onJump: (cmd: string) => void }): JSX.Element {
  return (
    <div className="hb-topo-detail">
      <div className="hb-topo-detailHead">
        <span>该主题下 {blocks.length} 条</span>
        <button className="hb-topo-miniBtn" onClick={() => onJump('open-stats')}>去统计视图</button>
      </div>
      <div className="hb-topo-detailList">
        {blocks.slice(0, 8).map(b => (
          <div key={b.id} className="hb-topo-detailItem">
            <div className="hb-topo-detailTitle">{blockTitle(b)}</div>
            <div className="hb-topo-detailMeta">
              <span>{b.fileName}</span>
              <span>· {safeDate(b.createdAt)}</span>
              {b.copiedCount > 0 && <span>· 复制 {b.copiedCount}</span>}
              {b.referenceCount > 0 && <span>· 被引 {b.referenceCount}</span>}
            </div>
          </div>
        ))}
        {blocks.length > 8 && <div className="hb-topo-detailMore">+ 还有 {blocks.length - 8} 条</div>}
      </div>
    </div>
  )
}

function commandIdFor(key: string): string {
  const map: Record<string, string> = {
    'open-stats': 'highlight-blocks-open-stats',
    'open-health-center': 'highlight-blocks-open-health-center',
    'open-time-archive': 'highlight-blocks-open-growth-trajectory',
    'open-stream-strata': 'highlight-blocks-open-stream-strata',
  }
  return map[key] ?? key
}

// 主题名可能含中文/空格/特殊字符，统一转义为可用作 DOM id 的安全串
function cssEscape(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_')
}
