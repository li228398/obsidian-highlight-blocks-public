// 轻量级运行时 schema guard（手写，无第三方依赖）
//
// 目的：在「加载后」对核心类型做校验与补全，避免历史数据/外部来源（迁移、
// 分片、第三方写入）缺失字段时在后续逻辑（尤其 tags 等数组字段）触发白屏。
// 设计原则（用户 2026-08-06 拍板）：
//   - 仅“加载后校验 + 补全核心类型”，不改变布局、不改变保存逻辑、零新依赖。
//   - 仅覆盖核心类型（HighlightBlock / PluginSettings），其余类型后续迭代。
//   - 缺失字段以安全默认值补全（tag 数组、计数 0、时间戳 Date.now()）；
//     不抛异常、不删数据，保证启动健壮性。

import { CardStatus, FlowEvent, HighlightBlock, PluginSettings, ThemeConfig, FileScanRecord, PastureData, ReviewEvent } from '../types';
import { normalizeTagRoots } from './tagNamespace';

/** 把任意值规整成 string[]（非数组/含非字符串一律回退空数组） */
function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string');
}

/** 把任意值规整成 number，非法回退 fallback */
function asNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && !Number.isNaN(v) ? v : fallback;
}

/** 把任意值规整成 boolean，非法回退 fallback */
function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** 状态归一（C2）：只认四个合法值，其它（脏字符串/数字/null）一律视为未设置 */
export function safeCardStatus(v: unknown): CardStatus | undefined {
  if (v === 'inbox' || v === 'digested' || v === 'evergreen' || v === 'archived') return v
  return undefined
}

/**
 * 补全单个 HighlightBlock 的缺失核心字段。
 * 入参为静态缓存块 + 动态元数据的合并结果（已含大部分字段），
 * 此处兜底历史数据缺口。
 */
