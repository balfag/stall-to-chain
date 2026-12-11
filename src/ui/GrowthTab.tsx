import { useState } from 'react'
import { LOCATION, STAGES, UPGRADE_CHAIN } from '../engine/catalog'
import { operatingProfit } from '../engine/game'
import { rub } from '../engine/money'
import { canOpenStore, canUpgradeToShop, type Cond, freeLocations } from '../engine/progression'
import type { Stage } from '../engine/types'
import { act, useGame, useStore } from '../store'

export function GrowthTab() {
  const g = useGame()
  const stage = g.snap.stage
  return (
    <div className="growth">
      <section className="card">
        <h3>🚀 Путь: ларёк → магазин → сеть</h3>
        <div className="stages">
          {([1, 2, 3] as Stage[]).map((s) => {
            const d = STAGES[s]
            return (
              <div key={s} className={`stage-card ${s === stage ? 'current' : s < stage ? 'past' : 'future'}`}>
                <div className="stage-emoji">{d.emoji}</div>
                <div className="stage-title">
                  {d.title} {s === stage && <span className="badge t-growth">вы здесь</span>}
                  {s < stage && <span className="badge t-sale">пройдено</span>}
                </div>
                <ul>
                  {d.perks.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </section>
      {stage === 1 && <UpgradeShop />}
      {stage >= 2 && <OpenStore />}
      {stage >= 3 && <Transfer />}
      {g.snap.stores.length > 1 && <StoresCompare />}
    </div>
  )
}

function Conds({ conds }: { conds: Cond[] }) {
  return (
    <ul className="conds">
      {conds.map((c) => (
        <li key={c.label} className={c.ok ? 'ok' : ''}>
          <div className="row between">
            <span>
              {c.ok ? '✅' : '⏳'} {c.label}
            </span>
            <span className="muted small">
              {c.have} / {c.need}
            </span>
          </div>
          <div className="progress">
            <div style={{ width: `${c.progress * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function UpgradeShop() {
  const g = useGame()
  const chk = canUpgradeToShop(g)
  return (
    <section className="card">
      <h3>🏪 Перестроить ларёк в магазин</h3>
      <p>
        Зачем: ларёк упирается в маленький склад и ассортимент. Магазин даёт продукты на каждый день (хлеб, молоко, яйца…), почти вдвое больше покупателей и заказ по
        прогнозу. Но и расходы растут: аренда 1 500 ₽ и продавец 2 000 ₽ каждый день — без запаса товара магазин уйдёт в минус.
      </p>
      <Conds conds={chk.conds} />
      <div className="row between wrap gap">
        <span>
          Стоимость перестройки: <b>{rub(chk.cost)}</b> (из кассы, в результат не входит — это капвложение)
        </span>
        <button className="btn primary lg" disabled={!chk.ok || g.snap.cash < chk.cost} onClick={() => act((gg) => gg.upgradeToShop(), '🏪 Ларёк стал магазином! Закажите новые товары.')}>
          Перестроить за {rub(chk.cost)}
        </button>
      </div>
    </section>
  )
}

function OpenStore() {
  const g = useGame()
  const chk = canOpenStore(g)
  const locs = freeLocations(g)
  const full = g.snap.stores.length >= UPGRADE_CHAIN.maxStores
  return (
    <section className="card">
      <h3>{g.snap.stage === 2 ? '🏬 Стать торговой сетью: открыть вторую точку' : '🏬 Открыть ещё одну точку'}</h3>
      {g.snap.stage === 2 && (
        <p>
          Зачем: у каждой локации свой спрос (вокзалу нужны вода и кофе, спальному району — хлеб и молоко), сеть получает скидку поставщика 5% и новые товары. Прогноз
          спроса учится отдельно для каждой точки. Риск: аренда и зарплата в каждой новой точке.
        </p>
      )}
      <Conds conds={chk.conds} />
      {!full && (
        <div className="locs">
          {locs.map((l) => (
            <div key={l.id} className="loc">
              <div className="loc-emoji">{l.emoji}</div>
              <div className="grow">
                <b>{l.name}</b>
                <div className="muted small">{l.description}</div>
                <div className="small">
                  Трафик ×{l.traffic.toLocaleString('ru-RU')} · аренда {rub(l.rent)}/день · зарплата {rub(STAGES[3].salary)}/день
                </div>
              </div>
              <button
                className="btn primary"
                disabled={!chk.ok}
                onClick={() => {
                  const op = act((gg) => gg.openStore(l.id), `🏬 Открыта точка «${l.name}»`)
                  if (op?.storeId) useStore.setState({ storeId: op.storeId, tab: 'shop' })
                }}
              >
                Открыть за {rub(chk.cost)}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Transfer() {
  const g = useGame()
  const [from, setFrom] = useState(g.snap.stores[0].id)
  const [to, setTo] = useState(g.snap.stores[1]?.id ?? g.snap.stores[0].id)
  const [pid, setPid] = useState(g.products()[0].id)
  const [qty, setQty] = useState(10)
  return (
    <section className="card">
      <h3>🔁 Перемещение товара между точками</h3>
      <p className="muted">Товар переезжает со своей себестоимостью. Логистика — 100 ₽ за рейс.</p>
      <div className="row gap wrap">
        <select className="inp" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Откуда">
          {g.snap.stores.map((s) => (
            <option key={s.id} value={s.id}>
              из: {s.name}
            </option>
          ))}
        </select>
        <select className="inp" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Куда">
          {g.snap.stores.map((s) => (
            <option key={s.id} value={s.id}>
              в: {s.name}
            </option>
          ))}
        </select>
        <select className="inp" value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Товар">
          {g.products().map((p) => (
            <option key={p.id} value={p.id}>
              {p.emoji} {p.name} (есть {g.qty(from, p.id)})
            </option>
          ))}
        </select>
        <input className="inp num" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value))))} aria-label="Количество" />
        <button className="btn" onClick={() => act((gg) => gg.transfer(from, to, pid, qty), 'Товар перемещён')}>
          Переместить
        </button>
      </div>
    </section>
  )
}

function StoresCompare() {
  const g = useGame()
  const from = g.day - 7
  return (
    <section className="card">
      <h3>📍 Точки сети — последние 7 дней</h3>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Точка</th>
              <th className="r">Открыта</th>
              <th className="r">Выручка</th>
              <th className="r">Опер. прибыль</th>
              <th className="r">Покупатели</th>
              <th className="r">Ушли ни с чем</th>
              <th className="r">Склад</th>
            </tr>
          </thead>
          <tbody>
            {g.snap.stores.map((s) => {
              const ds = g.world.daily.filter((d) => d.storeId === s.id && d.day >= from)
              const rev = ds.reduce((a, d) => a + d.revenue, 0)
              const pr = ds.reduce((a, d) => a + operatingProfit(d), 0)
              return (
                <tr key={s.id}>
                  <td>
                    {LOCATION[s.profile]?.emoji} {s.name}
                  </td>
                  <td className="r">день {s.openedDay}</td>
                  <td className="r">{rub(rev)}</td>
                  <td className={`r ${pr < 0 ? 'neg' : 'pos'}`}>{rub(pr)}</td>
                  <td className="r">{ds.reduce((a, d) => a + d.customers, 0)}</td>
                  <td className="r">{ds.reduce((a, d) => a + d.missedCustomers, 0)}</td>
                  <td className="r">
                    {g.units(s.id)}/{s.capacity}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
