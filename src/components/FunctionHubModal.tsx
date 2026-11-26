// 🧭 高亮块：功能导航（Function Hub）
//
// 目的：给测试/巡检提供一个「一处直达全部功能」的入口。
//
// 关键设计 —— **永不过时**：
//   视图清单来自 `VIEW_CATALOG`（main.tsx 注册视图时自动登记，见 views/index.tsx），
//   命令清单来自 `COMMAND_CATALOG`（registerCommands 注册命令时自动登记）。
//   两者都是「注册即收集」，以后新增/删除功能无需手工维护任何清单：
//     · 新增一个视图 → 自动出现；删除一个视图 → 自动消失
//     · 新增一条命令 → 自动出现；删除一条命令 → 自动消失
//   只有「分组归类」(COMMAND_GROUP_DICT) 需要补，且漏了也只影响归类、不会让命令从导航里消失。
//
// 数据看板实时计算（块数/主题/标签/评分/复习记录），不写死，随库变化自动更新。
//
// 2026-10-16 修复（用户反馈「很多点击没有用」）：
//   ① 命令全 id：Obsidian 命令注册表的键是「插件id:命令id」，此前直接用裸 id
//      `executeCommandById(c.id)` → 查不到 → 静默无反应。现在统一走 resolveCmdId 补前缀。
//   ② 整行可点：此前只有右侧那个小按钮挂了 onclick，行本体（占九成面积）点了没反应。
//   ③ 星标/徽标：`Row` 此前根本没接收 badge / onPin 两个 prop，
//      于是「已开/已关」徽标与「★ 固定到常用」按钮**从来没渲染出来过**（也就没法固定常用项）。
//   另新增「首页」分页：常用入口 + 数据卡片 + 最近错误日志，并让介绍文字折行。
import { App, Modal, Notice, setIcon } from 'obsidian'
import * as ReactDOM from 'react-dom/client'
import { flushSync } from 'react-dom'
import React, { useState, useMemo, useEffect, useRef } from 'react'
import { VIEW_CATALOG } from '../views/index.tsx'
import { COMMAND_CATALOG } from '../registerCommands'
import { TAB_VIEWS } from '../views/viewSwitcher'
import { getReviewLog } from '../core/memory/analyticsStorage'
import { saveSettings } from '../core/storage'

// 分组 Tab 顺序；命令的 group 取不到时归到「其它」。
// 「首页」= 常用入口 + 数据卡片 + 错误日志（对齐更好的仓库 / 超级大纲的信息架构）。
const TABS = ['首页', '全部', '视图', '模态', '采集', '组织', '复习', '检索', '维护', '其它']

// 命令分组 → 行图标（emoji）。命令自身没有图标，用分组图标让列表可读、可辨类别。
const GROUP_ICON: Record<string, string> = {
  采集: '✍️', 组织: '🗂️', 复习: '🌲', 检索: '🔍', 维护: '🛠️', 其它: '⚡',
}
// 分组展示顺序（与 TABS 中的命令分组一致）
const GROUP_ORDER = ['采集', '组织', '复习', '检索', '维护', '其它']

/**
 * 解析命令的**全 id**。
 *
 * ⚠️ Obsidian 命令注册表的键（也是 executeCommandById 认的 id）是「插件id:命令id」，
 * 而 COMMAND_CATALOG 里收集到的是注册时写的裸 id（如 `highlight-blocks-open`）。
 * 直接执行裸 id 会查不到、静默返回 —— 这正是「很多点击没有用」的头号原因。
 * 兜底顺序：全 id → 裸 id（个别版本/别名），都没有则返回 null 让调用方提示。
 */
function resolveCmdId(app: App, pluginId: string, rawId: string): string | null {
  const registry = (app as any)?.commands?.commands ?? {}
  const full = `${pluginId}:${rawId}`
  if (registry[full]) return full
  if (registry[rawId]) return rawId
  return null
}

