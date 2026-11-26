import { Notice } from 'obsidian'
import { HighlightBlock } from '../../types'
import { copyText } from '../../../utils/clipboard'

interface DormantTiers { shallow: HighlightBlock[]; deep: HighlightBlock[]; long: HighlightBlock[] }

export function BarnPanel(props: {
  /** 把词标签插入当前编辑器光标处（面板不直接依赖 app，由主视图注入） */
  insertTag: (t: string) => void
  hideAdvanced: boolean
  busy: boolean
  archivedBlocks: HighlightBlock[]
  liveDiscarded: HighlightBlock[]
  discardedMap: Map<string, number>
  dormantBlocks: HighlightBlock[]
  dormantTiers: DormantTiers
  compostLexicon: string[]
  archiveProcessed: () => void
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  wakeBlock: (id: string) => void
  recoverBlock: (id: string) => void
  rebornBlock: (id: string) => void
  shatterBlock: (id: string) => void
}) {
  const { insertTag, hideAdvanced, busy, archivedBlocks, liveDiscarded, discardedMap, dormantBlocks, dormantTiers, compostLexicon, archiveProcessed, onNavigate, wakeBlock, recoverBlock, rebornBlock, shatterBlock } = props
  return (
      <div className="fm-section fm-section--barn" id="fm-sec-barn" style={{ display: hideAdvanced ? 'none' : undefined }}>
      <div className="fm-tabpane" data-tab="barn">
        <div className="fm-head">
          <div className="fm-badge">🧺</div>
          <div>
            <div className="fm-title">旧料 · 沉淀与找回</div>
            <div className="fm-sub">收进旧料的块长期封存；最近放走的只留 7 天可找回</div>
          </div>
          <button className="fm-btn" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => {
            if (!window.confirm('一键归档已处理的卡片？\n' + liveDiscarded.length + ' 张最近丢弃的卡片将被长期封存（仍可「唤醒」回资源池）。')) return
            archiveProcessed()
          }}>一键归档已处理</button>
        </div>
        <div className="fm-insight fm-insight--barn"><span className="fm-insight-ico">🍂</span><span className="fm-insight-txt">{archivedBlocks.length === 0 ? '还没有收进旧料卡片，归档后可长期封存释放视野' : <>已收进旧料 <b>{archivedBlocks.length}</b> 张，休眠封存保持系统轻盈</>}{liveDiscarded.length > 0 ? <> · 最近丢弃 <b>{liveDiscarded.length}</b> 张（7 天内可找回）</> : ''}</span></div>

        <div className="fm-barn-guide">
          <div style={{ fontWeight: 700, marginBottom: 2 }}>🧭 该走哪个出口？（三个词对应三种意图，别混用）</div>
          <div>📥 <b>收进旧料</b>：长期封存、想留着但不想看见 —— 随时可「唤醒」回资源池</div>
          <div>🗑 <b>丢弃</b>：当下不要了 —— 7 天内可「找回」，过期才真删除</div>
          <div>⚡ <b>粉碎</b>：彻底销毁并把主题词记进「重复丢掉的词」 —— <b>不可找回</b></div>
          <div style={{ opacity: 0.72, marginTop: 2 }}>🌙 <b>休眠</b>不是你主动选的：系统按闲置天数自动判定，用「重生」唤醒或「粉碎」处理</div>
        </div>

        <div className="fm-subhead" style={{ marginTop: 0 }}>📥 已收进旧料 <span className="fm-count">{archivedBlocks.length}</span></div>
        {archivedBlocks.length > 50 && <div className="fm-sub" style={{ marginTop: 0, marginBottom: '4px' }}>仅显示最近 50 张，共 {archivedBlocks.length} 张</div>}
        {archivedBlocks.length === 0 && <div className="fm-empty"><span className="fm-empty-ico">📥</span>还没有旧料：收件箱「收进旧料」或上方按钮可归档</div>}
        <div className="fm-scroll-list">
          {archivedBlocks.slice(0, 50).map((b) => {
            const preview = (b.content ?? '').replace(/\s+/g, ' ').trim()
            const showTitle = b.title || '(无标题)'
            return (
              <div key={b.id} className="fm-row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>
                  <div style={{ fontWeight: 600, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{showTitle}</div>
                  {preview && <div style={{ fontSize: '11px', opacity: 0.65, lineHeight: 1.45, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{preview}</div>}
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, marginLeft: '8px' }}>
                  <button className="fm-btn ghost" onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>查看</button>
                  <button className="fm-btn primary" onClick={() => wakeBlock(b.id)} disabled={busy}>唤醒</button>
                </div>
              </div>
            )
          })}
        </div>

        <div className="fm-subhead" style={{ marginTop: 14 }}>🗑 最近丢弃 <span className="fm-count">{liveDiscarded.length}</span>（7 天内可找回）</div>
        {liveDiscarded.length > 50 && <div className="fm-sub" style={{ marginTop: 0 }}>仅显示最近 50 张，共 {liveDiscarded.length} 张</div>}
        {liveDiscarded.length === 0 && <div className="fm-empty"><span className="fm-empty-ico">🗑️</span>暂无丢弃的卡片</div>}
        <div className="fm-scroll-list">
          {liveDiscarded.slice(0, 50).map((b) => {
            const at = discardedMap.get(b.id) ?? 0
            const days = Math.max(0, Math.ceil((7 * 86400000 - (Date.now() - at)) / 86400000))
            const preview = (b.content ?? '').replace(/\s+/g, ' ').trim()
            const showTitle = b.title || '(无标题)'
            return (
              <div key={b.id} className="fm-row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 600, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{showTitle}</span>
                    <span style={{ fontSize: '11px', opacity: 0.55, flexShrink: 0 }}>{days} 天后清除</span>
                  </div>
                  {preview && <div style={{ fontSize: '11px', opacity: 0.65, lineHeight: 1.45, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{preview}</div>}
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, marginLeft: '8px' }}>
                  <button className="fm-btn ghost" onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>查看</button>
                  <button className="fm-btn primary" onClick={() => recoverBlock(b.id)} disabled={busy}>找回</button>
                </div>
              </div>
            )
          })}
        </div>
      {/* 堆肥长期不动 · 分级休眠 */}
      <div className="fm-subhead" style={{ marginTop: 14 }}>🌙 长期不动 <span className="fm-count">{dormantBlocks.length}</span>（闲置达阈值后自动判定 · 非⭐3，可重生或粉碎）</div>
      {dormantBlocks.length === 0 && <div className="fm-empty"><span className="fm-empty-ico">🌙</span>暂无休眠卡片</div>}
      {(() => {
        const renderTier = (label: string, list: HighlightBlock[]) => list.length === 0 ? null : (
          <div key={label} style={{ marginBottom: 8 }}>
            <div className="fm-subhead" style={{ fontSize: 12, opacity: 0.8 }}>{label} <span className="fm-count">{list.length}</span></div>
            <div className="fm-scroll-list">
              {list.map((b) => (
                <div key={b.id} className="fm-row">
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.7 }}>{b.title || ''}</span>
                  <button className="fm-btn ghost" onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)}>查看</button>
                  <button className="fm-btn primary" onClick={() => rebornBlock(b.id)} disabled={busy}>重生</button>
                  <button className="fm-btn danger" onClick={() => shatterBlock(b.id)} disabled={busy}>粉碎</button>
                </div>
              ))}
            </div>
          </div>
        )
        return (
          <>
            {renderTier('🌒 浅眠（180 天 ~ 1 年）', dormantTiers.shallow)}
            {renderTier('🌑 深眠（1 ~ 2 年）', dormantTiers.deep)}
            {renderTier('🕳 长眠（2 年以上）', dormantTiers.long)}
          </>
        )
      })()}
      {/* 🌱 重复丢掉的词：粉碎卡片析出的可复用养分 */}
      {compostLexicon.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="fm-subhead" style={{ fontSize: 12, opacity: 0.8 }}>🌱 重复丢掉的词 <span className="fm-count">{compostLexicon.length}</span>（点标签复制，或点 ⤶ 插入到光标处）</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {compostLexicon.map((t) => (
              <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                <button className="fm-btn ghost" style={{ borderRadius: 999, fontSize: 12, padding: '2px 10px' }} onClick={() => { void copyText('#' + t, { ok: '已复制 #' + t, label: '旧料·复制标签' }) }}>#{t}</button>
                <button className="fm-btn ghost" style={{ fontSize: 11, padding: '2px 7px' }} title={'把 #' + t + ' 插入到光标处'} onClick={() => insertTag(t)}>⤶</button>
              </span>
            ))}
          </div>
        </div>
      )}

      </div>

      </div>
  )
}
