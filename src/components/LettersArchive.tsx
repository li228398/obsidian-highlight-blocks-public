import React, { useEffect, useState } from 'react'
import { getTimeLetterService, TimeLetter } from '../services/timeLetterService'

function fmtTime(ts: number): string {
  const d = new Date(ts)
  if (!Number.isFinite(d.getTime())) return '--:--'
  const y = d.getFullYear()
  if (y < 2000 || y > 2100) return '--:--'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' → Date（本地零点），供「看这天」跳转日历 */
function parseKey(k: string): Date {
  const p = k.split('-')
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
}

/** 相对今天的中文标签：今天 / 昨天 / N 天前 */
function relLabel(dateKey: string): string {
  const d = parseKey(dateKey)
  const today = new Date()
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const diff = Math.round((b - a) / (24 * 3600 * 1000))
  if (diff <= 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff < 30) return `${diff} 天前`
  return ''
}

/**
 * 阶段 4-c：跨天信件聚合视图（记录 tab「往期来信」时间轴）。
 * - 从 timeLetterService 读取全部有信的日期，倒序分组。
 * - 点分组头展开该日全部来信（含待办完成情况）；点「看这天」把日历下钻切到该日。
 */
export function LettersArchive({
  onSelectDate,
  limit = 30,
}: {
  onSelectDate: (d: Date) => void
  limit?: number
}) {
  const svc = getTimeLetterService()
  const [groups, setGroups] = useState<{ dateKey: string; letters: TimeLetter[] }[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    if (!svc) {
      setLoading(false)
      return
    }
    svc
      .loadAll(limit)
      .then((g) => {
        if (alive) {
          setGroups(g)
          setLoading(false)
        }
      })
      .catch(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (loading) {
    return (
      <div aria-hidden="true">
        <div className="hb-memory-loading-skeleton" style={{ height: 14, marginBottom: 10 }} />
        <div className="hb-memory-loading-skeleton" style={{ height: 14, width: '60%' }} />
      </div>
    )
  }

  if (groups.length === 0) {
    return (
      <div className="hb-ta-empty-inline">
        还没有往期来信。每天在「今日来信」里写下的记录，会按时间在这里汇聚成一条回望的线索。
      </div>
    )
  }

  const days = groups.length
  const total = groups.reduce((s, g) => s + g.letters.length, 0)

  return (
    <div className="hb-gt-letters-arc">
      <div className="hb-gt-letters-arc-sum">
        共 <b>{days}</b> 天 · <b>{total}</b> 封来信（按时间倒序，最多 {limit} 天）
      </div>
      {groups.map((g) => {
        const open = expanded === g.dateKey
        const todoAll = g.letters.reduce((s, l) => s + l.todos.length, 0)
        const todoDone = g.letters.reduce((s, l) => s + l.todos.filter((t) => t.done).length, 0)
        const rel = relLabel(g.dateKey)
        return (
          <div key={g.dateKey} className={'hb-gt-larc-group' + (open ? ' is-open' : '')}>
            <div className="hb-gt-larc-head">
              <button
                type="button"
                className="hb-gt-larc-toggle"
                aria-expanded={open}
                onClick={() => setExpanded(open ? null : g.dateKey)}
              >
                <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                <b>{g.dateKey}</b>
                {rel && <span className="hb-gt-larc-rel">{rel}</span>}
                <span className="hb-gt-larc-meta">
                  {g.letters.length} 封
                  {todoAll > 0 ? ` · 待办 ${todoDone}/${todoAll}` : ''}
                </span>
              </button>
              <button
                type="button"
                className="hb-gt-larc-jump"
                onClick={() => onSelectDate(parseKey(g.dateKey))}
                aria-label={`查看 ${g.dateKey} 的当日下钻`}
              >
                看这天
              </button>
            </div>
            {open && (
              <div className="hb-gt-larc-body">
                {g.letters.map((l) => (
                  <div key={l.id} className={'hb-ta-letter' + (l.pinned ? ' pinned' : '')}>
                    <div className="hb-ta-letter-top">
                      <span className="hb-ta-letter-time">
                        {fmtTime(l.createdAt)}
                        {l.pinned ? <span aria-hidden="true"> · 📌</span> : ''}
                      </span>
                    </div>
                    {l.text && <div className="hb-ta-letter-text">{l.text}</div>}
                    {l.todos.length > 0 && (
                      <ul className="hb-ta-letter-todos">
                        {l.todos.map((t) => (
                          <li key={t.id} className={t.done ? 'done' : ''}>
                            <label>
                              <span aria-hidden="true">{t.done ? '✅' : '⬜'}</span>
                              <span>{t.text}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
