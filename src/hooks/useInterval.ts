import { useEffect, useRef } from 'react'

/**
 * 通用定时轮询 hook：以固定间隔反复执行回调，组件卸载或 enabled=false 时自动清理。
 * 用 ref 持有最新回调，避免把回调列入依赖导致重复挂载定时器。
 */
export function useInterval(callback: () => void, intervalMs: number, enabled = true) {
  const savedCallback = useRef(callback)

  useEffect(() => {
    savedCallback.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => savedCallback.current(), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs, enabled])
}
