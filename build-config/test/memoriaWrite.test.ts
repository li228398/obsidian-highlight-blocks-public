import { describe, it, expect, beforeEach } from '@jest/globals'
import { TFile } from 'obsidian'

import {
  appendMemoriaNote,
  patchMemoriaNoteContent,
  setMemoriaTaskDone,
  deleteMemoriaNote,
  listMemoriaNotes,
  memoriaTrashPath,
  invalidateMemoriaCache,
} from '../../src/services/memoriaStore'

// ===========================================================================
// 假 vault：内存里存文件文本。
// process 故意「先读 → 跨一次宏任务 → 再写」，放大真实 vault 的读改写空隙：
// 若写路径没有 withFileWriteLock 串行化，并发写必定互相覆盖（丢条目）。
// ===========================================================================
const FOLDER = 'Memoria'
const YEAR_FILE = `${FOLDER}/2026.md`

interface FakeFile { file: TFile; data: string }

function makeVault(opts: { strictCreate?: boolean } = {}) {
  const store = new Map<string, FakeFile>()
  const folders = new Set<string>()

  const stamp = (f: TFile, data: string) => {
    f.stat.size = data.length
    f.stat.mtime = f.stat.mtime + 1
  }

  const createFile = (path: string, data: string): TFile => {
    const f = new TFile()
    f.path = path
    f.name = path.split('/').pop() ?? path
    f.basename = f.name.replace(/\.md$/, '')
    f.extension = 'md'
    store.set(path, { file: f, data })
    stamp(f, data)
    return f
  }

  const vault = {
    getAbstractFileByPath(path: string): TFile | null {
      return store.get(path)?.file ?? null
    },
    async createFolder(path: string) { folders.add(path) },
    async create(path: string, data: string) {
      // 真实 Obsidian 的 create 遇同名文件会抛错（不是静默覆盖）
      if (opts.strictCreate && store.has(path)) throw new Error('File already exists.')
      return createFile(path, data)
    },
    async read(f: TFile) { return store.get(f.path)?.data ?? '' },
    async process(f: TFile, fn: (data: string) => string) {
      const cur = store.get(f.path)?.data ?? ''
      await new Promise<void>((r) => setTimeout(r, 0))
      const next = fn(cur)
      const ent = store.get(f.path)
      if (ent) { ent.data = next; stamp(f, next) }
      return next
    },
    getMarkdownFiles(): TFile[] { return Array.from(store.values()).map((v) => v.file) },
  }

  return {
    app: { vault } as any,
    folders,
    read: (path: string) => store.get(path)?.data ?? '',
    seed(path: string, data: string) { createFile(path, data) },
    exists: (path: string) => store.has(path),
  }
}

beforeEach(() => {
  // PARSE_CACHE 是模块级缓存，测试间必须清掉，避免同路径旧内容串味
  invalidateMemoriaCache()
})

