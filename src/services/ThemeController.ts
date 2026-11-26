// 主题管理控制器：从 main.tsx 抽取（createTheme / updateThemeColor / updateThemeSkin /
// renameTheme / updateThemeInFiles / deleteTheme / switchCurrentFileTheme / showThemeMigrationDialog）。
// 所有函数接收 plugin 实例；内部互调（updateThemeInFiles、showThemeMigrationDialog）直接调用模块函数，
// 外部能力（updateViews / updateCalloutStyles）经 plugin 调用；main.tsx 对应方法改为一行委托。
import { TFile, MarkdownView } from 'obsidian'
import { saveSettings } from '../core/storage'
import { withFileWriteLock } from '../core/fileLock'
import { themeNameToCalloutSuffix, getThemeNameIssue } from '../utils/helpers'
import { getMemoryService } from './memoryService'

/**
 * 创建主题。createTheme 的第三个参数（旧 templateId）作为 docSkinId 默认值：
 * 新建主题时若指定了模板，默认应用在「文档内」（保持旧观感），视图内默认跟随全局（多为默认原生）。
 * 创建后仍可在主题详情面板分别调整视图内 / 文档内 skin。
 */
export async function createTheme(plugin: any, name: string, color: string, templateId?: number): Promise<{ success: boolean; message: string }> {
  if (!name || !name.trim()) {
    return { success: false, message: '主题名称不能为空' }
  }

  const existingTheme = plugin.settings.themes.find((t: any) => t.name === name.trim())
  if (existingTheme) {
    return { success: false, message: `主题「${name}」已存在，无法重复创建` }
  }

  // 主题名健康度：含文档扩展名 / 路径分隔符 / 过长时直接拒绝。
  // 这些值会把一个本该聚成一组的知识拆成多个"主题"，且一旦创建就会被 reconcileOrphanThemes
  // 并入 settings.themes 并散进全库 callout，事后清理成本远高于入口拦一道。
  const issue = getThemeNameIssue(name)
  if (issue) {
    return { success: false, message: issue }
  }

  plugin.settings.themes.push({
    name: name.trim(),
    color,
    ...(templateId ? { docSkinId: templateId } : {})
  })
  await saveSettings(plugin, plugin.settings)
  await plugin.updateViews()
  plugin.updateCalloutStyles()
  getMemoryService()?.append('theme', undefined, `创新了新主题「${name.trim()}」`)
  return { success: true, message: `主题「${name}」创建成功` }
}

export async function updateThemeColor(plugin: any, name: string, color: string): Promise<{ success: boolean; message: string }> {
  const theme = plugin.settings.themes.find((t: any) => t.name === name)
  if (theme) {
    theme.color = color
    await saveSettings(plugin, plugin.settings)
    await plugin.updateViews()
    plugin.updateCalloutStyles()
    getMemoryService()?.append('theme', undefined, `把主题「${name}」的配色改成了 ${color}`)
    return { success: true, message: '' }
  }
  return { success: false, message: '主题不存在' }
}

/**
 * 设置主题的卡片风格（Card Skin）。scope='view' 影响视图内卡片，scope='doc' 影响文档内 callout。
 * skinId 为 null 表示该侧跟随全局 cardStyle 兜底（默认原生）。
 */
export async function updateThemeSkin(plugin: any, name: string, scope: 'view' | 'doc', skinId: number | null): Promise<void> {
  const theme = plugin.settings.themes.find((t: any) => t.name === name)
  if (theme) {
    if (scope === 'view') {
      if (skinId == null) delete theme.viewSkinId
      else theme.viewSkinId = skinId
    } else {
      if (skinId == null) delete theme.docSkinId
      else theme.docSkinId = skinId
    }
    await saveSettings(plugin, plugin.settings)
    await plugin.updateViews()
    plugin.updateCalloutStyles()
  }
}

/**
 * 设置「全局默认」卡片风格：所有未单独指定风格的主题，视图内 / 文档内均跟随此默认。
 * 与 updateThemeSkin 的区别：后者只作用于单个主题。
 */
