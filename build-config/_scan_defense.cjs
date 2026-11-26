/**
 * E 项：数组字段防御收敛扫描器（可复用护栏）
 * 找出 `?.数组方法(` 之后没有合理兜底的写法（语义隐患：undefined vs [] 影响空态/统计）。
 * 合理兜底认定：同一语句内出现 `?? []` / `|| []` / `|| 0` / `|| ''` / 单值判空（下游 if(x)）。
 * 仅报告，不改写（改写需人工按业务语义确认）。
 */
const fs = require('fs')
const path = require('path')

const SRC = path.resolve(__dirname, '../src')
const METHODS = ['forEach', 'filter', 'map', 'reduce', 'some', 'every', 'find', 'findIndex', 'flatMap', 'flat']
const RE = new RegExp('\\?\\.(' + METHODS.join('|') + ')\\s*\\(', 'g')

function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, acc) }
    else if (/\.(ts|tsx)$/.test(e.name)) acc.push(p)
  }
}

const files = []
walk(SRC, files)
let hits = 0
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n')
  lines.forEach((ln, i) => {
    RE.lastIndex = 0
    if (!RE.test(ln)) return
    const stripped = ln.replace(/\/\/.*$/, '') // 去行注释
    // 已兜底：数组兜底 ?? [] / || []，数值兜底 || 0，字符串兜底 || ''
    if (/\?\s*\[\]/.test(stripped) || /\|\|\s*\[\]/.test(stripped) ||
        /\|\|\s*0\b/.test(stripped) || /\|\|\s*''/.test(stripped)) return
    hits++
    const rel = path.relative(SRC, f)
    console.log(`${rel}:${i + 1}: ${ln.trim()}`)
  })
}
console.log(`\n扫描完成：命中 ${hits} 处缺合理兜底的 ?.数组方法调用`)
process.exit(hits > 0 ? 1 : 0)
