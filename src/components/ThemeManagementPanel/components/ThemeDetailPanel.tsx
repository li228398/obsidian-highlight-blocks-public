import React, { useState, useMemo, useCallback } from 'react'
import { HighlightBlock, ThemeConfig } from '../../../types'
import { CARD_SKINS, SKIN_FAMILY_ORDER, SKIN_FAMILY_LABELS, getSkinById, isDefaultSkin, DEFAULT_SKIN_ID, type SkinFamily } from '../../../core/cardSkins'
import { countCharacters, getThemeNameIssue } from '../../../utils/helpers'

interface ThemeDetailPanelProps {
  selectedTheme: string
  themes: ThemeConfig[]
  themeStats: Record<string, { count: number; blocks: string[] }>
  blocks: HighlightBlock[]
  isMobile: boolean
  onUpdateThemeColor: (themeName: string, color: string) => void
  onUpdateThemeSkin: (themeName: string, scope: 'view' | 'doc', skinId: number | null) => void
  onRenameTheme: (oldName: string, newName: string) => Promise<{ success: boolean; message: string }>
  onDeleteTheme: (themeName: string) => void
  onClose: () => void
  onBack: () => void
}

const PRESET_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16',
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef',
  '#ec4899', '#f43f5e', '#6b7280', '#9ca3af', '#d1d5db'
]

