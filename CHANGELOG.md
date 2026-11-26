# 更新日志

## [未发布] 2026-08-31 · 📥 收件箱 + 主题系统一批修复

### 新功能：📥 收件箱

- **收件箱模态页**（命令「📥 收件箱（处理未分配的高亮块）」）
  集中处理「已创建但还没想好怎么分配」的高亮块（Markdown 里就是 `> [!highlight]`、没有主题后缀的那些）。
  - **三个范围**：待分配（无主题 / 历史「未分类」）/ 收件箱 / 全部，各自带数量徽标
  - **逐张处理**：一键分配到已有主题（数字键 1-9）、**新建主题并分配**、追加标签（带候选标签）、跳转到原文、打开编辑、稍后处理
  - **积压统计**：待处理数量、涉及文件数、今日 / 近 7 日新增、平均字数、高频标签 Top5、主要来源 Top5
  - 分配主题后卡片自动出列，`idx` 保持不变即自然指向下一张；支持键盘（← → 翻页 / E 展开 / O 编辑 / J 跳转 / S 稍后）与移动端触控
  - 核心逻辑抽为纯函数 `src/core/inboxService.ts`（零 Obsidian / 零 React 依赖）
- **一键归入收件箱**（命令「把未分配的高亮块归入收件箱」）
  把无主题块统一打上真实的「收件箱」主题（主题不存在时自动创建，默认色 `#6366f1`）。「收件箱」是**普通主题**，可分配、改色、删除，和别的主题没有区别。批量写入为静默模式，不再逐块弹通知。

### 修复：主题系统

- **主视图 🎨 主题管理面板崩溃 / 新建主题卡住**
  主视图入口漏传 `onUpdateGlobalSkin`、`onUpdateThemeSkin`、`cardStyle` 三个必填 prop，点「卡片风格」选择器即抛 `TypeError` 被 ErrorBoundary 吞掉，表现为面板变「加载出错」或停在创建向导里。现已补齐，并把全局默认皮肤下沉为 `ThemeController.updateGlobalSkin`（main 与视图共用同一实现）。
- **幽灵主题：创建失败仍被写进列表**
  创建主题失败（如重名）时，旧逻辑照样往本地列表塞一条，造成「`settings.themes` 里并不存在」的幽灵主题，点进去详情查不到 → 无法选中。现改为**仅成功才入列**，失败用 `Notice` 明确报错（原先用 `alert`，在 Obsidian 里容易被忽略）；同时给详情页加上「主题必须真实存在」的守卫。
- **本地主题列表不同步**：`localThemes` 只是挂载时的快照，别处新增 / 删除的主题永远不显示。现随外部真相 `plugin.settings.themes` 同步。
- **文档里出现空的 `> [!highlight-]`**
  `retitleCalloutTheme` 直接拼接主题名，主题名为空时会写出畸形后缀。现改为：空主题名写回无后缀的 `> [!highlight]`，并对主题名做统一清洗（移除会破坏 callout 语法的 `[` `]` 与换行）。
- **删除主题不同步回写文档**
  删除主题原先只改内存再重扫，Markdown 里的 callout 仍是旧主题名，重扫后又被读回来，表现为「视图显示未分类、文档还是旧主题」来回抖动。现统一委托 `ThemeController.deleteTheme`（弹迁移对话框 → 回写 md → 更新内存块 → 保存设置）。
- **主题列表可能被清空**：`loadSettings` 用 `savedSettings.themes || defaults`，而**空数组 `[]` 是 truthy**，一旦 settings 里被写成 `[]`，5 个默认主题会全部消失。现改为 `Array.isArray(...)` 判定。

### 修复：ProgressBar 崩溃（影响面较大）

`components/gamification/ProgressBar.tsx` 的解构漏掉了 `title` 与 `children`，却在 JSX 里直接使用——**任何一个使用点渲染时都会抛 `ReferenceError` 并整块崩掉**（记忆森林、知识田野「批量翻阅」、收件箱均受影响）。已补上解构，并新增 `progressBar.test.tsx` 回归护栏。

---

## [未发布] 2026-08-30 · 架构重构（阶段 0 / 1 / 2 / 3）

这一轮重构按「先止血 → 再拆重 → 后补断点 / 减重」推进，每阶段一次提交，均通过构建与全量测试回归。

### 阶段 3 · 输出闭环 + 移动端

- **一键成文（3.1）**
  浏览视图多选后新增「📝 一键成文」：把选中块生成一篇新笔记，**按主题 / 时间分组**，自动插入**嵌入引用** `![[文件#^hl-id]]` 与来源溯源行（原文链接 / 主题 / 创建时间 / 标签），支持**三种模板**（简洁 / 摘录 / 研究），生成前可预览。
  产物写入工坊目录（默认「田野牧场/文章库」），该目录被块索引与引用扫描排除，因此成文不会被误当作高亮块。
- **移动端补齐（3.2）**
  `SidebarView`、`WritingDeskView`、`FieldManorView` 三个视图统一由 wrapper 注入 `isMobile` 并做条件分支（原先三者分别用 `Platform.isMobile`、本地 `matchMedia`、以及完全没有判断，口径不一）：
  - 侧边栏：移动端标签区默认折叠
  - 写作台：移动端统计卡片与写作统计默认收起
  - 知识田野：移动端田野区与牧场区改用可折叠布局（窄屏平铺易破版）

### 阶段 2 · 组织补断点

- **批量组织（2.1）**
  浏览视图新增「多选」模式：块卡片带复选框与选中描边，底部吸附批量操作条，可批量**换主题 / 加标签 / 改评分（1–3★）/ 收藏·取消收藏 / 删除 / 导出选中项**，并支持全选与清空。
  写回复用既有权威路径：静态字段走 `updateBlockInFile`、改主题走 `retitleCalloutTheme`（锚点不变）、评分与收藏写 `dynamic-data.json`、删除走 `deleteBlock`。
- **标签治理（2.2）**
  新增「标签治理（重命名 / 合并 / 删除 / 别名）」命令与面板：列出全库标签及使用数，支持**重命名（全库替换，支持 `#父/子` 层级，重命名 `a` 会把 `a/b` 变为 `c/b`）**、**合并到已有标签**、**删除（只删精确标签，不误伤子级）**、**设置别名 / 同义词**（存 `settings.tagAliases`）。
  重命名会同步迁移标签配色与别名指向。
- **保存的搜索（智能文件夹）（2.3）**
  灯塔搜索栏新增「💾 保存当前搜索」，把「关键词 + 筛选条件 + 范围」存为命名条目（存 `settings.savedSearches`），支持**一键复用 / 置顶 / 重命名 / 删除**，置顶项排前，**重开插件后依然可用**。

新增设置项：`tagAliases`、`savedSearches`。

### 阶段 1 · 砍双入口

消除「同一套 UI 两套入口」的结构性问题：

- **主视图退化为模块导航壳**：原本 7 个模块（浏览 / Flomo 回顾 / 引用管理 / 统计报告 / 小镇居民 / 记忆森林 / 知识田野）内嵌在主视图里渲染，现改为 7 张模块卡片，点击打开对应独立视图；**删除约 300 行内嵌渲染**。
  收益：双入口消除，独立视图内的筛选状态不再被主视图覆盖（状态唯一）。
- **维护类命令收口**：自检 / 诊断 / 脏数据 / 幽灵块 / 缺陷块 / 缓存校对 / 清理元数据 / 定位诊断共 8 个维护操作的入口聚合进「数据维护」面板，**命令本身保留**，命令面板仍可直接运行。
- 引用定位改为激活独立引用视图并复用其定位机制。

### 阶段 0 · 止血

- 修复 2 处 XSS：`innerHTML` 拼接文件名 / 数字改为文本节点创建。
- 空 `catch {}` 补痕：改为 `console.warn` + 上报诊断服务，不再静默吞错。
- `vault.modify` 高频写路径推广文件写锁 `withFileWriteLock`，消除读—改—写竞态导致的覆盖丢失。

---

## v1.1.0 (2026-07-23)

### 修复
- 修复含特殊字符（`& / ( ) #` 等）的主题样式永久失效：统一磁盘 callout 类型、CSS 选择器、卡片 `data-theme` 三处使用同一主题名转换（原始名仅移除破坏 CSS 引号的字符），无需迁移、不破坏主题关联
- 修复设置页主题「删除 / 重命名」只改设置不重写源文件导致的孤儿块与样式断裂：改为统一重写所有源文件 callout 类型与内联 `theme::` 字段并迁移块
- 修复同一次运行内块 ID 可能重复：`generateBlockId` 增加进程内去重

### 优化
- 升级设置页检测系统：新增「主题配置完整性 / 动态数据孤儿 / CSS 注入覆盖（端到端验证主题着色）」三项检查；新增轻量快速自检与汇总；设置页新增即时彩色健康状态徽标（✅ / 🟡 / 🔴 + 错误 / 警告计数）

## v1.0.64 (2026-07-13)

### 修复
- 记忆森林视图重复渲染问题：恢复 `MemoryEcoViewWrapper` 的 `render` 方法，确保每次调用都重新渲染组件，解决数据变化时组件不会自动更新的问题
- 记忆森林视图样式注入时机问题：将 `injectEcoStyles()` 从模块级别调用移到组件的 `useEffect` 中，确保在组件挂载后再注入样式

### 功能说明
- **护林员日志**：显示今日待复习队列，包括今日浇水、逾期落叶、即将逾期和可采摘果实
- **森林瞭望台**：纯文字统计仪表板，显示森林规模、健康占比、警告占比、本周复习等关键指标

## v1.0.63 (2026-07-13)

### 修复
- 记忆森林视图样式注入时机问题：将 `injectEcoStyles()` 从模块级别调用移到组件的 `useEffect` 中，确保在组件挂载后再注入样式，解决护林员日志和森林瞭望台内容不显示的问题

### 功能说明
- **护林员日志**：显示今日待复习队列，包括今日浇水、逾期落叶、即将逾期和可采摘果实
- **森林瞭望台**：纯文字统计仪表板，显示森林规模、健康占比、警告占比、本周复习等关键指标

## v1.0.62 (2026-07-13)

### 修复
- 记忆森林视图重复渲染问题：修复 `MemoryEcoViewWrapper` 的 `render` 方法，确保只在第一次创建时调用 `this.root.render()`，避免每次 `refresh` 调用都重新渲染导致内容重复
- 记忆森林视图样式覆盖问题：为 `.hb-memory-eco-item` 添加了更明确的样式定义，使用 `!important` 标记确保不会被 `styles.css` 中的样式覆盖，包括 `flex: none !important`、`min-width: 100px !important`、`min-height: 60px !important`、`align-items: flex-start !important`

## v1.0.61 (2026-07-13)

### 修复
- 记忆森林视图样式注入问题：修复 `injectEcoStyles` 函数的幂等逻辑，确保新样式能够覆盖旧样式（之前的逻辑会跳过更新）
- 记忆森林视图功能卡片高度问题：确保所有卡片正确显示，包括森林瞭望台、生态数据、森林概览等模块

## v1.0.60 (2026-07-13)

### 修复
- 记忆森林视图样式问题：在 `injectEcoStyles.ts` 中添加了 `hb-memory-eco-row` 的明确样式定义（`display: flex !important; align-items: center; gap: 6px !important; flex-wrap: wrap !important;`），确保生态数据卡片正确显示

## v1.0.59 (2026-07-13)

### 修复
- 记忆森林视图数据不同步：将所有渲染依赖从 `forestData`（状态）改为 `computedForestData`（计算值），包括森林瞭望台、生态数据卡片、森林概览、全局统计和野生灌木丛统计

## v1.0.58 (2026-07-13)

### 修复
- 记忆森林视图数据不同步：使用 git 恢复到问题提交（v1.0.30 TDZ修复）之前的版本，修复了 `dayKey` 变量在定义前被使用的问题，同时保留了小镇居民视图等其他模块的重要改动

## v1.0.57 (2026-07-13)

### 修复
- 记忆森林视图数据不同步：修复 `forestData` 和 `litterData` 使用状态而非计算值导致的数据不同步问题，将渲染部分全部改为使用 `computedForestData`；修复数据更新逻辑，仅在 `blocks.length > 0` 时才用计算值覆盖存储数据，防止空数据覆盖已有数据
- 野生灌木丛统计数据错误：修复 `bushStats` 使用 `forestData`（状态）而非 `computedForestData`（计算值）的问题

## v1.0.56 (2026-07-13)

### 修复
- 记忆森林视图样式缺失：补充自定义复习面板（`.hb-custom-study-*`）、每日上限面板（`.hb-daily-limit-*`）、加载动画（`.hb-memory-loading-*`）、弹窗关闭按钮等缺失样式，这些样式原本定义在死文件 `src/components/MemoryEcoView/styles.css` 中，构建时未打包

## v1.0.55 (2026-07-13)

### 修复
- Flomo视图卡片标题显示不全：修复 `.hb-card-title` 使用 `white-space: nowrap` 导致长标题被截断的问题，改为 `display: -webkit-box; -webkit-line-clamp: 2`，支持最多两行显示并添加省略号

## v1.0.54 (2026-07-13)

