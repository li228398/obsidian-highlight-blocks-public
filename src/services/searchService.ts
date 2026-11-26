import { HighlightBlock } from '../types'

interface InvertedIndexEntry {
  blockId: string
  score: number
}

interface InvertedIndex {
  [term: string]: InvertedIndexEntry[]
}

export class SearchIndex {
  private index: InvertedIndex = {}
  private blockData: Map<string, HighlightBlock> = new Map()
  private stopWords = new Set([
    '的', '了', '和', '是', '就', '都', '而', '及', '与', '着', '或',
    '一个', '没有', '我们', '你们', '他们', '它们', '这个', '那个',
    '什么', '怎么', '为什么', '因为', '所以', '但是', '然而', '虽然',
    '如果', '可以', '可能', '应该', '必须', '需要', '能够', '会',
    'have', 'has', 'had', 'be', 'is', 'are', 'was', 'were', 'been',
    'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might',
    'a', 'an', 'the', 'this', 'that', 'these', 'those', 'what', 'which',
    'who', 'whom', 'whose', 'i', 'you', 'he', 'she', 'it', 'we', 'they'
  ])

  buildIndex(blocks: HighlightBlock[]): void {
    this.index = {}
    this.blockData.clear()

    if (!blocks || blocks.length === 0) return

    blocks.forEach(block => {
      if (!block || !block.id) return
      this.blockData.set(block.id, block)
      this.indexBlock(block)
    })
  }

  private indexBlock(block: HighlightBlock): void {
    const terms = this.extractTerms(block)
    
    terms.forEach((score, term) => {
      if (this.stopWords.has(term.toLowerCase())) return
      
      if (!this.index[term]) {
        this.index[term] = []
      }
      
      const existing = this.index[term].find(e => e.blockId === block.id)
      if (existing) {
        existing.score += score
      } else {
        this.index[term].push({ blockId: block.id, score })
      }
    })
  }

  private extractTerms(block: HighlightBlock): Map<string, number> {
    const terms = new Map<string, number>()

    const addText = (text: string, weight: number = 1): void => {
      if (!text) return

      const words = text.toLowerCase().match(/[\w\u4e00-\u9fa5]+/g) || []
      words.forEach(word => {
        if (word.length < 2) return
        terms.set(word, (terms.get(word) || 0) + weight)
      })
    }

    // 稳健性：脏数据块的文本字段可能是 number/object，必须归一为字符串，
    // 否则 .toLowerCase()/.trim() 会因非字符串而崩溃。
    const asStr = (v: any): string => {
      if (v == null) return ''
      if (typeof v === 'string') return v
      if (typeof v === 'number' || typeof v === 'boolean') return String(v)
      return ''
    }

    const tags = Array.isArray(block.tags)
      ? block.tags.filter((t: any) => typeof t === 'string')
      : typeof block.tags === 'string'
        ? [block.tags]
        : []

    addText(asStr(block.content), 3)
    addText(asStr(block.title), 5)
    addText(asStr(block.theme), 4)

    tags.forEach((tag: string) => {
      addText(tag, 4)
    })

    addText(asStr(block.fileName), 2)

    return terms
  }

  private MAX_WILDCARD_RESULTS = 100

