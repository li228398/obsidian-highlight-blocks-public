/**
 * 数据模拟 / 稀疏数据压力测试
 *
 * 背景：用户真实库里高亮块很少（~126），大量视图因数据不足无法人工验证，
 * 尤其统计、星图、成长轨迹、记忆森林、健康中心这类"靠聚合数据出图"的视图。
 *
 * 做法：生成合成数据集（空 / 1 / 稀疏 / 典型 / 密集 / 退化）喂给各视图，抓取两类问题：
 *   1) 渲染崩溃（ErrorBoundary 捕获，等价于部署后白屏）
 *   2) 产物里出现 NaN / Infinity / undefined / [object Object]
 *      —— 这是"数据不足就露馅"的典型症状（除零、空数组取 [0]、百分比分母为 0 等）
 */
import React from 'react'
import { render, act } from '@testing-library/react'
import { describe, it, expect } from '@jest/globals'
import type { HighlightBlock } from '../../src/types'
import { makeApp, makePlugin } from './fixtures'

import { HighlightsView } from '../../src/views/HighlightBlocksView/HighlightsView'
import { MemoriaStats } from '../../src/views/StatsView/MemoriaStats'
import { GrowthChart } from '../../src/views/StatsView/GrowthChart'
import { HealthReportView } from '../../src/views/HealthCenterView/HealthReportView'
import { MemoryEcoView } from '../../src/components/MemoryEcoView'
import { StarMapCanvas } from '../../src/views/StarMapView/StarMapCanvas'
import { GrowthTrajectoryRoot } from '../../src/views/GrowthTrajectoryView/GrowthTrajectoryRoot'
import { FileBrowseView } from '../../src/views/BrowseView/FileBrowseView'
import { LighthouseModal } from '../../src/components/LighthouseModal'
import { FieldManorView } from '../../src/views/FieldManorView/FieldManorView'
import { ThemeSidebarView } from '../../src/views/SidebarView/ThemeSidebarView'
import { MemoriaView } from '../../src/views/MemoriaView/MemoriaView'
import { FlomoView } from '../../src/views/FlomoView/FlomoView'
import { ReferenceManagerView } from '../../src/views/ReferenceManagerView/ReferenceManagerView'
import { WritingDeskView } from '../../src/views/WritingDeskView/WritingDeskView'

const DAY = 24 * 60 * 60 * 1000
const THEMES = ['央地', '联邦', '欧盟', '共和', '帝国']
const TAG_POOL = ['阅读', '思考', '写作', '复盘', '成长', '灵感', '方法论', '精选', 'a/b', 'a/b/c', '测试', '冷门']
const FILES = ['笔记/文档A.md', '笔记/文档B.md', '日记/2026-01.md', '资料/参考C.md', '收件箱/速记.md']

interface SimOpts {
  /** 所有块同一时间戳 —— 制造"时间跨度=0"，用于触发成长/速率类除零 */
  sameTime?: boolean
  noTags?: boolean
  noThemes?: boolean
}

