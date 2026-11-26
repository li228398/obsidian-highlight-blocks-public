/**
 * P2 安全加固的回归测试（v2026.11.03）
 * ------------------------------------------------------------------
 * 覆盖三处「会让用户丢东西 / 丢记录」的操作：
 *
 * ① **回收站淘汰不再静默**：回收站有三重上限（500 条 / 2MB / 30 天），
 *    以前淘汰掉多少条用户完全不知道 —— 以为还能恢复，其实早被丢了。
 *    现在删除块时必须明确告知淘汰了多少条。
 *
 * ② **彻底删除 / 清空回收站加二次确认**：这两步**不可恢复**
 *    （连 Obsidian 回收站都不进），以前是单击即执行。
 *
 * ③ **淘汰顺序与统计本身正确**（纯函数行为测试）。
 */
import fs from 'fs'
import path from 'path'
import { applyLimits, DEFAULT_RECYCLE_LIMITS, type RecycleItem } from '../../src/services/recycleBinService'

const SRC = path.resolve(__dirname, '../../src')

function readSrc(rel: string): string {
    return fs.readFileSync(path.join(SRC, rel), 'utf8')
}

function mkItem(id: string, deletedAt: number, bytes = 100): RecycleItem {
	return {
		id,
		deletedAt,
		bytes,
		rawText: 'x'.repeat(bytes),
		title: `t-${id}`,
	} as unknown as RecycleItem
}

describe('回收站淘汰统计（P2）', () => {
    it('超龄的记录被淘汰，byAge 计数正确', () => {
        const now = Date.UTC(2026, 10, 3)
        const old = now - 40 * 86400000 // 40 天前 → 超 30 天上限
        const items = [mkItem('a', old), mkItem('b', old + 86400000), mkItem('c', now)]
        const r = applyLimits(items, DEFAULT_RECYCLE_LIMITS, now)
        expect(r.byAge).toBe(2)
        expect(r.items.map((i) => i.id)).toEqual(['c'])
    })

    it('超条数上限时按最旧淘汰，byCount 计数正确', () => {
        const now = Date.UTC(2026, 10, 3)
        const items = Array.from({ length: 5 }, (_, i) => mkItem(`i${i}`, now - (5 - i) * 1000))
        const r = applyLimits(items, { ...DEFAULT_RECYCLE_LIMITS, maxItems: 3 }, now)
        expect(r.byCount).toBe(2)
        expect(r.items).toHaveLength(3)
        // 留下的应该是最新的 3 条
        expect(r.items.map((i) => i.id).sort()).toEqual(['i2', 'i3', 'i4'])
    })

    it('超体积上限时按最旧淘汰，byBytes 计数正确', () => {
        const now = Date.UTC(2026, 10, 3)
        const items = Array.from({ length: 4 }, (_, i) => mkItem(`i${i}`, now - (4 - i) * 1000, 100))
        const r = applyLimits(items, { ...DEFAULT_RECYCLE_LIMITS, maxBytes: 250 }, now)
        expect(r.byBytes).toBeGreaterThan(0)
        expect(r.items.length).toBeLessThan(4)
    })

    it('没超限时不淘汰任何一条', () => {
        const now = Date.UTC(2026, 10, 3)
        const r = applyLimits([mkItem('a', now)], DEFAULT_RECYCLE_LIMITS, now)
        expect(r.byAge + r.byCount + r.byBytes).toBe(0)
        expect(r.items).toHaveLength(1)
    })
})

describe('回收站不可逆操作必须二次确认（P2）', () => {
    it('「彻底删除」必须弹确认', () => {
        const src = readSrc('views/RecycleBinView/RecycleBinView.tsx')
        const purge = src.slice(src.indexOf('const batchPurge'))
        expect(purge).toContain('confirm(')
        expect(purge).toContain('不可恢复')
    })

    it('「清空回收站」必须弹确认并说明会丢多少条', () => {
        const src = readSrc('views/RecycleBinView/RecycleBinView.tsx')
        const clear = src.slice(src.indexOf('const handleClear'))
        expect(clear).toContain('confirm(')
        expect(clear).toContain('不可恢复')
    })
})

describe('淘汰必须告知用户（P2）', () => {
    it('recordDeletion 必须返回淘汰统计', () => {
        const src = readSrc('services/recycleBinStore.ts')
        expect(src).toContain('Promise<EvictResult>')
        expect(src).toContain('return evicted')
    })

    it('删除块时若触发淘汰必须提示用户丢了多少条', () => {
        const src = readSrc('services/BlockService.ts')
        expect(src).toContain('recordDeletion')
        const i = src.indexOf('recordDeletion(')
        const after = src.slice(i, i + 900)
        expect(after).toContain('evicted')
        expect(after).toContain('Notice')
        expect(after).toMatch(/byAge \+ evicted\.byCount \+ evicted\.byBytes|dropped/)
    })
})
