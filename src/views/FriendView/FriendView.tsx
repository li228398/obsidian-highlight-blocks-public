import React, { useCallback, useEffect, useRef, useState } from 'react'
import { App, TFile } from 'obsidian'
import type { HighlightBlock } from '../../types'
import { getBlocksFromCache } from '../../core/storage'
import { assembleContext } from '../../services/friend/context'
import { loadFriendData, pruneMemory, saveFriendData } from '../../services/friend/friendStore'
import {
  GADGET_CATALOG,
  MODE_SWITCH,
  ONBOARD_DONE,
  ONBOARD_OPTS,
  ONBOARD_Q,
  STAGE_LABEL,
  pickVariant,
} from '../../services/friend/persona'
import { chooseOption, closeSession, handleInput, silence, stageOf, startSession } from '../../services/friend/session'
import { scanLongUntouched } from '../../services/friend/veinsLight'
import {
  DEFAULT_MEMORY,
  type FriendContext,
  type FriendData,
  type FriendExit,
  type FriendMemory,
  type FriendMode,
  type FriendOption,
  type FriendPreferences,
  type FriendSession,
} from '../../services/friend/types'

interface FriendViewProps {
  app: App
  plugin: any
  onClose: () => void
}

type OnboardStep = keyof typeof ONBOARD_Q

