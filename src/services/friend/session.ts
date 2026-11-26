/**
 * 会话骨架（第 1 批）—— 只做逻辑，不含一句文案。
 *
 * 流程固定为：**选开场 → 给 2–4 个选项 → 回声推进 → 收敛到一个出口**。
 * 三条硬规则（方案 §14.3）在这里落地：
 *   - 会话预算 8 轮，第 5 轮之后不再出新选项，只留收尾；
 *   - 「换一批」最多 3 批，之后不再推；
 *   - 每次会话必须有 endedAt + outcome，不允许悬空。
 */

import type {
  FriendContext,
  FriendExit,
  FriendMemory,
  FriendMode,
  FriendOption,
  FriendSession,
  FriendSessionKind,
  FriendStage,
  FriendTurn,
} from './types'
import {
  CHAT_TOPICS,
  CHORE_INTRO,
  GADGET_CATALOG,
  gadgetFor,
  END_WITHOUT_ACTION,
  END_WITH_ACTION,
  END_IGNORED,
  FAMILIAR_GREET,
  GREET_AFTERNOON,
  GREET_BACK_AFTER_LONG,
  GREET_EVENING,
  GREET_GOOD_TODAY,
  GREET_MORNING,
  GREET_NIGHT,
  GREET_OVERDUE,
  GREET_QUIET_DAY,
  GREET_WEEKEND,
  LOST_EMPTY,
  LOST_EXHAUSTED,
  INPUT_UNKNOWN,
  LOST_INTRO,
  LOST_INTRO_FEW,
  LOST_NO_MORE,
  NIGHT_BYE,
  OLD_FRIEND_TEASE,
  SILENCE_REPLY,
  SOCRATIC_INTRO,
  SOCRATIC_NO_CARD,
  SOCRATIC_OPTS,
  SOCRATIC_Q,
  SOCRATIC_RESULT,
  echo,
  fill,
  pickVariant,
} from './persona'
import type { ChatTopic } from './persona'
import { isTopicMuted } from './friendStore'

/** 单次会话最大轮次（含它和你的每一句） */
export const SESSION_BUDGET = 8
/** 第几轮之后不再出新选项 */
export const OPTION_CUTOFF = 5
/** 「换一批」上限 */
export const REGEN_LIMIT = 3

export interface Chore {
  key: string
  label: string
  minutes: number
  exit: FriendExit
}

/** 关系阶段：靠累计会话数推进，纯函数，随时可重算 */
export function stageOf(sessions: number): FriendStage {
  if (sessions >= 16) return 'old'
  if (sessions >= 4) return 'familiar'
  return 'new'
}

export function isLateNight(hour: number): boolean {
  return hour >= 23 || hour < 5
}

/**
 * 把信号转成「5 分钟内能做完的具体动作」。
 * 三条硬要求：具体到张数/篇名、带估时、难度递进（容易 → 稍难 → 要动脑）。
 * 数据不够就只给一两件，绝不硬编第三件。
 */
export function buildChores(ctx: FriendContext, exclude: string[] = []): Chore[] {
  const skip = new Set(exclude)
  const out: Chore[] = []

  if (ctx.overdueCount > 0) {
    const k = Math.min(3, ctx.overdueCount)
    out.push({
      key: 'overdue',
      label: k === ctx.overdueCount ? `把 ${k} 张逾期卡捞一遍` : `捞 ${k} 张逾期卡`,
      minutes: 4,
      exit: { kind: 'review' },
    })
  }

  for (const c of ctx.hardCards.slice(0, 2)) {
    out.push({
      key: `hard:${c.blockId}`,
      label: `把「${c.title}」再过一遍`,
      minutes: 2,
      exit: { kind: 'openCard', blockId: c.blockId },
    })
  }

  for (const f of ctx.longUntouched.slice(0, 2)) {
    out.push({
      key: `mine:${f.path}`,
      label: `从《${f.name}》摘一段`,
      minutes: 5,
      exit: { kind: 'openFile', path: f.path },
    })
  }

  return out.filter(c => !skip.has(c.key)).slice(0, 3)
}

// ───────────────────────────── 内部工具 ─────────────────────────────

