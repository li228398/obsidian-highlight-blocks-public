/**
 * 跨模块共享的存储键。
 *
 * ⚠️ **共享键清单**：改这里之前先确认还有谁在用（`grep` 整个 `src/`）。
 * 这些字面量原先在两三个文件里各写一份，改一处就会变成"这个插件读得到、另一个读不到"的
 * 玄学问题 —— 本仓已经因为这类问题吃过亏（2026-08-05 工坊记录被覆盖）。
 */

/**
 * 牧场数据在 `data.json` 里的旧顶层键。
 *
 * - 记忆森林：`core/memory/analyticsStorage.ts` 用它做**一次性迁移**（旧位置 → `analytics-data.json` 的 `pasture` 子键）。
 * - 田野牧场：`components/field-manor/io.ts` 是活跃读写方。
 *
 * 两边必须是同一个字符串，否则迁移读不到、写也写到别处。
 */
export const PASTURE_STORAGE_KEY = 'highlight-blocks-pasture'