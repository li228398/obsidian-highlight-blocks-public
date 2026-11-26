import React, { useMemo, useState } from 'react'
import { moodTrend7, computeMoodScore } from '../model'
import { MoodLineChart } from '../panelsShared'

/**
 * 💖 心情（首页常驻独立板块）
 *
 * 为什么要拆出来：原先心情被裹在「知识节气」的展开区里（要点开节气才看得到），
 * 而心情打卡是每天都要用的动作，藏在节气看板里等于半隐藏。
 * 现拆为首页独立 section：不依赖节气展开，永远可见。
 *
 * 精简：打卡入口只留本面板一处（原先节气面板顶部横幅 + 节气内部气候块两处重复）。
 * 增强：
 *   - 「心情 → 产出」相关性洞察——哪类心情日写出的卡更健康，给可执行建议。
 *   - 点曲线任意一天即可补记 / 修改那天的心情（以前只能记今天）。
 *   - 明细行补「你 X% 的卡是在某心情日产出的」并标出「高效心情」。
 */
export type MoodPanelProps = {
  pd: any
  stats: any
  todayMood: any
  MOODS: any
  chooseMood: any
  busy: any
  moodClimate: any
  moodQuality: any
}

export function MoodPanel({ fm }: { fm: MoodPanelProps }) {
  const { pd, stats, todayMood, MOODS, chooseMood, busy, moodClimate, moodQuality } = fm
  const moods: any[] = MOODS ?? []
  const quality: any[] = moodQuality ?? []
  const moodOf = (k: string) => moods.find((m: any) => m.key === k)
  const log: any[] = pd?.moodLog ?? []
  const [editDate, setEditDate] = useState<string | null>(null)

  // 总卡片数（所有心情日样本之和），用于「你 X% 的卡是在某心情日产出的」
  const totalCards = useMemo(() => quality.reduce((s: number, q: any) => s + (q.n ?? 0), 0), [quality])

  /**
   * 相关性洞察：对比各心情日的平均健康分。
   * 样本门槛 n≥2 —— 只用 1 张卡就下结论等于噪声，不给建议。
   */
  const insight = useMemo(() => {
    const rows = quality.filter((q: any) => (q.n ?? 0) >= 2).sort((a: any, b: any) => (b.health ?? 0) - (a.health ?? 0))
    if (rows.length < 2) return ''
    const best = rows[0]
    const worst = rows[rows.length - 1]
    const gap = best.health - worst.health
    const lb = moodOf(best.mood)?.label ?? best.mood
    const lw = moodOf(worst.mood)?.label ?? worst.mood
    if (gap < 3) return '心情与产出质量关联不明显——写得好坏更取决于流程，而不是当时情绪。'
    return `「${lb}」日写出的卡最健康（平均 ${best.health} 分 · ${best.n} 张），比「${lw}」日高 ${gap} 分；想写出好卡，挑「${lb}」时开工。`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality, MOODS])

  // 高效心情：样本 ≥2 且健康分最高者（明细行标「⚡高效」）
  const bestMood = useMemo(() => {
    const rows = quality.filter((q: any) => (q.n ?? 0) >= 2)
    if (!rows.length) return null
    return rows.reduce((a: any, b: any) => ((b.health ?? 0) > (a.health ?? 0) ? b : a)).mood
  }, [quality])

  const bestCards = bestMood ? quality.find((q: any) => q.mood === bestMood)?.n ?? 0 : 0

  return (
    <div className="fm-section fm-section--mood" id="fm-sec-mood">
      <div className="fm-head">
        <div className="fm-badge">💖</div>
        <div>
          <div className="fm-title">心情</div>
          <div className="fm-sub">每日打卡 · 近 30 天起伏 · 心情对产出的影响</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <b style={{ fontSize: '21px', fontFamily: 'var(--fm-serif)', lineHeight: 1 }}>{computeMoodScore(log)}</b>
          <span style={{ fontSize: 10, opacity: 0.6, whiteSpace: 'nowrap' }}>近 30 天平均分</span>
        </div>
      </div>

      {/* 打卡：全插件唯一的心情入口（记今天） */}
      <div
        className="fm-mood-pick"
        style={{
          display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
          padding: '10px 12px', borderRadius: '12px', marginBottom: '10px',
          background: 'linear-gradient(135deg, color-mix(in srgb, var(--interactive-accent) 16%, transparent), color-mix(in srgb, var(--color-purple, var(--interactive-accent)) 12%, transparent))',
          border: '1px solid var(--background-modifier-border)',
        }}
      >
        <div style={{ fontSize: '32px', lineHeight: 1 }}>{todayMood ? moodOf(todayMood)?.emoji : '🙂'}</div>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '14px' }}>{todayMood ? '今日心情 · ' + (moodOf(todayMood)?.label ?? '') : '今天还没记录心情'}</div>
          <div style={{ fontSize: 11, opacity: 0.75 }}>
            连续 {stats?.moodStreak ?? 0} 天 · 累计 {stats?.moodDays ?? 0} 天{todayMood ? ' · 点下方表情可修改' : ' · 选一个开始今天'}
          </div>
          <div style={{ display: 'flex', gap: 3, marginTop: '5px' }}>
            {moodTrend7(log).map((mk: string | null, i: number) => {
              const md = mk ? moodOf(mk) : undefined
              return <span key={i} title={md ? md.label : '未记录'} style={{ fontSize: '14px', opacity: md ? 1 : 0.3 }}>{md ? md.emoji : '·'}</span>
            })}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignSelf: 'flex-start' }}>
          {moods.map((m: any) => {
            const active = todayMood === m.key
            return (
              <button
                key={m.key}
                className={'fm-mood-btn' + (active ? ' on' : '')}
                title={m.label + '（每日 1 次，可修改）'}
                disabled={busy}
                onClick={() => chooseMood(m.key)}
              >
                <span style={{ fontSize: '16px', lineHeight: 1 }}>{m.emoji}</span>
                <span style={{ fontSize: 10 }}>{m.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 近 30 天起伏：点曲线任意一天可补记 / 修改那天的心情 */}
      <MoodLineChart log={log} onPickDate={setEditDate} />
      {editDate ? (
        <div
          style={{
            marginTop: '6px', padding: '7px 9px', borderRadius: 8,
            background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)',
            display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 12, opacity: 0.85 }}>给 <b>{editDate.slice(5)}</b> 记心情：</span>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {moods.map((m: any) => (
              <button key={m.key} className="fm-mood-btn" disabled={busy}
                onClick={() => { chooseMood(m.key, editDate); setEditDate(null) }}>
                <span style={{ fontSize: '15px', lineHeight: 1 }}>{m.emoji}</span>
                <span style={{ fontSize: 10 }}>{m.label}</span>
              </button>
            ))}
          </div>
          <button className="fm-mood-btn" disabled={busy} title="取消"
            onClick={() => setEditDate(null)} style={{ marginLeft: 'auto' }}>
            <span style={{ fontSize: 10, opacity: 0.7 }}>✕</span>
          </button>
        </div>
      ) : (
        log.length > 0 && (
          <div style={{ fontSize: 10, opacity: 0.5, marginTop: 2, textAlign: 'center' }}>
            点曲线任意一天可补记 / 修改那天的心情
          </div>
        )
      )}

      {log.length > 0 && moodClimate && (
        <div style={{ marginTop: '6px', padding: '7px 9px', borderRadius: 8, background: 'color-mix(in srgb, var(--interactive-accent) 12%, var(--background-secondary))', border: '1px solid var(--background-modifier-border)', fontSize: 12 }}>
          {moodClimate.toneEmoji} 近 30 天<b>{moodClimate.tone}</b>：积极 {moodClimate.positive} 天 / 低落 {moodClimate.negative} 天 · {moodClimate.trendWord}
        </div>
      )}

      {/* 心情 → 产出质量：洞察 + 明细 */}
      <div className="fm-subhead" style={{ marginTop: '12px' }}>🧭 心情 → 产出质量</div>
      {quality.length === 0 ? (
        <div className="fm-empty" style={{ fontSize: 12, opacity: 0.6 }}>记录心情后，这里会显示「哪类心情日」产出的卡片更健康、更有价值</div>
      ) : (
        <>
          {insight && (
            <div style={{ fontSize: 12, lineHeight: 1.5, padding: '7px 9px', borderRadius: 8, marginBottom: '6px', background: 'color-mix(in srgb, var(--color-blue, var(--interactive-accent)) 14%, var(--background-secondary))', border: '1px solid var(--background-modifier-border)' }}>
              💡 {insight}
            </div>
          )}
          {totalCards > 0 && bestMood && (
            <div style={{ fontSize: 11, opacity: 0.72, marginBottom: '5px' }}>
              你 <b>{Math.round((bestCards / totalCards) * 100)}%</b> 的卡是在「{moodOf(bestMood)?.label ?? bestMood}」日产出的
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {quality.map((q: any, idx: number) => {
              const md = moodOf(q.mood)
              const isBest = q.mood === bestMood
              return (
                <div key={q.mood} style={{
                  display: 'flex', gap: '10px', alignItems: 'center', fontSize: 12,
                  padding: '5px 0', flexWrap: 'wrap',
                  borderTop: idx === 0 ? 'none' : '1px solid var(--background-modifier-border)',
                }}>
                  <span style={{ fontSize: 14, width: 20, flex: '0 0 auto' }}>{md ? md.emoji : '·'}</span>
                  <span style={{ minWidth: 44, flex: '0 0 auto' }}>{md ? md.label : q.mood}</span>
                  <span style={{ minWidth: 46, opacity: 0.7, flex: '0 0 auto' }}>{q.n} 张</span>
                  <span style={{ minWidth: 56, flex: '0 0 auto' }}>健康 <b>{q.health}</b></span>
                  <span style={{ minWidth: 56, flex: '0 0 auto' }}>估值 <b>{q.val}</b></span>
                  {isBest && (
                    <span style={{
                      marginLeft: 'auto', fontSize: 10, fontWeight: 700, color: 'var(--text-on-accent)',
                      background: 'var(--interactive-accent)', borderRadius: '999px', padding: '1px 7px',
                    }}>⚡高效</span>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
