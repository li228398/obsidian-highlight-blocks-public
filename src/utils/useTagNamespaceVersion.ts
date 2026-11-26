import { useEffect, useState } from 'react'
import { onTagNamespaceChange } from '../core/tagNamespace'

/**
 * 订阅「命名空间标签根」配置变更，返回递增版本号。
 * 视图把版本号放进 useMemo 依赖或 key，就能在设置页改完即时重绘，
 * 而不必给每个纯函数逐个传配置（配置在 core/tagNamespace 模块级统一读取）。
 */
export function useTagNamespaceVersion(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => onTagNamespaceChange(() => setVersion(v => v + 1)), [])
  return version
}
