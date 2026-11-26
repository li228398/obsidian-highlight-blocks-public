import { getSeason } from './season'

export interface ResidentMessageContext {
  ageDays: number
  wordCount: number
  tagCount: number
  updateCount: number
  healthScore: number
  completenessScore: number
  referenceCount: number
  ratingScore: number | null
  tags: string[]
  hasTheme: boolean
  isNew: boolean
  isAging: boolean
  isOverdue: boolean
  isFat: boolean
  isThin: boolean
  isIncomplete: boolean
  isLonely: boolean
  isPopular: boolean
  isExcellent: boolean
}

const timeActivities = [
  { range: [6, 10], activity: '清晨在花园散步', icon: '🌅' },
  { range: [10, 14], activity: '在广场晒太阳', icon: '☀️' },
  { range: [14, 18], activity: '在树荫下乘凉', icon: '🌳' },
  { range: [18, 22], activity: '在灯下阅读', icon: '💡' },
  { range: [22, 6], activity: '在月光下沉思', icon: '🌙' }
]

export const getTimeActivity = (): { activity: string; icon: string } => {
  const hour = new Date().getHours()
  const matched = timeActivities.find(t => 
    t.range[0] <= t.range[1] 
      ? hour >= t.range[0] && hour < t.range[1]
      : hour >= t.range[0] || hour < t.range[1]
  )
  return matched || timeActivities[timeActivities.length - 1]
}

const tagActivities: Record<string, { activity: string; icon: string }> = {
  '编程': { activity: '在工坊打磨代码', icon: '🔧' },
  '写作': { activity: '在书房撰写文章', icon: '✍️' },
  '设计': { activity: '在画室构思作品', icon: '🎨' },
  '学习': { activity: '在学堂用功读书', icon: '📚' },
  '工作': { activity: '在办公室处理事务', icon: '💼' },
  '生活': { activity: '在庭院打理花草', icon: '🌻' },
  '阅读': { activity: '在图书馆翻阅书籍', icon: '📖' },
  '思考': { activity: '在山顶眺望远方', icon: '🏔️' },
  '笔记': { activity: '在书桌整理笔记', icon: '📝' },
  '想法': { activity: '在咖啡馆思考创意', icon: '☕' },
  '项目': { activity: '在工地建造梦想', icon: '🏗️' },
  '研究': { activity: '在实验室探索真理', icon: '🔬' },
  '音乐': { activity: '在音乐厅弹奏乐曲', icon: '🎵' },
  '旅行': { activity: '在旅途中探索世界', icon: '🗺️' },
  '美食': { activity: '在厨房烹饪美味', icon: '🍳' },
  '健身': { activity: '在健身房锻炼身体', icon: '💪' },
  '摄影': { activity: '用镜头捕捉美好', icon: '📸' },
  '艺术': { activity: '在画室挥洒灵感', icon: '🎭' },
  '创业': { activity: '在孵化器开创事业', icon: '🚀' },
  '管理': { activity: '在会议室运筹帷幄', icon: '📊' },
  '教育': { activity: '在课堂上传授知识', icon: '🎓' },
  '医疗': { activity: '在诊所救治病人', icon: '🏥' },
  '金融': { activity: '在交易所分析行情', icon: '📈' },
  '法律': { activity: '在法庭维护正义', icon: '⚖️' },
  '历史': { activity: '在博物馆追溯过去', icon: '🏛️' },
  '科学': { activity: '在实验室探索宇宙', icon: '🔭' },
  '数学': { activity: '在黑板上演算公式', icon: '📐' },
  '哲学': { activity: '在书房思考人生', icon: '🧠' },
  '心理学': { activity: '在咨询室倾听心声', icon: '💚' },
  '计算机': { activity: '在终端敲代码', icon: '💻' },
  '网络': { activity: '在网络世界遨游', icon: '🌐' },
  '数据': { activity: '在数据海洋中探索', icon: '📊' },
  'AI': { activity: '在神经网络中学习', icon: '🤖' },
  '机器学习': { activity: '在算法丛林中穿行', icon: '🌲' },
  '深度学习': { activity: '在深度神经网络中探索', icon: '⚡' },
  '前端': { activity: '在浏览器中构建界面', icon: '🎨' },
  '后端': { activity: '在服务器上搭建架构', icon: '🛠️' },
  '测试': { activity: '在代码中寻找漏洞', icon: '🔍' },
  '运维': { activity: '在机房保障稳定', icon: '🔧' },
  '安全': { activity: '在网络边界守护安全', icon: '🛡️' }
}

