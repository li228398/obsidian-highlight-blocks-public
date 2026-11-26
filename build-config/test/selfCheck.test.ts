/**
 * 自检（selfCheck）纯逻辑回归。
 * 这里只覆盖「不碰磁盘 / 不遍历仓库」的部分（summarize / report / quick），
 * runSelfCheck 需要 app+vault 全量桩（18 条检查分别读缓存、正文、adapter），
 * 用一个巨型桩去换几条断言不划算，留给人工按「设置 → 诊断 → 一键自检」走。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals'

jest.mock('../../src/core/storage', () => ({
  getCacheManager: jest.fn(),
  scanDefectiveCallouts: jest.fn(),
}))
jest.mock('../../src/core/memory/analyticsStorage', () => ({
  getAnalyticsData: jest.fn(() => ({})),
  getReviewLog: jest.fn(() => []),
  getQualitySnapshots: jest.fn(() => ({})),
  getDailyReviewCounts: jest.fn(() => ({})),
  getDailyReviewLimits: jest.fn(() => ({})),
}))
jest.mock('../../src/core/memory/fsrsConfig', () => ({
  getFsrsConfig: () => ({ requestRetention: 0.9 }),
}))
jest.mock('../../src/core/calloutAnchorAudit', () => ({
  auditCalloutAnchors: jest.fn(async () => []),
}))
jest.mock('../../src/utils/helpers', () => ({
  themeNameToCalloutSuffix: (n: string) => n,
}))

import { summarizeSelfCheck, buildSelfCheckReport, quickSelfCheck, CheckResult } from '../../src/services/selfCheck'
import { getCacheManager } from '../../src/core/storage'
import { HighlightBlock } from '../../src/types'

const mockedCache = getCacheManager as unknown as jest.Mock

function res(group: string, name: string, status: CheckResult['status'], detail = '说明'): CheckResult {
  return { group, name, status, detail }
}

function mkBlock(partial: Partial<HighlightBlock> & { id: string }): HighlightBlock {
  return {
    id: partial.id,
    content: '正文',
    theme: partial.theme ?? '主题A',
    tags: [],
    filePath: 'note.md',
    lineNumber: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...partial,
  } as HighlightBlock
}

beforeEach(() => {
  mockedCache.mockReset()
  mockedCache.mockReturnValue(undefined)
})

describe('summarizeSelfCheck', () => {
  it('全 ok → status=ok；空数组也是 ok', () => {
    expect(summarizeSelfCheck([])).toEqual({ ok: 0, warn: 0, error: 0, status: 'ok' })
    expect(summarizeSelfCheck([res('健康', 'a', 'ok')])).toEqual({ ok: 1, warn: 0, error: 0, status: 'ok' })
  })

  it('有 warn → warn；同时有 error → error（优先级 error > warn > ok）', () => {
    expect(summarizeSelfCheck([res('健康', 'a', 'warn')]).status).toBe('warn')
    expect(
      summarizeSelfCheck([res('健康', 'a', 'warn'), res('健康', 'b', 'error')]),
    ).toEqual({ ok: 0, warn: 1, error: 1, status: 'error' })
  })

  it('未知状态不计入任何计数，也不影响整体判定', () => {
    const weird = [{ group: '健康', name: 'x', status: 'bogus', detail: '' } as any]
    expect(summarizeSelfCheck(weird)).toEqual({ ok: 0, warn: 0, error: 0, status: 'ok' })
  })
})

describe('buildSelfCheckReport - 纯文本报告', () => {
  it('表头含版本与汇总计数；版本缺失时写 ?', () => {
    const text = buildSelfCheckReport([], {} as any)
    expect(text).toContain('=== 高亮块插件全面自检报告 ===')
    expect(text).toContain('插件版本：?')
    expect(text).toContain('✅ 0 通过')
    expect(text).toContain('⚠️ 0 警告')
    expect(text).toContain('❌ 0 错误')

    const withVersion = buildSelfCheckReport([], { manifest: { version: '2026.10.25' } } as any)
    expect(withVersion).toContain('插件版本：2026.10.25')
  })

  it('按分组输出且组名只出现一次；组内保持传入顺序；结尾有换行', () => {
    const results = [
      res('环境', '系统版本', 'ok', '桌面 1.10'),
      res('块索引', '索引', 'warn', '3 个缺 filePath'),
      res('环境', '移动端', 'ok', '否'),
    ]
    const text = buildSelfCheckReport(results, {} as any)
    expect(text.match(/【环境】/g)).toHaveLength(1)
    expect(text.match(/【块索引】/g)).toHaveLength(1)
    expect(text.indexOf('系统版本')).toBeLessThan(text.indexOf('移动端'))
    expect(text).toContain('✅ 2 通过')
    expect(text).toContain('⚠️ 1 警告')
    expect(text.endsWith('\n')).toBe(true)
  })

  it('状态符号与状态一一对应（✅/⚠️/❌）', () => {
    const text = buildSelfCheckReport(
      [res('健康', 'ok项', 'ok'), res('健康', 'warn项', 'warn'), res('健康', 'err项', 'error')],
      {} as any,
    )
    expect(text).toMatch(/✅ ok项/)
    expect(text).toMatch(/⚠️ warn项/)
    expect(text).toMatch(/❌ err项/)
  })
})

describe('quickSelfCheck - 内存级轻量自检', () => {
  it('恒为 4 项、组名全为「健康」、名称顺序固定', () => {
    const results = quickSelfCheck({ blocks: [], settings: { themes: [] } } as any)
    expect(results).toHaveLength(4)
    expect(results.map((r) => r.group)).toEqual(['健康', '健康', '健康', '健康'])
    expect(results.map((r) => r.name)).toEqual(['块索引', '主题配置', '动态数据', '运行时'])
  })

  it('块索引：空库 ok、非法 id 或重复 id 升到 error、只缺 filePath 只到 warn', () => {
    expect(quickSelfCheck({ blocks: [], settings: { themes: [] } } as any)[0].status).toBe('ok')

    const empty = quickSelfCheck({ blocks: [], settings: { themes: [] } } as any)[0]
    expect(empty.detail).toContain('0 个块')

    const invalid = quickSelfCheck({
      blocks: [mkBlock({ id: 'abc' })],
      settings: { themes: [] },
    } as any)[0]
    expect(invalid.status).toBe('error')
    expect(invalid.detail).toContain('非法 id')

    const dup = quickSelfCheck({
      blocks: [mkBlock({ id: 'hl-aaaa' }), mkBlock({ id: 'hl-aaaa' })],
      settings: { themes: [] },
    } as any)[0]
    expect(dup.status).toBe('error')
    expect(dup.detail).toContain('重复 id')
  })

  it('主题配置：重复名 error；缺色 / 块引用不存在主题只 warn；干净时 ok', () => {
    const quality = (themes: any[], blocks: any[] = []) =>
      quickSelfCheck({ blocks, settings: { themes } } as any)[1]

    expect(quality([{ name: '主题A', color: '#fff' }], [mkBlock({ id: 'hl-b' })])).toMatchObject({ status: 'ok' })
    expect(quality([{ name: 'A', color: '#fff' }, { name: ' A ', color: '#000' }]).status).toBe('error')
    expect(quality([{ name: 'A', color: '' }]).status).toBe('warn')
    expect(quality([{ name: 'A', color: '#fff' }], [mkBlock({ id: 'hl-c', theme: '不存在' })]).status).toBe('warn')
  })

  it('动态数据：缓存不可用时降级为「跳过」，不抛错', () => {
    mockedCache.mockImplementation(() => {
      throw new Error('未初始化')
    })
    const r = quickSelfCheck({ blocks: [], settings: { themes: [] } } as any)[2]
    expect(r).toMatchObject({ status: 'ok' })
    expect(r.detail).toContain('跳过')
  })

  it('动态数据：孤儿动态数据只到 warn', () => {
    mockedCache.mockReturnValue({
      getDynamicDataForExport: () => ({ blocks: { 'hl-exist': {}, 'hl-gone': {} } }),
    })
    const r = quickSelfCheck({
      blocks: [mkBlock({ id: 'hl-exist' })],
      settings: { themes: [] },
    } as any)[2]
    expect(r.status).toBe('warn')
    expect(r.detail).toContain('1 条孤儿')
  })

  it('运行时：有 error 级日志 → error；无日志 → ok', () => {
    const mk = (errorLog: any[]) =>
      quickSelfCheck({ blocks: [], settings: { themes: [] }, errorLog } as any)[3]
    expect(mk([]).status).toBe('ok')
    expect(mk([{ level: 'error' }]).status).toBe('error')
    expect(mk([{ type: 'error' }]).status).toBe('error')
    expect(mk([{ level: 'warn' }]).status).toBe('ok')
  })
})