function newSession(kind: FriendSessionKind, mode: FriendMode, now: number): FriendSession {
  return {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind,
    mode,
    turns: [],
    startedAt: now,
  }
}

function friendCount(s: FriendSession): number {
  return s.turns.filter(t => t.role === 'friend').length
}

/**
 * 对外暴露的推进函数一律先克隆会话再改。
 * 不做这件事的代价：调用方手里的旧对象会被悄悄改写（React state / 测试里复用同一场会话时踩过）。
 */
function cloneSession(s: FriendSession): FriendSession {
  return {
    ...s,
    turns: s.turns.map(t => ({ ...t, options: t.options ? [...t.options] : undefined })),
    shownChores: s.shownChores ? [...s.shownChores] : undefined,
    shownTopics: s.shownTopics ? [...s.shownTopics] : undefined,
  }
}

/** 空串不参与拼接，避免出现「两个字。 」这种尾空格 */
function join(...parts: (string | undefined)[]): string {
  return parts.filter(p => p && p.trim()).join(' ')
}

/** 轮次预算：说满 5 轮或总量到 8 轮 → 只留收尾 */
function budgetOptions(session: FriendSession, options: FriendOption[], spoken: number): FriendOption[] {
  if (options.length === 0) return options
  if (spoken < OPTION_CUTOFF && session.turns.length + 1 < SESSION_BUDGET) return options
  const ends = options.filter(o => o.end || o.exit?.kind === 'end')
  return ends.length ? ends : [{ label: '那就这样', exit: { kind: 'end' }, end: true }]
}

function pushFriend(
  session: FriendSession,
  text: string,
  options: FriendOption[],
  now: number,
  ref?: FriendTurn['ref'],
): void {
  const kept = budgetOptions(session, options, friendCount(session) + 1)
  const turn: FriendTurn = { role: 'friend', text, at: now }
  if (kept.length) turn.options = kept
  if (ref) turn.ref = ref
  session.turns.push(turn)
}

/** 语气档「别多话」：只留最短那个变体，别在一句话里绕 */
function pickByTone(seed: string, pool: string[], memory: FriendMemory): string {
  return memory.preferences.tone === 'quiet' ? pool[0] : pickVariant(seed, pool)
}

function finish(session: FriendSession, outcome: 'action' | 'declined' | 'idle', now: number): void {
  session.endedAt = now
  session.outcome = outcome
}

function rememberDecline(memory: FriendMemory, key: string, now: number): FriendMemory {
  return {
    ...memory,
    declined: [...memory.declined.filter(d => d.key !== key), { key, at: now }].slice(-20),
    topicHistory: [...memory.topicHistory.filter(t => t.key !== key), { key, at: now }].slice(-40),
  }
}

/** 记下聊过的话题（7 天内不重复），不记成拒绝 */
function rememberTopic(memory: FriendMemory, key: string, now: number): FriendMemory {
  return {
    ...memory,
    topicHistory: [...memory.topicHistory.filter(t => t.key !== key), { key, at: now }].slice(-40),
  }
}

/** 拒绝记录的有效期（14 天）—— 与 friendStore.DECLINED_TTL 一致 */
const DECLINED_TTL = 14 * 86400000

/** 14 天内是否拒绝过某个话题。只查 declined，不连带 topicHistory（避免把"昨天聊过"误当成"不想聊"） */
function isDeclinedRecently(memory: FriendMemory, key: string, now: number): boolean {
  return memory.declined.some(d => d.key === key && now - d.at < DECLINED_TTL)
}

// ───────────────────────────── 开场 ─────────────────────────────

/** 开场能给出的最快一件动作（没数据就返回 null，不硬编） */
function quickAction(ctx: FriendContext): FriendOption | null {
  if (ctx.overdueCount >= 3) {
    return { label: '捞 3 张逾期卡', hint: '约 4 分钟', exit: { kind: 'review' } }
  }
  if (ctx.overdueCount > 0) {
    return { label: `捞 ${ctx.overdueCount} 张逾期卡`, hint: '约 3 分钟', exit: { kind: 'review' } }
  }
  const card = ctx.hardCards[0]
  if (card) {
    return { label: `把「${card.title}」再过一遍`, hint: '约 2 分钟', exit: { kind: 'openCard', blockId: card.blockId } }
  }
  return null
}

