// 纯函数生成器集合（从 index.tsx 抽取，#P1-2）
// 均为无副作用纯函数，仅依赖类型与外部工具，不含 JSX，不引用模块级颜色闭包
import type { HighlightBlock } from '../../../types.ts'
import { TIME } from '../../../constants.ts'
import { countCharacters } from '../../../utils/helpers.ts'
import { calculateHealthMetrics } from '../../../core/healthCalculations'
import { getTagActivities } from './utils/residentMessages'
import type { SeasonData } from './utils/season'
import { safeTheme, safeTags } from '../../../core/schemaGuards.ts'
export { getSeasonData } from './utils/season'
import type { CacheData, HealthSnapshot, GrowthRecord, ResidentRelationship, ThankYouMessage } from './types'
import { hasUserTitle } from '../../../core/blockTitle'

// 7.6 体检趣闻（5条）
export const getExamFunFact = (cache: CacheData): string => {
  const facts: string[] = []
  const lastSnapshot = cache.healthSnapshots.length >= 2 ? cache.healthSnapshots[cache.healthSnapshots.length - 2] : null
  const currentSnapshot = cache.healthSnapshots.length >= 1 ? cache.healthSnapshots[cache.healthSnapshots.length - 1] : null
  
  if (currentSnapshot && lastSnapshot && currentSnapshot.overallHealth > lastSnapshot.overallHealth) {
    facts.push('🎉 心情值上升！小镇居民们心情更好了。')
  }
  // avgAge下降
  if (cache.avgAge < 30) {
    facts.push('👶 来了很多新居民，小镇变得更年轻了。')
  }
  // 字数下降
  if (cache.avgWordCount < 300) {
    facts.push('✂️ 大家都有在认真精简内容，点赞！')
  }
  // 评分率上升
  if (cache.ratedCount / (cache.population || 1) > 0.5) {
    facts.push('⭐ 越来越多的居民得到了评分，感谢您的反馈。')
  }
  // 默认兜底
  if (facts.length === 0) {
    facts.push('🌱 小镇平稳运行，继续保持。')
  }
  
  return facts[daySeedRandom(new Date().toDateString(), facts.length)]
}

// 7.7 居民来信模板（5条）
export const generateTownMail = (event: { type: string; residentName: string; extra?: string; tags?: string[] }): { from: string; subject: string; content: string } | null => {
  // 居民真实标签活动（可能含层级，如「编程/前端」→ 在工坊打磨代码（专攻前端））
  const focus = event.tags && event.tags.length
    ? getTagActivities(event.tags).map(a => `${a.icon}${a.activity}`).join('、')
    : ''
  switch (event.type) {
    case 'first_3star':
      return {
        from: event.residentName,
        subject: '我获得3分啦！',
        content: focus
          ? `太激动了！我终于拿到了3分。平时${focus}，我会继续保持的！—— ${event.residentName}`
          : `太激动了！我终于拿到了3分。我会继续保持的！—— ${event.residentName}`
      }
    case 'weight_loss':
      return {
        from: event.residentName,
        subject: '我瘦下来了！',
        content: `亲爱的镇长，我瘦下来了！现在只有 ${event.extra || '...'} 字，谢谢你帮我精简。—— ${event.residentName}`
      }
    case 'theme_change':
      return {
        from: event.residentName,
        subject: '我搬家了',
        content: `我搬到了"${event.extra || '新社区'}"社区，这里的朋友们很热情。有空来看看我呀。—— ${event.residentName}`
      }
    case 'became_star':
      return {
        from: event.residentName,
        subject: '我成明星了！',
        content: focus
          ? `我被 ${event.extra || '...'} 篇文档引用了！平时${focus}，感觉自己像个明星。谢谢镇长！—— ${event.residentName}`
          : `我被 ${event.extra || '...'} 篇文档引用了！感觉自己像个明星。谢谢镇长！—— ${event.residentName}`
      }
    case 'birthday':
      return {
        from: event.residentName,
        subject: '今天我生日！',
        content: `今天我 ${event.extra || 1} 岁了！祝我生日快乐吧 🎂 —— ${event.residentName}`
      }
    default:
      return null
  }
}

