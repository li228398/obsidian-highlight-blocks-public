import { HighlightBlock } from '../../../../types.ts'

/**
 * 门牌编址：把居民映射为「沙龙地址」式的户籍门牌。
 * 主题化、纯风味，不引入任何复习/卡片记忆相关概念。
 *
 * 地址形态：`<街区名>区 · 第<巷>巷 · <号>号`
 *  - 街区名：由社区名(theme)确定性哈希映射到一组优雅的法式沙龙街名（不随机，稳定）。
 *  - 巷：社区内每 10 户编为一条巷（基于稳定排序后的序号）。
 *  - 号：居民在其社区内的稳定排序序号（1-based）。
 *
 * 排序稳定性：createdAt 升序，id 升序兜底，保证同一居民每次渲染得到同一门牌。
 */

// 优雅的法式沙龙 / 街区命名，契合洛可可与「沙龙请柬地址」美学
const STREET_NAMES = [
  '香榭丽舍', '凡尔赛', '枫丹白露', '蒙马特', '里昂',
  '波尔多', '普罗旺斯', '塞纳', '卢浮', '玛黑',
  '杜乐丽', '圣日耳曼', '拉雪兹', '维瓦尔第', '莫里哀',
  '拉罗谢尔', '亚维农', '第戎', '卡昂', '贝桑松',
]

function hashString(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h)
}

export interface DoorPlate {
  /** 社区名（theme），无主题时归为「日常」 */
  community: string
  /** 街区（街道）名 */
  district: string
  /** 巷号（1-based） */
  lane: number
  /** 门牌号（社区内序号，1-based） */
  number: number
  /** 该居民在社区中的 0-based 索引 */
  indexInCommunity: number
  /** 完整地址文案 */
  fullAddress: string
}

export function getCommunityKey(block: HighlightBlock): string {
  return (block.theme || '').trim() || '日常'
}

/** 取某社区（按 theme）的所有居民，按 createdAt→id 稳定排序后的副本。 */
function getSortedCommunity(resident: HighlightBlock, allBlocks: HighlightBlock[]): HighlightBlock[] {
  const key = getCommunityKey(resident)
  return [...(allBlocks || [])]
    .filter(b => getCommunityKey(b) === key)
    .sort((a, b) => {
      const ta = a.createdAt || 0
      const tb = b.createdAt || 0
      if (ta !== tb) return ta - tb
      return (a.id || '').localeCompare(b.id || '')
    })
}

/** 由社区名确定性映射到一个优雅的法式沙龙街区名（与门牌编址共用同一份街名表）。 */
export function communityDistrictName(name: string): string {
  return STREET_NAMES[hashString(name || '日常') % STREET_NAMES.length]
}

export function generateDoorPlate(
  resident: HighlightBlock,
  allBlocks: HighlightBlock[]
): DoorPlate {
  const community = getCommunityKey(resident)
  const sorted = getSortedCommunity(resident, allBlocks)
  const idx = sorted.findIndex(b => b.id === resident.id)
  const safeIdx = idx < 0 ? sorted.length : idx // 不在列表中（理论上不会）则置于末尾
  const number = safeIdx + 1
  const lane = Math.floor(safeIdx / 10) + 1
  const district = STREET_NAMES[hashString(community) % STREET_NAMES.length]
  const fullAddress = `${district}区 · 第${lane}巷 · ${number}号`
  return { community, district, lane, number, indexInCommunity: safeIdx, fullAddress }
}
