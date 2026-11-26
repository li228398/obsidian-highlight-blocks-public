/**
 * 浏览器版 obsidian 替身（供 esbuild 打包 harness 使用）
 * 行为与 test/__mocks__/obsidian.ts 对齐，但用 DOM 友好的实现
 */
export class App {}
export class Plugin {}
export class Component {}
export class Modal {
  app: any
  contentEl: any = { empty() {}, createEl() { return document.createElement('div') }, setAttribute() {} }
  titleEl: any = { empty() {} }
  scope: any = { register() {} }
  constructor(app?: any) {
    this.app = app
  }
  open() {}
  close() {}
  onOpen() {}
  onClose() {}
}
export class Notice {
  constructor(_message?: string | DocumentFragment, _timeout?: number) {}
  hide() {}
}
export class Menu {
  items: any[] = []
  addItem(cb: (item: any) => void) {
    const item = { setTitle() { return item }, setIcon() { return item }, onClick() { return item }, setChecked() { return item } }
    cb(item)
    this.items.push(item)
    return this
  }
  addSeparator() { return this }
  showAtMouseEvent() {}
}
export class Editor {}
export class TFile {
  path = ''
  name = ''
  basename = ''
  extension = ''
  stat = { mtime: 0, ctime: 0, size: 0 }
}
export class TFolder {}
export class MarkdownView {}
export const MarkdownRenderer = {
  async render(_app: any, markdown: string, el: HTMLElement, _sourcePath?: string, _component?: any) {
    // 不依赖真实渲染管线，直接把纯文本放进去，便于可视化核对
    el.textContent = markdown
  }
}
export function normalizePath(path: string) {
  return path
}
export const Platform = { isMobile: false, isDesktop: true, isWin: true, isMacOS: false, isLinux: false }
export const debounce = (_fn: any, _ms?: number) => () => {}
export function requestUrl(_options: any): Promise<any> {
  return Promise.resolve({ status: 200, text: '', json: {}, arrayBuffer: new ArrayBuffer(0) })
}
