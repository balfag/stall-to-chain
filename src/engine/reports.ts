import { computeDailyFrom, type Game } from './game'
import { rebuild } from './ledger'
import { rub } from './money'
import type { Kopecks, Op, OpType, Snapshot } from './types'

export interface PeriodReport {
  from: number
  to: number
  storeId: string
  ops: number
  revenue: Kopecks
  cogs: Kopecks
  gross: Kopecks
  purchases: Kopecks
  fees: Kopecks
  rent: Kopecks
  salary: Kopecks
  opex: Kopecks
  operating: Kopecks
  capex: Kopecks
  withdrawn: Kopecks
  invested: Kopecks
  capital: Kopecks
  cashStart: Kopecks
  cashEnd: Kopecks
  cashFlow: Kopecks
  ownerStart: Kopecks
  ownerEnd: Kopecks
  customers: number
  missedCustomers: number
  unitsSold: number
  unitsMissed: number
  byType: Partial<Record<OpType, { count: number; cash: Kopecks; units: number }>>
  /** Касса на начало + Σ движений = касса на конец (только для «все точки») */
  cashCheck: boolean | null
}

/**
 * Результат за период:
 *  выручка − себестоимость проданного (по средней цене закупки) = валовая прибыль
 *  валовая − (доставка + аренда + зарплата) = операционная прибыль («результат»)
 * Закупки — это не расход, а обмен денег на товар: в результат они попадают через
 * себестоимость, когда товар продан. Расширение (капвложения) и изъятия/вложения
 * владельца показаны отдельно и в операционную прибыль не входят.
 */
export function periodReport(ops: Op[], from: number, to: number, storeId: string): PeriodReport {
  const r: PeriodReport = {
    from, to, storeId, ops: 0, revenue: 0, cogs: 0, gross: 0, purchases: 0, fees: 0, rent: 0, salary: 0, opex: 0, operating: 0, capex: 0,
    withdrawn: 0, invested: 0, capital: 0, cashStart: 0, cashEnd: 0, cashFlow: 0, ownerStart: 0, ownerEnd: 0,
    customers: 0, missedCustomers: 0, unitsSold: 0, unitsMissed: 0, byType: {}, cashCheck: null,
  }
  let started = false
  let flow = 0
  for (const op of ops) {
    if (op.day < from) {
      r.cashStart = op.cashAfter
      r.ownerStart = op.ownerAfter
      continue
    }
    if (op.day > to) break
    if (!started) {
      started = true
      r.cashEnd = r.cashStart
      r.ownerEnd = r.ownerStart
    }
    r.cashEnd = op.cashAfter
    r.ownerEnd = op.ownerAfter
    flow += op.cashDelta
    if (storeId !== 'all' && op.storeId !== storeId) continue
    r.ops++
    const t = (r.byType[op.type] ??= { count: 0, cash: 0, units: 0 })
    t.count++
    t.cash += op.cashDelta
    for (const l of op.lines) t.units += l.qty
    switch (op.type) {
      case 'sale':
        r.revenue += op.cashDelta
        r.customers++
        for (const l of op.lines) {
          r.cogs += l.cogs ?? 0
          r.unitsSold -= l.qty
        }
        break
      case 'missed':
        r.customers++
        r.missedCustomers++
        break
      case 'purchase':
        r.purchases += -op.cashDelta - (op.fee ?? 0)
        r.fees += op.fee ?? 0
        break
      case 'transfer':
        r.fees += op.fee ?? 0
        break
      case 'expense':
        if (op.expenseKind === 'rent') r.rent -= op.cashDelta
        else r.salary -= op.cashDelta
        break
      case 'upgrade':
      case 'open_store':
        r.capex -= op.cashDelta
        break
      case 'withdraw':
        r.withdrawn += op.ownerDelta
        break
      case 'invest':
        r.invested += op.cashDelta
        break
      case 'capital':
        r.capital += op.cashDelta
        break
    }
    if (op.missed) for (const m of op.missed) r.unitsMissed += m.qty
  }
  if (!started) {
    r.cashEnd = r.cashStart
    r.ownerEnd = r.ownerStart
  }
  r.gross = r.revenue - r.cogs
  r.opex = r.fees + r.rent + r.salary
  r.operating = r.gross - r.opex
  r.cashFlow = r.revenue - r.purchases - r.fees - r.rent - r.salary - r.capex - r.withdrawn + r.invested + r.capital
  if (storeId === 'all') r.cashCheck = r.cashStart + flow === r.cashEnd && r.cashFlow === flow
  return r
}

export interface Check {
  name: string
  expected: string
  actual: string
  ok: boolean
}

export interface ReconcileResult {
  ok: boolean
  checks: Check[]
  problems: string[]
  rebuilt: Snapshot
  ms: number
  opsChecked: number
}

