import React from 'react'

/**
 * 洛可可（Rococo）风格复用卡片 + 设计令牌。
 *
 * 设计令牌与组件样式在视图首次装载时一次性注入（幂等），
 * 不依赖 src/styles.css 的构建期拼接，避免触达易碎的全局大 CSS 文件。
 * 风格遵循「黄褐色渐变 + 洛可可」方向（香槟白底 / 暖杏仁黄褐对角渐变 /
 * 哑光金点缀 / 右上→左下环境光晕 / 左上高光描边 / C 形卷草纹 / 标题宽字距）。
 */

let __rococoInjected = false
export function injectRococoStyles(): void {
  if (typeof document === 'undefined' || __rococoInjected) return
  __rococoInjected = true
  if (document.getElementById('hb-rococo-styles')) return

  const css = `
:root{
  --hb-rococo-cream:#faf6f0;
  --hb-rococo-paper-light:#fff8ed;
  --hb-rococo-paper-dark:#e8d5b5;
  --hb-rococo-paper-grad:linear-gradient(135deg,#fff8ed 0%,#f3e6cf 55%,#e8d5b5 100%);
  --hb-rococo-matte-gold:#c9a86c;
  --hb-rococo-champagne-pink:#f5d6c6;
  --hb-rococo-plum-ink:#3e2c25;
  --hb-rococo-border:rgba(201,168,108,0.55);
  --hb-rococo-glow:radial-gradient(130% 120% at 88% 12%, rgba(255,244,214,0.60) 0%, rgba(255,244,214,0) 52%);
  --hb-rococo-hl:rgba(255,255,255,0.70);
  /* 语义色（洛可可暖调） */
  --hb-rococo-ok:#b8965a;
  --hb-rococo-ok-bg:rgba(184,150,90,0.12);
  --hb-rococo-warn:#c48b4a;
  --hb-rococo-warn-bg:rgba(196,139,74,0.12);
  --hb-rococo-danger:#b05548;
  --hb-rococo-danger-bg:rgba(176,85,72,0.12);
  --hb-rococo-info:#8b7a6b;
  --hb-rococo-info-bg:rgba(139,122,107,0.10);
  /* v2 装饰令牌（繁复华丽：双线金边 / 光泽 / 缎带 / 珍珠 / 柔墨） */
  --hb-rococo-border-fine:rgba(201,168,108,0.30);
  --hb-rococo-sheen:linear-gradient(120deg,transparent 30%,rgba(255,255,255,0.42) 50%,transparent 70%);
  --hb-rococo-ribbon:linear-gradient(180deg,#e8c98a 0%,#c9a86c 50%,#a8854a 100%);
  --hb-rococo-pearl:radial-gradient(circle at 32% 30%,#fff 0%,#f3e6cf 60%,#e8d5b5 100%);
  --hb-rococo-ink-soft:rgba(62,44,37,0.72);
  /* 天气天空渐变（洛可化，仍保留黄褐暖底） */
  --hb-weather-sunny:linear-gradient(160deg,#fff8ed 0%,#f3d9a8 100%);
  --hb-weather-cloudy:linear-gradient(160deg,#f5efe6 0%,#dcd3c4 100%);
  --hb-weather-rainy:linear-gradient(160deg,#e8e2d6 0%,#b9c2c4 100%);
  --hb-weather-snowy:linear-gradient(160deg,#f7f4ee 0%,#dfe6ea 100%);
}
.theme-dark{
  --hb-rococo-cream:#211d18;
  --hb-rococo-paper-light:#332b22;
  --hb-rococo-paper-dark:#1c1813;
  --hb-rococo-paper-grad:linear-gradient(135deg,#332b22 0%,#272019 55%,#1c1813 100%);
  --hb-rococo-matte-gold:#d8b87a;
  --hb-rococo-champagne-pink:#7d5d52;
  --hb-rococo-plum-ink:#ece1d4;
  --hb-rococo-border:rgba(216,184,122,0.40);
  --hb-rococo-glow:radial-gradient(130% 120% at 88% 12%, rgba(216,184,122,0.18) 0%, rgba(216,184,122,0) 55%);
  --hb-rococo-hl:rgba(255,255,255,0.12);
  --hb-rococo-ok:#c9a86c;
  --hb-rococo-ok-bg:rgba(201,168,108,0.12);
  --hb-rococo-warn:#d89a5e;
  --hb-rococo-warn-bg:rgba(216,154,94,0.12);
  --hb-rococo-danger:#c87a6e;
  --hb-rococo-danger-bg:rgba(200,122,110,0.12);
  --hb-rococo-info:#9a8b7c;
  --hb-rococo-info-bg:rgba(154,139,124,0.10);
  --hb-rococo-border-fine:rgba(216,184,122,0.24);
  --hb-rococo-sheen:linear-gradient(120deg,transparent 30%,rgba(255,244,214,0.18) 50%,transparent 70%);
  --hb-rococo-ribbon:linear-gradient(180deg,#a8854a 0%,#8a6c3a 50%,#6f5730 100%);
  --hb-rococo-pearl:radial-gradient(circle at 32% 30%,#5b4d3a 0%,#3a3026 60%,#241d16 100%);
  --hb-rococo-ink-soft:rgba(236,225,212,0.70);
  --hb-weather-sunny:linear-gradient(160deg,#3a3026 0%,#5b4a30 100%);
  --hb-weather-cloudy:linear-gradient(160deg,#2a2520 0%,#3a342c 100%);
  --hb-weather-rainy:linear-gradient(160deg,#282b2b 0%,#39424a 100%);
  --hb-weather-snowy:linear-gradient(160deg,#2c2e33 0%,#3c424a 100%);
}

/* ═══ 洛可可工具类（统一各模块视觉，减少内联硬编码） ═══ */
.hb-rococo-page{
  background:var(--hb-rococo-paper-grad);
  background-color:var(--hb-rococo-cream);
}
/* 统计数卡（心情值 / 人口 / 社区数 等大数字展示） */
.hb-rococo-stat-card{
  background-image:var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  border-radius:14px;
  padding:14px 16px;
  text-align:center;
  min-width:100px;
  flex:1;
  cursor:pointer;
  transition:transform .2s ease, box-shadow .2s ease;
  box-shadow:0 1px 4px rgba(139,115,85,0.08);
}
.hb-rococo-stat-card:hover{
  transform:translateY(-2px);
  box-shadow:0 3px 12px rgba(139,115,85,0.14);
}
.hb-rococo-stat-num{ font-size:24px; font-weight:700; line-height:1.2; color:var(--hb-rococo-plum-ink); }
.hb-rococo-stat-label{ font-size:11px; color:var(--hb-rococo-info); }
.hb-rococo-stat-sub{ font-size:10px; color:var(--hb-rococo-info); margin-top:2px; }
/* 面板 */
.hb-rococo-dashboard{
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  border-radius:18px;
  padding:18px;
  box-shadow:0 4px 16px rgba(139,115,85,0.12), 0 1px 3px rgba(0,0,0,0.03);
}
/* 按钮 */
.hb-rococo-btn{
  padding:6px 14px; font-size:12px; font-weight:600;
  background:var(--hb-rococo-matte-gold); color:#fff8ed;
  border:none; border-radius:8px; cursor:pointer;
  letter-spacing:.5px;
}
.hb-rococo-btn:hover{ filter:brightness(1.08); }
/* 通用金边浮雕小徽章（社区卡统计 / 门楣副信息） */
.hb-rococo-mini-badge{
  display:inline-flex; align-items:center; gap:3px;
  font-size:11px; padding:3px 9px; border-radius:10px;
  background:rgba(201,168,108,0.12);
  border:1px solid var(--hb-rococo-border-fine);
  color:var(--hb-rococo-plum-ink); white-space:nowrap;
}

/* ═══ 统一列表条目（S4）：一行一件事 —— 左徽标 / 中标题+副行 / 右数字+箭头 ═══
   用于学院院系、学习路径等「一条条扫读」的场景，替代大色块网格。
   注意：行用 div[role=button]，不用原生 button —— Obsidian 把 button 高度写死 30px。 */
.hb-rococo-list{ display:flex; flex-direction:column; gap:8px; }
.hb-rococo-row{
  display:flex; align-items:center; gap:10px;
  width:100%; min-height:52px; box-sizing:border-box;
  margin:0; padding:10px 12px; text-align:left; font:inherit;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border-fine);
  border-radius:12px;
  color:var(--hb-rococo-plum-ink);
  cursor:pointer;
  transition:border-color .15s ease, box-shadow .15s ease;
}
.hb-rococo-row:hover{ border-color:var(--hb-rococo-border); box-shadow:0 3px 12px rgba(139,115,85,.14); }
.hb-rococo-row:focus-visible{ outline:2px solid var(--hb-rococo-matte-gold); outline-offset:2px; }
.hb-rococo-row.is-open{ border-color:var(--hb-rococo-matte-gold); }
.hb-rococo-row.is-static{ cursor:default; }
.hb-rococo-row.is-static:hover{ border-color:var(--hb-rococo-border-fine); box-shadow:none; }
.hb-rococo-row-icon{ flex:0 0 auto; width:24px; text-align:center; font-size:20px; line-height:1; }
.hb-rococo-row-main{ flex:1 1 auto; min-width:0; display:flex; flex-direction:column; }
.hb-rococo-row-title{ font-size:13px; font-weight:600; line-height:1.35; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-rococo-row-sub{ font-size:11px; line-height:1.4; color:var(--hb-rococo-info); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-rococo-row-num{ flex:0 0 auto; font-size:15px; font-weight:700; font-variant-numeric:tabular-nums; }
.hb-rococo-row-unit{ flex:0 0 auto; font-size:10px; color:var(--hb-rococo-info); margin-left:-6px; }
.hb-rococo-row-chev{ flex:0 0 auto; font-size:14px; color:var(--hb-rococo-info); transition:transform .2s ease; }
.hb-rococo-row.is-open .hb-rococo-row-chev{ transform:rotate(90deg); }
/* 行内展开体（专业主页等） */
.hb-rococo-row-body{
  margin:-2px 0 4px; padding:12px 14px;
  border-radius:12px;
  background:var(--hb-rococo-info-bg);
  border:1px solid var(--hb-rococo-border-fine);
}
.hb-rococo-row-label{ font-size:11px; font-weight:600; letter-spacing:.3px; color:var(--hb-rococo-info); margin:0 0 6px; }
/* 展开体内的可点列表行（学者 → 打开笔记） */
.hb-rococo-link-row{
  display:flex; align-items:center; gap:8px;
  padding:8px 10px; border-radius:10px;
  background:rgba(255,255,255,.22);
  color:inherit; cursor:pointer;
  transition:background .15s ease;
}
.theme-dark .hb-rococo-link-row{ background:rgba(0,0,0,.14); }
.hb-rococo-link-row:hover{ background:var(--hb-rococo-border-fine); }
.hb-rococo-link-row:focus-visible{ outline:2px solid var(--hb-rococo-matte-gold); outline-offset:1px; }

/* 照料回执：右下角一条，自动消失（不拦点击，不遮内容） */
.hb-care-receipt{
  position:fixed; right:20px; bottom:20px; z-index:9999;
  max-width:min(320px, calc(100vw - 40px));
  padding:10px 14px;
  border-radius:12px;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  box-shadow:0 8px 24px rgba(139,115,85,.22);
  pointer-events:none;
  animation:hb-receipt-in .22s ease-out;
}
@media (max-width:640px){
  .hb-care-receipt{ right:12px; bottom:12px; left:12px; max-width:none; }
}
@keyframes hb-receipt-in{
  from{ opacity:0; transform:translateY(8px); }
  to{ opacity:1; transform:translateY(0); }
}

.hb-rococo-card{
  position:relative;
  background-color:transparent;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  border-radius:18px;
  max-width:100%;
  box-sizing:border-box;
  overflow-wrap:break-word;
  box-shadow:0 2px 10px rgba(139,115,85,0.12), 0 1px 3px rgba(0,0,0,0.04);
  padding:18px 20px 20px;
  transition:transform .22s ease, box-shadow .22s ease;
  overflow:hidden;
}
/* 左上高光描边 + 右下哑光金内描边（丝绸反光 + 画框感） */
.hb-rococo-card::before{
  content:"";
  position:absolute;
  inset:0;
  border-radius:inherit;
  pointer-events:none;
  box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl), inset -1px -1px 0 0 rgba(201,168,108,0.14);
}
/* 复式画框：内层再嵌一圈圆角边框 */
.hb-rococo-inner{
  position:relative;
  border:1px solid var(--hb-rococo-border);
  border-radius:12px;
  padding:14px 14px 12px;
  margin-top:8px;
  background:rgba(255,255,255,0.18);
}
.theme-dark .hb-rococo-inner{ background:rgba(0,0,0,0.12); }

.hb-rococo-ornament{
  display:flex;
  justify-content:center;
  align-items:center;
  margin:-2px auto 2px;
  height:26px;
  color:var(--hb-rococo-matte-gold);
  pointer-events:none;
}
.hb-rococo-title{
  font-family:Georgia,"Times New Roman",serif;
  font-size:15px;
  font-weight:700;
  letter-spacing:1.5px;
  color:var(--hb-rococo-plum-ink);
  text-align:center;
}
.hb-rococo-subtitle{
  font-size:10px;
  letter-spacing:2px;
  text-transform:uppercase;
  color:var(--hb-rococo-matte-gold);
  text-align:center;
  margin-bottom:6px;
}
/* 主视图 section 标题：左对齐金色衬线 + 可选 emoji 与右侧斜体 hint */
.hb-rococo-section-title{
  display:flex;
  align-items:center;
  gap:8px;
  margin:0 0 12px;
  font-family:Georgia,"Times New Roman",serif;
  font-size:15px;
  font-weight:700;
  letter-spacing:1px;
  color:var(--hb-rococo-plum-ink);
}
.hb-rococo-section-title .ico{ font-size:16px; line-height:1; flex-shrink:0; }
.hb-rococo-section-title .txt{ white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.hb-rococo-section-title .hint{
  margin-left:auto;
  font-size:11px;
  font-weight:400;
  letter-spacing:0;
  font-style:italic;
  color:var(--hb-rococo-matte-gold);
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}

/* 主视图旧区块外层画框：与 RococoCard 同源纸卡 + 金边 + 环境光晕，但不含内层双框/卷草，避免与旧卡自带装饰冲突 */
.hb-rococo-panel{
  position:relative;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  border-radius:16px;
  box-shadow:0 4px 16px rgba(139,115,85,0.14), 0 1px 3px rgba(0,0,0,0.04);
  padding:16px;
}
.hb-rococo-panel::before{
  content:"";
  position:absolute;
  inset:0;
  border-radius:inherit;
  pointer-events:none;
  box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl), inset -1px -1px 0 0 rgba(201,168,108,0.14);
}

/* ═══ 小镇气象站告警卡：纸渐变 + 金边 + 语义左边条 + 大字强调 ═══
   替代此前未定义样式的裸 div（纯文字堆叠），按语义着色（--rc-accent）：
   高龄→danger / 字数偏多→warn / 无家可归→info */
.hb-rococo-alert-card{
  position:relative;
  flex:1 1 150px;
  min-width:150px;
  display:flex;
  flex-direction:column;
  gap:4px;
  padding:14px 16px 14px 18px;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1px solid var(--hb-rococo-border);
  border-left:4px solid var(--rc-accent, var(--hb-rococo-matte-gold));
  border-radius:14px;
  box-shadow:0 3px 12px rgba(139,115,85,0.12), 0 1px 3px rgba(0,0,0,0.04);
  overflow:hidden;
}
.hb-rococo-alert-card::before{
  content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
  box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl);
}
.hb-rococo-alert-card .icon{ font-size:22px; line-height:1; }
.hb-rococo-alert-card .label{ font-size:12px; font-weight:600; color:var(--hb-rococo-plum-ink); letter-spacing:.5px; }
.hb-rococo-alert-card .count{ font-size:26px; font-weight:700; line-height:1.15; color:var(--rc-accent, var(--hb-rococo-matte-gold)); }
.hb-rococo-alert-card .desc{ font-size:11px; color:var(--hb-rococo-info); }
.hb-rococo-alert-card .hb-rococo-btn{ align-self:flex-start; margin-top:2px; }

.hb-rococo-clickable{ cursor:pointer; }
.hb-rococo-clickable:hover{
  transform:translateY(-3px);
  box-shadow:0 6px 18px rgba(139,115,85,0.18), 0 2px 6px rgba(0,0,0,0.06);
}
/* 点击「翘起」：按压时纸张微微抬起回弹，而非压缩 */
.hb-rococo-clickable:active{
  transform:perspective(600px) rotateX(3deg) translateY(1px);
  box-shadow:0 2px 6px rgba(139,115,85,0.16);
}

/* ═══ 内部单卡洛可化（覆盖 inline 黄褐/彩底，统一画框 + 光晕 + 高光） ═══ */
/* 轻量洛可单卡：纸渐变 + 金边 + 圆角 + 光影 + 高光描边 + hover 上移。
   用于列表内单个居民小卡、优秀榜居居行卡 */
.hb-rococo-card-sm{
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad) !important;
  border:1px solid var(--hb-rococo-border) !important;
  border-radius:14px !important;
  box-shadow:0 2px 10px rgba(139,115,85,0.12), 0 1px 3px rgba(0,0,0,0.04), inset 1px 1px 0 0 var(--hb-rococo-hl) !important;
  transition:transform .2s ease, box-shadow .2s ease;
}
.hb-rococo-card-sm:hover{
  transform:translateY(-2px);
  box-shadow:0 4px 16px rgba(139,115,85,0.18), inset 1px 1px 0 0 var(--hb-rococo-hl) !important;
}
/* 洛可底纹：不动原 border，保留语义左边条/状态条；纸渐变 + 圆角 + 光影 + 高光。
   用于社区卡、待助卡、居民广场外层 */
.hb-rococo-tint{
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad) !important;
  border-radius:14px !important;
  box-shadow:0 2px 10px rgba(139,115,85,0.12), 0 1px 3px rgba(0,0,0,0.04), inset 1px 1px 0 0 var(--hb-rococo-hl) !important;
}
/* 数据卡洛可光影：保留语义底/边框，仅替换阴影为洛可暖调光影 + 高光描边。
   用于心情指标彩色数据卡 */
.hb-rococo-data-glow{
  border-radius:16px !important;
  box-shadow:0 4px 16px rgba(139,115,85,0.16), inset 1px 1px 0 0 var(--hb-rococo-hl) !important;
}
/* 深色洛可木牌：深棕渐变 + 金边 + 高光 + 柔阴影。用于用户评分卡（浅色字在深棕上可读） */
.hb-rococo-card-sm-dark{
  background-image:linear-gradient(135deg,#5b4636 0%,#3e2c25 50%,#5b4636 100%) !important;
  border:2px solid var(--hb-rococo-matte-gold) !important;
  border-radius:12px !important;
  box-shadow:0 8px 24px rgba(139,115,85,0.25), inset 0 1px 0 rgba(255,255,255,0.18), inset 1px 1px 0 0 var(--hb-rococo-hl) !important;
  position:relative; overflow:hidden;
}
/* 模态外层洛可画框：覆盖 BaseModal 米色底为洛可纸渐变 + 金边 + 暖调阴影 */
.hb-rococo-modal{
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad) !important;
  border:1px solid var(--hb-rococo-border) !important;
  box-shadow:0 12px 40px rgba(139,115,85,0.22), 0 2px 8px rgba(139,115,85,0.12) !important;
}

/* ═══ 小镇天气：一级模块 Hero 卡 + 洛可化弹窗（含天空渐变 / 物候 / 预报 / 行动闭环 / 雨雪动画） ═══ */
/* 弹窗外层覆盖 BaseModal 米色底 → 洛可纸渐变 + 金边（!important 压过内联 background） */
.hb-town-weather-modal{
  background:var(--hb-rococo-glow), var(--hb-rococo-paper-grad) !important;
  border:1px solid var(--hb-rococo-border) !important;
  box-shadow:0 12px 40px rgba(139,115,85,0.22), 0 2px 8px rgba(139,115,85,0.12) !important;
}
.hb-town-weather-section{ padding-bottom:16px; }

/* Hero 天空区：洛可纸底之上叠加天气专属天空渐变 + 右上暖光晕 */
.hb-town-weather-sky{
  position:relative; overflow:hidden;
  border-radius:14px; padding:22px 18px; margin:-2px 0 2px;
  text-align:center; color:var(--hb-rococo-plum-ink);
  box-shadow:inset 0 1px 0 rgba(255,255,255,0.45), 0 2px 10px rgba(139,115,85,0.12);
}
.hb-town-weather-sky::after{
  content:""; position:absolute; inset:0; pointer-events:none;
  background:radial-gradient(120% 110% at 85% 10%, rgba(255,244,214,0.55) 0%, rgba(255,244,214,0) 55%);
}
.theme-dark .hb-town-weather-sky::after{
  background:radial-gradient(120% 110% at 85% 10%, rgba(216,184,122,0.22) 0%, rgba(216,184,122,0) 58%);
}
.hb-town-weather-sky[data-weather="sunny"]{ background:var(--hb-weather-sunny); }
.hb-town-weather-sky[data-weather="cloudy"]{ background:var(--hb-weather-cloudy); }
.hb-town-weather-sky[data-weather="rainy"]{ background:var(--hb-weather-rainy); }
.hb-town-weather-sky[data-weather="snowy"]{ background:var(--hb-weather-snowy); }

.hb-town-weather-sky-inner{ position:relative; z-index:2; }
.hb-town-weather-emoji{ font-size:54px; line-height:1; margin-bottom:6px; filter:drop-shadow(0 3px 4px rgba(139,115,85,0.25)); }
.hb-town-weather-name{ font-family:Georgia,"Times New Roman",serif; font-size:22px; font-weight:700; letter-spacing:1px; }
.hb-town-weather-temp{ font-size:30px; font-weight:700; margin-top:4px; }
.hb-town-weather-meta{ font-size:12px; color:var(--hb-rococo-ink-soft); margin-top:6px; line-height:1.5; }

/* 物候条 */
.hb-town-weather-metrics{ display:flex; gap:10px; margin:4px 0 12px; }
.hb-town-weather-metric{ flex:1; display:flex; flex-direction:column; align-items:center; gap:2px; padding:10px 6px; border-radius:12px; background:var(--hb-rococo-info-bg); border:1px solid var(--hb-rococo-border-fine); }
.hb-town-weather-metric-ico{ font-size:16px; }
.hb-town-weather-metric-val{ font-size:15px; font-weight:700; color:var(--hb-rococo-plum-ink); }
.hb-town-weather-metric-sub{ font-size:10px; color:var(--hb-rococo-info); }

/* 预报横排 */
.hb-town-weather-forecast{ display:flex; gap:8px; }
.hb-town-weather-forecast--section{ margin:0 0 14px; }
.hb-town-weather-fc-card{ flex:1; text-align:center; padding:10px 6px; border-radius:12px; background:var(--hb-rococo-cream); border:1px solid var(--hb-rococo-border-fine); box-shadow:inset 1px 1px 0 rgba(255,255,255,0.5); }
.theme-dark .hb-town-weather-fc-card{ background:rgba(0,0,0,0.18); }
.hb-town-weather-fc-day{ font-size:11px; color:var(--hb-rococo-info); }
.hb-town-weather-fc-icon{ font-size:22px; margin:2px 0; }
.hb-town-weather-fc-temp{ font-size:14px; font-weight:700; color:var(--hb-rococo-plum-ink); }
.hb-town-weather-fc-desc{ font-size:10px; color:var(--hb-rococo-info); }

/* 模块内小节标题（弹窗内预报标题） */
.hb-town-weather-section-label{ font-size:13px; font-weight:700; color:var(--hb-rococo-plum-ink); letter-spacing:.5px; margin:2px 0 8px; }

/* 弹窗内提示 / 说明 */
.hb-town-weather-tip{ padding:10px 12px; border-radius:10px; border:1px solid; font-size:13px; margin-bottom:12px; line-height:1.5; }
.hb-town-weather-note{ font-size:11px; color:var(--hb-rococo-info); line-height:1.7; }
.hb-town-weather-note strong{ color:var(--hb-rococo-plum-ink); }
.hb-town-weather-calc{ margin-top:10px; padding:10px 12px; background:var(--background-secondary-alt,var(--background-secondary)); border:1px solid var(--background-modifier-border); border-radius:8px; font-size:12px; line-height:1.7; }
.hb-town-weather-calc-title{ font-weight:600; color:var(--text-normal); margin-bottom:4px; }
.hb-town-weather-calc-row{ display:flex; gap:8px; align-items:baseline; }
.hb-town-weather-calc-k{ flex:0 0 72px; color:var(--text-muted); }
.hb-town-weather-calc-v{ flex:1 1 auto; color:var(--text-normal); }
.hb-town-weather-calc-v b{ color:var(--text-accent); }
/* 移动端窄屏：计算明细行允许换行，保证公式不被截断、与桌面端一致可见 */
@media (max-width:480px){ .hb-town-weather-calc-row{ flex-wrap:wrap; } .hb-town-weather-calc-k{ flex:0 0 auto; } }

/* 行动闭环按钮 */
.hb-town-weather-action{
  display:block; width:100%; margin-top:4px; padding:10px; cursor:pointer;
  font-size:13px; font-weight:700; letter-spacing:.5px;
  color:#fff8ed; background:var(--hb-rococo-matte-gold);
  border:none; border-radius:10px;
  box-shadow:0 3px 10px rgba(139,115,85,0.18), inset 0 1px 0 rgba(255,255,255,0.3);
  transition:filter .15s ease, transform .15s ease;
}
.hb-town-weather-action:hover{ filter:brightness(1.07); transform:translateY(-1px); }
.hb-town-weather-action:active{ transform:translateY(1px); }

/* 雨丝动画（轻量 CSS，雨天不变成纯蓝，保留哑光金描边） */
.hb-town-weather-rain{ position:absolute; inset:0; z-index:1; pointer-events:none; overflow:hidden; }
.hb-town-weather-rain::before, .hb-town-weather-rain::after{
  content:""; position:absolute; top:-20%; left:0; right:0; height:140%;
  background-image:repeating-linear-gradient(105deg, rgba(255,255,255,0.40) 0 1px, transparent 1px 9px);
  background-size:14px 14px;
  animation:hb-weather-rain 0.7s linear infinite; opacity:0.7;
}
.hb-town-weather-rain::after{ left:7px; animation-duration:0.55s; opacity:0.45; }
@keyframes hb-weather-rain{ from{ transform:translateY(-14px); } to{ transform:translateY(14px); } }
/* 飘雪动画 */
.hb-town-weather-snow{ position:absolute; inset:0; z-index:1; pointer-events:none; overflow:hidden; }
.hb-town-weather-snow::before, .hb-town-weather-snow::after{
  content:""; position:absolute; top:-10%; left:0; right:0; height:120%;
  background-image:radial-gradient(circle, rgba(255,255,255,0.85) 1px, transparent 1.5px);
  background-size:22px 22px;
  animation:hb-weather-snow 3.2s linear infinite; opacity:0.8;
}
.hb-town-weather-snow::after{ left:11px; animation-duration:4.4s; opacity:0.5; }
@keyframes hb-weather-snow{ from{ transform:translateY(-22px); } to{ transform:translateY(22px); } }

/* 移动端减法版：保留金边 + 暖调阴影，仅缩间距；动画默认保留（轻量） */
@media (max-width:640px){
  .hb-town-weather-sky{ padding:18px 14px; }
  .hb-town-weather-emoji{ font-size:46px; }
  .hb-town-weather-metrics{ flex-wrap:wrap; }
  .hb-town-weather-metric{ flex:1 1 28%; }
}
/* 尊重无障碍：减少动态时停动画 */
@media (prefers-reduced-motion: reduce){
  .hb-town-weather-rain::before, .hb-town-weather-rain::after,
  .hb-town-weather-snow::before, .hb-town-weather-snow::after{ animation:none; }
}

/* ═══ v2.1 社区走访 / 居民档案 / 居民列表等宽模态外层容器：覆盖 styles.css 硬编码 #fdfcf7 亮奶油色 → 洛可可纸渐变 + 金边 ═══ */
.hb-community-detail-modal,
.hb-resident-list-modal,
.hb-resident-detail-modal,
.hb-excellent-ranking-modal,
.hb-event-detail-modal{
  background:var(--hb-rococo-glow), var(--hb-rococo-paper-grad) !important;
  background-repeat:no-repeat !important;
  border:1px solid var(--hb-rococo-border) !important;
  box-shadow:0 12px 40px rgba(139,115,85,0.22), 0 2px 8px rgba(139,115,85,0.12) !important;
}
/* 移动端减法版：仍保留金边 + 暖调阴影 */
@media (max-width:640px){
  .hb-community-detail-modal,
  .hb-resident-list-modal,
  .hb-resident-detail-modal,
  .hb-excellent-ranking-modal,
  .hb-event-detail-modal{
    border:1px solid var(--hb-rococo-border) !important;
    box-shadow:0 8px 24px rgba(139,115,85,0.18) !important;
  }
}

/* ═══ v2 光泽扫过（hover 时金色高光横掠，模拟丝绸/漆面反光） ═══ */
.hb-rococo-sheen{ position:relative; overflow:hidden; }
.hb-rococo-sheen::after{
  content:""; position:absolute; inset:0; pointer-events:none;
  background:var(--hb-rococo-sheen);
  transform:translateX(-130%); transition:transform .6s ease;
}
.hb-rococo-sheen:hover::after{ transform:translateX(130%); }

/* ═══ v2 统一「居民代表卡」基底（普通/待助/优秀三态共用） ═══ */
/* HB-14（2026-11-12）：深色底上相邻卡只隔 6–8px、外沿那圈描边只有 .10 透明度，
   三张结构一样的卡连成一片「看起来像一整块」。这里补两个令牌并把卡片做成真正分离的一块：
   --hb-resident-ring  外沿对比描边（浅色压暗 / 深色提亮）
   --hb-resident-gap   相邻卡间距，列表容器统一引用（原来散着 6/8/10px） */
:root{
  --hb-resident-ring:rgba(139,115,85,0.30);
  --hb-resident-shadow:0 3px 12px rgba(139,115,85,0.14);
  --hb-resident-gap:12px;
}
.theme-dark{
  --hb-resident-ring:rgba(216,184,122,0.38);
  --hb-resident-shadow:0 4px 16px rgba(0,0,0,0.42);
}
.hb-resident-card{
  position:relative;
  display:flex;
  gap:12px;
  padding:14px 16px;
  border-radius:14px;
  background-image:var(--hb-rococo-glow), var(--hb-rococo-paper-grad);
  border:1.5px solid var(--hb-rococo-border);
  /* 外沿对比描边 + 主题化投影：深色下也能一眼看出"画框" */
  box-shadow:0 0 0 1px var(--hb-resident-ring), var(--hb-resident-shadow), 0 1px 3px rgba(0,0,0,0.04);
  transition:transform .22s ease, box-shadow .22s ease;
  overflow:hidden;
}
/* 居民卡列表统一容器 .hb-resident-stack 定义在 src/styles.css（始终加载），
   这里只负责令牌，避免 modal 在样式注入前渲染时容器没有间距 */
/* 双线金边：内层再嵌一圈细金描边 + 左上丝绸高光 */
.hb-resident-card::before{
  content:""; position:absolute; inset:3px; border-radius:11px;
  border:1px solid var(--hb-rococo-border-fine);
  box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl);
  pointer-events:none;
  /* 内层金边在深色下提亮：用 matte-gold 50%透明兜底（CSS var 自适应深色） */
  border-color:rgba(201,168,108,0.45);
}
.theme-dark .hb-resident-card::before{
  border-color:rgba(216,184,122,0.42);
}
/* 顶部语义色进度条（由 --rc-bar 变量注入不同色） */
.hb-resident-card::after{
  content:""; position:absolute; top:0; left:0; right:0; height:3px;
  background:var(--rc-bar, var(--hb-rococo-ribbon));
  opacity:.9; pointer-events:none;
}
.hb-resident-card.is-clickable{ cursor:pointer; }
.hb-resident-card.is-clickable:hover{
  transform:translateY(-3px);
  box-shadow:0 8px 20px rgba(139,115,85,0.20), 0 2px 6px rgba(0,0,0,0.06);
}
.hb-resident-card.is-clickable:active{
  transform:perspective(600px) rotateX(3deg) translateY(1px);
  box-shadow:0 2px 6px rgba(139,115,85,0.16);
}
/* 圆形胸像徽章 */
.hb-resident-avatar{
  flex-shrink:0;
  width:40px; height:40px; border-radius:50%;
  display:flex; align-items:center; justify-content:center;
  font-size:20px;
  background:var(--rc-avatar-bg, var(--hb-rococo-pearl));
  border:2px solid var(--rc-avatar-ring, var(--hb-rococo-matte-gold));
  box-shadow:inset 0 1px 0 rgba(255,255,255,0.4), 0 1px 3px rgba(139,115,85,0.2);
}
/* 卡内小徽标（问题类型 / 荣誉类型） */
.hb-resident-chip{
  display:inline-flex; align-items:center; gap:3px;
  font-size:10px; font-weight:600; padding:2px 8px; border-radius:10px;
  background:var(--rc-chip-bg, var(--hb-rococo-info-bg));
  color:var(--rc-chip-fg, var(--hb-rococo-info));
}
/* 名次奖牌（优秀居民） */
.hb-resident-rank{
  flex-shrink:0; width:30px; text-align:center; font-size:22px;
  filter:drop-shadow(0 2px 2px rgba(0,0,0,0.2)); margin-top:2px;
}
/* 紧凑版（居民广场名录一行） */
.hb-resident-card.is-compact{ padding:10px 12px; align-items:center; gap:10px; }
.hb-resident-card.is-compact .hb-resident-avatar{ width:32px; height:32px; font-size:16px; }
/* 6.4 移动端减法版：去内层画框，仅保留顶部色条(C 形卷草替身)，靠「暖色渐变 + 右上→左下阴影」体现立体感 */
@media (max-width:768px){
  .hb-resident-card{
    border:none;
    box-shadow:-3px 5px 14px rgba(139,115,85,0.18), inset 1px 1px 0 rgba(255,255,255,0.5);
  }
  /* 去掉内层双线金边（仅保留左上丝绸高光） */
  .hb-resident-card::before{ border:none; inset:0; box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl); }
  /* 点击反馈：轻微「翘起」后回弹，模拟按压弯曲的纸 */
  .hb-resident-card.is-clickable:active{ animation:hb-resident-press .34s ease; }
}
@keyframes hb-resident-press{
  0%{ transform:perspective(620px) rotateX(0) translateY(0); }
  38%{ transform:perspective(620px) rotateX(7deg) translateY(-2px); box-shadow:-4px 10px 22px rgba(139,115,85,0.24), inset 1px 1px 0 rgba(255,255,255,0.55); }
  100%{ transform:perspective(620px) rotateX(0) translateY(0); }
}

/* 移动端减法版洛可可：仅留卷草纹，去画框，靠光影立体 */
@media (max-width:768px){
  .hb-rococo-card{ border-radius:16px; padding:16px 16px 18px; }
  .hb-rococo-inner{
    border:none;
    border-radius:0;
    padding:4px 2px;
    margin-top:4px;
    background:transparent;
  }
  .theme-dark .hb-rococo-inner{ background:transparent; }
  .hb-rococo-card::before{ box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl); }
}

/* ═══ 居民列表卡片三档差异化（普通 / 待助 / 优秀）+ 防三星 chip 溢出 ═══ */
/* 透传 box-sizing + min-width:0，防止长 emoji/中文 title 把 flex 行顶破 */
.hb-resident-card, .hb-resident-card *{ box-sizing:border-box; }
.hb-resident-card > div, .hb-resident-card > span, .hb-resident-card > button { min-width:0; }
.hb-resident-card{ min-width:0; }

/* 三星 chip：固定不缩，长度交给父 wrap；过长省略号 */
.hb-resident-chip{
  flex-shrink:0;
  max-width:100%;
  overflow:hidden;
  text-overflow:ellipsis;
}
/* 名称/标题：允许折两行，比 ellipsis 更友好（避免长中文 title 把整行撑高） */
.hb-resident-card .hb-resident-name{
  white-space:normal;
  word-break:break-word;
  display:-webkit-box;
  -webkit-line-clamp:2;
  -webkit-box-orient:vertical;
  overflow:hidden;
}

/* 优秀：保留金边，色带与光晕改走洛可令牌 */
.hb-resident-card.is-excellent{
  border:1.5px solid var(--hb-rococo-matte-gold);
  box-shadow:0 4px 16px var(--hb-rococo-warn-bg), 0 1px 3px rgba(0,0,0,0.04), inset 1px 1px 0 0 var(--hb-rococo-hl);
}
.hb-resident-card.is-excellent::after{
  background:var(--hb-rococo-matte-gold);
  height:4px;
  opacity:0.85;
}
.hb-resident-card.is-excellent .hb-resident-avatar{
  box-shadow:inset 0 1px 0 var(--hb-rococo-hl), 0 0 0 3px var(--hb-rococo-warn-bg), 0 2px 6px var(--hb-rococo-warn-bg);
}

/* 待助：干净底 + 左侧琥珀条（去掉纸纹 / 内框 / 顶部色带，减少视觉噪音） */
.hb-resident-card.is-distressed{
  border:1px solid var(--background-modifier-border);
  border-left:3px solid var(--hb-rococo-warn);
  background:var(--background-secondary);
  background-image:none;
  box-shadow:none;
}
.theme-dark .hb-resident-card.is-distressed{
  background:var(--background-secondary);
  background-image:none;
}
.hb-resident-card.is-distressed::before,
.hb-resident-card.is-distressed::after{ display:none; }

/* 批次 2：移动端减法不只靠 @media（桌面窄侧栏也会带平台标记） */
body.is-mobile .hb-resident-card{
  border:none;
  box-shadow:-3px 5px 14px var(--hb-rococo-warn-bg), inset 1px 1px 0 0 var(--hb-rococo-hl);
}
body.is-mobile .hb-resident-card::before{ border:none; inset:0; box-shadow:inset 1px 1px 0 0 var(--hb-rococo-hl); }
body.is-mobile .hb-rococo-inner{ border:none; border-radius:0; padding:4px 2px; margin-top:4px; background:transparent; }

/* 普通：温和米色 + 中性金边 */
.hb-resident-card.is-citizen{
  border:1px solid var(--hb-rococo-border);
}
.hb-resident-card.is-citizen .hb-resident-avatar{
  box-shadow:inset 0 1px 0 rgba(255,255,255,0.5), 0 1px 3px rgba(139,115,85,0.2);
}

/* 移动端减法版（已在 @media (max-width:768px) 内处理）。这里收尾：防止三星 chip 在窄屏超出 */
@media (max-width:640px){
  .hb-resident-chip{ font-size:10px; padding:2px 7px; }
  .hb-resident-card{ padding:12px 12px; gap:10px; }
  .hb-resident-card.is-compact{ padding:8px 10px; }
  .hb-resident-avatar{ width:36px; height:36px; font-size:18px; }
  .hb-resident-card.is-compact .hb-resident-avatar{ width:30px; height:30px; font-size:15px; }
}

/* ═══ 学院加厚（2026-11-10）：时间柱 / 分布条 / 标签层级下钻 ═══
   只用洛可可既有令牌与 Obsidian 主题变量，不引外部配色；
   深层树逐级下钻（一次只露一层），窄屏靠 flexWrap 换行，不横向溢出。 */
.hb-acad-time-row{ flex-wrap:wrap; }
.hb-acad-time-row .hb-rococo-row-main{ flex:1 1 160px; }
.hb-acad-time-row .hb-rococo-row-title{ display:flex; align-items:center; gap:8px; }
.hb-acad-trend{
  flex:0 0 auto; font-size:10px; font-weight:600; padding:2px 7px; border-radius:8px;
  background:var(--hb-rococo-info-bg); color:var(--hb-rococo-info); white-space:nowrap;
}
.hb-acad-trend.is-rising,.hb-acad-trend.is-new{ background:var(--hb-rococo-ok-bg); color:var(--hb-rococo-ok); }
.hb-acad-trend.is-falling,.hb-acad-trend.is-dormant{ background:var(--hb-rococo-warn-bg); color:var(--hb-rococo-warn); }
.hb-acad-bars{ flex:0 0 132px; width:132px; display:flex; align-items:flex-end; gap:3px; height:44px; }
.hb-acad-bar-col{ flex:1 1 0; min-width:0; display:flex; flex-direction:column; align-items:center; height:100%; }
.hb-acad-bar-track{
  width:100%; flex:1 1 auto; display:flex; align-items:flex-end;
  background:var(--hb-rococo-info-bg); border-radius:3px; overflow:hidden;
}
.hb-acad-bar-fill{ width:100%; background:var(--hb-rococo-matte-gold); border-radius:3px 3px 0 0; transition:height .2s ease; }
.hb-acad-bar-label{ font-size:9px; line-height:1.4; color:var(--hb-rococo-info); white-space:nowrap; }

.hb-acad-dist-grid{ display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:8px; }
.hb-acad-dist-card{
  padding:10px 12px; border-radius:12px;
  background:var(--hb-rococo-info-bg); border:1px solid var(--hb-rococo-border-fine);
}
.hb-acad-dist-row{ display:flex; align-items:center; gap:8px; min-height:26px; }
.hb-acad-dist-label{
  flex:0 0 76px; font-size:11px; color:var(--hb-rococo-plum-ink);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.hb-acad-dist-track{ flex:1 1 auto; height:7px; border-radius:4px; overflow:hidden; background:var(--background-modifier-border); }
.hb-acad-dist-fill{ height:100%; background:var(--hb-rococo-matte-gold); border-radius:4px; }
.hb-acad-dist-num{
  flex:0 0 auto; min-width:52px; text-align:right; font-size:10px;
  font-variant-numeric:tabular-nums; color:var(--hb-rococo-info); white-space:nowrap;
}

.hb-acad-tree{ display:flex; flex-direction:column; gap:4px; }
.hb-acad-tree .hb-acad-tree{ margin:2px 0 4px 10px; border-left:2px solid var(--hb-rococo-border-fine); padding-left:8px; }
.hb-acad-tree-row{
  display:flex; align-items:center; gap:8px; min-height:40px; box-sizing:border-box;
  padding:6px 10px; border-radius:9px; cursor:pointer;
  background:var(--background-secondary); border:1px solid var(--background-modifier-border);
  color:var(--text-normal);
}
.hb-acad-tree-row:hover{ border-color:var(--hb-rococo-matte-gold); }
.hb-acad-tree-row:focus-visible{ outline:2px solid var(--hb-rococo-matte-gold); outline-offset:2px; }
.hb-acad-tree-row.is-open{ border-color:var(--hb-rococo-matte-gold); }
.hb-acad-tree-name{ flex:1 1 auto; min-width:0; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-acad-tree-count{ flex:0 0 auto; font-size:10px; color:var(--text-muted); font-variant-numeric:tabular-nums; }
.hb-acad-tree-chev{ flex:0 0 12px; text-align:center; font-size:12px; color:var(--text-muted); }

@media (max-width:640px){
  .hb-acad-bars{ flex:1 1 100%; width:100%; height:40px; }
  .hb-acad-dist-label{ flex-basis:64px; }
  .hb-acad-time-row .hb-rococo-row-main{ flex-basis:100%; }
  .hb-acad-tree .hb-acad-tree{ margin-left:6px; padding-left:6px; }
}

/* ═══ 社区档案（2026-11-10）：常驻面板 / 切换 chip / 12 月柱 / 里程碑 ═══
   chip 与行一律 div[role=button] + 40px 触摸目标；配色只用既有令牌与主题变量。 */
.hb-arc-switch{ display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
.hb-arc-chip{
  display:inline-flex; align-items:center; gap:5px; min-height:40px; box-sizing:border-box;
  padding:6px 12px; font-size:11px; border-radius:10px; cursor:pointer;
  background:var(--background-secondary); border:1px solid var(--background-modifier-border);
  color:var(--text-normal);
}
.hb-arc-chip:hover{ border-color:var(--hb-rococo-matte-gold); }
.hb-arc-chip:focus-visible{ outline:2px solid var(--hb-rococo-matte-gold); outline-offset:2px; }
.hb-arc-chip.is-active{ background:var(--hb-rococo-warn-bg); border-color:var(--hb-rococo-matte-gold); color:var(--hb-rococo-plum-ink); font-weight:600; }
.hb-arc-chip-num{ font-size:10px; opacity:.7; }
.hb-arc-more{ position:relative; }
.hb-arc-more>summary{
  display:inline-flex; align-items:center; min-height:40px; box-sizing:border-box; padding:6px 12px;
  font-size:11px; border-radius:10px; cursor:pointer; list-style:none;
  background:var(--background-secondary); border:1px solid var(--background-modifier-border); color:var(--text-muted);
}
.hb-arc-more>summary::-webkit-details-marker{ display:none; }
.hb-arc-more-list{
  position:absolute; z-index:5; top:calc(100% + 4px); left:0; min-width:180px; max-height:220px; overflow:auto;
  display:flex; flex-direction:column; gap:4px; padding:8px;
  background:var(--background-primary); border:1px solid var(--background-modifier-border);
  border-radius:10px; box-shadow:0 6px 20px rgba(0,0,0,.14);
}
.hb-arc-recent{ display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px; font-size:10px; color:var(--text-muted); }
.hb-arc-recent .hb-arc-chip{ min-height:32px; padding:3px 10px; font-size:10px; }

.hb-arc-card{ margin-bottom:10px; padding:14px 16px; }
.hb-arc-head{ display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; margin-bottom:8px; }
.hb-arc-name{ font-size:14px; font-weight:700; color:var(--hb-rococo-plum-ink); }
.hb-arc-sub{ font-size:11px; color:var(--text-muted); }
.hb-arc-nums{ display:flex; flex-wrap:wrap; gap:6px 16px; font-size:11px; color:var(--hb-rococo-info); }
.hb-arc-nums b{ font-size:14px; color:var(--hb-rococo-plum-ink); font-variant-numeric:tabular-nums; }
.hb-arc-quote{ margin-top:8px; font-size:12px; font-style:italic; line-height:1.6; color:var(--hb-rococo-info); }
.hb-arc-dominant{ margin-top:6px; font-size:11px; color:var(--hb-rococo-ok); }
.hb-arc-empty{ font-size:11px; color:var(--hb-rococo-info); padding:8px 0; }

.hb-arc-dist-row{ display:flex; align-items:center; gap:8px; min-height:26px; }
.hb-arc-dist-label{ flex:0 0 76px; font-size:11px; color:var(--hb-rococo-plum-ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-arc-dist-track{ flex:1 1 auto; height:7px; border-radius:4px; overflow:hidden; background:var(--background-modifier-border); }
.hb-arc-dist-fill{ height:100%; background:var(--hb-rococo-matte-gold); border-radius:4px; }
.hb-arc-dist-num{ flex:0 0 auto; min-width:48px; text-align:right; font-size:10px; font-variant-numeric:tabular-nums; color:var(--hb-rococo-info); white-space:nowrap; }

.hb-arc-bars{ display:flex; align-items:flex-end; gap:3px; height:56px; margin:4px 0 12px; }
.hb-arc-bar-col{ flex:1 1 0; min-width:0; display:flex; flex-direction:column; align-items:center; height:100%; }
.hb-arc-bar-track{ width:100%; flex:1 1 auto; display:flex; align-items:flex-end; background:var(--hb-rococo-info-bg); border-radius:3px; overflow:hidden; }
.hb-arc-bar-fill{ width:100%; background:var(--hb-rococo-matte-gold); border-radius:3px 3px 0 0; }
.hb-arc-bar-label{ font-size:8px; line-height:1.5; color:var(--hb-rococo-info); white-space:nowrap; }
.hb-arc-milestones{ display:grid; grid-template-columns:repeat(auto-fit,minmax(120px,1fr)); gap:8px; }
.hb-arc-milestone{ padding:8px 10px; border-radius:10px; background:var(--hb-rococo-info-bg); border:1px solid var(--hb-rococo-border-fine); }
.hb-arc-m-label{ font-size:10px; color:var(--text-muted); }
.hb-arc-m-value{ font-size:13px; font-weight:700; color:var(--hb-rococo-plum-ink); margin:2px 0; font-variant-numeric:tabular-nums; }
.hb-arc-m-detail{ font-size:10px; color:var(--hb-rococo-info); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-arc-note{ margin-top:8px; font-size:10px; color:var(--text-faint); }
.hb-arc-r-title{ flex:1 1 auto; min-width:0; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-arc-r-time{ flex:0 0 auto; font-size:10px; color:var(--text-muted); white-space:nowrap; }

@media (max-width:640px){
  .hb-arc-card{ padding:12px; }
  .hb-arc-dist-label{ flex-basis:64px; }
  .hb-arc-bars{ height:44px; }
  .hb-arc-bar-label{ font-size:7px; }
  .hb-arc-more-list{ position:static; max-height:180px; margin-top:6px; }
}

/* ═══ 小镇档案（2026-11-10）：回看范围 / 变化标记 / 快照 / 编年史 ═══
   复用上面 hb-arc-* 的卡片与柱图，只补镇级专有元素。 */
.hb-arc-range-label{ display:inline-flex; align-items:center; font-size:11px; color:var(--text-muted); margin-right:2px; }
.hb-arc-delta{ font-size:10px; font-weight:600; white-space:nowrap; }
.hb-arc-delta.is-up{ color:var(--hb-rococo-ok); }
.hb-arc-delta.is-down{ color:var(--hb-rococo-danger); }
.hb-arc-delta.is-na{ color:var(--text-faint); font-weight:400; }
.hb-arc-snapshot-list{ display:flex; flex-direction:column; gap:4px; margin-top:4px; }
.hb-arc-snapshot-row{
  display:flex; gap:12px; flex-wrap:wrap; font-size:10px; color:var(--hb-rococo-info);
  font-variant-numeric:tabular-nums;
}
.hb-arc-chronicle{ display:flex; flex-direction:column; gap:6px; }
.hb-arc-chronicle-row{
  display:flex; align-items:flex-start; gap:8px; padding:7px 9px; border-radius:9px;
  background:var(--background-secondary); border:1px solid var(--background-modifier-border);
}
.hb-arc-chronicle-emoji{ flex:0 0 auto; font-size:14px; line-height:1.4; }
.hb-arc-chronicle-main{ flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:2px; }
.hb-arc-chronicle-title{ font-size:11px; font-weight:600; color:var(--text-normal); }
.hb-arc-chronicle-desc{ font-size:10px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-arc-chronicle-date{ flex:0 0 auto; font-size:10px; color:var(--text-faint); font-variant-numeric:tabular-nums; white-space:nowrap; }
.hb-arc-chronicle-more{ margin-top:8px; }
.hb-arc-chronicle-more>summary{ font-size:11px; color:var(--text-accent); cursor:pointer; min-height:40px; display:flex; align-items:center; }
.hb-arc-chronicle-more>summary:focus-visible{ outline:2px solid var(--hb-rococo-matte-gold); outline-offset:2px; }
.hb-arc-chronicle-more .hb-arc-chronicle{ margin-top:6px; }

@media (max-width:640px){
  .hb-arc-chronicle-row{ flex-wrap:wrap; }
  .hb-arc-chronicle-date{ flex-basis:100%; padding-left:22px; }
}
`

  const el = document.createElement('style')
  el.id = 'hb-rococo-styles'
  el.textContent = css
  document.head.appendChild(el)
}

