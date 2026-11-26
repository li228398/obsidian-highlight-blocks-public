import { buildDocExcerpt, EXCERPT_MAX_CHARS, type BlockRange } from '../../src/cache/snapshotContract'

/** 固定宽度行：'第' + 5 位序号 + '行' + 8 字 = 15 字/行，便于精确断言 */
function mkLines(n: number): string[] {
  return Array.from({ length: n }, (_, i) => '第' + String(i).padStart(5, '0') + '行' + '内容'.repeat(4))
}
const LINE_CHARS = 15
/** n 行拼成一段后的字符数（含段内换行） */
const charsOfLines = (n: number) => n * LINE_CHARS + (n - 1)

/** 在指定行放一个占 3 行的块 */
function rangesAt(rows: number[], ids?: string[]): BlockRange[] {
  return rows.map((r, i) => ({ id: ids?.[i] ?? `hl-${r}-x`, lineStart: r, lineEnd: r + 2 }))
}

describe('快照 · 精简（buildDocExcerpt）', () => {
  it('稀疏块：保留多段，其余行记为省略', () => {
    const lines = mkLines(1000)
    const r = buildDocExcerpt(lines, rangesAt([100, 500, 900]))
    expect(r.segments).toHaveLength(3)
    expect(r.level).toBe(0)
    expect(r.segments[0].lineStart).toBe(90)
    expect(r.segments[0].lineEnd).toBe(112)
    expect(r.omittedLines).toBe(1000 - 3 * 23)
    expect(r.excerptChars).toBe(3 * charsOfLines(23))
    expect(r.droppedBlockCount).toBe(0)
  })

  it('密集块：间隔 ≤20 行自动合并，越密越接近全文', () => {
    const lines = mkLines(120)
    const sparse = buildDocExcerpt(lines, rangesAt([10, 60, 110]))
    const dense = buildDocExcerpt(lines, rangesAt([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]))
    expect(dense.segments.length).toBeLessThan(sparse.segments.length)
    expect(dense.excerptChars).toBeGreaterThan(sparse.excerptChars)
  })

  it('间隔正好 20 行也合并（含边界）', () => {
    const lines = mkLines(100)
    const r = buildDocExcerpt(lines, [{ id: 'a', lineStart: 10, lineEnd: 12 }, { id: 'b', lineStart: 43, lineEnd: 45 }])
    expect(r.segments).toHaveLength(1)
    expect(r.segments[0].lineStart).toBe(0)
    expect(r.segments[0].lineEnd).toBe(55)
  })

  it('单篇超 1 万字：逐级降级，最终一定不超上限', () => {
    const lines = mkLines(3000)
    const rows = Array.from({ length: 100 }, (_, i) => i * 28)
    const r = buildDocExcerpt(lines, rangesAt(rows))
    expect(r.level).toBeGreaterThan(0)
    expect(r.excerptChars).toBeLessThanOrEqual(EXCERPT_MAX_CHARS)
  })

  it('L4：装得下时每个块自身都进精简视图；装不下时如实计数，且都不超上限', () => {
    // 100 块 × 3 行 = 每段 47 字 → 4700 字 < 1 万 → 全部块自身都在
    const lines = mkLines(3000)
    const rows = Array.from({ length: 100 }, (_, i) => i * 28)
    const ok = buildDocExcerpt(lines, rangesAt(rows))
    expect(ok.excerptChars).toBeLessThanOrEqual(EXCERPT_MAX_CHARS)
    expect(ok.droppedBlockCount).toBe(0)

    // 250 块极密：最小正文 250 × 47 = 11750 字 > 1 万 → 必然挤出一些块
    const lines2 = mkLines(6000)
    const rows2 = Array.from({ length: 250 }, (_, i) => i * 19)
    const hard = buildDocExcerpt(lines2, rangesAt(rows2))
    expect(hard.level).toBe(4)
    expect(hard.truncated).toBe(true)
    expect(hard.excerptChars).toBeLessThanOrEqual(EXCERPT_MAX_CHARS)
    expect(hard.droppedBlockCount).toBeGreaterThan(0)
    // 被挤出的块数与"视图里确实没有这些块行"一致
    const covered = new Set<number>()
    for (const s of hard.segments) for (let i = s.lineStart; i <= s.lineEnd; i++) covered.add(i)
    const orphan = rangesAt(rows2).filter((b) => {
      for (let i = b.lineStart; i <= b.lineEnd; i++) if (covered.has(i)) return false
      return true
    }).length
    expect(orphan).toBe(hard.droppedBlockCount)
  })

  it('重点块降级时保留完整窗口，普通块只留 ±2 行', () => {
    const lines = mkLines(2400)
    const rows = Array.from({ length: 80 }, (_, i) => i * 30)
    const ranges = rangesAt(rows, rows.map((r) => `hl-${r}-x`))
    const priority = new Set([ranges[10].id])
    const r = buildDocExcerpt(lines, ranges, { priorityIds: priority })
    expect(r.level).toBe(3)
    const pSeg = r.segments.find((s) => s.lineStart <= ranges[10].lineStart && s.lineEnd >= ranges[10].lineEnd)
    expect(pSeg).toBeDefined()
    // 重点块窗口 = 前 10 + 块 3 + 后 10 = 23 行；普通块 = 2 + 3 + 2 = 7 行
    expect((pSeg as any).lineEnd - (pSeg as any).lineStart).toBe(22)
    const normal = r.segments.filter((s) => s !== pSeg)
    expect(normal.length).toBe(79)
    // 普通块 = ±2 行 + 自身 3 行 = 7 行；贴边的块会被 clamp 到文档首尾，只断言不超
    expect(normal.every((s) => s.lineEnd - s.lineStart <= 6)).toBe(true)
  })

  it('没有块的文档：空片段、全部记为省略', () => {
    const r = buildDocExcerpt(mkLines(50), [])
    expect(r.segments).toEqual([])
    expect(r.omittedLines).toBe(50)
    expect(r.excerptChars).toBe(0)
    expect(r.droppedBlockCount).toBe(0)
  })

  it('自定义窗口行数生效', () => {
    const lines = mkLines(100)
    const r = buildDocExcerpt(lines, rangesAt([50]), { contextLines: 3 })
    expect(r.segments[0].lineStart).toBe(47)
    expect(r.segments[0].lineEnd).toBe(55)
  })
})
