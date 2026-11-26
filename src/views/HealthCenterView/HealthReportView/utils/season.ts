/** 季节工具 - 单一真相源
 *  消除 residentMessages/generators/messageUtils/TownHeader 四处的独立季节判断 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

export interface SeasonData {
  season: Season
  seasonName: string
  seasonEmoji: string
  seasonDescription: string
  atmosphere: string
}

export function getSeasonData(now?: Date): SeasonData {
  const month = (now || new Date()).getMonth() + 1

  if (month >= 3 && month <= 5) {
    return { season: 'spring', seasonName: '春天', seasonEmoji: '🌸', seasonDescription: '万物复苏，生机盎然', atmosphere: '温暖' }
  }
  if (month >= 6 && month <= 8) {
    return { season: 'summer', seasonName: '夏天', seasonEmoji: '☀️', seasonDescription: '阳光明媚，热情洋溢', atmosphere: '热情' }
  }
  if (month >= 9 && month <= 11) {
    return { season: 'autumn', seasonName: '秋天', seasonEmoji: '🍂', seasonDescription: '金风送爽，硕果累累', atmosphere: '舒适' }
  }
  return { season: 'winter', seasonName: '冬天', seasonEmoji: '❄️', seasonDescription: '银装素裹，静谧祥和', atmosphere: '宁静' }
}

/** 简短季节字符串，兼容 residentMessages 旧接口 */
export function getSeason(): Season {
  return getSeasonData().season
}

/** 季节问候短句，用于小镇新闻 */
export function getSeasonGreeting(): string {
  const month = new Date().getMonth()
  if (month >= 2 && month <= 4) return '春天来了，万物复苏'
  if (month >= 5 && month <= 7) return '夏日炎炎，注意防暑'
  if (month >= 8 && month <= 10) return '金秋时节，硕果累累'
  return '寒冬腊月，注意保暖'
}

/** 季节居民活动描述，用于社区话术 */
export function getSeasonActivity(): string {
  const month = new Date().getMonth()
  if (month >= 2 && month <= 4) return '春日里居民们在花园赏花'
  if (month >= 5 && month <= 7) return '夏日里居民们在树荫下乘凉'
  if (month >= 8 && month <= 10) return '秋日里居民们在广场收获'
  return '冬日里居民们围炉取暖'
}
