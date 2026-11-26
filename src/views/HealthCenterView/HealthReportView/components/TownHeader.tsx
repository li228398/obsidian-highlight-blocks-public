import React, { useState, useEffect } from 'react';
import { townMetaphors } from '../../../../components/MetaphorDict.ts';
import { MetaphorModal, ConceptTip } from '../../../../components/ConceptTip.tsx';
import { useNow } from '../utils/useNow.ts';
import { getSeasonData } from '../utils/season.ts';

interface RecommendedTask {
  priority: 'urgent' | 'important' | 'suggestion';
  icon: string;
  title: string;
  description: string;
  count: number;
  action: () => void;
}

interface Props {
  signature: string;
  weatherEmoji: string;
  weatherDesc: string;
  textMuted: string;
  greeting: string;
  weatherDescription: string;
  todayHighlight: string;
  summaryItems: Array<{ icon: string; text: string; color?: string }>;
  townMessages: Array<{ icon: string; from: string; content: string }>;
  onViewAllMessages?: () => void;
  seasonEmoji?: string;
  seasonName?: string;
  seasonDescription?: string;
  recommendedTasks?: RecommendedTask[];
}

const getTimeOfDay = (hour: number): { emoji: string; label: string } => {
  if (hour >= 5 && hour < 8) return { emoji: '🌅', label: '清晨' };
  if (hour >= 8 && hour < 12) return { emoji: '☀️', label: '上午' };
  if (hour >= 12 && hour < 14) return { emoji: '🌤️', label: '中午' };
  if (hour >= 14 && hour < 18) return { emoji: '🌤️', label: '下午' };
  if (hour >= 18 && hour < 21) return { emoji: '🌆', label: '傍晚' };
  return { emoji: '🌙', label: '夜晚' };
};

