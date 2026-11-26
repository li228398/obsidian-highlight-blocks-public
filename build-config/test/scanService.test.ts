import { findCalloutRangeInFile, findBlockFileAnywhere } from '../../src/services/scanService';

describe('scanService.findCalloutRangeInFile', () => {
  it('locates callout by standalone anchor line', () => {
    const lines = [
      '> [!highlight] title',
      '> content here',
      '> ^hl-abc123'
    ];
    const r = findCalloutRangeInFile(lines, 'hl-abc123');
    expect(r.calloutStart).toBe(0);
    expect(r.calloutEnd).toBe(2);
  });

  it('accepts blockId with leading ^', () => {
    const lines = ['> [!highlight]', '> body', '> ^hl-xyz'];
    const r = findCalloutRangeInFile(lines, '^hl-xyz');
    expect(r.calloutStart).toBe(0);
    expect(r.calloutEnd).toBe(2);
  });

  it('falls back to fuzzy anchor match when trimmed', () => {
    const lines = ['> [!highlight]', '> text', '   ^hl-fuzzy   '];
    const r = findCalloutRangeInFile(lines, 'hl-fuzzy');
    expect(r.calloutStart).toBe(0);
  });

  it('locates callout by legacy id:: metadata when no anchor', () => {
    const lines = [
      '> [!highlight] note',
      '> some text id:: hl-legacy',
      '> more'
    ];
    const r = findCalloutRangeInFile(lines, 'hl-legacy');
    expect(r.calloutStart).toBe(0);
  });

  it('returns -1,-1 when block not found', () => {
    const lines = ['> [!highlight]', '> no anchor here'];
    const r = findCalloutRangeInFile(lines, 'hl-missing');
    expect(r.calloutStart).toBe(-1);
    expect(r.calloutEnd).toBe(-1);
  });

  it('handles nested callouts picking the nearest highlight start', () => {
    const lines = [
      '> [!note] outer',
      '> > [!highlight] inner',
      '> > inner body',
      '> > ^hl-nested'
    ];
    const r = findCalloutRangeInFile(lines, 'hl-nested');
    expect(r.calloutStart).toBe(1);
    expect(r.calloutEnd).toBe(3);
  });

  it('is robust to empty / non-array input', () => {
    expect(findCalloutRangeInFile([], 'hl-x')).toEqual({ calloutStart: -1, calloutEnd: -1 });
  });

  // 回归防护：锚点匹配一度用 endsWith('^id')，会把「别的笔记里引用该块的正文行」
  // 也判成锚点 → findBlockFileAnywhere 定位到引用方文件 → 上层据此删/改错文件的正文。
  it('does NOT mistake reference lines in another note for the anchor', () => {
    const lines = [
      '参见 ^hl-abc123',        // 正文里的裸引用
      '![[笔记#^hl-abc123]]',   // 嵌入引用
      '[[笔记#^hl-abc123|别名]]', // 带别名的链接
      '> [!note] 无关 callout',
      '> 无关内容'
    ];
    const r = findCalloutRangeInFile(lines, 'hl-abc123');
    expect(r.calloutStart).toBe(-1);
    expect(r.calloutEnd).toBe(-1);
  });

  // 兼容历史数据：锚点写在 callout 内容行行尾（宽松兜底，要求行首为 `>`）
  it('still accepts an anchor at the end of a callout content line', () => {
    const lines = ['> [!highlight] t', '> body ^hl-tail'];
    const r = findCalloutRangeInFile(lines, 'hl-tail');
    expect(r.calloutStart).toBe(0);
    expect(r.calloutEnd).toBe(1);
  });

  // 兼容历史宽松格式：锚点顶格写在 callout 下方（无 > 前缀）→ 深度算不出来，
  // 退化为「最近的 callout」，不能直接判 NOT_FOUND（否则旧块在视图里消失）。
  it('locates the nearest callout for a legacy anchor without ">" prefix', () => {
    const lines = ['> [!highlight] old', '> body', '', '^hl-old'];
    const r = findCalloutRangeInFile(lines, 'hl-old');
    expect(r.calloutStart).toBe(0);
    expect(r.calloutEnd).toBe(3);
  });
});

describe('scanService.findBlockFileAnywhere', () => {
  // 轻量 vault mock：一个含锚点的文件 + 一个不含的
  const mkApp = (content: string) => ({
    vault: {
      getMarkdownFiles: () => [{ path: 'a.md' }, { path: 'b.md' }],
      read: async (f: any) => (f.path === 'a.md' ? content : 'no callout here')
    }
  } as any);

  it('finds the file containing the anchor', async () => {
    const content = '> [!highlight]\n> body\n> ^hl-target\n';
    const res = await findBlockFileAnywhere(mkApp(content), 'hl-target');
    expect(res).not.toBeNull();
    expect(res!.file.path).toBe('a.md');
    expect(res!.range.calloutStart).toBe(0);
  });

  it('returns null when no file has the anchor', async () => {
    const content = '> [!highlight]\n> body\n> ^hl-other\n';
    const res = await findBlockFileAnywhere(mkApp(content), 'hl-notexist');
    expect(res).toBeNull();
  });
});