function endOption(session: FriendSession, seedSuffix: string, label = '不想动', declineKey?: string): FriendOption {
  const o: FriendOption = {
    label,
    weak: true,
    exit: { kind: 'end' },
    end: true,
    reply: pickVariant(`${session.id}-${seedSuffix}`, END_WITHOUT_ACTION),
  }
  if (declineKey) o.decline = declineKey
  return o
}

function greetOptions(
  ctx: FriendContext,
  session: FriendSession,
  memory: FriendMemory,
  casual = false,
  declineKey?: string,
): FriendOption[] {
  if (isLateNight(ctx.hour)) {
    return [
      { label: '看一张卡', hint: '约 2 分钟', exit: { kind: 'review' } },
      {
        label: '只是还没睡',
        end: true,
        exit: { kind: 'end' },
        reply: pickVariant(`${session.id}-nightbye`, NIGHT_BYE),
      },
    ]
  }

  const act = casual ? null : quickAction(ctx)
  const askChores: FriendOption = { label: '给我几件小事', ask: 'chores' }

  // 「总是拖着」的人先给最小动作；「记不住」的人先把卡捞出来
  let opts: FriendOption[]
  if (memory.preferences.goal === 'procrastinate' || !act) {
    opts = [askChores]
    if (act) opts.push(act)
  } else {
    opts = [act, askChores]
  }

  // 「别多话」只留两个出口：干活 or 收尾
  opts.push(endOption(session, 'end-greet', '不想动', declineKey))
  return memory.preferences.tone === 'quiet' ? opts.slice(0, 2) : opts
}

// ─────────────────────── 考我：苏格拉底三层 ───────────────────────

type SocraticCard = FriendContext['hardCards'][number]

function fixOptions(session: FriendSession, card: SocraticCard): FriendOption[] {
  return [
    {
      label: SOCRATIC_OPTS.fix.edit,
      hint: '约 3 分钟',
      exit: { kind: 'openCard', blockId: card.blockId },
    },
    endOption(session, 'socratic-later', SOCRATIC_OPTS.fix.later),
  ]
}

/** 第三层（反例）的选项：答得上算过，答不上就是卡在边界 */
function counterOptions(session: FriendSession, card: SocraticCard, memory: FriendMemory, seed: string): FriendOption[] {
  const [hit, miss, skip] = SOCRATIC_OPTS.counter
  const passed: FriendOption = {
    label: '好',
    exit: { kind: 'end' },
    end: true,
    reply: pickByTone(`${seed}-passbye`, END_WITHOUT_ACTION, memory),
  }
  return [
    {
      label: hit,
      reply: pickByTone(`${seed}-pass`, SOCRATIC_RESULT.pass, memory),
      then: [passed],
    },
    {
      label: miss,
      reply: pickByTone(`${seed}-boundary`, SOCRATIC_RESULT.boundary, memory),
      then: fixOptions(session, card),
    },
    {
      label: skip,
      reply: pickByTone(`${seed}-boundary2`, SOCRATIC_RESULT.boundary, memory),
      then: fixOptions(session, card),
    },
  ]
}

function boundaryOptions(session: FriendSession, card: SocraticCard, memory: FriendMemory, seed: string): FriendOption[] {
  const [yes, no, skip] = SOCRATIC_OPTS.boundary
  const toCounter = (tag: string): FriendOption => ({
    label: tag,
    reply: SOCRATIC_Q.counter,
    then: counterOptions(session, card, memory, seed),
  })
  return [
    toCounter(yes),
    toCounter(no),
    {
      label: skip,
      reply: pickByTone(`${seed}-skip`, SOCRATIC_RESULT.boundary, memory),
      then: fixOptions(session, card),
    },
  ]
}

