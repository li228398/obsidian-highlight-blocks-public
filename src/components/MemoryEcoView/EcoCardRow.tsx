/**
 * 记忆森林 · 统一卡片行（2026-10-20 精简第 2 步新建）
 *
 * 为什么要有它：落叶堆 / 待复习 / 苔原 三个分区原先各写一套行结构，都是
 * 「一行 flex：图标 + 一长串正文 + 5 个 emoji 方块按钮」，窄屏必然挤爆，
 * 而且 🌱🍎❄️⏰🫧 这五个符号没人看得懂 —— 用户明确要求「不要用图标代表按钮」。
 *
 * 三条规矩（写进方案 §三）：
 *   ① **三行，没有第四行按钮区**：徽标+所属树在左上、`⋯` 在右上、标题居中、强度/风险垫底；
 *   ② **整张卡片可点击 = 主操作**（落叶堆/待复习/苔原 = 复习），次要动作全部收进 `⋯` 且用文字；
 *   ③ 标题口径走 `BLOCK_TITLE_MAX_CHARS`（无标题时取正文前 24 字），不在这里另写截断逻辑。
 */
import * as React from 'react'
import { Menu } from 'obsidian'

/** `⋯` 菜单里的一项（一律文字，不用 emoji 当按钮） */
export interface EcoCardRowAction {
  label: string
  onClick: () => void
  disabled?: boolean
  /** 悬停说明（例如「推迟复习（剩余 2/3 次）」） */
  hint?: string
}

export interface EcoCardRowProps {
  /** 左上徽标：逾期天数 / 新卡 / 今天 / 来源冻土层 */
  badge?: { text: string; color?: string; background?: string }
  /** 徽标右侧小字：所属树 / 来源说明 */
  meta?: string
  /** 第二行：卡片名（有标题用标题，没有就用正文前 24 字） */
  title: string
  /** 悬停显示全文 */
  fullText?: string
  /** 第三行左：强度（开花 · 培育 4 次） */
  strength?: string
  /** 第三行右：风险（N 天后冻结），带颜色的胶囊 */
  risk?: { text: string; color: string; hint?: string }
  /** 次要动作，全部进右上角 `⋯` */
  actions?: EcoCardRowAction[]
  /** 整卡点击 = 主操作 */
  onOpen?: () => void
  /** 主操作说明（默认只进 title 提示，手机上悬停看不到） */
  openHint?: string
  /**
   * 把 openHint 常显成一行小字。
   * 冻土/苔原这类「点一下就会改状态或扣养分」的列表必须开：
   * 手机上 title 不可见，用户会以为只是"点开看看"，结果卡直接离开原分区（HZ-01②）。
   */
  hintVisible?: boolean
  /** 左边框颜色（沿用各分区主色） */
  accent?: string
}

export const EcoCardRow: React.FC<EcoCardRowProps> = ({
  badge,
  meta,
  title,
  fullText,
  strength,
  risk,
  actions,
  onOpen,
  openHint,
  hintVisible,
  accent,
}) => {
  const openMenu = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!actions || actions.length === 0) return
    const menu = new Menu()
    for (const a of actions) {
      menu.addItem((item) => {
        // 只用文字：Obsidian 的 MenuItem 没有 description 字段，hint 用括号并进标题
        item.setTitle(a.hint ? `${a.label}（${a.hint}）` : a.label)
        if (a.disabled) item.setDisabled(true)
        item.onClick(() => {
          if (a.disabled) return
          a.onClick()
        })
      })
    }
    menu.showAtMouseEvent(e.nativeEvent)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!onOpen) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen()
    }
  }

  return (
    <div
      className={`hb-eco-row${onOpen ? ' is-clickable' : ''}`}
      style={accent ? { borderLeft: `3px solid ${accent}` } : undefined}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      title={openHint}
    >
      <div className="hb-eco-row-head">
        {badge && (
          <span
            className="hb-eco-row-badge"
            style={{
              color: badge.color,
              background: badge.background,
              borderColor: badge.color,
            }}
          >
            {badge.text}
          </span>
        )}
        {meta && <span className="hb-eco-row-meta">{meta}</span>}
        {actions && actions.length > 0 && (
          <button
            className="hb-eco-row-more"
            onClick={openMenu}
            title="更多操作（浇水 / 采摘 / 冻结 / 推迟 / 抢救）"
          >
            ⋯
          </button>
        )}
      </div>

      <div className="hb-eco-row-title" title={fullText || title}>
        {title}
      </div>

      {hintVisible && openHint && <div className="hb-eco-row-hint">{openHint}</div>}

      {(strength || risk) && (
        <div className="hb-eco-row-foot">
          {strength && <span className="hb-eco-row-strength">{strength}</span>}
          {risk && (
            <span
              className="hb-eco-row-risk"
              style={{ color: risk.color, borderColor: risk.color }}
              title={risk.hint}
            >
              {risk.text}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default EcoCardRow
