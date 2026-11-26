// Markdown 渲染管线处理器注册：从 main.tsx 抽取（registerMarkdownProcessors）。
// 核心渲染管线：注册 markdown post processor，注入复制/更多按钮、创建时间+字数小条、引用角标、
// 点击委派到侧栏聚焦；并调用本文件 showCalloutMenu（已从 main.tsx 抽入本文件）。外层 this->plugin；被调用的私有方法
// （updateRefBadge / resolveCalloutBlockId / resolveAnchorIdByReadingFile /
// ensureCalloutMeta / openSidebar / resolveBlockFromCalloutDom / createFallbackBlockFromCallout /
// toggleFavorite / showEditModal / sidebarView / blocks 等）经 plugin:any 转发，保留在 main.tsx。
// 此模块为纯逻辑（无 JSX），故用 .ts 扩展名。
import { Menu, Notice } from 'obsidian'
import { recordDiagnostic, pushDiagnosticContext } from '../services/diagnosticService'
import { HighlightBlock } from '../types'
import { showRelatedBlocksModal } from './showRelatedBlocksModal'
import { addBlockToField } from './field-manor/io'
import { guardAsync } from '../utils/asyncGuard'
import { countCalloutWords } from '../utils/calloutWordCount'

/** 内联字段 token：`[title:: 测试]` / `[note:: …]` 等（只删这些，不删 ^hl- 锚点） */
const META_FIELD_TOKEN = /\[(?:id|title|theme|note|created|modified|copied|favorite|references|tags|lastCopied)::[^\]]*\]/gi

/**
 * 从 DOM 文本节点里删掉内联字段 token。
 * 为什么按 token 删而不是隐藏整段：Obsidian 会把 callout 内相邻行合并进同一段落，
 * 一旦该段落含 `[title:: …]`，整段隐藏就连正文一起吞掉（表现为"写入后什么都看不见"）。
 * 跳过代码块 / 嵌入块，避免误伤正文里真的写了这种形状的代码。
 */
function stripInlineFieldTokens(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  for (const node of nodes) {
    const raw = node.nodeValue || ''
    if (!raw.includes('::')) continue
    if (node.parentElement?.closest('code, pre, .internal-embed')) continue
    const next = raw.replace(META_FIELD_TOKEN, '')
    if (next !== raw) node.nodeValue = next
  }
}