/** 考我：三层固定（依据 → 边界 → 反例），答完必须落到「改这张卡 or 改天」 */
function showSocratic(
  session: FriendSession,
  mem: FriendMemory,
  ctx: FriendContext,
  lead: string,
  now: number,
): StartResult {
  const seed = `${session.id}-${friendCount(session) + 1}`
  const card = ctx.hardCards[0]

  if (!card) {
    pushFriend(session, join(lead, pickByTone(seed, SOCRATIC_NO_CARD, mem)), [
      { label: '给我几件小事', ask: 'chores' },
      endOption(session, `${seed}-end`),
    ], now)
    return { session, memory: mem }
  }

  session.kind = 'socratic'
  const [remembered, derived, vague] = SOCRATIC_OPTS.evidence
  const question = join(
    lead,
    pickByTone(seed, SOCRATIC_INTRO, mem),
    fill(SOCRATIC_Q.evidence, { t: card.title }, '你说这张是对的 —— 凭什么？'),
  )
  const toBoundary = (label: string): FriendOption => ({
    label,
    reply: `${SOCRATIC_Q.boundary}`,
    then: boundaryOptions(session, card, mem, seed),
  })

  pushFriend(
    session,
    question,
    [toBoundary(remembered), toBoundary(derived), toBoundary(vague)],
    now,
    { blockId: card.blockId, title: card.title, theme: card.theme },
  )
  return { session, memory: mem }
}

export interface StartInput {
  ctx: FriendContext
  memory: FriendMemory
  mode?: FriendMode
  now?: number
}

export interface StartResult {
  session: FriendSession
  memory: FriendMemory
}

/** 开一场会话：它说第一句，并把选项摆好 */
export function startSession({ ctx, memory, mode = 'companion', now = Date.now() }: StartInput): StartResult {
  const mem: FriendMemory = { ...memory, sessions: memory.sessions + 1, lastSessionAt: now }

  // 连续三次一个字没点 → 这次只说一句，然后闭嘴
  if (memory.ignoreStreak >= 3) {
    const session = newSession('idle', mode, now)
    session.turns.push({ role: 'friend', text: pickVariant(`${session.id}-0`, END_IGNORED), at: now })
    finish(session, 'idle', now)
    return { session, memory: mem }
  }

  const session = newSession('greet', mode, now)
  const seed = `${session.id}-0`
  const stage = stageOf(mem.sessions)
  const day = new Date(now).getDay()
  const weekend = day === 0 || day === 6
  let text: string

  if (ctx.totalBlocks === 0) {
    // 空库时唯一有意义的出口：去矿脉摘一段，而不是在这儿继续聊
    text = pickByTone(seed, LOST_EMPTY, mem)
    pushFriend(session, text, [
      { label: '去矿脉看看', hint: '约 3 分钟', exit: { kind: 'openMine' }, gadget: GADGET_CATALOG.find(g => g.key === 'door') },
      endOption(session, 'end-empty', '先不看'),
    ], now)
    return { session, memory: mem }
  }

  // 「考我」姿态：直接挑一张忘得最多的卡，三层问下来
  if (mode === 'teacher') {
    return showSocratic(session, mem, ctx, '', now)
  }

  // 「随便」姿态：从闲聊题库挑话题，不拿数据说话、不主动报逾期
  if (mode === 'casual') {
    return showChat(session, mem, '', now)
  }

  // 用户自报「一般深夜打开」时，不必再问一句「还没睡」
  const nightKnown = mem.preferences.when === 'night'
  // 14 天内说过「不想捞逾期卡」就跳过逾期开场，退到普通问候
  const overdueHeadline =
    ctx.overdueCount >= 20 && ctx.maxDaysOverdue >= 14 && !isDeclinedRecently(mem, 'overdue', now)

  if (isLateNight(ctx.hour) && !nightKnown) {
    text = pickByTone(seed, GREET_NIGHT, mem)
  } else if (ctx.daysSinceLastReview >= 7 && ctx.daysSinceLastReview < 999) {
    text = fill(pickByTone(seed, GREET_BACK_AFTER_LONG, mem), { d: ctx.daysSinceLastReview })
  } else if (overdueHeadline) {
    // 老友阶段才允许损一句（关系不到就毒舌是冒犯）
    const tease = stage === 'old' && pickVariant(`${seed}-tease`, [0, 1]) === 1
    text = tease
      ? fill(pickByTone(seed, OLD_FRIEND_TEASE, mem), { n: ctx.overdueCount, d: ctx.maxDaysOverdue }, `${ctx.overdueCount} 块逾期了。`)
      : fill(pickByTone(seed, GREET_OVERDUE, mem), { n: ctx.overdueCount, d: ctx.maxDaysOverdue })
  } else if (ctx.reviewedToday >= 10) {
    text = fill(pickByTone(seed, GREET_GOOD_TODAY, mem), { n: ctx.reviewedToday })
  } else {
    // 中性开场：熟悉/老友偶尔「记得你」，否则按时段 / 周末
    if (stage === 'old' || (stage === 'familiar' && pickVariant(`${seed}-fam`, [0, 1]) === 1)) {
      text = pickByTone(seed, FAMILIAR_GREET, mem)
    } else if (weekend) {
      text = pickByTone(seed, GREET_WEEKEND, mem)
    } else if (ctx.hour >= 5 && ctx.hour < 11) {
      text = pickByTone(seed, GREET_MORNING, mem)
    } else if (ctx.hour >= 11 && ctx.hour < 17) {
      text = pickByTone(seed, GREET_AFTERNOON, mem)
    } else if (ctx.hour >= 17 && ctx.hour < 23) {
      text = pickByTone(seed, GREET_EVENING, mem)
    } else {
      text = pickByTone(seed, GREET_QUIET_DAY, mem)
    }
  }

  pushFriend(session, text, greetOptions(ctx, session, mem, false, overdueHeadline ? 'overdue' : undefined), now)
  return { session, memory: mem }
}

