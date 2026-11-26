#!/usr/bin/env node
/**
 * 浏览器不可用全局闸门（移动端防护）
 * ------------------------------------------------------------------
 * 背景（2026-11-13 · 用户手机报 X-01）：
 *   `src/services/memoryService.ts` 里写了 `process?.env?.NODE_ENV`。
 *   esbuild 的 define 只认 `process.env.NODE_ENV` 这种点链，带可选链就替换不掉，
 *   产物里残留 `process?.env?.HB_DEBUG_MEMORY`。桌面 Electron 有 process 所以不报错，
 *   移动端（Capacitor，无 Node 运行时）直接 ReferenceError → initMemoryService 抛错
 *   → 时光档案全部读写失效，只在手机上炸、本机永远复现不出来。
 *
 * 关键认知：**可选链救不了未声明标识符**。`process?.x` 触发的仍是 ReferenceError，
 * 只有 `globalThis.process?.x` / `typeof process !== 'undefined'` 才是安全写法。
 *
 * 用法：
 *   node scripts/check-browser-globals.cjs          # 严格模式，命中即 exit 1（prebuild 用）
 *   node scripts/check-browser-globals.cjs --warn   # 只报告不失败
 *   node scripts/check-browser-globals.cjs --json   # 机器可读
 *
 * 也作为库被 `_smoke.cjs` 复用（扫最终产物 main.js，兜住依赖注入）：
 *   const { scanCode } = require('./scripts/check-browser-globals.cjs')
 *
 * 规则：
 *   - 只扫 src/ 下 .ts / .tsx（.d.ts 是纯类型，不产运行时代码）
 *   - 先剥注释与单/双引号字符串（保留行号），避免注释/文案里出现同名字样误报
 *   - 命中形态：`process.` / `process?.` / `process[` / `process(`（真去读它才算；
 *     `"process-10"` 这种成就 id 字符串、`vault.process` 这种成员方法都不算）
 *   - 命中集：process / __dirname / __filename / Buffer / global
 *   - 确需保留的少数几行，在该行末尾写 `// browser-globals-allow: 原因` 豁免
 */

const fs = require('fs')
const path = require('path')

const BUILD_CONFIG = path.resolve(__dirname, '..')
const SRC = path.resolve(BUILD_CONFIG, '../src')
const SCAN_EXTS = new Set(['.ts', '.tsx'])
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '__mocks__'])
const BANNED = ['process', '__dirname', '__filename', 'Buffer', 'global']
const ALLOW_TAG = 'browser-globals-allow'

/**
 * 把注释与单/双引号字符串内容抹成空格（保留换行，行号不变）。
 * 模板字符串保留原样——`${...}` 里可能嵌真代码，抹掉会漏检。
 */
function stripComments(code) {
  let out = ''
  let i = 0
  const n = code.length
  let mode = 'code' // code | line | block | single | double
  while (i < n) {
    const c = code[i]
    const d = code[i + 1]
    if (mode === 'code') {
      if (c === '/' && d === '/') { mode = 'line'; i += 2; continue }
      if (c === '/' && d === '*') { mode = 'block'; i += 2; continue }
      if (c === "'") { mode = 'single'; out += c; i += 1; continue }
      if (c === '"') { mode = 'double'; out += c; i += 1; continue }
      out += c; i += 1; continue
    }
    if (mode === 'line') {
      if (c === '\n') { mode = 'code'; out += c }
      i += 1; continue
    }
    if (mode === 'block') {
      if (c === '*' && d === '/') { mode = 'code'; i += 2; continue }
      out += c === '\n' ? '\n' : ' '
      i += 1; continue
    }
    // 单/双引号字符串内：内容抹空，但不跨行（遇到换行自愈，避免一处笔误吃掉整份文件）
    if (c === '\\') { out += '  '; i += 2; continue }
    if ((mode === 'single' && c === "'") || (mode === 'double' && c === '"')) {
      mode = 'code'; out += c; i += 1; continue
    }
    if (c === '\n') { mode = 'code'; out += '\n'; i += 1; continue }
    out += ' '; i += 1; continue
  }
  return out
}

/**
 * 扫描一段 JS/TS 代码，返回命中列表（不含文件遍历）。
 * @param {string} code 原始代码
 * @param {{ file?: string }} [opts]
 * @returns {{file:string,line:number,col:number,name:string,snippet:string}[]}
 */
function scanCode(code, opts = {}) {
  const stripped = stripComments(code)
  const rawLines = code.split('\n')
  const lines = stripped.split('\n')
  const pattern = new RegExp(
    `(^|[^.\\w$])(${BANNED.join('|')})\\s*(\\?\\.|\\.|\\[|\\()`,
    'g',
  )
  const hits = []
  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li]
    pattern.lastIndex = 0
    let m
    while ((m = pattern.exec(line))) {
      const name = m[2]
      const col = m.index + m[1].length + 1
      const rawLine = rawLines[li] || ''
      if (rawLine.includes(ALLOW_TAG)) continue
      hits.push({
        file: opts.file || '<inline>',
        line: li + 1,
        col,
        name,
        snippet: rawLine.trim().slice(0, 160),
      })
      break // 一行只报一次，避免同名重复
    }
  }
  return hits
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue
      walk(full, out)
    } else {
      const ext = path.extname(full)
      if (!SCAN_EXTS.has(ext)) continue
      if (full.endsWith('.d.ts')) continue
      out.push(full)
    }
  }
  return out
}

module.exports = { scanCode, stripComments, BANNED }

function main() {
  const args = process.argv.slice(2)
  const WARN_ONLY = args.includes('--warn')
  const AS_JSON = args.includes('--json')

  const hits = []
  for (const file of walk(SRC)) {
    hits.push(...scanCode(fs.readFileSync(file, 'utf8'), {
      file: path.relative(path.resolve(SRC, '..'), file).replace(/\\/g, '/'),
    }))
  }

  if (AS_JSON) {
    console.log(JSON.stringify({ total: hits.length, hits }, null, 2))
  } else if (hits.length === 0) {
    console.log('✅ browser-globals: src/ 无裸 Node 全局引用（process / __dirname / __filename / Buffer / global）')
  } else {
    console.log(`\n❌ browser-globals: 发现 ${hits.length} 处移动端会炸的裸 Node 全局引用：\n`)
    for (const h of hits) {
      console.log(`  ${h.file}:${h.line}:${h.col}  →  ${h.name}`)
      console.log(`      ${h.snippet}`)
    }
    console.log('\n  修法：改走 globalThis（如 `(globalThis as any).process?.env`），')
    console.log('        或用 `typeof process !== "undefined"` 守卫；确需保留的行加注释 `// browser-globals-allow: 原因`。')
    console.log('  原因：移动端是 Capacitor，没有 Node 运行时；可选链挡不住未声明标识符，会抛 ReferenceError。\n')
  }

  process.exit(hits.length > 0 && !WARN_ONLY ? 1 : 0)
}

if (require.main === module) main()