### 修复
- 记忆森林视图卡片被压缩：修复 `.hb-memory-primary-card` 缺少 `display: flex; flex-direction: column` 的问题，添加 `min-height: 60px` 防止卡片被压缩成细条
- 记忆森林容器样式冲突：修复 `.hb-memory-eco-container` 样式与 `styles.css` 冲突问题，统一添加 `!important` 确保布局属性生效

## v1.0.53 (2026-07-13)

### 修复
- 记忆森林视图样式崩溃：修复 `injectEcoStyles.ts` 中 `.hb-memory-eco-container` 的 `overflow: visible !important` 导致容器高度计算异常的问题，改为 `overflow-y: auto !important; overflow-x: hidden !important`，恢复滚动功能和正常高度
- 社区详情模态框无法查看居民：将 `overflow: hidden` 改为 `overflowY: auto` + `maxHeight: 90vh`，支持整体滚动
- 社区居民列表增强：新增字数偏少、有标签、无标签筛选条件

## v1.0.52 (2026-07-13)

### 修复
- 记忆森林视图样式缺失：恢复 `injectEcoStyles.ts` 到第八轮修复版本（15678b6），重新添加主题树卡片、生态数据行、野生灌木丛、列表项、逾期列表等关键样式，所有样式添加 `!important` 防御覆盖
- 社区详情模态框无法查看居民：将 `overflow: hidden` 改为 `overflowY: auto` + `maxHeight: 90vh`，支持整体滚动
- 社区居民列表增强：新增字数偏少、有标签、无标签筛选条件

## v1.0.51 (2026-07-13)

### 修复
- 记忆森林视图样式缺失：恢复 `injectEcoStyles.ts` 到第六轮修复版本（28b2548），重新添加主题树卡片、生态数据行、野生灌木丛、列表项等关键样式
- 社区详情模态框无法查看居民：将 `overflow: hidden` 改为 `overflowY: auto` + `maxHeight: 90vh`，支持整体滚动
- 社区居民列表增强：新增字数偏少、有标签、无标签筛选条件

## v1.0.50 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 C（抽内联展示组件）· 子批 C4余（学院详情 + 优秀居民榜弹窗）

- **目标**：收尾阶段 C 最后两块内联弹窗——「小镇学院·居民兴趣全景观」（原 ~348 行）与「优秀居民完整榜单」（原 ~80 行），抽为独立组件；纯物理归位，行为/视觉 100% 不变；外层硬编码画框换洛可令牌。
- **新增 `modals/AcademyDetailModal.tsx`**：抽学院详情弹窗全量逻辑（标签知识图谱 SVG / 兴趣技能树 / 兴趣社交圈 / 本周动态 / 学院荣誉墙 / 辅导员推荐）。
  - 无专属 state，全部经 props 注入（`blocks`/`colors`/`cache`/`onClose`）；`getDominantDomain`/`PAPER_NOISE` 改 import；`cache.unratedCount` 经 prop 传入。
  - **洛可画框**：原两层硬编码描边 `#8b7355`/`#d4c4b0` 与标题底线 `#b22222` 替换为洛可双线令牌（`--hb-rococo-border` / `--hb-rococo-border-fine`），与社区详情弹窗统一视觉语言。
- **新增 `modals/ExcellentRankingModal.tsx`**：抽「优秀居民完整榜单」弹窗；props `blocks`/`colors`/`referenceCounts`/`getMetrics`/`excellentPage`/`setExcellentPage`/`onClose`/`onVisitResident`。
  - **state 内聚**：`excellentSortBy`（综合/心情/评分/引用）仅本弹窗使用，从 index.tsx 下沉为组件内 `useState`；关闭/访问居民时 `excellentPage` 仍由 index.tsx 经回调重置。
  - `ResidentCard` 经 `../components/ResidentCard` import（`variant="excellent"`+`rank` 全局排名保留）。
- **index.tsx**：两处内联块（学院 ~348 行、优秀榜 ~80 行）替换为组件调用；清理抽走后不再使用的 `excellentSortBy`/`setExcellentSortBy` state（已内聚到 ExcellentRankingModal）。
- **验证（门禁）**：esbuild production ✅（101ms）；`npx tsc --noEmit` 对 `AcademyDetailModal/ExcellentRankingModal/index.tsx` **0 新增真实错误**（修复了 ExcellentRankingModal 跨级引用路径错：`ResidentCard` 在 `../components/`，从 `modals/` 需 `../components/ResidentCard`）。剩余 tsc 报错全为 pre-existing 未用导入（`6133`），非本次引入。
- **待办**：阶段 C 全部完成 → 暂停 Obsidian 真实点测确认 0 回归 → 进入阶段 D（index.tsx 收口 <600 行组合根）。

## v1.0.49 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 C（抽内联展示组件）· 子批 C3（社区详情弹窗）

- **目标**：按 `开发文档/HealthReportView拆分方案.md` 推进阶段 C，把最大的一块内联弹窗「社区详情」（原 ~545 行）抽为独立组件；纯物理归位，行为/视觉 100% 不变。
- **新增 `components/CommunityDetailModal.tsx`**：抽社区详情弹窗全量逻辑。
  - **state 内聚**：`rosterCopied`/`residentGroupBy` 仅本弹窗使用，从 index.tsx 下沉为组件内 `useState`（减少 props 面积）。
  - **state 经 props 传入**：`communityFilter/Search/TagFilter/Page` 四组筛选 state 仍由 index.tsx 持有并经 props 下传——因为 `useResidentActions.handleOpenCommunity` 打开弹窗时需重置它们（不能内聚）。
  - **闭包引用改 prop/import**：`getMetrics`→prop；`plugin.editBlock`→`onEditBlock` 回调；`handleViewResidentProfile`/`handleViewResidentDetail`→`onViewResident`/`onViewResidentActivity` 回调；`PER_PAGE` 组件内常量；`hasCompletenessDefect`/`countCharacters`/`TIME`/`getResidentMessage`/`getDominantDomain`/`Rococo*`/`ConceptTip`/`townMetaphors`/`ActivityStream`/`ResidentCard` 均改为 import。
- **index.tsx**：内联 ~545 行块替换为 `CommunityDetailModal` 调用（props 透传筛选 state 与回调）；清理抽走后不再使用的 `rosterCopied`/`residentGroupBy` 两个 state 及 `ResidentVariant`/`PER_PAGE` 两个未用导入。
- **验证（门禁）**：esbuild production ✅（100ms）；`CommunityDetailModal.tsx` eslint 0；`npx tsc --noEmit` 对 `CommunityDetailModal/index.tsx` **0 新增真实错误**（修复了新文件两处：ActivityStream 同目录路径 `./ActivityStream`、ActivityStream `onViewResident` 回调参数显式标注 `HighlightBlock` 类型消除隐式 any）。剩余 tsc 报错全为 pre-existing 未用导入（`6133`），非本次引入。

## v1.0.48 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 C（抽内联展示组件）· 子批 C2 + C4（居民列表）

> 说明：子批 C2（镇长日志/事件详情弹窗）在上一轮已改完并通过门禁，但因提交命令中断未单独落库；本轮补交，并与子批 C4（居民列表 + 洛可可装饰）一并发出。两子批均为纯物理归位 + 洛可令牌化，**行为/视觉 100% 不变**。

- **子批 C2（交互类弹窗）**：
  - 新增 `modals/MayorLogModal.tsx`：抽「镇长日志」弹窗；props `events`/`colors`/`blocks`/`communities`/`onViewResident`/`onOpenCommunity`/`onAddLog(title)`/`onClose`，添加日志逻辑经 `onAddLog` 回调等价保留（事件跳转 `handleViewResidentDetail`/`handleOpenCommunity` 经回调下传，不再闭包）。
  - 新增 `modals/EventDetailModal.tsx`：抽「大事记详情」弹窗；props `event`/`colors`/`onClose`。
  - `index.tsx`：两处内联块替换为组件调用；清理不再使用的 `ModalBackdrop`、`LogEvent` 导入。
- **子批 C4（居民列表 + 洛可可装饰）**：
  - 新增 `components/ResidentCard.tsx`：把原 index.tsx 内联 `ResidentCard`（8 处引用）抽为独立组件，签名不变；原 `dc('#d97706')`/`dc('#16a34a')` 硬编码色替换为洛可令牌（自动适配暗色）。
  - 新增 `modals/ResidentListModal.tsx`：抽「需要帮助的居民」列表弹窗；props `residents`/`filter`/`setFilter`/`search`/`setSearch`/`referenceCounts`/`colors`/`onVisit(block)`/`onEdit(id)`/`onClose`。**遗留硬编码外框**（`#8b7355`/`#d4c4b0`/`#b22222`）换成洛可双线金边 + 缎带渐变标题条 + 金边筛选/搜索控件，与社区详情弹窗统一视觉语言。
  - `index.tsx`：移除内联 `ResidentCard` 定义（改导入）；内联弹窗替换为 `ResidentListModal` 调用（关闭/访问时重置 `filter`/`search` 逻辑等价保留）；清理抽走后不再使用的 `classifyResidentSubType`/`RESIDENT_SUBTYPES`/`DistressedResident`/`ResidentSubType`/`ResidentSubStyle` 导入。
- **验证（门禁）**：esbuild production ✅（110ms）；新组件 eslint 0；`npx tsc --noEmit` 对 `ResidentCard/ResidentListModal/index.tsx` **0 新增真实错误**（修复了新文件跨级引用路径错：`countCharacters`/`TIME` 在根级 `src/utils`/`src/constants`、`HighlightBlock` 在根级 `src/types`，从子目录需 `../../../`；`ResidentCard` 内 `HighlightBlock` 未使用已删）。剩余 tsc 报错均为 pre-existing 未用导入（阶段 B 遗留，`6133`），非本次引入。

## v1.0.47 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 C（抽内联展示组件）· 子批 C1

- **目标**：按 `开发文档/HealthReportView拆分方案.md` 推进 ③ 阶段 C，把 `index.tsx` render 区的内联弹窗/展示段落逐个抽为独立展示组件；纯物理归位，行为/视觉 100% 不变。**每子批 1–2 个组件、各自门禁 + 提交**。
- **子批 C1（信息类弹窗）**：
  - 新增 `modals/GrowthDiaryModal.tsx`：抽「小镇成长日记」弹窗；props `cache`/`colors`/`onClose`，内部调 `generateGrowthDiary(cache)`（逐字搬运，`colors` 由模块级闭包改为 prop 传入）。
  - 新增 `modals/ThankYouModal.tsx`：抽「居民感谢信」弹窗；props `messages`/`colors`/`onMarkRead(id)`/`onClose`，标记已读由原内联 `setThankYouMessages(prev => …)` 等价改为 `onMarkRead` 回调。
  - `index.tsx`：两处内联块（成长日记 ~50 行、感谢信 ~45 行）替换为组件调用，清理不再使用的 `generateGrowthDiary` 导入。
- **验证（门禁）**：esbuild production ✅（96ms）；两新组件 eslint 0；`npx tsc --noEmit` —— 新组件 + index.tsx **0 新增错误**（严格核对，无 MEMORY 记录的「esbuild 漏检类型错误」情形）。
- **待办**：继续 C2（镇长日志 + 事件详情弹窗）… → 阶段 C 全部完成后暂停 Obsidian 点测。

## v1.0.46 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 B（抽 hooks：数据类 + 交互类）

- **目标**：按 `开发文档/HealthReportView拆分方案.md` 推进 ③ 阶段 B，把 `index.tsx` 中 518–1205 行的 hook 区（数据类 + 交互类 `useEffect`/`useCallback`/`useMemo`）下沉为两个新 hook 文件，组件仅保留 `useState` 群与 render 区；保持所有标识符同名 → render 区零改动、行为 100% 不变。
- **新增 `hooks/useHealthReportData.ts`（~641 行）**：抽数据类逻辑 —— 设置异步加载/`hcMigrate`、`saveSettings`、每日种子(`todaySeed`/`seedRandom`)、居民广场/心愿单生成、`loadCache`/`saveCache`、`backupBlocks`/`undoLastOperation`、`showConfirm`、`loadSnapshots`/`saveSnapshots`、`getRefCount`、`metricsCache`/`getMetrics`、`recomputeToken`、`generateCacheWithRef`/`generateCache`、快照持久化 effect、引用计数增量加载 effect、邮局信件/感谢信 effect、季节 effect、小镇动态轮播 effect、`weatherForecast`/`mayorEvents`。导出 `ConfirmDialogConfig`/`ResidentWish`/`TownMailItem`/`HealthReportDataSetters`/`UseHealthReportDataParams`。
- **新增 `hooks/useResidentActions.ts`（~194 行）**：抽交互类处理器 —— `handleRecheck`/`handleVisitResident`/`handleOpenCommunity`/`handleViewResidentProfile`/`handleViewResidentDetail`/`handleSaveTags`/`handleUpdateRating`/`handleModalRate`/`handleIgnoreSimilarity`/`handleMergeSimilarity`，常量 `PER_PAGE`（补导出供社区列表分页 render 使用）。导出 `ResidentActionsSetters`/`ResidentActionsData`/`UseResidentActionsParams`。
- **index.tsx**：删除 518–1205 hook 区（净 -655 行，4548→3893），改为 import 两 hook + 调用段并用解构同名变量回写；`useState` 群（424–516）与 render 区（1206+）逐字保留。
- **本批修复（esbuild 不做类型检查，抽离时漏网的 9 处 tsc 错误，已全部就地修复，否则运行时崩溃）**：
  - `useHealthReportData.ts`：`HonorItem` 未从 `../types` 导入（荣誉墙类型）；`getSeasonData` 未从 `../generators` 导入（季节 effect 调用）；`setReferenceCounts`/`setReferenceFiles` 在 `HealthReportDataSetters` 中仅声明为值型，导致引用计数增量加载里的函数式更新器 `prev => ...` 报隐式 any + 类型不匹配 → 改为同时接受函数式更新器。
  - `useResidentActions.ts`：`HighlightBlock`/`UserRating` 误从 `../types`（局部）导入，实际在根 `../../../types` → 改从根导入；`setEditingTags` 未纳入 `ResidentActionsSetters` 且未在 hook 解构（`handleSaveTags` 第 105 行调用）→ 补入接口 + 解构，并在 index.tsx 的 `useResidentActions` setters 中下传 `setEditingTags`。
