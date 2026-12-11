import { forecast, initialAdapt, learnDay, resetAdapt, scaleStore } from './adaptation'
import { runRules } from './automation'
import {
  DAY_MINUTES,
  firstStore,
  LOCATION,
  minuteShare,
  PRODUCT,
  PRODUCTS,
  productsForStage,
  STAGES,
  START_CAPITAL,
  TRANSFER_FEE,
  UNITS_PER_CUSTOMER,
  UPGRADE_CHAIN,
  wholesale,
} from './catalog'
import { trueRate } from './demand'
import { applyOp, emptySnapshot, LedgerError, rebuild } from './ledger'
import { rub } from './money'
import { canOpenStore, canUpgradeToShop } from './progression'
import { hashSeed, Rng } from './rng'
import type { AdaptEntry, DailyStat, Kopecks, MissedItem, Op, OpLine, OpSource, Rule, Snapshot, StoreInfo, World } from './types'

export type Draft = Omit<Op, 'seq' | 'cashAfter' | 'ownerAfter' | 'day' | 'minute'> & { day?: number; minute?: number }

export interface OrderItem {
  productId: string
  qty: number
}

export interface DayReport {
  day: number
  revenue: Kopecks
  profit: Kopecks
  customers: number
  missedCustomers: number
  autoOps: Op[]
}

export class Game {
  world: World
  ops: Op[]
  adaptLog: AdaptEntry[]
  /** Ещё не сохранённые в IndexedDB */
  pendingOps: Op[] = []
  pendingAdapt: AdaptEntry[] = []
  salesCount = 0
  /** Номер пачки генератора, пока идёт массовая генерация */
  batch: number | undefined
  /** Снимок был восстановлен из журнала при загрузке (кэш не совпал) */
  recovered = false
  lastDayReport: DayReport | null = null
  private rng: Rng
  private rates: Record<string, { pids: string[]; w: number[]; customers: number }> = {}

  constructor(world: World, ops: Op[], adaptLog: AdaptEntry[]) {
    this.world = world
    this.ops = ops
    this.adaptLog = adaptLog
    this.rng = new Rng(world.rng)
    if (world.snap.lastSeq !== ops.length || (ops.length && ops[ops.length - 1].seq !== ops.length)) {
      this.world.snap = rebuild(ops)
      this.recovered = true
    }
    for (const op of ops) if (op.type === 'sale') this.salesCount++
    this.recomputeRates()
  }

  static create(seed: number): Game {
    const world: World = {
      version: 1,
      seed,
      rng: hashSeed(seed),
      clock: { day: 1, minute: 0 },
      snap: emptySnapshot(),
      plan: { day: 1, noise: {} },
      rules: [],
      adapt: initialAdapt(),
      daily: [],
      nextBatch: 1,
    }
    const g = new Game(world, [], [])
    const store = firstStore()
    g.commit({ type: 'open_store', storeId: store.id, source: 'system', lines: [], cashDelta: 0, ownerDelta: 0, note: `Арендован ларёк «${store.name}»`, data: { kind: 'open_store', store } })
    g.commit({ type: 'capital', storeId: null, source: 'system', lines: [], cashDelta: START_CAPITAL, ownerDelta: 0, note: 'Стартовый капитал в кассе' })
    g.makePlan()
    return g
  }

  /* ------------------------------ запросы ------------------------------ */

  get snap(): Snapshot {
    return this.world.snap
  }
  get day() {
    return this.world.clock.day
  }
  store(id: string): StoreInfo {
    const s = this.snap.stores.find((x) => x.id === id)
    if (!s) throw new LedgerError(`Нет точки ${id}`)
    return s
  }
  price(storeId: string, pid: string): Kopecks {
    return this.snap.prices[storeId]?.[pid] ?? PRODUCT[pid].price
  }
  qty(storeId: string, pid: string): number {
    return this.snap.stock[storeId]?.[pid]?.qty ?? 0
  }
  avgCost(storeId: string, pid: string): number {
    return this.snap.stock[storeId]?.[pid]?.avg ?? 0
  }
  units(storeId: string): number {
    let s = 0
    for (const it of Object.values(this.snap.stock[storeId] ?? {})) s += it.qty
    return s
  }
  products() {
    return productsForStage(this.snap.stage)
  }
  forecast(storeId: string, pid: string, day = this.day): number {
    return forecast(this.world.adapt, this.store(storeId), pid, day, this.price(storeId, pid))
  }
  /** Ставка спроса сейчас (скрытая) — только для тестов/отладки */
  expectedCustomers(storeId: string): number {
    return this.rates[storeId]?.customers ?? 0
  }