export async function updateGlobalSkin(plugin: any, scope: 'view' | 'doc', skinId: number | null): Promise<void> {
  if (!plugin.settings.cardStyle) plugin.settings.cardStyle = { viewSkinId: null, docSkinId: null }
  if (scope === 'view') plugin.settings.cardStyle.viewSkinId = skinId
  else plugin.settings.cardStyle.docSkinId = skinId
  await saveSettings(plugin, plugin.settings)
  await plugin.updateViews?.()
  plugin.updateCalloutStyles?.()
}

export async function renameTheme(plugin: any, oldName: string, newName: string): Promise<{ success: boolean; message: string }> {
  if (!newName || !newName.trim()) {
    return { success: false, message: '主题名称不能为空' }
  }

  const existingTheme = plugin.settings.themes.find((t: any) => t.name === newName.trim() && t.name !== oldName)
  if (existingTheme) {
    return { success: false, message: `主题「${newName}」已存在，无法重命名` }
  }

  const issue = getThemeNameIssue(newName)
  if (issue) {
    return { success: false, message: issue }
  }

  const theme = plugin.settings.themes.find((t: any) => t.name === oldName)
  if (theme) {
    theme.name = newName.trim()
    await saveSettings(plugin, plugin.settings)

    // 更新所有相关文件中的代码块
    await updateThemeInFiles(plugin, oldName, newName.trim())

    // 更新内存中的块
    plugin.blocks = plugin.blocks.map((block: any) => {
      if (block.theme === oldName) {
        return { ...block, theme: newName.trim() }
      }
      return block
    })

    await plugin.updateViews()
    plugin.updateCalloutStyles()
    getMemoryService()?.append('theme', undefined, `把主题「${oldName}」重命名为「${newName.trim()}」`)
    return { success: true, message: `主题已重命名为「${newName}」` }
  }
  return { success: false, message: '主题不存在' }
}

/**
 * 构造「匹配某个主题的 callout 类型标记」的正则。
 *
 * 兼容三种真实写法（原实现只认第一种，后两种会静默漏改）：
 *   `> [!highlight-主题]`           普通 callout
 *   `> > [!highlight-主题]`         嵌套 callout（原正则要求 `> [` 紧邻，匹配不上）
 *   `> [!highlight-主题|自定义标题]` 带标题/折叠标记（原正则在 `主题` 后直接要 `]`，匹配不上）
 *
 * 捕获组 1 = callout 前缀（`> ` / `> > `，替换时原样保留，不破坏嵌套层级）
 * 捕获组 2 = `|自定义标题`（替换时原样保留，不吞掉用户写的标题）
 */