- **验证（四道门禁）**：
  - 构建：`node build-config/esbuild.config.mjs production` ✅（110ms）。
  - 类型：`npx tsc --noEmit -p tsconfig.json` —— **hooks 目录与 index.tsx 0 新增错误**（已逐条核对：此前 9 处 hook 错误全部消除）；其余 `HealthReportView/*` 报错均在既有文件（`ResidentDetailContent.tsx`/`generators.ts`/`modals/*`/`utils/*`，改动前既存）。
  - eslint：对两 hook 文件单独 `eslint` —— **0 错误**。
  - ⚠️ 注：全仓 `tsc --noEmit` 本就未通过（cacheManager/streamParser/views 等多处预存在类型错误），本次未引入任何新错误；该门禁作为"新增错误"监控用，非要求全绿。index.tsx 另有 35 个无害 HINT（抽离后产生的未使用 import/解构声明），不影响构建与运行。
- **待办**：暂停点测（按用户"阶段 B 后暂停真实点测"约定）→ 确认 0 回归后再连续推进 ③ 阶段 C（抽内联展示组件 ~10 个）/D（组合根收口 <600 行）。

## v1.0.45 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ③ HealthReportView 拆分 · 阶段 A（抽模块级纯代码）

- **目标**：按 `开发文档/HealthReportView拆分方案.md` 推进 ③，把 `src/components/HealthReportView/index.tsx`（5273→4548 行）的模块级纯代码物理归位，行为/类型签名 0 变化。
- **新增 6 个子模块**（全部由 index.tsx 逐字节精确抽取，含导入头）：
  - `types.ts`（188 行）：15 个 interface/type（`HealthMetrics`/`CommunityData`/`SimilarityGroup`/`OperationRecord`/`ConfirmDialogProps`/`CacheData`/`DistressedResident`/`HonorItem`/`HealthSnapshot`/`SeasonData`/`ThankYouMessage`/`MayorLog`/`HealthSettings`/`Props`/`ResidentVariant`/`ResidentSubType`/`ResidentSubStyle`）。
  - `constants.ts`（24 行）：`DEFAULT_SETTINGS`/`RESIDENT_SUBTYPES`。
  - `fileRefs.ts`（121 行）：`HC_NS`/`hcLoad`/`hcSave`/`hcLoadSync`/`hcMigrate`/`__refScanCache`/`collectFileReferences`/`countReferences`。
  - `messageUtils.ts`（390 行）：`getResidentMessage`/`normalizeCache`/`createEmptyCache`/`getTownNews`(+内联)/`detectSimilarity`/`calculateSimilarity`/`getCommunityMessage`(+内联)。
  - `residentUtils.ts`（21 行）：`classifyResidentSubType`。
- **index.tsx**：删除上述区段，改 `import` 这 6 个模块；并用 `export type { CommunityData, CacheData, HealthSnapshot, ThankYouMessage, SeasonData } from './types'` 重新导出，保证既有外部导入方（`generators.ts` 取 `CacheData` 等、`TownMapSection.tsx` 取 `CommunityData`）零改动继续解析。
- **有意偏差（方案微调，更低风险）**：方案原列阶段 A 同时抽 `ConfirmDialog.tsx`/`ResidentCard.tsx`，但二者依赖模块级可变闭包 `colors`/`dc`（与主组件共享、每轮渲染同步），移动需先抽 `themeColors` 共享模块、风险高于"低风险"定位。故本次**保留 `colors`/`dc` 闭包及 `ConfirmDialog`/`ResidentCard` 于 index.tsx**，仅抽无闭包依赖的纯代码。Π阶段后续可单独以子阶段 A2 处理（先建 `themeColors.ts`）。
- **验证（三道门禁）**：
  - 构建：`node build-config/esbuild.config.mjs production` ✅（132ms）。
  - 类型：`npx tsc --noEmit -p ../tsconfig.json` —— **本次新增的 6 个文件 0 错误**；其余 `HealthReportView/*` 报错均在既有文件（`ResidentDetailContent.tsx`/`generators.ts`/`modals/*`/`utils/*`，其中 `generators.ts` 的 `GrowthRecord`/`ResidentRelationship` 悬空导入系改动前既存、两类型从未在 index.tsx 定义，非本次引入）。
  - eslint：对 6 个文件单独 `eslint` —— **0 错误**（其余 HealthReportView 报错均为既有文件）。
  - ⚠️ 注：全仓 `tsc --noEmit` 本就未通过（cacheManager/streamParser/views 等多处预存在类型错误），本次未引入任何新错误；该门禁作为"新增错误"监控用，非要求全绿。
- **待办**：暂停点测（按用户"阶段 A 后暂停真实点测"约定）→ 确认 0 回归后再连续推进 ③ 阶段 B（抽 hooks）/C（抽内联展示组件）/D（组合根收口）。

## v1.0.44 (2026-07-13)

### 🧹 插件清理优化 · C 批 · ⑯ 标签筛选组件抽取与复用（续：ThemeSidebarView）

- **本批目标**：把 ⑯ 的复用面从 FlomoView（tree）扩展到 `ThemeSidebarView`（flat 标签 chip），收口「分场景标签筛选统一走 `TagFilter`」。
- **`TagFilter.tsx` 增强**：新增 `showCount?: boolean`（flat 模式显示 `#标签 (计数)`，计数取 `directCount ?? totalCount`）；其他属性不变。
- **`ThemeSidebarView.tsx` 接入**：
  - 删除内联的标签 chip `<span>` 列表（含点击同时填搜索框 + `(count)` 显示），改为 `<TagFilter variant="flat" showCount maxVisible={8} tags={tagFilterTags} selected={selectedTag} onSelect={handleTagSelect} />`。
  - `tagFilterTags` 由既有 `allTags`（currentFilePath 下计数、Top8）派生为 `TagFilterTag[]`；`handleTagSelect` 保留原行为：**选中即把标签写入搜索框**（`setSearchQuery(tag)`），再次点击同一标签则同时清空 `selectedTag` 与 `searchQuery` —— 搜索联动与计数显示完全等价于重构前。
  - `allTags` 仍驱动"信使"提示文案，未移除；`selectedTag` 仍由视图持有（筛选状态归属视图）。
- **不改动的范围**：`ReferenceManagerView`（走 FilterPanel `options.hasNoTags` 非树）、`SearchBar`/`FilterPanel`（属筛选面板）形态不同、复用收益低，保持现状 —— ⑯ 到此收口。
- **验证**：lint 0（TagFilter.tsx / ThemeSidebarView.tsx）；esbuild production 通过（116ms）。改动 2 文件（TagFilter.tsx +1 属性；ThemeSidebarView.tsx 内联 chip 替换为组件，删约 35 行内联）。
- **C 批剩余**：③`HealthReportView` ~4900 行巨型单文件拆分（大工程，本批仅出方案、未动码，见下条）。

## v1.0.43 (2026-07-13)

### 🧹 插件清理优化 · C 批启动 · ⑯ 标签筛选组件抽取与复用（FlomoView）

- **根因**：体检审计 C 批 ⑯ 指出「标签筛选」在多个视图各自内联实现、重复且难统一。本轮先把 `FlomoView.tsx` 内联的分级标签树（约 110 行 `InternalTagNode`/`TagNode` 类型 + `tagTree` useMemo + 递归 `renderTagNode` 渲染）抽取为独立可复用组件。
- **新增 `src/components/TagFilter.tsx`**：
  - `buildTagTree(blocks)`：从块列表构建分级标签树（父节点 `totalCount` 含子标签总数、`directCount` 直接匹配数），移植自 FlomoView 原生实现。
  - `TagFilter` 组件：`tree`/`flat` 两种 variant；tree 模式支持搜索框（`searchable`）+ 展开/折叠 + `:direct` 仅直接匹配节点；`default`(Obsidian 原生) / `rococo`(洛可令牌) 两种 `styleVariant`；`tagColors` 圆点映射；`isMobile` 减法版。
- **`FlomoView.tsx` 复用**：删除内联标签树类型/算法/渲染，改为 `<TagFilter variant="tree" tags={tagTree} selected={selectedTag} onSelect={...} searchable tagColors={tagColors} />`；`selectedTag` 仍由 FlomoView 持有（筛选状态归属视图），展开/搜索状态下沉到 `TagFilter` 内部管理。`buildTagTree` 复用既有 `blocks` 派生，行为不变。
- **验证**：lint 0 错误（TagFilter.tsx / FlomoView.tsx）；esbuild production 通过（122ms）。改动 2 文件（+1 新增 TagFilter.tsx，FlomoView.tsx −约 110 行内联）。
- **C 批剩余（待拍板，不擅自扩大）**：⑯ 其余视图（FileBrowseView / ReferenceManagerView / SearchBar / FilterPanel 等的标签筛选）接入 `TagFilter`；以及 ③`HealthReportView` ~4900 行巨型单文件拆分（大工程，需先出方案）。

## v1.0.42 (2026-07-13)

### 🧹 插件清理优化 · B 批剩余（⑤缓存LRU去冗余 / ⑥聚合记忆化 / ⑦卸载清理核实加固）

#### ⑤ 删除 `blockLRU` / `metaLRU` 双份内存冗余层
- **根因**：`cacheManager.ts` 同时维护两套块数据——`memoryCache`（`MemoryCacheLayer`，持有完整 `blocksCache.blocks` 映射 + `blockMetaCache` 索引）与 `blockLRU`/`metaLRU`（`LRUCache`）。二者在每次 `updateCachedBlock`/`updateCachedBlocks`/`deleteCachedBlock`/`removeBlocksByFile`/`updateBlockFilePath` 都被重复写入，造成双倍内存与冗余写入。更严重的是 `metaLRU` **从未被 `.set` 写入**（只有 `.delete` 空操作），纯死代码。
- **修复**：整体删除 `blockLRU`/`metaLRU` 字段、`BLOCK_LRU_MAX_SIZE`/`BLOCK_LRU_TTL` 常量、`LRUCache`/`TTLRLUCache` 导入；`getCachedBlock`/`hasCachedBlock` 改为路由到 `memoryCache`（去冗余、保留对外 API 不变）。同时删除已无引用的 `src/cache/lruCache.ts` 全文件及 `cache/index.ts` 导出（与 B-⑧ 删 ShardManager 同一清理风格）。行为不变，仅省内存与写入开销。

#### ⑥ `getBlocksFromCache` 聚合记忆化
- **根因**：`storage.getBlocksFromCache` 每次调用都全量遍历 `getAllCachedBlocks()` 并对每个块执行 `getBlockMeta` 合并（O(N) 对象重建）。虽当前仅启动调用一次，但属于「每次调用都重算」的隐患。
- **修复**：在 `CacheManager` 新增 `getMergedBlocks()`（记忆化）——首次构建合并数组并缓存，之后直接返回缓存副本（`[...memo]`，避免调用方就地排序污染缓存）；`invalidateMergedBlocks()` 在任何 blocks/meta 变更点（`updateCachedBlock`/`updateCachedBlocks`/`deleteCachedBlock`/`removeBlocksByFile`/`updateBlockFilePath`/`saveBlocksCache`/`updateBlockMeta`/`cleanupOrphanData`）失效。原合并逻辑（含 `note:''`/`referenceCount:0`/`fileModifiedAt` 兜底）完整保留。`storage.getBlocksFromCache` 改为委托 `manager.getMergedBlocks()`。

#### ⑦ `main.tsx` 事件监听/定时器卸载清理（核实 + 加固）
- **核实结论（已完备，无需大改）**：`onunload` 已覆盖——`cacheManager.shutdown()`（flush 落盘）、`styleManager.removeStyles()`、`debounceTimer`/`startupTimer` `clearTimeout`、`clearAllTimers()`（清空 `this.timers` 全部 `setSafeTimeout`）、React `themeManagementRoot.unmount()`、三类视图 leaf `detach()`、视图引用置 null。8 个 `vault/workspace/metadataCache` 监听全部经 `registerEvent`，Obsidian 在插件卸载时**自动**注销；其余 DOM 监听（copyBtn/moreBtn/dialog/markdownView 委托点击）随元素/视图销毁被 GC，瞬态 `setTimeout`（379/446/487）自终止且操作已守卫 DOM，均非泄漏。
- **加固（1 处）**：`active-leaf-change` 内的 100ms 延迟回调原为裸 `setTimeout(() => this.hideMetadataEverywhere(), 100)`，若在卸载窗口内恰好触发会访问已卸载资源。改为 `this.setSafeTimeout(...)`，纳入 `this.timers`，卸载时统一取消。

