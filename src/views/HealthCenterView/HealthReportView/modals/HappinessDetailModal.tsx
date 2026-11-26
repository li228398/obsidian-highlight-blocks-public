import React from 'react';
import { BaseModal } from './BaseModal';
import type { ColorPalette } from '../utils/macaron.ts';
import { calculateHappinessIndex } from '../utils/calculations.ts';

interface Props {
  cache: any;
  colors: ColorPalette;
  onClose: () => void;
  /** 批次 2：看完给一个真动作（主视图负责关掉弹窗并滚到待助区） */
  onViewHelp?: () => void;
}

const paperNoise = "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='0.03'/%3E%3C/svg%3E\")";

export const HappinessDetailModal: React.FC<Props> = ({ cache, colors, onClose, onViewHelp }) => {
  const happinessIndex = calculateHappinessIndex(cache);

  const getHappinessLevel = (score: number): { label: string; emoji: string; color: string; description: string } => {
    if (score >= 85) return { label: '非常幸福', emoji: '🌟', color: colors.softGreen.text, description: '小镇是一个充满爱的家园！' };
    if (score >= 70) return { label: '比较幸福', emoji: '😊', color: colors.honeyYellow.text, description: '居民们生活得很舒适。' };
    if (score >= 50) return { label: '一般幸福', emoji: '🙂', color: colors.softOrange.text, description: '还有提升空间哦！' };
    if (score >= 30) return { label: '不太幸福', emoji: '😔', color: colors.softPink.text, description: '居民们需要更多关爱。' };
    return { label: '很不幸福', emoji: '😢', color: colors.danger.text, description: '小镇需要你的大力支持！' };
  };

  const happinessInfo = getHappinessLevel(happinessIndex);

  const indicators = [
    { label: '优质居民比例', value: Math.round(((cache.excellentCount || 0) / (cache.population || 1)) * 100), weight: '20%', emoji: '👑', color: colors.softPink.text },
    { label: '评分覆盖率', value: Math.round(((cache.ratedCount || 0) / (cache.population || 1)) * 100), weight: '15%', emoji: '⭐', color: colors.honeyYellow.text },
    { label: '档案完整度', value: cache.completeness || 0, weight: '20%', emoji: '📋', color: colors.softBlue.text },
    { label: '更新活跃度', value: cache.updateScore || 0, weight: '20%', emoji: '🔄', color: colors.softGreen.text },
    { label: '平均评分', value: Math.round((cache.ratingAvg || 0) / 3 * 100), weight: '25%', emoji: '💖', color: colors.softPurple.text },
  ];

  return (
    <BaseModal onClose={onClose} title="小镇情绪" icon="💖" maxWidth={420}>
      <div style={{
        background: 'var(--background-primary)',
        backgroundImage: paperNoise,
        backgroundRepeat: 'repeat',
        borderRadius: 20,
        padding: 24,
        width: '100%',
        position: 'relative',
      }}>
        <div style={{ position: 'absolute', top: -15, right: -15, fontSize: '45px' }}>🏡</div>

        {/* 批次3：合并成一张卡 —— 上半讲居民此刻状态，下半讲档案质量 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: 12, padding: '12px', background: 'var(--background-secondary)', borderRadius: 12 }}>
          <span style={{ fontSize: 28 }}>{cache.overallHealth >= 80 ? '😊' : cache.overallHealth >= 60 ? '🙂' : '😔'}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>居民此刻状态 · 心情值</div>
            <div style={{ fontSize: '20px', fontWeight: 700 }}>{cache.overallHealth} 分</div>
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>下面是档案质量 →</span>
        </div>
        {/* 批次 2：一句话说清它和心情值的差别 */}
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 12, padding: '8px 10px', background: 'var(--background-secondary)', borderRadius: 10 }}>
          心情值看的是<b>居民此刻的状态</b>，幸福指数看的是<b>档案质量与你照料得怎么样</b>。两者会一起变好，但不该混成一个数。
        </div>

        <div style={{
          background: 'var(--background-secondary)',
          backgroundImage: paperNoise,
          backgroundRepeat: 'repeat',
          borderRadius: 16,
          padding: 20,
          textAlign: 'center',
          marginBottom: 16,
        }}>
          <div style={{ fontSize: 56, marginBottom: 8 }}>{happinessInfo.emoji}</div>
          <div style={{ fontSize: 28, fontWeight: 'bold', color: happinessInfo.color }}>{happinessIndex}</div>
          <div style={{ fontSize: 14, color: colors.textMuted, marginTop: 4 }}>当前幸福指数</div>
          <div style={{ fontSize: 13, fontWeight: 'bold', color: happinessInfo.color, marginTop: 8 }}>{happinessInfo.label}</div>
          <div style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>{happinessInfo.description}</div>
        </div>

        {/* 批次 2：权重与进度条默认折叠 */}
        <details style={{ marginBottom: 16 }}>
          <summary style={{ cursor: 'pointer', minHeight: 40, display: 'flex', alignItems: 'center', fontSize: '13px', fontWeight: 'bold', padding: '8px 0' }}>⋯ 指数构成与权重</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            {indicators.map((item, index) => (
              <div key={index} style={{
                background: 'var(--background-secondary)', backgroundImage: paperNoise, backgroundRepeat: 'repeat',
                borderRadius: 12, padding: 12,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 18 }}>{item.emoji}</span>
                    <span style={{ fontSize: 13 }}>{item.label}</span>
                  </div>
                  <span style={{ fontSize: 11, color: colors.textMuted }}>权重 {item.weight}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, height: 8, background: 'var(--background-modifier-border)', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.min(item.value, 100)}%`, background: item.color, borderRadius: 4, transition: 'width 0.5s ease' }} />
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 'bold', color: item.color, minWidth: '36px', textAlign: 'right' }}>{item.value}%</span>
                </div>
              </div>
            ))}
          </div>
        </details>

        <div style={{
          background: 'var(--background-secondary)', backgroundImage: paperNoise, backgroundRepeat: 'repeat',
          borderRadius: 12, padding: 12, borderLeft: `4px solid ${colors.softPurple.text}`,
        }}>
          <div style={{ fontSize: 13, fontWeight: 'bold', color: colors.softPurple.text, marginBottom: 4 }}>💡 提升幸福指数建议</div>
          <div style={{ fontSize: 12, color: 'var(--text-normal)' }}>
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              <li>培养更多优质居民（3分评价）</li>
              <li>为所有居民打分，提高评分覆盖率</li>
              <li>完善档案信息，添加标签和主题</li>
              <li>定期更新内容，保持小镇活力</li>
            </ul>
          </div>
          {onViewHelp && (
            <button
              className='hb-rococo-primary'
              onClick={onViewHelp}
              style={{ height: 'auto', minHeight: 40, marginTop: 12, padding: '6px 14px', fontSize: '12px', borderRadius: '10px', cursor: 'pointer' }}
            >去看看需要关注的居民 →</button>
          )}
        </div>
      </div>
    </BaseModal>
  );
};
