#!/usr/bin/env node
/**
 * 零引用文件检查（死代码闸门）
 * ------------------------------------------------------------------
 * 背景：2026-10-25 清理出 3 个零引用死文件（ForestObservatory / qualityStats / formatTime），
 * 它们既没人 import 也不报错，tsc 与 jest 全绿——只能靠静态引用图才能发现。
 * 本脚本从构建入口 src/main.tsx 出发做可达性分析，报出 src/ 下永远进不了 bundle 的文件。
 *
 * 用法：
 *   node scripts/check-orphans.cjs            # 严格模式，有孤儿则 exit 1（构建闸门用这个）
 *   node scripts/check-orphans.cjs --warn     # 只报告不失败（本地排查用）
 *   node scripts/check-orphans.cjs --json     # 机器可读
 *
 * 规则：
 *   - 只扫描 src/ 下的 .ts / .tsx / .css；.d.ts 视为类型声明，不参与可达性判断
 *   - 支持相对路径、`@/` 别名（tsconfig paths）、目录 index 解析、扩展名省略
 *   - 只认字面量路径；`import(variable)` 无法静态分析，直接忽略（不会误报孤儿）
 *   - 确需保留的"暂时无人引用"文件写进下方 ALLOW 列表并注明原因
 */

const fs = require('fs')
const path = require('path')

const BUILD_CONFIG = path.resolve(__dirname, '..')
const SRC = path.resolve(BUILD_CONFIG, '../src')
const ENTRIES = [path.resolve(SRC, 'main.tsx')]
const RESOLVE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.css']
const SCAN_EXTS = new Set(['.ts', '.tsx', '.css'])
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist'])

/** 豁免名单：相对 src/ 的路径。只放"确实故意留着"的文件，每条都要写原因。 */
// 目前为空。taxonomy.ts 已在 T1.2 被 panelsShared 接入，豁免已撤。
// （组件级 .css 不要写进这里——esbuild 把 .css 当 empty 且只拷贝 src/styles.css，
//   唯一真源就是 src/styles.css；多留一份副本只会漂移，2026-10-25 已删 LighthouseModal.css。）
const ALLOW = []

const args = process.argv.slice(2)
const WARN_ONLY = args.includes('--warn')
const AS_JSON = args.includes('--json')

/** 收集 src/ 下参与检查的文件 */
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue
      walk(full, out)
    } else {
      const ext = path.extname(full)
      if (SCAN_EXTS.has(ext) && !full.endsWith('.d.ts')) out.push(full)
    }
  }
  return out
}

/** 把 import 说明符解析成真实文件路径；解析不到返回 null */
function resolveSpec(spec, fromFile) {
  let base = null
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  else if (path.isAbsolute(spec) && spec.startsWith(SRC)) base = spec
  else return null // 外部包（obsidian / react / node 内置）

  const cands = [base]
  for (const ext of RESOLVE_EXTS) cands.push(base + ext)
  for (const ext of RESOLVE_EXTS) cands.push(path.join(base, 'index' + ext))

  for (const c of cands) {
    try {
      if (fs.statSync(c).isFile()) return c
    } catch {
      /* 继续试下一个 */
    }
  }
  return null
}

/** 用正则抓 import/require/export-from 的字面量路径 */
const SPEC_RE = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"]([^'"\n]+)['"]/g

function analyze() {
  const files = walk(SRC)
  const fileSet = new Set(files)
  const reachable = new Set()
  const broken = []

  const queue = ENTRIES.filter((f) => fs.existsSync(f))
  const entryMissing = ENTRIES.filter((f) => !fs.existsSync(f))
  queue.forEach((f) => reachable.add(f))

  while (queue.length) {
    const cur = queue.pop()
    let text = ''
    try {
      text = fs.readFileSync(cur, 'utf8')
    } catch {
      continue
    }
    SPEC_RE.lastIndex = 0
    let m
    while ((m = SPEC_RE.exec(text))) {
      const spec = m[1].trim()
      if (!spec) continue
      const isRelative = spec.startsWith('.') || spec.startsWith('@/')
      const target = resolveSpec(spec, cur)
      if (!target) {
        if (isRelative) broken.push({ from: cur, spec })
        continue
      }
      if (reachable.has(target)) continue
      reachable.add(target)
      if (fileSet.has(target) || SCAN_EXTS.has(path.extname(target))) queue.push(target)
    }
  }

  const orphans = files
    .filter((f) => !reachable.has(f))
    .map((f) => path.relative(SRC, f).replace(/\\/g, '/'))
    .filter((rel) => !ALLOW.includes(rel))
    .sort()

  return {
    scanned: files.length,
    reachable: [...reachable].filter((f) => fileSet.has(f)).length,
    orphans,
    broken,
    entryMissing,
  }
}

const res = analyze()

if (AS_JSON) {
  console.log(JSON.stringify(res, null, 2))
  process.exit(res.orphans.length && !WARN_ONLY ? 1 : 0)
}

if (res.entryMissing.length) {
  console.error(`❌ 找不到构建入口：${res.entryMissing.map((f) => path.relative(SRC, f)).join(', ')}`)
  process.exit(1)
}

if (res.broken.length) {
  console.error(`❌ 有 ${res.broken.length} 处相对路径 import 解析失败（引用已删除/改名的文件）：`)
  for (const b of res.broken) {
    console.error(`   ${path.relative(SRC, b.from).replace(/\\/g, '/')} → ${b.spec}`)
  }
  console.error('')
}

if (!res.orphans.length) {
  console.log(`✅ 零引用检查通过：src/ 共 ${res.scanned} 个文件，全部可从 main.tsx 到达${res.broken.length ? '（但存在上述断链 import）' : ''}`)
  process.exit(res.broken.length ? 1 : 0)
}

console.log(`${WARN_ONLY ? '⚠️' : '❌'} 发现 ${res.orphans.length} 个零引用文件（从 src/main.tsx 不可达，永远不会进 bundle）：`)
for (const rel of res.orphans) console.log(`   src/${rel}`)
console.log('')
console.log('处理方式：① 确实没用 → 删掉；② 还没接线 → 补 import 后重建；③ 故意保留 → 写进本脚本 ALLOW 并注明原因。')
console.log(`（共扫描 ${res.scanned} 个文件，可达 ${res.reachable} 个）`)

process.exit(WARN_ONLY && !res.broken.length ? 0 : 1)
