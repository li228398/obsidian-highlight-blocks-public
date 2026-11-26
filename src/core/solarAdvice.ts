/**
 * 知识节气·主动建议生成（纯数据层，零 Obsidian/React 依赖，可单测）
 * 2026-08-07 优化：把 FieldManorView 内联的「策略与行动建议 / 节奏舒缓」逻辑下沉到此，
 * 单一来源、可单测、主文件变瘦；不新建子目录（克制模块化，防文件夹膨胀）。
 *
 * 设计定位（呼应产品价值点）：
 *   - 从「被动看数据」变为「主动给建议」：用户每周开一次面板，就知道接下来怎么做，不自己拍脑袋。
 *   - 心理上的舒缓与秩序感：精力像四季起伏，低落（冬眠/休耕）期只给「轻量清理」建议，不逼深度处理。
 *
 * 仅依赖 core/types（allowed 层）。
 */
import type { PastureData } from '../types'

export interface StrategyCounts {
  threeStar: number
  fishTank: number
  unbound: number
  dormant: number
  compost: number
  fieldCandidates: number
  pendPasture: number
}

export interface StrategyAction {
  text: string
  tab: string
  kind?: 'go' | 'toWorkshop' | 'batch'
  ids?: string[]
  mode?: 'field' | 'pasture'
}

export interface MoodClimateLite {
  tone: string
  toneEmoji: string
  trendWord: string
  positive: number
  negative: number
}

/**
 * 生成「策略与行动建议」列表（直接给命令，用户照做即可）。
 * 纯函数：输入已算好的计数 + 必要的 id 列表，输出建议数组，不碰任何副作用。
 */
export function buildStrategyActions(
  counts: StrategyCounts,
  ctx: {
    threeStarIds: string[]
    fishTankCount: number
    pendPastureIds: string[]
    fieldCandidateIds: string[]
  }
): StrategyAction[] {
  const acts: StrategyAction[] = []
  if (counts.threeStar > 0)
    acts.push({ text: '🛠 送 ' + counts.threeStar + ' 张 ⭐3 优质卡进工坊拼接', tab: 'workshop', kind: 'toWorkshop', ids: ctx.threeStarIds })
  if (ctx.fishTankCount > 0)
    acts.push({ text: '⭐ 收藏 ' + ctx.fishTankCount + ' 块待加工：送工坊 / 放初筛', tab: 'fishery', kind: 'go' })
  if (counts.unbound > 0)
    acts.push({ text: '🔖 去集市为 ' + counts.unbound + ' 条计划引用绑定写作台文档', tab: 'market', kind: 'go' })
  if (counts.dormant > 0)
    acts.push({ text: '🌙 处理 ' + counts.dormant + ' 块长期不动的（找回 / 粉碎）', tab: 'barn', kind: 'go' })
  if (counts.compost > 5)
    acts.push({ text: '🗑 清理 ' + counts.compost + ' 张丢弃 / 归档堆积（旧料 7 天内可找回）', tab: 'barn', kind: 'go' })
  if (counts.fieldCandidates > 0)
    acts.push({ text: '🌱 收件箱还有 ' + counts.fieldCandidates + ' 张待处理', tab: 'field', kind: 'batch', mode: 'field', ids: ctx.fieldCandidateIds })
  if (counts.pendPasture > 0)
    acts.push({ text: '📋 良田待选去处 ' + counts.pendPasture + ' 张 → 一键开批量翻阅', tab: 'pasture', kind: 'batch', mode: 'pasture', ids: ctx.pendPastureIds })
  return acts
}

/**
 * 节奏舒缓建议：精力像四季起伏，低落期不逼深度处理。
 * 返回建议文本；仅在「情绪偏低落」或「产出预计下降」时给出，平时返回空串（不刷屏）。
 */
export function rhythmAdvice(mood: MoodClimateLite | null | undefined, trendDown: boolean): string {
  if (!mood) return ''
  const lowMood = mood.negative > mood.positive
  if (lowMood && trendDown)
    return '🌧 近期心情偏低、产出也预计下滑——进入「休耕期」：今天只做轻量清理（丢几块没用的、清收件箱）即可，不必逼自己深度处理，保护好精力。'
  if (lowMood)
    return '🌫 心情近期偏低——给自己松口气：先做 1 件最轻的待办（如清收件箱），有余力再开深度处理。'
  if (trendDown)
    return '⚠ 产出预计下滑——节奏放缓很正常，设定一个小目标（本周加工 3 张）比突击更可持续。'
  return ''
}

/**
 * 每周一句话行动摘要：把建议列表浓缩成一句，呼应「每周开一次就知道接下来怎么做」。
 * 优先挑最该做的 1 件事；无建议时给正向反馈。
 */
export function weeklyOneLiner(acts: StrategyAction[], mood: MoodClimateLite | null | undefined): string {
  if (acts.length === 0)
    return mood && mood.negative > mood.positive
      ? '✅ 当前运转良好，且你心情偏低——这周就安心休耕，按需轻量整理即可。'
      : '✅ 当前运转良好，保持节奏即可，本周无需额外动作。'
  const top = acts[0]
  const rest = acts.length - 1
  return '⭐ 本周优先：' + top.text + (rest > 0 ? '（另有 ' + rest + ' 项待办，展开可见）' : '')
}

/**
 * 已废弃（2026-10-13 删除）：原实现读 `pd.pastureInfo`，但 PastureData 里并没有这个字段
 * （它是 FieldManorView 实时算出的 Map，从不落盘），所以恒返回 [] —— 是个"看着能用其实坏了"的陷阱。
 * 待分流口径已下沉为纯函数 `fieldManorService.computePendingDispatchIds`，
 * 由知识田野视图算好后同步到 `plugin.fmPendingDispatchIds` 供其他面板复用。
 */

