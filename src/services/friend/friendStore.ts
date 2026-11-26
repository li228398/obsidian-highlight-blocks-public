/**
 * 朋友视图的持久化 —— 一个 JSON，只存"它记得你什么"。
 *
 * 三条约束：
 *   1) 读写永不阻塞视图：文件不存在 / 损坏 / 字段缺一半，一律退回默认值；
 *   2) 写入带文件锁，且**只留最近 20 场会话**（会话回看列表用得上，多了是垃圾）；
 *   3) 拒绝记录 14 天过期、话题记录 7 天过期 —— 过期判断在读取时做，不在写入时做，
 *      避免"长时间不开视图 → 数据一直被当成新鲜的"。
 */

import type { App } from 'obsidian'
import { withFileWriteLock } from '../../core/fileLock'
import { DEFAULT_MEMORY, type FriendData, type FriendMemory, type FriendSession } from './types'

const FILE_NAME = 'friend-data.json'
const DATA_VERSION = 1
const MAX_SESSIONS = 20
/** 拒绝过的话题 14 天内不再提 */
const DECLINED_TTL = 14 * 86400000
/** 同一个话题 7 天内不重复 */
const TOPIC_TTL = 7 * 86400000

function filePathFor(app: App, pluginId: string): string {
  return `${app.vault.configDir}/plugins/${pluginId}/${FILE_NAME}`
}

export function emptyFriendData(): FriendData {
  return {
    memory: {
      ...DEFAULT_MEMORY,
      declined: [],
      topicHistory: [],
      preferences: { ...DEFAULT_MEMORY.preferences },
    },
    sessions: [],
  }
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v : fallback
}

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : []
}

/** 任何脏数据都补成合法结构，绝不把 undefined 带进 UI */
export function normalizeFriendData(raw: unknown): FriendData {
  const src = (raw ?? {}) as Partial<FriendData>
  const m = (src.memory ?? {}) as Partial<FriendMemory>
  const prefs = (m.preferences ?? {}) as Partial<FriendMemory['preferences']>
  const memory: FriendMemory = {
    name: str(m.name, DEFAULT_MEMORY.name),
    onboarded: m.onboarded === true,
    sessions: Math.max(0, Math.floor(num(m.sessions, 0))),
    lastSessionAt: typeof m.lastSessionAt === 'number' ? m.lastSessionAt : undefined,
    declined: arr<{ key: string; at: number }>(m.declined).filter(d => d && typeof d.key === 'string'),
    topicHistory: arr<{ key: string; at: number }>(m.topicHistory).filter(t => t && typeof t.key === 'string'),
    ignoreStreak: Math.max(0, Math.floor(num(m.ignoreStreak, 0))),
    preferences: {
      tone: prefs.tone === 'direct' || prefs.tone === 'quiet' ? prefs.tone : 'gentle',
      when: prefs.when === 'morning' || prefs.when === 'night' ? prefs.when : 'any',
      goal: prefs.goal === 'memory' || prefs.goal === 'procrastinate' ? prefs.goal : 'lost',
    },
  }

  const sessions = arr<FriendSession>(src.sessions)
    .filter(s => s && typeof s.id === 'string' && Array.isArray(s.turns))
    .slice(-MAX_SESSIONS)

  return { memory, sessions }
}

/** 读取；任何异常都退回空数据（宁可从零开始，也不要卡住视图） */
export async function loadFriendData(app: App, pluginId: string): Promise<FriendData> {
  try {
    const path = filePathFor(app, pluginId)
    if (!(await app.vault.adapter.exists(path))) return emptyFriendData()
    return normalizeFriendData(JSON.parse(await app.vault.adapter.read(path)))
  } catch {
    return emptyFriendData()
  }
}

export async function saveFriendData(app: App, pluginId: string, data: FriendData): Promise<void> {
  const path = filePathFor(app, pluginId)
  const payload = JSON.stringify(
    { version: DATA_VERSION, memory: data.memory, sessions: data.sessions.slice(-MAX_SESSIONS) },
    null,
    0,
  )
  await withFileWriteLock(path, () => app.vault.adapter.write(path, payload))
}

/** 每次读写前后清一遍过期记录（拒绝 14 天 / 话题 7 天） */
export function pruneMemory(memory: FriendMemory, now: number = Date.now()): FriendMemory {
  return {
    ...memory,
    declined: memory.declined.filter(d => now - d.at < DECLINED_TTL),
    topicHistory: memory.topicHistory.filter(t => now - t.at < TOPIC_TTL),
  }
}

/** 追加一场会话，只留最近 20 场 */
export function appendSession(data: FriendData, session: FriendSession): FriendData {
  return { memory: data.memory, sessions: [...data.sessions, session].slice(-MAX_SESSIONS) }
}

/** 话题是否该跳过：7 天内出现过，或 14 天内被拒绝过 */
export function isTopicMuted(memory: FriendMemory, key: string, now: number = Date.now()): boolean {
  const declined = memory.declined.some(d => d.key === key && now - d.at < DECLINED_TTL)
  const recent = memory.topicHistory.some(t => t.key === key && now - t.at < TOPIC_TTL)
  return declined || recent
}
