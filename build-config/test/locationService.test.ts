import { App, TFile } from 'obsidian'
import {
  resolveAnchorId,
  resolveAnchorIdForPostprocessor,
  resolveAnchorIdByReadingFile,
  resolveFileFromCalloutEl,
  getEditorForCallout,
} from '../../src/services/locationService'

function makeTFile(path: string): TFile {
  const f = new TFile()
  f.path = path
  return f
}

function makeApp(opts: { blocks?: Record<string, any>; fileContent?: string } = {}): any {
  const file = makeTFile('note.md')
  return {
    vault: {
      getAbstractFileByPath: (p: string) => (p === 'note.md' ? file : null),
      cachedRead: async (_p: string) => opts.fileContent ?? '',
    },
    metadataCache: {
      getFileCache: (_f: TFile) => ({ blocks: opts.blocks ?? {} }),
    },
    workspace: {
      iterateAllLeaves: (_cb: (leaf: any) => void) => {},
      getActiveFile: () => file,
    },
  } as App
}

describe('locationService 定位链', () => {
  it('resolveAnchorId：calloutLine 落入锚点 range 时返回 hl- id', () => {
    const app = makeApp({ blocks: { 'hl-abc': { position: { start: { line: 3 }, end: { line: 5 } } } } })
    expect(resolveAnchorId(app, 'note.md', 4)).toBe('hl-abc')
  })

  it('resolveAnchorId：calloutLine 在 range 外返回 null', () => {
    const app = makeApp({ blocks: { 'hl-abc': { position: { start: { line: 3 }, end: { line: 5 } } } } })
    expect(resolveAnchorId(app, 'note.md', 10)).toBeNull()
  })

  it('resolveAnchorId：无 blocks 缓存返回 null', () => {
    const app = makeApp({})
    expect(resolveAnchorId(app, 'note.md', 4)).toBeNull()
  })

  it('resolveAnchorIdForPostprocessor：只接受 hl- 锚点并取 calloutStartLine 之后最近的', () => {
    const app = makeApp({
      blocks: {
        'hl-near': { position: { start: { line: 4 } } },
        'hl-far': { position: { start: { line: 9 } } },
        'other-anchor': { position: { start: { line: 5 } } },
      },
    })
    // calloutStartLine=2 → 候选 hl-near(4)/hl-far(9)，排除 other-anchor → 取最近 hl-near
    expect(resolveAnchorIdForPostprocessor(app, 'note.md', 2)).toBe('hl-near')
  })

  it('resolveAnchorIdForPostprocessor：calloutStartLine 之后无 hl- 锚点返回 null', () => {
    const app = makeApp({ blocks: { 'hl-before': { position: { start: { line: 1 } } } } })
    expect(resolveAnchorIdForPostprocessor(app, 'note.md', 5)).toBeNull()
  })

  it('resolveAnchorIdByReadingFile：从源文件扫描首个 ^hl- 锚点', async () => {
    const content = ['# 标题', '> [!highlight]', '> 内容', '> ^hl-xyz', '正文'].join('\n')
    const app = makeApp({ fileContent: content })
    expect(await resolveAnchorIdByReadingFile(app, 'note.md', 1, 80)).toBe('hl-xyz')
  })

  it('resolveAnchorIdByReadingFile：range 超出无锚点返回 null', async () => {
    const content = ['# 标题', '> [!highlight]', '> 内容'].join('\n')
    const app = makeApp({ fileContent: content })
    expect(await resolveAnchorIdByReadingFile(app, 'note.md', 1, 3)).toBeNull()
  })

  it('resolveFileFromCalloutEl / getEditorForCallout：无匹配 leaf 时安全返回 null', () => {
    const app = makeApp({})
    const el = document.createElement('div')
    expect(resolveFileFromCalloutEl(app, el)).toBeNull()
    expect(getEditorForCallout(app, el)).toBeNull()
  })
})