  /**
   * 关键词搜索。
   * @param matchMode 'union'（默认）= 任一关键词命中即纳入（并集 / OR），命中全部者得分更高排前；
   *                  'intersection' = 必须同时命中所有关键词（交集 / AND）。
   * 多个以空白分隔的关键词分别建倒排匹配集合，再按模式取并集/交集，得分累加排序。
   */
  search(query: string, matchMode: 'union' | 'intersection' = 'union'): HighlightBlock[] {
    if (!query.trim()) {
      return Array.from(this.blockData.values())
    }

    const queryTerms = query.toLowerCase().match(/[\w\u4e00-\u9fa5]+/g) || []
    if (queryTerms.length === 0) {
      return []
    }

    // 每个关键词匹配到的 { 命中 blockId 集合, 各 block 得分 }
    const termMatches: { ids: Set<string>; scores: Map<string, number> }[] = []
    let wildcardCount = 0

    queryTerms.forEach(term => {
      // 停用词直接忽略（既不参与并集也不参与交集，避免误清空交集结果）
      if (this.stopWords.has(term)) return

      const ids = new Set<string>()
      const scores = new Map<string, number>()
      const add = (blockId: string, score: number) => {
        ids.add(blockId)
        scores.set(blockId, (scores.get(blockId) || 0) + score)
      }

      const entries = this.index[term]
      if (entries) entries.forEach(e => add(e.blockId, e.score))

      // 通配召回：覆盖「索引词包含查询词 / 查询词包含索引词」的所有词（如查询单字、子串、词序颠倒）。
      // 关键修复：旧实现 `Object.keys(this.index).filter(...).slice(0, 50)` 按 index 键序盲目截断前 50 个词，
      // 导致「内容里明明有这个词却被漏召回」——若目标词在键序后半段，直接被丢弃 → 返回空结果。
      // 现改为：先收集全部匹配词的 blockId 并累加相关度，再统一按相关度排序取前 N（而非按键序截断），
      // 既保证「存在于内容里的词必定被召回」，又用 MAX_WILDCARD_RESULTS 限制最终 block 数防爆炸。
      const wildcardScores = new Map<string, number>()
      // 长度剪枝：若 key 比 term 短，只能靠 `term.includes(key)` 命中（key 必然 ≤ term.length，且建索引保证 key≥2）；
      // 若 key 比 term 长，只能靠 `key.includes(term)` 命中（key 必然 ≥ term.length）。据此跳过长度不匹配的键，
      // 避免对全部索引键做 includes 双重扫描（大库成千上万键时明显提速），且不漏召回。
      for (const key of Object.keys(this.index)) {
        const kl = key.length
        if (kl < 2) continue
        const matched = kl < term.length ? term.includes(key) : key.includes(term)
        if (matched) {
          for (const entry of this.index[key]) {
            wildcardScores.set(entry.blockId, (wildcardScores.get(entry.blockId) || 0) + entry.score * 0.5)
          }
        }
      }
      // 按相关度降序取前 MAX_WILDCARD_RESULTS 个 block，避免键序截断导致的漏召回
      const topWild = Array.from(wildcardScores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, this.MAX_WILDCARD_RESULTS)
      for (const [blockId, sc] of topWild) add(blockId, sc)

      termMatches.push({ ids, scores })
    })

    if (termMatches.length === 0) return []

    const totalScores = new Map<string, number>()
    let resultIds: Set<string>

    if (matchMode === 'intersection' && termMatches.length > 1) {
      // 交集：保留出现在每一个关键词命中集合中的 block
      resultIds = new Set(termMatches[0].ids)
      for (let i = 1; i < termMatches.length; i++) {
        const next = termMatches[i].ids
        resultIds = new Set([...resultIds].filter(id => next.has(id)))
        if (resultIds.size === 0) break
      }
    } else {
      // 并集：所有关键词命中集合的合并
      resultIds = new Set<string>()
      termMatches.forEach(t => t.ids.forEach(id => resultIds.add(id)))
    }

    // 累计得分（仅对最终入选 block）
    resultIds.forEach(id => {
      let s = 0
      termMatches.forEach(t => { if (t.ids.has(id)) s += (t.scores.get(id) || 0) })
      totalScores.set(id, s)
    })

    return Array.from(resultIds)
      .sort((a, b) => (totalScores.get(b) || 0) - (totalScores.get(a) || 0))
      .map(id => this.blockData.get(id))
      .filter(Boolean) as HighlightBlock[]
  }

  addBlock(block: HighlightBlock): void {
    this.blockData.set(block.id, block)
    this.indexBlock(block)
  }

  updateBlock(block: HighlightBlock): void {
    this.removeBlock(block.id)
    this.addBlock(block)
  }

  removeBlock(blockId: string): void {
    this.blockData.delete(blockId)
    
    Object.keys(this.index).forEach(term => {
      this.index[term] = this.index[term].filter(entry => entry.blockId !== blockId)
      
      if (this.index[term].length === 0) {
        delete this.index[term]
      }
    })
  }

  getBlock(blockId: string): HighlightBlock | undefined {
    return this.blockData.get(blockId)
  }

  getAllBlocks(): HighlightBlock[] {
    return Array.from(this.blockData.values())
  }

  getIndexStats(): { totalTerms: number; totalBlocks: number; avgTermsPerBlock: number } {
    const totalTerms = Object.keys(this.index).length
    const totalBlocks = this.blockData.size
    const avgTermsPerBlock = totalBlocks > 0 ? totalTerms / totalBlocks : 0

    return { totalTerms, totalBlocks, avgTermsPerBlock }
  }

  clear(): void {
    this.index = {}
    this.blockData.clear()
  }
}

let searchIndexInstance: SearchIndex | null = null

export function getSearchIndex(): SearchIndex {
  if (!searchIndexInstance) {
    searchIndexInstance = new SearchIndex()
  }
  return searchIndexInstance
}