/** Jest 配置：用于真实渲染 ThemeSidebarView / HealthReportView 以捕获运行时错误 */
const fs = require('fs')
const path = require('path')

module.exports = {
  testEnvironment: 'jsdom',
  rootDir: __dirname,
  roots: ['<rootDir>'],
  testMatch: ['**/test/**/*.test.tsx', '**/test/**/*.test.ts'],
  // 仓库根 node_modules 已移除，所有依赖统一从 build-config/node_modules 解析
  // 必须 realpath 归一大小写：Windows 下 path.resolve 产出小写盘符、jest 常规解析产出大写盘符，
  // 两者会是不同 require cache key → React 双实例 → "Cannot read properties of null (reading 'useCallback')"
  modulePaths: [fs.realpathSync.native(path.resolve(__dirname, 'node_modules'))],
  moduleDirectories: ['node_modules'],
  moduleNameMapper: {
    '^obsidian$': path.resolve(__dirname, '__mocks__/obsidian.ts')
  },
  transform: {
    '^.+\\.(ts|tsx)$': [
      'ts-jest',
      {
        // 仅转译（不类型检查），避免插件源码里的类型告警导致测试失败
        diagnostics: false,
        tsconfig: {
          jsx: 'react-jsx',
          module: 'commonjs',
          target: 'ES2020',
          lib: ['ES2020', 'DOM', 'DOM.Iterable'],
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          resolveJsonModule: true,
          skipLibCheck: true,
          strict: false,
          isolatedModules: true
        }
      }
    ]
  },
  setupFilesAfterEnv: [path.resolve(__dirname, 'test/setup.ts')],
  testTimeout: 30000
}
