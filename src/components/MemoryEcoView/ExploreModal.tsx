import React from 'react'
import { EXPLORE_SEEDS, ExploreMode } from './utils/explore'
import { EcoCardCorner } from './EcoCard'

interface ExploreModalProps {
  onPick: (mode: ExploreMode) => void
  onClose: () => void
}

/** 🧭 探索模式 · 种子选择弹窗（补强好奇心：重温 / 联结 / 拾遗） */
export const ExploreModal: React.FC<ExploreModalProps> = ({ onPick, onClose }) => {
  return (
    <div className="hb-memory-modal-backdrop" onClick={onClose}>
      <div className="hb-memory-explore-picker hb-eco-card-tint" onClick={(e) => e.stopPropagation()}>
        <EcoCardCorner variant="forest" />
        <div className="hb-memory-explore-picker-header">
          <span className="hb-memory-explore-picker-title">🧭 探索模式</span>
          <button className="hb-memory-modal-close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="hb-memory-explore-picker-sub">
          跟随好奇心，重温与发现 · <b>不占每日复习配额</b>
        </div>
        <div className="hb-memory-explore-seed-list">
          {EXPLORE_SEEDS.map((seed) => (
            <button
              key={seed.mode}
              className="hb-memory-explore-seed"
              onClick={() => onPick(seed.mode)}
            >
              <span className="hb-memory-explore-seed-icon">{seed.icon}</span>
              <span className="hb-memory-explore-seed-text">
                <span className="hb-memory-explore-seed-title">{seed.title}</span>
                <span className="hb-memory-explore-seed-desc">{seed.desc}</span>
              </span>
              <span className="hb-memory-explore-seed-arrow">→</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
