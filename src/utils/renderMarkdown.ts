/**
 * Obsidian MarkdownRenderer 异步渲染工具
 * 提供带缓存、降级的 Markdown → HTML DOM 转换能力
 */
import { App, MarkdownRenderer, Component } from 'obsidian';

// 渲染结果缓存（内容哈希为键 → 克隆 DOM 节点）
const renderCache = new Map<string, HTMLElement>();
const MAX_CACHE_SIZE = 300;

/**
 * 异步渲染 Markdown 为 DOM 元素
 * @param app       Obsidian App 实例
 * @param markdown  Markdown 源文本
 * @param sourcePath 文件路径（用于解析相对链接）
 * @param cacheKey   可选缓存键（默认基于完整正文+路径）
 * @returns 渲染后的 HTMLElement（已克隆，可安全插入 DOM）
 */
export async function renderMarkdownToElement(
  app: App,
  markdown: string,
  sourcePath: string,
  cacheKey?: string
): Promise<HTMLElement> {
  if (!markdown.trim()) {
    const empty = document.createElement('span');
    return empty;
  }

  // 必须用**完整正文**做键：只取前 200 字时，删掉尾部段落的正文会命中旧 DOM，
  // 表现为「正文内容是对的、预览/侧栏还是删之前的旧文本」。
  const key = cacheKey || `${sourcePath}::${markdown.length}::${markdown}`;

  // 检查缓存
  const cached = renderCache.get(key);
  if (cached) {
    return cached.cloneNode(true) as HTMLElement;
  }

  const container = document.createElement('div');
  container.className = 'hb-markdown-rendered';

  try {
    await MarkdownRenderer.render(
      app,
      markdown,
      container,
      sourcePath,
      new Component()
    );

    // 缓存（限制大小，超过时移除最早的）
    if (renderCache.size >= MAX_CACHE_SIZE) {
      const firstKey = renderCache.keys().next().value;
      if (firstKey) renderCache.delete(firstKey);
    }
    renderCache.set(key, container);

    return container.cloneNode(true) as HTMLElement;
  } catch (e) {
    // 渲染失败时降级为纯文本
    console.warn('[renderMarkdown] MarkdownRenderer 失败，降级为纯文本:', e);
    const fallback = document.createElement('span');
    fallback.textContent = markdown;
    return fallback;
  }
}

/**
 * 清空渲染缓存（在 vault 内容大量变更时调用）
 */
export function clearMarkdownCache(): void {
  renderCache.clear();
}
