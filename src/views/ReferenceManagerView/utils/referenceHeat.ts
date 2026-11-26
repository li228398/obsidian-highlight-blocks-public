// 引用热度计算（从 ReferenceManagerView 抽出，纯函数零依赖）
const HEAT_CAP = 10

export function computeBlockHeat(refCount: number): number {
  if (refCount <= 0) return 0
  return Math.min(100, Math.round((refCount / HEAT_CAP) * 100))
}

// 分级配色：灰(未引用) / 绿(少量) / 黄(中等) / 红(高频)
export function getHeatColor(heat: number): string {
  if (heat <= 0) return '#6b7280'
  if (heat <= 40) return '#7fae6b'
  if (heat <= 70) return '#c79a3a'
  return '#d98c8c'
}