export function ThemeDetailPanel({
  selectedTheme,
  themes,
  themeStats,
  blocks,
  isMobile,
  onUpdateThemeColor,
  onUpdateThemeSkin,
  onRenameTheme,
  onDeleteTheme,
  onClose,
  onBack,
}: ThemeDetailPanelProps) {
  const [editingTheme, setEditingTheme] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  // 重命名时的名称健康度提示（与 createTheme / renameTheme 的数据层校验同一判定）
  const renameIssue = getThemeNameIssue(editValue)
  const [templateCategory, setTemplateCategory] = useState<SkinFamily | null>(null)

  // 渲染单个作用域（文档内 / 视图内）的卡片风格选择区
  const renderSkinSection = (
    scope: 'doc' | 'view',
    title: string,
    hint: string,
    value: number | null | undefined,
    currentSkin: ReturnType<typeof getSkinById>,
    themeColor: string
  ) => (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px', fontWeight: 500 }}>{title}</div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '12px' }}>{hint}</div>

      {currentSkin ? (
        <div style={{ marginBottom: '12px' }}>
          <div style={{
            borderRadius: currentSkin.radius, background: currentSkin.bg, boxShadow: currentSkin.shadow,
            borderLeft: `4px solid ${themeColor}`, overflow: 'hidden', marginBottom: '8px'
          }}>
            <div style={{
              background: `color-mix(in srgb, ${themeColor} ${currentSkin.headerTint}%, transparent)`,
              padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '8px'
            }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: themeColor }} />
              <span style={{ fontSize: '14px', fontWeight: 600, color: themeColor }}>{selectedTheme}</span>
            </div>
            <div style={{ padding: '12px 14px', color: currentSkin.text }}>
              <div style={{ fontSize: '13px', opacity: 0.9 }}>这是一个使用「{selectedTheme}」主题的高亮块示例。</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-normal)' }}>{currentSkin.name}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{currentSkin.desc}</div>
            </div>
            <button onClick={() => onUpdateThemeSkin(selectedTheme, scope, null)} style={{
              padding: '6px 10px', borderRadius: '4px', backgroundColor: 'var(--background-modifier-hover)',
              border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '12px'
            }}>移除（跟随全局）</button>
          </div>
        </div>
      ) : isDefaultSkin(value) ? (
        // 显式「默认（原生）」：即使全局设了风格，本主题也强制保持原生外观
        <div style={{ marginBottom: '12px' }}>
          <div style={{
            borderRadius: '8px', background: 'var(--background-primary)',
            border: '1px solid var(--background-modifier-border)',
            borderLeft: `4px solid ${themeColor}`, overflow: 'hidden', marginBottom: '8px'
          }}>
            <div style={{
              background: `color-mix(in srgb, ${themeColor} 12%, transparent)`,
              padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '8px'
            }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: themeColor }} />
              <span style={{ fontSize: '14px', fontWeight: 600, color: themeColor }}>{selectedTheme}</span>
            </div>
            <div style={{ padding: '12px 14px', color: 'var(--text-normal)' }}>
              <div style={{ fontSize: '13px', opacity: 0.9 }}>这是一个使用「{selectedTheme}」主题的高亮块示例。</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-normal)' }}>默认（原生样式）</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>已显式锁定原生外观，不受全局设置影响</div>
            </div>
            <button onClick={() => onUpdateThemeSkin(selectedTheme, scope, null)} style={{
              padding: '6px 10px', borderRadius: '4px', backgroundColor: 'var(--background-modifier-hover)',
              border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '12px'
            }}>移除（跟随全局）</button>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '10px' }}>
          当前跟随全局卡片风格（在上方「全局默认卡片风格」中设置）
        </div>
      )}

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <button onClick={() => setTemplateCategory(null)} style={{
          padding: '4px 10px', borderRadius: '4px',
          backgroundColor: templateCategory === null ? 'var(--color-accent)' : 'var(--background-primary)',
          color: templateCategory === null ? 'white' : 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: '12px'
        }}>全部</button>
        {SKIN_FAMILY_ORDER.map(family => (
          <button key={family} onClick={() => setTemplateCategory(family)} style={{
            padding: '4px 10px', borderRadius: '4px',
            backgroundColor: templateCategory === family ? 'var(--color-accent)' : 'var(--background-primary)',
            color: templateCategory === family ? 'white' : 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: '12px'
          }}>{SKIN_FAMILY_LABELS[family].split(' · ')[0]}</button>
        ))}
      </div>

      <div style={{
        display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)',
        gap: '8px', maxHeight: '200px', overflowY: 'auto'
      }}>
        {/* 跟随全局：未指定，随全局变化 */}
        <button onClick={() => onUpdateThemeSkin(selectedTheme, scope, null)} style={{
          padding: '10px', borderRadius: '8px',
          backgroundColor: value == null ? 'var(--background-modifier-hover)' : 'var(--background-primary)',
          border: `2px solid ${value == null ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
          cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s ease'
        }}>
          <div style={{ fontWeight: 500, fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px' }}>跟随全局</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>未指定，随全局设置变化</div>
        </button>
        {/* 默认（原生）：显式锁定原生外观 */}
        <button onClick={() => onUpdateThemeSkin(selectedTheme, scope, DEFAULT_SKIN_ID)} style={{
          padding: '10px', borderRadius: '8px',
          backgroundColor: value === DEFAULT_SKIN_ID ? 'var(--background-modifier-hover)' : 'var(--background-primary)',
          border: `2px solid ${value === DEFAULT_SKIN_ID ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
          cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s ease'
        }}>
          <div style={{ fontWeight: 500, fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px' }}>默认（原生）</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>强制原生，不受全局影响</div>
        </button>
        {CARD_SKINS.filter(s => templateCategory === null || s.family === templateCategory).map(skin => {
          const isSelected = value === skin.id
          return (
            <button key={skin.id} title={skin.desc} onClick={() => onUpdateThemeSkin(selectedTheme, scope, skin.id)} style={{
              padding: '10px', borderRadius: '8px', background: skin.bg, boxShadow: isSelected ? skin.shadow : 'none',
              border: `2px solid ${isSelected ? 'var(--color-accent)' : 'var(--background-modifier-border)'}`,
              cursor: 'pointer', textAlign: 'left', overflow: 'hidden', transition: 'all 0.2s ease'
            }}>
              <div style={{ fontWeight: 500, fontSize: '13px', color: skin.text, marginBottom: '2px' }}>{skin.name}</div>
              <div style={{ fontSize: '11px', color: skin.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{skin.desc}</div>
            </button>
          )
        })}
      </div>
    </div>
  )

  const selectedThemeData = useMemo(() => {
    return themes.find(t => t.name === selectedTheme)
  }, [selectedTheme, themes])

  const selectedThemeBlocks = useMemo(() => {
    return blocks.filter(b => b.theme === selectedTheme)
  }, [selectedTheme, blocks])

  const handleRename = async () => {
    if (editingTheme && editValue.trim()) {
      const result = await onRenameTheme(editingTheme, editValue.trim())
      if (result.success) {
        setEditingTheme(null)
        setEditValue('')
      } else {
        alert(result.message)
      }
    }
  }

  const handleDelete = (theme: string) => {
    if (theme === '未分类') {
      alert('不能删除"未分类"主题')
      return
    }
    if (confirm(`确定要删除主题 "${theme}" 吗？所有使用此主题的高亮块将变为"未分类"。`)) {
      onDeleteTheme(theme)
    }
  }

  if (!selectedThemeData) return null
  const themeColor = selectedThemeData.color

  return (
    <div style={{ 
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999
    }} onClick={onClose}>
      <div 
        style={{
          backgroundColor: 'var(--background-primary)',
          borderRadius: isMobile ? '16px' : '0',
          padding: 0,
          width: isMobile ? '95%' : '800px',
          maxHeight: 'calc(100dvh - 24px)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-xl)',
          maxWidth: '100%'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 返回按钮 */}
        <div style={{
          padding: '8px 12px',
          backgroundColor: 'var(--background-secondary)',
          borderBottom: '1px solid var(--background-modifier-border)'
        }}>
          <button
            onClick={onBack}
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              backgroundColor: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-normal)',
              fontSize: '14px',
              transition: 'background-color 0.2s ease',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            ← 返回主题列表
          </button>
        </div>

        {/* 主题预览卡片 */}
        <div style={{
          margin: isMobile ? '16px' : '20px',
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid var(--background-modifier-border)'
        }}>
          {/* 彩色顶部栏 */}
          <div style={{
            background: `linear-gradient(135deg, ${themeColor}20 0%, ${themeColor}10 100%)`,
            padding: '12px 16px',
            borderLeft: `4px solid ${themeColor}`
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <div 
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  backgroundColor: themeColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontWeight: 600,
                  fontSize: '14px'
                }}
              >
                ☰
              </div>
              <span style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--text-normal)'
              }}>
                {selectedTheme}
              </span>
            </div>
          </div>
          {/* 内容预览 */}
          <div style={{
            padding: '12px 16px',
            backgroundColor: 'var(--background-primary)'
          }}>
            <p style={{
              margin: 0,
              color: 'var(--text-muted)',
              fontSize: '14px'
            }}>
              这是一个使用「{selectedTheme}」主题的高亮块示例。
            </p>
          </div>
        </div>

        {/* 关于此主题 */}
        <div style={{
          margin: isMobile ? '16px' : '20px',
          padding: '16px',
          backgroundColor: 'var(--background-secondary)',
          borderRadius: '8px'
        }}>
          <h3 style={{
            margin: 0,
            marginBottom: '8px',
            fontSize: '14px',
            fontWeight: 600,
            color: 'var(--text-normal)'
          }}>
            关于此主题
          </h3>
          <p style={{
            margin: 0,
            color: 'var(--text-muted)',
            fontSize: '13px'
          }}>
            主题「<span style={{ color: themeColor, fontWeight: 600 }}>{selectedTheme}</span>」使用颜色 <span style={{ color: themeColor, fontWeight: 600 }}>{themeColor.toUpperCase()}</span>。
            目前共有 <span style={{ color: themeColor, fontWeight: 600 }}>{selectedThemeBlocks.length}</span> 个高亮块使用此主题。
          </p>
        </div>

        {/* 外观设置 */}
        <div style={{
          margin: isMobile ? '16px' : '20px',
          padding: '16px',
          backgroundColor: 'var(--background-secondary)',
          borderRadius: '8px'
        }}>
          <h3 style={{
            margin: 0,
            marginBottom: '16px',
            fontSize: '14px',
            fontWeight: 600,
            color: 'var(--text-normal)'
          }}>
            外观设置
          </h3>
          
          {/* 颜色选择 */}
          <div style={{
            marginBottom: '16px'
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px'
            }}>
              <div>
                <div style={{
                  fontSize: '13px',
                  color: 'var(--text-normal)',
                  marginBottom: '2px'
                }}>
                  颜色
                </div>
                <div style={{
                  fontSize: '11px',
                  color: 'var(--text-muted)'
                }}>
                  更改主题的颜色。
                </div>
              </div>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <div 
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: themeColor,
                    boxShadow: `0 0 0 2px ${themeColor}40`
                  }}
                />
                <span style={{
                  fontSize: '14px',
                  fontWeight: 600,
                  color: themeColor
                }}>
                  {themeColor.toUpperCase()}
                </span>
              </div>
            </div>
            
            {/* 预设颜色选择 */}
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px'
            }}>
              {PRESET_COLORS.map(color => (
                <button
                  key={color}
                  onClick={() => onUpdateThemeColor(selectedTheme, color)}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '6px',
                    backgroundColor: color,
                    border: color === themeColor ? '2px solid var(--text-normal)' : 'none',
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease',
                    ':hover': { transform: 'scale(1.1)' }
                  }}
                />
              ))}
              <input
                type="color"
                value={themeColor}
                onChange={(e) => onUpdateThemeColor(selectedTheme, e.target.value)}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0
                }}
              />
            </div>
          </div>

          {/* 卡片风格：文档内 / 视图内 分别绑定 */}
          <div>
            <div style={{
              fontSize: '13px', color: 'var(--text-normal)', marginBottom: '2px', fontWeight: 600
            }}>
              卡片风格
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              为主题分别指定「文档内」与「视图内」的卡片风格，各自覆盖设置里的全局风格；留空则跟随全局（多为默认原生）。
            </div>

            {(() => {
              const currentThemeConfig = themes.find(t => t.name === selectedTheme)
              return (
                <>
                  {renderSkinSection(
                    'doc',
                    '文档内外观',
                    '作用于 Markdown 文档里的 callout 卡片',
                    currentThemeConfig?.docSkinId,
                    getSkinById(currentThemeConfig?.docSkinId),
                    themeColor
                  )}
                  {renderSkinSection(
                    'view',
                    '视图内外观',
                    '作用于插件视图里的卡片（建议多为默认，保持清爽）',
                    currentThemeConfig?.viewSkinId,
                    getSkinById(currentThemeConfig?.viewSkinId),
                    themeColor
                  )}
                </>
              )
            })()}
          </div>

          {/* 主题名称编辑 */}
          <div>
            <div style={{
              marginBottom: '8px'
            }}>
              <div style={{
                fontSize: '13px',
                color: 'var(--text-normal)',
                marginBottom: '2px'
              }}>
                主题名称
              </div>
              <div style={{
                fontSize: '11px',
                color: 'var(--text-muted)'
              }}>
                更改主题的名称。
              </div>
            </div>
            {editingTheme === selectedTheme ? (
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRename()
                    if (e.key === 'Escape') setEditingTheme(null)
                  }}
                  title={renameIssue || '更改主题名称'}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: renameIssue ? '1px solid var(--color-red)' : '1px solid var(--color-accent)',
                    backgroundColor: 'var(--background-primary)',
                    color: 'var(--text-normal)',
                    fontSize: '14px',
                    boxSizing: 'border-box'
                  }}
                  autoFocus
                />
                <button
                  onClick={handleRename}
                  style={{
                    padding: '10px 16px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--color-accent)',
                    color: 'white',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: 500
                  }}
                >
                  确定
                </button>
              </div>
            ) : (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: '6px',
                backgroundColor: 'var(--background-primary)',
                border: '1px solid var(--background-modifier-border)'
              }}>
                <span style={{ fontSize: '14px', color: 'var(--text-normal)' }}>
                  {selectedTheme}
                </span>
                <button
                  onClick={() => {
                    setEditingTheme(selectedTheme)
                    setEditValue(selectedTheme)
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--background-modifier-hover)',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-normal)',
                    fontSize: '12px'
                  }}
                >
                  编辑
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 统计信息 */}
        <div style={{
          margin: isMobile ? '16px' : '20px',
          padding: '16px',
          backgroundColor: 'var(--background-secondary)',
          borderRadius: '8px'
        }}>
          <h3 style={{
            margin: 0,
            marginBottom: '16px',
            fontSize: '14px',
            fontWeight: 600,
            color: 'var(--text-normal)'
          }}>
            使用统计
          </h3>
          
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
            gap: '12px'
          }}>
            <div style={{
              backgroundColor: 'var(--background-primary)',
              borderRadius: '8px',
              padding: '12px',
              textAlign: 'center'
            }}>
              <div style={{
                fontSize: '24px',
                fontWeight: 700,
                color: themeColor
              }}>
                {selectedThemeBlocks.length}
              </div>
              <div style={{
                fontSize: '12px',
                color: 'var(--text-muted)',
                marginTop: '4px'
              }}>
                高亮块数量
              </div>
            </div>
            <div style={{
              backgroundColor: 'var(--background-primary)',
              borderRadius: '8px',
              padding: '12px',
              textAlign: 'center'
            }}>
              <div style={{
                fontSize: '24px',
                fontWeight: 700,
                color: themeColor
              }}>
                {new Set(selectedThemeBlocks.map(b => b.fileName)).size}
              </div>
              <div style={{
                fontSize: '12px',
                color: 'var(--text-muted)',
                marginTop: '4px'
              }}>
                关联文件数
              </div>
            </div>
            <div style={{
              backgroundColor: 'var(--background-primary)',
              borderRadius: '8px',
              padding: '12px',
              textAlign: 'center'
            }}>
              <div style={{
                fontSize: '24px',
                fontWeight: 700,
                color: themeColor
              }}>
                {selectedThemeBlocks.reduce((acc, block) => acc + countCharacters(block.content || ''), 0)}
              </div>
              <div style={{
                fontSize: '12px',
                color: 'var(--text-muted)',
                marginTop: '4px'
              }}>
                字数
              </div>
            </div>
          </div>
        </div>

        {/* 删除按钮 */}
        {selectedTheme !== '未分类' && (
          <div style={{
            margin: isMobile ? '16px' : '20px',
            padding: '16px',
            backgroundColor: '#fef2f2',
            borderRadius: '8px',
            border: '1px solid #fee2e2'
          }}>
            <button
              onClick={() => handleDelete(selectedTheme)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '6px',
                backgroundColor: 'transparent',
                border: '1px solid #fca5a5',
                cursor: 'pointer',
                color: '#dc2626',
                fontSize: '14px',
                fontWeight: 500,
                transition: 'all 0.2s ease',
                ':hover': { 
                  backgroundColor: '#fee2e2',
                  borderColor: '#f87171'
                }
              }}
            >
              删除主题
            </button>
            <p style={{
              margin: '8px 0 0 0',
              fontSize: '12px',
              color: '#991b1b',
              textAlign: 'center'
            }}>
              删除后，所有使用此主题的高亮块将变为"未分类"
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
