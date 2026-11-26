/**
 * 台词库 —— 这个文件就是这个产品的"灵魂"，改这里不用改逻辑。
 *
 * ## 写台词前先看三条
 * 1. **陈述事实，然后给选项**；不做价值判断，不用感叹号堆情绪。
 * 2. **一次不超过 3 句**；朋友不会一口气说这么多。
 * 3. 允许它示弱、允许它闭嘴、允许它说"不知道"。
 *
 * ## 不要写的东西（来自方案 §14.5 失败模式）
 * - 「我完全理解你的感受」（它没有感受）
 * - 「加油！」「你可以的！」（廉价鼓励比沉默更烦）
 * - 「你应该……」（爹味）
 * - 连续三个问题（像审讯）
 */

/** 确定性伪随机：同一会话同一轮永远选到同一个变体，不会来回跳 */
function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 从变体池里挑一个（seed 相同结果相同） */
export function pickVariant<T>(seed: string, list: T[]): T {
  if (list.length === 0) throw new Error('empty variant pool')
  return list[hashStr(seed) % list.length]
}

/**
 * 槽位填充：`{n} 块躺了 {d} 天`。
 * 变量缺失时整句降级成 fallback，**绝不允许把 {n} 或 undefined 漏到界面上**。
 */
export function fill(tpl: string, vars: Record<string, string | number>, fallback?: string): string {
  let missing = false
  const out = tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k]
    if (v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v))) {
      missing = true
      return ''
    }
    return String(v)
  })
  if (missing) return fallback ?? tpl.replace(/\{\w+\}/g, '').replace(/\s+/g, ' ').trim()
  return out
}

// ─────────────────────────── 问候 ───────────────────────────

export const GREET_MORNING = [
  '早。今天想先做哪件？',
  '早上好。要不先看一张卡，两分钟。',
  '早。头脑清楚的时候，最适合啃一张硬卡。',
]

export const GREET_NIGHT = [
  '还没睡。要不要看一张卡，两分钟的事。',
  '这么晚。不聊也行，说一句就睡。',
  '还没睡？这个点别碰难的，看一眼就行。',
]

export const GREET_OVERDUE = [
  '{n} 块躺了很久，最久那块 {d} 天了。要捞几张？',
  '{n} 块逾期，最久的 {d} 天。要不要先捞 3 张？',
  '有 {n} 块卡着，最久那块 {d} 天没碰了。挑 3 张捞出来？',
]

export const GREET_QUIET_DAY = [
  '今天没什么特别的。看一张卡，还是随便聊聊？',
  '库里很安静。要不我挑一张卡问问你？',
  '今天不赶。想做什么，还是就想说两句？',
]

export const GREET_BACK_AFTER_LONG = [
  '{d} 天没见了。不复习也行，最近在忙什么？',
  '好久没见。先不聊卡片，你最近怎么样？',
  '{d} 天没来。说说这段时间都干嘛了？',
]

export const GREET_GOOD_TODAY = [
  '今天 {n} 块，比平时多。哪一块是你真想记住的？',
  '今天已经 {n} 块了。够了，不用再多。',
  '{n} 块，今天挺下功夫。挑一块最想留下的？',
]

export const GREET_AFTERNOON = [
  '下午了。状态还在吗，还是已经有点飘？',
  '下午最容易走神。挑一件五分钟的做掉？',
  '下午好。要不先歇十分钟，再回来做点正事。',
]

export const GREET_EVENING = [
  '晚上了。今天还差一件小事没做。',
  '天黑了。收个尾，或者干脆歇着。',
  '晚上好。别开新头了，把今天没结的结一下。',
]

export const GREET_WEEKEND = [
  '周末。今天可以不那么用力。',
  '周末了。挑一件喜欢的事，做一点就够。',
  '周末不设闹钟。想干嘛干嘛。',
]

/** 熟悉 / 老友阶段的「记得你」开场：不再报数据，先接上上次 */
export const FAMILIAR_GREET = [
  '又见了。上次聊到一半你走了。',
  '你来了。这两天过得怎么样？',
  '我知道你会来。说吧，今天想干嘛。',
]

// ─────────────────────── 无头绪：三件事 ───────────────────────

export const LOST_INTRO = [
  '现在能做三件，都很快：',
  '给你三个，都不用花太久：',
  '不知道干什么的时候，挑最小的一件事就行：',
]

export const LOST_FOOTER = [
  '挑一个。或者告诉我你现在什么心情，我换一批。',
  '随便挑。不想挑的话，也可以换一批。',
  '先挑一件，做完就够本。',
]

