/**
 * 双指缩放的纯计算（从 StarMapCanvas 抽出来，便于单测锁行为）。
 *
 * 铁律：**始终基于「按下瞬间的基准视图」一次算出目标**，不做增量累乘。
 * 旧实现每帧读渲染闭包里的 view 再乘一次，误差会指数累积 —— 表现就是「两指一捏，图飞了」。
 */
export interface PinchInput {
  /** 双指按下瞬间的视图 [x, y, w, h] */
  base: [number, number, number, number]
  /** 双指按下瞬间的距离 */
  baseDist: number
  /** 双指按下瞬间的中点（客户端坐标） */
  baseCx: number
  baseCy: number
  /** 当前双指距离与中点 */
  dist: number
  cx: number
  cy: number
  rect: { left: number; top: number; width: number; height: number }
  maxViewW: number
  minViewW?: number
}

export function computePinchView(i: PinchInput): [number, number, number, number] {
  const { base, rect } = i
  const rw = Math.max(1, rect.width)
  const rh = Math.max(1, rect.height)
  const dist = Math.max(1, i.dist)
  const baseW = Math.max(1, base[2])
  const ratio = baseW > 0 ? base[3] / baseW : 1

  const minW = i.minViewW ?? 160
  const nw = Math.max(minW, Math.min(i.maxViewW, baseW * (i.baseDist / dist)))
  const nh = nw * ratio

  // 基准中点在图坐标里的位置：缩放全过程保持不变，只跟随手指中点平移
  const bx = (i.baseCx - rect.left) * (baseW / rw) + base[0]
  const by = (i.baseCy - rect.top) * (base[3] / rh) + base[1]

  return [
    bx - (i.cx - rect.left) * (nw / rw),
    by - (i.cy - rect.top) * (nh / rh),
    nw,
    nh,
  ]
}
