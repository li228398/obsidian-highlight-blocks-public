import React from 'react'
import { OVERDUE_RESCUE_SIZE, OVERDUE_RESCUE_THRESHOLD } from './constants'

/**
 * 今天页（首屏第 1 块）—— 记忆森林 v3「对标一流闪卡」的核心产物。
 *
 * 设计原则（对应《记忆森林大幅重构方案 v3》§五）：
 *  1. 首屏回答两件事：**今天该复习几张，点一下就开始** + **森林整体状况**。
 *  2. 三张卡各代表一种情绪 + 一个动作：流失（⚠️ 逾期）/ 收获（🍎 果实）/ 计划（🗓 即将到期）。
 *     正向激励与负向厌恶都留在首屏可见 —— 这是记忆森林比 Anki 强的地方，不能藏进折叠。
 *  3. 组件本身不持有任何业务逻辑：数据从 index.tsx 传入，动作回调也由外部接线。
 *
 * 2026-10-20 第 7 步改版：
 *   - 原来每张卡是「图标 / 数字 / 标签 / 动作」四行堆叠，而 Obsidian 给所有 button 写死
 *     height:30px，内容溢出方框（用户截图：`抢救 ›` 被切成半截）。现在压成**两行**
 *     （图标+数字横排 / 标签），并在 CSS 里显式 `height:auto !important`。
 *   - 底部新增「森林概况」一行：已学 / 果实 / 冻结 / 成熟度 —— 不用展开折叠就能看到整体。
 */
export interface TodaySectionData {
  /** 今天到期的张数（**不含**新卡；新卡单独走 newCards，避免同一个块算两遍） */
  dueToday: number
  /** 尚未首次复习的新卡 */
  newCards: number
  /** 今日主队列里的总张数（含逾期 / 到期 / 新卡 / 松动） */
  queueCount: number
  /** 点「开始复习」后**本次真的会复习**的张数（受批量数量与每日上限约束） */
  sessionCount: number
  /** 未来 1~3 天内到期（即将逾期） */
  upcomingCount: number
  /** 已逾期的张数（负向厌恶：记忆正在流失） */
  overdueCount: number
  /** 逾期最久的天数，用于文案强度 */
  maxDaysOverdue: number
  /** 可采摘果实数（正向激励：你的付出结了果） */
  ripeCount: number
  /** 距永冻只剩 ≤14 天的深层冰叶（负向厌恶：再不管就沉底了） */
  nearFreezeCount: number
  /** 真实连续复习天数 */
  streak: number

  // ── 森林概况（第 7 步）──
  /** 已开始复习的卡片数 */
  learnedCount: number
  /** 卡片总数 */
  totalCards: number
  /** 果实总数（含已收藏） */
  fruitCount: number
  /** 冻结中的卡片数（四层合计） */
  frozenCount: number
  /** 森林成熟度 0-100 */
  health: number

  // ── 今日生长（2026-11-05 批 2）──
  /** 今天复习过的次数（新卡 + 复习） */
  todayReviews: number
  /** 今天新开花的张数（净历练刚跨过开花线） */
  todayBlooms: number
  /** 今天新结果的张数（净历练刚跨过结果线） */
  todayFruits: number
  /** 最近 24 小时沉入冻土的张数（损失要发生在眼前，而不是埋在冻土区） */
  recentSunkCount: number
}

export interface TodaySectionHandlers {
  /** 开始今天的复习 */
  onStartReview: () => void
  /** 抢救：逾期优先 */
  onRescue: () => void
  /** 去收获：展开森林并滚到果仓 */
  onHarvest: () => void
  /** 计划：即将到期队列 */
  onPlan: () => void
}

interface Props {
  data: TodaySectionData
  handlers: TodaySectionHandlers
}