export const getTagActivities = (tags: string[]): Array<{ activity: string; icon: string }> => {
  return tags.slice(0, 3).map(tag => {
    // 1) 精确匹配（保留精选话术）
    if (tagActivities[tag]) return tagActivities[tag]
    // 2) 层级感知：取首段在精选表里找「主场景隐喻」，再拼上叶子方向（如「编程/前端」→ 工坊打磨代码·专攻前端）
    const parts = tag.split('/').map(s => s.trim()).filter(Boolean)
    const leaf = parts[parts.length - 1]
    const head = parts[0]
    const headMatch = tagActivities[head]
    if (headMatch) {
      return { activity: head === leaf ? headMatch.activity : `${headMatch.activity}（专攻${leaf}）`, icon: headMatch.icon }
    }
    // 3) 兜底：用叶子名生成（多标签已通过 slice(0,3) 覆盖）
    return { activity: `专注于${leaf}`, icon: '✨' }
  })
}

export const getAgeDescription = (ageDays: number): { desc: string; stage: 'new' | 'young' | 'middle' | 'old' | 'ancient' } => {
  if (ageDays === 0) return { desc: '今天刚出生', stage: 'new' }
  if (ageDays === 1) return { desc: '昨天来到小镇', stage: 'new' }
  if (ageDays < 7) return { desc: `来到小镇${ageDays}天`, stage: 'new' }
  if (ageDays < 30) return { desc: `在小镇住了${ageDays}天`, stage: 'young' }
  if (ageDays < 90) return { desc: `已是小镇${Math.floor(ageDays / 7)}周的居民`, stage: 'young' }
  if (ageDays < 180) return { desc: `在小镇生活了${Math.floor(ageDays / 30)}个月`, stage: 'middle' }
  if (ageDays < 365) return { desc: `在小镇生活了${Math.floor(ageDays / 30)}个月`, stage: 'middle' }
  if (ageDays < 730) return { desc: `已是小镇${Math.floor(ageDays / 365)}年的居民`, stage: 'old' }
  return { desc: `已是小镇${Math.floor(ageDays / 365)}年的老居民`, stage: 'ancient' }
}

export const getHealthStatus = (healthScore: number): { status: string; mood: string; icon: string } => {
  if (healthScore >= 95) return { status: '神采飞扬', mood: '超级开心', icon: '😄' }
  if (healthScore >= 90) return { status: '容光焕发', mood: '心情极佳', icon: '😊' }
  if (healthScore >= 80) return { status: '精神饱满', mood: '心情不错', icon: '🙂' }
  if (healthScore >= 70) return { status: '状态良好', mood: '心情尚可', icon: '😐' }
  if (healthScore >= 60) return { status: '状态一般', mood: '有点疲惫', icon: '😕' }
  if (healthScore >= 50) return { status: '状态尚可', mood: '略显疲惫', icon: '😔' }
  if (healthScore >= 40) return { status: '有些劳累', mood: '心情低落', icon: '😟' }
  if (healthScore >= 30) return { status: '疲惫不堪', mood: '需要关注', icon: '😫' }
  return { status: '虚弱无力', mood: '急需照料', icon: '😢' }
}

const seasonalMessages: Record<string, string[]> = {
  spring: ['春风拂面，万物复苏', '樱花盛开的季节', '春雨绵绵，润物无声', '小草发芽，生机勃勃'],
  summer: ['烈日炎炎，蝉鸣阵阵', '夏日炎炎，避暑乘凉', '荷花盛开，清香四溢', '蝉声阵阵，暑气逼人'],
  autumn: ['秋高气爽，硕果累累', '落叶纷飞，金黄满地', '秋风送爽，丹桂飘香', '收获的季节'],
  winter: ['白雪皑皑，银装素裹', '寒风凛冽，温暖在心', '梅花傲雪，坚韧不拔', '冬日暖阳，温馨惬意']
}

export const getSeasonMessage = (): string => {
  const season = getSeason()
  return seasonalMessages[season][Math.floor(Math.random() * seasonalMessages[season].length)]
}