export function registerMarkdownProcessors(plugin: any) {
    const showMenu = (callout: HTMLElement, bid: string, ev: MouseEvent) => showCalloutMenu(plugin, callout, bid, ev)

    // 一次性注册：引用计数刷新后，增量更新文档内已渲染的「被引用」角标（无需整文档重渲染）。
    if (!(plugin as any)._refBadgeUpdaterRegistered) {
      ;(plugin as any)._refBadgeUpdaterRegistered = true
      plugin.registerEvent(plugin.app.workspace.on('highlight-blocks:refcounts-updated', () => {
        try {
          document.querySelectorAll('.hl-callout-meta[data-block-id]').forEach((node) => {
            try {
              const meta = node as HTMLElement
              const bid = meta.dataset.blockId
              if (bid) plugin.updateRefBadge(meta, bid)
            } catch (err) {
              recordDiagnostic('error', '[MarkdownProcessors] 更新引用角标失败（已隔离）: ' + String(err))
            }
          })
        } catch (err) {
          recordDiagnostic('error', '[MarkdownProcessors] 引用角标刷新失败（已隔离）: ' + String(err))
        }
      }))
    }
    
    plugin.registerMarkdownPostProcessor((element: any, context: any) => {
      // 渲染管线隔离：post processor 内的异常会打断 Obsidian 的文档渲染。
      // 整段包 try/catch，保证单个坏 callout 不会让整篇笔记渲染失败（这条路径不在 React 树内，
      // ErrorBoundary 兜不住，只能在这里手工隔离）。
      try {
      /**
       * 判断某个元素是不是「纯元数据行」，从而可以整行隐藏。
       *
       * ⚠️ 旧实现用 `text.includes('[title::')` 之类**包含**判断，且对 `.callout-content`
       * 下所有后代元素逐个判断 —— 只要某个包裹元素（或 Obsidian 合并成的段落）里带了
       * 一个 `[title:: 测试]` / `^hl-xxx`，整个段落甚至整块正文都会被 `display:none`，
       * 表现为「文档内高亮块写入后什么都看不见」。
       * 现在只隐藏「整行就是一个元数据标记」的元素，正文里出现这些字样绝不连坐。
       */
      const isMetaOnlyLine = (text: string): boolean => {
        const t = text.trim()
        if (!t) return false
        // 整行 = 块锚点（允许尾随标点） 或 整行 = 单个 [key:: value]
        return /^(\^hl-[a-z0-9\-]+\W*|\[[a-zA-Z]+::[^\]]*\]\W*)$/.test(t)
      }

      const highlightCallouts = element.querySelectorAll('.callout[data-callout^="highlight-"]')
      highlightCallouts.forEach((callout: any) => {
        let blockId = ''
        // calloutLine 提升到 forEach 作用域，供下方异步读源文件兜底复用（Reading 模式下 editor 不可用时）
        let calloutLine: number | null = null

        const content = callout.querySelector('.callout-content')
        if (content) {
          const idRegex = /\[id::\s*(hl-[^\]]+)\]/
          const hlRegex = /(?:^|\s)\^?(hl-[a-zA-Z0-9\-]+)/
          
          const allElements = content.querySelectorAll('*')
          allElements.forEach((el: any) => {
            const text = el.textContent || ''
            // 只对「叶子级/段落级」元素做整行判定，祖先包裹元素永远不隐藏（防连坐整块正文）
            const isLeafish = el.children.length === 0 || el.tagName === 'P'
            const hasMetaLine = isLeafish && isMetaOnlyLine(text)

            if (hasMetaLine ||
                (el.tagName === 'A' && ((el as HTMLAnchorElement).href || '').includes('#hl-')) ||
                el.classList.contains('inline-field') ||
                el.classList.contains('dataview') ||
                el.classList.contains('cm-inline-field') ||
                (el.tagName === 'P' && !text.trim())) {
              
              // 不再从 hlRegex 提取 blockId：hlRegex /(?:^|\s)\^?(hl-...)/ 会误取
              // 正文 [[#^hl-xxx]] 引用的 hl- 片段（尤其 Live Preview 下 Obsidian 隐藏
              // `> ^hl-` 锚点行从 .callout-content，导致只剩引用提取 → 所有 callout 赋同一引用 id）。
              // 改为始终隐藏元数据元素，blockId 交下方 Stage3 原生 [data-block-id] +
              // textContent 末尾 ^hl- 锚点 + editor 扫描源文件兜底（源文件不会说谎）。
              (el as HTMLElement).style.display = 'none'
            }
          })
          // 段落里混进 [key:: value] 字样时按 token 精确删除（不碰 ^hl- 锚点，后续取 id 还要用）。
          // 历史块把标题写成 `[title:: 测试]` 且与正文被 Obsidian 合并进同一段落 ——
          // 这种段落隐藏不得（会吞掉正文），只能删掉那段元数据文字。
          stripInlineFieldTokens(content as HTMLElement)
        }
        
        // === 主路径：用 CM6 posAtDOM 取 callout 源起始行，向下扫首个严格 ^hl- 锚点（源文件=真相）。
        // 绝不再依赖 Obsidian 渲染的 [data-block-id]：正文块引用 [[#^hl-xxx]] 也会被渲染出
        // data-block-id，子树取"最后"会误取被引用块 id（点红的弹黄的）。源文件锚点行以 ">"/行首起头，
        // 块引用是内联 [[#^...]]，严格正则天然排除引用，绝不串块。
        const { id: resolvedId, calloutLine: cl } = plugin.resolveCalloutBlockId(callout as HTMLElement, context)
        calloutLine = cl
        if (resolvedId) blockId = resolvedId

        // plugin.blocks 内存索引 lineNumber 最后兜底（仅当源文件无法解析且 cl 可靠时）
        if (!blockId && cl !== null && typeof cl === 'number') {
          const fp = context.sourcePath
          const match = plugin.blocks.find((b: any) =>
            b.filePath === fp &&
            typeof b.lineNumber === 'number' &&
            Math.abs(b.lineNumber - cl) <= 3
          )
          if (match) blockId = match.id
        }

        if (blockId) {
          (callout as HTMLElement).dataset.blockId = blockId
        } else {
          const calloutText = callout.textContent || ''
          const allAnchors = calloutText.slice(-300).match(/(?:^|[>\s])\^hl-([a-z0-9\-]+)/g) || []
          const lastAnchor = allAnchors.length ? allAnchors[allAnchors.length - 1] : null
          if (lastAnchor) {
            blockId = 'hl-' + lastAnchor[1]
            ;(callout as HTMLElement).dataset.blockId = blockId
          }
        }

        
        const calloutTitle = callout.querySelector('.callout-title') as HTMLElement | null
        const calloutFold = calloutTitle?.querySelector('.callout-fold') as HTMLElement | null
        if (calloutTitle && !calloutTitle.querySelector('.hb-callout-btn-copy')) {
          const copyBtn = document.createElement('span')
          copyBtn.className = 'hb-callout-btn-copy'
          copyBtn.innerHTML = '📋'
          copyBtn.title = '复制正文'
          copyBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;cursor:pointer;font-size:16px;opacity:0.7;margin-left:auto;margin-right:4px;color:var(--text-muted);line-height:1;background:transparent;border:none;z-index:2;position:relative;width:26px;height:26px'
          copyBtn.addEventListener('mouseenter', () => { copyBtn.style.opacity = '1' })
          copyBtn.addEventListener('mouseleave', () => { copyBtn.style.opacity = '0.7' })
          copyBtn.addEventListener('click', async (e) => {
            e.preventDefault()
            e.stopPropagation()
            try {
              const bodyContent = (callout.querySelector('.callout-content') as HTMLElement)?.textContent || ''
              await navigator.clipboard.writeText(bodyContent.trim())
              copyBtn.innerHTML = '✓'
              setTimeout(() => { copyBtn.innerHTML = '📋' }, 1500)
            } catch (err) {
              // 剪贴板在无权限/非安全上下文会 reject，不隔离就是「未处理的 Promise 拒绝」
              copyBtn.innerHTML = '✗'
              setTimeout(() => { copyBtn.innerHTML = '📋' }, 1500)
              recordDiagnostic('warn', '[MarkdownProcessors] 复制正文失败（已隔离）: ' + String(err))
            }
          })
          if (calloutFold) {
            calloutTitle.insertBefore(copyBtn, calloutFold)
          } else {
            calloutTitle.appendChild(copyBtn)
          }

          const moreBtn = document.createElement('span')
          moreBtn.className = 'hb-callout-btn-more'
          moreBtn.innerHTML = '⋮'
          moreBtn.title = '更多操作'
          moreBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;cursor:pointer;font-size:20px;opacity:0.7;margin-right:4px;color:var(--text-muted);line-height:1;background:transparent;border:none;z-index:2;position:relative;width:26px;height:26px'
          moreBtn.addEventListener('mouseenter', () => { moreBtn.style.opacity = '1' })
          moreBtn.addEventListener('mouseleave', () => { moreBtn.style.opacity = '0.7' })
          moreBtn.addEventListener('click', (e) => {
            e.preventDefault()
            e.stopPropagation()
            try {
              const bid = (callout as HTMLElement).dataset.blockId || blockId || ''
              const event = e as MouseEvent | PointerEvent
            const ev = e instanceof MouseEvent ? e : new MouseEvent('click', { clientX: event.clientX || 100, clientY: event.clientY || 100 })
              showMenu(callout as HTMLElement, bid, ev)
            } catch (err) {
              recordDiagnostic('error', '[HighlightBlocks] showCalloutMenu error: ' + String(err))
              new Notice('菜单打开失败: ' + (err as Error).message)
            }
          })
          if (calloutFold) {
            calloutTitle.insertBefore(moreBtn, calloutFold)
          } else {
            calloutTitle.appendChild(moreBtn)
          }
        }

        // === R12：在文档内高亮块底部渲染「创建时间 + 字数」小条 ===
        // 仅当 blockId 已知且尚未渲染（Live Preview 重新渲染时旧 meta 已被 Obsidian 移除）才添加，避免叠加。
        // meta 元素 contenteditable=false + pointer-events:none，防 Live Preview 编辑时被误改/误选。
        // blockId 为空（Reading 模式 / 大库 metadataCache 未收录 `> ^hl-` 锚点）时跳过，交由下方异步兜底补渲染。
        if (blockId && !callout.querySelector('.hl-callout-meta')) {
          // 注入样式（仅一次）
          if (!document.getElementById('hb-callout-meta-style')) {
            const metaStyle = document.createElement('style')
            metaStyle.id = 'hb-callout-meta-style'
            metaStyle.textContent = [
              '.hl-callout-meta {',
              '  display: flex;',
              '  justify-content: flex-start;',
              '  gap: 10px;',
              '  margin-top: 6px;',
              '  padding: 4px 2px 0;',
              '  font-size: 12.5px;',
              '  line-height: 1.4;',
              '  color: var(--text-faint);',
              '  border-top: 1px dashed var(--background-modifier-border);',
              '  pointer-events: none;',
              '  user-select: none;',
              '}',
              '.hl-callout-meta .hl-meta-time::before { content: "🗒 "; }',
              '.hl-callout-meta .hl-meta-count { margin-left: auto; }',
              '.hl-callout-meta .hl-meta-count::before { content: "✎ "; }',
              '.hl-callout-meta .hl-meta-ref { pointer-events: auto; cursor: pointer; color: var(--text-accent); }',
              '.hl-callout-meta .hl-meta-ref:hover { text-decoration: underline; }',
              '.hl-callout-meta .hl-meta-ref::before { content: "🔗 "; }',
            ].join('\n')
            document.head.appendChild(metaStyle)
          }

          // 创建时间：优先从块 id 时间戳反推（与扫描一致，O(1) 且对任意规模 vault 成立，
          // 不依赖内存索引，避免大型库 plugin.blocks.find 的 O(N) 开销与 lineNumber 失配导致取不到）。
          // 候选 id 来源：已解析的 blockId、Obsidian 渲染的 data-block-id（最可靠）、callout 内残留锚点文本。
          let createdAt = 0
          const candidateIds = []
          if (blockId) candidateIds.push(blockId)
          // 仅用 callout 末尾（非引用）的 ^hl- 锚点，避免误取正文 [[#^hl-xxx]] 被引用块 id
          const domAnchor = (callout.textContent || '').slice(-300).match(/(?:^|[>\s])\^hl-([a-z0-9\-]+)/)
          if (domAnchor) candidateIds.push('hl-' + domAnchor[1])
          for (const id of candidateIds) {
            if (id && id.startsWith('hl-')) {
              const ts = parseInt(id.split('-')[1], 10)
              if (!isNaN(ts) && ts > 1000000000) { createdAt = ts * 1000; break }
            }
          }
          // id 无时间戳（极旧/导入块）时，再回退到内存块 createdAt（不做 ctime/mtime 兜底，避免无效数据）
          if (!createdAt && blockId) {
            const memBlock = plugin.blocks.find((b: any) => b.id === blockId)
            if (memBlock && memBlock.createdAt) createdAt = memBlock.createdAt
          }
          const timeStr = createdAt
            ? new Date(createdAt).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
            : ''

          // 字数：口径见 utils/calloutWordCount（去锚点行 / #标签 / [元数据::] 后统计）
          const rawText = ((callout.querySelector('.callout-content') as HTMLElement)?.textContent || callout.textContent || '')
          const wordCount = countCalloutWords(rawText)

          const metaEl = document.createElement('div')
          metaEl.className = 'hl-callout-meta'
          metaEl.setAttribute('contenteditable', 'false')
          // 安全：用文本节点承载用户可控字段，杜绝 innerHTML XSS
          if (timeStr) {
            const timeSpan = metaEl.createSpan({ cls: 'hl-meta-time' })
            timeSpan.textContent = '创建于 ' + timeStr
          }
          const countSpan = metaEl.createSpan({ cls: 'hl-meta-count' })
          countSpan.textContent = `${wordCount} 字`
          ;(callout as HTMLElement).appendChild(metaEl)

          // 引用数量角标：把 blockId 写到 meta 上，便于引用计数刷新后增量更新（见 refreshReferenceCounts
          // 派发的 refcounts-updated 事件），避免首次渲染时引用数未算好 → 徽章迟迟不显示。
          if (blockId) {
            metaEl.dataset.blockId = blockId
            plugin.updateRefBadge(metaEl, blockId)
          }
        }

        // 最末兜底：dataset.blockId 仍为空（Reading 模式 / metadataCache 未收录 `> ^hl-` 锚点 / 大库扫描未覆盖）
        // 异步读源文件反查 `^hl-` 锚点，回填 dataset.blockId 并补渲染「创建时间」小条。
        // 解决大库 / Reading 模式下「创建时间不显示 + 编辑报块数据丢失（未找到 id）」。
        if (!(callout as HTMLElement).dataset.blockId) {
          plugin.resolveAnchorIdByReadingFile(context.sourcePath, calloutLine).then((id: any) => {
            if (id) {
              ;(callout as HTMLElement).dataset.blockId = id
              plugin.ensureCalloutMeta(callout as HTMLElement, id)
            }
          })
        }
      })

      const highlightedContainers = element.querySelectorAll('.hb-highlight-block-container')
      highlightedContainers.forEach((container: any) => {
        const children = container.querySelectorAll('*')
        children.forEach((child: any) => {
          const text = child.textContent || ''
          // 原先这里引用了一个**不存在**的 metaKeys（未定义变量 → 运行时 ReferenceError），
          // 本文件上方已有同口径的 isMetaOnlyLine（整行就是 [key:: value] 或锚点），直接复用
          const hasMetaKey = isMetaOnlyLine(text)
          if (hasMetaKey) {
            (child as HTMLElement).style.display = 'none'
          }
        })
      })
      
      const markdownView = element.closest('.markdown-preview-view') || element.closest('.markdown-rendered')
      if (markdownView && !markdownView.hasAttribute('data-hb-delegated-click')) {
        markdownView.setAttribute('data-hb-delegated-click', '1')
        markdownView.addEventListener('click', (e: Event) => {
          try {
            const target = e.target as HTMLElement
            if (target.closest('.hb-callout-more-btn')) return
            
            const calloutEl = target.closest('.callout[data-callout^="highlight-"]') as HTMLElement | null
            if (!calloutEl) return
            
            const blockId = calloutEl.dataset.blockId
            if (!blockId) return
            
            e.stopPropagation()
            if (plugin.sidebarView) {
              plugin.sidebarView.focusBlock(blockId)
              plugin.openSidebar()
            } else {
              plugin.openSidebar()
              setTimeout(() => {
                if (plugin.sidebarView) plugin.sidebarView.focusBlock(blockId)
              }, 300)
            }
          } catch (err) {
            recordDiagnostic('error', '[MarkdownProcessors] 委派点击失败（已隔离）: ' + String(err))
          }
        })
      }
      } catch (e) {
        recordDiagnostic('error', '[MarkdownProcessors] post processor 渲染失败（已隔离）: ' + String(e))
      }
    })
  }

