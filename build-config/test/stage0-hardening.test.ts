/**
 * 阶段 0 止血护栏（2026-11-16）
 *
 * 锁死三件事，防以后再长回来：
 *  1) 空 `catch {}` 一律不允许 —— 要么调 `swallow(tag, e)` 留痕，要么写明为什么静默；
 *  2) 改正文的 `vault.process(...)` 必须在 `withFileWriteLock(file.path, ...)` 里，
 *     否则读-改-写会和别的写入口互相覆盖（丢用户改动）；
 *  3) 不允许用模板串塞 `innerHTML`（XSS 面），用户可控字段一律文本节点。
 */
import { describe, it, expect } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import { swallow, __resetSwallowThrottle } from '../../src/utils/swallow'

const SRC = path.join(__dirname, '..', '..', 'src')

function walk(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'tmp') continue
      walk(path.join(dir, e.name), acc)
    } else if (/\.(ts|tsx)$/.test(e.name)) {
      acc.push(path.join(dir, e.name))
    }
  }
  return acc
}

const FILES = walk(SRC).map((f) => ({ abs: f, rel: path.relative(SRC, f).replace(/\\/g, '/') }))
const read = (abs: string) => fs.readFileSync(abs, 'utf8')

describe('swallow：吞掉但留痕', () => {
  it('任何形态的异常都不会抛出去（Error / 字符串 / undefined / 循环对象）', () => {
    __resetSwallowThrottle()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => swallow('test:error', new Error('boom'))).not.toThrow()
    expect(() => swallow('test:string', 'plain')).not.toThrow()
    expect(() => swallow('test:undefined', undefined)).not.toThrow()
    expect(() => swallow('test:circular', circular)).not.toThrow()
  })
})

describe('阶段 0：全仓不许有空 catch', () => {
  it('`catch {}` / `catch (e) {}` 数量为 0', () => {
    const offenders: string[] = []
    for (const f of FILES) {
      const src = read(f.abs)
      // 文档注释里举例写的 `catch {}` 不该被当违规 → 先算出注释区间，命中的跳过
      const commentRanges: Array<[number, number]> = []
      for (const re2 of [/\/\*[\s\S]*?\*\//g, /\/\/[^\n]*/g]) {
        let c: RegExpExecArray | null
        while ((c = re2.exec(src)) !== null) commentRanges.push([c.index, c.index + c[0].length])
      }
      const inComment = (i: number) => commentRanges.some(([a, b]) => i >= a && i < b)
      const re = /catch\s*(?:\([^)]*\))?\s*\{([^{}]*)\}/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src)) !== null) {
        if (inComment(m.index)) continue
        const body = m[1]
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/[^\n]*/g, '')
          .trim()
        if (body === '') {
          offenders.push(`${f.rel}:${src.slice(0, m.index).split('\n').length}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('swallow 自身与诊断服务不自我递归（不 import swallow）', () => {
    const self = read(path.join(SRC, 'utils', 'swallow.ts'))
    // 只有类型/方法说明里可以出现 swallow 字样，但不能 import 自己
    expect(/from\s+['"]\.\/swallow['"]/.test(self)).toBe(false)
    const diag = read(path.join(SRC, 'services', 'diagnosticService.ts'))
    expect(diag.includes('utils/swallow')).toBe(false)
  })
})

describe('阶段 0：写正文必须走写锁', () => {
  // 与 docs 同口径：改用户正文的 5 处 process 调用
  const guarded = [
    'services/referenceService.ts',
    'services/ThemeController.ts',
    'views/WritingDeskView/WritingDeskView.tsx',
    'main.tsx',
    'components/DataMaintenanceModal.tsx',
  ]

  it.each(guarded)('%s 里每个 vault.process 都在 withFileWriteLock 内', (rel) => {
    const src = read(path.join(SRC, rel))
    const re = /vault\.process\s*\(/g
    const bare: number[] = []
    let m: RegExpExecArray | null
    while ((m = re.exec(src)) !== null) {
      const before = src.slice(Math.max(0, m.index - 300), m.index)
      if (!before.includes('withFileWriteLock')) {
        bare.push(src.slice(0, m.index).split('\n').length)
      }
    }
    expect(bare).toEqual([])
  })
})

describe('阶段 0：innerHTML 不许拼变量', () => {
  it('全仓没有「反引号模板 + ${}」形式的 innerHTML 赋值', () => {
    const offenders: string[] = []
    for (const f of FILES) {
      const src = read(f.abs)
      const re = /\.innerHTML\s*=\s*`[^`]*\$\{/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src)) !== null) {
        offenders.push(`${f.rel}:${src.slice(0, m.index).split('\n').length}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
