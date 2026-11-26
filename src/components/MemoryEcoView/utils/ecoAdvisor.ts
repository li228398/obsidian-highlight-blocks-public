/**
 * 生态系统状态顾问（ecoAdvisor）
 * 为记忆森林各区域（新叶堆/黄叶堆/落叶堆/冻土区/果仓）生成数据驱动的状态提醒与建议。
 * 设计原则：
 * - 非硬编码：文案由实时数据（数量/天数/养分等）拼装，阈值分级决定语气(tone)；
 * - 同一天内确定性（用日期做种子挑选文案变体），避免每次渲染跳变；
 * - 生态话术：以"护林员观察记录"口吻描述，附可执行建议。
 */

export type EcoTone = 'good' | 'info' | 'warn' | 'danger'

export interface EcoAdvice {
  tone: EcoTone
  icon: string
  message: string
  suggestion?: string
}

/** 同一天内确定性地从变体中挑一条（避免渲染间跳动） */
function pick(variants: string[], extraSeed = 0): string {
  const seed = new Date().getDate() + extraSeed
  return variants[Math.abs(seed) % variants.length]
}

/**
 * 🧭 全局总建议（§14.2 ③）：把各区域建议**收敛成一条**，按"最需要动手的事"排序：
 * 快冻结 > 已掉落 > 今日/即将到期 > 待采摘 > 一切正常。
 *
 * 为什么要收：主视图原先有 5 条建议条（新叶/松动/落叶/冻土/果仓）各说一句，用户要读五遍才知道
 * 先干哪件。现在只留一条 + 一个数字，细则收进「明细」开关（默认收起，随时可展开 —— 不丢入口）。
 */
export function adviseOverall(p: {
  dueToday: number
  upcoming: number
  overdue: number
  freezeRiskSoon: number
  waitingFruit: number
}): EcoAdvice {
  const { dueToday, upcoming, overdue, freezeRiskSoon, waitingFruit } = p
  if (freezeRiskSoon > 0) {
    return {
      tone: 'danger',
      icon: '⏳',
      message: `${overdue} 片落叶待分解，其中 ${freezeRiskSoon} 片将在 7 天内沉入冻土`,
      suggestion: '先救临近冻结的落叶：复习即分解，可回收养分 +8',
    }
  }
  if (overdue > 0) {
    return {
      tone: 'warn',
      icon: '🍂',
      message: `今天有 ${dueToday + upcoming} 块该复习，其中 ${overdue} 片落叶已掉落待分解`,
      suggestion: '从落叶堆最旧的那片开始复习',
    }
  }
  if (dueToday + upcoming > 0) {
    return {
      tone: 'info',
      icon: '🌱',
      message: `今天有 ${dueToday + upcoming} 块该复习${dueToday > 0 ? `（马上到期 ${dueToday} 块）` : ''}`,
      suggestion: '趁它们还挂在树上，读完就浇一次水',
    }
  }
  if (waitingFruit > 0) {
    return {
      tone: 'good',
      icon: '🍏',
      message: `没有到期卡片；果仓里有 ${waitingFruit} 颗果实待采摘`,
      suggestion: '顺手把成熟的果实收进果仓',
    }
  }
  return {
    tone: 'good',
    icon: '✨',
    message: '今天没有该复习的卡片，森林很安静',
    suggestion: '保持节奏，明天见',
  }
}

/** 🌿 新叶堆：新卡（未排程）+ 今日到期 */
export function adviseNewLeaf(p: { newCards: number; dueToday: number; upcoming: number }): EcoAdvice {
  const { newCards, dueToday } = p
  if (newCards === 0 && dueToday === 0) {
    return {
      tone: 'good',
      icon: '🌱',
      message: pick([
        '苗圃静悄悄，暂时没有等待照料的新芽',
        '新叶区一片安宁，所有幼苗都已按时浇过水',
      ]),
      suggestion: '可以去创建新的高亮卡片，为森林添一株新苗',
    }
  }
  if (dueToday > 0) {
    return {
      tone: 'warn',
      icon: '💧',
      message: `今天有 ${dueToday} 片新叶等待浇水${newCards > 0 ? `，苗圃里还有 ${newCards} 颗新种子未发芽` : ''}`,
      suggestion: '优先完成今日到期的浇水，再照看新种子（首次复习后种子才进入生长周期）',
    }
  }
  return {
    tone: 'info',
    icon: '🌰',
    message: `${newCards} 颗新种子静候第一次浇水`,
    suggestion: '完成首次复习即可让种子破土，进入 FSRS 生长排程',
  }
}

/** 🍋 黄叶堆：即将到期（含今日已排程） */
export function adviseYellow(p: { upcoming: number; dueToday: number }): EcoAdvice {
  const total = p.upcoming + p.dueToday
  if (total === 0) {
    return {
      tone: 'good',
      icon: '🌿',
      message: pick([
        '叶片常绿，近几日没有临近到期的卡片',
        '树冠郁郁葱葱，暂无泛黄迹象',
      ]),
      suggestion: '保持当前复习节奏即可',
    }
  }
  if (total > 5) {
    return {
      tone: 'warn',
      icon: '🍂',
      message: `黄叶渐多：${total} 片叶子即将到期${p.dueToday > 0 ? `（今日到期 ${p.dueToday}）` : ''}`,
      suggestion: '建议用「批量复习」分批处理，别等它们枯落成落叶',
    }
  }
  return {
    tone: 'info',
    icon: '🍃',
    message: `${total} 片叶子开始泛黄`,
    suggestion: '现在顺手复习，可让它们重返常绿',
  }
}

