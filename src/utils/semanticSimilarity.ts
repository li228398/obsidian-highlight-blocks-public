// F4：本地语义相似度（无需外部 API / 密钥 / 网络）
// 用于统一「孪生居民（twins）」与「渔场镜像（mirror）」两处去重口径。
//
// 设计原则：
// - 纯本地、无依赖、构建零膨胀；
// - 用轻量中文同义词表把近义主题归一到同一语义桶，再做加权词袋余弦相似度，
//   从而识别「同义改写 / 不同表述但同一主题」的重复，精度高于纯字符 Jaccard；
// - 阈值（SEMANTIC_THRESHOLD）由各调用方自行设定，本模块只提供相似度分值。

// ── 轻量中文同义词 / 近义词归一网（覆盖高亮块常见主题域，可按需扩充） ──
// key = 规范语义桶；value = 命中即归一为该桶的词形（含单字/词/短语）
const SYNONYM_GROUPS: Record<string, string[]> = {
  learn: ['学习', '读书', '阅读', '看书', '啃书', '自学', '进修', '研习'],
  note: ['笔记', '记录', '摘录', '札记', '随记', '抄录', '备忘录'],
  anxiety: ['焦虑', '不安', '紧张', '慌张', '揪心', '担忧', '心烦'],
  stress: ['压力', '压迫', '负担', '重担', '负荷', '承压'],
  time: ['时间', '时刻', '时段', '光阴', '日子', '岁月'],
  efficient: ['效率', '高效', '提速', '省力', '产出', '效能'],
  focus: ['专注', '集中', '聚精会神', '专心', '投入', '心流'],
  memory: ['记忆', '背诵', '记牢', '牢记', '回想', '回忆', '复盘'],
  sleep: ['睡眠', '睡觉', '入眠', '安睡', '休息', '失眠', '熬夜'],
  health: ['健康', '养生', '身体', '锻炼', '运动', '健身', '作息'],
  emotion: ['情绪', '心情', '情感', '感受', '心境', '波动'],
  plan: ['计划', '规划', '安排', '打算', '筹备', '日程'],
  goal: ['目标', '目的', '志向', '方向', '愿景', '追求'],
  habit: ['习惯', '惯例', '日常', '坚持', '自律', '养成'],
  code: ['代码', '编程', '程序', '开发', '写码', '算法', '工程'],
  write: ['写作', '书写', '撰文', '输出', '表达', '成文'],
  think: ['思考', '思维', '想法', '念头', '思路', '想通', '想明白'],
  money: ['金钱', '财富', '理财', '存钱', '收入', '开销', '财务'],
  relation: ['关系', '人际', '社交', '朋友', '沟通', '相处'],
  work: ['工作', '职场', '事业', '上班', '任务', '项目'],
}

// 反向索引：词形 → 规范桶
const WORD_TO_BUCKET: Record<string, string> = (() => {
  const map: Record<string, string> = {}
  for (const [bucket, words] of Object.entries(SYNONYM_GROUPS)) {
    for (const w of words) map[w] = bucket
  }
  return map
})()

// 常见停用词（中文虚词 / 标点 / 高频无义字），不参与语义向量
const STOP_WORDS = new Set<string>([
  '的', '了', '和', '与', '及', '或', '在', '是', '我', '你', '他', '她', '它',
  '们', '也', '都', '就', '而', '把', '被', '让', '给', '对', '从', '向', '到',
  '这', '那', '个', '些', '之', '于', '以', '为', '其', '此', '该', '等', '并',
  '但', '却', '因', '所以', '因为', '如果', '虽然', '不过', '然后', '于是',
  '，', '。', '、', '；', '：', '？', '！', '“', '”', '（', '）', '《', '》', '·',
  ' ', '\n', '\t', '一', '不', '有', '会', '能', '要', '可以', '应该', '需要',
  '很', '太', '更', '最', '比', '还', '又', '再', '才', '已', '已经', '没', '没有',
])

/**
 * 把一段文本转为语义加权词袋向量（Map<语义桶, 权重>）。
 * - 命中同义词表的词 → 归入规范语义桶（权重 2，强信号）；
 * - 未命中但为 2 字及以上中文片段 → 作为字面 token（权重 1，弱信号）；
 * - 单字或停用词 → 丢弃。
 */
export function semanticTokens(text: string): Map<string, number> {
  const vec = new Map<string, number>()
  if (!text) return vec

  // 先抽同义词（长词优先，避免被 2 字滑窗切碎）
  const scored: Array<{ token: string; weight: number }> = []
  for (const [bucket, words] of Object.entries(SYNONYM_GROUPS)) {
    for (const w of words) {
      if (text.includes(w)) {
        scored.push({ token: `syn:${bucket}`, weight: 2 })
      }
    }
  }

  // 2 字中文滑窗（字面 token，弱信号）
  const chars = Array.from(text.replace(/[\s\p{P}]/gu, ''))
  for (let i = 0; i < chars.length - 1; i++) {
    const bigram = chars[i] + chars[i + 1]
    if (STOP_WORDS.has(bigram)) continue
    scored.push({ token: `lit:${bigram}`, weight: 1 })
  }

  for (const { token, weight } of scored) {
    vec.set(token, (vec.get(token) || 0) + weight)
  }
  return vec
}

/** 余弦相似度（已归一化到 0~1） */
export function semanticSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const va = semanticTokens(a)
  const vb = semanticTokens(b)
  if (va.size === 0 || vb.size === 0) return 0

  let dot = 0
  let na = 0
  let nb = 0
  for (const w of va.values()) na += w * w
  for (const w of vb.values()) nb += w * w
  // 取较小集合做点积，省一次遍历
  const [small, big] = va.size <= vb.size ? [va, vb] : [vb, va]
  for (const [token, w] of small) {
    const w2 = big.get(token)
    if (w2) dot += w * w2
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom === 0 ? 0 : dot / denom
}
