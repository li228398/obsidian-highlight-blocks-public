/**
 * M13「清理文档中的旧动态元数据」的回归测试（v2026.11.03）
 * ------------------------------------------------------------------
 * 修复前：命令直接全库整篇覆盖、无二次确认，且正则只认 `> [key:: value]`。
 * 但插件历史上写进正文的是**普通行** `[copied:: 3]`（从未写过 `> [...]` 形式），
 * 于是：真实残留一条都清不掉，用户手写的 Dataview 行内字段反被删掉。
 *
 * 现在：只认「整行普通行 + 白名单动态键 + 机器值」，先扫描、列出行、二次确认后才写。
 */
import fs from 'fs'
import path from 'path'
import {
	findLegacyDynamicMetadata,
	stripLegacyDynamicMetadata,
	isMachineValue,
	LEGACY_DYNAMIC_KEYS,
} from '../../src/core/legacyMetadataCleaner'

const SRC = path.resolve(__dirname, '../../src')

function readSrc(rel: string): string {
	return fs.readFileSync(path.join(SRC, rel), 'utf8')
}

describe('旧动态元数据精确匹配（M13）', () => {
	it('认得插件历史写入的普通行形式', () => {
		const hits = findLegacyDynamicMetadata('正文\n[copied:: 3]\n[favorite:: true]\n')
		expect(hits.map((h) => h.key)).toEqual(['copied', 'favorite'])
		expect(hits[0].lineIndex).toBe(1)
	})

	it('callout 里的缩进行也能认（旧渲染用 trim 判定，可能带缩进）', () => {
		const hits = findLegacyDynamicMetadata('    [lastCopied:: 1730000000000]')
		expect(hits.length).toBe(1)
		expect(hits[0].key).toBe('lastCopied')
	})

	it('绝不删引用块里的 [xxx:: ...]（用户手写的 Dataview 行内字段）', () => {
		const src = '> [favorite:: 我很喜欢这一段]\n> [copied:: 3]'
		expect(findLegacyDynamicMetadata(src)).toEqual([])
	})

	it('绝不删用户手写的非机器值行', () => {
		const src = '[favorite:: 这段值得反复看]\n[references:: 我自己写的备注]'
		expect(findLegacyDynamicMetadata(src)).toEqual([])
	})

	it('仍在使用的静态键不动（id / title / theme / tags / created）', () => {
		const src = '[id:: hl-abc]\n[title:: 标题]\n[theme:: 红色]\n[tags:: a, b]\n[created:: 1730000000000]'
		expect(findLegacyDynamicMetadata(src)).toEqual([])
		expect(LEGACY_DYNAMIC_KEYS).not.toContain('id')
		expect(LEGACY_DYNAMIC_KEYS).not.toContain('title')
	})

	it('机器值判定：布尔 / 数字 / 空 / null 算机器值', () => {
		expect(isMachineValue('true')).toBe(true)
		expect(isMachineValue('12')).toBe(true)
		expect(isMachineValue('12.5')).toBe(true)
		expect(isMachineValue('')).toBe(true)
		expect(isMachineValue('null')).toBe(true)
		expect(isMachineValue('我喜欢')).toBe(false)
	})

	it('删除命中行、保留其它正文', () => {
		const src = '# 标题\n\n[copied:: 3]\n\n正文内容\n'
		const r = stripLegacyDynamicMetadata(src)
		expect(r.hits.length).toBe(1)
		expect(r.cleaned).toBe('# 标题\n\n\n正文内容\n')
		expect(r.cleaned).toContain('正文内容')
	})

	it('无命中时内容原样返回（幂等，不做无谓改写）', () => {
		const src = '# 标题\n\n正文\n'
		const r = stripLegacyDynamicMetadata(src)
		expect(r.hits).toEqual([])
		expect(r.cleaned).toBe(src)
	})

	it('清理后整篇为空时结果为空串（调用方据此跳过写入，避免清空笔记）', () => {
		const r = stripLegacyDynamicMetadata('[copied:: 3]')
		expect(r.cleaned.trim()).toBe('')
	})
})

describe('清理命令本身的安全约束（M13）', () => {
	it('不得再使用旧的危险正则（只认引用块形式 → 真实残留清不掉、还会误删手写行）', () => {
		const src = readSrc('registerCommands.ts')
		expect(src).not.toContain('^> [')
		expect(src).not.toContain('(copied|favorite|lastCopied|modified|references)')
	})

	it('必须先扫描再写入，且写入前有二次确认', () => {
		const src = readSrc('registerCommands.ts')
		expect(src).toContain('stripLegacyDynamicMetadata')
		expect(src).toContain('window.confirm')
		const scanIdx = src.indexOf('const targets:')
		const confirmIdx = src.indexOf('window.confirm')
		const writeIdx = src.indexOf('app.vault.modify(t.file, t.cleaned)')
		expect(scanIdx).toBeGreaterThan(-1)
		expect(confirmIdx).toBeGreaterThan(scanIdx)
		expect(writeIdx).toBeGreaterThan(confirmIdx)
	})

	it('清理后为空的文件不得写入（不能把笔记清成空文件）', () => {
		const src = readSrc('registerCommands.ts')
		expect(src).toContain("cleaned.trim() === ''")
	})
})
