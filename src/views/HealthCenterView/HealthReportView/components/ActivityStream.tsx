import React, { useState, useEffect, useRef, useMemo } from 'react';
import { HighlightBlock } from '../../../../types.ts';
import { TIME } from '../../../../constants.ts';
import { countCharacters } from '../../../../utils/helpers.ts';
import { generateActivityMessage } from '../utils/activityMessages.ts';
import { useNow } from '../utils/useNow.ts';
import { Platform } from 'obsidian';

type ActivityEventType = 'create' | 'update' | 'rate' | 'tag'

interface ActivityEvent {
  id: string;
  icon: string;
  timestamp: string;
  dateStr: string;
  dateLabel: string;
  content: string;
  type: ActivityEventType;
  isSummary?: boolean;
  relatedBlockId?: string;
  relatedCommunity?: string;
}

interface Props {
  blocks: HighlightBlock[];
  onViewResident?: (block: HighlightBlock) => void;
  onViewCommunity?: (communityName: string) => void;
  textMuted: string;
  communityName?: string;
  /** 空态里的「去写一条高亮块」入口（小镇主视图传入，社区动态墙不传） */
  onCreateBlock?: () => void;
}

const getDateLabel = (date: Date): string => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(date);
  eventDate.setHours(0, 0, 0, 0);
  
  const diffMs = today.getTime() - eventDate.getTime();
  const diffDays = Math.floor(diffMs / TIME.MS_PER_DAY);
  
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays === 2) return '前天';
  if (diffDays < 7) return `${diffDays}天前`;
  return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
};

const toLocalDateStr = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const isSameDay = (ts1: number, ts2: number): boolean => {
  return toLocalDateStr(new Date(ts1)) === toLocalDateStr(new Date(ts2))
};