- **验证**：lint 0 错误（cacheManager/storage/cache/index.ts/main.tsx）；esbuild production 通过（99ms）。改动 5 文件（删 `lruCache.ts` + 改 4 文件），未动 FSRS/数据模型/业务逻辑。
- **B 批全部完成**：②dataLock 写锁、⑧ShardManager 死代码、⑨backfill 容错、⑤LRU 去冗余、⑥聚合记忆化、⑦卸载清理。
- **C 批（大工程，未做）**：③`HealthReportView` ~4900 行拆分、⑯卡片/标签/复制按钮多视图复用。

## v1.0.41 (2026-07-13)

### 🧹 插件清理优化 · B 批（用户「可以」授权，中风险项，谨慎改动）

#### B-② 修复全局写锁 `dataLock` 静默吞错 + 失败回写隐患
- **根因**：`src/utils/dataLock.ts` 旧实现 `lock = run.catch(() => {})` 把 mutator / 写入异常彻底吞掉；且 `saveData(next ?? data)` 在 mutator 抛错后仍可能因 `next` 为 `undefined` 而落盘陈旧快照，存在「失败仍回写旧 data、覆盖并发更新」的竞态风险。
- **修复**：显式区分「mutator 失败」与「写入失败」，二者都 `console.error` 暴露并经 `run` 向上抛出使调用方感知；mutator 抛错时**绝不**落盘；锁链通过 `lock = run.then(() => {}, () => {})` 永不断裂（避免后续写入永久卡死）。调用方（`logService`/`analyticsStorage` 的 `savePluginDataKey`）原已 `await` 并捕获，现在能拿到真实错误，不再被静默掩盖。

#### B-⑧ 删除 `ShardManager` 分片死代码（与 SmartPreloader 同类的隐性风险）
- **根因**：`cacheManager.ts:44 USE_SHARDS=false`，所有 `shardManager` 调用都被 `if (USE_SHARDS && this.shardManager)` / `if (this.shardManager)` 守卫，实例化也仅在 `USE_SHARDS` 为真时——即**分片机制从未真正启用**，却与写入路径（`updateBlockMeta`/`deleteCachedBlock`/迁移/`cleanupOrphanData`/`flush`/`shutdown`）深度交织。维护者看到分片代码会「误以为冷数据归档/双写保护生效」，实则全是空操作，构成竞态误判隐患。
- **修复（整体删除）**：删除 `src/cache/shardManager.ts` 全文件、`cache/index.ts` 导出、`types.ts` 中随附孤儿类型（`ShardData`/`ArchiveData`/`ShardStats`）；清理 `cacheManager.ts` 全部分片分支（构造实例化、`initialize`、`preloadHotBlocks` 方法+调用、`loadAllCaches` 分片加载、`deleteCachedBlock`、`updateBlockMeta` 双路径、`archiveColdData` 死方法无调用方已删、`cleanupOrphanData` 分支、两处迁移 `migrateFromLegacy`、`flush`/`shutdown` 清理、`getShardManager` 访问器），移除 `USE_SHARDS`/`COLD_DATA_THRESHOLD_DAYS` 常量。**保留**既有「内存缓存 + dynamic-data.json」单一持久化路径，行为不变。

#### B-⑨ `storage.backfillScanCtime` 逐文件容错
- **修复**：`records` 遍历补齐 `ctime` 时，对单条记录（`file.stat` 读取/文件已删除等异常）加 `try/catch`，单条失败**不中断整批**补齐，仅跳过该文件继续；无文件的记录保持 `ctime` 缺失（不写 `undefined`）。

- **验证**：lint 0 错误（dataLock/storage/cacheManager/cache/index.ts/cache/types.ts）；esbuild production 通过（101ms）。改动 7 文件（1 删除 shardManager.ts +6 改），未动 FSRS/数据模型/业务逻辑，仅清理死代码与加固写锁/容错。
- **B 批未做（保留待拍板）**：⑤缓存 LRU 双份内存去冗余、⑥`getBlocksFromCache` O(N) 聚合记忆化、⑦`main.tsx` 事件监听/定时器配对清理。这些涉及运行时性能与卸载流程，风险更高，建议单独一轮评估后实施。
- **C 批未做（大工程）**：③`HealthReportView` 巨型单文件拆分、⑯卡片/标签/复制按钮多视图复用。

## v1.0.40 (2026-07-13)

### 🧹 插件清理优化 · A 批（用户「先开始A」授权，仅低风险高收益项）
- **A1 删除 SmartPreloader 死代码**：`src/cache/smartPreloader.ts` 全文件删除 + `src/cache/index.ts` 移除导出。交叉验证全仓 `new SmartPreloader` **0 调用**（纯死代码），且其 `startPreloadQueueProcessor` 的 `setInterval` 未保存引用、`stop()` 仅清 `idleTimer`、漏清队列 interval，存在定时器泄漏隐患——删除即消除该风险。**不再有后台轮询 I/O 泄漏。**
- **A2 清理调试 console.log（保留真实诊断）**：`cacheManager.ts` 删除 8 处 `[Cache]` 前缀的调试/耗时/迁移 `console.log`（缓存预热耗时、热块预加载、刷新到磁盘块数、清理文件块数、更新路径、迁移开始/完成）。**保留** `console.warn`（增量扫描管理器未初始化）与 `console.error`（迁移失败）等真实错误诊断，避免掩盖故障。
- **A3 统一空态组件（复用已有 `EmptyState.tsx`）**：`ThemeSidebarView.tsx` 两处通用内联空态替换为统一组件——"暂无高亮块"→`<NoDataEmptyState />`、"没有找到匹配的高亮块"→`<SearchEmptyState />`。*说明*：记忆森林（带 `hb-memory-empty-*` 生态母题）、小镇居民等视图的空态已自带统一风格，不在本次替换范围，避免破坏生态视觉。
- **A4 抽 `useInterval` hook 替代散落轮询**：新增 `src/hooks/useInterval.ts`（ref 持有最新回调 + `enabled` 参数 + 自动 `clearInterval` 清理），替换三处重复的 `setInterval` 轮询模式——`ThemeSidebarView`（30s 刷新 AI 消息）、`MemoryEcoView`（60s 检测日期变更）、`CacheValidationModal`（校验进度动画，`enabled=status==='validating'`）。消除定时器清理样板、降低泄漏风险。
- **验证**：lint 0 错误（cacheManager/ThemeSidebarView/MemoryEcoView/CacheValidationModal/useInterval/index.ts）；esbuild production 通过（115ms）。改动 6 文件 +1 新增 +1 删除（smartPreloader.ts），未动 FSRS/数据/业务逻辑。
- **B/C 批未做（待拍板）**：dataLock 静默吞错+失败回写、缓存双份内存、getBlocksFromCache O(N) 聚合、事件监听清理、shardManager 死代码决策、storage 修复、HealthReportView 巨型文件拆分、组件复用统一、countCharacters 正则优化等——见 2026-07-12 体检审计。

## v1.0.39 (2026-07-12)

### 🏷️ Flomo 视图标签层级省略优化（方案①+②，用户「可以」授权）
- **根因**（评估 Phase 34）：`FlomoView.tsx:536` 标签名渲染 `node.fullPath`（完整层级路径，如 `编程/前端/React/Hooks`）并 `textOverflow:ellipsis` 单行省略，深层节点 `paddingLeft: depth*16` 随层级挤压宽度 → 层级越深完整路径越易被截断省略。
- **①显示叶子名 + 原生 tooltip 完整路径**：主标签节点与「（直接）」节点均改为渲染 `node.name`（当前层级最后一段，如 `Hooks`），并加 `title={node.fullPath}` —— hover 即显示完整层级路径，可见名永远完整、不挤占、不省略；层级上下文由缩进 + hover 双重提供。
- **②缩进步长收敛**：`depth*16 → depth*12`（主标签节点、及「（直接）」节点 `(depth+1)*16 → (depth+1)*12`），减少深层宽度挤压、层级仍清晰。
- **未采用**：折叠态 `whiteSpace:normal` 换行（树结构下换行略乱，优先级低，未做）。
- 验证：lint 0 错误（FlomoView.tsx），esbuild production 通过（245ms）。改动 1 文件（FlomoView.tsx），纯标签渲染/缩进优化，未动数据/筛选逻辑。

## v1.0.38 (2026-07-12)

### 📌 侧边栏视图优化（卡片间隙 + 展开全文，用户「可以适当优化侧边栏视图」）
- **卡片间微小间隙**：原实现把 `.hb-sidebar-card` 直接挂在 react-window 的 `style`（绝对定位、height=220）上，class 自带的 `margin-bottom:10px` 被绝对定位吸收、相邻卡片边框相接，几乎无可见间隙。改为：外层 `wrapper` 用 react-window `style`（撑满 rowHeight），内层卡片 `height: calc(100% - GAP)` + `marginBottom: GAP`（GAP=10），产生稳定 10px 可见间隙；`rowHeight` 由固定 220 改为 `ROW_HEIGHT + GAP`（232）折叠态。
- **支持展开查看全部正文**：新增 `expandedIds` state + `toggleExpand`；`List.rowHeight` 改为函数（react-window v2 支持 `(index)=>number`），展开态按字数估算高度 `Math.min(1400, 232 + lines*22)`；卡片改 flex 列布局、`overflow:visible`，内容区展开时 `flex:1; overflowY:auto; display:block`（取消 `.hb-sidebar-content` 的 `-webkit-line-clamp:5` 行截断）渲染完整 `MarkdownContent`，折叠时保持原 5 行预览截断；`hasMore` 时显示「展开全文 ▾ / 收起 ▲」按钮（`stopPropagation` 避免误触导航到原文）。
- **Flomo 标签省略问题（仅评估，未修改，用户「先不修改」）**：根因 = `FlomoView.tsx:536` 标签名渲染 `node.fullPath`（完整层级路径，如 `编程/前端/React/Hooks`）且 `textOverflow:'ellipsis'` 单行省略，深层节点 `paddingLeft: depth*16`（:500）进一步挤压可显示宽度 → 层级越深完整路径越易被截断。优化方案（待拍板）：①显示叶子名（`node.name`）而非 `fullPath` + `title={node.fullPath}` 原生 tooltip hover 显示完整路径；②缩进步长 `depth*16`→`depth*12` 或加竖直连接线；③折叠态 `whiteSpace:normal` 允许换行（树结构下略乱，优先级低）。推荐组合 = ①+②。未实施、未提交。
- 验证：lint 0 错误（ThemeSidebarView.tsx），esbuild production 通过（182ms）。改动 1 文件（ThemeSidebarView.tsx），未动 FSRS/数据逻辑。

## v1.0.37 (2026-07-12)

### 🌿 浮层/面板内部分隔线生态化（方案 A：色调统一，用户「可以」授权）
- **把记忆森林视图内 9 处"功能性/区块间分隔线"从默认 `var(--background-modifier-border)` 改为新增生态弱色令牌 `--hb-eco-divider`**（浅色 `rgba(122,90,58,0.18)` / 暗色 `rgba(199,178,148,0.22)`），自动适配深浅主题，达成"外框有角饰 + 内部分隔也生态化"的统一视觉。
- **改动点（9 处）**：
  - `styles.css` 7 处：`.hb-tree-drawer-header` / `.hb-tree-drawer-state-tabs` / `.hb-tree-drawer-detail-header` 的 `border-bottom`；`.hb-tree-drawer-detail-meta` / `.hb-tree-drawer-detail-footer` / `.hb-memory-modal-footer` 的 `border-top`；`.hb-memory-modal-header` 的 `border-bottom`。
  - `injectEcoStyles.ts` 2 处：`.hb-memory-divider`（显式分隔线 `background`）、`.hb-memory-review-meta-row`（行间 `1px dashed` 虚线）。
- **刻意不改**（保持默认边框/语义）：①所有卡片/按钮/输入框外描边（`secondary-card`/`review-card`/`state-tab`/`detail-btn`/`section-btn`/`custom-study-*`/`explore-picker` 等）；②永冻层 `.hb-permafrost-layer-content` 的蓝色调分隔（`rgba(96,165,250,0.2)`，glacier 冷调语义）；③ `ExploreModal` 顶部 `#6366f1` 3px 强调条（外框装饰，非内部分隔）。目的是保留外框与背景的边界清晰度、不破坏功能区域辨识度。
- **实施决策**：①用 `--hb-eco-divider` 令牌而非硬编码 `rgba`（贴合项目 eco 令牌深浅适配惯例，与 `--hb-eco-*` 体系并存）；②未采用"全量换成 `EcoDivider` 组件"——评估结论（Phase 33 评估段）认为组件替换需改 JSX 结构、且弱装饰线会削弱 header/body 功能分界辨识度，性价比远低于纯色调统一。
- 验证：lint 0 错误（styles.css / injectEcoStyles.ts），esbuild production 通过（220ms）。改动 2 文件、纯颜色值替换（仅 `--hb-eco-divider` 令牌新增 + 9 处分隔引用切换），未动 FSRS 调度逻辑。**记忆森林生态美化现状：主视图 6 主卡 + 4 子面板 + 5 浮层（外框角饰+晨雾） + 内部分隔线生态色，全视图统一「语义色 + 生态母题」视觉锚点。**