// ===========================================================================
// appendMemoriaNote
// ===========================================================================
describe('appendMemoriaNote（新增闪念）', () => {
  it('空库首条：建文件夹 + 年份文件 + 年标题 + 日标题 + 条目', async () => {
    const v = makeVault()
    const note = await appendMemoriaNote(v.app, FOLDER, {
      date: '2026-10-24', time: '9:05', content: '第一条闪念',
    })

    expect(v.folders.has(FOLDER)).toBe(true)
    expect(v.read(YEAR_FILE)).toBe(
      '# 2026\n\n## 2026-10-24 星期六\n\n- 09:05 第一条闪念\n'
    )
    expect(note).toMatchObject({
      date: '2026-10-24',
      time: '09:05',          // 9:05 归一化为 09:05
      content: '第一条闪念',
      kind: 'flash',
      path: YEAR_FILE,
      startLine: 4,
      endLine: 4,
    })
  })

  it('同一天追加：新条目插到当日最上（时间倒序）', async () => {
    const v = makeVault()
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:05', content: '第一条' })
    const second = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: '第二条' })

    expect(v.read(YEAR_FILE)).toBe(
      '# 2026\n\n## 2026-10-24 星期六\n\n- 10:00 第二条\n- 09:05 第一条\n'
    )
    expect(second.startLine).toBe(4)
    expect(v.read(YEAR_FILE).split('\n').filter((l) => /^- \d{2}:\d{2} /.test(l))).toHaveLength(2)
  })

  it('更晚的日期插到年份文件最顶（日倒序），不破坏已有一天', async () => {
    const v = makeVault()
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:05', content: '旧的一天' })
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-25', time: '08:00', content: '新的一天' })

    const text = v.read(YEAR_FILE)
    expect(text.indexOf('## 2026-10-25 星期日')).toBeGreaterThan(-1)
    expect(text.indexOf('## 2026-10-25 星期日')).toBeLessThan(text.indexOf('## 2026-10-24 星期六'))
    expect(text).toContain('- 08:00 新的一天')
    expect(text).toContain('- 09:05 旧的一天')
    // 只保留一个年标题
    expect(text.match(/^# 2026$/gm)).toHaveLength(1)
  })

  it('多行正文：续行两空格缩进，空行分段写空行，读回内容一致', async () => {
    const v = makeVault()
    const content = '首行灵感\n第二行补充\n\n第三段内容'
    const note = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:05', content })

    expect(v.read(YEAR_FILE)).toBe(
      '# 2026\n\n## 2026-10-24 星期六\n\n- 09:05 首行灵感\n  第二行补充\n\n  第三段内容\n'
    )
    expect(note.content).toBe(content)
    expect(note.startLine).toBe(4)
    expect(note.endLine).toBe(7)
  })

  it('CRLF 正文归一化为 LF，不把 \\r 写进文件', async () => {
    const v = makeVault()
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:05', content: 'A\r\nB' })

    const text = v.read(YEAR_FILE)
    expect(text).not.toContain('\r')
    expect(text).toContain('- 09:05 A\n  B')
  })

  it('保留文件内已有内容（工坊 callout 等）字节级不动', async () => {
    const v = makeVault()
    const seeded = [
      '# 2026',
      '',
      '## 2026-10-20 星期二',
      '',
      '- 08:00 旧闪念',
      '',
      '> [!note] 工坊产出',
      '> 保留这段',
      '> 第二行',
      '',
    ].join('\n')
    v.seed(YEAR_FILE, seeded)

    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-21', time: '07:30', content: '新闪念' })

    const text = v.read(YEAR_FILE)
    expect(text).toContain('> [!note] 工坊产出\n> 保留这段\n> 第二行')
    expect(text).toContain('- 08:00 旧闪念')
    expect(text).toContain('- 07:30 新闪念')
  })

  it('并发写 8 条全部落盘（写锁串行化，无丢条目）', async () => {
    const v = makeVault()
    v.seed(YEAR_FILE, '# 2026\n')

    const jobs = Array.from({ length: 8 }, (_, i) =>
      appendMemoriaNote(v.app, FOLDER, {
        date: '2026-10-24',
        time: `09:${String(i * 5).padStart(2, '0')}`,
        content: `第${i}条`,
      }))
    await Promise.all(jobs)

    const text = v.read(YEAR_FILE)
    const entries = text.split('\n').filter((l) => /^- \d{2}:\d{2} 第\d条$/.test(l))
    expect(entries).toHaveLength(8)
    for (let i = 0; i < 8; i++) expect(text).toContain(`第${i}条`)
  })

  it('两个入口同时首次写入（年份文件还不存在）不因 create 冲突而失败', async () => {
    // strictCreate：create 遇同名文件抛 "File already exists"，与真实 Obsidian 一致
    const v = makeVault({ strictCreate: true })

    const [a, b] = await Promise.all([
      appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: '入口A' }),
      appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:10', content: '入口B' }),
    ])

    const text = v.read(YEAR_FILE)
    expect(text).toContain('- 09:00 入口A')
    expect(text).toContain('- 09:10 入口B')
    // 两条都要拿到真实行号，而不是兜底的 -1
    expect(a.startLine).toBeGreaterThanOrEqual(0)
    expect(b.startLine).toBeGreaterThanOrEqual(0)
  })
})

