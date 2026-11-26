/**
 * 矿脉卡片增强护栏（2026-11-26）
 *
 * A 跳过可撤销 / B 相似块提示 / C 本组批量逐条摘 / D 半段摘取。
 * 这几项是纯交互增强，用源码 + CSS 断言锁住入口不被后续重构误删。
 */
import * as fs from 'fs'
import * as path from 'path'

const TSX = fs.readFileSync(path.join(__dirname, '../../src/views/MineView/MineView.tsx'), 'utf8')
const CSS = fs.readFileSync(path.join(__dirname, '../../src/styles.css'), 'utf8')

describe('矿脉卡片增强（2026-11-26）', () => {
  it('A：跳过可撤销入口文案可见，恢复逻辑仍在', () => {
    expect(TSX).toContain('最近跳过')
    expect(TSX).toContain('restoreOne')
    expect(TSX).toContain('openProcessed')
  })

  it('B：相似度 ≥85% 才提示，且用强调色而非红色', () => {
    expect(TSX).toContain('maxBlockSimilarity >= 0.85')
    expect(TSX).toContain('已有相似块')
    expect(CSS).toContain('.hb-mine-reason.is-dupe')
    // 提示色必须走主题变量，不允许 --text-error 这类"报错红"
    const dupeBlock = CSS.slice(CSS.indexOf('.hb-mine-reason.is-dupe'), CSS.indexOf('.hb-mine-reason.is-dupe') + 260)
    expect(dupeBlock).toContain('--interactive-accent')
    expect(dupeBlock).not.toContain('--text-error')
  })

  it('C：组头有「逐条摘」批量入口，可中途停止', () => {
    expect(TSX).toContain('逐条摘')
    expect(TSX).toContain('startBatch')
    expect(TSX).toContain('advanceBatch')
    expect(TSX).toContain('stopBatch')
    // 批量继续走既有 AddBlockModal，不新造写入链路
    expect(TSX).toContain('new AddBlockModal(plugin, editor')
  })

  it('D：展开后提供「摘选中」，走编辑器选区模式', () => {
    expect(TSX).toContain('摘选中')
    expect(TSX).toContain('captureSelection')
    expect(TSX).toContain('editor.setSelection')
    expect(TSX).toContain('findSelectionRange')
    // 半段摘取不能传 initialRange（传了就变成整段替换）
    const block = TSX.slice(TSX.indexOf('const captureSelection'), TSX.indexOf('const captureSelection') + 1800)
    expect(block).not.toContain('startLine: c.record.startLine,\n      endLine')
  })

  it('样式：禁用态与批量激活态有明确区分', () => {
    expect(CSS).toContain('.hb-mine-tool:disabled')
    expect(CSS).toContain('.hb-mine-tool.is-on')
  })
})
