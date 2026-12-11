import { useMemo, useState } from 'react'
import { operatingProfit } from '../engine/game'
import { rub } from '../engine/money'
import { periodReport, reconcile, type ReconcileResult } from '../engine/reports'
import type { OpType } from '../engine/types'
import { corruptCache, goJournal, persist, toast, useGame, useStore } from '../store'
import { useThrottledRev } from './hooks'
import { OP_TYPES } from './meta'

export function ReportsTab() {
  const g = useGame()
  const rev = useThrottledRev(1500)
  const [from, setFrom] = useState(Math.max(1, g.day - 6))
  const [to, setTo] = useState(g.day)
  const [store, setStore] = useState('all')
  const rep = useMemo(() => periodReport(g.ops, from, to, store), [rev, from, to, store]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="reports">
      <section className="card">
        <div className="card-head">
          <h3>📊 Результат за период</h3>
          <div className="row gap wrap">
            <label className="row gap nowrap">
              с дня <input className="inp num" type="number" min={1} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
            </label>
            <label className="row gap nowrap">
              по <input className="inp num" type="number" min={1} value={to} onChange={(e) => setTo(Number(e.target.value))} />
            </label>
            <select className="inp" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Точка">
              <option value="all">Все точки</option>
              {g.snap.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {[1, 7, 30].map((d) => (
              <button
                key={d}
                className="btn xs ghost"
                onClick={() => {
                  setFrom(Math.max(1, g.day - d + 1))
                  setTo(g.day)
                }}
              >
                {d === 1 ? 'сегодня' : `${d} дн.`}
              </button>
            ))}
            <button
              className="btn xs ghost"
              onClick={() => {
                setFrom(1)
                setTo(g.day)
              }}
            >
              всё время
            </button>
          </div>
        </div>
        <div className="pl-grid">
          <div className="pl">
            <h4>Прибыль и убытки</h4>
            <Line label="Выручка (продажи)" v={rep.revenue} strong />
            <Line label="− Себестоимость проданного" v={-rep.cogs} hint="Средняя закупочная цена × проданное количество" />
            <Line label="= Валовая прибыль" v={rep.gross} strong />
            <Line label="− Доставка поставок" v={-rep.fees} />
            <Line label="− Аренда" v={-rep.rent} />
            <Line label="− Зарплата" v={-rep.salary} />
            <Line label="= Операционная прибыль (результат)" v={rep.operating} strong big />
            <p className="hint">
              Закупки — не расход, а обмен денег на товар: в результат они попадают через себестоимость, когда товар продан. Капвложения в расширение и деньги владельца
              в результат не входят.
            </p>
          </div>
          <div className="pl">
            <h4>Движение денег в кассе</h4>
            <Line label="Касса на начало периода" v={rep.cashStart} />
            <Line label="+ Выручка" v={rep.revenue} />
            <Line label="− Закупки товара" v={-rep.purchases} />
            <Line label="− Доставка, аренда, зарплата" v={-(rep.fees + rep.rent + rep.salary)} />
            <Line label="− Расширение (капвложения)" v={-rep.capex} />
            {rep.capital !== 0 && <Line label="+ Стартовый капитал" v={rep.capital} />}
            <Line label="− Владелец забрал себе" v={-rep.withdrawn} owner />
            <Line label="+ Владелец вложил" v={rep.invested} owner />
            <Line label="= Касса на конец периода" v={rep.cashEnd} strong big />
            {store === 'all' ? (
              <p className={rep.cashCheck ? 'ok-line' : 'warn'}>
                {rep.cashCheck ? '✅' : '❌'} {rub(rep.cashStart)} {rep.cashFlow >= 0 ? '+' : '−'} {rub(Math.abs(rep.cashFlow))} = {rub(rep.cashStart + rep.cashFlow)}
                {rep.cashCheck ? ' — сходится с записями журнала' : ` ≠ ${rub(rep.cashEnd)}`}
              </p>
            ) : (
              <p className="hint">Касса общая для всей сети, поэтому начало/конец показаны по всей сети, а строки — по выбранной точке.</p>
            )}
            <p className="hint owner-c">
              Кошелёк владельца отдельно: {rub(rep.ownerStart)} → {rub(rep.ownerEnd)}
            </p>
          </div>
          <div className="pl">
            <h4>Покупатели и товар</h4>
            <Line label="Покупателей" n={rep.customers} />
            <Line label="Ушли без покупки" n={rep.missedCustomers} />
            <Line label="Продано, шт" n={rep.unitsSold} />
            <Line label="Упущено, шт" n={rep.unitsMissed} />
            <Line label="Средний чек" v={rep.customers - rep.missedCustomers > 0 ? Math.round(rep.revenue / (rep.customers - rep.missedCustomers)) : 0} />
            <Line label="Валовая маржа" text={rep.revenue ? `${Math.round((rep.gross / rep.revenue) * 100)}%` : '—'} />
          </div>
        </div>
        <h4>Сверка с записями: суммы по типам операций</h4>
        <table className="tbl">
          <thead>
            <tr>
              <th>Тип</th>
              <th className="r">Записей</th>
              <th className="r">Штук</th>
              <th className="r">Касса ±</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(Object.entries(rep.byType) as [OpType, { count: number; cash: number; units: number }][]).map(([t, v]) => (
              <tr key={t}>
                <td>
                  <span className={`badge ${OP_TYPES[t].cls}`}>
                    {OP_TYPES[t].emoji} {OP_TYPES[t].label}
                  </span>
                </td>
                <td className="r">{v.count.toLocaleString('ru-RU')}</td>
                <td className="r">{v.units || '—'}</td>
                <td className={`r ${v.cash > 0 ? 'pos' : v.cash < 0 ? 'neg' : ''}`}>{v.cash ? rub(v.cash, { sign: true }) : '—'}</td>
                <td>
                  <button className="btn xs ghost" onClick={() => goJournal({ type: t, day: from === to ? from : undefined })}>
                    в журнал →
                  </button>
                </td>
              </tr>
            ))}
            <tr className="total">
              <td>Итого</td>
              <td className="r">{rep.ops.toLocaleString('ru-RU')}</td>
              <td></td>
              <td className="r">{rub(Object.values(rep.byType).reduce((a, v) => a + (v?.cash ?? 0), 0), { sign: true })}</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </section>
      <DailyChart />
      <ReconcilePanel />
    </div>
  )
}

