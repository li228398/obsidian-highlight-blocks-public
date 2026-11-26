import React, { useState, useMemo, useCallback } from 'react'
import { HighlightBlock, ThemeConfig } from '../../../types'
import { CARD_SKINS, SKIN_FAMILY_ORDER, SKIN_FAMILY_LABELS, getSkinById, type SkinFamily } from '../../../core/cardSkins'
import { parsePosStyle } from '../../utils/parsePosStyle'
import { SkinPickerSection } from './SkinPickerSection'
import { getThemeNameIssue } from '../../../utils/helpers'

interface ThemeListPanelProps {
  themes: ThemeConfig[]
  themeStats: Record<string, { count: number; blocks: string[] }>
  blocks: HighlightBlock[]
  isMobile: boolean
  // 创建流程状态（由主面板持有，列表面板只渲染）
  createStep: number
  setCreateStep: (step: number) => void
  showCreateForm: boolean
  setShowCreateForm: (v: boolean) => void
  newThemeName: string
  setNewThemeName: (v: string) => void
  newThemeColor: string
  setNewThemeColor: (v: string) => void
  newThemeDocSkin: number | null
  setNewThemeDocSkin: (v: number | null) => void
  newThemeViewSkin: number | null
  setNewThemeViewSkin: (v: number | null) => void
  createError: string
  setCreateError: (v: string) => void
  // 行为回调（来自主面板闭包）
  onSelectTheme: (themeName: string) => void
  onCreate: () => void
  onDelete: (themeName: string) => void
  onRefreshStats: () => void
}

const PRESET_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16',
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef',
  '#ec4899', '#f43f5e', '#6b7280', '#9ca3af', '#d1d5db'
]

const STEPS = ['主题名称', '外观样式', '确认创建']

