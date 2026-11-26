import React, { useMemo, useState } from 'react'
import type { HighlightBlock, DeletedBlockRecord } from '../../../../types.ts'
import type { CacheData } from '../types'
import { buildTownArchive, sliceArchiveMonths, formatArchiveDate } from '../utils/townArchive'

/**
 * 🏛️ 小镇档案（2026-11-10）：常驻在档案页，不用点开就能看。
 *
 * 「可回看」两处：
 *  - 时间范围 3 / 6 / 12 个月切换，看全镇不同长度的增长节奏
 *  - 编年史默认露最近 6 条，展开可看全部（含建镇、历次体检、居民搬离）
 * 「不导出」= 面板本身没有任何导出按钮（页面 ⋯ 菜单里原有的「导出小镇档案」保持不动）。
 *
 * 不新增持久化：历史直接用 cache.healthSnapshots（每次重算留下的体检快照），
 * 增长曲线从块自带 createdAt / lastModifiedAt 现算。样式复用社区档案的 hb-arc-* 通用类。
 */
interface Props {
  blocks: HighlightBlock[]
  cache: CacheData
  deletedBlocks: DeletedBlockRecord[]
}

const RANGES = [3, 6, 12] as const

const Bars: React.FC<{ values: number[]; labels: string[] }> = ({ values, labels }) => {
  const max = Math.max(...values, 1)
  return (
    <div className="hb-arc-bars" role="img" aria-label={labels.map((l, i) => `${l} 新增 ${values[i]} 位`).join('、')}>
      {values.map((v, i) => (
        <div key={i} className="hb-arc-bar-col" title={`${labels[i]}：新增 ${v} 位`}>
          <div className="hb-arc-bar-track">
            <div className="hb-arc-bar-fill" style={{ height: v > 0 ? `${Math.max(10, v / max * 100)}%` : 0 }} />
          </div>
          <div className="hb-arc-bar-label">{labels[i]}</div>
        </div>
      ))}
    </div>
  )
}

const DistBar: React.FC<{ label: string; value: number; max?: number; suffix?: string }> = ({ label, value, max = 100, suffix = '' }) => (
  <div className="hb-arc-dist-row">
    <span className="hb-arc-dist-label">{label}</span>
    <div className="hb-arc-dist-track">
      <div className="hb-arc-dist-fill" style={{ width: `${Math.max(0, Math.min(100, value / (max || 1) * 100))}%` }} />
    </div>
    <span className="hb-arc-dist-num">{value}{suffix}</span>
  </div>
)

const Delta: React.FC<{ value: number | null; unit?: string }> = ({ value, unit = '' }) => {
  if (value === null) return <span className="hb-arc-delta is-na">快照不足</span>
  if (value === 0) return <span className="hb-arc-delta">— 持平</span>
  return <span className={`hb-arc-delta ${value > 0 ? 'is-up' : 'is-down'}`}>{value > 0 ? '↑' : '↓'} {Math.abs(value)}{unit}</span>
}