/** 🍂 落叶堆：逾期卡（sinkShallow = 掉落满多少天沉入冻土，来自设置，默认 30） */
export function adviseLitter(p: { overdue: number; maxDaysOverdue: number; freezeRiskSoon: number; sinkShallow?: number }): EcoAdvice {
  const { overdue, maxDaysOverdue, freezeRiskSoon } = p
  const sinkShallow = p.sinkShallow ?? 30
  if (overdue === 0) {
    return {
      tone: 'good',
      icon: '✨',
      message: pick([
        '林间地面干净清爽，没有落叶堆积',
        '落叶堆空空如也——森林代谢通畅',
      ]),
      suggestion: '这是最好的状态，继续保持',
    }
  }
  if (freezeRiskSoon > 0) {
    return {
      tone: 'danger',
      icon: '⏳',
      message: `${overdue} 片落叶待分解，其中 ${freezeRiskSoon} 片将在 7 天内沉入冻土`,
      suggestion: '优先复习临近冻结的落叶：复习即分解，可回收养分 +8',
    }
  }
  if (maxDaysOverdue >= 20) {
    return {
      tone: 'warn',
      icon: '🍂',
      message: `${overdue} 片落叶待分解，最久的已躺了 ${maxDaysOverdue} 天（满 ${sinkShallow} 天将沉入冻土）`,
      suggestion: '先从最旧的落叶开始复习，避免它们冰封',
    }
  }
  return {
    tone: 'info',
    icon: '🍁',
    message: `${overdue} 片落叶待分解${maxDaysOverdue > 0 ? `（最久 ${maxDaysOverdue} 天）` : ''}`,
    suggestion: '复习逾期卡可将落叶分解为养分（+8），攒着日后解冻用',
  }
}

/** 🧊 冻土区：冰封卡 + 苔原中间态 */
export function adviseGlacier(p: {
  totalFrozen: number
  bottomCount: number
  tundraCount: number
  nutrients: number
  alarmLevel: string
}): EcoAdvice {
  const { totalFrozen, bottomCount, tundraCount, nutrients, alarmLevel } = p
  if (totalFrozen === 0 && tundraCount === 0) {
    return {
      tone: 'good',
      icon: '🏞️',
      message: pick([
        '冻土层空无一物，地下水循环通畅',
        '没有卡片被冰封——森林的记忆循环很健康',
      ]),
      suggestion: '按时复习落叶即可持续保持',
    }
  }
  if (tundraCount > 0 && totalFrozen === 0) {
    return {
      tone: 'info',
      icon: '🏔️',
      message: `${tundraCount} 张卡已经解冻，等一次复习就归位`,
      suggestion: '复习一次，它们就回到正常生长周期',
    }
  }
  if (alarmLevel !== 'normal' || bottomCount > 0) {
    const bottomPart = bottomCount > 0 ? `，其中 ${bottomCount} 张已入底层永冻` : ''
    return {
      tone: alarmLevel === 'critical' ? 'danger' : 'warn',
      icon: '🚨',
      message: `冻土积压 ${totalFrozen} 张${bottomPart}${tundraCount > 0 ? `；另有 ${tundraCount} 张已解冻待复习` : ''}`,
      suggestion: nutrients >= 10
        ? `当前养分 ${nutrients}，足够解冻浅冻（5 养分/张）——建议从浅冻开始批量解冻`
        : `当前养分仅 ${nutrients}，先去复习落叶堆回收养分（每张 +8）再来解冻`,
    }
  }
  return {
    tone: 'info',
    icon: '❄️',
    message: `冻土中封存 ${totalFrozen} 张${tundraCount > 0 ? `，其中 ${tundraCount} 张已解冻待复习` : ''}`,
    suggestion: nutrients >= 5
      ? `养分 ${nutrients} 可解冻浅冻（5 养分/张），把沉睡的记忆叫醒`
      : '养分不足，复习落叶可回收养分用于解冻',
  }
}

/** 🍎 果仓：果实与工具储备 */
export function adviseFruit(p: { total: number; manual: number; review: number; tools: number; waiting?: number }): EcoAdvice {
  const { total, manual, review, tools, waiting = 0 } = p
  if (waiting > 0 && total === 0) {
    return {
      tone: 'warn',
      icon: '🍏',
      message: '森林里有 ' + waiting + ' 枚果实已经成熟，正等待采摘入库',
      suggestion: '到果仓区「等待采摘」标签页，一键把成熟的果实收进果仓',
    }
  }
  if (waiting > 0) {
    return {
      tone: 'info',
      icon: '🍏',
      message: '果仓已储 ' + total + ' 枚（手动 ' + manual + ' · 自然 ' + review + '），另有 ' + waiting + ' 枚在森林里等待采摘',
      suggestion: '顺手把等待采摘的果实收进果仓，别让成熟的资产散落林间',
    }
  }
  if (total === 0) {
    return {
      tone: 'info',
      icon: '🧺',
      message: pick([
        '果仓还空着，第一枚果实值得期待',
        '仓库的木架擦得干净，等待第一批收成',
      ]),
      suggestion: '卡片历练满 6 次（netReps≥6）会自然结果，也可手动采摘成熟卡片',
    }
  }
  return {
    tone: 'good',
    icon: '🍎',
    message: `果仓已储 ${total} 枚果实（复习成熟 ${review} · 手动采摘 ${manual}）`,
    suggestion: tools > 0
      ? `工具库还有 ${tools} 件道具可用；果实也可播种，复活为新卡再入生长循环`
      : '果实可播种复活为新卡，让知识资产再次进入生长循环',
  }
}
