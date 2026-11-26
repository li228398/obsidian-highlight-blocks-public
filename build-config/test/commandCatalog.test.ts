/**
 * 命令目录对账（C4，2026-10-17）
 *
 * 为什么要有这个测试：命令面板 / 功能导航读的是 COMMAND_GROUP_DICT（字典），
 * 而真正能点的是 reg(...) 注册出来的。字典里有、注册里没有 → 用户看到一个点了没反应的命令。
 * 本测试把两者钉在一起：以后新增命令只写字典、忘了写注册，CI 立刻红。
 */

import { registerHighlightBlockCommands, COMMAND_CATALOG, COMMAND_GROUP_DICT } from '../../src/registerCommands'

describe('命令目录对账（分组字典 vs 实际注册）', () => {
  it('字典里的每条命令都必须真的注册', () => {
    COMMAND_CATALOG.length = 0
    const added: string[] = []
    const stubPlugin: any = {
      app: { workspace: { getActiveViewOfType: () => null } },
      settings: { hiddenCommands: [] },
      addCommand: (def: any) => added.push(def.id),
    }
    registerHighlightBlockCommands(stubPlugin)

    const registered = new Set(added)
    const missing = COMMAND_GROUP_DICT.filter(d => !registered.has(d.id)).map(d => d.id)
    expect(missing).toEqual([])
  })

  it('注册的命令都归了类（字典里查不到就归「其它」，说明字典漏了）', () => {
    const orphan = COMMAND_CATALOG.filter(c => !COMMAND_GROUP_DICT.some(d => d.id === c.id))
    expect(orphan.map(c => c.id)).toEqual([])
  })
})