export function normalizeHighlightBlock(raw: Partial<HighlightBlock>): HighlightBlock {
  const now = Date.now();
  const meta = (raw as any);
  return {
    id: typeof raw.id === 'string' ? raw.id : meta.id ?? '',
    content: typeof raw.content === 'string' ? raw.content : meta.content ?? '',
    title: typeof raw.title === 'string' ? raw.title : (meta.title ?? undefined),
    note: typeof raw.note === 'string' ? raw.note : (meta.note ?? ''),
    filePath: typeof raw.filePath === 'string' ? raw.filePath : meta.filePath ?? '',
    fileName: typeof raw.fileName === 'string' ? raw.fileName : meta.fileName ?? '',
    lineNumber: typeof raw.lineNumber === 'number' ? raw.lineNumber : (meta.lineNumber ?? undefined),
    tags: asStringArray(raw.tags),
    theme: typeof raw.theme === 'string' ? raw.theme : (meta.theme ?? undefined),
    createdAt: asNumber(raw.createdAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
    lastAccessedAt: typeof raw.lastAccessedAt === 'number' ? raw.lastAccessedAt : (raw.lastAccessedAt === null ? null : (meta.lastAccessedAt ?? null)),
    fileModifiedAt: asNumber(raw.fileModifiedAt, now),
    lastModifiedAt: asNumber(raw.lastModifiedAt, now),
    copiedCount: asNumber(raw.copiedCount, 0),
    lastCopiedAt: typeof raw.lastCopiedAt === 'number' ? raw.lastCopiedAt : (raw.lastCopiedAt === null ? null : (meta.lastCopiedAt ?? null)),
    referenceCount: asNumber(raw.referenceCount, 0),
    references: Array.isArray(raw.references) ? raw.references : (meta.references ?? undefined),
    isFavorite: asBool(raw.isFavorite, false),
    isStar: typeof raw.isStar === 'boolean' ? raw.isStar : (meta.isStar ?? undefined),
    updateCount: typeof raw.updateCount === 'number' ? raw.updateCount : (meta.updateCount ?? undefined),
    userRating: (typeof raw.userRating === 'number' ? raw.userRating : (meta.userRating ?? undefined)),
    planToCite: asBool(raw.planToCite, false),
    // 这里才是「启动时恢复动态字段」的最后一道关：漏了它，前面 merge 得再全也会被丢掉
    pendingRecycle: asBool(raw.pendingRecycle, false),
    // ===== 问题台（T7）：字段只存 dynamic-data，正文不写；只认合法字面量，脏值当没有 =====
    isQuestion: asBool(raw.isQuestion, false) || asBool(meta.isQuestion, false),
    solveState: (() => {
      const v = raw.solveState ?? meta.solveState
      return v === 'open' || v === 'answered' || v === 'dead' ? v : undefined
    })(),
    parentBlock: (() => {
      const v = raw.parentBlock ?? meta.parentBlock
      return typeof v === 'string' && v ? v : undefined
    })(),
    branchState: (() => {
      const v = raw.branchState ?? meta.branchState
      return v === 'main' || v === 'branch' ? v : undefined
    })(),
    best: asBool(raw.best, false) || asBool(meta.best, false),
    signpost: (() => {
      const v = raw.signpost ?? meta.signpost
      return typeof v === 'string' && v ? v : undefined
    })(),
    signpostViews: asNumber(raw.signpostViews ?? meta.signpostViews, 0),
    signpostTo: (() => {
      const v = raw.signpostTo ?? meta.signpostTo
      return typeof v === 'string' && v ? v : undefined
    })(),
    diary: Array.isArray(raw.diary) ? raw.diary : (meta.diary ?? undefined),
    lifeEvents: Array.isArray(raw.lifeEvents) ? raw.lifeEvents : (meta.lifeEvents ?? undefined),
    cardStatus: safeCardStatus(raw.cardStatus ?? meta.cardStatus)
  };
}

/**
 * 补全 PluginSettings 的缺失核心字段。
 * 入参与 loadSettings 合并后的结果一致（已含 defaultSettings 兜底），
 * 此处额外保证数组/对象字段不会是 undefined/非预期类型，避免消费方崩溃。
 */
export function normalizePluginSettings(raw: Partial<PluginSettings>): PluginSettings {
  const meta = (raw as any);
  return {
    tagColors: (raw.tagColors && typeof raw.tagColors === 'object') ? raw.tagColors : (meta.tagColors ?? {}),
    tagNamespaceRoots: normalizeTagRoots(meta.tagNamespaceRoots),
    themes: Array.isArray(raw.themes) ? raw.themes.map((t) => normalizeThemeConfig(t)) : [],
    defaultTheme: typeof raw.defaultTheme === 'string' ? raw.defaultTheme : (meta.defaultTheme ?? 'default'),
    showSidebar: asBool(raw.showSidebar, true),
    viewMode: (typeof raw.viewMode === 'string' ? raw.viewMode : (meta.viewMode ?? 'flomo')) as PluginSettings['viewMode'],
    frontlineAutoOpen: asBool(raw.frontlineAutoOpen, false),
    archiveRetentionDays: asNumber(raw.archiveRetentionDays, 180),
    enableIncrementalScan: asBool(raw.enableIncrementalScan, true),
    scanInterval: asNumber(raw.scanInterval, 30000),
    scanRecordsLimit: asNumber(raw.scanRecordsLimit, 2000),
    showRelativeTime: asBool(raw.showRelativeTime, true),
    defaultSort: (typeof raw.defaultSort === 'string' ? raw.defaultSort : (meta.defaultSort ?? 'createdAt')) as PluginSettings['defaultSort'],
    heatmap: (raw.heatmap && typeof raw.heatmap === 'object') ? raw.heatmap : (meta.heatmap ?? { level1: 1, level2: 2, level3: 4, level4: 7 }),
    metricThresholds: (raw.metricThresholds && typeof raw.metricThresholds === 'object') ? raw.metricThresholds : (meta.metricThresholds ?? {}),
    enableDailyReview: asBool(raw.enableDailyReview, true),
    dailyReviewCount: asNumber(raw.dailyReviewCount, 3),
    lastDailyReviewDate: typeof raw.lastDailyReviewDate === 'string' ? raw.lastDailyReviewDate : (meta.lastDailyReviewDate ?? ''),
    useVaultAllTags: asBool(raw.useVaultAllTags, false),
    fsrsRequestRetention: asNumber(raw.fsrsRequestRetention, 0.9),
    fsrsWeights: Array.isArray(raw.fsrsWeights) ? raw.fsrsWeights : (meta.fsrsWeights ?? []),
    // 冻土节奏：手改脏数据（缺字段/字符串/越界）一律回落到默认，否则会把整片森林算成"全部冻结"
    glacierSink: normalizeGlacierSink(raw.glacierSink),
    // 森林瘦身：只收 boolean 值，脏值丢弃（宁可当作"没记过"，也不要 undefined 混进 UI 判断）
    forestCollapsed: normalizeForestCollapsed(raw.forestCollapsed),
    // 先回忆后揭晓：只认 true，脏值/缺省一律当"没开"（默认关，别把用户习惯悄悄改掉）
    reviewRecallFirst: raw.reviewRecallFirst === true,
    // 回收站清理门槛：只认白名单天数，其余（含 undefined / "90天" / 负数）一律归 0 = 关闭。
    // 白名单而不是"取正数"：门槛写错就变成自动删线索，宁可回到关闭。
    recycleCleanupDays: [0, 30, 60, 90, 180, 365].includes(Number(raw.recycleCleanupDays))
      ? Number(raw.recycleCleanupDays)
      : 0,
    fieldManorLongCardMode: (typeof raw.fieldManorLongCardMode === 'string' ? raw.fieldManorLongCardMode : (meta.fieldManorLongCardMode ?? 'expand')) as PluginSettings['fieldManorLongCardMode'],
    fieldManorFieldLayout: (typeof raw.fieldManorFieldLayout === 'string' ? raw.fieldManorFieldLayout : (meta.fieldManorFieldLayout ?? 'full')) as PluginSettings['fieldManorFieldLayout'],
    fieldManorPastureLayout: (typeof raw.fieldManorPastureLayout === 'string' ? raw.fieldManorPastureLayout : (meta.fieldManorPastureLayout ?? 'full')) as PluginSettings['fieldManorPastureLayout'],
    // 卡片密度：只认三档白名单，脏值（拼错的档位 / 手改坏）一律回落「标准」——宁可回到默认，也不要 undefined 混进 data 属性
    fieldManorCardDensity: (['compact', 'cozy', 'comfortable'] as const).includes(raw.fieldManorCardDensity as any)
      ? (raw.fieldManorCardDensity as PluginSettings['fieldManorCardDensity'])
      : 'cozy',
    fieldManorDefaultRipenDays: typeof raw.fieldManorDefaultRipenDays === 'number' ? raw.fieldManorDefaultRipenDays : (meta.fieldManorDefaultRipenDays ?? undefined),
    pastureRuleRating: typeof raw.pastureRuleRating === 'boolean' ? raw.pastureRuleRating : (meta.pastureRuleRating ?? undefined),
    pastureRuleFavorite: typeof raw.pastureRuleFavorite === 'boolean' ? raw.pastureRuleFavorite : (meta.pastureRuleFavorite ?? undefined),
    pastureRuleRef: typeof raw.pastureRuleRef === 'boolean' ? raw.pastureRuleRef : (meta.pastureRuleRef ?? undefined),
    pastureRuleFruit: typeof raw.pastureRuleFruit === 'boolean' ? raw.pastureRuleFruit : (meta.pastureRuleFruit ?? undefined),
    pastureRuleHealth: typeof raw.pastureRuleHealth === 'boolean' ? raw.pastureRuleHealth : (meta.pastureRuleHealth ?? undefined),
    pastureRuleStar: asBool(raw.pastureRuleStar, !!meta.pastureRuleStar),
    pastureRatingThreshold: typeof raw.pastureRatingThreshold === 'number' ? raw.pastureRatingThreshold : (meta.pastureRatingThreshold ?? undefined),
    pastureRefThreshold: typeof raw.pastureRefThreshold === 'number' ? raw.pastureRefThreshold : (meta.pastureRefThreshold ?? undefined),
    pastureHealthThreshold: typeof raw.pastureHealthThreshold === 'number' ? raw.pastureHealthThreshold : (meta.pastureHealthThreshold ?? undefined),
    starMaxCount: asNumber(raw.starMaxCount, 100),
    workshopFolder: typeof raw.workshopFolder === 'string' ? raw.workshopFolder : (meta.workshopFolder ?? undefined),
    memoriaFolder: typeof raw.memoriaFolder === 'string' ? raw.memoriaFolder : (meta.memoriaFolder ?? '闪念'),
    memoriaSoftDelete: asBool(raw.memoriaSoftDelete, true),
    enableViewMemo: asBool(raw.enableViewMemo, !!meta.enableViewMemo),
    plannedRefsLock: asBool(raw.plannedRefsLock, !!meta.plannedRefsLock),
    directionTags: asStringArray(raw.directionTags),
    streamCount: asNumber(raw.streamCount, 10),
    streamHistoryLimit: asNumber(raw.streamHistoryLimit, 20),
    // 卡片风格：脏数据一律回退「原生默认」（null），绝不因此中断渲染
    cardStyle: normalizeCardStyle(raw.cardStyle)
  };
}

/**
 * 补全「森林瘦身」的折叠偏好：只保留 boolean 值，非对象/脏值一律丢弃（缺什么就用代码里的默认）。
 * 不在这里写"哪些区块默认收起"—— 那是 UI 默认值，写在 index.tsx 的 DEFAULT_FOREST_COLLAPSED 一处。
 */
function normalizeForestCollapsed(raw: unknown): Record<string, boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'boolean') out[k] = v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * 补全冻土四层阈值：**只做形状校验**（四个都是有限数就收下），
 * 越界与"必须依次递增"交给 `resolveGlacierSinkDays` —— 规则只写在 constants.ts 一处，不在这里抄一份。
 */