const weatherMessages: Record<string, string[]> = {
  sunny: ['阳光明媚，心情舒畅', '晴空万里，适合出游', '阳光普照，温暖人心'],
  cloudy: ['多云天气，凉爽舒适', '云层遮挡，不热不冷', '天气阴沉，适合思考'],
  rainy: ['细雨绵绵，诗情画意', '雨声滴答，静心读书', '雨天宅家，整理思绪'],
  snowy: ['雪花纷飞，银装素裹', '白雪皑皑，堆个雪人', '冬日雪景，美不胜收']
}

export const getWeatherMessage = (): string => {
  const weathers = ['sunny', 'cloudy', 'rainy', 'snowy']
  const weather = weathers[Math.floor(Math.random() * weathers.length)]
  return weatherMessages[weather][Math.floor(Math.random() * weatherMessages[weather].length)]
}

const greetingMessages: string[] = [
  '早安，又是美好的一天！',
  '下午好，今天过得怎么样？',
  '晚上好，辛苦了一天！',
  '夜深了，早点休息吧',
  '你好呀，很高兴见到你！'
]

export const getGreetingMessage = (): string => {
  const hour = new Date().getHours()
  if (hour >= 6 && hour < 12) return greetingMessages[0]
  if (hour >= 12 && hour < 18) return greetingMessages[1]
  if (hour >= 18 && hour < 22) return greetingMessages[2]
  if (hour >= 22 || hour < 6) return greetingMessages[3]
  return greetingMessages[4]
}

