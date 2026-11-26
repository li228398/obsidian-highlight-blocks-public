import { App, TAbstractFile, TFile } from 'obsidian'
import { AddBlockModal } from './components/AddBlockModal'
import { getCacheManager } from './core/storage'
import { emitHighlightChange } from './services/changeBus'
import { HighlightBlock, DeletedBlockRecord } from './types'
import type HighlightBlocksPlugin from './main'
import { markSelectionStart, completeMultiSelect, installMultiSelectAutoReset } from './multiSelect'
import { swallow } from './utils/swallow'
import { clearMarkdownRenderCache } from './components/MarkdownContent'

/**
 * 从 main.tsx 抽取的 vault / workspace 事件注册。
 * 原 `HighlightBlocksPlugin.registerVaultEvents()` 仅注册事件监听，回调里调用插件内部方法，
 * 以 `plugin` 透传即可，无需访问私有字段。
 */
export function registerVaultEventHandlers(plugin: HighlightBlocksPlugin) {
  const p = plugin as any
  const app: App = plugin.app

  // 笔记被改动后，两层 Markdown 渲染缓存必须失效：否则正文已更新、
  // 但编辑弹窗的预览/侧栏卡片还拿着旧 DOM（用户报的「删了内容预览不变」）。
  const invalidateMarkdownCache = () => {
    try { clearMarkdownRenderCache() } catch (_) { swallow('registerVaultEvents:clearMarkdownCache', _) }
  }

  // 跨段落「标记起点 → 完成选择」：切换文件/视图时自动清除标记，避免脏锚点
  installMultiSelectAutoReset(plugin)

  // 视图重新激活时，补刷「因不可见而被跳过更新」的视图。
  // 必须显式补刷：Obsidian 切 tab **不会**重建 ItemView（onOpen 只调一次），
  // 因此「不可见就跳过刷新、等重新挂载时读最新数据」这个假设不成立 ——
  // 否则表现为「在别的视图改了数据 → 切回来还是旧的 → 只有重开视图才刷新」。
  p.registerEvent(
    app.workspace.on('active-leaf-change', () => {
      void p.flushPendingViewRefresh?.()
    })
  )

  p.registerEvent(
    app.vault.on('modify', (file: TAbstractFile) => {
      if (file instanceof TFile) {
        invalidateMarkdownCache()
        p.debounceRefresh(file)
      }
    })
  )
  // 冗余触发：metadataCache 在缓存落定后回调，比 vault.modify 更可靠地覆盖
  // 直接写源码的改动（缓存重算期间 vault.modify 可能早于内容索引完成）。
  p.registerEvent(
    app.metadataCache.on('changed', (file: TAbstractFile) => {
      if (file instanceof TFile) {
        invalidateMarkdownCache()
        p.debounceRefresh(file)
      }
    })
  )

  p.registerEvent(
    app.vault.on('delete', (file: TAbstractFile) => {
      if (file instanceof TFile) {
        const cm = getCacheManager()
        if (cm) {
          cm.removeBlocksByFile(file.path)
        }

        const deletedBlocks = p.blocks.filter((b: HighlightBlock) => b.filePath === file.path)
        deletedBlocks.forEach((block: HighlightBlock) => {
          const record: DeletedBlockRecord = {
            id: block.id,
            title: block.title || '',
            content: block.content || '',
            theme: block.theme || '',
            tags: block.tags || [],
            createdAt: block.createdAt,
            deletedAt: Date.now(),
            farewellMessage: p.generateFarewellMessage(block)
          }
          p.cacheManager?.addDeletedBlock(record)
        })

        p.blocks = p.blocks.filter((b: HighlightBlock) => b.filePath !== file.path)
        // 内存已更新，先广播让视图立刻反映；全量扫描仍按原节流在后台跑。
        try {
          emitHighlightChange({ kind: 'delete', blockIds: deletedBlocks.map((b: HighlightBlock) => b.id), filePath: file.path, source: 'vault.delete' })
        } catch (_) {
          /* 忽略 */
          swallow('registerVaultEvents:silent', _)
        }
      }
      p.debounceRefresh()
    })
  )

  p.registerEvent(
    app.vault.on('rename', async (file: TAbstractFile, oldPath: string) => {
      if (file instanceof TFile) {
        const cm = getCacheManager()
        if (cm) {
          await cm.updateBlockFilePath(oldPath, file.path)
        }
        p.blocks = p.blocks.map((b: HighlightBlock) =>
          b.filePath === oldPath ? { ...b, filePath: file.path, fileName: file.name } : b
        )
        p.debounceRefresh(file)
      }
    })
  )

  p.registerEvent(
    (app.workspace as any).on('highlight-blocks:focus-sidebar', (data: { blockId: string }) => {
      if (p.sidebarView) {
        p.sidebarView.focusBlock(data.blockId)
      }
    })
  )

  // OneDrive/同步批量 create：纯增量扫描新增文件，避免每次全量重扫整库（s3-9）
  const pendingCreatePaths = new Set<string>()
  let createFlushTimer: number | null = null
  const flushCreates = async () => {
    createFlushTimer = null
    const paths = Array.from(pendingCreatePaths)
    pendingCreatePaths.clear()
    for (const pth of paths) {
      const f = app.vault.getAbstractFileByPath(pth)
      if (f instanceof TFile) await p.refreshFile(f)
    }
  }
  p.registerEvent(
    app.vault.on('create', (file: TAbstractFile) => {
      if (file instanceof TFile) {
        pendingCreatePaths.add(file.path)
        // 2026-11-11（HB-04/06）：800ms 批量窗口叠上 500ms 文件防抖会顶到 1.3s，
        // 超出「1s 内出现」的验收线。200ms 仍能合并 OneDrive/同步盘的成批 create。
        if (createFlushTimer == null) createFlushTimer = window.setTimeout(() => { void flushCreates() }, 200)
      }
    })
  )

  p.registerEvent(
    app.workspace.on('active-leaf-change', () => {
      p.setSafeTimeout(() => {
        p.hideMetadataEverywhere()
      }, 100)
      p.scheduleLeafRefresh()
    })
  )

  p.registerEvent(
    app.metadataCache.on('changed', () => {
      p.scheduleRefreshReferenceCounts()
    })
  )

  p.registerEvent(
    app.metadataCache.on('resolved', () => {
      p.scheduleRefreshReferenceCounts()
    })
  )

  // 编辑器右键菜单：创建高亮块（块本就在文档内，右键即可快速插入）
  p.registerEvent(
    (app.workspace as any).on('editor-menu', (menu: any, editor: any) => {
      menu.addItem((item: any) => item
        .setTitle(editor.getSelection() ? '创建高亮块（选区）' : '从当前段落创建高亮块')
        .setIcon('highlighter')
        .onClick(() => { new AddBlockModal(plugin, editor).open() }))
      menu.addItem((item: any) => item
        .setTitle('标记多段选择起点')
        .setIcon('map-pin')
        .onClick(() => { markSelectionStart(plugin) }))
      menu.addItem((item: any) => item
        .setTitle('完成多段选择并创建')
        .setIcon('check-check')
        .onClick(() => { completeMultiSelect(plugin) }))
    })
  )
}