  /* ------------------------------ журнал ------------------------------ */

  commit(d: Draft): Op {
    const s = this.snap
    const op: Op = {
      ...d,
      seq: s.lastSeq + 1,
      day: d.day ?? this.world.clock.day,
      minute: d.minute ?? this.world.clock.minute,
      cashAfter: 0,
      ownerAfter: 0,
    }
    if (this.batch !== undefined && op.source !== 'player') op.batch = this.batch
    // Проверки до применения, чтобы не оставить снимок наполовину изменённым
    const need = new Map<string, number>()
    for (const l of op.lines) {
      if (!Number.isInteger(l.qty)) throw new LedgerError('Количество должно быть целым')
      if (l.qty < 0) {
        const k = l.storeId + '|' + l.productId
        need.set(k, (need.get(k) ?? 0) - l.qty)
      }
    }
    for (const [k, q] of need) {
      const [st, pid] = k.split('|')
      const have = this.qty(st, pid)
      if (have < q) throw new LedgerError(`Нельзя продать/списать ${q} шт «${PRODUCT[pid]?.name ?? pid}»: в наличии ${have}`)
    }
    if (op.cashDelta < 0 && op.type !== 'expense' && s.cash + op.cashDelta < 0) {
      throw new LedgerError(`Не хватает денег в кассе: нужно ${rub(-op.cashDelta)}, есть ${rub(s.cash)}`)
    }
    if (s.owner + op.ownerDelta < 0) throw new LedgerError(`В кошельке владельца только ${rub(s.owner)}`)
    applyOp(s, op, true)
    this.ops.push(op)
    this.pendingOps.push(op)
    if (op.type === 'sale') this.salesCount++
    return op
  }

  takePending() {
    const ops = this.pendingOps
    const adapt = this.pendingAdapt
    this.pendingOps = []
    this.pendingAdapt = []
    this.world.rng = this.rng.state
    return { ops, adapt }
  }

  /* ------------------------------ действия игрока ------------------------------ */

