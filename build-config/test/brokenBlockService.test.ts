/**
 * 破损高亮块删除加固（v2026.11.03，B3 修复）的回归测试。
 *
 * 背景：旧实现拿「扫描时的行号」splice 掉 N 行正文。用户在别的 App / Obsidian 里
 * 改过同一篇之后行号就漂了 → **静默删掉与该块无关的正文**，且这段正文不在
 * Obsidian 回收站里，找不回来。
 *
 * 新实现（src/services/brokenBlockService.ts）改用「锚点重新定位 + 四道闸」：
 *   ① 锁内按锚点 ^hl-xxx 重定位（锚点不随增删行漂移）
 *   ② 边界复核（首行必须是 highlight callout，末行必须是本块锚点）
 *   ③ 内容复核（该块现在仍是破损的才允许删）
 *   ④ 写入时再定位一次 + 越界检查
 *
 * 这些用例锁死"任何情况下都不能删错正文"。
 */
import { TFile } from 'obsidian'
import { deleteBrokenBlockByAnchor } from '../../src/services/brokenBlockService'

/** 造一个最小可用的 app mock（只实现服务用到的那几个 vault API）。 */
function makeApp(content: string, opts: { fileExists?: boolean } = {}) {
    const exists = opts.fileExists !== false
    let current = content
    // 必须是真 TFile 实例：服务里用 `file instanceof TFile` 判存在
    const file = new TFile()
    file.path = 'n.md'
    file.name = 'n.md'
    file.basename = 'n'
    file.extension = 'md'
    const app: any = {
        vault: {
            getAbstractFileByPath: jest.fn(() => (exists ? file : null)),
            read: jest.fn(async () => current),
            process: jest.fn(async (_f: any, fn: (data: string) => string) => {
                current = fn(current)
                return current
            }),
        },
    }
    return {
        app,
        file,
        getContent: () => current,
        /** 是否发生过写入（用于断言"中止时一个字都没改"） */
        wrote: () => app.vault.process.mock.calls.length > 0,
    }
}

const EMPTY_BLOCK = [
    '# 笔记标题',
    '',
    '这是第一段正文，不该被删。',
    '',
    '> [!highlight-测试]',
    '> ^hl-aaa',
    '',
    '这是最后一段正文，也不该被删。',
].join('\n')

describe('deleteBrokenBlockByAnchor（破损块删除加固）', () => {
    test('正常删除：空块整段被删，两侧正文一字不动', async () => {
        const h = makeApp(EMPTY_BLOCK)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 4,
            endLine: 5,
            reason: 'empty',
        })
        expect(res.ok).toBe(true)
        const out = h.getContent()
        expect(out).not.toContain('> [!highlight-测试]')
        expect(out).not.toContain('^hl-aaa')
        expect(out).toContain('这是第一段正文，不该被删。')
        expect(out).toContain('这是最后一段正文，也不该被删。')
    })

    test('★ 行号漂移：行号指向别的段落时，仍只删目标块（回归旧 bug）', async () => {
        const h = makeApp(EMPTY_BLOCK)
        // 旧实现会用 startLine=1/endLine=2 把「第一段正文」那一段切掉 —— 这里必须不发生
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 1,
            endLine: 2,
            reason: 'empty',
        })
        expect(res.ok).toBe(true)
        const out = h.getContent()
        expect(out).toContain('这是第一段正文，不该被删。')
        expect(out).toContain('这是最后一段正文，也不该被删。')
        expect(out).not.toContain('^hl-aaa')
    })

    test('★ 锚点已被外部删除 → 中止，且源文件一字未改', async () => {
        const drifted = EMPTY_BLOCK.replace('> ^hl-aaa', '')
        const h = makeApp(drifted)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            blockName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 4,
            endLine: 5,
            reason: 'empty',
        } as any)
        expect(res.ok).toBe(false)
        expect(res.reason).toBe('stale')
        expect(h.wrote()).toBe(false)
        expect(h.getContent()).toBe(drifted)
    })

    test('★ 内容已被补全 → 视为不再破损，中止删除', async () => {
        const filled = [
            '# 笔记标题',
            '',
            '> [!highlight-测试]',
            '> 这是完整的正文内容，不能被当成破损块删掉',
            '> ^hl-aaa',
        ].join('\n')
        const h = makeApp(filled)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 2,
            endLine: 4,
            reason: 'empty',
        })
        expect(res.ok).toBe(false)
        expect(res.reason).toBe('fixed')
        expect(h.wrote()).toBe(false)
        expect(h.getContent()).toBe(filled)
    })

    test('★ 锚点写在正文行尾（历史宽松格式）→ 中止，不删那一行正文', async () => {
        const legacy = [
            '# 笔记标题',
            '',
            '> [!highlight-测试]',
            '> 正文内容 ^hl-aaa',
        ].join('\n')
        const h = makeApp(legacy)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 2,
            endLine: 3,
            reason: 'empty',
        })
        expect(res.ok).toBe(false)
        expect(res.reason).toBe('anchor')
        expect(h.wrote()).toBe(false)
        expect(h.getContent()).toBe(legacy)
    })

    test('短块（正文 ≤2 字）属于破损，可被删除', async () => {
        const short = [
            '# 笔记标题',
            '',
            '> [!highlight-测试]',
            '> 好',
            '> ^hl-aaa',
            '',
            '尾部正文',
        ].join('\n')
        const h = makeApp(short)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 2,
            endLine: 4,
            reason: 'short',
        })
        expect(res.ok).toBe(true)
        expect(h.getContent()).not.toContain('^hl-aaa')
        expect(h.getContent()).toContain('尾部正文')
    })

    test('没有锚点 id → 直接拒绝，不读也不写文件', async () => {
        const h = makeApp(EMPTY_BLOCK)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: '',
            startLine: 4,
            endLine: 5,
            reason: 'empty',
        })
        expect(res.ok).toBe(false)
        expect(res.reason).toBe('no-id')
        expect(h.app.vault.read).not.toHaveBeenCalled()
        expect(h.wrote()).toBe(false)
    })

    test('文件不存在 → 明确报 not-found', async () => {
        const h = makeApp(EMPTY_BLOCK, { fileExists: false })
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: 'hl-aaa',
            startLine: 4,
            endLine: 5,
            reason: 'empty',
        })
        expect(res.ok).toBe(false)
        expect(res.reason).toBe('not-found')
        expect(h.wrote()).toBe(false)
    })

    test('带 ^ 前缀的 id 也能正常定位', async () => {
        const h = makeApp(EMPTY_BLOCK)
        const res = await deleteBrokenBlockByAnchor(h.app, {
            filePath: 'n.md',
            fileName: 'n.md',
            blockId: '^hl-aaa',
            startLine: 4,
            endLine: 5,
            reason: 'empty',
        })
        expect(res.ok).toBe(true)
        expect(h.getContent()).not.toContain('^hl-aaa')
    })
})
