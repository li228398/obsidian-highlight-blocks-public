import { useState } from 'react'
import { HighlightBlock } from '../types'
import { formatDate } from '../utils/helpers'
import { safeTags } from '../core/schemaGuards'

interface Props {
  blocks: HighlightBlock[]
  onClose: () => void
  isMobile?: boolean
}

type ExportFormat = 'markdown' | 'json' | 'txt'

export function ExportModal({ blocks, onClose, isMobile = false }: Props) {
  const [format, setFormat] = useState<ExportFormat>('markdown')
  const [includeMetadata, setIncludeMetadata] = useState(true)
  
  const generateContent = () => {
    switch (format) {
      case 'markdown':
        return blocks.map(block => {
          const tagsStr = safeTags(block).length > 0 ? ` {"tags": ["${safeTags(block).join('", "')}"]}` : ''
          const meta = includeMetadata ? `\n\n*来源: ${block.fileName} | 创建时间: ${formatDate(block.createdAt)} | 复制次数: ${block.copiedCount}*` : ''
          return `## 高亮块\n\n\`\`\`highlight-block${tagsStr}\n${block.content}\n\`\`\`${meta}`
        }).join('\n\n---\n\n')
        
      case 'json':
        return JSON.stringify(blocks.map(block => ({
          id: block.id,
          content: block.content,
          filePath: block.filePath,
          fileName: block.fileName,
          lineNumber: block.lineNumber,
          tags: block.tags,
          createdAt: block.createdAt,
          copiedCount: block.copiedCount,
          lastCopiedAt: block.lastCopiedAt
        })), null, 2)
        
      case 'txt':
        return blocks.map(block => {
          const tagsStr = safeTags(block).length > 0 ? ` [${safeTags(block).map(t => `#${t}`).join(' ')}]` : ''
          const meta = includeMetadata ? `\n来源: ${block.fileName} | 创建时间: ${formatDate(block.createdAt)}` : ''
          return `${block.content}${tagsStr}${meta}`
        }).join('\n\n' + '='.repeat(50) + '\n\n')
        
      default:
        return ''
    }
  }
  
  const handleExport = async () => {
    const content = generateContent()
    const filename = `高亮块-${Date.now()}.${format}`
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    
    onClose()
  }

  const buttonStyle: React.CSSProperties = {
    padding: isMobile ? '12px 24px' : '8px 16px',
    borderRadius: isMobile ? '12px' : '8px',
    border: 'none',
    fontSize: isMobile ? '16px' : '14px',
    fontWeight: 500,
    cursor: 'pointer',
    minHeight: isMobile ? '48px' : 'auto'
  }
  
  const radioStyle: React.CSSProperties = {
    marginRight: isMobile ? '12px' : '8px',
    transform: isMobile ? 'scale(1.2)' : 'scale(1)'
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
      zIndex: 1000
    }} onClick={onClose}>
      <div 
        style={{
          backgroundColor: 'var(--background-primary)',
          borderRadius: isMobile ? '16px' : '12px',
          padding: isMobile ? '24px' : '20px',
          width: isMobile ? '90%' : '480px',
          maxHeight: '80vh',
          overflowY: 'auto'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ 
          margin: 0, 
          marginBottom: isMobile ? '20px' : '16px',
          fontSize: isMobile ? '20px' : '18px',
          fontWeight: 600,
          color: 'var(--text-normal)'
        }}>
          📤 导出高亮块
        </h2>
        
        <div style={{ marginBottom: isMobile ? '20px' : '16px' }}>
          <h3 style={{ 
            margin: 0, 
            marginBottom: '12px',
            fontSize: isMobile ? '16px' : '14px',
            fontWeight: 500,
            color: 'var(--text-muted)'
          }}>
            导出格式
          </h3>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? '12px' : '8px' }}>
            {[
              { value: 'markdown' as ExportFormat, label: 'Markdown', desc: '保持格式，适合分享' },
              { value: 'json' as ExportFormat, label: 'JSON', desc: '结构化数据格式' },
              { value: 'txt' as ExportFormat, label: '纯文本', desc: '简单文本格式' }
            ].map(option => (
              <label 
                key={option.value}
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  cursor: 'pointer',
                  padding: isMobile ? '12px' : '8px',
                  borderRadius: '8px',
                  backgroundColor: format === option.value ? 'var(--background-secondary)' : 'transparent',
                  transition: 'background-color 0.2s ease'
                }}
              >
                <input
                  type="radio"
                  value={option.value}
                  checked={format === option.value}
                  onChange={(e) => setFormat(e.target.value as ExportFormat)}
                  style={radioStyle}
                />
                <div>
                  <div style={{ fontSize: isMobile ? '16px' : '14px', fontWeight: 500, color: 'var(--text-normal)' }}>
                    {option.label}
                  </div>
                  <div style={{ fontSize: isMobile ? '14px' : '12px', color: 'var(--text-muted)' }}>
                    {option.desc}
                  </div>
                </div>
              </label>
            ))}
          </div>
        </div>
        
        <label style={{ 
          display: 'flex', 
          alignItems: 'center', 
          cursor: 'pointer',
          marginBottom: isMobile ? '20px' : '16px'
        }}>
          <input
            type="checkbox"
            checked={includeMetadata}
            onChange={(e) => setIncludeMetadata(e.target.checked)}
            style={{ 
              marginRight: isMobile ? '12px' : '8px',
              transform: isMobile ? 'scale(1.2)' : 'scale(1)'
            }}
          />
          <span style={{ fontSize: isMobile ? '16px' : '14px', color: 'var(--text-normal)' }}>
            包含元数据（来源、日期、复制次数）
          </span>
        </label>
        
        <div style={{ 
          display: 'flex', 
          gap: isMobile ? '12px' : '8px',
          marginBottom: isMobile ? '16px' : '12px'
        }}>
          <button
            onClick={onClose}
            style={{
              ...buttonStyle,
              flex: 1,
              backgroundColor: 'var(--background-secondary)',
              color: 'var(--text-normal)'
            }}
          >
            取消
          </button>
          <button
            onClick={handleExport}
            style={{
              ...buttonStyle,
              flex: 1,
              backgroundColor: 'var(--color-accent)',
              color: 'white'
            }}
          >
            导出 ({blocks.length})
          </button>
        </div>
        
        <p style={{ 
          margin: 0,
          fontSize: isMobile ? '14px' : '12px',
          color: 'var(--text-muted)',
          textAlign: 'center'
        }}>
          将导出 {blocks.length} 个高亮块
        </p>
      </div>
    </div>
  )
}