export function openFunctionHub(plugin: any): void {
  const modal = new (class extends Modal {
    private root: ReturnType<typeof ReactDOM.createRoot> | null = null
    onOpen() {
      const { contentEl } = this
      contentEl.empty()
      contentEl.addClass('hb-funchub-modal')
      const el = contentEl.createDiv({ cls: 'hb-funchub-root' })
      this.root = ReactDOM.createRoot(el)
      const node = React.createElement(FunctionHub, { plugin, onClose: () => this.close() })
      // React 18 的并发根：render() 是**异步调度**的，onOpen 返回时内容还没提交到 DOM →
      // 弹窗第一帧是空白（用户会以为「点一下没反应」）。用 flushSync 强制同步提交首帧。
      try {
        flushSync(() => this.root!.render(node))
      } catch {
        // 极端情况（如已在 React 渲染中）退回普通渲染，绝不因「加固」而打不开弹窗
        this.root.render(node)
      }
    }
    onClose() {
      this.root?.unmount()
      this.contentEl.empty()
    }
  })(plugin.app)
  modal.open()
}

/** 图标：纯 ASCII 视为 Lucide 图标名（渲染 SVG）；其余（emoji / 中文）直接当文本。 */
function Icon({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.textContent = ''
    const n = String(name || '')
    if (/^[\x20-\x7E]+$/.test(n)) setIcon(el, n)
    else el.textContent = n
  }, [name])
  return <span ref={ref} className="hb-fh-icon" />
}

/** 日志级别 → 图标（首页「错误与运行日志」区）。 */
const LOG_ICON: Record<string, string> = { error: '❌', fatal: '❌', warn: '⚠️', info: 'ℹ️' }

