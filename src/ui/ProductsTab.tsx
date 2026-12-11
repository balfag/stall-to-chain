import type { ColumnDef } from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { PRODUCT, priceFactor, wholesale } from '../engine/catalog'
import { rub, toKopecks } from '../engine/money'
import { act, goJournal, useGame } from '../store'
import { useThrottledRev } from './hooks'
import { VirtualTable } from './VirtualTable'

interface Row {
  key: string
  storeId: string
  store: string
  pid: string
  name: string
  emoji: string
  category: string
  qty: number
  avg: number
  price: number
  cost: number
  margin: number
  forecast: number
  cover: number
  sold7: number
  missed7: number
  revenue7: number
}

export function ProductsTab() {
  const g = useGame()
  const rev = useThrottledRev(1000)
  const [q, setQ] = useState('')
  const [store, setStore] = useState(g.snap.stores.length > 1 ? 'all' : g.snap.stores[0].id)
  const [cat, setCat] = useState('all')
  const [status, setStatus] = useState('all')

  const all = useMemo<Row[]>(() => {
    const out: Row[] = []
    const from = g.day - 7
    for (const s of g.snap.stores) {
      const days = g.world.daily.filter((d) => d.storeId === s.id && d.day >= from)
      for (const p of g.products()) {
        const qty = g.qty(s.id, p.id)
        const price = g.price(s.id, p.id)
        const cost = wholesale(p.id, g.snap.stage)
        const fc = g.forecast(s.id, p.id)
        const sold7 = days.reduce((a, d) => a + (d.sold[p.id] ?? 0), 0)
        out.push({
          key: s.id + p.id,
          storeId: s.id,
          store: s.name,
          pid: p.id,
          name: p.name,
          emoji: p.emoji,
          category: p.category,
          qty,
          avg: g.avgCost(s.id, p.id),
          price,
          cost,
          margin: (price - cost) / price,
          forecast: fc,
          cover: fc > 0 ? qty / fc : Infinity,
          sold7,
          missed7: days.reduce((a, d) => a + (d.missed[p.id] ?? 0), 0),
          revenue7: sold7 * price,
        })
      }
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev])

  const rows = useMemo(() => {
    const n = q.trim().toLowerCase()
    return all.filter(
      (r) =>
        (store === 'all' || r.storeId === store) &&
        (cat === 'all' || r.category === cat) &&
        (status === 'all' || (status === 'out' && r.qty === 0) || (status === 'low' && r.cover < 1.5) || (status === 'missed' && r.missed7 > 0) || (status === 'ok' && r.cover >= 1.5)) &&
        (!n || `${r.name} ${r.category} ${r.store}`.toLowerCase().includes(n)),
    )
  }, [all, q, store, cat, status])

  const columns = useMemo<ColumnDef<Row, any>[]>(
    () => [
      {
        id: 'name',
        header: 'Товар',
        accessorKey: 'name',
        cell: (c) => (
          <span>
            {c.row.original.emoji} {c.row.original.name}
          </span>
        ),
        meta: { width: 'minmax(150px,1.6fr)' },
      },
      { id: 'store', header: 'Точка', accessorKey: 'store', meta: { width: '130px', hideNarrow: true } },
      { id: 'category', header: 'Категория', accessorKey: 'category', meta: { width: '110px', hideNarrow: true } },
      {
        id: 'qty',
        header: 'Остаток',
        accessorKey: 'qty',
        cell: (c) => {
          const r = c.row.original
          return <b className={r.qty === 0 ? 'neg' : r.cover < 1 ? 'warn-c' : ''}>{r.qty}</b>
        },
        meta: { width: '80px', align: 'right' },
      },
      { id: 'avg', header: 'Себест.', accessorKey: 'avg', cell: (c) => (c.row.original.qty ? rub(Math.round(c.getValue())) : '—'), meta: { width: '90px', align: 'right', hideNarrow: true } },
      { id: 'cost', header: 'Опт', accessorKey: 'cost', cell: (c) => rub(c.getValue()), meta: { width: '80px', align: 'right', hideNarrow: true } },
      { id: 'price', header: 'Цена', accessorKey: 'price', cell: (c) => <PriceCell storeId={c.row.original.storeId} pid={c.row.original.pid} price={c.getValue()} />, meta: { width: '110px', align: 'right' } },
      { id: 'margin', header: 'Наценка', accessorKey: 'margin', cell: (c) => `${Math.round(c.getValue() * 100)}%`, meta: { width: '80px', align: 'right', hideNarrow: true } },
      { id: 'forecast', header: 'Прогноз/д', accessorKey: 'forecast', cell: (c) => (c.getValue() as number).toFixed(1), meta: { width: '90px', align: 'right' } },
      {
        id: 'cover',
        header: 'Хватит на',
        accessorKey: 'cover',
        cell: (c) => {
          const v = c.getValue() as number
          return <span className={v < 1 ? 'neg' : v < 2 ? 'warn-c' : 'pos'}>{Number.isFinite(v) ? `${v.toFixed(1)} д` : '∞'}</span>
        },
        meta: { width: '90px', align: 'right' },
      },
      { id: 'sold7', header: 'Продано 7д', accessorKey: 'sold7', meta: { width: '90px', align: 'right', hideNarrow: true } },
      { id: 'missed7', header: 'Упущено 7д', accessorKey: 'missed7', cell: (c) => <span className={c.getValue() ? 'neg' : 'muted'}>{c.getValue()}</span>, meta: { width: '95px', align: 'right', hideNarrow: true } },
      {
        id: 'act',
        header: '',
        enableSorting: false,
        cell: (c) => (
          <span className="row gap nowrap">
            <button
              className="btn xs"
              title="Сразу заказать 20 шт"
              onClick={(e) => {
                e.stopPropagation()
                act((gg) => gg.purchase(c.row.original.storeId, [{ productId: c.row.original.pid, qty: 20 }]), `Поставка: ${c.row.original.emoji} +20 шт`)
              }}
            >
              +20
            </button>
            <button className="btn xs ghost" title="Операции по товару" onClick={() => goJournal(null)}>
              📒
            </button>
          </span>
        ),
        meta: { width: '96px' },
      },
    ],
    [],
  )

  const totQty = rows.reduce((a, r) => a + r.qty, 0)
  const totValue = rows.reduce((a, r) => a + r.qty * r.avg, 0)
  const cats = [...new Set(Object.values(PRODUCT).map((p) => p.category))]

  return (
    <section className="card">
      <div className="card-head">
        <h3>📦 Товары, остатки и цены</h3>
        <span className="muted">Цену можно изменить прямо в таблице. Спрос реагирует на цену: дороже эталона — покупают меньше.</span>
      </div>
      <div className="filters">
        <input className="inp grow" placeholder="🔍 Поиск товара…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="inp" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Точка">
          <option value="all">Все точки</option>
          {g.snap.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Категория">
          <option value="all">Все категории</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="inp" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Статус">
          <option value="all">Любой остаток</option>
          <option value="out">Нет в наличии</option>
          <option value="low">Заканчивается (&lt; 1,5 дня)</option>
          <option value="ok">Запас в норме</option>
          <option value="missed">Был упущенный спрос</option>
        </select>
      </div>
      <VirtualTable
        data={rows}
        columns={columns}
        height="min(60vh, 600px)"
        rowHeight={42}
        footer={
          <div className="foot-grid">
            <span>
              Позиций: <b>{rows.length}</b>
            </span>
            <span>
              Остаток: <b>{totQty} шт</b>
            </span>
            <span>Товар на складе по себестоимости: {rub(Math.round(totValue))}</span>
          </div>
        }
      />
    </section>
  )
}

function PriceCell({ storeId, pid, price }: { storeId: string; pid: string; price: number }) {
  const [v, setV] = useState<string | null>(null)
  const commit = () => {
    if (v === null) return
    const k = toKopecks(v)
    setV(null)
    if (k > 0 && k !== price) act((g) => g.setPrice(storeId, pid, k), `Новая цена: ${rub(k)} (спрос ×${priceFactor(pid, k).toFixed(2)} от эталона)`)
  }
  return (
    <input
      className="inp price-inp"
      value={v ?? (price / 100).toString()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      title={`Эталонная цена ${rub(PRODUCT[pid].price)}`}
      aria-label="Цена, ₽"
    />
  )
}
