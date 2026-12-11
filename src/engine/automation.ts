// Правила автоматизации. Проверяются каждую ночь при закрытии дня — после расходов
// и после обновления прогноза (поэтому заказ «по прогнозу» использует свежие данные).
// Каждое срабатывание — обычная операция журнала с source='auto' и ruleId:
// видно, когда сработало, что заказано, остаток до/после и касса до/после.
import { PRODUCT } from './catalog'
import type { Game, OrderItem } from './game'
import { operatingProfit } from './game'
import { rub } from './money'
import type { DailyStat, Rule } from './types'

export function newRule(day: number, patch: Partial<Rule> = {}): Rule {
  return {
    id: 'r' + Math.random().toString(36).slice(2, 8),
    name: 'Автозаказ при низком остатке',
    enabled: true,
    kind: 'reorder',
    storeId: '*',
    productId: '*',
    thresholdMode: 'units',
    threshold: 10,
    orderMode: 'upto',
    amount: 30,
    reserve: 0,
    percent: 30,
    createdDay: day,
    ...patch,
  }
}

export function describeRule(r: Rule): string {
  if (r.kind === 'withdraw') return `Каждый вечер забирать себе ${r.percent}% операционной прибыли дня (если она > 0)`
  const what = r.productId === '*' ? 'любого товара' : `«${PRODUCT[r.productId]?.name}»`
  const cond = r.thresholdMode === 'units' ? `остаток ${what} ≤ ${r.threshold} шт` : `остатка ${what} хватит ≤ ${r.threshold} дн. по прогнозу`
  const act = r.orderMode === 'fixed' ? `заказать ${r.amount} шт` : r.orderMode === 'upto' ? `дозаказать до ${r.amount} шт` : `заказать на ${r.amount} дн. по прогнозу`
  return `Если ${cond} → ${act}${r.reserve ? `, не трогая резерв ${rub(r.reserve)}` : ''}`
}

export function runRules(g: Game, todayStats: DailyStat[]) {
  const day = g.day
  for (const rule of g.world.rules) {
    if (!rule.enabled) continue
    if (rule.kind === 'withdraw') {
      const profit = todayStats.reduce((a, d) => a + operatingProfit(d), 0)
      if (profit <= 0) continue
      const amount = Math.min(Math.floor((profit * rule.percent) / 100 / 100) * 100, Math.max(0, g.snap.cash))
      if (amount <= 0) continue
      g.withdraw(amount, 'auto', rule.id, `Правило «${rule.name}»: ${rule.percent}% от прибыли дня ${rub(profit)}`)
      continue
    }
    const stores = rule.storeId === '*' ? g.snap.stores : g.snap.stores.filter((s) => s.id === rule.storeId)
    for (const store of stores) {
      const items: OrderItem[] = []
      const reasons: string[] = []
      for (const p of g.products()) {
        if (rule.productId !== '*' && rule.productId !== p.id) continue
        const have = g.qty(store.id, p.id)
        const fc = g.forecast(store.id, p.id, day + 1)
        const limit = rule.thresholdMode === 'units' ? rule.threshold : rule.threshold * fc
        if (have > limit) continue
        let q = 0
        if (rule.orderMode === 'fixed') q = rule.amount
        else if (rule.orderMode === 'upto') q = rule.amount - have
        else q = Math.ceil(rule.amount * fc - have)
        if (q <= 0) continue
        items.push({ productId: p.id, qty: q })
        reasons.push(
          `${p.emoji} ${have} шт${rule.thresholdMode === 'days' || rule.orderMode === 'forecast' ? ` (прогноз ${fc.toFixed(1)}/день)` : ''} → +${q}`,
        )
      }
      if (!items.length) continue
      // Вместимость склада: если не влезает — пропорционально урезаем
      const free = store.capacity - g.units(store.id)
      const total = items.reduce((a, i) => a + i.qty, 0)
      let note = `Правило «${rule.name}»: ${reasons.join('; ')}`
      if (free <= 0) continue
      if (total > free) {
        const k = free / total
        for (const i of items) i.qty = Math.floor(i.qty * k)
        note += `. Урезано до свободного места на складе (${free} шт)`
      }
      const clean = items.filter((i) => i.qty > 0)
      if (!clean.length) continue
      g.purchase(store.id, clean, { source: 'auto', ruleId: rule.id, reserve: rule.reserve, note })
    }
  }
}