function FunctionHub({ plugin, onClose }: { plugin: any; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('首页')
  const app: App = plugin.app
  const hidden = new Set<string>((plugin.settings?.hiddenCommands as string[] | undefined) || [])
  const pluginId: string = plugin?.manifest?.id ?? 'obsidian-highlight-blocks'

  // 实时数据看板（随库变化自动更新，不写死）
  const stats = useMemo(() => {
    const blocks: any[] = plugin.blocks || []
    const themes = new Set(blocks.map((b: any) => b.theme).filter(Boolean)).size
    const tags = new Set(blocks.flatMap((b: any) => (b.tags || []) as string[]).filter(Boolean)).size
    const rated = blocks.filter((b: any) => b.userRating).length
    const reviews = getReviewLog().length
    return { blocks: blocks.length, themes, tags, rated, reviews }
  }, [plugin.blocks])

  // 视图清单：自动派生自 VIEW_CATALOG（注册即收集）；元数据来自 TAB_VIEWS，查不到回退用类型名
  const views = useMemo(() =>
    VIEW_CATALOG.map((t: string) => {
      const meta = TAB_VIEWS.find((v) => v.type === t)
      return { type: t, name: meta?.name ?? t, icon: meta?.icon ?? 'layout', desc: meta?.desc ?? '', method: meta?.method }
    }), [VIEW_CATALOG]) // 打开弹窗时注册已完成，读一次即可

  // 命令清单：自动派生自 COMMAND_CATALOG（注册即收集）
  const cmds = useMemo(
    () => COMMAND_CATALOG.map((c: any) => ({ ...c, isHidden: hidden.has(c.id) })),
    [COMMAND_CATALOG, hidden.size],
  )

  // 常用固定（对齐 vault / 大纲的「常用 · 快捷入口」）：星标条目持久化到 settings.hubPinned
  const [pinned, setPinned] = useState<string[]>((plugin.settings?.hubPinned as string[] | undefined) || [])
  const togglePin = (key: string) => {
    const next = pinned.includes(key) ? pinned.filter((k) => k !== key) : [...pinned, key]
    setPinned(next)
    plugin.settings.hubPinned = next
    void saveSettings(plugin, plugin.settings)
  }
  const resolvePinned = (key: string): any => {
    if (key.startsWith('view:')) {
      const v = views.find((x: any) => x.type === key.slice(5))
      if (!v) return null
      const open = app.workspace.getLeavesOfType(v.type).length > 0
      return {
        key, icon: v.icon, title: v.name, sub: v.type, desc: v.desc,
        badge: open ? '已开' : '已关', action: '打开', accent: true, onAction: () => openView(v),
        onPin: () => togglePin(key),
      }
    }
    if (key.startsWith('cmd:')) {
      const c = cmds.find((x: any) => x.id === key.slice(4))
      if (!c) return null
      return {
        key, icon: GROUP_ICON[c.group] ?? '⚡', title: c.name, sub: c.id,
        desc: c.isHidden ? '已隐藏' : '', action: c.isHidden ? '已隐藏' : '执行',
        accent: !c.isHidden, disabled: c.isHidden, onAction: () => runCmd(c), onPin: () => togglePin(key),
      }
    }
    return null
  }

  const ql = q.trim().toLowerCase()
  const isSearching = ql.length > 0
  const matchCmd = (c: any) => !ql || c.name.toLowerCase().includes(ql) || c.id.toLowerCase().includes(ql)
  const matchView = (v: any) => !ql || v.name.toLowerCase().includes(ql) || v.type.toLowerCase().includes(ql)

  const openView = (v: any) => {
    const m = v.method
    if (m && typeof plugin[m] === 'function') {
      void Promise.resolve(plugin[m]()).catch((e: any) => new Notice('打开失败: ' + (e?.message || e)))
      onClose()
      return
    }
    // 无激活方法的视图（侧边栏视图等）：用 setViewState 兜底，保证任何已注册视图都能打开
    const leaf = app.workspace.getLeaf(false)
    void (async () => {
      try {
        await leaf.setViewState({ type: v.type, active: true })
        app.workspace.revealLeaf(leaf)
        onClose()
      } catch (e: any) {
        new Notice('打开失败: ' + (e?.message || e))
      }
    })()
  }

  const runCmd = (c: any) => {
    if (c.isHidden) {
      new Notice('该命令已在「设置 → 命令可见性」中被隐藏，请先启用')
      return
    }
    const cmdsApi = (app as any).commands
    if (!cmdsApi?.executeCommandById) {
      new Notice('无法执行命令')
      return
    }
    // 补插件前缀：注册表里键是全 id，裸 id 会静默失败（见文件头 ①）
    const id = resolveCmdId(app, pluginId, c.id)
    if (!id) {
      new Notice(`未找到命令：${c.id}（可能已在设置中被隐藏或改名）`)
      return
    }
    try {
      cmdsApi.executeCommandById(id)
      onClose()
    } catch (e: any) {
      new Notice('执行失败: ' + (e?.message || e))
    }
  }

  // 模态区：非采集类的「打开窗口」命令（modal 标记）；创建 / 编辑高亮块等采集模态不在此列。
  const isModalEntry = (c: any) => !!c.modal && c.group !== '采集'
  // 搜索态跨全部 Tab 汇总：否则「当前 Tab 不对」会变成搜不到功能的假象
  const showViews = isSearching || tab === '全部' || tab === '视图'
  const showModal = isSearching || tab === '全部' || tab === '模态'
  const visibleViews = showViews ? views.filter(matchView) : []
  const visibleModalCmds = showModal ? cmds.filter((c: any) => isModalEntry(c) && matchCmd(c)) : []
  const visibleCmds = cmds.filter(
    (c: any) =>
      !isModalEntry(c) &&
      (isSearching || tab === '全部' || c.group === tab) &&
      matchCmd(c),
  )

  // 分组卡片：视图区 + 模态窗口区（非采集的窗口类）+ 命令区（其余按 group）
  const groups: { key: string; label: string; icon: string; items: any[] }[] = []
  if (visibleViews.length > 0) {
    groups.push({
      key: 'views', label: '视图', icon: '🗺️',
      items: visibleViews.map((v: any) => {
        const open = app.workspace.getLeavesOfType(v.type).length > 0
        return {
          key: v.type, icon: v.icon, title: v.name, sub: v.type, desc: v.desc,
          badge: open ? '已开' : '已关', action: '打开', accent: true, disabled: false,
          onAction: () => openView(v), onPin: () => togglePin('view:' + v.type),
        }
      }),
    })
  }
  if (visibleModalCmds.length > 0) {
    groups.push({
      key: 'modal', label: '模态窗口', icon: '🪟',
      items: visibleModalCmds.map((c: any) => ({
        key: c.id, icon: GROUP_ICON[c.group] ?? '🪟', title: c.name, sub: c.id,
        desc: c.isHidden ? '已在设置中隐藏' : '',
        action: c.isHidden ? '已隐藏' : '打开', accent: !c.isHidden, disabled: c.isHidden,
        onAction: () => runCmd(c), onPin: () => togglePin('cmd:' + c.id),
      })),
    })
  }
  const order = (isSearching || tab === '全部') ? GROUP_ORDER : [tab]
  for (const g of order) {
    const list = visibleCmds.filter((c: any) => c.group === g)
    if (list.length === 0) continue
    groups.push({
      key: 'cmd-' + g, label: '命令 · ' + g, icon: GROUP_ICON[g] ?? '⚡',
      items: list.map((c: any) => ({
        key: c.id, icon: GROUP_ICON[g] ?? '⚡', title: c.name, sub: c.id,
        desc: c.isHidden ? '已在设置中隐藏' : '',
        action: c.isHidden ? '已隐藏' : '执行', accent: !c.isHidden, disabled: c.isHidden,
        onAction: () => runCmd(c), onPin: () => togglePin('cmd:' + c.id),
      })),
    })
  }

  // 常用 · 快捷入口（置顶）：从 settings.hubPinned 解析，星标固定跨会话持久化
  const pinnedItems = pinned.map((k: string) => resolvePinned(k)).filter(Boolean) as any[]
  // 搜索态下把常用一起纳入（否则「我明明固定过」却搜不到）；非搜索态常用只出现在首页
  if (isSearching && pinnedItems.length) {
    groups.unshift({ key: 'pinned', label: '常用 · 快捷入口', icon: '⭐', items: pinnedItems })
  }

  // 首页专属：最近错误与运行日志（只读快照，最多 5 条）
  const recentLogs: any[] = (plugin.getRecentLogs?.(5) as any[]) || []
  const logCount: number = plugin.getLogCount?.() ?? 0
  const logErrCount = logCount > 0
    ? ((plugin.getLogsByLevel?.('error') as any[]) || []).length
    : 0

  const wrap: React.CSSProperties = {
    display: 'flex', flexDirection: 'column', maxHeight: '82vh', color: 'var(--text-normal)',
    background: 'var(--background-primary)', fontFamily: 'var(--font-interface)',
  }
  const head: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px',
    borderBottom: '1px solid var(--background-modifier-border)',
  }
  const chip: React.CSSProperties = {
    border: '1px solid var(--background-modifier-border)', background: 'var(--background-secondary)',
    borderRadius: 999, padding: '4px 10px', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
  }
  const miniBtn: React.CSSProperties = {
    border: '1px solid var(--background-modifier-border)', background: 'transparent',
    borderRadius: 6, padding: '1px 8px', fontSize: 11, lineHeight: 1.7, cursor: 'pointer',
    color: 'var(--interactive-accent)',
  }
  const sectionTitle: React.CSSProperties = {
    fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', margin: '12px 2px 6px',
  }

  /** 首页：数据卡片 + 常用入口 + 错误日志。 */
  const renderHome = () => (
    <>
      {/* 实时数据看板（原有卡片，位置从"常驻顶部"挪进首页，内容不变） */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '4px 2px 0' }}>
        {[
          ['块', stats.blocks],
          ['主题', stats.themes],
          ['标签', stats.tags],
          ['已评分', stats.rated],
          ['复习记录', stats.reviews],
        ].map(([k, v]) => (
          <div key={k as string} style={{
            flex: '1 1 90px', minWidth: 90, padding: '8px 10px', borderRadius: 8,
            background: 'var(--background-secondary)', border: '1px solid var(--background-modifier-border)',
          }}>
            <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.1 }}>{v as number}</div>
            <div style={{ fontSize: 11, opacity: 0.65 }}>{k as string}</div>
          </div>
        ))}
      </div>

      {/* 常用 · 快捷入口 */}
      <div style={sectionTitle}>
        常用 · 快捷入口
        <span style={{ fontWeight: 400, opacity: 0.6, marginLeft: 6 }}>点行尾 ★ 固定 / 取消</span>
      </div>
      {pinnedItems.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.55, padding: '2px 2px 4px' }}>
          还没有固定项。在「全部 / 视图 / 命令」页里点任意一行右侧的 ★ 即可固定到首页。
        </div>
      ) : (
        <div className="hb-fh-card">
          <div className="hb-fh-card-head">
            <Icon name="⭐" />
            <span style={{ flex: 1 }}>已固定 {pinnedItems.length} 项</span>
          </div>
          {pinnedItems.map((it: any) => (
            <Row
              key={'pin·' + it.key}
              icon={it.icon}
              title={it.title}
              sub={it.sub}
              desc={it.desc}
              action={it.action}
              accent={it.accent}
              disabled={it.disabled}
              badge={it.badge}
              onPin={it.onPin}
              onAction={it.onAction}
            />
          ))}
        </div>
      )}

      {/* 错误与运行日志 */}
      <div style={{ ...sectionTitle, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1 }}>错误与运行日志</span>
        <span style={{ fontWeight: 400, opacity: 0.6 }}>
          {logCount === 0 ? '暂无' : `${logCount} 条${logErrCount ? ` · ${logErrCount} 个错误` : ''}`}
        </span>
        <button
          style={miniBtn}
          onClick={() => { plugin.openDiagnosticModal?.(); onClose() }}
        >查看全部</button>
      </div>
      {recentLogs.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.5, padding: '2px 2px 4px' }}>✅ 暂无日志，一切正常</div>
      ) : (
        recentLogs.map((e: any) => (
          <div
            key={String(e.timestamp) + e.message}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 8, margin: '0 2px 4px',
              padding: '5px 8px', borderRadius: 6, background: 'var(--background-secondary)',
            }}
          >
            <span style={{ flexShrink: 0, fontSize: 11, lineHeight: 1.5 }}>{LOG_ICON[e.level] ?? 'ℹ️'}</span>
            {/* 折行而不是截断：错误信息被省略号吃掉就等于没记 */}
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
              {e.category ? `[${e.category}] ` : ''}{e.message}
            </div>
            <span style={{ flexShrink: 0, fontSize: 10.5, opacity: 0.6 }}>
              {new Date(e.timestamp).toLocaleString('zh-CN', { hour12: false })}
            </span>
          </div>
        ))
      )}
    </>
  )

  return (
    <div style={{ ...wrap, background: 'var(--background-primary)' }}>
      {/* 功能中心不在知识田野容器内，拿不到庄园底纹，这里显式补回背景 */}
      <div style={head}>
        <span style={{ fontSize: 16, fontWeight: 700 }}>高亮块：功能导航</span>
        <span style={{ fontSize: 11, opacity: 0.6, flex: 1 }}>
          {views.length} 视图 · {cmds.length} 命令（自动同步，新增/删除功能会实时出现）
        </span>
        <span style={{ ...chip, padding: '2px 8px' }} onClick={onClose} title="关闭">✕</span>
      </div>

      <div style={{ padding: '10px 14px 0' }}>
        <input
          placeholder="搜索功能 / 命令 / 视图…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '7px 10px', fontSize: 13,
            borderRadius: 8, border: '1px solid var(--background-modifier-border)',
            background: 'var(--background-secondary)', color: 'var(--text-normal)',
          }}
        />
      </div>

      {/* 分组 Tab */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '10px 14px 4px' }}>
        {TABS.map((t) => (
          <span
            key={t}
            onClick={() => setTab(t)}
            style={{
              ...chip,
              background: tab === t ? 'var(--interactive-accent)' : 'var(--background-secondary)',
              color: tab === t ? 'var(--text-on-accent)' : 'var(--text-normal)',
              borderColor: tab === t ? 'var(--interactive-accent)' : 'var(--background-modifier-border)',
            }}
          >
            {t}
          </span>
        ))}
      </div>

      {/* 列表：首页 = 卡片 + 常用 + 日志；其余 Tab = 分组卡片（图标 + 标题 + 副标题 + 右侧动作） */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 14px 14px' }}>
        {!isSearching && tab === '首页' ? renderHome() : (
          <>
            {groups.length === 0 && <div style={emptyTip}>无匹配功能</div>}
            {groups.map((g) => (
              <div key={g.key} className="hb-fh-card">
                <div className="hb-fh-card-head">
                  <Icon name={g.icon} />
                  <span style={{ flex: 1 }}>{g.label}</span>
                  <span style={{ opacity: 0.55, fontWeight: 400 }}>{g.items.length}</span>
                </div>
                {g.items.map((it: any) => (
                  <Row
                    key={g.key + '·' + it.key}
                    icon={it.icon}
                    title={it.title}
                    sub={it.sub}
                    desc={it.desc}
                    action={it.action}
                    accent={it.accent}
                    disabled={it.disabled}
                    badge={it.badge}
                    onPin={it.onPin}
                    onAction={it.onAction}
                  />
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

const emptyTip: React.CSSProperties = {
  fontSize: 12, opacity: 0.5, padding: '6px 2px',
}

function Row({
  icon, title, sub, desc, action, accent, disabled, onAction, badge, onPin,
}: {
  icon: string
  title: string
  sub?: string
  desc?: string
  action: string
  accent?: boolean
  disabled?: boolean
  onAction: () => void
  badge?: string
  onPin?: () => void
}) {
  // 整行可点：此前只有右侧小按钮挂了 onclick，用户点行本体（九成面积）会以为「点了没反应」。
  // 行内按钮一律 stopPropagation，避免「行 + 按钮」双触发（视图会开一次再关一次）。
  const fire = () => { if (!disabled) onAction() }
  return (
    <div
      className="hb-fh-row"
      role="button"
      tabIndex={disabled ? -1 : 0}
      style={{ cursor: disabled ? 'default' : 'pointer' }}
      onClick={fire}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          fire()
        }
      }}
    >
      <Icon name={icon} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="hb-fh-row-title">{title}</div>
        {(desc || sub) && (
          <div className="hb-fh-row-sub">{desc ? `${desc} · ` : ''}{sub}</div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {/* 已开 / 已关 徽标：此前 Row 没接收 badge，导致这个状态从来没显示过 */}
        {badge && (
          <span
            style={{
              fontSize: 11, padding: '1px 6px', borderRadius: 999, whiteSpace: 'nowrap',
              border: `1px solid ${badge === '已开' ? 'var(--interactive-accent)' : 'var(--background-modifier-border)'}`,
              color: badge === '已开' ? 'var(--interactive-accent)' : 'var(--text-muted)',
            }}
          >{badge}</span>
        )}
        {/* 星标：同上，此前没接线到 Row，用户无法把功能固定到「常用」 */}
        {onPin && (
          <button
            className="hb-fh-star"
            title="固定到常用 / 取消固定"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 14, color: 'var(--text-muted)', padding: 2 }}
            onClick={(e) => { e.stopPropagation(); onPin() }}
          >★</button>
        )}
        <button
          className={'hb-fh-btn' + (accent ? ' hb-fh-btn--accent' : '')}
          disabled={!!disabled}
          onClick={(e) => { e.stopPropagation(); fire() }}
        >{action}</button>
      </div>
    </div>
  )
}
