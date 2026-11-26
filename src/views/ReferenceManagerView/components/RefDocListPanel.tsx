import React from 'react'
import { SearchBar } from '../../../components/SearchBar'

interface RefDocListPanelProps {
  isMobile?: boolean
  searchText: string
  searchHistory: string[]
  onSearchChange: (t: string) => void
  onSearch: () => void
  onClearHistory: () => void
  showFilterPanel: boolean
  onToggleFilter: () => void
  isFilterActive: boolean
  onlyDangling: boolean
  docList: { filePath: string; fileName: string; refBlockCount: number; danglingCount: number }[]
  fixingRefs: boolean
  onFixReferences: () => void
  selectedDoc: string | null
  onSelectDoc: (path: string) => void
  onPushDetail: () => void
}

export function RefDocListPanel({
  isMobile, searchText, searchHistory, onSearchChange, onSearch, onClearHistory,
  showFilterPanel, onToggleFilter, isFilterActive, onlyDangling, docList,
  fixingRefs, onFixReferences, selectedDoc, onSelectDoc, onPushDetail
}: RefDocListPanelProps) {
  const densityColor = (count: number): string => {
    if (count <= 0) return '#6b7280'
    if (count <= 2) return '#7fae6b'
    if (count <= 5) return '#c79a3a'
    if (count <= 9) return '#d99a5e'
    return '#d98c8c'
  }
  const densityLabel = (count: number): string => {
    if (count <= 0) return '无'
    if (count <= 2) return '少量'
    if (count <= 5) return '中等'
    if (count <= 9) return '较多'
    return '高频'
  }
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100%',
      backgroundColor: 'var(--background-primary)',
      minWidth: isMobile ? '100%' : '320px', maxWidth: isMobile ? '100%' : '500px',
      flex: isMobile ? undefined : 1
    }}>
      {!isMobile && (
        <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px', borderBottom: '1px solid var(--background-modifier-border)', backgroundColor: 'var(--background-secondary)' }}>
          <SearchBar
            searchText={searchText}
            searchHistory={searchHistory}
            onSearchChange={onSearchChange}
            onSearch={onSearch}
            onClearHistory={onClearHistory}
            onToggleFilter={onToggleFilter}
            isFilterActive={isFilterActive}
            placeholder="搜索文档..."
            showFilter={false}
          />
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isMobile ? '8px' : '8px 16px', backgroundColor: 'var(--background-primary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 4px 8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>
            {onlyDangling ? '含失效引用的文档' : '引用了高亮块的文档'} · {docList.length}
          </span>
          <button
            onClick={onFixReferences}
            disabled={fixingRefs}
            style={{
              fontSize: '12px', fontWeight: 600, cursor: fixingRefs ? 'default' : 'pointer',
              padding: '4px 10px', borderRadius: '8px', border: '1px solid var(--background-modifier-border)',
              backgroundColor: 'var(--interactive-accent)',
              color: 'var(--text-on-accent)',
              opacity: fixingRefs ? 0.6 : 1
            }}
            title="将重命名/移动后失效的 [[旧路径#^hl-x]] 链接重写回块当前所在文件"
          >
            {fixingRefs ? '修复中…' : '🔧 修复失效引用'}
          </button>
        </div>
        {docList.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '30px 0', fontSize: '13px' }}>
            {onlyDangling ? '无含失效引用的文档' : '暂无引用其它高亮块的文档'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? '0' : '6px' }}>
            {docList.map((d, index) => (
              <div key={d.filePath}>
                <button
                  onClick={() => { onSelectDoc(d.filePath); if (isMobile) onPushDetail() }}
                  className={selectedDoc === d.filePath ? 'hb-file-item hb-file-item-active' : 'hb-file-item'}
                  style={{
                    textAlign: 'left', padding: '10px 12px', borderRadius: '8px',
                    border: 'none', background: isMobile ? 'transparent' : 'var(--background-secondary)',
                    cursor: 'pointer', width: '100%', boxSizing: 'border-box',
                    display: 'flex', alignItems: 'stretch', gap: '8px',
                    ...(!isMobile && { boxShadow: '0 1px 3px rgba(0,0,0,0.05)' })
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--background-modifier-hover)' }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = isMobile ? 'transparent' : 'var(--background-secondary)' }}
                >
                  <span
                    title={`引用密度：${d.refBlockCount} 块（${densityLabel(d.refBlockCount)}）`}
                    style={{ flexShrink: 0, width: '4px', borderRadius: '4px', alignSelf: 'stretch', background: densityColor(d.refBlockCount) }}
                  />
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', flex: 1, minWidth: 0 }}>
                    <span style={{
                      fontSize: '14px', fontWeight: 600, color: 'var(--text-normal)',
                      display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'normal', lineHeight: 1.5, flex: 1, minWidth: 0
                    }}>📄 {d.fileName}</span>
                    <div style={{ display: 'flex', gap: '4px', flexShrink: 0, alignSelf: 'flex-start' }}>
                      <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'var(--background-secondary)', color: 'var(--text-muted)' }}>
                        引用 {d.refBlockCount}
                      </span>
                      {d.danglingCount > 0 && (
                        <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(217,140,140,0.15)', color: '#d98c8c', fontWeight: 600 }} title="指向已删除高亮块的失效引用数">
                          ⚠ {d.danglingCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
                {isMobile && index < docList.length - 1 && (
                  <div style={{ height: '1px', background: 'var(--background-modifier-border)', margin: '4px auto', width: '85%' }} />
                )}
              </div>
            ))}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', padding: '8px 4px 4px', fontSize: '10px', color: 'var(--text-faint)' }}>
              {[
                { c: '#7fae6b', t: '1-2 少量' },
                { c: '#c79a3a', t: '3-5 中等' },
                { c: '#d99a5e', t: '6-9 较多' },
                { c: '#d98c8c', t: '10+ 高频' }
              ].map((l, i) => (
                <React.Fragment key={i}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: l.c, display: 'inline-block', flexShrink: 0 }} />
                  <span>{l.t}</span>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
