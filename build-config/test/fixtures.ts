import type { HighlightBlock } from '../../src/types'

const DAY = 24 * 60 * 60 * 1000

/** 生成一组覆盖各种边界情形的样本高亮块（含超长/短文本、主题/标签、不同创建时间、评分） */
export function makeSampleBlocks(): HighlightBlock[] {
  const now = Date.now()
  const base = (relMs: number, over: Partial<HighlightBlock> = {}): HighlightBlock => ({
    id: over.id || `blk-${Math.random().toString(36).slice(2, 9)}`,
    content: '',
    filePath: '笔记/示例文档.md',
    fileName: '示例文档.md',
    createdAt: now - relMs,
    updatedAt: now - relMs,
    lastAccessedAt: null,
    fileModifiedAt: now - relMs,
    lastModifiedAt: now - relMs,
    copiedCount: 0,
    lastCopiedAt: null,
    referenceCount: 0,
    isFavorite: false,
    tags: [],
    lineNumber: 1,
    updateCount: 0,
    ...over
  })

  return [
    base(1 * DAY, {
      id: 'blk-today-1',
      title: '今日灵感',
      theme: '央地',
      tags: ['阅读', '思考'],
      content: '这是一段关于注意力管理的笔记，强调聚焦重要事务。',
      copiedCount: 3,
      userRating: 3,
      updateCount: 2
    }),
    base(2 * DAY, {
      id: 'blk-today-2',
      theme: '联邦',
      tags: ['写作'],
      content: '短笔记。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(10 * DAY, {
      id: 'blk-week-1',
      title: '周中总结',
      theme: '欧盟',
      tags: ['复盘', '成长'],
      content:
        '一段较长的笔记内容，用于测试虚拟化列表的渲染与截断逻辑。' +
        '当内容超过 180 字符时，侧边栏卡片应当显示省略号，而小镇居民视图会计算字数并给出健康评分。' +
        '这里是更多内容用来把字数堆高，验证字数偏多与肥胖居民的判定是否生效，确保不出现越界或 NaN。',
      copiedCount: 7,
      userRating: 2,
      updateCount: 5
    }),
    base(40 * DAY, {
      id: 'blk-month-1',
      theme: '共和',
      tags: ['灵感'],
      content: '一个月前的想法，已经被引用过两次。',
      copiedCount: 2,
      userRating: 1,
      updateCount: 1
    }),
    base(120 * DAY, {
      id: 'blk-old-1',
      tags: ['归档候选'],
      content: '这是一条超过 90 天的旧笔记，用于触发高龄居民（老龄化）判定逻辑。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(200 * DAY, {
      id: 'blk-old-2',
      theme: '帝国',
      tags: ['冷门'],
      content: '更老的一条笔记，没有标签也没有主题，用于测试无主题卡片的降级渲染。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(5 * DAY, {
      id: 'blk-rating-3',
      title: '优质居民',
      theme: '央地',
      tags: ['精选', '方法论'],
      content: '被用户评为 3 分（满分）的优质高亮块，应当进入荣誉墙与优质排行。',
      copiedCount: 12,
      userRating: 3,
      updateCount: 8
    }),
    base(3 * DAY, {
      id: 'blk-lonely',
      tags: ['单一'],
      content: '只有一个标签的居民，用于测试孤单（邻居互动）话术分支。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(7 * DAY, {
      id: 'blk-short',
      content: '很短。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(15 * DAY, {
      id: 'blk-no-theme',
      tags: ['无主题', '测试'],
      content: '没有主题但有多个标签，用于验证标签云与筛选。',
      copiedCount: 1,
      userRating: 2,
      updateCount: 1
    }),
    base(0.5 * DAY, {
      id: 'blk-just-now',
      title: '刚刚创建',
      theme: '联邦',
      tags: ['新'],
      content: '刚刚创建的高亮块，用于验证“今日新增”统计与位置排序。',
      copiedCount: 0,
      userRating: undefined,
      updateCount: 0
    }),
    base(60 * DAY, {
      id: 'blk-mid',
      theme: '欧盟',
      tags: ['中段', '测试'],
      content: '两个月大的中等笔记，填充种群多样性。',
      copiedCount: 4,
      userRating: 2,
      updateCount: 3
    })
  ]
}

/** 模拟 Obsidian App：提供组件渲染期实际访问的 vault/workspace/metadataCache 等最小实现 */
export function makeApp(): any {
  return {
    vault: {
      getMarkdownFiles: () => [],
      getFiles: () => [],
      getAllLoadedFiles: () => [],
      read: async () => '',
      cachedRead: async () => '',
      getAbstractFileByPath: () => null,
      getFileByPath: () => null,
      adapter: {
        read: async () => '',
        write: async () => {},
        exists: async () => false,
        mkdir: async () => {}
      },
      getName: () => 'test-vault',
      configDir: () => '.obsidian',
      on() {},
      off() {},
      onref() {},
      offref() {},
      trigger() {}
    },
    workspace: {
      openLinkText: () => {},
      getActiveFile: () => null,
      getLeaf: () => ({ open: () => {} }),
      getLeavesOfType: () => [],
      iterateAllLeaves: () => {},
      trigger() {},
      on() {},
      off() {}
    },
    metadataCache: {
      getFileCache: () => null,
      getFirstLinkpathDest: () => null,
      resolvedLinks: {},
      getBacklinksForFile: () => ({ data: {} }),
      on() {},
      off() {}
    },
    fileManager: {
      generateMarkdownLink: () => '',
      processFrontMatter: () => {}
    },
    commands: { execute: () => {}, listCommands: () => [] },
    settings: {}
  }
}

/** 模拟插件对象：提供 HealthReportView 在加载/渲染期访问的方法与字段 */
export function makePlugin(app: any): any {
  return {
    app,
    loadData: async () => ({}),
    saveData: async () => {},
    editBlock: () => {},
    openFileAtLine: () => {},
    addBlock: () => {},
    deleteBlock: () => {},
    updateBlock: () => {},
    settings: {
      tagColors: {},
      themes: [
        { name: '央地', color: '#3b82f6' },
        { name: '联邦', color: '#8b5cf6' },
        { name: '欧盟', color: '#10b981' },
        { name: '共和', color: '#f59e0b' },
        { name: '帝国', color: '#ef4444' }
      ],
      showSidebar: true,
      viewMode: 'flomo',
      enableIncrementalScan: true
    }
  }
}