export const TownHeader: React.FC<Props> = ({ 
  signature, 
  weatherEmoji, 
  weatherDesc, 
  textMuted,
  greeting,
  weatherDescription,
  todayHighlight,
  summaryItems,
  townMessages,
  onViewAllMessages,
  seasonEmoji,
  seasonName,
  seasonDescription,
  recommendedTasks
}) => {
  const currentTime = useNow();
  const [showMetaphorModal, setShowMetaphorModal] = useState(false);

  const timeOfDay = getTimeOfDay(currentTime.getHours());
  const season = getSeasonData(currentTime);

  const weatherMetaphor = townMetaphors.items.find(item => item.key === 'weather')!;
  const residentMetaphor = townMetaphors.items.find(item => item.key === 'resident')!;

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '2px solid var(--hb-rococo-border)' }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 'bold', marginBottom: 4, fontFamily: 'Georgia, serif', letterSpacing: '1.5px', color: 'var(--hb-rococo-plum-ink)' }}>
            🏠 知识小镇 · 小镇居民<ConceptTip item={residentMetaphor} />
          </h1>
          <p style={{ fontSize: 13, color: 'var(--hb-rococo-info)', fontStyle: 'italic' }}>
            "{signature}"
          </p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 2, color: 'var(--hb-rococo-plum-ink)' }}>{weatherEmoji} {weatherDesc}<ConceptTip item={weatherMetaphor} /></div>
          <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)' }}>
            {timeOfDay.emoji} {timeOfDay.label} · {seasonEmoji || season.seasonEmoji} {seasonName || season.seasonName}
          </div>
          <div style={{ fontSize: 11, color: 'var(--hb-rococo-info)', marginTop: 2 }}>
            {currentTime.toLocaleDateString('zh-CN')}
          </div>
          <div style={{ fontSize: 18, fontWeight: 'bold', marginTop: 4, fontFamily: 'Georgia, serif', color: 'var(--hb-rococo-matte-gold)' }}>
            {currentTime.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        </div>
      </div>

      <div className="hb-rococo-dashboard" style={{ padding: '24px' }}>
        <div style={{ position: 'absolute', top: '-8px', left: '16px', background: 'var(--hb-rococo-cream)', padding: '0 12px', fontSize: '11px', color: 'var(--hb-rococo-info)', fontWeight: '500', borderRadius: '4px' }}>
          📋 镇长报告
        </div>
        
        <div style={{ fontSize: 14, marginBottom: 16, color: 'var(--hb-rococo-plum-ink)', fontFamily: 'Georgia, serif', opacity: .85 }}>
          {greeting}
        </div>

        <div style={{ 
          background: 'var(--hb-rococo-ok-bg)',
          borderRadius: '8px',
          padding: '16px',
          marginBottom: 16,
          border: '1px solid var(--hb-rococo-border)'
        }}>
          <div style={{ fontSize: 12, color: 'var(--hb-rococo-matte-gold)', marginBottom: 6, fontWeight: 'bold', letterSpacing: '1px' }}>✨ 今日亮点</div>
          <div style={{ fontSize: 15, fontWeight: 'bold', lineHeight: 1.6, color: 'var(--hb-rococo-plum-ink)' }}>{todayHighlight}</div>
        </div>

        {townMessages.length > 0 && (
          <div>
            <div style={{ fontSize: 12, color: 'var(--hb-rococo-matte-gold)', marginBottom: 10, fontWeight: 'bold', paddingBottom: '6px', borderBottom: '1px dashed var(--hb-rococo-border)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>📬 小镇公告</div>
            <div style={{ 
              display: 'flex', 
              flexDirection: 'column', 
              gap: 10,
              padding: '12px',
              background: 'var(--hb-rococo-cream)',
              borderRadius: '8px',
              border: '1px solid var(--hb-rococo-border)'
            }}>
              {townMessages.slice(0, 5).map((msg, index) => {
                // 洛可可便签风：温暖柔和色，保留手工旋转错落感
                const pinColors = [
                  { bg: 'var(--hb-rococo-cream)', border: 'var(--hb-rococo-ok-bg)', text: 'var(--hb-rococo-plum-ink)', pin: 'var(--hb-rococo-matte-gold)' },
                  { bg: 'var(--hb-rococo-paper-light)', border: 'var(--hb-rococo-info-bg)', text: 'var(--hb-rococo-plum-ink)', pin: 'var(--hb-rococo-warn)' },
                  { bg: 'var(--hb-rococo-cream)', border: 'var(--hb-rococo-warn-bg)', text: 'var(--hb-rococo-plum-ink)', pin: 'var(--hb-rococo-matte-gold)' },
                  { bg: 'var(--hb-rococo-paper-light)', border: 'var(--hb-rococo-danger-bg)', text: 'var(--hb-rococo-plum-ink)', pin: 'var(--hb-rococo-danger)' },
                  { bg: 'var(--hb-rococo-cream)', border: 'var(--hb-rococo-ok-bg)', text: 'var(--hb-rococo-plum-ink)', pin: 'var(--hb-rococo-matte-gold)' },
                ]
                const color = pinColors[index % pinColors.length]
                const rotation = index % 2 === 0 ? -0.3 : 0.3
                const marginTop = index % 2 === 0 ? 2 : 4
                return (
                  <div key={index} style={{ 
                    display: 'flex', 
                    alignItems: 'flex-start', 
                    gap: 10, 
                    fontSize: 13,
                    padding: '12px 14px',
                    background: color.bg,
                    borderRadius: '2px',
                    border: `1px solid var(--hb-rococo-border)`,
                    boxShadow: '2px 3px 6px rgba(139,115,85,0.10)',
                    transform: `rotate(${rotation}deg)`,
                    marginTop: marginTop,
                    fontFamily: 'Georgia, serif',
                    position: 'relative'
                  }}>
                    <div style={{ 
                      position: 'absolute', 
                      top: '-6px', 
                      right: '-6px', 
                      width: '12px', 
                      height: '12px', 
                      background: color.pin, 
                      borderRadius: '50%',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.15)',
                      border: '2px solid var(--hb-rococo-cream)'
                    }}>
                      <div style={{ 
                        position: 'absolute', 
                        top: '50%', 
                        left: '50%', 
                        transform: 'translate(-50%, -50%)',
                        width: '4px', 
                        height: '4px', 
                        background: 'var(--hb-rococo-cream)', 
                        borderRadius: '50%'
                      }}></div>
                    </div>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>{msg.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 'bold', fontSize: 12, color: 'var(--hb-rococo-info)', fontFamily: 'Georgia, serif' }}>{msg.from}</span>
                      <span style={{ marginLeft: 6, lineHeight: 1.5, color: 'var(--hb-rococo-plum-ink)' }}>{msg.content}</span>
                    </div>
                  </div>
                )
              })}
            </div>
            {townMessages.length > 5 && onViewAllMessages && (
              <div style={{ marginTop: 10, textAlign: 'right' }}>
                <button 
                  onClick={onViewAllMessages}
                  className="hb-rococo-btn-ghost"
                >
                  → 查看全部消息
                </button>
              </div>
            )}
          </div>
        )}

        {recommendedTasks && recommendedTasks.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 12, color: 'var(--hb-rococo-matte-gold)', marginBottom: 10, fontWeight: 'bold', paddingBottom: '6px', borderBottom: '1px dashed var(--hb-rococo-border)', fontFamily: 'Georgia, serif', letterSpacing: '1px' }}>📝 今日推荐</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {recommendedTasks.map((task, index) => {
                const priorityStyles: Record<string, { bg: string; border: string; text: string; badge: string }> = {
                  urgent:     { bg: 'var(--hb-rococo-danger-bg)', border: 'var(--hb-rococo-danger)', text: 'var(--hb-rococo-plum-ink)', badge: '🔥' },
                  important:  { bg: 'var(--hb-rococo-warn-bg)', border: 'var(--hb-rococo-warn)', text: 'var(--hb-rococo-plum-ink)', badge: '📉' },
                  suggestion: { bg: 'var(--hb-rococo-info-bg)',  border: 'var(--hb-rococo-info)', text: 'var(--hb-rococo-plum-ink)', badge: '💡' }
                }
                const style = priorityStyles[task.priority] || priorityStyles.suggestion
                return (
                  <button
                    key={index}
                    onClick={task.action}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '12px 14px',
                      background: style.bg,
                      borderRadius: '8px',
                      border: `1px solid ${style.border}`,
                      cursor: 'pointer',
                      textAlign: 'left' as const,
                      width: '100%',
                      transition: 'all 0.2s',
                      boxShadow: '0 2px 4px rgba(139,115,85,0.06)'
                    }}
                    onMouseEnter={(e) => {
                      const t = e.currentTarget as HTMLElement
                      t.style.transform = 'translateX(4px)'
                      t.style.boxShadow = '0 4px 8px rgba(139,115,85,0.12)'
                    }}
                    onMouseLeave={(e) => {
                      const t = e.currentTarget as HTMLElement
                      t.style.transform = 'translateX(0)'
                      t.style.boxShadow = '0 2px 4px rgba(139,115,85,0.06)'
                    }}
                  >
                    <span style={{ fontSize: 18 }}>{style.badge}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 14, fontWeight: 'bold', color: style.text }}>{task.title}</span>
                        <span style={{ 
                          fontSize: 10, 
                          padding: '2px 6px', 
                          background: 'rgba(201,168,108,0.12)',
                          borderRadius: '4px',
                          color: 'var(--hb-rococo-matte-gold)',
                          fontWeight: 500
                        }}>{task.count}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--hb-rococo-info)', marginTop: 2, fontStyle: 'italic' }}>{task.description}</div>
                    </div>
                    <span style={{ fontSize: 14, color: 'var(--hb-rococo-matte-gold)' }}>→</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
      
      {showMetaphorModal && (
        <MetaphorModal 
          items={townMetaphors.items}
          title={townMetaphors.title}
          description={townMetaphors.description}
          onClose={() => setShowMetaphorModal(false)}
        />
      )}
    </div>
  );
};
