import { HighlightBlock } from '../../../types.ts'
import { CacheData, CommunityData, HealthMetrics, SimilarityGroup } from './types'
import { countCharacters } from '../../../utils/helpers.ts'
import { textSimilarity } from '../../../utils/similarity.ts'
import { generateResidentMessage, ResidentMessageContext } from './utils/residentMessages'
import { getSeasonGreeting, getSeasonActivity } from './utils/season'
import { safeTheme } from '../../../core/schemaGuards.ts'
export const getResidentMessage = (block: HighlightBlock, metrics: HealthMetrics, previousMetrics?: HealthMetrics | null): string => {
  const ageDays = Math.floor((Date.now() - (block.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
  const wordCount = countCharacters(block.content || '')
  const tagCount = block.tags?.length || 0
  const updateCount = block.updateCount || 0

  const context: ResidentMessageContext = {
    ageDays,
    wordCount,
    tagCount,
    updateCount,
    healthScore: metrics.healthScore,
    completenessScore: metrics.completenessScore,
    referenceCount: metrics.referenceCount,
    ratingScore: metrics.ratingScore,
    tags: block.tags || [],
    hasTheme: !!safeTheme(block).trim(),
    isNew: ageDays < 7,
    isAging: ageDays > 90,
    isOverdue: metrics.healthScore < 50,
    isFat: wordCount > 500,
    isThin: wordCount < 20,
    isIncomplete: metrics.completenessScore < 50,
    isLonely: metrics.referenceCount === 0,
    isPopular: metrics.referenceCount >= 3,
    isExcellent: metrics.ratingScore === 100 || metrics.healthScore >= 95
  }

  return generateResidentMessage(context, previousMetrics?.healthScore)
}

// 7.4 小镇动态话术（数据驱动，扩展至20+条）
/** 归一化缓存：防御脏缓存 / 迁移不全导致 healthSnapshots 等字段为 undefined 而 render 崩溃。
 *  同时作为 setCache 主路径的安全网（generateCache 在异常数据下若漏字段也不会崩）。 */
export const normalizeCache = (raw: CacheData): CacheData => ({
  ...raw,
  healthSnapshots: raw.healthSnapshots ?? [],
  communities: raw.communities ?? [],
  distressedResidents: raw.distressedResidents ?? [],
  honorWall: raw.honorWall ?? [],
  similarityGroups: raw.similarityGroups ?? [],
  tenderMode: raw.tenderMode ?? false,
  population: raw.population ?? 0,
  communityCount: raw.communityCount ?? 0,
  townAge: raw.townAge ?? 0,
  avgAge: raw.avgAge ?? 0,
  avgWordCount: raw.avgWordCount ?? 0,
  weather: raw.weather ?? 'sunny',
  overallHealth: raw.overallHealth ?? 0,
  excellentCount: raw.excellentCount ?? 0,
  agingCount: raw.agingCount ?? 0,
  fatCount: raw.fatCount ?? 0,
  homelessCount: raw.homelessCount ?? 0,
  ratedCount: raw.ratedCount ?? 0,
  unratedCount: raw.unratedCount ?? 0,
  tagCoverage: raw.tagCoverage ?? 0,
  ratingAvg: raw.ratingAvg ?? 0,
  completeness: raw.completeness ?? 0,
  updateScore: raw.updateScore ?? 0,
})

export const createEmptyCache = (): CacheData => ({
  lastUpdated: Date.now(),
  overallHealth: 0,
  population: 0,
  communityCount: 0,
  townAge: 0,
  weather: 'sunny',
  avgAge: 0,
  avgWordCount: 0,
  completeness: 0,
  updateScore: 0,
  tagCoverage: 0,
  ratingAvg: 0,
  ratedCount: 0,
  unratedCount: 0,
  excellentCount: 0,
  homelessCount: 0,
  agingCount: 0,
  fatCount: 0,
  communities: [],
  distressedResidents: [],
  honorWall: [],
  healthSnapshots: [],
  similarityGroups: [],
  tenderMode: false,
})

export const getTownNews = (rawCache: CacheData | null): string[] => {
  if (!rawCache) return []
  const cache = normalizeCache(rawCache)
  const news: string[] = []
  const pop = cache.population
  const lastSnapshot = cache.healthSnapshots.length >= 2 ? cache.healthSnapshots[cache.healthSnapshots.length - 2] : null
  const currentSnapshot = cache.healthSnapshots.length >= 1 ? cache.healthSnapshots[cache.healthSnapshots.length - 1] : null
  const secondLastSnapshot = cache.healthSnapshots.length >= 3 ? cache.healthSnapshots[cache.healthSnapshots.length - 3] : null
  
  const getTownVibe = () => {
    if (cache.overallHealth >= 90) return '繁荣昌盛'
    if (cache.overallHealth >= 70) return '生机勃勃'
    if (cache.overallHealth >= 50) return '平和安宁'
    if (cache.overallHealth >= 30) return '略显沉寂'
    return '需要关怀'
  }
  
  // 人口变化
  if (currentSnapshot && lastSnapshot) {
    const popDiff = currentSnapshot.population - (lastSnapshot.population || pop)
    if (popDiff >= 10) news.push(`🏠 ${getSeasonGreeting()}，本周${popDiff}位新居民入住小镇，小镇更加${getTownVibe()}了！`)
    else if (popDiff >= 5) news.push(`🏘️ ${getSeasonGreeting()}，本周新增${popDiff}位居民，小镇越来越热闹，${getTownVibe()}！`)
    else if (popDiff > 0) news.push(`🌱 ${getSeasonGreeting()}，本周有${popDiff}位新居民加入，小镇又添新面孔。`)
    else if (popDiff === 0 && lastSnapshot.population > 0) news.push(`📊 ${getSeasonGreeting()}，小镇人口保持稳定，${getTownVibe()}。`)
    else if (popDiff < 0) news.push(`📉 ${getSeasonGreeting()}，本周减少${Math.abs(popDiff)}位居民，可能有人去追寻新的梦想了。`)
  }

  const totalDeparted = cache.communities.reduce((sum, c) => sum + (c.departedCount || 0), 0);
  if (totalDeparted > 0) {
    if (totalDeparted >= 5) news.push(`🚪 ${getSeasonGreeting()}，本周有${totalDeparted}位居民搬离小镇，希望他们在别处一切安好，${getTownVibe()}。`);
    else if (totalDeparted >= 3) news.push(`📉 ${getSeasonGreeting()}，本周${totalDeparted}位居民离开了小镇，人口略有减少，${getTownVibe()}。`);
    else news.push(`👋 ${getSeasonGreeting()}，本周有${totalDeparted}位居民选择离开，祝他们一路顺风，${getTownVibe()}。`);
  }
  
  const totalNewborn = cache.communities.reduce((sum, c) => sum + (c.newbornCount || 0), 0);
  if (totalDeparted > totalNewborn && totalDeparted > 0) {
    news.push(`⚠️ ${getSeasonGreeting()}，本周搬离人数(${totalDeparted})超过新增人数(${totalNewborn})，需要关注社区稳定性，${getTownVibe()}。`);
  }
  
  // 心情值变化
  if (currentSnapshot && lastSnapshot) {
    const healthDiff = currentSnapshot.overallHealth - (lastSnapshot.overallHealth || cache.overallHealth)
    if (healthDiff >= 5) news.push(`💖 ${getSeasonGreeting()}，小镇平均心情值提升${healthDiff}分，大家心情都变好了，${getTownVibe()}！`)
    else if (healthDiff >= 3) news.push(`📈 ${getSeasonGreeting()}，心情值提升${healthDiff}分，稳步向好，${getTownVibe()}。`)
    else if (healthDiff <= -5) news.push(`📉 ${getSeasonGreeting()}，本周心情值平均下降${Math.abs(healthDiff)}分，${getTownVibe()}，需要关注。`)
    else if (healthDiff < 0) news.push(`⚠️ ${getSeasonGreeting()}，心情值微降${Math.abs(healthDiff)}分，${getTownVibe()}，请留意居民状态。`)

    if (currentSnapshot.overallHealth >= 90 && (lastSnapshot.overallHealth || 0) < 90) {
      news.push(`🎉 ${getSeasonGreeting()}，小镇心情值突破90大关！居民们心情都很棒，${getTownVibe()}！`)
    }
    
    if (secondLastSnapshot && secondLastSnapshot.population === lastSnapshot.population && lastSnapshot.population === currentSnapshot.population) {
      news.push(`😴 ${getSeasonGreeting()}，连续3次体检人口不变，小镇有点安静了，${getTownVibe()}。`)
    }
  }
  
  // 首位明星居民诞生
  if (cache.excellentCount === 1) {
    news.push(`👑 ${getSeasonGreeting()}，首位明星居民诞生！小镇迎来了第一个3分优质居民，${getTownVibe()}！`)
  } else if (cache.excellentCount > 0) {
    news.push(`⭐ ${getSeasonGreeting()}，${cache.excellentCount}位居民被评为优质居民，${getTownVibe()}，鼓掌！`)
  }
  
  // 有居民逆袭到3分（需3次以上体检+人口有变化，避免新镇首次体检假阳性）
  if (lastSnapshot && secondLastSnapshot && cache.excellentCount >= 2 && lastSnapshot.population !== currentSnapshot?.population) {
    news.push(`🚀 ${getSeasonGreeting()}，有居民从1分逆袭到3分！努力终有回报，${getTownVibe()}～`)
  }

  // 最差社区改善
  if (cache.communities.length >= 2) {
    const sortedByHealth = [...cache.communities].sort((a, b) => b.avgHealth - a.avgHealth)
    const worst = sortedByHealth[sortedByHealth.length - 1]
    const secondWorst = sortedByHealth.length > 1 ? sortedByHealth[sortedByHealth.length - 2] : null
    if (worst && secondWorst && worst.avgHealth >= secondWorst.avgHealth) {
      news.push(`🌟 ${getSeasonGreeting()}，最差社区"${worst.name}"心情值追上了倒数第二，${getTownVibe()}，进步明显！`)
    }
  }

  // 老龄化预警
  if (cache.agingCount > 0) {
    const agingRatio = cache.population > 0 ? Math.round((cache.agingCount / cache.population) * 100) : 0
    if (agingRatio >= 20) news.push(`👴 ${getSeasonGreeting()}，老龄化占比${agingRatio}%，${cache.agingCount}位居民超过90天，${getTownVibe()}，建议安排归档。`)
    else news.push(`👴 ${getSeasonGreeting()}，有${cache.agingCount}位居民年龄超过90天，${getTownVibe()}，建议关注。`)
  }
  
  // 字数偏多问题
  if (cache.fatCount > 0) {
    const fatRatio = cache.population > 0 ? Math.round((cache.fatCount / cache.population) * 100) : 0
    if (fatRatio >= 30) news.push(`📏 ${getSeasonGreeting()}，字数偏多率${fatRatio}%偏高，${cache.fatCount}位居民需要精简内容，${getTownVibe()}。`)
    else news.push(`📏 ${getSeasonGreeting()}，有${cache.fatCount}位居民需要精简内容，${getTownVibe()}。`)
  }
  
  // 无家可归
  if (cache.homelessCount > 0) {
    const homelessRatio = cache.population > 0 ? Math.round((cache.homelessCount / cache.population) * 100) : 0
    if (homelessRatio >= 15) news.push(`🏚️ ${getSeasonGreeting()}，无家可归居民占比${homelessRatio}%，${getTownVibe()}，建议尽快分配合适的社区。`)
    else news.push(`🏚️ ${getSeasonGreeting()}，有${cache.homelessCount}位居民无家可归，${getTownVibe()}，需要分配社区。`)
  }
  
  // 评分统计
  if (cache.ratedCount > 0) {
    const ratedRatio = cache.population > 0 ? Math.round((cache.ratedCount / cache.population) * 100) : 0
    if (ratedRatio >= 80) news.push(`📝 ${getSeasonGreeting()}，评分覆盖率${ratedRatio}%，几乎每位居民都得到了你的评价，${getTownVibe()}！`)
    else if (ratedRatio >= 50) news.push(`📝 ${getSeasonGreeting()}，已有${cache.ratedCount}位居民获得了评分，感谢您的反馈，${getTownVibe()}！`)
    else news.push(`📝 ${getSeasonGreeting()}，${cache.ratedCount}位居民已评分，还有${cache.unratedCount}位等待评价，${getTownVibe()}。`)
  } else {
    news.push(`📭 ${getSeasonGreeting()}，暂无居民获得评分，${getTownVibe()}，快去给居民们打分吧！`)
  }
  
  // 社区心情值
  if (cache.communities.length > 0) {
    const avgCommunityHealth = Math.round(cache.communities.reduce((sum, c) => sum + c.avgHealth, 0) / cache.communities.length)
    if (avgCommunityHealth >= 80) news.push(`🌿 ${getSeasonGreeting()}，所有社区平均心情值${avgCommunityHealth}，绿色小镇名副其实，${getTownVibe()}！`)
  }
  
  // 新生儿
  if (totalNewborn > 0) {
    news.push(`🍼 ${getSeasonGreeting()}，本周迎来了${totalNewborn}位新生居民，${getTownVibe()}，好好培养！`)
  }

  // 标签覆盖率
  if (cache.tagCoverage >= 90) {
    news.push(`🏷️ ${getSeasonGreeting()}，标签覆盖率${cache.tagCoverage}%，居民档案日趋完善，${getTownVibe()}。`)
  } else if (cache.tagCoverage < 50) {
    news.push(`🏷️ ${getSeasonGreeting()}，标签覆盖率仅${cache.tagCoverage}%，许多居民还缺少兴趣标签，${getTownVibe()}。`)
  }
  
  // 平均评分
  if (cache.ratingAvg >= 2.5 && cache.ratedCount > 0) {
    news.push(`⭐ ${getSeasonGreeting()}，居民平均评分${cache.ratingAvg}星，整体质量不错，${getTownVibe()}！`)
  }
  
  // 完整度
  if (cache.completeness >= 80) {
    news.push(`📋 ${getSeasonGreeting()}，居民档案完整度${cache.completeness}%，${getTownVibe()}，继续保持！`)
  }
  
  // 人口里程碑
  if (pop >= 1000) news.push(`🎯 ${getSeasonGreeting()}，小镇人口突破1000大关！已经是名副其实的大城镇了，${getTownVibe()}！`)
  else if (pop >= 500) news.push(`🏙️ ${getSeasonGreeting()}，小镇人口突破500，城镇规模初显，${getTownVibe()}！`)
  else if (pop >= 100) news.push(`🎈 ${getSeasonGreeting()}，小镇人口突破100，越来越热闹了，${getTownVibe()}！`)
  
  // 更新活跃度
  if (cache.updateScore >= 80) {
    news.push(`🔄 ${getSeasonGreeting()}，居民更新活跃度${cache.updateScore}%，大家都很勤快，${getTownVibe()}！`)
  }
  
  // 20: 兜底
  if (news.length === 0) {
    news.push('🌤️ 小镇一切安好，继续保持！')
  }
  
  // 去重并限制最多20条
  const unique = [...new Set(news)]
  return unique.slice(0, 20)
}

export const detectSimilarity = (blocks: HighlightBlock[]): SimilarityGroup[] => {
  if (blocks.length < 2) return []
  
  const groups: SimilarityGroup[] = []
  const processed = new Set<string>()
  
  for (let i = 0; i < blocks.length; i++) {
    if (processed.has(blocks[i].id || `_${i}`)) continue
    
    const current = blocks[i]
    const currentContent = current.content || ''
    if (currentContent.length < 20) continue
    
    const similarBlocks: HighlightBlock[] = [current]
    processed.add(current.id || `_${i}`)
    
    for (let j = i + 1; j < blocks.length; j++) {
      if (processed.has(blocks[j].id || `_${j}`)) continue
      
      const otherContent = blocks[j].content || ''
      if (otherContent.length < 20) continue
      
      const similarity = calculateSimilarity(currentContent, otherContent)
      if (similarity >= 60) {
        similarBlocks.push(blocks[j])
        processed.add(blocks[j].id || `_${j}`)
      }
    }
    
    if (similarBlocks.length >= 2) {
      const avgSimilarity = Math.round(similarBlocks.reduce((acc, block) => {
        return acc + calculateSimilarity(currentContent, block.content || '')
      }, 0) / (similarBlocks.length - 1))
      
      groups.push({
        similarity: avgSimilarity,
        blocks: similarBlocks
      })
    }
  }
  
  return groups.sort((a, b) => b.similarity - a.similarity)
}

// 内容相似度统一走 CJK 安全的字符 n-gram Jaccard（utils/similarity），
// 替代原词级重叠（按空白分词，中文恒为 0）；保持 0~100 标度契约
export const calculateSimilarity = (text1: string, text2: string): number => {
  return Math.round(textSimilarity(text1, text2) * 100)
}

export const getCommunityMessage = (community: CommunityData): string => {
  const pop = community.population || 1
  const agingRatio = community.agingCount / pop
  const fatRatio = community.fatCount / pop
  const noTagRatio = community.noTagCount / pop
  const excellentRatio = community.excellentCount / pop
  const activeRatio = (pop - community.neverUpdatedCount) / pop
  const neverUpdateRatio = community.neverUpdatedCount / pop
  const unratedRatio = pop > 0 ? (pop - ((community.blocks ?? []).filter(b => b.userRating != null).length || 0)) / pop : 0
  const ratedRatio = 1 - unratedRatio
  
  const getCommunityVibe = () => {
    if (community.avgHealth >= 90) return '热闹非凡'
    if (community.avgHealth >= 70) return '生机勃勃'
    if (community.avgHealth >= 50) return '平和安宁'
    if (community.avgHealth >= 30) return '略显沉寂'
    return '需要关怀'
  }
  
  const getCommunityStatus = () => {
    if (pop === 0) return '空无一人'
    if (pop === 1) return '独居一隅'
    if (pop < 5) return '邻里和睦'
    if (pop < 10) return '人气渐旺'
    if (pop < 20) return '繁荣昌盛'
    return '人山人海'
  }
  
  // getSeasonActivity 统一引用自 utils/season.ts（单一真相源）
  if (community.name === '无家可归的居民') {
    if (pop === 0) return '广场上很安静，暂时没有无家可归的居民。'
    if (pop === 1) return '广场上坐着一位居民，正在等待分配社区。'
    return `广场上有${pop}位居民聚集，他们期待着找到属于自己的家园。${getSeasonActivity()}，但他们还没有固定的住所。`
  }
  
  if (pop === 0) return `${community.name}社区${getCommunityStatus()}，等待新居民的到来。`
  if (community.avgHealth < 40) return `${community.name}社区${getCommunityVibe()}，${pop}位居民中${community.agingCount}位老龄化、${community.fatCount}位内容偏多，需要紧急关怀！`
  if (community.avgHealth < 60) return `${community.name}社区${getCommunityVibe()}，${pop}位居民整体状态一般，${getSeasonActivity()}，但需要更多关注。`
  if (agingRatio > 0.3) return `${community.name}社区${getCommunityVibe()}，${pop}位居民中有${community.agingCount}位(${Math.round(agingRatio*100)}%)年龄超过90天，岁月的痕迹需要被抚平。`
  if (fatRatio > 0.3) return `${community.name}社区${getCommunityVibe()}，${pop}位居民中有${community.fatCount}位(${Math.round(fatRatio*100)}%)内容超过500字，阅读体验需要优化。`
  if (noTagRatio > 0.2) return `${community.name}社区${getCommunityVibe()}，${pop}位居民中有${community.noTagCount}位(${Math.round(noTagRatio*100)}%)还没有兴趣标签，身份需要被定义。`
  if (excellentRatio > 0.1) return `${community.name}社区${getCommunityVibe()}，${pop}位居民中有${community.excellentCount}位(${Math.round(excellentRatio*100)}%)是优质居民，${getSeasonActivity()}，星光熠熠！`
  if (community.avgHealth > 80) return `${community.name}社区${getCommunityVibe()}，${pop}位居民整体状态极佳，${getSeasonActivity()}，是小镇的模范社区！`
  if (pop === 1) return `${community.name}社区${getCommunityStatus()}，只有一位居民在坚守，${getSeasonActivity()}，略显孤单。`
  if (community.completeness >= 100) return `${community.name}社区${getCommunityVibe()}，${pop}位居民档案全部完整，${getSeasonActivity()}，堪称完美社区！`
  if (agingRatio < 0.05 && noTagRatio < 0.05 && community.avgHealth >= 70) return `${community.name}社区${getCommunityVibe()}，${pop}位居民年轻且身份清晰，${getSeasonActivity()}，发展势头一片大好！`
  if (excellentRatio >= 0.5) return `${community.name}社区${getCommunityVibe()}，超过半数(${Math.round(excellentRatio*100)}%)居民是优质居民，${getSeasonActivity()}，人才济济！`
  if (community.newbornCount > 0) return `${community.name}社区${getCommunityVibe()}，迎来${community.newbornCount}位新生儿，${getSeasonActivity()}，新生命带来新希望！`
  if (community.departedCount > 2) return `${community.name}社区${getCommunityVibe()}，最近有${community.departedCount}位居民搬离，${getSeasonActivity()}，社区略显冷清，留下来的伙伴们要加油！`
  if (community.departedCount === 2) return `${community.name}社区${getCommunityVibe()}，两位居民离开了，${getSeasonActivity()}，希望他们在新的地方一切顺利。`
  if (community.departedCount === 1) return `${community.name}社区${getCommunityVibe()}，一位居民选择离开，${getSeasonActivity()}，祝他一路顺风。`
  if (community.completeness > 90) return `${community.name}社区${getCommunityVibe()}，居民档案完整度${community.completeness}%，${getSeasonActivity()}，管理有序！`
  if (activeRatio > 0.2) return `${community.name}社区${getCommunityVibe()}，${Math.round(activeRatio*100)}%的居民活跃，${getSeasonActivity()}，充满活力！`
  if (neverUpdateRatio > 0.3) return `${community.name}社区${getCommunityVibe()}，${Math.round(neverUpdateRatio*100)}%的居民从未被编辑过，${getSeasonActivity()}，需要唤醒他们。`
  if (unratedRatio > 0.5) return `${community.name}社区${getCommunityVibe()}，超过一半居民尚未评分，${getSeasonActivity()}，帮他们标注一下质量吧。`
  if (noTagRatio < 0.05) return `${community.name}社区${getCommunityVibe()}，几乎人人都有兴趣方向，${getSeasonActivity()}，居民身份清晰！`
  if (community.oneStarCount > 0) return `${community.name}社区${getCommunityVibe()}，有${community.oneStarCount}位居民需要改进，${getSeasonActivity()}，需要关注他们的成长。`
  if (neverUpdateRatio > 0.5) return `${community.name}社区${getCommunityVibe()}，过半数居民长期未更新，${getSeasonActivity()}，知识有陈旧风险。`
  if (activeRatio < 0.1 && pop >= 3) return `${community.name}社区${getCommunityVibe()}，活跃度只有${Math.round(activeRatio*100)}%，${getSeasonActivity()}，需要唤醒沉睡的居民。`
  if (community.completeness < 40 && pop >= 3) return `${community.name}社区${getCommunityVibe()}，居民档案完整度只有${community.completeness}%，${getSeasonActivity()}，身份认同感不足。`
  if (community.avgWordCount > 400) return `${community.name}社区${getCommunityVibe()}，居民平均字数${community.avgWordCount}字，${getSeasonActivity()}，建议适当精简。`
  if (fatRatio < 0.1 && agingRatio > 0.3) return `${community.name}社区${getCommunityVibe()}，内容精炼但老龄化突出，${getSeasonActivity()}，需要更新而非精简。`
  if (community.oneStarCount > pop * 0.3 && pop >= 3) return `${community.name}社区${getCommunityVibe()}，${Math.round((community.oneStarCount/pop)*100)}%居民质量待改进，${getSeasonActivity()}，需要系统整治。`
  if (ratedRatio > 0.8) return `${community.name}社区${getCommunityVibe()}，超过80%居民已评分，${getSeasonActivity()}，大家很有眼光！`
  if (community.avgAge < 7 && pop > 1) return `${community.name}社区${getCommunityVibe()}，居民平均年龄${community.avgAge}天，${getSeasonActivity()}，是充满潜力的新生力量！`
  if (community.avgHealth >= 70 && community.avgHealth < 80 && activeRatio > 0.15) return `${community.name}社区${getCommunityVibe()}，中等偏上且有活力，${getSeasonActivity()}，稳步前进的成长型社区。`
  
  return `${community.name}社区${getCommunityVibe()}，${getCommunityStatus()}，${getSeasonActivity()}，继续保持！`
}