  /**
   * Поставка. Деньги списываются сразу (оплата при приёмке), товар сразу на складе.
   * Нехватка денег: ручной заказ не проводится (LedgerError с объяснением, ничего не меняется).
   * Заказ автоматизации урезается пропорционально до доступной суммы (касса − резерв правила);
   * если не хватает даже на доставку и минимальную партию — отклоняется целиком и пишется
   * в журнал операцией «rejected» (деньги и остатки не меняются).
   */
  purchase(
    storeId: string,
    items: OrderItem[],
    opts: { source?: OpSource; ruleId?: string; reserve?: Kopecks; note?: string } = {},
  ): Op {
    const store = this.store(storeId)
    const source = opts.source ?? 'player'
    const reserve = opts.reserve ?? 0
    const clean = items.filter((i) => i.qty > 0)
    if (!clean.length) throw new LedgerError('Пустой заказ')
    const allowed = new Set(this.products().map((p) => p.id))
    for (const i of clean) {
      if (!allowed.has(i.productId)) throw new LedgerError(`Товар «${PRODUCT[i.productId]?.name}» ещё не доступен на этом этапе`)
      if (!Number.isInteger(i.qty)) throw new LedgerError('Количество должно быть целым')
    }
    const total = clean.reduce((a, i) => a + i.qty, 0)
    const free = store.capacity - this.units(storeId)
    if (total > free) throw new LedgerError(`Не поместится на склад: заказ ${total} шт, свободно ${free} шт из ${store.capacity}`)
    let lines: OpLine[] = clean.map((i) => {
      const price = wholesale(i.productId, this.snap.stage)
      return { storeId, productId: i.productId, qty: i.qty, price, amount: price * i.qty }
    })
    let cost = lines.reduce((a, l) => a + l.amount, 0) + store.fee
    const available = this.snap.cash - reserve
    let note = opts.note ?? `Поставка: ${total} шт`
    if (cost > available && source === 'auto') {
      // Автозаказ урезается пропорционально до доступной суммы. Если не хватает даже на
      // минимальную партию с доставкой — заказ отклоняется целиком (ниже).
      const budget = available - store.fee
      const goods = cost - store.fee
      if (budget > 0) {
        const k = budget / goods
        const cut = lines
          .map((l) => ({ ...l, qty: Math.floor(l.qty * k) }))
          .filter((l) => l.qty > 0)
          .map((l) => ({ ...l, amount: l.price * l.qty }))
        if (cut.length) {
          const newCost = cut.reduce((a, l) => a + l.amount, 0) + store.fee
          note += `. Урезано до ${Math.round(k * 100)}%: полный заказ ${rub(cost)}, доступно ${rub(available)}${reserve ? ` (резерв ${rub(reserve)})` : ''}`
          lines = cut
          cost = newCost
        }
      }
    }
    if (cost > available) {
      const msg = `Не хватает ${rub(cost - Math.max(0, available))}: заказ ${rub(cost)} (с доставкой ${rub(store.fee)}), в кассе ${rub(this.snap.cash)}${reserve ? `, резерв ${rub(reserve)}` : ''}`
      if (source !== 'auto') throw new LedgerError(msg)
      return this.commit({
        type: 'rejected',
        storeId,
        source,
        ruleId: opts.ruleId,
        lines: [],
        cashDelta: 0,
        ownerDelta: 0,
        note: `${opts.note ? opts.note + '. ' : ''}Заказ отклонён целиком. ${msg}`,
        data: { kind: 'rejected', need: cost, available: this.snap.cash, reserve, lines: clean },
      })
    }
    return this.commit({
      type: 'purchase',
      storeId,
      source,
      ruleId: opts.ruleId,
      lines,
      cashDelta: -cost,
      ownerDelta: 0,
      fee: store.fee,
      note,
    })
  }

  setPrice(storeId: string, pid: string, price: Kopecks): Op | null {
    const from = this.price(storeId, pid)
    if (price <= 0) throw new LedgerError('Цена должна быть больше нуля')
    if (price === from) return null
    const op = this.commit({
      type: 'price',
      storeId,
      source: 'player',
      lines: [],
      cashDelta: 0,
      ownerDelta: 0,
      note: `${PRODUCT[pid].emoji} ${PRODUCT[pid].name}: ${rub(from)} → ${rub(price)}`,
      data: { kind: 'price', productId: pid, from, to: price },
    })
    this.recomputeRates()
    return op
  }

  withdraw(amount: Kopecks, source: OpSource = 'player', ruleId?: string, note?: string): Op {
    if (amount <= 0) throw new LedgerError('Сумма должна быть больше нуля')
    if (amount > this.snap.cash) throw new LedgerError(`В кассе только ${rub(this.snap.cash)}`)
    return this.commit({ type: 'withdraw', storeId: null, source, ruleId, lines: [], cashDelta: -amount, ownerDelta: amount, note: note ?? 'Владелец забрал деньги из кассы' })
  }

  invest(amount: Kopecks): Op {
    if (amount <= 0) throw new LedgerError('Сумма должна быть больше нуля')
    return this.commit({ type: 'invest', storeId: null, source: 'player', lines: [], cashDelta: amount, ownerDelta: -amount, note: 'Владелец вложил деньги в кассу' })
  }

  upgradeToShop(): Op {
    const chk = canUpgradeToShop(this)
    if (!chk.ok) throw new LedgerError('Условия перехода не выполнены: ' + chk.conds.filter((c) => !c.ok).map((c) => c.label).join(', '))
    const st = this.snap.stores[0]
    const def = STAGES[2]
    const k = def.traffic / st.traffic
    const op = this.commit({
      type: 'upgrade',
      storeId: st.id,
      source: 'player',
      lines: [],
      cashDelta: -chk.cost,
      ownerDelta: 0,
      note: `Ларёк перестроен в магазин. Открыты новые товары и склад на ${def.capacity} шт`,
      data: { kind: 'upgrade', toStage: 2, storeId: st.id, capacity: def.capacity, traffic: def.traffic, rent: def.rent, salary: def.salary, fee: def.fee },
    })
    scaleStore(this.world.adapt, st.id, k)
    this.recomputeRates()
    return op
  }

