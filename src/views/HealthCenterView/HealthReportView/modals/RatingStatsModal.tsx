﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import React, { useState, useCallback } from 'react';
import { BaseModal } from './BaseModal';
import type { ColorPalette } from '../utils/macaron.ts';

interface Props { 
  cache: any; 
  colors: ColorPalette; 
  onClose: () => void; 
  onRate?: (blockId: string, rating: number) => void;
}

const paperNoise = "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='0.03'/%3E%3C/svg%3E\")";

export const RatingStatsModal: React.FC<Props> = ({ cache, colors, onClose, onRate }) => {
  const [showAllUnrated, setShowAllUnrated] = useState(false);

  const r3 = cache.communities?.flatMap((c:any) => c.blocks.filter((b:any) => b.userRating === 3)).slice(0,5) || [];
  const r2 = cache.communities?.flatMap((c:any) => c.blocks.filter((b:any) => b.userRating === 2)).slice(0,5) || [];
  const r1 = cache.communities?.flatMap((c:any) => c.blocks.filter((b:any) => b.userRating === 1)).slice(0,5) || [];
  
  const allUnrated = cache.communities?.flatMap((c:any) => 
    c.blocks.filter((b:any) => b.userRating === undefined || b.userRating === null || b.userRating === 0)
  ) || [];
  const visibleUnrated = showAllUnrated ? allUnrated : allUnrated.slice(0, 5);

  const handleRate = useCallback((blockId: string, rating: number) => {
    onRate?.(blockId, rating);
  }, [onRate]);

  return (
    <BaseModal title="⭐ 居民评分统计" onClose={onClose} maxWidth={600} maxHeight="85vh">

        <div style={{marginBottom:16,flexShrink:0}}>
          <div style={{fontSize:14,fontWeight:'bold',marginBottom:6}}>
            平均评分：{cache.ratingAvg}⭐ · 已评分{cache.ratedCount}人 · 未评分{cache.unratedCount}人
          </div>
          <div style={{fontSize:13,color:colors.textMuted}}>
            👑 优质居民（3分）：{cache.excellentCount}人 · 🏚️ 无家可归：{cache.homelessCount}人
          </div>
        </div>

        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:12,flexShrink:0}}>
          <div style={{
            padding:10,
            background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
            backgroundImage: paperNoise,
            backgroundRepeat: 'repeat',
            borderRadius:8,
            boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{fontSize:13,fontWeight:'bold',color:colors.healthy.text,marginBottom:4}}>👑 3分居民（{cache.excellentCount}人）</div>
            {r3.map((b:any,i:number)=><div key={i} style={{fontSize:11,marginBottom:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{b.title||b.content?.slice(0,25)}</div>)}
          </div>
          <div style={{
            padding:10,
            background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
            backgroundImage: paperNoise,
            backgroundRepeat: 'repeat',
            borderRadius:8,
            boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{fontSize:13,fontWeight:'bold',color:colors.info.text,marginBottom:4}}>⭐⭐ 2分居民</div>
            {r2.map((b:any,i:number)=><div key={i} style={{fontSize:11,marginBottom:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{b.title||b.content?.slice(0,25)}</div>)}
          </div>
          <div style={{
            padding:10,
            background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
            backgroundImage: paperNoise,
            backgroundRepeat: 'repeat',
            borderRadius:8,
            boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{fontSize:13,fontWeight:'bold',color:colors.warning.text,marginBottom:4}}>⭐ 1分居民</div>
            {r1.map((b:any,i:number)=><div key={i} style={{fontSize:11,marginBottom:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{b.title||b.content?.slice(0,25)}</div>)}
          </div>
          <div style={{
            padding:10,
            background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
            backgroundImage: paperNoise,
            backgroundRepeat: 'repeat',
            borderRadius:8,
            boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
          }}>
            <div style={{fontSize:13,fontWeight:'bold',marginBottom:4}}>❓ 未评分居民（{cache.unratedCount}人）</div>
            <div style={{display:'flex',gap:6,alignItems:'center'}}>
              {!showAllUnrated ? (
                <button 
                  onClick={() => setShowAllUnrated(true)}
                  style={{padding:'4px 10px',fontSize:11,background:colors.honeyYellow.bg,border:'none',borderRadius:6,color:colors.honeyYellow.text,cursor:'pointer'}}>
                  📋 查看全部（{cache.unratedCount}人）
                </button>
              ) : (
                <button 
                  onClick={() => setShowAllUnrated(false)}
                  style={{padding:'4px 10px',fontSize:11,background:'#e5e5e5',border:'none',borderRadius:6,color:'#666',cursor:'pointer'}}>
                  ▲ 收起
                </button>
              )}
            </div>
          </div>
        </div>

        {showAllUnrated && (
          <div style={{flex:1,overflowY:'auto',minHeight:0,marginBottom:8}}>
            <div style={{fontSize:12,fontWeight:'bold',marginBottom:6,display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <span>📋 未评分居民列表（共计{allUnrated.length}人，可手动评分）</span>
            </div>
            <div style={{display:'flex',flexDirection:'column',gap:4}}>
              {allUnrated.map((b:any, i:number) => (
                <div key={b.id||i} style={{
                  display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,
                  padding:'6px 10px',
                  background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)',
                  backgroundImage: paperNoise,
                  backgroundRepeat: 'repeat',
                  borderRadius:6,
                  fontSize:11,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
                }}>
                  <span style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                    {b.title || b.content?.slice(0, 35) || '未命名'}
                  </span>
                  <div style={{display:'flex',gap:3,flexShrink:0}}>
                    <button onClick={() => handleRate(b.id, 1)} title="评分1分"
                      style={{padding:'2px 6px',fontSize:11,borderRadius:4,border:'1px solid var(--background-modifier-border)',background:'var(--hb-paper-bg, #f5efe8)',cursor:'pointer'}}>⭐</button>
                    <button onClick={() => handleRate(b.id, 2)} title="评分2分"
                      style={{padding:'2px 6px',fontSize:11,borderRadius:4,border:'1px solid var(--background-modifier-border)',background:'var(--hb-paper-bg, #f5efe8)',cursor:'pointer'}}>⭐⭐</button>
                    <button onClick={() => handleRate(b.id, 3)} title="评分3分"
                      style={{padding:'2px 6px',fontSize:11,borderRadius:4,border:'1px solid var(--background-modifier-border)',background:'var(--hb-paper-bg, #f5efe8)',cursor:'pointer'}}>⭐⭐⭐</button>
                  </div>
                </div>
              ))}
              {allUnrated.length === 0 && (
                <div style={{padding:16,textAlign:'center',color:colors.textMuted,fontSize:12}}>🎉 所有居民都已评分！</div>
              )}
            </div>
          </div>
        )}

        <div style={{display:'flex',gap:8,flexShrink:0,paddingTop:12,borderTop:'1px solid #e5e5e5'}}>
          {!showAllUnrated && cache.unratedCount > 0 && (
            <button 
              onClick={() => setShowAllUnrated(true)}
              style={{padding:'6px 12px',fontSize:12,background:colors.honeyYellow.bg,border:'none',borderRadius:6,color:colors.honeyYellow.text,cursor:'pointer'}}>
              📋 查看全部未评分居民（{cache.unratedCount}人）
            </button>
          )}
          <div style={{flex:1}}/>
          <button onClick={onClose}
            style={{padding:'6px 12px',fontSize:12,background:'#e5e5e5',border:'none',borderRadius:6,color:'#666',cursor:'pointer'}}>
            关闭
          </button>
        </div>
    </BaseModal>
  );
};

