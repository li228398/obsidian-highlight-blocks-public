/**
 * 回复草稿 P1 纯函数回归（2026-11-04）
 * 只测不依赖 Obsidian 的那层：正文净化 / frontmatter 往返 / 撤销删段 / 扫描排除 / 集合查重。
 */
import {
  DEFAULT_REPLY_DRAFT_FOLDER, normalizeCardContent, buildReplyDraftBody,
  serializeReplyDraft, parseReplyDraftMeta, stripFrontmatter, splitFrontmatter,
  removeCardFromBody, previewCardRemoval, cardSetKey, findDuplicateDraft, getExcludedFolders,
  isGeneratedDocPath, type ReplyDraftMeta, type ReplyDraftEntry,
} from '../../src/services/replyDraftService'

const meta = (over: Partial<ReplyDraftMeta> = {}): ReplyDraftMeta => ({
  draftId: 'plugin-1-abc', cardIds: ['hl-a', 'hl-b'], createdAt: 1762214400000,
  updatedAt: 1762214400000, source: 'plugin', status: 'draft',
  title: '回复草稿 2026-11-04', ...over,
})

const entry = (ids: string[], title = '旧稿'): ReplyDraftEntry => ({
  file: { path: '田野牧场/回复草稿/' + title + '.md' },
  meta: meta({ cardIds: ids, title }),
  body: '', preview: '',
})

describe('回复草稿 · 撤销预览（二次确认与实际删除同源）', () => {
  it('整段原文还在 → 预览说会删，返回的就是将被删的那一段', () => {
    const body = '第一段\n\n第二段原文\n\n第三段\n'
    expect(previewCardRemoval(body, '第二段原文')).toEqual({ willDrop: true, segment: '第二段原文' })
    expect(removeCardFromBody(body, '第二段原文').dropped).toBe(true)
  })

  it('用户改写过 → 预览说不动正文，实际删除也确实一个字不动', () => {
    const body = '我把第二段原文改写了这一句很长的话\n'
    expect(previewCardRemoval(body, '第二段原文')).toEqual({ willDrop: false, segment: '' })
    expect(removeCardFromBody(body, '第二段原文')).toEqual({ body, dropped: false })
  })

  it('卡片正文为空 → 不删任何东西', () => {
    const body = '第一段\n'
    expect(previewCardRemoval(body, '')).toEqual({ willDrop: false, segment: '' })
  })

  it('预览与删除都按净化后的原文匹配（callout 前缀与锚点不算正文）', () => {
    const body = '第一段\n\n第二段\n\n第三段\n'
    const raw = '> [!highlight] 标题\n> 第二段 ^hl-abc\n'
    expect(previewCardRemoval(body, raw)).toEqual({ willDrop: true, segment: '第二段' })
    expect(removeCardFromBody(body, raw).body).not.toContain('第二段')
  })
})

describe('回复草稿 · 正文净化', () => {
  it('去掉块锚点、嵌入引用与 callout 前缀，草稿正文不会变成高亮块', () => {
    const raw = '> [!highlight] 标题\n> 第一段 ^hl-abc-123\n> 第二段\n\n![[笔记#^hl-xyz]]'
    expect(normalizeCardContent(raw)).toBe('第一段\n第二段')
  })

  it('普通 wikilink 只留显示文字，不带 [[ ]] 与编号', () => {
    expect(normalizeCardContent('看 [[文件夹/笔记|这个说法]] 和 [[另一篇]]'))
      .toBe('看 这个说法 和 另一篇')
  })

  it('多张卡按空行拼接，空卡跳过', () => {
    const body = buildReplyDraftBody([
      { id: 'hl-a', content: '第一段' },
      { id: 'hl-b', content: '   ' },
      { id: 'hl-c', content: '第二段' },
    ] as any)
    expect(body).toBe('第一段\n\n第二段\n')
  })
})

