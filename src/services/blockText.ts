import { HighlightBlock } from '../types'

/**
 * services/blockText.ts
 * 块相关纯文本生成逻辑（阶段3 从 main.tsx 下沉）。
 * 纯函数：仅依赖入参，无 Obsidian / plugin 实例依赖。
 */

/** 生成「退休/告别」文案（谷仓休眠/堆肥时给块居民的一句告别语） */
export function generateFarewellMessage(block: HighlightBlock): string {
  const ageDays = Math.floor((Date.now() - block.createdAt) / (86400000));

  if (block.userRating === 3) {
    return `在小镇住了${ageDays}天，感谢镇长给我的3星评价。虽然要离开了，但这段时光很美好！再见～`;
  }

  const refCount = block.referenceCount || 0;
  if (refCount >= 5) {
    return `被引用了${refCount}次，认识了很多朋友。天下没有不散的筵席，祝大家一切顺利！`;
  }

  if (block.theme) {
    return `在"${block.theme}"社区度过了愉快的时光，这里的邻居们都很友善。有缘再见！`;
  }

  if (ageDays < 7) {
    return `刚来小镇不久就要离开了，有点遗憾。希望以后有机会再回来看看！`;
  }

  return `在小镇生活了${ageDays}天，现在要离开了。祝小镇越来越好！`;
}