/** 生成合成高亮块：覆盖多种主题/标签/时间跨度/评分/长度，含空内容等边界 */
function makeSimBlocks(count: number, opts: SimOpts = {}): HighlightBlock[] {
  const now = Date.now()
  const out: HighlightBlock[] = []
  for (let i = 0; i < count; i++) {
    const ageDays = opts.sameTime ? 0 : (i % 400)
    const created = now - ageDays * DAY - i * 60000
    const tags = opts.noTags
      ? []
      : Array.from(new Set([TAG_POOL[i % TAG_POOL.length], ...(i % 3 === 0 ? [TAG_POOL[(i * 7) % TAG_POOL.length]] : [])]))
    const theme = opts.noThemes ? undefined : i % 5 === 0 ? undefined : THEMES[i % THEMES.length]
    const filePath = FILES[i % FILES.length]
    // 内容长度分布：含空内容、超短、超长、emoji/特殊字符
    let content: string
    if (i % 17 === 0) content = ''
    else if (i % 11 === 0) content = '短。'
    else if (i % 13 === 0) content = '长内容'.repeat(120) + ' 🚀 <script>&amp; 特殊字符 "引号"'
    else content = `第 ${i} 条合成高亮块内容，用于填充统计数据分布与文本处理路径。`

    out.push({
      id: `sim-${i}`,
      content,
      filePath,
      fileName: filePath.split('/').pop() || filePath,
      createdAt: created,
      updatedAt: created,
      lastAccessedAt: i % 4 === 0 ? created : null,
      fileModifiedAt: created,
      lastModifiedAt: created,
      copiedCount: i % 11,
      lastCopiedAt: i % 5 === 0 ? created : null,
      referenceCount: i % 4,
      isFavorite: i % 9 === 0,
      tags,
      lineNumber: (i % 200) + 1,
      updateCount: i % 6,
      title: i % 3 === 0 ? `标题${i}` : undefined,
      theme,
      userRating: i % 4 === 0 ? undefined : (i % 3) + 1,
    } as unknown as HighlightBlock)
  }
  return out
}

/** 增强版插件 mock：补上视图在渲染期会访问的方法/字段，避免"mock 缺失"造成的假阳性 */
function makeSimPlugin(app: any, blocks: HighlightBlock[]): any {
  const p = makePlugin(app)
  p.blocks = blocks
  p.scanRecords = {}
  p.getAllTags = () => Array.from(new Set(blocks.flatMap((b) => b.tags || [])))
  p.getAllThemes = () => p.settings.themes || []
  p.openFileAtLine = () => {}
  p.showEditModal = async () => {}
  p.updateViews = () => {}
  p.saveSettings = async () => {}
  p.activateBrowseView = () => {}
  p.activateFlomoView = () => {}
  p.activateReferenceManagerView = () => {}
  p.settings.starMaxCount = 5
  p.settings.showRelativeTime = true
  return p
}

class CaptureErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch() {}
  render() {
    if (this.state.error) {
      return <div className="test-captured-error">{this.state.error.stack || this.state.error.message}</div>
    }
    return this.props.children as React.ReactElement
  }
}

/** UI 文本里不该出现的"没数据就露馅"痕迹 */
const BAD_PATTERNS = ['NaN', 'Infinity', '[object Object]', 'undefined']

function scanBadText(container: HTMLElement): string[] {
  const t = container.textContent || ''
  return BAD_PATTERNS.filter((p) => t.includes(p))
}

const noop = () => {}

/** 渲染一个视图并做两项体检：不崩溃 + 无坏值文本 */
async function checkView(node: React.ReactElement): Promise<{ crashed: string | null; bad: string[] }> {
  const { container } = render(<CaptureErrorBoundary>{node}</CaptureErrorBoundary>)
  // 让 useEffect / 异步数据加载有机会跑完。
  // 注意：MemoryEcoView 用 setTimeout(loadAnalytics, 100) 延迟加载，等待必须 > 100ms，
  // 否则量到的是骨架屏而非真实内容（曾据此误判为"卡在加载中"）。
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250))
  })
  const errEl = container.querySelector('.test-captured-error')
  const crashed = errEl ? (errEl.textContent || 'unknown error') : null
  const bad = crashed ? [] : scanBadText(container)
  return { crashed, bad }
}

interface ViewCase {
  name: string
  build: (blocks: HighlightBlock[], app: any, plugin: any) => React.ReactElement
}