function normalizeGlacierSink(raw: unknown): { shallow: number; mid: number; deep: number; bottom: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const v = raw as Record<string, unknown>
  const num = (x: unknown): number | undefined =>
    typeof x === 'number' && Number.isFinite(x) ? x : undefined
  const shallow = num(v.shallow)
  const mid = num(v.mid)
  const deep = num(v.deep)
  const bottom = num(v.bottom)
  if (shallow === undefined || mid === undefined || deep === undefined || bottom === undefined) return undefined
  return { shallow, mid, deep, bottom }
}

/** 补全卡片风格设置：字段类型异常或缺失时回退 null（= 原生默认外观） */
function normalizeCardStyle(raw: unknown): PluginSettings['cardStyle'] {
  const v = (raw && typeof raw === 'object') ? (raw as any) : {}
  const pick = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x > 0) ? x : null
  return { viewSkinId: pick(v.viewSkinId), docSkinId: pick(v.docSkinId) }
}

/**
 * 补全单个 ThemeConfig 的缺失核心字段。
 * 主题缺 name/color 会在渲染/分组时崩溃，这里兜底空串。
 */
export function normalizeThemeConfig(raw: Partial<ThemeConfig> | null | undefined): ThemeConfig {
  const meta = (raw && typeof raw === 'object') ? (raw as any) : {};
  return {
    name: typeof meta.name === 'string' ? meta.name : '',
    color: typeof meta.color === 'string' ? meta.color : '#8b5cf6',
    icon: typeof meta.icon === 'string' ? meta.icon : undefined,
    description: typeof meta.description === 'string' ? meta.description : undefined,
    templateId: typeof meta.templateId === 'number' ? meta.templateId : undefined,
    // 主题级双 skin（视图内 / 文档内）。旧数据仅有单值 templateId（视图文档共用），
    // 迁移到文档侧 docSkinId（保持原主题模板观感），视图侧留空由用户按需指定（多为默认）。
    viewSkinId: typeof meta.viewSkinId === 'number' ? meta.viewSkinId
      : (meta.viewSkinId === null ? null : undefined),
    docSkinId: typeof meta.docSkinId === 'number' ? meta.docSkinId
      : (meta.docSkinId === null ? null : (typeof meta.templateId === 'number' ? meta.templateId : undefined)),
    gradient: (meta.gradient && typeof meta.gradient === 'object') ? meta.gradient : undefined,
    templateOverrides: (meta.templateOverrides && typeof meta.templateOverrides === 'object') ? meta.templateOverrides : undefined,
    bgGradient: typeof meta.bgGradient === 'string' ? meta.bgGradient : undefined,
    blurAmount: typeof meta.blurAmount === 'string' ? meta.blurAmount : undefined,
    boxShadow: typeof meta.boxShadow === 'string' ? meta.boxShadow : undefined,
    boxShadowHover: typeof meta.boxShadowHover === 'string' ? meta.boxShadowHover : undefined,
    borderRadius: typeof meta.borderRadius === 'string' ? meta.borderRadius : undefined,
    titleBg: typeof meta.titleBg === 'string' ? meta.titleBg : undefined,
    titleColor: typeof meta.titleColor === 'string' ? meta.titleColor : undefined,
    titleBorder: typeof meta.titleBorder === 'string' ? meta.titleBorder : undefined,
    contentColor: typeof meta.contentColor === 'string' ? meta.contentColor : undefined,
    beforeContent: typeof meta.beforeContent === 'string' ? meta.beforeContent : undefined,
    beforeStyle: typeof meta.beforeStyle === 'string' ? meta.beforeStyle : undefined,
    afterContent: typeof meta.afterContent === 'string' ? meta.afterContent : undefined,
    afterStyle: typeof meta.afterStyle === 'string' ? meta.afterStyle : undefined
  };
}