/** 抽象 C 形卷草纹（贝壳/旋涡），作为洛可可视锚点替代平直色条。 */
export const RococoScroll: React.FC<{ width?: number }> = ({ width = 64 }) => (
  <svg
    width={width}
    height={width * 0.36}
    viewBox="0 0 120 44"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    aria-hidden="true"
  >
    {/* 顶部中央小珍珠 */}
    <circle cx="60" cy="7" r="2.6" fill="currentColor" stroke="none" />
    {/* 对称双 C 卷草 */}
    <path d="M60 10 C 51 10 46 18 53 25 C 58 30 66 25 63 19" />
    <path d="M60 10 C 69 10 74 18 67 25 C 62 30 54 25 57 19" />
    {/* 两侧延展小卷 */}
    <path d="M22 22 C 33 20 37 28 31 33" />
    <path d="M98 22 C 87 20 83 28 89 33" />
  </svg>
)

/** 洛可可四角贝壳/茛苕角饰。corner 决定方向；用 currentColor 取哑光金，随主题深浅自适应。 */
export const RococoCorner: React.FC<{ corner?: 'tl' | 'tr' | 'bl' | 'br'; size?: number; opacity?: number }> = ({
  corner = 'tl',
  size = 22,
  opacity = 0.55,
}) => {
  const rot = { tl: 0, tr: 90, br: 180, bl: 270 }[corner]
  const pos: React.CSSProperties =
    corner === 'tl' ? { top: 3, left: 3 } :
    corner === 'tr' ? { top: 3, right: 3 } :
    corner === 'bl' ? { bottom: 3, left: 3 } :
    { bottom: 3, right: 3 }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
      style={{ position: 'absolute', color: 'var(--hb-rococo-matte-gold)', opacity, pointerEvents: 'none', transform: `rotate(${rot}deg)`, filter: 'drop-shadow(0 0 1.5px rgba(201,168,108,0.45))', ...pos }}
    >
      <path d="M4 20 C 4 10 10 4 20 4" />
      <path d="M8 20 C 8 12 12 8 20 8" opacity={0.7} />
      <path d="M4 20 C 12 20 16 16 15 9" />
      <circle cx="6" cy="6" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** 洛可可绸缎标题牌：金色缎带 + 中央珍珠 + 折角阴影，替代纯文字标题。 */
export const RococoRibbon: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => {
  injectRococoStyles()
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '4px 16px',
        background: 'var(--hb-rococo-ribbon)',
        color: '#fff8ed',
        fontFamily: 'Georgia,"Times New Roman",serif',
        fontWeight: 700,
        fontSize: '13px',
        letterSpacing: '1.5px',
        borderRadius: '4px',
        boxShadow: '0 2px 6px rgba(139,115,85,0.28), inset 0 1px 0 rgba(255,255,255,0.35)',
        position: 'relative',
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/** 洛可可圆形浮雕徽章：金边圆牌，中心放 emoji/数字，可选环形进度弧。 */
export const RococoMedallion: React.FC<{
  children?: React.ReactNode
  size?: number
  progress?: number
  color?: string
  style?: React.CSSProperties
}> = ({ children, size = 44, progress, color = 'var(--hb-rococo-matte-gold)', style }) => {
  injectRococoStyles()
  const ring =
    progress != null
      ? `conic-gradient(${color} ${Math.max(0, Math.min(100, progress)) * 3.6}deg, rgba(201,168,108,0.18) 0deg)`
      : undefined
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0, ...style }}>
      {ring && <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: ring }} />}
      <div
        style={{
          position: 'absolute',
          inset: progress != null ? 4 : 0,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: size * 0.4,
          fontWeight: 700,
          color: 'var(--hb-rococo-plum-ink)',
          background: 'var(--hb-rococo-pearl)',
          border: '2px solid var(--hb-rococo-matte-gold)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.5), 0 1px 3px rgba(139,115,85,0.22)',
        }}
      >
        {children}
      </div>
    </div>
  )
}

