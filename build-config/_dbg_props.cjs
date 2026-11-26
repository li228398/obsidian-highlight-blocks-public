/* eslint-disable */
// _dbg_props.cjs —— 面板 props 回归脚本 (铁律核查 a)
// 作用：扫描 components/field-manor/panels/*.tsx，对每个面板组件：
//   1) 提取 props 类型声明里的字段名 (a=列入 props 类型)
//   2) 提取函数体里实际引用（解构或 .props.xxx）的标识符
//   3) 找出「函数体引用了、但 props 类型未声明」的字段 -> 漏 (a)
//   4) 找出「props 类型声明了、但函数体从未使用」的字段 -> 死 props(可选提示)
// 用法：node build-config/_dbg_props.cjs
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const PANELS = path.join(ROOT, 'src', 'components', 'field-manor', 'panels')

function read(p) {
  return fs.readFileSync(p, 'utf8')
}

// 取 export function XxxPanel(props: { ... }) 的字段名（顶层字段，排除嵌套 ()/{} 内的参数名/键名）
function extractPropFields(src) {
  const m = src.match(/export\s+function\s+\w+\s*\(\s*props\s*:\s*\{/)
  if (!m) return null
  const start = m.index + m[0].length - 1 // 指向首个 {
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
      // 顶层字段名：brace===1 表示在 props 体内但未进入嵌套 {}；前面应是标识符
      // 向前回溯取标识符
      let j = i - 1
      while (j >= bodyStart && /\s/.test(src[j])) j--
      let k = j
      while (k >= bodyStart && /[A-Za-z0-9_$]/.test(src[k])) k--
      const name = src.slice(k + 1, j + 1)
      if (name && /^[A-Za-z_$]/.test(name)) fields.add(name)
    }
  }
  return fields
}

// 取函数体内解构的 props 字段：const { a, b } = props  或  ({ a, b }) => ...
function extractDestructured(src) {
  const set = new Set()
  const re = /\bconst\s*\{([\s\S]*?)\}\s*=\s*props\b/g
  let m
  while ((m = re.exec(src)) !== null) {
    m[1].split(',').forEach((t) => {
      const name = t.trim().split(/[:=]/)[0].trim()
      if (name && !name.startsWith('//')) set.add(name)
    })
  }
  // 参数解构 (props: {...}) 已在 extractPropFields 覆盖；这里是函数体内对 props.x 的引用
  return set
}

// 取函数体里对 props.xxx 的引用
function extractPropsDot(src) {
  const set = new Set()
  const re = /\bprops\.([A-Za-z_$][\w$]*)/g
  let m
  while ((m = re.exec(src)) !== null) set.add(m[1])
  return set
}

// 取函数体内所有裸标识符引用（粗筛，用于发现漏声明的隐患）
function extractIdentifiers(src) {
  // 去掉字符串/注释/模板字符串，避免误报
  let s = src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/`[\s\S]*?`/g, ' ')
    .replace(/'[^'\n]*'/g, ' ')
    .replace(/"[^"\n]*"/g, ' ')
  const re = /\b([A-Za-z_$][\w$]*)\b/g
  const used = new Set()
  let m
  while ((m = re.exec(s)) !== null) used.add(m[1])
  return used
}

const KNOWN_GLOBALS = new Set([
  'React', 'useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useReducer',
  'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'Set', 'Map',
  'console', 'window', 'document', 'require', 'module', 'exports', 'return', 'function',
  'const', 'let', 'var', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
  'import', 'from', 'export', 'default', 'new', 'typeof', 'await', 'async', 'of', 'in',
  'true', 'false', 'null', 'undefined', 'void', 'this', 'typeof', 'class', 'extends',
  'try', 'catch', 'finally', 'throw', 'delete', 'do', 'yield', 'as', 'interface', 'type',
])
// 同文件内局部声明（import / const / function）视为合法，不算漏声明
function extractLocalDecls(src) {
  const set = new Set()
  let m
  const re1 = /import\s+\{([^}]*)\}/g
  while ((m = re1.exec(src)) !== null) m[1].split(',').forEach((t) => {
    const name = t.trim().split(/\s+as\s+/)[0].trim()
    if (name) set.add(name)
  })
  const re2 = /\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re2.exec(src)) !== null) set.add(m[1])
  return set
}

let totalIssues = 0
const files = fs.readdirSync(PANELS).filter((f) => f.endsWith('.tsx'))
for (const f of files) {
  const full = path.join(PANELS, f)
  const src = read(full)
  const propFields = extractPropFields(src)
  if (!propFields) {
    console.log(`\n[跳过] ${f}: 未识别到 export function XxxPanel(props:{...})`)
    continue
  }
  const destructured = extractDestructured(src)
  const propsDot = extractPropsDot(src)
  const referenced = new Set([...destructured, ...propsDot])
  const locals = extractLocalDecls(src)

  // 漏声明：函数体引用了 props 字段，但 props 类型未声明
  const missingDecl = []
  for (const r of referenced) {
    if (!propFields.has(r)) missingDecl.push(r)
  }
  // 裸标识符隐患：既不是 props 字段/解构、也不是局部声明、也不是全局
  const used = extractIdentifiers(src)
  const bareRisk = []
  for (const id of used) {
    if (KNOWN_GLOBALS.has(id)) continue
    if (propFields.has(id) || destructured.has(id) || propsDot.has(id)) continue
    if (locals.has(id)) continue
    bareRisk.push(id)
  }

  console.log(`\n=== ${f} ===`)
  console.log(`  props 声明字段数: ${propFields.size}`)
  console.log(`  函数体引用 props 字段: ${[...referenced].join(', ') || '(无)'}`)
  if (missingDecl.length) {
    console.log(`  [缺陷 a] 引用但未在 props 类型声明: ${missingDecl.join(', ')}`)
    totalIssues += missingDecl.length
  } else {
    console.log(`  [OK] 所有引用字段均已在 props 类型声明`)
  }
  if (bareRisk.length) {
    console.log(`  [提示] 可能漏 import/漏传参的裸标识符: ${bareRisk.join(', ')}`)
  }
}

console.log(`\n────────────`)
if (totalIssues === 0) {
  console.log(`✅ _dbg_props: 无 props 类型声明遗漏 (a 通过)`)
} else {
  console.log(`❌ _dbg_props: 共 ${totalIssues} 处 props 类型声明遗漏，须修复`)
  process.exit(1)
}
