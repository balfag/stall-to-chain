import { useMemo, useState } from 'react'
import { LOCATION, PRODUCT, wholesale } from '../engine/catalog'
import type { Game } from '../engine/game'
import { clockLabel, rub, toKopecks } from '../engine/money'
import type { Op, StoreInfo } from '../engine/types'
import { act, goJournal, openOp, useGame, useStore } from '../store'
import { useThrottledRev } from './hooks'
import { itemsLabel, OP_TYPES } from './meta'

export function StoreSwitcher() {
  const g = useGame()
  const storeId = useStore((s) => s.storeId)
  if (g.snap.stores.length < 2) return null
  return (
    <div className="store-switch">
      {g.snap.stores.map((s) => (
        <button key={s.id} className={s.id === storeId ? 'on' : ''} onClick={() => useStore.setState({ storeId: s.id, visuals: [] })}>
          {LOCATION[s.profile]?.emoji} {s.name}
          <small>{g.units(s.id)} шт</small>
        </button>
      ))}
    </div>
  )
}

export function ShopTab() {
  const g = useGame()
  const storeId = useStore((s) => s.storeId)
  const store = g.snap.stores.find((s) => s.id === storeId) ?? g.snap.stores[0]
  const [order, setOrder] = useState<Record<string, number>>({})
  return (
    <div className="shop-layout">
      <div className="col-main">
        <StoreSwitcher />
        <Scene g={g} store={store} onTile={(pid) => setOrder((o) => ({ ...o, [pid]: (o[pid] ?? 0) + 10 }))} />
        <OrderPanel g={g} store={store} order={order} setOrder={setOrder} />
      </div>
      <div className="col-side">
        <Quests g={g} />
        <OwnerPanel g={g} />
        <RecentOps g={g} storeId={store.id} />
      </div>
    </div>
  )
}

function skyColor(minute: number) {
  if (minute < 60) return 'linear-gradient(#ffd7a8, #ffeccf)'
  if (minute < 600) return 'linear-gradient(#8ccfff, #d8f0ff)'
  if (minute < 720) return 'linear-gradient(#ffb27a, #ffe0b8)'
  return 'linear-gradient(#2b2d5c, #6a5a8e)'
}

