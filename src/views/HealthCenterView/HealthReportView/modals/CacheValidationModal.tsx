﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import React, { useState, useEffect } from 'react';
import { useInterval } from '../../../../hooks/useInterval.ts';
import { App } from 'obsidian';
import { CacheManager, ValidationReport } from '../../../../cache/index.ts';
import { BaseModal } from './BaseModal';
import type { ColorPalette } from '../utils/macaron.ts';

interface Props {
  app: App;
  cacheManager: CacheManager;
  colors: ColorPalette;
  onClose: () => void;
}

export const CacheValidationModal: React.FC<Props> = ({ app, cacheManager, colors, onClose }) => {
  const [status, setStatus] = useState<'idle' | 'validating' | 'report' | 'fixing' | 'fixed'>('idle');
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [fixResult, setFixResult] = useState<{ fixed: number; errors: string[] } | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => { if (status === 'validating') setProgress(0) }, [status])
  useInterval(() => setProgress(prev => Math.min(prev + 5, 95)), 100, status === 'validating')

  const handleValidate = async () => {
    setStatus('validating');
    setReport(null);
    
    try {
      const result = await cacheManager.validateCache(app);
      setReport(result);
      setStatus('report');
      setProgress(100);
    } catch (error) {
      console.error('缓存校验失败:', error);
      setStatus('idle');
    }
  };

  const handleFix = async () => {
    if (!report) return;
    
    setStatus('fixing');
    setFixResult(null);
    setProgress(0);
    
    try {
      const result = await cacheManager.fixCache(app, report);
      setFixResult(result);
      setStatus('fixed');
      setProgress(100);
    } catch (error) {
      console.error('缓存修复失败:', error);
      setStatus('report');
    }
  };

  const handleReset = async () => {
    if (!confirm('确定要重置整个缓存吗？这将删除所有缓存数据并重新扫描所有文件。')) return;
    
    setStatus('fixing');
    setFixResult(null);
    setProgress(0);
    
    try {
      const result = await cacheManager.resetCache(app);
      setFixResult({ fixed: result.rebuilt, errors: result.errors });
      setStatus('fixed');
      setProgress(100);
    } catch (error) {
      console.error('缓存重置失败:', error);
      setStatus('idle');
    }
  };

  const getIssueIcon = (type: string) => {
    switch (type) {
      case 'orphan': return '🗑️';
      case 'missing': return '🔍';
      case 'mismatch': return '⚠️';
      case 'file-missing': return '📄';
      case 'meta-orphan': return '📊';
      default: return '❓';
    }
  };

  const getIssueColor = (type: string) => {
    switch (type) {
      case 'orphan': return colors.danger.text;
      case 'missing': return colors.warning.text;
      case 'mismatch': return colors.info.text;
      case 'file-missing': return colors.softOrange.text;
      case 'meta-orphan': return colors.honeyYellow.text;
      default: return colors.textMuted;
    }
  };

  return (
    <BaseModal title="🧹 缓存校对与修复" onClose={onClose} maxHeight="85vh">

        {status === 'idle' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ padding: '12px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 10 }}>
              <p style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.6 }}>
                缓存校对功能会扫描仓库中的所有文件，对比缓存数据与实际高亮块内容，找出不匹配的问题并提供修复方案。
              </p>
              <p style={{ fontSize: 12, color: colors.textMuted, marginTop: 8 }}>
                ⚠️ 此操作可能需要较长时间，请在仓库文件较少时执行。
              </p>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button 
                onClick={handleValidate}
                style={{ 
                  padding: '12px', 
                  background: colors.honeyYellow.bg, 
                  border: 'none', 
                  borderRadius: 10, 
                  color: colors.honeyYellow.text, 
                  cursor: 'pointer',
                  fontSize: 14,
                  fontWeight: 600
                }}
              >
                🔍 开始校对
              </button>
              <button 
                onClick={handleReset}
                style={{ 
                  padding: '12px', 
                  background: 'var(--background-modifier-border)', 
                  border: 'none', 
                  borderRadius: 10, 
                  color: colors.textMuted, 
                  cursor: 'pointer',
                  fontSize: 14
                }}
              >
                🔄 重置缓存
              </button>
            </div>
          </div>
        )}

        {(status === 'validating' || status === 'fixing') && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            <div style={{ fontSize: 32 }}>
              {status === 'validating' ? '🔍' : '🔧'}
            </div>
            <div style={{ fontSize: 14 }}>
              {status === 'validating' ? '正在扫描文件并校对缓存...' : '正在修复缓存问题...'}
            </div>
            <div style={{ width: '100%', height: 6, background: 'var(--background-modifier-border)', borderRadius: 3, overflow: 'hidden' }}>
              <div 
                style={{ 
                  width: `${progress}%`, 
                  height: '100%', 
                  background: colors.honeyYellow.bg,
                  transition: 'width 0.3s ease'
                }} 
              />
            </div>
          </div>
        )}

        {status === 'report' && report && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ padding: '12px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 10, textAlign: 'center' }}>
                <div style={{ fontSize: 24, fontWeight: 'bold', color: report.cacheBlockCount === report.actualBlockCount ? colors.healthy.text : colors.warning.text }}>
                  {report.cacheBlockCount}
                </div>
                <div style={{ fontSize: 12, color: colors.textMuted }}>缓存块数</div>
              </div>
              <div style={{ padding: '12px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 10, textAlign: 'center' }}>
                <div style={{ fontSize: 24, fontWeight: 'bold', color: colors.healthy.text }}>
                  {report.actualBlockCount}
                </div>
                <div style={{ fontSize: 12, color: colors.textMuted }}>实际块数</div>
              </div>
            </div>

            <div style={{ padding: '12px', borderRadius: 10, background: report.totalIssues === 0 ? colors.healthy.bg : colors.danger.bg }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 18 }}>{report.totalIssues === 0 ? '✅' : '⚠️'}</span>
                <span style={{ fontWeight: 'bold', color: report.totalIssues === 0 ? colors.healthy.text : colors.danger.text }}>
                  {report.totalIssues === 0 ? '缓存状态良好' : `发现 ${report.totalIssues} 个问题`}
                </span>
              </div>
              <div style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
                扫描耗时: {report.scanDuration}ms
              </div>
            </div>

            {report.totalIssues > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {report.orphanBlocks.length > 0 && (
                  <div style={{ padding: '10px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: colors.danger.text, marginBottom: 6 }}>
                      🗑️ 孤儿块 ({report.orphanBlocks.length})
                    </div>
                    <div style={{ fontSize: 12, color: colors.textMuted, maxHeight: 100, overflowY: 'auto' }}>
                      {report.orphanBlocks.slice(0, 5).map(id => (
                        <div key={id} style={{ marginBottom: 2 }}>{id}</div>
                      ))}
                      {report.orphanBlocks.length > 5 && (
                        <div style={{ color: colors.info.text }}>...还有 {report.orphanBlocks.length - 5} 个</div>
                      )}
                    </div>
                  </div>
                )}

                {report.missingBlocks.length > 0 && (
                  <div style={{ padding: '10px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: colors.warning.text, marginBottom: 6 }}>
                      🔍 缺失块 ({report.missingBlocks.length})
                    </div>
                    <div style={{ fontSize: 12, color: colors.textMuted, maxHeight: 100, overflowY: 'auto' }}>
                      {report.missingBlocks.slice(0, 5).map(id => (
                        <div key={id} style={{ marginBottom: 2 }}>{id}</div>
                      ))}
                      {report.missingBlocks.length > 5 && (
                        <div style={{ color: colors.info.text }}>...还有 {report.missingBlocks.length - 5} 个</div>
                      )}
                    </div>
                  </div>
                )}

                {report.mismatchBlocks.length > 0 && (
                  <div style={{ padding: '10px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: colors.info.text, marginBottom: 6 }}>
                      ⚠️ 内容不匹配 ({report.mismatchBlocks.length})
                    </div>
                    <div style={{ fontSize: 12, color: colors.textMuted, maxHeight: 100, overflowY: 'auto' }}>
                      {report.mismatchBlocks.slice(0, 5).map(m => (
                        <div key={m.id} style={{ marginBottom: 4 }}>
                          <span>{m.id}</span>
                          <span style={{ marginLeft: 4 }}>- {m.field}</span>
                        </div>
                      ))}
                      {report.mismatchBlocks.length > 5 && (
                        <div style={{ color: colors.info.text }}>...还有 {report.mismatchBlocks.length - 5} 个</div>
                      )}
                    </div>
                  </div>
                )}

                {report.missingFiles.length > 0 && (
                  <div style={{ padding: '10px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: colors.softOrange.text, marginBottom: 6 }}>
                      📄 缺失文件 ({report.missingFiles.length})
                    </div>
                    <div style={{ fontSize: 12, color: colors.textMuted, maxHeight: 80, overflowY: 'auto' }}>
                      {report.missingFiles.slice(0, 3).map(path => (
                        <div key={path} style={{ marginBottom: 2 }}>{path}</div>
                      ))}
                      {report.missingFiles.length > 3 && (
                        <div style={{ color: colors.info.text }}>...还有 {report.missingFiles.length - 3} 个</div>
                      )}
                    </div>
                  </div>
                )}

                {report.orphanMeta.length > 0 && (
                  <div style={{ padding: '10px', background: 'var(--hb-paper-bg, #f5efe8)', borderRadius: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: colors.honeyYellow.text, marginBottom: 6 }}>
                      📊 孤儿元数据 ({report.orphanMeta.length})
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button 
                onClick={onClose}
                style={{ 
                  flex: 1,
                  padding: '10px', 
                  background: 'var(--hb-paper-bg, #f5efe8)', 
                  border: '1px solid var(--background-modifier-border)', 
                  borderRadius: 10, 
                  color: colors.textMuted, 
                  cursor: 'pointer',
                  fontSize: 14
                }}
              >
                关闭
              </button>
              {report.totalIssues > 0 && (
                <button 
                  onClick={handleFix}
                  style={{ 
                    flex: 1,
                    padding: '10px', 
                    background: colors.danger.bg, 
                    border: 'none', 
                    borderRadius: 10, 
                    color: colors.danger.text, 
                    cursor: 'pointer',
                    fontSize: 14,
                    fontWeight: 600
                  }}
                >
                  🔧 修复问题
                </button>
              )}
            </div>
          </div>
        )}

        {status === 'fixed' && fixResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ padding: '16px', borderRadius: 10, background: fixResult.errors.length === 0 ? colors.healthy.bg : colors.warning.bg, textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>
                {fixResult.errors.length === 0 ? '✅' : '⚠️'}
              </div>
              <div style={{ fontSize: 16, fontWeight: 'bold', color: fixResult.errors.length === 0 ? colors.healthy.text : colors.warning.text }}>
                {fixResult.errors.length === 0 ? '修复完成' : '部分修复'}
              </div>
              <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 4 }}>
                成功修复 {fixResult.fixed} 个问题
              </div>
            </div>

            {fixResult.errors.length > 0 && (
              <div style={{ padding: '12px', background: colors.danger.bg, borderRadius: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: colors.danger.text, marginBottom: 8 }}>
                  ❌ 修复失败 ({fixResult.errors.length})
                </div>
                <div style={{ fontSize: 12, color: colors.textMuted, maxHeight: 120, overflowY: 'auto' }}>
                  {fixResult.errors.slice(0, 5).map((error, index) => (
                    <div key={index} style={{ marginBottom: 4 }}>{error}</div>
                  ))}
                  {fixResult.errors.length > 5 && (
                    <div style={{ color: colors.info.text }}>...还有 {fixResult.errors.length - 5} 个错误</div>
                  )}
                </div>
              </div>
            )}

            <button 
              onClick={onClose}
              style={{ 
                width: '100%',
                padding: '12px', 
                background: colors.honeyYellow.bg, 
                border: 'none', 
                borderRadius: 10, 
                color: colors.honeyYellow.text, 
                cursor: 'pointer',
                fontSize: 14,
                fontWeight: 600
              }}
            >
              完成
            </button>
          </div>
        )}
    </BaseModal>
  );
};