// ===========================================================================
// patchMemoriaNoteContent
// ===========================================================================
describe('patchMemoriaNoteContent（原地改一条）', () => {
  it('只替换目标条目，位置不动，其它条目原样保留', async () => {
    const v = makeVault()
    const a = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: 'A' })
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: 'B' })

    const patched = await patchMemoriaNoteContent(v.app, FOLDER, a, 'A 改过')

    const text = v.read(YEAR_FILE)
    expect(text).toBe(
      '# 2026\n\n## 2026-10-24 星期六\n\n- 10:00 B\n- 09:00 A 改过\n'
    )
    expect(patched.content).toBe('A 改过')
    // 不跳到当天顶部：行范围要指向文件里实际位置（在 B 之下），而非当日第一条
    const lines = v.read(YEAR_FILE).split('\n')
    const idx = lines.findIndex((l) => l === '- 09:00 A 改过')
    expect(patched.startLine).toBe(idx)
    expect(patched.endLine).toBe(idx)
    expect(idx).toBeGreaterThan(lines.findIndex((l) => l === '- 10:00 B'))
  })

  it('单行改多行：行范围随之扩展，续行两空格缩进', async () => {
    const v = makeVault()
    const a = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: 'A' })

    const patched = await patchMemoriaNoteContent(v.app, FOLDER, a, 'A\n补充一行')

    expect(v.read(YEAR_FILE)).toContain('- 09:00 A\n  补充一行')
    expect(patched.startLine).toBe(a.startLine)
    expect(patched.endLine).toBe(a.startLine + 1)
    expect(patched.content).toBe('A\n补充一行')
  })

  it('行号失效时按 date+time+content 重新定位，不误删他人内容', async () => {
    const v = makeVault()
    const a = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: 'A' })
    // 模拟其它插件/另一会话在条目上方插入了一行，note 里的 startLine 已过期
    v.seed(YEAR_FILE, v.read(YEAR_FILE).replace('- 09:00 A', '> 外部插入的一行\n- 09:00 A'))

    const patched = await patchMemoriaNoteContent(v.app, FOLDER, a, 'A 改过')

    const text = v.read(YEAR_FILE)
    expect(text).toContain('> 外部插入的一行')
    expect(text).toContain('- 09:00 A 改过')
    expect(text).not.toContain('- 09:00 A\n')
    expect(patched.content).toBe('A 改过')
  })

  it('年份文件不存在时原样返回，不抛错', async () => {
    const v = makeVault()
    const ghost: any = {
      date: '2020-01-01', time: '09:00', content: '不存在', path: 'Memoria/2020.md',
      startLine: 0, endLine: 0,
    }
    const res = await patchMemoriaNoteContent(v.app, FOLDER, ghost, '改了')
    expect(res).toBe(ghost)
  })
})

// ===========================================================================
// setMemoriaTaskDone
// ===========================================================================
describe('setMemoriaTaskDone（勾选 / 取消任务）', () => {
  it('勾选后写回 [x]，未完成计数减一', async () => {
    const v = makeVault()
    const note = await appendMemoriaNote(v.app, FOLDER, {
      date: '2026-10-24', time: '09:00', content: '待办：\n- [ ] 写周报\n- [ ] 交房租',
    })
    expect(note.taskTotal).toBe(2)
    expect(note.taskOpen).toBe(2)

    const done = await setMemoriaTaskDone(v.app, FOLDER, note, 1, true)

    expect(done.content).toBe('待办：\n- [x] 写周报\n- [ ] 交房租')
    expect(done.taskOpen).toBe(1)
    expect(v.read(YEAR_FILE)).toContain('  - [x] 写周报')
    expect(v.read(YEAR_FILE)).toContain('  - [ ] 交房租')
  })

  it('取消勾选回到 [ ]', async () => {
    const v = makeVault()
    const note = await appendMemoriaNote(v.app, FOLDER, {
      date: '2026-10-24', time: '09:00', content: '待办：\n- [x] 写周报',
    })
    const undone = await setMemoriaTaskDone(v.app, FOLDER, note, 1, false)

    expect(undone.content).toBe('待办：\n- [ ] 写周报')
    expect(undone.taskOpen).toBe(1)
    expect(v.read(YEAR_FILE)).toContain('  - [ ] 写周报')
  })

  it('越界行号与非任务行都直接返回，不碰文件', async () => {
    const v = makeVault()
    const note = await appendMemoriaNote(v.app, FOLDER, {
      date: '2026-10-24', time: '09:00', content: '待办：\n- [ ] 写周报',
    })
    const before = v.read(YEAR_FILE)

    expect(await setMemoriaTaskDone(v.app, FOLDER, note, 99, true)).toBe(note)
    expect(await setMemoriaTaskDone(v.app, FOLDER, note, 0, true)).toBe(note)
    expect(v.read(YEAR_FILE)).toBe(before)
  })
})