// ─────────────────────── 闲聊：题库挑话题（随便姿态）───────────────────────

function chatOptions(session: FriendSession, topic: ChatTopic): FriendOption[] {
  const deeper: FriendOption[] = []
  if (topic.followup2) {
    deeper.push({ label: '再多说点', reply: topic.followup2, then: [endOption(session, 'chat-end3', '不聊了')] })
  }
  return [
    {
      label: '继续说',
      reply: topic.followup,
      then: [
        ...deeper,
        { label: '换个话题', ask: 'chat' as const },
        endOption(session, 'chat-end2', '不聊了'),
      ],
    },
    { label: '换个话题', weak: true, ask: 'chat' as const },
    endOption(session, 'chat-end', '不聊了'),
  ]
}

function showChat(
  session: FriendSession,
  mem: FriendMemory,
  lead: string,
  now: number,
): StartResult {
  const seed = `${session.id}-${friendCount(session) + 1}`
  const shown = session.shownTopics ?? []
  // 跳过 7 天内聊过 / 14 天内拒绝过的话题，也跳过本会话已聊过的
  const avail = CHAT_TOPICS.filter(t => !shown.includes(t.key) && !isTopicMuted(mem, t.key, now))

  if (avail.length === 0) {
    // 话题聊完了：给两条出路，别假装还有得聊
    pushFriend(session, join(lead, pickVariant(seed, LOST_NO_MORE)), [
      { label: '给我几件小事', ask: 'chores' },
      endOption(session, `${seed}-end`),
    ], now)
    return { session, memory: mem }
  }

  const topic = pickVariant(`${seed}-topic`, avail)
  session.kind = 'chat'
  session.shownTopics = [...shown, topic.key]
  const mem2 = rememberTopic(mem, topic.key, now)

  pushFriend(session, join(lead, topic.opener), chatOptions(session, topic), now)
  return { session, memory: mem2 }
}

// ─────────────────────── 无头绪 / 小事：一批具体动作 ───────────────────────

