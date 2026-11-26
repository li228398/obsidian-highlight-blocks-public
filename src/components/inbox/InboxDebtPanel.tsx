import React from 'react'
import { type InboxDebt, INBOX_DEBT_DEFS } from '../../core/inboxService'

interface Props {
  debt: InboxDebt
  /** 点击优先处理项时跳转定位（带 id 的回调查找块） */
  onJumpId?: (id: string) => void
}

const LEVEL_TEXT: Record<InboxDebt['level'], { label: string; icon: string }> = {
  good: { label: '无债务，收件箱很健康', icon: '✅' },
  warn: { label: '债务可控，顺手清一清', icon: '🟡' },
  bad: { label: '债务偏高，建议优先消化', icon: '🔴' },
}

function DebtMetric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="hb-inbox-debt__metric" title={hint || label}>
      <div className="hb-inbox-debt__metric-val">{value}</div>
      <div className="hb-inbox-debt__metric-label">{label}</div>
    </div>
  )
}

/**
 * 知识债务面板（收件箱子功能，轻量）：
 * - 顶部三个核心数：债务指数 / 近 7 日占比 / 缺陷卡类型数
 * - 各缺陷类型 chip（带「补 X 即偿债」文案）
 * - 优先处理清单：债务最高的一批卡，点一下跳转去补
 */
export function InboxDebtPanel({ debt, onJumpId }: Props) {
  const hasDebt = debt.level !== 'good'
  return (
    <div className={'hb-inbox-debt' + (hasDebt ? ' is-alert' : '')} data-level={debt.level}>
      <div className="hb-inbox-debt__head">
        <span className="hb-inbox-debt__title">📉 知识债务</span>
        <span className="hb-inbox-debt__level" data-level={debt.level}>
          {LEVEL_TEXT[debt.level].icon} {LEVEL_TEXT[debt.level].label}
        </span>
      </div>

      <div className="hb-inbox-debt__metrics">
        <DebtMetric label="债务指数" value={debt.total} hint="每张缺陷卡按卡龄衰减加权求和；越老越淡出" />
        <DebtMetric label="近 7 日占比" value={debt.recentShare + '%'} hint={'近 7 日新增的缺陷卡贡献了 ' + debt.recentShare + '% 的债务'} />
        <DebtMetric label="缺陷卡类型" value={debt.byType.filter((t) => t.count > 0).length} hint="主题/标签/标题/评分中，还有几类没补齐" />
      </div>

      <div className="hb-inbox-debt__chips">
        {debt.byType.map((t) => (
          <span
            key={t.type}
            className={'hb-inbox-debt__chip' + (t.count > 0 ? ' is-on' : '')}
            title={'补' + t.label + '即可消除这部分债务'}
          >
            {t.icon} {t.label}
            <em>{t.count}</em>
          </span>
        ))}
      </div>

      {hasDebt && debt.topOffenders.length > 0 && (
        <div className="hb-inbox-debt__list">
          <div className="hb-inbox-debt__list-label">⚡ 优先处理（债务最高）</div>
          {debt.topOffenders.map((o) => (
            <button
              key={o.id}
              className="hb-inbox-debt__item"
              onClick={() => onJumpId?.(o.id)}
              title={'点此定位到原文，补齐：' + o.defects.map((d) => INBOX_DEBT_DEFS[d].label).join('、')}
            >
              <span className="hb-inbox-debt__item-title">{o.title}</span>
              <span className="hb-inbox-debt__item-debt">{Math.round(o.debt * 10) / 10}</span>
            </button>
          ))}
        </div>
      )}

      {!hasDebt && (
        <div className="hb-inbox-debt__ok">收件箱里的卡都补齐了主题 / 标签 / 标题 / 评分，暂时没有知识债务 🎉</div>
      )}
    </div>
  )
}
