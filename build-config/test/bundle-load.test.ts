/**
 * 打包产物可加载性闸门（防止「插件加载失败，但所有测试全绿」的回归事故）
 *
 * 背景：Obsidian 通过 require(main.js) 加载插件。若模块求值期就抛错，插件会直接"加载失败"，
 * 且该错误常被 Obsidian 的 loader 用 try/catch 吞掉（表现为控制台空白、无任何报错），
 * 开发者控制台与插件内错误捕获（含 onload try/catch、process.on('uncaughtException')）都抓不到。
 *
 * 为什么现有测试发现不了：
 *   1. jest 的 testMatch 只跑 test/**，测的是 src/ 源码，从不加载打包产物 main.js；
 *   2. ts-jest 配了 diagnostics:false（关闭类型检查），"使用了某个标识符却忘记 import"
 *      这类错误不会有任何告警，esbuild 打包也不报错。
 *
 * 典型事故：HighlightsView.tsx 顶层使用 forwardRef(...) 却未从 react 导入
 *          → 打包产物模块求值期 ReferenceError: forwardRef is not defined → 插件完全无法加载。
 *
 * 因此本测试模拟 Obsidian 的 require(main.js)，是唯一能捕获此类错误的闸门。
 * 依赖 jest.config.cjs 的 moduleNameMapper 将 obsidian 映射到 __mocks__/obsidian.ts，
 * 该 mock 需覆盖打包产物模块求值期实际用到的 obsidian 导出（现为 ItemView / PluginSettingTab 等）。
 */
import * as fs from 'fs'
import * as path from 'path'

const MAIN_JS = path.resolve(__dirname, '../../Obsidian插件包/main.js')

describe('打包产物可加载性', () => {
  test('main.js 应能被 require 且模块求值期不抛错', () => {
    // 前置：需先执行生产构建（node build-config/esbuild.config.mjs production）
    if (!fs.existsSync(MAIN_JS)) {
      throw new Error('未找到打包产物 ' + MAIN_JS + '，请先执行生产构建再运行本测试')
    }

    let err: any = null
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require(MAIN_JS)
    } catch (e: any) {
      err = e
    }

    if (err) {
      // eslint-disable-next-line no-console
      console.error(
        '[bundle-load] main.js 模块求值失败（插件将直接"加载失败"，且 Obsidian 常吞掉该错误）>>>\n' +
          (err?.stack || String(err)) +
          '\n<<<'
      )
    }
    expect(err).toBeNull()
  })
})
