import { parseCalloutToBlock, themeNameToCalloutSuffix } from '../../src/utils/helpers';

/**
 * 主题名「写盘归一化 vs 读盘归一化」一致性回归防护。
 *
 * 背景：写盘侧（blockToCallout）会先过 themeNameToCalloutSuffix（strip " \ [ ] 与换行 + trim），
 * 而解析侧原本**原样**取正则捕获组。于是主题名只要含这些字符或首尾空格，
 * 写盘后回读就永远 ≠ settings 里的名字 → 配色退化成 hash 兜底、主题筛选里也找不到。
 *
 * 注意：parseCalloutToBlock 没有可靠锚点会返回 null（禁止凭空生成 id），
 * 所以每个用例都要带上 `^hl-...` 锚点行。
 */
const ANCHOR = '> ^hl-1700000000-abcde';

describe('theme parsing <-> writing symmetry', () => {
  it('keeps a plain theme name intact', () => {
    const b = parseCalloutToBlock(`> [!highlight-联邦] 标题\n> 正文\n${ANCHOR}`, 'a.md', 0);
    expect(b?.theme).toBe('联邦');
  });

  it('strips the callout title / fold marker after "|"', () => {
    // `|` 后面是 callout 的自定义标题或折叠标记，不应算进主题名
    const b = parseCalloutToBlock(`> [!highlight-联邦|自定义标题] 标题\n> 正文\n${ANCHOR}`, 'a.md', 0);
    expect(b?.theme).toBe('联邦');
  });

  it('round-trips: what the writer emits can be parsed back', () => {
    // 真实闭环：settings 里的名字 → 写盘后缀 → 拼成 callout → 解析回来必须完全一致
    for (const name of ['联邦', '带"引号"', '带\\反斜杠', '首尾空格 ', '含[方括号]', '普通']) {
      const suffix = themeNameToCalloutSuffix(name);
      const b = parseCalloutToBlock(`> [!highlight-${suffix}] 标题\n> 正文\n${ANCHOR}`, 'a.md', 0);
      expect(b?.theme).toBe(suffix);
    }
  });

  it('normalizes stray whitespace the same way as the writer', () => {
    // 手工改坏 md（主题名带空格）时，解析结果应落回到写盘会用的那个名字
    const b = parseCalloutToBlock(`> [!highlight- 联邦 ] 标题\n> 正文\n${ANCHOR}`, 'a.md', 0);
    expect(b?.theme).toBe('联邦');
  });
});