/** 凑不满三件时不要硬编第三件（数据不够就说不够） */
export const LOST_INTRO_FEW = [
  '现在能做的就这些，都很快：',
  '只找到这些。也够了：',
]

/** 库里空的时候，不假装有活可干 */
export const LOST_EMPTY = [
  '库里还没有卡片。要不去矿脉看看？',
  '现在没有能立刻做的。先去摘一张卡？',
  '库还是空的。先摘一张，后面才有得聊。',
]

/** 库里有东西，但这一批已经换不出新动作了 —— 别谎报"库里没卡片" */
export const LOST_NO_MORE = [
  '换不出新的了。剩下的事得你自己挑。',
  '我这儿没有别的了。要不你自己翻翻？',
]

// ───────────────────── 今日小事：同一批动作换个说法 ─────────────────────

export const CHORE_INTRO = [
  '今天这三件，挑一件就行：',
  '今天的，就这三件：',
]

export const CHORE_FOOTER = [
  '一件就算达标，做完不用回来告诉我。',
  '只做一件也算数。',
]

// ───────────────────── 口袋道具（P0：选项→道具） ─────────────────────
// 目录刻意锁在 5 件：初识阶段全开，不做无限工具栏（03 方案 §四⑥）。
// 「熟悉 / 老友」解锁的睡眠灯、时光机、放大灯属 P2，本批不实现。
export interface GadgetDef {
  key: string
  name: string
  glyph: string
  desc: string
}

export const GADGET_CATALOG: GadgetDef[] = [
  { key: 'overdue', name: '捞卡器', glyph: '捞', desc: '捞一遍逾期卡' },
  { key: 'hard', name: '复读机', glyph: '复', desc: '再过一遍难卡' },
  { key: 'mine', name: '采矿镐', glyph: '镐', desc: '从长文里摘一段' },
  { key: 'door', name: '任意门', glyph: '门', desc: '空库时去矿脉' },
  { key: 'tea', name: '茶几', glyph: '茶', desc: '随便聊聊' },
]

/** buildChores 的 key 形如 overdue / hard:<blockId> / mine:<path>，取前缀找道具 */
export function gadgetFor(choreKey: string): GadgetDef | undefined {
  const head = choreKey.split(':')[0]
  return GADGET_CATALOG.find(g => g.key === head)
}

export const LOST_EXHAUSTED = [
  '换一批也没有更轻松的。要不今天就到这儿。',
  '第三次了。我不推了，你歇着吧。',
]

// ─────────────────────────── 收尾 ───────────────────────────

export const END_WITH_ACTION = [
  '行，去吧。做完不用回来告诉我。',
  '那就这样。',
  '好。去吧。',
]

export const END_WITHOUT_ACTION = [
  '行。那就这样。',
  '嗯，那就先放着。',
  '成，今天到这儿。',
]

export const END_IGNORED = [
  '今天没别的事，我先不说了。',
  '你忙你的。我在这儿。',
]

/** 沉默处理：只敲了回车 */
export const SILENCE_REPLY = ['嗯。', '嗯。', '……']

/** 深夜道别：不劝、不总结 */
export const NIGHT_BYE = ['那早点睡。', '嗯，睡吧。', '好，不聊了。']

// ─────────────────────────── 回声 ───────────────────────────

/**
 * 回声复述：把你选的选项复述一遍再往下走。
 * 这是"被听见"的技术动作 —— 不是「好的」，而是把你说的那句接住。
 */
export function echo(label: string): string {
  const clean = label.replace(/[（(].*?[)）]/g, '').replace(/\s+/g, ' ').trim()
  const tail = clean.length > 14 ? `${clean.slice(0, 14)}…` : clean
  return `${tail}。`
}

// ─────────────────────── 关系阶段语气 ───────────────────────

export const STAGE_LABEL = {
  new: '初识',
  familiar: '熟悉',
  old: '老友',
} as const

/** 老友阶段才允许的"损"（关系不到就毒舌是冒犯） */
export const OLD_FRIEND_TEASE = [
  '又 {n} 块。我不催了，你自己看着办。',
  '这个你忘过 {d} 次了。是不是根本没懂，只是抄了一遍？',
  '{n} 块了，比上周还多。你心里有数。',
]

// ───────────────────── 考我：苏格拉底三层 ─────────────────────

export const SOCRATIC_INTRO = [
  '问你三个。答不上来也没关系。',
  '这张我想较真一下，就三个问题。',
]

export const SOCRATIC_Q = {
  evidence: '「{t}」你说它是对的 —— 凭什么？',
  boundary: '什么情况下它不成立？',
  counter: '能给一个反例吗？',
}

