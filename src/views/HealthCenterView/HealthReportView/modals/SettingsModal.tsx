import React, { useState } from 'react';
import type { HealthSettings } from '../types';
import { CacheValidationModal } from './CacheValidationModal';
import { BaseModal } from './BaseModal';
import type { ColorPalette } from '../utils/macaron.ts';
import { App } from 'obsidian';
import { CacheManager } from '../../../../cache/index.ts';

interface Props {
  healthSettings: HealthSettings;
  colors: ColorPalette;
  onSave: (settings: HealthSettings) => void;
  onClose: () => void;
  app: App;
  cacheManager: CacheManager;
}

export const SettingsModal: React.FC<Props> = ({ healthSettings, colors, onSave, onClose, app, cacheManager }) => {
  const [tempSettings, setTempSettings] = useState<HealthSettings>({ ...healthSettings });
  const [showCacheModal, setShowCacheModal] = useState(false);

  const handleSave = () => { onSave(tempSettings); onClose(); };
  const handleCancel = () => { setTempSettings({ ...healthSettings }); onClose(); };

  const row = (s: React.CSSProperties = {}) => ({
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', ...s,
  } as React.CSSProperties);

  const toggleBtn = (v: boolean) => ({ fontSize: 12, background: 'none', border: 'none', cursor: 'pointer', color: v ? '#10b981' : colors.textMuted } as React.CSSProperties);

  return (
    <>
      <BaseModal title="⚙️ 卫生院设置" onClose={handleCancel} maxWidth={460} maxHeight="80vh">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14 }}>
          <div style={row()}>
            <span>🔄 自动体检频率</span>
            <select value={tempSettings.autoCheckInterval}
              onChange={e => setTempSettings({ ...tempSettings, autoCheckInterval: e.target.value as any })}
              style={{ padding: '4px 8px', background: 'var(--background-modifier-form-field)', border: '1px solid var(--background-modifier-border)', borderRadius: 6, color: 'var(--text-normal)', cursor: 'pointer' }}>
              <option value="6h">每6小时</option>
              <option value="12h">每12小时</option>
              <option value="24h">每天</option>
            </select>
          </div>

          <div style={row()}><span>🌤️ 天气卡片开关</span><button onClick={() => setTempSettings({ ...tempSettings, showWeatherCard: !tempSettings.showWeatherCard })} style={toggleBtn(tempSettings.showWeatherCard)}>{tempSettings.showWeatherCard ? '● 开启' : '○ 关闭'}</button></div>
          <div style={row()}><span>🩻 影像科自动检测</span><button onClick={() => setTempSettings({ ...tempSettings, autoImageDetection: !tempSettings.autoImageDetection })} style={toggleBtn(tempSettings.autoImageDetection)}>{tempSettings.autoImageDetection ? '● 开启' : '○ 关闭（手动刷新）'}</button></div>

          <div style={row()}>
            <span>🚑 需要帮助居民显示数量</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="range" min="1" max="10" value={tempSettings.maxDistressedDisplay}
                onChange={e => setTempSettings({ ...tempSettings, maxDistressedDisplay: parseInt(e.target.value) })}
                style={{ width: 80, cursor: 'pointer' }} />
              <span style={{ fontSize: 13, fontWeight: 'bold', minWidth: 20, textAlign: 'center' }}>{tempSettings.maxDistressedDisplay}</span>
            </div>
          </div>

          <div style={row()}><span>🎨 视觉风格</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={() => setTempSettings({ ...tempSettings, visualStyle: 'anime' })}
                style={{ padding: '4px 10px', borderRadius: 6, fontSize: 12, border: 'none', cursor: 'pointer', background: tempSettings.visualStyle === 'anime' ? colors.honeyYellow.bg : 'transparent', color: tempSettings.visualStyle === 'anime' ? colors.honeyYellow.text : colors.textMuted }}>动漫风</button>
              <button onClick={() => setTempSettings({ ...tempSettings, visualStyle: 'minimal' })}
                style={{ padding: '4px 10px', borderRadius: 6, fontSize: 12, border: 'none', cursor: 'pointer', background: tempSettings.visualStyle === 'minimal' ? colors.honeyYellow.bg : 'transparent', color: tempSettings.visualStyle === 'minimal' ? colors.honeyYellow.text : colors.textMuted }}>简约风</button>
            </div>
          </div>

          <div style={row()}><span>💾 批量操作确认弹窗</span><button onClick={() => setTempSettings({ ...tempSettings, batchConfirmDialog: !tempSettings.batchConfirmDialog })} style={toggleBtn(tempSettings.batchConfirmDialog)}>{tempSettings.batchConfirmDialog ? '● 开启' : '○ 关闭'}</button></div>

          <div style={row()}>
            <span>📋 完整度低阈值</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="number" value={tempSettings.lowCompletenessThreshold}
                onChange={e => setTempSettings({ ...tempSettings, lowCompletenessThreshold: Math.min(100, Math.max(35, parseInt(e.target.value) || 35)) })}
                min="35" max="100"
                style={{ width: 55, padding: '4px 8px', background: 'var(--background-modifier-form-field)', border: '1px solid var(--background-modifier-border)', borderRadius: 6, color: 'var(--text-normal)' }} />
              <span style={{ fontSize: 12, color: colors.textMuted }}>%</span>
            </div>
          </div>

          <div style={row()}><span>⭐ 评分提醒</span><button onClick={() => setTempSettings({ ...tempSettings, ratingReminder: !tempSettings.ratingReminder })} style={toggleBtn(tempSettings.ratingReminder)}>{tempSettings.ratingReminder ? '● 开启' : '○ 关闭'}</button></div>
          <div style={row()}><span>👑 优质居民完整度强制检查</span><button onClick={() => setTempSettings({ ...tempSettings, excellentCompletenessCheck: !tempSettings.excellentCompletenessCheck })} style={toggleBtn(tempSettings.excellentCompletenessCheck)}>{tempSettings.excellentCompletenessCheck ? '● 开启' : '○ 关闭'}</button></div>

          <div style={{ padding: '8px 12px', background: 'linear-gradient(145deg, var(--background-primary) 0%, var(--background-secondary) 100%)', borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.02)', border: '1px solid var(--background-modifier-border)' }}>
            <span style={{ fontWeight: 'bold', fontSize: 13 }}>🧸 趣味功能开关</span>
          </div>
          <div style={{ paddingLeft: 16, ...row() }}><span style={{ fontSize: 13 }}>👥 居民广场</span><button onClick={() => setTempSettings({ ...tempSettings, showResidentSquare: !tempSettings.showResidentSquare })} style={{ padding: '3px 8px', fontSize: 12, background: tempSettings.showResidentSquare ? colors.healthy.bg : '#e5e5e5', border: 'none', borderRadius: 10, color: tempSettings.showResidentSquare ? colors.healthy.text : '#666', cursor: 'pointer' }}>{tempSettings.showResidentSquare ? '开启' : '关闭'}</button></div>
          <div style={{ paddingLeft: 16, ...row() }}><span style={{ fontSize: 13 }}>📮 小镇邮局</span><button onClick={() => setTempSettings({ ...tempSettings, showTownMail: !tempSettings.showTownMail })} style={{ padding: '3px 8px', fontSize: 12, background: tempSettings.showTownMail ? colors.healthy.bg : '#e5e5e5', border: 'none', borderRadius: 10, color: tempSettings.showTownMail ? colors.healthy.text : '#666', cursor: 'pointer' }}>{tempSettings.showTownMail ? '开启' : '关闭'}</button></div>

          <div style={{ padding: '12px', background: 'rgba(59, 130, 246, 0.1)', borderRadius: 8, marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 'bold', color: colors.info.text, marginBottom: 8 }}>🧹 缓存管理</div>
            <button 
              onClick={() => setShowCacheModal(true)}
              style={{ 
                width: '100%',
                padding: '8px 12px', 
                background: colors.info.bg, 
                border: 'none', 
                borderRadius: 6, 
                color: colors.info.text, 
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 500
              }}
            >
              🔍 校对缓存与修复
            </button>
            <div style={{ fontSize: 11, color: colors.textMuted, marginTop: 6, textAlign: 'center' }}>
              当缓存数据与实际高亮块不匹配时，可使用此功能进行校对和修复
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
            <button onClick={handleCancel} style={{ padding: '6px 16px', background: 'var(--hb-paper-bg, #f5efe8)', border: '1px solid #d4c4b0', borderRadius: 6, color: '#333', cursor: 'pointer' }}>取消</button>
            <button onClick={handleSave} style={{ padding: '6px 16px', background: colors.honeyYellow.bg, border: 'none', borderRadius: 6, color: colors.honeyYellow.text, cursor: 'pointer', fontWeight: 600 }}>💾 保存设置</button>
          </div>
        </div>
      </BaseModal>

      {showCacheModal && (
        <CacheValidationModal
          app={app}
          cacheManager={cacheManager}
          colors={colors}
          onClose={() => setShowCacheModal(false)}
        />
      )}
    </>
  );
};