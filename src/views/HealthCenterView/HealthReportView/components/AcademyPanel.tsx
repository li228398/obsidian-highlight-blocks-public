import { stripTagNamespace } from '../../../../core/tagNamespace'
import React, { useMemo, useState } from 'react'
import type { HighlightBlock } from '../../../../types.ts'
import { computeTopicStats, getDegreeIcon } from '../../../../core/academyStats'
import type { TopicStat } from '../../../../core/academyStats'
import { getDominantDomain, getSubjectBadge, suggestLearningPaths } from '../utils/tags'
import {
  buildAcademyTagTree, computeTagDistribution, computeDomainTimeline,
} from '../utils/academyInsights'
import type { AcademyTagNode, DomainTrend } from '../utils/academyInsights'

/**
 * 🎓 学院页（2026-11-09 S4 第一刀 → 2026-11-10 加厚）
 *
 * 为什么学院必须和社区长得不一样：一个块只有一个 theme（社区 = 单值归属，互斥、能数人头），
 * 但可以有多个 tags 且 tags 用 '/' 表达任意深度层级（学院 = 多值 + 层级，重叠、要树下钻）。
 *
 * S4 把学院压成「一页一条主列表」时，把标签层级压成了 1.5 层（只显示一级专业 + 前 6 个子标签）。
 * 这一版把层级、分布、时间变化补回来，但**不新增顶层区块**：
 *  - 「领域趋势」→ 换成「时间变化」（近 6 月按月分桶 + 兴衰判断）
 *  - 「荣誉」→ 并进新增的「标签分布」
 *  - 层级树不做成第二棵顶层树，而是嵌进专业主页的「培养方向」，点一次下钻一层
 *  - 仍然零持久化、零每日快照，全部从块自带的 tags / createdAt 现算
 *
 * 口径：所有 count 一律按「块」去重（同块同根多标签只算 1 人），与 computeTopicStats 一致。
 */
export interface AcademyPanelProps {
  blocks: HighlightBlock[]
  /** 打开某位居民所在的笔记（与 handleVisitResident 同源） */
  onOpenResident: (block: HighlightBlock) => void
}

/** 院系列表默认只露前 8 个专业，其余折叠 —— 一屏能扫完，不制造长滚动 */
const FIRST_BATCH = 8

/** 行容器：用 div + role=button，避开 Obsidian 对原生 button 写死的 30px 高度 */
const Row: React.FC<{
  className?: string
  onClick?: () => void
  title?: string
  ariaExpanded?: boolean
  children: React.ReactNode
}> = ({ className = '', onClick, title, ariaExpanded, children }) => {
  const interactive = typeof onClick === 'function'
  return (
    <div
      className={`hb-rococo-row ${className}`.trim()}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-expanded={ariaExpanded}
      title={title}
      onClick={onClick}
      onKeyDown={interactive ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick!() }
      } : undefined}
    >{children}</div>
  )
}

const TREND_LABEL: Record<DomainTrend, string> = {
  rising: '↑ 升温', falling: '↓ 放缓', steady: '— 平稳', dormant: '🍂 沉寂', new: '🌱 新开',
}

/** 迷你柱：纯 CSS 高度，不引图表库；窄屏由容器 flexWrap 换到下一行 */
const MiniBars: React.FC<{ values: number[]; labels: string[] }> = ({ values, labels }) => {
  const max = Math.max(...values, 1)
  return (
    <div className="hb-acad-bars" role="img" aria-label={labels.map((l, i) => `${l} 新增 ${values[i]} 位`).join('、')}>
      {values.map((v, i) => (
        <div key={i} className="hb-acad-bar-col" title={`${labels[i]}：新增 ${v} 位`}>
          <div className="hb-acad-bar-track">
            <div className="hb-acad-bar-fill" style={{ height: v > 0 ? `${Math.max(10, v / max * 100)}%` : 0 }} />
          </div>
          <div className="hb-acad-bar-label">{labels[i]}</div>
        </div>
      ))}
    </div>
  )
}

