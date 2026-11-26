import React, { useState, useRef, useEffect } from 'react'

interface SearchBarProps {
  searchText: string
  searchHistory: string[]
  onSearchChange: (text: string) => void
  onSearch: (text: string) => void
  onClearHistory: () => void
  onToggleFilter: () => void
  isFilterActive?: boolean
  placeholder?: string
  showFilter?: boolean
}

export function SearchBar({
  searchText,
  searchHistory,
  onSearchChange,
  onSearch,
  onClearHistory,
  onToggleFilter,
  isFilterActive = false,
  placeholder = '搜索高亮块...',
  showFilter = true
}: SearchBarProps) {
  const [showHistory, setShowHistory] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const historyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (historyRef.current && !historyRef.current.contains(e.target as Node)) {
        setShowHistory(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      onSearch(searchText)
      setShowHistory(false)
    }
  }

  const handleHistoryClick = (term: string) => {
    onSearchChange(term)
    onSearch(term)
    setShowHistory(false)
  }

  const handleClear = () => {
    onSearchChange('')
    onSearch('')
  }

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <input
            ref={inputRef}
            type="text"
            placeholder={placeholder}
            value={searchText}
            onChange={(e) => onSearchChange(e.target.value)}
            onFocus={() => setShowHistory(true)}
            onKeyDown={handleKeyDown}
            style={{
              width: '100%',
              padding: '10px 14px 10px 36px',
              borderRadius: '8px',
              border: '1px solid var(--background-modifier-border)',
              backgroundColor: 'var(--background-secondary)',
              color: 'var(--text-normal)',
              fontSize: '14px',
              outline: 'none',
              transition: 'border-color 0.2s ease',
              boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.05)',
              boxSizing: 'border-box'
            }}
          />
          <span style={{
            position: 'absolute',
            left: '10px',
            top: '50%',
            transform: 'translateY(-50%)',
            fontSize: '14px',
            color: 'var(--text-muted)'
          }}>🔍</span>
          {searchText && (
            <button
              onClick={handleClear}
              style={{
                position: 'absolute',
                right: showFilter ? '36px' : '8px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '4px',
                borderRadius: '4px',
                color: 'var(--text-muted)',
                fontSize: '14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              ✕
            </button>
          )}
        </div>
        {showFilter && (
          <button
            onClick={onToggleFilter}
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              border: '1px solid var(--background-modifier-border)',
              backgroundColor: isFilterActive ? 'var(--accent-active)' : 'var(--background-secondary)',
              color: isFilterActive ? 'var(--text-on-accent)' : 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: '14px',
              transition: 'all 0.2s ease'
            }}
            title="筛选条件"
          >
            ⚙️
          </button>
        )}
      </div>

      {showHistory && searchHistory.length > 0 && (
        <div
          ref={historyRef}
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: showFilter ? '-44px' : 0,
            marginTop: '4px',
            backgroundColor: 'var(--background-secondary)',
            border: '1px solid var(--background-modifier-border)',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
            zIndex: 100,
            maxHeight: '200px',
            overflowY: 'auto'
          }}
        >
          <div style={{
            padding: '8px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid var(--background-modifier-border)'
          }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>搜索历史</span>
            <button
              onClick={onClearHistory}
              style={{
                fontSize: '11px',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                background: 'none',
                border: 'none',
                padding: '2px 4px'
              }}
            >
              清除
            </button>
          </div>
          {searchHistory.map((term, index) => (
            <div
              key={index}
              onClick={() => handleHistoryClick(term)}
              style={{
                padding: '10px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--background-modifier-hover)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
              }}
            >
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>📝</span>
              <span style={{ fontSize: '13px', color: 'var(--text-normal)', flex: 1 }}>{term}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}