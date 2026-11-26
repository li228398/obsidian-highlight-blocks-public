/**
 * MarkdownContent - 可复用的 Markdown 渲染组件
 * 使用 Obsidian 的 MarkdownRenderer 将 Markdown 源码渲染为富文本 DOM
 * 加载期间显示降级纯文本，完成后切换为渲染结果
 */
import React, { useRef, useEffect, useState } from 'react';
import { App } from 'obsidian';
import { renderMarkdownToElement, clearMarkdownCache as clearRenderMarkdownCache } from '../utils/renderMarkdown';
import { applyHighlight, clearHighlight } from '../utils/highlight';

interface Props {
  app: App;
  content: string;
  sourcePath: string;
  /** inline 模式：不包裹 div，适合标题等行内场景 */
  inline?: boolean;
  /** 搜索高亮：传入搜索词后，渲染完成会在 DOM 中把匹配文字包裹为 <mark class="hb-search-hit"> */
  highlight?: string;
  /** 高亮是否按正则匹配（默认 false=字面量） */
  useRegex?: boolean;
}

const markdownCache = new Map<string, HTMLElement>();
const MAX_CACHE_SIZE = 100;

/** 笔记内容变更时清空两层渲染缓存，避免预览/侧栏继续显示旧正文。 */
export function clearMarkdownRenderCache(): void {
  markdownCache.clear();
  clearRenderMarkdownCache();
}

function getCacheKey(content: string, sourcePath: string): string {
  return `${sourcePath}:${content.length}:${content}`;
}

export const MarkdownContent: React.FC<Props> = React.memo(function MarkdownContent({
  app,
  content,
  sourcePath,
  inline = false,
  highlight,
  useRegex = false
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [renderedEl, setRenderedEl] = useState<HTMLElement | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    // 正文变了先丢掉上一次的渲染结果，避免异步重渲染期间旧 DOM 被回填、闪出已删除内容。
    setRenderedEl(null);
    setLoading(true);

    async function render() {
      if (!content.trim()) {
        if (!cancelled) setLoading(false);
        return;
      }

      const cacheKey = getCacheKey(content, sourcePath);
      const cachedEl = markdownCache.get(cacheKey);
      if (cachedEl) {
        if (!cancelled) {
          setRenderedEl(cachedEl);
          setLoading(false);
        }
        return;
      }

      try {
        const el = await renderMarkdownToElement(app, content, sourcePath);
        
        if (markdownCache.size >= MAX_CACHE_SIZE) {
          const firstKey = markdownCache.keys().next().value;
          if (firstKey !== undefined) markdownCache.delete(firstKey);
        }
        markdownCache.set(cacheKey, el);

        if (!cancelled) {
          setRenderedEl(el);
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    }

    render();

    return () => {
      cancelled = true;
    };
  }, [app, content, sourcePath]);

  // 挂载后把渲染结果插入 DOM
  useEffect(() => {
    if (renderedEl && containerRef.current) {
      containerRef.current.innerHTML = '';
      containerRef.current.appendChild(renderedEl.cloneNode(true));
    }
  }, [renderedEl]);

  // 搜索高亮：渲染完成（或降级纯文本）后，在 DOM 中把匹配文字包裹 <mark>。
  // 依赖 renderedEl 以便在 markdown 加载完成后重新高亮；依赖 highlight/useRegex
  // 以便在用户输入搜索词时增量更新（clearHighlight 保证不重复嵌套）。
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    if (highlight && highlight.trim()) {
      applyHighlight(el, highlight, useRegex)
    } else {
      clearHighlight(el)
    }
  }, [renderedEl, highlight, useRegex]);

  // 加载中 / 无内容 → 显示纯文本占位（防止布局闪烁）
  if (!renderedEl || loading) {
    if (inline) {
      return <span className="hb-markdown-loading">{content}</span>;
    }
    return (
      <div ref={containerRef} className="hb-markdown-content" style={{ userSelect: 'text' }}>
        {content}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="hb-markdown-content"
      style={{ userSelect: 'text' }}
    />
  );
});