## v1.0.36 (2026-07-12)

### 🌿 记忆森林生态装饰铺到 5 个浮层组件（用户「只做选项一」）
- **浮层容器套用 `hb-eco-card-tint` + 对应 `<EcoCardCorner>`**，让点击才弹出的窗口/抽屉与主视图+4 子面板风格统一：
  - `BatchReviewModal`（批量/随机/新叶/落叶复习）→ `leaves`（培育叶）
  - `InlineReviewModal`（单卡内联复习）→ `vine`（藤蔓·单卡生长）
  - `ExploreModal`（探索种子选择）→ `forest`（森林漫游）
  - `TreeDetailDrawer`（主题树详情抽屉）→ `ranger`（松针徽章·林务/树）
  - `AchievementsPanel`（成就面板）→ `fruit`（果实·收获）
- **关键工程决策：浮层只用 `hb-eco-card-tint`（不叠加 `hb-eco-corner-host` 的 `overflow:hidden`）**。原因：`AchievementsPanel` 的 `.hb-achievements-content` 与 `BatchReviewModal` 的 `.hb-memory-modal-container` 等自身依赖 `overflow-y/overflow:hidden` 控制滚动/圆角，再加 `overflow:hidden` 无碍；但 `achievements-content` 自身 `overflow-y:auto` 滚动若被 `corner-host` 的 `overflow:hidden` 覆盖会破坏滚动。而 `hb-eco-card-tint::before` 已含 `border-radius: inherit`（v1.0.34 即具备），晨雾自动贴合任意容器圆角，**无需依赖 `overflow:hidden` 裁切**，故浮层单用 `card-tint` 视觉等价且零滚动风险。`EcoCardCorner` 内部幂等调 `injectEcoStyles()` 保令牌/基础类可用。
- 验证：lint 0 错误（MemoryEcoView 全目录），esbuild production 通过（185ms）。改动 5 文件（浮层组件各自 +import + 根容器 class + 角饰），未动 FSRS 调度逻辑。记忆森林生态美化现已覆盖主视图 6 主卡 + 4 子面板 + 5 浮层，全视图统一「语义色 + 生态母题」视觉锚点。

## v1.0.35 (2026-07-12)

### 🌿 记忆森林生态装饰铺到子面板（冻结区/果仓/护林员日志/瞭望台）
- **`EcoCard.tsx` 新增 4 个子面板角饰变体**：`glacier`（冻土冰晶六芒，冷调 `--hb-eco-frost`）、`fruit`（果实，flower 红粉身 + leaf 绿叶）、`ranger`（松针徽章，年轮圈 + 层叠松塔）、`observatory`（山峦 + 朝阳 + 瞭望塔）。`EcoVariant` 类型与 `ecoSvg` 记录同步扩展。
- **`injectEcoStyles.ts` 新增 `--hb-eco-frost` 令牌**（浅色 `#7fc8d8` / 暗林 `#8fd6e8`），专用于冰晶冷调；`ecoColors` 同步加 `frost`。仍只依赖独立 `--hb-eco-*` 令牌，不触及洛可/`--hb-rococo-*`。
- **4 个子面板根容器套用**：`PermafrostZone`/`FruitStorageZone`/`RangerLog`/`ForestObservatory` 各自根 div 加 `hb-eco-corner-host hb-eco-card-tint` + 对应 `<EcoCardCorner>`。与主视图 6 张主卡一致——晨雾叠加 + 状态映射角饰，形成全视图统一"语义色 + 生态母题"视觉锚点。`EcoCardCorner` 内部幂等调用 `injectEcoStyles()`，令牌与基础类随之可用。
- 验证：lint 0 错误（MemoryEcoView 全目录），esbuild production 通过（144ms）。改动 6 文件，未动 FSRS 调度逻辑。

## v1.0.34 (2026-07-12)

### 🌿 记忆森林视图生态美化：独立生态令牌 + 状态映射装饰 + 晨雾/土壤背景
- **新增独立生态风格基础（与洛可令牌并存、互不污染）**：`injectEcoStyles.ts` 追加 `--hb-eco-*` 令牌集（leaf/leafDeep/bark/barkDeep/soil/mist/glow/ink/stem/firefly/flower）+ `.theme-dark` 暗林变体；基础类 `.hb-eco-bg`（晨雾光晕+底部土壤背景层）、`.hb-eco-corner-host`（装饰锚点）、`.hb-eco-card-tint`（卡片木质晨雾叠加）、`.hb-eco-card-soil`（落叶堆土壤底纹）。均用 CSS 变量自包含，不破坏现有深色模式与 FSRS 语义色。
- **新建 `EcoCard.tsx` 装饰组件**：`EcoCardCorner`（按 variant 渲染状态映射角饰）、`EcoTree`（health 控制树冠）、`EcoLeaf`（飘叶）、`EcoMedallion`（年轮徽章）、`EcoDivider`（根脉分隔线）、`ecoColors` 常量。全部 `pointer-events:none`，颜色随主题自适应。
- **主视图套用（状态映射装饰）**：根容器 `hb-memory-eco-container` 加 `hb-eco-bg` 背景层；6 张主卡加 `hb-eco-corner-host hb-eco-card-tint` + 对应角饰——头部卡=藤蔓(vine)、生态数据=年轮(data)、森林概览=大树(forest)、野生灌木丛=灌木(swamp)、全局新叶堆=嫩芽(leaves)、全局落叶堆=落叶堆(overdue)+土壤底(`hb-eco-card-soil`)。与现有左边条（forest/swamp/leaves/overdue 绿/红）形成"语义色+生态母题"双锚点。
- **移动端减法版**：`@media (max-width:768px)` 内背景层减弱、角饰 `scale(.82)`+透明 `.42`，不抢窄屏空间。
- **未做项（方案可选项，向后兼容）**：连接线改"根脉 SVG"（邻里/关联）暂未实施——当前主视图为网格/列表布局、无关系连线 UI，强行加反而偏离数据；保留 `EcoDivider` 组件供后续区块内细分隔使用。
- 验证：lint 0 错误（EcoCard.tsx + MemoryEcoView 全目录），`esbuild production` 通过（155ms）。新增独立文件 `EcoCard.tsx`，未动 FSRS 调度逻辑。

## v1.0.33 (2026-07-12)

### 🎨 小镇居民视图细节打磨：header 按钮收紧 + 居民卡片轻量洛可可装饰 + 移动端档案解挤
- **header 操作按钮收紧**：`src/styles.css` `.hb-card-header .hb-btn-action` 内边距 `2px 6px → 1px 4px`，图标尺寸 `14px → 12px`（仅作用于卡片头部条，不再撑高顶部条）。
- **居民列表卡片轻量洛可可装饰（不止颜色）**：`index.tsx` 的 `ResidentCard` 非紧凑卡底部新增居中 `RococoScroll` 卷草纹收尾（哑光金、opacity 0.5、pointer-events:none），作为三档通用的洛可可视锚点；紧凑名录卡（is-compact）不受影响。补充 `RococoScroll` 导入。
- **移动端居民档案真正生效 + 解挤**：`index.tsx` 补 `import { App, Platform }`，向 `<ResidentDetailContent>` 传入 `isMobile={Platform.isMobile}`（此前 prop 默认 false，移动端样式从未触发，本次补齐调用链）。`ResidentDetailContent` 移动端优化：
  - 表头改为**纵向堆叠**（标题+按钮行 / 胸像+姓名行），不再让标题、80px 胸像、按钮三块挤在窄行；胸像 `80→60px`、标题字号 `22→18px`。
  - 门牌编址区块硬编码 `margin:0 32px 24px` → `0 ${padX}px 24px`，消除移动端在已窄容器内再被 32px 内缩的二次挤压。
  - 基本信息容器/网格单元、档案详情、居民小传内边距移动端统一收缩（`20→14`、`16→14`、`14→12`），单列网格保持。
- 验证：lint 0 错误（3 文件），`esbuild production` 通过（97ms）。
- 记忆森林视图：本次仅出方案，未改动代码（见对话方案）。

## v1.0.32 (2026-07-12)

### 🏛️ 小镇居民视图：移动端显示不全修复 + 居民列表卡片三档洛可可美化 + 居民档案移动端样式优化
- **移动端显示不全修复**（图1根因）：`.hb-modal-content` 加 `box-sizing:border-box; min-width:0`；BaseModal 容器同步加 box-sizing。新增 `.hb-community-detail-modal / .hb-resident-list-modal / .hb-resident-detail-modal / .hb-excellent-ranking-modal / .hb-event-detail-modal / .hb-academy-detail-modal` 宽模态专属样式：默认 `max-width: min(720px, calc(100vw - 24px))` + `overflow-x:hidden` + 子元素 `min-width:0/box-sizing` 透传；`@media (max-width:640px)` 进一步收缩到 `calc(100vw - 16px)` + 圆角 14。改 1 文件（styles.css）通用规则。
- **居民列表卡片更洛可可（三档差异化）**：`RococoCard.tsx` 注入段新增 `.hb-resident-card.is-excellent / .is-distressed / .is-citizen` 变体样式——优秀（双线金边 1.5px + 缎带飘角 + avatar 外三层金晕）、待助（暖琥珀边条 + 琥珀渐变 + 危险色描边）、普通（温和米色 + 中性金边）；新增 `hb-resident-name` 类允许中文标题折两行（替代 nowrap + ellipsis）。`.hb-resident-card *` 全部加 `box-sizing:border-box`，`.hb-resident-chip` 加 `flex-shrink:0; max-width:100%; text-overflow:ellipsis` 防三星 chip `👑 三星优质` 顶破卡片。`@media (max-width:640px)` 减法：chip 字号 10px、padding 12×12、avatar 36px。`ResidentCard`（index.tsx）按 variant 拼 `is-citizen/is-excellent/is-distressed` 类，标题加 `hb-resident-name`。改 2 文件。
- **移动端居民档案样式优化 + 三星溢出修复**：`ResidentDetailContent` 新增 `isMobile?: boolean` prop（默认 false，桌面端行为不变），并 `injectRococoStyles()`。移动端：
  - 最外层 padding `32px 36px → 16px 14px`，主内容区 padding `0 32px 32px → 0 14px 14px`；
  - 基本信息 / 档案详情两个 `1fr 1fr` 网格 → 移动端 `1fr`（防"用户评分"等长字段被挤换行）；
  - "修改评分"按钮区 padding `14→10`、gap `12→8`、button padding `8×16→6×10`、字号 14→12；3 分按钮文案 `⭐⭐⭐ 3分（优质）` 移动端缩短为 `⭐⭐⭐ 3分⭐`（去掉 4 个汉字避免在 320px 容器被挤换行）；button 加 `white-space:nowrap; min-width:0; flexShrink:0` 防三星 emoji 撑破按钮。
  - 注：调用方（`handleViewResidentDetail` 链路）暂未传 `isMobile`，需要时在 modal 入口传入；当前 prop 默认 false 保持桌面端完全不变。
- 验证：lint 0 错误（5 个相关文件），`esbuild production` 通过（155ms）。改动 5 文件：`src/styles.css`、`src/components/HealthReportView/modals/BaseModal.tsx`、`src/components/HealthReportView/components/RococoCard.tsx`、`src/components/HealthReportView/components/ResidentDetailContent.tsx`、`src/components/HealthReportView/index.tsx`。

## v1.0.31 (2026-07-12)

### 🐛 修复移动端统计视图打不开 + 视图间距/卡片条优化
- **统计视图打不开（回归）**：`src/components/LifecycleAnalysis.tsx` 在 Phase 19 (acb0524) 第 381 行新增了 `isMobile ? 'repeat(1,1fr)' : 'repeat(3,1fr)'` 的网格判断，但函数签名（第 89 行）解构时**漏掉了 `isMobile` 这个 prop** → 组件渲染时 `ReferenceError: isMobile is not defined`，因 `HighlightsView` 的 `report` 模式**未包 ErrorBoundary**，整视图崩溃白屏（桌面端同样崩）。修复 = 在解构中补回 `isMobile = false`（1 行）。
  - 验证：esbuild + stub `obsidian`/`document` 在 node 里 `renderToString(<MemoriaStats isMobile/>)` 复现——修复前 `RENDER_FAILED: isMobile is not defined`，修复后 `RENDER_OK`（html length=127199）。
