import { describe, it, expect, jest, beforeEach } from '@jest/globals'

// 命令异常统一收口在 reportCommandError → recordDiagnostic + Notice，所以这里拦诊断层。
// （不 mock obsidian：全局 __mocks__/obsidian.ts 已提供 Notice / Modal，足够）
const recordDiagnostic = jest.fn()
jest.mock('../../src/services/diagnosticService', () => ({
  recordDiagnostic: (...args: any[]) => recordDiagnostic(...args),
}))

// 需要用户输入的弹窗一律给固定值，避免命令在冒烟里挂住
jest.mock('../../src/utils/promptModal', () => ({
  promptTextModal: async () => '冒烟测试输入',
}))

import { registerHighlightBlockCommands, COMMAND_CATALOG } from '../../src/registerCommands'

// ===========================================================================
// 假 app / 假 plugin：
// - app.workspace 只给「没有活动文件」这一种常态（命令应优雅降级而不是抛错）
// - plugin 用 Proxy 兜底：任何未显式实现的插件方法都变成「立刻 resolve 的空操作」，
//   这样冒烟只验「命令回调本身不抛、参数传递不断」，不依赖真实视图渲染。
// ===========================================================================
/**
 * Obsidian 给 Array.prototype 补了 first()/last()（插件里有 10 处 `getLeavesOfType(...).first()`）。
 * 桩必须对齐平台行为，否则会造出「只有测试才失败」的假阳性。
 */
function obsidianArray<T>(items: T[] = []): T[] {
  const arr: any = items
  arr.first = () => arr[0]
  arr.last = () => arr[arr.length - 1]
  return arr as T[]
}

function makeApp() {
  const workspace = {
    getActiveFile: () => null,
    getActiveViewOfType: () => null,
    getLeavesOfType: () => obsidianArray(),
    getLeaf: () => ({ openFile: async () => undefined, setViewState: async () => undefined }),
    iterateAllLeaves: () => undefined,
    on: () => undefined,
    off: () => undefined,
    trigger: () => undefined,
  }
  return {
    workspace,
    vault: {
      getMarkdownFiles: () => [],
      getAbstractFileByPath: () => null,
      getFiles: () => [],
      read: async () => '',
      adapter: { exists: async () => false, read: async () => '', list: async () => ({ files: [], folders: [] }) },
    },
    metadataCache: { getFileCache: () => null, getFirstLinkpathDest: () => null, on: () => undefined },
    fileManager: { processFrontMatter: () => undefined },
  }
}

function makePlugin() {
  const commands: { id: string; name?: string; callback?: () => unknown }[] = []
  const app = makeApp()
  const base: any = {
    app,
    settings: { hiddenCommands: [] },
    addCommand: (def: any) => { commands.push(def); return def },
  }
  const plugin = new Proxy(base, {
    get(target, key: string) {
      if (key in target) return target[key]
      // 未实现的插件方法：异步空操作（多数命令回调是 fire-and-forget 的视图开关）
      return async () => undefined
    },
  })
  return { plugin, commands, app }
}

/** 命令回调不 await 到底（有的会打开常驻弹窗），只等一个 tick 让它暴露同步/异步抛错 */
async function invoke(cb: () => unknown, ms = 150) {
  const r: any = cb()
  if (!r || typeof r.then !== 'function') return
  await Promise.race([
    r.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ])
}

beforeEach(() => {
  recordDiagnostic.mockClear()
})

describe('50 条命令逐条触发（冒烟：不抛异常、不落诊断错误）', () => {
  it('注册出的命令数与运行时目录一致，且 id 不重复', () => {
    const { plugin, commands } = makePlugin()
    registerHighlightBlockCommands(plugin)

    expect(commands.length).toBe(COMMAND_CATALOG.length)
    expect(commands.length).toBeGreaterThanOrEqual(45)

    const ids = commands.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    // 每条都得有名字与回调，否则命令面板里是个点不动的空壳
    for (const c of commands) {
      expect(typeof c.name).toBe('string')
      expect((c.name || '').length).toBeGreaterThan(0)
      expect(typeof c.callback).toBe('function')
    }
  }, 30000)

  it('逐条执行：没有一条命令落到 reportCommandError（即没有抛错）', async () => {
    const { plugin, commands } = makePlugin()
    registerHighlightBlockCommands(plugin)

    const failed: string[] = []
    for (const c of commands) {
      recordDiagnostic.mockClear()
      await invoke(c.callback as () => unknown)
      const calls = recordDiagnostic.mock.calls as any[][]
      if (calls.length > 0) {
        failed.push(`${c.id} → ${String(calls[0]?.[1] ?? '').slice(0, 300)}`)
      }
    }

    if (failed.length) console.log('命令冒烟失败清单:\n' + failed.join('\n---\n'))
    expect(failed).toEqual([])
  }, 60000)

  it('被设置页隐藏的命令：不注册回调，但仍留在目录里（否则永远无法重新启用）', () => {
    const { plugin, commands } = makePlugin()
    plugin.settings.hiddenCommands = ['highlight-blocks-open', 'highlight-blocks-quick-note']
    registerHighlightBlockCommands(plugin)

    const ids = commands.map((c) => c.id)
    expect(ids).not.toContain('highlight-blocks-open')
    expect(ids).not.toContain('highlight-blocks-quick-note')
    // 目录是全量的：隐藏项也要能出现在设置页里
    expect(COMMAND_CATALOG.map((c) => c.id)).toContain('highlight-blocks-open')
    expect(COMMAND_CATALOG.map((c) => c.id)).toContain('highlight-blocks-quick-note')
  }, 30000)
})