describe('回复草稿 · frontmatter 与复制文本', () => {
  it('写入再解析能完整还原元数据', () => {
    const md = serializeReplyDraft(meta(), '正文里只有自己的话。\n')
    expect(parseReplyDraftMeta(md)).toEqual(meta())
  })

  it('标题含冒号/引号时仍是合法 YAML，解析不串值', () => {
    const m = meta({ title: '回复：关于"A vs B"的讨论' })
    expect(parseReplyDraftMeta(serializeReplyDraft(m, '正文'))?.title).toBe(m.title)
  })

  it('复制出去的文本没有 frontmatter、没有卡片编号', () => {
    const md = serializeReplyDraft(meta(), '我改成自己的话了。\n')
    const text = stripFrontmatter(md)
    expect(text).toBe('我改成自己的话了。\n')
    expect(text).not.toContain('hl-a')
    expect(text).not.toContain('draftId')
    expect(text).not.toContain('---')
  })

  it('没有 frontmatter 的普通笔记原样返回', () => {
    expect(stripFrontmatter('# 标题\n\n正文')).toBe('# 标题\n\n正文')
    expect(splitFrontmatter('# 标题').front).toBe('')
  })

  it('非草稿文件（无 draftId）不会被误认成草稿存档', () => {
    expect(parseReplyDraftMeta('---\ntitle: 普通笔记\n---\n正文')).toBeNull()
  })
})

describe('回复草稿 · 撤销选中', () => {
  it('原文整段还在时精确摘掉，并收拾多余空行', () => {
    const body = '第一段\n\n第二段\n\n第三段\n'
    const r = removeCardFromBody(body, '第二段')
    expect(r.dropped).toBe(true)
    expect(r.body).toBe('第一段\n\n第三段\n')
  })

  it('用户改过那段就一个字不动，只返回 dropped=false 交给 UI 提示', () => {
    const body = '第一段\n\n我改写过的第二段\n'
    const r = removeCardFromBody(body, '第二段')
    expect(r.dropped).toBe(false)
    expect(r.body).toBe(body)
  })
})

describe('回复草稿 · 扫描排除与防重复', () => {
  it('文章库与回复草稿都排除，主库文件不排除', () => {
    const folders = getExcludedFolders(null)
    expect(folders).toContain('田野牧场/文章库')
    expect(folders).toContain(DEFAULT_REPLY_DRAFT_FOLDER)
    expect(isGeneratedDocPath('田野牧场/文章库/a.md', null)).toBe(true)
    expect(isGeneratedDocPath('田野牧场/回复草稿/b.md', null)).toBe(true)
    expect(isGeneratedDocPath('笔记/普通.md', null)).toBe(false)
  })

  it('自定义目录来自设置，且同一份判定同时覆盖两个目录', () => {
    const s = { workshopFolder: '写作/文章', replyDraftFolder: '写作/回复' }
    expect(isGeneratedDocPath('写作/回复/a.md', s)).toBe(true)
    expect(isGeneratedDocPath('写作/文章/a.md', s)).toBe(true)
    expect(isGeneratedDocPath('田野牧场/回复草稿/a.md', s)).toBe(false)
  })

  it('集合指纹忽略勾选顺序', () => {
    expect(cardSetKey(['hl-b', 'hl-a', 'hl-b'])).toBe(cardSetKey(['hl-a', 'hl-b']))
  })

  it('完全相同判强提醒，Jaccard≥0.8 判弱提醒，低重合不提醒', () => {
    const exactList = [entry(['hl-a', 'hl-b', 'hl-c'])]
    expect(findDuplicateDraft(exactList, ['hl-b', 'hl-a', 'hl-c'])?.level).toBe('exact')
    // 4/5 = 0.8 才到弱提醒阈值；3/4 = 0.75 不该提醒
    const similarList = [entry(['hl-a', 'hl-b', 'hl-c', 'hl-d'])]
    expect(findDuplicateDraft(similarList, ['hl-a', 'hl-b', 'hl-c', 'hl-d', 'hl-e'])?.level).toBe('similar')
    expect(findDuplicateDraft(similarList, ['hl-a', 'hl-b', 'hl-c', 'hl-x']) ).toBeNull()
  })
})