export const ActivityStream: React.FC<Props> = ({ blocks, onViewResident, onViewCommunity, textMuted, communityName, onCreateBlock }) => {
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [typeFilter, setTypeFilter] = useState<ActivityEventType | 'all'>('all');
  const currentTime = useNow();
  const streamRef = useRef<HTMLDivElement>(null);

  const scopedBlocks = useMemo(() => {
    if (communityName) {
      return blocks.filter(b => b.theme === communityName)
    }
    return blocks
  }, [blocks, communityName])

  useEffect(() => {
    const generateEventsFromData = (): ActivityEvent[] => {
      const result: ActivityEvent[] = [];
      const now = Date.now()
      const todayStr = toLocalDateStr(new Date())

      const todayCreated = scopedBlocks.filter(b => b.createdAt && isSameDay(b.createdAt, now))
      const todayUpdated = scopedBlocks.filter(b => 
        b.updatedAt && b.updatedAt > (b.createdAt || 0) && isSameDay(b.updatedAt, now)
      )

      if (todayCreated.length > 0) {
        result.push({
          id: 'today-summary-create',
          icon: '🎉',
          timestamp: '今日汇总',
          dateStr: todayStr,
          dateLabel: '今天',
          content: `今天新增了${todayCreated.length}位居民${communityName ? `到"${communityName}"社区` : ''}，小镇更加热闹了`,
          type: 'create',
          isSummary: true,
        })

        todayCreated.forEach((block) => {
          const eventTime = new Date(block.createdAt || now)
          const msg = generateActivityMessage({ block, eventType: 'create', communityName })
          result.push({
            id: `today-create-${block.id}`,
            icon: msg.icon,
            timestamp: `${eventTime.getHours().toString().padStart(2, '0')}:${eventTime.getMinutes().toString().padStart(2, '0')}`,
            dateStr: todayStr,
            dateLabel: '今天',
            content: msg.content,
            type: 'create',
            relatedBlockId: block.id,
            relatedCommunity: block.theme
          })
        })
      }

      if (todayUpdated.length > 0) {
        result.push({
          id: 'today-summary-update',
          icon: '✏️',
          timestamp: '今日汇总',
          dateStr: todayStr,
          dateLabel: '今天',
          content: `今天更新了${todayUpdated.length}个高亮块，内容更加完善`,
          type: 'update',
          isSummary: true,
        })

        todayUpdated.forEach((block) => {
          const eventTime = new Date(block.updatedAt || now)
          const msg = generateActivityMessage({ block, eventType: 'update', communityName })
          result.push({
            id: `today-update-${block.id}`,
            icon: msg.icon,
            timestamp: `${eventTime.getHours().toString().padStart(2, '0')}:${eventTime.getMinutes().toString().padStart(2, '0')}`,
            dateStr: todayStr,
            dateLabel: '今天',
            content: msg.content,
            type: 'update',
            relatedBlockId: block.id,
            relatedCommunity: block.theme
          })
        })
      }

      const recentBlocks = scopedBlocks
        .filter(b => b.createdAt && !isSameDay(b.createdAt, now) && (now - b.createdAt) < 7 * TIME.MS_PER_DAY)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 6)

      recentBlocks.forEach((block) => {
        const eventTime = new Date(block.createdAt || now)
        const eventDateStr = toLocalDateStr(eventTime)
        
        let eventType: 'create' | 'update' | 'rate' | 'tag' = 'create'
        if ((block as any).userRating === 3) eventType = 'rate'
        else if (block.updatedAt && block.updatedAt > (block.createdAt || 0)) eventType = 'update'
        else if ((block.tags || []).length > 0) eventType = 'tag'

        const msg = generateActivityMessage({ block, eventType, communityName })
        
        result.push({
          id: `recent-${block.id}`,
          icon: msg.icon,
          timestamp: `${eventTime.getHours().toString().padStart(2, '0')}:${eventTime.getMinutes().toString().padStart(2, '0')}`,
          dateStr: eventDateStr,
          dateLabel: getDateLabel(eventTime),
          content: msg.content,
          type: eventType,
          relatedBlockId: block.id,
          relatedCommunity: block.theme
        })
      })

      return result.slice(0, 20)
    }

    const initialEvents = generateEventsFromData();
    setEvents(initialEvents);
  }, [scopedBlocks, communityName]);

  useEffect(() => {
    if (streamRef.current) {
      streamRef.current.scrollTop = streamRef.current.scrollHeight;
    }
  }, [events]);

  const filteredEvents = typeFilter === 'all' ? events : events.filter(e => e.type === typeFilter)
  const groupedEvents = filteredEvents.reduce((acc, event) => {
    if (!acc[event.dateStr]) {
      acc[event.dateStr] = { label: event.dateLabel, events: [] };
    }
    acc[event.dateStr].events.push(event);
    return acc;
  }, {} as Record<string, { label: string; events: ActivityEvent[] }>);

  return (
    <div style={{ marginBottom: communityName ? 16 : 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, paddingBottom: 6, borderBottom: '1px solid var(--hb-rococo-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>📡</span>
          <h3 className="hb-rococo-section-title">
            {communityName ? `${communityName}动态` : '小镇动态'}
          </h3>
        </div>
        <div style={{ fontSize: 12, color: 'var(--hb-rococo-matte-gold)', fontFamily: 'Georgia, serif' }}>
          {currentTime.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </div>
      </div>
      <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
        {([['all', '全部'], ['create', '✨ 新增'], ['update', '✏️ 更新'], ['rate', '⭐ 评分'], ['tag', '🏷️ 标签']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTypeFilter(key)}
            className="hb-rococo-mini-badge"
            style={{ cursor: 'pointer', fontSize: '11px', border: typeFilter === key ? '1.5px solid var(--hb-rococo-matte-gold)' : undefined, fontWeight: typeFilter === key ? 700 : 400 }}
          >
            {label}
          </button>
        ))}
      </div>
      <div 
        ref={streamRef}
        style={{ 
          background: 'var(--hb-rococo-cream)',
          borderRadius: '10px',
          padding: '14px',
          maxHeight: communityName ? '200px' : '280px',
          overflowY: 'auto' as const,
          display: 'flex',
          flexDirection: 'column' as const,
          gap: '4px',
          border: '1px solid var(--hb-rococo-border)',
          boxShadow: 'inset 0 1px 3px rgba(139,115,85,0.06)'
        }}
      >
        {events.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--hb-rococo-info)', fontSize: 13 }}>
            <div style={{ fontStyle: 'italic' }}>
              {communityName ? `"${communityName}"社区今天很安静，居民们在休息...` : '今天小镇很安静，还没有人动过。'}
            </div>
            {!communityName && onCreateBlock && (
              <button
                className='hb-rococo-primary'
                style={{ height: 'auto', minHeight: '40px', marginTop: '12px', padding: '8px 16px', fontSize: '12px', borderRadius: '12px', cursor: 'pointer', fontStyle: 'normal' }}
                onClick={onCreateBlock}
              >✍️ 去写一条高亮块</button>
            )}
          </div>
        ) : (
          Object.entries(groupedEvents).map(([dateStr, group], groupIndex) => (
            <div key={dateStr} style={{ marginBottom: groupIndex === 0 ? 0 : 8 }}>
              <div style={{ 
                fontSize: 11, 
                color: 'var(--hb-rococo-matte-gold)', 
                fontWeight: '500', 
                marginBottom: '6px',
                padding: '2px 8px',
                background: 'rgba(201,168,108,0.10)',
                borderRadius: '4px',
                display: 'inline-block'
              }}>
                📅 {group.label}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: '6px' }}>
                {group.events.map((event, index) => (
                  <div 
                    key={event.id}
                    role={event.relatedBlockId || event.relatedCommunity ? 'button' : undefined}
                    tabIndex={event.relatedBlockId || event.relatedCommunity ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.currentTarget.click()
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: event.isSummary ? '10px 12px' : '8px 10px',
                      background: event.isSummary ? 'var(--hb-rococo-ok-bg)' : 'var(--hb-rococo-cream)',
                      borderRadius: '6px',
                      opacity: index === 0 && groupIndex === 0 ? 1 : 0.85,
                      animation: index === 0 && groupIndex === 0 ? 'hbActivityFadeIn 0.3s ease-out' : 'none',
                      border: event.isSummary ? '1px solid var(--hb-rococo-border)' : '1px solid var(--hb-rococo-border)',
                      cursor: event.relatedBlockId ? 'pointer' : 'default',
                      transition: 'all 0.2s',
                      fontWeight: event.isSummary ? 600 : 400
                    }}
                    onMouseOver={(e) => {
                      if (event.relatedBlockId) {
                        e.currentTarget.style.borderColor = 'var(--hb-rococo-matte-gold)';
                        e.currentTarget.style.boxShadow = '0 2px 6px rgba(139,115,85,0.10)';
                      }
                    }}
                    onMouseOut={(e) => {
                      if (event.relatedBlockId) {
                        e.currentTarget.style.borderColor = 'var(--hb-rococo-border)';
                        e.currentTarget.style.boxShadow = 'none';
                      }
                    }}
                    onClick={() => {
                      // 批次3：触摸端第一下看摘要，第二下才进档案（桌面仍是一步）
                      if (Platform.isMobile && event.relatedBlockId && previewId !== event.id) {
                        setPreviewId(event.id);
                        return;
                      }
                      setPreviewId(null);
                      if (event.relatedBlockId && onViewResident) {
                        const block = scopedBlocks.find(b => b.id === event.relatedBlockId);
                        if (block) onViewResident(block);
                      } else if (event.relatedCommunity && onViewCommunity) {
                        onViewCommunity(event.relatedCommunity);
                      }
                    }}
                  >
                    <span style={{ fontSize: 15, marginTop: '2px', flexShrink: 0 }}>{event.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 10, color: event.isSummary ? 'var(--hb-rococo-matte-gold)' : 'var(--hb-rococo-info)', marginBottom: '2px', fontWeight: '500', fontFamily: 'Georgia, serif' }}>{event.timestamp}</div>
                      <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--hb-rococo-plum-ink)' }}>{event.content}</div>
                      {event.relatedBlockId && (() => {
                        const b = scopedBlocks.find(x => x.id === event.relatedBlockId)
                        return (
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px', fontSize: '10px', color: 'var(--text-muted)' }}>
                            {b?.theme && <span>📍 {b.theme}</span>}
                            <span>{previewId === event.id ? '再点一次进档案 →' : '去看看 →'}</span>
                          </div>
                        )
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
      <style>{`
        @keyframes hbActivityFadeIn {
          from { opacity: 0; transform: translateY(-5px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
};