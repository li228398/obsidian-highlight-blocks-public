/** 写作台拖拽状态：卡片 dragstart 时写入 blockId，main.tsx 全局 drop 监听读取后清空。
 * 用模块级单例而非 dataTransfer，避免跨 CodeMirror drop 时 payload 被吞。 */
export const dragState: { blockId: string | null } = { blockId: null }
