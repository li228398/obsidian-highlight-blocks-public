import React, { useEffect, useState } from 'react'
import { Notice } from 'obsidian'
import { getTimeLetterService, buildTodayTodos, TimeLetter, TimeLetterTodo } from '../services/timeLetterService'

function fmtTime(ts: number): string {
  const d = new Date(ts)
  if (!Number.isFinite(d.getTime())) return '--:--'
  const y = d.getFullYear()
  if (y < 2000 || y > 2100) return '--:--'
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function dayKeyNow(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 基于插件已有数据生成今日智能待做（零 AI） */
function genTodayTodos(plugin: any): TimeLetterTodo[] {
  const blocks = Array.isArray(plugin?.blocks) ? plugin.blocks : []
  const now = new Date()
  // 牧场待分流：改从知识田野同步过来的口径读（fmPendingDispatchIds）。
  // 此前这里硬编码 0（原 getPastureData 是幽灵分支），导致「牧场待分流 N 张」永远显示 0。
  // 未打开过知识田野视图时同步值还不存在，先按 0 参与推荐，不误导。
  const pendPasture = Array.isArray((plugin as any)?.fmPendingDispatchIds)
    ? (plugin as any).fmPendingDispatchIds.length
    : 0
  const lowMood = false
  return buildTodayTodos(blocks, {
    pendPasture,
    lowMood,
    weekday: now.getDay(),
    isMonthStart: now.getDate() <= 3,
  })
}

/**
 * 今日来信面板（从时光档案搬入统一主视图）。
 * 零 AI 生成「今日待做」，也可手写「写给时间的信」存到 data/time-letters/。
 */
export function LettersPanel({ plugin }: { plugin: any }) {
  const svc = getTimeLetterService()
  const [letters, setLetters] = useState<TimeLetter[]>([])
  const [text, setText] = useState('')
  const [draftTodos, setDraftTodos] = useState<TimeLetterTodo[]>([])
  const [showTodos, setShowTodos] = useState(false)
  const [busy, setBusy] = useState(false)
  const maxPerDay = svc?.getMaxPerDay() ?? 10
  const maxText = svc?.getMaxTextLen() ?? 500
  const dateKey = dayKeyNow()

  const reload = () => {
    if (!svc) return
    svc.loadDay(dateKey).then(setLetters)
  }
  useEffect(reload, [dateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const full = letters.length >= maxPerDay

  const genTodos = () => setDraftTodos(genTodayTodos(plugin))

  const send = async () => {
    if (!svc || busy) return
    if (!text.trim() && draftTodos.length === 0) {
      new Notice('写点今日信息，或先生成智能待做再寄出')
      return
    }
    setBusy(true)
    try {
      const l = await svc.addLetter({ text: text.trim(), todos: draftTodos, dateKey })
      if (!l) {
        new Notice(`今日来信已满 ${maxPerDay} 封，无法再寄`)
      } else {
        setText('')
        setDraftTodos([])
        setShowTodos(false)
        reload()
      }
    } catch (err) {
      new Notice('寄信失败：' + String((err as any)?.message || err))
    } finally {
      setBusy(false)
    }
  }

  const toggleTodo = async (lid: string, tid: string, done: boolean) => {
    if (!svc) return
    const letter = letters.find((l) => l.id === lid)
    if (!letter) return
    const todos = letter.todos.map((t) => (t.id === tid ? { ...t, done } : t))
    await svc.updateLetter(dateKey, lid, { todos })
    reload()
  }

  const togglePin = async (lid: string, pinned: boolean) => {
    if (!svc) return
    await svc.updateLetter(dateKey, lid, { pinned })
    reload()
  }

  const del = async (lid: string) => {
    if (!svc) return
    await svc.removeLetter(dateKey, lid)
    reload()
  }

  const jump = (target: string, type: 'command' | 'block') => {
    if (type === 'command') plugin?.app?.commands?.executeCommandById?.(target)
    else plugin?.openFileAtLine?.()
  }

  return (
    <div className="hb-ta-letters">
      <div className="hb-ta-letter-compose">
        <div className="hb-ta-compose-head">
          <span><span aria-hidden="true">✉️</span> 写一封今日来信</span>
          <span className="hb-ta-count">
            {letters.length}/{maxPerDay}
          </span>
        </div>
        <textarea
          className="hb-ta-compose-input"
          placeholder="记录今日的信息、灵感或心情…"
          value={text}
          maxLength={maxText}
          rows={3}
          onChange={(e) => setText(e.target.value)}
        />
        {showTodos && (
          <ul className="hb-ta-draft-todos">
            {draftTodos.length === 0 && <li className="hb-ta-draft-empty">点击「智能推荐」生成今日待做</li>}
            {draftTodos.map((t) => (
              <li key={t.id}>{t.text}</li>
            ))}
          </ul>
        )}
        <div className="hb-ta-compose-actions">
          <button
            className="hb-ta-mini-btn"
            onClick={() => {
              setShowTodos((v) => !v)
              if (!showTodos && draftTodos.length === 0) genTodos()
            }}
          >
            <span aria-hidden="true">💡</span> 智能推荐今日待做
          </button>
          <button className="hb-ta-mini-btn primary" disabled={full || busy} onClick={send}>
            {full ? '今日已满' : '寄出'}
          </button>
        </div>
      </div>

      <div className="hb-ta-letter-list">
        {letters.length === 0 && (
          <div className="hb-ta-empty-inline">
            今天还没有来信。写下今日信息，或让系统基于你的高亮数据智能推荐几件待做。
          </div>
        )}
        {letters.map((l) => (
          <div key={l.id} className={'hb-ta-letter' + (l.pinned ? ' pinned' : '')}>
            <div className="hb-ta-letter-top">
              <span className="hb-ta-letter-time">
                {fmtTime(l.createdAt)}
                {l.pinned ? <span aria-hidden="true"> · 📌</span> : ''}
              </span>
              <span className="hb-ta-letter-ops">
                <button className="hb-ta-link" onClick={() => togglePin(l.id, !l.pinned)}>
                  {l.pinned ? '取消置顶' : '置顶'}
                </button>
                <button className="hb-ta-link danger" onClick={() => del(l.id)}>
                  删除
                </button>
              </span>
            </div>
            {l.text && <div className="hb-ta-letter-text">{l.text}</div>}
            {l.todos.length > 0 && (
              <ul className="hb-ta-letter-todos">
                {l.todos.map((t) => (
                  <li key={t.id} className={t.done ? 'done' : ''}>
                    <label>
                      <input
                        type="checkbox"
                        checked={t.done}
                        onChange={(e) => toggleTodo(l.id, t.id, e.target.checked)}
                      />
                      <span>{t.text}</span>
                    </label>
                    {t.jump && (
                      <button className="hb-ta-link" onClick={() => jump(t.jump!.target, t.jump!.type)}>
                        去做 →
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
