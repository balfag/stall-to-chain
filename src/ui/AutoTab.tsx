import type { ColumnDef } from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { describeRule, newRule } from '../engine/automation'
import { PRODUCT, STAGES } from '../engine/catalog'
import { rub, toKopecks } from '../engine/money'
import type { Op, Rule } from '../engine/types'
import { goJournal, openOp, persist, toast, useGame, useStore } from '../store'
import { useThrottledRev } from './hooks'
import { OP_TYPES } from './meta'
import { VirtualTable } from './VirtualTable'

export function AutoTab() {
  const g = useGame()
  const [editing, setEditing] = useState<Rule | null>(null)
  const max = STAGES[g.snap.stage].maxRules
  const enabled = g.world.rules.filter((r) => r.enabled).length
  const rev = useThrottledRev(1500)
  const firedBy = useMemo(() => {
    const m: Record<string, number> = {}
    for (const o of g.ops) if (o.ruleId) m[o.ruleId] = (m[o.ruleId] ?? 0) + 1
    return m
  }, [rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (r: Rule) => {
    if (g.world.rules.some((x) => x.id === r.id)) g.updateRule(r.id, r)
    else g.addRule(r)
    setEditing(null)
    persist(true)
    useStore.setState((s) => ({ rev: s.rev + 1 }))
    toast({ kind: 'success', title: `Правило «${r.name}» сохранено`, text: 'Проверяется каждую ночь при закрытии дня' })
  }
  const toggle = (r: Rule) => {
    if (!r.enabled && enabled >= max) return toast({ kind: 'error', title: `На этапе «${STAGES[g.snap.stage].title}» можно включить не больше ${max} правил` })
    g.updateRule(r.id, { enabled: !r.enabled })
    persist(true)
    useStore.setState((s) => ({ rev: s.rev + 1 }))
  }
  return (
    <div className="auto-layout">
      <section className="card">
        <div className="card-head">
          <h3>🤖 Правила автоматизации</h3>
          <button
            className="btn primary"
            disabled={enabled >= max}
            title={enabled >= max ? `Лимит этапа: ${max}` : ''}
            onClick={() => setEditing(newRule(g.day, g.snap.stage >= 2 ? { thresholdMode: 'days', threshold: 1.5, orderMode: 'forecast', amount: 3, name: 'Заказ по прогнозу' } : {}))}
          >
            + Новое правило
          </button>
        </div>
        <p className="muted">
          Правила проверяются каждую ночь при закрытии дня (после аренды и обновления прогноза). Включено {enabled} из {max === 99 ? '∞' : max} доступных на этапе «
          {STAGES[g.snap.stage].title}».
          {g.snap.stage < 2 && ' Заказ «по прогнозу» откроется в магазине.'}
        </p>
        {g.world.rules.length === 0 && <div className="empty">Правил пока нет. Например: «если остаток ≤ 10 шт — дозаказать до 40 шт».</div>}
        <ul className="rules">
          {g.world.rules.map((r) => {
            const fired = firedBy[r.id] ?? 0
            return (
              <li key={r.id} className={r.enabled ? '' : 'off'}>
                <label className="switch" title={r.enabled ? 'Выключить' : 'Включить'}>
                  <input type="checkbox" checked={r.enabled} onChange={() => toggle(r)} />
                  <span />
                </label>
                <div className="grow">
                  <b>{r.name}</b>
                  <div className="muted small">
                    {describeRule(r)} · {r.storeId === '*' ? 'все точки' : g.snap.stores.find((s) => s.id === r.storeId)?.name}
                  </div>
                </div>
                <button className="btn xs ghost" onClick={() => goJournal({ ruleId: r.id })}>
                  сработало: {fired}
                </button>
                <button className="btn xs" onClick={() => setEditing({ ...r })}>
                  ✏️
                </button>
                <button
                  className="btn xs ghost"
                  onClick={() => {
                    g.removeRule(r.id)
                    persist(true)
                    useStore.setState((s) => ({ rev: s.rev + 1 }))
                  }}
                  title="Удалить правило (его прошлые операции останутся в журнале)"
                >
                  🗑
                </button>
              </li>
            )
          })}
        </ul>
        {editing && <RuleEditor rule={editing} onSave={save} onCancel={() => setEditing(null)} />}
      </section>
      <AutoLog />
    </div>
  )
}

function RuleEditor({ rule, onSave, onCancel }: { rule: Rule; onSave: (r: Rule) => void; onCancel: () => void }) {
  const g = useGame()
  const [r, setR] = useState<Rule>(rule)
  const [reserve, setReserve] = useState(String(rule.reserve / 100))
  const up = (p: Partial<Rule>) => setR({ ...r, ...p })
  const forecastOk = g.snap.stage >= 2
  return (
    <div className="rule-editor">
      <h4>{g.world.rules.some((x) => x.id === r.id) ? 'Изменить правило' : 'Новое правило'}</h4>
      <div className="form-grid">
        <label>
          Название
          <input className="inp" value={r.name} onChange={(e) => up({ name: e.target.value })} />
        </label>
        <label>
          Действие
          <select className="inp" value={r.kind} onChange={(e) => up({ kind: e.target.value as Rule['kind'] })}>
            <option value="reorder">Заказ товара при низком остатке</option>
            <option value="withdraw">Забирать себе % прибыли дня</option>
          </select>
        </label>
        {r.kind === 'reorder' ? (
          <>
            <label>
              Точка
              <select className="inp" value={r.storeId} onChange={(e) => up({ storeId: e.target.value })}>
                <option value="*">Все точки</option>
                {g.snap.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Товар
              <select className="inp" value={r.productId} onChange={(e) => up({ productId: e.target.value })}>
                <option value="*">Любой товар</option>
                {g.products().map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.emoji} {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Условие: остаток ≤
              <span className="row gap">
                <input className="inp num" type="number" min={0} step={r.thresholdMode === 'days' ? 0.5 : 1} value={r.threshold} onChange={(e) => up({ threshold: Number(e.target.value) })} />
                <select className="inp" value={r.thresholdMode} onChange={(e) => up({ thresholdMode: e.target.value as Rule['thresholdMode'] })}>
                  <option value="units">шт</option>
                  <option value="days" disabled={!forecastOk}>
                    дней по прогнозу{forecastOk ? '' : ' (с магазина)'}
                  </option>
                </select>
              </span>
            </label>
            <label>
              Сколько заказать
              <span className="row gap">
                <select className="inp" value={r.orderMode} onChange={(e) => up({ orderMode: e.target.value as Rule['orderMode'] })}>
                  <option value="fixed">ровно N шт</option>
                  <option value="upto">довести до N шт</option>
                  <option value="forecast" disabled={!forecastOk}>
                    на N дней по прогнозу{forecastOk ? '' : ' (с магазина)'}
                  </option>
                </select>
                <input className="inp num" type="number" min={1} value={r.amount} onChange={(e) => up({ amount: Number(e.target.value) })} />
              </span>
            </label>
            <label>
              Не трогать резерв кассы, ₽
              <input className="inp" inputMode="decimal" value={reserve} onChange={(e) => setReserve(e.target.value)} />
            </label>
          </>
        ) : (
          <label>
            Процент операционной прибыли дня
            <input className="inp num" type="number" min={1} max={100} value={r.percent} onChange={(e) => up({ percent: Math.max(1, Math.min(100, Number(e.target.value))) })} />
          </label>
        )}
      </div>
      <p className="rule-preview">📜 {describeRule({ ...r, reserve: toKopecks(reserve) })}</p>
      <p className="hint">
        Если денег не хватает на весь заказ, он урезается пропорционально до доступной суммы (касса − резерв). Если не хватает даже на доставку — заказ отклоняется и в
        журнал пишется операция «⛔ Отклонён».
      </p>
      <div className="row gap">
        <button className="btn primary" onClick={() => onSave({ ...r, reserve: toKopecks(reserve) })}>
          Сохранить
        </button>
        <button className="btn ghost" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </div>
  )
}

function AutoLog() {
  const g = useGame()
  const rev = useThrottledRev(1000)
  const rows = useMemo(() => {
    const out: Op[] = []
    for (let i = g.ops.length - 1; i >= 0; i--) if (g.ops[i].source === 'auto') out.push(g.ops[i])
    return out
  }, [rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const ruleName = (id?: string) => g.world.rules.find((r) => r.id === id)?.name ?? 'удалённое правило'
  const columns = useMemo<ColumnDef<Op, any>[]>(
    () => [
      { id: 'when', header: 'Когда', accessorFn: (o) => o.seq, cell: (c) => `день ${c.row.original.day}, ночь`, meta: { width: '110px' } },
      { id: 'rule', header: 'Правило', accessorFn: (o) => ruleName(o.ruleId), meta: { width: '150px', hideNarrow: true } },
      {
        id: 'res',
        header: 'Результат',
        accessorFn: (o) => o.type,
        cell: (c) => {
          const t = OP_TYPES[c.row.original.type]
          return (
            <span className={`badge ${t.cls}`}>
              {t.emoji} {t.label}
            </span>
          )
        },
        meta: { width: '120px' },
      },
      {
        id: 'changed',
        header: 'Что изменилось (остаток до → после)',
        enableSorting: false,
        cell: (c) => {
          const o = c.row.original
          if (o.type === 'withdraw') return <span className="owner-c">владельцу +{rub(o.ownerDelta)}</span>
          if (o.type === 'rejected') return <span className="neg ellipsis">{o.note}</span>
          return (
            <span className="ellipsis" title={o.note}>
              {o.lines.map((l) => `${PRODUCT[l.productId].emoji} ${(l.stockAfter ?? 0) - l.qty}→${l.stockAfter}`).join('  ')}
            </span>
          )
        },
        meta: { width: 'minmax(200px,2fr)' },
      },
      {
        id: 'cash',
        header: 'Касса до → после',
        accessorKey: 'cashAfter',
        cell: (c) => {
          const o = c.row.original
          return (
            <span>
              {rub(o.cashAfter - o.cashDelta)} → <b>{rub(o.cashAfter)}</b>
            </span>
          )
        },
        meta: { width: '210px', align: 'right', hideNarrow: true },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g],
  )
  return (
    <section className="card">
      <div className="card-head">
        <h3>📜 Когда сработала автоматизация и что изменила</h3>
        <span className="muted">{rows.length} срабатываний · клик — полная операция</span>
      </div>
      <VirtualTable data={rows} columns={columns} height="min(50vh, 460px)" onRowClick={(o) => openOp(o.seq)} empty="Правила ещё не срабатывали. Закройте день или промотайте несколько дней." />
    </section>
  )
}