/** 分布条：一行 = 标签 + 条 + 数字 */
const DistBar: React.FC<{ label: string; value: number; max: number; suffix?: string }> = ({ label, value, max, suffix = '' }) => (
  <div className="hb-acad-dist-row">
    <span className="hb-acad-dist-label" title={label}>{label}</span>
    <div className="hb-acad-dist-track">
      <div className="hb-acad-dist-fill" style={{ width: `${max > 0 ? Math.min(100, value / max * 100) : 0}%` }} />
    </div>
    <span className="hb-acad-dist-num">{value}{suffix}</span>
  </div>
)

/**
 * 标签层级逐级下钻：一次只露当前层，点一层展开下一层。
 * 不整棵树铺开 —— 三层以上标签在窄 pane 里必然横向溢出，逐级下钻也是触摸端能用的路径。
 */
const TagTreeBranch: React.FC<{ node: AcademyTagNode }> = ({ node }) => {
  const [open, setOpen] = useState<string | null>(null)
  if (node.children.length === 0) return null
  const toggle = (path: string) => setOpen(open === path ? null : path)
  return (
    <div className="hb-acad-tree">
      {node.children.map(child => (
        <div key={child.path}>
          <div
            className={`hb-acad-tree-row ${open === child.path ? 'is-open' : ''}`}
            role="button"
            tabIndex={0}
            aria-expanded={open === child.path}
            title={`${child.path} · ${child.count} 位居民`}
            onClick={() => toggle(child.path)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(child.path) } }}
          >
            <span className="hb-acad-tree-name">{child.name}</span>
            <span className="hb-acad-tree-count">{child.count} 位</span>
            <span className="hb-acad-tree-chev">{child.children.length > 0 ? (open === child.path ? '▾' : '›') : ''}</span>
          </div>
          {open === child.path && child.children.length > 0 && <TagTreeBranch node={child} />}
        </div>
      ))}
    </div>
  )
}