// 基于种子的确定性随机（避免 Math.random 导致每次渲染信件跳动）
export const daySeedRandom = (seed: string, max: number): number => {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash) % max
}

// 心情映射规则已提取至 utils/calculations 的 getMoodInfo（#Phase4）



// 小镇天气映射规则（根据整体心情值计算）
export interface WeatherData {
  emoji: string
  name: string
  description: string
  temperature: number
  temperatureDesc: string
  windLevel: number
  windDesc: string
}

export const getTownWeather = (overallHealth: number, avgWordCount: number, completeness: number, healthSnapshots: HealthSnapshot[]): WeatherData => {
  let emoji: string, name: string, description: string
  
  if (overallHealth >= 85) {
    emoji = '☀️'
    name = '晴朗'
    description = '☀️ 小镇整体心情值爆表，阳光洒满每扇窗，居民们笑逐颜开！'
  } else if (overallHealth >= 70) {
    emoji = '⛅'
    name = '多云'
    description = '⛅ 小镇心情值平稳，云朵悠悠，居民们在檐下安静地读书。'
  } else if (overallHealth >= 50) {
    emoji = '🌧️'
    name = '小雨'
    description = '🌧️ 小镇心情值略降，飘起小雨，几位居民需要你多看一眼。'
  } else if (overallHealth >= 30) {
    emoji = '🌧️'
    name = '中雨'
    description = '🌧️ 小镇心情值走低，中雨绵绵，不少居民情绪低落。'
  } else {
    emoji = '🌧️'
    name = '大雨'
    description = '🌧️ 小镇心情值告急，大雨滂沱，居民们都在等你来暖场。'
  }
  
  // 气温分级优化：原 15+字数/100 斜率过平、信息量低；改为 10+字数/40，使字数对温度的区分度更明显，
  // 偏热阈值由 300 提升到 500（避免中等长度高亮就判定偏热）
  const temperature = Math.round(10 + (avgWordCount / 40))
  const temperatureDesc = avgWordCount > 500 ? '体感偏热' : avgWordCount < 150 ? '体感舒适' : '体感正常'

  // 风力分级优化：原 0 级（微风）需完整度≥80% 偏严，下调到≥70%，让完整度中上的小镇更易呈现平静天气
  const windLevel = completeness >= 70 ? 0 : completeness >= 60 ? 1 : completeness >= 40 ? 2 : completeness >= 20 ? 3 : 4
  const windDesc = ['微风', '轻风', '和风', '强风', '狂风'][windLevel]
  
  return { emoji, name, description, temperature, temperatureDesc, windLevel, windDesc }
}

export const getWeatherForecast = (healthSnapshots: HealthSnapshot[]): Array<{ day: string; icon: string; temp: string; desc: string }> => {
  const forecast: Array<{ day: string; icon: string; temp: string; desc: string }> = []
  
  const today = new Date()
  const dayNames = ['明天', '后天', '大后天']
  
  if (healthSnapshots.length >= 3) {
    const recentSnapshots = healthSnapshots.slice(-3)
    let trend = 0
    if (recentSnapshots.length >= 2) {
      trend = recentSnapshots[recentSnapshots.length - 1].overallHealth - recentSnapshots[recentSnapshots.length - 2].overallHealth
    }
    
    dayNames.forEach((dayName, index) => {
      const futureHealth = Math.min(100, Math.max(0, recentSnapshots[recentSnapshots.length - 1].overallHealth + trend * (index + 1)))
      
      let icon: string, temp: string, desc: string
      if (futureHealth >= 85) {
        icon = '☀️'
        temp = '24°C'
        desc = '晴朗'
      } else if (futureHealth >= 70) {
        icon = '⛅'
        temp = '22°C'
        desc = '多云'
      } else if (futureHealth >= 50) {
        icon = '🌧️'
        temp = '18°C'
        desc = '小雨'
      } else {
        icon = '🌧️'
        temp = '15°C'
        desc = '中雨'
      }
      
      forecast.push({ day: dayName, icon, temp, desc })
    })
  } else {
    dayNames.forEach((dayName, index) => {
      const icons = ['☀️', '⛅', '☁️']
      const temps = ['24°C', '20°C', '18°C']
      forecast.push({ day: dayName, icon: icons[index], temp: temps[index], desc: ['晴朗', '多云', '阴天'][index] })
    })
  }
  
  return forecast
}

