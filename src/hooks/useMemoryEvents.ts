// 共享 hook：从记忆服务读取全部互动事件（async），供用户画像/战线复用。
// 组件卸载后不再写入 state，避免内存泄漏与告警。
import { useEffect, useState } from 'react'
import { getMemoryService } from '../services/memoryService'
import { MemoryLogEntry } from '../core/memoryLog'

export function useMemoryEvents(): MemoryLogEntry[] {
  const [events, setEvents] = useState<MemoryLogEntry[]>([])
  useEffect(() => {
    let alive = true
    const svc = getMemoryService()
    if (!svc) {
      setEvents([])
      return
    }
    svc.loadEntries()
      .then((e) => { if (alive) setEvents(e) })
      .catch(() => { if (alive) setEvents([]) })
    return () => { alive = false }
  }, [])
  return events
}
