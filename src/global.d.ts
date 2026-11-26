// 全局类型引用：补齐 @types/node、@types/react、@types/react-dom 的全局命名空间声明。
// 解决模块文件中使用 React / JSX / NodeJS / require / process 全局命名空间时
// 报 TS2503「Cannot find namespace」/ TS2580「Cannot find name」的问题（纯类型位置，不崩运行时）。
/// <reference types="node" />
/// <reference types="react" />
/// <reference types="react-dom" />