- **flomo 等视图卡片顶部主题色条压缩**：`src/styles.css` 中 `.hb-card-header .hb-btn-action`（356 行，原仅透明背景）补充 `padding: 2px 6px`，并新增 `.hb-card-header .hb-btn-action svg { width/height: 14px }`，把移动端 18px 图标撑高的顶部条压扁（仅作用于卡片头部条，不动 footer/桌面按钮）。
- **移动端浏览/引用视图底部间隙过大**：统一借用 flomo 视图的做法——移动端 `hb-mobile-main-content` 加内联 `padding: 16px`（覆盖 class 默认的 60px 固定底距），卡片列表 `paddingBottom` 对齐 flomo 的 `80px`（不遮挡底部工具栏即可）。涉及：`FileBrowseView.tsx`（main-content + 内部列表 40px→移动端 80px）、`ReferenceManagerView.tsx`（main-content + 右栏列表容器去掉与 main-content 重复的左右 16px 并加 80px 底部；详情面板移动端底部 80px）。
- 验证：`LifecycleAnalysis/FileBrowseView/ReferenceManagerView` lint **0 错误**；`esbuild production` 通过（115ms）。改动 4 文件。

## v1.0.30 (2026-07-12)

### 🐛 修复记忆森林视图加载失败（TDZ: Cannot access 'dayKey' before initialization）
- **症状**：在 Obsidian 中打开「记忆生态视图」即报错 `ReferenceError: Cannot access 'O' before initialization`（`O` 为打包后变量名，对应源码 `dayKey`），视图打不开。
- **根因**：`src/components/MemoryEcoView/index.tsx` 组件函数体内存在**同函数前向引用 TDZ**——`useForestData(blocks, memoryMeta, dayKey)` 在第 336 行先使用了 `dayKey`，但 `dayKey` 的 `const [dayKey, setDayKey] = useState(...)` 声明在第 356 行（晚了约 20 行）。React 组件函数体是顺序执行的，`const` 不提升，访问未初始化的 `dayKey` 即抛 TDZ。该 bug 在生产 minify 构建下必现（模块初始化不触发、仅在视图真正渲染时触发，故 node 仅加载模块无法复现，必须实际渲染组件）。
- **修复**：把 `dayKey` 的 `useState` 声明及其「按自然日重算」的 `setInterval` `useEffect` 整体前移到 `useForestData(...)` 调用之前，保证使用前已初始化；其余依赖 `dayKey` 的 `useEffect`（第 476 行依赖数组）仍在声明之后，顺序不受影响。
- **验证**：用 esbuild 打包 + stub `obsidian`/`document` 在 node 中 `renderToString(<MemoryEcoView/>)` 复现——修复前报 `Cannot access 'dayKey' before initialization`，修复后 `RENDER_OK`；`esbuild production` 通过（126ms），`index.tsx` lint **0 错误**。改动仅 1 文件。

## v1.0.29 (2026-07-12)

### 移动端底部留白收敛 + 顶部切换栏单行化（用户两点反馈）
- **📱 移动端底部留白过大修复**：根因是留白被**重复叠加**。`.hb-content-area`（移动端）原本统一 `padding-bottom: 80px`，而引用视图（`.hb-mobile-main-content`）、文件浏览（`.hb-browse-right-inner` `calc(60px+safe)`、`.hb-browse-middle` `60px`）、Flomo 列表（`.hb-mobile-blocks-list` `80px`）又各自再加一层 → 引用/文件浏览底部实际空白约 140px+，远超 Obsidian 原生工具栏高度。
  - 修复：移动端媒体查询内新增令牌 `--hb-bottom-safe: calc(56px + env(safe-area-inset-bottom))`（刚好盖住原生工具栏 + 底部安全区，不再用 80/60 拍脑袋值）；`.hb-content-area` 移动端 `padding-bottom` 改为该令牌作为**单一兜底安全区**，并把各内层滚动容器的重复底部留白统一收敛为 `0`（`.hb-mobile-blocks-list`、`.hb-mobile-main-content`、`.hb-browse-right-inner`、`.hb-browse-middle` 及键盘弹起媒体查询中的 `.hb-mobile-main-content`）。效果是引用/文件浏览底部只留「刚好不挡工具栏」的一层留白，消失约 60–80px 多余空白。
- **🔝 移动端顶部切换栏压缩为单行（方案 A）**：原 header 是**两行**——行1 六个视图切换图标 tab，行2 排序下拉(占满整行)+主题管理+导出图标，「主题/导出」就堆叠在切换栏旁占一整行。改为移动端 `hb-header-mobile` 单行布局：tab 行（横滑）+ 右侧一个 `⋯` 更多按钮，点击弹出菜单收纳**排序 / 🎨 主题管理 / ⬇️ 导出**三项；点菜单外区域自动关闭（透明 backdrop）。顶部从两行变一行，省掉第二行高度；桌面端布局不变。
- 校验：`esbuild production` 通过（185ms），`HighlightsView.tsx` lint **0 错误**。改动集中在 `src/styles.css`（移动端媒体查询）与 `src/components/HighlightsView.tsx`（仅移动端分支）。

## v1.0.28 (2026-07-12)

### 小镇气象站卡片重构 + 优秀居民榜模块卡洛可化 + 记忆森林逾期重算修复
- **🐞 记忆森林逾期时间计算修复（用户反馈：昨天显示「今天逾期」今天仍显示「今天逾期」）**
  - 根因：落叶堆/新叶堆的逾期·今日分类在 `useEffect` 中计算，依赖为 `[blocks, memoryMeta, analyticsLoaded]`，**不含日期维度**。Obsidian 视图 leaf 跨天不卸载时该 effect 不会重跑，`litterData` 又会在挂载时从持久化存储读回旧值，于是昨天的「今天/逾期 N 天」分类一直残留，跨天不推进。
  - 修复：新增 `dayKey` 状态（初始为 `new Date().toDateString()`），配每分钟比对的自然日 `setInterval`；仅当日期真正翻面（`toDateString` 变化）才更新 `dayKey`（相同则 React 自动 bail-out，不重渲）。将 `dayKey` 加入分类 effect 依赖 → 跨天自动用当日 `today` 重算逾期/今日。同时把 `dayKey` 传给 `useForestData` 的 `nowKey` 参数（其 `useMemo` 依赖同步加入），使成熟度/黄叶·落叶等随时间衰减的派生数据也随自然日刷新，避免跨天残留。
  - 校验：`esbuild production` 通过（198ms），`index.tsx` / `useForestData.ts` lint **0 错误**。
- **🎴 小镇气象站卡片（优秀居民视图·一级页）**：`hb-rococo-alert-card` 此前**完全没有 CSS 定义**，退化为裸 div、纯文字堆叠。在 `RococoCard` 注入样式中补齐完整样式：洛可纸渐变底 + 金边 + 左上丝绸高光 + **语义左边条**（由内联 `--rc-accent` 注入），大号强调数字取语义色；三张卡分别着色——高龄居民→`danger`、字数偏多→`warn`、无家可归→`info`。按钮统一 `hb-rococo-btn`。从此从「文字堆叠」变为结构化告警卡。
- **🏆 优秀居民榜模块卡（一级页，非弹窗）洛可化**：该卡上一轮只适配了「查看全部」弹窗，漏掉了**一级页面的功能模块卡本身**——原内联纯金渐变 `#fef3c7→#fcd34d→#fbbf24` + `#d97706` 金边 + 金色阴影，与整体黄褐洛可割裂。改为洛可纸卡 `paper-grad` + `2px 哑光金` 边 + 暖调阴影 + 高光描边；「查看全部」按钮白底金字→哑光金底浅字；空态 `#78350f`→`info`。卡片内 `ResidentCard(excellent)` 行卡此前已适配。
- 范围说明：记忆森林修复聚焦用户报告的「逾期/今日分类不随日期推进」；其余派生（复习负载预测等）本就用各自 `new Date()` 渲染，随父组件因 `dayKey` 重渲而同步刷新。

## v1.0.27 (2026-07-12)

### 视觉适配：优秀居民卡片 + 社区走访页面 统一黄褐色洛可风格
- **优秀居民卡片（ResidentCard `excellent` 变体）**：原 `RESIDENT_SUBTYPES` 的 `quality`（纯金黄 `#f59e0b/#fcd34d/#e0a83a`）与 `highmood`（霓虹绿 `#22c55e/#4ade80`）改为洛可暖调——`quality` 用哑光金缎带渐变 `#b8965a→#c9a86c→#a8854a` + 香槟→哑光金胸像底；`highmood` 用香槟金 `#e8c98a→#f5d6c6→#d8b87a` + 香槟粉胸像底，消除「金黄刺眼」观感，与整体黄褐洛可统一。
- **优秀卡片内联 chip**：心情/三星优质绿橙 chip、被引/标签蓝紫 chip 全部改为 `var(--hb-rococo-ok/info-bg)` 令牌。
- **优秀居民榜标题 + 完整榜单弹窗**：副信息 `#78350f`→`info`；排序/分页按钮 `colors.honeyYellow`→`ok-bg/ok`。
- **用户评分模块**、**居民广场卡片**：均将 `#fcd34d/#fbbf24/#f59e0b/#92400e/#b45309` 等金字改为哑光金 / `plum-ink` / `info` / `paper-grad` 等洛可令牌。
- **社区走访模态框（增强版）全量洛可化**：社区概况容器米色+噪点→洛可纸渐变+金边；顶部色条 macaron→哑光金；四张统计卡（人口/平均心情/本月新增/优质居民）橙粉绿黄→`info/ok` 暖令牌；老龄化/字数偏多/活跃徽章红橙绿→`danger/warn/ok`；寄语框红橙渐变→`info-bg`+金边；里程碑标题分隔线 `#d4c4b0`→金边；**里程碑配色改为洛可暖 hex（`#8b7a6b/#b8965a/#c9a86c/#c48b4a`，保留 `color+'15'` 透明度拼接可用）**；筛选/标签/搜索按钮与分页选中态的蓝/绿/金→`info/ok`；社区专属建议橙→`warn`；分页分隔线→金边。所有改动改用 CSS 变量令牌，自动适配浅色/`.theme-dark` 深棕主题。
- 校验：`esbuild production` 通过（133ms），`index.tsx` lint **0 错误**。
- 未改（刻意保留）：主视图「社区一览」社区卡按**主题域语义着色**（编程=蓝、写作=金、设计=粉…）作门楣区分，属有意设计；如需统一暖调可后续再做，未在本轮范围。

## v1.0.26 (2026-07-12)

### 类型修复批次：消除 31 处 TS 类型错误（原 editBlock/DataIO/colors 等类型债务）
- **A+B 共享契约**：`IHighlightBlocksPlugin`（`views/index.tsx`）补齐 `editBlock(blockId): Promise<void>`、`loadData(): Promise<any>`、`saveData(data: any): Promise<void>`，一次性消除 `editBlock` 缺失（4 处）与 `DataIO` 缺失（4 处）；全仓仅 `main.tsx` 一个运行时实现，且 `editBlock` 已实现、`loadData/saveData` 继承自 Obsidian `Plugin`，安全。
- **D 共享调色板**：`utils/macaron.ts` 新增 `export type ColorPalette = typeof ROCOCO_COLORS`（`MACARON_COLORS = ROCOCO_COLORS` 同一引用，结构一致）；8 个模态框（`TownMail/ RatingStats/ ExamReport/ MoodDetail/ DailyReports/ ImageReport/ CacheValidation/ PopularityRanking`）的 `colors: Record<string,string>` 改为 `colors: ColorPalette`，消除 10 处「调色板不匹配」错误；`WeatherDetail/Settings/HappinessDetail` 原本已是 `ColorPalette`，仅补导入。
- **C 作用域**：`ConfirmDialogProps` 增加 `plugin: IHighlightBlocksPlugin`，`ConfirmDialog` 解构并在渲染处传入 `plugin`，修复 899 行 `hcSave(plugin)` 作用域缺失。
- **E/F/G**：`CacheData.dailySnapshots` 项补 `healthScore?`；`CacheData.windLevel` 由 `string` 改 `number`（匹配 `townWeather.windLevel` 与 `WeatherDetailModal`）；局部 `const colors`（标签图谱）重命名为 `pieColors` 避免遮蔽模块级 `ColorPalette`，修复 4935 `textMuted` 误用；`themeColors` 加字符串索引签名 `[key: string]`，修复 3028 索引错误。
- **H**：`residentMessages` 的 `ratingScore` 由 `number` 改 `number | null`（实际可空）。
- **I**：`GrowthDiary/ThankYou/MayorLog` 三处 `<ModalBackdrop onClick=...>` 改为 `onClose=...`（`ModalBackdrop` 本就用 `onClose` 关背景，原 `onClick` 写法既报错又导致背景点击无法关闭，顺带修复该潜在交互 bug）。
- **J**：导出 `CommunityData`；`TownMapSection` 的 `communities`/`onOpenCommunity` 由 `CommunityLite` 改 `CommunityData`（`cache.communities` 实为 `CommunityData[]`），消除 2667 不匹配。
- 校验：`esbuild production` 通过（104ms）；`tsc` 错误 **31 → 0**（仅 linter 对 `CommunityLite` 的 1 条陈旧缓存误报，该类型已全仓删除，非真实错误）。

## v1.0.25 (2026-07-12)