const VIEWS: ViewCase[] = [
  {
    name: '主视图 HighlightsView',
    build: (_b, _a, p) => <HighlightsView plugin={p} isMobile={false} />,
  },
  {
    name: '统计 MemoriaStats',
    build: (b, _a, p) => <MemoriaStats blocks={b} isMobile={false} themes={p.settings.themes || []} onNavigate={noop} />,
  },
  {
    name: '增长图 GrowthChart',
    build: (b) => <GrowthChart blocks={b} scope="all" isMobile={false} />,
  },
  {
    name: '小镇居民 HealthReportView',
    build: (b, a, p) => <HealthReportView app={a} plugin={p} blocks={b} isMobile={false} />,
  },
  {
    name: '记忆森林 MemoryEcoView',
    build: (_b, a, p) => <MemoryEcoView app={a} plugin={p} blocks={p.blocks} onNavigate={noop} onEdit={noop} />,
  },
  {
    name: '星图 StarMapCanvas',
    build: (b, a, p) => <StarMapCanvas app={a} plugin={p} blocks={b} isMobile={false} onClose={noop} />,
  },
  {
    name: '时光档案 GrowthTrajectoryRoot',
    build: (_b, _a, p) => <GrowthTrajectoryRoot plugin={p} />,
  },
  {
    name: '浏览 FileBrowseView',
    build: (b, a, p) => (
      <FileBrowseView
        app={a}
        plugin={p}
        blocks={b}
        tagColors={{}}
        themes={p.settings.themes || []}
        isMobile={false}
        scanRecords={{}}
        onCopy={noop}
        onNavigate={noop}
        onToggleFavorite={noop}
        onEdit={noop}
        onRate={noop}
        showRelativeTime
      />
    ),
  },
  {
    name: '灯塔检索 LighthouseModal(embedded)',
    build: (b, a, p) => <LighthouseModal app={a} plugin={p} blocks={b} onClose={noop} embedded />,
  },
  {
    name: '知识田野 FieldManorView',
    build: (b, a, p) => <FieldManorView plugin={p} app={a} blocks={b} onNavigate={noop} />,
  },
  {
    name: '侧边栏 ThemeSidebarView',
    build: (b, a) => <ThemeSidebarView app={a} blocks={b} currentFilePath={null} onNavigate={noop} tagColors={{}} />,
  },
  {
    name: 'MemoriaView',
    build: (_b, a, p) => <MemoriaView app={a} plugin={p} />,
  },
  {
    name: 'FlomoView',
    build: (b, a, p) => <FlomoView app={a} blocks={b} tagColors={{}} themes={p.settings.themes || []} onCopy={noop} onNavigate={noop} />,
  },
  {
    name: '引用管理 ReferenceManagerView',
    build: (b, a, p) => (
      <ReferenceManagerView app={a} blocks={b} tagColors={{}} themes={p.settings.themes || []} onCopy={noop} onNavigate={noop} />
    ),
  },
  {
    name: '写作台 WritingDeskView',
    build: (_b, a, p) => <WritingDeskView app={a} plugin={p} onNavigate={noop} />,
  },
]

const SCENARIOS: Array<{ name: string; blocks: HighlightBlock[] }> = [
  { name: '空数据(0)', blocks: [] },
  { name: '单条(1)', blocks: makeSimBlocks(1) },
  { name: '稀疏(5)', blocks: makeSimBlocks(5) },
  { name: '典型(150)', blocks: makeSimBlocks(150) },
  { name: '密集(500)', blocks: makeSimBlocks(500) },
  {
    name: '退化(同时间/无标签/无主题)',
    blocks: makeSimBlocks(40, { sameTime: true, noTags: true, noThemes: true }),
  },
]

describe('数据模拟：各视图在空/稀疏/密集/退化数据下的健壮性', () => {
  for (const view of VIEWS) {
    describe(view.name, () => {
      for (const sc of SCENARIOS) {
        it(`${sc.name}：不崩溃且无 NaN/undefined`, async () => {
          const app = makeApp()
          const plugin = makeSimPlugin(app, sc.blocks)
          const { crashed, bad } = await checkView(view.build(sc.blocks, app, plugin))

          if (crashed) {
            throw new Error(`渲染崩溃：\n${crashed.slice(0, 800)}`)
          }
          if (bad.length > 0) {
            throw new Error(`界面文本出现坏值 ${bad.join(', ')}（多为除零/空数组取首元素导致）`)
          }
          // 至少渲染出了内容（空数据也要有空状态，而不是一片空白）
          expect(document.body.textContent?.length).toBeGreaterThan(0)
        })
      }
    })
  }
})
