import { LOCATIONS, STAGES, UPGRADE_CHAIN, UPGRADE_SHOP } from './catalog'
import type { Game } from './game'
import { operatingProfit } from './game'
import { rub } from './money'
import type { Kopecks } from './types'

export interface Cond {
  label: string
  have: string
  need: string
  ok: boolean
  progress: number
}

export interface StageCheck {
  ok: boolean
  cost: Kopecks
  conds: Cond[]
}

const pr = (a: number, b: number) => (b <= 0 ? 1 : Math.max(0, Math.min(1, a / b)))

export function profitLastDays(g: Game, days: number): Kopecks {
  const from = g.day - days
  return g.world.daily.filter((d) => d.day >= from && d.day < g.day).reduce((a, d) => a + operatingProfit(d), 0)
}

export function canUpgradeToShop(g: Game): StageCheck {
  const c = UPGRADE_SHOP
  const cash = g.snap.cash
  const conds: Cond[] = [
    { label: `Проработать ${c.minDay} дней`, have: `день ${g.day}`, need: `день ${c.minDay}`, ok: g.day >= c.minDay, progress: pr(g.day, c.minDay) },
    { label: `Продаж (чеков) ≥ ${c.minSales}`, have: String(g.salesCount), need: String(c.minSales), ok: g.salesCount >= c.minSales, progress: pr(g.salesCount, c.minSales) },
    { label: `В кассе ≥ ${rub(c.minCash)}`, have: rub(cash), need: rub(c.minCash), ok: cash >= c.minCash, progress: pr(cash, c.minCash) },
  ]
  return { ok: g.snap.stage === 1 && conds.every((x) => x.ok), cost: c.cost, conds }
}

export function canOpenStore(g: Game): StageCheck {
  const c = UPGRADE_CHAIN
  const n = g.snap.stores.length
  const cost = c.storeCost(n)
  const cash = g.snap.cash
  if (g.snap.stage === 3) {
    const conds: Cond[] = [
      { label: `Точек меньше ${c.maxStores}`, have: String(n), need: `< ${c.maxStores}`, ok: n < c.maxStores, progress: n < c.maxStores ? 1 : 0 },
      { label: `В кассе ≥ стоимости точки`, have: rub(cash), need: rub(cost), ok: cash >= cost, progress: pr(cash, cost) },
    ]
    return { ok: conds.every((x) => x.ok), cost, conds }
  }
  const asShop = g.snap.stage === 2 ? g.day - g.snap.stageSinceDay : 0
  const p7 = profitLastDays(g, 7)
  const conds: Cond[] = [
    { label: 'Быть магазином', have: STAGES[g.snap.stage].title, need: STAGES[2].title, ok: g.snap.stage === 2, progress: g.snap.stage >= 2 ? 1 : 0 },
    { label: `${c.minDaysAsShop} дней работы магазином`, have: `${asShop} дн.`, need: `${c.minDaysAsShop} дн.`, ok: asShop >= c.minDaysAsShop, progress: pr(asShop, c.minDaysAsShop) },
    { label: `Операционная прибыль за 7 дней ≥ ${rub(c.minProfit7)}`, have: rub(p7), need: rub(c.minProfit7), ok: p7 >= c.minProfit7, progress: pr(p7, c.minProfit7) },
    { label: `В кассе ≥ ${rub(c.minCash)}`, have: rub(cash), need: rub(c.minCash), ok: cash >= c.minCash, progress: pr(cash, c.minCash) },
  ]
  return { ok: conds.every((x) => x.ok), cost, conds }
}

export function freeLocations(g: Game) {
  return LOCATIONS.filter((l) => !g.snap.stores.some((s) => s.profile === l.id))
}
