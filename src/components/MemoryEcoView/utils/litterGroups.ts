import { LitterItem } from '../types'
import { GLACIER_SINK_DEFAULT } from '../constants'

/**
 * 落叶堆分组（规矩 B）：**一个块只出现在一个分组里**，扫一眼就分得清轻重。
 *
 * 抽成纯函数是为了能钉住一条曾经踩过的坑：
 * 「刚开始学」的卡 `daysOverdue` **恒为 0**（`index.tsx` 构建落叶堆时硬编码），
 * 只按天数切档会让它们**一个分组都匹配不到** ——
 * 树头计数把它们算进去、列表里却看不见（"说好的 N 片落叶呢"）。
 * 所以这批卡必须**单独成组**，且逾期各档要显式排除它们。
 *
 * 档位边界跟着 `sinkShallow` 走（= 掉落满多少天沉入冻土，可在设置里改）：
 * 档位文案里写"快冻上了 / 该抢救了"就必须和真正的冻结线一致，
 * 否则会出现"分组说 30 天要冻结、设置里改成 60 天"这种各说各话。
 */
export interface LitterGroup {
  label: string
  tone: string
  items: LitterItem[]
}

/** 逾期分档。与「今日队列」的 `TodayQueueTier` 是同一套划分，文案共用 `overdueTierText`。 */
export type OverdueTier = 'learning' | 'recent' | 'nearFreeze' | 'critical'

function normShallow(sinkShallow?: number): number {
  return Number.isFinite(sinkShallow) ? Math.max(1, Math.round(sinkShallow as number)) : GLACIER_SINK_DEFAULT.shallow
}

/**
 * 逾期分档文案 —— **落叶堆分组与今日队列的唯一来源**。
 *
 * 为什么抽出来：这两处原先各写一份同样的四档文案（连"即将沉冻土"这种带后果的措辞都是
 * 复制的），改一处忘另一处就会出现「队列说 30 天该抢救、落叶堆说 60 天」的各说各话。
 *
 * 措辞本身也做了收敛（方案 §四 · 名词 24 → 6）：只用「逾期 N 天」+ 一句后果，
 * 去掉「常规积压」这类没有信息量的后缀；「学习中」是调度器术语，对外说「刚开始学的」。
 */
export function overdueTierText(tier: OverdueTier, sinkShallow?: number): string {
  const shallow = normShallow(sinkShallow)
  const firstHi = Math.min(7, shallow)   // 常压档：shallow 很小（如 7 天）时不会越界
  switch (tier) {
    case 'learning': return '刚开始学的'
    case 'recent': return `逾期 1-${firstHi} 天`
    case 'nearFreeze': return `逾期 8-${shallow} 天 · 快冻上了`
    case 'critical': return `逾期 ${shallow + 1} 天以上 · 该抢救了`
  }
}

/** 分组顺序：刚开始学的 → 逾期由近到远。空组不返回（调用方不用再 filter） */
export function groupLitterOverdue(
  overdue: LitterItem[],
  sinkShallow: number = GLACIER_SINK_DEFAULT.shallow,
): LitterGroup[] {
  const shallow = normShallow(sinkShallow)

  const buckets: LitterGroup[] = [
    {
      label: overdueTierText('recent', shallow),
      tone: '#a16207',
      items: overdue.filter(i => !i.isLearning && (i.daysOverdue || 0) >= 1 && (i.daysOverdue || 0) <= Math.min(7, shallow)),
    },
  ]
  if (shallow > 7) {
    buckets.push({
      label: overdueTierText('nearFreeze', shallow),
      tone: '#b45309',
      items: overdue.filter(i => !i.isLearning && (i.daysOverdue || 0) >= 8 && (i.daysOverdue || 0) <= shallow),
    })
  }
  buckets.push({
    label: overdueTierText('critical', shallow),
    tone: '#b91c1c',
    items: overdue.filter(i => !i.isLearning && (i.daysOverdue || 0) > shallow),
  })

  return [
    { label: overdueTierText('learning', shallow), tone: '#0284c7', items: overdue.filter(i => i.isLearning) },
    ...buckets,
  ].filter(g => g.items.length > 0)
}