// ===========================================================================
// deleteMemoriaNote
// ===========================================================================
describe('deleteMemoriaNote（删除）', () => {
  it('硬删除只移除该条，同一天其它条目与日标题保留', async () => {
    const v = makeVault()
    const a = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: '第一条' })
    const b = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: '第二条' })
    expect(b.content).toBe('第二条')

    await deleteMemoriaNote(v.app, FOLDER, a, false)

    const text = v.read(YEAR_FILE)
    expect(text).toContain('- 10:00 第二条')
    expect(text).not.toContain('第一条')
    expect(text).toContain('## 2026-10-24 星期六')
  })

  it('当天最后一条被删后，连日标题一并清理', async () => {
    const v = makeVault()
    const a = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: '第一条' })
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: '第二条' })

    // 第二条的 note 用行号已过期的对象删除 → 走内容重定位分支
    await deleteMemoriaNote(v.app, FOLDER, a, false)
    const second = (await listMemoriaNotes(v.app, FOLDER))[0]
    await deleteMemoriaNote(v.app, FOLDER, second, false)

    expect(v.read(YEAR_FILE).trimEnd()).toBe('# 2026')
  })

  it('软删除先写 _trash.md（来源 / 原时间 / 内容）再移除原条目', async () => {
    const v = makeVault()
    const note = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: '要删的闪念' })

    await deleteMemoriaNote(v.app, FOLDER, note, true)

    const trash = v.read(memoriaTrashPath(FOLDER))
    expect(trash).toContain('## 删除于')
    expect(trash).toContain('- 来源：Memoria/2026.md')
    expect(trash).toContain('- 原时间：2026-10-24 09:00')
    expect(trash).toContain('  要删的闪念')
    expect(v.read(YEAR_FILE)).not.toContain('要删的闪念')
  })

  it('第二条软删除追加到已存在的 _trash.md 末尾，不覆盖前一条', async () => {
    const v = makeVault()
    const one = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: '第一条' })
    const two = await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: '第二条' })

    await deleteMemoriaNote(v.app, FOLDER, one, true)
    await deleteMemoriaNote(v.app, FOLDER, two, true)

    const trash = v.read(memoriaTrashPath(FOLDER))
    expect(trash.match(/## 删除于/g)).toHaveLength(2)
    expect(trash).toContain('  第一条')
    expect(trash).toContain('  第二条')
    expect(trash.indexOf('  第一条')).toBeLessThan(trash.indexOf('  第二条'))
  })
})

// ===========================================================================
// 写后读一致
// ===========================================================================
describe('写后读：派生字段与缓存', () => {
  it('新增后 listMemoriaNotes 能读到任务 / 图片 / 标签派生字段', async () => {
    const v = makeVault()
    await appendMemoriaNote(v.app, FOLDER, {
      date: '2026-10-24', time: '09:00', content: '看这张图 ![[a.png]]\n- [ ] 看图 #灵感',
    })

    const notes = await listMemoriaNotes(v.app, FOLDER)
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({
      content: '看这张图 ![[a.png]]\n- [ ] 看图 #灵感',
      hasImage: true,
      taskTotal: 1,
      taskOpen: 1,
      tags: ['灵感'],
      kind: 'flash',
    })
  })

  it('连续两次写同一年份文件，缓存不吃旧内容', async () => {
    const v = makeVault()
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '09:00', content: 'AAAA' })
    await appendMemoriaNote(v.app, FOLDER, { date: '2026-10-24', time: '10:00', content: 'BBBB' })

    const notes = await listMemoriaNotes(v.app, FOLDER)
    expect(notes.map((n) => n.content)).toEqual(['BBBB', 'AAAA'])
  })
})