export function ThemeListPanel({
  themes,
  themeStats,
  blocks,
  isMobile,
  createStep,
  setCreateStep,
  showCreateForm,
  setShowCreateForm,
  newThemeName,
  setNewThemeName,
  newThemeColor,
  setNewThemeColor,
  newThemeDocSkin,
  setNewThemeDocSkin,
  newThemeViewSkin,
  setNewThemeViewSkin,
  createError,
  setCreateError,
  onSelectTheme,
  onCreate,
  onDelete,
  onRefreshStats,
}: ThemeListPanelProps) {
  // 主题名健康度：新建主题是纯自由输入，这里才是「把文件名误建成主题」的主要来源
  const nameIssue = getThemeNameIssue(newThemeName)
  const [templateCategory, setTemplateCategory] = useState<SkinFamily | null>(null)

  const handleDelete = (theme: string) => {
    if (theme === '未分类') {
      alert('不能删除"未分类"主题')
      return
    }
    if (confirm(`确定要删除主题 "${theme}" 吗？所有使用此主题的高亮块将变为"未分类"。`)) {
      onDelete(theme)
    }
  }

  const allThemes = useMemo(() => themes || [], [themes])

  // 创建主题流程
  const renderCreateForm = () => {
    if (!showCreateForm) return null
    return (
      <div style={{
        margin: isMobile ? '16px' : '20px',
        padding: '20px',
        backgroundColor: 'var(--background-secondary)',
        borderRadius: '12px',
        border: '1px solid var(--background-modifier-border)'
      }}>
        {/* 步骤指示器 */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '24px',
          maxWidth: '400px',
          margin: '0 auto 24px'
        }}>
          {STEPS.map((stepLabel, index) => {
            const stepNum = index + 1
            const isActive = createStep === stepNum
            const isCompleted = createStep > stepNum
            
            return (
              <div key={stepLabel} style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: isActive ? 'var(--color-accent)' : isCompleted ? 'var(--color-accent-hover)' : 'var(--background-modifier-border)',
                  color: isActive || isCompleted ? 'white' : 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '14px',
                  fontWeight: 600,
                  transition: 'background-color 0.2s ease'
                }}>
                  {isCompleted ? '✓' : stepNum}
                </div>
                <span style={{
                  fontSize: '13px',
                  color: isActive ? 'var(--text-normal)' : 'var(--text-muted)',
                  fontWeight: isActive ? 600 : 400
                }}>
                  {stepLabel}
                </span>
                {index < STEPS.length - 1 && (
                  <div style={{
                    width: '40px',
                    height: '2px',
                    backgroundColor: isCompleted ? 'var(--color-accent)' : 'var(--background-modifier-border)',
                    margin: '0 8px'
                  }} />
                )}
              </div>
            )
          })}
        </div>

        {/* 步骤 1: 主题名称 */}
        {createStep === 1 && (
          <div>
            <div style={{
              marginBottom: '16px'
            }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '12px'
              }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: newThemeColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontSize: '18px',
                  fontWeight: 600
                }}>
                  {newThemeName.trim() ? newThemeName.trim().charAt(0).toUpperCase() : '#'}
                </div>
                <div style={{
                  flex: 1
                }}>
                  <input
                    type="text"
                    value={newThemeName}
                    onChange={(e) => {
                      setNewThemeName(e.target.value)
                      setCreateError('')
                    }}
                    placeholder="输入主题名称"
                    title={nameIssue || undefined}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: (createError || nameIssue) ? '1px solid var(--color-red)' : '1px solid var(--background-modifier-border)',
                      backgroundColor: 'var(--background-primary)',
                      color: 'var(--text-normal)',
                      fontSize: '14px',
                      outline: 'none',
                      transition: 'border-color 0.2s ease'
                    }}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newThemeName.trim()) setCreateStep(2)
                    }}
                  />
                </div>
                {nameIssue && !createError && (
                  <div style={{ fontSize: '12px', color: 'var(--color-red)', marginBottom: '8px' }}>
                    ⚠ {nameIssue}
                  </div>
                )}
              </div>
              {createError && (
                <div style={{
                  color: 'var(--color-red)',
                  fontSize: '12px',
                  marginBottom: '8px',
                  padding: '8px 10px',
                  backgroundColor: 'var(--background-modifier-error)',
                  borderRadius: '6px'
                }}>
                  {createError}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 步骤 2: 外观样式 */}
        {createStep === 2 && (
          <div>
            {/* 颜色选择 */}
            <div style={{ marginBottom: '24px' }}>
              <div style={{
                fontSize: '13px',
                fontWeight: 600,
                color: 'var(--text-normal)',
                marginBottom: '12px'
              }}>
                选择颜色
              </div>
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
                alignItems: 'center'
              }}>
                {PRESET_COLORS.map(color => (
                  <button
                    key={color}
                    onClick={() => setNewThemeColor(color)}
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: color,
                      border: color === newThemeColor ? '3px solid var(--text-normal)' : 'none',
                      cursor: 'pointer',
                      transition: 'transform 0.15s ease',
                      ':hover': { transform: 'scale(1.1)' }
                    }}
                  />
                ))}
                <input
                  type="color"
                  value={newThemeColor}
                  onChange={(e) => setNewThemeColor(e.target.value)}
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0
                  }}
                />
              </div>
            </div>

            {/* 卡片风格选择：文档内 / 视图内 分别指定 */}
            <SkinPickerSection
              label="文档内风格"
              hint="只影响 Markdown 笔记正文里的高亮块（callout 卡片），不影响插件视图"
              value={newThemeDocSkin}
              setValue={setNewThemeDocSkin}
              isMobile={isMobile}
              category={templateCategory}
              setCategory={setTemplateCategory}
            />
            <div style={{ height: 14 }} />
            <SkinPickerSection
              label="视图内风格"
              hint="只影响插件视图 / 侧栏里的卡片列表，不影响笔记正文（留空 = 跟随全局默认）"
              value={newThemeViewSkin}
              setValue={setNewThemeViewSkin}
              isMobile={isMobile}
              category={templateCategory}
              setCategory={setTemplateCategory}
            />
          </div>
        )}

        {/* 步骤 3: 确认创建 */}
        {createStep === 3 && (
          <div>
            {/* 预览卡片 */}
            <div style={{
              marginBottom: '20px',
              borderRadius: '12px',
              overflow: 'hidden',
              border: '1px solid var(--background-modifier-border)'
            }}>
              <div style={{
                background: `linear-gradient(135deg, ${newThemeColor}20 0%, ${newThemeColor}10 100%)`,
                padding: '16px',
                borderLeft: `4px solid ${newThemeColor}`,
                display: 'flex',
                alignItems: 'center',
                gap: '12px'
              }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: newThemeColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontSize: '18px',
                  fontWeight: 600
                }}>
                  {newThemeName.trim() ? newThemeName.trim().charAt(0).toUpperCase() : '#'}
                </div>
                <div>
                  <div style={{
                    fontSize: '16px',
                    fontWeight: 600,
                    color: 'var(--text-normal)'
                  }}>
                    {newThemeName.trim() || '未命名主题'}
                  </div>
                  <div style={{
                    fontSize: '12px',
                    color: 'var(--text-muted)'
                  }}>
                    文档内：{newThemeDocSkin ? getSkinById(newThemeDocSkin)?.name : '跟随全局'} · 视图内：{newThemeViewSkin ? getSkinById(newThemeViewSkin)?.name : '跟随全局'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 导航按钮 */}
        <div style={{
          display: 'flex',
          gap: '8px',
          marginTop: '24px',
          justifyContent: 'space-between'
        }}>
          <button
            onClick={() => {
              if (createStep > 1) setCreateStep(createStep - 1)
              else setShowCreateForm(false)
            }}
            style={{
              padding: '10px 16px',
              borderRadius: '6px',
              backgroundColor: 'transparent',
              color: 'var(--text-muted)',
              border: 'none',
              cursor: 'pointer',
              fontSize: '14px'
            }}
          >
            ← 上一步
          </button>
          {createStep < 3 ? (
            <button
              onClick={() => {
                if (createStep === 1) {
                  if (!newThemeName.trim()) {
                    setCreateError('请输入主题名称')
                    return
                  }
                  if (themes.some(t => t.name === newThemeName.trim())) {
                    setCreateError('主题名称已存在')
                    return
                  }
                }
                setCreateStep(createStep + 1)
              }}
              style={{
                padding: '10px 20px',
                borderRadius: '6px',
                backgroundColor: 'var(--color-accent)',
                color: 'white',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500
              }}
            >
              下一步 →
            </button>
          ) : (
            <button
              onClick={onCreate}
              style={{
                padding: '10px 20px',
                borderRadius: '6px',
                backgroundColor: 'var(--color-accent)',
                color: 'white',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500
              }}
            >
              创建主题
            </button>
          )}
        </div>
      </div>
    )
  }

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
    }}>
      <div style={{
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
      }}>
        {/* 头部栏 */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isMobile ? '16px' : '20px',
          borderBottom: '1px solid var(--background-modifier-border)',
          position: 'sticky',
          top: 0,
          backgroundColor: 'var(--background-primary)',
          zIndex: 10
        }}>
          <div style={{
            fontSize: isMobile ? '18px' : '20px',
            fontWeight: 600,
            color: 'var(--text-normal)'
          }}>
            主题管理
          </div>
          <div style={{
            display: 'flex',
            gap: '8px'
          }}>
            <button
              onClick={() => {
                setShowCreateForm(true)
                setCreateStep(1)
                setNewThemeName('')
                setNewThemeColor('#3b82f6')
                setNewThemeDocSkin(25)
                setNewThemeViewSkin(null)
                setCreateError('')
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                backgroundColor: 'var(--color-accent)',
                color: 'white',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                transition: 'background-color 0.2s ease'
              }}
            >
              + 新建主题
            </button>
            <button
              onClick={() => {
                onSelectTheme('') // 关闭（主面板根据空字符串关闭）
              }}
              style={{
                padding: '8px',
                borderRadius: '6px',
                backgroundColor: 'var(--background-secondary)',
                color: 'var(--text-muted)',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                width: '36px',
                height: '36px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.2s ease'
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {renderCreateForm()}

        {/* 主题列表 */}
        <div style={{
          padding: '12px 20px',
          maxHeight: 'calc(100dvh - 200px)',
          overflowY: 'auto'
        }}>
          {allThemes.length === 0 ? (
            <div style={{
              textAlign: 'center',
              padding: '40px',
              color: 'var(--text-muted)'
            }}>
              暂无主题
              <div style={{
                fontSize: '12px',
                marginTop: '8px'
              }}>
                创建高亮块时设置主题，或点击上方"新建主题"按钮
              </div>
            </div>
          ) : (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              marginTop: '4px'
            }}>
              {allThemes.map(theme => {
                const stats = themeStats[theme.name]
                return (
                  <div
                    key={theme.name}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTheme(theme.name)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTheme(theme.name) } }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      border: '1px solid var(--background-modifier-border)',
                      borderRadius: '8px',
                      padding: 0,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      marginBottom: 0,
                      background: 'transparent',
                      ':hover': {
                        borderColor: theme.color,
                        boxShadow: `0 2px 8px ${theme.color}20`
                      }
                    }}
                  >
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 16px',
                      background: `linear-gradient(135deg, ${theme.color}15 0%, transparent 100%)`,
                      borderLeft: `3px solid ${theme.color}`
                    }}>
                      <div
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '6px',
                          backgroundColor: theme.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'white',
                          fontWeight: 600,
                          fontSize: '12px'
                        }}
                      >
                        ☰
                      </div>
                      <div style={{
                        flex: 1
                      }}>
                        <div style={{
                          fontSize: '15px',
                          fontWeight: 500,
                          color: 'var(--text-normal)'
                        }}>
                          {theme.name}
                          {theme.name === '未分类' && (
                            <span style={{
                              fontSize: '11px',
                              padding: '2px 6px',
                              borderRadius: '10px',
                              backgroundColor: 'var(--background-modifier-hover)',
                              color: 'var(--text-muted)',
                              marginLeft: '8px',
                              fontWeight: 400
                            }}>
                              默认
                            </span>
                          )}
                        </div>
                        <div style={{
                          fontSize: '12px',
                          color: 'var(--text-muted)',
                          marginTop: '2px'
                        }}>
                          {stats?.count || 0} 个高亮块 · {new Set(stats?.blocks || []).size} 个文件
                        </div>
                      </div>
                      <div style={{
                        display: 'flex',
                        gap: '4px'
                      }}>
                        {/* HZ-37：这里原来有个「编辑」铅笔按钮，点了只 setEditingTheme，
                            而本组件从未渲染过编辑输入框（只有详情页有）→ 死按钮。按用户意见「点主题能查看也可接受」，
                            直接去掉，改名走「点卡片 → 详情页」。 */}
                        <button
                          onClick={(e) => { e.stopPropagation(); onSelectTheme(theme.name) }}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '6px',
                            backgroundColor: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            transition: 'all 0.2s ease',
                          }}
                          title="打开详情（可重命名 / 改配色 / 设卡片风格）"
                          aria-label="打开主题详情"
                        >
                          ›
                        </button>
                        {/* 删除按钮 */}
                        {theme.name !== '未分类' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDelete(theme.name)
                            }}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '6px',
                              backgroundColor: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              color: 'var(--text-muted)',
                              transition: 'all 0.2s ease',
                              ':hover': {
                                backgroundColor: '#fee2e2',
                                color: '#dc2626'
                              }
                            }}
                            title="删除"
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18"/>
                              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
                              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