export const problemMessages: Record<string, string[]> = {
  aging: [
    '{ageDesc}，{healthStatus}，岁月在我身上留下了痕迹，记忆有些模糊了…',
    '{ageDesc}，{healthStatus}，太久没有更新，我需要重新梳理一下思路。',
    '{ageDesc}，{healthStatus}，时光飞逝，我需要你的帮助来保持活力。',
    '{ageDesc}，{healthStatus}，年事已高，希望能得到更多关注和照料。',
    '{ageDesc}，{healthStatus}，在角落里静默太久，偶尔也想被你翻到。',
    '{ageDesc}，{healthStatus}，像一本落灰的旧书，等待你重新翻开第一章。'
  ],
  fat: [
    '{ageDesc}，{healthStatus}，内容太多({wordCount}字)，整理起来需要花些时间。',
    '{ageDesc}，{healthStatus}，我变得有些臃肿了，需要瘦身运动！',
    '{ageDesc}，{healthStatus}，信息量太大，希望能提炼出核心要点。',
    '{ageDesc}，{healthStatus}，内容丰富但略显冗长，精简一下会更好。',
    '{ageDesc}，{healthStatus}，({wordCount}字)的篇幅里藏着宝藏，也藏着噪音，帮我淘一淘吧。',
    '{ageDesc}，{healthStatus}，装了太多故事，反而记不清最想说的那句了。'
  ],
  thin: [
    '{ageDesc}，{healthStatus}，内容比较简短({wordCount}字)，或许可以补充更多细节。',
    '{ageDesc}，{healthStatus}，我有点营养不良，需要补充更多内容。',
    '{ageDesc}，{healthStatus}，内容单薄，希望能丰富一下。',
    '{ageDesc}，{healthStatus}，还在成长阶段，期待更多内容的加入。',
    '{ageDesc}，{healthStatus}，一句话就说完啦，但背后也许还有更多想说。',
    '{ageDesc}，{healthStatus}，像刚抽芽的苗，多浇点内容就能长成大树。'
  ],
  incomplete: [
    '{ageDesc}，{healthStatus}，档案还不完整，缺少{missingItems}，请帮我完善一下吧。',
    '{ageDesc}，{healthStatus}，身份信息不全，感觉自己像个陌生人。',
    '{ageDesc}，{healthStatus}，还没有完整的身份，希望能拥有完整的档案。',
    '{ageDesc}，{healthStatus}，缺少{missingItems}，请帮我补齐这些信息。',
    '{ageDesc}，{healthStatus}，档案缺了{missingItems}，像拼图少了几块，总觉得不完整。',
    '{ageDesc}，{healthStatus}，还没填全{missingItems}，在居民名册里总是排不到前面。'
  ],
  noTheme: [
    '{timeActivity}，{healthStatus}，但我还没有找到归属的社区，能帮我分配一个吗？',
    '{timeActivity}，{healthStatus}，还在流浪中，希望能找到一个温暖的家。',
    '{timeActivity}，{healthStatus}，没有社区的归属感，有点孤单。',
    '{timeActivity}，{healthStatus}，希望能加入一个适合我的社区。',
    '{timeActivity}，{healthStatus}，行李打包好了，就差一个能落脚的社区。',
    '{timeActivity}，{healthStatus}，在广场上张望许久，哪片屋檐才是我的家？'
  ],
  lonely: [
    '{ageDesc}，{healthStatus}，还没有被其他文档引用过，希望能和更多居民建立联系。',
    '{ageDesc}，{healthStatus}，社交圈太小了，希望能认识更多朋友。',
    '{ageDesc}，{healthStatus}，有点孤独，期待与其他居民产生联系。',
    '{ageDesc}，{healthStatus}，还没有朋友，希望能建立更多链接。',
    '{ageDesc}，{healthStatus}，安静地守在角落，期待哪篇笔记路过时认出我。',
    '{ageDesc}，{healthStatus}，从不曾被引用，像一颗还没被串起的珍珠。'
  ],
  noUpdate: [
    '{ageDesc}，{healthStatus}，还没有被编辑过，期待能有所成长。',
    '{ageDesc}，{healthStatus}，一直停留在原地，渴望进步和成长。',
    '{ageDesc}，{healthStatus}，从未被修改过，希望能有所发展。',
    '{ageDesc}，{healthStatus}，等待着被雕琢，期待蜕变。',
    '{ageDesc}，{healthStatus}，原封不动地躺了许久，也许该添一笔新注脚了。',
    '{ageDesc}，{healthStatus}，像未拆封的信，等你写下新的回音。'
  ],
  default: [
    '{timeActivity}，{healthStatus}，{seasonMessage}。',
    '{ageDesc}，{healthStatus}，{tagActivity}，生活很惬意。',
    '{ageDesc}，{healthStatus}，{weatherMessage}，一切安好。',
    '{timeActivity}，{healthStatus}，和邻居们相处得很融洽。',
    '{ageDesc}，{healthStatus}，每天都在进步一点点。',
    '{timeActivity}，{healthStatus}，{tagActivity}，享受当下的时光。',
    '{ageDesc}，{healthStatus}，感谢小镇给了我一个家。',
    '{timeActivity}，{healthStatus}，{tagActivity}，享受知识的滋养。',
    '{ageDesc}，{healthStatus}，{seasonMessage}，心情不错。',
    '{timeActivity}，{healthStatus}，{greeting}，今天也是美好的一天。',
    '{ageDesc}，{healthStatus}，{tagActivity}，期待明天的到来。',
    '{timeActivity}，{healthStatus}，{weatherMessage}，适合{tagActivity}。',
    '{ageDesc}，{healthStatus}，在小镇的日子过得很充实。',
    '{timeActivity}，{healthStatus}，{tagActivity}，感觉自己在成长。',
    '{ageDesc}，{healthStatus}，{seasonMessage}，生活充满希望。',
    '{ageDesc}，{healthStatus}，{weatherMessage}，小镇的心情也跟着暖了起来。',
    '{timeActivity}，{healthStatus}，{tagActivity}，把零碎知识串成了自己的项链。',
    '{ageDesc}，{healthStatus}，收到一封远方来信，心里暖暖的。',
    '{timeActivity}，{healthStatus}，{tagActivity}，在安静里把想法酿成了甜酒。',
    '{ageDesc}，{healthStatus}，{seasonMessage}，和邻居约好了明早去花园散步。'
  ]
}