/** 洛可花环：环形枝叶 + 中心放 emoji/文字，用于空态、达成寄语、节日、里程碑高亮。 */
export const RococoWreath: React.FC<{ children?: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }> = ({
  children,
  size = 64,
  color = 'var(--hb-rococo-matte-gold)',
  style,
}) => (
  <div style={{ position: 'relative', width: size, height: size, flexShrink: 0, ...style }}>
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" aria-hidden="true">
      <circle cx="32" cy="32" r="26" opacity={0.55} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
        const rad = (a * Math.PI) / 180
        const cx = 32 + Math.cos(rad) * 26
        const cy = 32 + Math.sin(rad) * 26
        return <path key={a} d={`M${cx} ${cy} q -4 -4 -7 0 q 4 3 7 0`} opacity={0.8} />
      })}
      {[22, 112, 202, 292].map((a) => {
        const rad = (a * Math.PI) / 180
        const cx = 32 + Math.cos(rad) * 26
        const cy = 32 + Math.sin(rad) * 26
        return <circle key={a} cx={cx} cy={cy} r={1.8} fill={color} stroke="none" />
      })}
    </svg>
    {children != null && (
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.32 }}>
        {children}
      </div>
    )}
  </div>
)

/** 洛可分隔线：中间珍珠 + 两侧卷草，替代普通 <hr>/虚线，用于区块内细分隔。 */
export const RococoDivider: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '10px 0', color: 'var(--hb-rococo-matte-gold)', ...style }}>
    <svg width={28} height={10} viewBox="0 0 28 10" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden="true" style={{ flex: 1 }}>
      <path d="M2 5 C 8 2 18 8 26 5" opacity={0.7} />
    </svg>
    <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: 'currentColor', flexShrink: 0, boxShadow: '0 0 0 2px rgba(201,168,108,0.2)' }} />
    <svg width={28} height={10} viewBox="0 0 28 10" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden="true" style={{ flex: 1, transform: 'scaleX(-1)' }}>
      <path d="M2 5 C 8 2 18 8 26 5" opacity={0.7} />
    </svg>
  </div>
)