export function showCalloutMenu(plugin: any, calloutEl: HTMLElement, rawBlockId: string, event: MouseEvent) {
    pushDiagnosticContext(`showCalloutMenu rawBlockId=${rawBlockId}`)
    const menu = new Menu()
    // 归一化 blockId，兼容 dataset 中可能残留的 ^ 前缀
    const blockId = rawBlockId.replace(/^\^/, '')
    // 优先从 DOM 实时反查（源文件=真相）：文档内点击的 callout 可能 dataset.blockId 陈旧/错位，
    // 直接信它会操作到别的块；实时反查确保点到哪个块就操作哪个块。仅当 DOM 反查失败才回退到内存索引。
    let cached: HighlightBlock | null = null
    let block = plugin.resolveBlockFromCalloutDom(calloutEl)
    if (block && block.id) {
      // 块来自 DOM 反查：若它确实在内存缓存中（resolveBlockFromCalloutDom 命中 plugin.blocks），
      // 视为已定位，允许编辑/删除等依赖 id 的操作。
      cached = plugin.blocks.find((b: any) => b.id === block.id) || null
    }
    if (!block || !block.id) {
      cached = plugin.blocks.find((b: any) => b.id === blockId || b.id === rawBlockId) || null
      if (cached) block = cached
    }
    // 仅在 id 为合法 hl- id 时才做 DOM 兜底：空/非法 id 不再走 createFallbackBlockFromCallout，
    // 否则会生成 id='' 的幽灵块，保存时凭空多出新高亮块（用户实测 bug）。
    if (!block && blockId && /^hl-[a-z0-9-]+$/.test(blockId)) {
      block = plugin.createFallbackBlockFromCallout(calloutEl, blockId)
    }
    if (!block) {
      // [ERR-BLOCK] 点击期确实无法定位（锚点缺失）：提示并记录，引导用户到诊断面板查看/定位
      new Notice('⚠️ 该高亮块无法定位（锚点缺失），已记录到诊断面板，可用「📊 定位诊断统计 (P0)」查看并定位')
    }
    // 仅当 id 能在内存缓存中正向定位时才允许编辑等依赖 id 的操作，避免误写幽灵块。
    const canEdit = !!cached && !!block && !!block.id && /^hl-[a-z0-9-]+$/.test(block.id)

    // 1. 收藏 / 取消收藏
    if (canEdit) {
      const isFav = block.isFavorite
      menu.addItem(item => item
        .setTitle(isFav ? '★ 取消收藏' : '☆ 收藏')
        .setIcon('star')
        .onClick(guardAsync('菜单·收藏', async () => {
          await plugin.toggleFavorite(blockId)
          // 刷新侧边栏视图以反映收藏状态变化
          if (plugin.sidebarView) { try { (plugin.sidebarView as any).refresh?.() } catch (_) { console.warn('[HC] 刷新侧栏视图失败', _) } }
          new Notice(isFav ? '已取消收藏' : '已收藏')
        }, '收藏操作失败')))
    }

    if (canEdit) {
      menu.addItem(item => item
        .setTitle('✏️ 编辑高亮块')
        .setIcon('pencil')
        .onClick(() => {
          try {
            plugin.showEditModal(block)
          } catch (err) {
            recordDiagnostic('error', '[HighlightBlocks] showEditModal error: ' + String(err))
            new Notice('编辑失败: ' + (err as Error).message)
          }
        }))

      menu.addItem(item => item
        .setTitle('🎨 设置主题模板')
        .setIcon('palette')
        .onClick(() => {
          try {
            plugin.showThemeTemplateModal(block)
          } catch (err) {
            recordDiagnostic('error', '[HighlightBlocks] showThemeTemplateModal error: ' + String(err))
            new Notice('打开主题模板设置失败: ' + (err as Error).message)
          }
        }))

      menu.addItem(item => item
        .setTitle('📍 定位到侧栏')
        .setIcon('map-pin')
        .onClick(async () => {
          try {
            await plugin.locateBlockToView(blockId, 'sidebar')
          } catch (err) {
            recordDiagnostic('error', '[HighlightBlocks] 定位到侧栏失败: ' + String(err))
            new Notice('定位失败: ' + (err as Error).message)
          }
        }))

      menu.addItem(item => item
        .setTitle('📝 在 Flomo 视图查看')
        .setIcon('layout-grid')
        .onClick(async () => {
          try {
            // 旧实现检查的是 plugin.view（主视图），而这里激活的是 flomoView，
            // 对象都搞错了，必然报「未就绪」（HB-03）。统一走 locateBlockToView。
            await plugin.locateBlockToView(blockId, 'flomo')
          } catch (err) {
            recordDiagnostic('error', '[HighlightBlocks] 在 Flomo 视图查看失败: ' + String(err))
            new Notice('打开失败: ' + (err as Error).message)
          }
        }))

      menu.addItem(item => item
        .setTitle('🔗 在引用视图查看')
        .setIcon('link')
        .onClick(guardAsync('菜单·在引用视图查看', async () => {
          await plugin.openReferenceViewForBlock(blockId)
        }, '打开引用视图失败')))

      menu.addItem(item => item
        .setTitle('🔗 复制块引用链接')
        .setIcon('link')
        .onClick(guardAsync('菜单·复制块引用链接', async () => {
          const link = `[[${block.fileName}#^${blockId}]]`
          await navigator.clipboard.writeText(link)
          new Notice(`已复制 ${link}`)
        }, '复制失败：剪贴板不可用（可能非安全上下文或无权限）')))

      menu.addItem(item => item
        .setTitle('🔗 包含标签的相关高亮块')
        .setIcon('tags')
        .onClick(() => showRelatedBlocksModal(plugin.app, block)))
      menu.addItem(item => item
        .setTitle('🌾 加入初筛（收件箱）')
        .setIcon('seedling')
        .onClick(guardAsync('菜单·加入初筛', async () => {
          await addBlockToField(plugin, blockId)
        }, '加入初筛失败')))
    }

    // id 缺失/无法定位时：不开放编辑/删除，改为给出可操作提示（修复"读不到 id 却误建新块"bug）
    if (!canEdit) {
      // [P0-TAIL] 区分两类失败：锚点缺失（真坏块，需补 ^hl- 锚点） vs 索引缺失（id 合法但未进内存缓存，需重扫）
      const anchorMissing = !block || !block.id || !/^hl-[a-z0-9-]+$/.test(block.id)
      if (anchorMissing) {
        menu.addItem(item => item
          .setTitle('⚠️ 无法定位该高亮块（锚点缺失）')
          .setIcon('alert-triangle')
          .setDisabled(true))
        menu.addItem(item => item
          .setTitle('📊 打开「📊 定位诊断统计 (P0)」点击该块补 ^hl- 锚点')
          .setIcon('search')
          .onClick(() => new Notice('请在诊断面板点击该块，跳到 callout 末行补 ^' + (block && block.id ? block.id : 'hl-xxx') + ' 锚点')))
      } else {
        menu.addItem(item => item
          .setTitle('⚠️ 该高亮块未进入索引（缓存缺失）')
          .setIcon('alert-triangle')
          .setDisabled(true))
        menu.addItem(item => item
          .setTitle('🔄 请执行 设置 → 主动缓存修复（大库）后重试')
          .setIcon('refresh-cw')
          .onClick(() => new Notice('请打开 设置 → 扫描与性能，执行「主动缓存修复（大库）」')))
      }
    }

    if (canEdit) {
      menu.addSeparator()

      menu.addItem(item => item
        .setTitle('🗑️ 删除高亮块（保留正文）')
        .setIcon('trash')
        .onClick(() => plugin.unwrapCallout(blockId, calloutEl)))
    }

    menu.showAtPosition({ x: event.clientX, y: event.clientY })
  }