const FR_CSS = `
.hb-friend{display:flex;flex-direction:column;height:100%;box-sizing:border-box;font-size:13.5px;color:var(--text-normal)}
.hb-friend-inner{display:flex;flex-direction:column;height:100%;max-width:680px;margin:0 auto;width:100%;box-sizing:border-box}

/* 头部：桌面一行，手机自动折成两行（姿态开关独占一行，别把名字挤没） */
.hb-friend-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;background:var(--background-primary);border-bottom:1px solid var(--background-modifier-border)}
.hb-friend-avatar{width:30px;height:30px;border-radius:50%;flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600;background:color-mix(in srgb,var(--interactive-accent) 16%,var(--background-secondary));color:color-mix(in srgb,var(--interactive-accent) 70%,var(--text-normal));border:1px solid color-mix(in srgb,var(--interactive-accent) 26%,transparent)}
.hb-friend-who{display:flex;align-items:baseline;gap:7px;min-width:0}
.hb-friend-name{font-weight:700;font-size:14px}
.hb-friend-stage{font-size:11px;color:var(--text-muted);border:1px solid var(--background-modifier-border);border-radius:999px;padding:1px 7px;white-space:nowrap}
.hb-friend-modes{display:flex;gap:4px;margin-left:auto;background:var(--background-secondary);border-radius:999px;padding:3px}
.hb-friend-mode{border:none;background:transparent;color:var(--text-muted);font-size:12px;line-height:1;padding:7px 12px;border-radius:999px;cursor:pointer;transition:background .15s ease,color .15s ease}
.hb-friend-mode:hover{color:var(--text-normal)}
.hb-friend-mode.is-on{background:var(--background-primary);color:var(--text-normal);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.hb-friend-iconBtn{width:30px;height:30px;padding:0;border:none;background:transparent;color:var(--text-muted);cursor:pointer;border-radius:8px;font-size:15px;line-height:1;flex:0 0 auto}
.hb-friend-iconBtn:hover{background:var(--background-modifier-hover);color:var(--text-normal)}

/* 对话 */
.hb-friend-body{flex:1;overflow-y:auto;padding:16px 14px 10px;display:flex;flex-direction:column;gap:10px;scroll-behavior:smooth}
.hb-friend-line{display:flex;flex-direction:column;gap:6px;animation:hb-friend-rise .18s ease-out}
@keyframes hb-friend-rise{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.hb-friend-line.is-you{align-items:flex-end}
.hb-friend-bubble{max-width:min(82%,520px);padding:9px 12px;border-radius:12px;line-height:1.65;background:var(--background-secondary);border:1px solid var(--background-modifier-border);white-space:pre-wrap;word-break:break-word}
.hb-friend-line.is-you .hb-friend-bubble{background:color-mix(in srgb,var(--interactive-accent) 13%,var(--background-secondary));border-color:transparent}
/* Obsidian 的 button 默认 flex 居中，引用卡必须显式靠左 + 收成内容宽 */
.hb-friend-ref{display:inline-flex;align-items:center;justify-content:flex-start;align-self:flex-start;width:auto;max-width:min(82%,520px);border:1px solid color-mix(in srgb,var(--interactive-accent) 30%,var(--background-modifier-border));background:color-mix(in srgb,var(--interactive-accent) 7%,transparent);border-radius:9px;padding:7px 10px;font-size:12px;line-height:1.4;color:var(--text-normal);cursor:pointer;text-align:left;white-space:normal}
.hb-friend-ref:hover{border-color:var(--interactive-accent)}

/* 选项：文字最多两行，长卡名不截成半个；宽度与气泡对齐 */
.hb-friend-options{display:flex;flex-direction:column;gap:7px;margin:0 0 6px;max-width:min(82%,520px)}
.hb-friend-opt{display:flex;align-items:center;gap:8px;min-height:42px;padding:9px 12px;border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal);font-size:13px;text-align:left;cursor:pointer;transition:border-color .14s ease,background .14s ease}
.hb-friend-opt:hover{border-color:color-mix(in srgb,var(--interactive-accent) 55%,var(--background-modifier-border));background:color-mix(in srgb,var(--interactive-accent) 6%,var(--background-primary))}
.hb-friend-opt:active{background:color-mix(in srgb,var(--interactive-accent) 11%,var(--background-primary))}
/* 退路（换一批 / 不想动 / 改天）不与真动作抢眼 */
.hb-friend-opt.is-weak{min-height:36px;padding:6px 12px;border-color:transparent;background:transparent;box-shadow:none;color:var(--text-muted);font-size:12.5px}
.hb-friend-opt.is-weak:hover{border-color:var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal)}
.hb-friend-opt-label{flex:1;min-width:0;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.hb-friend-opt-hint{flex:0 0 auto;font-size:11px;color:var(--text-muted);font-variant-numeric:tabular-nums}

/* 输入框：只做关键词兜底 */
.hb-friend-inputRow{display:flex;gap:8px;padding:8px 14px;border-top:1px solid var(--background-modifier-border);background:var(--background-primary)}
/* 输入框与发送键要和底色拉开：暗色下 background-secondary 几乎和页面同色（实渲染验过） */
.hb-friend-input{flex:1;min-width:0;height:36px;border-radius:9px;border:1px solid var(--background-modifier-border);background:var(--background-modifier-form-field);color:var(--text-normal);padding:0 10px;font-size:13px}
.hb-friend-input:focus{border-color:var(--interactive-accent)}
.hb-friend-input::placeholder{color:var(--text-faint)}
.hb-friend-input:disabled{opacity:.55;cursor:default}
.hb-friend-send{height:36px;padding:0 14px;border-radius:9px;border:1px solid transparent;background:var(--interactive-accent);color:var(--text-on-accent);font-size:12.5px;font-weight:600;cursor:pointer;flex:0 0 auto}
.hb-friend-send:hover:not(:disabled){background:var(--interactive-accent-hover)}
.hb-friend-send:disabled{opacity:.45;cursor:default}

/* 底部 */
.hb-friend-foot{display:flex;align-items:center;gap:8px;padding:8px 14px 12px;background:var(--background-primary)}
.hb-friend-note{font-size:11.5px;color:var(--text-muted);line-height:1.5;min-width:0}
.hb-friend-footBtn{margin-left:auto;min-height:36px;padding:6px 12px;border-radius:9px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);font-size:12.5px;cursor:pointer;flex:0 0 auto}
.hb-friend-footBtn + .hb-friend-footBtn{margin-left:6px}
.hb-friend-footBtn:hover:not(:disabled){border-color:var(--interactive-accent)}
.hb-friend-footBtn:disabled{opacity:.45;cursor:default}

/* 加载 / 出错 */
.hb-friend-skeleton{padding:6px 0;display:flex;flex-direction:column;gap:10px}
.hb-friend-skLine{height:34px;border-radius:12px;background:linear-gradient(90deg,var(--background-secondary),color-mix(in srgb,var(--background-modifier-border) 55%,var(--background-secondary)),var(--background-secondary));background-size:200% 100%;animation:hb-friend-shimmer 1.1s linear infinite}
@keyframes hb-friend-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
.hb-friend-error{padding:14px;border-radius:12px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);line-height:1.7}
.hb-friend-error pre{margin:8px 0 0;white-space:pre-wrap;word-break:break-all;font-size:11.5px;color:var(--text-muted);max-height:120px;overflow:auto}
.hb-friend-errorBtn{margin-top:10px;min-height:36px;padding:6px 14px;border-radius:9px;border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal);cursor:pointer;font-size:12.5px}
.hb-friend-errorBtn:hover{border-color:var(--interactive-accent)}
.hb-friend-empty{padding:40px 16px;text-align:center;color:var(--text-muted);line-height:2}

/* 回看：占满剩余高度，不做绝对定位（头部换行时不会错位） */
.hb-friend-log{flex:1;min-height:0;display:flex;flex-direction:column;background:var(--background-primary)}
.hb-friend-logHead{display:flex;align-items:center;gap:8px;padding:10px 14px;font-size:12.5px;color:var(--text-muted);border-bottom:1px solid var(--background-modifier-border)}
.hb-friend-logList{flex:1;overflow-y:auto;padding:6px 12px 16px}
.hb-friend-logSearch{display:flex;align-items:center;gap:6px;padding:8px 12px 4px}
.hb-friend-searchInput{flex:1;min-width:0;height:34px;padding:0 10px;border-radius:9px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);font-size:12.5px}
.hb-friend-searchInput:focus{outline:none;border-color:var(--interactive-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--interactive-accent) 22%,transparent)}
.hb-friend-logHit{padding:0 12px 6px;font-size:11.5px;color:var(--text-muted)}
.hb-friend-logHit mark{background:color-mix(in srgb,var(--interactive-accent) 26%,transparent);color:inherit;padding:0 1px;border-radius:2px}
.hb-friend-logRow{display:flex;align-items:center;gap:8px;padding:9px 4px;border-bottom:1px solid var(--background-modifier-border);border-radius:6px}
.hb-friend-logRow:hover{background:var(--background-modifier-hover)}
.hb-friend-logTime{font-size:11px;color:var(--text-muted);font-variant-numeric:tabular-nums;flex:0 0 76px}
.hb-friend-logText{flex:1;min-width:0;font-size:12.5px;line-height:1.5;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.hb-friend-logOutcome{font-size:11px;color:var(--text-muted);flex:0 0 auto}
.hb-friend-logDel{border:none;background:transparent;color:var(--text-muted);cursor:pointer;font-size:12px;padding:2px 4px;border-radius:5px}
.hb-friend-logDel:hover{color:var(--text-error);background:var(--background-modifier-hover)}

/* 键盘可见焦点：统一一条，不逐类补漏 */
.hb-friend-opt:focus-visible,.hb-friend-mode:focus-visible,.hb-friend-footBtn:focus-visible,
.hb-friend-send:focus-visible,.hb-friend-ref:focus-visible,.hb-friend-iconBtn:focus-visible,
.hb-friend-logDel:focus-visible,.hb-friend-errorBtn:focus-visible,.hb-friend-input:focus-visible{
  outline:2px solid var(--interactive-accent);outline-offset:2px
}

/* 口袋道具（P1）：选项变成道具卡；目录常驻、只有 5 件，不做按钮墙 */
.hb-friend-opt.has-gadget{min-height:56px;padding:8px 12px;gap:10px}
.hb-friend-gadgetGlyph{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;background:color-mix(in srgb,var(--interactive-accent) 13%,var(--background-secondary));border:1px solid color-mix(in srgb,var(--interactive-accent) 26%,transparent);color:var(--text-normal)}
.hb-friend-gadgetText{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.hb-friend-gadgetName{font-size:13px;font-weight:600;line-height:1.25}
.hb-friend-gadgetDesc{font-size:11.5px;color:var(--text-muted);line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.hb-friend-pocket{flex:0 0 auto;max-height:230px;overflow-y:auto;padding:10px 14px;background:var(--background-secondary);border-top:1px solid var(--background-modifier-border)}
.hb-friend-pocketHead{font-size:11.5px;color:var(--text-muted);margin-bottom:8px}
.hb-friend-pocketGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.hb-friend-pocketItem{display:flex;align-items:center;gap:8px;min-height:64px;height:auto;padding:10px;border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal);text-align:left;cursor:pointer}
.hb-friend-pocketItem:hover{border-color:var(--interactive-accent)}
.hb-friend-pocketItem:focus-visible,.hb-friend-footBtn.is-on{outline:2px solid var(--interactive-accent);outline-offset:2px}
.hb-friend-footBtn.is-on{color:var(--text-normal);background:var(--background-modifier-hover)}
.hb-friend-foot{flex-wrap:wrap}
@media (max-width:600px){
  .hb-friend-head{padding:8px 12px;gap:8px}
  .hb-friend-name{max-width:8em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .hb-friend-mode{padding:9px 10px;white-space:nowrap}
  .hb-friend-iconBtn{width:40px;height:40px}
  .hb-friend-body{padding:12px 12px 4px}
  .hb-friend-bubble{max-width:90%}
  .hb-friend-options{max-width:100%}
  .hb-friend-opt{min-height:46px;font-size:13.5px}
  .hb-friend-inputRow,.hb-friend-foot{padding:8px 12px}
  .hb-friend-input,.hb-friend-send{height:42px;font-size:16px}
  .hb-friend-footBtn{min-height:40px}
  .hb-friend-opt.has-gadget{min-height:62px}
  .hb-friend-pocketGrid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}
  .hb-friend-pocketItem{min-height:68px}
  .hb-friend-logRow{padding:11px 4px}
}
/* 只有很窄的机器才把姿态开关折到第二行（普通手机一行放得下，别白占 50px 高度） */
@media (max-width:400px){
  .hb-friend-modes{order:3;width:100%;margin-left:0;justify-content:space-between}
  .hb-friend-mode{flex:1;text-align:center}
  .hb-friend-who{flex:1;min-width:0}
}
@media (prefers-reduced-motion:reduce){
  .hb-friend-line{animation:none}
  .hb-friend-skLine{animation:none}
  .hb-friend-body{scroll-behavior:auto}
}
`