export const TownArchivePanel: React.FC<Props> = ({ blocks, cache, deletedBlocks }) => {
  const [range, setRange] = useState<number>(12)
  const archive = useMemo(
    () => buildTownArchive({ blocks, cache, deletedBlocks }),
    [blocks, cache, deletedBlocks],
  )
  const window = useMemo(() => sliceArchiveMonths(archive, range), [archive, range])

  const milestones = [
    { label: '建镇', value: archive.foundedAt ? formatArchiveDate(archive.foundedAt) : '—', detail: `至今 ${archive.townDays} 天` },
    { label: '社区', value: `${cache.communityCount || 0} 个`, detail: '按主题划分的住处' },
    { label: '体检快照', value: `${archive.snapshots.length} 次`, detail: '重算时自动留存，最多约 11 条' },
    { label: '学院荣誉', value: `${(cache.honorWall || []).length} 枚`, detail: '已点亮的徽章' },
  ]

  if (blocks.length === 0) {
    return (
      <div className="hb-rococo-panel" style={{ marginBottom: 20, padding: '18px 16px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>🏛️ 小镇还没有档案</div>
        <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)', lineHeight: 1.6 }}>
          有第一位居民后，这里会常驻一份可回看的小镇档案。
        </div>
      </div>
    )
  }

  return (
    <div style={{ marginBottom: 20 }}>
      <h3 className="hb-rococo-section-title">
        <span className="ico">🏛️</span>
        <span className="txt">小镇档案</span>
        <span className="hint">常驻 · 可回看 · 不导出</span>
      </h3>

      {/* 回看范围 */}
      <div className="hb-arc-switch">
        <span className="hb-arc-range-label">回看</span>
        {RANGES.map(n => (
          <div
            key={n}
            className={`hb-arc-chip ${range === n ? 'is-active' : ''}`}
            role="button"
            tabIndex={0}
            aria-pressed={range === n}
            onClick={() => setRange(n)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRange(n) } }}
          >近 {n} 个月</div>
        ))}
      </div>

      {/* 卡 1：镇情概况 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-arc-head">
          <span className="hb-arc-name">🌸 全镇镇情</span>
          <span className="hb-arc-sub">{cache.weatherEmoji || ''} {cache.weatherName || ''} · {cache.population || blocks.length} 位居民</span>
        </div>
        <div className="hb-arc-nums">
          <span>平均心情 <b>{cache.overallHealth}</b> <Delta value={archive.healthDelta} /></span>
          <span>完整度 <b>{cache.completeness}%</b></span>
          <span>标签覆盖 <b>{cache.tagCoverage}%</b></span>
          <span>平均评分 <b>{cache.ratingAvg}</b></span>
        </div>
        <div className="hb-arc-nums" style={{ marginTop: 6 }}>
          <span>人口变化 <Delta value={archive.populationDelta} unit=" 位" /></span>
          <span>平均镇龄 <b>{cache.avgAge} 天</b></span>
          <span>平均字数 <b>{cache.avgWordCount}</b></span>
        </div>
        <div className="hb-rococo-row-label" style={{ marginTop: 10 }}>健康构成</div>
        <DistBar label="完整度" value={cache.completeness} suffix="%" />
        <DistBar label="标签覆盖" value={cache.tagCoverage} suffix="%" />
        <DistBar label="优质居民" value={cache.excellentCount || 0} max={Math.max(cache.population || 1, 1)} suffix=" 位" />
        <DistBar label="无家可归" value={cache.homelessCount || 0} max={Math.max(cache.population || 1, 1)} suffix=" 位" />
        <div className="hb-arc-note">心情 / 人口变化取最近两次体检快照之差；快照不足两条时显示「快照不足」，不编造趋势。</div>
      </div>

      {/* 卡 2：增长时间轴 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-rococo-row-label">近 {range} 个月 · 每月新增居民</div>
        {archive.hasTimeline
          ? <Bars values={window.monthlyNew} labels={window.labels} />
          : <div className="hb-arc-empty">居民没有可用的创建时间，画不出增长曲线。</div>}
        <div className="hb-arc-milestones">
          {milestones.map(m => (
            <div key={m.label} className="hb-arc-milestone">
              <div className="hb-arc-m-label">{m.label}</div>
              <div className="hb-arc-m-value">{m.value}</div>
              <div className="hb-arc-m-detail" title={m.detail}>{m.detail}</div>
            </div>
          ))}
        </div>
        <div className="hb-arc-note">按块自带的创建时间现算，不存每日快照；补标签 / 改评分不会改写建镇日。近 {range} 月共有 {window.monthlyActive.reduce((s, n) => s + n, 0)} 次动过。</div>
      </div>

      {/* 卡 3：心情轨迹 + 编年史 */}
      <div className="hb-rococo-panel hb-arc-card">
        <div className="hb-rococo-row-label">心情轨迹 · 历次体检快照</div>
        {archive.snapshots.length === 0 ? (
          <div className="hb-arc-empty">还没有体检快照，重算一次小镇数据后就会留下第一条。</div>
        ) : (
          <>
            <Bars values={archive.snapshots.map(s => s.health)} labels={archive.snapshots.map(s => s.date.slice(5))} />
            <div className="hb-arc-snapshot-list">
              {archive.snapshots.slice(-3).reverse().map((s, i) => (
                <div key={s.date + i} className="hb-arc-snapshot-row">
                  <span>{s.date}</span>
                  <span>心情 {s.health}</span>
                  <span>{s.population} 位</span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="hb-rococo-row-label" style={{ marginTop: 12 }}>小镇编年史</div>
        {archive.chronicle.length === 0 ? (
          <div className="hb-arc-empty">还没有可写进编年史的事件。</div>
        ) : (
          <>
            <div className="hb-arc-chronicle">
              {archive.chronicle.slice(-6).reverse().map((e, i) => (
                <div key={e.ts + '-' + i} className="hb-arc-chronicle-row">
                  <span className="hb-arc-chronicle-emoji">{e.emoji}</span>
                  <span className="hb-arc-chronicle-main">
                    <span className="hb-arc-chronicle-title">{e.title}</span>
                    <span className="hb-arc-chronicle-desc" title={e.desc}>{e.desc}</span>
                  </span>
                  <span className="hb-arc-chronicle-date">{e.ts ? formatArchiveDate(e.ts).slice(5) : ''}</span>
                </div>
              ))}
            </div>
            {archive.chronicle.length > 6 && (
              <details className="hb-arc-chronicle-more">
                <summary>展开全部 {archive.chronicle.length} 条</summary>
                <div className="hb-arc-chronicle">
                  {archive.chronicle.map((e, i) => (
                    <div key={e.ts + '-all-' + i} className="hb-arc-chronicle-row">
                      <span className="hb-arc-chronicle-emoji">{e.emoji}</span>
                      <span className="hb-arc-chronicle-main">
                        <span className="hb-arc-chronicle-title">{e.title}</span>
                        <span className="hb-arc-chronicle-desc" title={e.desc}>{e.desc}</span>
                      </span>
                      <span className="hb-arc-chronicle-date">{e.ts ? formatArchiveDate(e.ts) : ''}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default TownArchivePanel
