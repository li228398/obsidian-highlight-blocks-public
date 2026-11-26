/**
 * A4 集成冒烟脚本：一条命令跑通"构建 → 全量测试 → 部署 + 字节校验"
 * 替代手工部署后肉眼 Get-FileHash 验收。
 *
 * 用法：
 *   node build-config/_smoke.cjs              # 构建+测试+部署(测试库)+校验
 *   node build-config/_smoke.cjs --no-deploy   # 仅构建+测试（不碰测试库）
 *   node build-config/_smoke.cjs --mobile      # 额外同步到桌面移动端测试目录
 *
 * 退出码：0=全绿；非0=任一步失败（立即中断，不继续部署）
 */
const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.resolve(__dirname, '..')
// 桌面端测试库（用户移动后路径：D 盘）
const PLUGIN_DIR = 'D:\\A总和插件开发仓库\\obsidian 笔记和高亮块测试库\\.obsidian\\plugins\\obsidian-highlight-blocks'
// 移动端测试库（用户移动后路径：D 盘，移动端便捷复制插件包）
const MOBILE_DIR = 'D:\\A总和插件开发仓库\\移动端便捷复制插件包\\obsidian-highlight-blocks'
const NO_DEPLOY = process.argv.includes('--no-deploy')
const MOBILE = process.argv.includes('--mobile')

const ARTIFACTS = ['main.js', 'styles.css', 'manifest.json', 'versions.json']

function step(name, fn) {
  process.stdout.write(`\n▶ ${name} ... `)
  const t0 = Date.now()
  try {
    fn()
    console.log(`✅ (${(Date.now() - t0)}ms)`)
  } catch (e) {
    console.log(`❌\n${e.stdout || ''}${e.stderr || e.message || e}`)
    process.exit(1)
  }
}

function sha256(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
}

// 1) 生产构建
step('生产构建 (esbuild production)', () => {
  execSync('node build-config/esbuild.config.mjs production', { cwd: ROOT, stdio: 'pipe' })
})

// 2) 产物级浏览器安全扫描（X-01 教训：源码干净 ≠ 产物干净，esbuild define 只认
//    `process.env.NODE_ENV` 精确点链，带可选链的写法替换不掉，会原样残留到 main.js，
//    移动端 Capacitor 无 Node 运行时 → ReferenceError。这里直接查最终产物，兜住依赖注入。
step('产物扫描 (Node 全局残留)', () => {
  // 复用 prebuild 闸门的同一套扫描（SSOT：一处正则，源码与产物都不漂移）
  const { scanCode } = require('./scripts/check-browser-globals.cjs')
  const bundle = fs.readFileSync(path.join(ROOT, 'Obsidian插件包', 'main.js'), 'utf8')
  const hits = scanCode(bundle, { file: 'Obsidian插件包/main.js' })
  if (hits.length > 0) {
    throw new Error('main.js 里残留 Node 全局（移动端会炸）:\n'
      + hits.slice(0, 5).map((h) => `${h.file}:${h.line}:${h.col} → ${h.name}  ${h.snippet}`).join('\n'))
  }
})

// 3) 全量 jest（配置在 build-config/jest.config.cjs，rootDir 即 build-config）
// 注意：cwd 必须切到 build-config，因仓库根 node_modules 已移除（依赖统一走 build-config/node_modules）
step('全量测试 (jest)', () => {
  execSync('npx jest --config jest.config.cjs --silent',
    { cwd: path.resolve(ROOT, 'build-config'), stdio: 'pipe' })
})

if (NO_DEPLOY) {
  console.log('\n✅ 构建+测试全绿（--no-deploy，未部署）')
  process.exit(0)
}

// 4) 部署 + 字节校验（测试库）
step('部署 + 字节校验 (测试库)', () => {
  const outDir = path.resolve(ROOT, 'Obsidian插件包')
  for (const f of ARTIFACTS) {
    const src = path.join(outDir, f)
    const dst = path.join(PLUGIN_DIR, f)
    if (!fs.existsSync(src)) throw new Error(`构建产物缺失: ${f}`)
    const before = sha256(src)
    fs.copyFileSync(src, dst)
    const after = sha256(dst)
    if (before !== after) throw new Error(`字节不一致: ${f} (${before.slice(0,8)}≠${after.slice(0,8)})`)
  }
})

// 5) 可选：同步到桌面移动端测试目录（字节校验）
if (MOBILE) {
  step('同步 + 字节校验 (移动端桌面目录)', () => {
    const outDir = path.resolve(ROOT, 'Obsidian插件包')
    if (!fs.existsSync(MOBILE_DIR)) fs.mkdirSync(MOBILE_DIR, { recursive: true })
    for (const f of ARTIFACTS) {
      const src = path.join(outDir, f)
      const dst = path.join(MOBILE_DIR, f)
      if (!fs.existsSync(src)) throw new Error(`构建产物缺失: ${f}`)
      const before = sha256(src)
      fs.copyFileSync(src, dst)
      const after = sha256(dst)
      if (before !== after) throw new Error(`字节不一致: ${f} (${before.slice(0,8)}≠${after.slice(0,8)})`)
    }
  })
}

console.log('\n✅ 全绿：构建 + 测试 + 部署字节一致，插件已生效'
  + (MOBILE ? '（含移动端桌面目录同步）' : ''))
process.exit(0)
