/**
 * M13：清理「旧版动态元数据」的**精确匹配**规则（纯函数，可直接单测）。
 *
 * 修复前的问题（已核对 git 历史）：
 * - 插件自 v5.36.2 起不再往 markdown 正文写元数据（2026-10-22「元数据不再写进 markdown」），
 *   动态数据统一进 dynamic-data.json。
 * - 历史上写进正文的是**普通行**：`[copied:: 3]`、`[favorite:: true]`…（可能带缩进），
 *   插件**从未**写过 `> [copied:: ...]` 这种引用块形式。
 * - 旧清理命令的正则只认 `> [key:: ...]` → 真实残留**一条都清不掉**，
 *   反而会把用户自己写的 Dataview 行内字段（`> [favorite:: 我很喜欢这段]`）当残留删掉。
 *
 * 现在的规则（三重收紧）：
 * 1. 只认**整行**的普通行形式 `[key:: value]`，行首是 `>`（引用块）一律不认；
 * 2. key 限插件历史用过的动态键白名单（id / title / theme / tags 仍在用，不动）；
 * 3. value 必须是「机器值」（布尔 / 数字 / 空 / null）——用户手写正文通常不满足，
 *    真命中的行会在确认弹窗里逐条列出供核对。
 */

/** 插件历史写入过的**动态**元数据键（静态键 id/title/created/theme/tags 仍在使用，不清理） */
export const LEGACY_DYNAMIC_KEYS = ['copied', 'favorite', 'lastCopied', 'modified', 'references'] as const

export interface LegacyMetaHit {
    /** 命中行在原文中的行号（0 起） */
    lineIndex: number
    /** 命中的整行原文 */
    line: string
    key: string
    value: string
}

/** 是否是「机器写入的值」：布尔 / 数字 / 空 / null */
export function isMachineValue(value: string): boolean {
    const v = value.trim()
    if (v === '' || v === 'true' || v === 'false' || v === 'null') return true
    return /^-?\d+(\.\d+)?$/.test(v)
}

/** 整行匹配：可选缩进 + `[key:: value]` + 行尾可有空白 */
const LEGACY_LINE_RE = /^[ \t]*\[([A-Za-z]+)::[ \t]*([^\]\n]*)\][ \t]*$/

/**
 * 找出正文里的旧版动态元数据行。
 * @param content 文件原文
 * @returns 命中清单（按行号升序）；没有命中返回空数组
 */
export function findLegacyDynamicMetadata(content: string): LegacyMetaHit[] {
    const hits: LegacyMetaHit[] = []
    const lines = content.split('\n')
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const trimmed = line.trim()
        // 引用块（`> [xxx:: ...]`）是用户可能手写的 Dataview 行内字段，插件从未写过 → 一律不认
        if (!trimmed.startsWith('[') || trimmed.startsWith('>')) continue
        const m = LEGACY_LINE_RE.exec(line)
        if (!m) continue
        const key = m[1]
        if (!LEGACY_DYNAMIC_KEYS.includes(key as (typeof LEGACY_DYNAMIC_KEYS)[number])) continue
        const value = m[2]
        if (!isMachineValue(value)) continue
        hits.push({ lineIndex: i, line, key, value: value.trim() })
    }
    return hits
}

/**
 * 去掉命中的行，返回清理后内容与命中清单。
 * 内容无命中时原样返回（不做任何改写）。
 */
export function stripLegacyDynamicMetadata(content: string): { cleaned: string; hits: LegacyMetaHit[] } {
    const hits = findLegacyDynamicMetadata(content)
    if (hits.length === 0) return { cleaned: content, hits }
    const drop = new Set(hits.map(h => h.lineIndex))
    const kept = content.split('\n').filter((_, i) => !drop.has(i))
    return { cleaned: kept.join('\n'), hits }
}
