// Журнал операций — источник истины. Snapshot (касса, кошелёк владельца, остатки,
// цены, точки, этап) — это свёртка журнала. applyOp — единственное место,
// где меняются эти значения.
import type { Op, Snapshot, StockItem } from './types'

export class LedgerError extends Error {}

export function emptySnapshot(): Snapshot {
  return { lastSeq: 0, cash: 0, owner: 0, stage: 1, stageSinceDay: 1, stores: [], stock: {}, prices: {} }
}

export function stockOf(s: Snapshot, storeId: string, productId: string): StockItem {
  let st = s.stock[storeId]
  if (!st) st = s.stock[storeId] = {}
  let it = st[productId]
  if (!it) it = st[productId] = { qty: 0, avg: 0 }
  return it
}

/**
 * Применяет операцию к снимку. Если stamp=true — проставляет в операцию
 * cashAfter/ownerAfter/stockAfter (при первичной записи). При пересчёте с нуля
 * (stamp=false) поля не трогаются — их потом сравнивает сверка.
 */
export function applyOp(s: Snapshot, op: Op, stamp: boolean): void {
  if (op.seq !== s.lastSeq + 1) throw new LedgerError(`Нарушен порядок журнала: ожидалась №${s.lastSeq + 1}, пришла №${op.seq}`)

  for (const line of op.lines) {
    const it = stockOf(s, line.storeId, line.productId)
    if (line.qty > 0) {
      // приход: пересчёт средней себестоимости
      const unitCost = op.type === 'transfer' ? (line.cogs ?? 0) / line.qty : line.price
      const total = it.qty * it.avg + line.qty * unitCost
      it.qty += line.qty
      it.avg = it.qty > 0 ? total / it.qty : 0
    } else if (line.qty < 0) {
      if (it.qty + line.qty < 0) {
        throw new LedgerError(`Нельзя списать ${-line.qty} шт «${line.productId}»: в наличии ${it.qty}`)
      }
      it.qty += line.qty
      if (it.qty === 0) it.avg = 0
    }
    if (stamp) line.stockAfter = it.qty
  }

  s.cash += op.cashDelta
  s.owner += op.ownerDelta

  const d = op.data
  if (d) {
    switch (d.kind) {
      case 'price': {
        if (!op.storeId) throw new LedgerError('Смена цены без магазина')
        ;(s.prices[op.storeId] ??= {})[d.productId] = d.to
        break
      }
      case 'open_store': {
        const isFirst = s.stores.length === 0
        s.stores.push({ ...d.store })
        s.stock[d.store.id] ??= {}
        s.prices[d.store.id] ??= {}
        if (!isFirst && s.stage < 3) {
          s.stage = 3
          s.stageSinceDay = op.day
        }
        break
      }
      case 'upgrade': {
        const st = s.stores.find((x) => x.id === d.storeId)
        if (!st) throw new LedgerError('Нет точки для расширения')
        st.type = 'shop'
        st.capacity = d.capacity
        st.traffic = d.traffic
        st.rent = d.rent
        st.salary = d.salary
        st.fee = d.fee
        s.stage = d.toStage
        s.stageSinceDay = op.day
        break
      }
    }
  }
  s.lastSeq = op.seq
  if (stamp) {
    op.cashAfter = s.cash
    op.ownerAfter = s.owner
  }
}

/** Полный пересчёт снимка из журнала (для сверки и восстановления). */
export function rebuild(ops: Iterable<Op>): Snapshot {
  const s = emptySnapshot()
  for (const op of ops) applyOp(s, op, false)
  return s
}
