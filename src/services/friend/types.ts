/**
 * 虚拟朋友视图 · 类型定义（2026-10-20 第 1 批）
 *
 * 设计约束（见《虚拟朋友对话视图方案》§二）：
 *   - 没有"开放作答"轮次：每一轮都由它提问 + 给 2–4 个选项；
 *   - 每次会话必须收敛到一个出口（做事 or 收尾），不允许无限聊；
 *   - 它不碰世界观隐喻（森林/矿脉），只是一个住在笔记库里的人。
 */

/** 姿态：陪我 / 考我 / 随便 */
export type FriendMode = 'companion' | 'teacher' | 'casual'

/** 会话类型（第 1 批只做 greet / lost / chores 三种） */
export type FriendSessionKind = 'greet' | 'chores' | 'lost' | 'idle' | 'chat' | 'socratic'

/** 关系阶段：靠累计会话数推进 */
export type FriendStage = 'new' | 'familiar' | 'old'

/** 出口动作：点了就离开对话去做事 */
export type FriendExit =
  | { kind: 'review' }                       // 去记忆森林开始复习
  | { kind: 'openCard'; blockId: string }    // 打开某张卡所在文件
  | { kind: 'openFile'; path: string; line?: number }
  | { kind: 'openMine' }                     // 去矿脉摘一段（空库时的唯一有意义的出口）
  | { kind: 'regen' }                        // 换一批（重开会话）
  | { kind: 'end' }                          // 收尾

/** 口袋道具：把「选项」变成一件有名字的工具。纯展示信息，不改变出口与会话逻辑。 */
export interface FriendGadget {
  key: string
  name: string
  glyph: string
  desc: string
}

export interface FriendOption {
  label: string
  /** 有值时 UI 渲染成道具卡；无值仍是原来的纯文字选项（退路 / 开场三问） */
  gadget?: FriendGadget
  /** 右侧灰字：只写预计耗时，不写解释 */
  hint?: string
  /** 弱化显示（换一批 / 不想动 / 改天 这类退路，别和主选项抢眼） */
  weak?: boolean
  /** 选中后它接的一句话（回声复述 + 推进） */
  reply?: string
  /** 点了之后执行的动作 */
  exit?: FriendExit
  /** 记入 declined 的话题 key（14 天内不再提） */
  decline?: string
  /** 选中后现场生成一批动作或一个问题链（无头绪 / 今日小事 / 考我 / 闲聊话题） */
  ask?: 'lost' | 'chores' | 'socratic' | 'chat'
  /** 追问：选中后替换成这组新选项 */
  then?: FriendOption[]
  /** 这一轮后直接收尾 */
  end?: boolean
}

export interface FriendTurn {
  role: 'friend' | 'you'
  text: string
  at: number
  /** 附带的卡片引用 */
  ref?: { blockId: string; title: string; theme?: string }
  /** 这一轮给出的选项（仅 friend 轮） */
  options?: FriendOption[]
}

export interface FriendSession {
  id: string
  kind: FriendSessionKind
  mode: FriendMode
  turns: FriendTurn[]
  startedAt: number
  endedAt?: number
  outcome?: 'action' | 'declined' | 'idle'
  /** 已「换一批」次数（最多 3 批） */
  batches?: number
  /** 本会话已经给过的动作 key，换批时不重复 */
  shownChores?: string[]
  /** 本会话已经聊过的闲聊话题 key，换话题时不重复 */
  shownTopics?: string[]
}

/** 首次见面三问的答案 */
export interface FriendPreferences {
  /** 希望我怎么说话 */
  tone: 'direct' | 'gentle' | 'quiet'
  /** 常打开的时间 */
  when: 'morning' | 'night' | 'any'
  /** 现在最想解决什么 */
  goal: 'memory' | 'lost' | 'procrastinate'
}

export interface FriendMemory {
  /** 名字可自定义 */
  name: string
  onboarded: boolean
  /** 累计会话数（驱动关系阶段） */
  sessions: number
  /** 上次会话时间 */
  lastSessionAt?: number
  /** 拒绝过的话题（14 天内不再提） */
  declined: { key: string; at: number }[]
  /** 各话题上次出现时间（7 天内不重复） */
  topicHistory: { key: string; at: number }[]
  /** 连续几次没点任何选项 */
  ignoreStreak: number
  preferences: FriendPreferences
}

export interface FriendData {
  memory: FriendMemory
  /** 最近 20 次会话，供回看 */
  sessions: FriendSession[]
}

/** 它做判断所需的全部上下文（全部来自现有数据，零新增采集） */
export interface FriendContext {
  totalBlocks: number
  overdueCount: number
  maxDaysOverdue: number
  reviewedToday: number
  /** 距上次复习多少天（没复习过返回 999） */
  daysSinceLastReview: number
  /** 忘过最多次的卡（前 3 张） */
  hardCards: { blockId: string; title: string; theme?: string; lapses: number; filePath?: string }[]
  /** 富矿长文（前 3 篇） */
  longUntouched: { path: string; name: string; words: number }[]
  stage: FriendStage
  /** 本地时间小时数，用于时机关怀 */
  hour: number
}

export const DEFAULT_MEMORY: FriendMemory = {
  name: '笔记管家',
  onboarded: false,
  sessions: 0,
  declined: [],
  topicHistory: [],
  ignoreStreak: 0,
  preferences: { tone: 'gentle', when: 'any', goal: 'lost' },
}