/** 主视图 section 标题：洛可金色衬线 + 可选 emoji 与右侧斜体 hint，统一各区块标题视觉。 */
export const RococoSectionTitle: React.FC<{
  icon?: React.ReactNode
  hint?: React.ReactNode
  children: React.ReactNode
  style?: React.CSSProperties
}> = ({ icon, hint, children, style }) => (
  <h3 className="hb-rococo-section-title" style={style}>
    {icon != null && <span className="ico">{icon}</span>}
    <span className="txt">{children}</span>
    {hint != null && <span className="hint">{hint}</span>}
  </h3>
)

export interface RococoCardProps {
  children?: React.ReactNode
  title?: React.ReactNode
  subtitle?: React.ReactNode
  onClick?: () => void
  className?: string
  style?: React.CSSProperties
  ornament?: boolean
  innerFrame?: boolean
}

export const RococoCard: React.FC<RococoCardProps> = ({
  children,
  title,
  subtitle,
  onClick,
  className = '',
  style,
  ornament = true,
  innerFrame = true,
}) => {
  injectRococoStyles()
  return (
    <div
      className={`hb-rococo-card${onClick ? ' hb-rococo-clickable' : ''}${className ? ' ' + className : ''}`}
      style={style}
      onClick={onClick}
    >
      {ornament && (
        <div className="hb-rococo-ornament">
          <RococoScroll />
        </div>
      )}
      <div className="hb-rococo-inner" style={innerFrame ? undefined : { border: 'none', background: 'transparent', padding: 0, margin: 0 }}>
        {title && <div className="hb-rococo-title">{title}</div>}
        {subtitle && <div className="hb-rococo-subtitle">{subtitle}</div>}
        {children}
      </div>
    </div>
  )
}

