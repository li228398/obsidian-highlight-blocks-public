#!/usr/bin/env node
/**
 * 禁词检查（大河田野改版的文案闸门）
 * ------------------------------------------------------------------
 * 背景：2026-10-31 改版把视图里的农业/庄园隐喻词换成自解释的大白话，
 * 但隐喻词散落在 150+ 处（面板标题、按钮、空状态、tooltip、Notice、
 * 设置页 label、成就名、CSS 水印的 emoji 附近文案……），人眼 grep 必漏。
 *
 * 用法：
 *   node scripts/check-terms.cjs             # 严格：有命中则 exit 1（交付闸门）
 *   node scripts/check-terms.cjs --warn      # 只报告不失败（改造过程中的进度条）
 *   node scripts/check-terms.cjs --json      # 机器可读
 *   node scripts/check-terms.cjs --only=农场,牧场
 *   node scripts/check-terms.cjs --all       # 扫全仓（会命中别的视图的同名词，仅排查用）
 *
 * 规则：
 *   - **默认只扫本视图的 SCOPE 文件**：记忆森林（播种/丰收）、小镇（浇水/收获）、
 *     地形图（成熟）里的同名词属于别的视图，本改版不动它们，扫进来只会淹没真问题。
 *   - 只扫 src/ 下 .ts/.tsx；**先剥注释再扫**（注释里保留旧词是允许的）
 *   - 数据路径 `田野牧场/` 整行豁免（改路径会让老文章打不开，红线）
 *   - 只认中文词；CSS 类名与英文标识符不受影响
 *   - 确需保留的写进 ALLOW_LINE 并注明原因
 */

const fs = require('fs')
const path = require('path')

const BUILD_CONFIG = path.resolve(__dirname, '..')
const SRC = path.resolve(BUILD_CONFIG, '../src')
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist'])

/** 本次改版的作用域（相对 src/）。新增文件记得加进来，否则它逃过闸门。 */
const SCOPE = [
  'views/FieldManorView/',
  'components/field-manor/',
  // 视图名要改的地方（全站一致）
  'components/ShellHeader.tsx',
  'views/viewSwitcher.ts',
  'main.tsx',
  'views/GrowthTrajectoryView/DwellSection.tsx',
  // 这些文件里引用了本视图的名字/文案
  'views/WritingDeskView/WritingDeskView.tsx',
  'views/SidebarView/ThemeSidebarView.tsx',
  'components/QuickCaptureModal.tsx',
  'components/LettersPanel.tsx',
  'components/TimeCorridor.tsx',
  'components/FunctionHubModal.tsx',
  'views/HealthCenterView/HealthReportView/modals/MoodDetailModal.tsx',
  // 视图的服务与建议文案
  'services/fieldManorService.ts',
  'core/solarAdvice.ts',
  'core/memoryLog.ts',
  // T1.5：SCOPE 外漏网的入口（设置页 / 命令面板 / 信件 / 归档 / 写作台 / 卡片菜单）
  'settings/SettingTab.tsx',
  'registerCommands.ts',
  'services/timeLetterService.ts',
  'components/DayArchivePanel.tsx',
  'components/writing-desk/RefDiffCard.tsx',
  'components/HighlightBlockCard.tsx',
  'components/MarkdownProcessors.ts',
]

/** 禁词表：word → 建议替换（写清"换成什么"，不然改的人还得回来问） */
const BAN = [
  // —— 旧模块名 ——
  ['农场', '初筛'],
  ['牧场', '复筛'],
  ['田作', '筛选'],
  ['湖仓', '冷区'],
  ['渔场', '偶遇'],
  ['谷仓', '旧料'],
  ['渡口', '问题台'],
  ['回水湾', '暂放'],
  ['庄园', '田野'],
  ['田区', '区块'],
  ['物候', '近况'],
  ['中转站', '卡住的地方'],
  // —— 旧阶段词 ——
  ['成熟', '留下'],
  ['采摘', '已用'],
  ['晋升', '直留'],
  ['入池', '进闸'],
  ['入仓', '收进旧料'],
  ['休眠胶囊', '长期不动'],
  ['堆肥', '旧料'],
  ['肥料', '重复丢掉的词'],
  ['沉底词', '重复丢掉的词'],
  ['淤积', '沉淀'],
  ['反味', '反复'],
  // —— 渔猎 ——
  ['钓鱼', '抽一对'],
  ['抛竿', '再来一对'],
  ['鱼缸', '收藏'],
  ['放生', '略过'],
  ['渔获', '配对'],
  ['一尾', '一对'],
  // —— 农事 ——
  ['耕作', '产出'],
  ['播种', '采集'],
  ['浇水', '维护'],
  ['收获', '产出'],
  ['丰收', '排行'],
  ['园丁', '管家'],
  ['农夫', '采集者'],
  ['田块', '主题'],
  ['心情气候', '心情'],
  // —— 视图名 ——
  ['知识田野', '大河田野'],
]

