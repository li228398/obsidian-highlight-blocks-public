// 记忆森林视图 · 运行时样式注入（【纯补充】层，不重复定义 styles.css 已有的类）
// ────────────────────────────────────────────────────────────
// 背景：构建链路 esbuild `loader:{'.css':'empty'}` 会丢掉所有 .ts 里的 css import，
// 且 src/styles.css 已被压缩成单行巨型文件，直接按行编辑风险高。
// 但核查发现：记忆森林的"共享组件"样式（卡片/弹窗/网格/列表/护林员日志/果藏/成就/
// 树抽屉/永冻土…）**已经全部在 src/styles.css 中定义**，且带完整响应式媒体查询
// （768/600/480 + 触摸）。过去某轮误以为 styles.css 缺这些样式，于是在本文件里
// 重复定义了一批类（其中大量带 !important），运行时注入后覆盖了 styles.css 的精良
// 响应式设计，导致指标卡/生态概览/护林员日志等布局错乱。
//
// 因此本文件改为【纯补充】角色：
//   · 只注入 styles.css 不持有的内容：生态令牌(--hb-eco-*)、生态背景层(.hb-eco-*)、
//     外层容器(.memory-eco-view-container)、探索模式、自定义复习、每日上限、
//     复习卡片补充子集、以及从死文件移植的 4 个缺失类。
//   · 不再重复定义 styles.css 已有的类，避免 !important 互相覆盖。
// 幂等：重复调用只注入一次。

const STYLE_ID = 'hb-memory-eco-injected-styles'

