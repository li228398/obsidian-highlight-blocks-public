﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import React from 'react';
import { BaseModal } from './BaseModal';
import type { ColorPalette } from '../utils/macaron.ts';

const paperNoise = "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='0.03'/%3E%3C/svg%3E\")";

interface HealthSnapshot { date: string; overallHealth: number; population: number; excellentCount?: number; }
interface ExamReportData {
  overallHealth: number; excellentCount: number; homelessCount: number;
  avgAge: number; avgWordCount: number; completeness: number;
  updateScore: number; ratingAvg: number; ratedCount: number; unratedCount: number;
  healthSnapshots: HealthSnapshot[]; honorWall: { description: string }[];
}
interface Props { cache: ExamReportData; colors: ColorPalette; getHealthLabel:(s:number)=>{text:string;color:string}; onClose:()=>void; }

export const ExamReportModal:React.FC<Props> = ({ cache:c, colors, getHealthLabel, onClose }) => {
  const s=c.healthSnapshots, last=s.length>1?s[s.length-2]:null;
  const healthColor = getHealthLabel(c.overallHealth).color;
  
  return (
    <BaseModal title="📊 体检报告" onClose={onClose}>
        <button onClick={()=>{const s=JSON.stringify(c,null,2);const a=document.createElement('a');a.setAttribute('href','data:application/json;charset=utf-8,'+encodeURIComponent(s));a.setAttribute('download',`体检报告_${new Date().toISOString().slice(0,10)}.json`);a.click()}} style={{ 
          padding: '5px 12px', 
          fontSize: '11px', 
          background: 'linear-gradient(145deg, rgba(251, 191, 36, 0.15) 0%, rgba(251, 191, 36, 0.08) 100%)', 
          border: '1px solid rgba(251, 191, 36, 0.3)', 
          borderRadius: '8px', 
          color: '#ca8a04', 
          cursor: 'pointer',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          transition: 'all 0.2s ease',
          marginBottom: '16px'
        }}>📄 导出</button>

        <div style={{ 
          padding: '20px', 
          marginBottom: '20px',
          background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
          backgroundImage: paperNoise,
          backgroundRepeat: 'repeat',
          borderRadius: '12px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)',
          border: '1px solid #e5e5e5',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '4px', background: `linear-gradient(90deg, ${healthColor}40 0%, ${healthColor} 50%, ${healthColor}40 100%)` }}></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <div style={{ 
              width: '70px', 
              height: '70px', 
              borderRadius: '50%', 
              background: `linear-gradient(145deg, ${healthColor}30 0%, ${healthColor}15 100%)`,
              border: `2px solid ${healthColor}60`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <span style={{ fontSize: '36px', fontWeight: 'bold', color: healthColor }}>{c.overallHealth}</span>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', color: colors.textMuted, marginBottom: '4px' }}>💖 综合心情值</div>
              <div style={{ fontSize: '18px', fontWeight: 'bold', color: healthColor }}>
                {getHealthLabel(c.overallHealth).text}
                {last && <span style={{ fontSize: '13px', fontWeight: 'normal', marginLeft: '8px', color: c.overallHealth >= (last.overallHealth || 0) ? '#10b981' : '#ef4444' }}>
                  {c.overallHealth >= (last.overallHealth || 0) ? '↑' : '↓'}{Math.abs(c.overallHealth - (last.overallHealth || 0))}（较上次）
                </span>}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '16px', marginTop: '16px' }}>
            <div style={{ 
              padding: '8px 14px', 
              background: 'rgba(251, 191, 36, 0.1)', 
              borderRadius: '8px',
              border: '1px solid rgba(251, 191, 36, 0.2)'
            }}>
              <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#ca8a04' }}>{c.excellentCount}</div>
              <div style={{ fontSize: '10px', color: colors.textMuted }}>👑 优质居民</div>
            </div>
            <div style={{ 
              padding: '8px 14px', 
              background: 'rgba(239, 68, 68, 0.1)', 
              borderRadius: '8px',
              border: '1px solid rgba(239, 68, 68, 0.2)'
            }}>
              <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#dc2626' }}>{c.homelessCount}</div>
              <div style={{ fontSize: '10px', color: colors.textMuted }}>🏚️ 无家可归</div>
            </div>
          </div>
        </div>

        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '2px solid #e5e5e5' }}>
            <span style={{ fontSize: '16px' }}>📊</span>
            <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0 }}>分项评分</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
            {[
              { label: '年龄健康', value: Math.round(100 - c.avgAge * 0.5), desc: `平均年龄${c.avgAge}天`, status: c.avgAge > 90 ? '偏老化' : '正常', color: c.avgAge > 90 ? '#ef4444' : '#10b981' },
              { label: '字数健康', value: Math.round(c.avgWordCount < 200 ? 100 - (200 - c.avgWordCount) * 0.2 : Math.max(50, 100 - (c.avgWordCount - 200) * 0.1)), desc: `平均字数${c.avgWordCount}字`, status: c.avgWordCount > 200 ? '偏长' : c.avgWordCount < 50 ? '偏短' : '正常', color: c.avgWordCount > 200 || c.avgWordCount < 50 ? '#f59e0b' : '#10b981' },
              { label: '完整度', value: c.completeness, desc: '', status: c.completeness >= 80 ? '良好' : c.completeness >= 50 ? '一般' : '偏低', color: c.completeness >= 80 ? '#10b981' : c.completeness >= 50 ? '#f59e0b' : '#ef4444' },
              { label: '更新健康', value: c.updateScore, desc: '', status: c.updateScore >= 70 ? '活跃' : c.updateScore >= 40 ? '一般' : '较少', color: c.updateScore >= 70 ? '#10b981' : c.updateScore >= 40 ? '#f59e0b' : '#ef4444' },
              { label: '用户评分', value: c.ratingAvg, desc: `${c.ratedCount}人已评`, status: `${c.unratedCount}人未评`, color: '#3b82f6' }
            ].map((item, i) => (
              <div key={i} style={{ 
                padding: '12px', 
                background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
                backgroundImage: paperNoise,
                backgroundRepeat: 'repeat',
                borderRadius: '8px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                border: '1px solid #e5e5e5'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', color: colors.textMuted }}>{item.label}</span>
                  <span style={{ fontSize: '16px', fontWeight: 'bold', color: item.color }}>{item.value}{item.label === '用户评分' ? '星' : '分'}</span>
                </div>
                <div style={{ fontSize: '10px', color: colors.textMuted }}>
                  {item.desc} {item.status && `- ${item.status}`}
                </div>
                <div style={{ height: '4px', background: 'rgba(0,0,0,0.05)', borderRadius: '2px', marginTop: '8px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${item.value}%`, background: item.color, borderRadius: '2px' }}></div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {s.length>1 && (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '2px solid #e5e5e5' }}>
              <span style={{ fontSize: '16px' }}>📈</span>
              <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0 }}>与上次体检对比</h3>
            </div>
            <div style={{ 
              padding: '14px', 
              background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
              backgroundImage: paperNoise,
              backgroundRepeat: 'repeat',
              borderRadius: '10px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)',
              border: '1px solid #e5e5e5'
            }}>
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: colors.textMuted }}>心情值</span>
                  <span style={{ fontSize: '14px', fontWeight: 'bold' }}>{c.overallHealth}</span>
                  <span style={{ color: c.overallHealth >= (last?.overallHealth || 0) ? '#10b981' : '#ef4444', fontSize: '12px' }}>
                    {c.overallHealth >= (last?.overallHealth || 0) ? '↑' : '↓'}{Math.abs(c.overallHealth - (last?.overallHealth || 0))}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: colors.textMuted }}>优质居民</span>
                  <span style={{ fontSize: '14px', fontWeight: 'bold' }}>{c.excellentCount}</span>
                  <span style={{ color: last ? (c.excellentCount >= (last.excellentCount || 0) ? '#10b981' : '#ef4444') : '#6b7280', fontSize: '12px' }}>
                    {last ? (c.excellentCount >= (last.excellentCount || 0) ? '↑' : '↓') : '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', paddingBottom: '8px', borderBottom: '2px solid #e5e5e5' }}>
            <span style={{ fontSize: '16px' }}>🎉</span>
            <h3 style={{ fontSize: '14px', fontWeight: 'bold', margin: 0 }}>体检趣闻</h3>
          </div>
          {c.honorWall.length>0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {c.honorWall.map((item, i) => (
                <div key={i} style={{ 
                  padding: '12px', 
                  background: 'linear-gradient(145deg, rgba(251, 191, 36, 0.05) 0%, rgba(251, 191, 36, 0.02) 100%)',
                  borderRadius: '8px',
                  borderLeft: '3px solid rgba(251, 191, 36, 0.4)',
                  fontSize: '13px',
                  color: colors.textMuted,
                  lineHeight: '1.5'
                }}>
                  {item.description}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ 
              padding: '20px', 
              textAlign: 'center',
              background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
              backgroundImage: paperNoise,
              backgroundRepeat: 'repeat',
              borderRadius: '10px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
              <div style={{ fontSize: '24px', marginBottom: '8px' }}>📝</div>
              <div style={{ fontSize: '13px', color: colors.textMuted }}>暂无特别事件</div>
            </div>
          )}
        </div>
    </BaseModal>
  );
};


