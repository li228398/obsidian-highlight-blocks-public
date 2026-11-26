import { normalizeHighlightBlock, normalizePluginSettings, normalizeThemeConfig, normalizePastureData, normalizeScanRecords, normalizeReviewEvent } from '../../src/core/schemaGuards';

describe('schemaGuards', () => {
  describe('normalizeHighlightBlock', () => {
    it('fills missing tags array to []', () => {
      const b = normalizeHighlightBlock({ id: 'x', content: 'c' } as any);
      expect(b.tags).toEqual([]);
    });

    it('filters non-string tag entries', () => {
      const b = normalizeHighlightBlock({ id: 'x', content: 'c', tags: ['a', 1, 'b', null] } as any);
      expect(b.tags).toEqual(['a', 'b']);
    });

    it('defaults counts and timestamps', () => {
      const b = normalizeHighlightBlock({ id: 'x' } as any);
      expect(b.copiedCount).toBe(0);
      expect(b.referenceCount).toBe(0);
      expect(typeof b.createdAt).toBe('number');
      expect(b.isFavorite).toBe(false);
    });

    it('keeps explicit valid fields', () => {
      const b = normalizeHighlightBlock({ id: 'x', tags: ['t'], copiedCount: 5, isFavorite: true } as any);
      expect(b.tags).toEqual(['t']);
      expect(b.copiedCount).toBe(5);
      expect(b.isFavorite).toBe(true);
    });

    it('normalizes lastAccessedAt null vs number', () => {
      const b1 = normalizeHighlightBlock({ id: 'x', lastAccessedAt: null } as any);
      expect(b1.lastAccessedAt).toBeNull();
      const b2 = normalizeHighlightBlock({ id: 'x', lastAccessedAt: 123 } as any);
      expect(b2.lastAccessedAt).toBe(123);
    });
  });

  describe('normalizePluginSettings', () => {
    it('fills missing object/array fields', () => {
      const s = normalizePluginSettings({} as any);
      expect(s.tagColors).toEqual({});
      expect(Array.isArray(s.themes)).toBe(true);
      expect(Array.isArray(s.directionTags)).toBe(true);
      expect(s.defaultTheme).toBe('default');
      expect(s.showSidebar).toBe(true);
    });

    it('keeps explicit valid values and coerces bad types', () => {
      const s = normalizePluginSettings({ showSidebar: false, themes: 'nope', directionTags: ['a', 2] } as any);
      expect(s.showSidebar).toBe(false);
      expect(s.themes).toEqual([]);
      expect(s.directionTags).toEqual(['a']);
    });

    it('normalizes each theme via normalizeThemeConfig', () => {
      const s = normalizePluginSettings({ themes: [{ name: 'a' }, null, 5, { color: '#fff' }] } as any);
      expect(s.themes.length).toBe(4);
      expect(s.themes[0].name).toBe('a');
      expect(s.themes[1].color).toBe('#8b5cf6'); // null → default color
      expect(s.themes[2].name).toBe(''); // 5 → defaulted
    });

    // 卡片密度：只认三档白名单。脏值必须回落「标准」，否则 data-density 会变成
    // 一个没有 CSS 命中的字符串，用户看到的是「设了没反应」。
    it('card density: defaults to cozy when absent', () => {
      const s = normalizePluginSettings({} as any);
      expect(s.fieldManorCardDensity).toBe('cozy');
    });

    it('card density: keeps the three whitelisted values', () => {
      for (const v of ['compact', 'cozy', 'comfortable'] as const) {
        expect(normalizePluginSettings({ fieldManorCardDensity: v } as any).fieldManorCardDensity).toBe(v);
      }
    });

    it('card density: falls back to cozy for misspelled / wrong-type values', () => {
      expect(normalizePluginSettings({ fieldManorCardDensity: 'Compact' } as any).fieldManorCardDensity).toBe('cozy');
      expect(normalizePluginSettings({ fieldManorCardDensity: 2 } as any).fieldManorCardDensity).toBe('cozy');
      expect(normalizePluginSettings({ fieldManorCardDensity: null } as any).fieldManorCardDensity).toBe('cozy');
    });
  });

  describe('normalizeThemeConfig', () => {
    it('defaults missing name/color', () => {
      const t = normalizeThemeConfig({} as any);
      expect(t.name).toBe('');
      expect(t.color).toBe('#8b5cf6');
    });
    it('keeps explicit values', () => {
      const t = normalizeThemeConfig({ name: 'x', color: '#000', icon: '📖' } as any);
      expect(t.name).toBe('x');
      expect(t.color).toBe('#000');
      expect(t.icon).toBe('📖');
    });
  });

  describe('normalizePastureData', () => {
    it('fills all array fields to [] when absent', () => {
      const p = normalizePastureData({} as any);
      expect(Array.isArray(p.workshopQueue)).toBe(true);
      expect(p.workshopQueue).toEqual([]);
      expect(p.pastureIds).toEqual([]);
      expect(typeof p.autoRipenDays).toBe('number');
    });

    it('coerces legacy string workshopQueue items to {id,at}', () => {
      const p = normalizePastureData({ workshopQueue: ['a', 'b'] } as any);
      expect(p.workshopQueue).toEqual([{ id: 'a', at: 0 }, { id: 'b', at: 0 }]);
    });

    it('completes plannedRefs blockId + directions from legacy shape', () => {
      const p = normalizePastureData({ plannedRefs: [{ blockId: 'x', direction: 'd1' }] } as any);
      expect(p.plannedRefs[0].blockId).toBe('x');
      expect(p.plannedRefs[0].directions).toEqual(['d1']);
    });

    it('keeps well-formed items', () => {
      const p = normalizePastureData({ workshopQueue: [{ id: 'a', at: 123 }], pastureIds: ['z'] } as any);
      expect(p.workshopQueue).toEqual([{ id: 'a', at: 123 }]);
      expect(p.pastureIds).toEqual(['z']);
    });
  });

  describe('normalizeScanRecords', () => {
    it('defaults missing timestamps to 0', () => {
      const r = normalizeScanRecords({ 'a.md': { filePath: 'a.md' } } as any);
      expect(r['a.md'].scanTime).toBe(0);
      expect(r['a.md'].lastModified).toBe(0);
    });
    it('fills filePath fallback from key and skips non-object records', () => {
      const r = normalizeScanRecords({ 'b.md': null, 'c.md': { scanTime: 5, lastModified: 3 } } as any);
      expect(r['b.md'].filePath).toBe('b.md');
      expect(r['c.md'].scanTime).toBe(5);
    });
    it('returns {} for non-object input', () => {
      expect(normalizeScanRecords(5 as any)).toEqual({});
    });
  });

  describe('normalizeReviewEvent', () => {
    it('defaults ts/rating/lapse and coerces bad kind', () => {
      const e = normalizeReviewEvent({ blockId: 'x' } as any);
      expect(e.ts).toBe(0);
      expect(e.rating).toBe(0);
      expect(e.kind).toBe('review');
      expect(e.lapse).toBe(false);
    });
    it('keeps valid enum values', () => {
      const e = normalizeReviewEvent({ blockId: 'x', ts: 1, rating: 4, kind: 'learning', lapse: true } as any);
      expect(e.kind).toBe('learning');
      expect(e.lapse).toBe(true);
      expect(e.rating).toBe(4);
    });
    it('handles null input safely', () => {
      const e = normalizeReviewEvent(null);
      expect(e.blockId).toBe('');
    });
  });
});
