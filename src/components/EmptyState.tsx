import React from 'react'

interface EmptyStateProps {
  icon?: string
  title: string
  description: string
  action?: {
    label: string
    onClick: () => void
  }
  example?: string
  variant?: 'default' | 'search' | 'error'
}

export function EmptyState({
  icon = '📭',
  title,
  description,
  action,
  example,
  variant = 'default'
}: EmptyStateProps) {
  const colors = {
    default: {
      iconColor: 'var(--text-muted)',
      titleColor: 'var(--text-normal)',
      descColor: 'var(--text-muted)',
      bgColor: 'var(--background-secondary)',
      borderColor: 'var(--background-modifier-border)'
    },
    search: {
      iconColor: 'var(--text-muted)',
      titleColor: 'var(--text-normal)',
      descColor: 'var(--text-muted)',
      bgColor: 'var(--background-secondary)',
      borderColor: 'var(--background-modifier-border)'
    },
    error: {
      iconColor: 'var(--color-red)',
      titleColor: 'var(--color-red)',
      descColor: 'var(--text-muted)',
      bgColor: 'rgba(var(--color-red-rgb), 0.05)',
      borderColor: 'rgba(var(--color-red-rgb), 0.2)'
    }
  }

  const color = colors[variant]

  return (
    <div
      style={{
        padding: '40px',
        textAlign: 'center',
        backgroundColor: color.bgColor,
        borderRadius: '12px',
        border: `1px solid ${color.borderColor}`,
        maxWidth: '400px',
        margin: '0 auto'
      }}
    >
      <div
        style={{
          fontSize: '64px',
          marginBottom: '16px',
          color: color.iconColor
        }}
      >
        {icon}
      </div>
      <h3
        style={{
          fontSize: '18px',
          fontWeight: 600,
          margin: '0 0 8px 0',
          color: color.titleColor
        }}
      >
        {title}
      </h3>
      <p
        style={{
          fontSize: '14px',
          color: color.descColor,
          margin: 0,
          lineHeight: '1.6'
        }}
      >
        {description}
      </p>
      
      {example && (
        <div
          style={{
            marginTop: '20px',
            padding: '12px 16px',
            backgroundColor: 'var(--background-primary)',
            borderRadius: '8px',
            fontSize: '12px',
            fontFamily: 'monospace',
            border: '1px solid var(--background-modifier-border)',
            textAlign: 'left'
          }}
        >
          {example}
        </div>
      )}
      
      {action && (
        <button
          onClick={action.onClick}
          style={{
            marginTop: '20px',
            padding: '10px 20px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: 'var(--color-accent)',
            color: 'var(--text-on-accent)',
            fontSize: '14px',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            minWidth: '140px'
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  )
}

export function SearchEmptyState({ query, onClear }: { query?: string; onClear?: () => void }) {
  return (
    <EmptyState
      icon="🔍"
      title={query ? '未找到匹配结果' : '暂无搜索结果'}
      description={
        query
          ? `没有找到包含 "${query}" 的高亮块，试试其他关键词`
          : '搜索框为空，输入关键词开始搜索'
      }
      variant="search"
      action={onClear ? { label: '清空搜索', onClick: onClear } : undefined}
    />
  )
}

export function NoDataEmptyState({ onCreate }: { onCreate?: () => void }) {
  return (
    <EmptyState
      icon="📝"
      title="暂无高亮块"
      description="还没有任何高亮块，添加一些高亮内容开始使用吧"
      example={`> [!highlight-想法]
> 这是一条高亮内容 #{tag}`}
      variant="default"
      action={onCreate ? { label: '创建第一块', onClick: onCreate } : undefined}
    />
  )
}