/** 整行豁免：命中任一即跳过该行 */
const ALLOW_LINE = [
  /田野牧场['/]/,            // 数据路径/目录名（红线：不许改，改了老文章打不开）
  /\/\/\s*禁词/,             // 本脚本自我说明
]

/** 整文件豁免：只放"必须保留旧词做协议兼容"的文件，每条写原因。当前为空。 */
const ALLOW_FILE = {}

const args = process.argv.slice(2)
const WARN_ONLY = args.includes('--warn')
const AS_JSON = args.includes('--json')
const SCAN_ALL = args.includes('--all')
const onlyArg = args.find((a) => a.startsWith('--only='))
const ONLY = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null

const TERMS = ONLY ? BAN.filter(([w]) => ONLY.includes(w)) : BAN

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue
      walk(full, out)
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

/** 剥掉注释，但保留行数（把注释内容换成等长空白，行号不错位） */
function stripComments(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ')
  // 块注释（含 JSDoc）
  let out = text.replace(/\/\*[\s\S]*?\*\//g, blank)
  // 行注释：不吞 http:// 与 https://（前面是冒号时跳过）
  out = out.split('\n').map((line) => {
    const m = line.match(/(^|[^:])\/\//)
    if (!m || m.index === undefined) return line
    const cut = line.indexOf('//', m[1] ? m.index + 1 : m.index)
    return line.slice(0, cut) + ' '.repeat(line.length - cut)
  }).join('\n')
  return out
}

const files = (SCAN_ALL ? walk(SRC) : walk(SRC).filter((f) => {
  const rel = path.relative(SRC, f).replace(/\\/g, '/')
  if (ALLOW_FILE[rel]) return false
  return SCOPE.some((s) => (s.endsWith('/') ? rel.startsWith(s) : rel === s))
})).sort()
const hits = []
const byTerm = new Map()

for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8')
  const code = stripComments(raw)
  const rawLines = raw.split('\n')
  const codeLines = code.split('\n')
  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i]
    if (!line.trim()) continue
    if (ALLOW_LINE.some((re) => re.test(rawLines[i] ?? ''))) continue
    for (const [word, to] of TERMS) {
      if (!line.includes(word)) continue
      const col = line.indexOf(word)
      hits.push({
        file: path.relative(SRC, file).replace(/\\/g, '/'),
        line: i + 1,
        col: col + 1,
        word,
        to,
        snippet: (rawLines[i] ?? '').trim().slice(0, 120),
      })
      byTerm.set(word, (byTerm.get(word) ?? 0) + 1)
    }
  }
}

const summary = [...byTerm.entries()].sort((a, b) => b[1] - a[1]).map(([word, n]) => ({ word, n }))

if (AS_JSON) {
  console.log(JSON.stringify({ files: files.length, total: hits.length, summary, hits }, null, 2))
  process.exit(hits.length && !WARN_ONLY ? 1 : 0)
}

if (!hits.length) {
  console.log(`✅ 禁词检查通过：src/ 共 ${files.length} 个文件，0 处旧隐喻词`)
  process.exit(0)
}

const byFile = new Map()
for (const h of hits) {
  if (!byFile.has(h.file)) byFile.set(h.file, [])
  byFile.get(h.file).push(h)
}

console.log(`${WARN_ONLY ? '⚠️' : '❌'} 发现 ${hits.length} 处禁词，分布在 ${byFile.size} 个文件：\n`)
for (const [file, list] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`── src/${file}  (${list.length})`)
  for (const h of list.slice(0, 200)) {
    console.log(`   ${String(h.line).padStart(5)}:${String(h.col).padEnd(3)} ${h.word} → ${h.to}   ${h.snippet}`)
  }
  if (list.length > 200) console.log(`   … 其余 ${list.length - 200} 处省略`)
  console.log('')
}

console.log('汇总：' + summary.map((s) => `${s.word} ${s.n}`).join(' · '))
console.log('\n处理方式：按"→"替换；确需保留（如数据路径）写进 ALLOW_LINE 并注明原因。')
process.exit(WARN_ONLY ? 0 : 1)