const CSS = `
/* ═══════════ 设计令牌 + 生态风格层（仅本文件注入，src/styles.css 不持有） ═══════════
   设计方向：森林"生态"隐喻——笔记如树木、复习如落叶归根、成熟如年轮、关联如根脉。
   视觉 = 暖绿 + 木质 + 晨雾光，但不破坏现有深色模式与 FSRS 语义色（独立 --hb-eco-* 令牌）。 */
:root{
  --hb-eco-leaf:#5b9d5b;
  --hb-eco-leaf-deep:#3f7a45;
  --hb-eco-bark:#7a5a3a;
  --hb-eco-bark-deep:#5a3f28;
  --hb-eco-soil:#6b4f34;
  --hb-eco-mist:#cfe8d8;
  --hb-eco-glow:radial-gradient(120% 90% at 85% 8%, rgba(120,180,120,0.16) 0%, rgba(120,180,120,0) 55%);
  --hb-eco-ink:#2f4a32;
  --hb-eco-stem:#6f8f5a;
  --hb-eco-firefly:#d8e87a;
  --hb-eco-flower:#e98fb0;
  --hb-eco-frost:#7fc8d8;
  --hb-eco-divider: rgba(122,90,58,0.18);
}
.theme-dark{
  --hb-eco-leaf:#7cc47c;
  --hb-eco-leaf-deep:#4f9a5a;
  --hb-eco-bark:#8a6a48;
  --hb-eco-bark-deep:#5a3f28;
  --hb-eco-soil:#3a2c20;
  --hb-eco-mist:#16321f;
  --hb-eco-glow:radial-gradient(120% 90% at 85% 8%, rgba(90,150,90,0.18) 0%, rgba(90,150,90,0) 55%);
  --hb-eco-ink:#cfe9d2;
  --hb-eco-stem:#7e9e66;
  --hb-eco-firefly:#cfe87a;
  --hb-eco-flower:#e98fb0;
  --hb-eco-frost:#8fd6e8;
  --hb-eco-divider: rgba(199,178,148,0.22);
}

/* 背景层：晨雾光晕（右上）+ 底部土壤渐变，挂在根容器，不抢内容可读性 */
.hb-eco-bg{ position: relative; }
.hb-eco-bg::before{
  content:""; position: absolute; inset: 0; pointer-events: none; z-index: 0;
  background-image: var(--hb-eco-glow);
}
.hb-eco-bg::after{
  content:""; position: absolute; left: 0; right: 0; bottom: 0; height: 38vh; pointer-events: none; z-index: 0;
  background: linear-gradient(180deg, transparent 0%, rgba(107,79,52,0.05) 60%, rgba(107,79,52,0.11) 100%);
}
/* 让卡片等内容浮于背景层之上 */
.hb-eco-bg > *{ position: relative; z-index: 1; }

/* 卡片装饰锚点（挂 SVG 角饰）。
   注意：overflow 必须 visible —— 角饰 SVG 本身定位在卡片内边距(如 bottom/right:8px)，
   绝不会溢出卡片；而 overflow:hidden 会在卡片高度被意外压扁时把正文内容裁掉，
   表现为「整块塌成横向细条、标题不可见」。改为 visible 后内容永不因塌缩丢失。 */
.hb-eco-corner-host{ position: relative; overflow: visible; }

/* 卡片木质晨雾感叠加（不动原 border/background，仅右上角泛绿光） */
.hb-eco-card-tint{ position: relative; }
.hb-eco-card-tint::before{
  content:""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: 0;
  background-image: var(--hb-eco-glow); opacity: .8;
}
.hb-eco-card-tint > *{ position: relative; z-index: 1; }

/* 逾期/落叶堆：底部土壤底纹（呼应"落叶归根"） */
.hb-eco-card-soil::after{
  content:""; position: absolute; left: 0; right: 0; bottom: 0; height: 44%; border-radius: inherit; pointer-events: none; z-index: 0;
  background: linear-gradient(180deg, transparent 0%, rgba(107,79,52,0.09) 70%, rgba(107,79,52,0.16) 100%);
}

/* 角饰统一类（供移动端媒体查询收缩） */
.hb-eco-card-corner{ transition: opacity .2s ease; }

/* 移动端减法版：背景层减弱、角饰缩小，不抢占窄屏空间 */
@media (max-width: 768px){
  .hb-eco-bg::after{ height: 26vh; opacity: .7; }
  .hb-eco-card-corner{ transform: scale(.82); transform-origin: bottom right; opacity: .42; }
}

/* ═══════════ 根容器兜底（仅 inject 持有；src/styles.css 不含此外层容器） ═══════════
   复现路径：Obsidian ItemView → containerEl.children[1] → memory-eco-view-container → hb-memory-eco-container
   根因：memory-eco-view-container 仅 inline height:100% 但缺少 CSS 显式声明 + flex 布局，
   导致子元素 height:100% 解析为 auto → 在窄视口/小窗格下"塌成一条线"。
   修复：补 display:flex + flex-direction:column + height:100% + overflow 处理（不 clip position:fixed 子元素）。 */
.memory-eco-view-container{
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;
}
/* 补充：让内容容器在 flex 父级中正确占满并可滚动（双保险：即使父级未滚动，自身也能滚，
   避免卡片因高度链未传透而塌缩成细条）。padding/gap/响应式交给 src/styles.css。 */
.hb-memory-eco-container{
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
}

/* ═══════════ 弹窗 z-index 兜底（防止被 Obsidian 视图层叠上下文压制，保留 intentional 覆盖） ═══════════ */
.hb-memory-modal-backdrop { z-index: 9999 !important; }
.hb-tree-drawer-backdrop { z-index: 9998 !important; }
.hb-achievements-overlay { z-index: 9997 !important; }
.hb-memory-feedback { z-index: 10000 !important; }

/* ═══════════ 自定义复习面板 .hb-custom-study-*（src/styles.css 未定义） ═══════════ */
.hb-custom-study-panel {
  margin: 12px 16px 0;
  padding: 14px 16px;
  border: 1px solid var(--background-modifier-border);
  border-radius: 10px;
  background: var(--background-secondary);
}
.hb-custom-study-header {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 14px; font-weight: 600; margin-bottom: 12px;
}
.hb-custom-study-section { margin-bottom: 14px; }
.hb-custom-study-label { font-size: 12px; color: var(--text-muted); margin-bottom: 6px; }
.hb-custom-study-tags { display: flex; flex-wrap: wrap; gap: 6px; max-height: 120px; overflow-y: auto; }
.hb-custom-study-tag {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 3px 8px; border-radius: 14px; font-size: 12px;
  border: 1px solid var(--background-modifier-border); cursor: pointer; user-select: none;
}
.hb-custom-study-tag.active { background: rgba(6,182,212,0.15); border-color: #06b6d4; color: #06b6d4; }
.hb-custom-study-select {
  width: 100%; padding: 6px 8px; border-radius: 6px;
  border: 1px solid var(--background-modifier-border);
  background: var(--background-primary); color: var(--text-normal); font-size: 13px;
}
.hb-custom-study-days { display: flex; align-items: center; gap: 10px; }
.hb-custom-study-days input[type="range"] { flex: 1; }
.hb-custom-study-days-value { font-size: 12px; font-weight: 600; min-width: 72px; text-align: right; }
.hb-custom-study-hint { font-size: 11px; color: var(--text-faint); margin-top: 4px; }
.hb-custom-study-start {
  width: 100%; padding: 10px; border: none; border-radius: 8px;
  background: var(--color-accent); color: white; font-size: 14px; font-weight: 600; cursor: pointer;
}
.hb-custom-study-start:disabled { opacity: 0.5; cursor: not-allowed; }
.hb-custom-study-fav {
  display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--text-normal);
  background: var(--background-secondary); border: 1px solid var(--background-modifier-border);
  border-radius: 8px; padding: 8px 10px; cursor: pointer; line-height: 1.4;
}
.hb-custom-study-fav input { margin-top: 2px; }
.hb-custom-study-presets { display: flex; flex-wrap: wrap; gap: 8px; }
.hb-custom-study-preset {
  display: flex; align-items: center; gap: 4px;
  border: 1px solid var(--background-modifier-border); border-radius: 7px; overflow: hidden;
  background: var(--background-secondary);
}
.hb-custom-study-preset-load {
  border: none; background: transparent; color: var(--text-normal);
  padding: 5px 10px; font-size: 12px; cursor: pointer; max-width: 160px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.hb-custom-study-preset-load:hover { color: var(--color-accent); }
.hb-custom-study-preset-del {
  border: none; border-left: 1px solid var(--background-modifier-border);
  background: transparent; color: var(--text-muted); padding: 5px 8px; cursor: pointer; font-size: 11px;
}
.hb-custom-study-preset-del:hover { color: #ef4444; }
.hb-custom-study-save { display: flex; gap: 8px; align-items: center; }
.hb-custom-study-preset-name {
  flex: 1; padding: 8px 10px; border: 1px solid var(--background-modifier-border);
  border-radius: 7px; background: var(--background-primary); color: var(--text-normal); font-size: 12px;
}
.hb-custom-study-save-btn {
  white-space: nowrap; padding: 8px 12px; border: 1px solid var(--color-accent);
  border-radius: 7px; background: transparent; color: var(--color-accent); font-size: 12px; cursor: pointer;
}
.hb-custom-study-save-btn:disabled { opacity: 0.5; cursor: not-allowed; }


/* ═══════════ 每日上限面板 .hb-daily-limit-*（src/styles.css 未定义） ═══════════ */
.hb-daily-limit-panel {
  margin: 12px 16px 0; padding: 14px 16px;
  border: 1px solid var(--background-modifier-border); border-radius: 10px;
  background: var(--background-secondary);
}
.hb-daily-limit-header {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 14px; font-weight: 600; margin-bottom: 10px;
}
.hb-daily-limit-usage {
  font-size: 12px; color: var(--text-muted); margin-bottom: 12px;
  padding: 6px 8px; border-radius: 6px; background: var(--background-primary);
}
.hb-daily-limit-section { margin-bottom: 14px; }
.hb-daily-limit-label { font-size: 12px; color: var(--text-muted); margin-bottom: 6px; }
.hb-daily-limit-slider { display: flex; align-items: center; gap: 10px; }
.hb-daily-limit-slider input[type="range"] { flex: 1; }
.hb-daily-limit-value { font-size: 12px; font-weight: 600; min-width: 56px; text-align: right; }
.hb-daily-limit-hint { font-size: 11px; color: var(--text-faint); }

/* ═══════════ 🧭 探索模式（好奇心回路，青蓝/星空紫，与森林绿区分） ═══════════ */
/* 入口按钮微光 */
.hb-memory-explore-entry { box-shadow: 0 2px 8px rgba(99,102,241,0.25); transition: all .15s ease; }
.hb-memory-explore-entry:hover { transform: translateY(-1px); box-shadow: 0 4px 14px rgba(99,102,241,0.4); }

/* 种子选择弹窗 */
.hb-memory-explore-picker {
  width: min(440px, 92vw); background: var(--background-primary);
  border: 1px solid var(--background-modifier-border); border-radius: 16px;
  padding: 18px 20px; box-shadow: 0 12px 40px rgba(0,0,0,0.25);
  border-top: 3px solid #6366f1;
}
.hb-memory-explore-picker-header { display: flex; align-items: center; justify-content: space-between; }
.hb-memory-explore-picker-title { font-size: 16px; font-weight: 700; color: var(--text-normal); }
.hb-memory-explore-picker-sub { font-size: 12px; color: var(--text-muted); margin: 4px 0 14px; }
.hb-memory-explore-picker-sub b { color: #06b6d4; }
.hb-memory-explore-seed-list { display: flex; flex-direction: column; gap: 10px; }
.hb-memory-explore-seed {
  display: flex; align-items: center; gap: 12px; text-align: left; width: 100%;
  padding: 12px 14px; border-radius: 12px; cursor: pointer;
  border: 1px solid var(--background-modifier-border);
  background: linear-gradient(135deg, rgba(99,102,241,0.06), rgba(6,182,212,0.04));
  transition: all .15s ease;
}
.hb-memory-explore-seed:hover {
  border-color: #6366f1; transform: translateY(-2px);
  box-shadow: 0 6px 18px rgba(99,102,241,0.18);
  background: linear-gradient(135deg, rgba(99,102,241,0.12), rgba(6,182,212,0.08));
}
/* 今日推荐（智能种子）琥珀色强调，与另三种区分 */
.hb-memory-explore-seed:first-child {
  border-color: rgba(245,158,11,0.5);
  background: linear-gradient(135deg, rgba(245,158,11,0.14), rgba(99,102,241,0.06));
}
.hb-memory-explore-seed:first-child:hover {
  border-color: #f59e0b;
  background: linear-gradient(135deg, rgba(245,158,11,0.22), rgba(99,102,241,0.1));
  box-shadow: 0 6px 18px rgba(245,158,11,0.22);
}
.hb-memory-explore-seed-icon { font-size: 26px; flex-shrink: 0; }
.hb-memory-explore-seed-text { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.hb-memory-explore-seed-title { font-size: 14px; font-weight: 700; color: var(--text-normal); }
.hb-memory-explore-seed-desc { font-size: 12px; color: var(--text-muted); line-height: 1.4; }
.hb-memory-explore-seed-arrow { color: #6366f1; font-size: 16px; font-weight: 700; }

/* 探索横幅（不占配额提示） */
.hb-memory-explore-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-bottom: 10px; padding: 6px 12px; border-radius: 999px;
  background: linear-gradient(90deg, rgba(99,102,241,0.14), rgba(6,182,212,0.08));
  border: 1px solid rgba(99,102,241,0.25);
}
.hb-memory-explore-badge { font-size: 12px; font-weight: 600; color: #6366f1; }
.theme-dark .hb-memory-explore-badge { color: #a5b4fc; }
.hb-memory-explore-progress { font-size: 12px; color: var(--text-muted); font-weight: 600; }

/* 谜面态（揭晓前） */
.hb-memory-explore-riddle {
  display: flex; flex-direction: column; align-items: center; gap: 12px;
  padding: 24px 16px; text-align: center;
}
.hb-memory-explore-riddle-icon { font-size: 40px; opacity: .9; }
.hb-memory-explore-prompt {
  font-size: 15px; font-weight: 600; color: var(--text-normal); line-height: 1.6;
  max-width: 340px;
}
.hb-memory-explore-riddle-origin { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.hb-memory-explore-reveal-btn {
  margin-top: 6px; padding: 8px 24px; border-radius: 999px; cursor: pointer;
  border: none; color: white; font-size: 14px; font-weight: 700;
  background: linear-gradient(135deg, #6366f1, #06b6d4);
  box-shadow: 0 4px 14px rgba(99,102,241,0.35); transition: all .15s ease;
}
.hb-memory-explore-reveal-btn:hover { transform: translateY(-2px); box-shadow: 0 6px 20px rgba(99,102,241,0.5); }

/* 主动回忆（「先回忆后揭晓」设置开启时的普通复习卡遮面态，2026-11-16）
   —— 只露标题 / 来源 / 字数，正文与评分按钮都不给：看见了就会去点，主动回忆就白做了。 */
.hb-memory-recall-mask {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  padding: 26px 16px; text-align: center; cursor: pointer;
  border-radius: 10px; background: var(--background-secondary);
}
.hb-memory-recall-mask:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: 2px; }
.hb-memory-recall-mask-icon { font-size: 34px; opacity: .9; }
.hb-memory-recall-mask-title { font-size: 15px; font-weight: 600; color: var(--text-normal); line-height: 1.5; }
.hb-memory-recall-mask-hint { font-size: 12px; color: var(--text-muted); }
.hb-memory-recall-reveal {
  margin-top: 4px; padding: 8px 22px; border-radius: 999px; cursor: pointer;
  border: none; color: white; font-size: 14px; font-weight: 700;
  background: linear-gradient(135deg, #22c55e, #06b6d4);
  box-shadow: 0 4px 14px rgba(34,197,94,0.3); transition: all .15s ease;
}
.hb-memory-recall-reveal:hover { transform: translateY(-1px); box-shadow: 0 6px 18px rgba(34,197,94,0.42); }

/* 复习屏「本轮进度」一行（单卡复习用；批量屏的进度在顶部细行） */
.hb-memory-review-round {
  margin: 10px 0 4px; font-size: 12px; color: var(--text-muted);
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
}

/* ═══════════ 复习卡片补充样式（仅本文件持有的子集；其余 review-* 已在 styles.css） ═══════════ */
.hb-memory-search-card { margin-bottom: 14px; }

/* 复习卡片：来源 + 字数 + 成长进度 */
.hb-memory-review-origin {
  display: flex; flex-wrap: wrap; gap: 10px; margin: 10px 0 4px;
  padding: 8px 12px; border-radius: 8px; background: var(--background-secondary);
}
.hb-memory-review-origin-item {
  font-size: 12px; color: var(--text-muted);
  display: inline-flex; align-items: center; gap: 3px;
  max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* 成长进度（正向激励高亮为绿色，强化培育感/成就感） */
.hb-memory-review-growth .hb-memory-review-meta-value { color: #16a34a; font-weight: 700; }

/* 困难卡(leech)徽标 + 暂缓/恢复按钮（styles.css 未含，从死文件移植补充） */
.hb-memory-review-leech {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(245, 158, 11, 0.15);
  color: #f59e0b;
  border: 1px solid rgba(245, 158, 11, 0.35);
}
.hb-memory-review-leech-control { margin-top: 4px; }
.hb-memory-review-leech-btn {
  font-size: 12px; padding: 4px 12px; border-radius: 999px; cursor: pointer;
  border: 1px solid rgba(245, 158, 11, 0.4);
  background: rgba(245, 158, 11, 0.12); color: #f59e0b; transition: all .15s ease;
}
.hb-memory-review-leech-btn:hover { background: rgba(245, 158, 11, 0.22); transform: translateY(-1px); }

.hb-memory-review-interval-preview { font-size: 11px; color: var(--text-muted); }

/* ═══════════ 复习弹窗额外补充样式（styles.css 未含） ═══════════ */
.hb-memory-review-daily {
  display: block; margin-top: 2px;
  font-size: 11px; font-weight: 600; color: var(--text-muted);
}
.hb-memory-review-capnotice {
  margin: 0 16px; padding: 8px 10px; border-radius: 6px; font-size: 12px;
  background: rgba(245,158,11,0.12); color: #f59e0b;
  border: 1px solid rgba(245,158,11,0.3);
}
.hb-memory-review-learning {
  display: inline-block; margin-left: 6px;
  font-size: 11px; font-weight: 600; color: #06b6d4;
}
/* §14.3 顺序可解释：这一张在「今天的复习」主队列里的档位（悬停给出完整理由）。
   配色一律走主题令牌，不写死底色 —— 亮/暗主题下都要能读（曾因写死深藏青栽过）。 */
.hb-memory-review-tier {
  display: inline-block; margin-left: 6px;
  padding: 1px 6px; border-radius: 6px;
  font-size: 11px; font-weight: 600;
  color: var(--text-normal);
  background: var(--background-modifier-hover);
  border: 1px solid var(--background-modifier-border);
}

/* ═══════════ 移植自死文件 src/components/MemoryEcoView/styles.css ═══════════
   esbuild 的 loader:{'.css':'empty'} 不会打包该文件，故这些类在构建产物里零样式，
   必须在此注入，否则对应 DOM 为裸 div。 */
.hb-memory-modal-header-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
}
.hb-ranger-log-section { display: flex; flex-direction: column; gap: 12px; margin-bottom: 12px; }

/* 今日复习聚合面板（新增）：推荐顺序 / 推荐方案 / 质量评价 / 一键连续复习 */
.hb-ranger-log-rank {
  flex: 0 0 auto;
  min-width: 20px; height: 20px; line-height: 20px; text-align: center;
  font-size: 11px; font-weight: 700; color: var(--text-muted);
  background: var(--background-modifier-hover); border-radius: 999px;
}
.hb-ranger-log-recommend {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px;
}
.hb-ranger-log-plan {
  font-size: 11px; color: var(--text-muted);
  background: rgba(22,163,74,0.08); border: 1px solid rgba(22,163,74,0.18);
  padding: 0 6px; border-radius: 999px; white-space: nowrap;
}
.hb-ranger-log-quality {
  font-size: 11px; font-weight: 700; padding: 0 6px; border-radius: 999px;
  background: var(--background-modifier-hover);
}
.hb-ranger-log-batch {
  background: var(--color-accent); color: var(--text-on-accent);
  border: none; border-radius: 4px; padding: 3px 10px; font-size: 11px;
  font-weight: 600; cursor: pointer; white-space: nowrap;
}
.hb-ranger-log-batch:hover { filter: brightness(1.05); }

/* 护林员日志：按到期 / 按算法 模式切换 */
.hb-ranger-log-mode { display: inline-flex; gap: 4px; margin-left: 8px; }
.hb-ranger-log-mode-btn {
  border: 1px solid var(--background-modifier-border);
  background: var(--background-secondary);
  color: var(--text-muted);
  border-radius: 4px; padding: 3px 8px; font-size: 11px;
  font-weight: 600; cursor: pointer; white-space: nowrap;
}
.hb-ranger-log-mode-btn.active {
  background: var(--color-accent); color: var(--text-on-accent);
  border-color: var(--color-accent);
}
.hb-ranger-log-hint {
  margin-top: 6px; font-size: 11px; color: var(--text-muted); line-height: 1.5;
}

/* ═══════════ 森林瞭望台 · 森林气温 + 活跃情况 + 推荐节奏 + 负载仪表盘 + 智能队列 ═══════════ */
/* 森林气温（温度计） */
.hb-obs-temp {
  margin: 12px 16px 0; padding: 12px 14px;
  border: 1px solid var(--background-modifier-border); border-radius: 10px;
  background: rgba(139, 115, 85, 0.04);
}
.hb-obs-temp-head { display: flex; align-items: center; justify-content: space-between; }
.hb-obs-temp-title { font-size: 13px; font-weight: 700; color: var(--text-normal); }
.hb-obs-temp-band { font-size: 13px; font-weight: 700; }
.hb-obs-temp-gauge {
  position: relative; height: 10px; margin: 10px 0 8px; border-radius: 999px;
  background: linear-gradient(90deg, #3b82f6 0%, #60a5fa 20%, #22c55e 50%, #f59e0b 75%, #ef4444 100%);
  overflow: visible;
}
.hb-obs-temp-marker {
  position: absolute; top: -3px; width: 3px; height: 16px; border-radius: 2px;
  background: var(--text-normal); transform: translateX(-50%); box-shadow: 0 0 0 2px var(--background-primary);
}
.hb-obs-temp-meta { display: flex; align-items: baseline; gap: 8px; }
.hb-obs-temp-value { font-size: 20px; font-weight: 800; color: var(--text-normal); }
.hb-obs-temp-driver { font-size: 11px; color: var(--text-muted); }

/* 复习活跃情况 */
.hb-obs-activity { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.hb-obs-act-card {
  padding: 8px 10px; border-radius: 8px; background: var(--background-modifier-hover);
  text-align: center;
}
.hb-obs-act-label { font-size: 11px; color: var(--text-muted); }
.hb-obs-act-value { font-size: 16px; font-weight: 700; color: var(--text-normal); margin-top: 2px; }

/* 概览 4 数字（瞭望台首屏）：与「森林气温」同宽，复用上面那套卡片样式 */
.hb-obs-summary { margin: 12px 16px 0; }
/* 手机上 4 列会把数字挤成两行，改 2×2（「复习活跃情况」区块同享这条） */
@media (max-width: 768px) { .hb-obs-activity { grid-template-columns: repeat(2, 1fr); } }

/* 推荐复习节奏 */
.hb-obs-pace {
  font-size: 12px; color: var(--text-muted); line-height: 1.6;
  background: rgba(34, 197, 94, 0.06); border: 1px solid rgba(34, 197, 94, 0.15);
  border-radius: 8px; padding: 8px 10px;
}
.hb-obs-pace b { color: var(--text-normal); }

/* 负载预测仪表盘 */
.hb-obs-loadbars { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
.hb-obs-loadbar { display: flex; align-items: center; gap: 8px; }
.hb-obs-loadbar-label { flex: 0 0 36px; font-size: 11px; color: var(--text-muted); text-align: right; }
.hb-obs-loadbar-track {
  flex: 1; height: 12px; border-radius: 999px; background: var(--background-modifier-hover); overflow: hidden;
}
.hb-obs-loadbar-fill { height: 100%; border-radius: 999px; transition: width .2s; }
.hb-obs-loadbar-count { flex: 0 0 auto; font-size: 11px; font-weight: 700; min-width: 28px; }

/* 遗忘风险 + 智能队列 */
.hb-obs-risk {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12px; color: var(--text-muted); padding: 8px 10px;
  border: 1px solid; border-radius: 8px; margin-bottom: 8px;
}
.hb-obs-queue { display: flex; flex-direction: column; gap: 8px; }
.hb-obs-queue-card {
  display: flex; align-items: center; gap: 10px; padding: 8px 10px;
  border: 1px solid var(--background-modifier-border); border-radius: 8px;
  background: var(--background-secondary);
}
.hb-obs-queue-icon { font-size: 20px; flex: 0 0 auto; }
.hb-obs-queue-body { flex: 1; min-width: 0; }
.hb-obs-queue-title { font-size: 13px; font-weight: 700; color: var(--text-normal); }
.hb-obs-queue-desc { font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-obs-queue-btn {
  flex: 0 0 auto; background: var(--color-accent); color: var(--text-on-accent);
  border: none; border-radius: 6px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
}
.hb-obs-queue-btn:hover { filter: brightness(1.05); }

/* 最近复习记录：可点击进入复习 */
.hb-obs-recent-item { transition: background .12s, box-shadow .12s; }
.hb-obs-recent-item:hover { background: var(--background-modifier-hover); box-shadow: 0 0 0 1px var(--color-accent); }

/* ═══════════ 养分管理卡片 ═══════════ */
.hb-nutrient-board { display: flex; align-items: center; gap: 16px; margin: 10px 16px; }
.hb-nutrient-big { font-size: 34px; font-weight: 800; line-height: 1; min-width: 64px; text-align: center; }
.hb-nutrient-bar-wrap { flex: 1; }
.hb-nutrient-bar {
  height: 12px; border-radius: 999px; background: var(--background-modifier-hover); overflow: hidden;
}
.hb-nutrient-fill { height: 100%; border-radius: 999px; transition: width .2s; }
.hb-nutrient-bar-label { font-size: 11px; color: var(--text-muted); margin-top: 4px; }
.hb-nutrient-flows { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 16px 10px; }
.hb-nutrient-flow {
  padding: 8px 10px; border-radius: 8px; border: 1px solid var(--background-modifier-border);
}
.hb-nutrient-flow-title { font-size: 12px; font-weight: 700; margin-bottom: 4px; }
.hb-nutrient-flow-item { font-size: 11px; color: var(--text-muted); line-height: 1.7; }
.hb-nutrient-in .hb-nutrient-flow-title { color: #22c55e; }
.hb-nutrient-out .hb-nutrient-flow-title { color: #f59e0b; }

/* ═══════════ 复习弹窗「分类标签」补充（替代顶部颜色线） ═══════════
   复习弹窗不再用顶部 4px 颜色线，改用「落叶/新叶/果实…」分类标签呈现卡片归属，
   故原 .hb-memory-modal-header-color-bar 已删除。这里只补分类 chip 的样式。 */
.hb-memory-review-category {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 700;
  border: 1px solid currentColor;
  line-height: 1.35; white-space: nowrap;
}

/* ═══════════ 批量复习养分动画 ═══════════ */
/* 养分漂浮动画：从按钮区向上飘出 */
.hb-nutrient-toast {
  position: absolute; top: -8px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 6px;
  padding: 4px 12px; border-radius: 999px;
  background: rgba(34,197,94,0.15); border: 1px solid rgba(34,197,94,0.35);
  pointer-events: none; z-index: 20;
  animation: hb-nutrient-float 1.4s ease-out forwards;
}
@keyframes hb-nutrient-float {
  0%   { opacity: 1; transform: translate(-50%, 0); }
  60%  { opacity: 0.8; transform: translate(-50%, -18px); }
  100% { opacity: 0; transform: translate(-50%, -32px); }
}
.hb-nutrient-toast-text {
  font-size: 14px; font-weight: 800; color: #22c55e; line-height: 1;
}
.hb-nutrient-toast-combo {
  font-size: 11px; font-weight: 600; color: #ef4444; line-height: 1;
}

/* 养分连击徽标呼吸动画 */
.hb-nutrient-combo-badge {
  animation: hb-combo-pulse 2s ease infinite;
}
@keyframes hb-combo-pulse {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.08); }
}

/* 养分里程碑脉冲动画 */
@keyframes nutrientPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(234,179,8,0.3); }
  50%      { box-shadow: 0 0 12px 4px rgba(234,179,8,0.15); }
}

/* ═══════════ 冻土区 · 解冻融化动画 + 临近冻结呼吸警告（温和，不闪烁） ═══════════
   解冻时卡片先播放融化（收缩+淡出+轻微模糊），420ms 后才真正从数据移除，对应 PermafrostZone 的 meltingId。 */
.hb-permafrost-melting {
  animation: hb-permafrost-melt 0.42s ease forwards;
  pointer-events: none;
}
@keyframes hb-permafrost-melt {
  0%   { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
  100% { opacity: 0; transform: translateY(-6px) scale(0.96); filter: blur(1.5px); }
}
/* 距永久冻结仅剩 ≤14 天 的浅/中层冰叶：呼吸脉冲边框，提示紧迫但不惊吓 */
.hb-permafrost-near-freeze {
  animation: hb-permafrost-pulse 2s ease-in-out infinite;
}
@keyframes hb-permafrost-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); }
  50%      { box-shadow: 0 0 0 2px rgba(239,68,68,0.35); }
}

/* ═══════════ 质量评价增强：趋势图 + 下钻面板 + 手动校正（新增类，styles.css 不持有） ═══════════ */
.hb-obs-section-subtitle { font-size: 12px; font-weight: 600; color: var(--text-muted); margin: 10px 0 6px; }
.hb-obs-trend { margin-top: 10px; padding: 8px 10px; border: 1px solid var(--background-modifier-border); border-radius: 8px; background: rgba(34,197,94,0.04); }
.hb-obs-trend-chart { display: flex; align-items: flex-end; gap: 8px; height: 74px; padding: 4px 0; }
.hb-obs-trend-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; gap: 2px; }
.hb-obs-trend-bar { width: 60%; border-radius: 3px 3px 0 0; min-height: 2px; }
.hb-obs-trend-label { font-size: 10px; color: var(--text-muted); }
.hb-obs-drill { margin-top: 10px; border: 1px solid var(--background-modifier-border); border-radius: 8px; padding: 8px 10px; background: var(--background-secondary); }
.hb-obs-drill-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 700; margin-bottom: 8px; }
.hb-obs-drill-row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid var(--hb-eco-divider); }
.hb-obs-drill-row:first-of-type { border-top: none; }
.hb-obs-drill-title { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; color: var(--text-normal); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-obs-drill-meta { flex: 0 0 auto; font-size: 10px; color: var(--text-muted); white-space: nowrap; }
.hb-obs-drill-correction { flex: 0 0 auto; display: inline-flex; gap: 4px; }
.hb-obs-drill-correction .hb-obs-quality-btn { padding: 2px 7px; font-size: 11px; }
/* ═══════════ 模块卡片折叠（移动端友好，点击区 ≥44px） ═══════════ */
.hb-collapsible-head {
  cursor: pointer;
  user-select: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
/* 折叠头现在是 role="button" + tabIndex=0（键盘可达），所以必须有看得见的焦点环 ——
   否则键盘用户 Tab 到这儿时完全不知道焦点在哪。用 :focus-visible 只在键盘操作时显示。 */
.hb-collapsible-head:focus-visible {
  outline: 2px solid var(--text-accent);
  outline-offset: 2px;
  border-radius: 4px;
}
.hb-collapsible-chevron {
  font-size: 12px;
  color: var(--text-muted);
  transition: transform 0.15s ease;
  flex: 0 0 auto;
}
.hb-obs-section.hb-collapsed > *:not(.hb-obs-section-title) {
  display: none;
}
@media (max-width: 768px) {
  .hb-collapsible-head {
    min-height: 44px;
    padding-top: 10px;
    padding-bottom: 10px;
  }
  .hb-collapsible-chevron {
    font-size: 14px;
    min-width: 30px;
    text-align: center;
  }
}
/* ═══════════ 冻土区 · 苔原中间态区域（新增类，styles.css 不持有） ═══════════
   苔原：冻土解冻后的中间态卡片集合；每张卡标注其来源冻土层，需复习一次才回归正常。 */
.hb-tundra-section { margin-top: 8px; }
.hb-tundra-section > .hb-permafrost-layer-header {
  background: linear-gradient(90deg, rgba(56,189,248,0.14), rgba(56,189,248,0.03));
}
/* 冻土层头部横向排布（避免竖向把卡片头拉高）+ 苔原/冻土分隔线 */
.hb-permafrost-layer-header {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 10px;
  flex-wrap: wrap;
}
.hb-permafrost-layer-title {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  flex-wrap: wrap !important;
  gap: 8px;
}
.hb-permafrost-layer-desc { opacity: 0.82; }
.hb-permafrost-expand-icon { flex: 0 0 auto !important; order: 2; }
.hb-permafrost-zone-divider {
  height: 0;
  margin: 14px 4px;
  border-top: 2px dashed rgba(148,163,184,0.55);
}
.hb-tundra-block {
  background: rgba(56,189,248,0.07);
  border: 1px solid rgba(56,189,248,0.28);
}
.hb-tundra-source {
  font-weight: 700;
  font-size: 12px;
}
.hb-tundra-empty-icon { color: #38bdf8; }

/* 冻土容器/冻土块：**仅暗色主题**的深色友好配色（覆盖 styles.css 的近白背景）。
   ⚠️ 2026-10-16 修：原先这些规则**没有加 body.theme-dark 前缀**，等于把冻土块、
   统计徽章、生态状态条、苔原复习卡在**亮色主题**下也刷成了深藏青
   （rgba(15,23,42,.72)），而文字是 var(--text-normal)（亮色下是深色）→ 深底深字，
   用户原话"冻土区亮色主题下有的颜色太深了，里边的文字看不见"。
   教训：凡是"某个主题专属"的覆盖，选择器必须带主题类，别靠 !important 硬压。 */
body.theme-dark .hb-permafrost-container {
  background: linear-gradient(135deg, rgba(6,182,212,0.08), rgba(15,23,42,0.45)) !important;
}
body.theme-dark .hb-permafrost-layer-section,
body.theme-dark .hb-permafrost-layer-content {
  background: rgba(15,23,42,0.45) !important;
}
body.theme-dark .hb-permafrost-block,
body.theme-dark .hb-permafrost-block.thawable,
body.theme-dark .hb-permafrost-block.permanent {
  background: linear-gradient(160deg, rgba(15,23,42,0.72), rgba(30,41,59,0.66)) !important;
  border: 1px solid rgba(96,165,250,0.30) !important;
}
body.theme-dark .hb-permafrost-block .hb-permafrost-block-title,
body.theme-dark .hb-permafrost-block .hb-permafrost-block-meta,
body.theme-dark .hb-permafrost-block .hb-permafrost-block-content {
  color: var(--text-normal) !important;
}
.hb-permafrost-title,
.hb-permafrost-subtitle,
.hb-permafrost-alarm {
  white-space: nowrap !important;
}
/* 顶部三段布局：标题弹性收缩，养分/冰叶/帮助徽章与按钮横排可换行，杜绝被挤成竖排。
   （压缩版 src/styles.css 无这些规则；MemoryEcoView/styles.css 是死文件不参与构建，必须在此注入） */
/* 徽章底色分主题（2026-10-16 修"亮色主题深底深字"）：暗色用深藏青，
   亮色用主题自带的 hover 背景 —— 别把暗色专属底色无条件铺到两个主题上。 */
body.theme-dark .hb-permafrost-stat {
  background: rgba(15, 23, 42, 0.35) !important;
}
.hb-permafrost-header {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  gap: 10px 12px !important;
}
.hb-permafrost-title-container {
  flex: 1 1 auto !important;
  min-width: 0 !important;
}
.hb-permafrost-stats-row {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  gap: 8px !important;
  margin: 0 !important;
}
.hb-permafrost-stat,
.hb-permafrost-stat-info {
  display: inline-flex !important;
  flex-direction: row !important;
  align-items: center !important;
  gap: 4px !important;
  white-space: nowrap !important;
  writing-mode: horizontal-tb !important;
  font-size: 12px !important;
  padding: 5px 10px !important;
  border-radius: 6px !important;
  background: var(--background-modifier-hover) !important;
  border: 1px solid rgba(96, 165, 250, 0.28) !important;
  color: var(--text-normal) !important;
}
/* 暗色主题下徽章才用深藏青底（保持层次），亮色用上面的主题 hover 背景 */
body.theme-dark .hb-permafrost-stat,
body.theme-dark .hb-permafrost-stat-info {
  background: rgba(15, 23, 42, 0.35) !important;
}
.hb-permafrost-stat-info {
  cursor: help;
  color: var(--text-muted) !important;
}
.hb-permafrost-actions {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: wrap !important;
  gap: 8px !important;
}
.hb-permafrost-action-btn {
  white-space: nowrap !important;
}
/* 生态状态提醒条（EcoStatusStrip）：数据驱动的区域状态 + 建议。
   底色**分主题**：亮色用主题 hover 背景，暗色才用深藏青（2026-10-16 修"亮色深底深字"）。 */
.hb-eco-status-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 10px;
  padding: 8px 12px;
  margin: 8px 0 10px;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-normal);
  background: var(--background-modifier-hover);
  border: 1px solid rgba(96, 165, 250, 0.22);
  border-left-width: 3px;
}
body.theme-dark .hb-eco-status-strip {
  background: rgba(15, 23, 42, 0.30);
}
.hb-eco-status-strip .hb-eco-status-icon { flex: 0 0 auto; }
.hb-eco-status-strip .hb-eco-status-msg { font-weight: 600; }
.hb-eco-status-strip .hb-eco-status-suggest { color: var(--text-muted); font-size: 12px; }
.hb-eco-status-strip.tone-good { border-left-color: #22c55e; background: rgba(34, 197, 94, 0.10); }
.hb-eco-status-strip.tone-info { border-left-color: #38bdf8; background: rgba(56, 189, 248, 0.10); }
.hb-eco-status-strip.tone-warn { border-left-color: #f59e0b; background: rgba(245, 158, 11, 0.12); }
.hb-eco-status-strip.tone-danger { border-left-color: #ef4444; background: rgba(239, 68, 68, 0.12); }

/* 苔原卡自身加强（冻土区） */
.hb-tundra-block {
  background: linear-gradient(160deg, rgba(56,189,248,0.12), rgba(56,189,248,0.04)) !important;
  border: 1.5px solid rgba(56,189,248,0.45) !important;
  box-shadow: 0 2px 10px rgba(56,189,248,0.15) !important;
}
.hb-tundra-block .hb-permafrost-block-title { color: var(--text-normal) !important; }
/* 冰叶复习弹窗专属样式：背景 + 容器 + 卡片 + 头部 */
.hb-tundra-review-backdrop {
  background: radial-gradient(circle at 50% 28%, rgba(56,189,248,0.20), rgba(15,23,42,0.72)) !important;
}
.hb-tundra-review {
  border: 2px solid #38bdf8 !important;
  box-shadow: 0 10px 40px rgba(56,189,248,0.30) !important;
}
.hb-tundra-review .hb-memory-modal-header {
  background: linear-gradient(145deg, rgba(56,189,248,0.22) 0%, transparent 100%) !important;
  border-left: 4px solid #38bdf8 !important;
}
/* 苔原复习卡底色分主题：亮色用淡蓝渐变（别用深藏青，否则深底深字看不见），暗色才用深色 */
.hb-tundra-review .hb-memory-review-card {
  background: linear-gradient(160deg, rgba(56,189,248,0.12) 0%, rgba(56,189,248,0.02) 100%) !important;
  border: 1.5px solid #7dd3fc !important;
  box-shadow: inset 0 0 0 1px rgba(56,189,248,0.18) !important;
  color: var(--text-normal) !important;
}
body.theme-dark .hb-tundra-review .hb-memory-review-card {
  background: linear-gradient(160deg, rgba(56,189,248,0.16) 0%, rgba(15,23,42,0.82) 100%) !important;
}
.hb-tundra-review .hb-memory-review-title { color: var(--text-normal) !important; }
.hb-memory-review-tundra-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-normal) !important;
  background: rgba(56,189,248,0.22) !important;
  border: 1px solid #7dd3fc !important;
}

/* ══════════ 果仓区增强（等待采摘 / 分类 / 工具库说明） ══════════ */
.hb-fruit-tab-btn { position: relative; }
.hb-fruit-tab-count {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 18px; height: 18px; margin-left: 6px; padding: 0 5px;
  border-radius: 999px; font-size: 11px; font-weight: 700; line-height: 1;
  color: var(--text-normal) !important;
  background: rgba(56,189,248,0.20) !important;
  border: 1px solid rgba(56,189,248,0.5) !important;
}
.hb-fruit-tab-btn.active .hb-fruit-tab-count { background: rgba(56,189,248,0.34) !important; }

.hb-fruit-stat-item.waiting .hb-fruit-stat-value { color: #fbbf24 !important; }

.hb-fruit-section-hint { color: var(--text-muted) !important; font-size: 12px; font-weight: 400; }

.hb-fruit-waiting-card {
  display: flex; flex-direction: column; gap: 6px;
  padding: 10px 12px; border-radius: 10px;
  background: rgba(251,191,36,0.08) !important;
  border: 1px solid rgba(251,191,36,0.35) !important;
  color: var(--text-normal) !important;
}
.hb-fruit-waiting-card .hb-fruit-content { font-size: 13px; line-height: 1.45; }
.hb-fruit-waiting-card .hb-fruit-meta { color: var(--text-muted) !important; font-size: 12px; display: flex; gap: 6px; flex-wrap: wrap; }
.hb-fruit-pick-btn {
  align-self: flex-start; margin-top: 2px;
  padding: 4px 12px; border-radius: 999px; cursor: pointer;
  font-size: 12px; font-weight: 600;
  color: #1f2937 !important; background: #fbbf24 !important;
  border: 1px solid #f59e0b !important;
}
.hb-fruit-pick-btn:hover { background: #fcd34d !important; }

.hb-fruit-freshness { color: var(--text-muted) !important; }

.hb-fruit-tool-info {
  margin: 0 0 10px; padding: 8px 12px; border-radius: 8px;
  font-size: 12px; line-height: 1.5; color: var(--text-muted) !important;
  background: rgba(56,189,248,0.08) !important;
  border: 1px solid rgba(56,189,248,0.25) !important;
}

/* ══════════ 高亮视图导航栏状态条间距 ══════════ */
.hb-highlights-header .hb-eco-status-strip { margin: 6px 12px 0; }
.hb-header-mobile .hb-eco-status-strip { margin: 6px 10px 0; }

/* ══════════ 视图左侧分区：可折叠状态与建议 ══════════ */
.hb-view-left-status { margin-bottom: 12px; }
.hb-view-left-status-head {
  display: flex; align-items: center; justify-content: space-between;
  width: 100%; padding: 6px 2px; background: none; border: none; cursor: pointer;
  color: var(--text-normal) !important; font-size: 12px; font-weight: 600;
}
.hb-view-left-status-head:hover { color: var(--text-accent) !important; }
.hb-view-left-status-chevron { color: var(--text-muted) !important; font-size: 11px; }
.hb-view-left-status-body { padding-top: 4px; }
.hb-view-left-status .hb-eco-status-strip { margin: 0 !important; box-shadow: none !important; }

.hb-memory-eco-container .hb-topbar{position:sticky;top:0;z-index:6;background:var(--background-primary);display:flex;align-items:center;gap:8px;margin:0;padding:8px 12px;border-bottom:1px solid var(--background-modifier-border)}
.hb-memory-eco-container .hb-topbar-chips{display:flex;flex-wrap:wrap;gap:6px;flex:1;overflow-x:auto}
.hb-memory-eco-container .hb-topbar-chip{font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);cursor:pointer;white-space:nowrap}
.hb-memory-eco-container .hb-topbar-chip:hover{background:var(--background-modifier-hover)}
.hb-memory-eco-container .hb-menu-btn{display:none;font-size:16px;padding:4px 10px;border-radius:8px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);cursor:pointer}
.hb-memory-eco-container .hb-jump-dropdown{position:absolute;top:100%;left:0;right:0;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-top:none;display:flex;flex-direction:column;padding:6px;gap:4px;max-height:60vh;overflow-y:auto;box-shadow:0 8px 24px rgba(0,0,0,.15);z-index:7}
.hb-memory-eco-container .hb-jump-dropdown .hb-topbar-chip{white-space:normal;text-align:left}
.hb-jump-anchor{height:0;scroll-margin-top:56px}
@media (max-width:768px){
  .hb-memory-eco-container .hb-topbar-chips{display:none}
  .hb-memory-eco-container .hb-menu-btn{display:flex}
  .hb-memory-eco-container .hb-topbar{position:relative;margin:-4px -4px 0}
}

/* ══════════ 最近复习：复习前 → 复习后 状态流转行（森林瞭望台） ══════════
   仅本文件持有（styles.css 无同名类）。
   把「最近复习」从「只显示 emoji」升级为：前状态 → 后状态 + FSRS 评分 + 下次间隔 + 遗忘/新卡标记。 */
.hb-obs-review-row{
  display:flex; align-items:center; gap:6px; flex-wrap:wrap;
  padding:7px 10px; border-radius:7px; font-size:12px;
  background:rgba(139,115,85,0.05); cursor:pointer;
}
.hb-obs-review-row:hover{ background:rgba(139,115,85,0.11); }
.hb-obs-review-row:first-child{ margin-top:2px; }
.hb-obs-review-chip{
  display:inline-flex; align-items:center; gap:3px; flex-shrink:0;
  padding:1px 7px; border-radius:999px; font-size:10.5px; line-height:1.6;
  white-space:nowrap; border:1px solid transparent;
}
.hb-obs-review-chip--pre{ background:rgba(245,158,11,0.14); color:#b45309; border-color:rgba(245,158,11,0.30); }
.hb-obs-review-chip--post{ background:rgba(34,197,94,0.14); color:#15803d; border-color:rgba(34,197,94,0.32); }
/* 非该卡最后一次复习时，「后状态」实际是之后又演变出的当前状态；
   用虚线如实区分，避免误读成当次复习的结果。 */
.hb-obs-review-chip--current{ background:rgba(139,115,85,0.12); color:#8b7355; border-style:dashed; border-color:rgba(139,115,85,0.40); }
.hb-obs-review-chip--lapse{ background:rgba(239,68,68,0.14); color:#b91c1c; border-color:rgba(239,68,68,0.32); }
.hb-obs-review-chip--new{ background:rgba(139,92,246,0.14); color:#6d28d9; border-color:rgba(139,92,246,0.32); }
.hb-obs-review-chip--interval{ background:rgba(56,189,248,0.12); color:#0369a1; border-color:rgba(56,189,248,0.30); }
.hb-obs-review-arrow{ flex-shrink:0; color:#8b7355; font-size:11px; opacity:.75; }
.hb-obs-review-title{
  flex:1 1 84px; min-width:0; font-weight:600; color:var(--text-normal);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
.hb-obs-review-meta{ flex-shrink:0; color:#8b7355; font-size:11px; }
.theme-dark .hb-obs-review-chip--pre{ color:#fbbf24; }
.theme-dark .hb-obs-review-chip--post{ color:#4ade80; }
.theme-dark .hb-obs-review-chip--current{ color:var(--text-muted); }
.theme-dark .hb-obs-review-chip--lapse{ color:#fca5a5; }
.theme-dark .hb-obs-review-chip--new{ color:#c4b5fd; }
.theme-dark .hb-obs-review-chip--interval{ color:#7dd3fc; }
.theme-dark .hb-obs-review-arrow,
.theme-dark .hb-obs-review-meta{ color:var(--text-muted); }
@media (max-width:768px){
  .hb-obs-review-row{ padding:6px 8px; }
}

/* === 护林员日志 · 窄屏修复（2026-10-16 真机截图）===
   ① 标题「📋 今日复习」被 flex 压到单字宽 → 一字一行竖排；
   ② header 是单行 flex，「⚡ 一键连续复习」右侧被裁掉。
   修法：标题 nowrap + 不参与收缩；header 允许换行；≤480px 时标题独占一行。 */
.hb-ranger-log-header{ flex-wrap:wrap; row-gap:6px; }
.hb-ranger-log-title{ white-space:nowrap; flex-shrink:0; }
@media (max-width:480px){
  .hb-ranger-log-title{ flex:1 1 100%; }
  .hb-ranger-log-batch{ flex:1 1 auto; }
}

/* === 今天页（v3 首屏第 1 块 · 对标一流闪卡的 Today · 2026-10-20 第 7 步升级）===
   首屏回答两件事：今天复习什么（主行动）+ 森林整体什么样（底部概况行）。
   ⚠️ button 必须显式写 height:auto !important —— Obsidian 给所有 button 写死 height:30px，
   三张小卡是"图标+数字 / 标签"两行内容，被压成 30px 后文字就会溢出方框（用户截图里的"被挤出去"）。
   这是第 5 次踩同一个坑，别再删这行。 */
.hb-today-section{ margin-bottom:12px; }
.hb-today-head{ display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; }
.hb-today-title{ font-weight:700; font-size:15px; }
.hb-today-streak{ font-size:12px; color:#f59e0b; white-space:nowrap; }
.hb-today-main{ display:flex; align-items:center; gap:12px; padding:12px 14px; border-radius:10px; background:var(--background-secondary); margin-bottom:8px; flex-wrap:wrap; }
.hb-today-main-num{ font-size:30px; font-weight:800; line-height:1; min-width:52px; text-align:center; font-variant-numeric:tabular-nums; }
.hb-today-main-text{ flex:1; min-width:0; }
.hb-today-main-label{ font-weight:600; font-size:13px; }
.hb-today-main-sub{ font-size:12px; color:var(--text-muted); margin-top:2px; }
.hb-today-start{ height:auto !important; padding:8px 18px !important; font-weight:600; flex-shrink:0; }
.hb-today-start:disabled{ opacity:.5; }
.hb-today-empty{ text-align:center; padding:10px; color:var(--text-muted); font-size:13px; }
/* 先救最久 N 张：数字略小一档，避免把"总量"继续推向焦虑（2026-11-05 批 2） */
.hb-today-main-num.is-rescue{ color:#ef4444; font-size:26px; min-width:44px; }
/* 沉没播报：损失要发生在眼前，只报近 24h；老账不翻 */
.hb-today-sunk{
  margin-top:6px; padding:8px 10px; border-radius:8px;
  border:1px solid var(--background-modifier-border);
  background:color-mix(in srgb, var(--color-blue) 10%, var(--background-primary));
  font-size:11px; color:var(--text-muted);
}
.hb-today-sunk b{ color:var(--color-blue); font-weight:700; font-variant-numeric:tabular-nums; }
/* 今日生长行：有活动就先报生长，存量退到没有活动时 */
.hb-today-growth span:first-child{ color:var(--text-normal); }

.hb-today-cards{ display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.hb-today-card{
  display:flex; flex-direction:column; gap:4px;
  height:auto !important; min-height:56px;
  padding:10px 12px; border-radius:10px;
  border:1px solid var(--background-modifier-border);
  background:var(--background-primary);
  cursor:pointer; text-align:left; font-size:12px;
  box-shadow:none; white-space:normal;
}
.hb-today-card:hover:not(:disabled){ border-color:var(--interactive-accent); background:var(--background-modifier-hover); }
.hb-today-card:disabled{ opacity:.55; cursor:default; }
.hb-today-card-top{ display:flex; align-items:center; gap:6px; }
.hb-today-card-icon{ font-size:15px; line-height:1; }
.hb-today-card-num{ font-size:20px; font-weight:800; line-height:1; font-variant-numeric:tabular-nums; }
.hb-today-card-label{ color:var(--text-muted); line-height:1.35; }
.hb-today-card-alert{ border-color:#ef4444; background:color-mix(in srgb, #ef4444 9%, var(--background-primary)); }
.hb-today-card-fruit{ border-color:#f59e0b; background:color-mix(in srgb, #f59e0b 9%, var(--background-primary)); }

/* 森林概况行：已学 / 果实 / 冻结 / 成熟度 */
.hb-today-overview{
  display:flex; flex-wrap:wrap; gap:4px 14px;
  margin-top:8px; padding-top:8px;
  border-top:1px solid var(--background-modifier-border);
  font-size:11px; color:var(--text-muted);
}
.hb-today-overview b{ color:var(--text-normal); font-weight:600; font-variant-numeric:tabular-nums; }

/* === 折叠组（首屏 19→6 之后收纳现有区块用）=== */
.hb-memory-group{ margin-bottom:10px; }
.hb-memory-group-head{ display:flex; align-items:center; gap:6px; padding:8px 10px; border-radius:8px; cursor:pointer; user-select:none; background:var(--background-secondary); font-weight:600; font-size:13px; min-height:44px; height:auto; }
.hb-memory-group-head:focus-visible{ outline:2px solid var(--text-accent); outline-offset:2px; }
.hb-memory-group-title{ flex:1; min-width:0; }
.hb-memory-group-count{ font-size:11px; color:#888; font-weight:400; }
@media (max-width:480px){
  .hb-today-cards{ grid-template-columns:1fr 1fr; }
  .hb-today-main{ gap:8px; }
  .hb-today-start{ width:100%; }
}
@media (max-width:360px){
  .hb-today-cards{ grid-template-columns:1fr; }
}

/* === 护林员日志 · 瘦身后（§v3）===
   一行四项：状态图标 / 标题 / 主题 / 到期；批量动作下移到分区底部一个按钮。 */
.hb-ranger-log-item-slim{ display:grid; grid-template-columns:auto 1fr; gap:8px; align-items:start; padding:8px 10px; min-height:44px; }
.hb-ranger-log-item-slim .hb-ranger-log-info{ display:flex; flex-direction:column; gap:2px; min-width:0; }
.hb-ranger-log-item-slim .hb-ranger-log-name{ white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.hb-ranger-log-item-slim .hb-ranger-log-tree{ font-size:11px; color:#888; }
.hb-ranger-log-item-slim .hb-ranger-log-due{ font-size:11px; }
.hb-ranger-log-batchwater{ display:block; width:100%; margin-top:6px; padding:8px 10px; min-height:44px; border-radius:8px; border:1px solid var(--background-modifier-border); background:var(--background-secondary); cursor:pointer; font-weight:600; font-size:13px; }
.hb-ranger-log-batch:hover{ background:var(--background-modifier-hover); }
@media (max-width:480px){
  .hb-ranger-log-batchwater{ position:sticky; bottom:0; }
}

/* === 复习屏 · 对标一流闪卡（§v3 第 2 刀）===
   卡片细节收进 ⓘ（默认收起）；评分按钮带 1/2/3/4 快捷键提示；成长阶段走头部小角标。 */
.hb-memory-review-meta-wrap{ margin-top:6px; }
.hb-memory-review-info-toggle{ background:transparent; border:1px solid var(--background-modifier-border); border-radius:6px; padding:4px 10px; font-size:12px; cursor:pointer; color:var(--text-muted); min-height:32px; }
.hb-memory-review-info-toggle:hover{ background:var(--background-modifier-hover); }
.hb-memory-review-stage-chip{ display:inline-flex; align-items:center; gap:4px; font-size:11px; padding:1px 6px; border-radius:8px; background:var(--background-modifier-hover); color:var(--text-muted); }
.hb-memory-review-stage-bar{ display:inline-block; width:34px; height:4px; border-radius:999px; background:var(--background-modifier-border); overflow:hidden; }
.hb-memory-review-stage-bar>span{ display:block; height:100%; border-radius:999px; background:var(--interactive-accent); transition:width .2s ease; }
.hb-memory-review-key{ position:absolute; top:3px; right:5px; font-size:10px; opacity:.55; }
.hb-memory-review-btn{ position:relative; }
`

export function injectEcoStyles(): void {
  if (typeof document === 'undefined') return
  let el = document.getElementById(STYLE_ID)
  if (el) {
    el.textContent = CSS
  } else {
    el = document.createElement('style')
    el.id = STYLE_ID
    el.textContent = CSS
    document.head.appendChild(el)
  }
}
