import * as fs from 'fs'
import {
  CARD_SKINS,
  SKIN_FAMILY_ORDER,
  SKIN_FAMILY_LABELS,
  getSkinById,
  generateSkinsCSS,
  generateThemeSkinCSS,
  generateDefaultSkinCSS,
  DEFAULT_SKIN_ID,
  isDefaultSkin,
  LEGACY_TEMPLATE_MAP
} from '../../src/core/cardSkins';
import { themeNameToCalloutSuffix } from '../../src/utils/helpers';

describe('cardSkins（卡片风格）', () => {
  describe('数据完整性', () => {
    it('恰好 20 个风格，id 连续且唯一', () => {
      expect(CARD_SKINS).toHaveLength(20);
      const ids = CARD_SKINS.map(s => s.id);
      expect(new Set(ids).size).toBe(20);
      expect(ids).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    });

    // 消费层用 background-image 叠加 noise 纸纹，纯色必须是同色渐变，否则整条声明失效
    it('每个风格的 bg 都是合法 background-image 值（纯色也写成渐变）', () => {
      for (const s of CARD_SKINS) {
        expect(s.bg.startsWith('linear-gradient(')).toBe(true);
      }
    });

    it('每个风格族都有中文标签且至少被一个风格使用', () => {
      for (const f of SKIN_FAMILY_ORDER) {
        expect(typeof SKIN_FAMILY_LABELS[f]).toBe('string');
        expect(CARD_SKINS.some(s => s.family === f)).toBe(true);
      }
    });

    it('headerTint 落在 8~30（保证顶部主题色条既可见又不刺眼）', () => {
      for (const s of CARD_SKINS) {
        expect(s.headerTint).toBeGreaterThanOrEqual(8);
        expect(s.headerTint).toBeLessThanOrEqual(30);
      }
    });

    it('getSkinById 对 null / undefined / 0 / 越界一律返回 undefined', () => {
      expect(getSkinById(null)).toBeUndefined();
      expect(getSkinById(undefined)).toBeUndefined();
      expect(getSkinById(0)).toBeUndefined();
      expect(getSkinById(21)).toBeUndefined();
      expect(getSkinById(1)?.name).toBe('素纸');
    });
  });

  describe('★ 主题色映射不变量（风格不得覆盖顶部主题色条）', () => {
    const css = generateSkinsCSS();

    it('生成的 CSS 绝不触碰 .hb-card-header', () => {
      expect(css).not.toContain('.hb-card-header');
    });

    it('生成的 CSS 绝不触碰 .callout-title', () => {
      expect(css).not.toContain('.callout-title');
    });

    // 旧模板正是因为带了这些字段才能改掉标题栏配色，新接口里必须彻底不存在
    it('CardSkin 接口里不存在 titleBg / titleColor / titleBorder / contentColor', () => {
      for (const s of CARD_SKINS) {
        const anySkin = s as any;
        expect(anySkin.titleBg).toBeUndefined();
        expect(anySkin.titleColor).toBeUndefined();
        expect(anySkin.titleBorder).toBeUndefined();
        expect(anySkin.contentColor).toBeUndefined();
      }
    });
  });

  describe('CSS 生成', () => {
    const css = generateSkinsCSS();

    it('视图内与文档内各有独立作用域选择器', () => {
      for (const s of CARD_SKINS) {
        expect(css).toContain(`body.hb-skin-view-${s.id} .highlight-block-card`);
        expect(css).toContain(`body.hb-skin-view-${s.id} .hb-sidebar-card`);
        expect(css).toContain(`body.hb-skin-doc-${s.id} .callout[data-callout^="highlight-"]`);
      }
    });

    // 只声明变量 → 移除 body 上的 -N class 即回退原生外观，这是「一键恢复默认」的实现基础
    it('只声明 CSS 变量，不写具体属性', () => {
      for (const s of CARD_SKINS) {
        expect(css).toContain(`--hb-skin-bg-image: ${s.bg};`);
        expect(css).toContain(`--hb-skin-header-tint: ${s.headerTint}%;`);
      }
      expect(css).toContain('--hb-skin-blur:');
      expect(css).toContain('--hb-skin-divider:');
    });

    it('主题级覆盖（视图内）选择器走卡片 class', () => {
      const skin = CARD_SKINS[10];
      const out = generateThemeSkinCSS(skin, 'view');
      expect(out).toContain(`body.hb-skin-view .highlight-block-card.hb-theme-skin-${skin.id}`);
      expect(out).toContain(`body.hb-skin-view .hb-sidebar-card.hb-theme-skin-${skin.id}`);
    });

    it('主题级覆盖（文档内）选择器走精确 callout 后缀', () => {
      const skin = CARD_SKINS[10];
      const out = generateThemeSkinCSS(skin, 'doc', '联邦');
      expect(out).toContain('body.hb-skin-doc .callout[data-callout="highlight-联邦"]');
    });

    it('主题名注入安全：先转义再拼接，不会破坏 CSS 选择器', () => {
      const suffix = themeNameToCalloutSuffix('a"b\\c');
      expect(suffix).toBe('abc');
      const out = generateThemeSkinCSS(CARD_SKINS[0], 'doc', suffix);
      expect(out).toContain('[data-callout="highlight-abc"]');
      expect(out).not.toContain('a"b');
    });
  });

  describe('默认（原生）样式作为一种可选项', () => {
    it('DEFAULT_SKIN_ID 为 0，且不是任何真实 skin 的 id', () => {
      expect(DEFAULT_SKIN_ID).toBe(0);
      expect(getSkinById(DEFAULT_SKIN_ID)).toBeUndefined();
      expect(isDefaultSkin(0)).toBe(true);
      // null（跟随全局）与 0（显式原生）语义必须严格区分
      expect(isDefaultSkin(null)).toBe(false);
      expect(isDefaultSkin(1)).toBe(false);
    });

    // 变量置 initial 后，消费层的 var(--hb-skin-x, 原生默认值) 会走 fallback → 回到原生外观
    it('显式默认生成「重置为原生」的 initial 变量块（视图内）', () => {
      const out = generateDefaultSkinCSS('view');
      expect(out).toContain('.highlight-block-card.hb-theme-skin-0');
      expect(out).toContain('--hb-skin-bg-image: initial;');
      expect(out).toContain('--hb-skin-header-tint: initial;');
      // 不应残留任何具体 skin 的值
      expect(out).not.toContain('linear-gradient(');
    });

    it('显式默认生成「重置为原生」的 initial 变量块（文档内）', () => {
      const out = generateDefaultSkinCSS('doc', '联邦');
      expect(out).toContain('body.hb-skin-doc .callout[data-callout="highlight-联邦"]');
      expect(out).toContain('--hb-skin-text: initial;');
    });

    it('重置块覆盖全部 11 个 skin 变量', () => {
      const out = generateDefaultSkinCSS('view');
      const names = ['bg-image', 'shadow', 'shadow-hover', 'radius', 'border', 'text', 'muted', 'chip', 'header-tint', 'divider', 'blur'];
      for (const n of names) {
        expect(out).toContain(`--hb-skin-${n}: initial;`);
      }
    });
  });

  describe('旧模板迁移', () => {
    it('映射目标全部是合法 skin id（1-20）', () => {
      for (const to of Object.values(LEGACY_TEMPLATE_MAP)) {
        expect(getSkinById(to)).toBeDefined();
      }
    });

    it('收敛后目标不超过 20 个（旧 24 个模板收敛到新体系）', () => {
      expect(new Set(Object.values(LEGACY_TEMPLATE_MAP)).size).toBeLessThanOrEqual(20);
    });

    it('映射键不含空缺的旧 id 21', () => {
      expect(LEGACY_TEMPLATE_MAP[21]).toBeUndefined();
    });
  });

  describe('消费层护栏（防「换皮肤只剩背景变」）', () => {
    const css = fs.readFileSync('../src/styles.css', 'utf8')
    const card = fs.readFileSync('../src/components/HighlightBlockCard.tsx', 'utf8')

    it('视图内卡片：背景 / 圆角 / 边框 / 阴影 四个变量都必须被 styles.css 消费', () => {
      for (const v of ['--hb-skin-bg-image', '--hb-skin-radius', '--hb-skin-border', '--hb-skin-shadow']) {
        expect(css).toContain(`var(${v},`)
      }
    });

    it('边框走 var 链回退，且不得再被内联 border 覆盖', () => {
      // 内联 border 优先级高于一切样式表，会把 skin 边框永远盖掉（用户实测「只有背景变」）
      expect(css).toContain('var(--hb-skin-border, var(--hb-card-border,')
      expect(card).toContain("'--hb-card-border'")
      expect(card).not.toMatch(/^\s*border: minimal \? 'none'/m)
    });

    it('文档内 callout 底色必须有表面色打底（暗色主题不能只叠低透明度主题色）', () => {
      const doc = fs.readFileSync('../src/services/CalloutStyles.ts', 'utf8')
      expect(doc).toContain('background-color: var(--background-secondary, var(--background-primary)) !important;')
      expect(doc).toContain('var(--hb-theme-color, rgb(var(--highlight-color))) 55%, var(--text-normal)')
    });
  });
});
