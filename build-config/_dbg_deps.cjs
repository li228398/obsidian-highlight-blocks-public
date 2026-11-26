/* eslint-disable */
// _dbg_deps.cjs —— services 依赖红线扫描 (铁律 B2)
// 作用：扫描 src/services/** 下所有文件的 import，拦截对 components/ 与 views/ 的反向依赖。
//   铁律：services 不得 import views/components（只能依赖 core/utils/types/services 内部）。
// 用法：node build-config/_dbg_deps.cjs
// 退出码：0=无违规；1=存在违规。
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const SERVICES = path.join(ROOT, 'src', 'services')

// 解析相对路径 import 到绝对路径，判断它落在 components/ 还是 views/
function resolveToSrc(imp, fromFile) {
  if (!imp.startsWith('.')) return null
  const abs = path.resolve(path.dirname(fromFile), imp)
  const rel = path.relative(path.join(ROOT, 'src'), abs)
  if (rel.startsWith('components' + path.sep) || rel === 'components') return { kind: 'components', rel }
  if (rel.startsWith('views' + path.sep) || rel === 'views') return { kind: 'views', rel }
  return null
}

function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (/\.(ts|tsx)$/.test(e.name)) acc.push(p)
  }
}

const files = []
walk(SERVICES, files)

const IMP_RE = /import\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/g
let violations = 0

console.log(`扫描 services 目录：${files.length} 个文件\n`)
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  let m
  while ((m = IMP_RE.exec(src)) !== null) {
    const info = resolveToSrc(m[1], f)
    if (!info) continue
    const rel = path.relative(SERVICES, f)
    console.log(`❌ [${info.kind}] ${rel}  import '${m[1]}'  → 违反 services 不依赖 ${info.kind} 红线`)
    violations++
  }
}

console.log(`\n────────────`)
if (violations === 0) {
  console.log('✅ _dbg_deps: services 无反向依赖 components/views（B2 红线通过）')
  process.exit(0)
} else {
  console.log(`❌ _dbg_deps: 共 ${violations} 处 services 反向依赖，须下沉到 core/services/utils`)
  process.exit(1)
}