function showChores(
  session: FriendSession,
  mem: FriendMemory,
  ctx: FriendContext,
  kind: 'lost' | 'chores',
  lead: string,
  now: number,
): StartResult {
  const seed = `${session.id}-${friendCount(session) + 1}`
  const batch = session.batches ?? 0

  // 第三批之后不再推；轮次预算快用完时也不再假装还能挑（否则会出现"点了换一批却没有动作"）
  const wouldCutOptions =
    friendCount(session) + 1 >= OPTION_CUTOFF || session.turns.length + 1 >= SESSION_BUDGET
  if (batch >= REGEN_LIMIT || wouldCutOptions) {
    pushFriend(session, join(lead, pickVariant(seed, LOST_EXHAUSTED)), [], now)
    finish(session, 'idle', now)
    return { session, memory: mem }
  }

  const chores = buildChores(ctx, session.shownChores ?? [])
  if (chores.length === 0) {
    // 库里有东西，只是这一批换不出来 → 说没有新的，并主动收尾（不谎报"库里没卡片"）
    if (ctx.totalBlocks > 0) {
      pushFriend(session, join(lead, pickVariant(seed, LOST_NO_MORE)), [], now)
      finish(session, 'idle', now)
      return { session, memory: mem }
    }
    pushFriend(session, join(lead, pickVariant(seed, LOST_EMPTY)), [
      { label: '去矿脉看看', hint: '约 3 分钟', exit: { kind: 'openMine' }, gadget: GADGET_CATALOG.find(g => g.key === 'door') },
      { label: '那就先这样', exit: { kind: 'end' }, end: true },
    ], now)
    return { session, memory: mem }
  }

  session.kind = kind
  session.batches = batch + 1
  session.shownChores = [...(session.shownChores ?? []), ...chores.map(c => c.key)]

  const introPool = kind === 'chores' ? CHORE_INTRO : chores.length >= 3 ? LOST_INTRO : LOST_INTRO_FEW
  const options: FriendOption[] = chores.map(c => ({
    label: c.label,
    hint: `约 ${c.minutes} 分钟`,
    exit: c.exit,
    gadget: gadgetFor(c.key),
  }))
  options.push({ label: '换一批', weak: true, ask: kind })
  options.push(endOption(session, `${seed}-end`))

  pushFriend(session, join(lead, pickVariant(seed, introPool)), options, now)
  return { session, memory: mem }
}

// ───────────────────────────── 选一个 ─────────────────────────────

export interface ChooseInput {
  session: FriendSession
  memory: FriendMemory
  option: FriendOption
  ctx: FriendContext
  now?: number
}

export interface ChooseResult {
  session: FriendSession
  memory: FriendMemory
  /** 需要调用方去执行的动作（复习 / 打开卡片 / 打开文件） */
  exit?: FriendExit
}

/**
 * 点了一个选项：先把你的话接住（回声），再往下走一步。
 * 注意：`memory.sessions` 只在 startSession 里加一次，这里不重复计数。
 */
export function chooseOption({ session, memory, option, ctx, now = Date.now() }: ChooseInput): ChooseResult {
  session = cloneSession(session)
  session.turns.push({ role: 'you', text: option.label, at: now })

  let mem: FriendMemory = { ...memory, ignoreStreak: 0 }
  if (option.decline) mem = rememberDecline(mem, option.decline, now)

  const seed = `${session.id}-${friendCount(session) + 1}`
  const lead = echo(option.label)

  // 要一批具体动作（首次请求 or 换一批），或进入考我
  if (option.ask === 'socratic') {
    return showSocratic(session, mem, ctx, lead, now)
  }
  if (option.ask === 'chat') {
    return showChat(session, mem, lead, now)
  }
  if (option.ask === 'chores' || option.ask === 'lost') {
    return showChores(session, mem, ctx, option.ask, lead, now)
  }

  // 去做事：接一句就放人，不追加鼓励
  if (option.exit && option.exit.kind !== 'end') {
    pushFriend(session, join(lead, option.reply ?? pickVariant(seed, END_WITH_ACTION)), [], now)
    finish(session, 'action', now)
    return { session, memory: mem, exit: option.exit }
  }

  // 收尾：正常结束，不追问
  if (option.exit?.kind === 'end' || option.end) {
    pushFriend(session, join(lead, option.reply ?? pickVariant(seed, END_WITHOUT_ACTION)), [], now)
    finish(session, 'declined', now)
    return { session, memory: mem }
  }

  // 追问链
  if (option.then?.length) {
    pushFriend(session, join(lead, option.reply), option.then, now)
    return { session, memory: mem }
  }

  // 没有出口的选项：接一句就收，绝不留悬空会话
  pushFriend(session, join(lead, option.reply), [], now)
  finish(session, 'declined', now)
  return { session, memory: mem }
}

// ───────────────────── 输入框兜底（关键词，不是聊天） ─────────────────────