/** 同一场会话只保留一条记录（换姿态/重开都会生成新 id，旧场留在回看里） */
function upsertSession(list: FriendSession[], session: FriendSession): FriendSession[] {
  return [...list.filter(s => s.id !== session.id), session].slice(-20)
}

function firstLine(session: FriendSession): string {
  const turn = session.turns.find(t => t.role === 'friend' && t.text)
  return turn?.text ?? '（没说话）'
}

/**
 * 搜索命中时显示「命中的那一句」而不是会话首句 —— 否则搜「复利」却看到一条讲别的记录，等于没搜。
 * 以关键词为中心截一段上下文，两端按需加省略号。
 */
function hitLine(session: FriendSession, q: string): string {
  if (!q) return session.turns.find(t => t.role === 'friend' && t.text)?.text ?? '（没说话）'
  const turn = session.turns.find(t => t.text.toLowerCase().includes(q) || (t.ref?.title ?? '').toLowerCase().includes(q))
  if (!turn) return firstLine(session)
  const text = turn.text.replace(/\s+/g, ' ').trim()
  const idx = text.toLowerCase().indexOf(q)
  if (idx < 0) return turn.ref?.title ?? firstLine(session)
  const start = Math.max(0, idx - 16)
  const end = Math.min(text.length, idx + q.length + 26)
  return `${start > 0 ? '…' : ''}${text.slice(start, idx)}【${text.slice(idx, idx + q.length)}】${text.slice(idx + q.length, end)}${end < text.length ? '…' : ''}`
}