/** Сверка: пересчитать всё из журнала с нуля и сравнить с кэшем и с суммами в записях. */
export function reconcile(g: Game): ReconcileResult {
  const t0 = performance.now()
  const problems: string[] = []
  const checks: Check[] = []
  let rebuilt: Snapshot
  try {
    rebuilt = rebuild(g.ops)
  } catch (e) {
    return { ok: false, checks, problems: [String(e)], rebuilt: g.snap, ms: performance.now() - t0, opsChecked: 0 }
  }
  const cached = g.snap
  const add = (name: string, exp: string | number, act: string | number, ok: boolean) => checks.push({ name, expected: String(exp), actual: String(act), ok })

  add('Касса бизнеса: журнал vs кэш', rub(rebuilt.cash), rub(cached.cash), rebuilt.cash === cached.cash)
  add('Кошелёк владельца: журнал vs кэш', rub(rebuilt.owner), rub(cached.owner), rebuilt.owner === cached.owner)
  add('Этап и число точек', `${rebuilt.stage} / ${rebuilt.stores.length}`, `${cached.stage} / ${cached.stores.length}`, rebuilt.stage === cached.stage && rebuilt.stores.length === cached.stores.length)

  let stockBad = 0
  let priceBad = 0
  let units = 0
  for (const s of rebuilt.stores) {
    const ids = new Set([...Object.keys(rebuilt.stock[s.id] ?? {}), ...Object.keys(cached.stock[s.id] ?? {})])
    for (const pid of ids) {
      const a = rebuilt.stock[s.id]?.[pid] ?? { qty: 0, avg: 0 }
      const b = cached.stock[s.id]?.[pid] ?? { qty: 0, avg: 0 }
      units += a.qty
      if (a.qty !== b.qty || Math.abs(a.avg - b.avg) > 1e-6) {
        stockBad++
        if (problems.length < 20) problems.push(`Остаток ${s.name} / ${pid}: журнал ${a.qty}, кэш ${b.qty}`)
      }
    }
    const pids = new Set([...Object.keys(rebuilt.prices[s.id] ?? {}), ...Object.keys(cached.prices[s.id] ?? {})])
    for (const pid of pids) if (rebuilt.prices[s.id]?.[pid] !== cached.prices[s.id]?.[pid]) priceBad++
  }
  add('Остатки по всем точкам и товарам', `${units} шт`, stockBad ? `${stockBad} расхождений` : 'совпадают', stockBad === 0)
  add('Цены', 'из журнала', priceBad ? `${priceBad} расхождений` : 'совпадают', priceBad === 0)

  // Цепочка «касса после» в каждой записи + остатки после
  let cash = 0
  let owner = 0
  let chainBad = 0
  const stock: Record<string, number> = {}
  let lineBad = 0
  let negative = 0
  for (const op of g.ops) {
    cash += op.cashDelta
    owner += op.ownerDelta
    if (op.cashAfter !== cash || op.ownerAfter !== owner) {
      chainBad++
      if (problems.length < 20) problems.push(`Операция №${op.seq}: записано «касса после» ${rub(op.cashAfter)}, по сумме движений ${rub(cash)}`)
    }
    for (const l of op.lines) {
      const k = l.storeId + '|' + l.productId
      stock[k] = (stock[k] ?? 0) + l.qty
      if (stock[k] < 0) negative++
      if (l.stockAfter !== undefined && l.stockAfter !== stock[k]) lineBad++
    }
  }
  add('«Касса после» в каждой записи = сумма движений', `${g.ops.length} записей`, chainBad ? `${chainBad} ошибок` : 'ок', chainBad === 0)
  add('«Остаток после» в каждой строке', 'ок', lineBad ? `${lineBad} ошибок` : 'ок', lineBad === 0)
  add('Нет продаж в минус (остаток ≥ 0)', '0', String(negative), negative === 0)

  // Сумма по всем записям: касса = Σ движений
  const total = g.ops.reduce((a, o) => a + o.cashDelta, 0)
  add('Σ движений кассы по журналу = касса', rub(total), rub(cached.cash), total === cached.cash)

  // Отчёт по всему периоду сходится с кассой
  const rep = periodReport(g.ops, 1, Number.MAX_SAFE_INTEGER, 'all')
  add('Отчёт: начальная касса + денежный поток = касса', rub(rep.cashStart + rep.cashFlow), rub(rep.cashEnd), rep.cashCheck === true)
  add('Изъято владельцем − вложено = кошелёк', rub(rep.withdrawn - rep.invested), rub(cached.owner), rep.withdrawn - rep.invested === cached.owner)

  // Кэш дневной статистики vs пересчёт
  let dailyBad = 0
  for (const d of g.world.daily) {
    const re = computeDailyFrom(g.ops, g.dayStartIndex(d.day), d.day, [d.storeId]).find((x) => x.storeId === d.storeId)
    if (!re || re.revenue !== d.revenue || re.cogs !== d.cogs || re.rent !== d.rent || re.unitsSold !== d.unitsSold) dailyBad++
  }
  add('Дневная статистика (кэш графиков)', `${g.world.daily.length} дней×точек`, dailyBad ? `${dailyBad} расхождений` : 'совпадает', dailyBad === 0)

  return { ok: checks.every((c) => c.ok), checks, problems, rebuilt, ms: performance.now() - t0, opsChecked: g.ops.length }
}
