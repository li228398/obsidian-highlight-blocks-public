import React, { useRef, useMemo, useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { GroupItem } from '../hooks/useVirtualScroll'

interface GroupedVirtualScrollProps<T> {
  groups: GroupItem<T>[]
  itemHeight: number
  groupHeaderHeight: number
  renderItem: (item: T, index: number) => React.ReactNode
  renderGroupHeader: (group: string, itemCount: number) => React.ReactNode
  containerHeight?: number
  getItemKey?: (item: T) => string
  overscan?: number
  /**
   * 语义变化标记（搜索词 / 排序 / 筛选）。变化时把内部滚动位置归零。
   *
   * 为什么必须有：滚动容器在组件内部，父级拿不到；过滤后行数变少而 scrollTop 还停在
   * 旧位置时，可视窗口会落到列表尾部之外 → `visibleContent` 为空 → 整块 return null，
   * 表现就是「搜索后一片空白」（HZ-18）。
   */
  resetKey?: string | number
}

interface FlatEntry<T> {
  type: 'header' | 'item'
  group?: string
  item?: T
  originalIndex: number
  key: string
}

/**
 * 单条目测量容器：用 useLayoutEffect + ResizeObserver 在渲染前量出真实高度，
 * 通过 onMeasure 上报给父级高度缓存。display:flow-root 防止子元素 margin 塌陷到容器外，
 * 保证测量高度包含卡片间距，使虚拟列表的 offsetTop / totalHeight 准确，消除滚动跳动。
 */
function MeasuredRow({ vtype, vkey, onMeasure, children }: {
  vtype: 'header' | 'item'
  vkey: string
  onMeasure: (vtype: 'header' | 'item', vkey: string, h: number) => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const report = () => {
      const h = el.getBoundingClientRect().height
      if (h > 0) onMeasure(vtype, vkey, h)
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [vtype, vkey, onMeasure])
  return <div ref={ref} style={{ width: '100%', display: 'flow-root' }}>{children}</div>
}

export function GroupedVirtualScroll<T>({
  groups,
  itemHeight,
  groupHeaderHeight,
  renderItem,
  renderGroupHeader,
  containerHeight = 600,
  getItemKey,
  overscan = 6,
  resetKey,
}: GroupedVirtualScrollProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const heightsRef = useRef<{ items: Map<string, number>; headers: Map<string, number> }>({
    items: new Map(),
    headers: new Map(),
  })
  const [scrollTop, setScrollTop] = useState(0)
  const [containerActualHeight, setContainerActualHeight] = useState(containerHeight)
  const [version, setVersion] = useState(0)

  const handleMeasure = useCallback((vtype: 'header' | 'item', vkey: string, h: number) => {
    const map = vtype === 'header' ? heightsRef.current.headers : heightsRef.current.items
    const prev = map.get(vkey)
    if (prev === undefined || Math.abs(prev - h) > 0.5) {
      map.set(vkey, h)
      setVersion(v => v + 1)
    }
  }, [])

  const flat = useMemo<FlatEntry<T>[]>(() => {
    const result: FlatEntry<T>[] = []
    let index = 0
    groups.forEach(group => {
      result.push({ type: 'header', group: group.group, originalIndex: index, key: `h:${group.group}` })
      index++
      group.items.forEach(item => {
        const key = getItemKey ? getItemKey(item) : `i:${index}`
        result.push({ type: 'item', group: group.group, item, originalIndex: index, key })
        index++
      })
    })
    return result
  }, [groups, getItemKey])

  // 基于实测高度累加出每个条目的起始偏移；未测过的条目回退到 itemHeight / groupHeaderHeight 估计。
  const { prefix, totalHeight } = useMemo(() => {
    const prefix = new Array(flat.length + 1)
    prefix[0] = 0
    for (let i = 0; i < flat.length; i++) {
      const f = flat[i]
      const h = f.type === 'header'
        ? (heightsRef.current.headers.get(`h:${f.group}`) ?? groupHeaderHeight)
        : (heightsRef.current.items.get(f.key) ?? itemHeight)
      prefix[i + 1] = prefix[i] + h
    }
    return { prefix, totalHeight: prefix[flat.length] }
  }, [flat, version, itemHeight, groupHeaderHeight])

  // 二分定位可视窗口起点，向下累加直到超过视口底部，首尾各加 overscan 缓冲。
  const { startOverscan, visibleContent, offsetTop } = useMemo(() => {
    if (flat.length === 0) return { startOverscan: 0, visibleContent: [] as FlatEntry<T>[], offsetTop: 0 }
    let lo = 0, hi = flat.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (prefix[mid] <= scrollTop) lo = mid
      else hi = mid - 1
    }
    const start = lo
    const startOverscan = Math.max(0, start - overscan)
    const bottom = scrollTop + containerActualHeight
    let end = start
    while (end < flat.length && prefix[end] < bottom) end++
    const endOverscan = Math.min(flat.length, end + overscan)
    return { startOverscan, visibleContent: flat.slice(startOverscan, endOverscan), offsetTop: prefix[startOverscan] }
  }, [flat, prefix, scrollTop, containerActualHeight, overscan])

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    setScrollTop(el.scrollTop)
    setContainerActualHeight(el.clientHeight)
  }, [])

  // 搜索/排序/筛选变化 → 回到顶部，避免停在旧位置导致「搜索后空白」。
  useEffect(() => {
    if (resetKey === undefined) return
    const el = containerRef.current
    if (!el) return
    if (el.scrollTop !== 0) el.scrollTop = 0
    setScrollTop(0)
  }, [resetKey])

  // 兜底：总高度变短（列表变短）而 scrollTop 超出新底部时，钳回可滚动范围。
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const max = Math.max(0, totalHeight - el.clientHeight)
    if (el.scrollTop > max) {
      el.scrollTop = max
      setScrollTop(max)
    }
  }, [totalHeight])

  // 测量容器真实高度（含首帧），避免默认 600 偏差。
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setContainerActualHeight(el.clientHeight)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (visibleContent.length === 0) return null

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      style={{ height: '100%', overflowY: 'auto', position: 'relative' }}
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div style={{ position: 'absolute', top: offsetTop, left: 0, right: 0 }}>
          {visibleContent.map((entry, localIdx) => (
            <MeasuredRow
              key={entry.originalIndex}
              vtype={entry.type}
              vkey={entry.type === 'header' ? `h:${entry.group}` : entry.key}
              onMeasure={handleMeasure}
            >
              {entry.type === 'header' && entry.group && (
                renderGroupHeader(entry.group, groups.find(g => g.group === entry.group)?.items.length || 0)
              )}
              {entry.type === 'item' && entry.item && (
                renderItem(entry.item, startOverscan + localIdx)
              )}
            </MeasuredRow>
          ))}
        </div>
      </div>
    </div>
  )
}
