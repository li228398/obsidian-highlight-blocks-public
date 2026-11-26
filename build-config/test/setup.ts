import '@testing-library/jest-dom'
import { TextEncoder, TextDecoder } from 'util'

// jsdom 环境可能缺少 TextEncoder/TextDecoder（@msgpack/msgpack 依赖）
if (typeof (global as any).TextEncoder === 'undefined') {
  ;(global as any).TextEncoder = TextEncoder
}
if (typeof (global as any).TextDecoder === 'undefined') {
  ;(global as any).TextDecoder = TextDecoder as any
}

// jsdom 下元素没有真实布局，clientHeight/clientWidth 恒为 0，
// 会导致 react-window 测量到的列表高度为 0 而不渲染任何行。
// 强制返回一个非零值，让虚拟化列表真正渲染出可见行，从而覆盖 BlockListItem 路径。
Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
  configurable: true,
  get() {
    return 600
  }
})
Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
  configurable: true,
  get() {
    return 360
  }
})

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
;(global as any).ResizeObserver = ResizeObserverMock

class IntersectionObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
;(global as any).IntersectionObserver = IntersectionObserverMock

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false
    }
  })) as any
}

if (typeof window !== 'undefined' && !(window as any).scrollTo) {
  ;(window as any).scrollTo = () => {}
}