/** 洛可可颜色令牌（JS 取值），供非 RococoCard 的组件引用暖色调色板。
 *  用法：import { rococoColors } from './RococoCard'
 *  rococoColors.plum, rococoColors.ok, rococoColors.warn, ... */
export const rococoColors = {
  paperGrad: 'var(--hb-rococo-paper-grad)',
  glow: 'var(--hb-rococo-glow)',
  border: 'var(--hb-rococo-border)',
  cream: 'var(--hb-rococo-cream)',
  plum: 'var(--hb-rococo-plum-ink)',
  gold: 'var(--hb-rococo-matte-gold)',
  champagne: 'var(--hb-rococo-champagne-pink)',
  ok: 'var(--hb-rococo-ok)',
  okBg: 'var(--hb-rococo-ok-bg)',
  warn: 'var(--hb-rococo-warn)',
  warnBg: 'var(--hb-rococo-warn-bg)',
  danger: 'var(--hb-rococo-danger)',
  dangerBg: 'var(--hb-rococo-danger-bg)',
  info: 'var(--hb-rococo-info)',
  infoBg: 'var(--hb-rococo-info-bg)',
  borderFine: 'var(--hb-rococo-border-fine)',
  ribbon: 'var(--hb-rococo-ribbon)',
  pearl: 'var(--hb-rococo-pearl)',
  inkSoft: 'var(--hb-rococo-ink-soft)',
}
