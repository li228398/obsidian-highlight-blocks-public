// 解析 CSS 位置字符串，提取 top/left/right/bottom（从 ThemeManagementPanel 抽出，纯函数零依赖）
export function parsePosStyle(styleStr: string): Record<string, string> {
  const result: Record<string, string> = {}
  if (!styleStr) return result
  const props = ['top', 'left', 'right', 'bottom']
  for (const prop of props) {
    const match = styleStr.match(new RegExp(`${prop}:\\s*([^;]+)`))
    if (match) result[prop] = match[1]
  }
  return result
}
