import { useMemo } from 'react'

import { Notice } from 'obsidian'
import { HighlightBlock } from '../../types'
import { FishDiscovery } from '../model'
import { copyText } from '../../../utils/clipboard'

export function FisheryPanel(props: {
  hideAdvanced: boolean
  blocks: HighlightBlock[]
  fishTankList: any[]
  fishDiscoveries: FishDiscovery[]
  fishMode: FishDiscovery['kind'] | 'fishing'
  showTank: boolean
  ignoredDisc: string[]
  fishWater: string
  fishTheme: string
  fishCasting: boolean
  fishCatch: HighlightBlock[]
  setShowTank: (v: boolean) => void
  setFishMode: (m: FishDiscovery['kind'] | 'fishing') => void
  setScanNonce: (fn: (x: number) => number) => void
  fishClearIgnored: () => void
  fishRemoveTank: (id: string) => void
  onNavigate: (filePath: string, lineNumber?: number, blockId?: string) => void
  addToWorkshop: (ids: string[]) => void
  fishToField: (id: string) => void
  enterPasture: (id: string) => void
  fishClearTank: () => void
  fishBridgeCard: (d: FishDiscovery) => void
  fishIgnore: (key: string) => void
  setFishWater: (v: any) => void
  setFishTheme: (v: string) => void
  fishCast: (n: number) => void
  fishKeep: (id: string) => void
  fishRelease: (id: string) => void
  preview: (text: string, len: number) => string
}) {
  const {
    hideAdvanced, blocks, fishTankList, fishDiscoveries, fishMode, showTank, ignoredDisc,
    fishWater, fishTheme, fishCasting, fishCatch, setShowTank, setFishMode, setScanNonce,
    fishClearIgnored, fishRemoveTank, onNavigate, addToWorkshop, fishToField, enterPasture,
    fishClearTank, fishBridgeCard, fishIgnore, setFishWater,
    setFishTheme, fishCast, fishKeep, fishRelease, preview,
  } = props
  // id → block 索引：原先在 map 里 blocks.find()，等于「收藏条数 × 全库卡数」次比较，
  // 收藏一大就明显卡；一次建 Map 降到 O(1) 查。
  const blockById = useMemo(() => {
    const m = new Map<string, HighlightBlock>()
    for (const b of blocks) m.set(b.id, b)
    return m
  }, [blocks])
  // 三类关联各扫一遍全表 → 一次遍历出三个计数
  const discCount = useMemo(() => {
    const c = { bridge: 0, mirror: 0, echo: 0 }
    for (const d of fishDiscoveries) { if (d.kind === 'bridge') c.bridge++; else if (d.kind === 'mirror') c.mirror++; else if (d.kind === 'echo') c.echo++ }
    return c
  }, [fishDiscoveries])
  const castTip = useMemo(() => ['🌊 浮漂微微晃动…','🎣 鱼线紧绷，有东西上钩了…','💦 水面泛起涟漪…','⏳ 耐心等待，鱼儿正在试探…'][Math.floor(Math.random() * 4)], [])
  return (
      <div className="fm-section fm-section--fishery" id="fm-sec-fishery" style={{ display: hideAdvanced ? 'none' : undefined }}>
      <div className="fm-tabpane" data-tab="fishery">
        <div className="fm-head">
          <div className="fm-badge">🎣</div>
          <div>
            <div className="fm-title">偶遇 · 今天漂来三对</div>
            <div className="fm-sub">内部勘探：发现卡片间的潜在关联 + 随机偶遇被遗忘的碎片</div>
          </div>
          <button className="fm-btn" style={{ marginLeft: 'auto' }} onClick={() => setShowTank(!showTank)}>⭐ 收藏（{fishTankList.length}）</button>
        </div>
        <div className="fm-insight fm-insight--fishery"><span className="fm-insight-ico">🎣</span><span className="fm-insight-txt">{fishTankList.length === 0 ? '收藏空空，去「🎲 再来一对」偶遇被遗忘的卡片吧 —— 每一对都是随机的 ✨' : <>收藏有 <b>{fishTankList.length}</b> 条素材，已发现关联 <b>{fishDiscoveries.length}</b> 处</>}{fishDiscoveries.length > 0 ? ' · 桥梁/镜像/回声帮你串联散落知识' : ''}</span></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
          <button className={'fm-chip' + (fishMode === 'fishing' ? ' active' : '')} onClick={() => setFishMode('fishing')}>🎲 抽一对</button>
          <button className={'fm-chip' + (fishMode === 'bridge' ? ' active' : '')} onClick={() => setFishMode('bridge')}>🌉 桥梁 {discCount.bridge}</button>
          <button className={'fm-chip' + (fishMode === 'mirror' ? ' active' : '')} onClick={() => setFishMode('mirror')}>🪞 镜像 {discCount.mirror}</button>
          <button className={'fm-chip' + (fishMode === 'echo' ? ' active' : '')} onClick={() => setFishMode('echo')}>🔔 回声 {discCount.echo}</button>
          <button className="fm-chip" onClick={() => setScanNonce((x) => x + 1)}>🔄 重新扫描</button>
          <button className="fm-chip" onClick={() => {
            if (!window.confirm('清理 ' + ignoredDisc.length + ' 条忽略项？\n这些偶遇配对会重新出现，你可以再次忽略。')) return
            void fishClearIgnored()
          }}>🧹 清理忽略项（{ignoredDisc.length}）</button>
        </div>
        {showTank && (
          <div className="fm-detail" style={{ marginTop: '10px' }}>
            <div className="fm-subhead" style={{ marginTop: 0 }}>⭐ 收藏 · 备用对 <span className="fm-count">{fishTankList.length}</span></div>
            {fishTankList.length === 0 && <div className="fm-empty"><span className="fm-empty-ico">🐟</span>收藏空的 —— 去「抽一对」收几对关联。</div>}
            {fishTankList.length > 0 && (
              <div className="fm-sub" style={{ marginTop: 0, marginBottom: '6px' }}>
                收藏 = 抽对时的<b>暂存处</b>（还没决定去哪）；确认优质后点「去复筛」，别让同一块在两个池子里长期待着。
              </div>
            )}
            <div className="fm-scroll-list">
              {fishTankList.map((f) => {
                const b = blockById.get(f.id)
                if (!b) return (
                  <div key={f.id} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><span style={{ flex: 1, opacity: 0.5, fontSize: '12px' }}>（卡片已删除）</span><button className="fm-btn danger" onClick={() => fishRemoveTank(f.id)}>移出</button></div>
                )
                return (
                  <div key={f.id} style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click() } }} style={{ flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '12.5px', cursor: 'pointer' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)} title="点击跳转原文">📌 {b.title || ''}</span>
                    <span style={{ fontSize: '11px', opacity: 0.55 }}>{(b.theme ? '#' + b.theme + ' · ' : '') + '收于 ' + new Date(f.at).toLocaleDateString('zh-CN')}</span>
                    <button className="fm-btn ghost" onClick={() => { void copyText(b.content || b.title || '', { ok: '已复制内容', label: '偶遇·复制内容' }) }}>复制</button>
                    <button className="fm-btn" onClick={() => addToWorkshop([b.id])}>送加工区</button>
                    <button className="fm-btn" onClick={() => fishToField(b.id)}>放初筛</button>
                    <button className="fm-btn" onClick={() => enterPasture(b.id)} title="优质发现直接进复筛（省掉再走一遍初筛）">去复筛</button>
                    <button className="fm-btn danger" onClick={() => fishRemoveTank(f.id)}>移出</button>
                  </div>
                )
              })}
            </div>
            {fishTankList.length > 0 && <button className="fm-btn danger" style={{ marginTop: '8px' }} onClick={fishClearTank}>一键清空收藏</button>}
          </div>
        )}
        {fishMode !== 'fishing' && (() => {
          const all = fishDiscoveries.filter((d) => d.kind === fishMode)
          const list = all.slice(0, 24)
          return (
            <div style={{ marginTop: '10px' }}>
              {list.length === 0 && <div className="fm-empty">暂无发现：给卡片多打标签、积累近期卡片后再来勘探，或点「重新扫描」🔍</div>}
              {all.length > 24 && <div className="fm-sub" style={{ marginTop: 0, marginBottom: '6px' }}>仅显示前 24 处，还有 {all.length - 24} 处未展示 —— 可换个模式看看，或先处理当前这批。</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {list.map((d) => (
                  <div key={d.key} className="fm-card" style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 600, opacity: 0.8 }}>{(d.kind === 'bridge' ? '🌉 标签共现' : d.kind === 'mirror' ? '🪞 文本相似' : '🔔 时间路径') + ' · ' + d.evidence}</div>
                    <div className="fm-selgrid" style={{ marginTop: '6px' }}>
                      {[d.a, d.b].map((b, bi) => (
                        <div key={b.id + '-' + bi} className="fm-selcard" style={{ overflow: 'visible' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)} title="点击跳转原文">
                          <div className="fm-selcard-title">{(b.theme ? '【' + b.theme + '】' : '') + (b.title || '(无标题)')}</div>
                          {b.content && b.content !== b.title && (
                            <div className="fm-selcard-body fm-selcard-body--collapsed">{preview(b.content, 120)}</div>
                          )}
                          {b.content && b.content.length > 120 && (
                            <details style={{ marginTop: '4px' }} onClick={(e) => e.stopPropagation()}>
                              <summary style={{ cursor: 'pointer', color: 'var(--interactive-accent)', fontSize: '11px', userSelect: 'none' }}>展开（{b.content.length} 字）</summary>
                              <div style={{ whiteSpace: 'pre-wrap', marginTop: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>{b.content}</div>
                            </details>
                          )}
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                      <button className="fm-btn primary" onClick={() => fishBridgeCard(d)}>{d.kind === 'mirror' ? '合并关联' : '建立桥接'}</button>
                      <button className="fm-btn" onClick={() => addToWorkshop([d.a.id, d.b.id])}>双卡送加工区</button>
                      <button className="fm-btn ghost" onClick={() => fishIgnore(d.key)}>忽略</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
        {fishMode === 'fishing' && (
          <div style={{ marginTop: '10px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <select className="dropdown" value={fishWater} onChange={(e) => setFishWater(e.target.value as any)}>
                <option value="all">全部卡片</option>
                <option value="recent7">最近 7 天</option>
                <option value="recent30">最近 30 天</option>
                <option value="star3">3 星卡片</option>
                <option value="theme">指定主题</option>
              </select>
              {fishWater === 'theme' && (
                <select className="dropdown" value={fishTheme} onChange={(e) => setFishTheme(e.target.value)}>
                  <option value="">选择主题…</option>
                  {Array.from(new Set(blocks.map((b) => b.theme || '').filter(Boolean))).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              )}
              <button className="fm-btn primary" disabled={fishCasting} onClick={() => fishCast(1)}>🎲 再来一对</button>
              <button className="fm-btn" disabled={fishCasting} onClick={() => fishCast(5)}>🎣×5 连抛</button>
            </div>
            {fishCasting && (
              <div className="fm-empty" style={{ marginTop: '14px', textAlign: 'center' }}>
                <div style={{ fontSize: '28px', animation: 'hb-fish-bob 1.2s ease-in-out infinite', marginBottom: '6px' }}>🎣</div>
                <div>{castTip}</div>
              </div>
            )}
            {!fishCasting && fishCatch.length === 0 && <div className="fm-empty" style={{ marginTop: '8px' }}>抛一竿看看今天抽到什么 —— 每一竿都可能是被遗忘的宝藏 ✨</div>}
            {!fishCasting && fishCatch.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
              {fishCatch.map((b) => (
                <div key={b.id} className="fm-card" style={{ padding: '10px 12px' }}>
                  <div style={{ fontWeight: 600, cursor: 'pointer' }} onClick={() => onNavigate(b.filePath, b.lineNumber, b.id)} title="点击跳转原文">🐠 {(b.theme ? '【' + b.theme + '】' : '') + (b.title || '(无标题)')}</div>
                  {b.content && b.content !== b.title && (
                    <div style={{ fontSize: '12px', lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-normal)', maxHeight: '4.8em', overflow: 'hidden', marginTop: '4px' }}>{preview(b.content, 120)}</div>
                  )}
                  {b.content && b.content.length > 120 && (
                    <details style={{ fontSize: '12px', opacity: 0.78 }} onClick={(e) => e.stopPropagation()}>
                      <summary style={{ cursor: 'pointer', color: 'var(--interactive-accent)', fontSize: '11px', userSelect: 'none' }}>展开（{b.content.length} 字）</summary>
                      <div style={{ whiteSpace: 'pre-wrap', marginTop: '4px' }}>{b.content}</div>
                    </details>
                  )}
                  <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                    <button className="fm-btn primary" onClick={() => fishKeep(b.id)}>收竿入缸</button>
                    <button className="fm-btn" onClick={() => { void copyText(b.content || b.title || '', { ok: '已复制内容', label: '偶遇·复制内容' }) }}>复制</button>
                    <button className="fm-btn ghost" onClick={() => fishRelease(b.id)} title="不入收藏、也不进回收站，仅从本次抽到的对里移除">换一对</button>
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
        )}
      </div>
      </div>
  )
}