export type InputIntent = 'silence' | 'chores' | 'regen' | 'socratic' | 'end' | 'unknown'

/** 顺序有讲究：先认「不知道干嘛」，再认「换一批」，否则「不知道换什么」会被抢走 */
const INPUT_RULES: { re: RegExp; intent: InputIntent }[] = [
  { re: /不知道|干嘛|干什么|无聊|没事|没头绪|随便看看/, intent: 'chores' },
  { re: /换一批|换个|再来|别的|其他|还有吗|换换/, intent: 'regen' },
  { re: /考我|考考|提问|问我|较真/, intent: 'socratic' },
  { re: /不想|算了|不聊|别问|困|累|睡|休息|先这样|闭嘴|不做了/, intent: 'end' },
]

export function readInput(text: string): InputIntent {
  const t = text.trim()
  if (!t) return 'silence'
  if (/^(好|嗯|行|哦|ok|OK|谢谢|收到|知道了)[。！!.\s]*$/.test(t)) return 'silence'
  for (const rule of INPUT_RULES) if (rule.re.test(t)) return rule.intent
  return 'unknown'
}

export interface InputInput {
  session: FriendSession
  memory: FriendMemory
  ctx: FriendContext
  text: string
  now?: number
}

/**
 * 你打了一句话。它只做三件事：认关键词 → 接住 → 给选项；
 * 认不出来就承认认不出来，绝不装懂（这是"朋友"和"客服机器人"的分界）。
 */
export function handleInput({ session, memory, text, ctx, now = Date.now() }: InputInput): ChooseResult {
  session = cloneSession(session)
  const intent = readInput(text)
  const clean = text.trim()

  // 只回一个「嗯。」，不解围、不追问
  if (intent === 'silence') {
    session.turns.push({ role: 'you', text: clean, at: now })
    const seed = `${session.id}-${friendCount(session) + 1}`
    pushFriend(session, pickVariant(seed, SILENCE_REPLY), [], now)
    return { session, memory: { ...memory, ignoreStreak: memory.ignoreStreak + 1 } }
  }

  session.turns.push({ role: 'you', text: clean, at: now })
  const mem: FriendMemory = { ...memory, ignoreStreak: 0 }
  const seed = `${session.id}-${friendCount(session) + 1}`
  const lead = echo(clean)

  if (intent === 'end') {
    pushFriend(session, join(lead, pickByTone(seed, END_WITHOUT_ACTION, mem)), [], now)
    finish(session, 'declined', now)
    return { session, memory: mem }
  }

  if (intent === 'chores' || intent === 'regen') {
    return showChores(session, mem, ctx, intent === 'chores' ? 'chores' : 'lost', lead, now)
  }

  if (intent === 'socratic') {
    return showSocratic(session, mem, ctx, lead, now)
  }

  pushFriend(session, join(lead, pickByTone(seed, INPUT_UNKNOWN, mem)), [
    { label: '给我几件小事', ask: 'chores' },
    endOption(session, `${seed}-end`),
  ], now)
  return { session, memory: mem }
}

// ───────────────────────────── 冷场 ─────────────────────────────

/** 只敲了回车：回「嗯。」，不解围、不追问 */
export function silence(
  session: FriendSession,
  memory: FriendMemory,
  now = Date.now(),
): { session: FriendSession; memory: FriendMemory } {
  session = cloneSession(session)
  session.turns.push({ role: 'you', text: '', at: now })
  const seed = `${session.id}-${friendCount(session) + 1}`
  pushFriend(session, pickVariant(seed, SILENCE_REPLY), [], now)
  return { session, memory: { ...memory, ignoreStreak: memory.ignoreStreak + 1 } }
}

/** 整场一句话没接：累计「不点」，连到 3 次下次开场就只剩一句 */
export function markIgnored(memory: FriendMemory): FriendMemory {
  return { ...memory, ignoreStreak: memory.ignoreStreak + 1 }
}

/** 主动关掉视图：算正常收尾，不算不点 */
export function closeSession(session: FriendSession, now = Date.now()): FriendSession {
  const next = cloneSession(session)
  if (!next.endedAt) finish(next, 'idle', now)
  return next
}
