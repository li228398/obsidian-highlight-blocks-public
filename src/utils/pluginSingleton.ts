// 全局插件单例：供 React 视图组件（如 HighlightBlockCard）在缺乏 plugin 引用时，
// 直接调用插件能力（例如手动移除已失效的幽灵块）。
// 与 relatedBlocksModal / analyticsStorage 中的 pluginRef 模式一致。
let activePlugin: any = null;

export function setActivePlugin(p: any): void {
  activePlugin = p;
}

export function getActivePlugin(): any {
  return activePlugin;
}
