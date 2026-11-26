/**
 * 命名空间标签根（2026-11-10）：让真实领域「直接从一级开始」。
 *
 * 背景：用户数据里常把整库标签都挂在一个公共前缀下（如 `高亮块/编程/前端`），
 * 于是任何标签树 / 领域统计的一级都塌缩成单一「高亮块」节点。高亮块插件原先靠
 * 三套各自为政的自动猜测（MemoriaStats 单根钻入、utils/tags 60% 占比下沉、
 * academyInsights 刻意不下沉）绕开，口径互不一致。现在收敛成一个**用户可配置**的前缀列表。
 *
 * 三条铁律：
 *  1) **只影响展示，绝不改写已有标签数据**。stripBlockTagNamespaces 返回浅拷贝副本，
 *     原始 HighlightBlock 一个字段都不动；用户改配置后旧数据仍带旧前缀，也能正常读。
 *  2) **幂等**：剥过一次再剥不会变短，可在多个纯函数里重复调用而不出错。
 *  3) 配置留空 = 不剥皮（保留原始层级），方便用户随时关掉。
 *
 * 配置放在模块级，由 main.tsx 启动加载设置时 configure 一次、设置页保存时再 configure；
 * 纯函数（buildTagHierarchy / computeTopicStats / buildAcademyTagTree…）内部直接读，
 * 调用点无需逐个传参。变更通过订阅通知视图重绘，不依赖 Obsidian 事件总线。
 */
import type { HighlightBlock } from '../types.ts'

/** 默认与用户现有数据一致：`高亮块/xxx` 的前缀 */
export const DEFAULT_TAG_NAMESPACE_ROOTS: string[] = ['高亮块']

let roots: string[] = [...DEFAULT_TAG_NAMESPACE_ROOTS]
const listeners = new Set<() => void>()

/** 逗号分隔输入或任意脏值都收敛成去重、去空白、去首尾斜杠的一级前缀数组 */
export function normalizeTagRoots(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_TAG_NAMESPACE_ROOTS]
  const seen = new Set<string>()
  const out: string[] = []
  raw.forEach(x => {
    if (typeof x !== 'string') return
    const v = x.trim().replace(/^#/, '').replace(/^\/+|\/+$/g, '').trim()
    if (v && !seen.has(v)) { seen.add(v); out.push(v) }
  })
  return out
}

/** 把逗号分隔的字符串解析成配置数组（设置页用） */
export function parseTagRootsInput(input: string): string[] {
  return normalizeTagRoots(String(input || '').split(','))
}

export function configureTagNamespaces(raw: unknown): void {
  const next = normalizeTagRoots(raw)
  const unchanged = next.length === roots.length && next.every((v, i) => v === roots[i])
  roots = next
  if (!unchanged) listeners.forEach(fn => fn())
}

export function getTagNamespaceRoots(): string[] { return [...roots] }

/** 订阅配置变更，返回取消订阅函数（React useEffect 直接 return 即可） */
export function onTagNamespaceChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function resetTagNamespacesForTest(): void {
  roots = [...DEFAULT_TAG_NAMESPACE_ROOTS]
}

/**
 * 剥掉一层命名空间前缀，幂等。只匹配第一段，配置可多根。
 * `高亮块/编程/前端` → `编程/前端`；`编程/前端` → `编程/前端`；`高亮块` → `高亮块`（无子级不剥）。
 */
export function stripTagNamespace(tagPath: string, configured: string[] = roots): string {
  const parts = String(tagPath || '').split('/').map(p => p.trim()).filter(Boolean)
  if (parts.length < 2 || configured.length === 0) return parts.join('/')
  return configured.includes(parts[0]) ? parts.slice(1).join('/') : parts.join('/')
}

/**
 * 生成「视图用」块副本：只改 tags，其它字段原样引用。
 * 没有变化时不复制（返回原数组），避免全量对象分配。
 */
export function stripBlockTagNamespaces(
  blocks: HighlightBlock[],
  configured: string[] = roots,
): HighlightBlock[] {
  if (configured.length === 0) return blocks
  let changed = false
  const out = blocks.map(b => {
    const tags = b.tags || []
    if (tags.length === 0) return b
    const next = tags.map(t => stripTagNamespace(t, configured)).filter(Boolean)
    const diff = next.length !== tags.length || next.some((t, i) => t !== tags[i])
    if (!diff) return b
    changed = true
    return { ...b, tags: next }
  })
  return changed ? out : blocks
}
