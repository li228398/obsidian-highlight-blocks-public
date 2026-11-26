import { useMemo } from 'react';
import { getThemeColor } from '../utils/helpers';
import type { ThemeConfig } from '../types';

/**
 * 带缓存的 getThemeColor — 避免在渲染循环中重复计算
 * 
 * @example
 * const color = useThemeColor(block.theme, themes, tagColors);
 */
export function useThemeColor(
  theme: string | undefined,
  themes?: { name: string; color: string }[],
  tagColors?: Record<string, string>
): string {
  return useMemo(() => getThemeColor(theme ?? '', themes, tagColors), [theme, themes, tagColors]);
}