function Scene({ g, store, onTile }: { g: Game; store: StoreInfo; onTile: (pid: string) => void }) {
  const visuals = useStore((s) => s.visuals)
  const minute = g.world.clock.minute
  const loc = LOCATION[store.profile]
  const kiosk = store.type === 'kiosk'
  const units = g.units(store.id)
  const sunX = (minute / 840) * 100
  return (
    <div className="scene" style={{ background: skyColor(minute) }}>
      <div className="sun" style={{ left: `${sunX}%`, top: `${18 + Math.abs(sunX - 50) * 0.5}%` }}>
        {minute > 720 ? '🌙' : '☀️'}
      </div>
      <div className="bg-city">{kiosk ? '🌳🏠🌳🏢🌳' : loc?.id === 'station' ? '🚉🚆🏢🏢' : loc?.id === 'office' ? '🏢🏢🏙️🏢' : '🏠🌳🏘️🌳🏠'}</div>
      <div className={`building ${kiosk ? 'kiosk' : 'shop'}`}>
        <div className="awning" />
        <div className="sign">
          {kiosk ? '🛖' : '🏪'} {store.name}
        </div>
        <div className="shelves">
          {g.products().map((p) => {
            const q = g.qty(store.id, p.id)
            const fc = g.forecast(store.id, p.id)
            const cover = fc > 0 ? q / fc : 9
            const lvl = q === 0 ? 'empty' : cover < 1 ? 'low' : cover < 2 ? 'mid' : 'ok'
            return (
              <button key={p.id} className={`tile ${lvl}`} onClick={() => onTile(p.id)} title={`${p.name}: ${q} шт, прогноз ${fc.toFixed(1)}/день. Клик — +10 в заказ`}>
                <span className="tile-emoji">{p.emoji}</span>
                <span className="tile-qty">{q === 0 ? 'нет' : q}</span>
                <span className="tile-bar">
                  <i style={{ width: `${Math.min(100, (cover / 3) * 100)}%` }} />
                </span>
              </button>
            )
          })}
        </div>
        <div className="counter">
          <span>🧾</span> Склад {units}/{store.capacity} шт · {clockLabel(minute)}
        </div>
      </div>
      <div className="street">
        {visuals.map((v) => (
          <div key={v.id} className={`walker ${v.kind}`} style={{ bottom: `${6 + v.lane * 9}%` }}>
            <div className="bubble">{v.text}</div>
            <div className="who">{v.emoji}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function OrderPanel({ g, store, order, setOrder }: { g: Game; store: StoreInfo; order: Record<string, number>; setOrder: (o: Record<string, number>) => void }) {
  const products = g.products()
  const items = products.map((p) => ({ p, qty: Math.max(0, Math.floor(order[p.id] ?? 0)), cost: wholesale(p.id, g.snap.stage) }))
  const totalQty = items.reduce((a, i) => a + i.qty, 0)
  const goods = items.reduce((a, i) => a + i.qty * i.cost, 0)
  const cost = totalQty ? goods + store.fee : 0
  const free = store.capacity - g.units(store.id)
  const lackMoney = cost > g.snap.cash
  const lackSpace = totalQty > free
  const fill = (days: number) => {
    const o: Record<string, number> = {}
    for (const p of products) {
      const need = Math.ceil(g.forecast(store.id, p.id) * days - g.qty(store.id, p.id))
      if (need > 0) o[p.id] = need
    }
    setOrder(o)
  }
  const submit = () => {
    const r = act(
      (gg) => gg.purchase(store.id, items.filter((i) => i.qty > 0).map((i) => ({ productId: i.p.id, qty: i.qty }))),
      (op) => `Поставка принята: +${totalQty} шт, ${rub(op.cashDelta)}`,
    )
    if (r) setOrder({})
  }
  return (
    <section className="card">
      <div className="card-head">
        <h3>🚚 Заказ поставщику — «{store.name}»</h3>
        <div className="row gap">
          <button className="btn sm" onClick={() => fill(2)} title="Заполнить: прогноз спроса × 2 дня − остаток">
            🧠 По прогнозу на 2 дня
          </button>
          <button className="btn sm ghost" onClick={() => setOrder({})}>
            Очистить
          </button>
        </div>
      </div>
      <div className="order-grid">
        {items.map(({ p, qty, cost: c }) => (
          <div key={p.id} className={`order-row ${qty ? 'has' : ''}`}>
            <span className="o-name">
              {p.emoji} {p.name}
            </span>
            <span className="o-meta">
              в наличии <b>{g.qty(store.id, p.id)}</b> · прогноз {g.forecast(store.id, p.id).toFixed(1)}/д · опт {rub(c)}
            </span>
            <span className="o-input">
              <button onClick={() => setOrder({ ...order, [p.id]: Math.max(0, qty - 10) })}>−</button>
              <input type="number" min={0} value={qty || ''} placeholder="0" onChange={(e) => setOrder({ ...order, [p.id]: Number(e.target.value) })} />
              <button onClick={() => setOrder({ ...order, [p.id]: qty + 10 })}>+</button>
            </span>
          </div>
        ))}
      </div>
      <div className="order-total">
        <div>
          <div>
            Товар: <b>{rub(goods)}</b> + доставка {rub(totalQty ? store.fee : 0)} = <b className="big">{rub(cost)}</b>
          </div>
          <div className="muted">
            {totalQty} шт · свободно на складе {free} шт · касса после заказа: {rub(g.snap.cash - cost)}
          </div>
          {lackMoney && (
            <div className="warn">
              ⚠️ Не хватает {rub(cost - g.snap.cash)}. Заказ не будет проведён: ни деньги, ни остатки не изменятся. Уменьшите партию или дождитесь выручки.
            </div>
          )}
          {lackSpace && <div className="warn">⚠️ Не поместится: заказ {totalQty} шт, свободно {free} шт.</div>}
        </div>
        <button className="btn primary lg" disabled={!totalQty || lackMoney || lackSpace} onClick={submit}>
          Принять поставку
        </button>
      </div>
    </section>
  )
}

function OwnerPanel({ g }: { g: Game }) {
  const [v, setV] = useState('1000')
  const k = toKopecks(v)
  return (
    <section className="card owner-card">
      <h3>💼 Деньги владельца</h3>
      <div className="owner-split">
        <div>
          <div className="muted">Касса бизнеса</div>
          <b>{rub(g.snap.cash)}</b>
        </div>
        <div className="arrow">⇄</div>
        <div>
          <div className="muted">Забрано себе</div>
          <b className="owner-c">{rub(g.snap.owner)}</b>
        </div>
      </div>
      <div className="row gap">
        <input className="inp" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} aria-label="Сумма, ₽" />
        <span>₽</span>
        <button className="btn" disabled={k <= 0 || k > g.snap.cash} onClick={() => act((gg) => gg.withdraw(k), `Вы забрали себе ${rub(k)}`)}>
          Забрать
        </button>
        <button className="btn ghost" disabled={k <= 0 || k > g.snap.owner} onClick={() => act((gg) => gg.invest(k), `Вложено в кассу ${rub(k)}`)}>
          Вложить
        </button>
      </div>
      <p className="hint">Изъятие — это перевод из кассы в ваш кошелёк, а не расход: на результат магазина оно не влияет, но денег на закупки становится меньше.</p>
    </section>
  )
}

function Quests({ g }: { g: Game }) {
  const rev = useThrottledRev(1500)
  const reconciled = typeof localStorage !== 'undefined' && localStorage.getItem('reconciled') === '1'
  const q = useMemo(() => {
    const has = (f: (o: Op) => boolean) => g.ops.some(f)
    return [
      { t: 'Примите первую поставку', ok: has((o) => o.type === 'purchase'), tab: 'shop' },
      { t: 'Дождитесь первой продажи (▶)', ok: g.salesCount > 0, tab: 'shop' },
      { t: 'Настройте правило автозаказа', ok: g.world.rules.length > 0, tab: 'auto' },
      { t: 'Промотайте несколько дней (⏩)', ok: has((o) => o.batch !== undefined), tab: 'shop' },
      { t: 'Заберите часть денег себе', ok: has((o) => o.type === 'withdraw'), tab: 'shop' },
      { t: 'Сверьте итоги с журналом', ok: reconciled, tab: 'reports' },
      { t: 'Посмотрите, чему научился прогноз', ok: g.world.adapt.products.s1 && Object.values(g.world.adapt.products.s1).some((p) => p.n >= 5), tab: 'adapt' },
      { t: 'Расширьте ларёк до магазина', ok: g.snap.stage >= 2, tab: 'growth' },
      { t: 'Откройте вторую точку — станьте сетью', ok: g.snap.stage >= 3, tab: 'growth' },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, reconciled])
  const done = q.filter((x) => x.ok).length
  return (
    <section className="card quests">
      <h3>
        🎯 Задачи <small className="muted">{done}/{q.length}</small>
      </h3>
      <ol>
        {q.map((x) => (
          <li key={x.t} className={x.ok ? 'done' : ''} onClick={() => useStore.setState({ tab: x.tab as never })}>
            <span>{x.ok ? '✅' : '⬜'}</span> {x.t}
          </li>
        ))}
      </ol>
    </section>
  )
}

function RecentOps({ g, storeId }: { g: Game; storeId: string }) {
  const recent: Op[] = []
  for (let i = g.ops.length - 1; i >= 0 && recent.length < 10; i--) {
    const o = g.ops[i]
    if (o.storeId === storeId || o.storeId === null) recent.push(o)
  }
  return (
    <section className="card">
      <div className="card-head">
        <h3>📒 Последние операции</h3>
        <button className="btn sm ghost" onClick={() => goJournal(null)}>
          Весь журнал →
        </button>
      </div>
      <ul className="feed">
        {recent.map((o) => {
          const t = OP_TYPES[o.type]
          return (
            <li key={o.seq} onClick={() => openOp(o.seq)} title="Подробности: как операция изменила остатки и деньги">
              <span className={`badge ${t.cls}`}>
                {t.emoji} {t.label}
              </span>
              <span className="feed-main">
                <span className="feed-items">{itemsLabel(o) || o.note}</span>
                <span className="muted small">
                  д{o.day} {clockLabel(o.minute)} · касса → {rub(o.cashAfter)}
                  {o.lines.length > 0 && ' · остаток ' + o.lines.filter((l) => l.storeId === storeId).map((l) => `${PRODUCT[l.productId].emoji}${l.stockAfter}`).join(' ')}
                </span>
              </span>
              <span className={`amt ${o.cashDelta > 0 ? 'pos' : o.cashDelta < 0 ? 'neg' : ''}`}>{o.cashDelta ? rub(o.cashDelta, { sign: true }) : '—'}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