const achievementMessages: Record<string, string[]> = {
  popular: [
    '{ageDesc}，{healthStatus}，被{referenceCount}篇文档引用，在小镇颇有名气！',
    '{ageDesc}，{healthStatus}，社交圈很广，是小镇的社交达人！',
    '{ageDesc}，{healthStatus}，被{referenceCount}位居民关注，真是受欢迎！',
    '{ageDesc}，{healthStatus}，人脉很广，在小镇有很多朋友！',
    '{ageDesc}，{healthStatus}，被{referenceCount}处笔记串联，是知识网络里的枢纽。',
    '{ageDesc}，{healthStatus}，到处都能见到我的身影，大家总爱引用我。'
  ],
  excellent: [
    '{ageDesc}，{healthStatus}，获得了满分评价，太开心了！会继续努力的！',
    '{ageDesc}，{healthStatus}，表现出色，是小镇的榜样居民！',
    '{ageDesc}，{healthStatus}，完美的档案，值得大家学习！',
    '{ageDesc}，{healthStatus}，优秀的居民，为你感到骄傲！',
    '{ageDesc}，{healthStatus}，被你打了满分，整个人都亮了起来。',
    '{ageDesc}，{healthStatus}，站在荣誉墙最前排，谢谢镇长的赏识！'
  ],
  improved: [
    '{ageDesc}，{healthStatus}，这次体检进步了{improvement}分，状态越来越好！',
    '{ageDesc}，{healthStatus}，进步很大，继续保持！',
    '{ageDesc}，{healthStatus}，努力没有白费，看到了明显的进步！',
    '{ageDesc}，{healthStatus}，越来越好，为你高兴！'
  ],
  complete: [
    '{ageDesc}，{healthStatus}，档案终于完整了，身份认同感更强了！',
    '{ageDesc}，{healthStatus}，完整的档案，完整的自我！',
    '{ageDesc}，{healthStatus}，身份信息齐全，感觉自己是真正的小镇居民了！',
    '{ageDesc}，{healthStatus}，档案完善，信心倍增！'
  ],
  birthday: [
    '{ageDesc}，今天是我的生日！感谢小镇的陪伴，祝我生日快乐吧！🎂',
    '{ageDesc}，生日到了！在小镇度过了{ageDays}天，感谢大家的陪伴！🎁',
    '{ageDesc}，今天是个特别的日子，我长大了一岁！🎉',
    '{ageDesc}，生日快乐！希望今年能有更多的成长和收获！🎊'
  ],
  knowledgeable: [
    '{ageDesc}，{healthStatus}，有{tagCount}个兴趣标签，{tagActivity}，是小镇的百事通！',
    '{ageDesc}，{healthStatus}，兴趣广泛，{tagActivity}，知识渊博！',
    '{ageDesc}，{healthStatus}，多才多艺，{tagActivity}，让人佩服！',
    '{ageDesc}，{healthStatus}，涉猎广泛，{tagActivity}，是个博学的居民！',
    '{ageDesc}，{healthStatus}，挂着{tagCount}枚兴趣徽章，{tagActivity}，随便聊啥都能接上话。',
    '{ageDesc}，{healthStatus}，{tagActivity}，是邻里们遇到难题时最先想到的人。'
  ],
  star: [
    '{ageDesc}，{healthStatus}，心情极佳且备受欢迎，是小镇的明星居民！',
    '{ageDesc}，{healthStatus}，又受欢迎又健康，简直是小镇的偶像！',
    '{ageDesc}，{healthStatus}，人气爆棚，状态完美，太厉害了！',
    '{ageDesc}，{healthStatus}，小镇之星，光芒四射！'
  ],
  updated: [
    '{ageDesc}，{healthStatus}，刚刚完成了一次更新，感觉焕然一新！',
    '{ageDesc}，{healthStatus}，内容更新了，更加丰富了！',
    '{ageDesc}，{healthStatus}，最近有了新变化，变得更好了！',
    '{ageDesc}，{healthStatus}，更新之后，感觉自己更有价值了！'
  ]
}

