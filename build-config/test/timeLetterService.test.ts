/**
 * 时光档案（今日来信）口径回归。
 * 锁死：
 *   - 今日待做的 6 条规则及其顺序（计划引用 → 牧场 → 久未复习 → 收件箱 → 周一 → 月初）
 *   - 心情偏低时「休耕」短路：无论什么数据都只给 1 条、且不带跳转
 *   - planToCite 严格布尔（字符串 "true" / 数字 1 不算）
 *   - 「久未复习」阈值是 > 7 天（恰好 7 天不算），计数封顶 5
 *   - 落盘：单日上限 10 封、正文截断 500 字、todos.done 一律重置为 false、pinned 置顶排序
 */
import { describe, it, expect } from '@jest/globals'
import {
  buildTodayTodos,
  TimeLetterService,
  LetterContext,
} from '../../src/services/timeLetterService'

const DAY = 86400_000

function ctx(partial: Partial<LetterContext> = {}): LetterContext {
  return { pendPasture: 0, lowMood: false, weekday: 0, isMonthStart: false, ...partial }
}

function blk(partial: Record<string, any> = {}): any {
  return { content: '正文', theme: '主题', ...partial }
}

describe('buildTodayTodos - 规则与顺序', () => {
  it('心情偏低时短路：只返回 1 条轻量建议，且不带跳转', () => {
    const blocks = [
      blk({ planToCite: true }),
      blk({ isStar: true }),
      blk({ theme: '' }),
    ]
    const todos = buildTodayTodos(blocks, ctx({ pendPasture: 5, lowMood: true, weekday: 1, isMonthStart: true }))
    expect(todos).toHaveLength(1)
    expect(todos[0].text).toContain('心情偏低')
    expect(todos[0].done).toBe(false)
    expect(todos[0].jump).toBeUndefined()
  })

  it('空库只可能产出周期性建议：周一 + 月初，且周一在前', () => {
    const todos = buildTodayTodos([], ctx({ weekday: 1, isMonthStart: true }))
    expect(todos).toHaveLength(2)
    expect(todos[0].text).toContain('周一')
    expect(todos[1].text).toContain('月初')

    expect(buildTodayTodos([], ctx())).toEqual([])
    expect(buildTodayTodos([], ctx({ weekday: 0, isMonthStart: false }))).toEqual([])
  })

  it('planToCite 只认严格 true：字符串 "true"、数字 1 都不算', () => {
    const one = buildTodayTodos([blk({ planToCite: true })], ctx())
    expect(one).toHaveLength(1)
    expect(one[0].text).toContain('1 条')

    const none = buildTodayTodos(
      [{ planToCite: 'true' }, { planToCite: 1 }, { planToCite: 'yes' }].map((x) => blk(x)),
      ctx(),
    )
    expect(none).toEqual([])
  })

  it('牧场待分流：> 0 才出，负数与 0 都不出', () => {
    expect(buildTodayTodos([], ctx({ pendPasture: 3 }))[0].text).toContain('3 张')
    expect(buildTodayTodos([], ctx({ pendPasture: 0 }))).toEqual([])
    expect(buildTodayTodos([], ctx({ pendPasture: -2 }))).toEqual([])
  })

  it('久未复习的阈值是「> 7 天」：不到 7 天不算，超过 7 天才算', () => {
    // 这里刻意不卡在 7 天整：service 内部自己取 Date.now()，与测试取时间有两三毫秒偏差，
    // 卡边界会变成偶发失败（全量跑慢时必挂）。留 1 分钟余量，测的是"阈值"而不是"时钟"。
    const under7 = blk({ isStar: true, lastAccessedAt: Date.now() - 7 * DAY + 60000 })
    expect(buildTodayTodos([under7], ctx())).toEqual([])

    const over7 = blk({ isFavorite: true, lastAccessedAt: Date.now() - 7 * DAY - 60000 })
    const todos = buildTodayTodos([over7], ctx())
    expect(todos).toHaveLength(1)
    expect(todos[0].text).toContain('复习 1 张')
  })

  it('从未访问过的收藏也算久未复习，计数封顶 5', () => {
    const never = blk({ isFavorite: true })
    expect(buildTodayTodos([never], ctx())[0].text).toContain('复习 1 张')

    const eight = Array.from({ length: 8 }, (_, i) => blk({ id: `s${i}`, isStar: true }))
    expect(buildTodayTodos(eight, ctx())[0].text).toContain('5 张')
  })

  it('收件箱：theme 缺失或纯空白都算未归类', () => {
    const blocks = [blk({ theme: undefined }), blk({ theme: '   ' }), blk({ theme: '文科' })]
    const todos = buildTodayTodos(blocks, ctx())
    expect(todos).toHaveLength(1)
    expect(todos[0].text).toContain('2 张未归类')
  })

  it('六条规则同时满足时顺序固定为 计划引用→牧场→复习→收件箱→周一→月初', () => {
    const blocks = [
      blk({ planToCite: true }),
      blk({ isStar: true, theme: '' }),
    ]
    const todos = buildTodayTodos(blocks, ctx({ pendPasture: 1, weekday: 1, isMonthStart: true }))
    expect(todos).toHaveLength(6)
    expect(todos[0].text).toContain('计划引用')
    expect(todos[1].text).toContain('复筛待分流')
    expect(todos[2].text).toContain('复习')
    expect(todos[3].text).toContain('收件箱')
    expect(todos[4].text).toContain('周一')
    expect(todos[5].text).toContain('月初')
    // 每条都必须是未完成状态
    for (const t of todos) expect(t.done).toBe(false)
  })
})

