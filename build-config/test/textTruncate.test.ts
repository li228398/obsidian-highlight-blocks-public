import { truncateByChars, DEFAULT_EXPAND_CHARS } from "../../src/core/textTruncate"

test("短于 max 不截断，shown 等于原文", () => {
  const r = truncateByChars("hello", 10)
  expect(r.truncated).toBe(false)
  expect(r.shown).toBe("hello")
  expect(r.total).toBe(5)
})

test("超出 max 截断并加省略号", () => {
  const s = "a".repeat(600)
  const r = truncateByChars(s, 500)
  expect(r.truncated).toBe(true)
  expect(r.total).toBe(600)
  expect(r.shown.endsWith("…")).toBe(true)
  expect(Array.from(r.shown).length).toBe(501) // 500 字 + 省略号
})

test("emoji 等代理对不被从中间切断", () => {
  const s = "😀".repeat(600)
  const r = truncateByChars(s, 500)
  expect(r.truncated).toBe(true)
  const body = r.shown.slice(0, -1) // 去掉末尾省略号
  expect(Array.from(body).length).toBe(500)
  expect(body).toBe("😀".repeat(500))
})

test("空串安全返回零值", () => {
  expect(truncateByChars("")).toEqual({ shown: "", truncated: false, total: 0 })
})

test("默认 max 取 DEFAULT_EXPAND_CHARS", () => {
  const s = "x".repeat(DEFAULT_EXPAND_CHARS + 10)
  const r = truncateByChars(s)
  expect(r.truncated).toBe(true)
  expect(r.total).toBe(DEFAULT_EXPAND_CHARS + 10)
})
