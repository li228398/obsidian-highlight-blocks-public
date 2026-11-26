import React from 'react'
import { SearchBar } from '../../../components/SearchBar'
import { FilterPanel } from '../../../components/FilterPanel'
import { LinkIcon } from '../../../components/Icons'
import { RefBlockCard } from '../../../components/RefBlockCard'
import { DuplicateGroupsView } from './DuplicateGroupsView'

interface RefBlockListPanelProps {
  app: any
  isMobile?: boolean
  searchText: string
  searchHistory: string[]
  onSearchChange: (t: string) => void
  onSearch: () => void
  onClearHistory: () => void
  showFilterPanel: boolean
  onToggleFilter: () => void
  isFilterActive: boolean
  options: any
  onUpdateOption: (key: any, value: any) => void
  onCloseFilter: () => void
  availableThemes: string[]
  availableTags: string[]
  selectedNav: string
  duplicateGroups: any[]
  /** 工坊联动：被工坊产物用过的块 id，卡片上标出「🛠 工坊」 */
  workshopUsedIds?: Set<string>
  onNavigate: (filePath: string, lineNumber: number, blockId?: string, refToBlockId?: string) => void
  getFilteredBlocks: any[]
  groupedBlocks: Record<string, any[]>
  selectedBlock: any
  blockReferences: Record<string, any[]>
  blockHeat: Record<string, number>
  onSelectBlock: (b: any) => void
  onPushDetail: () => void
}

export function RefBlockListPanel({
  app, isMobile, searchText, searchHistory, onSearchChange, onSearch, onClearHistory,
  showFilterPanel, onToggleFilter, isFilterActive, options, onUpdateOption, onCloseFilter,
  availableThemes, availableTags, selectedNav, duplicateGroups, onNavigate,
  getFilteredBlocks, groupedBlocks, selectedBlock, blockReferences, blockHeat,
  onSelectBlock, onPushDetail, workshopUsedIds
}: RefBlockListPanelProps) {
  const wsUsedIds = workshopUsedIds ?? new Set<string>()
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      backgroundColor: 'var(--background-primary)',
      minWidth: isMobile ? '100%' : '320px',
      maxWidth: isMobile ? '100%' : '500px',
      flex: isMobile ? undefined : 1
    }}>
      {/* 搜索栏 */}
      {!isMobile && (
      <div style={{
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        borderBottom: '1px solid var(--background-modifier-border)',
        backgroundColor: 'var(--background-secondary)'
      }}>
        <SearchBar
          searchText={searchText}
          searchHistory={searchHistory}
          onSearchChange={onSearchChange}
          onSearch={onSearch}
          onClearHistory={onClearHistory}
          onToggleFilter={onToggleFilter}
          isFilterActive={isFilterActive}
          placeholder="搜索高亮块内容..."
          showFilter={true}
        />
      </div>
      )}
      {/* 筛选面板 */}
      {showFilterPanel && (
        <FilterPanel
          options={options}
          onUpdateOption={onUpdateOption}
          onClose={onCloseFilter}
          availableThemes={availableThemes}
          availableTags={availableTags}
        />
      )}

      {/* 列表内容 */}
      <div style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: isMobile ? '0' : '0 16px',
        backgroundColor: 'var(--background-primary)'
      }}>
        {selectedNav === 'duplicates' ? (<DuplicateGroupsView app={app} groups={duplicateGroups} onNavigate={onNavigate} isMobile={isMobile} />) : (getFilteredBlocks.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', paddingBottom: isMobile ? '80px' : '0' }}>
            {Object.entries(groupedBlocks).map(([groupKey, blocksInGroup], groupIndex) => (
              <div key={groupKey} style={{
                marginTop: groupIndex === 0 ? 0 : '24px'
              }}>
                {/* 分组标题 */}
                <div style={{
                  fontSize: '16px',
                  fontWeight: 500,
                  color: 'var(--text-normal)',
                  marginBottom: '16px',
                  textAlign: 'left'
                }}>
                  {groupKey}
                </div>

                {/* 该分组下的条目 */}
                {blocksInGroup.map((block, index) => {
                  const isLastInGroup = index === blocksInGroup.length - 1
                  const isLastOverall = groupIndex === Object.keys(groupedBlocks).length - 1 && isLastInGroup

                  // HZ-20：卡片本体已抽到 components/RefBlockCard.tsx，这里只负责把数据与回调递进去
                  return (
                    <RefBlockCard
                      key={block.id}
                      block={block}
                      selected={selectedBlock?.id === block.id}
                      isMobile={isMobile}
                      searchText={searchText}
                      referenceCount={blockReferences[block.id]?.length || 0}
                      heat={blockHeat[block.id] || 0}
                      workshopUsed={wsUsedIds.has(block.id)}
                      isLast={isLastOverall}
                      onSelect={onSelectBlock}
                      onOpenDetail={onPushDetail}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            padding: '20px'
          }}>
            <div style={{
              width: '80px',
              height: '80px',
              borderRadius: '24px',
              backgroundColor: 'var(--background-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '20px'
            }}>
              <LinkIcon size={32} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div style={{
              fontSize: '15px',
              color: 'var(--text-muted)',
              textAlign: 'center',
              marginBottom: '8px'
            }}>
              {searchText ? '未找到匹配结果' : '暂无高亮块'}
            </div>
            <div style={{
              fontSize: '12px',
              color: 'var(--text-faint)',
              textAlign: 'center'
            }}>
              {searchText ? '尝试其他关键词搜索' : '在笔记中使用 [[hl-xxx]] 引用高亮块'}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
