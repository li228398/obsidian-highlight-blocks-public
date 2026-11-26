import React, { useMemo } from 'react'
import { HighlightBlock } from '../../types'
import { getBlockDir } from '../BatchReviewModal'

export interface CustomStudyPanelProps {
  blocks: HighlightBlock[]
  tags: string[]
  folder: string
  upcomingDays: number
  favoriteOnly: boolean
  presets: { name: string; filter: { tags?: string[]; folder?: string; includeUpcomingDays?: number; favoriteOnly?: boolean } }[]
  onTagsChange: (t: string[]) => void
  onFolderChange: (f: string) => void
  onDaysChange: (d: number) => void
  onFavoriteChange: (v: boolean) => void
  onLoadPreset: (index: number) => void
  onDeletePreset: (index: number) => void
  onSavePreset: () => void
  presetName: string
  onPresetNameChange: (s: string) => void
  onStart: () => void
  onClose: () => void
}

export const CustomStudyPanel: React.FC<CustomStudyPanelProps> = ({
  blocks, tags, folder, upcomingDays, favoriteOnly, presets, onTagsChange, onFolderChange, onDaysChange, onFavoriteChange,
  onLoadPreset, onDeletePreset, onSavePreset, presetName, onPresetNameChange, onStart, onClose
}) => {
  const availableTags = useMemo(
    () => Array.from(new Set(blocks.flatMap(b => b.tags || []))).sort(),
    [blocks]
  )
  const availableFolders = useMemo(
    () => Array.from(new Set(blocks.map(b => getBlockDir(b.filePath)))).filter(Boolean).sort(),
    [blocks]
  )

  const toggleTag = (t: string) => {
    onTagsChange(tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t])
  }

  const hasCondition = tags.length > 0 || !!folder || upcomingDays > 0 || favoriteOnly

  return (
    <div className="hb-custom-study-panel">
      <div className="hb-custom-study-header">
        <span>🎯 自定义复习</span>
        <button className="hb-memory-modal-close-btn" onClick={onClose} style={{ color: 'var(--text-muted)' }}>✕</button>
      </div>

      <div className="hb-custom-study-section">
        <div className="hb-custom-study-label">按标签（可多选）</div>
        <div className="hb-custom-study-tags">
          {availableTags.length === 0 && <span className="hb-custom-study-hint">暂无标签</span>}
          {availableTags.map(t => (
            <label key={t} className={`hb-custom-study-tag ${tags.includes(t) ? 'active' : ''}`}>
              <input type="checkbox" checked={tags.includes(t)} onChange={() => toggleTag(t)} />
              {t}
            </label>
          ))}
        </div>
      </div>

      <div className="hb-custom-study-section">
        <div className="hb-custom-study-label">按文件夹</div>
        <select
          className="hb-custom-study-select"
          value={folder}
          onChange={e => onFolderChange(e.target.value)}
        >
          <option value="">全部文件夹</option>
          {availableFolders.map(f => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </div>

      <div className="hb-custom-study-section">
        <div className="hb-custom-study-label">提前复习（纳入 N 天内到期）</div>
        <div className="hb-custom-study-days">
          <input
            type="range" min={0} max={60} value={upcomingDays}
            onChange={e => onDaysChange(Number(e.target.value))}
          />
          <span className="hb-custom-study-days-value">
            {upcomingDays === 0 ? '仅逾期/新卡' : `${upcomingDays} 天`}
          </span>
        </div>
        <div className="hb-custom-study-hint">0=仅逾期；填 30 包含近 30 天到期；填 60 几乎包含全部</div>
      </div>

      <div className="hb-custom-study-section">
        <label className="hb-custom-study-fav">
          <input type="checkbox" checked={favoriteOnly} onChange={e => onFavoriteChange(e.target.checked)} />
          仅复习收藏的高亮块（未设任何条件时，默认复习全部收藏块）
        </label>
      </div>

      {presets.length > 0 && (
        <div className="hb-custom-study-section">
          <div className="hb-custom-study-label">预设卡组（点击载入筛选条件）</div>
          <div className="hb-custom-study-presets">
            {presets.map((p, i) => (
              <div key={i} className="hb-custom-study-preset">
                <button className="hb-custom-study-preset-load" onClick={() => onLoadPreset(i)} title={JSON.stringify(p.filter)}>
                  {p.name}
                </button>
                <button className="hb-custom-study-preset-del" onClick={() => onDeletePreset(i)} title="删除预设">✕</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="hb-custom-study-section hb-custom-study-save">
        <input
          className="hb-custom-study-preset-name"
          type="text"
          placeholder="预设名称（留空自动命名）"
          value={presetName}
          onChange={e => onPresetNameChange(e.target.value)}
        />
        <button className="hb-custom-study-save-btn" onClick={onSavePreset} disabled={!hasCondition}>
          保存当前条件为预设
        </button>
      </div>

      <button
        className="hb-custom-study-start"
        onClick={onStart}
        disabled={!hasCondition}
      >
        开始自定义复习
      </button>
    </div>
  )
}
