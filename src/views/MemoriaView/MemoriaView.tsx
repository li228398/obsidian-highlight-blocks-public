import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { App, TFile, Notice, normalizePath } from 'obsidian'
import {
  appendMemoriaNote, updateMemoriaNote, deleteMemoriaNote, setMemoriaTaskDone,
  listMemoriaNotes, listMemoriaTags, memoriaNow, MemoriaNote, MemoriaKind, parseEssay,
  parseTasks, parseImages, invalidateMemoriaCache, syncMemoriaTodoMirror,
} from '../../services/memoriaStore'
import { addPresetDirToPasture } from '../../components/field-manor/io'
import { swallow } from '../../utils/swallow'

interface MemoriaViewProps {
  app: App
  plugin: any
}

// ---------- 样式 ----------
const MM_CSS = `:root{--mm-accent:rgb(20,184,166);--mm-accent-2:rgb(168,85,247);--mm-line:var(--background-modifier-border);--mm-chip:var(--background-primary);--mm-soft:color-mix(in srgb,var(--mm-accent) 10%,transparent);--mm-soft2:color-mix(in srgb,var(--mm-accent-2) 10%,transparent)}
.mm-wrap{padding:0;height:100%;overflow-y:auto;box-sizing:border-box;background:linear-gradient(180deg,var(--background-primary),var(--mm-soft))}
.mm-head{padding:0}
.mm-hero{margin:14px 18px 0;padding:18px 18px;border-radius:16px;background:linear-gradient(135deg,color-mix(in srgb,var(--mm-accent) 20%,var(--background-secondary)),color-mix(in srgb,var(--mm-accent-2) 14%,var(--background-secondary)));border:1px solid var(--mm-line);position:relative;overflow:hidden}
.mm-hero::after{content:'';position:absolute;right:-26px;top:-26px;width:130px;height:130px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--mm-accent) 34%,transparent),transparent 70%);opacity:.55;pointer-events:none}
.mm-hero h2{margin:0;font-size:20px;font-weight:800;letter-spacing:.4px}
.mm-hero .mm-sub{margin:8px 0 0;opacity:.75}
.mm-hero-stats{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.mm-title{display:flex;align-items:center;gap:8px;margin:0}
.mm-title h2{margin:0;font-size:19px;font-weight:800;letter-spacing:.5px}
.mm-sub{font-size:12px;opacity:.6;margin:6px 0 14px;line-height:1.6}
.mm-stat{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:3px 10px;border-radius:999px;background:var(--background-secondary);border:1px solid var(--mm-line);margin-right:6px;color:var(--text-muted);transition:border-color .15s ease,background .15s ease}
.mm-stat b{color:var(--text-normal);font-variant-numeric:tabular-nums}
.mm-stat:hover{border-color:var(--mm-accent)}
.mm-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:0 18px 12px}
.mm-body{padding:0 18px 28px}
.mm-card{background:var(--background-secondary);border-radius:12px;padding:12px 14px;margin-bottom:10px;border:1px solid var(--mm-line);transition:box-shadow .18s ease,border-color .18s ease,transform .12s ease;position:relative;overflow:visible}
.mm-card::before{content:'';position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--mm-accent);opacity:.55;transition:opacity .18s ease,width .18s ease}
.mm-card:hover{box-shadow:0 4px 16px rgba(0,0,0,.12);border-color:color-mix(in srgb,var(--mm-accent) 40%,var(--mm-line));transform:translateY(-1px)}
.mm-card:hover::before{opacity:1;width:4px}
.mm-card.sel{box-shadow:0 0 0 2px var(--mm-accent) inset;border-color:var(--mm-accent)}
.mm-card.is-focus{box-shadow:0 0 0 2px var(--mm-accent);border-color:var(--mm-accent)}
.mm-card.is-focus::before{opacity:1;width:4px}
.mm-essay{border-left:4px solid var(--mm-accent-2);background:linear-gradient(135deg,var(--mm-soft2),var(--background-secondary) 60%)}
.mm-essay::before{background:var(--mm-accent-2)}
.mm-essay:hover{border-color:color-mix(in srgb,var(--mm-accent-2) 55%,var(--mm-line));border-left-color:var(--mm-accent-2)}
/* HZ-16：按钮去方框 —— 平时只留文字，hover 才给底与描边，避免满屏方框像表单 */
.mm-btn{border:1px solid transparent;background:transparent;color:var(--text-muted);border-radius:8px;padding:4px 10px;cursor:pointer;font-size:12px;line-height:1.4;transition:all .15s ease}
.mm-btn:hover{border-color:color-mix(in srgb,var(--mm-accent) 45%,transparent);background:var(--mm-soft);color:var(--mm-accent)}
.mm-btn-danger{color:rgb(239,68,68);border-color:transparent;background:transparent}
.mm-btn-danger:hover{border-color:rgba(239,68,68,.35);color:rgb(239,68,68);background:rgba(239,68,68,.1)}
.mm-btn-primary{background:linear-gradient(135deg,var(--interactive-accent),color-mix(in srgb,var(--mm-accent) 85%,black));color:var(--text-on-accent);border-color:transparent;font-weight:600}
.mm-btn-primary:hover{color:var(--text-on-accent);opacity:.92}
.mm-btn-primary:disabled{opacity:.45;cursor:not-allowed}
.mm-chip{font-size:12px;padding:4px 13px;border-radius:999px;cursor:pointer;border:1px solid var(--mm-line);background:var(--mm-chip);color:var(--text-muted);white-space:nowrap;user-select:none;transition:all .15s ease}
.mm-chip:hover{border-color:var(--mm-accent);color:var(--mm-accent)}
.mm-chip.on{background:linear-gradient(135deg,var(--interactive-accent),color-mix(in srgb,var(--mm-accent) 85%,black));color:var(--text-on-accent);border-color:transparent;font-weight:600;box-shadow:0 2px 8px var(--mm-soft)}
.mm-tag{font-size:11px;padding:2px 9px;border-radius:999px;cursor:pointer;background:var(--mm-soft);border:1px solid color-mix(in srgb,var(--mm-accent) 40%,transparent);white-space:nowrap;color:var(--text-normal);transition:all .15s ease}
.mm-tag:hover{background:color-mix(in srgb,var(--mm-accent) 28%,transparent)}
.mm-input{background:var(--background-primary);color:var(--text-normal);border:1px solid var(--mm-line);border-radius:9px;padding:8px 11px;font-size:13px;min-height:36px;box-sizing:border-box;transition:border-color .15s ease,box-shadow .15s ease}
.mm-input:focus{outline:none;border-color:var(--mm-accent);box-shadow:0 0 0 3px var(--mm-soft)}
.mm-sup{cursor:pointer;color:var(--mm-accent-2);font-weight:700;font-size:11px;vertical-align:super;padding:0 1px;border-radius:4px;transition:background .15s ease}
.mm-sup:hover{text-decoration:underline;background:color-mix(in srgb,var(--mm-accent-2) 15%,transparent)}
.mm-ref{display:flex;gap:8px;align-items:baseline;font-size:12.5px;padding:5px 8px;border-radius:8px;cursor:pointer;color:var(--text-muted);transition:all .15s ease}
.mm-ref:hover{color:var(--mm-accent);background:var(--mm-soft)}
.mm-ref .n{color:var(--mm-accent-2);font-weight:700;min-width:24px}
.mm-actions{display:flex !important;flex-direction:row !important;flex-wrap:nowrap !important;gap:5px;opacity:.45;transition:opacity .15s ease,transform .15s ease;position:relative;z-index:5}.mm-actions .mm-btn{padding:2px 9px !important;font-size:11px !important;border-radius:6px}.mm-actions .mm-btn-danger{padding:2px 9px !important}/* 2026-11-09：⋯ 只有三个点，套方框像没做完的按钮 —— 常态彻底去框去底，hover 才给淡底 */
.mm-actions .mm-more{width:26px !important;height:24px !important;padding:0 !important;position:relative;flex:0 0 auto;border:none !important;background:transparent !important;box-shadow:none !important;border-radius:6px !important}.mm-actions .mm-more:hover{background:var(--mm-soft) !important}.mm-actions .mm-more::before{content:'';position:absolute;left:50%;top:50%;width:3px;height:3px;border-radius:50%;background:currentColor;transform:translate(-7px,-4px);box-shadow:0 0 0 0 currentColor,7px 0 0 currentColor,14px 0 0 currentColor;opacity:.85}.mm-actions .mm-more:hover::before{opacity:1}
.mm-menu{position:fixed;width:max-content;min-width:170px;max-width:280px;background:var(--background-primary);border:1px solid color-mix(in srgb,var(--mm-accent) 35%,var(--mm-line));border-radius:10px;box-shadow:0 12px 36px rgba(0,0,0,.28);z-index:100;display:flex;flex-direction:column;overflow:hidden;padding:5px}
.mm-menu-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:none;background:transparent;color:var(--text-normal);font-size:13px;padding:9px 12px;border-radius:6px;cursor:pointer;transition:background .12s ease,color .12s ease;white-space:nowrap}
.mm-menu-item:hover{background:var(--mm-soft);color:var(--mm-accent)}
.mm-menu-item.danger{color:rgb(239,68,68)}
.mm-menu-item.danger:hover{background:rgba(239,68,68,.12);color:rgb(239,68,68)}
.mm-menu-item .ico{width:18px;text-align:center;font-size:13px;opacity:.85}
.mm-card:hover .mm-actions{opacity:1}
.mm-card:focus-within .mm-actions{opacity:1}
@media (hover: none){
  .mm-actions{opacity:1 !important}
}
.mm-daysep{display:flex;align-items:baseline;gap:8px;margin:16px 2px 10px;position:sticky;top:0;background:linear-gradient(180deg,var(--background-primary) 70%,transparent);backdrop-filter:blur(4px);z-index:2;padding:6px 0}
.mm-daysep::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--mm-accent);box-shadow:0 0 0 3px var(--mm-soft)}
.mm-daysep .dt{font-weight:800;font-size:14px}
.mm-daysep .wd{font-size:12px;opacity:.6}
.mm-daysep .cnt{font-size:12px;opacity:.45}
.mm-frag{border-left:3px solid color-mix(in srgb,var(--mm-accent) 50%,transparent);padding:6px 4px 6px 12px;background:var(--mm-soft);border-radius:0 10px 10px 0;margin-bottom:6px}
.mm-source{font-size:11px;opacity:.62;margin-top:4px;color:var(--text-muted)}
.mm-empty{opacity:.65;font-size:13px;padding:32px 8px;text-align:center;line-height:1.9}
.mm-empty .big{font-size:34px;display:block;margin-bottom:10px}
.mm-empty .tip{font-size:12px;opacity:.7;margin-top:6px}
.mm-pdir{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:4px 12px;border-radius:999px;border:1px dashed color-mix(in srgb,var(--mm-accent) 50%,transparent);background:var(--mm-soft);color:var(--text-normal);cursor:default}
.mm-pdir .plus{cursor:pointer;font-weight:700;color:var(--mm-accent);opacity:.8}
.mm-pdir .plus:hover{opacity:1}
.mm-sec-h{display:flex;align-items:center;gap:6px;font-size:11px;opacity:.6;margin:2px 0 5px;cursor:pointer;user-select:none}
.mm-sec-h .arw{transition:transform .15s ease;display:inline-block}
.mm-sec-h.collapsed .arw{transform:rotate(-90deg)}
.mm-pin{font-size:12px;opacity:.85;margin-left:2px}
.mm-batchbar{position:sticky;bottom:0;z-index:5;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 12px;margin:0 -2px 10px;border-radius:12px;background:var(--background-secondary);border:1px solid var(--mm-accent);box-shadow:0 4px 18px rgba(0,0,0,.16)}
.mm-batchbar .mm-count{font-weight:700;color:var(--mm-accent)}
@media (max-width:768px){.mm-hero{margin:10px 12px 0;padding:14px 14px}.mm-hero h2{font-size:18px}.mm-toolbar{padding:0 12px 10px;gap:6px}.mm-body{padding:0 12px 24px}.mm-title h2{font-size:17px}.mm-stat{font-size:11px;padding:3px 8px}.mm-daysep{top:0;padding:6px 0}}
.mm-line{margin:0}
.mm-thumbs{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.mm-thumb{height:104px;max-width:100%;border-radius:9px;border:1px solid var(--mm-line);object-fit:cover;cursor:zoom-in;background:var(--background-primary)}
.mm-thumb-miss{font-size:11px;padding:3px 9px;border-radius:999px;background:var(--background-primary);border:1px dashed var(--mm-line);color:var(--text-muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-taskrow{display:flex;align-items:flex-start;gap:7px;font-size:13px;line-height:1.6;margin:1px 0}
.mm-check{width:15px;height:15px;min-width:15px;margin-top:3px;accent-color:var(--mm-accent);cursor:pointer}
/* HZ-16：卡片左侧那颗原来是浏览器原生勾选框 —— 于是每张卡都像一条待办。
   多选只是"批量操作"的辅助，改成低调的圆点：默认几乎隐形，hover/已选中才明显。 */
.mm-pick{appearance:none;-webkit-appearance:none;width:15px;height:15px;min-width:15px;margin-top:4px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--text-muted) 45%,transparent);background:transparent;cursor:pointer;opacity:.3;transition:opacity .15s ease,border-color .15s ease,background .15s ease,box-shadow .15s ease;flex:0 0 auto}
.mm-card:hover .mm-pick,.mm-card:focus-within .mm-pick{opacity:.9}
.mm-card.sel .mm-pick{opacity:1}
.mm-pick:checked{opacity:1;border-color:var(--mm-accent);background:var(--mm-accent);box-shadow:inset 0 0 0 2.5px var(--background-secondary)}
/* 已完成：只让文字变淡，勾选框保持强调色（它是唯一的操作入口） */
.mm-taskrow.done .mm-tasktext{color:var(--text-faint);text-decoration:line-through}
.mm-panel{margin:0 18px 10px;padding:10px 12px;border-radius:12px;background:var(--background-secondary);border:1px solid var(--mm-line);display:flex;flex-direction:column;gap:8px}
.mm-panel-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.mm-panel-k{font-size:11px;opacity:.6;min-width:30px}
.mm-filterbtn.on{border-color:var(--mm-accent);color:var(--mm-accent)}
.mm-filterbtn.open{border-color:var(--mm-accent)}
@media (max-width:768px){.mm-panel{margin:0 12px 10px}.mm-thumb{height:88px}}
@media (pointer:coarse){.mm-actions .mm-more{width:34px !important;height:34px !important}.mm-actions .mm-btn{padding:7px 13px !important;font-size:12px !important}.mm-btn{padding:7px 13px}.mm-chip{padding:7px 14px}.mm-tag{padding:5px 11px}.mm-check{width:20px;height:20px;min-width:20px}.mm-pick{width:18px;height:18px;min-width:18px}.mm-thumb{height:96px}}
/* 2026-11-09 回退 HZ-16 的宽屏两栏：左列只有一张「快速记录」卡，
   而它被 grid-row:1/span 200 拉到整列高 —— 卡片下面空出半屏，看起来像布局坏了。
   改回单列：输入框在上、列表全宽在下；用紧凑的卡片高度换「首屏少滚一屏空白」。
   若以后还要常驻输入框，正确形态是把它压成顶部一行式，而不是占掉半屏宽度。 */
@media (min-width:1100px){
  .mm-hero{margin:14px 18px 0}
  .mm-toolbar{padding:0 18px 12px}
}
/* 2026-11-09：宽屏把「快速记录」压成一行 —— 标题 + 输入框 + 按钮横排，
   卡片高度从约 230px 降到约 70px，既保留「不用滚过输入框」的好处，又不占半屏。
   窄屏（<900）仍是原来的竖排，说明文字在标题旁边常显。 */
@media (min-width:900px){
  .mm-quick{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
  .mm-quick>.mm-quick-hd{flex:0 0 auto;margin-bottom:0 !important}
  .mm-quick>.mm-quick-tip{display:none}
  .mm-quick>.mm-quick-input{flex:1 1 240px;min-height:44px !important;height:44px;resize:none !important}
  .mm-quick>.mm-quick-ft{flex:0 0 auto;margin-top:0 !important;justify-content:flex-end !important}
  .mm-quick>.mm-quick-ft>span:first-child{display:none}
}
@media (max-width:768px){
  .mm-body{padding-bottom:calc(24px + var(--hb-bottom-safe,0px))}
  .mm-card{padding:10px 11px;border-radius:10px}
  .mm-taskrow p,.mm-tasktext{font-size:13.5px}
}`