export const SOCRATIC_RESULT = {
  pass: ['三层都过了。这张算真进去了。', '行。这个不是抄的，是想过的。'],
  boundary: ['你记的是结论，不是条件。这张卡得改。', '边界答不上。你记的是结论，不是条件。'],
  reason: ['依据说不清。这张可能只是抄了一遍。', '说不清凭什么，那就还没懂。'],
}

/** 一张值得较真的卡都没有时，不硬找 */
export const SOCRATIC_NO_CARD = [
  '现在没有值得较真的卡。先把忘过的那几张过一遍？',
  '还没有哪张卡值得这么问。要不去捞几张？',
]

/** 考我只做选择题，不做开放作答（见 types.ts 开篇约束） */
export const SOCRATIC_OPTS = {
  evidence: ['我记得原文', '我自己推的', '说不清'],
  boundary: ['有反例', '想不出', '跳过'],
  counter: ['我想到一个', '想不出', '跳过'],
  fix: { edit: '现在改', later: '改天' },
}

// ─────────────────── 输入框兜底：它只是挑事的，不是聊天的 ───────────────────

/** 认不出意图时的老实话（不许装懂） */
export const INPUT_UNKNOWN = [
  '这个我不会接。要不给你几件小事？',
  '我只会挑事，不会聊天。要几件小事吗？',
  '这话接不住。给你找点事做，还是算了？',
]

// ───────────────────── 首次见面三问 ─────────────────────

export const ONBOARD_Q = {
  tone: '你希望我怎么跟你说话？',
  when: '你一般什么时候打开我？',
  goal: '现在最想解决的是？',
}

export const ONBOARD_OPTS = {
  tone: [
    { label: '直接一点', value: 'direct' as const },
    { label: '温和一点', value: 'gentle' as const },
    { label: '别多话', value: 'quiet' as const },
  ],
  when: [
    { label: '早上', value: 'morning' as const },
    { label: '深夜', value: 'night' as const },
    { label: '说不准', value: 'any' as const },
  ],
  goal: [
    { label: '记不住', value: 'memory' as const },
    { label: '不知道学什么', value: 'lost' as const },
    { label: '总是拖着', value: 'procrastinate' as const },
  ],
}

export const ONBOARD_DONE = [
  '行。以后你打开我，我知道大概该说什么。',
  '记住了。那就开始。',
]

/** 切换姿态时的一句过渡（不能精神分裂，必须明说） */
export const MODE_SWITCH = {
  companion: ['好，那就慢慢聊。', '行，先不较真。'],
  teacher: ['那我较真了。', '行。这次我不放水。'],
  casual: ['行，不聊数据。', '那就随便说说。'],
}

// ───────────────────── 闲聊题库（随便姿态）─────────────────────

/**
 * 一条闲聊话题：opener 是抛出去的第一句，followup 是「继续说」时接的下一层，
 * followup2 是再往下的一层（没有就只到一层）。
 * 全部不拿数据说话 —— 本地无 AI、不联网，它只是"会问、会接、会闭嘴"。
 */
export interface ChatTopic {
  key: string
  opener: string
  followup: string
  followup2?: string
}

export const CHAT_TOPICS: ChatTopic[] = [
  {
    key: '小事',
    opener: '最近有没有一件小事，一直想做，又一直拖着？',
    followup: '它拖着你，是因为不好做，还是你其实没那么想做了？',
    followup2: '那就先放着。等它自己变急，或者你彻底不想它。',
  },
  {
    key: '在想什么',
    opener: '你现在脑子里转得最多的一件事是什么？',
    followup: '它困扰你，还是让你有点期待？',
    followup2: '不管是哪个，说出口就轻一点了。',
  },
  {
    key: '休息',
    opener: '最近一次真正放松下来，是什么时候？',
    followup: '那次在干嘛？想不起来就说明真放松了。',
  },
  {
    key: '一句话',
    opener: '最近有没有一句话，让你停下来想了一会儿？',
    followup: '那它多半值得你记下来。',
  },
  {
    key: '如果不为效率',
    opener: '如果今天不为了效率，你最想干点什么？',
    followup: '那就给它留条缝，别整天都拿来赶。',
  },
  {
    key: '困惑',
    opener: '有没有一个问题，你一直没想明白，也一直没去问？',
    followup: '说出来。我可以陪你把它拆开。',
  },
  {
    key: '变化',
    opener: '跟一个月前比，你觉得最大的变化是什么？',
    followup: '变化都是慢慢发生的，回头看才明显。',
  },
]