### D 批次（续）：36 处未使用声明清理（死代码 + 未用导入/类型）
- 删除未使用导入：`Modal`(obsidian)、`getThemeColor`(utils)、`calculateAgeScore/calculateObesityScore/calculateCompletenessScore` 中 4 个未用函数、`PAPER_NOISE/PAPER_BACKGROUND/PAPER_SHADOW/GRADIENT_COLORS/getColorBarStyle`(styles)、`RococoDivider`、`DARK_MACARON_COLORS`(macaron)。
- 删除未使用本地声明/死代码：`SIGNATURES`、`getThemeColors`、类型 `GrowthRecord/ResidentRelationship/ReferenceCount`、孤立 `useDarkMode` hook 及其 `isDark` 状态、派生值 `unreadMailCount`、4 个仅 setter 被用的状态值改为 `const [, setter]`（`mayorLogs/townNewsIndex/residentSquare/residentWishes`）、`hcMigrate`/`generateCacheWithRef`/`parts.forEach` 的未使用参数加 `_` 前缀。
- 删除 6 个大段死代码组件/函数：`StatCard`、`WarningCard`、`ResidentListRow`、`CommunityBlockRow`、`getNeighborMessage`、`getSimilarNeighbors`；以及仅被它们使用的 `Card` 组件（原仅 `StatCard`/`WarningCard` 依赖）。
- 修复自身引入的回归：删除 `isLoadingDelayedData` 状态后清理其唯一调用点 `setIsLoadingDelayedData(false)`。
- 校验：`esbuild production` 通过；`tsc` HINT（6133/6196 未使用声明）由 36 → **0**。
- 说明（非本次范围，未动）：文件仍含 31 个**原有 TS 类型错误**（`IHighlightBlocksPlugin` 缺 `editBlock`/`DataIO` 契约、`colors` 对象类型漂移、`healthScore`/`textMuted` 字段缺失等），esbuild 打包忽略、运行不受影响；如需根治需单独的类型修复批次。

## v1.0.24 (2026-07-12)

### B 批次：小镇居民视图接入 isMobile + 触摸目标放大 + FAB 避让
- 补 `isMobile` 链路：`HighlightsView.tsx:319` 挂载 `<HealthReportView>` 透传 `isMobile={isMobile}`；`HealthReportView` Props 增 `isMobile?: boolean`，组件签名解构 `isMobile = false`（桌面行为不变）。
- 移动端触摸目标放大（≥44px，呼应报告 P0#1）：社区筛选 chip（全部/老龄化/字数偏多/…9 项）、居民广场筛选 chip（全部/待助/优秀）、社区一览排序 chip（人口/心情/最近更新）、标签筛选 chip（社区页），移动端统一 `padding` 提至 8–9px×12–14px、`fontSize` 提至 13px。
- 底部固定提示（体检完成 toast，报告所指 FAB 等效元素）移动端避让底部安全区：`bottom` 改为 `calc(env(safe-area-inset-bottom,0px) + 20px)`。
- 说明：网格 `minmax(360px)` 溢出已在 A1（Phase 19）修；内联样式架构级 @media 改造属 P1 架构项，本轮未做；真机回归仍建议。

## v1.0.23 (2026-07-12)

### D 批次：TS 错误修复（真实崩溃隐患 + 社区类型漂移）
- 修复 `index.tsx` 三处「找不到名称」导致的 **运行时崩溃隐患**（此前被 esbuild 打包绕过，点击即报错）：
  - `generateGrowthDiary`：补 `generators` 导入（已在 generators.ts:496 导出、index.tsx:4186 使用）→ 修复「找不到名称 generateGrowthDiary」。
  - `setShowMailModal` → `setShowTownMail`：`onViewAllMessages` 回调错误引用不存在的 `setShowMailModal`，改为真实声明的 `setShowTownMail`（index.tsx:1364）→ 修复「查看全部消息」点击崩溃。
  - `setShowTrimConfirm`：精简按钮曾引用全仓**从未声明**的 `setShowTrimConfirm`（0 处定义）→ 该按钮为死代码，移除。
- 修复 `communityFilter` 联合类型漂移：`useState` 原仅声明 6 项，但筛选分支/按钮实际使用 9 项（缺 `字数偏少`/`有标签`/`无标签`）→ 扩为完整 9 项联合类型，与按钮数组（4698）及分支检查（4430–4446）一致。
- 验证：esbuild production 通过（main.js 1.1mb）。

## v1.0.22 (2026-07-12)

### 话术系统去硬编码（续）：居民评价/感谢反馈/邮局来信改为数据驱动
- `generators.ts` 三个硬编码模板函数改为**数据驱动**（用户授权「可以」后推进）：
  - `generateResidentComments`（居民今日评价）：语气基调由当日真实状态（`cache.excellentCount/population/overallHealth/agingCount/fatCount`）决定，内容叠加该居民**层级感知的真实标签活动**（`getTagActivities`），不再随机抽选硬编码文案。
  - `generateThankYouMessages`（感谢反馈）：引用居民真实标签活动与真实评分状态（3星 → 致谢评分；否则致谢关心），取消随机模板数组。
  - `generateTownMail`（邮局来信）+ `generateInitialTownMail`：新增 `tags` 参数，将居民真实标签活动（如「编程/前端」→"在工坊打磨代码（专攻前端）"）织入 `first_3star`/`became_star` 两封来信；五处调用均传入真实 `tags`。
- 引入 `getTagActivities`（来自 `utils/residentMessages`）到 `generators.ts`，统一话术标签体系，零新增硬编码。

## v1.0.21 (2026-07-12)

### 话术系统优化（数据驱动 + 标签层级）+ 补齐两处文档漏项
- **话术系统重构（去硬编码、基于真实标签数据）**：
  - 新增 `utils/tags.ts`：标签层级树 `buildTagHierarchy`（按 `/` 还原层级、跨居民去重计数）、学科徽章 `getSubjectBadge`（原 index.tsx 内联定义迁移至此，集中管理）、数据驱动学习路径 `suggestLearningPaths`、主导领域 `getDominantDomain`、标签层级工具 `getTagLeaf`/`getTagRoot`。小镇学院数据完全基于居民标签：每位居民可拥有多个标签（`tags: string[]`），标签有时存在层级（`编程/前端`）。
  - 学院折叠视图「学习路径推荐」由硬编码"深耕「X」"改为 `suggestLearningPaths` 生成——**利用标签层级**：①域内兄弟子标签被冷落→平衡建议（如「编程」下「后端」偏少）；②冷门一级领域→跨域拓展建议；③兜底主流域深耕。文案均引用真实标签名与真实人数。
  - 学院概况提示、兴趣覆盖提示、模块5 达成寄语，均改为引用真实「主导领域」（`getDominantDomain`）。
  - `residentMessages.ts` 的 `getTagActivities` 改为**层级感知**：精确匹配优先，否则取首段在精选表里找"主场景隐喻"并拼上叶子方向（如「编程/前端」→"在工坊打磨代码·专攻前端"），解决此前「编程/前端」仅落到泛化"专注于编程/前端"文案的硬编码问题；保留一级精选话术作兜底。
- **补齐设计文档两处漏项**：
  - 模块4 社区卡新增「社区动态摘要」一行（数据驱动：本周 +N 新居民 / M 搬离 / 整体心情偏低）。
  - 模块5 社区走访动态墙 `ActivityStream` 新增**事件类型筛选** chip（全部/新增/更新/评分/标签），事件补充 `type` 字段并按类型过滤。

## v1.0.20 (2026-07-12)

### 五大模块优化（二）：社区走访 / 小镇学院
- 继续推进《小镇居民视图-洛可可v2与五模块优化方案》五模块功能增强。
- **社区走访（模块5）**：弹窗头部升级为「社区门楣」横幅——`RococoMedallion` 圆形徽标（社区名首字）+ `RococoRibbon` 缎带写社区名，右侧新增导出名册按钮（复制 Markdown 名册到剪贴板，含序号/类别/心情/标签，带"已复制"反馈）；里程碑区块标题改为缎带，并新增达成寄语（`RococoWreath` 花环高亮，全达成则庆祝、否则给予期许）；居民列表新增按角色分组开关（优秀/待助/普通三类，`RococoRibbon` 分组标题）。
- **小镇学院（模块6）**：折叠视图「热门兴趣」纯文字 chip 升级为学科徽章（`getSubjectBadge` 彩色圆牌 + emoji，如 编程/写作/设计，模块级映射 + 模糊匹配兜底）；新增学习路径推荐（按热门领域占比进度条 + 覆盖率缺口建议）；新增领域趋势（对比近 30 天 vs 前 30 天各领域增量，向上绿/向下红/持平灰箭头 + 色点 + emoji）；学院荣誉墙新增解锁进度汇总（已点亮 X / 总数 枚勋章）。
- 新增模块级 `getSubjectBadge(name)` 辅助函数（emoji/主题色映射 + 关键词模糊匹配 + 哈希兜底色）；新增 state `residentGroupBy`(none/role)、`rosterCopied`。

## v1.0.19 (2026-07-12)

### 五大模块优化（一）：社区一览 / 居民广场 / 小镇足迹
- 按设计文档《小镇居民视图-洛可可v2与五模块优化方案》优先级推进五模块功能增强（用户「可以」授权）。
- **社区一览（模块4）**：社区卡升级为「社区门楣」——左侧 `RococoMedallion` 圆形徽标（社区名首字花环）+ `RococoRibbon` 缎带写社区名；平均心情改为 `RococoMedallion` 环形仪表（弧线进度+中心 emoji）替代纯数字进度条；统计用金边浮雕小徽章 `.hb-rococo-mini-badge`；新增**排序**（按人口/心情/最近更新）+ **2 列网格**（`repeat(auto-fill,minmax(360px,1fr))`）；社区列表已不含「无家可归的居民」（决策4）。
- **居民广场（模块3）**：无家可归者统一归口；新增**筛选**（全部/待助/优秀）+ **搜索框**（名/标签/内容）；名录改为滚动容器展示全部（去掉前 6 截断）；保留走访入口。
- **小镇足迹（模块7）**：时间轴升级为「宝石珠串轴」——金链竖线（珍珠渐变）+ 宝石圆点（按事件类型不同宝石色+高光）+ 里程碑花环高亮（`RococoWreath`）；保留简版（最近 8 条）。
- **装饰组件补全**：`RococoCard.tsx` 新增 `RococoWreath`（花环，空态/达成/里程碑高亮）与 `RococoDivider`（珍珠+卷草分隔线）两个 SVG 组件 + `.hb-rococo-mini-badge` 金边小徽章类。

## v1.0.18 (2026-07-11)

### 新功能
- 小镇居民视图新增统一 `ResidentCard` 居民卡片组件（洛可可 v2 基底），凸出五类居民差异：普通 `citizen` / 待助 `distressed`{需要关注·完整度缺陷+心情低落 · 心情低落 · 完整度缺陷} / 优秀 `excellent`{三星优质·档案完整 · 心情昂扬}。每类由 `RESIDENT_SUBTYPES` 令牌驱动不同顶部色条/胸像徽章描边/徽标配色，`classifyResidentSubType` 按 healthScore/hasDefect/userRating 自动分型
- 优秀居民细分：①评分 3 分且无完整度缺陷 → 「三星优质·档案完整」👑；②心情值较高 → 「心情昂扬」⭐；待助居民细分：完整度缺陷 📋 / 心情低落 😔 / 二者兼有=需要关注 ⚠️

### 样式
- 复用 `<RococoCard>` 视觉锚点统一新旧卡片：复式圆角画框（外层大圆角+内层细金描边）、顶部语义色条（C 形卷草替身）、右上→左下环境光晕、左上 1px 丝绸高光、hover 光泽/上浮、圆形浮雕胸像徽章、优秀卡四角卷草+奖牌
- 六处居民渲染点全部收敛到单一 `ResidentCard`，消除「两套皮肤」割裂：待助主面板、待助完整弹窗、优秀居民奖台、优秀完整榜单弹窗、居民广场紧凑名录、社区走访列表（后者按数据自动分派 citizen/distressed/excellent 三分型）
- 移动端减法版洛可可：`@media(max-width:768px)` 下去掉内层双线金边，仅保留顶部色条，靠「暖色渐变 + 右上→左下阴影」体现立体感；点击反馈用 `hb-resident-press` 关键帧模拟按压弯曲纸张的「翘起后回弹」

## v1.0.17 (2026-07-11)

### 样式
- 小镇居民视图全面洛可可风格统一：页面背景、气象站面板、总览统计卡、内部单卡、全部 12 个模态框、社区一览卡、需要帮助的居民卡、用户评分卡、心情指标卡、优秀居民榜均套用洛可画框/卷草/光晕/高光；通过把 `MACARON_COLORS` 调色板收敛为 `ROCOCO_COLORS` 令牌别名，所有引用 `colors.*` 的代码零改动即统一为黄褐洛可风格并随主题深浅自适应
- 暗色模式适配三大区域：居民档案全文档 50+ 处硬编码日间色值改为 Obsidian 主题变量（背景/文字/边框/洛可金边）；社区一览卡徽章与 5 类 chip 用 `darkColor()` 包裹提升暗色对比度；需要帮助的居民卡加深暗色底色、状态徽章与建议条改用语义令牌

