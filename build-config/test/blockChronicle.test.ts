import { describe, it, expect } from '@jest/globals'
import {
	buildBlockChronicle,
	describeChronicleCounts,
	describeChronicleStatus,
	chronicleTimeAgo,
} from '../../src/views/HealthCenterView/HealthReportView/utils/blockChronicle'

const MIN = 60 * 1000
const T0 = 1_700_000_000_000

describe('块小传：buildBlockChronicle', () => {
	it('块没有任何时间戳 → 空时间轴（不编造事件）', () => {
		expect(buildBlockChronicle({})).toEqual([])
	})

	it('出生 / 修改 / 复制 / 打开 按时间倒序排列', () => {
		const list = buildBlockChronicle({
			createdAt: T0,
			updatedAt: T0 + 10 * MIN,
			lastCopiedAt: T0 + 20 * MIN,
			lastAccessedAt: T0 + 30 * MIN,
			copiedCount: 3,
		})
		expect(list.map((e) => e.kind)).toEqual(['open', 'copy', 'edit', 'birth'])
		expect(list[1].text).toContain('累计 3 次')
	})

	it('不同分钟的 update 不算噪声，正常出现', () => {
		const list = buildBlockChronicle({ createdAt: T0, updatedAt: T0 + 5 * MIN })
		expect(list.map((e) => e.kind)).toEqual(['edit', 'birth'])
	})

	it('同一分钟内的「出生 + 修改」只留一条，避免刷屏', () => {
		const list = buildBlockChronicle({ createdAt: T0, updatedAt: T0 + 1000 })
		expect(list.map((e) => e.kind)).toEqual(['birth'])
	})

	it('照料事件进时间轴，带 delta 与对应图标', () => {
		const list = buildBlockChronicle(
			{ createdAt: T0 },
			[
				{ t: T0 + 2 * MIN, action: '补标签', before: 62, after: 78 },
				{ t: T0 + 4 * MIN, action: '写日记', before: 78, after: 74 },
			],
		)
		expect(list[0].kind).toBe('care')
		expect(list[0].icon).toBe('📝')
		expect(list[0].delta).toBe(-4)
		expect(list[0].text).toContain('心情 78 → 74（-4）')
		expect(list[1].icon).toBe('🏷️')
		expect(list[1].delta).toBe(16)
	})

	it('照料与块自身事件混排时仍按时间倒序', () => {
		const list = buildBlockChronicle(
			{ createdAt: T0, updatedAt: T0 + 10 * MIN },
			[{ t: T0 + 5 * MIN, action: '评分', before: 50, after: 60 }],
		)
		expect(list.map((e) => e.kind)).toEqual(['edit', 'care', 'birth'])
	})
})

describe('块小传：此刻摘要与计数', () => {
	it('有主题 / 评分 / 引用 / 星标时按固定顺序拼句', () => {
		const s = describeChronicleStatus({ theme: '记忆与遗忘', userRating: 2, referenceCount: 3, isStar: true })
		expect(s).toBe('主题「记忆与遗忘」 · 评分 ★★☆ · 被引用 3 次 · 已星标')
	})

	it('没有主题时明说「还没归主题」，不留空', () => {
		expect(describeChronicleStatus({})).toBe('还没归主题')
	})

	it('计数只数照料与修改，没有就不占字', () => {
		const list = buildBlockChronicle({ createdAt: T0, updatedAt: T0 + 10 * MIN }, [
			{ t: T0 + 20 * MIN, action: '补标签', before: 10, after: 20 },
		])
		expect(describeChronicleCounts(list)).toBe('1 次照料 · 1 次修改')
		expect(describeChronicleCounts([])).toBe('')
	})

	it('相对时间分档稳定（用固定 now，不吃当前时间）', () => {
		expect(chronicleTimeAgo(T0, T0 + 30 * 1000)).toBe('刚刚')
		expect(chronicleTimeAgo(T0, T0 + 5 * MIN)).toBe('5 分钟前')
		expect(chronicleTimeAgo(T0, T0 + 3 * 60 * MIN)).toBe('3 小时前')
		expect(chronicleTimeAgo(T0, T0 + 2 * 24 * 60 * MIN)).toBe('2 天前')
		expect(chronicleTimeAgo(T0, T0 + 90 * 24 * 60 * MIN)).toBe('3 个月前')
	})
})