  openStore(locationId: string): Op {
    const chk = canOpenStore(this)
    if (!chk.ok) throw new LedgerError('Условия не выполнены: ' + chk.conds.filter((c) => !c.ok).map((c) => c.label).join(', '))
    const loc = LOCATION[locationId]
    if (!loc || this.snap.stores.some((s) => s.profile === locationId)) throw new LedgerError('Эта локация недоступна')
    const def = STAGES[3]
    const store: StoreInfo = {
      id: `s${this.snap.stores.length + 1}`,
      name: loc.name,
      profile: loc.id,
      type: 'shop',
      openedDay: this.day,
      capacity: def.capacity,
      traffic: loc.traffic,
      rent: loc.rent,
      salary: def.salary,
      fee: def.fee,
    }
    const op = this.commit({
      type: 'open_store',
      storeId: store.id,
      source: 'player',
      lines: [],
      cashDelta: -chk.cost,
      ownerDelta: 0,
      note: `Открыта точка «${store.name}»${this.snap.stage < 3 ? '. Бизнес стал торговой сетью!' : ''}`,
      data: { kind: 'open_store', store },
    })
    this.world.plan.noise[store.id] = this.drawNoise()
    this.recomputeRates()
    return op
  }

  transfer(fromId: string, toId: string, pid: string, qty: number): Op {
    if (this.snap.stage < 3) throw new LedgerError('Перемещения доступны только сети')
    if (fromId === toId) throw new LedgerError('Выберите разные точки')
    const to = this.store(toId)
    if (to.capacity - this.units(toId) < qty) throw new LedgerError(`В «${to.name}» не поместится ${qty} шт`)
    const avg = this.avgCost(fromId, pid)
    const cogs = Math.round(avg * qty)
    return this.commit({
      type: 'transfer',
      storeId: fromId,
      source: 'player',
      lines: [
        { storeId: fromId, productId: pid, qty: -qty, price: 0, amount: 0, cogs },
        { storeId: toId, productId: pid, qty, price: 0, amount: 0, cogs },
      ],
      cashDelta: -TRANSFER_FEE,
      ownerDelta: 0,
      fee: TRANSFER_FEE,
      note: `${PRODUCT[pid].emoji} ${qty} шт: «${this.store(fromId).name}» → «${to.name}»`,
      data: { kind: 'transfer', toStoreId: toId },
    })
  }

  addRule(r: Rule) {
    this.world.rules.push(r)
  }
  updateRule(id: string, patch: Partial<Rule>) {
    const r = this.world.rules.find((x) => x.id === id)
    if (r) Object.assign(r, patch)
  }
  removeRule(id: string) {
    this.world.rules = this.world.rules.filter((r) => r.id !== id)
  }

  resetAdaptation() {
    const e = resetAdapt(this.world.adapt, this.day)
    this.adaptLog.push(e)
    this.pendingAdapt.push(e)
  }

  /* ------------------------------ симуляция ------------------------------ */

  private drawNoise(): Record<string, number> {
    const n: Record<string, number> = {}
    for (const p of PRODUCTS) n[p.id] = this.rng.range(0.85, 1.15)
    return n
  }

  makePlan() {
    const noise: Record<string, Record<string, number>> = {}
    for (const s of this.snap.stores) noise[s.id] = this.drawNoise()
    this.world.plan = { day: this.day, noise }
    this.recomputeRates()
  }

  recomputeRates() {
    this.rates = {}
    for (const s of this.snap.stores) {
      const noise = this.world.plan.noise[s.id] ?? {}
      const pids: string[] = []
      const w: number[] = []
      let sum = 0
      for (const p of this.products()) {
        const r = trueRate(s, p.id, this.day, this.price(s.id, p.id), noise[p.id] ?? 1)
        pids.push(p.id)
        w.push(r)
        sum += r
      }
      this.rates[s.id] = { pids, w, customers: sum / UNITS_PER_CUSTOMER }
    }
  }

