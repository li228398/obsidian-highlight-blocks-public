import { useEffect, useState } from 'react'

type Sub = (d: Date) => void

// 模块级共享订阅者：整个小镇视图只保留一个 1 秒定时器，
// 避免 ActivityStream 与 TownHeader 各自开启定时器互相竞争、反复重渲染（#14）
const subscribers = new Set<Sub>()
let timer: ReturnType<typeof setInterval> | null = null

function ensureTimer() {
  if (timer != null) return
  timer = setInterval(() => {
    const now = new Date()
    subscribers.forEach(s => s(now))
  }, 1000)
}

function stopTimerIfIdle() {
  if (subscribers.size === 0 && timer != null) {
    clearInterval(timer)
    timer = null
  }
}

export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const sub: Sub = d => setNow(d)
    subscribers.add(sub)
    ensureTimer()
    return () => {
      subscribers.delete(sub)
      stopTimerIfIdle()
    }
  }, [])
  return now
}
