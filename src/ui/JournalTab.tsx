import type { ColumnDef } from '@tanstack/react-table'
import { useEffect, useMemo, useState } from 'react'
import { PRODUCT } from '../engine/catalog'
import { clockLabel, rub } from '../engine/money'
import type { Op, OpType } from '../engine/types'
import { openOp, useGame, useStore } from '../store'
import { useThrottledRev } from './hooks'
import { itemsLabel, OP_TYPES, searchText, SOURCES } from './meta'
import { VirtualTable } from './VirtualTable'

const TYPE_ORDER: OpType[] = ['sale', 'missed', 'purchase', 'rejected', 'expense', 'withdraw', 'invest', 'price', 'transfer', 'upgrade', 'open_store', 'capital']

export function JournalTab() {
  const g = useGame()
  const rev = useThrottledRev(1000)
  const preset = useStore((s) => s.journalPreset)
  const [q, setQ] = useState('')
  const [types, setTypes] = useState<Set<OpType>>(new Set())
  const [store, setStore] = useState('all')
  const [source, setSource] = useState('all')
  const [product, setProduct] = useState('all')
  const [dayFrom, setDayFrom] = useState('')
  const [dayTo, setDayTo] = useState('')
  const [ruleId, setRuleId] = useState('')

  useEffect(() => {
    if (!preset) return
    if (preset.day) {
      setDayFrom(String(preset.day))
      setDayTo(String(preset.day))
    }
    if (preset.ruleId) {
      setRuleId(preset.ruleId)
      setSource('auto')
    }
    if (preset.type) setTypes(new Set([preset.type as OpType]))
    useStore.setState({ journalPreset: null })
  }, [preset])

  const storeName = (id: string | null) => (id ? g.snap.stores.find((s) => s.id === id)?.name ?? id : 'Вся сеть')

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const df = dayFrom ? Number(dayFrom) : -Infinity
    const dt = dayTo ? Number(dayTo) : Infinity
    const out: Op[] = []
    // новые сверху
    for (let i = g.ops.length - 1; i >= 0; i--) {
      const o = g.ops[i]
      if (o.day < df || o.day > dt) continue
      if (types.size && !types.has(o.type)) continue
      if (store !== 'all' && o.storeId !== store) continue
      if (source !== 'all') {
        if (source === 'generated' ? o.batch === undefined : o.source !== source) continue
      }
      if (ruleId && o.ruleId !== ruleId) continue
      if (product !== 'all' && !o.lines.some((l) => l.productId === product) && !o.missed?.some((m) => m.productId === product)) continue
      if (needle && !searchText(o, storeName).includes(needle)) continue
      out.push(o)
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, q, types, store, source, product, dayFrom, dayTo, ruleId])

  const totals = useMemo(() => {
    let cash = 0
    let rev2 = 0
    let spend = 0
    let inQ = 0
    let outQ = 0
    let owner = 0
    let missed = 0
    for (const o of rows) {
      cash += o.cashDelta
      owner += o.ownerDelta
      if (o.type === 'sale') rev2 += o.cashDelta
      else if (o.cashDelta < 0 && o.type !== 'withdraw') spend -= o.cashDelta
      for (const l of o.lines) {
        if (product !== 'all' && l.productId !== product) continue
        if (l.qty > 0) inQ += l.qty
        else outQ -= l.qty
      }
      if (o.missed) for (const m of o.missed) if (product === 'all' || m.productId === product) missed += m.qty
    }
    return { cash, rev: rev2, spend, inQ, outQ, owner, missed }
  }, [rows, product])

  const columns = useMemo<ColumnDef<Op, any>[]>(
    () => [
      { id: 'seq', header: '№', accessorKey: 'seq', meta: { width: '70px' } },
      { id: 'time', header: 'День, время', accessorFn: (o) => o.day * 10000 + o.minute, cell: (c) => `д${c.row.original.day} ${clockLabel(c.row.original.minute)}`, meta: { width: '100px' } },
      {
        id: 'type',
        header: 'Тип',
        accessorFn: (o) => OP_TYPES[o.type].label,
        cell: (c) => {
          const t = OP_TYPES[c.row.original.type]
          return (
            <span className={`badge ${t.cls}`}>
              {t.emoji} {t.label}
            </span>
          )
        },
        meta: { width: '130px' },
      },
      { id: 'store', header: 'Точка', accessorFn: (o) => storeName(o.storeId), meta: { width: '140px', hideNarrow: true } },
      {
        id: 'items',
        header: 'Товары / описание',
        enableSorting: false,
        accessorFn: (o) => itemsLabel(o),
        cell: (c) => {
          const o = c.row.original
          const it = itemsLabel(o)
          return (
            <span className="ellipsis" title={o.note}>
              {it}
              {o.missed && <span className="neg"> · нет {o.missed.map((m) => PRODUCT[m.productId].emoji).join('')}</span>}
              {!it && <span className="muted">{o.note}</span>}
            </span>
          )
        },
        meta: { width: 'minmax(180px, 2fr)' },
      },
      { id: 'qty', header: 'Шт', accessorFn: (o) => o.lines.reduce((a, l) => a + (l.storeId === o.storeId ? l.qty : 0), 0), cell: (c) => fmtQty(c.getValue()), meta: { width: '60px', align: 'right' } },
      {
        id: 'cash',
        header: 'Касса ±',
        accessorKey: 'cashDelta',
        cell: (c) => {
          const v = c.getValue() as number
          return <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted'}>{v ? rub(v, { sign: true }) : '—'}</span>
        },
        meta: { width: '110px', align: 'right' },
      },
      { id: 'after', header: 'Касса после', accessorKey: 'cashAfter', cell: (c) => rub(c.getValue()), meta: { width: '120px', align: 'right', hideNarrow: true } },
      {
        id: 'owner',
        header: 'Владелец ±',
        accessorKey: 'ownerDelta',
        cell: (c) => {
          const v = c.getValue() as number
          return v ? <span className="owner-c">{rub(v, { sign: true })}</span> : <span className="muted">—</span>
        },
        meta: { width: '100px', align: 'right', hideNarrow: true },
      },
      {
        id: 'source',
        header: 'Источник',
        accessorFn: (o) => (o.batch !== undefined ? SOURCES.generated : SOURCES[o.source]),
        meta: { width: '120px', hideNarrow: true },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g],
  )

  const toggleType = (t: OpType) => {
    const n = new Set(types)
    if (n.has(t)) n.delete(t)
    else n.add(t)
    setTypes(n)
  }
  const reset = () => {
    setQ('')
    setTypes(new Set())
    setStore('all')
    setSource('all')
    setProduct('all')
    setDayFrom('')
    setDayTo('')
    setRuleId('')
  }
  const filtered = rows.length !== g.ops.length

  return (
    <section className="card">
      <div className="card-head">
        <h3>📒 Журнал операций</h3>
        <span className="muted">Источник истины: остатки и деньги считаются из этих записей. Клик по строке — подробности.</span>
      </div>
      <div className="filters">
        <input className="inp grow" placeholder="🔍 Поиск: товар, примечание, №операции…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="inp" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Точка">
          <option value="all">Все точки</option>
          {g.snap.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select className="inp" value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Товар">
          <option value="all">Все товары</option>
          {Object.values(PRODUCT).map((p) => (
            <option key={p.id} value={p.id}>
              {p.emoji} {p.name}
            </option>
          ))}
        </select>
        <select className="inp" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Источник">
          <option value="all">Любой источник</option>
          {Object.entries(SOURCES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <span className="row gap nowrap">
          День
          <input className="inp num" type="number" placeholder="с" value={dayFrom} onChange={(e) => setDayFrom(e.target.value)} />
          <input className="inp num" type="number" placeholder="по" value={dayTo} onChange={(e) => setDayTo(e.target.value)} />
        </span>
        {ruleId && (
          <span className="chip on" onClick={() => setRuleId('')}>
            🤖 правило {g.world.rules.find((r) => r.id === ruleId)?.name ?? ruleId} ✕
          </span>
        )}
      </div>
      <div className="chips">
        {TYPE_ORDER.map((t) => (
          <button key={t} className={`chip ${types.has(t) ? 'on' : ''}`} onClick={() => toggleType(t)} title={OP_TYPES[t].hint}>
            {OP_TYPES[t].emoji} {OP_TYPES[t].label}
          </button>
        ))}
        {filtered && (
          <button className="chip reset" onClick={reset}>
            Сбросить фильтры
          </button>
        )}
      </div>
      <VirtualTable
        data={rows}
        columns={columns}
        height="min(62vh, 640px)"
        onRowClick={(o) => openOp(o.seq)}
        rowClass={(o) => (o.source === 'auto' ? 'row-auto' : o.type === 'rejected' ? 'row-reject' : '')}
        empty="Под фильтр не попала ни одна операция"
        footer={
          <div className="foot-grid">
            <span>
              Показано <b>{rows.length.toLocaleString('ru-RU')}</b> из {g.ops.length.toLocaleString('ru-RU')}
            </span>
            <span title="Сумма изменений кассы по отфильтрованным записям">
              Σ касса: <b className={totals.cash >= 0 ? 'pos' : 'neg'}>{rub(totals.cash, { sign: true })}</b>
            </span>
            <span>
              выручка {rub(totals.rev)} · выплаты {rub(totals.spend)}
            </span>
            <span>
              шт: +{totals.inQ} / −{totals.outQ}
              {totals.missed ? ` · упущено ${totals.missed}` : ''}
            </span>
            {totals.owner !== 0 && <span className="owner-c">владелец {rub(totals.owner, { sign: true })}</span>}
            {!filtered && (
              <span className={totals.cash === g.snap.cash ? 'pos' : 'neg'}>
                {totals.cash === g.snap.cash ? '✅ Σ всех записей = касса' : `❌ Σ записей ≠ касса (${rub(g.snap.cash)})`}
              </span>
            )}
          </div>
        }
      />
    </section>
  )
}

const fmtQty = (v: number) => (v > 0 ? <span className="pos">+{v}</span> : v < 0 ? <span className="neg">{v}</span> : <span className="muted">—</span>)
