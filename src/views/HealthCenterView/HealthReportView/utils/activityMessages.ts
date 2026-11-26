import { HighlightBlock } from '../../../../types.ts'
import { countCharacters } from '../../../../utils/helpers.ts'
import { TIME } from '../../../../constants.ts'
import { hasUserTitle } from '../../../../core/blockTitle'

export interface ActivityContext {
  block: HighlightBlock
  eventType: 'create' | 'update' | 'rate' | 'tag' | 'review'
  communityName?: string
}

export const generateActivityMessage = (ctx: ActivityContext): { icon: string; content: string } => {
  const { block, eventType } = ctx
  const title = block.title || '无名居民'
  const wordCount = countCharacters(block.content || '')
  const tagCount = (block.tags || []).length
  const updateCount = block.updateCount || 0
  const rating = (block as any).userRating
  const hasTitle = hasUserTitle(block)
  const hasTheme = !!block.theme
  const ageDays = Math.floor((Date.now() - (block.createdAt || Date.now())) / TIME.MS_PER_DAY)

  switch (eventType) {
    case 'create': {
      const features: string[] = []
      if (wordCount > 200) features.push(`带来${wordCount}字的丰富内容`)
      else if (wordCount > 50) features.push(`${wordCount}字的内容`)
      else features.push(`${wordCount}字的简短笔记`)
      
      if (tagCount > 0) features.push(`${tagCount}个标签`)
      if (hasTitle) features.push('自带标题')
      if (hasTheme) features.push(`加入"${block.theme}"社区`)

      const detail = features.slice(0, 3).join('，')
      return {
        icon: '🏠',
        content: `居民"${title}"入住小镇，${detail}`
      }
    }

    case 'update': {
      const improvements: string[] = []
      if (updateCount === 1) improvements.push('首次更新内容')
      else if (updateCount >= 5) improvements.push(`第${updateCount}次精心修订`)
      else improvements.push(`第${updateCount}次更新`)
      
      if (wordCount > 200) improvements.push('内容充实')
      if (tagCount >= 3) improvements.push('标签完善')

      return {
        icon: '✏️',
        content: `居民"${title}"${improvements.join('，')}`
      }
    }

    case 'rate': {
      if (rating === 3) {
        return {
          icon: '👑',
          content: `居民"${title}"荣获3星优质评价${tagCount >= 3 ? '，标签体系完善' : ''}`
        }
      }
      return {
        icon: '⭐',
        content: `居民"${title}"获得${rating}星评价`
      }
    }

    case 'tag': {
      const tagList = (block.tags || []).slice(0, 3).map(t => `#${t}`).join(' ')
      const more = tagCount > 3 ? `等${tagCount}个` : ''
      return {
        icon: '🏷️',
        content: `居民"${title}"标记了${tagList}${more}，共${tagCount}个兴趣方向`
      }
    }

    case 'review': {
      const reviewCount = (block as any).reviewCount || 0
      if (reviewCount >= 5) {
        return {
          icon: '🍎',
          content: `居民"${title}"完成第${reviewCount}次复习，记忆已结果实`
        }
      }
      if (reviewCount >= 3) {
        return {
          icon: '🌸',
          content: `居民"${title}"完成第${reviewCount}次复习，正在开花`
        }
      }
      return {
        icon: '🌿',
        content: `居民"${title}"完成第${reviewCount}次复习，茁壮成长`
      }
    }

    default:
      return { icon: '📝', content: `居民"${title}"有了新动态` }
  }
}

export interface GrowthPathContext {
  residentTags: string[]
  allTags: Array<{ tag: string; count: number; parentTag?: string }>
  communityName?: string
}

export interface GrowthRecommendation {
  tag: string
  reason: string
  count: number
  isParent: boolean
}

export const generateGrowthRecommendations = (ctx: GrowthPathContext): GrowthRecommendation[] => {
  const { residentTags, allTags } = ctx
  const residentTagSet = new Set(residentTags)
  const recommendations: GrowthRecommendation[] = []

  const residentParents = new Set(
    residentTags.map(t => t.split('/')[0])
  )

  allTags.forEach(({ tag, count, parentTag }) => {
    if (residentTagSet.has(tag)) return

    const tagParent = tag.split('/')[0]
    if (residentParents.has(tagParent) && count >= 2) {
      const parentTagStr = parentTag || tagParent
      recommendations.push({
        tag,
        reason: `你已有 #${parentTagStr} 方向，可延伸至 #${tag}`,
        count,
        isParent: false
      })
    }
  })

  recommendations.sort((a, b) => b.count - a.count)

  return recommendations.slice(0, 5)
}