export const AcademyPanel: React.FC<AcademyPanelProps> = ({ blocks, onOpenResident }) => {
  const [openTopic, setOpenTopic] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  // 口径只算一次：院系列表 / 荣誉墙 / 概况带全部复用这份结果
  const topicStats = useMemo(() => computeTopicStats(blocks), [blocks])

  const overview = useMemo(() => {
    const total = blocks.length
    const tagged = blocks.filter(b => (b.tags?.length || 0) > 0).length
    const tagCount = new Set(blocks.flatMap(b => b.tags || [])).size
    const avgTags = total > 0
      ? Math.round((blocks.reduce((s, b) => s + (b.tags?.length || 0), 0) / total) * 10) / 10
      : 0
    return {
      total,
      tagCount,
      avgTags,
      coverage: total > 0 ? Math.round((tagged / total) * 100) : 0,
      majors: topicStats.length,
    }
  }, [blocks, topicStats])

  const dominant = useMemo(() => getDominantDomain(blocks), [blocks])
  const paths = useMemo(() => suggestLearningPaths(blocks, 3), [blocks])

  // 2026-11-10：层级 / 分布 / 时间变化，三份都只读块自带字段，零持久化
  const tree = useMemo(() => buildAcademyTagTree(blocks), [blocks])
  const distribution = useMemo(() => computeTagDistribution(blocks, tree), [blocks, tree])
  const timeline = useMemo(() => computeDomainTimeline(blocks), [blocks])

  const honors = useMemo(() => {
    const list: Array<{ title: string; icon: string }> = []
    topicStats.forEach(t => {
      if (t.count >= 20) list.push({ icon: '👑', title: `${t.name}领域大师` })
      else if (t.count >= 10) list.push({ icon: '🎓', title: `${t.name}领域专家` })
      else if (t.count >= 5) list.push({ icon: '🔍', title: `${t.name}领域探索者` })
    })
    if (topicStats.length >= 5) list.push({ icon: '🌟', title: '通才' })
    else if (topicStats.length >= 3) list.push({ icon: '📚', title: '博学家' })
    if (overview.coverage >= 80) list.push({ icon: '🏷️', title: '标签达人' })
    return list
  }, [topicStats, overview.coverage])

  // ── 空态：一块地也没有，别给一堆 0 的仪表 ──
  if (topicStats.length === 0) {
    return (
      <div className="hb-rococo-panel" style={{ marginBottom: 20, padding: '18px 16px' }}>
        <div style={{ fontSize: 13, color: 'var(--hb-rococo-plum-ink)', fontWeight: 600, marginBottom: 6 }}>🎓 学院还没有开课</div>
        <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)', lineHeight: 1.6 }}>
          给居民的高亮块打上「领域/方向」两级标签，学院才会按方向把他们分进不同院系。
        </div>
      </div>
    )
  }

  const visible = showAll ? topicStats : topicStats.slice(0, FIRST_BATCH)

  return (
    <div style={{ marginBottom: 20 }}>
      {/* ── 概况带：一行数字 + 一句结论，替代原来三张彩色统计瓦片 ── */}
      <div className="hb-rococo-panel" style={{ marginBottom: 12, padding: '12px 14px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 12, color: 'var(--hb-rococo-plum-ink)' }}>
          <span><b style={{ fontSize: 14 }}>{overview.majors}</b> 个专业</span>
          <span><b style={{ fontSize: 14 }}>{overview.total}</b> 位居民</span>
          <span><b style={{ fontSize: 14 }}>{overview.tagCount}</b> 个兴趣方向</span>
          <span>平均 <b style={{ fontSize: 14 }}>{overview.avgTags}</b> 个方向/人</span>
          <span>兴趣覆盖 <b style={{ fontSize: 14 }}>{overview.coverage}%</b></span>
        </div>
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--hb-rococo-info)', fontStyle: 'italic' }}>
          {dominant
            ? `「${dominant.name}」是小镇最活跃的方向（${dominant.count} 人）${overview.coverage < 60 ? '，还有不少居民没打标签' : ''}`
            : '还没有足够数据判断小镇的热门方向'}
        </div>
      </div>

      {/* ── 院系列表 ── */}
      <h3 className="hb-rococo-section-title">
        <span className="ico">🏛️</span>
        <span className="txt">院系</span>
        <span className="hint">点一行展开专业主页</span>
      </h3>
      <div className="hb-rococo-list">
        {visible.map((t) => {
          const open = openTopic === t.name
          return (
            <div key={t.name}>
              <Row
                className={open ? 'is-open' : ''}
                ariaExpanded={open}
                title={`${t.name} · ${t.count} 位居民`}
                onClick={() => setOpenTopic(open ? null : t.name)}
              >
                <span className="hb-rococo-row-icon">{t.icon}</span>
                <span className="hb-rococo-row-main">
                  <span className="hb-rococo-row-title">{t.name}</span>
                  <span className="hb-rococo-row-sub">
                    {t.grade} · {t.buildLevel}
                    {t.todayNew > 0 ? ` · 今日 +${t.todayNew}` : ''}
                    {t.subDirs.length > 0 ? ` · ${t.subDirs.slice(0, 2).map(s => s.name).join('、')}` : ''}
                  </span>
                </span>
                <span className="hb-rococo-row-num">{t.count}</span>
                <span className="hb-rococo-row-unit">人</span>
                <span className="hb-rococo-row-chev">›</span>
              </Row>
              {open && <TopicDetail stat={t} blocks={blocks} tree={tree} onOpenResident={onOpenResident} />}
            </div>
          )
        })}
      </div>
      {topicStats.length > FIRST_BATCH && (
        <button
          className="hb-rococo-btn"
          style={{ marginTop: 10, background: 'var(--background-secondary)', color: 'var(--hb-rococo-plum-ink)', border: '1px solid var(--hb-rococo-border-fine)' }}
          onClick={() => setShowAll(!showAll)}
        >{showAll ? `只看前 ${FIRST_BATCH} 个专业` : `展开全部 ${topicStats.length} 个专业`}</button>
      )}

      {/* ── 学习路径：保留，改成列表行 ── */}
      {paths.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h3 className="hb-rococo-section-title">
            <span className="ico">🧭</span>
            <span className="txt">学习路径</span>
            <span className="hint">基于真实标签层级</span>
          </h3>
          <div className="hb-rococo-list">
            {paths.map(p => (
              <Row key={p.domain} className="is-static">
                <span className="hb-rococo-row-icon">{p.emoji}</span>
                <span className="hb-rococo-row-main">
                  <span className="hb-rococo-row-title">{p.title}</span>
                  <span className="hb-rococo-row-sub" style={{ whiteSpace: 'normal' }}>{p.detail}</span>
                </span>
                {p.subTag && <span className="hb-rococo-mini-badge" style={{ flex: '0 0 auto' }}>{p.subTag}</span>}
              </Row>
            ))}
          </div>
        </div>
      )}

      {/* ── 时间变化：近 6 个月各领域新增（替换原「领域趋势」chip 行） ── */}
      <div style={{ marginTop: 18 }}>
        <h3 className="hb-rococo-section-title">
          <span className="ico">📈</span>
          <span className="txt">时间变化</span>
          <span className="hint">近 {timeline.labels.length} 个月 · 按创建月份</span>
        </h3>
        {timeline.series.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--hb-rococo-info)' }}>
            近 {timeline.labels.length} 个月还没有带标签的新居民，或旧数据没有创建时间。
          </div>
        ) : (
          <>
            <div className="hb-rococo-list">
              {timeline.series.slice(0, 5).map(s => (
                <div key={s.name} className="hb-rococo-row is-static hb-acad-time-row">
                  <span className="hb-rococo-row-icon">{getSubjectBadge(s.name).emoji}</span>
                  <span className="hb-rococo-row-main">
                    <span className="hb-rococo-row-title">
                      {s.name}
                      <span className={`hb-acad-trend is-${s.trend}`}>{TREND_LABEL[s.trend]}</span>
                    </span>
                    <span className="hb-rococo-row-sub">
                      半年新增 {s.total} 位 · 本月 {s.counts[s.counts.length - 1]} 位
                    </span>
                  </span>
                  <MiniBars values={s.counts} labels={timeline.labels} />
                </div>
              ))}
            </div>
            {(timeline.rising.length > 0 || timeline.dormant.length > 0) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {timeline.rising.slice(0, 3).map(n => (
                  <span key={'r' + n} className="hb-rococo-mini-badge">🌱 新兴 {n}</span>
                ))}
                {timeline.dormant.slice(0, 3).map(n => (
                  <span key={'d' + n} className="hb-rococo-mini-badge">🍂 沉寂 {n}</span>
                ))}
              </div>
            )}
            <div style={{ fontSize: 10, color: 'var(--hb-rococo-info)', marginTop: 6 }}>
              只按创建月份统计，补标签 / 改评分不会把老领域顶成「本月新兴」；无创建时间的块不计入。
            </div>
          </>
        )}
      </div>

      {/* ── 标签分布 + 荣誉：把「多标签 / 有层级」本身可视化 ── */}
      <div style={{ marginTop: 18 }}>
        <h3 className="hb-rococo-section-title">
          <span className="ico">🏷️</span>
          <span className="txt">标签分布</span>
          <span className="hint">最深 {distribution.maxDepth} 层 · 覆盖 {distribution.coverage}%</span>
        </h3>
        <div className="hb-acad-dist-grid">
          <div className="hb-acad-dist-card">
            <div className="hb-rococo-row-label">每块标签数 · 社区只有 1 个主题，这里可以有多个</div>
            {distribution.perBlock.map(p => (
              <DistBar key={p.label} label={p.label} value={p.count} max={distribution.total} suffix=" 块" />
            ))}
          </div>
          <div className="hb-acad-dist-card">
            <div className="hb-rococo-row-label">标签层级深度 · 至少写到该层的块数</div>
            {distribution.depths.map(d => (
              <DistBar key={d.depth} label={`${d.depth} 层`} value={d.blocks} max={distribution.total} suffix=" 块" />
            ))}
          </div>
        </div>

        {distribution.shares.length > 0 && (
          <div className="hb-acad-dist-card" style={{ marginTop: 8 }}>
            <div className="hb-rococo-row-label">一级领域占比 · 一人可多选，总和可能超过 100%</div>
            {distribution.shares.slice(0, 6).map(s => (
              <DistBar key={s.name} label={s.name} value={s.count} max={distribution.total} suffix={` 位 / ${s.pct}%`} />
            ))}
          </div>
        )}

        {distribution.pairs.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div className="hb-rococo-row-label">最常一起出现的方向 · 多标签才有的关系</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {distribution.pairs.map(p => (
                <span key={p.a + '+' + p.b} className="hb-rococo-mini-badge">🔗 {p.a} × {p.b} · {p.count}</span>
              ))}
            </div>
          </div>
        )}

        {honors.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div className="hb-rococo-row-label">学院荣誉 · 已点亮 {honors.length} 枚</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {honors.map(h => (
                <span key={h.title} className="hb-rococo-mini-badge">{h.icon} {h.title}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** 专业主页：就地展开，替掉原来的 AcademyDetailModal 下钻视图 */
const TopicDetail: React.FC<{
  stat: TopicStat
  blocks: HighlightBlock[]
  tree: AcademyTagNode[]
  onOpenResident: (block: HighlightBlock) => void
}> = ({ stat, blocks, tree, onOpenResident }) => {
  const members = useMemo(
    () => blocks.filter(b => (b.tags || []).some(t => {
      const v = stripTagNamespace(t)
      return v === stat.name || v.startsWith(stat.name + '/')
    })),
    [blocks, stat.name]
  )
  // 院系列表按原始一级标签聚合；层级树保留原始路径。两者同名时挂树，
  // 遇到公共根下沉（树根名被折叠）找不到同名节点就降级回 subDirs chips，不显示错的层级。
  const rootNode = tree.find(n => n.name === stat.name)
  const openByTitle = (title: string) => {
    const hit = members.find(m => (m.title || '未命名居民') === title)
    if (hit) onOpenResident(hit)
  }

  return (
    <div className="hb-rococo-row-body">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        <span className="hb-rococo-mini-badge">👥 在读 {stat.count}</span>
        <span className="hb-rococo-mini-badge">📥 今日招生 +{stat.todayNew}</span>
        <span className="hb-rococo-mini-badge">🏅 学科评估 {stat.grade}</span>
        <span className="hb-rococo-mini-badge">🏗️ {stat.buildLevel}</span>
      </div>

      {rootNode && rootNode.children.length > 0 ? (
        <div style={{ marginBottom: 10 }}>
          <div className="hb-rococo-row-label">
            培养方向 · 点一层展开下一层（{rootNode.children.length} 个方向，可一直下钻）
          </div>
          <TagTreeBranch node={rootNode} />
        </div>
      ) : stat.subDirs.length > 0 ? (
        <div style={{ marginBottom: 10 }}>
          <div className="hb-rococo-row-label">培养方向</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {stat.subDirs.map(s => (
              <span key={s.name} className="hb-rococo-mini-badge">{s.name} · {s.count}</span>
            ))}
          </div>
        </div>
      ) : null}

      {stat.repScholars.length > 0 && (
        <div style={{ marginBottom: stat.coMajors.length > 0 ? 10 : 0 }}>
          <div className="hb-rococo-row-label">代表性学者 · 按深耕数量评定学位</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {stat.repScholars.map(s => (
              <div
                key={s.title}
                className="hb-rococo-link-row"
                role="button"
                tabIndex={0}
                title={`打开「${s.title}」`}
                onClick={() => openByTitle(s.title)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openByTitle(s.title) } }}
              >
                <span style={{ fontSize: 14 }}>{getDegreeIcon(s.degree)}</span>
                <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 600 }}>{s.title}</span>
                <span style={{ flex: '0 0 auto', fontSize: 10, color: 'var(--hb-rococo-info)' }}>{s.degree} · 深耕 {s.count}</span>
                <span style={{ flex: '0 0 auto', fontSize: 11, color: 'var(--hb-rococo-matte-gold)' }}>打开 ↗</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {stat.coMajors.length > 0 && (
        <div>
          <div className="hb-rococo-row-label">热门辅修 · 常与它一起出现的方向</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {stat.coMajors.map(m => (
              <span key={m} className="hb-rococo-mini-badge">🔗 {m}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
