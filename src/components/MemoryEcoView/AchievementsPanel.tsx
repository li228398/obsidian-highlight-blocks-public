import React, { useState } from 'react'
import { EcoCardCorner } from './EcoCard'
import { ProgressBar } from '../gamification/ProgressBar'

export interface Achievement {
  id: string
  name: string
  description: string
  icon: string
  unlocked: boolean
  unlockedAt?: number
  progress: number
  target: number
  category: 'forest' | 'glacier' | 'swamp' | 'volcano' | 'explorer'
}

interface Props {
  achievements: Achievement[]
  onClose: () => void
}

export const AchievementsPanel: React.FC<Props> = ({ achievements, onClose }) => {
  const [activeCategory, setActiveCategory] = useState<string>('all')

  const categories = [
    { id: 'all', name: '🏆 全部', color: '#f59e0b', className: 'category-all' },
    { id: 'forest', name: '🌳 森林', color: '#22c55e', className: 'category-forest' },
    { id: 'glacier', name: '❄️ 冰川', color: '#3b82f6', className: 'category-glacier' },
    { id: 'swamp', name: '🫧 沼泽', color: '#84cc16', className: 'category-swamp' },
    { id: 'volcano', name: '🔥 火山', color: '#ef4444', className: 'category-volcano' },
    { id: 'explorer', name: '🧭 探索', color: '#a855f7', className: 'category-explorer' }
  ]

  const filteredAchievements = activeCategory === 'all' 
    ? achievements 
    : achievements.filter(a => a.category === activeCategory)

  const unlockedCount = achievements.filter(a => a.unlocked).length
  const totalCount = achievements.length

  return (
    <div className="hb-achievements-overlay" onClick={onClose}>
      <div className="hb-achievements-content hb-eco-card-tint" onClick={(e) => e.stopPropagation()}>
        <EcoCardCorner variant="fruit" />
        <div className="hb-achievements-header">
          <div className="hb-achievements-title">
            <span>🏆</span>
            <span>成就系统</span>
          </div>
          <div className="hb-achievements-progress">{unlockedCount} / {totalCount}</div>
          <button className="hb-achievements-close" onClick={onClose}>✕</button>
        </div>

        <div className="hb-achievements-category-tabs">
          {categories.map(cat => (
            <button
              key={cat.id}
              className={`hb-achievements-category-tab ${activeCategory === cat.id ? cat.className : ''}`}
              onClick={() => setActiveCategory(cat.id)}
              aria-current={activeCategory === cat.id ? 'page' : undefined}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="hb-achievements-grid">
          {filteredAchievements.map(achievement => (
            <div 
              key={achievement.id} 
              className={`hb-achievements-card ${achievement.unlocked ? 'unlocked' : ''}`}
            >
              <div className={`hb-achievements-icon ${achievement.unlocked ? '' : 'locked'}`}>
                {achievement.icon}
              </div>
              <div className="hb-achievements-info">
                <div className={`hb-achievements-name ${achievement.unlocked ? '' : 'locked'}`}>
                  {achievement.name}
                </div>
                <div className="hb-achievements-desc">{achievement.description}</div>
              </div>
              {!achievement.unlocked && achievement.target > 1 && (
                <ProgressBar
                  trackClassName="hb-achievements-progress-container"
                  fillClassName="hb-achievements-progress-bar"
                  value={achievement.progress}
                  max={achievement.target}
                />
              )}
              {achievement.unlocked && achievement.unlockedAt && (
                <div className="hb-achievements-unlocked-badge">
                  🎉 {new Date(achievement.unlockedAt).toLocaleDateString()}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}