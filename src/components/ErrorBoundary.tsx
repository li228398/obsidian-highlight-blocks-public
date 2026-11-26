import React, { ErrorInfo, ReactNode, Component } from 'react'
import { copyText } from '../utils/clipboard'

interface Props {
  /** 可选：部分调用方用 createElement(Boundary, { fallback }, child) 的三参形式传 children */
  children?: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error?: Error
  errorInfo?: ErrorInfo
  copied?: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[Highlight Blocks] Error Boundary caught error:', error, errorInfo)
    this.setState({ hasError: true, error, errorInfo })
  }

  // 一键复制：错误信息 + 堆栈 + 组件栈，方便用户直接贴给开发者
  private handleCopy = (): void => {
    const e = this.state.error
    const text = [e?.message || '', e?.stack || '', this.state.errorInfo?.componentStack || '']
      .filter(Boolean)
      .join('\n')
    // copyText 永不 reject：原 try/catch 抓不到 writeText 的异步 reject
    void copyText(text, { label: '错误边界·复制错误详情' }).then((ok) => {
      this.setState({ copied: ok })
      setTimeout(() => this.setState({ copied: false }), 1500)
    })
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        const err = this.state.error
        return (
          <div style={{ padding: '20px', color: 'var(--text-normal)' }}>
            <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '8px' }}>
              {typeof this.props.fallback === 'string' ? this.props.fallback : '组件加载出错'}
            </div>
            {err && (
              <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '12px', color: 'var(--text-muted)', background: 'var(--background-secondary)', padding: '10px', borderRadius: '6px', maxHeight: '320px', overflow: 'auto', margin: '0 0 12px' }}>
                {String(err.message || err)}
                {err.stack ? '\n\n' + err.stack : ''}
              </pre>
            )}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                onClick={this.handleCopy}
                style={{
                  padding: '8px 16px', borderRadius: '6px',
                  border: '1px solid var(--background-modifier-border)',
                  backgroundColor: 'var(--background-primary)',
                  color: 'var(--text-normal)', fontSize: '13px', cursor: 'pointer'
                }}
              >
                {this.state.copied ? '✅ 已复制' : '📋 复制错误'}
              </button>
              <button
                onClick={() => this.setState({ hasError: false })}
                style={{
                  padding: '8px 16px', borderRadius: '6px',
                  border: '1px solid var(--background-modifier-border)',
                  backgroundColor: 'var(--background-primary)',
                  color: 'var(--text-normal)', fontSize: '13px', cursor: 'pointer'
                }}
              >
                🔄 重新加载
              </button>
            </div>
          </div>
        )
      }
      
      return (
        <div style={{
          padding: '40px',
          textAlign: 'center',
          backgroundColor: 'var(--background-secondary)',
          borderRadius: '8px',
          border: '1px solid var(--background-modifier-border)'
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
          <h3 style={{ 
            fontSize: '16px', 
            fontWeight: 600, 
            margin: '0 0 8px 0',
            color: 'var(--text-normal)'
          }}>
            组件加载出错
          </h3>
          <p style={{ 
            fontSize: '13px', 
            color: 'var(--text-muted)',
            margin: 0
          }}>
            {this.state.error?.message || '发生未知错误'}
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              onClick={this.handleCopy}
              style={{
                marginTop: '16px',
                padding: '8px 16px',
                borderRadius: '6px',
                border: '1px solid var(--background-modifier-border)',
                backgroundColor: 'var(--background-primary)',
                color: 'var(--text-normal)',
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              {this.state.copied ? '✅ 已复制' : '📋 复制错误'}
            </button>
            <button
              onClick={() => this.setState({ hasError: false })}
              style={{
                marginTop: '16px',
                padding: '8px 16px',
                borderRadius: '6px',
                border: '1px solid var(--background-modifier-border)',
                backgroundColor: 'var(--background-primary)',
                color: 'var(--text-normal)',
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              🔄 重新加载
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

export function withErrorBoundary<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  fallback?: ReactNode
): React.ComponentType<P> {
  return (props: P) => (
    <ErrorBoundary fallback={fallback}>
      <WrappedComponent {...props} />
    </ErrorBoundary>
  )
}