function stamp(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const OUTCOME_LABEL: Record<string, string> = {
  action: '去做了',
  declined: '收尾',
  idle: '没接',
}

export function FriendView({ app, plugin, onClose }: FriendViewProps) {
  const pluginId: string = plugin?.manifest?.id ?? 'obsidian-highlight-blocks'
  const dataRef = useRef<FriendData>({ memory: DEFAULT_MEMORY, sessions: [] })
  const ctxRef = useRef<FriendContext | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  /** 首见三问 / 切姿态后的过渡句，等下一场开场时并进对话 */
  const introRef = useRef<string | null>(null)
  /** 防手抖连点：200ms 内只接受一次推进（连点会连着推进两轮） */
  const busyRef = useRef(false)

  const [memory, setMemory] = useState<FriendMemory>(DEFAULT_MEMORY)
  const [session, setSession] = useState<FriendSession | null>(null)
  const [mode, setMode] = useState<FriendMode>('companion')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [input, setInput] = useState('')
  const [showLog, setShowLog] = useState(false)
  const [logRev, setLogRev] = useState(0)
  /** HZ-35：回看面板里的关键词搜索 —— 在这个只有「聊过什么」的视图里，搜索就是找旧话 */
  const [logQuery, setLogQuery] = useState('')
  const [onboard, setOnboard] = useState<{ step: OnboardStep; prefs: FriendPreferences } | null>(null)

  const guard = () => {
    if (busyRef.current) return false
    busyRef.current = true
    window.setTimeout(() => {
      busyRef.current = false
    }, 200)
    return true
  }

  const persist = useCallback(
    (s: FriendSession, mem: FriendMemory) => {
      dataRef.current = { memory: mem, sessions: upsertSession(dataRef.current.sessions, s) }
      void saveFriendData(app, pluginId, dataRef.current)
    },
    [app, pluginId],
  )

  const saveMemory = useCallback(
    (mem: FriendMemory) => {
      dataRef.current = { ...dataRef.current, memory: mem }
      void saveFriendData(app, pluginId, dataRef.current)
    },
    [app, pluginId],
  )

  const beginSession = useCallback(
    (mem: FriendMemory, ctx: FriendContext, nextMode?: FriendMode) => {
      const started = startSession({ ctx, memory: mem, mode: nextMode ?? mode })
      const turns = [...started.session.turns]
      if (introRef.current) {
        turns.unshift({ role: 'friend', text: introRef.current, at: Date.now() })
        introRef.current = null
      }
      const next: FriendSession = { ...started.session, turns }
      setSession(next)
      setMemory(started.memory)
      persist(next, started.memory)
    },
    [mode, persist],
  )

  /** 出口动作：点了就真的去做事（关掉对话，不留在原地） */
  const runExit = useCallback(
    async (exit: FriendExit) => {
      try {
        if (exit.kind === 'review') {
          onClose()
          await plugin?.activateMemoryEcoView?.()
        } else if (exit.kind === 'openMine') {
          onClose()
          await plugin?.activateMineView?.()
        } else if (exit.kind === 'openCard') {
          const block = (Array.isArray(plugin?.blocks) ? (plugin.blocks as HighlightBlock[]) : []).find(
            b => b.id === exit.blockId,
          )
          if (block) {
            onClose()
            app.workspace.openLinkText(`#^${block.id}`, block.filePath)
          }
        } else if (exit.kind === 'openFile') {
          const file = app.vault.getAbstractFileByPath(exit.path)
          if (file instanceof TFile) {
            onClose()
            await app.workspace.getLeaf(false).openFile(file)
          }
        }
      } catch (e) {
        setError(String(e))
      }
    },
    [app, onClose, plugin],
  )

  const loadAll = useCallback(async () => {
    setReady(false)
    setError('')
    try {
      const loaded = await loadFriendData(app, pluginId)
      const memory0 = pruneMemory(loaded.memory)
      const setName = String(plugin?.settings?.friendName ?? '').trim()
      if (setName) memory0.name = setName

      let blocks: HighlightBlock[] = Array.isArray(plugin?.blocks) ? plugin.blocks : []
      if (blocks.length === 0) blocks = await getBlocksFromCache()
      const longUntouched = scanLongUntouched(app, blocks)
      const ctx = assembleContext({ memory: memory0, blocks, longUntouched })

      dataRef.current = { memory: memory0, sessions: loaded.sessions }
      ctxRef.current = ctx
      setMode((plugin?.settings?.friendMode as FriendMode) ?? 'companion')
      setOnboard(null)
      setShowLog(false)
      if (!memory0.onboarded) {
        setOnboard({ step: 'tone', prefs: { ...memory0.preferences } })
      } else {
        beginSession(memory0, ctx)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setReady(true)
    }
  }, [app, beginSession, plugin, pluginId])

  useEffect(() => {
    void loadAll()
    // 只在首次挂载时装配；重试/重开都有自己的入口
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 每来一句就滚到底（移动端尤其需要）
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [session?.turns.length, onboard?.step, ready])

  const [pocketOpen, setPocketOpen] = useState(false)
  const lastFriendTurn = session ? [...session.turns].reverse().find(t => t.role === 'friend') : undefined
  const options = session && !session.endedAt && !onboard ? lastFriendTurn?.options ?? [] : []
  const ended = Boolean(session?.endedAt)

  const handleChoice = (opt: FriendOption) => {
    const ctx = ctxRef.current
    if (!session || !ctx || session.endedAt || !guard()) return
    const res = chooseOption({ session, memory, option: opt, ctx })
    const next: FriendSession = { ...res.session, turns: [...res.session.turns] }
    setSession(next)
    setMemory(res.memory)
    persist(next, res.memory)
    if (res.exit) void runExit(res.exit)
  }

  // 口袋里拿道具仍走 chooseOption：会话照常记一轮、照常收敛，不绕过状态机。
  // 复读机 / 采矿镐需要具体卡或文件，交给会话按当前处境递；其余有现成出口或闲聊分支。
  const takeGadget = (g: { key: string; name: string }) => {
    setPocketOpen(false)
    if (!session || session.endedAt || !guard()) return
    if (g.key === 'overdue') { handleChoice({ label: `口袋 · ${g.name}`, exit: { kind: 'review' } }); return }
    if (g.key === 'door') { handleChoice({ label: `口袋 · ${g.name}`, exit: { kind: 'openMine' } }); return }
    handleChoice({ label: `口袋 · ${g.name}`, ask: g.key === 'tea' ? 'chat' : 'chores' })
  }

  const submitInput = () => {
    const ctx = ctxRef.current
    if (!session || !ctx || session.endedAt || !guard()) return
    const text = input.trim()
    setInput('')
    if (!text) {
      const r = silence(session, memory)
      const next: FriendSession = { ...r.session, turns: [...r.session.turns] }
      setSession(next)
      setMemory(r.memory)
      persist(next, r.memory)
      return
    }
    const res = handleInput({ session, memory, text, ctx })
    const next: FriendSession = { ...res.session, turns: [...res.session.turns] }
    setSession(next)
    setMemory(res.memory)
    persist(next, res.memory)
    if (res.exit) void runExit(res.exit)
  }

  const switchMode = (next: FriendMode) => {
    const ctx = ctxRef.current
    if (!ctx || next === mode || !guard()) return
    setMode(next)
    // 换姿态必须明说一句，否则像人格分裂
    if (session && !session.endedAt) introRef.current = pickVariant(`${Date.now()}`, MODE_SWITCH[next])
    beginSession(memory, ctx, next)
  }

  const restart = () => {
    const ctx = ctxRef.current
    if (!ctx || !guard()) return
    beginSession(memory, ctx)
  }

  // 「今天不聊了」：直接收尾，不再说话
  const closeToday = () => {
    if (!session) {
      onClose()
      return
    }
    if (!session.endedAt && guard()) {
      const next = closeSession(session)
      setSession(next)
      persist(next, memory)
    }
  }

  const answerOnboard = (value: string) => {
    if (!onboard || !guard()) return
    const prefs = { ...onboard.prefs }
    if (onboard.step === 'tone') prefs.tone = value as FriendPreferences['tone']
    else if (onboard.step === 'when') prefs.when = value as FriendPreferences['when']
    else prefs.goal = value as FriendPreferences['goal']

    const order: OnboardStep[] = ['tone', 'when', 'goal']
    const idx = order.indexOf(onboard.step)
    if (idx < order.length - 1) {
      setOnboard({ step: order[idx + 1], prefs })
      return
    }

    const ctx = ctxRef.current
    const nextMemory: FriendMemory = { ...memory, onboarded: true, preferences: prefs }
    setMemory(nextMemory)
    saveMemory(nextMemory)
    setOnboard(null)
    introRef.current = ONBOARD_DONE[0]
    if (ctx) beginSession(nextMemory, ctx)
  }

  const deleteSession = (id: string) => {
    dataRef.current = {
      ...dataRef.current,
      sessions: dataRef.current.sessions.filter(s => s.id !== id),
    }
    void saveFriendData(app, pluginId, dataRef.current)
    setLogRev(v => v + 1)
  }

  const onboardOptions = onboard ? ONBOARD_OPTS[onboard.step] : []
  const showInput = plugin?.settings?.friendShowInput !== false
  const logAll = [...dataRef.current.sessions].reverse()
  const logQ = logQuery.trim().toLowerCase()
  // HZ-35：命中范围 = 一场里说过的话 + 引用过的卡片标题（不搜「进行中」这类界面文案，否则搜什么都全中）
  const logRows = logQ
    ? logAll.filter(s => s.turns.some(t => t.text.toLowerCase().includes(logQ) || (t.ref?.title ?? '').toLowerCase().includes(logQ)))
    : logAll

  return (
    <div className="hb-friend">
      <style>{FR_CSS}</style>
      <div className="hb-friend-inner">
        <header className="hb-friend-head">
          <span className="hb-friend-avatar" aria-hidden="true">
            {memory.name.slice(0, 1)}
          </span>
          <div className="hb-friend-who">
            <span className="hb-friend-name">{memory.name}</span>
            <span className="hb-friend-stage" title={`已聊 ${memory.sessions} 场`}>
              {STAGE_LABEL[stageOf(memory.sessions)]}
            </span>
          </div>
          <div className="hb-friend-modes" role="group" aria-label="姿态">
            <button
              className={`hb-friend-mode${mode === 'companion' ? ' is-on' : ''}`}
              aria-pressed={mode === 'companion'}
              onClick={() => switchMode('companion')}
              title="陪我：少较真，给点小事"
            >
              陪我
            </button>
            <button
              className={`hb-friend-mode${mode === 'teacher' ? ' is-on' : ''}`}
              aria-pressed={mode === 'teacher'}
              onClick={() => switchMode('teacher')}
              title="考我：挑一张卡问三层"
            >
              考我
            </button>
            <button
              className={`hb-friend-mode${mode === 'casual' ? ' is-on' : ''}`}
              aria-pressed={mode === 'casual'}
              onClick={() => switchMode('casual')}
              title="随便：不拿数据说话"
            >
              随便
            </button>
          </div>
          <button
            className="hb-friend-iconBtn"
            aria-label="回看最近 20 场"
            title="回看最近 20 场"
            aria-expanded={showLog}
            onClick={() => setShowLog(v => !v)}
          >
            ☰
          </button>
        </header>

        {showLog ? (
          <div className="hb-friend-log">
            <div className="hb-friend-logHead">
              <span>
                {logQ ? `命中 ${logRows.length} / ${logAll.length} 场` : `最近 ${logRows.length} 场`}
              </span>
              <button
                className="hb-friend-iconBtn"
                style={{ marginLeft: 'auto' }}
                aria-label="关闭回看"
                onClick={() => setShowLog(false)}
              >
                ✕
              </button>
            </div>
            {/* HZ-35：搜索历史会话（搜「你说过的话」和引用过的卡片名） */}
            <div className="hb-friend-logSearch">
              <input
                className="hb-friend-searchInput"
                type="search"
                value={logQuery}
                onChange={e => setLogQuery(e.target.value)}
                placeholder="搜以前聊过什么…"
                aria-label="搜索历史会话"
              />
              {logQuery && (
                <button
                  className="hb-friend-iconBtn"
                  aria-label="清除搜索"
                  title="清除搜索"
                  onClick={() => setLogQuery('')}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="hb-friend-logList" data-rev={logRev}>
              {logRows.length === 0 && (
                <div className="hb-friend-empty">
                  {logQ ? `这 ${logAll.length} 场里没有聊过「${logQuery.trim()}」。` : '还没有记录。聊一场就有了。'}
                </div>
              )}
              {logRows.map(s => (
                <div className="hb-friend-logRow" key={s.id}>
                  <span className="hb-friend-logTime">{stamp(s.startedAt)}</span>
                  <span className="hb-friend-logText">{hitLine(s, logQ)}</span>
                  <span className="hb-friend-logOutcome">
                    {s.endedAt ? OUTCOME_LABEL[s.outcome ?? ''] ?? '' : '进行中'}
                  </span>
                  <button
                    className="hb-friend-logDel"
                    aria-label="删除这条记录"
                    title="删除这条记录"
                    onClick={() => deleteSession(s.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <main className="hb-friend-body" ref={bodyRef} role="log" aria-live="polite">
              {!ready && (
                <div className="hb-friend-skeleton" aria-label="正在读你的库">
                  <div className="hb-friend-skLine" style={{ width: '68%' }} />
                  <div className="hb-friend-skLine" style={{ width: '52%' }} />
                  <div className="hb-friend-skLine" style={{ width: '34%' }} />
                </div>
              )}

              {error && (
                <div className="hb-friend-error" role="alert">
                  <div>数据没装上。多半是缓存还没准备好。</div>
                  <details>
                    <summary>细节</summary>
                    <pre>{error}</pre>
                  </details>
                  <button className="hb-friend-errorBtn" onClick={() => void loadAll()}>
                    再试一次
                  </button>
                </div>
              )}

              {ready && onboard && (
                <>
                  <div className="hb-friend-line is-friend">
                    <div className="hb-friend-bubble">{ONBOARD_Q[onboard.step]}</div>
                  </div>
                  <div className="hb-friend-options">
                    {onboardOptions.map(opt => (
                      <button className="hb-friend-opt" key={opt.value} onClick={() => answerOnboard(opt.value)}>
                        <span className="hb-friend-opt-label">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {ready &&
                !onboard &&
                session?.turns.map((turn, i) => (
                  <div className={`hb-friend-line is-${turn.role}`} key={`${turn.at}-${i}`}>
                    {turn.text ? <div className="hb-friend-bubble">{turn.text}</div> : null}
                    {turn.ref && (
                      <button
                        className="hb-friend-ref"
                        onClick={() => void runExit({ kind: 'openCard', blockId: turn.ref!.blockId })}
                      >
                        {turn.ref.title}
                        {turn.ref.theme ? ` · ${turn.ref.theme}` : ''}
                      </button>
                    )}
                  </div>
                ))}

              {options.length > 0 && (
                <div className="hb-friend-options">
                  {options.map((opt, i) => (
                    <button
                      className={`hb-friend-opt${opt.weak ? ' is-weak' : ''}${opt.gadget ? ' has-gadget' : ''}`}
                      key={`${opt.label}-${i}`}
                      onClick={() => handleChoice(opt)}
                    >
                      {opt.gadget ? (
                        <>
                          <span className="hb-friend-gadgetGlyph" aria-hidden="true">{opt.gadget.glyph}</span>
                          <span className="hb-friend-gadgetText">
                            <span className="hb-friend-gadgetName">{opt.gadget.name}</span>
                            <span className="hb-friend-gadgetDesc">{opt.label}</span>
                          </span>
                        </>
                      ) : (
                        <span className="hb-friend-opt-label">{opt.label}</span>
                      )}
                      {opt.hint ? <span className="hb-friend-opt-hint">{opt.hint}</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </main>

            {showInput && (
              <div className="hb-friend-inputRow">
                <input
                  className="hb-friend-input"
                  value={input}
                  disabled={!session || ended || Boolean(onboard)}
                  placeholder={
                    ended
                      ? '这场结束了，换一场再聊'
                      : '说点别的…（只认：不知道 / 换一批 / 考我 / 不想动）'
                  }
                  aria-label="说点别的"
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      submitInput()
                    }
                  }}
                />
                <button className="hb-friend-send" onClick={submitInput} disabled={!session || ended || Boolean(onboard)}>
                  发送
                </button>
              </div>
            )}

            {pocketOpen && (
              <div className="hb-friend-pocket" id="hb-friend-pocket" role="region" aria-label="阿序的口袋">
                <div className="hb-friend-pocketHead">
                  口袋里就这 {GADGET_CATALOG.length} 件 · 点一件直接用，不用等它开口
                </div>
                <div className="hb-friend-pocketGrid">
                  {GADGET_CATALOG.map(g => (
                    <button className="hb-friend-pocketItem" key={g.key} onClick={() => takeGadget(g)}>
                      <span className="hb-friend-gadgetGlyph" aria-hidden="true">{g.glyph}</span>
                      <span className="hb-friend-gadgetText">
                        <span className="hb-friend-gadgetName">{g.name}</span>
                        <span className="hb-friend-gadgetDesc">{g.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <footer className="hb-friend-foot">
              <span className="hb-friend-note" role="status">
                {onboard ? '答完这三个，就知道该怎么跟你说话了。' : ended ? '这场就到这儿。' : '挑一个就走，不用回来说。'}
              </span>
              {!onboard && (
                <>
                  <button
                    className={`hb-friend-footBtn${pocketOpen ? ' is-on' : ''}`}
                    onClick={() => setPocketOpen(v => !v)}
                    aria-expanded={pocketOpen}
                    aria-controls="hb-friend-pocket"
                  >
                    口袋 {GADGET_CATALOG.length} 件 {pocketOpen ? '▾' : '▸'}
                  </button>
                  <button className="hb-friend-footBtn" onClick={closeToday} disabled={!session || ended}>
                    今天不聊了
                  </button>
                  <button
                    className={`hb-friend-footBtn${ended ? ' mod-cta' : ''}`}
                    onClick={restart}
                    disabled={!ready}
                  >
                    {ended ? '再来一场' : '换一场'}
                  </button>
                </>
              )}
            </footer>
          </>
        )}
      </div>
    </div>
  )
}