// 类型页签：前三项是分型（kind），后两项是「横切标记」（由正文派生，与分型正交）
type TypeKey = 'all' | 'flash' | 'essay' | 'task' | 'image'
const TYPE_TABS: { key: TypeKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'flash', label: '💡 灵感' },
  { key: 'essay', label: '📜 短文' },
  { key: 'task', label: '☑️ 任务' },
  { key: 'image', label: '🖼 图片' },
]

/** 闪念时间戳：note 上没有 createdAt 字段，统一由 date+time 推算 */
function noteTs(n: MemoriaNote): number {
  const t = Date.parse(`${n.date}T${n.time}:00`)
  return isNaN(t) ? Date.parse(`${n.date}T00:00:00`) || 0 : t
}

export function MemoriaView(props: MemoriaViewProps) {
  const { app, plugin } = props
  const folder = (plugin?.settings?.memoriaFolder || '闪念') as string
  const softDelete = plugin?.settings?.memoriaSoftDelete !== false

  // 全量数据一次加载，过滤全部走内存（消除逐键盘全 vault 重读延迟）
  const [allNotes, setAllNotes] = useState<MemoriaNote[]>([])
  const [loading, setLoading] = useState(true)
  const [typeFilter, setTypeFilter] = useState<TypeKey>('all')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [tagFilter, setTagFilter] = useState('')
  const [range,setRange]=useState<'7d'|'30d'|'all'>('all')
  const [sortDir,setSortDir]=useState<'desc'|'asc'>('desc')
  const [collapsedDirs,setCollapsedDirs]=useState<boolean>(true)
  const [collapsedTags,setCollapsedTags]=useState<boolean>(false)
  const [uploading, setUploading] = useState(false)
  const [focusId, setFocusId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const taRef = useRef<HTMLTextAreaElement | null>(null)
  const [pinned,setPinned]=useState<Set<string>>(new Set())
  const [selected,setSelected]=useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<MemoriaNote | null>(null)
  const [editText, setEditText] = useState('')
  const [editTime, setEditTime] = useState('')
  const [editDate, setEditDate] = useState('')
  const [openRefs, setOpenRefs] = useState<Record<string, boolean>>({})
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const menuPosRef = useRef<{ top: number; right: number }>({ top: 0, right: 0 })
  const debounceRef = useRef<number | null>(null)

  // 点击菜单外部关闭
  useEffect(() => {
    if (!openMenuId) return
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.mm-actions') && !t.closest('.mm-menu') && !t.closest('.mm-menu-item')) setOpenMenuId(null)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [openMenuId])

  const reload = useCallback(async () => {
    try {
      const list = await listMemoriaNotes(app, folder)
      setAllNotes(list)
    } catch (e: any) {
      new Notice('读取闪念失败：' + (e?.message ?? String(e)))
    } finally { setLoading(false) }
  }, [app, folder])

  useEffect(() => { reload() }, [reload])

  // HZ-16：列表一变就把任务行同步到「{folder}/待办.md」（防抖 300ms；内容未变时内部跳过写入）
  useEffect(() => {
    if (loading) return
    const t = window.setTimeout(() => { void syncMemoriaTodoMirror(app, folder, allNotes) }, 300)
    return () => window.clearTimeout(t)
  }, [allNotes, loading, app, folder])

  // vault 事件防抖刷新（外部编辑年记文档时同步，避免连续 modify 反复全量解析）
  useEffect(() => {
    // 待办汇总是我们自己写的镜像文件，不参与年记刷新（否则每写一次都触发一轮全量重解析）
    const isMemoria = (pa: any) => {
      if (!pa) return false
      const p = normalizePath(pa)
      if (!p.startsWith(normalizePath(folder) + '/')) return false
      if (p.endsWith('/待办.md')) return false
      return true
    }
    const trigger = () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current)
      debounceRef.current = window.setTimeout(() => { reload() }, 400)
    }
    const h = (f: any) => { if (isMemoria(f && f.path)) trigger() }
    const e1 = app.vault.on('modify', h)
    const e2 = app.vault.on('delete', h)
    const e3 = app.vault.on('rename', (f: any, old: string) => { if (isMemoria(old) || isMemoria(f && f.path)) trigger() })
    return () => {
      // 解绑要用 offref(EventRef)：vault.off(name, cb) 的第二个参数是回调函数，传 EventRef 解不掉，会持续泄漏
      app.vault.offref(e1); app.vault.offref(e2); app.vault.offref(e3)
      if (debounceRef.current) window.clearTimeout(debounceRef.current)
    }
  }, [app, folder, reload])

  // 标签与计数均由内存数据派生
  const tags = useMemo(() => {
    const s = new Set<string>()
    allNotes.forEach((n) => n.tags.forEach((t) => s.add(t)))
    return Array.from(s).sort()
  }, [allNotes])
  // 2.0 闪念→田野：标签出现>=2 视为「潜在方向」聚类信号
  const potentialDirs = useMemo(() => {
    const cnt = new Map<string, number>()
    allNotes.forEach((n) => Array.from(new Set(n.tags)).forEach((t) => cnt.set(t, (cnt.get(t) ?? 0) + 1)))
    return Array.from(cnt.entries()).filter(([, c]) => c >= 2).map(([t]) => t).sort()
  }, [allNotes])
  const [addingDir, setAddingDir] = useState('')
  const toPresetDir = async (dir: string) => {
    if (addingDir) return
    setAddingDir(dir)
    try {
      const ok = await addPresetDirToPasture(plugin, dir)
      new Notice(ok ? ('🌾 已加入预设方向：「' + dir + '」') : ('「' + dir + '」已在预设方向库'))
    } catch (e: any) {
      new Notice('加入预设方向失败：' + (e?.message ?? String(e)))
    } finally { setAddingDir('') }
  }

  const counts = useMemo(() => ({
    flash: allNotes.filter((n) => n.kind === 'flash').length,
    essay: allNotes.filter((n) => n.kind === 'essay').length,
    task: allNotes.filter((n) => n.taskTotal > 0).length,
    taskOpen: allNotes.reduce((s, n) => s + n.taskOpen, 0),
    image: allNotes.filter((n) => n.hasImage).length,
  }), [allNotes])

  // 折叠面板里已生效的筛选项数（用于「筛选(n)」角标）
  const activeFilterCount = (range !== 'all' ? 1 : 0) + (tagFilter ? 1 : 0) + (onlyOpen ? 1 : 0)

  const notes = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allNotes.filter((n) => {
      if (typeFilter === 'flash' || typeFilter === 'essay') { if (n.kind !== typeFilter) return false }
      else if (typeFilter === 'task') { if (n.taskTotal === 0) return false }
      else if (typeFilter === 'image') { if (!n.hasImage) return false }
      // 「只看未完成」：整条闪念的任务全勾完就隐藏（仅对任务类生效）
      if (onlyOpen && n.taskTotal > 0 && n.taskOpen === 0) return false
      if (tagFilter && !n.tags.includes(tagFilter)) return false
      if (q && !n.content.toLowerCase().includes(q) && !n.tags.some((t) => t.toLowerCase().includes(q))) return false
      return true
    })
  }, [allNotes, typeFilter, onlyOpen, tagFilter, search])
  // 日期范围过滤（用 date+time 推算时间戳，note 上没有 createdAt）
  const ranged = useMemo(() => {
    if (range === 'all') return notes
    const n = range === '7d' ? 7 : 30
    const cutoff = Date.now() - n * 86400000
    return notes.filter((x: MemoriaNote) => noteTs(x) >= cutoff)
  }, [notes, range])
  // 置顶优先 + 排序方向 + 「已完成沉底」（整条任务全勾完的排到当天末尾）
  const sortedFiltered = useMemo(() => {
    const arr = ranged.slice()
    const cmp = (a: MemoriaNote, b: MemoriaNote) => {
      const ta = noteTs(a)
      const tb = noteTs(b)
      return sortDir === 'desc' ? tb - ta : ta - tb
    }
    const pinArr = arr.filter((x) => pinned.has(x.id)).sort(cmp)
    const rest = arr.filter((x) => !pinned.has(x.id)).sort(cmp)
    const doneOnes = rest.filter((x) => x.taskTotal > 0 && x.taskOpen === 0)
    const liveOnes = rest.filter((x) => !(x.taskTotal > 0 && x.taskOpen === 0))
    return [...pinArr, ...liveOnes, ...doneOnes]
  }, [ranged, pinned, sortDir])

  /**
   * HZ-16：快捷建任务 —— 用户不必自己敲 `- [ ]`。
   * 把输入框内容转成任务行（若已经是任务行则不重复加），并把光标拉回输入区。
   */
  const makeTaskLine = useCallback(() => {
    setInput((v) => {
      const stripped = v.replace(/^\s*-\s*\[[ xX]\]\s*/, '')
      return `- [ ] ${stripped}`
    })
    requestAnimationFrame(() => taRef.current?.focus())
  }, [])

  const send = useCallback(async () => {
    const t = input.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      const now = memoriaNow()
      const note = await appendMemoriaNote(app, folder, { date: now.date, time: now.time, content: t })
      setInput('')
      // 乐观更新：直接把新条目插进列表，不再触发一次全量重解析
      setAllNotes((prev) => [note, ...prev.filter((x) => x.id !== note.id)])
    } catch (e: any) { new Notice('记录失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }, [app, folder, input, busy])

  // 勾选闪念里的任务：行级改写，只动那一个字符
  const toggleTask = useCallback(async (n: MemoriaNote, idx: number, done: boolean) => {
    try {
      const updated = await setMemoriaTaskDone(app, folder, n, idx, done)
      setAllNotes((prev) => prev.map((x) => (x.id === n.id ? updated : x)))
    } catch (e: any) { new Notice('更新任务失败：' + (e?.message ?? String(e))) }
  }, [app, folder])

  // ---------- 图片：粘贴 / 拖入 / 选择文件 → 存附件 → 正文插入 ![[文件名]] ----------
  const attachDir = useCallback((): string => {
    let cfg = ''
    try { cfg = ((app.vault as any)?.getConfig?.('attachmentFolderPath') as string) ?? '' } catch { cfg = '' }
    if (!cfg || cfg === '/') return ''
    if (cfg === './') return normalizePath(folder)
    return normalizePath(String(cfg))
  }, [app, folder])

  const saveImages = useCallback(async (files: File[]) => {
    const imgs = Array.from(files || []).filter((f) => /^image\//.test(f?.type || ''))
    if (!imgs.length) return
    setUploading(true)
    try {
      const base = attachDir()
      if (base) { try { await app.vault.createFolder(base) } catch (e) {
        /* 已存在 */
        swallow('views/MemoriaView/MemoriaView:silent', e)
      } }
      const stamp = memoriaNow()
      const inserted: string[] = []
      for (const f of imgs) {
        const ext = (f.name.split('.').pop() || 'png').toLowerCase()
        const baseName = `Pasted image ${stamp.date.replace(/-/g, '')}${stamp.time.replace(':', '')}`
        let i = 0
        let p = normalizePath(base ? `${base}/${baseName}.${ext}` : `${baseName}.${ext}`)
        while (app.vault.getAbstractFileByPath(p)) {
          i++
          p = normalizePath(base ? `${base}/${baseName} ${i}.${ext}` : `${baseName} ${i}.${ext}`)
        }
        try {
          await app.vault.createBinary(p, await f.arrayBuffer())
          inserted.push(`![[${p.split('/').pop()}]]`)
        } catch (e: any) {
          new Notice('保存图片失败：' + (e?.message ?? String(e)))
        }
      }
      if (!inserted.length) return
      setInput((prev) => {
        const ta = taRef.current
        const pos = ta ? (ta.selectionStart ?? prev.length) : prev.length
        const head = prev.slice(0, pos)
        const tail = prev.slice(pos)
        const glue = head.length === 0 || head.endsWith('\n') ? '' : '\n'
        return head + glue + inserted.join('\n') + '\n' + tail
      })
      new Notice(`已插入 ${inserted.length} 张图片（附件存于 ${base || '库根目录'}）`)
    } finally { setUploading(false) }
  }, [app, attachDir])

  const startEdit = (n: MemoriaNote) => {
    setEditing(n); setEditText(n.content); setEditTime(n.time); setEditDate(n.date)
  }

  const saveEdit = useCallback(async () => {
    if (!editing || busy) return
    setBusy(true)
    try {
      await updateMemoriaNote(app, folder, editing, { date: editDate, time: editTime, content: editText.trim() })
      invalidateMemoriaCache()
      setEditing(null)
      await reload()
      new Notice('已更新')
    } catch (e: any) { new Notice('更新失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }, [app, folder, editing, editDate, editTime, editText, busy, reload])

  const doDelete = useCallback(async (n: MemoriaNote) => {
    if (busy) return
    const what = n.kind === 'essay' ? '这篇短文' : '这条闪念'
    if (!confirm('确定删除' + what + '？' + (softDelete ? '（将移入 _trash.md 软删除，可在该文件找回）' : '（将直接从年记文档移除，不可恢复）'))) return
    setBusy(true)
    try {
      await deleteMemoriaNote(app, folder, n, softDelete)
      invalidateMemoriaCache()
      await reload()
      new Notice('已删除')
    } catch (e: any) { new Notice('删除失败：' + (e?.message ?? String(e))) }
    finally { setBusy(false) }
  }, [app, folder, softDelete, busy, reload])

  const jumpTo = useCallback(async (n: MemoriaNote) => {
    const file = app.vault.getAbstractFileByPath(n.path)
    if (!(file instanceof TFile)) { new Notice('找不到年记文件：' + n.path); return }
    // 优先复用当前 leaf；无则新建 tab
    let leaf = app.workspace.getMostRecentLeaf() || app.workspace.getLeaf('tab')
    await leaf.openFile(file)
    // 等 MarkdownView 初始化完成再定位
    await new Promise((r) => setTimeout(r, 60))
    const editor = (leaf.view as any)?.editor
    if (editor && n.startLine >= 0) {
      editor.setCursor({ line: n.startLine, ch: 0 })
      editor.scrollIntoView({ from: { line: n.startLine, ch: 0 }, to: { line: n.startLine, ch: 0 } }, true)
    }
  }, [app])

  const copyNote = useCallback(async (n: MemoriaNote) => {
    try { await navigator.clipboard.writeText(n.content); new Notice('已复制') } catch { new Notice('复制失败') }
  }, [])
  const toggleSel = useCallback((id: string) => {
    setSelected((prev) => { const nw = new Set(prev); nw.has(id) ? nw.delete(id) : nw.add(id); return nw })
  }, [])
  const copyAllSel = useCallback(async () => {
    const arr = allNotes.filter((n) => selected.has(n.id))
    if (!arr.length) return
    const md = arr.slice().sort((a, b) => noteTs(a) - noteTs(b))
      .map((n) => '- ' + (n.date + ' ' + n.time) + ' ' + (n.kind === 'essay' ? '[短文] ' : '') + n.content).join('\n')
    try { await navigator.clipboard.writeText(md); new Notice('已复制 ' + arr.length + ' 条') } catch { new Notice('复制失败') }
  }, [allNotes, selected])
  const exportMd = useCallback(async () => {
    const arr = allNotes.filter((n) => selected.has(n.id))
    if (!arr.length) return
    const md = '# 闪念导出\n\n' + arr.slice().sort((a, b) => noteTs(a) - noteTs(b))
      .map((n) => '## ' + (n.kind === 'essay' ? '📜 ' : '💡 ') + n.date + ' ' + n.time + (n.tags.length ? '  ' + n.tags.map((t) => '#' + t).join(' ') : '') + '\n\n' + n.content + '\n').join('\n')
    const fname = normalizePath(folder + '/导出-闪念-' + memoriaNow().date + '.md')
    try { await app.vault.create(fname, md); new Notice('已导出 ' + arr.length + ' 条到 ' + fname) } catch (e: any) { new Notice('导出失败：' + (e?.message ?? String(e))) }
  }, [app, folder, allNotes, selected])
  const openRef = useCallback((target: string) => {
    if (!target) return
    app.workspace.openLinkText(target, '', false)
  }, [app])

  const groups = useMemo(() => {
    const m = new Map<string, MemoriaNote[]>()
    for (const n of sortedFiltered) {
      if (!m.has(n.date)) m.set(n.date, [])
      m.get(n.date)!.push(n)
    }
    return Array.from(m.entries())
  }, [sortedFiltered])

  const weekdayOf = (date: string) => {
    const d = new Date(date + 'T00:00:00')
    return isNaN(d.getTime()) ? '' : ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
  }

  // 键盘漫游：j/k/↑↓ 在卡片间移动焦点，Enter 定位，e 编辑（DOM 查询，依赖 [] 避免重注册）
  useEffect(() => {
    const wrap = document.querySelector('.mm-wrap') as HTMLElement | null
    if (!wrap) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return
      const cards = Array.from(wrap.querySelectorAll('.mm-card[data-id]')) as HTMLElement[]
      if (!cards.length) return
      const curIdx = cards.findIndex((c) => c.getAttribute('data-id') === focusId)
      const move = (idx: number) => {
        const el = cards[Math.max(0, Math.min(cards.length - 1, idx))]
        setFocusId(el.getAttribute('data-id'))
        el.scrollIntoView({ block: 'nearest' })
      }
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(curIdx < 0 ? 0 : curIdx + 1) }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(curIdx < 0 ? 0 : curIdx - 1) }
      else if (e.key === 'Enter' && curIdx >= 0) { e.preventDefault(); const id = cards[curIdx].getAttribute('data-id'); const n = allNotes.find((x) => x.id === id); if (n) jumpTo(n) }
      else if ((e.key === 'e' || e.key === 'E') && curIdx >= 0) { e.preventDefault(); const id = cards[curIdx].getAttribute('data-id'); const n = allNotes.find((x) => x.id === id); if (n) startEdit(n) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [jumpTo, startEdit, allNotes, focusId])
  // 正文渲染：[n] 角标转为可点上标（点击直达对应引用块）
  const renderBodyWithSup = (body: string, refs: { n: number; target: string }[]) => {
    const parts = body.split(/(\[\d+\])/g)
    return parts.map((p, i) => {
      const m = p.match(/^\[(\d+)\]$/)
      if (m) {
        const num = parseInt(m[1], 10)
        const ref = refs.find((r) => r.n === num)
        return (
          <span key={i} className="mm-sup" title={ref?.target || ''} onClick={(e) => { e.stopPropagation(); ref && openRef(ref.target) }}>[{num}]</span>
        )
      }
      return <React.Fragment key={i}>{p}</React.Fragment>
    })
  }

  // ---------- 卡片 ----------
  const renderCardMenu = (n: MemoriaNote) => {
    const isOpen = openMenuId === n.id
    const items = [
      { icon: selected.has(n.id) ? '✓' : '☐', text: selected.has(n.id) ? '取消选中' : '选中', onClick: () => { toggleSel(n.id); setOpenMenuId(null) } },
      { icon: pinned.has(n.id) ? '📌' : '📌', text: pinned.has(n.id) ? '取消置顶' : '置顶', onClick: () => { setPinned((prev) => { const x = new Set(prev); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x }); setOpenMenuId(null) } },
      { icon: '🔍', text: '定位', onClick: () => { jumpTo(n); setOpenMenuId(null) } },
      { icon: '📋', text: '复制', onClick: () => { copyNote(n); setOpenMenuId(null) } },
      { icon: '✏️', text: '编辑', onClick: () => { startEdit(n); setOpenMenuId(null) } },
      { icon: '🗑', text: '删除', danger: true, onClick: () => { doDelete(n); setOpenMenuId(null) } },
    ]
    return (
      <div className="mm-actions">
        <button className="mm-btn mm-more" aria-label="更多操作" title="更多操作" onClick={(e) => {
          e.stopPropagation();
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          menuPosRef.current = { top: rect.bottom + 5, right: window.innerWidth - rect.right };
          setOpenMenuId(isOpen ? null : n.id);
        }}></button>
        {isOpen && createPortal(
          <div className="mm-menu" style={{ position: 'fixed', top: menuPosRef.current.top, right: menuPosRef.current.right }}>
            {items.map((it, idx) => (
              <button key={idx} className={'mm-menu-item' + (it.danger ? ' danger' : '')} onClick={(e) => { e.stopPropagation(); it.onClick(); }}>
                <span className="ico">{it.icon}</span>
                <span>{it.text}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
      </div>
    )
  }

  // 解析出可渲染的图片地址；拿不到就退化成占位 chip，绝不抛错
  const imgSrc = useCallback((target: string, fromPath: string): string | null => {
    try {
      let f: TFile | null = null
      try { f = app.metadataCache.getFirstLinkpathDest(target, fromPath) } catch { f = null }
      if (!f) {
        const af = app.vault.getAbstractFileByPath(target)
        if (af instanceof TFile) f = af
      }
      return f ? app.vault.getResourcePath(f) : null
    } catch { return null }
  }, [app])

  // 正文一行：普通文本 + 图片缩略图（图片单独成行，避免挤在文字里）
  const renderLine = (text: string, n: MemoriaNote, key: string) => {
    const imgs = parseImages(text)
    let textOnly = text
    imgs.forEach((im) => { textOnly = textOnly.split(im.raw).join('') })
    textOnly = textOnly.replace(/\s+/g, ' ').trim()
    return (
      <div key={key} className="mm-line">
        {textOnly && <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{textOnly}</div>}
        {imgs.length > 0 && (
          <div className="mm-thumbs">
            {imgs.map((im, i) => {
              const src = imgSrc(im.target, n.path)
              if (!src) return <span key={i} className="mm-thumb-miss" title={im.target}>🖼 {im.target}</span>
              return (
                <img
                  key={i} className="mm-thumb" src={src} alt={im.alt}
                  onClick={(e) => { e.stopPropagation(); app.workspace.openLinkText(im.target, n.path, false) }}
                />
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // 任务行：勾选框走行级写回（只改 [ ] ↔ [x]）
  const renderTaskLine = (n: MemoriaNote, t: { index: number; done: boolean; text: string }) => (
    <div
      key={t.index}
      className={'mm-taskrow' + (t.done ? ' done' : '')}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox" className="mm-check" checked={t.done}
        onChange={(e) => { const v = (e.target as HTMLInputElement).checked; void toggleTask(n, t.index, v) }}
      />
      <span className="mm-tasktext">{t.text}</span>
    </div>
  )

  const renderFlashCard = (n: MemoriaNote) => {
    const lines = n.content.split('\n')
    const tasks = parseTasks(n.content)
    const taskAt = new Map(tasks.map((t) => [t.index, t]))
    return (
      <div
        key={n.id} id={'mm-note-'+n.id} data-id={n.id}
        className={'mm-card' + (selected.has(n.id) ? ' sel' : '') + (focusId === n.id ? ' is-focus' : '')}
        style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}
        onClick={(e)=>{ const t = e.target as HTMLElement; if (t.closest('.mm-actions') || t.closest('.mm-menu') || t.closest('.mm-menu-item') || t.closest('.mm-pick') || t.closest('.mm-taskrow') || t.closest('.mm-thumbs')) return; setFocusId(n.id) }}
      >
        <input
          type="checkbox" className="mm-pick" checked={selected.has(n.id)}
          aria-label="选中这条闪念"
          onChange={() => toggleSel(n.id)}
          onClick={(e) => e.stopPropagation()}
        />
        <span style={{ fontSize: '12px', opacity: 0.55, minWidth: '38px', paddingTop: '3px', fontVariantNumeric: 'tabular-nums' }}>{n.time}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '13px', lineHeight: 1.6 }}>
            {lines.map((ln, i) => {
              const t = taskAt.get(i)
              if (t) return renderTaskLine(n, t)
              return renderLine(ln, n, 'l' + i)
            })}
          </div>
          {n.tags.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
              {n.tags.map((t) => (
                <span key={t} className="mm-tag" onClick={(e) => { e.stopPropagation(); setTagFilter(tagFilter === t ? '' : t) }}>#{t}</span>
              ))}
            </div>
          )}
        </div>
        {renderCardMenu(n)}
      </div>
    )
  }

  const renderEssayCard = (n: MemoriaNote) => {
    const essay = parseEssay(n.content)
    if (!essay) return renderFlashCard(n)
    const showRefs = !!openRefs[n.id]
    return (
      <div key={n.id} id={'mm-note-'+n.id} data-id={n.id} className={'mm-card mm-essay' + (selected.has(n.id) ? ' sel' : '') + (focusId === n.id ? ' is-focus' : '')} onClick={(e)=>{ if((e.target as HTMLElement).closest('.mm-actions') || (e.target as HTMLElement).closest('.mm-pick')) return; setFocusId(n.id) }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <input
            type="checkbox" className="mm-pick" checked={selected.has(n.id)}
            aria-label="选中这篇短文"
            onChange={() => toggleSel(n.id)}
            onClick={(e) => e.stopPropagation()}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '13px' }}>📜</span>
              <span style={{ fontWeight: 700, fontSize: '14px' }}>{essay.title}</span>
              <span style={{ fontSize: '11px', opacity: 0.5, fontVariantNumeric: 'tabular-nums' }}>{n.time}</span>
              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: 6, background: 'color-mix(in srgb, rgb(168,85,247) 18%, transparent)', color: 'rgb(168,85,247)', fontWeight: 700 }}>🧩 拼接产物</span>
              {essay.refs.length > 0 && (
                <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: 6, background: 'var(--background-modifier-border)', color: 'var(--text-muted)' }}>引用 {essay.refs.length} 条</span>
              )}
              {n.tags.map((t) => (
                <span key={t} className="mm-tag" onClick={(e) => { e.stopPropagation(); setTagFilter(tagFilter === t ? '' : t) }}>#{t}</span>
              ))}
            </div>
            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {essay.fragments.length > 0 ? essay.fragments.map((fr, idx) => (
                <div key={idx} className="mm-frag">
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px', lineHeight: 1.7 }}>
                    {renderBodyWithSup(fr.text, essay.refs)}
                  </div>
                  {fr.source && (
                    <div className="mm-source">📎 {fr.source}</div>
                  )}
                </div>
              )) : essay.body.trim() ? (
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px', lineHeight: 1.7 }}>
                  {renderBodyWithSup(essay.body, essay.refs)}
                </div>
              ) : (
                // 兜底：解析后正文/片段都为空（可能是旧格式或存储异常），
                // 回退显示原始 note.content，避免拼接产物卡片只显示「文章-XXX」标题
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px', lineHeight: 1.7, opacity: 0.85 }}>{n.content}</div>
              )}
            </div>
            {essay.refs.length > 0 && (
              <div style={{ marginTop: '8px', borderTop: '1px dashed var(--background-modifier-border)', paddingTop: '6px' }}>
                <div
                  style={{ fontSize: '12px', cursor: 'pointer', color: 'var(--text-muted)', userSelect: 'none' }}
                  onClick={() => setOpenRefs((s) => ({ ...s, [n.id]: !s[n.id] }))}
                >
                  {showRefs ? '▾' : '▸'} 引用来源（原料块）{essay.refs.length} 条
                </div>
                {showRefs && essay.refs.map((r) => (
                  <div key={r.n} className="mm-ref" onClick={(e) => { e.stopPropagation(); openRef(r.target) }} title={r.target}>
                    <span style={{ color: 'rgb(168,85,247)', fontWeight: 700, minWidth: '24px' }}>[{r.n}]</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}{r.extra ? ' ' + r.extra : ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {renderCardMenu(n)}
        </div>
      </div>
    )
  }

  return (
    <div className="mm-wrap">
      <style>{MM_CSS}</style>
      <div className="mm-hero">
        <div className="mm-title">
          <span style={{ fontSize: '22px' }}>✨</span>
          <h2>闪念 · 灵感与短文</h2>
        </div>
        <div className="mm-sub">把一闪而过的念头先记下来。纯文本存于「{folder}/YYYY.md」；要记待办就点输入框下方的「＋ 任务」（自动补 <code>- [ ]</code>，不用手敲），所有待办还会汇总到「{folder}/待办.md」；粘贴图片即 <code>![[图片]]</code>。工坊拼接的短文（含 [n] 引用脚注）也归档于此。</div>
        <div className="mm-hero-stats">
          <div className="mm-stat"><span>💡 灵感</span><b>{counts.flash}</b></div>
          <div className="mm-stat"><span>📜 短文</span><b>{counts.essay}</b></div>
          <div className="mm-stat"><span>☑️ 待办</span><b>{counts.taskOpen}</b></div>
          <div className="mm-stat"><span>🖼 图片</span><b>{counts.image}</b></div>
        </div>
      </div>

      {/* 工具栏：常驻一行 = 类型 + 搜索 + 筛选；其余（时间/标签/排序/方向）进折叠面板 */}
      <div className="mm-toolbar">
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {TYPE_TABS.map((k) => (
            <span key={k.key} className={'mm-chip' + (typeFilter === k.key ? ' on' : '')} onClick={() => setTypeFilter(k.key)}>{k.label}</span>
          ))}
        </div>
        <input
          value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索内容 / 标签…" className="mm-input" style={{ flex: '1 1 140px', minWidth: '120px' }}
        />
        <button
          className={'mm-btn mm-filterbtn' + (activeFilterCount > 0 ? ' on' : '') + (panelOpen ? ' open' : '')}
          onClick={() => setPanelOpen((v) => !v)}
          aria-expanded={panelOpen}
        >
          筛选{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''} {panelOpen ? '▴' : '▾'}
        </button>
      </div>

      {panelOpen && (
        <div className="mm-panel">
          <div className="mm-panel-row">
            <span className="mm-panel-k">时间</span>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {(['all', '7d', '30d'] as const).map((r) => (
                <span key={r} className={'mm-chip' + (range === r ? ' on' : '')} onClick={() => setRange(r)}>
                  {r === 'all' ? '全部' : r === '7d' ? '近7天' : '近30天'}</span>
              ))}
            </div>
            <button className="mm-btn" onClick={() => setSortDir(sortDir === 'desc' ? 'asc' : 'desc')} title="切换时间排序">
              {sortDir === 'desc' ? '↓ 新→旧' : '↑ 旧→新'}</button>
          </div>
          <div className="mm-panel-row">
            <span className="mm-panel-k">标签</span>
            <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="mm-input" style={{ minWidth: '140px' }}>
              <option value="">全部标签</option>
              {tags.map((t) => <option key={t} value={t}>#{t}</option>)}
            </select>
            {typeFilter === 'task' && (
              <span className={'mm-chip' + (onlyOpen ? ' on' : '')} onClick={() => setOnlyOpen((v) => !v)}>只看未完成</span>
            )}
            {activeFilterCount > 0 && (
              <button className="mm-btn" onClick={() => { setRange('all'); setTagFilter(''); setOnlyOpen(false) }}>清空筛选</button>
            )}
          </div>
          {potentialDirs.length > 0 && (
            <div className="mm-panel-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}>
              <div className={'mm-sec-h' + (collapsedDirs ? ' collapsed' : '')} onClick={() => setCollapsedDirs(v => !v)}>
                <span className="arw">▾</span>潜在方向（出现≥2 的标签，可一键预置到集市方向库）
              </div>
              {!collapsedDirs && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {potentialDirs.map((d) => (
                    <span key={d} className="mm-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span>#{d}</span>
                      <span style={{ opacity: 0.6, fontWeight: 700, cursor: 'pointer' }} title="加入集市预设方向库" onClick={() => void toPresetDir(d)}>{addingDir === d ? '…' : '＋'}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mm-body">
      {/* 快捷记录 */}
      <div className="mm-card mm-quick" style={{ borderColor: 'color-mix(in srgb,var(--mm-accent) 45%,var(--mm-line))' }}>
        <div
          className="mm-quick-hd"
          title="Ctrl/Cmd+Enter 发送 · #标签 自动识别 · 可粘贴/拖入图片"
          style={{ fontSize: '13px', fontWeight: 700, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <span>✍️ 快速记录</span>
          <span className="mm-quick-tip" style={{ fontSize: '11px', fontWeight: 400, opacity: .6 }}>（Ctrl/Cmd+Enter 发送 · #标签 自动识别 · 可粘贴/拖入图片）</span>
        </div>
        <textarea
          ref={taRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send() }
          }}
          onPaste={(e) => {
            const fs = Array.from(e.clipboardData?.files || [])
            if (fs.some((f) => /^image\//.test(f.type))) { e.preventDefault(); void saveImages(fs) }
          }}
          onDragOver={(e) => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault() }}
          onDrop={(e) => {
            const fs = Array.from(e.dataTransfer?.files || [])
            if (fs.some((f) => /^image\//.test(f.type))) { e.preventDefault(); void saveImages(fs) }
          }}
          placeholder="把脑子里飘过的念头丢进来…（要记待办就点下面的「＋ 任务」）"
          className="mm-input mm-quick-input"
          style={{ width: '100%', minHeight: '72px', resize: 'vertical' }}
        />
        <div className="mm-quick-ft" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', gap: '8px' }}>
          <span style={{ fontSize: '11px', opacity: .55 }}>
            {uploading ? '图片保存中…' : input.trim() ? input.trim().length + ' 字' : '灵感不等人，先记下来'}
          </span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              ref={fileInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
              onChange={(e) => { const fs = Array.from(e.target.files || []); void saveImages(fs); e.target.value = '' }}
            />
            <button className="mm-btn" onClick={() => fileInputRef.current?.click()} disabled={uploading} title="插入图片（也可直接粘贴/拖入）">🖼 图片</button>
            {!input.trimStart().startsWith('- [ ]') && (
              <button
                className="mm-btn"
                onClick={makeTaskLine}
                title="把这条记成待办（自动补 - [ ]，不用自己敲）"
              >＋ 任务</button>
            )}
            <button className="mm-btn mm-btn-primary" style={{ padding: '6px 18px', fontSize: '13px' }} onClick={send} disabled={busy || !input.trim()}>
              {busy ? '记录中…' : '✨ 记下'}
            </button>
          </div>
        </div>
      </div>

      {/* 编辑面板 */}
      {editing && (
        <div className="mm-card" style={{ borderColor: 'var(--interactive-accent)' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
            编辑{editing.kind === 'essay' ? '短文' : '闪念'}
          </div>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
            <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="mm-input" style={{ flex: 1 }} />
            <input type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} className="mm-input" style={{ flex: 1 }} />
          </div>
          <textarea
            value={editText} onChange={(e) => setEditText(e.target.value)}
            className="mm-input"
            style={{ width: '100%', minHeight: editing.kind === 'essay' ? '160px' : '80px', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
            <button className="mm-btn" onClick={() => setEditing(null)}>取消</button>
            <button className="mm-btn mm-btn-primary" onClick={saveEdit} disabled={busy}>保存</button>
          </div>
        </div>
      )}

      {/* 批量操作条 */}
      {selected.size > 0 && (
        <div className="mm-batchbar">
          <span className="mm-count">已选 {selected.size} 条</span>
          <button className="mm-btn" onClick={() => setSelected(new Set())}>清空</button>
          <button className="mm-btn" onClick={() => void copyAllSel()}>复制全部</button>
          <button className="mm-btn mm-btn-primary" onClick={() => void exportMd()}>导出 Markdown</button>
        </div>
      )}
      {/* 时间线 */}
      {loading && <div style={{ opacity: 0.55, fontSize: '13px', padding: '16px 4px', textAlign: 'center' }}>加载中…</div>}
      {!loading && groups.length === 0 && (
        <div className="mm-empty">
          {allNotes.length === 0 ? <><span className="big">✨</span>还没有闪念，记下第一条灵感吧。<br/>在上方输入框敲下想法，Ctrl/Cmd+Enter 即可保存。</> : <><span className="big">🔍</span>没有符合筛选条件的记录。<br/><span className="tip">试试切换类型 / 标签 / 时间范围，或清空搜索。</span><br/><button className="mm-btn" style={{ marginTop: '10px' }} onClick={() => { setTagFilter(''); setSearch(''); setRange('all'); setTypeFilter('all'); setOnlyOpen(false) }}>清空筛选</button></>}
        </div>
      )}
      {groups.map(([date, list]) => (
        <div key={date} style={{ marginBottom: '6px' }}>
          <div className="mm-daysep">
            <span style={{ fontWeight: 700, fontSize: '14px' }}>{date}</span>
            <span style={{ fontSize: '12px', opacity: 0.6 }}>{weekdayOf(date)}</span>
            <span style={{ fontSize: '12px', opacity: 0.45 }}>· {list.length} 条</span>
          </div>
          {list.map((n) => (n.kind === 'essay' ? renderEssayCard(n) : renderFlashCard(n)))}
        </div>
      ))}
      </div>
    </div>
  )
}
