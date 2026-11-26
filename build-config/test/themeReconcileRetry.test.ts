/**
 * 孤儿主题调和的重试兜底（2026-10-24 回归）
 * ------------------------------------------------------------------
 * 背景（机器审查第 1 轮实测发现）：测试库里 9 个主题正在文档中使用，但设置「主题管理」
 * （settings.themes）恒为空。根因：reconcileOrphanThemes 只在 onload+1.5s 跑一次，
 * 若那一刻 blocks 尚未就绪（缓存管理器未加载完 / 快扫未写 this.blocks / 元数据缓存
 * 未 resolved 导致 cachedRead 读到空），它空手早退且此生不再跑 —— 静默无感知。
 *
 * 本测试锁死修法的不变量（源码断言，无需启动 Obsidian）：
 *   ① 早期定时器走 Once 包装（可被旗标跳过）；
 *   ② 全量扫描定稿后（runStartupFullScan 的 finally）补跑一次；
 *   ③ reconcile 返回 Promise<boolean>，仅在真成功时打旗；
 *   ④ 早退分支返回 false（没成功才允许后续补跑）。
 */
import * as fs from 'fs'
import * as path from 'path'

const MAIN = path.resolve(__dirname, '../../src/main.tsx')

describe('孤儿主题调和：定稿后补跑兜底', () => {
  const src = fs.readFileSync(MAIN, 'utf8')

  test('早期 1.5s 定时器走 reconcileOrphanThemesOnce（而非裸方法）', () => {
    expect(src).toMatch(/setTimeout\(\(\) => \{\s*this\.reconcileOrphanThemesOnce\(\)\s*\}, 1500\)/)
  })

  test('全量扫描定稿后补跑一次（updateViews(true) 之后的 finally 里）', () => {
    // 允许两者之间有注释；窗口收紧在 300 字符内，防止跨函数误配
    expect(src).toMatch(/void this\.updateViews\(true\)[\s\S]{0,300}?this\.reconcileOrphanThemesOnce\(\)/)
  });

  test('reconcileOrphanThemes 返回 Promise<boolean>（供旗标判断是否成功）', () => {
    expect(src).toMatch(/async reconcileOrphanThemes\(\): Promise<boolean>/)
  });

  test('Once 包装带成功旗标，不会重复执行', () => {
    expect(src).toMatch(/private themesReconciled = false/)
    expect(src).toMatch(/if \(this\.themesReconciled\) return/)
    expect(src).toMatch(/if \(ok\) this\.themesReconciled = true/)
  });

  test('早退分支返回 false（未成功才允许后续补跑）', () => {
    expect(src).toMatch(/if \(found\.size === 0\) return false/)
  });
});