/* ===== 落盘（内存 adapter 桩） ===== */
function mkService(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed))
  const dirs = new Set<string>()
  const adapter = {
    exists: async (p: string) => files.has(p) || dirs.has(p),
    read: async (p: string) => {
      if (!files.has(p)) throw new Error('ENOENT ' + p)
      return files.get(p)!
    },
    write: async (p: string, data: string) => {
      files.set(p, data)
    },
    mkdir: async (p: string) => {
      dirs.add(p)
    },
    list: async (p: string) => ({
      files: [...files.keys()].filter((k) => k.startsWith(p + '/')),
      folders: [],
    }),
  }
  const svc = new TimeLetterService({ vault: { adapter } } as any, 'plugins/hl')
  return { svc, files }
}

describe('TimeLetterService - 落盘规则', () => {
  it('新增来信：正文截断到上限、todos.done 强制重置为 false', async () => {
    const { svc } = mkService()
    const letter = await svc.addLetter({
      text: '字'.repeat(svc.getMaxTextLen() + 200),
      todos: [{ id: 't1', text: '待办', done: true } as any],
      dateKey: '2026-10-25',
    })
    expect(letter).not.toBeNull()
    expect(letter!.text).toHaveLength(svc.getMaxTextLen())
    expect(letter!.todos[0].done).toBe(false)

    const day = await svc.loadDay('2026-10-25')
    expect(day).toHaveLength(1)
  })

  it('单日上限：写满后返回 null，且不再落盘', async () => {
    const { svc } = mkService()
    for (let i = 0; i < svc.getMaxPerDay(); i++) {
      expect(await svc.addLetter({ text: `第 ${i} 封`, todos: [], dateKey: '2026-10-25' })).not.toBeNull()
    }
    expect(await svc.addLetter({ text: '溢出', todos: [], dateKey: '2026-10-25' })).toBeNull()
    expect(await svc.loadDay('2026-10-25')).toHaveLength(svc.getMaxPerDay())
  })

  it('排序：置顶在最前，其余按创建时间倒序', async () => {
    const { svc } = mkService()
    const a = await svc.addLetter({ text: 'A', todos: [], dateKey: '2026-10-25' })
    const b = await svc.addLetter({ text: 'B', todos: [], dateKey: '2026-10-25' })
    const c = await svc.addLetter({ text: 'C', todos: [], dateKey: '2026-10-25' })
    // createdAt 可能同毫秒，显式拉开
    await svc.updateLetter('2026-10-25', a!.id, { createdAt: 1000 })
    await svc.updateLetter('2026-10-25', b!.id, { createdAt: 2000 })
    await svc.updateLetter('2026-10-25', c!.id, { createdAt: 3000 })

    expect((await svc.loadDay('2026-10-25')).map((l) => l.text)).toEqual(['C', 'B', 'A'])
    await svc.updateLetter('2026-10-25', a!.id, { pinned: true })
    expect((await svc.loadDay('2026-10-25')).map((l) => l.text)).toEqual(['A', 'C', 'B'])
  })

  it('修改正文同样截断；删除后不再返回', async () => {
    const { svc } = mkService()
    const l = await svc.addLetter({ text: '短', todos: [], dateKey: '2026-10-25' })
    await svc.updateLetter('2026-10-25', l!.id, { text: '长'.repeat(2000) })
    const day = await svc.loadDay('2026-10-25')
    expect(day[0].text).toHaveLength(svc.getMaxTextLen())

    await svc.removeLetter('2026-10-25', l!.id)
    expect(await svc.loadDay('2026-10-25')).toEqual([])
  })

  it('损坏的日期文件读成空数组，不抛错', async () => {
    const { svc, files } = mkService()
    const l = await svc.addLetter({ text: 'A', todos: [], dateKey: '2026-10-25' })
    const key = [...files.keys()][0]
    files.set(key, '{坏掉的 JSON')
    expect(await svc.loadDay('2026-10-25')).toEqual([])
    expect(l).not.toBeNull()
  })

  it('listDates 按日期倒序返回有信的日期', async () => {
    const { svc } = mkService()
    await svc.addLetter({ text: '前天', todos: [], dateKey: '2026-10-23' })
    await svc.addLetter({ text: '今天', todos: [], dateKey: '2026-10-25' })
    await svc.addLetter({ text: '昨天', todos: [], dateKey: '2026-10-24' })
    expect(await svc.listDates()).toEqual(['2026-10-25', '2026-10-24', '2026-10-23'])
  })
})