export interface LogEvent {
  id: string
  // 'depart' = 居民搬离（generateCommunityEvents 里已在产出，此前漏登记）
  type: 'weather' | 'birth' | 'rating' | 'update' | 'comment' | 'community' | 'system' | 'depart'
  icon: string
  timestamp: string
  date: string
  content: string
  relatedBlockId?: string
  relatedCommunity?: string
}

export const generateMayorEvents = (cache: CacheData | null, blocks: HighlightBlock[]): LogEvent[] => {
  if (!cache) return []
  
  const events: LogEvent[] = []
  const today = new Date()
  const todayStr = today.toISOString().split('T')[0]
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayStr = yesterday.toISOString().split('T')[0]
  const daySeed = getTodaySeed()
  
  const getRandomTime = (hourStart: number, hourEnd: number, seedSuffix: string): string => {
    const hourSeed = daySeedRandom(daySeed + '_h_' + seedSuffix, hourEnd - hourStart + 1)
    const hour = hourSeed + hourStart
    const minute = daySeedRandom(daySeed + '_m_' + seedSuffix, 60)
    return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`
  }
  
  // 今日天气事件
  events.push({
    id: `weather-${daySeed}`,
    type: 'weather',
    icon: cache.weatherEmoji || '☀️',
    timestamp: getRandomTime(6, 8, 'weather'),
    date: todayStr,
    content: `${cache.weatherEmoji || '☀️'} 今日天气${cache.weatherName || '晴朗'}，${cache.temperature ? `${cache.temperature}°C` : ''}${cache.windDesc ? `，${cache.windDesc}` : ''}。`
  })
  
  // 今日新生儿事件（按社区分组）
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayBlocks = blocks.filter(b => new Date(b.createdAt).getTime() >= todayStart.getTime())
  
  if (todayBlocks.length > 0) {
    const communityNewborns = new Map<string, number>()
    todayBlocks.forEach(block => {
      const community = block.theme || '未分配社区'
      communityNewborns.set(community, (communityNewborns.get(community) || 0) + 1)
    })
    
    communityNewborns.forEach((count, community) => {
      events.push({
        id: `birth-${community}-${daySeed}`,
        type: 'birth',
        icon: '👶',
        timestamp: getRandomTime(9, 17, 'birth_' + community),
        date: todayStr,
        content: `👶 "${community}"社区迎来 ${count} 位新生儿。`,
        relatedCommunity: community
      })
    })
  }

  // 今日搬离事件（按社区分组）
  const todayDepartedByCommunity = new Map<string, number>();
  (cache.communities ?? []).forEach(community => {
    if (community.departedCount > 0) {
      todayDepartedByCommunity.set(community.name, community.departedCount);
    }
  });

  todayDepartedByCommunity.forEach((count, community) => {
    events.push({
      id: `depart-${community}-${daySeed}`,
      type: 'depart',
      icon: '🚪',
      timestamp: getRandomTime(9, 19, 'depart_' + community),
      date: todayStr,
      content: `🚪 "${community}"社区今日有 ${count} 位居民搬离。`,
      relatedCommunity: community
    });
  });
  
  // 今日评分事件
  const todayRatedBlocks = blocks.filter(b => {
    if (!b.userRating) return false
    if (!b.createdAt) return false
    const createdDate = new Date(b.createdAt).getTime()
    return createdDate >= todayStart.getTime() || 
           (b.lastModifiedAt && new Date(b.lastModifiedAt).getTime() >= todayStart.getTime())
  })
  
  todayRatedBlocks.forEach(block => {
    events.push({
      id: `rating-${block.id}-${daySeed}`,
      type: 'rating',
      icon: '⭐',
      timestamp: getRandomTime(10, 18, 'rating_' + (block.id || '')),
      date: todayStr,
      content: `⭐ 你给居民 "${block.title || '无名居民'}" 评了${block.userRating}星！`,
      relatedBlockId: block.id
    })
  })
  
  // 今日更新事件
  const todayEditedBlocks = blocks.filter(b => {
    if (!b.lastModifiedAt) return false
    return new Date(b.lastModifiedAt).getTime() >= todayStart.getTime() && 
           b.lastModifiedAt !== b.createdAt
  })
  
  todayEditedBlocks.forEach(block => {
    events.push({
      id: `update-${block.id}-${daySeed}`,
      type: 'update',
      icon: '✏️',
      timestamp: getRandomTime(9, 19, 'update_' + (block.id || '')),
      date: todayStr,
      content: `✏️ 你编辑了居民 "${block.title || '无名居民'}" 的内容。`,
      relatedBlockId: block.id
    })
  })
  
  // 居民留言事件
  const recentlyCreated = blocks.filter(b => {
    if (!b.createdAt) return false
    return Date.now() - b.createdAt < TIME.MS_PER_DAY
  })
  
  if (recentlyCreated.length > 0) {
    const newBlock = recentlyCreated[0]
    const comments = [
      '我刚刚来到小镇，感觉这里好温暖！',
      '大家好！我是新来的，请多多关照～',
      '终于找到组织了！期待在这里成长。',
      '刚来就感受到了小镇的热情，谢谢大家！'
    ]
    events.push({
      id: `comment-${newBlock.id}-${daySeed}`,
      type: 'comment',
      icon: '💬',
      timestamp: getRandomTime(14, 16, 'comment_' + (newBlock.id || '')),
      date: todayStr,
      content: `💬 居民 "${newBlock.title || '新居民'}" 说："${comments[daySeedRandom(daySeed + '_comment_pick', comments.length)]}"`,
      relatedBlockId: newBlock.id
    })
  }
  
  // 社区微观动态
  if (cache.communities && cache.communities.length > 0) {
    const sortedByGrowth = [...cache.communities].sort((a, b) => b.newbornCount - a.newbornCount)
    if (sortedByGrowth[0] && sortedByGrowth[0].newbornCount > 0) {
      events.push({
        id: `community-growth-${daySeed}`,
        type: 'community',
        icon: '🏘️',
        timestamp: getRandomTime(10, 12, 'community_growth'),
        date: todayStr,
        content: `🏘️ "${sortedByGrowth[0].name}"社区今日迎来人口小高峰，新增 ${sortedByGrowth[0].newbornCount} 人。`,
        relatedCommunity: sortedByGrowth[0].name
      })
    }
    
    const sortedByHealth = [...cache.communities].sort((a, b) => b.avgHealth - a.avgHealth)
    if (sortedByHealth[0] && sortedByHealth[0].avgHealth > 75) {
      events.push({
        id: `community-happy-${daySeed}`,
        type: 'community',
        icon: '😊',
        timestamp: getRandomTime(15, 17, 'community_happy'),
        date: todayStr,
        content: `😊 "${sortedByHealth[0].name}"社区今日心情飙升，平均健康评分 ${sortedByHealth[0].avgHealth} 分，成为小镇最快乐街区。`,
        relatedCommunity: sortedByHealth[0].name
      })
    }
    
    const sortedByCompleteness = [...cache.communities].sort((a, b) => b.completeness - a.completeness)
    if (sortedByCompleteness[0] && sortedByCompleteness[0].completeness >= 80) {
      events.push({
        id: `community-complete-${daySeed}`,
        type: 'community',
        icon: '✅',
        timestamp: getRandomTime(11, 13, 'community_complete'),
        date: todayStr,
        content: `✅ "${sortedByCompleteness[0].name}"社区今日率先完成了身份登记，完整度达到 ${sortedByCompleteness[0].completeness}%。`,
        relatedCommunity: sortedByCompleteness[0].name
      })
    }
  }
  
  // 昨天的事件（模拟）
  const yesterdayBlocks = blocks.filter(b => {
    if (!b.createdAt) return false
    const createdAt = new Date(b.createdAt).getTime()
    return createdAt >= yesterday.getTime() && createdAt < todayStart.getTime()
  })
  
  if (yesterdayBlocks.length > 0) {
    events.push({
      id: `yesterday-birth-${daySeed}`,
      type: 'birth',
      icon: '👶',
      timestamp: getRandomTime(9, 17, 'yesterday_birth'),
      date: yesterdayStr,
      content: `👶 昨天小镇新增 ${yesterdayBlocks.length} 位居民。`
    })
  }
  
  // 系统事件（本周）
  const weekStart = new Date(today)
  weekStart.setDate(weekStart.getDate() - 7)
  
  const weeklyStats = {
    totalCreated: blocks.filter(b => {
      if (!b.createdAt) return false
      return new Date(b.createdAt).getTime() >= weekStart.getTime()
    }).length,
    totalEdited: blocks.filter(b => {
      if (!b.lastModifiedAt) return false
      return new Date(b.lastModifiedAt).getTime() >= weekStart.getTime()
    }).length,
    totalRated: blocks.filter(b => b.userRating && b.userRating > 0).length
  }
  
  if (weeklyStats.totalCreated > 0) {
    events.push({
      id: `weekly-stats-${daySeed}`,
      type: 'system',
      icon: '📊',
      timestamp: '本周',
      date: 'week',
      content: `📊 本周小镇新增 ${weeklyStats.totalCreated} 位居民，${weeklyStats.totalEdited} 次编辑，${weeklyStats.totalRated} 次评分。`
    })
  }
  
  return events.sort((a, b) => {
    const dateOrder = a.date === todayStr ? 0 : a.date === yesterdayStr ? 1 : 2
    const otherDateOrder = b.date === todayStr ? 0 : b.date === yesterdayStr ? 1 : 2
    if (dateOrder !== otherDateOrder) return dateOrder - otherDateOrder
    return a.timestamp.localeCompare(b.timestamp)
  })
}

// 问候语系统 → getGreeting 已弃用，统一使用 utils/residentMessages 中的 getGreetingMessage()
export const getGreeting = (): string => {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了，小镇已安然入睡 🌙'
  if (hour < 9) return '早安！新的一天开始了 🌅'
  if (hour < 12) return '上午好！小镇居民们正在忙碌 📚'
  if (hour < 14) return '午安！休息一下，补充能量 🍱'
  if (hour < 18) return '下午好！继续加油 💪'
  if (hour < 22) return '晚上好！小镇的夜生活开始了 🌃'
  return '夜深了，早点休息哦 💤'
}

// 完整度缺陷检测
export const hasCompletenessDefect = (block: HighlightBlock): boolean => {
  return !safeTheme(block).trim() ||
         safeTags(block).length === 0 ||
         !hasUserTitle(block)
}



// 季节系统 → 已统一至 utils/season.ts（单一真相源）

// 成长日记生成
export const generateGrowthDiary = (cache: CacheData): GrowthRecord[] => {
  const records: GrowthRecord[] = []
  
  if (cache.healthSnapshots.length < 2) {
    return records
  }
  
  for (let i = 1; i < cache.healthSnapshots.length; i++) {
    const prev = cache.healthSnapshots[i - 1]
    const curr = cache.healthSnapshots[i]
    const change = curr.overallHealth - prev.overallHealth
    
    let milestone: string | undefined
    if (change >= 10) milestone = '飞跃进步'
    else if (change >= 5) milestone = '稳步提升'
    else if (change <= -10) milestone = '需要关注'
    else if (change <= -5) milestone = '略有下降'
    
    records.push({
      date: new Date(curr.date).toLocaleDateString('zh-CN'),
      healthScore: curr.overallHealth,
      change,
      milestone
    })
  }
  
  return records.slice(-7)
}

// 居民关系计算
export const calculateResidentRelationships = (block: HighlightBlock, allBlocks: HighlightBlock[]): ResidentRelationship['relatedBlocks'] => {
  const related: ResidentRelationship['relatedBlocks'] = []
  
  allBlocks.forEach(other => {
    if (other.id === block.id) return
    
    let similarity = 0
    let relationshipType: 'commonTag' | 'reference' | 'neighbor' = 'neighbor'
    
    const commonTags = (block.tags || []).filter(t => (other.tags || []).includes(t))
    if (commonTags.length > 0) {
      similarity = Math.round((commonTags.length / Math.max((block.tags || []).length, (other.tags || []).length)) * 100)
      relationshipType = 'commonTag'
    } else if (block.theme && other.theme && block.theme === other.theme) {
      similarity = 60
      relationshipType = 'neighbor'
    }
    
    if (similarity >= 30) {
      related.push({ block: other, similarity, relationshipType })
    }
  })
  
  return related.sort((a, b) => b.similarity - a.similarity).slice(0, 5)
}

// 居民对小镇今日评价生成（数据驱动：语气基调由当日真实状态决定，内容叠加该居民真实标签活动）
export const generateResidentComments = (cache: CacheData, blocks: HighlightBlock[]): Array<{ from: string; content: string }> => {
  const comments: Array<{ from: string; content: string }> = []
  const residents = blocks.filter(b => b.title).slice(0, 5)
  if (residents.length === 0) return comments

  const resident = residents[daySeedRandom(getTodaySeed() + '_comment', residents.length)]
  const activity = getTagActivities(resident.tags || [])
  const activityDesc = activity.length > 0
    ? activity.map(a => `${a.icon}${a.activity}`).join('，')
    : '静静地享受着小镇的宁静'

  // 语气基调由当日真实状态决定（数据驱动，零随机硬编码文案）
  let base: string
  if (cache.excellentCount > 0) base = '今天看到有居民获得3星好评，小镇的氛围真好！'
  else if (cache.population > 10) base = '小镇越来越热闹了，认识了不少新朋友！'
  else if (cache.overallHealth >= 70) base = '今天心情不错，一切都很好！'
  else if (cache.agingCount === 0 && cache.fatCount === 0) base = '小镇最近很健康，大家状态都很好！'
  else base = '今天也是美好的一天，继续加油！'

  comments.push({
    from: resident.title || '居民',
    content: `${activityDesc}，${base}`
  })

  return comments
}

// 感谢反馈生成（数据驱动：内容引用居民真实标签活动与真实评分，零随机硬编码）
export const generateThankYouMessages = (blocks: HighlightBlock[]): ThankYouMessage[] => {
  const messages: ThankYouMessage[] = []
  
  const gratefulBlocks = blocks.filter(b => {
    const metrics = calculateHealthMetrics(b, 0)
    return metrics.healthScore >= 80 || b.userRating === 3
  })
  
  gratefulBlocks.slice(0, 3).forEach((block, index) => {
    const activity = getTagActivities(block.tags || [])
    const activityDesc = activity.length > 0
      ? activity.map(a => `${a.icon}${a.activity}`).join('，')
      : '过得很充实'
    const gotTopRating = block.userRating === 3
    // 文案引用真实数据：真实标签活动（可能含层级，如「编程/前端」→ 在工坊打磨代码（专攻前端））+ 真实评分
    const content = gotTopRating
      ? `谢谢你给我打了3星！${activityDesc}，在你的鼓励下我找到了方向，我会继续加油的！`
      : `谢谢你一直以来的关心和照顾！${activityDesc}，在你的帮助下我感觉越来越好了！`
    
    messages.push({
      id: `thank_${block.id}_${Date.now()}`,
      fromBlockId: block.id || '',
      fromTitle: block.title || block.content?.slice(0, 20) || '无名居民',
      content,
      timestamp: Date.now() - index * TIME.MS_PER_DAY,
      read: false
    })
  })
  
  return messages
}

// 初始加载时扫描居民状态，自动生成邮局信件——替换硬编码 demo
export const generateInitialTownMail = (blocks: HighlightBlock[], referenceCounts: Map<string, number>, daySeed: string): Array<{ from: string; subject: string; content: string; unread: boolean; date: string }> => {
  const mailItems: Array<{ from: string; subject: string; content: string; unread: boolean; date: string }> = []
  
  // 1. 首位优质居民（3分）
  const threeStar = blocks.find(b => b.userRating === 3)
  if (threeStar) {
    const mail = generateTownMail({ type: 'first_3star', residentName: threeStar.title || '无名居民', tags: threeStar.tags })
    if (mail) mailItems.push({ ...mail, unread: true, date: '今天' })
  }

  // 2. 最近减肥成功的居民（字数<200 且有内容）
  const slimBlocks = blocks.filter(b => {
    const len = countCharacters(b.content || '')
    return len > 50 && len < 200
  })
  if (slimBlocks.length > 0) {
    const slim = slimBlocks[daySeedRandom(daySeed + '_slim', slimBlocks.length)]
    const mail = generateTownMail({ type: 'weight_loss', residentName: slim.title || '无名居民', extra: String(countCharacters(slim.content || '')) })
    if (mail) mailItems.push({ ...mail, unread: true, date: '昨天' })
  }

  // 3. 最近搬家的居民（有theme且theme不是"无家可归的居民"）
  const themed = blocks.filter(b => safeTheme(b).trim() && safeTheme(b) !== '无家可归的居民')
  if (themed.length > 0) {
    const mover = themed[daySeedRandom(daySeed + '_themed', themed.length)]
    const mail = generateTownMail({ type: 'theme_change', residentName: mover.title || '无名居民', extra: mover.theme })
    if (mail) mailItems.push({ ...mail, unread: true, date: '2天前' })
  }

  // 4. 被引用最多的居民（明星居民）
  let maxRef = 0
  let starResident: HighlightBlock | null = null
  // 用 for...of 而不是 forEach 回调：在回调里赋值时，TS 的控制流分析会把外层的
  // starResident 一直窄化成初始值 null，下面 `if (starResident)` 内就成了 never
  for (const b of blocks) {
    const refCount = b.id ? (referenceCounts.get(b.id) || 0) : 0
    if (refCount > maxRef) {
      maxRef = refCount
      starResident = b
    }
  }
  if (starResident && maxRef >= 1) {
    const mail = generateTownMail({ type: 'became_star', residentName: starResident.title || '无名居民', extra: String(maxRef), tags: starResident.tags })
    if (mail) mailItems.push({ ...mail, unread: false, date: '3天前' })
  }

  // 5. 过生日的居民（创建恰好N天前）
  const birthdayBlocks = blocks.filter(b => {
    if (!b.createdAt) return false
    const age = Math.floor((Date.now() - b.createdAt) / (1000 * 60 * 60 * 24))
    return age > 0 && age <= 7  // 7天内创建的都算"新生儿"
  })
  if (birthdayBlocks.length > 0) {
    const baby = birthdayBlocks[daySeedRandom(daySeed + '_birthday', birthdayBlocks.length)]
    const age = Math.floor((Date.now() - (baby.createdAt || Date.now())) / (1000 * 60 * 60 * 24))
    const mail = generateTownMail({ type: 'birthday', residentName: baby.title || '新生居民', extra: String(age) })
    if (mail) mailItems.push({ ...mail, unread: age <= 3, date: `${age}天前` })
  }

  // 兜底：居民太少时生成通用系统邮件
  if (mailItems.length === 0) {
    mailItems.push({
      from: '小镇居民',
      subject: '欢迎来到知识小镇',
      content: '小镇首次体检已完成，来看看居民们的心情状况吧。',
      unread: true,
      date: '今天'
    })
  }

  return mailItems.slice(0, 5)
}

// 封装：获取当天种子，供 generateInitialTownMail 使用
export const getTodaySeed = () => new Date().toDateString()
