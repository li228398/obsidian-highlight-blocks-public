/* eslint-disable */
// _dbg_call.cjs —— 父组件调用传参回归脚本 (铁律核查 c)
// 作用：扫描父组件 FieldManorView.tsx 里所有 <XxxPanel .../> 调用处实际传参，
//   与面板 props 类型声明对比，找出「调用处漏传 props」的字段 (c)。
// 同时反向找出「props 声明了但调用处完全没传」的字段 -> 漏 (c)。
// 用法：node build-config/_dbg_call.cjs
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const PANELS = path.join(ROOT, 'src', 'components', 'field-manor', 'panels')
const PARENT = path.join(ROOT, 'src', 'views', 'FieldManorView', 'FieldManorView.tsx')

function read(p) {
  return fs.readFileSync(p, 'utf8')
}

function extractPropFields(src) {
  const m = src.match(/export\s+function\s+(\w+)\s*\(\s*props\s*:\s*\{/)
  if (!m) return null
  const name = m[1]
  const start = m.index + m[0].length - 1
  let paren = 0
  let brace = 0
  let bodyStart = -1
  const fields = new Set()
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') {
      if (brace === 0 && bodyStart === -1) bodyStart = i + 1
      brace++
    } else if (ch === '}') {
      brace--
      if (brace === 0) break
    } else if (ch === '(') {
      paren++
    } else if (ch === ')') {
      if (paren > 0) paren--
    } else if (ch === ':' && paren === 0 && brace === 1) {
      let j = i - 1
      while (j >= bodyStart && /\s/.test(src[j])) j--
      let k = j
      while (k >= bodyStart && /[A-Za-z0-9_$]/.test(src[k])) k--
      const nm = src.slice(k + 1, j + 1)
      if (nm && /^[A-Za-z_$]/.test(nm)) fields.add(nm)
    }
  }
  return { name, fields }
}

// 提取父组件里形如 <XxxPanel ... /> 的整段（含跨行）
const parentSrc = read(PARENT)
// 找到所有 <WordPanel 起始，匹配到对应 /> 或 </WordPanel>
const callMap = {} // panelName -> Set(passedProps)
const callRe = /<([A-Z]\w*Panel)\b/g
let cm
const positions = []
while ((cm = callRe.exec(parentSrc)) !== null) {
  positions.push({ name: cm[1], start: cm.index })
}
for (let i = 0; i < positions.length; i++) {
  const { name, start } = positions[i]
  // 找结束：优先 /> 否则 </name>
  const rest = parentSrc.slice(start)
  const selfClose = rest.indexOf('/>')
  const closeTag = rest.indexOf(`</${name}>`)
  let end
  if (selfClose === -1) end = closeTag === -1 ? rest.length : closeTag + `</${name}>`.length
  else if (closeTag === -1) end = selfClose + 2
  else end = Math.min(selfClose + 2, closeTag + `</${name}>`.length)
  const seg = rest.slice(0, end)
  const passed = new Set()
  const attrRe = /\b([A-Za-z_$][\w$]*)\s*=\{/g
  let am
  while ((am = attrRe.exec(seg)) !== null) passed.add(am[1])
  // 也支持 value 字面量传参 xxx="..."
  const attrRe2 = /\b([A-Za-z_$][\w$]*)\s*=\s*["'`]/g
  while ((am = attrRe2.exec(seg)) !== null) passed.add(am[1])
  if (!callMap[name]) callMap[name] = new Set()
  for (const p of passed) callMap[name].add(p)
}

let totalIssues = 0
const panelFiles = fs.readdirSync(PANELS).filter((f) => f.endsWith('.tsx'))
for (const f of panelFiles) {
  const info = extractPropFields(read(path.join(PANELS, f)))
  if (!info) continue
  const { name, fields } = info
  const passed = callMap[name] || new Set()
  const missing = []
  for (const pf of fields) {
    if (!passed.has(pf)) missing.push(pf)
  }
  console.log(`\n=== ${name} ===`)
  console.log(`  props 声明: ${fields.size} 字段`)
  console.log(`  调用处传入: ${passed.size} 字段 (${[...passed].join(', ') || '无'})`)
  if (missing.length) {
    console.log(`  [缺陷 c] 声明但未传参: ${missing.join(', ')}`)
    totalIssues += missing.length
  } else {
    console.log(`  [OK] 全部 props 已在调用处传参`)
  }
}

console.log(`\n────────────`)
if (totalIssues === 0) {
  console.log(`✅ _dbg_call: 无调用处漏传参 (c 通过)`)
} else {
  console.log(`❌ _dbg_call: 共 ${totalIssues} 处漏传参，须修复`)
  process.exit(1)
}
