/**
 * obsidian 模块的测试替身（mock）
 * 只提供组件在渲染期实际用到的 API 最小实现
 */
export class App {}
export class Plugin {}
export class Component {}
export class Modal {
  app: any
  contentEl: any = { empty() {}, createEl() { return {} }, setAttribute() {} }
  titleEl: any = { empty() {} }
  modalEl: any = { style: {} }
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
/**
 * 视图基类。打包产物在【模块求值期】就会执行 `class X extends obsidian.ItemView`，
 * 若 mock 缺此导出会导致 `TypeError: Class extends value undefined`，
 * 使校验 main.js 能否被 require 的测试出现假阳性。
 */
export class ItemView {
  app: any
  leaf: any
  containerEl: any
  contentEl: any
  scope: any = { register() {} }
  constructor(leaf?: any) {
    this.leaf = leaf
    this.app = leaf?.app
    this.containerEl = {
      empty() {}, addClass() {}, removeClass() {}, setAttribute() {}, style: {},
      createEl() { return { empty() {}, createEl() { return {} }, setAttribute() {} } }
    }
    this.contentEl = this.containerEl
  }
  getViewType() { return 'mock-view' }
  getDisplayText() { return 'mock view' }
  getIcon() { return 'mock' }
  async onOpen() {}
  async onClose() {}
  registerEvent() {}
  register() {}
  load() {}
  onunload() {}
}
/** 设置项（链式调用桩，仅保证构造与调用不抛错） */
export class Setting {
  settingEl: any = { addClass() {}, setAttribute() {}, empty() {} }
  controlEl: any = { empty() {}, createEl() { return { empty() {}, createEl() { return {} } } } }
  nameEl: any = { setText() {} }
  descEl: any = { setText() {} }
  constructor(_containerEl?: any) {}
  setName(_n?: any) { return this }
  setDesc(_d?: any) { return this }
  setClass(_c?: any) { return this }
  setTooltip(_t?: any) { return this }
  addText(_cb?: any) { return this }
  addTextArea(_cb?: any) { return this }
  addToggle(_cb?: any) { return this }
  addDropdown(_cb?: any) { return this }
  addButton(_cb?: any) { return this }
  addSlider(_cb?: any) { return this }
  addColorPicker(_cb?: any) { return this }
  addExtraButton(_cb?: any) { return this }
  then(_cb?: any) { return this }
}
/** 插件设置页基类（打包产物在模块求值期即 `class X extends obsidian.PluginSettingTab`） */
export class PluginSettingTab {
  app: any
  plugin: any
  containerEl: any = { empty() {}, createEl() { return { empty() {}, createEl() { return {} } } } }
  constructor(app?: any, plugin?: any) {
    this.app = app
    this.plugin = plugin
  }
  display() {}
  hide() {}
}
export const MarkdownRenderer = {
  async render(_app: any, markdown: string, el: HTMLElement, _sourcePath?: string, _component?: any) {
    // 写入纯文本，便于测试断言；不依赖真实渲染管线
    el.textContent = markdown
  }
}
export function normalizePath(path: string) {
  return path
}
export const Platform = {
  isMobile: false,
  isDesktop: true,
  isWin: true,
  isMacOS: false,
  isLinux: false
}
export const debounce = (_fn: any, _ms?: number) => () => {}
export function requestUrl(_options: any): Promise<any> {
  return Promise.resolve({ status: 200, text: '', json: {}, arrayBuffer: new ArrayBuffer(0) })
}
