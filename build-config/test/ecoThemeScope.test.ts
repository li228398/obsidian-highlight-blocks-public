/**
 * 注入 CSS 的「主题专属底色」护栏（2026-10-16）
 *
 * 背景：冻土区有一套"暗色主题友好"的覆盖样式（深藏青底 rgba(15,23,42,·)），
 * 但**漏了 body.theme-dark 前缀**，于是亮色主题下冻土块 / 统计徽章 / 生态状态条 /
 * 苔原复习卡也变成深底，而文字是 var(--text-normal)（亮色下是深色）→ 深底深字看不见。
 * 用户原话：「冻土区亮色主题下有的颜色太深了，里边的文字看不见」。
 *
 * 这类 bug 的特点：**tsc 不报、jest 不报、只有肉眼能发现**，而且极易复发
 * （下次有人加"暗色友好"覆盖时还会忘）。所以在源码文本层加一道扫描：
 * 凡是用深藏青当底色的规则，选择器必须带 body.theme-dark。
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const SRC = join(__dirname, '..', '..', 'src', 'components', 'MemoryEcoView', 'injectEcoStyles.ts')

/** 把模板字符串按规则切开（粗切即可：选择器 { 声明 }） */
function rulesOf(css: string): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css)) !== null) out.push({ selector: m[1].trim(), body: m[2] })
  return out
}

describe('注入 CSS：深色专属底色必须带 body.theme-dark（2026-10-16 修「亮色深底深字」）', () => {
  const css = readFileSync(SRC, 'utf8')

  it('源码里确实存在 theme-dark 作用域（不是空约束）', () => {
    expect(/body\.theme-dark/.test(css)).toBe(true)
    expect((css.match(/body\.theme-dark/g) || []).length).toBeGreaterThanOrEqual(5)
  })

  it('用深藏青 rgba(15,23,42,·) 当背景的规则，选择器都必须含 theme-dark（背板除外）', () => {
    const bad: string[] = []
    for (const r of rulesOf(css)) {
      if (!/rgba\(\s*15\s*,\s*23\s*,\s*42/.test(r.body)) continue
      // 只查 background 声明：同一条规则里 border/box-shadow 用深色没问题
      const bgDecl = (r.body.match(/background[^;]*/g) || []).join(' ')
      if (!/rgba\(\s*15\s*,\s*23\s*,\s*42/.test(bgDecl)) continue
      if (/theme-dark/.test(r.selector)) continue
      // 模态背板（backdrop）本来就是两主题都暗的遮罩，属例外
      if (/backdrop/.test(r.selector)) continue
      bad.push(`${r.selector.split('\n').pop()?.trim() || r.selector} → ${bgDecl.trim()}`)
    }
    expect(bad).toEqual([])
  })

  it('亮色主题下冻土块/徽章/状态条/复习卡必须有可读底色（不能只留给暗色）', () => {
    // 这四类是用户实际看得见的容器。底色可能来自两处：styles.css（静态）或 injectEcoStyles（运行时注入），
    // 所以两个文件合并起来查：只要有一条"**不带** theme-dark 且声明了 background"的规则命中该类即可。
    const staticCss = readFileSync(
      join(__dirname, '..', '..', 'src', 'styles.css'),
      'utf8',
    )
    const rules = [...rulesOf(css), ...rulesOf(staticCss)]
    const mustHaveLight = [
      '.hb-permafrost-block',
      '.hb-permafrost-stat',
      '.hb-eco-status-strip',
      '.hb-memory-review-card',
    ]
    // 本仓库 jest 的 expect 不接受第二个参数（消息），所以把"没底色的类"收集起来一次性断言
    const missing = mustHaveLight.filter((cls) => {
      const hit = rules.filter((r) => r.selector.includes(cls))
      return !hit.some((r) => !/theme-dark/.test(r.selector) && /background[^;]*:/.test(r.body))
    })
    expect(missing).toEqual([])
  })

  it('深藏青只允许出现在 theme-dark 作用域或遮罩/背板上（backdrop 允许两主题都暗）', () => {
    const allowed = ['backdrop']
    const bad: string[] = []
    for (const r of rulesOf(css)) {
      if (!/rgba\(\s*15\s*,\s*23\s*,\s*42/.test(r.body)) continue
      if (/theme-dark/.test(r.selector)) continue
      if (allowed.some((a) => r.selector.includes(a))) continue
      bad.push(r.selector)
    }
    expect(bad).toEqual([])
  })
})