/**
 * 补全 PastureData 的缺失核心字段，并对关键子数组做条目级防御。
 * loadPasture 已做过逐字段 ?? 兜底，此处额外保证：
 *   - 所有数组字段存在且为数组（避免旧数据/异常导致 .map/.filter 崩）；
 *   - workshopQueue/workshopMarks/ripeMarks/discarded/fishTank/releasedFish 内部条目
 *     规整为 {id, at}（兼容历史上直接存 id 字符串的写法）；
 *   - plannedRefs 条目补全 blockId 与 directions[]。
 * 不抛异常、不改合法数据。
 */
/** 事件表上限：这是流水账不是档案；无限长会拖慢每次 savePasture 的 JSON.stringify */
export const FLOW_EVENT_CAP = 2000

const FLOW_KINDS: FlowEvent['k'][] = ['gate1', 'gate2', 'release', 'park', 'recover', 'used']

/** 把任意值规整成事件表（丢未知 kind / 空 id，按 at 升序，超出上限只留最近的） */
export function normalizeFlowEvents(v: unknown): FlowEvent[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out: FlowEvent[] = []
  for (const e of v as any[]) {
    const k = String(e?.k ?? '')
    if (!FLOW_KINDS.includes(k as any)) continue
    const id = typeof e?.id === 'string' ? e.id.trim() : ''
    if (!id) continue
    out.push({ k: k as FlowEvent['k'], id, at: typeof e?.at === 'number' && isFinite(e.at) ? e.at : 0 })
  }
  out.sort((a, b) => a.at - b.at)
  return out.length > FLOW_EVENT_CAP ? out.slice(out.length - FLOW_EVENT_CAP) : out
}

