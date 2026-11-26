import React from 'react'
import { HighlightBlock, DeletedBlockRecord } from '../../../../types.ts'
import { RococoCard } from './RococoCard'
import { buildChronicle } from '../utils/chronicle.ts'
import { MACARON_COLORS, DARK_MACARON_COLORS } from '../utils/macaron.ts'

const isDark = () => typeof document !== 'undefined' && document.body.classList.contains('theme-dark')
const colors = () => (isDark() ? DARK_MACARON_COLORS : MACARON_COLORS)

interface Props {
  healthSnapshots: Array<{ date?: string; overallHealth?: number; population?: number }>
  deletedBlocks: DeletedBlockRecord[]
  blocks: HighlightBlock[]
  population: number
  excellentCount: number
  /** 2026-11-09 S1：往期日报弹窗并入编年史，这两个动作搬到标题栏（功能不丢） */
  onExportSnapshots?: () => void
  onClearSnapshots?: () => void
}

const miniBtn: React.CSSProperties = {
  height: 'auto', minHeight: 32, padding: '3px 10px', fontSize: '11px', borderRadius: '8px', cursor: 'pointer',
  background: 'transparent', border: '1px solid var(--background-modifier-border)', color: 'var(--text-normal)',
}

const kindAccent: Record<string, string> = {
  founded: '#5a9e6f', snapshot: '#c9822f', departed: '#c0623f', milestone: '#c9a227',
}

const fmtDate = (ts: number) => {
  const d = new Date(ts)
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

/** 小镇编年史（第二阶段备选 ⑦）：叙事化时间线，融合快照/搬离/建镇日/当前里程碑。 */
export const TownChronicle: React.FC<Props> = ({ healthSnapshots, deletedBlocks, blocks, population, excellentCount, onExportSnapshots, onClearSnapshots }) => {
  const c = colors()
  const entries = buildChronicle({ healthSnapshots, deletedBlocks, blocks, population, excellentCount })
  // 倒序：最新在上
  const ordered = [...entries].reverse()

  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <span style={{ fontSize: '16px' }}>📜</span>
        <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>小镇编年史</h3>
        <span style={{ fontSize: '11px', color: c.textMuted }}>· 叙事时间线 · {entries.length} 件</span>
        {(onExportSnapshots || onClearSnapshots) && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {onExportSnapshots && <button style={miniBtn} onClick={onExportSnapshots}>📥 导出快照</button>}
            {onClearSnapshots && <button style={miniBtn} onClick={onClearSnapshots}>🗑️ 清空快照</button>}
          </div>
        )}
      </div>

      {ordered.length === 0 ? (
        <div style={{ padding: '20px', textAlign: 'center', fontSize: '12px', color: c.textMuted, fontStyle: 'italic' }}>
          小镇历史尚短，随着居民入住与体检，故事会在这里慢慢写就。
        </div>
      ) : (
        <div style={{ position: 'relative', paddingLeft: '22px' }}>
          {/* 时间线竖线 */}
          <div style={{
            position: 'absolute', left: '7px', top: '6px', bottom: '6px', width: '2px',
            background: 'linear-gradient(180deg, var(--hb-rococo-matte-gold), rgba(201,168,108,0.15))',
          }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {ordered.map((e, i) => {
              const accent = kindAccent[e.kind]
              return (
                <div key={`${e.ts}-${i}`} style={{ position: 'relative' }}>
                  {/* 时间线圆点 */}
                  <div style={{
                    position: 'absolute', left: '-19px', top: '14px', width: '12px', height: '12px', borderRadius: '50%',
                    background: accent, border: '2px solid var(--background-primary, #fff)',
                    boxShadow: `0 0 0 1px ${accent}`,
                  }} />
                  <RococoCard innerFrame={false} ornament={false} style={{ padding: '10px 14px', borderLeft: `4px solid ${accent}` }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif' }}>
                        {e.emoji} {e.title}
                      </span>
                      <span style={{ fontSize: '10px', color: c.textMuted }}>{fmtDate(e.ts)}</span>
                    </div>
                    <div style={{ fontSize: '11px', color: c.textMuted, marginTop: '3px', lineHeight: 1.45 }}>{e.desc}</div>
                  </RococoCard>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
