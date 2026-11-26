import React from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeSidebarView } from '../../src/components/ThemeSidebarView'
import { HealthReportView } from '../../src/components/HealthReportView'
import { makeApp, makePlugin, makeSampleBlocks } from '../test/fixtures'

// 全局错误浮层：任何运行时错误（含 React 渲染期）都会直接显示在页面顶部
function showError(label: string, detail?: string) {
  const box = document.getElementById('error-overlay')
  if (!box) return
  const item = document.createElement('div')
  item.className = 'err-item'
  item.innerHTML = `<strong>${label}</strong>${detail ? `<pre>${String(detail)}</pre>` : ''}`
  box.appendChild(item)
  box.style.display = 'block'
}
window.addEventListener('error', (e: any) => showError('window error', e.error?.stack || e.message))
window.addEventListener('unhandledrejection', (e: any) => showError('unhandledrejection', e.reason?.stack || String(e.reason)))

function Harness() {
  const app = React.useMemo(() => makeApp(), [])
  const plugin = React.useMemo(() => makePlugin(app), [app])
  const blocks = React.useMemo(() => makeSampleBlocks(), [])

  return (
    <div style={{ display: 'flex', height: '100vh', boxSizing: 'border-box' }}>
      <section style={{ flex: 1, borderRight: '1px solid var(--background-modifier-border)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '6px 10px', background: 'var(--background-secondary)', fontSize: 12, color: 'var(--text-muted)' }}>
          侧边栏视图（模拟）
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          <ThemeSidebarView
            app={app}
            blocks={blocks}
            currentFilePath={blocks[0].filePath}
            onNavigate={() => {}}
            tagColors={{}}
          />
        </div>
      </section>
      <section style={{ flex: 1, overflow: 'auto' }}>
        <div style={{ padding: '6px 10px', background: 'var(--background-secondary)', fontSize: 12, color: 'var(--text-muted)' }}>
          小镇居民视图（模拟）
        </div>
        <HealthReportView app={app} plugin={plugin} blocks={blocks} />
      </section>
    </div>
  )
}

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<Harness />)
}