  private serveCustomer(storeId: string) {
    const rate = this.rates[storeId]
    const r = this.rng.next()
    const k = r < 0.6 ? 1 : r < 0.9 ? 2 : 3
    const w = rate.w.slice()
    const lines: OpLine[] = []
    const missed: MissedItem[] = []
    for (let i = 0; i < k; i++) {
      const idx = this.rng.pickWeighted(rate.pids, w)
      if (idx < 0) break
      w[idx] = 0
      const pid = rate.pids[idx]
      const want = this.rng.next() < 0.8 ? 1 : 2
      const have = this.qty(storeId, pid)
      const sold = Math.min(want, have)
      if (sold > 0) {
        const price = this.price(storeId, pid)
        lines.push({ storeId, productId: pid, qty: -sold, price, amount: price * sold, cogs: Math.round(this.avgCost(storeId, pid) * sold) })
      }
      if (want > sold) missed.push({ productId: pid, qty: want - sold })
    }
    if (lines.length) {
      const sum = lines.reduce((a, l) => a + l.amount, 0)
      this.commit({ type: 'sale', storeId, source: 'customer', lines, cashDelta: sum, ownerDelta: 0, missed: missed.length ? missed : undefined, note: missed.length ? 'Часть товара закончилась' : '' })
    } else if (missed.length) {
      this.commit({ type: 'missed', storeId, source: 'customer', lines: [], cashDelta: 0, ownerDelta: 0, missed, note: 'Нужного товара нет — покупатель ушёл' })
    }
  }

  simulateMinute() {
    const m = this.world.clock.minute
    const share = minuteShare(m)
    for (const s of this.snap.stores) {
      const rate = this.rates[s.id]
      if (!rate) continue
      const n = this.rng.poisson(rate.customers * share)
      for (let i = 0; i < n; i++) this.serveCustomer(s.id)
    }
  }

  /** Продвинуть время на N игровых минут (с закрытием дня в 22:00). Возвращает отчёты закрытых дней. */
  advance(minutes: number): DayReport[] {
    const reports: DayReport[] = []
    for (let i = 0; i < minutes; i++) {
      this.simulateMinute()
      this.world.clock.minute++
      if (this.world.clock.minute >= DAY_MINUTES) reports.push(this.closeDay())
    }
    this.world.rng = this.rng.state
    return reports
  }

  finishDay(): DayReport {
    const r = this.advance(DAY_MINUTES - this.world.clock.minute)
    return r[r.length - 1]
  }

  /** Индекс первой операции дня (операции упорядочены по дню) */
  dayStartIndex(day: number): number {
    let lo = 0
    let hi = this.ops.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.ops[mid].day < day) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  computeDaily(day: number): DailyStat[] {
    return computeDailyFrom(this.ops, this.dayStartIndex(day), day, this.snap.stores.map((s) => s.id))
  }

  closeDay(): DayReport {
    const day = this.day
    this.world.clock.minute = DAY_MINUTES
    // 1. Обязательные расходы: списываются всегда, касса может уйти в минус (долг)
    for (const s of this.snap.stores) {
      if (s.rent > 0) this.commit({ type: 'expense', expenseKind: 'rent', storeId: s.id, source: 'system', lines: [], cashDelta: -s.rent, ownerDelta: 0, note: `Аренда «${s.name}»` })
      if (s.salary > 0) this.commit({ type: 'expense', expenseKind: 'salary', storeId: s.id, source: 'system', lines: [], cashDelta: -s.salary, ownerDelta: 0, note: `Зарплата продавца «${s.name}»` })
    }
    // 2. Адаптация прогноза по наблюдённому спросу дня
    const pre = this.computeDaily(day)
    for (const st of pre) {
      const store = this.store(st.storeId)
      const observed: Record<string, number> = {}
      const pids = this.products().map((p) => p.id)
      for (const pid of pids) observed[pid] = (st.sold[pid] ?? 0) + (st.missed[pid] ?? 0)
      const entries = learnDay(this.world.adapt, day, store, pids, observed, (pid) => this.price(store.id, pid))
      for (const e of entries) {
        this.adaptLog.push(e)
        this.pendingAdapt.push(e)
      }
    }
    // 3. Правила автоматизации (ночной заказ / изъятие прибыли)
    const startSeq = this.snap.lastSeq
    runRules(this, pre)
    const autoOps = this.ops.slice(startSeq)
    // 4. Дневная статистика (кэш, пересчитываемый из журнала)
    const daily = this.computeDaily(day)
    this.world.daily = this.world.daily.filter((d) => d.day !== day).concat(daily)
    // 5. Новый день
    this.world.clock.day = day + 1
    this.world.clock.minute = 0
    this.makePlan()
    const rep: DayReport = {
      day,
      revenue: daily.reduce((a, d) => a + d.revenue, 0),
      profit: daily.reduce((a, d) => a + operatingProfit(d), 0),
      customers: daily.reduce((a, d) => a + d.customers, 0),
      missedCustomers: daily.reduce((a, d) => a + d.missedCustomers, 0),
      autoOps,
    }
    this.lastDayReport = rep
    return rep
  }