export const generateResidentMessage = (
  context: ResidentMessageContext,
  previousHealthScore?: number
): string => {
  const ageInfo = getAgeDescription(context.ageDays)
  const healthInfo = getHealthStatus(context.healthScore)
  const timeInfo = getTimeActivity()
  const tagInfos = getTagActivities(context.tags)
  
  const ageDesc = ageInfo.desc
  const healthStatus = healthInfo.status
  const timeActivity = timeInfo.activity
  const tagActivity = tagInfos.length > 0 
    ? tagInfos.map(t => `${t.icon}${t.activity}`).join('，')
    : '享受小镇的宁静时光'
  const seasonMessage = getSeasonMessage()
  const weatherMessage = getWeatherMessage()
  const greeting = getGreetingMessage()

  const params: Record<string, string> = {
    ageDesc,
    healthStatus,
    timeActivity,
    tagActivity,
    seasonMessage,
    weatherMessage,
    greeting,
    wordCount: context.wordCount.toString(),
    tagCount: context.tagCount.toString(),
    referenceCount: context.referenceCount.toString(),
    improvement: previousHealthScore 
      ? Math.max(0, context.healthScore - previousHealthScore).toString()
      : '0'
  }

  const selectRandom = (messages: string[]): string => {
    const msg = messages[Math.floor(Math.random() * messages.length)]
    return msg.replace(/{(\w+)}/g, (_, key) => params[key] || '')
  }

  // 周年生日窗口：每年生日 ± 3 天内触发（避免 floor 取整恰好跳过的边界情况）
  if (context.ageDays >= 365 && context.ageDays % 365 <= 3) {
    return selectRandom(achievementMessages.birthday)
  }

  if (context.isExcellent && context.healthScore >= 90) {
    return selectRandom(achievementMessages.star)
  }

  if (context.isExcellent) {
    return selectRandom(achievementMessages.excellent)
  }

  if (context.isPopular && context.referenceCount >= 10) {
    return selectRandom(achievementMessages.popular)
  }

  if (context.referenceCount >= 3) {
    return selectRandom(achievementMessages.popular)
  }

  if (previousHealthScore && (context.healthScore - previousHealthScore) > 10) {
    return selectRandom(achievementMessages.improved)
  }

  if (context.isAging && context.ageDays > 365) {
    return selectRandom(problemMessages.aging)
  }

  if (context.isAging && context.ageDays > 90) {
    return selectRandom(problemMessages.aging)
  }

  if (context.isFat && context.wordCount > 500) {
    return selectRandom(problemMessages.fat)
  }

  if (context.wordCount > 300) {
    return selectRandom(problemMessages.fat)
  }

  if (context.isThin && context.wordCount < 20) {
    return selectRandom(problemMessages.thin)
  }

  if (context.isIncomplete && context.completenessScore < 50) {
    const missingItems = []
    if (!context.tags.length) missingItems.push('标签')
    if (!context.hasTheme) missingItems.push('社区')
    if (!context.wordCount) missingItems.push('内容')
    params.missingItems = missingItems.join('、') || '信息'
    return selectRandom(problemMessages.incomplete)
  }

  if (!context.hasTheme) {
    return selectRandom(problemMessages.noTheme)
  }

  if (context.isLonely && context.referenceCount === 0 && context.ageDays > 30) {
    return selectRandom(problemMessages.lonely)
  }

  if (context.updateCount === 0) {
    return selectRandom(problemMessages.noUpdate)
  }

  if (context.tagCount >= 5 && context.healthScore >= 80) {
    return selectRandom(achievementMessages.knowledgeable)
  }

  if (context.completenessScore >= 80 && previousHealthScore && previousHealthScore < 50) {
    return selectRandom(achievementMessages.complete)
  }

  if (context.updateCount > 0 && context.healthScore >= 70) {
    return selectRandom(achievementMessages.updated)
  }

  return selectRandom(problemMessages.default)
}

// ── 居民心声（小镇公告板）──
// 从 index.tsx 的 useMemo 中提取，统一管理硬编码话术数组
export const NEW_RESIDENT_VOICES: string[] = [
  '我刚刚来到小镇，感觉这里好温暖！',
  '大家好！我是新来的「{name}」，请多多关照～',
  '终于找到组织了！期待在这里成长。',
  '刚来就感受到了小镇的热情，谢谢大家！'
]

export const HEALTHY_VOICES: string[] = [
  '今天心情特别好！感谢镇长的照顾～',
  '我状态很好，随时准备被引用！',
  '生活在这个小镇真幸福，每天都很充实！',
  '最近学到了很多，感觉自己越来越有价值了！'
]

export const EXCELLENT_VOICES: string[] = [
  '拿到3星好评太开心了！我会继续保持的！',
  '感谢镇长的认可，我会更加努力！',
  '成为优质居民是我的荣幸，谢谢大家！',
  '被评为优质居民，感觉自己闪闪发光！'
]

export const UPDATED_VOICES: string[] = [
  '刚刚被更新了，感觉焕然一新！',
  '谢谢镇长帮我完善内容，现在更全面了！',
  '更新后感觉自己更有价值了，感谢编辑！',
  '内容更精炼了，读起来更轻松～'
]