export const TodaySection: React.FC<Props> = ({ data, handlers }) => {
  const {
    dueToday, newCards, queueCount, sessionCount, upcomingCount, overdueCount,
    maxDaysOverdue, ripeCount, nearFreezeCount, streak,
    learnedCount, totalCards, fruitCount, frozenCount, health,
    todayReviews, todayBlooms, todayFruits, recentSunkCount,
  } = data

  // 首屏只报「本次会复习几张」；总数留在副标题，避免"看到 50、进去只有 10"的落差
  const total = sessionCount
  const remainingInQueue = Math.max(0, queueCount - sessionCount)
  const allClear = total === 0 && overdueCount === 0 && upcomingCount === 0 && ripeCount === 0 && nearFreezeCount === 0
  const planIsFreeze = nearFreezeCount > 0
  const planNum = planIsFreeze ? nearFreezeCount : upcomingCount
  /**
   * 焦虑治理（批 2）：逾期超过阈值时，首屏不再拿「50 张」吓人，
   * 改成小剂量「先救最久 5 张」—— 数字就是这次真要做的量，副标题才交代总量。
   */
  // 额度已用完时不进抢救模式（否则按钮说 5 张、弹窗里却是 0 张）
  const rescueMode = overdueCount >= OVERDUE_RESCUE_THRESHOLD && total > 0
  const shownTotal = rescueMode ? OVERDUE_RESCUE_SIZE : total
  const rescuedDays = Math.ceil(overdueCount / OVERDUE_RESCUE_SIZE)
  const hasTodayGrowth = todayReviews > 0 || todayBlooms > 0 || todayFruits > 0

  return (
    <div className="hb-today-section">
      <div className="hb-today-head">
        <span className="hb-today-title">📋 今天</span>
        {streak > 0 && <span className="hb-today-streak">🔥 连续 {streak} 天</span>}
      </div>

      {/* 主行动：一流闪卡的 Today 就只有一个 Start */}
      <div className="hb-today-main">
        <div className={`hb-today-main-num${rescueMode ? ' is-rescue' : ''}`}>{shownTotal}</div>
        <div className="hb-today-main-text">
          <div className="hb-today-main-label">
            {rescueMode ? `先救最久的 ${OVERDUE_RESCUE_SIZE} 张` : '本次要复习'}
          </div>
          <div className="hb-today-main-sub">
            {rescueMode
              ? `逾期 ${overdueCount} 张 · 每天救 ${OVERDUE_RESCUE_SIZE} 张，约 ${rescuedDays} 天清完`
              : queueCount > 0 && total === 0
                ? `今日额度已用完 · 队列还有 ${queueCount} 张`
                : remainingInQueue > 0
                  ? `共 ${queueCount} 张待复习 · 今日上限放行 ${total} 张`
                  : <>
                      {dueToday > 0 ? `到期 ${dueToday} 张` : '没有到期'}
                      {newCards > 0 && ` · 新卡 ${newCards}`}
                    </>}
          </div>
        </div>
        <button
          className="hb-memory-review-btn hb-today-start"
          onClick={handlers.onStartReview}
          disabled={!rescueMode && total === 0}
          title={rescueMode
            ? `只做最久逾期的 ${OVERDUE_RESCUE_SIZE} 张，先破焦虑；正常顺序仍可从「更多 › 今天的复习」进入`
            : remainingInQueue > 0
              ? `本次先做 ${total} 张（受每日上限约束），队列还有 ${remainingInQueue} 张`
              : '进入复习'}
        >
          {rescueMode ? `🛡 先救 ${OVERDUE_RESCUE_SIZE} 张` : '▶ 开始复习'}
        </button>
      </div>

      {allClear && (
        <div className="hb-today-empty">🌲 今天森林安好，没有需要复习的卡片。</div>
      )}

      {/* 三张小卡：流失 / 收获 / 计划 —— 两行结构，点击即动作（不再单独占一行"抢救 ›"） */}
      <div className="hb-today-cards">
        <button
          className={`hb-today-card${overdueCount > 0 ? ' hb-today-card-alert' : ''}`}
          onClick={handlers.onRescue}
          disabled={overdueCount === 0}
          title={overdueCount > 0 ? '点击按逾期优先开始抢救' : '没有逾期卡'}
        >
          <span className="hb-today-card-top">
            <span className="hb-today-card-icon">⚠️</span>
            <span className="hb-today-card-num">{overdueCount}</span>
          </span>
          <span className="hb-today-card-label">
            {overdueCount > 0
              ? (maxDaysOverdue > 0 ? `逾期最久 ${maxDaysOverdue} 天` : '逾期待抢救')
              : '没有逾期'}
          </span>
        </button>

        <button
          className={`hb-today-card${ripeCount > 0 ? ' hb-today-card-fruit' : ''}`}
          onClick={handlers.onHarvest}
          disabled={ripeCount === 0}
          title={ripeCount > 0 ? '点击去果仓采摘' : '暂无可摘果实'}
        >
          <span className="hb-today-card-top">
            <span className="hb-today-card-icon">🍎</span>
            <span className="hb-today-card-num">{ripeCount}</span>
          </span>
          <span className="hb-today-card-label">
            {ripeCount > 0 ? '颗果实等你摘' : '暂无可摘果实'}
          </span>
        </button>

        <button
          className={`hb-today-card${planIsFreeze ? ' hb-today-card-alert' : ''}`}
          onClick={handlers.onPlan}
          disabled={upcomingCount === 0 && nearFreezeCount === 0}
          title={planIsFreeze
            ? `点击去冻土区看这 ${nearFreezeCount} 块深冻卡（≤14 天到永冻）`
            : '点击看即将到期的卡'}
        >
          <span className="hb-today-card-top">
            <span className="hb-today-card-icon">{planIsFreeze ? '❄️' : '🗓'}</span>
            <span className="hb-today-card-num">{planNum}</span>
          </span>
          <span className="hb-today-card-label">
            {planIsFreeze
              ? `${nearFreezeCount} 块快永冻`
              : (upcomingCount > 0 ? '即将到期' : '近期无到期')}
          </span>
        </button>
      </div>

      {/* 沉没播报：损失必须发生在眼前。只报近 24h，老账不翻，避免天天被吓 */}
      {recentSunkCount > 0 && (
        <div className="hb-today-sunk">
          ❄️ 最近 24 小时有 <b>{recentSunkCount}</b> 片落叶沉入冻土 · 解冻要 5~50 养分
        </div>
      )}

      {/* 森林概况：有今日活动就先报「生长」，没有才退回静态存量 */}
      {hasTodayGrowth ? (
        <div className="hb-today-overview hb-today-growth">
          <span>🌱 今日生长：浇了 <b>{todayReviews}</b> 次</span>
          {todayBlooms > 0 && <span>🌸 新开 <b>{todayBlooms}</b> 朵</span>}
          {todayFruits > 0 && <span>🍎 新结 <b>{todayFruits}</b> 果</span>}
          <span>📈 成熟度 <b>{Math.round(health)}%</b></span>
        </div>
      ) : (
      <div className="hb-today-overview">
        <span>🌲 已学 <b>{learnedCount}</b> / {totalCards}</span>
        <span>🍎 果实 <b>{fruitCount}</b></span>
        <span>❄️ 冻结 <b>{frozenCount}</b></span>
        <span>📈 成熟度 <b>{Math.round(health)}%</b></span>
      </div>
      )}
    </div>
  )
}