function buildCalloutTypeRegex(themeName: string): RegExp {
  const escaped = themeNameToCalloutSuffix(themeName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('((?:>\\s*)*)\\[!highlight-' + escaped + '(\\|[^\\]]*)?\\]', 'g')
}

/**
 * 在所有文件中更新主题名称
 */
export async function updateThemeInFiles(plugin: any, oldTheme: string, newTheme: string) {
  // P2-B 优化：只遍历 plugin.blocks 去重后的 filePath 集合，避免全库 md 扫描（大库重命名/删除主题卡顿消除）
  const filePaths = new Set<string>()
  const blocks = (plugin.blocks as Array<{ filePath?: string }> | undefined) || []
  for (const b of blocks) {
    if (b.filePath) filePaths.add(b.filePath)
  }
  // 兜底：plugin.blocks 尚未填充（启动扫描未完成 / 扫描异常）时退化为全库 md 扫描。
  // 否则此时重命名/删除主题会「一个文件都不改」，md 里静默残留旧主题名。
  if (filePaths.size === 0) {
    for (const f of plugin.app.vault.getMarkdownFiles()) filePaths.add(f.path)
  }

  for (const p of filePaths) {
    const file = plugin.app.vault.getAbstractFileByPath(p)
    if (!(file instanceof TFile)) continue
    let hasChanges = false
    try {
      // 写锁（阶段 0.3）：整库改名会连续重写很多篇，期间任一篇被别的入口
      // （引用修复 / 元数据清理 / 用户保存）同时写就会丢改动。
      await withFileWriteLock(file.path, () => plugin.app.vault.process(file, (data: string) => {
        let content = data
        const newSuffix = themeNameToCalloutSuffix(newTheme)
        const escapedOldTheme = themeNameToCalloutSuffix(oldTheme).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

        // 1. 更新 Callout 类型 [!highlight-oldTheme] -> [!highlight-newTheme]
        //    用 buildCalloutTypeRegex 兼容嵌套 callout 与 `|自定义标题`，并保留前缀与标题。
        const regex1 = buildCalloutTypeRegex(oldTheme)
        if (regex1.test(content)) {
          content = content.replace(regex1, (_m, prefix, tail) => prefix + '[!highlight-' + newSuffix + (tail || '') + ']')
          hasChanges = true
        }

        // 2. 更新 Callout 内联字段中的 theme 字段
        const regex2 = new RegExp('theme:: ' + escapedOldTheme + '(?=\\s|;|$)', 'g')
        if (regex2.test(content)) {
          content = content.replace(regex2, 'theme:: ' + themeNameToCalloutSuffix(newTheme))
          hasChanges = true
        }

        return content
      }))
    } catch {
      continue
    }
  }
}

export async function deleteTheme(plugin: any, name: string): Promise<{ success: boolean; message: string }> {
  const otherThemes = plugin.settings.themes.filter((t: any) => t.name !== name)

  if (otherThemes.length === 0) {
    return { success: false, message: '至少需要保留一个主题' }
  }

  const blocksWithTheme = plugin.blocks.filter((b: any) => b.theme === name)
  let migratedToTheme: string | null = null

  if (blocksWithTheme.length > 0) {
    const selectedTheme = await showThemeMigrationDialog(plugin, name, otherThemes)

    if (!selectedTheme) {
      return { success: false, message: '已取消删除' }
    }

    migratedToTheme = selectedTheme
    await updateThemeInFiles(plugin, name, selectedTheme)

    plugin.blocks = plugin.blocks.map((block: any) => {
      if (block.theme === name) {
        return { ...block, theme: selectedTheme }
      }
      return block
    })
  }

  plugin.settings.themes = otherThemes
  await saveSettings(plugin, plugin.settings)
  await plugin.updateViews()
  plugin.updateCalloutStyles()

  const message = blocksWithTheme.length > 0
    ? `主题「${name}」已删除，相关卡片已迁移到「${migratedToTheme}」`
    : `主题「${name}」已删除`

  getMemoryService()?.append('theme', undefined, `删除了主题「${name}」${blocksWithTheme.length > 0 ? `（${blocksWithTheme.length} 张卡片迁移到「${migratedToTheme}」）` : ''}`)
  return { success: true, message }
}

export async function switchCurrentFileTheme(plugin: any, oldTheme: string, newTheme: string): Promise<{ success: boolean; message: string }> {
  if (!newTheme || !newTheme.trim()) {
    return { success: false, message: '新主题不能为空' }
  }

  if (oldTheme === newTheme) {
    return { success: false, message: '新旧主题相同，无需切换' }
  }

  const targetTheme = plugin.settings.themes.find((t: any) => t.name === newTheme.trim())
  if (!targetTheme) {
    return { success: false, message: `主题「${newTheme}」不存在` }
  }

  // 获取当前活动文件
  const activeView = plugin.app.workspace.getActiveViewOfType(MarkdownView)
  if (!activeView) {
    return { success: false, message: '请先打开一个Markdown 文件' }
  }

  const file = activeView.file
  if (!file) {
    return { success: false, message: '无法获取当前文件' }
  }

  // 统计当前文件中属于旧主题的高亮块数量
  const blocksInFile = plugin.blocks.filter((b: any) => b.filePath === file.path && b.theme === oldTheme)

  if (blocksInFile.length === 0) {
    return { success: false, message: `当前文件中没有主题为「${oldTheme}」的高亮块` }
  }

  // 更新当前文件中的主题（在 process 回调内读取最新内容并重做替换）
  let hasChanges = false
  const newSuffix = themeNameToCalloutSuffix(newTheme)
  const escapedOldTheme = themeNameToCalloutSuffix(oldTheme).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  // 在 process 回调内读取最新内容并重做替换，避免覆盖并发写入
  try {
    // 写锁（阶段 0.3）：与整库改名同一把按路径的锁，避免单文件改名撞上别的写入口
    await withFileWriteLock(file.path, () => plugin.app.vault.process(file, (data: string) => {
      let content = data
      // 1. 更新 Callout 类型 [!highlight-oldTheme] -> [!highlight-newTheme]
      //    同样用 buildCalloutTypeRegex，兼容嵌套 callout 与 `|自定义标题`。
      const regex1 = buildCalloutTypeRegex(oldTheme)
      if (regex1.test(content)) {
        content = content.replace(regex1, (_m, prefix, tail) => prefix + '[!highlight-' + newSuffix + (tail || '') + ']')
        hasChanges = true
      }

      // 2. 更新 Callout 内联字段中的 theme 字段
      const regex2 = new RegExp('theme:: ' + escapedOldTheme + '(?=\\s|;|$)', 'g')
      if (regex2.test(content)) {
        content = content.replace(regex2, 'theme:: ' + themeNameToCalloutSuffix(newTheme))
        hasChanges = true
      }

      return content
    }))
  } catch {
    return { success: false, message: '保存文件失败' }
  }

    if (hasChanges) {
      // 更新内存中的块
      plugin.blocks = plugin.blocks.map((block: any) => {
        if (block.filePath === file.path && block.theme === oldTheme) {
          return { ...block, theme: newTheme }
        }
        return block
      })

      await plugin.updateViews()

      return {
        success: true,
        message: `已将当前文件中${blocksInFile.length} 个高亮块从「${oldTheme}」切换到「${newTheme}」`
      }
    }
    return { success: false, message: `当前文件中没有找到主题为「${oldTheme}」的高亮块` }
}

export async function showThemeMigrationDialog(plugin: any, deletingTheme: string, availableThemes: { name: string; color: string }[]): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('div')
    dialog.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: var(--background-primary);
      border: 1px solid var(--background-modifier-border);
      border-radius: 12px;
      padding: 20px;
      z-index: 1000;
      box-shadow: 0 8px 32px rgba(0,0,0,0.2);
      min-width: 300px;
    `

    // 安全：用 createEl + 文本节点构建，杜绝主题名/颜色经 innerHTML 注入 XSS
    const title = dialog.createEl('h3', {
      text: '迁移主题卡片',
      attr: { style: 'margin-top: 0; margin-bottom: 12px; font-size: 16px; font-weight: 600;' },
    })
    const blockCount = plugin.blocks.filter((b: any) => b.theme === deletingTheme).length
    const p = dialog.createEl('p', {
      attr: { style: 'margin-bottom: 16px; font-size: 14px; color: var(--text-muted);' },
    })
    p.append('主题「')
    p.createSpan({ text: deletingTheme })
    p.append(`」下有${blockCount} 个高亮块，请选择将它们迁移到哪个主题`)

    const listWrap = dialog.createEl('div', {
      attr: { style: 'display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px;' },
    })
    availableThemes.forEach((theme) => {
      const btn = listWrap.createEl('button', {
        attr: {
          style: 'padding: 10px 16px; text-align: left; border: 1px solid var(--background-modifier-border); border-radius: 8px; background: transparent; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: all 0.2s;',
        },
      })
      btn.dataset.theme = theme.name
      const dot = btn.createEl('span', {
        attr: { style: 'width: 12px; height: 12px; border-radius: 50%;' },
      })
      dot.style.background = theme.color // 仅作样式值，不解析为 HTML
      btn.createSpan({ text: theme.name })
    })

    const footWrap = dialog.createEl('div', {
      attr: { style: 'display: flex; justify-content: flex-end; gap: 8px;' },
    })
    const cancelBtn = footWrap.createEl('button', {
      cls: 'cancel-btn',
      text: '取消',
      attr: { style: 'padding: 8px 16px; border: 1px solid var(--background-modifier-border); border-radius: 8px; background: transparent; cursor: pointer; font-size: 14px;' },
    })

    const overlay = document.createElement('div')
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0,0,0,0.5);
      z-index: 999;
    `

    document.body.appendChild(overlay)
    document.body.appendChild(dialog)

    dialog.querySelectorAll('button[data-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const themeName = btn.getAttribute('data-theme')
        document.body.removeChild(dialog)
        document.body.removeChild(overlay)
        resolve(themeName || null)
      })
    })

    dialog.querySelector('.cancel-btn')?.addEventListener('click', () => {
      document.body.removeChild(dialog)
      document.body.removeChild(overlay)
      resolve(null)
    })

    overlay.addEventListener('click', () => {
      document.body.removeChild(dialog)
      document.body.removeChild(overlay)
      resolve(null)
    })
  })
}