/**
 * 老数据没有事件表时，用两个"自带时间戳"的字段补一段历史：
 *   `ripeMarks`（留下时刻）→ gate1；`discarded`（放走时刻）→ release。
 * 其它流转（过复筛 / 暂放 / 找回）**没有时间戳，宁可不补也不编时间**。
 * 幂等：只要 `events` 已存在（哪怕空数组）就不再补，避免每次加载反复追加。
 */
export function seedFlowEvents(raw: Partial<PastureData>): FlowEvent[] {
  const out: FlowEvent[] = []
  const push = (k: FlowEvent['k'], id: unknown, at: unknown) => {
    if (typeof id !== 'string' || !id) return
    if (typeof at !== 'number' || !isFinite(at) || at <= 0) return
    out.push({ k, id, at })
  }
  for (const r of (raw.ripeMarks ?? []) as any[]) push('gate1', r?.id, r?.at)
  for (const r of (raw.discarded ?? []) as any[]) push('release', r?.id, r?.at)
  out.sort((a, b) => a.at - b.at)
  return out.length > FLOW_EVENT_CAP ? out.slice(out.length - FLOW_EVENT_CAP) : out
}

export function normalizePastureData(raw: Partial<PastureData>): PastureData {
  const meta = (raw as any);
  const asIdAt = (x: any): { id: string; at: number } =>
    (typeof x === 'string') ? { id: x, at: 0 } : { id: typeof x?.id === 'string' ? x.id : '', at: typeof x?.at === 'number' ? x.at : 0 };
  const asStrArr = (v: unknown): string[] => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  const asIdAtArr = (v: unknown): { id: string; at: number }[] =>
    Array.isArray(v) ? v.map(asIdAt) : [];
  const plannedRefs = Array.isArray(meta.plannedRefs)
    ? meta.plannedRefs.map((r: any) => ({
        blockId: typeof r?.blockId === 'string' ? r.blockId : (typeof r?.id === 'string' ? r.id : ''),
        directions: Array.isArray(r?.directions) ? r.directions.filter((d: unknown) => typeof d === 'string')
          : (typeof r?.direction === 'string' ? [r.direction] : []),
        docPath: typeof r?.docPath === 'string' ? r.docPath : undefined
      }))
    : [];
  return {
    moodLog: Array.isArray(meta.moodLog) ? meta.moodLog : [],
    achievements: asStrArr(meta.achievements),
    taskDoneIds: asStrArr(meta.taskDoneIds),
    workshopHistory: Array.isArray(meta.workshopHistory) ? meta.workshopHistory : [],
    archivedIds: asStrArr(meta.archivedIds),
    discarded: asIdAtArr(meta.discarded),
    plannedRefs,
    ripeMarks: asIdAtArr(meta.ripeMarks),
    pastureIds: asStrArr(meta.pastureIds),
    pastureExcluded: Array.isArray(meta.pastureExcluded) ? meta.pastureExcluded : undefined,
    pastureCurated: asStrArr(meta.pastureCurated),
    fieldPicked: asStrArr(meta.fieldPicked),
    autoRipenDays: asNumber(meta.autoRipenDays, 0),
    writingStats: (meta.writingStats && typeof meta.writingStats === 'object') ? meta.writingStats : undefined,
    docWritingStats: (meta.docWritingStats && typeof meta.docWritingStats === 'object') ? meta.docWritingStats : undefined,
    workshopQueue: asIdAtArr(meta.workshopQueue),
    workshopMarks: asIdAtArr(meta.workshopMarks),
    autoWorkshopDays: asNumber(meta.autoWorkshopDays, 0),
    rebornIds: asStrArr(meta.rebornIds),
    compostLexicon: Array.isArray(meta.compostLexicon) ? meta.compostLexicon : undefined,
    skippedIds: Array.isArray(meta.skippedIds) ? meta.skippedIds : undefined,
    fishTank: asIdAtArr(meta.fishTank),
    releasedFish: asIdAtArr(meta.releasedFish),
    ignoredDiscoveries: asStrArr(meta.ignoredDiscoveries),
    presetDirs: asStrArr(meta.presetDirs),
    folderGroups: Array.isArray(meta.folderGroups) ? meta.folderGroups : undefined,
    synonymMap: (meta.synonymMap && typeof meta.synonymMap === 'object') ? meta.synonymMap : undefined,
    oracleDate: typeof meta.oracleDate === 'string' ? meta.oracleDate : undefined,
    oracleCardId: typeof meta.oracleCardId === 'string' ? meta.oracleCardId : undefined,
    tillStreak: asNumber(meta.tillStreak, 0),
    tillLastDate: typeof meta.tillLastDate === 'string' ? meta.tillLastDate : undefined,
    tillCardId: typeof meta.tillCardId === 'string' ? meta.tillCardId : undefined,
    tillDoneDate: typeof meta.tillDoneDate === 'string' ? meta.tillDoneDate : undefined,
    // T5.1 事件表：已有就用已有的（含空数组，不再回补）；没有才从旧字段补一段历史
    events: normalizeFlowEvents(meta.events) ?? seedFlowEvents(meta),
    // T6.1 水情：只认三个字面量，别的值当没有（宁可重算，也不显示一个不存在的态）
    waterState: meta.waterState === 'flood' || meta.waterState === 'normal' || meta.waterState === 'dry'
      ? meta.waterState
      : undefined,
    waterChangedAt: typeof meta.waterChangedAt === 'number' && isFinite(meta.waterChangedAt) && meta.waterChangedAt > 0
      ? meta.waterChangedAt
      : undefined,
  };
}