### 修复
- 修复小镇居民视图「加载失败打不开」崩溃：render 期 `getTownNews` 直接访问 `cache.healthSnapshots.length` 在脏缓存/null 下抛错；新增 `normalizeCache` 归一化全部字段 + `createEmptyCache()` 空缓存常量 + `generateCache` 用 useMemo+try/catch 降级，任何算法函数在边界数据抛错时降级可打开而非白屏
- 修复 4 个洛可可子组件 `buildAddressBook is not defined` 运行时崩溃（esbuild 命名导入脆弱性）：改用 `import * as townUtils` 命名空间属性访问 + 空 Map 兜底
- 补全 `NeighborNetwork` 漏写的 `familyName()` 函数（原调用未定义标识符）

## v1.0.16 (2026-07-11)

### 新功能
- 新增「节庆日历」面板（第二阶段备选 ⑧）：纯规则派生周期性小镇活动——迎新茶会(每周一)、月光集市(每月十五)、优质居民表彰大会(每季度)、季度盘点日(每季度)、建镇周年庆(每年)；每个节日标注周期标签、下一次倒计时与动态副标题（本周新居民数 / 当前优质居民数 / 小镇人口）。纯展示、零数据源依赖，位于孪生居民之后。
- 新增「小镇编年史」面板（第二阶段备选 ⑦）：把 `healthSnapshots`(最近历次体检) + `deletedBlocks`(搬离记录，含告别语) + 建镇日(最早 createdAt) + 当前人口里程碑，归并为倒序叙事时间线（🏡奠基 / 🩺体检 / 👋离别 / 🌟当下），纵轴时间线 + 哑光金竖线 + 各类型描边色。无数据时显示引导文案。位于孪生居民之后、节庆日历之前。
- 两项均洛可风格，且严守「小镇视图不混复习」约束（只基于居民/社区派生，不引入 nextReview/fsrs*）。

### 优化
- 四功能阈值集中为 `ROLE_THRESHOLDS` 命名常量（便于微调）；「待助」判定新增「心情健康<50」维度，对齐设计文档「待助=健康低/完整度低/孤独」语义；互助沙龙撮合放宽（匹配对上限 12→16、每待助者推荐邻居 3→4）；待助角色文案同步打磨。

## v1.0.15 (2026-07-11)

### 新功能
- 新增「孪生居民」检测面板（对标 Readwise 等工具的重复检测）：自动找出内容高度雷同的居民对，辅助去重。位于邻里关系网之后，仅在检测到雷同内容时才显示，不占空位
- 每对孪生展示两名居民名 + 门牌地址 + 内容预览 + 相似度百分比徽章（≥90% 几乎一致 / ≥78% 高度相似 / 其余 疑似雷同），点击可进入居民档案，并给出「可考虑合并」提示
- 算法：字符 3-gram + Jaccard 相似度（阈值 0.62）；用 MinHash-LSH 倒排桶生成候选对，避免大仓库朴素 O(n²) 比较，高频签名桶自动跳过；逐块 shingle/签名按 content 签名增量缓存（对标引用计数按 mtime 缓存思路），content 未变则复用

### 样式
- 框架洛可（第二批）：优秀居民榜、心情指标、用户评分、需要帮助的居民 4 块外层升级为 `.hb-rococo-panel` 画框，画框内边距让内层浓色卡缩进、四周露出洛可金边与光晕形成「裱框」效果；内层语义色（奖项金卡、心情绿/蓝/紫、评分木牌、粉卡）100% 保留，零信息损失（优秀居民榜设 `overflow:visible` 保留溢出的星冠角标）

## v1.0.14 (2026-07-11)

### 样式
- 主视图旧区块外层容器统一洛可画框：新增 `.hb-rococo-panel` 类（洛可纸卡 + 哑光金边 + 右上→左下环境光晕 + 左上高光描边），将小镇总览(原 softBlue 蓝卡)、小镇足迹(原木色边框)、小镇学院(展开/折叠两态)、小镇工作台(原 softGreen 绿卡) 四块旧容器替换为统一画框
- 小镇足迹移除木色装饰条（上下棕色横条），虚线边框改为哑光金；其余旧区块内层语义色（心情绿/蓝/紫数据卡、奖项金卡、评分木牌、需要帮助粉卡、社区卡）全部保留，避免丢失信息色彩编码

## v1.0.13 (2026-07-11)

### 样式
- 主视图 section 标题统一为洛可金色衬线风格：新增 `.hb-rococo-section-title` class 与 `RococoSectionTitle` 组件，覆盖小镇气象站/总览/足迹/心情指标/优秀居民榜/社区一览/小镇学院/小镇工作台共 8 处，与洛可可四新功能视觉一致

## v1.0.12 (2026-07-11)

### 功能
- 小镇居民视图洛可可(Rococo)皮肤：新增 `RococoCard` 通用卡片（金色描边/内框/缎带装饰），统一四新功能视觉语言
- 小镇版图 `TownMapSection`：法式街区地图，按社区人口占比铺陈地块，显示占地百分比与平均健康，点击进入完整社区详情
- 居民群像 `ResidentPortraits`：按角色分型（新晋/稳健/活跃/资深/潜力/孤品）分组，顶部总分型总览条，成员胶囊可点开居民档案
- 互助沙龙 `MutualAidSection`：按需求方×供给方撮合互助对，展示需求方门牌与「沙龙邀约话术」
- 邻里关系网 `NeighborNetwork`：基于社区/共享标签聚类家族，优雅家族命名（如「香榭丽舍家族」），纽带说明
- 门牌编址 `doorplate`：居民档案与各区块复用确定性门牌（第X巷Y号），新增 `communityDistrictName` 街区名映射

### 修复
- 修复 `buildTownMap` 的 `blocks` 过滤 bug（原三元表达式优先级错误导致社区成员归类错乱）
- 修复小镇版图街区点击传参：改传原始 `CommunityData`，修复社区详情缺字段

### 重构
- 消除 `town.ts` 与 `doorplate.ts` 重复的街名表/哈希，统一复用 `communityDistrictName`
- 新增 `buildAddressBook` 一次性为全体居民算门牌，避免各胶囊反复排序

## v1.0.11 (2026-07-09)

### 功能
- 社区动态墙：社区详情页新增ActivityStream动态墙，展示社区内居民活动
- 成长路径推荐：居民档案新增基于标签树的成长路径推荐，提示可延伸的学习方向
- 社区目标与里程碑：社区详情页新增6个里程碑目标（初具规模、繁荣社区、心情舒畅、幸福社区、精英荟萃、活力四射），带进度条
- 学院荣誉墙：学院详情页新增6种荣誉勋章（领域探索者、领域专家、领域大师、博学家、通才、标签达人）
- 标签知识图谱：学院详情页新增SVG标签图谱可视化，中心放射状展示标签层级关系
- 需要帮助的居民行动建议：每张卡片新增基于数据的蓝色行动建议条
- 优秀居民榜上榜理由徽章：彩色徽章展示上榜理由（心情值、三星优质、被引次数、标签数）
- 小镇足迹时间轴：左侧垂直时间轴线+彩色节点，事件类型区分图标和颜色
- 日常事昨日对比：今日新增和今日心情显示与昨日的增减对比
- 今日寄语数据驱动：基于实时数据生成寄语内容
- 小镇工作台数据驱动建议：可交互的建议列表，带颜色标识和具体数据
- 话术系统重构：从随机硬编码改为数据驱动生成，基于block真实属性生成描述
- 社区居民列表增强：新增字数偏少、有标签、无标签筛选条件

### 修复
- 修复侧边栏视图崩溃问题（`Cannot convert undefined or null to object`），tagTree标签树空值保护
- 修复社区详情模态框无法查看居民问题（`overflow: hidden`导致居民列表被截断）
- 修复高亮块卡片按钮白色背景问题，CSS强制透明背景

### 样式
- 高亮块卡片头部按钮背景改为透明（`background: transparent !important`）
- 社区详情模态框改为`overflowY: auto`+`maxHeight: 90vh`，支持整体滚动

## v1.0.10 (2026-07-08)

### 功能
- 小镇动态优化：聚焦于用户今天的活动，新增今日汇总统计（创建/更新高亮块数量）
- 新增话术配置系统，集中管理社区和居民相关功能卡片的话术
- 话术系统包含居民话术（加入小镇、更新、添加标签、优质评价、复习、需要帮助、完成度提升）和社区话术（新居民、活跃、安静、优秀、需要关注、成长）
- 记忆森林健康度改为成熟度，采用正向激励权重计算（果实100、开花80、绿叶60、嫩芽40、黄叶25、落叶10）
- 社区列表卡片图标改为社区心情值对应的表情（😄😊🙂😐😕😔😢😭）
- 复习卡片模态框顶部颜色条改为顶部设计，确保对齐

### 修复
- 修复社区详情模态框底部撑破容器问题，添加正确的flex布局
- 修复需要帮助的居民列表卡片颜色偏白问题，改为牛皮纸黄褐色并美化
- 修复森林概览健康度显示异常问题，所有树不再显示相同的5%

### 样式
- 需要帮助的居民列表卡片改为牛皮纸黄褐色渐变背景，添加顶部健康度颜色条
- 复习卡片模态框顶部颜色条改为独立div，高度4px，宽度100%

## v1.0.9 (2026-07-08)

### 修复
- 修复居民档案模态框打开崩溃问题（`getThemeColor` 函数参数类型错误，传入空对象而非数组导致 `.find()` 失败）
- 修复居民档案话术生成错误，修正 `generateResidentMessage` 函数调用方式，创建 `buildMessageContext` 辅助函数正确构建消息上下文
- 修复多处透明背景问题，替换所有 `.tsx` 文件中的 `background: 'transparent'` 为纸质感背景

## v1.0.8 (2026-07-07)

### 修复
- 修复居民档案模态框打不开问题，将内联IIFE重构为独立ResidentDetailContent组件
- 修复多处透明背景问题（取消按钮、荣誉墙列表项、成长日记按钮、感谢反馈按钮、镇长日志按钮、导出小镇档案按钮、设置按钮）

### 重构
- 将居民档案模态框内联代码提取为独立ResidentDetailContent组件，提高可维护性

## v1.0.7 (2026-07-06)

### 功能
- 新增丰富的小镇居民话术系统，支持随机生成有意义的居民消息
- 话术系统包含时间活动、标签活动、季节消息、天气消息、问候语等动态内容
- 支持问题类话术（老龄化、内容过多、内容过少、档案不完整等）和成就类话术（受欢迎、优秀、进步、完整等）
- 支持40+种标签活动映射，涵盖编程、写作、设计、AI、机器学习等领域

### 样式
- 修复需要帮助的居民列表卡片与背景区分度不足问题，外层容器使用浅米色背景，卡片使用白色背景
- 修复社区列表居民卡片区分度问题，增强阴影和边框效果
- 增强CSS变量系统，支持暗色主题适配
- 优化居民档案模态窗样式，添加邮票和邮戳装饰

### 修复
- 修复暗色主题下背景色不兼容问题
- 修复居民档案弹窗显示异常问题
- 修复社区列表和需要帮助的居民列表白色刺眼问题

## v1.0.6 (2026-07-04)

### 修复
- 修复小镇学院详情弹窗背景透明问题，将兴趣技能树、社交圈、本周动态区域背景色改为固定纸质色
- 修复小镇学院主页面背景透明问题，改为米色纸质渐变背景
- 修复侧边栏视图崩溃问题（搜索栏区域div缺少闭合标签，列表区域多余闭合标签）
- 修复记忆森林复习卡片变量重名问题（isOverdue函数与内部变量冲突）
- 修复居民详细档案弹窗空值崩溃问题（content为undefined时的保护）

### 样式
- 统一使用固定纸质色（#fffbf5 ~ #fafafa）替代CSS变量背景，确保在各种主题下正常显示

## v1.0.5 (2026-07-04)

### 修复
- 修复记忆森林复习卡片点击崩溃问题
- 修复社区走访页面背景透明问题
- 修复居民详细档案弹窗空白问题

## v1.0.4 (2026-07-04)

### 修复
- 修复社区走访页面居民档案按钮点击无响应问题
- 修复弹窗层级问题，确保居民详情弹窗显示在最上层

## v1.0.3 (2026-07-04)

### 样式
- 为"需要帮助的居民"弹窗和"小镇学院"弹窗添加纸质化美化样式

## v1.0.2 (2026-07-04)

### 样式
- 小镇居民视图卡片美化 - 学院/帮助居民/优秀居民/日常事卡片优化

## v1.0.1 (2026-07-04)

### 修复
- 修复居民档案/社区走访模态框及小镇动态数据

## v0.9.9 (2026-07-04)

### 样式
- 小镇居民视图卡片美化 - 学院/帮助居民/优秀居民/日常事卡片优化

## v0.9.8 (2026-07-04)

### 样式
- 小镇居民视图卡片美化 - 社区概况/居民列表/日报/体检报告卡片优化

## v0.9.7 (2026-07-04)

### 样式
- 小镇居民视图按钮美化 - 筛选按钮/标签/搜索框/分页/建议按钮优化

## v0.9.6 (2026-07-04)

### 样式
- 小镇居民视图纸质感优化 - 模态框/抽屉/列表项/复习卡片添加纸质感