  /**
   * Массовая генерация: прогоняет N игровых дней с текущего момента.
   * RNG пересеивается seed'ом → из одного сохранения с одним seed получается один и тот же результат.
   */
  async generate(days: number, seed: number, onDay?: (done: number, rep: DayReport) => Promise<void> | void, cancelled?: () => boolean) {
    this.batch = this.world.nextBatch++
    this.rng = new Rng(hashSeed(seed, this.day))
    if (this.world.clock.minute === 0) this.makePlan()
    try {
      for (let i = 0; i < days; i++) {
        if (cancelled?.()) break
        const rep = this.finishDay()
        if (onDay) await onDay(i + 1, rep)
      }
    } finally {
      this.batch = undefined
      this.world.rng = this.rng.state
    }
  }

  setAdaptSettings(patch: { alpha?: number; beta?: number; enabled?: boolean }) {
    Object.assign(this.world.adapt, patch)
    const e: AdaptEntry = { day: this.day, storeId: '*', productId: '', kind: 'settings', predicted: 0, observed: 0, before: 0, after: this.world.adapt.alpha }
    this.adaptLog.push(e)
    this.pendingAdapt.push(e)
  }

  /** Заменить кэш снимка пересчётом из журнала (после сверки) */
  restoreSnapshot(snap: Snapshot) {
    this.world.snap = snap
    this.recomputeRates()
  }

  maxStores() {
    return UPGRADE_CHAIN.maxStores
  }
}

export function operatingProfit(d: DailyStat): Kopecks {
  return d.revenue - d.cogs - d.fees - d.rent - d.salary
}

export function computeDailyFrom(ops: Op[], start: number, day: number, storeIds: string[]): DailyStat[] {
  const by: Record<string, DailyStat> = {}
  const get = (id: string) =>
    (by[id] ??= { day, storeId: id, revenue: 0, cogs: 0, purchases: 0, fees: 0, rent: 0, salary: 0, capex: 0, customers: 0, missedCustomers: 0, unitsSold: 0, unitsMissed: 0, sold: {}, missed: {} })
  for (const id of storeIds) get(id)
  for (let i = start; i < ops.length; i++) {
    const op = ops[i]
    if (op.day !== day) break
    if (!op.storeId) continue
    const d = get(op.storeId)
    switch (op.type) {
      case 'sale':
        d.revenue += op.cashDelta
        d.customers++
        for (const l of op.lines) {
          d.cogs += l.cogs ?? 0
          d.unitsSold -= l.qty
          d.sold[l.productId] = (d.sold[l.productId] ?? 0) - l.qty
        }
        break
      case 'missed':
        d.customers++
        d.missedCustomers++
        break
      case 'purchase':
        d.purchases += -op.cashDelta - (op.fee ?? 0)
        d.fees += op.fee ?? 0
        break
      case 'transfer':
        d.fees += op.fee ?? 0
        break
      case 'expense':
        if (op.expenseKind === 'rent') d.rent -= op.cashDelta
        else d.salary -= op.cashDelta
        break
      case 'upgrade':
      case 'open_store':
        d.capex -= op.cashDelta
        break
    }
    if (op.missed) {
      for (const m of op.missed) {
        d.unitsMissed += m.qty
        d.missed[m.productId] = (d.missed[m.productId] ?? 0) + m.qty
      }
    }
  }
  return Object.values(by)
}