function Line({ label, v, n, text, strong, big, hint, owner }: { label: string; v?: number; n?: number; text?: string; strong?: boolean; big?: boolean; hint?: string; owner?: boolean }) {
  return (
    <div className={`pl-line ${strong ? 'strong' : ''} ${big ? 'big' : ''}`} title={hint}>
      <span>{label}</span>
      <span className={owner ? 'owner-c' : v !== undefined && v < 0 ? 'neg' : ''}>{text ?? (v !== undefined ? rub(v) : n?.toLocaleString('ru-RU'))}</span>
    </div>
  )
}

function DailyChart() {
  const g = useGame()
  const rev = useThrottledRev(2000)
  const data = useMemo(() => {
    const by = new Map<number, { rev: number; profit: number }>()
    for (const d of g.world.daily) {
      const x = by.get(d.day) ?? { rev: 0, profit: 0 }
      x.rev += d.revenue
      x.profit += operatingProfit(d)
      by.set(d.day, x)
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).slice(-30)
  }, [rev]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data.length) return null
  const max = Math.max(1, ...data.map(([, v]) => Math.max(v.rev, Math.abs(v.profit))))
  const W = 1000
  const H = 130
  const bw = W / data.length
  const y = (v: number) => H - 20 - (v / max) * (H - 30)
  return (
    <section className="card">
      <div className="card-head">
        <h3>📈 По дням (последние 30)</h3>
        <span className="legend">
          <i className="lg-rev" /> выручка <i className="lg-profit" /> операционная прибыль
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Выручка и прибыль по дням">
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="axis" />
        {data.map(([day, v], i) => (
          <g key={day} onClick={() => goJournal({ day })} style={{ cursor: 'pointer' }}>
            <title>
              День {day}: выручка {rub(v.rev)}, прибыль {rub(v.profit)}
            </title>
            <rect x={i * bw + 2} y={y(v.rev)} width={bw - 4} height={Math.max(0, y(0) - y(v.rev))} className="bar-rev" />
            <rect x={i * bw + bw * 0.3} y={Math.min(y(v.profit), y(0))} width={bw * 0.4} height={Math.abs(y(0) - y(v.profit))} className={v.profit >= 0 ? 'bar-profit' : 'bar-loss'} />
            {(data.length < 16 || i % 3 === 0) && (
              <text x={i * bw + bw / 2} y={H - 4} className="tick">
                {day}
              </text>
            )}
          </g>
        ))}
      </svg>
    </section>
  )
}

function ReconcilePanel() {
  const g = useGame()
  const [res, setRes] = useState<ReconcileResult | null>(null)
  const run = () => {
    const r = reconcile(g)
    setRes(r)
    localStorage.setItem('reconciled', '1')
    useStore.setState((s) => ({ rev: s.rev + 1 }))
  }
  const restore = () => {
    if (!res) return
    g.restoreSnapshot(res.rebuilt)
    persist(true)
    toast({ kind: 'success', title: 'Состояние восстановлено из журнала' })
    run()
  }
  return (
    <section className="card">
      <div className="card-head">
        <h3>🧮 Сверка итогов с журналом</h3>
        <div className="row gap">
          <button className="btn primary" onClick={run}>
            Сверить
          </button>
          <button className="btn ghost sm" onClick={corruptCache} title="Для проверки: испортить кэш кассы, не трогая журнал">
            🧪 Испортить кэш
          </button>
        </div>
      </div>
      <p className="muted">
        Остатки, деньги, цены и точки хранятся в кэше для скорости. «Сверить» пересчитывает всё с нуля по журналу операций и сравнивает: с кэшем, с «кассой после» в
        каждой записи, с отчётом и дневной статистикой.
      </p>
      {res && (
        <>
          <p className={res.ok ? 'ok-line big' : 'warn big'}>
            {res.ok ? '✅ Всё сходится' : '❌ Найдены расхождения'} · проверено {res.opsChecked.toLocaleString('ru-RU')} операций за {res.ms.toFixed(0)} мс
          </p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Проверка</th>
                <th className="r">По журналу</th>
                <th className="r">Факт</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {res.checks.map((c) => (
                <tr key={c.name} className={c.ok ? '' : 'bad'}>
                  <td>{c.name}</td>
                  <td className="r">{c.expected}</td>
                  <td className="r">{c.actual}</td>
                  <td>{c.ok ? '✅' : '❌'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {res.problems.length > 0 && (
            <ul className="problems">
              {res.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {!res.ok && (
            <button className="btn primary" onClick={restore}>
              Восстановить состояние из журнала
            </button>
          )}
        </>
      )}
    </section>
  )
}
