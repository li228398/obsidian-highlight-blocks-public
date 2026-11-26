import React from 'react';

interface Props {
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number | string;
  windowTheme?: 'wood' | 'metal';
}

const paperNoise = "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='0.03'/%3E%3C/svg%3E\")";

export const ModalBackdrop: React.FC<Props> = ({ onClose, children, maxWidth = 500, windowTheme = 'wood' }) => {
  const woodStyle = {
    borderTop: '8px solid #8b7355',
    borderBottom: '6px solid #8b7355',
    borderLeft: '3px solid #a68b6b',
    borderRight: '3px solid #a68b6b',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
  };
  
  const metalStyle = {
    borderTop: '8px solid #6b7280',
    borderBottom: '6px solid #4b5563',
    borderLeft: '3px solid #9ca3af',
    borderRight: '3px solid #9ca3af',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)'
  };
  
  const style = windowTheme === 'wood' ? woodStyle : metalStyle;
  
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(20, 30, 40, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={onClose}>
      <div style={{ 
        ...style,
        // 2026-11-09 修：原来 `background: linear-gradient(...)` 之后又写 `backgroundImage: paperNoise`，
        // 后者把 gradient 这一层覆盖掉 —— 底色消失，整个弹窗变成半透明（滚动到底部时能看见后面卡片的字）。
        // 正确写法：噪点作为第一层、渐变作为第二层，叠在一起。
        background: 'var(--background-primary)',
        backgroundImage: `${paperNoise}, linear-gradient(145deg, var(--background-secondary) 0%, var(--background-primary) 100%)`,
        backgroundRepeat: 'repeat',
        borderRadius: '4px',
        padding: 0,
        maxWidth, 
        width: '90%', 
        maxHeight: 'calc(100dvh - env(safe-area-inset-bottom) - 24px)', 
        overflowY: 'auto',
        position: 'relative'
      }} onClick={e => e.stopPropagation()}>
        <div style={{ 
          position: 'absolute', 
          top: '-16px', 
          right: '-16px',
          fontSize: '24px',
          textShadow: '0 2px 4px rgba(0,0,0,0.3)'
        }}>
          💡
        </div>
        <div style={{ 
          position: 'absolute', 
          top: '-12px', 
          left: '50%', 
          transform: 'translateX(-50%)',
          width: '60px',
          height: '8px',
          background: '#8b7355',
          borderRadius: '4px',
          boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
        }}></div>
        <div style={{ padding: 24 }}>
          {children}
        </div>
        <div style={{ 
          position: 'absolute', 
          bottom: '-4px', 
          left: '10px',
          width: '20px',
          height: '8px',
          background: '#6b5344',
          borderRadius: '0 0 4px 4px'
        }}></div>
        <div style={{ 
          position: 'absolute', 
          bottom: '-4px', 
          right: '10px',
          width: '20px',
          height: '8px',
          background: '#6b5344',
          borderRadius: '0 0 4px 4px'
        }}></div>
      </div>
    </div>
  );
};