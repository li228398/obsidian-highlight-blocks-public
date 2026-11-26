/**
 * 写作台·引用差异面板（UI）
 * 牧场→写作台链接的核心亮点：把「牧场计划引用」与「正文实际引用」并置对比，
 * 帮作者一眼看清哪些块「决定引用却还没写进正文(待嵌入)」、哪些已落地、哪些计划外。
 *
 * 模块化接入范式（后续新功能照此）：
 *   - 本文件只渲染，不碰计算/剪贴板 → 逻辑在 useRefDiff.ts
 *   - 纯数据对比在 core/refDiff.ts（零 Obsidian/React 依赖，可单测）
 *   - 主视图(WritingDeskView)只负责 import + <RefDiffCard .../> 传 props（面板拆分回归三件套）
 */
import React from 'react'
import { displayBlockName } from '../../utils/helpers'
import { useRefDiff, RefDiffBlock } from './useRefDiff'

interface RefDiffCardProps {
  reqRefs: { block: RefDiffBlock; directions?: string[]; docPath?: string }[]
  actualIds: Set<string>
  onNavigate: (fp: string, line: number, id: string) => void
  copyEmbed: (b: RefDiffBlock) => void
  insertBlockToActiveEditor?: (b: RefDiffBlock) => void
}

function snippet(text?: string, max = 60): string {
  const s = (text || '').replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max) + '…' : s
}

export function RefDiffCard({ reqRefs, actualIds, onNavigate, copyEmbed, insertBlockToActiveEditor }: RefDiffCardProps) {
  const { diff, byId, copyPending, total } = useRefDiff({ reqRefs, actualIds })

  return (
    <div className="wd-refdiff">
      <div className="wd-head">
        <span className="wd-head-title">🔗 引用差异 <span className="wd-count">{total}</span></span>
        <span className="wd-head-hint">复筛计划 vs 正文实际</span>
      </div>
      {total === 0 ? (
        <div className="wd-empty">复筛里还没有把任何高亮块绑到本文档</div>
      ) : (
        <>
          <div className="wd-refdiff-summary">
            <span className="wd-badge wd-badge--warn">待嵌入 {diff.pending.length}</span>
            <span className="wd-badge wd-badge--ok">已落地 {diff.landed.length}</span>
            {diff.extra.length > 0 && (
              <span className="wd-badge wd-badge--extra">计划外 {diff.extra.length}</span>
            )}
            {diff.pending.length > 0 && (
              <button
                className="wd-mini-btn wd-copy-pending"
                onClick={copyPending}
                title="复制全部待嵌入引用，粘贴到文档即可落地"
              >
                📋 复制待嵌入
              </button>
            )}
          </div>

          {diff.pending.length > 0 && (
            <div className="wd-ref-list">
              <div className="wd-refdiff-label">待嵌入（复筛已绑文章，正文还没写）</div>
              {diff.pending.map((id) => {
                const b = byId.get(id)
                if (!b)
                  return (
                    <div key={id} className="wd-ref-item">
                      <div className="wd-ref-title">{id}</div>
                    </div>
                  )
                return (
                  <div
                    key={id}
                    className="wd-ref-item"
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigate(b.filePath, b.lineNumber, id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(b.filePath, b.lineNumber, id) } }}
                    title="跳转"
                  >
                    <div className="wd-ref-top">
                      <div className="wd-ref-title">{displayBlockName(b)}</div>
                      <span style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="wd-mini-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            copyEmbed(b)
                          }}
                          title="复制嵌入引用，粘贴到文档即可引用"
                        >
                          📋
                        </button>
                        {insertBlockToActiveEditor && (
                          <button
                            className="wd-mini-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              insertBlockToActiveEditor(b)
                            }}
                            title="插入到当前文档光标处（边写边链）"
                          >
                            ➕
                          </button>
                        )}
                      </span>
                    </div>
                    <div className="wd-ref-content">{snippet(b.content)}</div>
                  </div>
                )
              })}
            </div>
          )}

          {diff.landed.length > 0 && (
            <div className="wd-ref-list">
              <div className="wd-refdiff-label">已落地（计划且已写入正文）</div>
              {diff.landed.map((id) => {
                const b = byId.get(id)
                if (!b) return null
                return (
                  <div
                    key={id}
                    className="wd-ref-item wd-ref-item--ok"
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigate(b.filePath, b.lineNumber, id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(b.filePath, b.lineNumber, id) } }}
                    title="跳转"
                  >
                    <div className="wd-ref-title">{displayBlockName(b)}</div>
                  </div>
                )
              })}
            </div>
          )}

          {diff.extra.length > 0 && (
            <div className="wd-ref-list">
              <div className="wd-refdiff-label">计划外引用（正文有，复筛未计划）</div>
              {diff.extra.map((id) => (
                <div key={id} className="wd-ref-item wd-ref-item--extra">
                  <div className="wd-ref-title">{id}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