/**
 * 补全单个 FileScanRecord 的缺失核心字段。
 * loadScanRecords 直接返回原始记录表，cleanExpiredRecords 会按 record.scanTime
 * 排序/比较，缺字段会产出 NaN → 静默丢记录或排序异常。此处兜底时间戳。
 */
export function normalizeScanRecords(raw: Record<string, Partial<FileScanRecord>>): Record<string, FileScanRecord> {
  const out: Record<string, FileScanRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [path, rec] of Object.entries(raw)) {
    const meta = (rec && typeof rec === 'object') ? (rec as any) : {};
    out[path] = {
      filePath: typeof meta.filePath === 'string' ? meta.filePath : path,
      lastModified: asNumber(meta.lastModified, 0),
      scanTime: asNumber(meta.scanTime, 0),
      ctime: typeof meta.ctime === 'number' ? meta.ctime : undefined
    };
  }
  return out;
}

/**
 * 补全单个 ReviewEvent 的缺失核心字段。
 * getReviewLog 直接返回 currentData.reviewLog，后续按 ts/rating 排序、按 kind
 * 分组、FSRS 计算都依赖这些字段；缺字段会产出 NaN 或 undefined 分支异常。
 */
export function normalizeReviewEvent(raw: Partial<ReviewEvent> | null | undefined): ReviewEvent {
  const meta = (raw && typeof raw === 'object') ? (raw as any) : {};
  const kind = (['new', 'review', 'learning', 'relearning'] as const).includes(meta.kind) ? meta.kind : 'review';
  return {
    blockId: typeof meta.blockId === 'string' ? meta.blockId : '',
    ts: asNumber(meta.ts, 0),
    rating: asNumber(meta.rating, 0),
    kind,
    lapse: asBool(meta.lapse, false),
    preState: typeof meta.preState === 'number' ? meta.preState : (meta.preState ?? undefined),
    preCategory: (['yellow', 'litter', 'ice', 'other'] as const).includes(meta.preCategory) ? meta.preCategory : (meta.preCategory ?? undefined),
    intervalAfterDays: typeof meta.intervalAfterDays === 'number' ? meta.intervalAfterDays : (meta.intervalAfterDays ?? undefined)
  };
}

/**
 * 脏数据归一的端点访问助手（铁律 2026-08-11 / 2026-08-19 体检加固）。
 * 任何遍历 block.tags 或读取 block.theme 的消费点都应经此，杜绝
 * tags 是对象/字符串、theme 是数字/缺失时抛 TypeError。
 */
export function safeTags(block: any): string[] {
  return Array.isArray(block?.tags) ? block.tags : [];
}
export function safeTheme(block: any): string {
  const t = block?.theme;
  if (t == null) return '';
  // 主题是用户手填的开放字符串，历史上留下过「夹地」「夹地 」「夹　地」这类同义不同形，
  // 聚合时会被算成多个主题，主题分组越用越碎。这里做只读归一：全角→半角、
  // 全角空格→半角、连续空白折叠为一个、去掉首尾空白。
  // 刻意不删除词内单个空格（machine learning 不能被粘成 machinelearning）。
  return String(t)
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
