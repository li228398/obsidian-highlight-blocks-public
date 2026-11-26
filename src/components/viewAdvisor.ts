import type { EcoAdvice } from './MemoryEcoView/utils/ecoAdvisor'

function pick(arr: any, seed: any) {
  return arr[Math.abs(Math.floor(seed)) % arr.length]
}
function daySeed() {
  const d = new Date()
  return d.getFullYear() * 372 + (d.getMonth() + 1) * 31 + d.getDate()
}

// 浏览视图：基于收藏总量 / 当前筛选
export function adviseBrowse(p: any): EcoAdvice {
  const total = p.total
  const filtered = p.filtered
  const filterType = p.filterType
  const filterValue = p.filterValue
  if (total === 0) {
    return {
      tone: 'info',
      icon: '📂',
      message: '收藏夹还是空的',
      suggestion: '在笔记里选中文字，用高亮块把闪念存进来',
    }
  }
  if (filterType) {
    const kind = filterType === 'theme' ? '主题' : '标签'
    return {
      tone: 'info',
      icon: '📂',
      message: '正在按' + kind + '「' + filterValue + '」筛选，命中 ' + filtered + ' 条',
      suggestion: '筛选后批量复习或导出，效率更高',
    }
  }
  const variants = [
    '已收藏 ' + total + ' 条高亮，知识的矿脉越挖越宽',
    '仓库里有 ' + total + ' 条高亮，定期回看才不会蒙尘',
    total + ' 条高亮在册，给重要的想法点个收藏吧',
  ]
  return {
    tone: 'good',
    icon: '📂',
    message: pick(variants, daySeed() + total),
    suggestion: '按主题归类，复习时脉络更清晰',
  }
}

// 引用视图：基于参与双链的块数 / 悬空链接数
export function adviseReference(p: any) {
  const total = p.total
  const linked = p.linked
  const dangling = p.dangling
  if (total === 0) {
    return {
      tone: 'info',
      icon: '🔗',
      message: '还没有引用关系',
      suggestion: '在笔记里用 [[高亮块]] 链接相关想法，织成知识网',
    }
  }
  if (linked === 0) {
    return {
      tone: 'info',
      icon: '🔗',
      message: '共 ' + total + ' 条高亮，但彼此还没有连起来',
      suggestion: '用 [[高亮块]] 把相关想法串起来，回忆提取路径更多',
    }
  }
  if (dangling > 0) {
    return {
      tone: 'warn',
      icon: '🔗',
      message: linked + ' 条高亮彼此相连，但有 ' + dangling + ' 处链接悬空',
      suggestion: '悬空链接多因块被删除或改名，到引用视图可一键修复',
    }
  }
  return {
    tone: 'good',
    icon: '🔗',
    message: linked + ' 条高亮已织成引用网络',
    suggestion: '引用越密，越能在复习时互相唤醒',
  }
}

// Flomo 视图：基于总量 / 近 7 天新增
export function adviseFlomo(p: any): EcoAdvice {
  const total = p.total
  const recent7 = p.recent7
  if (total === 0) {
    return {
      tone: 'info',
      icon: '📝',
      message: 'Flomo 流还是空的',
      suggestion: '随手记一条今日灵感，它会按时间自然成流',
    }
  }
  if (recent7 === 0) {
    return {
      tone: 'warn',
      icon: '📝',
      message: '共 ' + total + ' 条记录，但近 7 天没有新动静',
      suggestion: '今天的灵感别让它溜走，记一条吧',
    }
  }
  return {
    tone: 'good',
    icon: '📝',
    message: '近 7 天新增 ' + recent7 + ' 条，灵感正在流动',
    suggestion: '给重要的想法点个收藏，沉淀成精华',
  }
}
