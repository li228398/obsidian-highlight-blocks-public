/**
 * 大河田野（field-manor）注入样式表。
 *
 * 2026-11-16 P5-3 第一步：从 FieldManorView.tsx 的 st.textContent 模板里**原样抽出**，
 * 一条规则都没改。目的是让「改样式」有独立落点 —— 之前 700+ 行 CSS 混在 4,670 行的组件文件里，
 * 每次调外观都要先在大文件里翻找。
 *
 * 仍以 <style id="field-manor-styles"> 注入（未改成 .css 构建产物），
 * 因此选择器前缀 `.field-manor-view-container` 保持不变，行为与抽取前完全一致。
 */

export const FIELD_MANOR_CSS = `

/* P3 三层表面：远景「地」= 纸底（浅色用已有 --hb-color-paper，深色用 --background-primary）；
   顶部一条 1px 极淡远山线，只此一处；中景「畦」= .fm-section 中性背景；近景「卡」永不上色。 */
.field-manor-view-container{color:var(--text-normal);background:var(--hb-color-paper);box-shadow:inset 0 1px 0 color-mix(in srgb, var(--hb-color-border) 20%, transparent)}.field-manor-view-container.fm-dark{background:var(--background-primary)}.field-manor-view-container > *{flex-shrink:0}
.field-manor-view-container .fm-section{position:relative;border-radius:14px;padding:16px 16px 16px 20px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);box-shadow:0 1px 3px rgba(0,0,0,.12);transition:box-shadow .18s ease,transform .18s ease,border-color .18s ease;overflow:hidden;animation:fm-rise-in .12s ease-out}
.field-manor-view-container .fm-section::before{content:none}
.field-manor-view-container .fm-section--log::before{background:linear-gradient(180deg,#6cbfa0,#5aa88c)}
.field-manor-view-container .fm-section--field::before{background:linear-gradient(180deg,#d4a85a,#c69036)}
.field-manor-view-container .fm-section--pasture::before{background:linear-gradient(180deg,#7cb8d8,#5a9fd8)}
.field-manor-view-container .fm-statbar{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px}
.field-manor-view-container .fm-staton{font-size:11px;opacity:.92;background:rgba(14,165,233,.08);border:1px solid rgba(14,165,233,.2);padding:3px 9px;border-radius:999px}
.field-manor-view-container .fm-staton b{font-size:13px;opacity:1;margin-right:2px}
.field-manor-view-container .fm-chip.active{border-color:var(--interactive-accent);box-shadow:0 0 0 2px rgba(14,165,233,.25)}
.field-manor-view-container .fm-section--todo::before{background:linear-gradient(180deg,#9a90d8,#8f6fd0);opacity:.4}
.field-manor-view-container .fm-section--workshop::before{background:linear-gradient(180deg,#b890d0,#a66fd8)}
.field-manor-view-container .fm-section--workshop .fm-badge{background:rgba(168,85,247,.16);border-color:rgba(168,85,247,.35)}
.field-manor-view-container .fm-section:hover{border-color:var(--background-modifier-border)}
/* P3：只有当前任务区保留 4px 侧色条 + hover 抬升，其余 section 降为纯背景分区（按 data-tab 判定，零 JS 侵入） */
.field-manor-view-container[data-tab="farm"] .fm-section--field::before,
.field-manor-view-container[data-tab="farm"] .fm-section--pasture::before,
.field-manor-view-container[data-tab="workshop"] .fm-section--workshop::before,
.field-manor-view-container[data-tab="market"] .fm-section--market::before,
.field-manor-view-container[data-tab="question"] .fm-section--question::before,
.field-manor-view-container[data-tab="lake"] .fm-section--fishery::before,
.field-manor-view-container[data-tab="lake"] .fm-section--barn::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--interactive-accent);opacity:.75}
.field-manor-view-container[data-tab="farm"] .fm-section--field:hover,
.field-manor-view-container[data-tab="farm"] .fm-section--pasture:hover,
.field-manor-view-container[data-tab="workshop"] .fm-section--workshop:hover,
.field-manor-view-container[data-tab="market"] .fm-section--market:hover,
.field-manor-view-container[data-tab="question"] .fm-section--question:hover,
.field-manor-view-container[data-tab="lake"] .fm-section--fishery:hover,
.field-manor-view-container[data-tab="lake"] .fm-section--barn:hover{box-shadow:0 6px 22px rgba(0,0,0,.22);transform:translateY(-1px);border-color:var(--interactive-accent)}
/* P3 动效：段切换时新挂载的 section 120ms 淡入 + 上移 4px；过/不过 200ms 左右滑出 */
@keyframes fm-rise-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes fm-slide-right{to{opacity:0;transform:translateX(24px)}}
@keyframes fm-slide-left{to{opacity:0;transform:translateX(-24px)}}
.field-manor-view-container .fm-card.fm-card--slide-right{animation:fm-slide-right .2s ease-in forwards}
.field-manor-view-container .fm-card.fm-card--slide-left{animation:fm-slide-left .2s ease-in forwards}
/* ===== 批2-③ 卡片密度三档（2026-11-16）=====
   只调 padding / 间距 / 字号，不改结构与状态编码；默认 cozy 不写规则，保持既有值。
   选择器带 [data-density] 属性，特异性高于基础 .fm-card 规则，可稳定覆盖 margin/padding 简写。 */
.field-manor-view-container[data-density="compact"] .fm-card{padding:9px 11px;margin-bottom:6px;border-radius:10px}
.field-manor-view-container[data-density="compact"] .fm-masonry{column-width:220px;column-gap:8px}
.field-manor-view-container[data-density="compact"] .fm-card-title{font-size:12.5px;line-height:1.35}
.field-manor-view-container[data-density="compact"] .fm-card-meta{font-size:10.5px;margin-top:3px}
.field-manor-view-container[data-density="compact"] .fm-card-top{margin-bottom:5px;padding-bottom:5px}
.field-manor-view-container[data-density="compact"] .fm-lifecycle-pill{font-size:10px;padding:0 5px}
.field-manor-view-container[data-density="compact"] .fm-card-actions{margin-top:5px;gap:4px}
.field-manor-view-container[data-density="comfortable"] .fm-card{padding:18px 20px;margin-bottom:14px}
.field-manor-view-container[data-density="comfortable"] .fm-masonry{column-width:280px;column-gap:16px}
.field-manor-view-container[data-density="comfortable"] .fm-card-title{font-size:14.5px}
.field-manor-view-container[data-density="comfortable"] .fm-card-meta{font-size:12px;margin-top:8px}
.field-manor-view-container[data-density="comfortable"] .fm-card-actions{margin-top:11px;gap:8px}
.field-manor-view-container .fm-head{display:flex;align-items:center;gap:10px;margin:0 0 12px;flex-wrap:wrap}.field-manor-view-container .fm-head>div{min-width:0}.field-manor-view-container .fm-head .fm-count{white-space:nowrap}
.field-manor-view-container .fm-head>.fm-badge{width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:17px;background:rgba(56,189,248,.15);border:1px solid rgba(56,189,248,.3);flex:0 0 auto}
.field-manor-view-container .fm-section--log .fm-badge{background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.35)}
.field-manor-view-container .fm-section--field .fm-badge{background:rgba(245,158,11,.16);border-color:rgba(245,158,11,.35)}
.field-manor-view-container .fm-section--pasture .fm-badge{background:rgba(14,165,233,.16);border-color:rgba(14,165,233,.35)}
.field-manor-view-container .fm-section--todo .fm-badge{background:rgba(139,92,246,.16);border-color:rgba(139,92,246,.35)}
.field-manor-view-container .fm-title{font-size:15px;font-weight:700;line-height:1.2}
.field-manor-view-container .fm-sub{font-size:11px;opacity:.72;margin-top:2px}
.field-manor-view-container .fm-subhead{font-size:13px;font-weight:700;margin:14px 0 8px;display:flex;align-items:center;gap:6px;color:var(--text-normal)}
.field-manor-view-container .fm-subhead:first-of-type{margin-top:0}
.field-manor-view-container .fm-count{font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--background-modifier-border);opacity:.92}
.field-manor-view-container .fm-info{font-size:12px;opacity:.8}
.field-manor-view-container .fm-empty{font-size:12px;opacity:.6;padding:8px 2px;display:flex;align-items:center;gap:6px}
.field-manor-view-container .fm-moodline{margin-top:10px;font-size:12px;opacity:.72;padding:7px 10px;border-radius:8px;background:var(--background-primary-alt);border:1px dashed var(--background-modifier-border)}
.field-manor-view-container .fm-btn{border-radius:999px!important;border:1px solid var(--background-modifier-border);padding:4px 10px;cursor:pointer;background:var(--interactive-normal);color:var(--text-normal);font-size:12px;font-weight:600;transition:filter .12s ease,transform .12s ease,border-color .12s ease,opacity .12s ease}
.field-manor-view-container .fm-btn:hover:not(:disabled){filter:brightness(1.12);transform:translateY(-1px)}
.field-manor-view-container .fm-btn:disabled{opacity:.5;cursor:not-allowed}
.field-manor-view-container .fm-btn.primary{background:var(--interactive-accent);color:var(--text-on-accent);border-color:transparent}
.field-manor-view-container .fm-btn.ghost{background:transparent}
.field-manor-view-container .fm-btn.danger{background:rgba(244,63,94,.14);border-color:rgba(244,63,94,.45);color:var(--text-error)}
/* P1-1 面板头：⋯ 菜单定位锚点由 fm-head 提供；菜单用主题变量，不写裸色 */
.field-manor-view-container .fm-head{position:relative}
.field-manor-view-container .fm-pmenu{display:flex;flex-direction:column;gap:2px;padding:4px;min-width:140px;border-radius:8px;border:1px solid var(--background-modifier-border);background:var(--background-primary);box-shadow:0 4px 16px rgba(0,0,0,.2)}
.field-manor-view-container .fm-pmenu-item{text-align:left;padding:5px 8px;border:0;border-radius:6px;background:transparent;color:var(--text-normal);font-size:12px;cursor:pointer}
.field-manor-view-container .fm-pmenu-item:hover:not(:disabled){background:var(--background-modifier-hover)}
.field-manor-view-container .fm-pmenu-item:disabled{opacity:.5;cursor:not-allowed}
.field-manor-view-container .fm-panel-meta>.fm-btn{font-size:11px;padding:2px 8px;margin-right:6px}
.field-manor-view-container .fm-btn.danger:hover:not(:disabled){border-color:var(--text-error)80;color:var(--text-error)}
.field-manor-view-container .fm-tabs{display:flex;gap:6px;flex-wrap:wrap;background:var(--background-primary);padding:8px 0;margin:0 0 6px;border-bottom:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-tab{appearance:none;border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);padding:6px 12px;border-radius:999px;font-size:13px;cursor:pointer;white-space:nowrap}
.field-manor-view-container .fm-tab.active{background:var(--interactive-accent);color:var(--text-on-accent);border-color:var(--interactive-accent)}
@media (max-width:600px){.field-manor-view-container .fm-tabs{overflow-x:auto;flex-wrap:nowrap}.field-manor-view-container .fm-tab{flex:0 0 auto}}

/* P2-1 七态水位尺：宽屏 72px 竖尺固定容器左侧，右侧内容让位；窄屏 <600px 收成 8px 色带。
   不进正常文档流，右侧列表/卡片 DOM 完全复用；数字用 tabular-nums，颜色走 STATE_COLORS 内联 token。 */
.field-manor-view-container{position:relative}
/* 2026-11-21：左侧 72px「七态水位」竖尺已下线（用户：那列竖着的胶囊去掉）。
   七态数字搬进首页「块都在哪一步」卡片（.fm-map），容器不再需要左侧让位。 */
.field-manor-view-container .fm-gauge-body{padding-left:0}
/* 首页「工厂流水线」卡（2026-11-21 修正）：主线 河 → 田，分发三流向 工坊 / 集市 / 问题台。
   整条轨道固定宽、横向滚动，不换行、不撑爆视图。 */
.field-manor-view-container .fm-map{margin:2px 0 8px;padding:10px 12px;border-radius:12px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-map-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}
.field-manor-view-container .fm-map-title{font-size:12px;font-weight:800;color:var(--text-normal)}
.field-manor-view-container .fm-map-tip{font-size:11px;color:var(--text-muted)}
.field-manor-view-container .fm-map-track{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin;padding:4px 2px 8px}
.field-manor-view-container .fm-map-track::-webkit-scrollbar{height:6px}
.field-manor-view-container .fm-map-node{appearance:none;display:flex;flex-direction:column;align-items:center;gap:1px;flex:0 0 96px;padding:6px 8px;border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal);cursor:pointer;transition:border-color .12s ease,background .12s ease}
.field-manor-view-container .fm-map-node:hover{border-color:var(--interactive-accent);background:var(--background-secondary)}
.field-manor-view-container .fm-map-node--fork{border-style:dashed}
.field-manor-view-container .fm-map-node--end{flex:0 0 84px;opacity:.7;cursor:default}
.field-manor-view-container .fm-map-node-t{font-size:11px;color:var(--text-muted);white-space:nowrap}
.field-manor-view-container .fm-map-node-n{font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.2}
.field-manor-view-container .fm-map-node-s{display:flex;gap:5px;font-size:10px;color:var(--text-faint);white-space:nowrap}
.field-manor-view-container .fm-map-arrow{display:flex;align-items:center;flex:0 0 auto;color:var(--text-faint);font-size:12px}
.field-manor-view-container .fm-map-fork{flex:0 0 auto;font-size:11px;color:var(--interactive-accent);font-weight:700;white-space:nowrap}
.field-manor-view-container .fm-map-legend{font-size:11px;color:var(--text-muted);line-height:1.6;margin-top:4px}
/* P2-2 全局河段位置条：任一滚动位置都能看到「我在流程哪一段」 */
.field-manor-view-container .fm-flowbar{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;min-height:32px;padding:3px 8px;margin-bottom:2px;border-radius:999px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);position:sticky;top:0;z-index:8}
.field-manor-view-container .fm-flowbar-stop{appearance:none;border:1px solid transparent;background:transparent;color:var(--text-muted);font-size:11px;padding:2px 7px;border-radius:999px;white-space:nowrap;cursor:pointer;transition:color .12s ease,background .12s ease}
.field-manor-view-container .fm-flowbar-stop.is-current{color:var(--text-on-accent);background:var(--interactive-accent);border-color:var(--interactive-accent);font-weight:700}
.field-manor-view-container .fm-flowbar-arrow{color:var(--text-muted);font-size:10px;flex:0 0 auto}
@media (max-width:600px){.field-manor-view-container .fm-flowbar{overflow-x:auto;scrollbar-width:none}.field-manor-view-container .fm-flowbar::-webkit-scrollbar{display:none}.field-manor-view-container .fm-flowbar-stop{flex:0 0 auto}}
.field-manor-view-container .fm-topbar{display:flex;gap:6px;flex-wrap:wrap;position:sticky;top:34px;z-index:7;background:var(--background-primary);padding:6px 0;border-bottom:1px solid var(--background-modifier-border);margin-bottom:0}
.field-manor-view-container .fm-topbar .fm-chip{appearance:none;border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);padding:6px 12px;border-radius:999px;font-size:13px;cursor:pointer;white-space:nowrap}
.field-manor-view-container .fm-topbar .fm-chip:hover{background:var(--interactive-hover)}
.field-manor-view-container .fm-topbar .fm-chip.active{background:var(--interactive-accent);color:var(--text-on-accent);border-color:var(--interactive-accent)}
@media (max-width:600px){.field-manor-view-container .fm-topbar{overflow-x:auto;flex-wrap:nowrap}.field-manor-view-container .fm-topbar .fm-chip{flex:0 0 auto}}
.field-manor-view-container .fm-mood{border-radius:999px!important;display:inline-flex;align-items:center;gap:4px;border:1px solid var(--background-modifier-border);padding:5px 11px;cursor:pointer;background:var(--interactive-normal);color:var(--text-normal);font-size:12px;font-weight:600;transition:filter .12s ease,transform .12s ease,border-color .12s ease}
.field-manor-view-container .fm-mood:hover{filter:brightness(1.12);transform:translateY(-1px)}
.field-manor-view-container .fm-mood.active{border-color:transparent;box-shadow:0 2px 8px rgba(16,185,129,.35)}
.field-manor-view-container .fm-row{display:flex;gap:8px;align-items:center;font-size:13px;padding:7px 10px;border-radius:8px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);transition:border-color .15s ease,background .15s ease}
.field-manor-view-container .fm-row:hover{border-color:var(--interactive-accent);background:var(--background-secondary-alt)}
.field-manor-view-container .fm-masonry{column-width:250px;column-gap:12px}
.field-manor-view-container .fm-card{break-inside:avoid;display:inline-block;width:100%;box-sizing:border-box;margin:0 0 10px;padding:10px 12px;border-radius:10px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);transition:border-color .15s ease,background .15s ease}
.field-manor-view-container .fm-card:hover{border-color:var(--interactive-accent)}
.field-manor-view-container .fm-card-title{font-size:13px;line-height:1.45;word-break:break-word;color:var(--text-normal)}
/* 卡片文字区 = 标题 + 正文（此前是二选一，有标题的块正文根本没渲染）。
   收起时整体限高约 5 行，展开解除；要不要显示「展开」由 ManorCard 实测 scrollHeight 决定。 */
.field-manor-view-container .fm-card-text{font-size:13px;line-height:1.45;word-break:break-word;color:var(--text-normal)}
.field-manor-view-container .fm-card-text.is-clamp{max-height:7.25em;overflow:hidden}
.field-manor-view-container .fm-card-text.is-expanded{max-height:none;overflow:visible}
.field-manor-view-container .fm-card-head{font-weight:700;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:3px}
.field-manor-view-container .fm-card-text.is-expanded .fm-card-head{-webkit-line-clamp:unset;display:block}
.field-manor-view-container .fm-card-body{font-size:12px;line-height:1.5;color:var(--text-muted);white-space:pre-wrap}
.field-manor-view-container .fm-card-actions-more{margin-left:auto;display:inline-flex;align-items:center}
.field-manor-view-container .fm-card-actions-more .fm-btn{padding:2px 10px;min-width:34px}
.field-manor-view-container .fm-card-actions .fm-btn{flex:0 0 auto;white-space:nowrap}
.field-manor-view-container .fm-card-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.field-manor-view-container .fm-card-top{display:flex;align-items:center;gap:8px;margin-bottom:8px;padding-bottom:8px;border-bottom:1px dashed var(--background-modifier-border);flex-wrap:wrap}
.field-manor-view-container .fm-card-top-actions{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto;justify-content:flex-end;min-width:0}
/* 卡内按钮不许被压窄：此前 .fm-card-top 不换行，卡片仅 ~200px 宽时按钮被挤到 57px，
   「↩ 取消成熟」在按钮内部折行，视觉上就是「被裁剪」。 */
.field-manor-view-container .fm-card-top-actions .fm-btn{flex:0 0 auto;white-space:nowrap}
.field-manor-view-container .fm-pmenu-item{text-align:left;background:transparent;border:none;border-radius:6px;padding:6px 8px;font-size:12px;color:var(--text-normal);cursor:pointer}
.field-manor-view-container .fm-pmenu-item:hover{background:var(--background-modifier-hover)}
.field-manor-view-container .fm-pmenu-item.danger{color:var(--text-error)}
.field-manor-view-container .fm-buffer-chip .fm-btn{padding:2px 6px;font-size:11px}
.field-manor-view-container .fm-card-pill{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;border:1px solid transparent;white-space:nowrap}
.field-manor-view-container .fm-card-pill.fresh{background:rgba(16,185,129,.14);border-color:rgba(16,185,129,.4);color:var(--text-success)}
.field-manor-view-container .fm-card-pill.picked{background:rgba(14,165,233,.14);border-color:rgba(14,165,233,.4);color:var(--text-accent)}
.field-manor-view-container .fm-card-pill.ripe{background:rgba(245,158,11,.16);border-color:rgba(245,158,11,.45);color:var(--text-warning)}
.field-manor-view-container .fm-link-btn{margin-top:6px;padding:0;background:none;border:none;color:var(--interactive-accent);cursor:pointer;font-size:12px}
.field-manor-view-container .fm-pill{display:inline-flex;align-items:stretch;gap:2px;font-size:11px;border-radius:999px;background:var(--background-primary);border:1px solid var(--background-modifier-border);overflow:hidden;transition:border-color .15s ease,box-shadow .15s ease}
.field-manor-view-container .fm-pill--landed{background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.45);color:var(--text-success);font-weight:600}
.field-manor-view-container .fm-pill--pending{background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);color:var(--text-warning);font-weight:600}
.field-manor-view-container .fm-pill:hover{border-color:var(--interactive-accent);box-shadow:0 2px 8px rgba(0,0,0,.10)}
.field-manor-view-container .fm-pill-txt{padding:4px 8px 4px 10px;cursor:default;white-space:nowrap;color:var(--text-normal);display:flex;align-items:center;gap:4px}
.field-manor-view-container .fm-pill-txt b{font-weight:600;max-width:140px;overflow:hidden;text-overflow:ellipsis}
/* 卡片上的文字徽标：宽高必须 auto。此前只写 padding 不写 width/height，
   而上面那条给"区块大图标"的 32×32 会一起命中，中文徽标被锁死在方盒里裁字。 */
.field-manor-view-container .fm-badge{display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:600;line-height:1;padding:3px 7px;border-radius:999px;margin-bottom:6px;width:auto;height:auto;min-width:0;white-space:nowrap;background:rgba(168,85,247,.14);border:1px solid rgba(168,85,247,.45);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal))}
.field-manor-view-container .fm-pill-act{display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;cursor:pointer;padding:4px 8px;font-size:11px;color:var(--text-muted);border-left:1px solid var(--background-modifier-border);transition:background .12s ease,color .12s ease}
.field-manor-view-container .fm-pill-act:hover{background:color-mix(in srgb,var(--interactive-accent) 16%,transparent);color:var(--interactive-accent)}
.field-manor-view-container .fm-pill-act.go:hover{background:rgba(16,185,129,.16);color:var(--text-success)}
.field-manor-view-container .fm-pill-act.in:hover{background:color-mix(in srgb,var(--interactive-accent) 28%,transparent);color:var(--interactive-accent);font-weight:600}
.field-manor-view-container .fm-chip{border-radius:999px!important;display:inline-flex;align-items:center;gap:5px;border:1px solid var(--background-modifier-border);padding:5px 11px;cursor:pointer;background:var(--interactive-normal);color:var(--text-normal);font-size:12px;font-weight:600;transition:filter .12s ease,transform .12s ease,border-color .12s ease}
.field-manor-view-container .fm-chip:hover{filter:brightness(1.1);transform:translateY(-1px)}
.field-manor-view-container .fm-detail{margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(14,165,233,.07);border:1px solid rgba(14,165,233,.22)}
.field-manor-view-container .fm-detail-item{font-size:12px;padding:5px 8px;border-radius:6px;cursor:pointer;transition:background .12s ease}
.field-manor-view-container .fm-detail-item:hover{background:rgba(14,165,233,.12)}
.field-manor-view-container .fm-rec{display:flex;gap:8px;align-items:center;font-size:12px;padding:8px 10px;border-radius:8px;background:rgba(126,148,107,.1);border:1px solid rgba(126,148,107,.25)}
.field-manor-view-container .fm-rec .fm-reason{opacity:.6}
.field-manor-view-container .fm-input{flex:1;min-height:48px;resize:vertical;background:var(--background-primary);color:var(--text-normal);border-radius:10px;border:1px solid var(--background-modifier-border);padding:8px 10px;font-size:13px;transition:border-color .15s ease,box-shadow .15s ease}
.field-manor-view-container .fm-input:focus{outline:none;border-color:var(--interactive-accent);box-shadow:0 0 0 2px rgba(56,189,248,.18)}
.field-manor-view-container button{border-radius:999px!important;font-weight:600;transition:filter .12s ease,transform .12s ease}
.field-manor-view-container button:hover{filter:brightness(1.12);transform:translateY(-1px)}
.field-manor-view-container button:active{transform:translateY(0)}
.field-manor-view-container textarea{border-radius:10px}
.field-manor-view-container::-webkit-scrollbar{width:10px}
.hb-synth-modal-full{width:92vw;height:90vh;max-width:none}
.hb-synth-content{height:100%;padding:0!important}
.hb-synth-content .hb-synth-preview-modal{height:100%}
.hb-synth-edit{display:flex;flex-direction:column;height:90vh;box-sizing:border-box;padding:12px 14px;gap:10px}
.hb-synth-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.hb-synth-title{flex:1;min-width:220px;font-size:17px;font-weight:800;padding:8px 12px;border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-primary);color:var(--text-normal)}
.hb-synth-title:focus{outline:2px solid var(--interactive-accent)}
.hb-synth-actions{display:flex;gap:6px;flex-wrap:wrap}
.hb-synth-area{flex:1;width:100%;resize:none;font-family:var(--font-monospace);font-size:14px;line-height:1.7;padding:14px 16px;border-radius:12px;border:1px solid var(--background-modifier-border);background:var(--background-primary-alt);color:var(--text-normal);box-sizing:border-box}
.hb-synth-area:focus{outline:2px solid var(--interactive-accent)}.field-manor-view-container .fm-dir-chip{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:3px 10px;border-radius:999px;background:rgba(14,165,233,.1);border:1px solid rgba(14,165,233,.35);color:var(--text-normal);cursor:pointer;transition:background .12s ease,border-color .12s ease,transform .12s ease}.field-manor-view-container .fm-dir-chip:hover{background:rgba(14,165,233,.18);border-color:rgba(14,165,233,.55);transform:translateY(-1px)}.field-manor-view-container .fm-dir-chip .fm-count{font-size:11px;opacity:.8}.field-manor-view-container .fm-dir-del{margin-left:4px;font-size:11px;line-height:1;opacity:.45;border-radius:999px;padding:1px 4px;transition:opacity .12s ease,background .12s ease,color .12s ease}.field-manor-view-container .fm-dir-del:hover{opacity:1;background:rgba(239,68,68,.18);color:rgb(239,68,68)}.field-manor-view-container .fm-dir-edit{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--background-modifier-border);background:transparent;color:var(--text-muted);cursor:pointer;transition:all .12s ease;margin-left:auto}.field-manor-view-container .fm-dir-edit:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.hb-synth-blocks{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px}
.hb-synth-block{border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);padding:8px 10px}
.hb-synth-block-h{display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:4px}
.hb-synth-block-t{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.hb-synth-block-m{opacity:.65;white-space:nowrap}
.hb-synth-block-b{font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
.hb-synth-sources{flex:0 0 auto;max-height:30vh;overflow-y:auto;border-top:1px solid var(--background-modifier-border);padding-top:8px}
.hb-synth-sources-h{font-size:12px;font-weight:700;margin-bottom:6px;color:var(--text-muted)}
.hb-synth-src{font-size:12px;line-height:1.5;padding:6px 8px;border-radius:8px;background:var(--background-primary-alt);margin-bottom:6px;white-space:pre-wrap;word-break:break-word}
.hb-synth-src-m{margin-top:3px;font-size:11px;opacity:.6}
.hb-synth-foot{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--text-muted);border-top:1px solid var(--background-modifier-border);padding-top:8px}
.hb-synth-hint{opacity:.8}
.field-manor-view-container .fm-insight{display:flex;align-items:center;gap:8px;font-size:12px;line-height:1.5;padding:8px 12px;border-radius:10px;margin:4px 0 12px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);color:var(--text-normal)}
/* B1（2026-11-21）：田野首屏「现在该做什么」——先给结论 + 唯一主 CTA，八格指标退到它后面 */
.field-manor-view-container .fm-today{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 14px;border-radius:12px;margin:4px 0 10px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);border-left:3px solid var(--interactive-accent)}
.field-manor-view-container .fm-today-main{flex:1 1 240px;min-width:0}
.field-manor-view-container .fm-today-head{font-size:13px;font-weight:800;color:var(--text-normal);line-height:1.5}
.field-manor-view-container .fm-today-body{font-size:12px;color:var(--text-muted);margin-top:2px;line-height:1.6}
.field-manor-view-container .fm-today--use{border-left-color:var(--text-success)}
.field-manor-view-container .fm-today--use .fm-today-head{color:var(--text-normal)}
.field-manor-view-container .fm-insight .fm-insight-ico{font-size:15px;flex:0 0 auto}
.field-manor-view-container .fm-insight .fm-insight-txt{flex:1;min-width:0}
.field-manor-view-container .fm-insight b{font-weight:800}
.field-manor-view-container .fm-insight--field{background:linear-gradient(90deg,rgba(245,158,11,.12),rgba(245,158,11,0));border-color:rgba(245,158,11,.3)}
.field-manor-view-container .fm-insight--pasture{background:linear-gradient(90deg,rgba(14,165,233,.12),rgba(14,165,233,0));border-color:rgba(14,165,233,.3)}
.field-manor-view-container .fm-insight--workshop{background:linear-gradient(90deg,rgba(168,85,247,.12),rgba(168,85,247,0));border-color:rgba(168,85,247,.3)}
.field-manor-view-container .fm-insight--market{background:linear-gradient(90deg,rgba(139,92,246,.12),rgba(139,92,246,0));border-color:rgba(139,92,246,.3)}
.field-manor-view-container .fm-insight--fishery{background:linear-gradient(90deg,rgba(2,132,199,.12),rgba(2,132,199,0));border-color:rgba(2,132,199,.3)}
.field-manor-view-container .fm-insight--barn{background:linear-gradient(90deg,rgba(176,125,63,.12),rgba(176,125,63,0));border-color:rgba(176,125,63,.3)}
.field-manor-view-container .fm-insight--solar{background:linear-gradient(90deg,rgba(52,211,153,.12),rgba(52,211,153,0));border-color:rgba(52,211,153,.3)}
.field-manor-view-container .fm-weekly-tip{margin:8px 0 2px;padding:9px 12px;border-radius:10px;font-size:13px;line-height:1.5;font-weight:600;background:linear-gradient(135deg,rgba(56,189,248,.16),rgba(168,85,247,.12));border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-rhythm-tip{margin:0 0 8px;padding:8px 10px;border-radius:8px;font-size:12px;line-height:1.5;background:rgba(167,139,250,.14);border:1px solid rgba(167,139,250,.4);color:var(--text-normal)}
.field-manor-view-container .fm-section::after{content:"";position:absolute;right:10px;bottom:6px;font-size:34px;opacity:.1;pointer-events:none;transition:opacity .2s ease}
.field-manor-view-container .fm-section--field::after{content:"🌱"}
.field-manor-view-container .fm-section--workshop::after{content:"🛠"}
.field-manor-view-container .fm-section--market::after{content:"🛒"}
.field-manor-view-container .fm-section--fishery::after{content:"🎲"}
.field-manor-view-container .fm-section--fishery .fm-selcard{overflow:hidden}
.field-manor-view-container .fm-section--fishery .fm-card{overflow:hidden}
.field-manor-view-container .fm-section--fishery details{border:1px solid var(--background-modifier-border);border-radius:8px;padding:6px 8px;margin-top:6px;background:var(--background-primary-alt)}
.field-manor-view-container .fm-section--fishery details[open] summary{margin-bottom:4px}
.field-manor-view-container .fm-section--fishery summary{list-style:none}
.field-manor-view-container .fm-section--fishery summary::-webkit-details-marker{display:none}
.field-manor-view-container .fm-section--barn::after{content:"🗄"}
.field-manor-view-container .fm-section--wall::after{content:"🌸";right:10px;bottom:6px}
.field-manor-view-container .fm-section--achieve::after{content:"🏆"}
.field-manor-view-container .fm-card{position:relative;overflow:hidden}
@keyframes hb-fish-bob{0%,100%{transform:translateY(0) rotate(-5deg)}50%{transform:translateY(-6px) rotate(5deg)}}
.field-manor-view-container .fm-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--interactive-accent);opacity:0;transition:opacity .15s ease}
.field-manor-view-container .fm-card:hover::before{opacity:.55}
.field-manor-view-container .fm-selcard{position:relative;overflow:hidden}
.field-manor-view-container .fm-selcard::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:rgba(168,85,247,.6);opacity:0;transition:opacity .15s ease}
.field-manor-view-container .fm-selcard.on::before{opacity:1}
.field-manor-view-container .fm-selcard--used{border-color:rgba(245,158,11,.45)}
.field-manor-view-container .fm-selcard--used .fm-selcard-title{opacity:.72}
.field-manor-view-container .fm-selcard--used .fm-selcard-body{opacity:.6}
.field-manor-view-container .fm-selcard-title{position:relative;display:flex;align-items:flex-start;gap:6px}
.field-manor-view-container .fm-selcard-used-badge{flex:none;font-size:10px;font-weight:700;line-height:1;padding:2px 6px;border-radius:999px;background:rgba(245,158,11,.9);color:var(--text-on-accent);margin-top:-1px;box-shadow:0 1px 3px rgba(245,158,11,.25)}
.field-manor-view-container .fm-used-tag{margin-top:4px;align-self:flex-start;font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(245,158,11,.16);border:1px solid rgba(245,158,11,.4);color:var(--text-muted);cursor:pointer;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:5px}
.field-manor-view-container .fm-used-count{flex:none;font-size:10px;font-weight:700;min-width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;border-radius:999px;background:rgba(245,158,11,.9);color:var(--text-on-accent)}
.field-manor-view-container .fm-used-tag:hover{background:rgba(245,158,11,.3);color:var(--text-normal)}
.field-manor-view-container .fm-out-banner{display:flex;align-items:center;gap:10px;margin:10px 0 4px;padding:9px 12px;border-radius:10px;cursor:pointer;background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.45)}
.field-manor-view-container .fm-out-banner:hover{background:rgba(16,185,129,.2)}
.field-manor-view-container .fm-out-ico{font-size:18px;flex:none}
.field-manor-view-container .fm-out-txt{display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--text-normal);overflow:hidden}
.field-manor-view-container .fm-out-sub{font-size:10px;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field-manor-view-container .fm-card--output{border-left:3px solid rgba(16,185,129,.65)}
.field-manor-view-container .fm-card--output:hover{background:var(--background-primary-alt)}
/* .fm-empty 的图标统一由各面板自己的 .fm-empty-ico 提供；此前 ::before 的 🌿 会与它叠加成双图标 */
.field-manor-view-container .fm-stat{position:relative;overflow:hidden}
.field-manor-view-container .fm-stat::after{content:"";position:absolute;inset:0;background:radial-gradient(120px 60px at 80% -20%,rgba(56,189,248,.16),transparent 70%);pointer-events:none}
.field-manor-view-container .fm-section--workshop .fm-row{border-left:3px solid rgba(168,85,247,.4)}
.field-manor-view-container .fm-section--market .fm-selcard.on{border-color:rgba(139,92,246,.6);background:rgba(139,92,246,.1);box-shadow:0 0 0 2px rgba(139,92,246,.22)}
.field-manor-view-container .fm-selcard-src{flex:none;font-size:10px;line-height:1.4;padding:1px 7px;border-radius:999px;background:rgba(245,158,11,.16);border:1px solid rgba(245,158,11,.4);color:var(--text-normal);white-space:nowrap;margin-right:2px}
.field-manor-view-container .fm-selcard-dirs{opacity:.75;font-size:11px;white-space:nowrap}
.field-manor-view-container .fm-selcard-cited{flex:none;display:inline-block;margin-top:6px;font-size:11px;opacity:.85;white-space:nowrap;color:var(--text-success)}
.field-manor-view-container .fm-selcard-actions{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;align-items:center}
.field-manor-view-container .fm-selcard-actions .fm-btn{font-size:11px;padding:3px 11px}
/* 绑文章阶段：顶部索引条 + 卡片底部「跟随方向」一行（不裁字） */
.field-manor-view-container .fm-bindindex{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:10px;background:var(--background-secondary);border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-bindindex-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.field-manor-view-container .fm-bindindex-label{font-size:11px;opacity:.65;white-space:nowrap;min-width:42px}
.field-manor-view-container .fm-dir-chip.on{background:rgba(14,165,233,.26);border-color:var(--interactive-accent);font-weight:600}
.field-manor-view-container .fm-dir-chip.warn{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.45)}
.field-manor-view-container .fm-cardbind{font-size:11px;line-height:1.5;opacity:.85;color:var(--text-muted);word-break:break-word;max-width:100%}
/* 全局方向选择器 DirectionPicker（替代集市内平铺的方向芯片堆） */
.field-manor-view-container .fm-dp-pop{position:absolute;top:100%;left:0;margin-top:4px;min-width:240px;max-height:320px;display:flex;flex-direction:column;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.32);z-index:60;overflow:hidden}
.field-manor-view-container .fm-dp-pop--right{left:auto;right:0}
.field-manor-view-container .fm-dp-search{margin:8px 8px 4px;height:30px;padding:0 10px;border-radius:8px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);font-size:13px}
.field-manor-view-container .fm-dp-list{overflow-y:auto;padding:0 6px 8px}
.field-manor-view-container .fm-dp-group{margin-top:4px}
.field-manor-view-container .fm-dp-gtitle{font-size:10px;opacity:.55;padding:4px 6px 2px;white-space:nowrap}
.field-manor-view-container .fm-dp-opt{font-size:12px;padding:5px 8px;border-radius:6px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field-manor-view-container .fm-dp-opt:hover{background:rgba(14,165,233,.16)}
.field-manor-view-container .fm-dp-opt.active{background:rgba(14,165,233,.22);font-weight:600}
.field-manor-view-container .fm-dp-create{color:var(--text-success);font-weight:600}
.field-manor-view-container .fm-dp-empty{padding:8px;font-size:11px;opacity:.55;text-align:center}
/* 集市三阶段切换条 */
.field-manor-view-container .fm-stagebar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
.field-manor-view-container .fm-stage{cursor:pointer;font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-normal);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.field-manor-view-container .fm-stage.active{border-color:var(--interactive-accent);background:rgba(14,165,233,.16);box-shadow:0 0 0 2px rgba(14,165,233,.22);font-weight:600}
.field-manor-view-container .fm-stage .fm-count{font-size:11px;opacity:.8}
@media (pointer:coarse){.field-manor-view-container .fm-btn,.field-manor-view-container .fm-chip,.field-manor-view-container .fm-tab,.field-manor-view-container .fm-dp-opt{min-height:40px}.field-manor-view-container input.fm-input,.field-manor-view-container textarea.fm-input,.field-manor-view-container .fm-dp-search{font-size:16px}}
.field-manor-view-container .fm-section--barn .fm-row{border-left:3px solid rgba(176,125,63,.5)}
.field-manor-view-container .fm-queue-chip{position:relative;overflow:hidden}
.field-manor-view-container .fm-buffer{animation:fm-pulse 2.4s ease-in-out infinite}
@keyframes fm-pulse{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,.0)}50%{box-shadow:0 0 0 4px rgba(245,158,11,.12)}}
.field-manor-view-container .fm-chip.active{position:relative}
.field-manor-view-container .fm-chip.active::after{content:"";position:absolute;left:50%;bottom:-4px;transform:translateX(-50%);width:5px;height:5px;border-radius:50%;background:var(--interactive-accent)}
@media (max-width:768px){.field-manor-view-container .fm-selgrid{grid-template-columns:repeat(2,1fr)}.field-manor-view-container .fm-stats{grid-template-columns:repeat(auto-fit,minmax(88px,1fr))}.field-manor-view-container .fm-head{flex-wrap:wrap;gap:8px 12px}.field-manor-view-container .fm-head .fm-title{font-size:15px}.field-manor-view-container .fm-flashgrid{grid-template-columns:repeat(2,1fr)}.field-manor-view-container .fm-solar-head{flex-wrap:wrap}.field-manor-view-container .fm-statbar,.field-manor-view-container .fm-flow{flex-wrap:wrap}.field-manor-view-container .fm-topbar{scrollbar-width:none}.field-manor-view-container .fm-topbar::-webkit-scrollbar{display:none}}
@media (max-width:600px){.field-manor-view-container .fm-btn,.field-manor-view-container .fm-chip,.field-manor-view-container .fm-tab{padding-top:9px;padding-bottom:9px}.field-manor-view-container .fm-card-actions .fm-btn,.field-manor-view-container .fm-card-top-actions .fm-btn,.field-manor-view-container .fm-selcard-actions .fm-btn{min-height:40px}.field-manor-view-container input.fm-input,.field-manor-view-container textarea.fm-input{font-size:16px}}
@media (max-width:600px){.field-manor-view-container .fm-head{gap:8px 10px;align-items:flex-start}.field-manor-view-container .fm-head>div{flex:1 1 100%}.field-manor-view-container .fm-head .fm-count{margin-left:0!important}.field-manor-view-container .fm-head button{margin-left:0!important;flex:0 1 auto}.field-manor-view-container .fm-head .fm-title{font-size:14px}.field-manor-view-container .fm-selgrid{grid-template-columns:1fr}.field-manor-view-container .fm-selcard-body{max-height:9em}.field-manor-view-container .fm-selcard-title{-webkit-line-clamp:3;max-height:4.2em}.field-manor-view-container .fm-statbar,.field-manor-view-container .fm-flow{flex-wrap:wrap}.field-manor-view-container .fm-stats{grid-template-columns:repeat(auto-fit,minmax(80px,1fr))}.field-manor-view-container .fm-topbar{scrollbar-width:none}.field-manor-view-container .fm-topbar::-webkit-scrollbar{display:none}.field-manor-view-container .fm-solar-head{flex-wrap:wrap}.field-manor-view-container .fm-dir-head{gap:6px 4px;padding:4px 0}.field-manor-view-container .fm-dir-head>span:first-child{width:100%;margin-bottom:2px}.field-manor-view-container .fm-dir-head .fm-btn{padding:5px 8px;font-size:11px;min-height:40px}.field-manor-view-container .fm-refchip{padding:6px 14px;font-size:13px}}
.field-manor-view-container .fm-hero{position:relative;overflow:hidden;border:1px solid var(--background-modifier-border);box-shadow:0 2px 14px rgba(0,0,0,.10)}
.field-manor-view-container .fm-hero::after{content:"";position:absolute;inset:0;background:radial-gradient(160px 80px at 90% 0%,rgba(56,189,248,.18),transparent 70%);pointer-events:none}
.field-manor-view-container .fm-stat-num{transition:color .2s ease}
.field-manor-view-container .fm-stat:hover .fm-stat-num{color:var(--interactive-accent)}
.field-manor-view-container::-webkit-scrollbar-thumb{background:var(--background-modifier-border);border-radius:6px}
.field-manor-view-container .fm-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px}
.field-manor-view-container .fm-stat{border-radius:12px;padding:10px 12px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);display:flex;flex-direction:column;gap:2px;transition:transform .15s ease,border-color .15s ease}
.field-manor-view-container .fm-stat:hover{transform:translateY(-1px);border-color:var(--interactive-accent)}
.field-manor-view-container .fm-stat-num{font-size:18px;font-weight:800;line-height:1.1}
.field-manor-view-container .fm-stat-label{font-size:11px;opacity:.65}
.field-manor-view-container .fm-section--wall::before{background:linear-gradient(180deg,#d09098,#c07080)}
.field-manor-view-container .fm-section--wall .fm-badge{background:rgba(244,63,94,.14);border-color:rgba(244,63,94,.32)}
.field-manor-view-container .fm-section--barn::before{background:linear-gradient(180deg,#b89868,#a08050)}
.field-manor-view-container .fm-section--fishery::before{background:linear-gradient(180deg,#7cb8d8,#4a8ab0)}
.field-manor-view-container .fm-section--barn .fm-badge{background:rgba(176,125,63,.16);border-color:rgba(176,125,63,.35)}
.field-manor-view-container .fm-section--achieve::before{background:linear-gradient(180deg,#d8c068,#b89840)}
.field-manor-view-container .fm-section--achieve .fm-badge{background:rgba(234,179,8,.15);border-color:rgba(234,179,8,.35)}
.field-manor-view-container .fm-section--flash::before{background:linear-gradient(180deg,#70b8b0,#5aa898)}
.field-manor-view-container .fm-section--flash .fm-badge{background:rgba(20,184,166,.15);border-color:rgba(20,184,166,.35)}
.field-manor-view-container .fm-flashgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-top:10px}
.field-manor-view-container .fm-flashcard{border-left:3px solid rgba(20,184,166,.55)}
.field-manor-view-container .fm-flashtag{font-size:11px;padding:1px 8px;border-radius:999px;background:rgba(20,184,166,.15);border:1px solid rgba(20,184,166,.35);white-space:nowrap}
@media (max-width:600px){.field-manor-view-container .fm-flashgrid{grid-template-columns:1fr}}
.field-manor-view-container .fm-section--planned::before{background:linear-gradient(180deg,#8b92d8,#7b82d6)}
.field-manor-view-container .fm-section--planned .fm-badge{background:rgba(99,102,241,.15);border-color:rgba(99,102,241,.35)}
.field-manor-view-container .fm-bar{height:8px;border-radius:999px;background:var(--background-modifier-border);overflow:hidden;flex:1}
.field-manor-view-container .fm-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#7cb8d8,#5aa88c)}
.field-manor-view-container .fm-ach{display:flex;gap:8px;align-items:center;font-size:12px;padding:8px 10px;border-radius:10px;border:1px solid var(--background-modifier-border);background:var(--background-primary-alt)}
.field-manor-view-container .fm-ach.on{border-color:rgba(234,179,8,.5);background:rgba(234,179,8,.08)}
.field-manor-view-container .fm-ach.off{opacity:.45;filter:grayscale(.6)}
.field-manor-view-container .fm-milestone{margin-top:10px;font-size:12px;padding:8px 12px;border-radius:10px;background:rgba(244,63,94,.08);border:1px dashed rgba(244,63,94,.3)}
.field-manor-view-container .fm-section--pasture{background:linear-gradient(180deg,rgba(14,165,233,.06),rgba(14,165,233,0) 140px),var(--background-secondary)}
.field-manor-view-container .fm-flow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 4px;font-size:12px}
.field-manor-view-container .fm-flow-step{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(14,165,233,.1);border:1px solid rgba(14,165,233,.25);font-weight:700}
.field-manor-view-container .fm-flow-arrow{opacity:.5}
.field-manor-view-container .fm-queue{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.field-manor-view-container .fm-queue-chip{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(168,85,247,.12);border:1px solid rgba(168,85,247,.3);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal));cursor:pointer;transition:filter .12s ease}
.field-manor-view-container .fm-queue-chip:hover{filter:brightness(1.15)}
.field-manor-view-container .fm-section--pasture::after{content:"⚖";position:absolute;right:12px;bottom:8px;font-size:36px;opacity:.14;transform:rotate(-10deg);pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.18))}
.field-manor-view-container .fm-section--pasture{border-bottom:2px dashed rgba(14,165,233,.22)}
.field-manor-view-container .fm-deco{font-size:17px;opacity:.55;letter-spacing:2px;user-select:none}
/* ===== 2026-11-01 河田两段式 =====
   色彩给"地"不给"卡"：两段只染底色，卡片保持中性，一屏就能分出上下两段。
   底色走低 alpha 的主题色，浅色/深色主题都成立，不用写死 #EAF2FB 这类亮色。 */
.field-manor-view-container .fm-zone{border-radius:12px;padding:10px 12px 2px;margin:0 0 4px;border:1px solid transparent}
.field-manor-view-container .fm-zone--gate2{background:linear-gradient(180deg,rgba(90,159,216,.10),rgba(90,159,216,.02) 140px);border-color:rgba(90,159,216,.26)}
.field-manor-view-container .fm-zone--field{background:linear-gradient(180deg,rgba(212,168,90,.12),rgba(212,168,90,.02) 140px);border-color:rgba(212,168,90,.30)}
.field-manor-view-container .fm-zone-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 10px}
.field-manor-view-container .fm-zone-title{font-size:13px;font-weight:800;letter-spacing:.2px}
.field-manor-view-container .fm-zone-hint{font-size:11px;opacity:.62;min-width:0}
/* 闸带：河与田之间唯一的跨区连接，整条可点 → 滚到良田 */
.field-manor-view-container .fm-gate-band{display:flex;align-items:center;gap:10px;margin:6px 0 12px;padding:0 6px;min-height:38px;cursor:pointer;border-radius:999px;transition:background .15s ease}
.field-manor-view-container .fm-gate-band:hover{background:var(--background-modifier-hover)}
.field-manor-view-container .fm-gate-band:focus-visible{outline:2px solid var(--interactive-accent);outline-offset:2px}
.field-manor-view-container .fm-gate-line{flex:1 1 auto;height:0;border-top:1px dashed var(--background-modifier-border)}
.field-manor-view-container .fm-gate-txt{font-size:12px;font-weight:700;white-space:nowrap;color:var(--text-muted)}
.field-manor-view-container .fm-gate-arrow{font-size:10px;opacity:.6}
/* 良田「已分发」折叠行：只报"送出去了什么、去哪了"，不再给分发按钮 */
.field-manor-view-container .fm-dispatched{margin-top:12px;border-top:1px dashed var(--background-modifier-border);padding-top:8px}
.field-manor-view-container .fm-dispatched>summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--text-muted);display:flex;align-items:center;gap:6px;min-height:34px;flex-wrap:wrap}
.field-manor-view-container .fm-dispatched-list{display:flex;flex-direction:column;gap:2px;margin-top:4px;max-height:280px;overflow-y:auto}
.field-manor-view-container .fm-dispatched-row{display:flex;align-items:center;gap:8px;font-size:12px;padding:5px 8px;border-radius:6px;cursor:pointer}
.field-manor-view-container .fm-dispatched-row:hover{background:var(--background-modifier-hover)}
.field-manor-view-container .fm-dispatched-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.82}
.field-manor-view-container .fm-dispatched-tags{display:flex;gap:4px;flex:0 0 auto}
.field-manor-view-container .fm-dispatched-tag{font-size:10px;padding:1px 7px;border-radius:999px;background:var(--background-modifier-border);white-space:nowrap}
.field-manor-view-container .fm-dispatched-tag--ok{background:rgba(16,185,129,.16);color:var(--text-success)}
/* ===== 良田「畦」视图：按主题分畦，一畦一卡；展开的畦占满整行 ===== */
.field-manor-view-container .fm-bedgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:8px;align-items:start}
.field-manor-view-container .fm-bed{border-radius:12px;border:1px solid var(--background-modifier-border);background:var(--background-primary-alt);padding:10px 12px}
.field-manor-view-container .fm-bed.is-open{grid-column:1/-1;border-color:rgba(212,168,90,.55)}
.field-manor-view-container .fm-bed-head{display:flex;align-items:center;gap:8px;cursor:pointer;min-height:32px;flex-wrap:wrap;border-radius:8px}
.field-manor-view-container .fm-bed-head:focus-visible{outline:2px solid var(--interactive-accent);outline-offset:2px}
.field-manor-view-container .fm-bed-ico{opacity:.6;font-size:11px;width:10px;flex:0 0 auto}
.field-manor-view-container .fm-bed-title{font-size:13px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .fm-bed-age{margin-left:auto;font-size:11px;font-weight:700;padding:1px 8px;border-radius:999px;white-space:nowrap;background:var(--background-modifier-border)}
.field-manor-view-container .fm-bed-age.fresh{color:#5a9fd8;background:rgba(90,159,216,.14)}
.field-manor-view-container .fm-bed-age.warm{color:var(--text-warning);background:rgba(198,144,54,.16)}
.field-manor-view-container .fm-bed-age.hot{color:var(--text-error);background:rgba(176,106,90,.18)}
.field-manor-view-container .fm-bed-age.ice{color:var(--text-muted);background:rgba(148,163,184,.18)}
.field-manor-view-container .fm-bed-meta{font-size:11px;opacity:.66;margin-top:4px}
.field-manor-view-container .fm-bed-blocks{margin-top:10px}
.field-manor-view-container .fm-bed-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.field-manor-view-container .fm-bed-actions .fm-btn{flex:0 0 auto;white-space:nowrap;padding:3px 10px;font-size:11px}
/* ===== 筛选维度分组（状态 / 质量 / 来源 / 途径 / 分组） ===== */
.field-manor-view-container .fm-filter-cur{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0 2px;font-size:11px}
.field-manor-view-container .fm-filter-cur-t{opacity:.7;padding:2px 8px;border-radius:999px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-filter-cur-x{padding:1px 8px!important;font-size:11px!important;min-height:0!important}
.field-manor-view-container .fm-fgroup{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}
.field-manor-view-container .fm-fgroup-t{font-size:11px;font-weight:700;opacity:.55;min-width:52px;flex:0 0 auto;letter-spacing:.3px}
.field-manor-view-container .fm-selgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;padding:2px}
.field-manor-view-container .fm-selcard{display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:10px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);cursor:pointer;transition:border-color .15s ease,background .15s ease,box-shadow .15s ease;min-width:0;overflow:hidden}
.field-manor-view-container .fm-selcard:hover{border-color:var(--interactive-accent);background:var(--background-secondary-alt)}
.field-manor-view-container .fm-selcard.on{border-color:var(--interactive-accent);background:rgba(14,165,233,.1);box-shadow:0 0 0 2px rgba(14,165,233,.22)}
.field-manor-view-container .fm-selcard-title{font-size:13px;font-weight:600;line-height:1.4;word-break:break-word;color:var(--text-normal);max-height:2.8em;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.field-manor-view-container .fm-selcard.on .fm-selcard-title{max-height:none;overflow:visible;-webkit-line-clamp:unset}
.field-manor-view-container .fm-selcard-title:empty{display:none}
.field-manor-view-container .fm-selcard.on .fm-selcard-body{max-height:none}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard[draggable]{cursor:grab}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard[draggable]:active{cursor:grabbing}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard.dragging{opacity:.4}
.field-manor-view-container .fm-selcard-body{font-size:12px;line-height:1.5;color:var(--text-muted);white-space:pre-wrap;word-break:break-word;max-height:7.5em;overflow:hidden;transition:max-height .25s ease}
.field-manor-view-container .fm-selcard-body--collapsed{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;max-height:none;overflow:hidden}
.field-manor-view-container .fm-selcard--expanded .fm-selcard-body{max-height:none;-webkit-line-clamp:unset;overflow:visible}
.field-manor-view-container .fm-selcard-dirbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;padding-top:8px;border-top:1px dashed var(--background-modifier-border)}
.field-manor-view-container .fm-selcard-dirlabel{font-size:11px;opacity:.65}
.field-manor-view-container .fm-refchip{display:inline-block;min-width:44px;text-align:center;font-size:12px;padding:5px 12px;border-radius:999px;border:1px solid var(--interactive-accent);color:var(--interactive-accent);background:transparent;cursor:pointer;user-select:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease,opacity .12s ease}
.field-manor-view-container .fm-refchip.active{background:var(--interactive-accent);color:var(--text-on-accent)}
.field-manor-view-container .fm-refchip.disabled{opacity:.45;cursor:not-allowed}
.field-manor-view-container .fm-selcard.on .fm-selcard-body{max-height:none}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard[draggable]{cursor:grab}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard[draggable]:active{cursor:grabbing}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard.dragging{opacity:.4}
.field-manor-view-container .fm-selcard--more{justify-content:center;align-items:center;text-align:center;color:var(--interactive-accent);font-weight:700;border-style:dashed;background:transparent}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard.on .fm-selcard-title{max-height:2.8em;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.field-manor-view-container .fm-selgrid--clamp .fm-selcard.on .fm-selcard-body{max-height:4.5em;overflow:hidden}
.field-manor-view-container [id^="fm-sec-"]{scroll-margin-top:54px}

.field-manor-view-container .fm-stallgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-top:10px}
.field-manor-view-container .fm-stall{border-radius:12px;padding:12px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);cursor:pointer;transition:border-color .15s ease,background .15s ease,transform .15s ease;display:flex;flex-direction:column;gap:4px;min-width:0;overflow:hidden}
.field-manor-view-container .fm-stall:hover{border-color:var(--interactive-accent);background:var(--background-secondary-alt);transform:translateY(-1px)}
.field-manor-view-container .fm-stall-title{font-size:13px;font-weight:700;color:var(--text-normal);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .fm-stall-count{font-size:11px;opacity:.6}
.field-manor-view-container .fm-stall-preview{margin-top:4px;display:flex;flex-direction:column;gap:2px;max-height:calc(1.4em * 5 + 8px);overflow:hidden}
.field-manor-view-container .fm-stall-line{font-size:11px;line-height:1.4;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 工坊：原料序号 / 产物重复卡片 / 防重复预警条 */
.field-manor-view-container .fm-ws-no{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;margin-right:5px;border-radius:5px;font-size:10px;font-weight:800;line-height:1;background:var(--interactive-accent);color:var(--text-on-accent);vertical-align:1px}
.field-manor-view-container .fm-dupbar{display:flex;align-items:center;gap:8px;margin-top:10px;padding:9px 12px;border-radius:10px;font-size:12px;line-height:1.6;color:var(--text-normal)}
.field-manor-view-container .fm-dupbar-ico{flex:0 0 auto;font-size:15px}
.field-manor-view-container .fm-dupbar-txt{flex:1;min-width:0}
.field-manor-view-container .fm-dupbar b{font-weight:800}
.field-manor-view-container .fm-dupbar--block{background:rgba(239,68,68,.10);border:1px solid rgba(239,68,68,.42)}
.field-manor-view-container .fm-dupbar--warn{background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.42)}
.field-manor-view-container .fm-card--dupwarn{border-color:rgba(245,158,11,.55)!important}
.field-manor-view-container .fm-card--dupblock{border-color:rgba(239,68,68,.6)!important;box-shadow:0 0 0 1px rgba(239,68,68,.25)}
.field-manor-view-container .hb-synth-dup{margin-bottom:2px}
/* 集市仪表盘：市场交易数据 + 概况（纯数字格 + 漏斗条 + 方向榜，轻量不卡） */
.field-manor-view-container .fm-mdash{margin-top:10px;padding:12px;border-radius:12px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-mdash-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:8px}
.field-manor-view-container .fm-mdash-cell{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 6px;border-radius:10px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);min-width:0}
.field-manor-view-container .fm-mdash-num{font-size:20px;font-weight:800;line-height:1.15;font-family:var(--fm-serif);font-variant-numeric:tabular-nums;color:var(--text-normal)}
.field-manor-view-container .fm-mdash-lab{font-size:11px;color:var(--text-muted);white-space:nowrap}
.field-manor-view-container .fm-mdash-funnel{margin-top:10px;display:flex;flex-direction:column;gap:6px}
.field-manor-view-container .fm-mdash-row{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--text-muted)}
.field-manor-view-container .fm-mdash-row .fm-mdash-name{flex:0 0 82px;color:var(--text-normal);font-weight:600;white-space:nowrap}
.field-manor-view-container .fm-mdash-track{flex:1;min-width:0;height:8px;border-radius:999px;background:var(--background-modifier-border);overflow:hidden}
.field-manor-view-container .fm-mdash-fill{display:block;height:100%;border-radius:999px;background:var(--interactive-accent);transition:width .2s ease}
.field-manor-view-container .fm-mdash-val{flex:0 0 auto;font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--text-normal);font-weight:700}
.field-manor-view-container .fm-mdash-top{margin-top:10px;display:flex;flex-direction:column;gap:5px}
.field-manor-view-container .fm-mdash-dir{display:flex;align-items:center;gap:8px;font-size:12px}
.field-manor-view-container .fm-mdash-dir .fm-mdash-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-normal)}
.field-manor-view-container .fm-mdash-note{margin-top:8px;font-size:11px;opacity:.72;line-height:1.5}
/* 牧场第二去向「待交易」的配色：紫（与工坊的紫队列区分开，用更冷的靛紫） */
.field-manor-view-container .fm-queue-chip--trade{background:rgba(139,92,246,.14);border-color:rgba(139,92,246,.42);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal))}
.field-manor-view-container .fm-badge--trade{background:rgba(139,92,246,.16);border:1px solid rgba(139,92,246,.42);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal))}
@media (max-width:600px){.field-manor-view-container .fm-mdash-grid{grid-template-columns:repeat(2,1fr)}.field-manor-view-container .fm-mdash-row .fm-mdash-name{flex:0 0 72px}}
.field-manor-view-container .fm-ranklist{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.field-manor-view-container .fm-rankrow{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;background:var(--background-primary-alt);border:1px solid var(--background-modifier-border);cursor:pointer;transition:border-color .15s ease,background .15s ease}
.field-manor-view-container .fm-rankrow:hover{border-color:var(--interactive-accent);background:var(--background-secondary-alt)}
.field-manor-view-container .fm-rank-no{font-size:14px;font-weight:800;width:24px;text-align:center;color:var(--interactive-accent);flex:0 0 auto}
.field-manor-view-container .fm-rank-main{flex:1;min-width:0}
.field-manor-view-container .fm-rank-title{font-size:13px;font-weight:600;color:var(--text-normal);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .fm-rank-bar{height:6px;border-radius:999px;background:var(--background-modifier-border);overflow:hidden;margin:4px 0}
.field-manor-view-container .fm-rank-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#c69036,#c25a5a)}
.field-manor-view-container .fm-rank-meta{font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field-manor-view-container .fm-rank-val{font-size:16px;font-weight:800;color:var(--text-normal);flex:0 0 auto}

.field-manor-view-container .bb{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);backdrop-filter:blur(3px);padding:18px;box-sizing:border-box;animation:bb-fade .18s ease}
@keyframes bb-fade{from{opacity:0}to{opacity:1}}
.field-manor-view-container .bb__config{width:min(560px,94vw);max-height:90vh;overflow-y:auto;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:18px;padding:22px 24px;box-shadow:0 20px 60px rgba(0,0,0,.4)}
.field-manor-view-container .bb__config-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}
.field-manor-view-container .bb__config-head h3{margin:0;font-size:18px;font-weight:800;color:var(--text-normal)}
.field-manor-view-container .bb__config-sub{margin:0 0 16px;font-size:13px;opacity:.66;line-height:1.5}
.field-manor-view-container .bb__presets{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px}
.field-manor-view-container .bb__preset{border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);border-radius:12px;padding:10px 16px;font-size:14px;font-weight:700;cursor:pointer;transition:filter .12s ease,transform .12s ease,border-color .12s ease}
.field-manor-view-container .bb__preset:hover:not(:disabled){filter:brightness(1.12);transform:translateY(-1px)}
.field-manor-view-container .bb__preset.is-active{border-color:var(--interactive-accent);background:var(--interactive-accent);color:var(--text-on-accent)}
.field-manor-view-container .bb__preset.is-disabled{opacity:.4;cursor:not-allowed}
.field-manor-view-container .bb__preview{border-radius:14px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);padding:12px 14px;margin-bottom:18px}
.field-manor-view-container .bb__preview-title{font-size:12px;font-weight:700;opacity:.7;margin-bottom:8px}
.field-manor-view-container .bb__preview-card{display:flex;gap:10px;align-items:flex-start;padding:8px;background:var(--background-primary-alt);border-radius:10px;margin-bottom:6px}
.field-manor-view-container .bb__preview-idx{flex:0 0 auto;width:22px;height:22px;border-radius:50%;background:var(--interactive-accent);color:var(--text-on-accent);font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center}
.field-manor-view-container .bb__preview-body{min-width:0}
.field-manor-view-container .bb__preview-t{font-size:13px;font-weight:600;color:var(--text-normal);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field-manor-view-container .bb__preview-c{font-size:11px;opacity:.6;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .bb__preview-more{font-size:11px;opacity:.5;text-align:center;margin-top:4px}
.field-manor-view-container .bb__config-foot{display:flex;justify-content:flex-end;gap:10px;align-items:center}

.field-manor-view-container .bb__review{width:min(680px,96vw);max-height:94vh;display:flex;flex-direction:column;background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:18px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.4)}
.field-manor-view-container .bb__bar{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--background-modifier-border);background:var(--background-primary)}
.field-manor-view-container .bb-bar-btn{appearance:none;border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer}
.field-manor-view-container .bb-bar-btn:hover{background:var(--interactive-hover)}
.field-manor-view-container .bb__progress{position:relative;flex:1;height:22px;background:var(--background-modifier-border);border-radius:999px;overflow:hidden}
.field-manor-view-container .bb__progress-fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#c69036,#5aa88c);transition:width .25s ease;border-radius:999px}
.field-manor-view-container .bb__progress-txt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:var(--text-normal);text-shadow:0 1px 2px rgba(0,0,0,.15)}
.field-manor-view-container .bb__meta{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:7px 16px;font-size:11px;opacity:.72;border-bottom:1px solid var(--background-modifier-border)}
.field-manor-view-container .bb__hint{font-size:10px;opacity:.7}
.field-manor-view-container .bb__filter{display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap}
.field-manor-view-container .bb__filter-label{font-size:12px;font-weight:700;opacity:.7;flex:0 0 auto}
.field-manor-view-container .bb__filter-list{display:flex;gap:6px;flex-wrap:wrap}
.field-manor-view-container .bb__filter-chip{border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:filter .12s ease,border-color .12s ease}
.field-manor-view-container .bb__filter-chip:hover{filter:brightness(1.12)}
.field-manor-view-container .bb__filter-chip.is-active{border-color:var(--interactive-accent);background:var(--interactive-accent);color:var(--text-on-accent)}
.field-manor-view-container .bb__scroll{flex:1;overflow-y:auto;padding:16px;scroll-behavior:smooth}
.field-manor-view-container .bb-empty{text-align:center;opacity:.5;padding:40px;font-size:13px}
.field-manor-view-container .bb-card{background:var(--background-secondary);border:1px solid var(--background-modifier-border);border-radius:14px;padding:16px;box-shadow:0 2px 10px rgba(0,0,0,.1);transition:opacity .2s ease}
.field-manor-view-container .bb-card--skipped{opacity:.55}
.field-manor-view-container .bb-card__top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.field-manor-view-container .bb-card__idx{font-size:13px;font-weight:800;color:var(--interactive-accent)}
.field-manor-view-container .bb-card__idxsep{opacity:.4;margin:0 2px}
.field-manor-view-container .bb-card__pills{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.field-manor-view-container .bb-pill{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;border:1px solid transparent;white-space:nowrap}
.field-manor-view-container .bb-pill--fresh{background:rgba(16,185,129,.14);border-color:rgba(16,185,129,.4);color:var(--text-success)}
.field-manor-view-container .bb-pill--ripe{background:rgba(245,158,11,.16);border-color:rgba(245,158,11,.45);color:var(--text-warning)}
.field-manor-view-container .bb-pill--picked{background:rgba(14,165,233,.14);border-color:rgba(14,165,233,.4);color:var(--text-accent)}
.field-manor-view-container .bb-pill--neutral{background:var(--background-modifier-border);color:var(--text-muted)}
.field-manor-view-container .bb-pill--skip{background:rgba(139,92,246,.16);border-color:rgba(139,92,246,.4);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal))}
.field-manor-view-container .bb-card__title{font-size:16px;font-weight:800;line-height:1.35;color:var(--text-normal);margin-bottom:10px;word-break:break-word}
.field-manor-view-container .bb-card__body{font-size:14px;line-height:1.75;color:var(--text-normal);white-space:pre-wrap;word-break:break-word;max-height:42vh;overflow-y:auto;padding:10px 14px;background:var(--background-primary-alt);border-radius:10px;border:1px solid var(--background-modifier-border)}
.field-manor-view-container .bb-card__body--expanded{max-height:64vh}
.field-manor-view-container .bb-link{margin-top:8px;background:none;border:none;color:var(--interactive-accent);cursor:pointer;font-size:12px;font-weight:600;padding:2px 0}
.field-manor-view-container .bb-link:hover{text-decoration:underline}
.field-manor-view-container .bb-donenote{margin-top:10px;font-size:12px;font-weight:700;color:var(--text-success);background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.35);border-radius:8px;padding:6px 10px}
.field-manor-view-container .bb-card__ops{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.field-manor-view-container .bb-btn{position:relative;display:inline-flex;align-items:center;gap:6px;border-radius:10px!important;border:1px solid var(--background-modifier-border);padding:8px 14px;cursor:pointer;background:var(--interactive-normal);color:var(--text-normal);font-size:13px;font-weight:700;transition:filter .12s ease,transform .12s ease,border-color .12s ease}
.field-manor-view-container .bb-btn:hover:not(:disabled){filter:brightness(1.12);transform:translateY(-1px)}
.field-manor-view-container .bb-btn:disabled{opacity:.5;cursor:not-allowed}
.field-manor-view-container .bb-btn--primary{background:var(--interactive-accent);color:var(--text-on-accent);border-color:transparent}
.field-manor-view-container .bb-btn--danger{background:rgba(244,63,94,.14);border-color:rgba(244,63,94,.45);color:var(--text-error)}
.field-manor-view-container .bb-btn--ghost{background:transparent}
.field-manor-view-container .bb-btn--skip{background:rgba(139,92,246,.1);border-color:rgba(139,92,246,.3);color:color-mix(in srgb, var(--interactive-accent) 80%, var(--text-normal))}
.field-manor-view-container .bb-btn__key{font-size:10px;font-weight:800;opacity:.6;background:color-mix(in srgb, var(--text-normal) 12%, transparent);border-radius:4px;padding:1px 5px;min-width:14px;text-align:center}
.field-manor-view-container .bb-x{appearance:none;border:none;background:transparent;color:var(--text-muted);font-size:16px;cursor:pointer;padding:4px 8px;border-radius:8px;line-height:1}
.field-manor-view-container .bb-x:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.field-manor-view-container .bb__dir{border-top:1px solid var(--background-modifier-border);padding:12px 16px;background:var(--background-primary)}
.field-manor-view-container .bb__dir-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:8px;flex-wrap:wrap}
.field-manor-view-container .bb__dir-title{font-size:13px;font-weight:800;color:var(--text-normal)}
.field-manor-view-container .bb__dir-tip{font-size:11px;opacity:.6}
.field-manor-view-container .bb__dir-list{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.field-manor-view-container .bb__dir-none{font-size:12px;opacity:.5}
.field-manor-view-container .bb__dir-chip{border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:filter .12s ease,border-color .12s ease}
.field-manor-view-container .bb__dir-chip:hover{filter:brightness(1.12)}
.field-manor-view-container .bb__dir-chip.is-active{border-color:var(--interactive-accent);background:var(--interactive-accent);color:var(--text-on-accent)}
.field-manor-view-container .bb__dir-input{flex:1;min-width:200px;background:var(--background-primary);color:var(--text-normal);border:1px solid var(--background-modifier-border);border-radius:10px;padding:8px 12px;font-size:13px}
.field-manor-view-container .bb__dir-input:focus{outline:none;border-color:var(--interactive-accent);box-shadow:0 0 0 2px rgba(56,189,248,.18)}
@media (max-width:600px){.field-manor-view-container .bb{padding:8px}.field-manor-view-container .bb__config,.field-manor-view-container .bb__review{border-radius:14px}.field-manor-view-container .bb-card__ops .bb-btn{flex:1 1 calc(50% - 4px);justify-content:center}.field-manor-view-container .bb__hint{display:none}}
@media (max-width:600px){.field-manor-view-container .bb{position:fixed;inset:0;z-index:99999;padding:0;display:flex;align-items:stretch;justify-content:center;background:color-mix(in srgb,var(--background-primary) 86%,transparent)}.field-manor-view-container .bb__config,.field-manor-view-container .bb__review{width:100vw;max-width:100vw;max-height:100vh;height:100vh;height:100dvh;border-radius:0;border:none;box-shadow:none}.field-manor-view-container .bb__scroll{touch-action:pan-y;-webkit-overflow-scrolling:touch}.field-manor-view-container .bb__review.is-swiping .bb-card{pointer-events:none}.field-manor-view-container .bb-card__body{font-size:15px;line-height:1.6}.field-manor-view-container .bb-card__ops{position:sticky;bottom:0;background:var(--background-secondary);padding-top:10px}}
@media (max-width:600px){.field-manor-view-container .bb__swipehint{display:flex}}
.field-manor-view-container .bb__swipehint{display:none;align-items:center;justify-content:center;gap:6px;font-size:11px;opacity:.55;padding:6px 12px;border-top:1px solid var(--background-modifier-border)}
.field-manor-view-container .bb__summary{display:flex;flex-direction:column;gap:8px;padding:10px 14px;border-top:1px solid var(--background-modifier-border);background:var(--background-secondary)}
.field-manor-view-container .bb__summary-txt{font-size:12px;font-weight:700;opacity:.85}
.field-manor-view-container .bb__summary-ops{display:flex;gap:8px;flex-wrap:wrap}

.field-manor-view-container{--fm-radius:14px;--fm-gap:10px;--fm-paper:color-mix(in srgb,#ece3d0 8%,var(--background-primary));--fm-surface:color-mix(in srgb,#ece3d0 5%,var(--background-primary));--fm-card-bg:var(--fm-paper);--fm-card-border:color-mix(in srgb,var(--background-modifier-border) 72%,#c9b896 28%);--fm-neu-dark:rgba(150,128,92,.28);--fm-neu-light:rgba(255,252,244,.55);--fm-neu:0 3px 9px var(--fm-neu-dark);--fm-neu-hover:0 5px 13px var(--fm-neu-dark);--fm-neu-press:inset 0 2px 6px var(--fm-neu-dark);--fm-field:#bda878;--fm-pasture:#84a892;--fm-workshop:#b08f74;--fm-market:#c0855e;--fm-fishery:#84a3b3;--fm-barn:#a89a6e;--fm-log:#8a9c78;--fm-serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Songti SC","STSong",serif;font-family:var(--font-interface);color:var(--text-normal)}
.field-manor-view-container{background:linear-gradient(160deg,color-mix(in srgb,#efe7d6 6%,var(--background-primary)),color-mix(in srgb,#e7ecdb 5%,var(--background-primary))),url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.45'/%3E%3C/svg%3E");background-size:auto,150px;background-blend-mode:normal,overlay;min-height:100%}
.field-manor-view-container .fm-section{background:var(--fm-surface);border-radius:var(--fm-radius);box-shadow:var(--fm-neu);transition:box-shadow .2s ease,transform .2s ease,border-color .2s ease}
.field-manor-view-container .fm-section:hover{box-shadow:0 5px 14px var(--fm-neu-dark)}
.field-manor-view-container .fm-section::before{width:4px;border-radius:var(--fm-radius) 0 0 var(--fm-radius)}
.field-manor-view-container .fm-topbar{top:34px;padding:8px 0;gap:8px;background:var(--background-primary);box-shadow:0 1px 0 var(--background-modifier-border)}
.field-manor-view-container .fm-topbar .fm-chip{padding:7px 14px;font-weight:600;transition:background .15s ease,transform .15s ease,box-shadow .15s ease}
.field-manor-view-container .fm-topbar .fm-chip.active{box-shadow:0 2px 6px var(--fm-neu-dark)}
.field-manor-view-container .fm-card{margin:0 0 var(--fm-gap);padding:13px 15px;border-radius:13px;background:var(--fm-card-bg);border:1px solid var(--fm-card-border);box-shadow:var(--fm-neu);position:relative;overflow:hidden;transition:border-color .18s ease,box-shadow .18s ease,transform .18s ease}
.field-manor-view-container .fm-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--interactive-accent);opacity:0;transition:opacity .15s ease}
.field-manor-view-container .fm-card:hover{border-color:var(--interactive-accent);box-shadow:0 5px 14px var(--fm-neu-dark)}
/* P3：卡片永远中性 —— 以上按 section 给卡片左侧上色的规则已删除，状态色只走卡片顶部七态 pill */
.field-manor-view-container .fm-card.is-focus{border-color:var(--interactive-accent);box-shadow:var(--fm-neu-press),0 0 0 1px var(--interactive-accent)}
.field-manor-view-container .fm-card-title{font-weight:600}
.field-manor-view-container .fm-card-meta{font-size:11px;opacity:.6;margin-top:6px;display:flex;gap:8px;flex-wrap:wrap}
.field-manor-view-container .fm-empty{padding:18px 14px;border:1px dashed var(--background-modifier-border);border-radius:12px;background:var(--background-primary-alt);opacity:.85;justify-content:center;font-size:12px;color:var(--text-muted)}
.field-manor-view-container .fm-empty .fm-empty-ico{font-size:22px;margin-right:8px}
.field-manor-view-container .fm-empty-action{margin-left:auto;padding:4px 10px;border:1px solid var(--interactive-accent);border-radius:8px;background:var(--interactive-accent);color:var(--text-on-accent);font-size:11px;cursor:pointer}
.field-manor-view-container .fm-group{border:1px solid var(--background-modifier-border);border-radius:12px;margin:10px 0;overflow:hidden;background:var(--background-secondary)}
.field-manor-view-container .fm-group-head{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer;font-weight:700;font-size:13px;user-select:none}
.field-manor-view-container .fm-group-head:hover{background:var(--background-primary-alt)}
.field-manor-view-container .fm-group-badge{margin-left:auto;font-size:11px;font-weight:700;padding:1px 8px;border-radius:999px;background:var(--interactive-accent);color:var(--text-on-accent)}
.field-manor-view-container .fm-group-body{padding:4px 12px 12px}
.field-manor-view-container .fm-sortbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}
.field-manor-view-container .fm-select{appearance:none;background:var(--interactive-normal);color:var(--text-normal);border:1px solid var(--background-modifier-border);border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer}
.field-manor-view-container .fm-filterchip{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);border-radius:999px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer}
.field-manor-view-container .fm-filterchip .fm-x{opacity:.6}
.field-manor-view-container .fm-filterchip .fm-x:hover{opacity:1;color:var(--text-error)}
.field-manor-view-container .bb__progress{height:8px;border-radius:999px;background:var(--background-modifier-border);overflow:hidden;margin:10px 0}
.field-manor-view-container .bb__progress > i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#7cb8d8,#5a9fd8);transition:width .25s ease}
.field-manor-view-container .bb__toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--background-primary);color:var(--text-normal);border:1px solid var(--interactive-accent);box-shadow:0 6px 22px rgba(0,0,0,.22);border-radius:999px;padding:8px 16px;font-size:12px;font-weight:600;z-index:50;animation:bbToastIn .2s ease}
@keyframes bbToastIn{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
.field-manor-view-container .fm-fab{position:fixed;right:22px;bottom:22px;display:flex;flex-direction:column;gap:10px;z-index:40}
.field-manor-view-container .fm-fab-btn{width:46px;height:46px;border-radius:50%;border:none;background:var(--interactive-accent);color:var(--text-on-accent);font-size:20px;cursor:pointer;box-shadow:0 6px 18px rgba(14,165,233,.4);display:flex;align-items:center;justify-content:center;transition:transform .15s ease,filter .15s ease}
.field-manor-view-container .fm-fab-btn:hover{transform:translateY(-2px);filter:brightness(1.08)}
.field-manor-view-container .fm-fab-btn.ghost{background:var(--interactive-normal);color:var(--text-normal);box-shadow:0 5px 14px var(--fm-neu-dark)}
/* 暗色变体：以 Obsidian 的 body.theme-dark 为准（prefers-color-scheme 在 Obsidian 内不可靠，
   否则深色主题下会误用浅色羊皮纸变体，导致浅字配浅底、文字几乎看不见） */
.field-manor-view-container.fm-dark{--fm-paper:color-mix(in srgb,#26221b 6%,var(--background-primary));--fm-surface:color-mix(in srgb,#2a261f 4%,var(--background-primary));--fm-card-bg:color-mix(in srgb,#2a261f 4%,var(--background-primary));--fm-card-border:color-mix(in srgb,var(--background-modifier-border) 70%,#3c372c 30%);--fm-neu-dark:rgba(0,0,0,.4);--fm-neu-light:rgba(255,244,224,.04);--fm-neu:0 3px 9px var(--fm-neu-dark);--fm-neu-hover:0 5px 13px var(--fm-neu-dark);--fm-neu-press:inset 0 2px 6px var(--fm-neu-dark);background:linear-gradient(160deg,color-mix(in srgb,#2a261f 7%,var(--background-primary)),color-mix(in srgb,#222a22 5%,var(--background-primary)))}
.field-manor-view-container.fm-dark .fm-sec-head{background:color-mix(in srgb,#2a261f 30%,var(--background-primary))}
.field-manor-view-container.fm-dark .fm-hero{color:var(--text-normal);background:linear-gradient(180deg,#2a3a44 0%,#3a4133 40%,#5a4a2c 72%,#33271a 100%);box-shadow:0 6px 22px rgba(0,0,0,.45),inset 0 0 60px rgba(0,0,0,.4)}
.field-manor-view-container.fm-dark .fm-hero>div:last-child{color:var(--text-muted)}
.field-manor-view-container.fm-dark .fm-hero .fm-stat-num,.field-manor-view-container.fm-dark .fm-hero .fm-stat-label{color:var(--text-normal)}
/* 地景图内的文字改为 color-mix(田区色, --text-normal) 自动跟随主题，故此处只保留底色覆盖，
   不再硬编码浅色文字（否则会盖掉新规则、失去「田区色 = 文字色」的语义） */
.field-manor-view-container.fm-dark .fm-estate{background:linear-gradient(180deg,color-mix(in srgb,#2a261f 34%,var(--background-primary)),color-mix(in srgb,#26221b 18%,var(--background-primary)))}
.field-manor-view-container.fm-dark .fm-estate-house{background:radial-gradient(120% 120% at 50% 0%,color-mix(in srgb,var(--fm-log) 30%,#2a261f),#2a261f)}
.field-manor-view-container.fm-dark .fm-section--log{border-top-color:var(--fm-log)}
.field-manor-view-container.fm-dark .fm-section--field{border-top-color:var(--fm-field)}
.field-manor-view-container.fm-dark .fm-section--pasture{border-top-color:var(--fm-pasture)}
.field-manor-view-container.fm-dark .fm-section--workshop{border-top-color:var(--fm-workshop)}
.field-manor-view-container.fm-dark .fm-section--market{border-top-color:var(--fm-market)}
.field-manor-view-container.fm-dark .fm-section--fishery{border-top-color:var(--fm-fishery)}
.field-manor-view-container.fm-dark .fm-section--barn{border-top-color:var(--fm-barn)}

/* === 庄园皮肤增强：麦田 · 油画质感 === */
.field-manor-view-container .fm-title,.field-manor-view-container .fm-subhead,.field-manor-view-container .fm-hero,.field-manor-view-container .fm-estate-head,.field-manor-view-container .fm-estate-house-name{font-family:var(--fm-serif)}
.field-manor-view-container .fm-hero{position:relative;overflow:hidden;color:var(--text-normal);border:1px solid color-mix(in srgb,var(--fm-card-border) 55%,#b8945a);background:radial-gradient(140% 90% at 50% -25%,rgba(255,242,205,.9),rgba(255,242,205,0) 55%),linear-gradient(180deg,#bcd2dc 0%,#d9d6b0 38%,#e6cf90 56%,#cda85c 74%,#9c7637 100%);box-shadow:0 6px 22px rgba(80,55,25,.22),inset 0 0 70px rgba(120,85,40,.2)}
.field-manor-view-container .fm-hero::before{content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(115deg,rgba(255,255,255,.05) 0 2px,rgba(70,45,20,.04) 2px 5px)}
.field-manor-view-container .fm-hero::after{background:radial-gradient(170px 90px at 90% 0%,rgba(255,242,205,.55),transparent 70%);opacity:.9}
.field-manor-view-container .fm-hero>div:last-child{color:var(--text-muted)}
.field-manor-view-container .fm-hero .fm-stat-num,.field-manor-view-container .fm-hero .fm-stat-label{color:var(--text-normal)}
/* === 触屏：hover 在触摸设备上会「粘」在最后一次点按的元素上 ===
   点过的卡片会一直保持抬起/高亮/重阴影，让人分不清「已选中」与「刚点过」。
   已有 42 条 :hover 规则，逐条包 @media(hover:hover) 成本高，这里在 coarse 下统一解掉位移与阴影。 */
@media (pointer:coarse){
  .field-manor-view-container .fm-section:hover,
  .field-manor-view-container .fm-card:hover,
  .field-manor-view-container .fm-selcard:hover,
  .field-manor-view-container .fm-row:hover,
  .field-manor-view-container .fm-btn:hover,
  .field-manor-view-container .fm-chip:hover,
  .field-manor-view-container .fm-mood-btn:hover,
  .field-manor-view-container .fm-estate-plot:hover{transform:none!important;box-shadow:none!important;filter:none!important}
}
/* 触屏触摸基线：补齐此前漏掉的 11 类小热区（此前只有 btn/chip/tab/dp-opt 有 40px） */
@media (pointer:coarse){
  .field-manor-view-container .fm-pill-act,
  .field-manor-view-container .fm-dir-del,
  .field-manor-view-container .fm-dir-edit,
  .field-manor-view-container .fm-mood,
  .field-manor-view-container .fm-refchip,
  .field-manor-view-container .fm-pmenu-item,
  .field-manor-view-container .fm-filterchip,
  .field-manor-view-container .fm-select,
  .field-manor-view-container .fm-dp-search{min-height:40px;display:inline-flex;align-items:center}
}
@media (pointer:coarse){.field-manor-view-container .fm-staton{min-height:40px;display:inline-flex;align-items:center;padding:2px 10px}}
/* 水印 emoji：原牧场变体是 36px/opacity .14/旋转，其余是 34px/opacity .1 —— 统一回基准 */
.field-manor-view-container .fm-section--pasture::after{font-size:34px;opacity:.1;transform:none}
/* 补齐此前没有右下角水印的分区 */
.field-manor-view-container .fm-section--log::after{content:"📅"}
.field-manor-view-container .fm-section--todo::after{content:"✅"}
.field-manor-view-container .fm-section--flash::after{content:"💡"}
.field-manor-view-container .fm-section--planned::after{content:"🗓"}
/* === 心情气候（首页常驻独立板块，从知识节气拆出） === */
.field-manor-view-container .fm-section--mood{border-top:3px solid #d982a8}
.field-manor-view-container .fm-section--mood::before{background:linear-gradient(180deg,#e8a2c0,#cf7b9f)}
.field-manor-view-container .fm-section--mood::after{content:"💖";right:12px;bottom:8px}
.field-manor-view-container .fm-mood-btn{display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 9px;border-radius:10px;cursor:pointer;font-family:inherit;border:1px solid var(--background-modifier-border);background:var(--interactive-normal);color:var(--text-normal);transition:border-color .15s ease,background .15s ease}
.field-manor-view-container .fm-mood-btn:hover{border-color:var(--interactive-accent)}
.field-manor-view-container .fm-mood-btn.on{border-color:var(--interactive-accent);background:var(--interactive-accent);color:var(--text-on-accent)}
@media (max-width:600px){.field-manor-view-container .fm-mood-btn{min-height:44px}}
/* 工坊候选卡：单一状态徽章 + 字数 + 右上角加入按钮 */
.field-manor-view-container .fm-selcard-st{flex:none;font-size:10px;line-height:1;padding:2px 6px;border-radius:999px;white-space:nowrap}
.field-manor-view-container .fm-selcard-len{flex:none;font-size:9.5px;opacity:.45;white-space:nowrap;font-variant-numeric:tabular-nums;padding-left:6px}
.field-manor-view-container .fm-selcard-st{margin-right:2px}
.field-manor-view-container .fm-btn-add{flex:none;min-width:30px;height:26px;padding:0 8px;font-size:12px;line-height:1}
.field-manor-view-container .fm-btn-add.on{background:var(--interactive-accent);color:var(--text-on-accent);border-color:var(--interactive-accent)}
@media (max-width:600px){.field-manor-view-container .fm-selcard-len{display:none}}
/* === 庄园全景 · 七大田区地景图（把散开的板块收束为「一座庄园」） === */
.field-manor-view-container .fm-estate{position:relative;margin:10px 0 4px;padding:14px 16px 16px;border-radius:var(--fm-radius);background:repeating-linear-gradient(180deg,rgba(120,90,50,.045) 0 1px,transparent 1px 5px),linear-gradient(180deg,color-mix(in srgb,#efe2c4 34%,var(--background-primary)),color-mix(in srgb,#e3d3a8 16%,var(--background-primary)));border:1px solid var(--fm-card-border);box-shadow:var(--fm-neu);overflow:hidden}
.field-manor-view-container .fm-estate-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-weight:700;font-size:13px;color:color-mix(in srgb,var(--fm-log) 45%,var(--text-normal));margin-bottom:12px}
.field-manor-view-container .fm-estate-season{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;color:color-mix(in srgb,var(--fm-log) 52%,var(--text-normal));padding:2px 8px;border-radius:999px;border:1px solid color-mix(in srgb,var(--fm-log) 42%,var(--fm-card-border));background:color-mix(in srgb,var(--fm-log) 12%,transparent)}
.field-manor-view-container .fm-estate-grid{position:relative;display:grid;gap:8px;grid-template-columns:1fr 1.15fr 1fr;grid-template-rows:auto auto auto;grid-template-areas:"field house pasture" "workshop house market" "fishery barn solar"}
.field-manor-view-container .fm-estate-plot{appearance:none;-webkit-appearance:none;position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:13px 10px 12px;min-height:88px;overflow:hidden;border-radius:2px;border:1px solid color-mix(in srgb,var(--plot) 30%,var(--fm-card-border));background:color-mix(in srgb,var(--plot) 9%,var(--fm-card-bg));cursor:pointer;transition:border-color .15s ease,background .2s ease;text-align:center;font-family:var(--font-interface)}
.field-manor-view-container .fm-estate-plot::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--plot);opacity:.5;transition:height .18s ease,opacity .18s ease}
.field-manor-view-container .fm-estate-plot:hover{border-color:color-mix(in srgb,var(--plot) 72%,var(--fm-card-border));box-shadow:var(--fm-neu-hover)}
.field-manor-view-container .fm-estate-plot:focus-visible{outline:2px solid var(--plot);outline-offset:2px}
/* 有活的田区跳出来、空田安静下来：小面积高饱和（垄带+数字+实心圆点），不整块铺色 */
.field-manor-view-container .fm-estate-plot.is-active{border-color:color-mix(in srgb,var(--plot) 76%,var(--fm-card-border))}
.field-manor-view-container .fm-estate-plot.is-active::before{height:4px;opacity:1}
.field-manor-view-container .fm-estate-plot.is-empty .fm-estate-pin{opacity:.6}
.field-manor-view-container .fm-estate-dot{width:6px;height:6px;border-radius:50%;background:var(--plot);opacity:0;flex:0 0 auto;transition:opacity .18s ease}
.field-manor-view-container .fm-estate-plot.is-active .fm-estate-dot{opacity:1}
.field-manor-view-container .fm-estate-mid{display:flex;align-items:baseline;justify-content:center;gap:6px}
.field-manor-view-container .fm-estate-todo{font-size:10.5px;font-weight:700;line-height:1;color:color-mix(in srgb,var(--plot) 55%,var(--text-normal));white-space:nowrap}
/* 壅（堵）：待理量超阈值时垄带与数字转红土警示色，一眼看出哪间坊堵了 */
.field-manor-view-container .fm-estate-plot.is-blocked{border-color:color-mix(in srgb,#b4552d 68%,var(--fm-card-border))}
.field-manor-view-container .fm-estate-plot.is-blocked::before{background:#b4552d;height:4px;opacity:1}
.field-manor-view-container .fm-estate-plot.is-blocked .fm-estate-todo,.field-manor-view-container .fm-estate-plot.is-blocked .fm-estate-num{color:var(--text-error)}
.field-manor-view-container .fm-estate-top{display:flex;align-items:center;justify-content:center;gap:5px;max-width:100%}
.field-manor-view-container .fm-estate-pin{font-size:15px;line-height:1;flex:0 0 auto}
.field-manor-view-container .fm-estate-label{font-size:12px;font-weight:700;line-height:1.25;color:color-mix(in srgb,var(--plot) 42%,var(--text-normal));max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .fm-estate-num{font-size:24px;font-weight:800;line-height:1.1;font-family:var(--fm-serif);font-variant-numeric:tabular-nums;color:color-mix(in srgb,var(--plot) 50%,var(--text-normal))}
.field-manor-view-container .fm-estate-plot.is-active .fm-estate-num{font-size:26px;color:var(--plot)}
.field-manor-view-container .fm-estate-state{font-size:10.5px;line-height:1.2;color:var(--text-muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.field-manor-view-container .fm-estate-plot.is-active .fm-estate-state{color:color-mix(in srgb,var(--plot) 55%,var(--text-normal));font-weight:600}
.field-manor-view-container .fm-estate--field{grid-area:field}.field-manor-view-container .fm-estate--pasture{grid-area:pasture}.field-manor-view-container .fm-estate--workshop{grid-area:workshop}.field-manor-view-container .fm-estate--market{grid-area:market}.field-manor-view-container .fm-estate--fishery{grid-area:fishery}.field-manor-view-container .fm-estate--barn{grid-area:barn}.field-manor-view-container .fm-estate--solar{grid-area:solar}
/* 关闭高级模块时：渔场 / 堆肥退出地景，节气横跨末行 */
.field-manor-view-container .fm-estate-grid.compact{grid-template-areas:"field house pasture" "workshop house market" "solar solar solar"}
.field-manor-view-container .fm-estate-house{position:relative;z-index:1;grid-area:house;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:12px 8px;border-radius:6px;border:1.5px solid color-mix(in srgb,var(--fm-log) 55%,var(--fm-card-border));background:var(--fm-card-bg);box-shadow:inset 0 0 0 3px var(--fm-card-bg),inset 0 0 0 4.5px color-mix(in srgb,var(--fm-log) 40%,var(--fm-card-border));text-align:center}
.field-manor-view-container .fm-estate-house-name{font-weight:800;font-size:13px;color:color-mix(in srgb,var(--fm-log) 40%,var(--text-normal))}
.field-manor-view-container .fm-estate-house-sub{font-size:10px;color:var(--text-muted)}
.field-manor-view-container .fm-estate-house-badge{margin-top:5px;max-width:100%;padding:2px 7px;border-radius:6px;font-size:10.5px;line-height:1.35;font-family:var(--fm-serif);color:color-mix(in srgb,var(--fm-log) 45%,var(--text-muted));background:color-mix(in srgb,var(--fm-log) 12%,transparent)}
@media (pointer:coarse){.field-manor-view-container .fm-estate-plot{min-height:96px}}
@media (max-width:600px){.field-manor-view-container .fm-estate-grid,.field-manor-view-container .fm-estate-grid.compact{grid-template-columns:1fr 1fr;grid-template-areas:none}.field-manor-view-container .fm-estate-plot,.field-manor-view-container .fm-estate-house{grid-area:auto!important}.field-manor-view-container .fm-estate--solar{grid-column:1/-1}.field-manor-view-container .fm-estate-house{grid-column:1/-1;flex-direction:row;gap:8px;flex-wrap:wrap}.field-manor-view-container .fm-estate-house-badge{margin-top:0}.field-manor-view-container .fm-estate-grid::before{display:none}}
/* 各板块统一为「庄园外屋」：用所属田区色做屋顶描边，收束整体感 */
.field-manor-view-container .fm-section--log{border-top:3px solid var(--fm-log)}
.field-manor-view-container .fm-section--field{border-top:3px solid var(--fm-field)}
.field-manor-view-container .fm-section--pasture{border-top:3px solid var(--fm-pasture)}
.field-manor-view-container .fm-section--workshop{border-top:3px solid var(--fm-workshop)}
.field-manor-view-container .fm-section--market{border-top:3px solid var(--fm-market)}
.field-manor-view-container .fm-section--fishery{border-top:3px solid var(--fm-fishery)}
.field-manor-view-container .fm-section--barn{border-top:3px solid var(--fm-barn)}
/* 顶部导览：把 chip 串成「庄园小径」路牌 */
.field-manor-view-container .fm-topbar{position:sticky;top:34px;z-index:7}
.field-manor-view-container .fm-topbar::before{content:"";position:absolute;left:8px;right:8px;top:50%;height:2px;background:repeating-linear-gradient(90deg,var(--fm-card-border) 0 6px,transparent 6px 12px);opacity:.55;z-index:0}
.field-manor-view-container .fm-topbar .fm-chip{position:relative;z-index:1}

/* === 单卡生命周期徽标（一块知识的一生） === */
.field-manor-view-container .fm-lifecycle{display:flex;align-items:center;gap:8px;margin:2px 0 6px;flex-wrap:wrap}
.field-manor-view-container .fm-lifecycle-pill{display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:700;line-height:1;padding:2px 8px;border-radius:999px;border:1px solid;white-space:nowrap}
/* 来源标签：与状态徽标分层（状态=在哪，来源=怎么进来的）。灰阶，不抢状态色 */
.field-manor-view-container .fm-src-row{display:inline-flex;align-items:center;gap:4px;margin-left:auto;flex-wrap:wrap}
.field-manor-view-container .fm-src{font-size:10px;font-weight:600;line-height:1;padding:2px 6px;border-radius:999px;white-space:nowrap;color:var(--text-muted);background:var(--background-modifier-hover);border:1px solid var(--background-modifier-border)}
.field-manor-view-container .fm-src-more{color:var(--text-faint)}
.field-manor-view-container .fm-selcard{transition:border-color .15s ease,box-shadow .15s ease}
.field-manor-view-container .fm-selcard-picked{margin-left:auto;flex:none;font-size:10px;font-weight:700;line-height:1;padding:3px 7px;border-radius:999px;white-space:nowrap;color:var(--color-green);background:color-mix(in srgb,var(--color-green) 18%,transparent);border:1px solid color-mix(in srgb,var(--color-green) 45%,transparent)}
/* 写进正文：「未插入正文」块 chip */
.field-manor-view-container .fm-restchip{max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;padding:3px 9px;border-radius:999px;border:1px dashed var(--background-modifier-border);background:var(--background-primary-alt);color:var(--text-muted);cursor:pointer}
.field-manor-view-container .fm-restchip:hover{border-color:var(--interactive-accent);color:var(--text-normal)}
@media (pointer:coarse){.field-manor-view-container .fm-restchip{min-height:40px}}
/* 堆肥：三个出口的决策指引（入仓 / 丢弃 / 粉碎 三者语义不同，混用会造成误删） */
.field-manor-view-container .fm-barn-guide{margin:8px 0 12px;padding:9px 11px;border-radius:10px;border:1px solid rgba(176,125,63,.34);background:rgba(176,125,63,.07);font-size:12px;line-height:1.75}
/* 内滚列表统一：原先 240/240/180px 五处各写一份，移动端窗口太小几乎无法操作 */
.field-manor-view-container .fm-scroll-list{display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto}
@media (max-width:600px),(pointer:coarse){.field-manor-view-container .fm-scroll-list{max-height:46vh}}
/* staton 里有不少是可点的（牧场的「待交易」等），22px 高在触屏上点不中 */
@media (pointer:coarse){.field-manor-view-container .fm-staton{min-height:32px;display:inline-flex;align-items:center;padding:2px 10px}}
@media (pointer:coarse){.field-manor-view-container .fm-btn-add{min-width:40px;height:40px}}

/* === 卡片全文预览模态（挂在 body 下，规则不能带 .field-manor-view-container 前缀） === */
.fm-pv-modal{width:min(720px,94vw);max-width:94vw}
.fm-pv-title{font-size:16px;font-weight:700;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:var(--text-normal)}
.fm-pv-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--text-muted);margin:8px 0 12px;padding-bottom:10px;border-bottom:1px solid var(--background-modifier-border)}
.fm-pv-theme{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-weight:600;color:var(--text-normal);background:color-mix(in srgb,var(--interactive-accent) 14%,transparent);border:1px solid color-mix(in srgb,var(--interactive-accent) 40%,transparent)}
.fm-pv-body{font-size:14px;line-height:1.75;white-space:pre-wrap;word-break:break-word;color:var(--text-normal);max-height:min(56vh,540px);overflow:auto;padding-right:4px}
.fm-pv-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px;padding-top:12px;border-top:1px solid var(--background-modifier-border)}
.fm-pv-actions button{min-height:34px}
@media (max-width:600px){.fm-pv-body{max-height:50vh}.fm-pv-actions button{min-height:44px}}

/* ═══════ 移动端收尾打磨（2026-10-28 · HZ-03 / HZ-07 / HZ-14）═══════
   田野样式只在本模板内注入，禁止挪到 styles.css（那边 .fm-* 是 0 命中）。 */
/* HZ-07：☰ 从底部独占一行移到卡片右上（原先每张卡白费一整行 ~40px，且看着像被挤下来的）。
   nowrap + 徽章各自 flex:0 0 auto，防止 390px 下再次逐字竖排。 */
.field-manor-view-container .fm-badge-row{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;margin:2px 0 4px;min-width:0}
.field-manor-view-container .fm-badge-row>.fm-badge{margin-bottom:0;flex:0 0 auto}
.field-manor-view-container .fm-badge-row-menu{margin-left:auto;flex:0 0 auto;display:inline-flex}
.field-manor-view-container .fm-badge-row-menu .fm-btn{padding:2px 10px;min-height:32px;min-width:34px;font-size:14px;line-height:1}
/* 智能推荐行（「🧺 送加工区」浮在正文上遮字的真凶）：
   正文与按钮同行 + 垂直居中，长正文被压成窄列、按钮像漂浮在文字中间。
   窄屏改成「正文一行 + 按钮另起一行右对齐」。 */
.field-manor-view-container .fm-rec{align-items:flex-start}
.field-manor-view-container .fm-rec-txt{flex:1 1 auto;min-width:0;line-height:1.55;overflow-wrap:anywhere}
@media (max-width:600px){
  .field-manor-view-container .fm-rec{flex-wrap:wrap;gap:6px}
  .field-manor-view-container .fm-rec-btn{flex:0 0 auto;margin-left:auto;min-height:36px}
}
/* 队列 chip 会装 hl-1784681543-o44 这类长 id：允许芯片内换行，别顶出右边缘 */
.field-manor-view-container .fm-queue-chip{max-width:100%;white-space:normal;overflow-wrap:anywhere;line-height:1.4}
/* HZ-14：产物卡新布局 —— 日期+⋯ 顶行 / 标题另起一行 / 正文 / 分割线 / 底部方向+绑定文章 */
.field-manor-view-container .fm-card--output{position:relative}
.field-manor-view-container .fm-out-head{display:flex;align-items:center;gap:6px;margin-bottom:2px}
.field-manor-view-container .fm-out-date{font-size:10.5px;opacity:.62;white-space:nowrap}
.field-manor-view-container .fm-out-more{margin-left:auto;padding:0 10px;min-height:32px;min-width:34px;line-height:1;font-size:15px;flex:0 0 auto}
.field-manor-view-container .fm-out-foot{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;padding-top:7px;border-top:1px dashed var(--background-modifier-border);font-size:10.5px}
.field-manor-view-container .fm-out-tag{display:inline-flex;align-items:center;gap:3px;max-width:100%;padding:1px 7px;border-radius:999px;background:var(--background-secondary);border:1px solid var(--background-modifier-border);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field-manor-view-container .fm-out-tag--doc{color:var(--interactive-accent);border-color:color-mix(in srgb, var(--interactive-accent) 45%, transparent)}
.field-manor-view-container .fm-out-meta{opacity:.62;white-space:nowrap}
@media (max-width:600px){
  /* —— HZ-03 密度统一：区块、卡片、小标题、统计条、说明条各收一档 —— */
  .field-manor-view-container .fm-section{padding:12px 12px 14px 16px;border-radius:12px}
  .field-manor-view-container .fm-card{padding:9px 11px;margin-bottom:8px}
  .field-manor-view-container .fm-card-title,
  .field-manor-view-container .fm-card-text{line-height:1.55;overflow-wrap:anywhere}
  .field-manor-view-container .fm-subhead{margin:12px 0 6px;font-size:12.5px;gap:4px}
  .field-manor-view-container .fm-statbar{gap:6px;margin:6px 0 2px}
  .field-manor-view-container .fm-insight{padding:7px 10px;line-height:1.55;align-items:flex-start}
  .field-manor-view-container .fm-lifecycle{margin:0 0 4px;gap:6px}
  /* 小屏：来源最多 1 个，多的收进 ＋N，避免把徽标行撑成两行 */
  .field-manor-view-container .fm-src:not(.fm-src-more):nth-child(n+2){display:none}
  .field-manor-view-container .fm-src-row{gap:3px}
  .field-manor-view-container .fm-flow{gap:4px;margin:8px 0 2px}
  .field-manor-view-container .fm-flow-step{padding:3px 8px;font-size:11px}
  .field-manor-view-container .fm-out-tag{font-size:10px}
}

`
